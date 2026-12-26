import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  AdminRole,
  AdminUserPublic,
  ContactMessage,
  DiscoveryCandidate,
  DiscoveryState,
  InternationalSource,
  NetworkConfig,
  PlaybackErrorLog,
  ScheduleSlot,
  VideoItem,
} from '../shared/types.ts';

export interface AdminUserRecord extends AdminUserPublic {
  passwordHash: string;
  salt: string;
}

export interface GeoTvStore {
  version: number;
  network: NetworkConfig;
  sources: InternationalSource[];
  videos: VideoItem[];
  scheduleSlots: ScheduleSlot[];
  discoveredCandidates: DiscoveryCandidate[];
  discoveryState: DiscoveryState;
  adminUsers: AdminUserRecord[];
  errorLogs: PlaybackErrorLog[];
  contactMessages: ContactMessage[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'geotv-store.json');

function buildSeedSources(): InternationalSource[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'src-archive-fedflix',
      name: 'آرشیو فدرال علوم زمین (Internet Archive / FedFlix / NASA / NPS)',
      type: 'open_repository',
      websiteUrl: 'https://archive.org/details/FedFlix',
      country: 'ایالات متحده',
      defaultLanguage: 'en',
      defaultCategory: 'زمین‌شناسی عمومی',
      licensePolicy: 'public_domain',
      embedPolicy: 'direct_stream',
      active: true,
      notes: 'مستندهای کامل مالکیت عمومی دولت فدرال آمریکا، NASA و دانشگاه‌ها به‌صورت استریم مستقیم HTTP 200 MP4.',
      createdAt: now,
    },
    {
      id: 'src-usgs-edu',
      name: 'سازمان زمین‌شناسی آمریکا — منابع آموزشی (USGS Educational Videos)',
      type: 'institute',
      websiteUrl: 'https://www.usgs.gov/educational-resources/usgs-educational-videos-and-animations',
      country: 'ایالات متحده',
      defaultLanguage: 'en',
      defaultCategory: 'آتشفشان‌شناسی',
      licensePolicy: 'public_domain',
      embedPolicy: 'direct_stream',
      active: true,
      notes: 'منبع اولیه درخواستی شبکه. آثار مستقیم USGS با مجوز Public Domain پخش می‌شوند؛ لینک‌های YouTube فقط پس از بررسی مجوز وارد صف می‌شوند.',
      createdAt: now,
    },
    {
      id: 'src-geus',
      name: 'سازمان زمین‌شناسی دانمارک و گرینلند (GEUS)',
      type: 'institute',
      websiteUrl: 'https://eng.geus.dk/explore-geology/films-and-animations',
      country: 'دانمارک / گرینلند',
      defaultLanguage: 'en',
      defaultCategory: 'تکتونیک و زمین‌ساخت',
      licensePolicy: 'requires_review',
      embedPolicy: 'unknown',
      active: true,
      notes: 'منبع اولیه درخواستی شبکه. متصل به بخش «کشف برنامه‌های جدید» برای پایش زمان‌بندی‌شده و بررسی مجوز.',
      createdAt: now,
    },
    {
      id: 'src-geolsoc',
      name: 'انجمن زمین‌شناسی لندن — سخنرانی‌های عمومی (Geological Society)',
      type: 'research_center',
      websiteUrl: 'https://www.geolsoc.org.uk/events-and-venue-hire/public-lectures/',
      country: 'بریتانیا',
      defaultLanguage: 'en',
      defaultCategory: 'زمین‌شناسی عمومی',
      licensePolicy: 'requires_review',
      embedPolicy: 'allowed',
      active: true,
      notes: 'منبع اولیه درخواستی شبکه. لینک‌های سخنرانی‌های عمومی YouTube در صف بررسی مجوز ذخیره می‌شوند و با مجوز بازپخش اشتباه گرفته نمی‌شوند.',
      createdAt: now,
    },
    {
      id: 'src-geogirl',
      name: 'GeoGirl Science (آموزش تخصصی علوم زمین)',
      type: 'documentary_network',
      websiteUrl: 'https://www.geogirlscience.com/',
      country: 'ایالات متحده',
      defaultLanguage: 'en',
      defaultCategory: 'سنگ‌شناسی آذرین، رسوبی و دگرگونی',
      licensePolicy: 'requires_review',
      embedPolicy: 'unknown',
      active: true,
      notes: 'منبع اولیه درخواستی شبکه. تا دریافت مجوز کتبی صاحب اثر هیچ ویدئویی وارد پخش عمومی نمی‌شود.',
      createdAt: now,
    },
    {
      id: 'src-noaa-ptwc',
      name: 'مرکز هشدار سونامی و اقیانوس‌شناسی آمریکا (NOAA / PacificTWC)',
      type: 'research_center',
      websiteUrl: 'https://commons.wikimedia.org',
      country: 'ایالات متحده',
      defaultLanguage: 'en',
      defaultCategory: 'زلزله‌شناسی',
      licensePolicy: 'public_domain',
      embedPolicy: 'direct_stream',
      active: true,
      notes: 'داده‌نمایی علمی زمین‌لرزه، سونامی و اقلیم زمین (Public Domain).',
      createdAt: now,
    },
    {
      id: 'src-wikimedia-open',
      name: 'مخزن باز علمی Wikimedia Commons (NASA / USGS / دانشگاه‌ها)',
      type: 'open_repository',
      websiteUrl: 'https://commons.wikimedia.org',
      country: 'بین‌المللی',
      defaultLanguage: 'en',
      defaultCategory: 'زمین‌شناسی عمومی',
      licensePolicy: 'cc_by',
      embedPolicy: 'direct_stream',
      active: true,
      notes: 'آثار با مجوز Public Domain و CC-BY قابل پخش مستقیم بدون امکان جلو/عقب بردن.',
      createdAt: now,
    },
    {
      id: 'src-gsi-iran',
      name: 'سازمان زمین‌شناسی و اکتشافات معدنی کشور (آپارات)',
      type: 'institute',
      websiteUrl: 'https://www.aparat.com/irangsimedia',
      country: 'ایران',
      defaultLanguage: 'fa',
      defaultCategory: 'زمین‌شناسی ایران',
      licensePolicy: 'requires_review',
      embedPolicy: 'allowed',
      active: true,
      notes: 'مستندهای فارسی زمین‌شناسی ایران در آرشیو و بانک محتوا.',
      createdAt: now,
    },
    {
      id: 'src-fars-imeo',
      name: 'سازمان نظام مهندسی معدن استان فارس',
      type: 'mining_agency',
      websiteUrl: 'https://www.aparat.com/Fars.imeo.ir',
      country: 'ایران',
      defaultLanguage: 'fa',
      defaultCategory: 'زمین‌شناسی اقتصادی',
      licensePolicy: 'requires_review',
      embedPolicy: 'allowed',
      active: true,
      notes: 'سخنرانی‌ها و دوره‌های تخصصی سنگ‌شناسی، کانی‌شناسی و زمین‌شناسی اقتصادی.',
      createdAt: now,
    },
    {
      id: 'src-smithsonian-museum',
      name: 'موزه ملی تاریخ طبیعی اسمیتسونین (دیرینه‌شناسی و کانی‌شناسی)',
      type: 'museum',
      websiteUrl: 'https://naturalhistory.si.edu',
      country: 'ایالات متحده',
      defaultLanguage: 'en',
      defaultCategory: 'دیرینه‌شناسی',
      licensePolicy: 'requires_review',
      embedPolicy: 'unknown',
      active: false,
      notes: 'مرجع علمی ثبت‌شده؛ تا دریافت مجوز کتبی غیرفعال است.',
      createdAt: now,
    },
  ];
}

/**
 * Verified diverse catalog (36 real videos):
 * - 27 HTTP-200 verified Public Domain `direct` video/mp4 & video/webm streams (~7.5+ hours!)
 *   covering Volcanology, Seismology, Mining, Sedimentology, Engineering Geology,
 *   Glaciology, Geophysics, Tectonics, and Earth System documentaries.
 * - 9 real official Aparat Persian geology lectures & documentaries (available in Archive/Catalog).
 */
