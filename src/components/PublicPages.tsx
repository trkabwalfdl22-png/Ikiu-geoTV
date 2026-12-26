import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  ExternalLink,
  Calendar,
  Send,
  CheckCircle2,
  BookOpen,
  Compass,
  Server,
  ShieldCheck,
  Subtitles,
  Loader2,
} from 'lucide-react';
import {
  ARCHIVE_CATEGORIES,
  LANGUAGE_OPTIONS,
  SCIENTIFIC_CATEGORIES,
  type BroadcastState,
  type TranslationStatus,
  type VideoItem,
} from '../../shared/types.ts';
import {
  PERSIAN_WEEKDAYS,
  formatDurationPersian,
  toPersianDigits,
} from '../../shared/broadcast.ts';
import {
  findActiveCue,
  hasCueNearOffset,
  parseVttToCues,
  splitBilingualCueText,
} from '../../shared/subtitles.ts';
import {
  ensureBroadcastSubtitles,
  fetchArchive,
  fetchWeekSchedule,
  submitContact,
  type WeekScheduleResponse,
} from '../lib/api.ts';
import { resolveAssetUrl } from '../lib/assets.ts';
import {
  buildStaticWeekSchedule,
  filterStaticArchive,
} from '../lib/staticFallback.ts';
import { TopographicBg } from './TopographicBg.tsx';

function getLanguageShortLabel(priority: number): string {
  return LANGUAGE_OPTIONS.find((l) => l.id === priority)?.shortLabel ?? 'فارسی';
}

