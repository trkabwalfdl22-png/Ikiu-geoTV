import { GoogleGenAI } from '@google/genai';
import { execFile } from 'child_process';
import dns from 'dns/promises';
import fs from 'fs';
import { createWriteStream } from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { promisify } from 'util';
import type {
  ExternalEmbedCheckResult,
  MediaSearchResult,
  ScientificGlossaryTerm,
  VideoItem,
} from '../shared/types.ts';
import { normalizeToWebVtt, parseVttToCues } from '../shared/subtitles.ts';

const execFileAsync = promisify(execFile);

const WIKIMEDIA_USER_AGENT = 'IKIU-GeoTV/1.0 (Academic Geology Television; educational use)';

let cachedFastTextAi: { key: string; client: GoogleGenAI } | null = null;
function getFastTextAi(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('سرویس ترجمه علمی در دسترس نیست (GEMINI_API_KEY روی سرور تنظیم نشده است).');
  }
  if (!cachedFastTextAi || cachedFastTextAi.key !== apiKey) {
    cachedFastTextAi = {
      key: apiKey,
      client: new GoogleGenAI({
        apiKey,
        httpOptions: {
          timeout: 60_000,
          headers: { 'User-Agent': 'aistudio-build' },
        },
      }),
    };
  }
  return cachedFastTextAi.client;
}

let cachedAudioAi: { key: string; client: GoogleGenAI } | null = null;
function getAudioAi(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('سرویس دوبله صوتی روی سرور تنظیم نشده است.');
  }
  if (!cachedAudioAi || cachedAudioAi.key !== apiKey) {
    cachedAudioAi = {
      key: apiKey,
      client: new GoogleGenAI({
        apiKey,
        apiVersion: 'v1beta',
        httpOptions: {
          timeout: 22_000,
          headers: { 'User-Agent': 'aistudio-build' },
        },
      }),
    };
  }
  return cachedAudioAi.client;
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const low = ip.toLowerCase();
    return low === '::1' || low.startsWith('fc') || low.startsWith('fd') || low.startsWith('fe80');
  }
  return true;
}

async function assertPublicHttpsUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'https:') {
    throw new Error('فقط آدرس‌های امن HTTPS قابل بررسی هستند.');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local')) {
    throw new Error('بررسی آدرس‌های داخلی مجاز نیست.');
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('آدرس IP داخلی مجاز نیست.');
    return parsed;
  }
  const addrs = await dns.lookup(host, { all: true });
  for (const addr of addrs) {
    if (isPrivateIp(addr.address)) {
      throw new Error('آدرس مقصد به شبکه داخلی اشاره دارد و بررسی آن مسدود است.');
    }
  }
  return parsed;
}

/**
 * Checks whether an external HTTPS website or video URL allows framing (Embed)
 * or serves a direct video stream. Strictly honors X-Frame-Options and CSP
 * frame-ancestors headers — never attempts to bypass embedding restrictions.
 */
