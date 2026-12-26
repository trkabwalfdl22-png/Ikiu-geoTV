import { useCallback, useEffect, useState } from 'react';
import {
  Globe,
  Plus,
  Trash2,
  ExternalLink,
  ShieldCheck,
  Search,
  Subtitles,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Power,
  Film,
} from 'lucide-react';
import {
  EMBED_STATUS_LABELS,
  LICENSE_POLICY_LABELS,
  SCIENTIFIC_CATEGORIES,
  SOURCE_TYPE_LABELS,
  SUBTITLE_STATUS_LABELS,
  type EmbedStatus,
  type ExternalEmbedCheckResult,
  type InternationalSource,
  type MediaSearchResult,
  type SourceType,
  type VideoItem,
} from '../../shared/types.ts';
import { formatDurationPersian, toPersianDigits } from '../../shared/broadcast.ts';
import { parseVttToCues } from '../../shared/subtitles.ts';
import {
  autoGenerateVideoSubtitles,
  checkExternalEmbed,
  createAdminSource,
  createAdminVideo,
  deleteAdminSource,
  discoverOpenVideos,
  fetchAdminSources,
  translateVideoSubtitles,
  updateAdminSource,
} from '../lib/api.ts';

interface InternationalSourcesTabProps {
  videos: VideoItem[];
  onRefresh: () => Promise<void>;
  showToast: (type: 'ok' | 'err', text: string) => void;
}