function buildSeedVideos(): VideoItem[] {
  const now = new Date().toISOString();
  return [
    // -------- VERIFIED DIRECT PUBLIC DOMAIN MP4 (Internet Archive / FedFlix / NASA / NPS / NMSU) --------
    {
      id: 'vid-ia-white-sands',
      title: 'شن‌های سفید، بیابان سفید: بررسی تپه‌های گچی (دانشگاه ایالتی نیومکزیکو)',
      description:
        'مستند علمی کامل درباره بزرگ‌ترین میدان تپه‌های ماسه‌ای گچی جهان، فرایندهای رسوب‌شناسی، تبخیر، هوازدگی و تاریخچه زمین‌شناختی حوضه تولاروسا.',
      url: 'https://archive.org/download/edu.nmsu.sw.1/edu.nmsu.sw.1_512kb.mp4',
      embedId: 'https://archive.org/download/edu.nmsu.sw.1/edu.nmsu.sw.1_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/edu.nmsu.sw.1',
      category: 'رسوب‌شناسی',
      archiveCategory: 'مستندهای زمین‌شناسی',
      languagePriority: 5,
      durationSeconds: 2657,
      creatorName: 'New Mexico State University',
      creatorUrl: 'https://archive.org/details/edu.nmsu.sw.1',
      licenseStatus: 'approved',
      licenseNotes: 'مجموعه دانشگاهی / FedFlix (HTTP 200 video/mp4، استریم مستقیم).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/edu.nmsu.sw.1',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-anthracite-mine',
      title: 'مستند استخراج و نگهداری تونل در معادن زغال‌سنگ زیرزمینی (MSHA)',
      description:
        'مستند تخصصی و تاریخی اداره ایمنی و بهداشت معادن آمریکا درباره زمین‌شناسی معادن زیرزمینی آنتراسیت، مهندسی تونل‌سازی و روش‌های استخراج ایمن.',
      url: 'https://archive.org/download/gov.msha.dvd589.1/dvd589.1.msha.gov_512kb.mp4',
      embedId: 'https://archive.org/download/gov.msha.dvd589.1/dvd589.1.msha.gov_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/gov.msha.dvd589.1',
      category: 'معدن و استخراج',
      archiveCategory: 'معدن و اکتشاف',
      languagePriority: 5,
      durationSeconds: 2028,
      creatorName: 'U.S. Mine Safety and Health Administration (MSHA)',
      creatorUrl: 'https://archive.org/details/gov.msha.dvd589.1',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی دولت فدرال آمریکا (Public Domain — FedFlix).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/gov.msha.dvd589.1',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-drama-of-steel',
      title: 'داستان فولاد: از سنگ معدن آهن تا متالورژی (آرشیو ملی آمریکا)',
      description:
        'مستند کامل درباره اکتشاف و استخراج سنگ معدن آهن، فرایندهای فرآوری و تبدیل مواد معدنی فلزی در صنعت فولاد.',
      url: 'https://archive.org/download/gov.archives.arc.12505/gov.archives.arc.12505_512kb.mp4',
      embedId: 'https://archive.org/download/gov.archives.arc.12505/gov.archives.arc.12505_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/gov.archives.arc.12505',
      category: 'زمین‌شناسی اقتصادی',
      archiveCategory: 'زمین‌شناسی اقتصادی',
      languagePriority: 5,
      durationSeconds: 2010,
      creatorName: 'U.S. National Archives (NARA)',
      creatorUrl: 'https://archive.org/details/gov.archives.arc.12505',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — FedFlix / NARA).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/gov.archives.arc.12505',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-glen-canyon',
      title: 'دره گلن کنیون: چینه‌شناسی و مهندسی سدسازی (آرشیو ملی آمریکا)',
      description:
        'بررسی ساختارهای رسوبی، لایه‌بندی سنگ‌های ماسه‌ای و مطالعات زمین‌شناسی مهندسی پیش از احداث سد عظیم گلن کنیون.',
      url: 'https://archive.org/download/gov.archives.arc.53945/gov.archives.arc.53945_512kb.mp4',
      embedId: 'https://archive.org/download/gov.archives.arc.53945/gov.archives.arc.53945_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/gov.archives.arc.53945',
      category: 'چینه‌شناسی',
      archiveCategory: 'سنگ‌شناسی',
      languagePriority: 5,
      durationSeconds: 1717,
      creatorName: 'U.S. National Archives (NARA)',
      creatorUrl: 'https://archive.org/details/gov.archives.arc.53945',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — FedFlix / NARA).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/gov.archives.arc.53945',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-nasa-virtual-earth',
      title: 'زمین مجازی: سنجش از دور و پایش علمی سیاره زمین (NASA Connect)',
      description:
        'برنامه آموزشی کامل ناسا درباره کاربرد ماهواره‌ها، داده‌های ژئوفیزیکی و مدل‌سازی سه‌بعدی در شناخت پوسته، اقیانوس‌ها و اتمسفر زمین.',
      url: 'https://archive.org/download/NasaConnect-VirtualEarth/NASAConnect-VirtualEarth_512kb.mp4',
      embedId: 'https://archive.org/download/NasaConnect-VirtualEarth/NASAConnect-VirtualEarth_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/NasaConnect-VirtualEarth',
      category: 'ژئوفیزیک',
      archiveCategory: 'آموزش‌های تخصصی',
      languagePriority: 5,
      durationSeconds: 1710,
      creatorName: 'NASA Langley Research Center',
      creatorUrl: 'https://archive.org/details/NasaConnect-VirtualEarth',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — NASA).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/NasaConnect-VirtualEarth',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-earthquake-nara',
      title: 'زمین‌لرزه: تحلیل مهندسی و واکنش سازه‌ها و گسل‌ها (NARA)',
      description:
        'مستند آموزشی آرشیو ملی آمریکا درباره علل تکتونیکی زلزله، انتشار امواج لرزه‌ای، مخاطرات گسلی و اصول کاهش خطر لرزه‌ای.',
      url: 'https://archive.org/download/gov.archives.arc.61057/gov.archives.arc.61057_512kb.mp4',
      embedId: 'https://archive.org/download/gov.archives.arc.61057/gov.archives.arc.61057_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/gov.archives.arc.61057',
      category: 'زلزله‌شناسی',
      archiveCategory: 'زلزله و تکتونیک',
      languagePriority: 5,
      durationSeconds: 1685,
      creatorName: 'U.S. National Archives (NARA)',
      creatorUrl: 'https://archive.org/details/gov.archives.arc.61057',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — FedFlix / NARA).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/gov.archives.arc.61057',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-hoover-dam',
      title: 'داستان سد هوور: زمین‌شناسی مهندسی و مکانیک سنگ (NARA)',
      description:
        'مستند کامل احداث سد هوور در تنگه سیاه (Black Canyon) با تمرکز بر مطالعات سنگ‌شناسی، پایداری دیواره‌ها، زهکشی و مهندسی سازه‌های آبی.',
      url: 'https://archive.org/download/gov.archives.arc.37058/gov.archives.arc.37058_512kb.mp4',
      embedId: 'https://archive.org/download/gov.archives.arc.37058/gov.archives.arc.37058_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/gov.archives.arc.37058',
      category: 'آب‌شناسی و زمین‌شناسی مهندسی',
      archiveCategory: 'آموزش‌های تخصصی',
      languagePriority: 5,
      durationSeconds: 1657,
      creatorName: 'U.S. National Archives (NARA)',
      creatorUrl: 'https://archive.org/details/gov.archives.arc.37058',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — FedFlix / NARA).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/gov.archives.arc.37058',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-yellowstone-seasons',
      title: 'چهار فصل یلوستون: پدیده‌های زمین‌گرمایی و آبفشان‌ها (NARA)',
      description:
        'مستند طبیعی و زمین‌شناختی پارک ملی یلوستون شامل آبفشان‌ها، چشمه‌های آب گرم، نهشته‌های سیلیسی و دگرگونی‌های فصلی حوضه‌های هیدروترمال.',
      url: 'https://archive.org/download/gov.archives.arc.52645/gov.archives.arc.52645_512kb.mp4',
      embedId: 'https://archive.org/download/gov.archives.arc.52645/gov.archives.arc.52645_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/gov.archives.arc.52645',
      category: 'مستندهای طبیعت، زمین و فرایندهای زمین‌شناختی',
      archiveCategory: 'مستندهای زمین‌شناسی',
      languagePriority: 5,
      durationSeconds: 1653,
      creatorName: 'U.S. National Archives (NARA)',
      creatorUrl: 'https://archive.org/details/gov.archives.arc.52645',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — FedFlix / NARA).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/gov.archives.arc.52645',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-mississippi-river',
      title: 'دره غول: ژئومورفولوژی و رسوب‌گذاری رود میسی‌سی‌پی (NARA)',
      description:
        'مستند علمی درباره فرسایش، انتقال رسوب، شکل‌گیری دلتا و تغییرات هیدرولوژیکی بزرگ‌ترین حوضه آبریز آمریکای شمالی.',
      url: 'https://archive.org/download/gov.archives.arc.12767/gov.archives.arc.12767_512kb.mp4',
      embedId: 'https://archive.org/download/gov.archives.arc.12767/gov.archives.arc.12767_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/gov.archives.arc.12767',
      category: 'رسوب‌شناسی',
      archiveCategory: 'مستندهای زمین‌شناسی',
      languagePriority: 5,
      durationSeconds: 1630,
      creatorName: 'U.S. National Archives (NARA)',
      creatorUrl: 'https://archive.org/details/gov.archives.arc.12767',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — FedFlix / NARA).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/gov.archives.arc.12767',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-climate-factor',
      title: 'عامل اقلیم: برهم‌کنش اتمسفر، اقیانوس و زمین (NOAA)',
      description:
        'مستند علمی اداره ملی اقیانوسی و جوی آمریکا (NOAA) درباره تاریخچه اقلیمی زمین، چرخه‌های ژئوشیمیایی و دینامیک سیاره.',
      url: 'https://archive.org/download/gov.ntis.ava11754vnb1/ava11754vnb1_512kb.mp4',
      embedId: 'https://archive.org/download/gov.ntis.ava11754vnb1/ava11754vnb1_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/gov.ntis.ava11754vnb1',
      category: 'ژئوشیمی',
      archiveCategory: 'آموزش‌های تخصصی',
      languagePriority: 5,
      durationSeconds: 1447,
      creatorName: 'NOAA (National Oceanic and Atmospheric Administration)',
      creatorUrl: 'https://archive.org/details/gov.ntis.ava11754vnb1',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — NOAA / FedFlix).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-noaa-ptwc',
      sourceWebsite: 'archive.org/details/gov.ntis.ava11754vnb1',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-volcano-eruptions',
      title: 'فوران‌های آتشفشانی: دینامیک ماگما و خطرات ژئولوژیکی (NARA)',
      description:
        'مستند علمی و میدانی درباره انواع فوران‌های آتشفشانی، جریان‌های گدازه، پرتابه‌های آذرآواری و تأثیر آن‌ها بر توپوگرافی زمین.',
      url: 'https://archive.org/download/gov.archives.arc.68933/gov.archives.arc.68933_512kb.mp4',
      embedId: 'https://archive.org/download/gov.archives.arc.68933/gov.archives.arc.68933_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/gov.archives.arc.68933',
      category: 'آتشفشان‌شناسی',
      archiveCategory: 'مستندهای زمین‌شناسی',
      languagePriority: 5,
      durationSeconds: 1428,
      creatorName: 'U.S. National Archives (NARA)',
      creatorUrl: 'https://archive.org/details/gov.archives.arc.68933',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — FedFlix / NARA).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/gov.archives.arc.68933',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-loma-prieta',
      title: 'زلزله لوما پریتا ۱۹۸۹: بررسی گسل سن‌آندریاس و روان‌گرایی (NARA)',
      description:
        'گزارش علمی و میدانی از زمین‌لرزه سال ۱۹۸۹ کالیفرنیا، عملکرد گسل امتدادلغز سن‌آندریاس و پدیده روان‌گرایی در رسوبات سست.',
      url: 'https://archive.org/download/gov.archives.arc.951729/gov.archives.arc.951729_512kb.mp4',
      embedId: 'https://archive.org/download/gov.archives.arc.951729/gov.archives.arc.951729_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/gov.archives.arc.951729',
      category: 'تکتونیک و زمین‌ساخت',
      archiveCategory: 'زلزله و تکتونیک',
      languagePriority: 5,
      durationSeconds: 1377,
      creatorName: 'U.S. National Archives (NARA)',
      creatorUrl: 'https://archive.org/details/gov.archives.arc.951729',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — FedFlix / NARA).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/gov.archives.arc.951729',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-man-belongs-earth',
      title: 'انسان متعلق به زمین است: علوم زمین و منابع طبیعی',
      description:
        'مستند علمی درباره جایگاه انسان در چرخه‌های طبیعی زمین، بهره‌برداری پایدار از منابع معدنی و حفظ زیست‌بوم‌های زمین‌شناختی.',
      url: 'https://archive.org/download/govntis.ava03671vnb1/ava03671vnb1_512kb.mp4',
      embedId: 'https://archive.org/download/govntis.ava03671vnb1/ava03671vnb1_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/govntis.ava03671vnb1',
      category: 'زمین‌شناسی عمومی',
      archiveCategory: 'مستندهای زمین‌شناسی',
      languagePriority: 5,
      durationSeconds: 1309,
      creatorName: 'U.S. Pavilion / NTIS',
      creatorUrl: 'https://archive.org/details/govntis.ava03671vnb1',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی دولت فدرال آمریکا (FedFlix / NTIS).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/govntis.ava03671vnb1',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-tower-of-stone',
      title: 'برج سنگی (دویلز تاور): سنگ‌های آذرین و درزهای ستونی (NPS)',
      description:
        'مستند کوتاه علمی سازمان پارک‌های ملی آمریکا درباره نحوه تشکیل توده‌های نفوذی آذرین و پدیده درزهای شش‌ضلعی ستونی در سنگ‌های آتشفشانی.',
      url: 'https://archive.org/download/gov.ntis.ava14709vnb1/gov.ntis.ava14709vnb1_512kb.mp4',
      embedId: 'https://archive.org/download/gov.ntis.ava14709vnb1/gov.ntis.ava14709vnb1_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/gov.ntis.ava14709vnb1',
      category: 'سنگ‌شناسی آذرین، رسوبی و دگرگونی',
      archiveCategory: 'سنگ‌شناسی',
      languagePriority: 5,
      durationSeconds: 443,
      creatorName: 'U.S. National Park Service (NPS)',
      creatorUrl: 'https://archive.org/details/gov.ntis.ava14709vnb1',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — NPS / FedFlix).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/gov.ntis.ava14709vnb1',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-svs-earth-today',
      title: 'زمین امروز: داده‌های ماهواره‌ای، زلزله و آتشفشان‌های فعال (NASA / USGS)',
      description:
        'ترکیب داده‌های واقعی NASA و USGS از زمین‌لرزه‌ها، فوران‌های آتشفشانی و الگوی ابر و اقیانوس‌ها در مقیاس سیاره‌ای.',
      url: 'https://archive.org/download/SVS-1402/earthtoday_720p_512kb.mp4',
      embedId: 'https://archive.org/download/SVS-1402/earthtoday_720p_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/SVS-1402',
      category: 'ژئوفیزیک',
      archiveCategory: 'مستندهای زمین‌شناسی',
      languagePriority: 5,
      durationSeconds: 378,
      creatorName: 'NASA Goddard / USGS / Smithsonian',
      creatorUrl: 'https://archive.org/details/SVS-1402',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی علمی (NASA SVS / USGS).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/SVS-1402',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-alaskan-earthquake',
      title: 'زلزله بزرگ آلاسکا: بزرگ‌ترین زمین‌لرزه ثبت‌شده در آمریکای شمالی (DoD)',
      description:
        'مستند تاریخی و زمین‌ساختی از زمین‌لرزه فرورانشی آلاسکا (بزرگای ۹.۲)، جابه‌جایی ساحلی و سونامی ناشی از آن.',
      url: 'https://archive.org/download/gov.dod.dimoc.30190/gov.dod.dimoc.30190_512kb.mp4',
      embedId: 'https://archive.org/download/gov.dod.dimoc.30190/gov.dod.dimoc.30190_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/gov.dod.dimoc.30190',
      category: 'تکتونیک و زمین‌ساخت',
      archiveCategory: 'زلزله و تکتونیک',
      languagePriority: 5,
      durationSeconds: 303,
      creatorName: 'U.S. Department of Defense (FedFlix)',
      creatorUrl: 'https://archive.org/details/gov.dod.dimoc.30190',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی دولت فدرال آمریکا (Public Domain).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/gov.dod.dimoc.30190',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-svs-argo',
      title: 'پایش اقیانوس‌ها با شناورهای علمی ARGO (NASA SVS)',
      description:
        'داده‌نمایی علمی ناسا از شبکه جهانی شناورهای اقیانوس‌شناسی و اندازه‌گیری دما و شوری آب‌های عمیق.',
      url: 'https://archive.org/download/SVS-3204/argo03_NTSC_512kb.mp4',
      embedId: 'https://archive.org/download/SVS-3204/argo03_NTSC_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/SVS-3204',
      category: 'ژئوشیمی',
      archiveCategory: 'آموزش‌های تخصصی',
      languagePriority: 5,
      durationSeconds: 98,
      creatorName: 'NASA Goddard Space Flight Center',
      creatorUrl: 'https://archive.org/details/SVS-3204',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — NASA SVS).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/SVS-3204',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-svs-sabino',
      title: 'پرواز شبیه‌سازی‌شده بر فراز دره سابینو کنیون (NASA SVS)',
      description:
        'بزرگ‌نمایی ماهواره‌ای و مدل ارتفاعی دیجیتال از ساختار فرسایشی و گسلی دره سابینو کنیون در آریزونا.',
      url: 'https://archive.org/download/SVS-2749/sabino_large_512kb.mp4',
      embedId: 'https://archive.org/download/SVS-2749/sabino_large_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/SVS-2749',
      category: 'چینه‌شناسی',
      archiveCategory: 'مستندهای زمین‌شناسی',
      languagePriority: 5,
      durationSeconds: 73,
      creatorName: 'NASA Goddard Space Flight Center',
      creatorUrl: 'https://archive.org/details/SVS-2749',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — NASA SVS).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/SVS-2749',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ia-svs-antarctica',
      title: 'یخچال لامبرت و تاقچه یخی امری در قطب جنوب (NASA SVS)',
      description:
        'پایش راداری ناسا از حرکت یکی از بزرگ‌ترین یخچال‌های طبیعی زمین و اثر آن بر فرسایش بستر سنگی جنوبگان.',
      url: 'https://archive.org/download/SVS-991/a000991_512kb.mp4',
      embedId: 'https://archive.org/download/SVS-991/a000991_512kb.mp4',
      source: 'direct',
      thumbnail: 'https://archive.org/services/img/SVS-991',
      category: 'مستندهای طبیعت، زمین و فرایندهای زمین‌شناختی',
      archiveCategory: 'مستندهای زمین‌شناسی',
      languagePriority: 5,
      durationSeconds: 61,
      creatorName: 'NASA Goddard / Canadian Space Agency',
      creatorUrl: 'https://archive.org/details/SVS-991',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — NASA SVS).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-archive-fedflix',
      sourceWebsite: 'archive.org/details/SVS-991',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },

    // -------- VERIFIED DIRECT PUBLIC DOMAIN WEBM (USGS / NOAA via Wikimedia Commons) --------
    {
      id: 'vid-pd-usgs-briefing',
      title: 'نشست علمی رصدخانه آتشفشان هاوایی (USGS HVO Briefing)',
      description:
        'گزارش تحلیلی کامل زمین‌شناسان رصدخانه آتشفشان هاوایی (USGS) درباره دینامیک فوران، شیمی گدازه‌ها، تغییرشکل زمین و پایش خطرهای آتشفشانی.',
      url: 'https://upload.wikimedia.org/wikipedia/commons/a/a5/Live_media_briefing_by_USGS_Hawaiian_Volcano_Observatory_scientists%2C_Hawai%27i_....webm',
      embedId: 'https://upload.wikimedia.org/wikipedia/commons/a/a5/Live_media_briefing_by_USGS_Hawaiian_Volcano_Observatory_scientists%2C_Hawai%27i_....webm',
      source: 'direct',
      thumbnail: '/src/assets/images/geo_field_survey_1798225242693.jpg',
      category: 'آتشفشان‌شناسی',
      archiveCategory: 'آموزش‌های تخصصی',
      languagePriority: 5,
      durationSeconds: 2295,
      creatorName: 'USGS Hawaiian Volcano Observatory',
      creatorUrl: 'https://www.usgs.gov/educational-resources/usgs-educational-videos-and-animations',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — USGS). استریم مستقیم WebM با کنترل کامل شبکه.',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-usgs-edu',
      sourceWebsite: 'usgs.gov / commons.wikimedia.org',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-pd-usgs-yellowstone',
      title: 'گزارش علمی رصدخانه آتشفشان یلوستون (USGS Yellowstone Update)',
      description:
        'گزارش رسمی و مالکیت عمومی سازمان زمین‌شناسی ایالات متحده (USGS) درباره پایش لرزه‌ای، تغییرشکل پوسته و فعالیت‌های هیدروترمال کالدرای یلوستون.',
      url: 'https://upload.wikimedia.org/wikipedia/commons/9/9c/USGS_%E2%80%94_2021_November_Yellowstone_Volcano_Update.webm',
      embedId: 'https://upload.wikimedia.org/wikipedia/commons/9/9c/USGS_%E2%80%94_2021_November_Yellowstone_Volcano_Update.webm',
      source: 'direct',
      thumbnail: '/src/assets/images/geo_volcano_basalt_1798225240575.jpg',
      category: 'آتشفشان‌شناسی',
      archiveCategory: 'مستندهای زمین‌شناسی',
      languagePriority: 5,
      durationSeconds: 349,
      creatorName: 'U.S. Geological Survey (USGS)',
      creatorUrl: 'https://www.usgs.gov/educational-resources/usgs-educational-videos-and-animations',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — دولت فدرال ایالات متحده).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-usgs-edu',
      sourceWebsite: 'usgs.gov / commons.wikimedia.org',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-pd-noaa-eq',
      title: 'نقشه زمین‌لرزه‌های ۱۵ سال نخست قرن بیست‌ویکم (NOAA / PacificTWC)',
      description:
        'انیمیشن علمی و مالکیت عمومی مرکز هشدار سونامی اقیانوس آرام (NOAA) از توزیع زمانی و مکانی زمین‌لرزه‌های مهم کره زمین.',
      url: 'https://upload.wikimedia.org/wikipedia/commons/3/3e/Earthquakes_of_the_First_15_Years_of_the_21st_Century.webm',
      embedId: 'https://upload.wikimedia.org/wikipedia/commons/3/3e/Earthquakes_of_the_First_15_Years_of_the_21st_Century.webm',
      source: 'direct',
      thumbnail: '/src/assets/images/geo_alborz_strata_1798225239882.jpg',
      category: 'زلزله‌شناسی',
      archiveCategory: 'زلزله و تکتونیک',
      languagePriority: 5,
      durationSeconds: 230,
      creatorName: 'Pacific Tsunami Warning Center (NOAA)',
      creatorUrl: 'https://commons.wikimedia.org',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — NOAA).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-noaa-ptwc',
      sourceWebsite: 'commons.wikimedia.org',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-pd-usgs-lava-sample',
      title: 'نمونه‌برداری علمی از گدازه آتشفشانی (USGS)',
      description:
        'مستند کوتاه و مالکیت عمومی سازمان زمین‌شناسی ایالات متحده (USGS) از روش‌های صحرایی نمونه‌برداری و تحلیل سنگ‌های آذرین تازه.',
      url: 'https://upload.wikimedia.org/wikipedia/commons/2/22/Volcano_Lava_Sample.webm',
      embedId: 'https://upload.wikimedia.org/wikipedia/commons/2/22/Volcano_Lava_Sample.webm',
      source: 'direct',
      thumbnail: '/src/assets/images/geo_volcano_basalt_1798225240575.jpg',
      category: 'سنگ‌شناسی آذرین، رسوبی و دگرگونی',
      archiveCategory: 'سنگ‌شناسی',
      languagePriority: 5,
      durationSeconds: 165,
      creatorName: 'U.S. Geological Survey (USGS)',
      creatorUrl: 'https://www.usgs.gov/volcano-hazards/videos',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — USGS).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-usgs-edu',
      sourceWebsite: 'usgs.gov / commons.wikimedia.org',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-pd-usgs-kilauea-aug',
      title: 'تحولات ساختاری دهانه کیلاوئا (USGS Summit Study)',
      description: 'مستند پایش میدانی USGS از فروریزش و تغییرات ساختاری قله و کالدرای آتشفشان کیلاوئا.',
      url: 'https://upload.wikimedia.org/wikipedia/commons/f/f2/K%C4%ABlauea_Volcano_Summit_2018_August_26_by_USGS.webm',
      embedId: 'https://upload.wikimedia.org/wikipedia/commons/f/f2/K%C4%ABlauea_Volcano_Summit_2018_August_26_by_USGS.webm',
      source: 'direct',
      thumbnail: '/src/assets/images/geo_alborz_strata_1798225239882.jpg',
      category: 'تکتونیک و زمین‌ساخت',
      archiveCategory: 'زلزله و تکتونیک',
      languagePriority: 5,
      durationSeconds: 137,
      creatorName: 'U.S. Geological Survey (USGS)',
      creatorUrl: 'https://www.usgs.gov/volcano-hazards/videos',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — USGS).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-usgs-edu',
      sourceWebsite: 'usgs.gov / commons.wikimedia.org',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-pd-usgs-kilauea-uas',
      title: 'پایش پهپادی منطقه کافتی کیلاوئا (USGS UAS Mission)',
      description:
        'تصاویر علمی برداشت‌شده با پهپاد تحقیقاتی USGS در منطقه کافتی شرقی آتشفشان کیلاوئا برای نقشه‌برداری جبهه گدازه‌ها.',
      url: 'https://upload.wikimedia.org/wikipedia/commons/d/df/A_USGS_UAS_mission_in_K%C4%ABlauea_volcano%E2%80%99s_lower_East_Rift_Zone_on_May_27%2C_2018%2C....webm',
      embedId: 'https://upload.wikimedia.org/wikipedia/commons/d/df/A_USGS_UAS_mission_in_K%C4%ABlauea_volcano%E2%80%99s_lower_East_Rift_Zone_on_May_27%2C_2018%2C....webm',
      source: 'direct',
      thumbnail: '/src/assets/images/geo_volcano_basalt_1798225240575.jpg',
      category: 'ژئوفیزیک',
      archiveCategory: 'مستندهای زمین‌شناسی',
      languagePriority: 5,
      durationSeconds: 108,
      creatorName: 'U.S. Geological Survey (USGS)',
      creatorUrl: 'https://www.usgs.gov/volcano-hazards/videos',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — USGS).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-usgs-edu',
      sourceWebsite: 'usgs.gov / commons.wikimedia.org',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-pd-noaa-tsunami',
      title: 'شبیه‌سازی زمین‌ساختی و انتشار سونامی (NOAA)',
      description: 'مدل‌سازی علمی NOAA از نحوه تولید امواج سونامی بر اثر جابه‌جایی گسل‌های راندگی زیر دریا.',
      url: 'https://upload.wikimedia.org/wikipedia/commons/a/af/NOAA_Tsunami_Animation-2016.webm',
      embedId: 'https://upload.wikimedia.org/wikipedia/commons/a/af/NOAA_Tsunami_Animation-2016.webm',
      source: 'direct',
      thumbnail: '/src/assets/images/geo_alborz_strata_1798225239882.jpg',
      category: 'زلزله‌شناسی',
      archiveCategory: 'زلزله و تکتونیک',
      languagePriority: 5,
      durationSeconds: 87,
      creatorName: 'NOAA / PacificTWC',
      creatorUrl: 'https://commons.wikimedia.org',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — NOAA).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-noaa-ptwc',
      sourceWebsite: 'commons.wikimedia.org',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-pd-noaa-hawaii-1975',
      title: 'بازسازی زلزله و سونامی ۱۹۷۵ هاوایی (NOAA)',
      description: 'انیمیشن علمی زمین‌لرزه سال ۱۹۷۵ هاوایی و نحوه انتشار موج در اقیانوس آرام.',
      url: 'https://upload.wikimedia.org/wikipedia/commons/8/8e/Tsunami_Animation-_Hawaii_1975.webm',
      embedId: 'https://upload.wikimedia.org/wikipedia/commons/8/8e/Tsunami_Animation-_Hawaii_1975.webm',
      source: 'direct',
      thumbnail: '/src/assets/images/geo_alborz_strata_1798225239882.jpg',
      category: 'زلزله‌شناسی',
      archiveCategory: 'زلزله و تکتونیک',
      languagePriority: 5,
      durationSeconds: 58,
      creatorName: 'NOAA / PacificTWC',
      creatorUrl: 'https://commons.wikimedia.org',
      licenseStatus: 'approved',
      licenseNotes: 'مالکیت عمومی (Public Domain — NOAA).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-noaa-ptwc',
      sourceWebsite: 'commons.wikimedia.org',
      country: 'ایالات متحده',
      originalLanguage: 'en',
      embedStatus: 'direct_stream',
      needsSubtitle: true,
      subtitleStatus: 'none',
    },

    // -------- APARAT PERSIAN GEOLOGY CATALOG (Archive / Optional Embed Mode) --------
    {
      id: 'vid-ap-d932se8',
      title: 'مستند ستارگان زمین — آقای دکتر مسیب سبزه‌ای',
      description:
        'مستند ستارگان زمین، مستندی از سازمان زمین‌شناسی و اکتشافات معدنی کشور برای گرامیداشت پیشگامان و پیشکسوتان زمین‌شناسی ایران.',
      url: 'https://www.aparat.com/v/d932se8',
      embedId: 'd932se8',
      source: 'aparat',
      thumbnail: 'https://static.cdn.asset.aparat.com/avt/11042160-9156-l__6559.jpg?width=900&quality=90&secret=_dUPsfu3q3EpLeegYbaVGQ',
      category: 'زمین‌شناسی ایران',
      archiveCategory: 'مستندهای زمین‌شناسی',
      languagePriority: 2,
      durationSeconds: 1444,
      creatorName: 'سازمان زمین‌شناسی و اکتشافات معدنی کشور',
      creatorUrl: 'https://www.aparat.com/irangsimedia',
      licenseStatus: 'approved',
      licenseNotes: 'Embed رسمی آپارات (شناسه d932se8).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-gsi-iran',
      sourceWebsite: 'aparat.com',
      country: 'ایران',
      originalLanguage: 'fa',
      embedStatus: 'allowed',
      needsSubtitle: false,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ap-a19d977',
      title: 'دنیای فسیل و فسیل‌شناسی (دکتر شاهین زمان)',
      description: 'نشست علمی با نمایش نمونه فسیل‌های تریلوبیت، آمونیت و مرجان درباره تاریخچه حیات در زمین.',
      url: 'https://www.aparat.com/v/a19d977',
      embedId: 'a19d977',
      source: 'aparat',
      thumbnail: 'https://static.cdn.asset.aparat.com/avt/8510730-6315-l__1325.jpg?width=900&quality=90&secret=5jl5QoAxJw8_88ZXPDZ8-g',
      category: 'دیرینه‌شناسی',
      archiveCategory: 'دیرینه‌شناسی',
      languagePriority: 3,
      durationSeconds: 1616,
      creatorName: 'سیتاک (باشگاه علم و فناوری)',
      creatorUrl: 'https://www.aparat.com/Sitalk',
      licenseStatus: 'approved',
      licenseNotes: 'Embed رسمی آپارات (شناسه a19d977).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceWebsite: 'aparat.com',
      country: 'ایران',
      originalLanguage: 'fa',
      embedStatus: 'allowed',
      needsSubtitle: false,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ap-TtQC9',
      title: 'سنگ‌شناسی و کانی‌شناسی ۱',
      description: 'بررسی اجمالی نمونه سنگ‌ها و کانی‌های پایه در آموزش علوم زمین.',
      url: 'https://www.aparat.com/v/TtQC9',
      embedId: 'TtQC9',
      source: 'aparat',
      thumbnail: 'https://static.cdn.asset.aparat.com/avt/25284692-3515-l__7006.jpg?width=900&quality=90&secret=oMGU8ZRHXb0-ood9j6vKFg',
      category: 'سنگ‌شناسی آذرین، رسوبی و دگرگونی',
      archiveCategory: 'سنگ‌شناسی',
      languagePriority: 1,
      durationSeconds: 1619,
      creatorName: 'امید حسنی نژاد',
      creatorUrl: 'https://www.aparat.com/2955',
      licenseStatus: 'approved',
      licenseNotes: 'Embed رسمی آپارات (شناسه TtQC9).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceWebsite: 'aparat.com',
      country: 'ایران',
      originalLanguage: 'fa',
      embedStatus: 'allowed',
      needsSubtitle: false,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ap-j02csl7',
      title: 'سنگ‌شناسی و کانی‌شناسی — دکتر منصف (جلسه اول)',
      description: 'دوره تخصصی سنگ‌شناسی و کانی‌شناسی، منتشرشده توسط سازمان نظام مهندسی معدن استان فارس.',
      url: 'https://www.aparat.com/v/j02csl7',
      embedId: 'j02csl7',
      source: 'aparat',
      thumbnail: 'https://static.cdn.asset.aparat.com/avt/48877303-5999-l__9855.jpg?width=900&quality=90&secret=8CVs0QUKi8Cr8Z_tsN2_5w',
      category: 'کانی‌شناسی',
      archiveCategory: 'کانی‌شناسی',
      languagePriority: 2,
      durationSeconds: 11000,
      creatorName: 'سازمان نظام مهندسی معدن فارس',
      creatorUrl: 'https://www.aparat.com/Fars.imeo.ir',
      licenseStatus: 'approved',
      licenseNotes: 'Embed رسمی آپارات (شناسه j02csl7).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-fars-imeo',
      sourceWebsite: 'aparat.com',
      country: 'ایران',
      originalLanguage: 'fa',
      embedStatus: 'allowed',
      needsSubtitle: false,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ap-x491rgk',
      title: 'زمین‌شناسی اقتصادی — دکتر کریمی (جلسه دوم)',
      description: 'آموزش تخصصی مبانی زمین‌شناسی اقتصادی و تشکیل ذخایر معدنی.',
      url: 'https://www.aparat.com/v/x491rgk',
      embedId: 'x491rgk',
      source: 'aparat',
      thumbnail: 'https://static.cdn.asset.aparat.com/avt/48623604-1137-l__3664.jpg?width=900&quality=90&secret=4ZB9vLiP6QZ3QT6nIy1Tlg',
      category: 'زمین‌شناسی اقتصادی',
      archiveCategory: 'زمین‌شناسی اقتصادی',
      languagePriority: 2,
      durationSeconds: 9881,
      creatorName: 'سازمان نظام مهندسی معدن فارس',
      creatorUrl: 'https://www.aparat.com/Fars.imeo.ir',
      licenseStatus: 'approved',
      licenseNotes: 'Embed رسمی آپارات (شناسه x491rgk).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceRegistryId: 'src-fars-imeo',
      sourceWebsite: 'aparat.com',
      country: 'ایران',
      originalLanguage: 'fa',
      embedStatus: 'allowed',
      needsSubtitle: false,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ap-d48u0i2',
      title: 'حاشیه‌های برخوردی در زمین‌ساخت ورقه‌ای',
      description: 'بررسی انواع حاشیه‌های صفحه‌ای شامل حاشیه دورشونده، نزدیک‌شونده و امتدادلغز.',
      url: 'https://www.aparat.com/v/d48u0i2',
      embedId: 'd48u0i2',
      source: 'aparat',
      thumbnail: 'https://static.cdn.asset.aparat.com/avt/28243869-8516-l__3687.jpg?width=900&quality=90&secret=sp5koA0HUFAH4frTxFRH6w',
      category: 'تکتونیک و زمین‌ساخت',
      archiveCategory: 'زلزله و تکتونیک',
      languagePriority: 1,
      durationSeconds: 1121,
      creatorName: 'scienceage2020',
      creatorUrl: 'https://www.aparat.com/scienceage2020',
      licenseStatus: 'approved',
      licenseNotes: 'Embed رسمی آپارات (شناسه d48u0i2).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceWebsite: 'aparat.com',
      country: 'ایران',
      originalLanguage: 'fa',
      embedStatus: 'allowed',
      needsSubtitle: false,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ap-m613m9z',
      title: 'موزه دیرینه‌شناسی کامبرین',
      description: 'آشنایی با شگفتی‌های زیستی و فسیل‌های دوره کامبرین در موزه دیرینه‌شناسی.',
      url: 'https://www.aparat.com/v/m613m9z',
      embedId: 'm613m9z',
      source: 'aparat',
      thumbnail: 'https://static.cdn.asset.aparat.com/avt/44721414-5213-l__9809.jpg?width=900&quality=90&secret=siYVYVDN9e6lUTd4C6vdJg',
      category: 'فسیل‌ها و دایناسورها',
      archiveCategory: 'دیرینه‌شناسی',
      languagePriority: 1,
      durationSeconds: 939,
      creatorName: 'کلاس مجازی',
      creatorUrl: 'https://www.aparat.com/orooj9900',
      licenseStatus: 'approved',
      licenseNotes: 'Embed رسمی آپارات (شناسه m613m9z).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceWebsite: 'aparat.com',
      country: 'ایران',
      originalLanguage: 'fa',
      embedStatus: 'allowed',
      needsSubtitle: false,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ap-x3qGR',
      title: 'حقایقی در مورد آتشفشان دماوند',
      description: 'بررسی علمی درباره ویژگی‌ها و تاریخچه زمین‌شناسی قله آتشفشانی دماوند.',
      url: 'https://www.aparat.com/v/x3qGR',
      embedId: 'x3qGR',
      source: 'aparat',
      thumbnail: 'https://static.cdn.asset.aparat.com/avt/22641505-3575-l__2595.jpg?width=900&quality=90&secret=zkcmhD2mgbmtB0Ss3oWIhw',
      category: 'آتشفشان‌شناسی',
      archiveCategory: 'مستندهای زمین‌شناسی',
      languagePriority: 1,
      durationSeconds: 410,
      creatorName: 'زنگ تفریح',
      creatorUrl: 'https://www.aparat.com/digikot',
      licenseStatus: 'approved',
      licenseNotes: 'Embed رسمی آپارات (شناسه x3qGR).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceWebsite: 'aparat.com',
      country: 'ایران',
      originalLanguage: 'fa',
      embedStatus: 'allowed',
      needsSubtitle: false,
      subtitleStatus: 'none',
    },
    {
      id: 'vid-ap-f42jvj6',
      title: 'مستند داستان زمین — قسمت ۱ تا ۷ (زمین‌شناسی ایران)',
      description: 'مجموعه مستند طبیعت‌شناسی و زمین‌شناسی فلات ایران، منابع نفت و گاز، فسیل‌ها و ژئوتوریسم.',
      url: 'https://www.aparat.com/v/f42jvj6',
      embedId: 'f42jvj6',
      source: 'aparat',
      thumbnail: 'https://static.cdn.asset.aparat.com/avt/39282374-9461-l__3275.jpg?width=900&quality=90&secret=6_N38sN9hDbdEy6ORX-WPQ',
      category: 'مستندهای طبیعت، زمین و فرایندهای زمین‌شناختی',
      archiveCategory: 'مستندهای زمین‌شناسی',
      languagePriority: 1,
      durationSeconds: 16776,
      creatorName: 'مستند واقعی (آپارات)',
      creatorUrl: 'https://www.aparat.com/aliagha77',
      licenseStatus: 'approved',
      licenseNotes: 'Embed رسمی آپارات (شناسه f42jvj6).',
      createdAt: now,
      publishStatus: 'ready',
      allowArchive: true,
      embedPending: false,
      sourceWebsite: 'aparat.com',
      country: 'ایران',
      originalLanguage: 'fa',
      embedStatus: 'allowed',
      needsSubtitle: false,
      subtitleStatus: 'none',
    },
  ];
}