export async function checkExternalEmbedUrl(rawUrl: string): Promise<ExternalEmbedCheckResult> {
  let safeUrl: URL;
  try {
    safeUrl = await assertPublicHttpsUrl(rawUrl);
  } catch (err) {
    return {
      url: rawUrl,
      reachable: false,
      embedStatus: 'blocked',
      notes: err instanceof Error ? err.message : 'آدرس نامعتبر است.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(safeUrl.toString(), {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'IKIU-GeoTV/1.0' },
    });

    const contentType = res.headers.get('content-type') || '';
    const xFrame = (res.headers.get('x-frame-options') || '').toUpperCase();
    const csp = (res.headers.get('content-security-policy') || '').toLowerCase();

    if (/^video\/(mp4|webm|ogg)|mpegurl/i.test(contentType)) {
      return {
        url: safeUrl.toString(),
        reachable: res.ok,
        httpStatus: res.status,
        contentType,
        embedStatus: 'direct_stream',
        notes: 'استریم مستقیم ویدئو شناسایی شد و از کنترل اختصاصی کامل IKIU GeoTV و زیرنویس فارسی پشتیبانی می‌کند.',
      };
    }

    const frameAncestorsMatch = csp.match(/frame-ancestors\s+([^;]+)/);
    const frameAncestors = frameAncestorsMatch?.[1]?.trim() || '';
    const blockedByXFrame = xFrame.includes('DENY') || xFrame.includes('SAMEORIGIN');
    const blockedByCsp =
      Boolean(frameAncestors) &&
      (frameAncestors === "'none'" ||
        frameAncestors === "'self'" ||
        (!frameAncestors.includes('*') && !frameAncestors.includes('https:')));

    if (blockedByXFrame || blockedByCsp) {
      return {
        url: safeUrl.toString(),
        reachable: res.ok,
        httpStatus: res.status,
        contentType,
        embedStatus: 'blocked',
        xFrameOptions: xFrame || undefined,
        cspFrameAncestors: frameAncestors || undefined,
        notes:
          'این وب‌سایت امکان Embed را در سایت‌های دیگر مسدود کرده است. محدودیت آن دور زده نمی‌شود؛ فقط در صورت دریافت مجوز و لینک استریم مستقیم قانونی قابل پخش است.',
      };
    }

    if (!res.ok) {
      return {
        url: safeUrl.toString(),
        reachable: false,
        httpStatus: res.status,
        contentType,
        embedStatus: 'unknown',
        notes: `پاسخ سرور مقصد: HTTP ${res.status}. امکان پخش هنوز تأیید نشده است.`,
      };
    }

    return {
      url: safeUrl.toString(),
      reachable: true,
      httpStatus: res.status,
      contentType,
      embedStatus: 'allowed',
      xFrameOptions: xFrame || undefined,
      cspFrameAncestors: frameAncestors || undefined,
      notes: 'هدر مسدودکننده Embed شناسایی نشد. لطفاً مجوز بازپخش را پیش از افزودن به جدول پخش بررسی و ثبت کنید.',
    };
  } catch {
    return {
      url: safeUrl.toString(),
      reachable: false,
      embedStatus: 'unknown',
      notes: 'ارتباط با وب‌سایت مقصد برقرار نشد یا درخواست با محدودیت زمانی مواجه شد.',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Discovers real, openly licensed (Public Domain / CC-BY) international geology videos
 * from Wikimedia Commons official MediaWiki API (NASA, NOAA, USGS, universities).
 */
export async function discoverOpenGeologyVideos(query: string): Promise<{
  results: MediaSearchResult[];
  notice?: string;
}> {
  const q = query.trim() || 'geology volcano earthquake';
  const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=12&gsrsearch=${encodeURIComponent(
    `${q} filetype:video`,
  )}&prop=imageinfo&iiprop=url|size|mime|extmetadata&format=json`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(apiUrl, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'IKIU-GeoTV/1.0',
      },
    });
    if (!res.ok) {
      return {
        results: [],
        notice: `پاسخ Wikimedia Commons: HTTP ${res.status}`,
      };
    }
    const json = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            imageinfo?: Array<{
              url?: string;
              mime?: string;
              duration?: number;
              extmetadata?: {
                LicenseShortName?: { value?: string };
                Artist?: { value?: string };
                ImageDescription?: { value?: string };
              };
            }>;
          }
        >;
      };
    };

    const pages = Object.values(json.query?.pages || {});
    const results: MediaSearchResult[] = [];
    for (const p of pages) {
      const info = p.imageinfo?.[0];
      if (!info?.url || !/video\/(webm|mp4)/i.test(info.mime || '')) continue;
      const cleanUrl = info.url.split('?')[0];
      const title = (p.title || '').replace(/^File:/, '').replace(/\.(webm|mp4)$/i, '');
      const author = (info.extmetadata?.Artist?.value || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120);
      const description = (info.extmetadata?.ImageDescription?.value || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 320);
      const license = info.extmetadata?.LicenseShortName?.value || 'Open License';

      results.push({
        id: cleanUrl,
        source: 'direct',
        title,
        description,
        thumbnail: '/src/assets/images/geo_alborz_strata_1798225239882.jpg',
        channelName: author || 'Wikimedia Commons',
        channelUrl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(p.title || '')}`,
        url: cleanUrl,
        durationSeconds: Math.max(30, Math.round(Number(info.duration || 60))),
        embeddable: true,
        license,
        country: 'بین‌المللی',
        originalLanguage: 'en',
      });
    }

    return {
      results,
      notice:
        results.length === 0
          ? 'ویدئوی مستقیم MP4/WebM مطابق این جست‌وجو در مخزن باز Wikimedia Commons یافت نشد.'
          : undefined,
    };
  } catch {
    return {
      results: [],
      notice: 'در ارتباط با API مخزن باز Wikimedia Commons خطا رخ داد.',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Translates foreign-language SRT/VTT geology subtitles into accurate scientific Persian WebVTT
 * using server-side Gemini (@google/genai Interactions API). Preserves exact timestamps and
 * scientific terminology for geology, mineralogy, mining, tectonics, and paleontology.
 */
export async function translateSubtitlesToPersian(params: {
  sourceSubtitles: string;
  sourceLanguage?: string;
  videoTitle?: string;
}): Promise<{ vtt: string; model: string }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('سرویس ترجمه علمی در دسترس نیست (متغیر GEMINI_API_KEY روی سرور تنظیم نشده است).');
  }

  const trimmed = params.sourceSubtitles.trim();
  if (!trimmed) {
    throw new Error('متن زیرنویس مبدأ (SRT یا WebVTT) خالی است.');
  }
  if (trimmed.length > 60_000) {
    throw new Error('حجم فایل زیرنویس بیش از حد مجاز است (حداکثر ۶۰ هزار نویسه در هر نوبت).');
  }

  const ai = getFastTextAi();

  const model = 'gemini-3.5-flash-lite';
  const interaction = await ai.interactions.create({
    model,
    store: false,
    system_instruction:
      'You are an expert Persian scientific translator specializing in geology and earth sciences. Translate the provided SRT/WebVTT subtitles into accurate, natural, broadcast-quality Persian (Farsi). STRICT RULES: (1) Preserve every single timestamp range EXACTLY as given, outputting valid WebVTT format starting with "WEBVTT". (2) Do NOT drop, merge, or renumber cue timing lines. (3) ALWAYS use these exact academic Persian geology terms: Economic Geology -> زمین‌شناسی اقتصادی, Mineral Exploration -> اکتشاف ذخایر معدنی, Petrology -> سنگ‌شناسی, Mineralogy -> کانی‌شناسی, Paleontology -> دیرینه‌شناسی, Structural Geology -> زمین‌شناسی ساختمانی, Tectonics -> زمین‌ساخت (تکتونیک), Geophysics -> ژئوفیزیک, Geochemistry -> ژئوشیمی, Sedimentology -> رسوب‌شناسی, Stratigraphy -> چینه‌شناسی, Volcanology -> آتشفشان‌شناسی, plate tectonics -> زمین‌ساخت ورقه‌ای, subduction -> فرورانش, magma chamber -> آشیانه ماگمایی, pyroclastic -> آذرآواری, porphyry copper -> مس پورفیری, anticline -> تاقدیس, fault -> گسل, epicentre -> رومرکز, seismic wave -> موج لرزه‌ای. (4) NEVER literally mistranslate official names of minerals, rocks, fossils, species, or geological formations (e.g., Quartz -> کوارتز, Olivine -> الیوین, Gypsum -> ژیپس / گچ, Anthracite -> آنتراسیت, Ammonite -> آمونیت, Trilobite -> تریلوبیت, Basalt -> بازالت, Granite -> گرانیت, Kīlauea -> کیلائوئا, Yellowstone -> یلوستون, Loma Prieta -> لوما پریتا, Glen Canyon -> گلن کنیون). (5) Return ONLY the WebVTT text with no markdown fences or extra commentary.',
    input: `Video title: ${params.videoTitle || 'Geology documentary'}\nSource language: ${params.sourceLanguage || 'en'}\n\nSubtitles:\n${trimmed}`,
  });

  const rawText = (interaction.output_text || '').trim();
  const stripped = rawText
    .replace(/^```(?:webvtt|vtt|srt)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!stripped || !stripped.includes('-->')) {
    throw new Error('خروجی ترجمه معتبر نبود یا زمان‌بندی زیرنویس حفظ نشد.');
  }

  return {
    vtt: normalizeToWebVtt(stripped),
    model,
  };
}

function formatVttTime(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  const safeMs = ms >= 1000 ? 999 : ms;
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}.${pad(safeMs, 3)}`;
}

function cuesToWebVtt(cues: Array<{ start: number; end: number; text: string }>): string {
  if (cues.length === 0) return '';
  const sorted = [...cues].sort((a, b) => a.start - b.start || a.end - b.end);
  const deduped: Array<{ start: number; end: number; text: string }> = [];
  for (const c of sorted) {
    const cleanText = c.text
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n')
      .trim();
    if (!cleanText || c.end <= c.start) continue;
    const prev = deduped[deduped.length - 1];
    if (prev && Math.abs(prev.start - c.start) < 0.4 && prev.text === cleanText) continue;
    // Prevent overlapping with previous cue
    if (prev && prev.end > c.start) {
      prev.end = Math.max(prev.start + 0.3, c.start - 0.05);
    }
    deduped.push({ start: c.start, end: c.end, text: cleanText });
  }
  const body = deduped
    .map((c) => `${formatVttTime(c.start)} --> ${formatVttTime(c.end)}\n${c.text}`)
    .join('\n\n');
  return body ? `WEBVTT\n\n${body}` : '';
}

function extractWikimediaFileTitle(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    if (!u.hostname.endsWith('upload.wikimedia.org')) return null;
    const parts = u.pathname.split('/').filter(Boolean);
    const last = parts[parts.length - 1];
    if (!last) return null;
    return `File:${decodeURIComponent(last)}`;
  } catch {
    return null;
  }
}

