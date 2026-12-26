import dns from 'dns/promises';
import net from 'net';
import type {
  DiscoveryCandidate,
  DiscoverySourceSummary,
  DiscoveryState,
  VideoItem,
} from '../shared/types.ts';
import { createId } from './store.ts';

const UA = 'IKIU-GeoTV/1.0 (Imam Khomeini International University Geological Society Internet Television)';

const GEO_KEYWORDS: Array<{ pattern: RegExp; category: string; archiveCategory: string; weight: number }> = [
  { pattern: /\b(volcan|lava|magma|caldera|eruption|geyser|kilauea|yellowstone|basalt|pyroclastic)\b/i, category: 'آتشفشان‌شناسی', archiveCategory: 'مستندهای زمین‌شناسی', weight: 3 },
  { pattern: /\b(earthquake|seismic|seismolog|fault|tsunami|loma prieta|epicent)\b/i, category: 'زلزله‌شناسی', archiveCategory: 'زلزله و تکتونیک', weight: 3 },
  { pattern: /\b(tectonic|subduction|continental drift|orogeny|plate boundary|rift)\b/i, category: 'تکتونیک و زمین‌ساخت', archiveCategory: 'زلزله و تکتونیک', weight: 3 },
  { pattern: /\b(mineral|quartz|crystal|olivine|feldspar|mica|calcite|gypsum|gem)\b/i, category: 'کانی‌شناسی', archiveCategory: 'کانی‌شناسی', weight: 3 },
  { pattern: /\b(mining|mine|ore|anthracite|gold|copper|iron|steel|porphyry|coal|mineral exploration)\b/i, category: 'معدن و استخراج', archiveCategory: 'معدن و اکتشاف', weight: 3 },
  { pattern: /\b(fossil|dinosaur|paleontolog|trilobite|ammonite|cambrian|cretaceous)\b/i, category: 'دیرینه‌شناسی', archiveCategory: 'دیرینه‌شناسی', weight: 3 },
  { pattern: /\b(sediment|dune|canyon|river|erosion|sandstone|limestone|white sands)\b/i, category: 'رسوب‌شناسی', archiveCategory: 'مستندهای زمین‌شناسی', weight: 2 },
  { pattern: /\b(stratigraph|layer|rock strata|column|formation|geologic time)\b/i, category: 'چینه‌شناسی', archiveCategory: 'سنگ‌شناسی', weight: 3 },
  { pattern: /\b(petrolog|igneous|metamorphic|granite|marble|rock)\b/i, category: 'سنگ‌شناسی آذرین، رسوبی و دگرگونی', archiveCategory: 'سنگ‌شناسی', weight: 2 },
  { pattern: /\b(geophysic|magnetosphere|gravity|radar|remote sensing|landsat)\b/i, category: 'ژئوفیزیک', archiveCategory: 'آموزش‌های تخصصی', weight: 2 },
  { pattern: /\b(geochem|isotope|element|chemistry of lava|hydrothermal)\b/i, category: 'ژئوشیمی', archiveCategory: 'آموزش‌های تخصصی', weight: 2 },
  { pattern: /\b(dam|hydrolog|water|glacier|ice shelf|aquifer|mountain hazard|landslide)\b/i, category: 'آب‌شناسی و زمین‌شناسی مهندسی', archiveCategory: 'آموزش‌های تخصصی', weight: 2 },
  { pattern: /\b(geolog|earth science|earth today|planet earth|crust|mantle|core|nasa connect)\b/i, category: 'زمین‌شناسی عمومی', archiveCategory: 'مستندهای زمین‌شناسی', weight: 2 },
  { pattern: /(زمین‌شناسی|زمین شناسی|کانی|معدن|فسیل|زلزله|آتشفشان|سنگ|تکتونیک|دیرینه‌شناسی|اکتشاف)/i, category: 'زمین‌شناسی ایران', archiveCategory: 'مستندهای زمین‌شناسی', weight: 3 },
];

const EXCLUDE_KEYWORDS = /\b(cartoon|ghostbusters|disney|lion king|chipmunks|capcut|banana|comedy|halloween|horror|poland|warsaw|wochenschau|berlin air lift|propaganda|buddhism|lsd|walrus|radio tagging|prison|afv|home videos)\b/i;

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