function buildSeedCandidates(): DiscoveryCandidate[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'cand-geolsoc-hazards',
      sourceId: 'src-geolsoc',
      sourceName: 'The Geological Society',
      sourceWebsite: 'https://www.geolsoc.org.uk/events-and-venue-hire/public-lectures/',
      title: 'Public Lecture: A geological perspective on mountain hazards in a changing climate',
      description: 'سخنرانی عمومی انجمن زمین‌شناسی لندن درباره مخاطرات زمین‌شناختی کوهستانی در شرایط تغییر اقلیم.',
      url: 'https://www.youtube.com/watch?v=adfjV0zGy6E',
      embedId: 'adfjV0zGy6E',
      source: 'youtube',
      thumbnail: 'https://i.ytimg.com/vi/adfjV0zGy6E/hqdefault.jpg',
      category: 'آب‌شناسی و زمین‌شناسی مهندسی',
      archiveCategory: 'آموزش‌های تخصصی',
      detectedLanguage: 'en',
      durationSeconds: 0,
      country: 'بریتانیا',
      licenseHint: 'نیازمند بررسی مجوز بازپخش — صرفاً امکان Embed در YouTube تأیید شده است.',
      isPublicDomainOrOpen: false,
      embedStatus: 'allowed',
      relevanceScore: 5,
      status: 'suggested',
      discoveredAt: now,
      updatedAt: now,
      notes: 'استخراج‌شده از صفحه رسمی سخنرانی‌های انجمن زمین‌شناسی لندن.',
    },
    {
      id: 'cand-geolsoc-save-world',
      sourceId: 'src-geolsoc',
      sourceName: 'The Geological Society',
      sourceWebsite: 'https://www.geolsoc.org.uk/events-and-venue-hire/public-lectures/',
      title: 'Public Lecture — Can Geology Save the World?',
      description: 'سخنرانی علمی درباره نقش زمین‌شناسی اقتصادی، منابع معدنی و انرژی پایدار در آینده زمین.',
      url: 'https://www.youtube.com/watch?v=hfQnWQyQyQg',
      embedId: 'hfQnWQyQyQg',
      source: 'youtube',
      thumbnail: 'https://i.ytimg.com/vi/hfQnWQyQyQg/hqdefault.jpg',
      category: 'زمین‌شناسی عمومی',
      archiveCategory: 'آموزش‌های تخصصی',
      detectedLanguage: 'en',
      durationSeconds: 0,
      country: 'بریتانیا',
      licenseHint: 'نیازمند بررسی مجوز بازپخش — صرفاً امکان Embed در YouTube تأیید شده است.',
      isPublicDomainOrOpen: false,
      embedStatus: 'allowed',
      relevanceScore: 4,
      status: 'suggested',
      discoveredAt: now,
      updatedAt: now,
      notes: 'استخراج‌شده از صفحه رسمی سخنرانی‌های انجمن زمین‌شناسی لندن.',
    },
    {
      id: 'cand-usgs-changing-world',
      sourceId: 'src-usgs-edu',
      sourceName: 'USGS Presentations',
      sourceWebsite: 'https://www.usgs.gov/educational-resources/usgs-educational-videos-and-animations',
      title: 'Science for a Changing World (USGS)',
      description: 'ویدئوی آموزشی معرفی پژوهش‌های سازمان زمین‌شناسی ایالات متحده (USGS).',
      url: 'https://www.youtube.com/watch?v=uswlU-mwoZQ',
      embedId: 'uswlU-mwoZQ',
      source: 'youtube',
      thumbnail: 'https://i.ytimg.com/vi/uswlU-mwoZQ/hqdefault.jpg',
      category: 'زمین‌شناسی عمومی',
      archiveCategory: 'مستندهای زمین‌شناسی',
      detectedLanguage: 'en',
      durationSeconds: 0,
      country: 'ایالات متحده',
      licenseHint: 'منبع USGS است اما پیوند YouTube دارد؛ پیش از ورود به پخش عمومی مجوز بازپخش و مدت‌زمان بررسی شود.',
      isPublicDomainOrOpen: true,
      embedStatus: 'allowed',
      relevanceScore: 3,
      status: 'suggested',
      discoveredAt: now,
      updatedAt: now,
      notes: 'کشف‌شده از صفحه رسمی USGS Educational Videos.',
    },
  ];
}