async function resolveWikimediaSmallDerivativeUrl(rawUrl: string): Promise<string | null> {
  const title = extractWikimediaFileTitle(rawUrl);
  if (!title) return null;
  const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=videoinfo&viprop=derivatives&titles=${encodeURIComponent(
    title,
  )}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(apiUrl, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': WIKIMEDIA_USER_AGENT },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            videoinfo?: Array<{
              derivatives?: Array<{ src?: string; height?: number; type?: string; bandwidth?: number }>;
            }>;
          }
        >;
      };
    };
    const pages = Object.values(json.query?.pages ?? {});
    const derivs = pages[0]?.videoinfo?.[0]?.derivatives ?? [];
    const candidates = derivs.filter(
      (d) => d.src && /^https:\/\//i.test(d.src) && /video\/(webm|mp4)/i.test(d.type || ''),
    );
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => (a.height ?? 9999) - (b.height ?? 9999));
    return candidates[0].src ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function tryFetchWikimediaTimedText(rawUrl: string): Promise<string | null> {
  const fileTitle = extractWikimediaFileTitle(rawUrl);
  if (!fileTitle) return null;
  const baseName = fileTitle.replace(/^File:/, '');
  const candidates = [`TimedText:${baseName}.en.srt`, `TimedText:${baseName}.en.vtt`];
  for (const title of candidates) {
    try {
      const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=revisions&rvprop=content&rvslots=main&titles=${encodeURIComponent(
        title,
      )}`;
      const res = await fetch(apiUrl, {
        headers: { Accept: 'application/json', 'User-Agent': WIKIMEDIA_USER_AGENT },
      });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        query?: {
          pages?: Record<string, { missing?: string; revisions?: Array<{ slots?: { main?: { '*'?: string } } }> }>;
        };
      };
      const page = Object.values(json.query?.pages ?? {})[0];
      const text = page?.revisions?.[0]?.slots?.main?.['*']?.trim();
      if (text && text.includes('-->')) {
        return text;
      }
    } catch {
      // continue to next candidate
    }
  }
  return null;
}

async function downloadToTempFile(rawUrl: string, destPath: string, maxBytes: number): Promise<void> {
  const safeUrl = await assertPublicHttpsUrl(rawUrl);
  const controller = new AbortController();
  const maxTimer = setTimeout(() => controller.abort(), 360_000);
  let idleTimer: ReturnType<typeof setTimeout> = setTimeout(() => controller.abort(), 35_000);
  const bumpIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => controller.abort(), 35_000);
  };
  try {
    const res = await fetch(safeUrl.toString(), {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': WIKIMEDIA_USER_AGENT },
    });
    bumpIdle();
    if (!res.ok) {
      throw new Error(`دانلود فایل رسانه ناموفق بود (HTTP ${res.status}).`);
    }
    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > maxBytes) {
      throw new Error('حجم فایل ویدئو بیش از سقف مجاز برای پردازش زیرنویس خودکار است.');
    }
    if (!res.body) {
      throw new Error('پاسخ سرور رسانه خالی است.');
    }

    let downloaded = 0;
    const nodeReadable = Readable.fromWeb(res.body as unknown as import('stream/web').ReadableStream<Uint8Array>);
    nodeReadable.on('data', (chunk: Buffer) => {
      bumpIdle();
      downloaded += chunk.length;
      if (downloaded > maxBytes) {
        nodeReadable.destroy(new Error('حجم فایل ویدئو بیش از سقف مجاز است.'));
      }
    });
    await pipeline(nodeReadable, createWriteStream(destPath));
  } finally {
    clearTimeout(idleTimer);
    clearTimeout(maxTimer);
  }
}

async function probeMediaInfo(filePath: string): Promise<{ hasAudio: boolean; durationSeconds: number }> {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_streams',
      '-show_format',
      filePath,
    ]);
    const info = JSON.parse(stdout) as {
      streams?: Array<{ codec_type?: string; duration?: string }>;
      format?: { duration?: string };
    };
    const hasAudio = Boolean(info.streams?.some((s) => s.codec_type === 'audio'));
    const rawDur =
      Number(info.format?.duration) ||
      Number(info.streams?.find((s) => s.duration)?.duration) ||
      0;
    return {
      hasAudio,
      durationSeconds: Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 0,
    };
  } catch {
    return { hasAudio: false, durationSeconds: 0 };
  }
}

async function transcribeAudioChunkToPersianCues(params: {
  audioBuffer: Buffer;
  chunkStartSec: number;
  chunkDurationSec: number;
  videoTitle: string;
}): Promise<{
  persianCues: Array<{ start: number; end: number; text: string }>;
  bilingualCues: Array<{ start: number; end: number; text: string }>;
  terms: ScientificGlossaryTerm[];
}> {
  const ai = getFastTextAi();
  const base64Audio = params.audioBuffer.toString('base64');
  const maxDur = Math.max(1, Math.round(params.chunkDurationSec));

  const systemPrompt =
    'You are an automated Persian scientific subtitle translator for an academic geology TV channel (IKIU GeoTV). Listen directly to spoken speech in this audio clip and return structured JSON synced to exact speech timing (0 to clip end in seconds). STRICT RULES: (1) If there is NO real spoken speech (only music, silence, or noise), return { "cues": [], "terms": [] }. (2) Keep each Persian cue concise, natural, and readable on a bottom TV subtitle bar (max ~70 Persian characters per cue, 2 to 6 seconds per cue). (3) ALWAYS translate ordinary words completely into natural Persian (never leave common English nouns like "mentor" untranslated), while preserving official names of minerals, rocks, fossils, and geological formations (e.g., Quartz -> کوارتز, Olivine -> الیوین, Gypsum -> ژیپس, Anthracite -> آنتراسیت, Ammonite -> آمونیت, Basalt -> بازالت, Granite -> گرانیت, Kīlauea -> کیلائوئا, Yellowstone -> یلوستون). (4) ALWAYS use academic Persian geology terms: Economic Geology -> زمین‌شناسی اقتصادی, Mineral Exploration -> اکتشاف ذخایر معدنی, Petrology -> سنگ‌شناسی, Mineralogy -> کانی‌شناسی, Paleontology -> دیرینه‌شناسی, Structural Geology -> زمین‌شناسی ساختمانی, Tectonics -> زمین‌ساخت, Geophysics -> ژئوفیزیک, Geochemistry -> ژئوشیمی, Sedimentology -> رسوب‌شناسی, Stratigraphy -> چینه‌شناسی, Volcanology -> آتشفشان‌شناسی, earthquake -> زلزله, fault -> گسل, magma -> ماگما, lava -> گدازه, blast furnace -> کوره بلند, ore -> سنگ معدن. (5) Include original spoken English sentence cleanly in `en` and extract up to 4 technical scientific terms heard in this segment into `terms`.';

  const userPrompt = `Program title: ${params.videoTitle}\nClip length: ${maxDur} seconds (0 to ${maxDur}).\nExtract speech segments as { start_sec, end_sec, en, fa } and up to 4 key technical glossary pairs { en, fa }.`;

  let rawText = '';
  const models = ['gemini-3.5-flash-lite', 'gemini-helium'] as const;
  let lastError: unknown = null;

  for (const model of models) {
    try {
      const interaction = await ai.interactions.create({
        model,
        store: false,
        system_instruction: systemPrompt,
        input: [
          {
            type: 'audio',
            data: base64Audio,
            mime_type: 'audio/mp3',
          },
          {
            type: 'text',
            text: userPrompt,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              cues: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    start_sec: { type: 'number' },
                    end_sec: { type: 'number' },
                    en: { type: 'string' },
                    fa: { type: 'string' },
                  },
                  required: ['start_sec', 'end_sec', 'fa'],
                },
              },
              terms: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    en: { type: 'string' },
                    fa: { type: 'string' },
                  },
                  required: ['en', 'fa'],
                },
              },
            },
            required: ['cues'],
          },
        },
      });
      rawText = (interaction.output_text || '').trim();
      lastError = null;
      break;
    } catch (err) {
      lastError = err;
    }
  }

  if (lastError) {
    throw lastError;
  }

  if (!rawText) {
    return { persianCues: [], bilingualCues: [], terms: [] };
  }

  try {
    const cleanedJson = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = JSON.parse(cleanedJson) as {
      cues?: Array<{ start_sec?: number; end_sec?: number; en?: string; fa?: string }>;
      terms?: Array<{ en?: string; fa?: string }>;
    };

    const persianCues: Array<{ start: number; end: number; text: string }> = [];
    const bilingualCues: Array<{ start: number; end: number; text: string }> = [];

    for (const item of parsed.cues ?? []) {
      const startLocal = Number(item.start_sec);
      const endLocal = Number(item.end_sec);
      const fa = (item.fa || '').replace(/\s+/g, ' ').trim();
      const en = (item.en || '').replace(/\s+/g, ' ').trim();
      if (!fa || Number.isNaN(startLocal) || Number.isNaN(endLocal) || endLocal <= startLocal) {
        continue;
      }
      if (startLocal >= params.chunkDurationSec + 2) continue;

      const shiftedStart = params.chunkStartSec + Math.max(0, startLocal);
      const shiftedEnd = params.chunkStartSec + Math.min(params.chunkDurationSec + 1.2, endLocal);
      if (shiftedEnd <= shiftedStart) continue;

      persianCues.push({ start: shiftedStart, end: shiftedEnd, text: fa });
      bilingualCues.push({
        start: shiftedStart,
        end: shiftedEnd,
        text: en ? `${fa}\n⟨EN⟩ ${en}` : fa,
      });
    }

    const terms: ScientificGlossaryTerm[] = (parsed.terms ?? [])
      .map((t) => ({
        en: (t.en || '').trim().slice(0, 60),
        fa: (t.fa || '').trim().slice(0, 80),
      }))
      .filter((t) => t.en.length > 0 && t.fa.length > 0);

    return { persianCues, bilingualCues, terms };
  } catch {
    if (rawText.includes('-->')) {
      const stripped = rawText
        .replace(/^```(?:webvtt|vtt|srt)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const fallbackParsed = parseVttToCues(normalizeToWebVtt(stripped))
        .filter((c) => c.end > c.start && c.start < params.chunkDurationSec + 2)
        .map((c) => ({
          start: params.chunkStartSec + Math.max(0, c.start),
          end: params.chunkStartSec + Math.min(params.chunkDurationSec + 1.0, c.end),
          text: c.text,
        }))
        .filter((c) => c.end > c.start);
      return { persianCues: fallbackParsed, bilingualCues: fallbackParsed, terms: [] };
    }
    return { persianCues: [], bilingualCues: [], terms: [] };
  }
}

