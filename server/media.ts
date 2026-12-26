import type { MediaSearchResult, MediaValidationResult, VideoSource } from '../shared/types.ts';

const ALLOWED_FETCH_HOSTS = new Set([
  'www.youtube.com',
  'youtube.com',
  'www.aparat.com',
  'aparat.com',
]);

// Simple in-memory cache (10 minutes) to minimize redundant API requests
const searchCache = new Map<string, { expiresAt: number; data: MediaSearchResult[] }>();
const CACHE_TTL_MS = 10 * 60 * 1000;

function assertSafeExternalUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS external API calls are permitted.');
  }
  if (!ALLOWED_FETCH_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error('Host is not in the permitted media API allowlist.');
  }
  return parsed;
}

async function safeFetchJson(rawUrl: string, timeoutMs = 8000): Promise<unknown> {
  const safeUrl = assertSafeExternalUrl(rawUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(safeUrl.toString(), {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'IKIU-GeoTV/1.0',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export function extractYouTubeId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      const embedIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live');
      if (embedIdx >= 0 && parts[embedIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[embedIdx + 1])) {
        return parts[embedIdx + 1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function extractAparatHash(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9]{4,12}$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (host !== 'aparat.com') return null;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts[0] === 'v' && parts[1] && /^[a-zA-Z0-9]{4,12}$/.test(parts[1])) {
      return parts[1];
    }
    if (parts[0] === 'video' && parts[1] === 'video' && parts[2] === 'embed' && parts[3] === 'videohash' && parts[4]) {
      return /^[a-zA-Z0-9]{4,12}$/.test(parts[4]) ? parts[4] : null;
    }
  } catch {
    return null;
  }
  return null;
}

export function detectVideoSource(rawUrl: string): { source: VideoSource; embedId: string } | null {
  const yt = extractYouTubeId(rawUrl);
  if (yt && (rawUrl.includes('youtu') || /^[a-zA-Z0-9_-]{11}$/.test(rawUrl.trim()))) {
    return { source: 'youtube', embedId: yt };
  }
  const ap = extractAparatHash(rawUrl);
  if (ap && rawUrl.includes('aparat.com')) {
    return { source: 'aparat', embedId: ap };
  }
  return null;
}

export async function validateVideoUrl(rawUrl: string, preferredSource?: VideoSource): Promise<MediaValidationResult> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'لینک ویدئو خالی است.' };
  }

  let source: VideoSource | undefined = preferredSource;
  let embedId: string | null = null;

  if (source === 'youtube') {
    embedId = extractYouTubeId(trimmed);
  } else if (source === 'aparat') {
    embedId = extractAparatHash(trimmed);
  } else if (source === 'direct' || source === 'external_embed') {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:') {
        embedId = parsed.toString();
      }
    } catch {
      embedId = null;
    }
  } else {
    const detected = detectVideoSource(trimmed);
    if (detected) {
      source = detected.source;
      embedId = detected.embedId;
    } else if (/^https:\/\/.+\.(mp4|webm|ogg|m3u8)(\?.*)?$/i.test(trimmed)) {
      source = 'direct';
      embedId = trimmed;
    }
  }

  if (source === 'direct' && embedId) {
    return {
      valid: true,
      source: 'direct',
      embedId,
      canonicalUrl: embedId,
      title: decodeURIComponent(embedId.split('/').pop()?.split('?')[0] || 'ویدئوی مستقیم بین‌المللی')
        .replace(/\.(mp4|webm|ogg|m3u8)$/i, '')
        .replace(/[_-]+/g, ' '),
      description: '',
      thumbnail: '/src/assets/images/geo_alborz_strata_1798225239882.jpg',
      channelName: new URL(embedId).hostname,
      channelUrl: `https://${new URL(embedId).hostname}`,
      durationSeconds: 0,
      embeddable: true,
      embedStatus: 'direct_stream',
    };
  }

  if (!source || !embedId) {
    return {
      valid: false,
      error: 'لینک نامعتبر است. لینک‌های رسمی YouTube، Aparat یا فایل مستقیم HTTPS (MP4 / WebM / M3U8) پشتیبانی می‌شوند.',
    };
  }

  if (source === 'youtube') {
    const canonicalUrl = `https://www.youtube.com/watch?v=${embedId}`;

    // Official zero-key YouTube oEmbed check
    try {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
      const json = (await safeFetchJson(oembedUrl)) as {
        title?: string;
        author_name?: string;
        author_url?: string;
        thumbnail_url?: string;
      };
      return {
        valid: true,
        source: 'youtube',
        embedId,
        canonicalUrl,
        title: json.title ?? 'ویدئوی YouTube',
        description: '',
        thumbnail: json.thumbnail_url ?? `https://i.ytimg.com/vi/${embedId}/hqdefault.jpg`,
        channelName: json.author_name ?? '',
        channelUrl: json.author_url ?? '',
        durationSeconds: 0,
        embeddable: true,
      };
    } catch {
      return {
        valid: false,
        embeddable: false,
        error:
          'تأیید ویدئوی YouTube ناموفق بود (ممکن است شناسه نادرست باشد، Embed غیرفعال شده باشد یا دسترسی شبکه محدود باشد).',
      };
    }
  }

  // Aparat official public JSON API
  const canonicalUrl = `https://www.aparat.com/v/${embedId}`;
  try {
    const apiUrl = `https://www.aparat.com/etc/api/video/videohash/${encodeURIComponent(embedId)}`;
    const json = (await safeFetchJson(apiUrl)) as {
      video?: {
        title?: string;
        description?: string;
        big_poster?: string;
        small_poster?: string;
        duration?: number | string;
        username?: string;
        sender_name?: string;
      };
    };
    const v = json.video;
    if (!v || !v.title) {
      return { valid: false, error: 'ویدئویی با این شناسه در آپارات یافت نشد.' };
    }
    return {
      valid: true,
      source: 'aparat',
      embedId,
      canonicalUrl,
      title: v.title,
      description: (v.description ?? '').slice(0, 400),
      thumbnail: v.big_poster ?? v.small_poster ?? '',
      channelName: v.sender_name || v.username || 'کانال آپارات',
      channelUrl: v.username ? `https://www.aparat.com/${encodeURIComponent(v.username)}` : canonicalUrl,
      durationSeconds: Number(v.duration ?? 0) || 0,
      embeddable: true,
    };
  } catch {
    return {
      valid: false,
      error:
        'دریافت اطلاعات ویدئو از API رسمی آپارات انجام نشد. می‌توانید لینک و اطلاعات را پس از بررسی دستی ثبت کنید.',
    };
  }
}