/**
 * Smart non-repeating Broadcast Schedule builder (24/7: 00:00 -> 24:00 Tehran time):
 * - Uses ALL unique approved direct streams once before allowing a second pass.
 * - Interleaves different scientific categories so identical topics never air back-to-back.
 * - Rotates daily start order so each day of the week offers a distinct lineup.
 * - Never truncates any program mid-way before 24:00.
 */
export function buildSmartDaySchedule(
  videos: VideoItem[],
  dayOfWeek: number,
  rotationOffset: number,
  strictDedicatedOnly = true,
): ScheduleSlot[] {
  const pool = videos.filter((v) => {
    if (v.licenseStatus !== 'approved' || v.publishStatus === 'disabled' || !v.url) return false;
    if (strictDedicatedOnly && v.source !== 'direct') return false;
    return v.durationSeconds > 0;
  });
  if (pool.length === 0) return [];

  // Rotate pool deterministically by day offset
  const shift = ((rotationOffset % pool.length) + pool.length) % pool.length;
  const rotated = [...pool.slice(shift), ...pool.slice(0, shift)];

  const slots: ScheduleSlot[] = [];
  const OPEN_SEC = 0; // 00:00:00
  const CLOSE_SEC = 1440 * 60; // 24:00:00 (86400s)
  let cursorSec = OPEN_SEC;
  let idx = 0;

  let passUsed = new Set<string>();
  let lastCategory = '';
  let lastVideoId = '';

  while (cursorSec < CLOSE_SEC) {
    const remainingSec = CLOSE_SEC - cursorSec;
    const fittingAll = rotated.filter((v) => v.durationSeconds <= remainingSec);
    if (fittingAll.length === 0) break;

    // 1. Prefer videos NOT yet aired in the current pass
    let candidates = fittingAll.filter((v) => !passUsed.has(v.id));
    if (candidates.length === 0) {
      // Every fitting unique video has aired once — start next pass fresh (still avoiding immediate repeat)
      passUsed = new Set<string>();
      candidates = fittingAll;
    }

    // 2. Avoid repeating the exact previous video
    const notSameAsLast = candidates.filter((v) => v.id !== lastVideoId);
    if (notSameAsLast.length > 0) candidates = notSameAsLast;

    // 3. Interleave distinct scientific categories (never same topic twice in a row if avoidable)
    const diffCat = candidates.filter((v) => v.category !== lastCategory);
    if (diffCat.length > 0) candidates = diffCat;

    // 4. Prefer full-length documentaries/lectures first so schedule stays rich and non-repetitive
    candidates.sort((a, b) => {
      const aLong = a.durationSeconds >= 300 ? 1 : 0;
      const bLong = b.durationSeconds >= 300 ? 1 : 0;
      if (aLong !== bLong) return bLong - aLong;
      return rotated.indexOf(a) - rotated.indexOf(b);
    });

    const chosen = candidates[0];
    const durSec = Math.max(30, Math.round(chosen.durationSeconds));

    slots.push({
      id: `slot-d${dayOfWeek}-i${idx}`,
      dayOfWeek,
      startMinute: Math.floor(cursorSec / 60),
      startSecondOfDay: cursorSec,
      durationSeconds: durSec,
      videoId: chosen.id,
      order: idx,
      fallbackVideoId: 'vid-ia-nasa-virtual-earth',
    });

    passUsed.add(chosen.id);
    lastCategory = chosen.category;
    lastVideoId = chosen.id;
    cursorSec += durSec;
    idx += 1;
  }

  return slots;
}

