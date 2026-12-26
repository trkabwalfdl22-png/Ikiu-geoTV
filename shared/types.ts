export type VideoSource = 'youtube' | 'aparat' | 'direct' | 'external_embed';

export type LicenseStatus = 'pending' | 'approved' | 'rejected' | 'expired';

export type EmbedStatus = 'allowed' | 'blocked' | 'unknown' | 'direct_stream';

export type SubtitleStatus = 'none' | 'draft' | 'ready' | 'not_available';

export type PublishStatus =
  | 'pending'
  | 'approved'
  | 'ready'
  | 'live'
  | 'archived'
  | 'disabled';

export type AdminRole = 'super_admin' | 'editor' | 'scheduler';

export type FallbackPolicy = 'play_fallback' | 'show_error';

export type StreamMode = 'embed_sync' | 'external_hls';

export type SourceType =
  | 'youtube_channel'
  | 'aparat_channel'
  | 'university'
  | 'institute'
  | 'museum'
  | 'research_center'
  | 'mining_agency'
  | 'documentary_network'
  | 'open_repository';

export const SOURCE_TYPE_LABELS: Record<SourceType, string> = {
  youtube_channel: 'کانال YouTube',
  aparat_channel: 'کانال Aparat',
  university: 'دانشگاه و دانشکده زمین‌شناسی',
  institute: 'مؤسسه زمین‌شناسی و علوم زمین',
  museum: 'موزه علوم طبیعی',
  research_center: 'مرکز تحقیقاتی و پژوهشی',
  mining_agency: 'مؤسسه اکتشاف و مطالعات معدنی',
  documentary_network: 'شبکه مستند علمی',
  open_repository: 'مخزن باز علمی (PD / CC)',
};

export const LICENSE_POLICY_LABELS: Record<InternationalSource['licensePolicy'], string> = {
  public_domain: 'مالکیت عمومی (Public Domain)',
  cc_by: 'مجوز باز (Creative Commons)',
  written_permission: 'مجوز کتبی صاحب اثر',
  requires_review: 'نیازمند بررسی حقوقی',
};

export const EMBED_STATUS_LABELS: Record<EmbedStatus, string> = {
  allowed: 'مجاز به Embed',
  blocked: 'مسدود توسط منبع (نیاز به روش قانونی)',
  unknown: 'بررسی‌نشده',
  direct_stream: 'استریم مستقیم مجاز (MP4 / WebM)',
};

export const SUBTITLE_STATUS_LABELS: Record<SubtitleStatus, string> = {
  none: 'بدون زیرنویس فارسی',
  draft: 'پیش‌نویس نیازمند بازبینی',
  ready: 'زیرنویس فارسی آماده',
  not_available: 'ترجمه خودکار در دسترس نیست',
};

export const SCIENTIFIC_CATEGORIES = [
  'زمین‌شناسی عمومی',
  'زمین‌شناسی اقتصادی',
  'اکتشاف ذخایر معدنی',
  'معدن و استخراج',
  'کانی‌شناسی',
  'سنگ‌شناسی آذرین، رسوبی و دگرگونی',
  'آتشفشان‌شناسی',
  'زلزله‌شناسی',
  'تکتونیک و زمین‌ساخت',
  'دیرینه‌شناسی',
  'فسیل‌ها و دایناسورها',
  'زمین‌شناسی ایران',
  'گوهرشناسی',
  'ژئوفیزیک',
  'ژئوشیمی',
  'رسوب‌شناسی',
  'چینه‌شناسی',
  'آب‌شناسی و زمین‌شناسی مهندسی',
  'مستندهای طبیعت، زمین و فرایندهای زمین‌شناختی',
] as const;

export const ARCHIVE_CATEGORIES = [
  'همه دسته‌بندی‌ها',
  'زمین‌شناسی اقتصادی',
  'معدن و اکتشاف',
  'کانی‌شناسی',
  'سنگ‌شناسی',
  'زلزله و تکتونیک',
  'دیرینه‌شناسی',
  'گوهرشناسی',
  'مستندهای زمین‌شناسی',
  'آموزش‌های تخصصی',
] as const;

