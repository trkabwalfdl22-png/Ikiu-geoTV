import {
  computeBroadcastState,
  getSlotsForBroadcastDay,
  getTehranParts,
} from '../../shared/broadcast.ts';
import type {
  BroadcastState,
  NetworkConfig,
  ResolvedScheduleSlot,
  ScheduleSlot,
  VideoItem,
} from '../../shared/types.ts';
import type { WeekScheduleResponse } from './api.ts';

export const BACKEND_REQUIRED_FEATURES: readonly string[] = [
  'جدول پخش مرکزی و مشترک با همگام‌سازی زنده بین همه مخاطبان',
  'مدیریت برنامه‌ها، ویرایش جدول پخش و تأیید محتوا در پنل مدیریت',
  'ذخیره و به‌روزرسانی اطلاعات منابع علمی و بخش کشف برنامه‌های جدید',
  'مدیریت کاربران، احراز هویت مدیران و ثبت پیام‌های ارتباط با ما',
  'ترجمه خودکار، تولید زیرنویس دوزبانه و دوبله صوتی با Gemini API و FFmpeg',
  'موتور پخش مرکزی HLS / LL-HLS و مدیریت وضعیت اضطراری شبکه',
];

export const STATIC_NETWORK_CONFIG: NetworkConfig = {
  officialName: 'تلویزیون اینترنتی انجمن علمی زمین‌شناسی دانشگاه بین‌المللی امام خمینی (ره)',
  englishName: 'Imam Khomeini International University Geological Society Internet Television',
  shortName: 'IKIU GeoTV',
  timezone: 'Asia/Tehran',
  startHour: 0,
  endHour: 24,
  emergencyStop: false,
  emergencyMessage: 'پخش شبکه به دلیل انجام عملیات فنی یا به‌روزرسانی جدول پخش موقتاً متوقف است.',
  offAirHeadline: 'پخش برنامه‌ها در حال حاضر متوقف است.',
  offAirSubtitle: 'پخش عادی شبکه به‌صورت ۲۴ ساعته برقرار است و به‌زودی از سر گرفته می‌شود.',
  offAirNotice: 'پخش رسمی شبکه IKIU GeoTV به‌صورت ۲۴ ساعته در ۷ روز هفته به وقت تهران فعال است.',
  fallbackPolicy: 'play_fallback',
  fallbackVideoId: 'vid-ia-nasa-virtual-earth',
  logoDataUrl: '/assets/aistudio/file_00000000328081f4a41ba5a0888c08e9_72f02371.webp',
  streamMode: 'embed_sync',
  hlsUrl: '',
  strictDedicatedPlayer: true,
};