/**
 * Automatically generates real, timestamp-synced Persian WebVTT subtitles for a direct video stream.
 * 1. Reuses Wikimedia Commons TimedText captions if available (translated via Gemini).
 * 2. Otherwise downloads the smallest available derivative (SSRF-safe, size-capped),
 *    extracts compact mono MP3 audio chunks via ffmpeg, and generates synced Persian cues
 *    starting near `preferredOffsetSeconds` so live viewers see subtitles right away.
 * 3. Honestly returns `not_available` if the video contains no spoken speech (never fabricates).
 */
async function resolveSafeRedirectUrl(rawUrl: string): Promise<string> {
  const initialSafe = await assertPublicHttpsUrl(rawUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(initialSafe.toString(), {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': WIKIMEDIA_USER_AGENT },
    });
    const finalSafe = await assertPublicHttpsUrl(res.url || initialSafe.toString());
    return finalSafe.toString();
  } catch {
    return initialSafe.toString();
  } finally {
    clearTimeout(timer);
  }
}

async function probeRemoteMediaDuration(safeUrl: string): Promise<{ hasAudio: boolean; durationSeconds: number }> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-print_format',
        'json',
        '-show_streams',
        '-show_format',
        safeUrl,
      ],
      { timeout: 20_000 },
    );
    const info = JSON.parse(stdout) as {
      streams?: Array<{ codec_type?: string; duration?: string }>;
      format?: { duration?: string };
    };
    const hasAudio = Boolean(info.streams?.some((s) => s.codec_type === 'audio'));
    const rawDur =
      Number(info.format?.duration) ||
      Number(info.streams?.find((s) => s.duration)?.duration) ||
      0;
    return {
      hasAudio,
      durationSeconds: Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 0,
    };
  } catch {
    return { hasAudio: true, durationSeconds: 0 };
  }
}