/* --------------------- SCHEDULE PAGE --------------------- */
export function SchedulePage({
  broadcast,
  backendConnected = true,
}: {
  broadcast: BroadcastState;
  backendConnected?: boolean;
}) {
  const [weekData, setWeekData] = useState<WeekScheduleResponse | null>(null);
  const [selectedDay, setSelectedDay] = useState<number>(broadcast.broadcastDayOfWeek);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!backendConnected) {
      setWeekData(buildStaticWeekSchedule());
      setError(null);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    fetchWeekSchedule()
      .then((res) => {
        if (!active) return;
        setWeekData(res);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'دریافت جدول پخش ناموفق بود.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [broadcast.broadcastDateKey, backendConnected]);

  const tomorrowDay = (broadcast.broadcastDayOfWeek + 1) % 7;
  const activeSlots =
    selectedDay === broadcast.broadcastDayOfWeek
      ? broadcast.todaySchedule
      : weekData?.days[selectedDay] ?? [];

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-8 space-y-2 border-b border-[#DDE4EE] pb-6">
        <p className="text-xs font-medium text-[#1D6FA5]">برنامه‌ریزی رسمی شبکه · ساعت تهران</p>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#0E223D]">جدول پخش هفتگی</h1>
        <p className="max-w-2xl text-sm text-[#52647A]">
          کلیه برنامه‌های شبکه به‌صورت شبانه‌روزی (۲۴ ساعته در ۷ روز هفته) به وقت تهران و به‌صورت هماهنگ برای همه مخاطبان اجرا می‌شوند.
        </p>
      </div>

      {/* Day Tabs */}
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSelectedDay(broadcast.broadcastDayOfWeek)}
          className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            selectedDay === broadcast.broadcastDayOfWeek
              ? 'bg-[#0E223D] text-white'
              : 'border border-[#DDE4EE] bg-white text-[#3A4D65] hover:bg-[#E4F0F8]'
          }`}
        >
          امروز ({PERSIAN_WEEKDAYS[broadcast.broadcastDayOfWeek]})
        </button>
        <button
          type="button"
          onClick={() => setSelectedDay(tomorrowDay)}
          className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            selectedDay === tomorrowDay
              ? 'bg-[#0E223D] text-white'
              : 'border border-[#DDE4EE] bg-white text-[#3A4D65] hover:bg-[#E4F0F8]'
          }`}
        >
          فردا ({PERSIAN_WEEKDAYS[tomorrowDay]})
        </button>
        <span className="mx-1 text-[#CBD6E4]">|</span>
        {[6, 0, 1, 2, 3, 4, 5].map((dayIdx) => (
          <button
            key={dayIdx}
            type="button"
            onClick={() => setSelectedDay(dayIdx)}
            className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
              selectedDay === dayIdx
                ? 'bg-[#1D6FA5] text-white'
                : 'border border-[#DDE4EE] bg-white text-[#3A4D65] hover:bg-[#F1F5F9]'
            }`}
          >
            {PERSIAN_WEEKDAYS[dayIdx]}
          </button>
        ))}
      </div>

      {loading && !weekData ? (
        <div className="rounded-xl border border-[#DDE4EE] bg-white p-10 text-center text-sm text-[#52647A]">
          در حال دریافت جدول پخش…
        </div>
      ) : error ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          {error}
        </div>
      ) : activeSlots.length === 0 ? (
        <div className="rounded-xl border border-[#DDE4EE] bg-white p-10 text-center text-sm text-[#52647A]">
          برای این روز هنوز برنامه‌ای زمان‌بندی نشده است.
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#DDE4EE] bg-white">
          <div className="divide-y divide-[#EEF2F7]">
            {activeSlots.map((item) => {
              const isLive = selectedDay === broadcast.broadcastDayOfWeek && item.status === 'live';
              const isPast = selectedDay === broadcast.broadcastDayOfWeek && item.status === 'past';
              return (
                <div
                  key={item.slot.id}
                  className={`flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5 transition-colors ${
                    isLive
                      ? 'bg-[#E4F0F8]/65'
                      : isPast
                        ? 'bg-[#F8FAFC] opacity-65'
                        : 'hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex items-center gap-4 sm:w-44 shrink-0">
                    <span className="font-mono text-sm font-semibold text-[#0E223D] tabular-nums">
                      {toPersianDigits(item.startLabel)} – {toPersianDigits(item.endLabel)}
                    </span>
                  </div>

                  <div className="h-16 w-28 shrink-0 overflow-hidden rounded-lg bg-[#E4F0F8]">
                    <img
                      src={resolveAssetUrl(item.video.thumbnail)}
                      alt={item.video.title}
                      className="h-full w-full object-cover"
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#52647A]">
                      <span className="font-medium text-[#1D6FA5]">{item.video.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{getLanguageShortLabel(item.video.languagePriority)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {item.video.source === 'aparat'
                          ? 'آپارات'
                          : item.video.source === 'youtube'
                            ? 'یوتیوب'
                            : item.video.source === 'direct'
                              ? 'استریم مستقیم'
                              : 'Embed خارجی'}
                      </span>
                    </div>
                    <h3 className="truncate text-sm sm:text-base font-bold text-[#0E223D]">
                      {item.video.title}
                    </h3>
                    <p className="line-clamp-1 text-xs text-[#52647A]">{item.video.description}</p>
                  </div>

                  <div className="shrink-0 text-xs font-semibold">
                    {isLive ? (
                      <span className="text-red-700">در حال پخش</span>
                    ) : isPast ? (
                      <span className="text-[#64748B]">پخش‌شده</span>
                    ) : (
                      <span className="text-[#1D6FA5]">در انتظار پخش</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/* --------------------- ARCHIVE PAGE --------------------- */
export function ArchivePage({
  initialCategory,
  backendConnected = true,
}: {
  initialCategory?: string;
  backendConnected?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [category, setCategory] = useState(initialCategory || 'همه دسته‌بندی‌ها');
  const [lang, setLang] = useState<number>(0);
  const [items, setItems] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<VideoItem | null>(null);
  const [archiveVideoTime, setArchiveVideoTime] = useState(0);
  const [archiveSubMode, setArchiveSubMode] = useState<'persian' | 'bilingual' | 'off'>('persian');
  const [archiveSubVtt, setArchiveSubVtt] = useState('');
  const [archiveBilingualVtt, setArchiveBilingualVtt] = useState('');
  const [archiveSubStatus, setArchiveSubStatus] = useState<TranslationStatus | 'idle'>('idle');
  const [archiveSubEnsureTick, setArchiveSubEnsureTick] = useState(0);
  const archiveTimeRef = useRef(0);
  const archiveLastEnsureRef = useRef(0);
  archiveTimeRef.current = archiveVideoTime;

  // Debounce search query
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (initialCategory) setCategory(initialCategory);
  }, [initialCategory]);

  useEffect(() => {
    if (!backendConnected) {
      setItems(filterStaticArchive({ q: debouncedQuery, category, lang }).items);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    fetchArchive({ q: debouncedQuery, category, lang })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [debouncedQuery, category, lang, backendConnected]);

  useEffect(() => {
    setArchiveVideoTime(0);
    archiveLastEnsureRef.current = 0;
    if (!selected) {
      setArchiveSubVtt('');
      setArchiveBilingualVtt('');
      setArchiveSubStatus('idle');
      return;
    }
    setArchiveSubVtt(selected.subtitleVtt ?? '');
    setArchiveBilingualVtt(selected.subtitleBilingualVtt ?? selected.subtitleVtt ?? '');
    setArchiveSubStatus(
      selected.originalLanguage === 'fa' || selected.languagePriority === 1
        ? 'persian_native'
        : selected.subtitleStatus === 'ready'
          ? 'ready'
          : 'idle',
    );
  }, [selected?.id]);

  const archiveEffectiveVtt =
    archiveSubMode === 'bilingual' && archiveBilingualVtt ? archiveBilingualVtt : archiveSubVtt;

  const archiveCues = useMemo(() => parseVttToCues(archiveEffectiveVtt), [archiveEffectiveVtt]);

  const archiveActiveCue = useMemo(
    () => findActiveCue(archiveCues, archiveVideoTime),
    [archiveCues, archiveVideoTime],
  );

  const archiveParsedCue = useMemo(
    () => (archiveActiveCue ? splitBilingualCueText(archiveActiveCue.text) : null),
    [archiveActiveCue],
  );

  const archiveHasLocalCoverage = useMemo(() => {
    if (!selected) return false;
    if (
      selected.originalLanguage === 'fa' ||
      selected.languagePriority === 1 ||
      selected.subtitleStatus === 'ready'
    ) {
      return true;
    }
    return hasCueNearOffset(archiveCues, archiveVideoTime, 8, 16);
  }, [selected, archiveCues, archiveVideoTime]);

  useEffect(() => {
    if (
      !backendConnected ||
      !selected ||
      selected.embedPending ||
      archiveSubMode === 'off' ||
      selected.originalLanguage === 'fa' ||
      selected.languagePriority === 1
    ) {
      return;
    }
    let cancelled = false;
    let pollTimer: number | null = null;

    const run = async () => {
      archiveLastEnsureRef.current = Date.now();
      try {
        const res = await ensureBroadcastSubtitles(selected.id, archiveTimeRef.current);
        if (cancelled) return;
        setArchiveSubStatus(res.status);
        if (res.subtitleVtt) {
          setArchiveSubVtt((prev) =>
            res.subtitleVtt.length >= prev.length || res.status === 'ready' ? res.subtitleVtt : prev,
          );
        }
        if (res.subtitleBilingualVtt) {
          setArchiveBilingualVtt((prev) =>
            res.subtitleBilingualVtt &&
            (res.subtitleBilingualVtt.length >= prev.length || res.status === 'ready')
              ? res.subtitleBilingualVtt
              : prev,
          );
        }
        if (res.status === 'persian_native' || res.status === 'unavailable' || res.status === 'ready') {
          return;
        }
        pollTimer = window.setTimeout(
          () => void run(),
          !res.hasCurrentOffsetCoverage || res.status === 'generating' ? 3_500 : 10_000,
        );
      } catch {
        if (cancelled) return;
        pollTimer = window.setTimeout(() => void run(), 8_000);
      }
    };

    void run();

    return () => {
      cancelled = true;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
    };
  }, [backendConnected, selected?.id, archiveSubMode, archiveSubEnsureTick]);

  useEffect(() => {
    if (
      !backendConnected ||
      !selected ||
      selected.embedPending ||
      archiveSubMode === 'off' ||
      archiveHasLocalCoverage ||
      archiveSubStatus === 'persian_native' ||
      archiveSubStatus === 'unavailable' ||
      archiveSubStatus === 'ready'
    ) {
      return;
    }
    if (Date.now() - archiveLastEnsureRef.current < 3_800) return;
    setArchiveSubEnsureTick((n) => n + 1);
  }, [backendConnected, selected, archiveSubMode, archiveHasLocalCoverage, archiveSubStatus, archiveVideoTime]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-8 space-y-2 border-b border-[#DDE4EE] pb-6">
        <p className="text-xs font-medium text-[#1D6FA5]">مخزن علمی دارای مجوز بازپخش</p>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#0E223D]">آرشیو برنامه‌های شبکه</h1>
        <p className="max-w-2xl text-sm text-[#52647A]">
          فقط برنامه‌ها و مستندهایی که مجوز نگهداری و نمایش مجدد آن‌ها توسط مدیریت شبکه تأیید شده است در این آرشیو نمایش داده می‌شوند.
        </p>
      </div>

      {/* Filters */}
      <div className="mb-8 flex flex-col gap-4 rounded-xl border border-[#DDE4EE] bg-white p-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جست‌وجو در عنوان، توضیحات یا نام تولیدکننده…"
            className="w-full rounded-lg border border-[#CBD6E4] bg-[#F8FAFC] py-2.5 pr-10 pl-3 text-sm text-[#0E223D] focus:border-[#1D6FA5] focus:outline-none"
          />
        </div>

        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-lg border border-[#CBD6E4] bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0E223D] focus:border-[#1D6FA5] focus:outline-none"
        >
          {ARCHIVE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={lang}
          onChange={(e) => setLang(Number(e.target.value))}
          className="rounded-lg border border-[#CBD6E4] bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0E223D] focus:border-[#1D6FA5] focus:outline-none"
        >
          <option value={0}>همه زبان‌ها</option>
          {LANGUAGE_OPTIONS.map((l) => (
            <option key={l.id} value={l.id}>
              {l.shortLabel}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="rounded-xl border border-[#DDE4EE] bg-white p-12 text-center text-sm text-[#52647A]">
          در حال بارگذاری آرشیو…
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-[#DDE4EE] bg-white p-12 text-center text-sm text-[#52647A]">
          موردی مطابق فیلترهای انتخابی یافت نشد.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <article
              key={item.id}
              onClick={() => setSelected(item)}
              className="group flex cursor-pointer flex-col overflow-hidden rounded-xl border border-[#DDE4EE] bg-white transition-all hover:border-[#1D6FA5]/60 hover:shadow-sm"
            >
              <div className="aspect-video w-full overflow-hidden bg-[#E4F0F8]">
                <img
                  src={resolveAssetUrl(item.thumbnail)}
                  alt={item.title}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
              </div>
              <div className="flex flex-1 flex-col p-4">
                <div className="flex items-center gap-2 text-xs text-[#52647A]">
                  <span className="font-medium text-[#1D6FA5]">{item.archiveCategory}</span>
                  <span aria-hidden="true">·</span>
                  <span>{getLanguageShortLabel(item.languagePriority)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {toPersianDigits(formatDurationPersian(item.durationSeconds))}
                  </span>
                </div>
                <h2 className="mt-2 text-base font-bold leading-snug text-[#0E223D] group-hover:text-[#1D6FA5]">
                  {item.title}
                </h2>
                <p className="mt-2 line-clamp-2 flex-1 text-xs leading-6 text-[#52647A]">
                  {item.description}
                </p>
                <div className="mt-4 flex items-center justify-between border-t border-[#EEF2F7] pt-3 text-xs text-[#52647A]">
                  <span className="truncate">{item.creatorName}</span>
                  <span className="shrink-0 font-medium text-[#0E223D]">
                    {item.source === 'aparat'
                      ? 'آپارات'
                      : item.source === 'youtube'
                        ? 'یوتیوب'
                        : item.source === 'direct'
                          ? 'استریم مستقیم'
                          : 'Embed خارجی'}
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Detail Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#081526]/70 p-4 backdrop-blur-sm"
          onClick={() => setSelected(null)}
        >
          <div
            className="w-full max-w-2xl overflow-hidden rounded-xl bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative aspect-video w-full bg-[#0E223D]">
              {!selected.embedPending && selected.source === 'youtube' && selected.embedId ? (
                <iframe
                  src={`https://www.youtube.com/embed/${encodeURIComponent(selected.embedId)}?rel=0`}
                  title={selected.title}
                  className="h-full w-full border-0"
                  allowFullScreen
                />
              ) : !selected.embedPending && selected.source === 'aparat' && selected.embedId ? (
                <iframe
                  src={`https://www.aparat.com/video/video/embed/videohash/${encodeURIComponent(
                    selected.embedId,
                  )}/vt/frame`}
                  title={selected.title}
                  className="h-full w-full border-0"
                  allowFullScreen
                />
              ) : !selected.embedPending && selected.source === 'direct' && selected.url ? (
                <video
                  src={selected.url}
                  controls
                  autoPlay
                  playsInline
                  onTimeUpdate={(e) => setArchiveVideoTime(e.currentTarget.currentTime)}
                  className="h-full w-full object-contain"
                />
              ) : !selected.embedPending && selected.source === 'external_embed' && selected.url ? (
                <iframe
                  src={selected.url}
                  title={selected.title}
                  sandbox="allow-scripts allow-same-origin allow-presentation"
                  className="h-full w-full border-0"
                  allowFullScreen
                />
              ) : (
                <img
                  src={resolveAssetUrl(selected.thumbnail)}
                  alt={selected.title}
                  className="h-full w-full object-cover"
                  referrerPolicy="no-referrer"
                />
              )}

              {archiveSubMode !== 'off' &&
                archiveParsedCue &&
                !selected.embedPending &&
                selected.source === 'direct' && (
                  <div
                    dir="rtl"
                    className="pointer-events-none absolute inset-x-3 bottom-12 z-20 flex justify-center"
                  >
                    <div className="max-w-[92%] rounded-md bg-black/78 px-2.5 py-1 text-center shadow-sm backdrop-blur-[2px] sm:max-w-[85%] sm:px-3 sm:py-1.5">
                      <p className="whitespace-pre-line text-[11px] font-medium leading-4.5 text-white sm:text-xs sm:leading-5">
                        {archiveParsedCue.fa}
                      </p>
                      {archiveSubMode === 'bilingual' && archiveParsedCue.en && (
                        <p
                          dir="ltr"
                          className="mt-0.5 border-t border-white/15 pt-0.5 font-sans text-[10px] leading-4 text-[#F2D58B] sm:text-[11px]"
                        >
                          {archiveParsedCue.en}
                        </p>
                      )}
                    </div>
                  </div>
                )}
            </div>
            <div className="space-y-4 p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#52647A]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[#1D6FA5]">{selected.category}</span>
                  <span>·</span>
                  <span>{getLanguageShortLabel(selected.languagePriority)}</span>
                  <span>·</span>
                  <span className="text-emerald-700 font-medium">دارای مجوز نمایش در آرشیو</span>
                </div>

                {!selected.embedPending &&
                  selected.source === 'direct' &&
                  selected.originalLanguage !== 'fa' &&
                  selected.languagePriority !== 1 && (
                    <div className="inline-flex items-center gap-1 rounded-lg border border-[#CBD6E4] bg-[#F8FAFC] p-0.5">
                      {archiveSubMode !== 'off' &&
                        !archiveHasLocalCoverage &&
                        archiveSubStatus === 'generating' && (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin text-[#1D6FA5]" />
                        )}
                      <Subtitles className="mx-1 h-3.5 w-3.5 text-[#1D6FA5]" />
                      {(
                        [
                          { id: 'persian', label: 'فارسی' },
                          { id: 'bilingual', label: 'دوزبانه' },
                          { id: 'off', label: 'خاموش' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setArchiveSubMode(opt.id)}
                          className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                            archiveSubMode === opt.id
                              ? 'bg-[#0E223D] text-white'
                              : 'text-[#52647A] hover:text-[#0E223D]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
              </div>
              <h3 className="text-xl font-bold text-[#0E223D]">{selected.title}</h3>
              <p className="text-sm leading-7 text-[#3A4D65]">{selected.description}</p>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EEF2F7] pt-4 text-xs text-[#52647A]">
                <span>تولیدکننده: {selected.creatorName}</span>
                <div className="flex items-center gap-3">
                  {selected.url && (
                    <a
                      href={selected.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#1D6FA5] hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      مشاهده منبع اصلی
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelected(null)}
                    className="rounded-lg bg-[#0E223D] px-4 py-2 font-semibold text-white"
                  >
                    بستن
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* --------------------- CATEGORIES PAGE --------------------- */
export function CategoriesPage({
  onSelectCategory,
}: {
  onSelectCategory: (cat: string) => void;
}) {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-8 space-y-2 border-b border-[#DDE4EE] pb-6">
        <p className="text-xs font-medium text-[#1D6FA5]">سیاست علمی و آموزشی شبکه</p>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#0E223D]">دسته‌بندی موضوعات مجاز زمین‌شناسی</h1>
        <p className="max-w-2xl text-sm text-[#52647A]">
          فهرست ۱۹ حوزه علمی مصوب شبکه برای گزینش مستندها، سخنرانی‌ها و برنامه‌های آموزشی دانشگاهی.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {SCIENTIFIC_CATEGORIES.map((cat, idx) => (
          <button
            key={cat}
            type="button"
            onClick={() => onSelectCategory(cat)}
            className="flex items-center justify-between rounded-xl border border-[#DDE4EE] bg-white p-5 text-right transition-colors hover:border-[#1D6FA5] hover:bg-[#F8FAFC]"
          >
            <div className="space-y-1">
              <span className="font-mono text-xs text-[#C9972C] tabular-nums">
                {toPersianDigits(String(idx + 1).padStart(2, '0'))}
              </span>
              <h2 className="text-sm sm:text-base font-bold text-[#0E223D]">{cat}</h2>
            </div>
            <Compass className="h-5 w-5 shrink-0 text-[#1D6FA5]/70" />
          </button>
        ))}
      </div>
    </div>
  );
}

/* --------------------- ABOUT NETWORK PAGE --------------------- */
export function AboutNetworkPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8 space-y-10">
      <div className="relative overflow-hidden rounded-xl border border-[#DDE4EE] bg-white p-8 sm:p-10">
        <TopographicBg className="absolute inset-0 h-full w-full opacity-60" />
        <div className="relative z-10 space-y-4">
          <p className="text-xs font-semibold text-[#C9972C]">درباره شبکه · IKIU GeoTV</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#0E223D]">
            تلویزیون رسمی انجمن علمی زمین‌شناسی دانشگاه بین‌المللی امام خمینی (ره)
          </h1>
          <p className="max-w-3xl text-sm sm:text-base leading-8 text-[#3A4D65]">
            این تلویزیون اینترنتی رسانه علمی رسمی انجمن علمی زمین‌شناسی دانشگاه بین‌المللی امام خمینی (ره) است و با هدف ترویج دانش زمین‌شناسی، معرفی دستاوردهای علمی و پژوهشی اساتید و دانشجویان، ارائه مستندهای معتبر و آموزش عمومی علوم زمین راه‌اندازی شده است.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="rounded-xl border border-[#DDE4EE] bg-white p-6 space-y-3">
          <div className="flex items-center gap-2 text-[#0E223D]">
            <ShieldCheck className="h-5 w-5 text-[#1D6FA5]" />
            <h2 className="text-lg font-bold">سیاست مجوز و انتخاب محتوا</h2>
          </div>
          <p className="text-sm leading-7 text-[#52647A]">
            در IKIU GeoTV قابلیت Embed یک ویدئو به‌معنای مجوز بازپخش آن نیست. فقط آثاری که مجوز بازپخش آن‌ها دریافت شده یا صاحب اثر صراحتاً اجازه انتشار داده است وارد جدول پخش عمومی می‌شوند.
          </p>
          <div className="pt-2 space-y-1.5 text-xs text-[#3A4D65]">
            <p>اولویت زبانی برنامه‌ها:</p>
            <ol className="list-decimal list-inside space-y-1 pr-1">
              {LANGUAGE_OPTIONS.map((l) => (
                <li key={l.id}>{l.label}</li>
              ))}
            </ol>
          </div>
        </div>

        <div className="rounded-xl border border-[#DDE4EE] bg-white p-6 space-y-3">
          <div className="flex items-center gap-2 text-[#0E223D]">
            <Server className="h-5 w-5 text-[#C9972C]" />
            <h2 className="text-lg font-bold">شفافیت معماری پخش فنی</h2>
          </div>
          <p className="text-sm leading-7 text-[#52647A]">
            نسخه فعلی بر پایه <strong>حالت اول (همگام‌سازی جدول مرکزی با پلیر رسمی YouTube IFrame API و Aparat Embed)</strong> اجرا می‌شود تا همه مخاطبان با ساعت مرجع تهران برنامه یکسانی مشاهده کنند.
          </p>
          <p className="text-sm leading-7 text-[#52647A]">
            زیرساخت کدنویسی به‌گونه‌ای طراحی شده است که در آینده و در صورت تأمین سرور دائماً فعال (VPS / MediaMTX / FFmpeg / OBS Studio / CDN)، بتوان خروجی استریم یکپارچه <strong>HLS / LL-HLS</strong> را بدون بازنویسی رابط کاربری متصل کرد.
          </p>
        </div>
      </div>
    </div>
  );
}

/* --------------------- ABOUT SOCIETY PAGE --------------------- */
export function AboutSocietyPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8 space-y-8">
      <div className="space-y-3 border-b border-[#DDE4EE] pb-6">
        <p className="text-xs font-semibold text-[#1D6FA5]">دانشکده علوم پایه · دانشگاه بین‌المللی امام خمینی (ره)</p>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#0E223D]">
          درباره انجمن علمی زمین‌شناسی
        </h1>
      </div>

      <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
        <div className="space-y-4 text-sm sm:text-base leading-8 text-[#3A4D65]">
          <p>
            انجمن علمی دانشجویی زمین‌شناسی دانشگاه بین‌المللی امام خمینی (ره) قزوین، با هدف تقویت ارتباط میان آموزش نظری، بازدیدهای صحرایی، پژوهش‌های آزمایشگاهی و ترویج علوم زمین در جامعه دانشگاهی فعالیت می‌کند.
          </p>
          <p>
            برگزاری کارگاه‌های تخصصی کانی‌شناسی، سنگ‌شناسی، GIS، برداشت میدانی، نشست‌های علمی با متخصصان کشور و اکنون راه‌اندازی تلویزیون علمی IKIU GeoTV بخشی از برنامه‌های کلان این انجمن است.
          </p>
        </div>
        <div className="overflow-hidden rounded-xl border border-[#DDE4EE] bg-white">
          <img
            src={resolveAssetUrl('/src/assets/images/geo_field_survey_1798225242693.jpg')}
            alt="بازدید میدانی دانشجویان زمین‌شناسی"
            className="h-64 w-full object-cover"
            referrerPolicy="no-referrer"
          />
          <div className="p-4 text-xs text-[#52647A] flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[#1D6FA5]" />
            <span>فعالیت‌های صحرایی و آموزشی دانشجویان گروه زمین‌شناسی</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* --------------------- CONTACT PAGE --------------------- */
export function ContactPage({ backendConnected = true }: { backendConnected?: boolean }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!backendConnected) {
      setError('ارسال و ذخیره پیام در پنل مدیریت نیازمند اتصال سرور Backend است.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await submitContact({ name, email, subject, message });
      setSent(true);
      setName('');
      setEmail('');
      setSubject('');
      setMessage('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ارسال پیام انجام نشد.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="mb-8 space-y-2 border-b border-[#DDE4EE] pb-6">
        <p className="text-xs font-medium text-[#1D6FA5]">پیشنهاد برنامه، ارسال مجوز بازپخش و همکاری علمی</p>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#0E223D]">ارتباط با ما</h1>
      </div>

      <div className="grid grid-cols-1 gap-8 md:grid-cols-5">
        <div className="md:col-span-2 space-y-4 text-sm text-[#3A4D65]">
          <div className="rounded-xl border border-[#DDE4EE] bg-white p-5 space-y-3">
            <div className="flex items-center gap-2 font-bold text-[#0E223D]">
              <Calendar className="h-4 w-4 text-[#C9972C]" />
              <span>ساعات پخش شبکه</span>
            </div>
            <p className="text-xs leading-6 text-[#52647A]">
              پخش شبانه‌روزی و ۲۴ ساعته در ۷ روز هفته به وقت تهران.
            </p>
          </div>
          <div className="rounded-xl border border-[#DDE4EE] bg-white p-5 space-y-2">
            <p className="font-bold text-[#0E223D]">نشانی دبیرخانه</p>
            <p className="text-xs leading-6 text-[#52647A]">
              قزوین، دانشگاه بین‌المللی امام خمینی (ره)، دانشکده علوم پایه، دفتر انجمن علمی زمین‌شناسی.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="md:col-span-3 space-y-4 rounded-xl border border-[#DDE4EE] bg-white p-6"
        >
          {!backendConnected && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-6 text-amber-900">
              در حالت پیش‌نمایش ایستای GitHub Pages سرور Backend متصل نیست؛ برای ثبت پیام، سرویس Backend را متصل کنید.
            </div>
          )}
          {sent && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>پیام شما با موفقیت ثبت شد و در پنل مدیریت قابل مشاهده است.</span>
            </div>
          )}
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5 text-xs font-medium text-[#3A4D65]">
              <span>نام و نام خانوادگی</span>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 text-sm text-[#0E223D] focus:border-[#1D6FA5] focus:outline-none"
              />
            </label>
            <label className="block space-y-1.5 text-xs font-medium text-[#3A4D65]">
              <span>ایمیل یا راه ارتباطی</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                dir="ltr"
                className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 text-sm text-[#0E223D] focus:border-[#1D6FA5] focus:outline-none"
              />
            </label>
          </div>

          <label className="block space-y-1.5 text-xs font-medium text-[#3A4D65]">
            <span>موضوع</span>
            <input
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="مثال: پیشنهاد مستند / ارسال مجوز بازپخش"
              className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 text-sm text-[#0E223D] focus:border-[#1D6FA5] focus:outline-none"
            />
          </label>

          <label className="block space-y-1.5 text-xs font-medium text-[#3A4D65]">
            <span>متن پیام</span>
            <textarea
              required
              rows={5}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 text-sm text-[#0E223D] focus:border-[#1D6FA5] focus:outline-none"
            />
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0E223D] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1B3B66] disabled:opacity-60"
          >
            <Send className="h-4 w-4" />
            {submitting ? 'در حال ارسال…' : 'ارسال پیام'}
          </button>
        </form>
      </div>
    </div>
  );
}
