import { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Film,
  CalendarDays,
  Settings,
  Users,
  LogOut,
  Search,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Upload,
  ExternalLink,
  RefreshCw,
  Globe,
  Sparkles,
} from 'lucide-react';
import {
  ARCHIVE_CATEGORIES,
  LANGUAGE_OPTIONS,
  LICENSE_STATUS_LABELS,
  PUBLISH_STATUS_LABELS,
  SCIENTIFIC_CATEGORIES,
  SUBTITLE_STATUS_LABELS,
  type AdminRole,
  type AdminUserPublic,
  type LicenseStatus,
  type MediaSearchResult,
  type NetworkConfig,
  type PublishStatus,
  type ScheduleSlot,
  type VideoItem,
  type VideoSource,
} from '../../shared/types.ts';
import {
  PERSIAN_WEEKDAYS,
  formatBroadcastMinute,
  formatDurationPersian,
  toPersianDigits,
} from '../../shared/broadcast.ts';
import {
  copyScheduleDay,
  createAdminSlot,
  createAdminUser,
  createAdminVideo,
  deleteAdminSlot,
  deleteAdminUser,
  deleteAdminVideo,
  fetchAdminOverview,
  fetchAdminSchedule,
  fetchAdminUsers,
  fetchAdminVideos,
  generateSmartSchedule,
  resolvePlaybackError,
  searchAdminMedia,
  setAdminToken,
  updateAdminNetwork,
  updateAdminSlot,
  updateAdminUser,
  updateAdminVideo,
  validateAdminMediaUrl,
  type AdminOverviewResponse,
} from '../lib/api.ts';
import { SocietyLogo } from './SocietyLogo.tsx';
import { InternationalSourcesTab } from './InternationalSourcesTab.tsx';
import { DiscoveryTab } from './DiscoveryTab.tsx';
import { resolveAssetUrl } from '../lib/assets.ts';

type AdminTab = 'dashboard' | 'videos' | 'sources' | 'discovery' | 'schedule' | 'network' | 'users';

interface AdminPanelProps {
  user: AdminUserPublic;
  onLogout: () => void;
  onPublicRefresh: () => void;
}

const ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: 'مدیر ارشد',
  editor: 'دبیر محتوا',
  scheduler: 'برنامه‌ریز پخش',
};