export const LANGUAGE_OPTIONS = [
  { id: 1, label: 'فارسی‌زبان', shortLabel: 'فارسی' },
  { id: 2, label: 'تولیدات دانشگاه‌ها و انجمن‌های علمی ایران', shortLabel: 'تولید دانشگاهی' },
  { id: 3, label: 'سخنرانی‌ها و آموزش‌های متخصصان ایرانی', shortLabel: 'سخنرانی تخصصی' },
  { id: 4, label: 'مستند خارجی با زیرنویس فارسی', shortLabel: 'زیرنویس فارسی' },
  { id: 5, label: 'محتوای خارجی بدون زیرنویس فارسی', shortLabel: 'زبان اصلی' },
] as const;

export const PUBLISH_STATUS_LABELS: Record<PublishStatus, string> = {
  pending: 'در انتظار بررسی',
  approved: 'تأییدشده',
  ready: 'آماده پخش',
  live: 'در حال پخش',
  archived: 'آرشیوشده',
  disabled: 'غیرفعال',
};

export const LICENSE_STATUS_LABELS: Record<LicenseStatus, string> = {
  pending: 'در انتظار بررسی مجوز',
  approved: 'دارای مجوز بازپخش',
  rejected: 'ردشده (فاقد مجوز)',
  expired: 'منقضی‌شده',
};

export interface InternationalSource {
  id: string;
  name: string;
  type: SourceType;
  websiteUrl: string;
  country: string;
  defaultLanguage: string;
  defaultCategory: string;
  licensePolicy: 'public_domain' | 'cc_by' | 'written_permission' | 'requires_review';
  embedPolicy: EmbedStatus;
  active: boolean;
  notes: string;
  createdAt: string;
}

export interface VideoItem {
  id: string;
  title: string;
  description: string;
  url: string;
  embedId: string;
  source: VideoSource;
  thumbnail: string;
  category: string;
  archiveCategory: string;
  languagePriority: 1 | 2 | 3 | 4 | 5;
  durationSeconds: number;
  creatorName: string;
  creatorUrl: string;
  licenseStatus: LicenseStatus;
  licenseNotes: string;
  createdAt: string;
  publishStatus: PublishStatus;
  allowArchive: boolean;
  embedPending?: boolean;
  // International metadata & translation support
  sourceRegistryId?: string;
  sourceWebsite?: string;
  country?: string;
  originalLanguage?: string;
  embedStatus?: EmbedStatus;
  needsSubtitle?: boolean;
  subtitleStatus?: SubtitleStatus;
  subtitleVtt?: string;
  subtitleBilingualVtt?: string;
  subtitleGlossary?: ScientificGlossaryTerm[];
  subtitleUpdatedAt?: string;
  hasPersianDub?: boolean;
  dubAudioUrl?: string;
}

export interface ScheduleSlot {
  id: string;
  dayOfWeek: number;
  specialDate?: string;
  isSpecial?: boolean;
  startMinute: number;
  startSecondOfDay?: number;
  durationSeconds: number;
  videoId: string;
  order: number;
  fallbackVideoId?: string;
}

export interface NetworkConfig {
  officialName: string;
  englishName: string;
  shortName: string;
  timezone: 'Asia/Tehran';
  startHour: number;
  endHour: number;
  emergencyStop: boolean;
  emergencyMessage: string;
  offAirHeadline: string;
  offAirSubtitle: string;
  offAirNotice: string;
  fallbackPolicy: FallbackPolicy;
  fallbackVideoId: string;
  logoDataUrl: string;
  streamMode: StreamMode;
  hlsUrl: string;
  strictDedicatedPlayer?: boolean;
}

export interface PlaybackErrorLog {
  id: string;
  timestamp: string;
  videoId: string;
  videoTitle: string;
  source: VideoSource;
  reason: string;
  resolved: boolean;
}

export interface AdminUserPublic {
  id: string;
  username: string;
  displayName: string;
  role: AdminRole;
  active: boolean;
  createdAt: string;
}

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  createdAt: string;
}

export interface ResolvedScheduleSlot {
  slot: ScheduleSlot;
  video: VideoItem;
  startLabel: string;
  endLabel: string;
  startMinute: number;
  endMinute: number;
  status: 'past' | 'live' | 'upcoming';
}

