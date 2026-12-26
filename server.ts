import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import {
  computeBroadcastState,
  getSlotsForBroadcastDay,
  getTehranParts,
} from './shared/broadcast.ts';
import type {
  AdminRole,
  LicenseStatus,
  PublishStatus,
  ScheduleSlot,
  VideoItem,
  VideoSource,
} from './shared/types.ts';
import {
  createSessionToken,
  hashPassword,
  requireAuth,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  buildSmartDaySchedule,
  createId,
  loadStore,
  saveStore,
  toPublicAdminUser,
} from './server/store.ts';
import { runGeologyDiscoveryScan } from './server/discovery.ts';
import {
  detectVideoSource,
  searchAparat,
  validateVideoUrl,
} from './server/media.ts';
import {
  autoGeneratePersianSubtitlesForVideo,
  checkExternalEmbedUrl,
  discoverOpenGeologyVideos,
  synthesizePersianSpeechWav,
  translateSubtitlesToPersian,
} from './server/subtitles.ts';
import { hasCueNearOffset, parseVttToCues } from './shared/subtitles.ts';
import type {
  EmbedStatus,
  InternationalSource,
  SourceType,
  SubtitleStatus,
  TranslationResponse,
} from './shared/types.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Simple per-IP rate limiter for public write endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= maxRequests) return false;
  bucket.count += 1;
  return true;
}