function safeHttps(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export function InternationalSourcesTab({
  videos,
  onRefresh,
  showToast,
}: InternationalSourcesTabProps) {
  const [sources, setSources] = useState<InternationalSource[]>([]);
  const [loadingSources, setLoadingSources] = useState(false);

  // Add source form
  const [sourceForm, setSourceForm] = useState<{
    name: string;
    type: SourceType;
    websiteUrl: string;
    country: string;
    defaultLanguage: string;
    defaultCategory: string;
    licensePolicy: InternationalSource['licensePolicy'];
    embedPolicy: EmbedStatus;
    notes: string;
  }>({
    name: '',
    type: 'institute',
    websiteUrl: '',
    country: '',
    defaultLanguage: 'انگلیسی',
    defaultCategory: SCIENTIFIC_CATEGORIES[0],
    licensePolicy: 'requires_review',
    embedPolicy: 'unknown',
    notes: '',
  });
  const [savingSource, setSavingSource] = useState(false);

  // Real Embed / Stream checker
  const [checkUrl, setCheckUrl] = useState('');
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<ExternalEmbedCheckResult | null>(null);

  // Wikimedia Commons PD / CC Discovery
  const [discoverQuery, setDiscoverQuery] = useState('volcano geology');
  const [discovering, setDiscovering] = useState(false);
  const [discoverNotice, setDiscoverNotice] = useState<string | null>(null);
  const [discoverResults, setDiscoverResults] = useState<MediaSearchResult[]>([]);
  const [addingUrl, setAddingUrl] = useState<string | null>(null);

  // Persian scientific subtitle translator
  const [selectedVideoId, setSelectedVideoId] = useState<string>('');
  const [sourceLanguage, setSourceLanguage] = useState('انگلیسی');
  const [rawSubtitles, setRawSubtitles] = useState('');
  const [translating, setTranslating] = useState(false);
  const [autoGenerating, setAutoGenerating] = useState(false);
  const [translatedVtt, setTranslatedVtt] = useState('');
  const [translationModel, setTranslationModel] = useState('');

  const loadSources = useCallback(async () => {
    setLoadingSources(true);
    try {
      const res = await fetchAdminSources();
      setSources(res.sources);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'دریافت فهرست منابع بین‌المللی ناموفق بود.');
    } finally {
      setLoadingSources(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadSources();
  }, [loadSources]);

  useEffect(() => {
    if (!selectedVideoId && videos.length > 0) {
      const foreign = videos.find((v) => v.needsSubtitle && v.subtitleStatus !== 'ready');
      setSelectedVideoId((foreign ?? videos[0]).id);
    }
  }, [videos, selectedVideoId]);

  const handleCreateSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceForm.name.trim() || !sourceForm.websiteUrl.trim()) {
      showToast('err', 'نام منبع و نشانی وب‌سایت الزامی است.');
      return;
    }
    setSavingSource(true);
    try {
      await createAdminSource({ ...sourceForm, active: true });
      showToast('ok', 'منبع علمی بین‌المللی با موفقیت ثبت شد.');
      setSourceForm({
        name: '',
        type: 'institute',
        websiteUrl: '',
        country: '',
        defaultLanguage: 'انگلیسی',
        defaultCategory: SCIENTIFIC_CATEGORIES[0],
        licensePolicy: 'requires_review',
        embedPolicy: 'unknown',
        notes: '',
      });
      await loadSources();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'ثبت منبع انجام نشد.');
    } finally {
      setSavingSource(false);
    }
  };

  const handleToggleSourceActive = async (src: InternationalSource) => {
    try {
      await updateAdminSource(src.id, { active: !src.active });
      showToast('ok', src.active ? `منبع «${src.name}» غیرفعال شد.` : `منبع «${src.name}» فعال شد.`);
      await loadSources();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تغییر وضعیت منبع انجام نشد.');
    }
  };

  const handleDeleteSource = async (src: InternationalSource) => {
    try {
      await deleteAdminSource(src.id);
      showToast('ok', `منبع «${src.name}» حذف شد.`);
      await loadSources();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'حذف منبع انجام نشد.');
    }
  };

  const handleCheckEmbed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkUrl.trim()) return;
    setChecking(true);
    setCheckResult(null);
    try {
      const res = await checkExternalEmbed(checkUrl.trim());
      setCheckResult(res);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'بررسی فنی نشانی انجام نشد.');
    } finally {
      setChecking(false);
    }
  };

  const handleDiscover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!discoverQuery.trim()) return;
    setDiscovering(true);
    setDiscoverNotice(null);
    try {
      const res = await discoverOpenVideos(discoverQuery.trim());
      setDiscoverResults(res.results);
      if (res.notice) setDiscoverNotice(res.notice);
    } catch (err) {
      setDiscoverNotice(err instanceof Error ? err.message : 'جست‌وجو در مخزن علمی باز انجام نشد.');
    } finally {
      setDiscovering(false);
    }
  };

  const handleAddDiscoveredVideo = async (item: MediaSearchResult) => {
    setAddingUrl(item.url);
    const lic = (item.license || '').toLowerCase();
    const isAutoApproved = lic.includes('public domain') || lic.includes('pd') || lic.includes('cc0') || lic.includes('cc-by') || lic.includes('cc by');
    try {
      await createAdminVideo({
        title: item.title,
        description: item.description || 'مستند یا ویدئوی علمی زمین‌شناسی از مخزن باز Wikimedia Commons.',
        url: item.url,
        embedId: '',
        source: 'direct',
        thumbnail: item.thumbnail || '/src/assets/images/geo_volcano_basalt_1798225240575.jpg',
        category: SCIENTIFIC_CATEGORIES[0],
        archiveCategory: 'مستندهای زمین‌شناسی',
        languagePriority: 5,
        durationSeconds: item.durationSeconds > 0 ? Math.round(item.durationSeconds) : 300,
        creatorName: item.channelName || 'Wikimedia Commons',
        creatorUrl: item.channelUrl || 'https://commons.wikimedia.org',
        sourceWebsite: 'https://commons.wikimedia.org',
        country: item.country || 'بین‌المللی',
        originalLanguage: item.originalLanguage || 'انگلیسی',
        embedStatus: 'direct_stream',
        needsSubtitle: true,
        subtitleStatus: 'none',
        licenseStatus: isAutoApproved ? 'approved' : 'pending',
        licenseNotes: item.license ? `مجوز ثبت‌شده در منبع: ${item.license}` : 'نیازمند بررسی مجوز بازپخش',
        publishStatus: isAutoApproved ? 'approved' : 'pending',
        allowArchive: isAutoApproved,
      });
      showToast(
        'ok',
        isAutoApproved
          ? `ویدئوی «${item.title}» با استریم مستقیم مجاز و نیاز به زیرنویس فارسی افزوده شد.`
          : `ویدئوی «${item.title}» برای بررسی مجوز در بانک محتوا ثبت شد.`,
      );
      await onRefresh();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'افزودن ویدئو انجام نشد.');
    } finally {
      setAddingUrl(null);
    }
  };

  const handleTranslateSubtitles = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawSubtitles.trim()) {
      showToast('err', 'ابتدا متن زیرنویس زبان اصلی (SRT یا WebVTT) را وارد کنید.');
      return;
    }
    const targetVideo = videos.find((v) => v.id === selectedVideoId);
    setTranslating(true);
    setTranslatedVtt('');
    try {
      const res = await translateVideoSubtitles({
        videoId: targetVideo?.id,
        videoTitle: targetVideo?.title,
        sourceLanguage,
        sourceSubtitles: rawSubtitles.trim(),
      });
      setTranslatedVtt(res.vtt);
      setTranslationModel(res.model);
      showToast(
        'ok',
        targetVideo
          ? `زیرنویس علمی فارسی ترجمه و روی برنامه «${targetVideo.title}» ذخیره شد.`
          : 'زیرنویس علمی فارسی با موفقیت تولید شد.',
      );
      await onRefresh();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'ترجمه علمی زیرنویس ناموفق بود.');
    } finally {
      setTranslating(false);
    }
  };

  const handleAutoGenerateSubtitles = async () => {
    const targetVideo = videos.find((v) => v.id === selectedVideoId);
    if (!targetVideo) {
      showToast('err', 'ابتدا یک برنامه را انتخاب کنید.');
      return;
    }
    if (targetVideo.source !== 'direct') {
      showToast('err', 'تولید خودکار زیرنویس از صدا فقط برای ویدئوهای استریم مستقیم HTTPS فعال است.');
      return;
    }
    setAutoGenerating(true);
    try {
      const res = await autoGenerateVideoSubtitles(targetVideo.id, true);
      showToast('ok', res.message);
      await onRefresh();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'شروع تولید خودکار زیرنویس ناموفق بود.');
    } finally {
      setAutoGenerating(false);
    }
  };

  const previewCues = parseVttToCues(translatedVtt);
  const selectedVideo = videos.find((v) => v.id === selectedVideoId);

  return (
    <div className="space-y-6">
      {/* Intro Note */}
      <div className="rounded-xl border border-[#1D6FA5]/25 bg-[#F2F7FB] p-4 text-xs leading-6 text-[#0E223D]">
        <div className="flex items-start gap-2.5">
          <Globe className="mt-0.5 h-4 w-4 shrink-0 text-[#1D6FA5]" />
          <p>
            در این بخش می‌توانید منابع معتبر بین‌المللی (دانشگاه‌ها، مؤسسات زمین‌شناسی، موزه‌ها و مخازن باز) را ثبت کنید،
            قابلیت Embed یا استریم مستقیم HTTPS آن‌ها را به‌صورت واقعی بررسی نمایید، ویدئوهای دارای مجوز Public Domain / CC را از
            <strong> Wikimedia Commons</strong> کشف کنید و زیرنویس SRT / WebVTT برنامه‌های غیرفارسی را به فارسی علمی ترجمه و منتشر کنید.
          </p>
        </div>
      </div>

      {/* 1. Source Registry */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        {/* Form */}
        <form
          onSubmit={handleCreateSource}
          className="rounded-xl border border-[#DDE4EE] bg-white p-5 space-y-3 lg:col-span-2"
        >
          <h2 className="text-sm font-bold text-[#0E223D]">ثبت منبع علمی جدید</h2>

          <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
            <span>نام مرکز / کانال / دانشگاه</span>
            <input
              required
              value={sourceForm.name}
              onChange={(e) => setSourceForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="مثلاً: British Geological Survey"
              className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 text-xs"
            />
          </label>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
              <span>نوع منبع</span>
              <select
                value={sourceForm.type}
                onChange={(e) => setSourceForm((p) => ({ ...p, type: e.target.value as SourceType }))}
                className="w-full rounded-lg border border-[#CBD6E4] px-2 py-2 text-xs"
              >
                {(Object.keys(SOURCE_TYPE_LABELS) as SourceType[]).map((k) => (
                  <option key={k} value={k}>
                    {SOURCE_TYPE_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
              <span>کشور</span>
              <input
                value={sourceForm.country}
                onChange={(e) => setSourceForm((p) => ({ ...p, country: e.target.value }))}
                placeholder="ایران، آمریکا، ..."
                className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs"
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
            <span>نشانی وب‌سایت رسمی</span>
            <input
              required
              dir="ltr"
              type="url"
              value={sourceForm.websiteUrl}
              onChange={(e) => setSourceForm((p) => ({ ...p, websiteUrl: e.target.value }))}
              placeholder="https://www.bgs.ac.uk"
              className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 font-mono text-xs"
            />
          </label>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
              <span>زبان اصلی</span>
              <input
                value={sourceForm.defaultLanguage}
                onChange={(e) => setSourceForm((p) => ({ ...p, defaultLanguage: e.target.value }))}
                className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs"
              />
            </label>
            <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
              <span>حوزه علمی</span>
              <select
                value={sourceForm.defaultCategory}
                onChange={(e) => setSourceForm((p) => ({ ...p, defaultCategory: e.target.value }))}
                className="w-full rounded-lg border border-[#CBD6E4] px-2 py-2 text-xs"
              >
                {SCIENTIFIC_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
              <span>سیاست مجوز</span>
              <select
                value={sourceForm.licensePolicy}
                onChange={(e) =>
                  setSourceForm((p) => ({
                    ...p,
                    licensePolicy: e.target.value as InternationalSource['licensePolicy'],
                  }))
                }
                className="w-full rounded-lg border border-[#CBD6E4] px-2 py-2 text-xs"
              >
                {(Object.keys(LICENSE_POLICY_LABELS) as InternationalSource['licensePolicy'][]).map((k) => (
                  <option key={k} value={k}>
                    {LICENSE_POLICY_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
              <span>وضعیت Embed</span>
              <select
                value={sourceForm.embedPolicy}
                onChange={(e) => setSourceForm((p) => ({ ...p, embedPolicy: e.target.value as EmbedStatus }))}
                className="w-full rounded-lg border border-[#CBD6E4] px-2 py-2 text-xs"
              >
                {(Object.keys(EMBED_STATUS_LABELS) as EmbedStatus[]).map((k) => (
                  <option key={k} value={k}>
                    {EMBED_STATUS_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
            <span>یادداشت حقوقی / فنی</span>
            <textarea
              rows={2}
              value={sourceForm.notes}
              onChange={(e) => setSourceForm((p) => ({ ...p, notes: e.target.value }))}
              className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 text-xs"
            />
          </label>

          <button
            type="submit"
            disabled={savingSource}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0E223D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1B3B66] disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            {savingSource ? 'در حال ثبت…' : 'افزودن منبع به شبکه'}
          </button>
        </form>

        {/* Table */}
        <div className="overflow-hidden rounded-xl border border-[#DDE4EE] bg-white lg:col-span-3">
          <div className="flex items-center justify-between border-b border-[#DDE4EE] px-5 py-3.5">
            <h2 className="text-sm font-bold text-[#0E223D]">
              فهرست منابع ثبت‌شده ({toPersianDigits(sources.length)})
            </h2>
            {loadingSources && <Loader2 className="h-4 w-4 animate-spin text-[#1D6FA5]" />}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-[#EEF2F7] bg-[#F6F8FB] text-[#3A4D65]">
                <tr>
                  <th className="p-3 font-semibold">منبع / نوع</th>
                  <th className="p-3 font-semibold">کشور / زبان</th>
                  <th className="p-3 font-semibold">مجوز / Embed</th>
                  <th className="p-3 font-semibold">وضعیت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7]">
                {sources.map((src) => {
                  const href = safeHttps(src.websiteUrl);
                  return (
                    <tr key={src.id} className="hover:bg-[#F8FAFC]">
                      <td className="p-3 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-[#0E223D]">{src.name}</span>
                          {href && (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#1D6FA5]"
                              aria-label={src.name}
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                        <p className="text-[11px] text-[#52647A]">{SOURCE_TYPE_LABELS[src.type]}</p>
                      </td>
                      <td className="p-3 text-[11px] text-[#3A4D65]">
                        <div>{src.country || '—'}</div>
                        <div className="text-[#52647A]">{src.defaultLanguage}</div>
                      </td>
                      <td className="p-3 text-[11px] space-y-0.5">
                        <div className="font-medium text-[#0E223D]">{LICENSE_POLICY_LABELS[src.licensePolicy]}</div>
                        <div className="text-[#52647A]">{EMBED_STATUS_LABELS[src.embedPolicy]}</div>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleToggleSourceActive(src)}
                            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold ${
                              src.active
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}
                          >
                            <Power className="h-3 w-3" />
                            {src.active ? 'فعال' : 'غیرفعال'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteSource(src)}
                            className="rounded p-1 text-red-600 hover:bg-red-50"
                            title="حذف منبع"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {sources.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-6 text-center text-xs text-[#52647A]">
                      هنوز منبعی ثبت نشده است.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 2. Real HTTPS Embed / Direct Stream Checker & 3. Open-Science Discovery */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Embed Checker */}
        <div className="rounded-xl border border-[#DDE4EE] bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#1D6FA5]" />
            <h2 className="text-sm font-bold text-[#0E223D]">بررسی واقعی قابلیت Embed و استریم HTTPS</h2>
          </div>
          <p className="text-xs leading-6 text-[#52647A]">
            سرور هدرهای واقعی <span className="font-mono">Content-Type</span>،{' '}
            <span className="font-mono">X-Frame-Options</span> و{' '}
            <span className="font-mono">CSP frame-ancestors</span> را بررسی می‌کند. محدودیت‌های امنیتی سایت مبدأ هرگز دور زده نمی‌شوند.
          </p>
          <form onSubmit={handleCheckEmbed} className="flex gap-2">
            <input
              dir="ltr"
              type="url"
              required
              value={checkUrl}
              onChange={(e) => setCheckUrl(e.target.value)}
              placeholder="https://upload.wikimedia.org/...webm یا https://..."
              className="flex-1 rounded-lg border border-[#CBD6E4] px-3 py-2 font-mono text-xs"
            />
            <button
              type="submit"
              disabled={checking}
              className="shrink-0 rounded-lg bg-[#0E223D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1B3B66] disabled:opacity-60"
            >
              {checking ? 'بررسی…' : 'بررسی فنی'}
            </button>
          </form>

          {checkResult && (
            <div
              className={`rounded-lg border p-3.5 text-xs space-y-2 ${
                checkResult.embedStatus === 'direct_stream' || checkResult.embedStatus === 'allowed'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : checkResult.embedStatus === 'blocked'
                    ? 'border-red-200 bg-red-50 text-red-950'
                    : 'border-amber-200 bg-amber-50 text-amber-950'
              }`}
            >
              <div className="flex items-center gap-2 font-bold">
                {checkResult.embedStatus === 'direct_stream' || checkResult.embedStatus === 'allowed' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                )}
                <span>{EMBED_STATUS_LABELS[checkResult.embedStatus]}</span>
              </div>
              <p className="leading-6">{checkResult.notes}</p>
              <div className="flex flex-wrap gap-3 font-mono text-[11px] opacity-85" dir="ltr">
                {checkResult.httpStatus !== undefined && <span>HTTP: {checkResult.httpStatus}</span>}
                {checkResult.contentType && <span>Type: {checkResult.contentType}</span>}
                {checkResult.xFrameOptions && <span>XFO: {checkResult.xFrameOptions}</span>}
              </div>
              {checkResult.cspFrameAncestors && (
                <p className="break-all font-mono text-[10px] opacity-80" dir="ltr">
                  frame-ancestors: {checkResult.cspFrameAncestors}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Wikimedia Open-Science Discovery */}
        <div className="rounded-xl border border-[#DDE4EE] bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Film className="h-4 w-4 text-[#1D6FA5]" />
            <h2 className="text-sm font-bold text-[#0E223D]">کشف ویدئوهای باز علمی (Wikimedia Commons)</h2>
          </div>
          <p className="text-xs leading-6 text-[#52647A]">
            جست‌وجوی زنده در مخزن آزاد Wikimedia Commons برای یافتن مستندها و فایل‌های زمین‌شناسی (USGS / NOAA / Public Domain / CC-BY) با لینک استریم مستقیم.
          </p>
          <form onSubmit={handleDiscover} className="flex gap-2">
            <input
              dir="ltr"
              value={discoverQuery}
              onChange={(e) => setDiscoverQuery(e.target.value)}
              placeholder="volcano, earthquake, mineral, tectonic..."
              className="flex-1 rounded-lg border border-[#CBD6E4] px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={discovering}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#1D6FA5] px-4 py-2 text-xs font-semibold text-white hover:bg-[#165985] disabled:opacity-60"
            >
              <Search className="h-3.5 w-3.5" />
              {discovering ? 'جست‌وجو…' : 'جست‌وجو'}
            </button>
          </form>

          {discoverNotice && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              {discoverNotice}
            </p>
          )}

          <div className="max-h-72 space-y-2 overflow-y-auto">
            {discoverResults.map((item) => (
              <div
                key={item.url}
                className="flex items-start justify-between gap-3 rounded-lg border border-[#EEF2F7] p-2.5 text-xs hover:bg-[#F8FAFC]"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-bold text-[#0E223D] leading-5">{item.title}</p>
                  <p className="text-[11px] text-[#52647A]">
                    {item.channelName || 'Wikimedia Commons'}
                    {item.durationSeconds > 0
                      ? ` · ${toPersianDigits(formatDurationPersian(Math.round(item.durationSeconds)))}`
                      : ''}
                    {item.license ? ` · ${item.license}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {safeHttps(item.url) && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded p-1.5 text-[#1D6FA5] hover:bg-[#E4F0F8]"
                      title="مشاهده فایل"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={addingUrl === item.url}
                    onClick={() => void handleAddDiscoveredVideo(item)}
                    className="rounded bg-[#0E223D] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1B3B66] disabled:opacity-60"
                  >
                    {addingUrl === item.url ? 'در حال ثبت…' : 'افزودن به بانک'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 4. Persian Scientific Subtitle Translator */}
      <div className="rounded-xl border border-[#DDE4EE] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Subtitles className="h-4 w-4 text-[#C9972C]" />
            <h2 className="text-sm font-bold text-[#0E223D]">ترجمه علمی زیرنویس به فارسی (SRT / WebVTT)</h2>
          </div>
          {selectedVideo && (
            <span className="rounded border border-[#DDE4EE] bg-[#F6F8FB] px-2.5 py-1 text-[11px] text-[#3A4D65]">
              وضعیت فعلی: {SUBTITLE_STATUS_LABELS[selectedVideo.subtitleStatus ?? 'none']}
            </span>
          )}
        </div>
        <p className="text-xs leading-6 text-[#52647A]">
          متن زیرنویس زبان اصلی (SRT یا WebVTT) را وارد کنید تا در سمت سرور با حفظ دقیق زمان‌بندی (timestamps) و اصطلاحات تخصصی
          زمین‌شناسی، کانی‌شناسی، معدن، تکتونیک و دیرینه‌شناسی به فارسی ترجمه شده و مستقیماً روی پلیر شبکه فعال شود. برنامه‌های بدون زیرنویس
          ترجمه‌شده هرگز به‌صورت غیرواقعی «زیرنویس‌شده» نمایش داده نمی‌شوند.
        </p>

        <form onSubmit={handleTranslateSubtitles} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block space-y-1 text-xs font-medium text-[#3A4D65] sm:col-span-2">
                <span>انتخاب برنامه هدف</span>
                <select
                  value={selectedVideoId}
                  onChange={(e) => setSelectedVideoId(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs"
                >
                  {videos.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.needsSubtitle && v.subtitleStatus !== 'ready' ? '● ' : ''}
                      {v.title} ({v.originalLanguage || 'فارسی'})
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                <span>زبان مبدأ</span>
                <input
                  value={sourceLanguage}
                  onChange={(e) => setSourceLanguage(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
              <span>متن زیرنویس اصلی (SRT یا WebVTT)</span>
              <textarea
                dir="ltr"
                rows={9}
                value={rawSubtitles}
                onChange={(e) => setRawSubtitles(e.target.value)}
                placeholder={'1\n00:00:01,000 --> 00:00:05,500\nBasaltic lava flows erupt along the rift zone.'}
                className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 font-mono text-xs leading-5"
              />
            </label>

            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="submit"
                disabled={translating}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#C9972C] px-4 py-2.5 text-xs font-bold text-[#081526] hover:bg-[#dfb046] disabled:opacity-60"
              >
                {translating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Subtitles className="h-4 w-4" />}
                {translating ? 'در حال ترجمه علمی و ذخیره…' : 'ترجمه علمی به فارسی و ذخیره روی برنامه'}
              </button>
              <button
                type="button"
                disabled={autoGenerating || !selectedVideo || selectedVideo.source !== 'direct'}
                onClick={() => void handleAutoGenerateSubtitles()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0E223D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1B3B66] disabled:opacity-50"
              >
                {autoGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
                {autoGenerating ? 'در حال آغاز…' : 'تولید خودکار از صدای ویدئو'}
              </button>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs font-medium text-[#3A4D65]">
              <span>پیش‌نمایش زیرنویس فارسی (WebVTT)</span>
              {translationModel && (
                <span className="font-mono text-[10px] text-[#52647A]">{translationModel}</span>
              )}
            </div>
            <textarea
              readOnly
              dir="rtl"
              rows={5}
              value={translatedVtt || selectedVideo?.subtitleVtt || ''}
              placeholder="خروجی WebVTT فارسی پس از ترجمه اینجا نمایش داده می‌شود."
              className="w-full rounded-lg border border-[#DDE4EE] bg-[#F8FAFC] px-3 py-2 text-xs leading-6 text-[#0E223D]"
            />
            {previewCues.length > 0 && (
              <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-lg border border-[#EEF2F7] bg-[#081526] p-3 text-white">
                {previewCues.slice(0, 8).map((cue, idx) => (
                  <div key={`${cue.start}-${idx}`} className="flex items-start justify-between gap-2 text-[11px]">
                    <span className="leading-5">{cue.text}</span>
                    <span className="shrink-0 font-mono text-[10px] text-[#F2D58B] tabular-nums" dir="ltr">
                      {cue.start.toFixed(1)}s–{cue.end.toFixed(1)}s
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