async function assertPublicHttps(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'https:') throw new Error('Only HTTPS allowed');
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local')) throw new Error('Blocked internal host');
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('Blocked internal IP');
    return parsed;
  }
  const addrs = await dns.lookup(host, { all: true });
  for (const a of addrs) {
    if (isPrivateIp(a.address)) throw new Error('Blocked internal DNS target');
  }
  return parsed;
}

function normalizeTitle(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectLanguage(text: string): string {
  const persianChars = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const latinChars = (text.match(/[A-Za-z]/g) || []).length;
  if (persianChars > latinChars && persianChars >= 4) return 'fa';
  return 'en';
}

function classifyGeology(title: string, desc: string): {
  score: number;
  category: string;
  archiveCategory: string;
} {
  const hay = `${title} ${desc}`;
  if (EXCLUDE_KEYWORDS.test(hay)) {
    return { score: 0, category: 'زمین‌شناسی عمومی', archiveCategory: 'مستندهای زمین‌شناسی' };
  }
  let score = 0;
  let bestWeight = 0;
  let bestCategory = 'زمین‌شناسی عمومی';
  let bestArchive = 'مستندهای زمین‌شناسی';
  for (const kw of GEO_KEYWORDS) {
    if (kw.pattern.test(hay)) {
      score += kw.weight;
      if (kw.weight > bestWeight) {
        bestWeight = kw.weight;
        bestCategory = kw.category;
        bestArchive = kw.archiveCategory;
      }
    }
  }
  return { score, category: bestCategory, archiveCategory: bestArchive };
}

function isDuplicate(
  url: string,
  embedId: string,
  title: string,
  existingVideos: VideoItem[],
  existingCandidates: DiscoveryCandidate[],
): boolean {
  const normUrl = url.trim().toLowerCase().replace(/\/+$/, '');
  const normEmbed = embedId.trim().toLowerCase();
  const normTitle = normalizeTitle(title);

  for (const v of existingVideos) {
    if (v.url && v.url.trim().toLowerCase().replace(/\/+$/, '') === normUrl) return true;
    if (normEmbed && v.embedId && v.embedId.trim().toLowerCase() === normEmbed) return true;
    if (normTitle.length >= 12 && normalizeTitle(v.title) === normTitle) return true;
  }
  for (const c of existingCandidates) {
    if (c.url && c.url.trim().toLowerCase().replace(/\/+$/, '') === normUrl) return true;
    if (normEmbed && c.embedId && c.embedId.trim().toLowerCase() === normEmbed) return true;
    if (normTitle.length >= 12 && normalizeTitle(c.title) === normTitle) return true;
  }
  return false;
}

const INITIAL_WEB_SOURCES: Array<{
  sourceId: string;
  sourceName: string;
  url: string;
  country: string;
  licenseHint: string;
}> = [
  {
    sourceId: 'src-usgs-edu',
    sourceName: 'USGS Educational Videos & Animations',
    url: 'https://www.usgs.gov/educational-resources/usgs-educational-videos-and-animations',
    country: 'ایالات متحده',
    licenseHint: 'بررسی مالکیت عمومی USGS (Public Domain) در صفحه منبع — لینک‌های YouTube فقط Embed هستند و پیش از پخش عمومی نیازمند تأیید مجوز بازپخش می‌باشند.',
  },
  {
    sourceId: 'src-geus',
    sourceName: 'GEUS — Geological Survey of Denmark & Greenland',
    url: 'https://eng.geus.dk/explore-geology/films-and-animations',
    country: 'دانمارک / گرینلند',
    licenseHint: 'نیازمند بررسی مجوز بازپخش (امکان Embed به معنای اجازه بازپخش نیست).',
  },
  {
    sourceId: 'src-geolsoc',
    sourceName: 'The Geological Society of London (Public Lectures)',
    url: 'https://www.geolsoc.org.uk/events-and-venue-hire/public-lectures/',
    country: 'بریتانیا',
    licenseHint: 'نیازمند بررسی مجوز بازپخش — سخنرانی‌های عمومی صرفاً به‌عنوان پیوند Embed YouTube شناسایی شده‌اند.',
  },
  {
    sourceId: 'src-geogirl',
    sourceName: 'GeoGirl Science',
    url: 'https://www.geogirlscience.com/',
    country: 'ایالات متحده',
    licenseHint: 'نیازمند دریافت مجوز کتبی صاحب اثر پیش از پخش عمومی.',
  },
];

async function fetchYouTubeOEmbed(videoId: string): Promise<{ title: string; author: string; thumb: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const r = await fetch(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${videoId}`,
      )}`,
      { signal: controller.signal, headers: { 'User-Agent': UA } },
    );
    if (!r.ok) return null;
    const j = (await r.json()) as { title?: string; author_name?: string; thumbnail_url?: string };
    if (!j.title) return null;
    return {
      title: j.title.trim(),
      author: (j.author_name || '').trim(),
      thumb: (j.thumbnail_url || '').trim(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function scanHtmlSourceForVideos(
  meta: (typeof INITIAL_WEB_SOURCES)[number],
  existingVideos: VideoItem[],
  candidates: DiscoveryCandidate[],
): Promise<{
  summary: DiscoverySourceSummary;
  added: DiscoveryCandidate[];
  checked: number;
  dups: number;
  irrelevant: number;
}> {
  const added: DiscoveryCandidate[] = [];
  let checked = 0;
  let dups = 0;
  let irrelevant = 0;

  try {
    const safeUrl = await assertPublicHttps(meta.url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    const res = await fetch(safeUrl.toString(), {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'User-Agent': UA },
    });
    clearTimeout(timer);

    if (!res.ok) {
      return {
        summary: {
          sourceName: meta.sourceName,
          url: meta.url,
          ok: false,
          foundCount: 0,
          addedCount: 0,
          message: `پاسخ سرور منبع: HTTP ${res.status}`,
        },
        added,
        checked,
        dups,
        irrelevant,
      };
    }

    const html = await res.text();
    const ytIds = Array.from(
      new Set(
        Array.from(
          html.matchAll(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/g),
        ).map((m) => m[1]),
      ),
    ).slice(0, 8);

    const mp4Links = Array.from(
      new Set(
        Array.from(html.matchAll(/https:\/\/[^"'\s>]+\.(?:mp4|webm)/gi)).map((m) => m[0]),
      ),
    ).slice(0, 4);

    const now = new Date().toISOString();

    for (const vidId of ytIds) {
      checked += 1;
      const watchUrl = `https://www.youtube.com/watch?v=${vidId}`;
      if (isDuplicate(watchUrl, vidId, '', existingVideos, [...candidates, ...added])) {
        dups += 1;
        continue;
      }
      const oembed = await fetchYouTubeOEmbed(vidId);
      if (!oembed) continue;
      if (isDuplicate(watchUrl, vidId, oembed.title, existingVideos, [...candidates, ...added])) {
        dups += 1;
        continue;
      }
      const cls = classifyGeology(oembed.title, `${oembed.author} ${meta.sourceName}`);
      if (cls.score < 2) {
        irrelevant += 1;
        continue;
      }
      added.push({
        id: createId('cand'),
        sourceId: meta.sourceId,
        sourceName: oembed.author || meta.sourceName,
        sourceWebsite: meta.url,
        title: oembed.title,
        description: `کشف‌شده از صفحه رسمی ${meta.sourceName}. پیش از ورود به پخش عمومی، مجوز بازپخش و سازگاری با پلیر شبکه باید توسط مدیر بررسی شود.`,
        url: watchUrl,
        embedId: vidId,
        source: 'youtube',
        thumbnail: oembed.thumb || '/src/assets/images/geo_alborz_strata_1798225239882.jpg',
        category: cls.category,
        archiveCategory: cls.archiveCategory,
        detectedLanguage: detectLanguage(oembed.title),
        durationSeconds: 0,
        country: meta.country,
        licenseHint: meta.licenseHint,
        isPublicDomainOrOpen: false,
        embedStatus: 'allowed',
        relevanceScore: cls.score,
        status: 'suggested',
        discoveredAt: now,
        updatedAt: now,
        notes: 'صرفاً Embed شناسایی شده است — بدون تأیید مجوز بازپخش وارد پخش عمومی نمی‌شود.',
      });
    }

    for (const mp4 of mp4Links) {
      checked += 1;
      if (isDuplicate(mp4, mp4, mp4, existingVideos, [...candidates, ...added])) {
        dups += 1;
        continue;
      }
      const filename = decodeURIComponent(mp4.split('/').pop() || 'Geology Video');
      const cls = classifyGeology(filename, meta.sourceName);
      added.push({
        id: createId('cand'),
        sourceId: meta.sourceId,
        sourceName: meta.sourceName,
        sourceWebsite: meta.url,
        title: filename.replace(/\.(mp4|webm)$/i, '').replace(/[-_]+/g, ' '),
        description: `لینک استریم مستقیم شناسایی‌شده در صفحه رسمی ${meta.sourceName}.`,
        url: mp4,
        embedId: mp4,
        source: 'direct',
        thumbnail: '/src/assets/images/geo_volcano_basalt_1798225240575.jpg',
        category: cls.category,
        archiveCategory: cls.archiveCategory,
        detectedLanguage: 'en',
        durationSeconds: 0,
        country: meta.country,
        licenseHint: meta.licenseHint,
        isPublicDomainOrOpen: meta.sourceId === 'src-usgs-edu',
        embedStatus: 'direct_stream',
        relevanceScore: Math.max(2, cls.score),
        status: 'suggested',
        discoveredAt: now,
        updatedAt: now,
        notes: 'استریم مستقیم شناسایی شد؛ مدت‌زمان و مجوز بازپخش پیش از افزودن به جدول پخش بررسی شود.',
      });
    }

    return {
      summary: {
        sourceName: meta.sourceName,
        url: meta.url,
        ok: true,
        foundCount: ytIds.length + mp4Links.length,
        addedCount: added.length,
        message:
          ytIds.length + mp4Links.length === 0
            ? 'صفحه در دسترس بود اما پیوند مستقیم YouTube/MP4 در HTML ایستا یافت نشد (ممکن است نیازمند بررسی دستی یا API اختصاصی منبع باشد).'
            : `${ytIds.length + mp4Links.length} پیوند شناسایی شد؛ ${added.length} پیشنهاد جدید مرتبط افزوده شد.`,
      },
      added,
      checked,
      dups,
      irrelevant,
    };
  } catch (err) {
    return {
      summary: {
        sourceName: meta.sourceName,
        url: meta.url,
        ok: false,
        foundCount: 0,
        addedCount: 0,
        message: err instanceof Error ? err.message : 'خطا در اتصال به منبع',
      },
      added,
      checked,
      dups,
      irrelevant,
    };
  }
}

async function scanArchiveOrgGeologyFeed(
  existingVideos: VideoItem[],
  candidates: DiscoveryCandidate[],
): Promise<{
  summary: DiscoverySourceSummary;
  added: DiscoveryCandidate[];
  checked: number;
  dups: number;
  irrelevant: number;
}> {
  const added: DiscoveryCandidate[] = [];
  let checked = 0;
  let dups = 0;
  let irrelevant = 0;
  const sourceUrl = 'https://archive.org/advancedsearch.php';

  try {
    const query =
      'collection:FedFlix AND (geology OR volcano OR earthquake OR mineral OR mining OR fossil OR glacier OR canyon)';
    const searchUrl = `${sourceUrl}?q=${encodeURIComponent(
      query,
    )}&fl[]=identifier&fl[]=title&fl[]=description&fl[]=creator&fl[]=licenseurl&rows=12&sort[]=downloads+desc&output=json`;
    const r = await fetch(searchUrl, { headers: { 'User-Agent': UA } });
    if (!r.ok) {
      throw new Error(`HTTP ${r.status}`);
    }
    const j = (await r.json()) as {
      response?: {
        docs?: Array<{
          identifier?: string;
          title?: string;
          description?: string | string[];
          creator?: string;
          licenseurl?: string;
        }>;
      };
    };
    const docs = j.response?.docs ?? [];
    const now = new Date().toISOString();

    for (const d of docs) {
      if (!d.identifier || !d.title) continue;
      checked += 1;
      const rawDesc = Array.isArray(d.description) ? d.description[0] || '' : d.description || '';
      const desc = rawDesc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
      const cls = classifyGeology(d.title, desc);
      if (cls.score < 2) {
        irrelevant += 1;
        continue;
      }

      const itemUrl = `https://archive.org/details/${encodeURIComponent(d.identifier)}`;
      if (isDuplicate(itemUrl, d.identifier, d.title, existingVideos, [...candidates, ...added])) {
        dups += 1;
        continue;
      }

      // Fetch exact MP4 derivative metadata cleanly
      const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(d.identifier)}`, {
        headers: { 'User-Agent': UA },
      });
      if (!metaRes.ok) continue;
      const metaJson = (await metaRes.json()) as {
        files?: Array<{ name: string; size?: string; length?: string }>;
      };
      const mp4s = (metaJson.files ?? []).filter(
        (f) => /\.mp4$/i.test(f.name) && Number(f.size || 0) > 1_000_000 && Number(f.size || 0) < 220_000_000,
      );
      mp4s.sort((a, b) => Number(a.size || 0) - Number(b.size || 0));
      const picked = mp4s[0];
      if (!picked) continue;

      const directUrl = `https://archive.org/download/${encodeURIComponent(d.identifier)}/${picked.name
        .split('/')
        .map(encodeURIComponent)
        .join('/')}`;
      if (isDuplicate(directUrl, directUrl, d.title, existingVideos, [...candidates, ...added])) {
        dups += 1;
        continue;
      }

      const durationSeconds = Math.max(60, Math.round(Number(picked.length || 0)));
      added.push({
        id: createId('cand'),
        sourceId: 'src-archive-fedflix',
        sourceName: d.creator || 'Internet Archive (FedFlix / US Federal)',
        sourceWebsite: 'https://archive.org/details/FedFlix',
        title: d.title,
        description: desc || 'مستند علمی زمین‌شناسی / علوم زمین از مجموعه آثار دولتی آمریکا (FedFlix).',
        url: directUrl,
        embedId: directUrl,
        source: 'direct',
        thumbnail: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`,
        category: cls.category,
        archiveCategory: cls.archiveCategory,
        detectedLanguage: detectLanguage(`${d.title} ${desc}`),
        durationSeconds,
        country: 'ایالات متحده',
        licenseHint: d.licenseurl
          ? `مجوز ثبت‌شده در منبع: ${d.licenseurl}`
          : 'مجموعه FedFlix (آثار فدرال ایالات متحده — پیش از پخش نهایی بررسی شود)',
        isPublicDomainOrOpen: true,
        embedStatus: 'direct_stream',
        relevanceScore: cls.score,
        status: 'suggested',
        discoveredAt: now,
        updatedAt: now,
        notes: 'استریم مستقیم MP4 تأییدشده برای پخش اختصاصی بدون امکان جلو/عقب بردن.',
      });
    }

    return {
      summary: {
        sourceName: 'Internet Archive (FedFlix / NASA / USGS)',
        url: 'https://archive.org/details/FedFlix',
        ok: true,
        foundCount: docs.length,
        addedCount: added.length,
        message: `${docs.length} مستند فدرال بررسی شد؛ ${added.length} پیشنهاد جدید استریم مستقیم اضافه شد.`,
      },
      added,
      checked,
      dups,
      irrelevant,
    };
  } catch (err) {
    return {
      summary: {
        sourceName: 'Internet Archive (FedFlix / NASA / USGS)',
        url: 'https://archive.org/details/FedFlix',
        ok: false,
        foundCount: 0,
        addedCount: 0,
        message: err instanceof Error ? err.message : 'خطا در اتصال به Archive.org',
      },
      added,
      checked,
      dups,
      irrelevant,
    };
  }
}

export async function runGeologyDiscoveryScan(params: {
  existingVideos: VideoItem[];
  existingCandidates: DiscoveryCandidate[];
  intervalHours?: number;
}): Promise<{
  newCandidates: DiscoveryCandidate[];
  state: DiscoveryState;
}> {
  const intervalHours = params.intervalHours ?? 24;
  const summaries: DiscoverySourceSummary[] = [];
  const allNew: DiscoveryCandidate[] = [];
  let totalChecked = 0;
  let duplicatesSkipped = 0;
  let irrelevantSkipped = 0;

  for (const meta of INITIAL_WEB_SOURCES) {
    const res = await scanHtmlSourceForVideos(meta, params.existingVideos, [
      ...params.existingCandidates,
      ...allNew,
    ]);
    summaries.push(res.summary);
    allNew.push(...res.added);
    totalChecked += res.checked;
    duplicatesSkipped += res.dups;
    irrelevantSkipped += res.irrelevant;
  }

  const iaRes = await scanArchiveOrgGeologyFeed(params.existingVideos, [
    ...params.existingCandidates,
    ...allNew,
  ]);
  summaries.push(iaRes.summary);
  allNew.push(...iaRes.added);
  totalChecked += iaRes.checked;
  duplicatesSkipped += iaRes.dups;
  irrelevantSkipped += iaRes.irrelevant;

  const nowMs = Date.now();
  return {
    newCandidates: allNew,
    state: {
      lastRunAt: new Date(nowMs).toISOString(),
      nextScheduledRunAt: new Date(nowMs + intervalHours * 3600 * 1000).toISOString(),
      intervalHours,
      totalChecked,
      duplicatesSkipped,
      irrelevantSkipped,
      sourceSummaries: summaries,
    },
  };
}