export async function searchAparat(query: string): Promise<{
  results: MediaSearchResult[];
  configured: boolean;
  notice?: string;
}> {
  const trimmed = query.trim();
  if (!trimmed) return { results: [], configured: true };

  const cacheKey = `ap:${trimmed.toLowerCase()}`;
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { results: cached.data, configured: true };
  }

  try {
    const apiUrl = `https://www.aparat.com/etc/api/videoBySearch/text/${encodeURIComponent(
      trimmed,
    )}/perpage/10`;
    const json = (await safeFetchJson(apiUrl)) as {
      videobysearch?: Array<{
        uid?: string;
        title?: string;
        big_poster?: string;
        small_poster?: string;
        duration?: number | string;
        username?: string;
        sender_name?: string;
        sdate?: string;
      }>;
    };

    const list = Array.isArray(json.videobysearch) ? json.videobysearch : [];
    const results: MediaSearchResult[] = list
      .filter((item) => item.uid && item.title)
      .map((item) => ({
        id: item.uid as string,
        source: 'aparat',
        title: item.title as string,
        description: '',
        thumbnail: item.big_poster ?? item.small_poster ?? '',
        channelName: item.sender_name || item.username || 'کانال آپارات',
        channelUrl: item.username
          ? `https://www.aparat.com/${encodeURIComponent(item.username)}`
          : `https://www.aparat.com/v/${item.uid}`,
        url: `https://www.aparat.com/v/${item.uid}`,
        durationSeconds: Number(item.duration ?? 0) || 0,
        embeddable: true,
        publishedAt: item.sdate,
      }));

    searchCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: results });
    return { results, configured: true };
  } catch {
    return {
      results: [],
      configured: true,
      notice:
        'جست‌وجو در API عمومی آپارات در این لحظه پاسخ نداد. می‌توانید لینک مستقیم ویدئوی آپارات را در تب «ورود دستی لینک» بررسی و ثبت کنید.',
    };
  }
}