export interface PartialSubtitleUpdate {
  vtt: string;
  bilingualVtt: string;
  glossary: ScientificGlossaryTerm[];
}

export async function autoGeneratePersianSubtitlesForVideo(
  video: VideoItem,
  opts?: {
    preferredOffsetSeconds?: number;
    existingSubtitleVtt?: string;
    existingBilingualVtt?: string;
    existingGlossary?: ScientificGlossaryTerm[];
    getNextPriorityOffset?: () => number | null;
    onRangeProcessed?: (startSec: number, endSec: number) => void;
    onPartialUpdate?: (update: PartialSubtitleUpdate) => void;
  },
): Promise<{
  status: 'ready' | 'not_available';
  vtt: string;
  bilingualVtt: string;
  glossary: ScientificGlossaryTerm[];
  cuesCount: number;
  chunksProcessed: number;
}> {
  if (!process.env.GEMINI_API_KEY?.trim()) {
    throw new Error('متغیر GEMINI_API_KEY روی سرور تنظیم نشده است.');
  }
  if (video.source !== 'direct' || !video.url?.startsWith('https://')) {
    throw new Error('تولید خودکار زیرنویس از صدا فقط برای ویدئوهای استریم مستقیم HTTPS پشتیبانی می‌شود.');
  }

  // Step 1: Try official Wikimedia Commons TimedText first (cheap & exact)
  const existingTimedText = await tryFetchWikimediaTimedText(video.url);
  if (existingTimedText) {
    const sourceCues = parseVttToCues(normalizeToWebVtt(existingTimedText));
    const translated = await translateSubtitlesToPersian({
      sourceSubtitles: existingTimedText.slice(0, 58_000),
      sourceLanguage: video.originalLanguage || 'en',
      videoTitle: video.title,
    });
    const cues = parseVttToCues(translated.vtt);
    if (cues.length > 0) {
      const bilingualCombined = cues.map((c, i) => {
        const srcMatch = sourceCues[i];
        const enText = srcMatch?.text?.replace(/\s+/g, ' ').trim();
        return {
          start: c.start,
          end: c.end,
          text: enText ? `${c.text}\n⟨EN⟩ ${enText}` : c.text,
        };
      });
      const bilingualVtt = cuesToWebVtt(bilingualCombined) || translated.vtt;
      opts?.onRangeProcessed?.(0, Math.max(video.durationSeconds || 3600, cues[cues.length - 1].end));
      opts?.onPartialUpdate?.({ vtt: translated.vtt, bilingualVtt, glossary: [] });
      return {
        status: 'ready',
        vtt: translated.vtt,
        bilingualVtt,
        glossary: [],
        cuesCount: cues.length,
        chunksProcessed: 1,
      };
    }
  }

  // Step 2: Ultra-fast HTTPS Range-chunk extraction via ffmpeg (~6-10s to live cue) with local fallback
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ikiu-geotv-sub-'));
  try {
    const derivativeUrl = await resolveWikimediaSmallDerivativeUrl(video.url);
    const resolvedRemoteUrl = await resolveSafeRedirectUrl(derivativeUrl || video.url);

    let mediaSource: string = resolvedRemoteUrl;
    let downloadedLocal = false;

    const hasKnownDuration = Number.isFinite(video.durationSeconds) && video.durationSeconds > 30;
    const probe = hasKnownDuration
      ? { hasAudio: true, durationSeconds: video.durationSeconds }
      : await probeRemoteMediaDuration(resolvedRemoteUrl);
    if (!probe.hasAudio && probe.durationSeconds > 0) {
      return {
        status: 'not_available',
        vtt: '',
        bilingualVtt: '',
        glossary: [],
        cuesCount: 0,
        chunksProcessed: 0,
      };
    }

    const totalDuration =
      probe.durationSeconds > 1 ? probe.durationSeconds : video.durationSeconds || 60;
    const preferredOffset = Math.max(0, Math.min(totalDuration - 2, opts?.preferredOffsetSeconds ?? 0));

    // Order chunks smartly:
    // - Hot chunk #1: 25s starting 3s before viewer's live second (arrives in ~8s)
    // - Hot chunk #2: next 35s overlapping 2s for seamless live continuation
    // - Rest of program in fast 60s overlapping segments (fast HTTP seek + zero Gemini cue drops)
    const queue: Array<{ index: number; start: number; duration: number }> = [];
    let idx = 0;

    const hotStart = Math.max(0, Math.floor(preferredOffset) - 3);
    const hot1Dur = Math.min(25, totalDuration - hotStart);
    if (hot1Dur >= 1.5) {
      queue.push({ index: idx++, start: hotStart, duration: hot1Dur });
    }
    const hot2Start = Math.max(0, hotStart + Math.max(1, hot1Dur - 2));
    const hot2Dur = Math.min(35, totalDuration - hot2Start);
    if (hot2Dur >= 1.5) {
      queue.push({ index: idx++, start: hot2Start, duration: hot2Dur });
    }

    const baseChunkLen = 60;
    const chunkStep = 58;
    for (let s = Math.max(0, hot2Start + hot2Dur - 2); s < totalDuration; s += chunkStep) {
      const d = Math.min(baseChunkLen, totalDuration - s);
      if (d >= 1.5) queue.push({ index: idx++, start: s, duration: d });
    }
    for (let s = 0; s < hotStart; s += chunkStep) {
      const d = Math.min(baseChunkLen, hotStart - s + 2);
      if (d >= 1.5) queue.push({ index: idx++, start: s, duration: d });
    }

    if (queue.length === 0) {
      return {
        status: 'not_available',
        vtt: '',
        bilingualVtt: '',
        glossary: [],
        cuesCount: 0,
        chunksProcessed: 0,
      };
    }

    const collectedPersianCues: Array<{ start: number; end: number; text: string }> = opts?.existingSubtitleVtt
      ? parseVttToCues(opts.existingSubtitleVtt).map((c) => ({
          start: c.start,
          end: c.end,
          text: c.text,
        }))
      : [];

    const collectedBilingualCues: Array<{ start: number; end: number; text: string }> =
      opts?.existingBilingualVtt
        ? parseVttToCues(opts.existingBilingualVtt).map((c) => ({
            start: c.start,
            end: c.end,
            text: c.text,
          }))
        : [...collectedPersianCues];

    const glossaryMap = new Map<string, ScientificGlossaryTerm>();
    for (const g of opts?.existingGlossary ?? []) {
      glossaryMap.set(g.en.toLowerCase(), g);
    }

    const processedRanges: Array<[number, number]> = [];
    const isRangeCovered = (sec: number) =>
      processedRanges.some(([s, e]) => sec >= s && sec <= e) ||
      collectedPersianCues.some((c) => c.end >= sec - 6 && c.start <= sec + 18);

    const isChunkThoroughlyCovered = (startSec: number, durSec: number) => {
      if (processedRanges.some(([s, e]) => startSec >= s - 1 && startSec + durSec <= e + 1)) {
        return true;
      }
      if (durSec <= 30) {
        return collectedPersianCues.some((c) => c.end >= startSec + 2 && c.start <= startSec + durSec - 2);
      }
      const mid = startSec + durSec / 2;
      const firstHalf = collectedPersianCues.some((c) => c.end >= startSec + 2 && c.start <= mid);
      const secondHalf = collectedPersianCues.some((c) => c.end >= mid && c.start <= startSec + durSec - 2);
      return firstHalf && secondHalf;
    };

    let chunksProcessed = 0;
    let dynamicCounter = 1000;

    while (queue.length > 0) {
      // Live priority injection: if a viewer just requested subtitles at an uncovered live offset, process 28s right there NEXT!
      const urgentOffset = opts?.getNextPriorityOffset?.();
      if (
        typeof urgentOffset === 'number' &&
        Number.isFinite(urgentOffset) &&
        urgentOffset >= 0 &&
        urgentOffset < totalDuration - 1 &&
        !isRangeCovered(urgentOffset)
      ) {
        const uStart = Math.max(0, Math.floor(urgentOffset) - 3);
        const uDur = Math.min(28, totalDuration - uStart);
        if (uDur >= 1.5) {
          queue.unshift({ index: dynamicCounter++, start: uStart, duration: uDur });
        }
      }

      const chunk = queue.shift()!;
      if (isChunkThoroughlyCovered(chunk.start, chunk.duration)) {
        opts?.onRangeProcessed?.(chunk.start, chunk.start + chunk.duration);
        continue;
      }

      const chunkMp3Path = path.join(tmpDir, `chunk-${chunk.index}.mp3`);
      const extractChunk = async (inputSrc: string, isRemote: boolean) => {
        const inputArgs = isRemote
          ? [
              '-reconnect',
              '1',
              '-reconnect_delay_max',
              '2',
              '-reconnect_on_http_error',
              '5xx,429',
              '-user_agent',
              WIKIMEDIA_USER_AGENT,
            ]
          : [];
        await execFileAsync(
          'ffmpeg',
          [
            '-y',
            '-loglevel',
            'error',
            ...inputArgs,
            '-ss',
            String(chunk.start),
            '-t',
            String(chunk.duration),
            '-i',
            inputSrc,
            '-map',
            '0:a:0',
            '-vn',
            '-sn',
            '-dn',
            '-ac',
            '1',
            '-ar',
            '16000',
            '-b:a',
            '24k',
            chunkMp3Path,
          ],
          { timeout: isRemote ? 28_000 : 35_000 },
        );
      };

      try {
        await extractChunk(mediaSource, !downloadedLocal);
      } catch {
        // Retry remote HTTP seeking once after refreshing redirect URL before falling back to full download
        let retrySucceeded = false;
        if (!downloadedLocal) {
          await new Promise((r) => setTimeout(r, 1200));
          try {
            const refreshedUrl = await resolveSafeRedirectUrl(derivativeUrl || video.url);
            mediaSource = refreshedUrl;
            await extractChunk(mediaSource, true);
            retrySucceeded = true;
          } catch {
            retrySucceeded = false;
          }
        }
        if (!retrySucceeded) {
          if (!downloadedLocal) {
            const localMediaPath = path.join(tmpDir, 'source.media');
            await downloadToTempFile(resolvedRemoteUrl, localMediaPath, 240 * 1024 * 1024);
            const localProbe = await probeMediaInfo(localMediaPath);
            if (!localProbe.hasAudio) {
              return {
                status: 'not_available',
                vtt: '',
                bilingualVtt: '',
                glossary: [],
                cuesCount: 0,
                chunksProcessed,
              };
            }
            mediaSource = localMediaPath;
            downloadedLocal = true;
            await extractChunk(mediaSource, false);
          } else {
            continue;
          }
        }
      }

      if (!fs.existsSync(chunkMp3Path)) continue;
      const audioBuf = fs.readFileSync(chunkMp3Path);
      try {
        fs.unlinkSync(chunkMp3Path);
      } catch {
        // ignore cleanup error
      }

      chunksProcessed += 1;
      if (audioBuf.length < 1500) {
        processedRanges.push([chunk.start, chunk.start + chunk.duration]);
        opts?.onRangeProcessed?.(chunk.start, chunk.start + chunk.duration);
        continue;
      }

      const chunkResult = await transcribeAudioChunkToPersianCues({
        audioBuffer: audioBuf,
        chunkStartSec: chunk.start,
        chunkDurationSec: chunk.duration,
        videoTitle: video.title,
      });

      processedRanges.push([chunk.start, chunk.start + chunk.duration]);
      opts?.onRangeProcessed?.(chunk.start, chunk.start + chunk.duration);

      if (chunkResult.terms.length > 0) {
        for (const t of chunkResult.terms) {
          if (!glossaryMap.has(t.en.toLowerCase()) && glossaryMap.size < 40) {
            glossaryMap.set(t.en.toLowerCase(), t);
          }
        }
      }

      if (chunkResult.persianCues.length > 0) {
        collectedPersianCues.push(...chunkResult.persianCues);
        collectedBilingualCues.push(...chunkResult.bilingualCues);
        const partialVtt = cuesToWebVtt(collectedPersianCues);
        const partialBilingualVtt = cuesToWebVtt(collectedBilingualCues) || partialVtt;
        if (partialVtt) {
          opts?.onPartialUpdate?.({
            vtt: partialVtt,
            bilingualVtt: partialBilingualVtt,
            glossary: Array.from(glossaryMap.values()),
          });
        }
      }
    }

    const finalVtt = cuesToWebVtt(collectedPersianCues);
    const finalBilingualVtt = cuesToWebVtt(collectedBilingualCues) || finalVtt;
    const glossary = Array.from(glossaryMap.values());
    if (!finalVtt || collectedPersianCues.length === 0) {
      return {
        status: 'not_available',
        vtt: '',
        bilingualVtt: '',
        glossary: [],
        cuesCount: 0,
        chunksProcessed,
      };
    }

    return {
      status: 'ready',
      vtt: finalVtt,
      bilingualVtt: finalBilingualVtt,
      glossary,
      cuesCount: collectedPersianCues.length,
      chunksProcessed,
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup errors
    }
  }
}