function createDefaultStore(preserve?: {
  adminUsers?: AdminUserRecord[];
  errorLogs?: PlaybackErrorLog[];
  contactMessages?: ContactMessage[];
  subtitleCache?: Map<string, Pick<VideoItem, 'subtitleVtt' | 'subtitleStatus' | 'subtitleUpdatedAt'>>;
}): GeoTvStore {
  const videos = buildSeedVideos();
  if (preserve?.subtitleCache) {
    for (const v of videos) {
      const cached = preserve.subtitleCache.get(v.id);
      if (cached?.subtitleVtt) {
        v.subtitleVtt = cached.subtitleVtt;
        v.subtitleStatus = cached.subtitleStatus ?? 'draft';
        v.subtitleUpdatedAt = cached.subtitleUpdatedAt;
      }
    }
  }
  const sources = buildSeedSources();
  const slots: ScheduleSlot[] = [];
  for (let day = 0; day < 7; day++) {
    slots.push(...buildSmartDaySchedule(videos, day, day * 4, true));
  }

  return {
    version: 7,
    network: {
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
      offAirNotice: 'پخش رسمی شبکه IKIU GeoTV به‌صورت ۲۴ ساعته در ۷ روز هفته به وقت تهران (Asia/Tehran) فعال است.',
      fallbackPolicy: 'play_fallback',
      fallbackVideoId: 'vid-ia-nasa-virtual-earth',
      logoDataUrl: '/assets/aistudio/file_00000000328081f4a41ba5a0888c08e9_72f02371.webp',
      streamMode: 'embed_sync',
      hlsUrl: '',
      strictDedicatedPlayer: true,
    },
    sources,
    videos,
    scheduleSlots: slots,
    discoveredCandidates: buildSeedCandidates(),
    discoveryState: {
      lastRunAt: null,
      nextScheduledRunAt: null,
      intervalHours: 24,
      totalChecked: 0,
      duplicatesSkipped: 0,
      irrelevantSkipped: 0,
      sourceSummaries: [],
    },
    adminUsers: preserve?.adminUsers ?? [],
    errorLogs: preserve?.errorLogs ?? [],
    contactMessages: preserve?.contactMessages ?? [],
  };
}

