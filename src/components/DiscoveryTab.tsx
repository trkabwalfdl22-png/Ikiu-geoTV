import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  EMBED_STATUS_LABELS,
  type DiscoveryCandidate,
  type DiscoveryState,
} from '../../shared/types.ts';
import { formatDurationPersian, toPersianDigits } from '../../shared/broadcast.ts';
import {
  approveDiscoveryCandidate,
  fetchAdminDiscovery,
  rejectDiscoveryCandidate,
  runAdminDiscovery,
} from '../lib/api.ts';
import { resolveAssetUrl } from '../lib/assets.ts';

interface DiscoveryTabProps {
  onRefresh: () => Promise<void>;
  showToast: (type: 'ok' | 'err', text: string) => void;
}

const STATUS_LABELS: Record<DiscoveryCandidate['status'], string> = {
  suggested: 'در انتظار بررسی مدیر',
  approved: 'افزوده‌شده به بانک محتوا',
  rejected: 'ردشده',
};

function formatDateTimeFa(iso: string | null): string {
  if (!iso) return 'هنوز اجرا نشده';
  try {
    return new Date(iso).toLocaleString('fa-IR', {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: 'Asia/Tehran',
    });
  } catch {
    return iso;
  }
}

export function DiscoveryTab({ onRefresh, showToast }: DiscoveryTabProps) {
  const [candidates, setCandidates] = useState<DiscoveryCandidate[]>([]);
  const [state, setState] = useState<DiscoveryState | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [filter, setFilter] = useState<'all' | 'suggested' | 'approved' | 'rejected'>('suggested');
  const [licenseNotesMap, setLicenseNotesMap] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminDiscovery();
      setCandidates(res.candidates);
      setState(res.state);
      setRunning(res.running);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'دریافت فهرست کشف برنامه‌ها ناموفق بود.');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRunScan = async () => {
    setRunning(true);
    try {
      const res = await runAdminDiscovery();
      setCandidates(res.candidates);
      setState(res.state);
      showToast(
        'ok',
        `بررسی منابع بین‌المللی انجام شد: ${toPersianDigits(res.addedCount)} پیشنهاد علمی جدید افزوده شد.`,
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'اجرای کشف برنامه‌های جدید ناموفق بود.');
    } finally {
      setRunning(false);
    }
  };

  const handleApprove = async (cand: DiscoveryCandidate, licenseApproved: boolean) => {
    setBusyId(cand.id);
    try {
      const note = (licenseNotesMap[cand.id] ?? '').trim();
      await approveDiscoveryCandidate(cand.id, {
        licenseApproved,
        licenseNotes: note || (cand.isPublicDomainOrOpen ? cand.licenseHint : undefined),
      });
      showToast(
        'ok',
        licenseApproved
          ? 'برنامه با مجوز تأییدشده به بانک محتوا اضافه شد.'
          : 'برنامه به‌عنوان «در انتظار بررسی مجوز» به بانک محتوا اضافه شد.',
      );
      await Promise.all([load(), onRefresh()]);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تأیید پیشنهاد انجام نشد.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (cand: DiscoveryCandidate) => {
    setBusyId(cand.id);
    try {
      await rejectDiscoveryCandidate(cand.id);
      showToast('ok', 'پیشنهاد از صف انتظار رد شد.');
      await load();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'رد پیشنهاد انجام نشد.');
    } finally {
      setBusyId(null);
    }
  };

  const filtered = candidates.filter((c) => (filter === 'all' ? true : c.status === filter));
  const pendingCount = candidates.filter((c) => c.status === 'suggested').length;

  return (
    <div className="space-y-6">
      {/* Header & Scan Controls */}
      <div className="rounded-xl border border-[#DDE4EE] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 text-base font-bold text-[#0E223D]">
              <Sparkles className="h-5 w-5 text-[#C9972C]" />
              کشف برنامه‌های جدید (بررسی زمان‌بندی‌شده منابع علمی)
            </h2>
            <p className="max-w-3xl text-xs leading-6 text-[#52647A]">
              این بخش به‌صورت زمان‌بندی‌شده (در پس‌زمینه سرور و هرگز هنگام بارگذاری صفحه مخاطب) منابع
              رسمی USGS، GEUS، Geological Society، GeoGirlScience و مخزن باز FedFlix را بررسی می‌کند،
              موارد تکراری و غیرمرتبط با زمین‌شناسی را حذف کرده و پیشنهادها را برای بازبینی حقوقی مدیر
              نگه‌داری می‌کند. امکان Embed هرگز به‌معنای مجوز بازپخش نیست.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleRunScan()}
            disabled={running}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-[#0E223D] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1B3B66] disabled:opacity-60"
          >
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            {running ? 'در حال بررسی منابع…' : 'بررسی و کشف برنامه‌های جدید'}
          </button>
        </div>

        {/* Summary Metrics */}
        {state && (
          <div className="grid grid-cols-2 gap-3 border-t border-[#EEF2F7] pt-4 text-xs sm:grid-cols-5">
            <div className="rounded-lg bg-[#F6F8FB] p-3">
              <p className="text-[#52647A]">آخرین بررسی</p>
              <p className="mt-1 font-semibold text-[#0E223D]">{formatDateTimeFa(state.lastRunAt)}</p>
            </div>
            <div className="rounded-lg bg-[#F6F8FB] p-3">
              <p className="text-[#52647A]">بررسی بعدی</p>
              <p className="mt-1 flex items-center gap-1 font-semibold text-[#0E223D]">
                <Clock className="h-3.5 w-3.5 text-[#1D6FA5]" />
                {formatDateTimeFa(state.nextScheduledRunAt)}
              </p>
            </div>
            <div className="rounded-lg bg-[#F6F8FB] p-3">
              <p className="text-[#52647A]">موارد بررسی‌شده</p>
              <p className="mt-1 font-mono text-base font-bold text-[#0E223D] tabular-nums">
                {toPersianDigits(state.totalChecked)}
              </p>
            </div>
            <div className="rounded-lg bg-[#F6F8FB] p-3">
              <p className="text-[#52647A]">تکراری حذف‌شده</p>
              <p className="mt-1 font-mono text-base font-bold text-[#0E223D] tabular-nums">
                {toPersianDigits(state.duplicatesSkipped)}
              </p>
            </div>
            <div className="rounded-lg bg-[#F6F8FB] p-3">
              <p className="text-[#52647A]">نامرتبط فیلترشده</p>
              <p className="mt-1 font-mono text-base font-bold text-[#0E223D] tabular-nums">
                {toPersianDigits(state.irrelevantSkipped)}
              </p>
            </div>
          </div>
        )}

        {/* Per-source status */}
        {state && state.sourceSummaries.length > 0 && (
          <div className="grid grid-cols-1 gap-2 border-t border-[#EEF2F7] pt-4 sm:grid-cols-2 lg:grid-cols-3">
            {state.sourceSummaries.map((s) => (
              <div
                key={s.url}
                className="flex items-start justify-between gap-2 rounded-lg border border-[#DDE4EE] bg-[#F8FAFC] p-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-bold text-[#0E223D]">{s.sourceName}</p>
                  <p className="mt-0.5 text-[11px] leading-5 text-[#52647A]">{s.message}</p>
                </div>
                <span
                  className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold ${
                    s.ok ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {s.ok ? `+${toPersianDigits(s.addedCount)}` : 'خطا'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'suggested', label: `در انتظار بررسی (${toPersianDigits(pendingCount)})` },
              { id: 'approved', label: 'تأییدشده' },
              { id: 'rejected', label: 'ردشده' },
              { id: 'all', label: `همه (${toPersianDigits(candidates.length)})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                filter === item.id
                  ? 'bg-[#0E223D] text-white'
                  : 'border border-[#DDE4EE] bg-white text-[#3A4D65] hover:bg-[#E4F0F8]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Candidate Queue */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[#DDE4EE] bg-white p-10 text-xs text-[#52647A]">
          <Loader2 className="h-4 w-4 animate-spin" />
          در حال دریافت فهرست پیشنهادها…
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-[#DDE4EE] bg-white p-10 text-center text-xs text-[#52647A]">
          موردی در این وضعیت وجود ندارد. برای جست‌وجوی جدید، دکمه «بررسی و کشف برنامه‌های جدید» را بزنید.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((cand) => {
            const isBusy = busyId === cand.id;
            const requiresNote = cand.source === 'youtube' && !cand.isPublicDomainOrOpen;
            return (
              <div
                key={cand.id}
                className="flex flex-col gap-4 rounded-xl border border-[#DDE4EE] bg-white p-4 lg:flex-row lg:items-start"
              >
                <div className="relative h-28 w-full shrink-0 overflow-hidden rounded-lg bg-[#081526] lg:w-48">
                  {cand.thumbnail ? (
                    <img
                      src={resolveAssetUrl(cand.thumbnail)}
                      alt={cand.title}
                      className="h-full w-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-[11px] text-slate-400">
                      بدون تصویر
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#0E223D]">{cand.title}</h3>
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                        cand.status === 'approved'
                          ? 'bg-emerald-50 text-emerald-800'
                          : cand.status === 'rejected'
                            ? 'bg-red-50 text-red-700'
                            : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {STATUS_LABELS[cand.status]}
                    </span>
                  </div>

                  <p className="text-xs leading-6 text-[#52647A]">{cand.description || '—'}</p>

                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#3A4D65]">
                    <span>
                      <strong>منبع:</strong> {cand.sourceName}
                    </span>
                    <span>
                      <strong>دسته:</strong> {cand.category}
                    </span>
                    <span>
                      <strong>زبان:</strong> {cand.detectedLanguage === 'fa' ? 'فارسی' : cand.detectedLanguage.toUpperCase()}
                    </span>
                    {cand.durationSeconds > 0 && (
                      <span>
                        <strong>مدت:</strong> {toPersianDigits(formatDurationPersian(cand.durationSeconds))}
                      </span>
                    )}
                    <span>
                      <strong>وضعیت Embed:</strong> {EMBED_STATUS_LABELS[cand.embedStatus]}
                    </span>
                    <span>
                      <strong>امتیاز ارتباط علمی:</strong> {toPersianDigits(cand.relevanceScore)}٪
                    </span>
                  </div>

                  {/* Clear Legal Separation Warning */}
                  <div
                    className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] leading-5 ${
                      cand.isPublicDomainOrOpen
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-amber-200 bg-amber-50 text-amber-900'
                    }`}
                  >
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      {cand.licenseHint ||
                        (cand.isPublicDomainOrOpen
                          ? 'اثر با برچسب مالکیت عمومی / مجوز باز شناسایی شده است.'
                          : 'هشدار حقوقی: صرف امکان Embed مجوز بازپخش نیست؛ پیش از پخش زنده، مجوز صاحب اثر را ثبت کنید.')}
                    </span>
                  </div>

                  {cand.status === 'suggested' && (
                    <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:items-center">
                      <input
                        value={licenseNotesMap[cand.id] ?? ''}
                        onChange={(e) =>
                          setLicenseNotesMap((prev) => ({ ...prev, [cand.id]: e.target.value }))
                        }
                        placeholder={
                          requiresNote
                            ? 'مرجع مجوز بازپخش (برای تأیید مستقیم YouTube الزامی است)…'
                            : 'توضیح حقوقی / مرجع مجوز (اختیاری)…'
                        }
                        className="flex-1 rounded-lg border border-[#CBD6E4] px-3 py-2 text-xs focus:border-[#1D6FA5] focus:outline-none"
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleApprove(cand, false)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#0E223D] px-3 py-2 text-xs font-semibold text-[#0E223D] hover:bg-[#E4F0F8] disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          افزودن (در انتظار مجوز)
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleApprove(cand, true)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          تأیید و مجوزدار
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReject(cand)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          رد
                        </button>
                      </div>
                    </div>
                  )}

                  {cand.url && (
                    <a
                      href={cand.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1D6FA5] hover:underline"
                    >
                      مشاهده صفحه اصلی منبع
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