const ttsAudioCache = new Map<string, Buffer>();
let ttsCooldownUntil = 0;

/**
 * Generates broadcast-quality Persian narrator WAV audio for real-time dubbing mode
 * using Gemini TTS (`gemini-3.8-flash-lite-tts` on `v1beta`), with an LRU cache.
 */
export async function synthesizePersianSpeechWav(text: string): Promise<{ wavBuffer: Buffer; mimeType: string }> {
  const cleanText = text.replace(/\s+/g, ' ').trim().slice(0, 320);
  if (!cleanText) {
    throw new Error('متن دوبله خالی است.');
  }
  if (!process.env.GEMINI_API_KEY?.trim()) {
    throw new Error('سرویس دوبله صوتی روی سرور تنظیم نشده است.');
  }

  const cached = ttsAudioCache.get(cleanText);
  if (cached) {
    return { wavBuffer: cached, mimeType: 'audio/wav' };
  }

  if (Date.now() < ttsCooldownUntil) {
    throw new Error('سرویس دوبله صوتی موقتاً در حال استراحت است.');
  }

  const audioAi = getAudioAi();
  try {
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: cleanText,
          annotations: [
            {
              type: 'speech_metadata',
              style: 'Clear, natural, calm Persian scientific documentary narrator, slightly brisk pace',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: 'fa-IR',
            voice: 'Charon',
          },
        ],
      },
      store: false,
    });

    const b64 = interaction.output_audio?.data;
    if (!b64) {
      throw new Error('خروجی صوتی دوبله دریافت نشد.');
    }
    const wavBuffer = Buffer.from(b64, 'base64');
    if (ttsAudioCache.size >= 80) {
      const oldestKey = ttsAudioCache.keys().next().value;
      if (oldestKey) ttsAudioCache.delete(oldestKey);
    }
    ttsAudioCache.set(cleanText, wavBuffer);

    return {
      wavBuffer,
      mimeType: interaction.output_audio?.mime_type || 'audio/wav',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('429') || msg.toLowerCase().includes('rate') || msg.toLowerCase().includes('quota')) {
      ttsCooldownUntil = Date.now() + 90_000;
    }
    throw err;
  }
}