// Public read-only catalog subset used solely when the frontend is served statically (e.g. GitHub Pages)
// without a connected Backend API server. Contains zero secrets or private admin data.
export const STATIC_PREVIEW_VIDEOS: VideoItem[] = [
  {
    id: 'vid-ia-nasa-virtual-earth',
    title: 'سفر علمی به سیاره زمین از مدار: پوسته، آتشفشان و زمین‌ساخت (NASA)',
    description:
      'تصاویر علمی ناسا از فرایندهای زمین‌ساختی، چینه‌شناسی سطحی و دگرگونی‌های زمین.',
    url: 'https://archive.org/download/Earth_Observatory_NASA_Virtual_Earth/Earth_Observatory_NASA_Virtual_Earth_512kb.mp4',
    embedId: '',
    source: 'direct',
    thumbnail: '/src/assets/images/geo_field_survey_1798225242693.jpg',
    category: 'مستندهای طبیعت، زمین و فرایندهای زمین‌شناختی',
    archiveCategory: 'مستندهای زمین‌شناسی',
    languagePriority: 4,
    durationSeconds: 1800,
    creatorName: 'NASA Earth Observatory / Public Domain',
    creatorUrl: 'https://earthobservatory.nasa.gov/',
    licenseStatus: 'approved',
    licenseNotes: 'Public Domain (NASA)',
    createdAt: '2026-01-01T00:00:00.000Z',
    publishStatus: 'ready',
    allowArchive: true,
    originalLanguage: 'en',
    embedStatus: 'direct_stream',
    subtitleStatus: 'ready',
    subtitleVtt: `WEBVTT

00:00:02.000 --> 00:00:12.000
رصدخانه زمین ناسا: بررسی لایه‌های پوسته، فرایندهای زمین‌ساختی و چرخه سنگ‌ها از مدار زمین.

00:00:12.500 --> 00:00:24.000
داده‌های ماهواره‌ای نقش دگرگونی‌های زمین‌شناختی را در فرسایش حوضه‌های رسوبی نشان می‌دهند.
`,
    subtitleBilingualVtt: `WEBVTT

00:00:02.000 --> 00:00:12.000
رصدخانه زمین ناسا: بررسی لایه‌های پوسته، فرایندهای زمین‌ساختی و چرخه سنگ‌ها از مدار زمین.
⟨EN⟩ NASA Earth Observatory: Exploring crustal layers, tectonic processes, and the rock cycle from orbit.

00:00:12.500 --> 00:00:24.000
داده‌های ماهواره‌ای نقش دگرگونی‌های زمین‌شناختی را در فرسایش حوضه‌های رسوبی نشان می‌دهند.
⟨EN⟩ Satellite telemetry reveals how geological processes reshape sedimentary basins and continental crust.
`,
  },
  {
    id: 'vid-ia-drama-of-steel',
    title: 'داستان فولاد: از سنگ معدن آهن تا متالورژی (آرشیو ملی آمریکا)',
    description:
      'مستند تاریخی و علمی استخراج کانسارهای آهن، فراوری کانی‌ها و تولید آلیاژهای صنعتی.',
    url: 'https://archive.org/download/drama_of_steel_1946/drama_of_steel_1946_512kb.mp4',
    embedId: '',
    source: 'direct',
    thumbnail: '/src/assets/images/geo_volcano_basalt_1798225240575.jpg',
    category: 'زمین‌شناسی اقتصادی',
    archiveCategory: 'زمین‌شناسی اقتصادی',
    languagePriority: 5,
    durationSeconds: 1800,
    creatorName: 'U.S. Bureau of Mines / Public Domain',
    creatorUrl: 'https://archive.org/details/drama_of_steel_1946',
    licenseStatus: 'approved',
    licenseNotes: 'Public Domain (U.S. Bureau of Mines)',
    createdAt: '2026-01-01T00:00:00.000Z',
    publishStatus: 'ready',
    allowArchive: true,
    originalLanguage: 'en',
    embedStatus: 'direct_stream',
    subtitleStatus: 'none',
  },
  {
    id: 'vid-ia-glen-canyon',
    title: 'چینه‌شناسی و فرسایش در دره گلن کانیون (مستند علمی USBR)',
    description:
      'مطالعه لایه‌های ماسه‌سنگی ژوراسیک، رسوب‌شناسی رودخانه‌ای و مهندسی زمین‌شناسی سد.',
    url: 'https://archive.org/download/glen_canyon/glen_canyon_512kb.mp4',
    embedId: '',
    source: 'direct',
    thumbnail: '/src/assets/images/geo_alborz_strata_1798225239882.jpg',
    category: 'چینه‌شناسی',
    archiveCategory: 'سنگ‌شناسی',
    languagePriority: 5,
    durationSeconds: 1620,
    creatorName: 'U.S. Bureau of Reclamation / Public Domain',
    creatorUrl: 'https://archive.org/details/glen_canyon',
    licenseStatus: 'approved',
    licenseNotes: 'Public Domain (USBR)',
    createdAt: '2026-01-01T00:00:00.000Z',
    publishStatus: 'ready',
    allowArchive: true,
    originalLanguage: 'en',
    embedStatus: 'direct_stream',
    subtitleStatus: 'none',
  },
  {
    id: 'vid-ia-volcano-erupts',
    title: 'فوران آتشفشان‌ها و سنگ‌های بازالتی هاوایی (USGS / PD)',
    description:
      'گزارش علمی جریان گدازه‌های بازالتی، پایش لرزه‌نگاری آتشفشان و ساخت‌وساز زمین‌شناسی اقیانوسی.',
    url: 'https://archive.org/download/eruption_of_kilauea_1959/eruption_of_kilauea_1959_512kb.mp4',
    embedId: '',
    source: 'direct',
    thumbnail: '/src/assets/images/geo_volcano_basalt_1798225240575.jpg',
    category: 'آتشفشان‌شناسی',
    archiveCategory: 'مستندهای زمین‌شناسی',
    languagePriority: 5,
    durationSeconds: 1680,
    creatorName: 'USGS / National Park Service (Public Domain)',
    creatorUrl: 'https://www.usgs.gov/educational-resources/usgs-educational-videos-and-animations',
    licenseStatus: 'approved',
    licenseNotes: 'Public Domain (USGS)',
    createdAt: '2026-01-01T00:00:00.000Z',
    publishStatus: 'ready',
    allowArchive: true,
    originalLanguage: 'en',
    embedStatus: 'direct_stream',
    subtitleStatus: 'none',
  },
  {
    id: 'vid-ia-fossil-study',
    title: 'مقدمه دیرینه‌شناسی و فسیل‌های شاخص در لایه‌های رسوبی',
    description:
      'بررسی فسیل‌های راهنما، تعیین سن نسبی لایه‌ها و تاریخچه زیست‌چینه‌شناسی زمین.',
    url: 'https://archive.org/download/FossilsCluesToThePast/FossilsCluesToThePast_512kb.mp4',
    embedId: '',
    source: 'direct',
    thumbnail: '/src/assets/images/geo_fossil_ammonite_1798225241135.jpg',
    category: 'دیرینه‌شناسی',
    archiveCategory: 'دیرینه‌شناسی',
    languagePriority: 5,
    durationSeconds: 1200,
    creatorName: 'Educational Open Archive',
    creatorUrl: 'https://archive.org/details/FossilsCluesToThePast',
    licenseStatus: 'approved',
    licenseNotes: 'Open Educational Archive',
    createdAt: '2026-01-01T00:00:00.000Z',
    publishStatus: 'ready',
    allowArchive: true,
    originalLanguage: 'en',
    embedStatus: 'direct_stream',
    subtitleStatus: 'none',
  },
  {
    id: 'vid-ia-crystals',
    title: 'بلورشناسی و ساختار شبکه‌ای کانی‌های کوارتز و سیلیکات‌ها',
    description:
      'آموزش آزمایشگاهی ساختار بلورها، تقارن کانی‌ها و خواص نوری زیر میکروسکوپ پلاریزان.',
    url: 'https://archive.org/download/crystals_1958/crystals_1958_512kb.mp4',
    embedId: '',
    source: 'direct',
    thumbnail: '/src/assets/images/geo_mineral_quartz_1798225240899.jpg',
    category: 'کانی‌شناسی',
    archiveCategory: 'کانی‌شناسی',
    languagePriority: 5,
    durationSeconds: 1500,
    creatorName: 'Physical Science Study Committee (PSSC)',
    creatorUrl: 'https://archive.org/details/crystals_1958',
    licenseStatus: 'approved',
    licenseNotes: 'Public Educational Archive',
    createdAt: '2026-01-01T00:00:00.000Z',
    publishStatus: 'ready',
    allowArchive: true,
    originalLanguage: 'en',
    embedStatus: 'direct_stream',
    subtitleStatus: 'none',
  },
];