let cachedStore: GeoTvStore | null = null;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadStore(): GeoTvStore {
  if (cachedStore) return cachedStore;
  ensureDataDir();
  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<GeoTvStore>;
      if (
        parsed &&
        parsed.version &&
        parsed.version >= 8 &&
        parsed.network &&
        Array.isArray(parsed.sources) &&
        Array.isArray(parsed.videos) &&
        Array.isArray(parsed.scheduleSlots)
      ) {
        if (!Array.isArray(parsed.adminUsers)) parsed.adminUsers = [];
        if (!Array.isArray(parsed.errorLogs)) parsed.errorLogs = [];
        if (!Array.isArray(parsed.contactMessages)) parsed.contactMessages = [];
        if (!Array.isArray(parsed.discoveredCandidates)) parsed.discoveredCandidates = [];
        if (!parsed.discoveryState) {
          parsed.discoveryState = {
            lastRunAt: null,
            nextScheduledRunAt: null,
            intervalHours: 24,
            totalChecked: 0,
            duplicatesSkipped: 0,
            irrelevantSkipped: 0,
            sourceSummaries: [],
          };
        }
        if (!parsed.network.logoDataUrl) {
          parsed.network.logoDataUrl =
            '/assets/aistudio/file_00000000328081f4a41ba5a0888c08e9_72f02371.webp';
        }
        cachedStore = parsed as GeoTvStore;
        return cachedStore;
      }

      // Clean non-destructive upgrade v7 -> v8: keep all videos/schedules/subtitles, resolve stale pre-fix errors
      if (
        parsed &&
        parsed.version === 7 &&
        parsed.network &&
        Array.isArray(parsed.sources) &&
        Array.isArray(parsed.videos) &&
        Array.isArray(parsed.scheduleSlots)
      ) {
        const cleanedErrors = Array.isArray(parsed.errorLogs)
          ? parsed.errorLogs.map((e) =>
              !e.resolved &&
              (e.reason?.includes('gemini-3.5-transcribe') ||
                e.reason?.includes('aborted') ||
                e.reason?.includes('429'))
                ? { ...e, resolved: true }
                : e,
            )
          : [];
        const upgradedV8: GeoTvStore = {
          version: 8,
          network: parsed.network,
          sources: parsed.sources,
          videos: parsed.videos,
          scheduleSlots: parsed.scheduleSlots,
          discoveredCandidates: Array.isArray(parsed.discoveredCandidates)
            ? parsed.discoveredCandidates
            : buildSeedCandidates(),
          discoveryState: parsed.discoveryState ?? {
            lastRunAt: null,
            nextScheduledRunAt: null,
            intervalHours: 24,
            totalChecked: 0,
            duplicatesSkipped: 0,
            irrelevantSkipped: 0,
            sourceSummaries: [],
          },
          adminUsers: Array.isArray(parsed.adminUsers) ? parsed.adminUsers : [],
          errorLogs: cleanedErrors,
          contactMessages: Array.isArray(parsed.contactMessages) ? parsed.contactMessages : [],
        };
        saveStore(upgradedV8);
        return upgradedV8;
      }

      // Clean migration from v6 (07:00-01:00) -> v7 (24/7 continuous 00:00-24:00)
      if (
        parsed &&
        parsed.version === 6 &&
        parsed.network &&
        Array.isArray(parsed.sources) &&
        Array.isArray(parsed.videos) &&
        Array.isArray(parsed.scheduleSlots)
      ) {
        const strictDedicated = Boolean(parsed.network.strictDedicatedPlayer ?? true);
        const specialSlots = parsed.scheduleSlots.filter((s) => s.isSpecial);
        const week24Slots: ScheduleSlot[] = [];
        for (let day = 0; day < 7; day++) {
          week24Slots.push(...buildSmartDaySchedule(parsed.videos, day, day * 4, strictDedicated));
        }
        const upgradedV7: GeoTvStore = {
          version: 7,
          network: {
            ...parsed.network,
            startHour: 0,
            endHour: 24,
            offAirSubtitle: 'پخش عادی شبکه به‌صورت ۲۴ ساعته برقرار است و به‌زودی از سر گرفته می‌شود.',
            offAirNotice: 'پخش رسمی شبکه IKIU GeoTV به‌صورت ۲۴ ساعته در ۷ روز هفته به وقت تهران (Asia/Tehran) فعال است.',
          },
          sources: parsed.sources,
          videos: parsed.videos,
          scheduleSlots: [...specialSlots, ...week24Slots],
          discoveredCandidates: Array.isArray(parsed.discoveredCandidates)
            ? parsed.discoveredCandidates
            : buildSeedCandidates(),
          discoveryState: parsed.discoveryState ?? {
            lastRunAt: null,
            nextScheduledRunAt: null,
            intervalHours: 24,
            totalChecked: 0,
            duplicatesSkipped: 0,
            irrelevantSkipped: 0,
            sourceSummaries: [],
          },
          adminUsers: Array.isArray(parsed.adminUsers) ? parsed.adminUsers : [],
          errorLogs: Array.isArray(parsed.errorLogs) ? parsed.errorLogs : [],
          contactMessages: Array.isArray(parsed.contactMessages) ? parsed.contactMessages : [],
        };
        saveStore(upgradedV7);
        return upgradedV7;
      }

      // Clean migration from <= v5 -> v7: preserve admin accounts, messages, and cached Persian subtitles!
      const subtitleCache = new Map<
        string,
        Pick<VideoItem, 'subtitleVtt' | 'subtitleStatus' | 'subtitleUpdatedAt'>
      >();
      if (Array.isArray(parsed?.videos)) {
        for (const v of parsed.videos) {
          if (v?.id && v.subtitleVtt) {
            subtitleCache.set(v.id, {
              subtitleVtt: v.subtitleVtt,
              subtitleStatus: v.subtitleStatus,
              subtitleUpdatedAt: v.subtitleUpdatedAt,
            });
          }
        }
      }
      const upgraded = createDefaultStore({
        adminUsers: Array.isArray(parsed?.adminUsers) ? parsed.adminUsers : [],
        errorLogs: [],
        contactMessages: Array.isArray(parsed?.contactMessages) ? parsed.contactMessages : [],
        subtitleCache,
      });
      saveStore(upgraded);
      return upgraded;
    } catch {
      // Recreate cleanly on parse error
    }
  }
  const fresh = createDefaultStore();
  saveStore(fresh);
  return fresh;
}

export function saveStore(store: GeoTvStore): void {
  ensureDataDir();
  const tmpPath = path.resolve(DATA_DIR, `geotv-store.${crypto.randomBytes(6).toString('hex')}.tmp`);
  if (!tmpPath.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid store path');
  }
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
  cachedStore = store;
}

export function toPublicAdminUser(u: AdminUserRecord): AdminUserPublic {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    role: u.role as AdminRole,
    active: u.active,
    createdAt: u.createdAt,
  };
}

export function createId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}