export interface BroadcastState {
  serverNowMs: number;
  timezone: 'Asia/Tehran';
  tehranTimeStr: string;
  tehranDateStr: string;
  tehranWeekday: number;
  tehranWeekdayName: string;
  broadcastDayOfWeek: number;
  broadcastDateKey: string;
  isOffAir: boolean;
  isEmergencyStopped: boolean;
  emergencyMessage: string;
  secondsUntilOpen: number;
  secondsUntilClose: number;
  currentSlot: ResolvedScheduleSlot | null;
  currentVideo: VideoItem | null;
  isFallbackActive: boolean;
  elapsedSeconds: number;
  remainingSeconds: number;
  progressPercent: number;
  nextSlot: ResolvedScheduleSlot | null;
  nextVideo: VideoItem | null;
  todaySchedule: ResolvedScheduleSlot[];
  network: Pick<
    NetworkConfig,
    | 'officialName'
    | 'englishName'
    | 'shortName'
    | 'startHour'
    | 'endHour'
    | 'offAirHeadline'
    | 'offAirSubtitle'
    | 'offAirNotice'
    | 'fallbackPolicy'
    | 'logoDataUrl'
    | 'streamMode'
    | 'hlsUrl'
  >;
}

export interface MediaSearchResult {
  id: string;
  source: VideoSource;
  title: string;
  description: string;
  thumbnail: string;
  channelName: string;
  channelUrl: string;
  url: string;
  durationSeconds: number;
  embeddable: boolean;
  publishedAt?: string;
  license?: string;
  country?: string;
  originalLanguage?: string;
}

export interface MediaValidationResult {
  valid: boolean;
  source?: VideoSource;
  embedId?: string;
  canonicalUrl?: string;
  title?: string;
  description?: string;
  thumbnail?: string;
  channelName?: string;
  channelUrl?: string;
  durationSeconds?: number;
  embeddable?: boolean;
  embedStatus?: EmbedStatus;
  error?: string;
}

export interface ExternalEmbedCheckResult {
  url: string;
  reachable: boolean;
  httpStatus?: number;
  contentType?: string;
  embedStatus: EmbedStatus;
  xFrameOptions?: string;
  cspFrameAncestors?: string;
  notes: string;
}

export type DiscoveryCandidateStatus = 'suggested' | 'approved' | 'rejected';

export interface DiscoveryCandidate {
  id: string;
  sourceId?: string;
  sourceName: string;
  sourceWebsite: string;
  title: string;
  description: string;
  url: string;
  embedId: string;
  source: VideoSource;
  thumbnail: string;
  category: string;
  archiveCategory: string;
  detectedLanguage: string;
  durationSeconds: number;
  country: string;
  licenseHint: string;
  isPublicDomainOrOpen: boolean;
  embedStatus: EmbedStatus;
  relevanceScore: number;
  status: DiscoveryCandidateStatus;
  discoveredAt: string;
  updatedAt: string;
  notes: string;
}

export interface DiscoverySourceSummary {
  sourceName: string;
  url: string;
  ok: boolean;
  foundCount: number;
  addedCount: number;
  message: string;
}

export interface DiscoveryState {
  lastRunAt: string | null;
  nextScheduledRunAt: string | null;
  intervalHours: number;
  totalChecked: number;
  duplicatesSkipped: number;
  irrelevantSkipped: number;
  sourceSummaries: DiscoverySourceSummary[];
}

export type TranslationStatus = 'ready' | 'persian_native' | 'generating' | 'unavailable';

export type TranslationMode = 'off' | 'persian' | 'bilingual' | 'dub';

export interface ScientificGlossaryTerm {
  en: string;
  fa: string;
}

export interface TranslationResponse {
  status: TranslationStatus;
  message: string;
  detectedLanguage: string;
  subtitleVtt: string;
  subtitleBilingualVtt?: string;
  glossary?: ScientificGlossaryTerm[];
  subtitleUpdatedAt: string | null;
  generating: boolean;
  hasCurrentOffsetCoverage?: boolean;
  dubbingAvailable?: boolean;
}