function buildStaticSlotsForDay(dayOfWeek: number): ScheduleSlot[] {
  const slots: ScheduleSlot[] = [];
  let cursorMin = 0;
  let idx = dayOfWeek % STATIC_PREVIEW_VIDEOS.length;
  let order = 1;

  while (cursorMin < 24 * 60) {
    const vid = STATIC_PREVIEW_VIDEOS[idx % STATIC_PREVIEW_VIDEOS.length];
    const mins = Math.max(15, Math.ceil(vid.durationSeconds / 60));
    const remaining = 24 * 60 - cursorMin;
    const slotDuration = Math.min(mins, remaining) * 60;
    slots.push({
      id: `static-slot-${dayOfWeek}-${order}`,
      dayOfWeek,
      startMinute: cursorMin,
      durationSeconds: slotDuration,
      videoId: vid.id,
      order,
      fallbackVideoId: 'vid-ia-nasa-virtual-earth',
    });
    cursorMin += Math.min(mins, remaining);
    idx += 1;
    order += 1;
  }

  return slots;
}

const STATIC_ALL_SLOTS: ScheduleSlot[] = Array.from({ length: 7 }, (_, d) =>
  buildStaticSlotsForDay(d),
).flat();

export function buildStaticBroadcastState(nowMs = Date.now()): BroadcastState {
  return computeBroadcastState(nowMs, STATIC_PREVIEW_VIDEOS, STATIC_ALL_SLOTS, STATIC_NETWORK_CONFIG);
}

export function buildStaticWeekSchedule(nowMs = Date.now()): WeekScheduleResponse {
  const tp = getTehranParts(nowMs);
  const currentSec = tp.hour * 3600 + tp.minute * 60 + tp.second;
  const videosMap = new Map(STATIC_PREVIEW_VIDEOS.map((v) => [v.id, v]));
  const days: Record<number, ResolvedScheduleSlot[]> = {};
  for (let d = 0; d < 7; d++) {
    days[d] = getSlotsForBroadcastDay(
      STATIC_ALL_SLOTS,
      videosMap,
      d,
      tp.dateKey,
      d === tp.weekday ? currentSec : null,
      true,
    );
  }
  return {
    serverNowMs: nowMs,
    todayDateKey: tp.dateKey,
    todayWeekday: tp.weekday,
    days,
    specials: {},
  };
}

export function filterStaticArchive(params: {
  q?: string;
  category?: string;
  lang?: number;
}): { items: VideoItem[] } {
  const q = (params.q ?? '').trim().toLowerCase();
  const category = params.category && params.category !== 'همه دسته‌بندی‌ها' ? params.category : '';
  const lang = Number(params.lang || 0);

  const items = STATIC_PREVIEW_VIDEOS.filter((v) => {
    if (!v.allowArchive) return false;
    if (category && v.archiveCategory !== category && v.category !== category) return false;
    if (lang > 0 && v.languagePriority !== lang) return false;
    if (
      q &&
      !v.title.toLowerCase().includes(q) &&
      !v.description.toLowerCase().includes(q) &&
      !v.creatorName.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  return { items };
}