function isSafeHttpUrl(val: string): boolean {
  if (!val) return true;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafeImageRef(val: string): boolean {
  if (!val) return true;
  if ((val.startsWith('/src/assets/') || val.startsWith('/assets/')) && !val.includes('..')) {
    return true;
  }
  if (/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,/i.test(val) && val.length <= 1_500_000) {
    return true;
  }
  return isSafeHttpUrl(val);
}

function hasScheduleOverlap(
  slots: ScheduleSlot[],
  candidate: {
    id?: string;
    dayOfWeek: number;
    isSpecial?: boolean;
    specialDate?: string;
    startMinute: number;
    durationSeconds: number;
  },
): ScheduleSlot | null {
  const candStart = candidate.startMinute * 60;
  const candEnd = candStart + Math.max(60, candidate.durationSeconds);

  for (const existing of slots) {
    if (candidate.id && existing.id === candidate.id) continue;
    const sameScope = candidate.isSpecial
      ? existing.isSpecial && existing.specialDate === candidate.specialDate
      : !existing.isSpecial && existing.dayOfWeek === candidate.dayOfWeek;
    if (!sameScope) continue;

    const exStart = existing.startMinute * 60;
    const exEnd = exStart + Math.max(60, existing.durationSeconds);
    if (candStart < exEnd && candEnd > exStart) {
      return existing;
    }
  }
  return null;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = new Set(
    (process.env.ALLOWED_ORIGIN ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  if (allowedOrigins.size > 0) {
    app.use('/api', (req, res, next) => {
      const origin = req.headers.origin;
      if (origin && allowedOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }

  app.use(express.json({ limit: '2mb' }));

  // Ensure initial store exists on boot
  loadStore();

  // Automatic server-side Persian subtitle job tracker (deduplicated per video, with live priority offset injection)
  const subtitleJobs = new Map<string, Promise<void>>();
  const subtitleRetryAfter = new Map<string, number>();
  const subtitlePriorityOffsets = new Map<string, number>();
  const subtitleProcessedRanges = new Map<string, Array<[number, number]>>();

  function isOffsetCovered(video: VideoItem, offsetSeconds: number): boolean {
    if (video.subtitleStatus === 'ready') return true;
    const ranges = subtitleProcessedRanges.get(video.id);
    if (ranges?.some(([s, e]) => offsetSeconds >= s && offsetSeconds <= e)) {
      return true;
    }
    if (!video.subtitleVtt) return false;
    const cues = parseVttToCues(video.subtitleVtt);
    return hasCueNearOffset(cues, offsetSeconds, 5, 14);
  }

  function startAutoSubtitleJob(videoId: string, preferredOffsetSeconds = 0, force = false): boolean {
    if (!process.env.GEMINI_API_KEY?.trim()) return false;
    const store = loadStore();
    const video = store.videos.find((v) => v.id === videoId);
    if (!video || video.source !== 'direct' || !video.url?.startsWith('https://')) return false;

    if (subtitleJobs.has(videoId)) {
      if (preferredOffsetSeconds > 0 && !isOffsetCovered(video, preferredOffsetSeconds)) {
        subtitlePriorityOffsets.set(videoId, preferredOffsetSeconds);
      }
      return true;
    }

    const now = Date.now();
    const cooldownUntil = subtitleRetryAfter.get(videoId) ?? 0;
    if (!force && cooldownUntil > now) return false;

    if (!force && (video.subtitleStatus === 'ready' || video.subtitleStatus === 'not_available')) {
      return false;
    }

    if (preferredOffsetSeconds > 0) {
      subtitlePriorityOffsets.set(videoId, preferredOffsetSeconds);
    }

    const job = (async () => {
      try {
        const result = await autoGeneratePersianSubtitlesForVideo(video, {
          preferredOffsetSeconds,
          existingSubtitleVtt: video.subtitleVtt,
          existingBilingualVtt: video.subtitleBilingualVtt,
          existingGlossary: video.subtitleGlossary,
          getNextPriorityOffset: () => {
            const next = subtitlePriorityOffsets.get(videoId);
            subtitlePriorityOffsets.delete(videoId);
            return typeof next === 'number' ? next : null;
          },
          onRangeProcessed: (startSec, endSec) => {
            const list = subtitleProcessedRanges.get(videoId) ?? [];
            list.push([startSec, endSec]);
            subtitleProcessedRanges.set(videoId, list);
          },
          onPartialUpdate: (update) => {
            const latest = loadStore();
            const target = latest.videos.find((v) => v.id === videoId);
            if (!target) return;
            target.subtitleVtt = update.vtt;
            target.subtitleBilingualVtt = update.bilingualVtt;
            target.subtitleGlossary = update.glossary;
            if (target.subtitleStatus !== 'ready') {
              target.subtitleStatus = 'draft';
            }
            target.subtitleUpdatedAt = new Date().toISOString();
            target.needsSubtitle = true;
            saveStore(latest);
          },
        });

        const latest = loadStore();
        const target = latest.videos.find((v) => v.id === videoId);
        if (!target) return;
        if (result.status === 'ready' && result.vtt) {
          target.subtitleVtt = result.vtt;
          target.subtitleBilingualVtt = result.bilingualVtt;
          target.subtitleGlossary = result.glossary;
          target.subtitleStatus = 'ready';
          target.needsSubtitle = true;
        } else {
          target.subtitleStatus = 'not_available';
        }
        target.subtitleUpdatedAt = new Date().toISOString();
        saveStore(latest);
        subtitleRetryAfter.delete(videoId);
      } catch (err) {
        subtitleRetryAfter.set(videoId, Date.now() + 3 * 60_000);
        const latest = loadStore();
        const v = latest.videos.find((item) => item.id === videoId);
        latest.errorLogs = [
          {
            id: createId('err'),
            timestamp: new Date().toISOString(),
            videoId,
            videoTitle: v?.title ?? 'برنامه نامشخص',
            source: (v?.source ?? 'direct') as VideoSource,
            reason: `خطای تولید خودکار زیرنویس فارسی: ${
              err instanceof Error ? err.message : 'خطای نامشخص'
            }`.slice(0, 240),
            resolved: false,
          },
          ...latest.errorLogs,
        ].slice(0, 100);
        saveStore(latest);
      } finally {
        subtitleJobs.delete(videoId);
        subtitlePriorityOffsets.delete(videoId);
      }
    })();

    subtitleJobs.set(videoId, job);
    return true;
  }

  // ------------------ PUBLIC BROADCAST & CATALOG API ------------------

  app.get('/api/broadcast/now', (_req, res) => {
    const store = loadStore();
    const state = computeBroadcastState(
      Date.now(),
      store.videos,
      store.scheduleSlots,
      store.network,
    );
    // Automatically kick off real Persian subtitle generation for the live direct program
    if (!state.isOffAir && !state.isEmergencyStopped && state.currentVideo) {
      if (
        state.currentVideo.source === 'direct' &&
        state.currentVideo.subtitleStatus !== 'ready' &&
        state.currentVideo.subtitleStatus !== 'not_available'
      ) {
        startAutoSubtitleJob(state.currentVideo.id, state.elapsedSeconds, false);
      } else if (
        subtitleJobs.size === 0 &&
        state.nextVideo &&
        state.nextVideo.source === 'direct' &&
        state.nextVideo.subtitleStatus !== 'ready' &&
        state.nextVideo.subtitleStatus !== 'not_available'
      ) {
        startAutoSubtitleJob(state.nextVideo.id, 0, false);
      }
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(state);
  });

  app.post('/api/broadcast/subtitles/ensure', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`sub:${ip}`, 60, 60_000)) {
      res.status(429).json({ error: 'درخواست بیش از حد مجاز است.' });
      return;
    }
    const videoId = String(req.body?.videoId ?? '').trim().slice(0, 100);
    const offsetSeconds = Math.max(0, Number(req.body?.offsetSeconds ?? 0) || 0);
    if (!videoId) {
      res.status(400).json({ error: 'شناسه برنامه الزامی است.' });
      return;
    }
    const store = loadStore();
    const video = store.videos.find((v) => v.id === videoId);
    if (!video || video.licenseStatus !== 'approved') {
      res.status(404).json({ error: 'برنامه یافت نشد.' });
      return;
    }

    const lang = (video.originalLanguage || '').toLowerCase();
    const hasPersianText = (video.title.match(/[\u0600-\u06FF]/g) || []).length > 6 && lang === 'fa';
    const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());

    // 1. Already Persian-native program
    if (lang === 'fa' || hasPersianText) {
      const payload: TranslationResponse = {
        status: 'persian_native',
        message: 'این برنامه به زبان فارسی است و نیازی به ترجمه ندارد.',
        detectedLanguage: 'fa',
        subtitleVtt: video.subtitleVtt ?? '',
        subtitleBilingualVtt: video.subtitleBilingualVtt ?? video.subtitleVtt ?? '',
        glossary: video.subtitleGlossary ?? [],
        subtitleUpdatedAt: video.subtitleUpdatedAt ?? null,
        generating: false,
        hasCurrentOffsetCoverage: true,
        dubbingAvailable: false,
      };
      res.json(payload);
      return;
    }

    const coveredAtOffset = isOffsetCovered(video, offsetSeconds);

    // 2. Covered right at viewer's live timestamp (or full program ready)
    if (video.subtitleVtt && coveredAtOffset) {
      if (video.source === 'direct' && video.subtitleStatus !== 'ready' && hasGemini) {
        startAutoSubtitleJob(video.id, offsetSeconds, false);
      }
      const payload: TranslationResponse = {
        status: 'ready',
        message: 'ترجمه پیشرفته فارسی فعال است.',
        detectedLanguage: lang || 'en',
        subtitleVtt: video.subtitleVtt,
        subtitleBilingualVtt: video.subtitleBilingualVtt ?? video.subtitleVtt,
        glossary: video.subtitleGlossary ?? [],
        subtitleUpdatedAt: video.subtitleUpdatedAt ?? null,
        generating: subtitleJobs.has(video.id),
        hasCurrentOffsetCoverage: true,
        dubbingAvailable: hasGemini,
      };
      res.json(payload);
      return;
    }

    // 3. Direct stream needing live translation at `offsetSeconds`
    if (video.source === 'direct' && video.subtitleStatus !== 'not_available' && hasGemini) {
      startAutoSubtitleJob(video.id, offsetSeconds, false);
      const payload: TranslationResponse = {
        status: 'generating',
        message: 'در حال ترجمه بخش جاری…',
        detectedLanguage: lang || 'en',
        subtitleVtt: video.subtitleVtt ?? '',
        subtitleBilingualVtt: video.subtitleBilingualVtt ?? video.subtitleVtt ?? '',
        glossary: video.subtitleGlossary ?? [],
        subtitleUpdatedAt: video.subtitleUpdatedAt ?? null,
        generating: true,
        hasCurrentOffsetCoverage: false,
        dubbingAvailable: true,
      };
      res.json(payload);
      return;
    }

    // 4. Honest fallback: no speech/captions available or external embed without extractable track
    const payload: TranslationResponse = {
      status: 'unavailable',
      message:
        video.subtitleStatus === 'not_available'
          ? 'برای این برنامه گفتار یا زیرنویس قابل ترجمه موجود نیست.'
          : 'ترجمه خودکار برای این برنامه در دسترس نیست.',
      detectedLanguage: lang || 'unknown',
      subtitleVtt: '',
      subtitleBilingualVtt: '',
      glossary: [],
      subtitleUpdatedAt: video.subtitleUpdatedAt ?? null,
      generating: false,
      hasCurrentOffsetCoverage: false,
      dubbingAvailable: false,
    };
    res.json(payload);
  });

  app.post('/api/broadcast/tts', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`tts:${ip}`, 35, 60_000)) {
      res.status(429).json({ error: 'درخواست دوبله صوتی بیش از حد مجاز است.' });
      return;
    }
    const text = String(req.body?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 320);
    if (!text) {
      res.status(400).json({ error: 'متن دوبله الزامی است.' });
      return;
    }
    try {
      const { wavBuffer, mimeType } = await synthesizePersianSpeechWav(text);
      res.setHeader('Content-Type', mimeType || 'audio/wav');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(wavBuffer);
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'سرویس دوبله صوتی در دسترس نیست.',
      });
    }
  });

  app.get('/api/schedule/week', (_req, res) => {
    const store = loadStore();
    const tehran = getTehranParts(Date.now());
    const videosMap = new Map<string, VideoItem>();
    for (const v of store.videos) videosMap.set(v.id, v);

    const days: Record<number, ReturnType<typeof getSlotsForBroadcastDay>> = {};
    for (let d = 0; d < 7; d++) {
      days[d] = getSlotsForBroadcastDay(store.scheduleSlots, videosMap, d, '', null);
    }

    const specialDates = Array.from(
      new Set(
        store.scheduleSlots
          .filter((s) => s.isSpecial && s.specialDate)
          .map((s) => s.specialDate as string),
      ),
    ).sort();

    const specials: Record<string, ReturnType<typeof getSlotsForBroadcastDay>> = {};
    for (const dateKey of specialDates) {
      specials[dateKey] = getSlotsForBroadcastDay(
        store.scheduleSlots,
        videosMap,
        0,
        dateKey,
        null,
      );
    }

    res.json({
      serverNowMs: Date.now(),
      todayDateKey: tehran.dateKey,
      todayWeekday: tehran.weekday,
      days,
      specials,
    });
  });

  app.get('/api/archive', (req, res) => {
    const store = loadStore();
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const category = String(req.query.category ?? '').trim();
    const lang = Number(req.query.lang ?? 0);

    const items = store.videos.filter((v) => {
      if (v.licenseStatus !== 'approved') return false;
      if (!v.allowArchive) return false;
      if (v.publishStatus === 'disabled' || v.publishStatus === 'pending') return false;
      if (category && category !== 'همه دسته‌بندی‌ها' && v.archiveCategory !== category && v.category !== category) {
        return false;
      }
      if (lang >= 1 && lang <= 5 && v.languagePriority !== lang) return false;
      if (q) {
        const hay = `${v.title} ${v.description} ${v.category} ${v.creatorName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    res.json({ items });
  });

  app.post('/api/playback/error', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`err:${ip}`, 20, 60_000)) {
      res.status(429).json({ error: 'درخواست بیش از حد مجاز است.' });
      return;
    }
    const videoId = String(req.body?.videoId ?? '').slice(0, 80);
    const reason = String(req.body?.reason ?? 'خطای نامشخص پخش').slice(0, 240);
    if (!videoId) {
      res.status(400).json({ error: 'شناسه ویدئو الزامی است.' });
      return;
    }
    const store = loadStore();
    const video = store.videos.find((v) => v.id === videoId);
    const entry = {
      id: createId('err'),
      timestamp: new Date().toISOString(),
      videoId,
      videoTitle: video?.title ?? 'برنامه نامشخص',
      source: (video?.source ?? 'youtube') as VideoSource,
      reason,
      resolved: false,
    };
    store.errorLogs = [entry, ...store.errorLogs].slice(0, 100);
    saveStore(store);
    res.json({ ok: true });
  });

  app.post('/api/contact', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`contact:${ip}`, 5, 10 * 60_000)) {
      res.status(429).json({ error: 'لطفاً چند دقیقه دیگر دوباره تلاش کنید.' });
      return;
    }
    const name = String(req.body?.name ?? '').trim().slice(0, 100);
    const email = String(req.body?.email ?? '').trim().slice(0, 160);
    const subject = String(req.body?.subject ?? '').trim().slice(0, 160);
    const message = String(req.body?.message ?? '').trim().slice(0, 2000);

    if (!name || !message || !subject) {
      res.status(400).json({ error: 'نام، موضوع و متن پیام الزامی هستند.' });
      return;
    }
    const store = loadStore();
    store.contactMessages = [
      {
        id: createId('msg'),
        name,
        email,
        subject,
        message,
        createdAt: new Date().toISOString(),
      },
      ...store.contactMessages,
    ].slice(0, 200);
    saveStore(store);
    res.json({ ok: true });
  });

  // ------------------ ADMIN AUTH API ------------------

  app.get('/api/auth/status', (_req, res) => {
    const store = loadStore();
    const needsSetup = store.adminUsers.length === 0;
    res.json({ needsSetup });
  });

  app.post('/api/auth/setup', (req, res) => {
    const store = loadStore();
    if (store.adminUsers.length > 0) {
      res.status(403).json({ error: 'راه‌اندازی اولیه قبلاً انجام شده است.' });
      return;
    }
    const username = String(req.body?.username ?? 'admin').trim().toLowerCase();
    const displayName = String(req.body?.displayName ?? 'مدیر ارشد شبکه').trim();
    const password = String(req.body?.password ?? '');
    if (username.length < 3 || !/^[a-z0-9._-]+$/.test(username)) {
      res.status(400).json({ error: 'نام کاربری باید حداقل ۳ نویسه انگلیسی/عددی باشد.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'رمز عبور باید حداقل ۸ نویسه باشد.' });
      return;
    }
    const { hash, salt } = hashPassword(password);
    const admin = {
      id: createId('usr'),
      username,
      displayName: displayName || 'مدیر ارشد شبکه',
      role: 'super_admin' as AdminRole,
      active: true,
      passwordHash: hash,
      salt,
      createdAt: new Date().toISOString(),
    };
    store.adminUsers = [admin];
    saveStore(store);

    const token = createSessionToken({
      userId: admin.id,
      username: admin.username,
      displayName: admin.displayName,
      role: admin.role,
    });
    res.json({ token, user: toPublicAdminUser(admin) });
  });

  app.post('/api/auth/login', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`login:${ip}`, 15, 60_000)) {
      res.status(429).json({ error: 'تعداد تلاش‌های ورود زیاد است. کمی صبر کنید.' });
      return;
    }
    const username = String(req.body?.username ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const store = loadStore();

    const user = store.adminUsers.find((u) => u.username === username);
    if (!user || !user.active || !verifyPassword(password, user.passwordHash, user.salt)) {
      res.status(401).json({ error: 'نام کاربری یا رمز عبور نادرست است.' });
      return;
    }

    const token = createSessionToken({
      userId: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
    });
    res.json({ token, user: toPublicAdminUser(user) });
  });

  app.get('/api/auth/me', requireAuth(), (req: AuthenticatedRequest, res) => {
    res.json({ user: req.adminSession });
  });

  // ------------------ PROTECTED ADMIN API ------------------

  app.get('/api/admin/overview', requireAuth(), (_req, res) => {
    const store = loadStore();
    const broadcast = computeBroadcastState(
      Date.now(),
      store.videos,
      store.scheduleSlots,
      store.network,
    );
    res.json({
      broadcast,
      stats: {
        totalVideos: store.videos.length,
        approvedVideos: store.videos.filter((v) => v.licenseStatus === 'approved').length,
        pendingVideos: store.videos.filter((v) => v.licenseStatus === 'pending').length,
        scheduledSlotsCount: store.scheduleSlots.length,
        unresolvedErrors: store.errorLogs.filter((e) => !e.resolved).length,
        contactCount: store.contactMessages.length,
      },
      network: store.network,
      errorLogs: store.errorLogs,
      contactMessages: store.contactMessages,
    });
  });

  // Video CRUD
  app.get('/api/admin/videos', requireAuth(), (_req, res) => {
    const store = loadStore();
    res.json({ videos: store.videos });
  });

  app.post('/api/admin/videos', requireAuth(['super_admin', 'editor']), (req, res) => {
    const body = req.body ?? {};
    const title = String(body.title ?? '').trim();
    const rawSource = String(body.source ?? 'aparat');
    const source: VideoSource =
      rawSource === 'youtube' ||
      rawSource === 'aparat' ||
      rawSource === 'direct' ||
      rawSource === 'external_embed'
        ? rawSource
        : 'aparat';
    const rawUrl = String(body.url ?? '').trim();
    if (!title) {
      res.status(400).json({ error: 'عنوان برنامه الزامی است.' });
      return;
    }

    let embedId = String(body.embedId ?? '').trim();
    if (!embedId && rawUrl) {
      if (source === 'direct' || source === 'external_embed') {
        embedId = rawUrl;
      } else {
        const detected = detectVideoSource(rawUrl);
        if (detected) embedId = detected.embedId;
      }
    }
    if (rawUrl && !isSafeHttpUrl(rawUrl)) {
      res.status(400).json({ error: 'آدرس لینک ویدئو نامعتبر است.' });
      return;
    }
    const thumbnail = String(body.thumbnail ?? '').trim();
    if (thumbnail && !isSafeImageRef(thumbnail)) {
      res.status(400).json({ error: 'آدرس تصویر بندانگشتی نامعتبر است.' });
      return;
    }
    const creatorUrl = String(body.creatorUrl ?? '').trim();
    if (creatorUrl && !isSafeHttpUrl(creatorUrl)) {
      res.status(400).json({ error: 'آدرس کانال نامعتبر است.' });
      return;
    }

    const licenseStatus: LicenseStatus = ['pending', 'approved', 'rejected', 'expired'].includes(
      body.licenseStatus,
    )
      ? body.licenseStatus
      : 'pending';

    const publishStatus: PublishStatus = [
      'pending',
      'approved',
      'ready',
      'live',
      'archived',
      'disabled',
    ].includes(body.publishStatus)
      ? body.publishStatus
      : licenseStatus === 'approved'
        ? 'ready'
        : 'pending';

    const langNum = Number(body.languagePriority ?? 1);
    const languagePriority = (langNum >= 1 && langNum <= 5 ? langNum : 1) as 1 | 2 | 3 | 4 | 5;

    const embedStatus: EmbedStatus = ['allowed', 'blocked', 'unknown', 'direct_stream'].includes(
      body.embedStatus,
    )
      ? body.embedStatus
      : source === 'direct'
        ? 'direct_stream'
        : source === 'youtube' || source === 'aparat'
          ? 'allowed'
          : 'unknown';

    const subtitleStatus: SubtitleStatus = ['none', 'draft', 'ready', 'not_available'].includes(
      body.subtitleStatus,
    )
      ? body.subtitleStatus
      : body.subtitleVtt
        ? 'ready'
        : 'none';

    const item: VideoItem = {
      id: createId('vid'),
      title: title.slice(0, 200),
      description: String(body.description ?? '').trim().slice(0, 1500),
      url: rawUrl,
      embedId,
      source,
      thumbnail: thumbnail || '/src/assets/images/geo_alborz_strata_1798225239882.jpg',
      category: String(body.category ?? 'زمین‌شناسی عمومی').trim(),
      archiveCategory: String(body.archiveCategory ?? 'مستندهای زمین‌شناسی').trim(),
      languagePriority,
      durationSeconds: Math.max(30, Math.min(8 * 3600, Number(body.durationSeconds ?? 1800) || 1800)),
      creatorName: String(body.creatorName ?? '').trim().slice(0, 160),
      creatorUrl,
      licenseStatus,
      licenseNotes: String(body.licenseNotes ?? '').trim().slice(0, 800),
      createdAt: new Date().toISOString(),
      publishStatus,
      allowArchive: Boolean(body.allowArchive) && licenseStatus === 'approved',
      embedPending: !embedId,
      sourceRegistryId: body.sourceRegistryId ? String(body.sourceRegistryId).trim() : undefined,
      sourceWebsite: body.sourceWebsite ? String(body.sourceWebsite).trim().slice(0, 120) : undefined,
      country: body.country ? String(body.country).trim().slice(0, 80) : undefined,
      originalLanguage: body.originalLanguage ? String(body.originalLanguage).trim().slice(0, 16) : 'fa',
      embedStatus,
      needsSubtitle: Boolean(body.needsSubtitle),
      subtitleStatus,
      subtitleVtt: body.subtitleVtt ? String(body.subtitleVtt).slice(0, 80_000) : undefined,
      subtitleUpdatedAt: body.subtitleVtt ? new Date().toISOString() : undefined,
      hasPersianDub: Boolean(body.hasPersianDub) && Boolean(body.dubAudioUrl),
      dubAudioUrl:
        body.dubAudioUrl && isSafeHttpUrl(String(body.dubAudioUrl))
          ? String(body.dubAudioUrl).trim()
          : undefined,
    };

    const store = loadStore();
    store.videos = [item, ...store.videos];
    saveStore(store);
    res.status(201).json({ video: item });
  });

  app.patch('/api/admin/videos/:id', requireAuth(['super_admin', 'editor']), (req, res) => {
    const store = loadStore();
    const idx = store.videos.findIndex((v) => v.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'برنامه یافت نشد.' });
      return;
    }
    const existing = store.videos[idx];
    const body = req.body ?? {};

    const nextUrl = body.url !== undefined ? String(body.url).trim() : existing.url;
    if (nextUrl && !isSafeHttpUrl(nextUrl)) {
      res.status(400).json({ error: 'آدرس لینک نامعتبر است.' });
      return;
    }
    const nextThumb =
      body.thumbnail !== undefined ? String(body.thumbnail).trim() : existing.thumbnail;
    if (nextThumb && !isSafeImageRef(nextThumb)) {
      res.status(400).json({ error: 'آدرس تصویر نامعتبر است.' });
      return;
    }
    let nextEmbedId =
      body.embedId !== undefined ? String(body.embedId).trim() : existing.embedId;
    if (body.url !== undefined && body.embedId === undefined) {
      const detected = detectVideoSource(nextUrl);
      nextEmbedId = detected ? detected.embedId : '';
    }

    const nextLicense: LicenseStatus =
      body.licenseStatus && ['pending', 'approved', 'rejected', 'expired'].includes(body.licenseStatus)
        ? body.licenseStatus
        : existing.licenseStatus;

    const updated: VideoItem = {
      ...existing,
      title: body.title !== undefined ? String(body.title).trim().slice(0, 200) : existing.title,
      description:
        body.description !== undefined
          ? String(body.description).trim().slice(0, 1500)
          : existing.description,
      url: nextUrl,
      embedId: nextEmbedId,
      source:
        body.source === 'youtube' ||
        body.source === 'aparat' ||
        body.source === 'direct' ||
        body.source === 'external_embed'
          ? body.source
          : existing.source,
      thumbnail: nextThumb || existing.thumbnail,
      category: body.category !== undefined ? String(body.category).trim() : existing.category,
      archiveCategory:
        body.archiveCategory !== undefined
          ? String(body.archiveCategory).trim()
          : existing.archiveCategory,
      languagePriority:
        body.languagePriority !== undefined
          ? ((Math.min(5, Math.max(1, Number(body.languagePriority) || 1))) as 1 | 2 | 3 | 4 | 5)
          : existing.languagePriority,
      durationSeconds:
        body.durationSeconds !== undefined
          ? Math.max(30, Math.min(8 * 3600, Number(body.durationSeconds) || existing.durationSeconds))
          : existing.durationSeconds,
      creatorName:
        body.creatorName !== undefined ? String(body.creatorName).trim().slice(0, 160) : existing.creatorName,
      creatorUrl:
        body.creatorUrl !== undefined && isSafeHttpUrl(String(body.creatorUrl))
          ? String(body.creatorUrl).trim()
          : existing.creatorUrl,
      licenseStatus: nextLicense,
      licenseNotes:
        body.licenseNotes !== undefined
          ? String(body.licenseNotes).trim().slice(0, 800)
          : existing.licenseNotes,
      publishStatus:
        body.publishStatus &&
        ['pending', 'approved', 'ready', 'live', 'archived', 'disabled'].includes(body.publishStatus)
          ? body.publishStatus
          : existing.publishStatus,
      allowArchive:
        nextLicense !== 'approved'
          ? false
          : body.allowArchive !== undefined
            ? Boolean(body.allowArchive)
            : existing.allowArchive,
      embedPending: !nextEmbedId,
      sourceRegistryId:
        body.sourceRegistryId !== undefined ? String(body.sourceRegistryId).trim() : existing.sourceRegistryId,
      sourceWebsite:
        body.sourceWebsite !== undefined
          ? String(body.sourceWebsite).trim().slice(0, 120)
          : existing.sourceWebsite,
      country: body.country !== undefined ? String(body.country).trim().slice(0, 80) : existing.country,
      originalLanguage:
        body.originalLanguage !== undefined
          ? String(body.originalLanguage).trim().slice(0, 16)
          : existing.originalLanguage,
      embedStatus:
        body.embedStatus && ['allowed', 'blocked', 'unknown', 'direct_stream'].includes(body.embedStatus)
          ? body.embedStatus
          : existing.embedStatus,
      needsSubtitle:
        body.needsSubtitle !== undefined ? Boolean(body.needsSubtitle) : existing.needsSubtitle,
      subtitleStatus:
        body.subtitleStatus && ['none', 'draft', 'ready', 'not_available'].includes(body.subtitleStatus)
          ? body.subtitleStatus
          : existing.subtitleStatus,
      subtitleVtt:
        body.subtitleVtt !== undefined
          ? String(body.subtitleVtt).slice(0, 80_000)
          : existing.subtitleVtt,
      subtitleUpdatedAt:
        body.subtitleVtt !== undefined ? new Date().toISOString() : existing.subtitleUpdatedAt,
      hasPersianDub:
        body.hasPersianDub !== undefined ? Boolean(body.hasPersianDub) : existing.hasPersianDub,
      dubAudioUrl:
        body.dubAudioUrl !== undefined && isSafeHttpUrl(String(body.dubAudioUrl))
          ? String(body.dubAudioUrl).trim()
          : existing.dubAudioUrl,
    };

    store.videos[idx] = updated;
    saveStore(store);
    res.json({ video: updated });
  });

  app.delete('/api/admin/videos/:id', requireAuth(['super_admin', 'editor']), (req, res) => {
    const store = loadStore();
    const id = req.params.id;
    const before = store.videos.length;
    store.videos = store.videos.filter((v) => v.id !== id);
    if (store.videos.length === before) {
      res.status(404).json({ error: 'برنامه یافت نشد.' });
      return;
    }
    store.scheduleSlots = store.scheduleSlots.filter((s) => s.videoId !== id);
    if (store.network.fallbackVideoId === id) {
      store.network.fallbackVideoId = '';
    }
    saveStore(store);
    res.json({ ok: true });
  });

  // Official Media Search & URL Validation Proxies (only triggered by admin actions)
  app.get('/api/admin/media/search', requireAuth(['super_admin', 'editor']), async (req, res) => {
    const source = req.query.source === 'youtube' ? 'youtube' : 'aparat';
    const q = String(req.query.q ?? '').trim();
    if (!q) {
      res.json({ results: [], configured: true });
      return;
    }
    if (source === 'youtube') {
      res.json({
        results: [],
        configured: false,
        notice:
          'جست‌وجوی مستقیم در YouTube غیرفعال است. برای افزودن ویدئوی YouTube، لینک مستقیم آن را در بخش «ورود دستی لینک مستقیم ویدئو» وارد و اعتبارسنجی کنید.',
      });
      return;
    }
    try {
      const outcome = await searchAparat(q);
      res.json(outcome);
    } catch {
      res.status(502).json({
        results: [],
        configured: true,
        notice: 'در ارتباط با سرویس جست‌وجوی منبع خطا رخ داد. لطفاً لینک مستقیم را بررسی کنید.',
      });
    }
  });

  app.post('/api/admin/media/validate', requireAuth(['super_admin', 'editor']), async (req, res) => {
    const url = String(req.body?.url ?? '').trim();
    const preferredSource =
      req.body?.source === 'youtube' || req.body?.source === 'aparat'
        ? req.body.source
        : undefined;
    const result = await validateVideoUrl(url, preferredSource);
    res.json(result);
  });

  // ------------------ INTERNATIONAL SOURCES & SUBTITLE TRANSLATION ------------------

  app.get('/api/admin/sources', requireAuth(), (_req, res) => {
    const store = loadStore();
    res.json({ sources: store.sources ?? [] });
  });

  app.post('/api/admin/sources', requireAuth(['super_admin', 'editor']), (req, res) => {
    const body = req.body ?? {};
    const name = String(body.name ?? '').trim();
    const websiteUrl = String(body.websiteUrl ?? '').trim();
    if (!name || !websiteUrl || !isSafeHttpUrl(websiteUrl)) {
      res.status(400).json({ error: 'نام منبع و آدرس معتبر HTTP/HTTPS الزامی هستند.' });
      return;
    }
    const validTypes: SourceType[] = [
      'youtube_channel',
      'aparat_channel',
      'university',
      'institute',
      'museum',
      'research_center',
      'mining_agency',
      'documentary_network',
      'open_repository',
    ];
    const type: SourceType = validTypes.includes(body.type) ? body.type : 'institute';
    const licensePolicy: InternationalSource['licensePolicy'] = [
      'public_domain',
      'cc_by',
      'written_permission',
      'requires_review',
    ].includes(body.licensePolicy)
      ? body.licensePolicy
      : 'requires_review';
    const embedPolicy: EmbedStatus = ['allowed', 'blocked', 'unknown', 'direct_stream'].includes(
      body.embedPolicy,
    )
      ? body.embedPolicy
      : 'unknown';

    const source: InternationalSource = {
      id: createId('src'),
      name: name.slice(0, 160),
      type,
      websiteUrl,
      country: String(body.country ?? 'بین‌المللی').trim().slice(0, 80),
      defaultLanguage: String(body.defaultLanguage ?? 'en').trim().slice(0, 16),
      defaultCategory: String(body.defaultCategory ?? 'زمین‌شناسی عمومی').trim(),
      licensePolicy,
      embedPolicy,
      active: Boolean(body.active ?? true),
      notes: String(body.notes ?? '').trim().slice(0, 600),
      createdAt: new Date().toISOString(),
    };
    const store = loadStore();
    store.sources = [source, ...(store.sources ?? [])];
    saveStore(store);
    res.status(201).json({ source });
  });

  app.patch('/api/admin/sources/:id', requireAuth(['super_admin', 'editor']), (req, res) => {
    const store = loadStore();
    const target = (store.sources ?? []).find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'منبع یافت نشد.' });
      return;
    }
    const body = req.body ?? {};
    if (body.active !== undefined) target.active = Boolean(body.active);
    if (body.embedPolicy && ['allowed', 'blocked', 'unknown', 'direct_stream'].includes(body.embedPolicy)) {
      target.embedPolicy = body.embedPolicy;
    }
    if (
      body.licensePolicy &&
      ['public_domain', 'cc_by', 'written_permission', 'requires_review'].includes(body.licensePolicy)
    ) {
      target.licensePolicy = body.licensePolicy;
    }
    if (body.notes !== undefined) target.notes = String(body.notes).trim().slice(0, 600);
    saveStore(store);
    res.json({ source: target });
  });

  app.delete('/api/admin/sources/:id', requireAuth(['super_admin', 'editor']), (req, res) => {
    const store = loadStore();
    store.sources = (store.sources ?? []).filter((s) => s.id !== req.params.id);
    saveStore(store);
    res.json({ ok: true });
  });

  app.post('/api/admin/sources/check', requireAuth(['super_admin', 'editor']), async (req, res) => {
    const url = String(req.body?.url ?? '').trim();
    if (!url) {
      res.status(400).json({ error: 'آدرس HTTPS برای بررسی الزامی است.' });
      return;
    }
    const result = await checkExternalEmbedUrl(url);
    res.json(result);
  });

  app.get('/api/admin/sources/discover', requireAuth(['super_admin', 'editor']), async (req, res) => {
    const q = String(req.query.q ?? 'geology volcano earthquake').trim();
    const outcome = await discoverOpenGeologyVideos(q);
    res.json(outcome);
  });

  app.post('/api/admin/subtitles/translate', requireAuth(['super_admin', 'editor']), async (req, res) => {
    try {
      const sourceSubtitles = String(req.body?.sourceSubtitles ?? '');
      const sourceLanguage = String(req.body?.sourceLanguage ?? 'en');
      const videoTitle = String(req.body?.videoTitle ?? '');
      const videoId = req.body?.videoId ? String(req.body.videoId) : '';

      const result = await translateSubtitlesToPersian({
        sourceSubtitles,
        sourceLanguage,
        videoTitle,
      });

      if (videoId) {
        const store = loadStore();
        const target = store.videos.find((v) => v.id === videoId);
        if (target) {
          const srcCues = parseVttToCues(sourceSubtitles);
          const faCues = parseVttToCues(result.vtt);
          target.subtitleVtt = result.vtt;
          if (srcCues.length > 0 && srcCues.length === faCues.length) {
            const biBody = faCues
              .map((c, idx) => {
                const en = srcCues[idx]?.text?.replace(/\s+/g, ' ').trim();
                const startFmt = new Date(c.start * 1000).toISOString().slice(11, 23);
                const endFmt = new Date(c.end * 1000).toISOString().slice(11, 23);
                return `${startFmt} --> ${endFmt}\n${c.text}${en ? `\n⟨EN⟩ ${en}` : ''}`;
              })
              .join('\n\n');
            target.subtitleBilingualVtt = biBody ? `WEBVTT\n\n${biBody}` : result.vtt;
          } else {
            target.subtitleBilingualVtt = result.vtt;
          }
          target.subtitleStatus = 'ready';
          target.subtitleUpdatedAt = new Date().toISOString();
          target.needsSubtitle = true;
          saveStore(store);
        }
      }

      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'ترجمه علمی زیرنویس ناموفق بود.',
      });
    }
  });

  app.post('/api/admin/subtitles/auto-generate', requireAuth(['super_admin', 'editor']), (req, res) => {
    const videoId = String(req.body?.videoId ?? '').trim();
    const force = Boolean(req.body?.force);
    if (!videoId) {
      res.status(400).json({ error: 'شناسه برنامه الزامی است.' });
      return;
    }
    const store = loadStore();
    const video = store.videos.find((v) => v.id === videoId);
    if (!video) {
      res.status(404).json({ error: 'برنامه یافت نشد.' });
      return;
    }
    if (video.source !== 'direct') {
      res.status(400).json({
        error: 'تولید خودکار زیرنویس از صدا فقط برای ویدئوهای استریم مستقیم HTTPS پشتیبانی می‌شود.',
      });
      return;
    }
    if (!process.env.GEMINI_API_KEY?.trim()) {
      res.status(503).json({ error: 'سرویس تولید زیرنویس روی سرور فعال نیست.' });
      return;
    }
    const started = startAutoSubtitleJob(video.id, 0, force);
    res.json({
      ok: true,
      started,
      generating: subtitleJobs.has(video.id),
      message: started
        ? 'فرآیند تولید خودکار زیرنویس فارسی در پس‌زمینه آغاز شد و به‌محض آماده‌سازی روی پخش زنده فعال می‌شود.'
        : 'زیرنویس این برنامه پیش‌تر تولید شده یا هم‌اکنون در حال پردازش است.',
    });
  });

  // ------------------ SCHEDULED PROGRAM DISCOVERY («کشف برنامه‌های جدید») ------------------

  let discoveryRunning = false;

  app.get('/api/admin/discovery', requireAuth(), (_req, res) => {
    const store = loadStore();
    res.json({
      candidates: store.discoveredCandidates ?? [],
      state: store.discoveryState,
      running: discoveryRunning,
    });
  });

  app.post('/api/admin/discovery/run', requireAuth(['super_admin', 'editor']), async (_req, res) => {
    if (discoveryRunning) {
      res.status(409).json({ error: 'فرآیند بررسی منابع هم‌اکنون در حال اجرا است.' });
      return;
    }
    discoveryRunning = true;
    try {
      const store = loadStore();
      const outcome = await runGeologyDiscoveryScan({
        existingVideos: store.videos,
        existingCandidates: store.discoveredCandidates ?? [],
        intervalHours: store.discoveryState?.intervalHours ?? 24,
      });
      store.discoveredCandidates = [...outcome.newCandidates, ...(store.discoveredCandidates ?? [])].slice(0, 200);
      store.discoveryState = outcome.state;
      saveStore(store);
      res.json({
        ok: true,
        addedCount: outcome.newCandidates.length,
        candidates: store.discoveredCandidates,
        state: store.discoveryState,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'اجرای کشف برنامه‌های جدید ناموفق بود.',
      });
    } finally {
      discoveryRunning = false;
    }
  });

  app.post('/api/admin/discovery/:id/approve', requireAuth(['super_admin', 'editor']), (req, res) => {
    const store = loadStore();
    const cand = (store.discoveredCandidates ?? []).find((c) => c.id === req.params.id);
    if (!cand) {
      res.status(404).json({ error: 'پیشنهاد یافت نشد.' });
      return;
    }
    const licenseApproved = Boolean(req.body?.licenseApproved);
    const licenseNotes = String(req.body?.licenseNotes ?? '').trim();

    if (cand.source === 'youtube' && licenseApproved && !licenseNotes) {
      res.status(400).json({
        error: 'برای تأیید مجوز بازپخش ویدئوهای YouTube، ثبت توضیح/مرجع مجوز الزامی است (صرف امکان Embed مجوز بازپخش نیست).',
      });
      return;
    }

    const exists = store.videos.some((v) => v.url === cand.url || (cand.embedId && v.embedId === cand.embedId));
    if (!exists) {
      const created: VideoItem = {
        id: createId('vid'),
        title: cand.title,
        description: cand.description,
        url: cand.url,
        embedId: cand.embedId || cand.url,
        source: cand.source,
        thumbnail: cand.thumbnail || '/src/assets/images/geo_alborz_strata_1798225239882.jpg',
        category: cand.category,
        archiveCategory: cand.archiveCategory,
        languagePriority: cand.detectedLanguage === 'fa' ? 1 : 5,
        durationSeconds: cand.durationSeconds > 0 ? cand.durationSeconds : 1800,
        creatorName: cand.sourceName,
        creatorUrl: cand.sourceWebsite,
        licenseStatus: licenseApproved ? 'approved' : 'pending',
        licenseNotes:
          licenseNotes ||
          cand.licenseHint ||
          'افزوده‌شده از بخش کشف برنامه‌ها — پیش از پخش عمومی مجوز بازپخش بررسی شود.',
        createdAt: new Date().toISOString(),
        publishStatus: licenseApproved ? 'ready' : 'pending',
        allowArchive: licenseApproved,
        embedPending: false,
        sourceRegistryId: cand.sourceId,
        sourceWebsite: cand.sourceWebsite,
        country: cand.country,
        originalLanguage: cand.detectedLanguage,
        embedStatus: cand.embedStatus,
        needsSubtitle: cand.detectedLanguage !== 'fa',
        subtitleStatus: 'none',
      };
      store.videos = [created, ...store.videos];
    }

    cand.status = 'approved';
    cand.updatedAt = new Date().toISOString();
    saveStore(store);
    res.json({ ok: true, candidate: cand });
  });

  app.post('/api/admin/discovery/:id/reject', requireAuth(['super_admin', 'editor']), (req, res) => {
    const store = loadStore();
    const cand = (store.discoveredCandidates ?? []).find((c) => c.id === req.params.id);
    if (!cand) {
      res.status(404).json({ error: 'پیشنهاد یافت نشد.' });
      return;
    }
    cand.status = 'rejected';
    cand.updatedAt = new Date().toISOString();
    saveStore(store);
    res.json({ ok: true, candidate: cand });
  });

  // Schedule Management
  app.get('/api/admin/schedule', requireAuth(), (_req, res) => {
    const store = loadStore();
    res.json({ slots: store.scheduleSlots });
  });

  app.post('/api/admin/schedule/generate', requireAuth(['super_admin', 'scheduler']), (req, res) => {
    const store = loadStore();
    const mode = req.body?.mode === 'day' ? 'day' : 'week';
    const dayOfWeek = Math.min(6, Math.max(0, Number(req.body?.dayOfWeek ?? 6)));
    const strictDedicated = Boolean(store.network.strictDedicatedPlayer ?? true);

    if (mode === 'day') {
      const generated = buildSmartDaySchedule(store.videos, dayOfWeek, dayOfWeek * 4, strictDedicated);
      store.scheduleSlots = [
        ...store.scheduleSlots.filter((s) => s.isSpecial || s.dayOfWeek !== dayOfWeek),
        ...generated,
      ];
      saveStore(store);
      res.json({ ok: true, generatedCount: generated.length, mode: 'day' });
      return;
    }

    const specialSlots = store.scheduleSlots.filter((s) => s.isSpecial);
    const weekSlots: ScheduleSlot[] = [];
    for (let d = 0; d < 7; d++) {
      weekSlots.push(...buildSmartDaySchedule(store.videos, d, d * 4, strictDedicated));
    }
    store.scheduleSlots = [...specialSlots, ...weekSlots];
    saveStore(store);
    res.json({ ok: true, generatedCount: weekSlots.length, mode: 'week' });
  });

  app.post('/api/admin/schedule', requireAuth(['super_admin', 'scheduler']), (req, res) => {
    const store = loadStore();
    const body = req.body ?? {};
    const videoId = String(body.videoId ?? '').trim();
    const video = store.videos.find((v) => v.id === videoId);
    if (!video) {
      res.status(404).json({ error: 'ویدئوی انتخاب‌شده یافت نشد.' });
      return;
    }
    if (video.licenseStatus !== 'approved') {
      res.status(400).json({
        error: 'فقط ویدئوهای دارای مجوز بازپخش تأییدشده مجاز به ورود به جدول پخش عمومی هستند.',
      });
      return;
    }

    const isSpecial = Boolean(body.isSpecial);
    const specialDate = isSpecial ? String(body.specialDate ?? '').trim() : undefined;
    if (isSpecial && !/^\d{4}-\d{2}-\d{2}$/.test(specialDate ?? '')) {
      res.status(400).json({ error: 'فرمت تاریخ ویژه باید YYYY-MM-DD باشد.' });
      return;
    }
    const dayOfWeek = Math.min(6, Math.max(0, Number(body.dayOfWeek ?? 0)));
    const startMinute = Math.floor(Number(body.startMinute ?? 0));
    if (startMinute < 0 || startMinute >= 1440) {
      res.status(400).json({
        error: 'ساعت شروع باید در بازه ۲۴ ساعته (۰۰:۰۰ تا ۲۳:۵۹) باشد.',
      });
      return;
    }
    const durationSeconds = Math.max(
      60,
      Math.min(6 * 3600, Number(body.durationSeconds ?? video.durationSeconds) || video.durationSeconds),
    );
    if (startMinute * 60 + durationSeconds > 1440 * 60) {
      res.status(400).json({
        error: 'پایان برنامه در جدول روزانه نباید از ساعت ۲۴:۰۰ عبور کند.',
      });
      return;
    }

    const overlap = hasScheduleOverlap(store.scheduleSlots, {
      dayOfWeek,
      isSpecial,
      specialDate,
      startMinute,
      durationSeconds,
    });
    if (overlap) {
      res.status(409).json({
        error: 'تداخل زمانی با یکی از برنامه‌های موجود در این روز وجود دارد.',
      });
      return;
    }

    const slot: ScheduleSlot = {
      id: createId('slot'),
      dayOfWeek,
      isSpecial,
      specialDate,
      startMinute,
      durationSeconds,
      videoId,
      order: Number(body.order ?? startMinute),
      fallbackVideoId: body.fallbackVideoId ? String(body.fallbackVideoId) : undefined,
    };

    store.scheduleSlots.push(slot);
    saveStore(store);
    res.status(201).json({ slot });
  });

  app.patch('/api/admin/schedule/:id', requireAuth(['super_admin', 'scheduler']), (req, res) => {
    const store = loadStore();
    const idx = store.scheduleSlots.findIndex((s) => s.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'اسلات پخش یافت نشد.' });
      return;
    }
    const existing = store.scheduleSlots[idx];
    const body = req.body ?? {};
    const videoId = body.videoId !== undefined ? String(body.videoId) : existing.videoId;
    const video = store.videos.find((v) => v.id === videoId);
    if (!video || video.licenseStatus !== 'approved') {
      res.status(400).json({ error: 'برنامه جایگزین باید دارای مجوز بازپخش تأییدشده باشد.' });
      return;
    }

    const startMinute =
      body.startMinute !== undefined ? Math.floor(Number(body.startMinute)) : existing.startMinute;
    const durationSeconds =
      body.durationSeconds !== undefined
        ? Math.max(60, Math.min(6 * 3600, Number(body.durationSeconds)))
        : existing.durationSeconds;

    if (startMinute < 0 || startMinute * 60 + durationSeconds > 1440 * 60) {
      res.status(400).json({ error: 'زمان‌بندی باید در بازه ۲۴ ساعته (۰۰:۰۰ تا ۲۴:۰۰) باشد.' });
      return;
    }

    const overlap = hasScheduleOverlap(store.scheduleSlots, {
      id: existing.id,
      dayOfWeek: existing.dayOfWeek,
      isSpecial: existing.isSpecial,
      specialDate: existing.specialDate,
      startMinute,
      durationSeconds,
    });
    if (overlap) {
      res.status(409).json({ error: 'تداخل زمانی با یکی از برنامه‌های موجود وجود دارد.' });
      return;
    }

    const updated: ScheduleSlot = {
      ...existing,
      videoId,
      startMinute,
      durationSeconds,
      order: body.order !== undefined ? Number(body.order) : existing.order,
      fallbackVideoId:
        body.fallbackVideoId !== undefined ? String(body.fallbackVideoId) : existing.fallbackVideoId,
    };
    store.scheduleSlots[idx] = updated;
    saveStore(store);
    res.json({ slot: updated });
  });

  app.delete('/api/admin/schedule/:id', requireAuth(['super_admin', 'scheduler']), (req, res) => {
    const store = loadStore();
    const before = store.scheduleSlots.length;
    store.scheduleSlots = store.scheduleSlots.filter((s) => s.id !== req.params.id);
    if (store.scheduleSlots.length === before) {
      res.status(404).json({ error: 'آیتم جدول پخش یافت نشد.' });
      return;
    }
    saveStore(store);
    res.json({ ok: true });
  });

  app.post('/api/admin/schedule/copy-day', requireAuth(['super_admin', 'scheduler']), (req, res) => {
    const store = loadStore();
    const fromDay = Math.min(6, Math.max(0, Number(req.body?.fromDay ?? 0)));
    const toDay = Math.min(6, Math.max(0, Number(req.body?.toDay ?? 1)));
    if (fromDay === toDay) {
      res.status(400).json({ error: 'روز مبدا و مقصد نباید یکسان باشند.' });
      return;
    }
    const source = store.scheduleSlots.filter((s) => !s.isSpecial && s.dayOfWeek === fromDay);
    store.scheduleSlots = store.scheduleSlots.filter((s) => s.isSpecial || s.dayOfWeek !== toDay);
    const cloned = source.map((s) => ({
      ...s,
      id: createId('slot'),
      dayOfWeek: toDay,
    }));
    store.scheduleSlots.push(...cloned);
    saveStore(store);
    res.json({ copied: cloned.length });
  });

  // Network Control Settings
  app.patch('/api/admin/network', requireAuth(['super_admin']), (req, res) => {
    const store = loadStore();
    const body = req.body ?? {};
    if (body.logoDataUrl !== undefined && !isSafeImageRef(String(body.logoDataUrl))) {
      res.status(400).json({ error: 'فرمت تصویر لوگو مجاز نیست یا حجم آن بیش از حد است.' });
      return;
    }
    if (body.hlsUrl !== undefined && body.hlsUrl !== '' && !isSafeHttpUrl(String(body.hlsUrl))) {
      res.status(400).json({ error: 'آدرس استریم HLS نامعتبر است.' });
      return;
    }

    store.network = {
      ...store.network,
      emergencyStop:
        body.emergencyStop !== undefined ? Boolean(body.emergencyStop) : store.network.emergencyStop,
      emergencyMessage:
        body.emergencyMessage !== undefined
          ? String(body.emergencyMessage).trim().slice(0, 400)
          : store.network.emergencyMessage,
      offAirHeadline:
        body.offAirHeadline !== undefined
          ? String(body.offAirHeadline).trim().slice(0, 200)
          : store.network.offAirHeadline,
      offAirSubtitle:
        body.offAirSubtitle !== undefined
          ? String(body.offAirSubtitle).trim().slice(0, 200)
          : store.network.offAirSubtitle,
      offAirNotice:
        body.offAirNotice !== undefined
          ? String(body.offAirNotice).trim().slice(0, 400)
          : store.network.offAirNotice,
      fallbackPolicy:
        body.fallbackPolicy === 'show_error' || body.fallbackPolicy === 'play_fallback'
          ? body.fallbackPolicy
          : store.network.fallbackPolicy,
      fallbackVideoId:
        body.fallbackVideoId !== undefined
          ? String(body.fallbackVideoId)
          : store.network.fallbackVideoId,
      logoDataUrl:
        body.logoDataUrl !== undefined ? String(body.logoDataUrl) : store.network.logoDataUrl,
      streamMode:
        body.streamMode === 'external_hls' || body.streamMode === 'embed_sync'
          ? body.streamMode
          : store.network.streamMode,
      hlsUrl: body.hlsUrl !== undefined ? String(body.hlsUrl).trim() : store.network.hlsUrl,
      strictDedicatedPlayer:
        typeof body.strictDedicatedPlayer === 'boolean'
          ? body.strictDedicatedPlayer
          : store.network.strictDedicatedPlayer,
    };
    saveStore(store);
    res.json({ network: store.network });
  });

  app.post('/api/admin/errors/:id/resolve', requireAuth(['super_admin', 'scheduler']), (req, res) => {
    const store = loadStore();
    const target = store.errorLogs.find((e) => e.id === req.params.id);
    if (target) {
      target.resolved = true;
      saveStore(store);
    }
    res.json({ ok: true });
  });

  // Admin Users Management (super_admin only)
  app.get('/api/admin/users', requireAuth(['super_admin']), (_req, res) => {
    const store = loadStore();
    res.json({ users: store.adminUsers.map(toPublicAdminUser) });
  });

  app.post('/api/admin/users', requireAuth(['super_admin']), (req, res) => {
    const store = loadStore();
    const username = String(req.body?.username ?? '').trim().toLowerCase();
    const displayName = String(req.body?.displayName ?? '').trim();
    const password = String(req.body?.password ?? '');
    const role: AdminRole = ['super_admin', 'editor', 'scheduler'].includes(req.body?.role)
      ? req.body.role
      : 'editor';

    if (username.length < 3 || !/^[a-z0-9._-]+$/.test(username)) {
      res.status(400).json({ error: 'نام کاربری باید حداقل ۳ نویسه انگلیسی یا عدد باشد.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'رمز عبور باید حداقل ۸ نویسه باشد.' });
      return;
    }
    if (store.adminUsers.some((u) => u.username === username)) {
      res.status(409).json({ error: 'این نام کاربری قبلاً ثبت شده است.' });
      return;
    }
    const { hash, salt } = hashPassword(password);
    const created = {
      id: createId('usr'),
      username,
      displayName: displayName || username,
      role,
      active: true,
      passwordHash: hash,
      salt,
      createdAt: new Date().toISOString(),
    };
    store.adminUsers.push(created);
    saveStore(store);
    res.status(201).json({ user: toPublicAdminUser(created) });
  });

  app.patch('/api/admin/users/:id', requireAuth(['super_admin']), (req, res) => {
    const store = loadStore();
    const user = store.adminUsers.find((u) => u.id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'کاربر یافت نشد.' });
      return;
    }
    if (req.body?.role && ['super_admin', 'editor', 'scheduler'].includes(req.body.role)) {
      user.role = req.body.role;
    }
    if (req.body?.active !== undefined) {
      user.active = Boolean(req.body.active);
    }
    if (req.body?.displayName !== undefined) {
      user.displayName = String(req.body.displayName).trim().slice(0, 100);
    }
    if (req.body?.newPassword) {
      const pw = String(req.body.newPassword);
      if (pw.length < 8) {
        res.status(400).json({ error: 'رمز عبور جدید باید حداقل ۸ نویسه باشد.' });
        return;
      }
      const { hash, salt } = hashPassword(pw);
      user.passwordHash = hash;
      user.salt = salt;
    }
    saveStore(store);
    res.json({ user: toPublicAdminUser(user) });
  });

  app.delete('/api/admin/users/:id', requireAuth(['super_admin']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    if (req.adminSession?.userId === req.params.id) {
      res.status(400).json({ error: 'نمی‌توانید حساب کاربری فعال خودتان را حذف کنید.' });
      return;
    }
    store.adminUsers = store.adminUsers.filter((u) => u.id !== req.params.id);
    saveStore(store);
    res.json({ ok: true });
  });

  // ------------------ FRONTEND STATIC / VITE MIDDLEWARE ------------------

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found' });
        return;
      }
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`IKIU GeoTV server listening on http://localhost:${PORT}`);
  });

  // Background scheduled discovery (runs only if interval has elapsed; never triggered per viewer visit)
  setInterval(() => {
    if (discoveryRunning) return;
    const store = loadStore();
    const intervalMs = Math.max(6, store.discoveryState?.intervalHours ?? 24) * 3600 * 1000;
    const lastMs = store.discoveryState?.lastRunAt ? Date.parse(store.discoveryState.lastRunAt) : 0;
    if (Date.now() - lastMs < intervalMs) return;

    discoveryRunning = true;
    void runGeologyDiscoveryScan({
      existingVideos: store.videos,
      existingCandidates: store.discoveredCandidates ?? [],
      intervalHours: store.discoveryState?.intervalHours ?? 24,
    })
      .then((outcome) => {
        const latest = loadStore();
        latest.discoveredCandidates = [
          ...outcome.newCandidates,
          ...(latest.discoveredCandidates ?? []),
        ].slice(0, 200);
        latest.discoveryState = outcome.state;
        saveStore(latest);
      })
      .catch(() => {
        // Keep silent; admin can inspect status and retry manually
      })
      .finally(() => {
        discoveryRunning = false;
      });
  }, 60 * 60 * 1000);

  // Background automatic Persian pre-translator: translates active & upcoming scheduled programs ahead of airtime
  const runNextSubtitleWarmup = () => {
    if (!process.env.GEMINI_API_KEY?.trim() || subtitleJobs.size >= 2) return;
    const store = loadStore();
    const state = computeBroadcastState(
      Date.now(),
      store.videos,
      store.scheduleSlots,
      store.network,
    );
    if (state.isOffAir || state.isEmergencyStopped) return;

    const candidates: Array<{ video: VideoItem; offset: number }> = [];
    if (state.currentVideo) {
      candidates.push({ video: state.currentVideo, offset: state.elapsedSeconds });
    }
    if (state.nextVideo) {
      candidates.push({ video: state.nextVideo, offset: 0 });
    }
    for (const slot of state.todaySchedule) {
      if (slot.status === 'upcoming') {
        candidates.push({ video: slot.video, offset: 0 });
      }
    }

    for (const c of candidates) {
      if (subtitleJobs.size >= 2) break;
      if (subtitleJobs.has(c.video.id)) continue;
      if (
        c.video.source === 'direct' &&
        c.video.originalLanguage !== 'fa' &&
        c.video.subtitleStatus !== 'ready' &&
        c.video.subtitleStatus !== 'not_available'
      ) {
        startAutoSubtitleJob(c.video.id, c.offset, false);
      }
    }
  };
  setTimeout(runNextSubtitleWarmup, 3_000);
  setInterval(runNextSubtitleWarmup, 30_000);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