export function AdminPanel({ user, onLogout, onPublicRefresh }: AdminPanelProps) {
  const [tab, setTab] = useState<AdminTab>('dashboard');
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [slots, setSlots] = useState<ScheduleSlot[]>([]);
  const [adminUsers, setAdminUsers] = useState<AdminUserPublic[]>([]);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Media Search & Add Form State
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<MediaSearchResult[]>([]);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [manualUrl, setManualUrl] = useState('');
  const [validating, setValidating] = useState(false);
  const [previewVideo, setPreviewVideo] = useState<{ source: VideoSource; embedId: string; title: string } | null>(null);

  // Video Draft Form
  const [editingVideoId, setEditingVideoId] = useState<string | null>(null);
  const [vidForm, setVidForm] = useState<Partial<VideoItem>>({
    title: '',
    description: '',
    url: '',
    embedId: '',
    source: 'aparat',
    thumbnail: '',
    category: SCIENTIFIC_CATEGORIES[0],
    archiveCategory: 'مستندهای زمین‌شناسی',
    languagePriority: 1,
    durationSeconds: 1800,
    creatorName: '',
    creatorUrl: '',
    licenseStatus: 'pending',
    licenseNotes: '',
    publishStatus: 'pending',
    allowArchive: false,
  });

  // Schedule Manager State
  const [scheduleDay, setScheduleDay] = useState<number>(6); // Saturday
  const [specialMode, setSpecialMode] = useState(false);
  const [specialDate, setSpecialDate] = useState('');
  const [copyTargetDay, setCopyTargetDay] = useState<number>(0);
  const [generatingSchedule, setGeneratingSchedule] = useState(false);
  const [slotForm, setSlotForm] = useState({
    videoId: '',
    startHour: '00',
    startMin: '00',
    durationMinutes: '60',
    fallbackVideoId: '',
  });

  // Network Form State
  const [netForm, setNetForm] = useState<Partial<NetworkConfig>>({});

  // Users Form State
  const [newUserForm, setNewUserForm] = useState({
    username: '',
    displayName: '',
    password: '',
    role: 'editor' as AdminRole,
  });

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 5000);
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [ov, vids, sch] = await Promise.all([
        fetchAdminOverview(),
        fetchAdminVideos(),
        fetchAdminSchedule(),
      ]);
      setOverview(ov);
      setVideos(vids.videos);
      setSlots(sch.slots);
      setNetForm(ov.network);
      if (user.role === 'super_admin') {
        const usr = await fetchAdminUsers();
        setAdminUsers(usr.users);
      }
      onPublicRefresh();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'دریافت اطلاعات پنل ناموفق بود.');
    }
  }, [user.role, onPublicRefresh]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const handleLogout = () => {
    setAdminToken(null);
    onLogout();
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    setSearchNotice(null);
    try {
      const res = await searchAdminMedia('aparat', searchQuery);
      setSearchResults(res.results);
      if (res.notice) setSearchNotice(res.notice);
    } catch (err) {
      setSearchNotice(err instanceof Error ? err.message : 'خطا در جست‌وجو.');
    } finally {
      setSearching(false);
    }
  };

  const handleValidateUrl = async () => {
    if (!manualUrl.trim()) return;
    setValidating(true);
    try {
      const res = await validateAdminMediaUrl(manualUrl);
      if (!res.valid) {
        showToast('err', res.error || 'لینک ویدئو نامعتبر است.');
        return;
      }
      setEditingVideoId(null);
      setVidForm((prev) => ({
        ...prev,
        title: res.title || prev.title,
        description: res.description || prev.description,
        url: res.canonicalUrl || manualUrl,
        embedId: res.embedId || '',
        source: res.source || prev.source,
        thumbnail: res.thumbnail || prev.thumbnail,
        creatorName: res.channelName || prev.creatorName,
        creatorUrl: res.channelUrl || prev.creatorUrl,
        durationSeconds: res.durationSeconds && res.durationSeconds > 0 ? res.durationSeconds : prev.durationSeconds || 1800,
        embedStatus: res.embedStatus ?? prev.embedStatus,
      }));
      const previewTarget = res.embedId || res.canonicalUrl || manualUrl;
      if (res.source && previewTarget) {
        setPreviewVideo({ source: res.source, embedId: previewTarget, title: res.title || 'پیش‌نمایش' });
      }
      showToast('ok', 'لینک تأیید شد و اطلاعات ویدئو در فرم قرار گرفت. لطفاً وضعیت مجوز بازپخش را مشخص کنید.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'اعتبارسنجی لینک انجام نشد.');
    } finally {
      setValidating(false);
    }
  };

  const pickSearchResult = (r: MediaSearchResult) => {
    setEditingVideoId(null);
    setVidForm({
      title: r.title,
      description: r.description,
      url: r.url,
      embedId: r.id,
      source: r.source,
      thumbnail: r.thumbnail,
      category: SCIENTIFIC_CATEGORIES[0],
      archiveCategory: 'مستندهای زمین‌شناسی',
      languagePriority: r.source === 'aparat' ? 1 : 4,
      durationSeconds: r.durationSeconds > 0 ? r.durationSeconds : 1800,
      creatorName: r.channelName,
      creatorUrl: r.channelUrl,
      licenseStatus: 'pending',
      licenseNotes: '',
      publishStatus: 'pending',
      allowArchive: false,
    });
    setPreviewVideo({ source: r.source, embedId: r.id, title: r.title });
  };

  const handleSaveVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingVideoId) {
        await updateAdminVideo(editingVideoId, vidForm);
        showToast('ok', 'اطلاعات برنامه با موفقیت به‌روزرسانی شد.');
      } else {
        await createAdminVideo(vidForm);
        showToast('ok', 'برنامه جدید در بانک اطلاعاتی ثبت شد.');
      }
      setEditingVideoId(null);
      setVidForm({
        title: '',
        description: '',
        url: '',
        embedId: '',
        source: 'aparat',
        thumbnail: '',
        category: SCIENTIFIC_CATEGORIES[0],
        archiveCategory: 'مستندهای زمین‌شناسی',
        languagePriority: 1,
        durationSeconds: 1800,
        creatorName: '',
        creatorUrl: '',
        licenseStatus: 'pending',
        licenseNotes: '',
        publishStatus: 'pending',
        allowArchive: false,
      });
      await refreshAll();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'ذخیره برنامه انجام نشد.');
    }
  };

  const handleEditVideo = (v: VideoItem) => {
    setEditingVideoId(v.id);
    setVidForm({ ...v });
    const previewTarget = v.embedId || v.url;
    if (previewTarget) {
      setPreviewVideo({ source: v.source, embedId: previewTarget, title: v.title });
    } else {
      setPreviewVideo(null);
    }
  };

  const handleDeleteVideo = async (id: string) => {
    try {
      await deleteAdminVideo(id);
      showToast('ok', 'برنامه حذف شد.');
      await refreshAll();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'حذف انجام نشد.');
    }
  };

  const handleAddSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slotForm.videoId) {
      showToast('err', 'لطفاً یک ویدئوی دارای مجوز انتخاب کنید.');
      return;
    }
    const h = Number(slotForm.startHour);
    const m = Number(slotForm.startMin);
    const startMinute = h * 60 + m;
    const durationSeconds = Math.max(60, Number(slotForm.durationMinutes) * 60);

    try {
      await createAdminSlot({
        dayOfWeek: scheduleDay,
        isSpecial: specialMode,
        specialDate: specialMode ? specialDate : undefined,
        startMinute,
        durationSeconds,
        videoId: slotForm.videoId,
        fallbackVideoId: slotForm.fallbackVideoId || undefined,
      });
      showToast('ok', 'برنامه به جدول پخش اضافه شد.');
      await refreshAll();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'افزودن به جدول پخش انجام نشد.');
    }
  };

  const handleShiftSlot = async (slot: ScheduleSlot, deltaMinutes: number) => {
    try {
      await updateAdminSlot(slot.id, { startMinute: slot.startMinute + deltaMinutes });
      await refreshAll();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'جابه‌جایی ممکن نشد (تداخل زمانی).');
    }
  };

  const handleDeleteSlot = async (id: string) => {
    try {
      await deleteAdminSlot(id);
      showToast('ok', 'آیتم از جدول پخش حذف شد.');
      await refreshAll();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'حذف انجام نشد.');
    }
  };

  const handleCopyDay = async () => {
    try {
      const res = await copyScheduleDay(scheduleDay, copyTargetDay);
      showToast('ok', `${toPersianDigits(res.copied)} برنامه به روز ${PERSIAN_WEEKDAYS[copyTargetDay]} کپی شد.`);
      await refreshAll();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'کپی جدول پخش انجام نشد.');
    }
  };

  const handleGenerateSmartSchedule = async (mode: 'day' | 'week') => {
    setGeneratingSchedule(true);
    try {
      const res = await generateSmartSchedule(mode, mode === 'day' ? scheduleDay : undefined);
      showToast(
        'ok',
        mode === 'day'
          ? `جدول هوشمند روز ${PERSIAN_WEEKDAYS[scheduleDay]} با ${toPersianDigits(res.generatedCount)} برنامه بدون تکرار ساخته شد.`
          : `جدول هوشمند کل هفته با ${toPersianDigits(res.generatedCount)} برنامه متنوع و بدون تکرار ساخته شد.`,
      );
      await refreshAll();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'ساخت خودکار جدول هوشمند انجام نشد.');
    } finally {
      setGeneratingSchedule(false);
    }
  };

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_000_000) {
      showToast('err', 'حجم فایل لوگو باید کمتر از ۱ مگابایت باشد.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setNetForm((prev) => ({ ...prev, logoDataUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveNetwork = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateAdminNetwork(netForm);
      showToast('ok', 'تنظیمات شبکه و لوگو با موفقیت ذخیره شد.');
      await refreshAll();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'ذخیره تنظیمات شبکه انجام نشد.');
    }
  };

  const handleToggleEmergency = async () => {
    if (!overview) return;
    try {
      await updateAdminNetwork({ emergencyStop: !overview.network.emergencyStop });
      showToast(
        'ok',
        overview.network.emergencyStop
          ? 'پخش اضطراری از سر گرفته شد.'
          : 'پخش شبکه به صورت اضطراری متوقف شد.',
      );
      await refreshAll();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تغییر وضعیت انجام نشد.');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createAdminUser(newUserForm);
      setNewUserForm({ username: '', displayName: '', password: '', role: 'editor' });
      showToast('ok', 'حساب مدیر جدید ایجاد شد.');
      await refreshAll();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'ایجاد کاربر انجام نشد.');
    }
  };

  const approvedVideos = videos.filter((v) => v.licenseStatus === 'approved');
  const filteredSlots = slots
    .filter((s) =>
      specialMode ? s.isSpecial && s.specialDate === specialDate : !s.isSpecial && s.dayOfWeek === scheduleDay,
    )
    .sort((a, b) => a.startMinute - b.startMinute);

  const canEditVideos = user.role === 'super_admin' || user.role === 'editor';
  const canEditSchedule = user.role === 'super_admin' || user.role === 'scheduler';

  const navTabs: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard; hidden?: boolean }> = [
    { id: 'dashboard', label: 'داشبورد', icon: LayoutDashboard },
    { id: 'videos', label: 'مدیریت ویدئوها', icon: Film },
    { id: 'sources', label: 'منابع بین‌المللی و زیرنویس', icon: Globe, hidden: !canEditVideos },
    { id: 'discovery', label: 'کشف برنامه‌های جدید', icon: Sparkles, hidden: !canEditVideos },
    { id: 'schedule', label: 'جدول پخش', icon: CalendarDays },
    { id: 'network', label: 'مدیریت شبکه', icon: Settings, hidden: user.role !== 'super_admin' },
    { id: 'users', label: 'مدیریت کاربران', icon: Users, hidden: user.role !== 'super_admin' },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
      {/* Top Admin Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#DDE4EE] bg-[#0E223D] p-5 text-white">
        <div className="flex items-center gap-3">
          <SocietyLogo logoDataUrl={overview?.network.logoDataUrl} size="md" variant="navy" />
          <div>
            <h1 className="text-lg font-bold">پنل مدیریت IKIU GeoTV</h1>
            <p className="text-xs text-[#F2D58B]">
              {user.displayName} · {ROLE_LABELS[user.role]}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshAll()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 px-3 py-2 text-xs font-medium text-white hover:bg-white/10"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            به‌روزرسانی
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-xs font-medium text-white hover:bg-red-600/80"
          >
            <LogOut className="h-3.5 w-3.5" />
            خروج
          </button>
        </div>
      </div>

      {/* Notice Banner */}
      {notice && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-sm ${
            notice.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#DDE4EE] pb-3">
        {navTabs
          .filter((t) => !t.hidden)
          .map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#0E223D] text-white'
                    : 'border border-[#DDE4EE] bg-white text-[#3A4D65] hover:bg-[#E4F0F8]'
                }`}
              >
                <Icon className="h-4 w-4" />
                {t.label}
              </button>
            );
          })}
      </div>

      {/* ------------------ TAB: DASHBOARD ------------------ */}
      {tab === 'dashboard' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-[#DDE4EE] bg-white p-5">
              <p className="text-xs text-[#52647A]">وضعیت شبکه</p>
              <p className="mt-2 text-lg font-bold text-[#0E223D]">
                {overview.network.emergencyStop
                  ? 'توقف اضطراری'
                  : overview.broadcast.isOffAir
                    ? 'خارج از ساعت پخش'
                    : 'در حال پخش'}
              </p>
              <p className="mt-1 font-mono text-xs text-[#52647A] tabular-nums">
                {toPersianDigits(overview.broadcast.tehranTimeStr)} · تهران
              </p>
            </div>
            <div className="rounded-xl border border-[#DDE4EE] bg-white p-5">
              <p className="text-xs text-[#52647A]">کل برنامه‌ها / تأییدشده</p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#0E223D] tabular-nums">
                {toPersianDigits(overview.stats.totalVideos)} / {toPersianDigits(overview.stats.approvedVideos)}
              </p>
              <p className="mt-1 text-xs text-amber-700">
                {toPersianDigits(overview.stats.pendingVideos)} در انتظار تأیید مجوز
              </p>
            </div>
            <div className="rounded-xl border border-[#DDE4EE] bg-white p-5">
              <p className="text-xs text-[#52647A]">آیتم‌های جدول پخش</p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#0E223D] tabular-nums">
                {toPersianDigits(overview.stats.scheduledSlotsCount)}
              </p>
              <p className="mt-1 text-xs text-[#52647A]">۷ روز هفته (۲۴ ساعته شبانه‌روزی)</p>
            </div>
            <div className="rounded-xl border border-[#DDE4EE] bg-white p-5">
              <p className="text-xs text-[#52647A]">موتور پخش و API</p>
              <p className="mt-2 text-sm font-bold text-[#0E223D]">
                {overview.network.streamMode === 'external_hls' ? 'استریم خارجی HLS' : 'همگام‌سازی Embed رسمی'}
              </p>
              <p className="mt-1 text-xs text-[#52647A]">
                Aparat · YouTube oEmbed · Wikimedia PD · Gemini Subtitles
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-[#DDE4EE] bg-white p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#0E223D]">برنامه جاری و برنامه بعدی</h2>
              <div className="rounded-lg bg-[#F6F8FB] p-4 space-y-1">
                <p className="text-xs text-[#1D6FA5] font-semibold">اکنون روی آنتن</p>
                <p className="text-sm font-bold text-[#0E223D]">
                  {overview.broadcast.currentVideo?.title || 'بدون برنامه فعال'}
                </p>
              </div>
              <div className="rounded-lg bg-[#F6F8FB] p-4 space-y-1">
                <p className="text-xs text-[#52647A]">برنامه بعدی</p>
                <p className="text-sm font-semibold text-[#0E223D]">
                  {overview.broadcast.nextVideo?.title || 'مشخص نشده'}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[#DDE4EE] bg-white p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#0E223D]">
                گزارش خطاهای پخش ({toPersianDigits(overview.stats.unresolvedErrors)} باز)
              </h2>
              {overview.errorLogs.length === 0 ? (
                <p className="text-xs text-[#52647A]">هیچ خطای پخشی ثبت نشده است.</p>
              ) : (
                <div className="max-h-56 divide-y divide-[#EEF2F7] overflow-y-auto">
                  {overview.errorLogs.slice(0, 15).map((log) => (
                    <div key={log.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                      <div className="space-y-0.5">
                        <p className="font-semibold text-[#0E223D]">{log.videoTitle}</p>
                        <p className="text-[#52647A]">{log.reason}</p>
                      </div>
                      {!log.resolved && (
                        <button
                          type="button"
                          onClick={async () => {
                            await resolvePlaybackError(log.id);
                            await refreshAll();
                          }}
                          className="shrink-0 rounded bg-[#E4F0F8] px-2.5 py-1 font-medium text-[#0E223D]"
                        >
                          بررسی شد
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {overview.contactMessages.length > 0 && (
            <div className="rounded-xl border border-[#DDE4EE] bg-white p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#0E223D]">
                پیام‌های دریافتی از فرم ارتباط با ما ({toPersianDigits(overview.contactMessages.length)})
              </h2>
              <div className="divide-y divide-[#EEF2F7]">
                {overview.contactMessages.slice(0, 10).map((msg) => (
                  <div key={msg.id} className="py-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center gap-2 font-semibold text-[#0E223D]">
                      <span>{msg.subject}</span>
                      <span className="text-[#52647A] font-normal">· {msg.name}</span>
                      {msg.email && <span className="font-mono text-[#1D6FA5]">{msg.email}</span>}
                    </div>
                    <p className="text-[#3A4D65]">{msg.message}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ------------------ TAB: VIDEOS ------------------ */}
      {tab === 'videos' && (
        <div className="space-y-6">
          {canEditVideos && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Search & Validate */}
              <div className="rounded-xl border border-[#DDE4EE] bg-white p-5 space-y-5">
                <h2 className="text-sm font-bold text-[#0E223D]">جست‌وجو در آپارات و افزودن دستی لینک YouTube / Aparat</h2>

                <p className="text-xs leading-6 text-[#52647A]">
                  جست‌وجوی مستقیم از طریق API عمومی آپارات انجام می‌شود. برای ویدئوهای YouTube، لینک مستقیم ویدئو را در کادر پایین وارد و اعتبارسنجی کنید (بدون نیاز به API Key).
                </p>

                <form onSubmit={handleSearch} className="flex gap-2">
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="جست‌وجوی ویدئو در آپارات…"
                    className="flex-1 rounded-lg border border-[#CBD6E4] px-3 py-2 text-sm focus:border-[#1D6FA5] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={searching}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D6FA5] px-4 py-2 text-xs font-semibold text-white hover:bg-[#165985] disabled:opacity-60"
                  >
                    <Search className="h-4 w-4" />
                    {searching ? 'جست‌وجو…' : 'جست‌وجو'}
                  </button>
                </form>

                {searchNotice && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-6 text-amber-900">
                    {searchNotice}
                  </p>
                )}

                {searchResults.length > 0 && (
                  <div className="max-h-60 space-y-2 overflow-y-auto">
                    {searchResults.map((r) => (
                      <div
                        key={`${r.source}-${r.id}`}
                        className="flex items-center gap-3 rounded-lg border border-[#EEF2F7] p-2 hover:bg-[#F8FAFC]"
                      >
                        <img
                          src={resolveAssetUrl(r.thumbnail)}
                          alt={r.title}
                          className="h-12 w-20 shrink-0 rounded object-cover"
                          referrerPolicy="no-referrer"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-[#0E223D]">{r.title}</p>
                          <p className="truncate text-[11px] text-[#52647A]">
                            {r.channelName}
                            {r.durationSeconds > 0
                              ? ` · ${toPersianDigits(formatDurationPersian(r.durationSeconds))}`
                              : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => pickSearchResult(r)}
                          className="shrink-0 rounded bg-[#0E223D] px-2.5 py-1.5 text-[11px] font-semibold text-white"
                        >
                          انتخاب
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="border-t border-[#EEF2F7] pt-4 space-y-2">
                  <label className="block text-xs font-semibold text-[#3A4D65]">
                    ورود دستی لینک مستقیم ویدئو (YouTube / Aparat / MP4 / WebM)
                  </label>
                  <div className="flex gap-2">
                    <input
                      dir="ltr"
                      value={manualUrl}
                      onChange={(e) => setManualUrl(e.target.value)}
                      placeholder="https://www.aparat.com/v/... یا https://youtu.be/... یا لینک .webm/.mp4"
                      className="flex-1 rounded-lg border border-[#CBD6E4] px-3 py-2 text-xs font-mono focus:border-[#1D6FA5] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleValidateUrl}
                      disabled={validating}
                      className="shrink-0 rounded-lg bg-[#0E223D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1B3B66] disabled:opacity-60"
                    >
                      {validating ? 'بررسی…' : 'اعتبارسنجی'}
                    </button>
                  </div>
                </div>

                {previewVideo && (
                  <div className="space-y-2 border-t border-[#EEF2F7] pt-4">
                    <p className="text-xs font-semibold text-[#0E223D]">پیش‌نمایش ویدئو قبل از ثبت:</p>
                    <div className="aspect-video w-full overflow-hidden rounded-lg bg-[#081526]">
                      {previewVideo.source === 'youtube' ? (
                        <iframe
                          src={`https://www.youtube.com/embed/${encodeURIComponent(previewVideo.embedId)}?rel=0`}
                          title={previewVideo.title}
                          className="h-full w-full border-0"
                          allowFullScreen
                        />
                      ) : previewVideo.source === 'aparat' ? (
                        <iframe
                          src={`https://www.aparat.com/video/video/embed/videohash/${encodeURIComponent(
                            previewVideo.embedId,
                          )}/vt/frame`}
                          title={previewVideo.title}
                          className="h-full w-full border-0"
                          allowFullScreen
                        />
                      ) : previewVideo.source === 'direct' ? (
                        <video
                          src={previewVideo.embedId}
                          controls
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <iframe
                          src={previewVideo.embedId}
                          title={previewVideo.title}
                          sandbox="allow-scripts allow-same-origin allow-presentation"
                          className="h-full w-full border-0"
                          allowFullScreen
                        />
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Add / Edit Form */}
              <form
                onSubmit={handleSaveVideo}
                className="rounded-xl border border-[#DDE4EE] bg-white p-5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#0E223D]">
                    {editingVideoId ? 'ویرایش اطلاعات برنامه' : 'ثبت برنامه جدید در بانک محتوا'}
                  </h2>
                  {editingVideoId && (
                    <button
                      type="button"
                      onClick={() => setEditingVideoId(null)}
                      className="text-xs text-[#52647A] hover:underline"
                    >
                      لغو ویرایش
                    </button>
                  )}
                </div>

                <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                  <span>عنوان برنامه</span>
                  <input
                    required
                    value={vidForm.title ?? ''}
                    onChange={(e) => setVidForm((p) => ({ ...p, title: e.target.value }))}
                    className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 text-sm focus:border-[#1D6FA5] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                  <span>توضیحات علمی</span>
                  <textarea
                    rows={2}
                    value={vidForm.description ?? ''}
                    onChange={(e) => setVidForm((p) => ({ ...p, description: e.target.value }))}
                    className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 text-xs focus:border-[#1D6FA5] focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                    <span>منبع</span>
                    <select
                      value={vidForm.source ?? 'aparat'}
                      onChange={(e) => setVidForm((p) => ({ ...p, source: e.target.value as VideoSource }))}
                      className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs"
                    >
                      <option value="aparat">آپارات</option>
                      <option value="youtube">یوتیوب</option>
                      <option value="direct">استریم مستقیم MP4 / WebM</option>
                      <option value="external_embed">Embed خارجی مجاز</option>
                    </select>
                  </label>
                  <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                    <span>مدت زمان (ثانیه)</span>
                    <input
                      type="number"
                      min={60}
                      value={vidForm.durationSeconds ?? 1800}
                      onChange={(e) =>
                        setVidForm((p) => ({ ...p, durationSeconds: Number(e.target.value) || 60 }))
                      }
                      className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs font-mono"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                    <span>لینک ویدئو</span>
                    <input
                      dir="ltr"
                      value={vidForm.url ?? ''}
                      onChange={(e) => setVidForm((p) => ({ ...p, url: e.target.value }))}
                      className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs font-mono"
                    />
                  </label>
                  <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                    <span>شناسه Embed</span>
                    <input
                      dir="ltr"
                      value={vidForm.embedId ?? ''}
                      onChange={(e) => setVidForm((p) => ({ ...p, embedId: e.target.value }))}
                      className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs font-mono"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                    <span>دسته‌بندی علمی (۱۹ موضوع)</span>
                    <select
                      value={vidForm.category ?? SCIENTIFIC_CATEGORIES[0]}
                      onChange={(e) => setVidForm((p) => ({ ...p, category: e.target.value }))}
                      className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs"
                    >
                      {SCIENTIFIC_CATEGORIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                    <span>دسته آرشیو</span>
                    <select
                      value={vidForm.archiveCategory ?? 'مستندهای زمین‌شناسی'}
                      onChange={(e) => setVidForm((p) => ({ ...p, archiveCategory: e.target.value }))}
                      className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs"
                    >
                      {ARCHIVE_CATEGORIES.filter((c) => c !== 'همه دسته‌بندی‌ها').map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                    <span>اولویت زبانی</span>
                    <select
                      value={vidForm.languagePriority ?? 1}
                      onChange={(e) =>
                        setVidForm((p) => ({
                          ...p,
                          languagePriority: Number(e.target.value) as 1 | 2 | 3 | 4 | 5,
                        }))
                      }
                      className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs"
                    >
                      {LANGUAGE_OPTIONS.map((l) => (
                        <option key={l.id} value={l.id}>{l.shortLabel}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                    <span>نام تولیدکننده / صاحب اثر</span>
                    <input
                      value={vidForm.creatorName ?? ''}
                      onChange={(e) => setVidForm((p) => ({ ...p, creatorName: e.target.value }))}
                      className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3 border-t border-[#EEF2F7] pt-3">
                  <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                    <span>وضعیت مجوز بازپخش</span>
                    <select
                      value={vidForm.licenseStatus ?? 'pending'}
                      onChange={(e) =>
                        setVidForm((p) => ({ ...p, licenseStatus: e.target.value as LicenseStatus }))
                      }
                      className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs"
                    >
                      {(Object.keys(LICENSE_STATUS_LABELS) as LicenseStatus[]).map((k) => (
                        <option key={k} value={k}>{LICENSE_STATUS_LABELS[k]}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                    <span>وضعیت انتشار</span>
                    <select
                      value={vidForm.publishStatus ?? 'pending'}
                      onChange={(e) =>
                        setVidForm((p) => ({ ...p, publishStatus: e.target.value as PublishStatus }))
                      }
                      className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs"
                    >
                      {(Object.keys(PUBLISH_STATUS_LABELS) as PublishStatus[]).map((k) => (
                        <option key={k} value={k}>{PUBLISH_STATUS_LABELS[k]}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                  <span>توضیحات مجوز (مرجع اجازه بازپخش)</span>
                  <input
                    value={vidForm.licenseNotes ?? ''}
                    onChange={(e) => setVidForm((p) => ({ ...p, licenseNotes: e.target.value }))}
                    placeholder="شماره نامه یا تاییدیه صاحب اثر…"
                    className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 text-xs"
                  />
                </label>

                <div className="grid grid-cols-2 gap-3 border-t border-[#EEF2F7] pt-3">
                  <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                    <span>کشور مبدأ</span>
                    <input
                      value={vidForm.country ?? ''}
                      onChange={(e) => setVidForm((p) => ({ ...p, country: e.target.value }))}
                      placeholder="ایران، آمریکا، ..."
                      className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs"
                    />
                  </label>
                  <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                    <span>زبان اصلی</span>
                    <input
                      value={vidForm.originalLanguage ?? ''}
                      onChange={(e) => setVidForm((p) => ({ ...p, originalLanguage: e.target.value }))}
                      placeholder="فارسی، انگلیسی، ..."
                      className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs"
                    />
                  </label>
                </div>

                <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                  <span>وب‌سایت منبع اصلی</span>
                  <input
                    dir="ltr"
                    value={vidForm.sourceWebsite ?? ''}
                    onChange={(e) => setVidForm((p) => ({ ...p, sourceWebsite: e.target.value }))}
                    placeholder="https://www.usgs.gov"
                    className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 font-mono text-xs"
                  />
                </label>

                <div className="flex flex-wrap items-center gap-4 text-xs text-[#3A4D65]">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(vidForm.allowArchive)}
                      onChange={(e) => setVidForm((p) => ({ ...p, allowArchive: e.target.checked }))}
                    />
                    <span>مجاز به نمایش در آرشیو عمومی</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(vidForm.needsSubtitle)}
                      onChange={(e) => setVidForm((p) => ({ ...p, needsSubtitle: e.target.checked }))}
                    />
                    <span>نیازمند زیرنویس فارسی</span>
                  </label>
                </div>

                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0E223D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1B3B66]"
                >
                  <Plus className="h-4 w-4" />
                  {editingVideoId ? 'ذخیره تغییرات' : 'ثبت در بانک اطلاعاتی'}
                </button>
              </form>
            </div>
          )}

          {/* Video Catalog Table */}
          <div className="overflow-hidden rounded-xl border border-[#DDE4EE] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-[#DDE4EE] bg-[#F6F8FB] text-[#3A4D65]">
                  <tr>
                    <th className="p-3 font-semibold">برنامه</th>
                    <th className="p-3 font-semibold">منبع / مدت</th>
                    <th className="p-3 font-semibold">مجوز بازپخش</th>
                    <th className="p-3 font-semibold">وضعیت</th>
                    <th className="p-3 font-semibold">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F7]">
                  {videos.map((v) => (
                    <tr key={v.id} className="hover:bg-[#F8FAFC]">
                      <td className="p-3">
                        <div className="flex items-center gap-3">
                          <img
                            src={resolveAssetUrl(v.thumbnail)}
                            alt={v.title}
                            className="h-10 w-16 shrink-0 rounded object-cover"
                            referrerPolicy="no-referrer"
                          />
                          <div className="min-w-0">
                            <p className="font-bold text-[#0E223D]">{v.title}</p>
                            <p className="text-[#52647A]">{v.category}</p>
                          </div>
                        </div>
                      </td>
                      <td className="p-3 font-mono tabular-nums text-[#3A4D65]">
                        {v.source === 'aparat'
                          ? 'آپارات'
                          : v.source === 'youtube'
                            ? 'یوتیوب'
                            : v.source === 'direct'
                              ? 'استریم مستقیم'
                              : 'Embed خارجی'}{' '}
                        · {toPersianDigits(formatDurationPersian(v.durationSeconds))}
                        {v.country && (
                          <span className="block font-sans text-[10px] text-[#52647A]">
                            {v.country}
                            {v.originalLanguage ? ` · ${v.originalLanguage}` : ''}
                          </span>
                        )}
                        {v.needsSubtitle && (
                          <span
                            className={`block font-sans text-[10px] ${
                              v.subtitleStatus === 'ready' ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {SUBTITLE_STATUS_LABELS[v.subtitleStatus ?? 'none']}
                          </span>
                        )}
                        {v.embedPending && (
                          <span className="block font-sans text-[10px] text-amber-700">
                            نیازمند اتصال لینک واقعی
                          </span>
                        )}
                      </td>
                      <td className="p-3">
                        <span
                          className={`font-semibold ${
                            v.licenseStatus === 'approved'
                              ? 'text-emerald-700'
                              : v.licenseStatus === 'pending'
                                ? 'text-amber-700'
                                : 'text-red-700'
                          }`}
                        >
                          {LICENSE_STATUS_LABELS[v.licenseStatus]}
                        </span>
                      </td>
                      <td className="p-3 text-[#3A4D65]">{PUBLISH_STATUS_LABELS[v.publishStatus]}</td>
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          {canEditVideos && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleEditVideo(v)}
                                className="rounded bg-[#E4F0F8] px-2.5 py-1 font-medium text-[#0E223D]"
                              >
                                ویرایش
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteVideo(v.id)}
                                className="rounded p-1 text-red-600 hover:bg-red-50"
                                title="حذف"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                          {v.url && (
                            <a
                              href={v.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1 text-[#1D6FA5]"
                            >
                              <ExternalLink className="h-4 w-4" />
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ------------------ TAB: INTERNATIONAL SOURCES & SUBTITLES ------------------ */}
      {tab === 'sources' && canEditVideos && (
        <InternationalSourcesTab videos={videos} onRefresh={refreshAll} showToast={showToast} />
      )}

      {/* ------------------ TAB: DISCOVERY ------------------ */}
      {tab === 'discovery' && canEditVideos && (
        <DiscoveryTab onRefresh={refreshAll} showToast={showToast} />
      )}

      {/* ------------------ TAB: SCHEDULE ------------------ */}
      {tab === 'schedule' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#DDE4EE] bg-white p-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSpecialMode(false)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  !specialMode ? 'bg-[#0E223D] text-white' : 'bg-[#F1F5F9] text-[#3A4D65]'
                }`}
              >
                جدول هفتگی
              </button>
              <button
                type="button"
                onClick={() => setSpecialMode(true)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  specialMode ? 'bg-[#0E223D] text-white' : 'bg-[#F1F5F9] text-[#3A4D65]'
                }`}
              >
                برنامه ویژه روز خاص
              </button>

              {!specialMode ? (
                <div className="flex flex-wrap gap-1.5 mr-2">
                  {[6, 0, 1, 2, 3, 4, 5].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setScheduleDay(d)}
                      className={`rounded-lg px-3 py-1.5 text-xs ${
                        scheduleDay === d
                          ? 'bg-[#1D6FA5] text-white font-semibold'
                          : 'border border-[#DDE4EE] text-[#3A4D65]'
                      }`}
                    >
                      {PERSIAN_WEEKDAYS[d]}
                    </button>
                  ))}
                </div>
              ) : (
                <input
                  type="date"
                  value={specialDate}
                  onChange={(e) => setSpecialDate(e.target.value)}
                  className="rounded-lg border border-[#CBD6E4] px-3 py-1.5 text-xs font-mono"
                />
              )}
            </div>

            {!specialMode && canEditSchedule && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  disabled={generatingSchedule}
                  onClick={() => void handleGenerateSmartSchedule('day')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#C9972C] px-3 py-1.5 font-semibold text-[#081526] hover:bg-[#E0B04A] disabled:opacity-60"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  ساخت هوشمند امروز
                </button>
                <button
                  type="button"
                  disabled={generatingSchedule}
                  onClick={() => void handleGenerateSmartSchedule('week')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E223D] px-3 py-1.5 font-semibold text-white hover:bg-[#1B3B66] disabled:opacity-60"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  ساخت هوشمند کل هفته
                </button>
                <span className="mx-1 text-[#CBD6E4]">|</span>
                <span>کپی این روز به:</span>
                <select
                  value={copyTargetDay}
                  onChange={(e) => setCopyTargetDay(Number(e.target.value))}
                  className="rounded border border-[#CBD6E4] px-2 py-1"
                >
                  {[6, 0, 1, 2, 3, 4, 5].map((d) => (
                    <option key={d} value={d}>{PERSIAN_WEEKDAYS[d]}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleCopyDay}
                  className="inline-flex items-center gap-1 rounded bg-[#E4F0F8] px-3 py-1.5 font-semibold text-[#0E223D]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  کپی
                </button>
              </div>
            )}
          </div>

          {canEditSchedule && (
            <form
              onSubmit={handleAddSlot}
              className="grid grid-cols-1 gap-3 rounded-xl border border-[#DDE4EE] bg-white p-4 sm:grid-cols-6 sm:items-end"
            >
              <label className="sm:col-span-2 block space-y-1 text-xs font-medium text-[#3A4D65]">
                <span>برنامه (فقط دارای مجوز تأییدشده)</span>
                <select
                  required
                  value={slotForm.videoId}
                  onChange={(e) => setSlotForm((p) => ({ ...p, videoId: e.target.value }))}
                  className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs"
                >
                  <option value="">انتخاب برنامه…</option>
                  {approvedVideos.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.title} ({Math.round(v.durationSeconds / 60)} دقیقه)
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                <span>ساعت شروع (۰۰ تا ۲۳)</span>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={slotForm.startHour}
                  onChange={(e) => setSlotForm((p) => ({ ...p, startHour: e.target.value }))}
                  className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs font-mono"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                <span>دقیقه</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={slotForm.startMin}
                  onChange={(e) => setSlotForm((p) => ({ ...p, startMin: e.target.value }))}
                  className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs font-mono"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                <span>مدت (دقیقه)</span>
                <input
                  type="number"
                  min={1}
                  max={360}
                  value={slotForm.durationMinutes}
                  onChange={(e) => setSlotForm((p) => ({ ...p, durationMinutes: e.target.value }))}
                  className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs font-mono"
                />
              </label>

              <button
                type="submit"
                className="rounded-lg bg-[#0E223D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1B3B66]"
              >
                افزودن به جدول
              </button>
            </form>
          )}

          <div className="divide-y divide-[#EEF2F7] rounded-xl border border-[#DDE4EE] bg-white">
            {filteredSlots.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#52647A]">
                هنوز اسلاتی برای این روز ثبت نشده است.
              </div>
            ) : (
              filteredSlots.map((slot) => {
                const video = videos.find((v) => v.id === slot.videoId);
                return (
                  <div
                    key={slot.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs"
                  >
                    <div className="flex items-center gap-4">
                      <span className="font-mono text-sm font-bold text-[#0E223D] tabular-nums">
                        {toPersianDigits(formatBroadcastMinute(slot.startMinute))} –{' '}
                        {toPersianDigits(
                          formatBroadcastMinute(slot.startMinute + Math.ceil(slot.durationSeconds / 60)),
                        )}
                      </span>
                      <div>
                        <p className="font-bold text-[#0E223D]">{video?.title ?? 'ویدئو حذف‌شده'}</p>
                        <p className="text-[#52647A]">
                          مدت: {toPersianDigits(Math.round(slot.durationSeconds / 60))} دقیقه
                        </p>
                      </div>
                    </div>

                    {canEditSchedule && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleShiftSlot(slot, -15)}
                          className="rounded border border-[#DDE4EE] px-2 py-1 hover:bg-[#F1F5F9]"
                        >
                          -۱۵ دق
                        </button>
                        <button
                          type="button"
                          onClick={() => handleShiftSlot(slot, 15)}
                          className="rounded border border-[#DDE4EE] px-2 py-1 hover:bg-[#F1F5F9]"
                        >
                          +۱۵ دق
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSlot(slot.id)}
                          className="rounded p-1.5 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ------------------ TAB: NETWORK SETTINGS ------------------ */}
      {tab === 'network' && user.role === 'super_admin' && overview && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleSaveNetwork}
            className="space-y-4 rounded-xl border border-[#DDE4EE] bg-white p-6"
          >
            <h2 className="text-sm font-bold text-[#0E223D]">تنظیمات هویت، لوگوی واقعی و صفحه خارج از ساعات پخش</h2>

            <div className="flex items-center gap-4 rounded-lg bg-[#F6F8FB] p-4">
              <SocietyLogo logoDataUrl={netForm.logoDataUrl} size="lg" />
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#0E223D]">بارگذاری لوگوی اصلی انجمن علمی</p>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#0E223D] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1B3B66]">
                  <Upload className="h-3.5 w-3.5" />
                  انتخاب فایل لوگو
                  <input type="file" accept="image/*" onChange={handleLogoFileChange} className="hidden" />
                </label>
              </div>
            </div>

            <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
              <span>عنوان صفحه خارج از ساعات پخش</span>
              <input
                value={netForm.offAirHeadline ?? ''}
                onChange={(e) => setNetForm((p) => ({ ...p, offAirHeadline: e.target.value }))}
                className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 text-xs"
              />
            </label>

            <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
              <span>پیام آغاز پخش روزانه</span>
              <input
                value={netForm.offAirSubtitle ?? ''}
                onChange={(e) => setNetForm((p) => ({ ...p, offAirSubtitle: e.target.value }))}
                className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 text-xs"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                <span>سیاست خطای پخش</span>
                <select
                  value={netForm.fallbackPolicy ?? 'play_fallback'}
                  onChange={(e) =>
                    setNetForm((p) => ({
                      ...p,
                      fallbackPolicy: e.target.value as 'play_fallback' | 'show_error',
                    }))
                  }
                  className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs"
                >
                  <option value="play_fallback">پخش برنامه جایگزین</option>
                  <option value="show_error">اعلام خطای پخش</option>
                </select>
              </label>

              <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                <span>برنامه جایگزین</span>
                <select
                  value={netForm.fallbackVideoId ?? ''}
                  onChange={(e) => setNetForm((p) => ({ ...p, fallbackVideoId: e.target.value }))}
                  className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs"
                >
                  <option value="">انتخاب کنید…</option>
                  {approvedVideos.map((v) => (
                    <option key={v.id} value={v.id}>{v.title}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="border-t border-[#EEF2F7] pt-4 space-y-3">
              <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                <span>حالت موتور پخش</span>
                <select
                  value={netForm.streamMode ?? 'embed_sync'}
                  onChange={(e) =>
                    setNetForm((p) => ({
                      ...p,
                      streamMode: e.target.value as 'embed_sync' | 'external_hls',
                    }))
                  }
                  className="w-full rounded-lg border border-[#CBD6E4] px-2.5 py-2 text-xs"
                >
                  <option value="embed_sync">حالت ۱: همگام‌سازی جدول مرکزی با YouTube / Aparat</option>
                  <option value="external_hls">حالت ۲: استریم مرکزی HLS / LL-HLS (نیازمند سرور خارجی)</option>
                </select>
              </label>

              {netForm.streamMode === 'external_hls' && (
                <label className="block space-y-1 text-xs font-medium text-[#3A4D65]">
                  <span>آدرس مانیفست HLS (.m3u8)</span>
                  <input
                    dir="ltr"
                    value={netForm.hlsUrl ?? ''}
                    onChange={(e) => setNetForm((p) => ({ ...p, hlsUrl: e.target.value }))}
                    placeholder="https://stream.example.org/live/stream.m3u8"
                    className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 text-xs font-mono"
                  />
                </label>
              )}

              <label className="flex items-start gap-2 rounded-lg border border-[#DDE4EE] bg-[#F8FAFC] p-3 text-xs text-[#0E223D]">
                <input
                  type="checkbox"
                  checked={Boolean(netForm.strictDedicatedPlayer ?? true)}
                  onChange={(e) =>
                    setNetForm((p) => ({ ...p, strictDedicatedPlayer: e.target.checked }))
                  }
                  className="mt-0.5"
                />
                <span className="leading-6">
                  <strong>حالت انحصاری پلیر اختصاصی شبکه (فعال):</strong> در پخش زنده فقط منابع مستقیم
                  (<span className="font-mono">MP4 / WebM / HLS</span>) روی آنتن می‌روند تا امکان Seek،
                  Pause و شروع مجدد به‌صورت واقعی صفر باشد. ویدئوهای آپارات و یوتیوب در آرشیو حفظ می‌شوند.
                </span>
              </label>
            </div>

            <button
              type="submit"
              className="rounded-lg bg-[#0E223D] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1B3B66]"
            >
              ذخیره تنظیمات شبکه
            </button>
          </form>

          <div className="space-y-4">
            <div className="rounded-xl border border-[#DDE4EE] bg-white p-6 space-y-4">
              <h2 className="text-sm font-bold text-[#0E223D]">کنترل اضطراری پخش</h2>
              <p className="text-xs leading-6 text-[#52647A]">
                در صورت نیاز فوری، می‌توانید پخش زنده را موقتاً متوقف کرده و مجدداً راه‌اندازی کنید.
              </p>
              <button
                type="button"
                onClick={handleToggleEmergency}
                className={`rounded-lg px-5 py-2.5 text-sm font-semibold text-white ${
                  overview.network.emergencyStop
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-red-700 hover:bg-red-800'
                }`}
              >
                {overview.network.emergencyStop ? 'راه‌اندازی مجدد پخش شبکه' : 'توقف اضطراری پخش'}
              </button>
            </div>

            <div className="rounded-xl border border-[#DDE4EE] bg-[#F8FAFC] p-6 space-y-2.5 text-xs leading-7 text-[#3A4D65]">
              <h3 className="font-bold text-[#0E223D]">گزارش داخلی محدودیت‌های پلیرها و معماری پیشنهادی</h3>
              <p>
                • <strong>Aparat v2 (محدودیت داخلی):</strong> هیچ پارامتر رسمی برای حذف نوار زمان/Seek/Play و هیچ API خارجی (<span className="font-mono">postMessage</span>) برای کنترل صدا یا دریافت رویداد پایان ویدئو ارائه نمی‌دهد. به‌دلیل محدودیت مرورگر روی iframe دامنه دیگر، تغییر آن با CSS سایت نیز ممکن نیست. تمام ۹ پارامتر رسمی کاهش شلوغی فعال هستند و خطاها فقط در داشبورد مدیریت ثبت می‌شوند.
              </p>
              <p>
                • <strong>YouTube IFrame API:</strong> از <span className="font-mono">controls=0</span>، <span className="font-mono">disablekb=1</span> و کنترل اختصاصی کامل صدا/قطع صدا پشتیبانی می‌کند.
              </p>
              <p>
                • <strong>معماری آماده برای کنترل ۱۰۰٪ اختصاصی شبکه:</strong> پلیر اختصاصی با پشتیبانی داخلی <span className="font-mono">hls.js</span> برای استریم مرکزی <strong>HLS / LL-HLS (.m3u8)</strong> و فایل‌های دارای مجوز بازپخش مستقیم (<strong>MP4 / WebM</strong>) آماده است. برای حذف کامل نوار Seek/Pause آپارات در آینده، توصیه می‌شود نسخه‌های دارای مجوز برنامه‌ها روی سرور مجازی دارای FFmpeg / MediaMTX / CDN میزبانی و با همین حالت ۲ پخش شوند.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ------------------ TAB: USERS ------------------ */}
      {tab === 'users' && user.role === 'super_admin' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <form
            onSubmit={handleCreateUser}
            className="rounded-xl border border-[#DDE4EE] bg-white p-5 space-y-3"
          >
            <h2 className="text-sm font-bold text-[#0E223D]">ایجاد مدیر جدید</h2>
            <input
              required
              dir="ltr"
              placeholder="username"
              value={newUserForm.username}
              onChange={(e) => setNewUserForm((p) => ({ ...p, username: e.target.value }))}
              className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 text-xs font-mono"
            />
            <input
              required
              placeholder="نام نمایشی"
              value={newUserForm.displayName}
              onChange={(e) => setNewUserForm((p) => ({ ...p, displayName: e.target.value }))}
              className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 text-xs"
            />
            <input
              required
              type="password"
              dir="ltr"
              placeholder="رمز عبور (حداقل ۸ نویسه)"
              value={newUserForm.password}
              onChange={(e) => setNewUserForm((p) => ({ ...p, password: e.target.value }))}
              className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 text-xs"
            />
            <select
              value={newUserForm.role}
              onChange={(e) => setNewUserForm((p) => ({ ...p, role: e.target.value as AdminRole }))}
              className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2 text-xs"
            >
              <option value="editor">دبیر محتوا (مدیریت ویدئوها)</option>
              <option value="scheduler">برنامه‌ریز پخش (مدیریت جدول)</option>
              <option value="super_admin">مدیر ارشد (دسترسی کامل)</option>
            </select>
            <button
              type="submit"
              className="w-full rounded-lg bg-[#0E223D] py-2 text-xs font-semibold text-white"
            >
              افزودن مدیر
            </button>
          </form>

          <div className="lg:col-span-2 divide-y divide-[#EEF2F7] rounded-xl border border-[#DDE4EE] bg-white">
            {adminUsers.map((u) => (
              <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
                <div>
                  <p className="font-bold text-[#0E223D]">{u.displayName}</p>
                  <p className="font-mono text-[#52647A]">
                    {u.username} · {ROLE_LABELS[u.role]}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await updateAdminUser(u.id, { active: !u.active });
                      await refreshAll();
                    }}
                    className={`rounded px-2.5 py-1 font-medium ${
                      u.active ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {u.active ? 'فعال' : 'لغو دسترسی'}
                  </button>
                  {u.id !== user.id && (
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteAdminUser(u.id);
                        await refreshAll();
                      }}
                      className="rounded p-1.5 text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
