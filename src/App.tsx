import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Calendar, ArrowLeft, Tv, Radio } from 'lucide-react';
import type { AdminUserPublic, BroadcastState } from '../shared/types.ts';
import {
  formatDurationPersian,
  getTehranParts,
  toPersianDigits,
} from '../shared/broadcast.ts';
import { fetchBroadcastNow } from './lib/api.ts';
import { resolveAssetUrl } from './lib/assets.ts';
import { buildStaticBroadcastState } from './lib/staticFallback.ts';
import { BroadcastPlayer, type RealPlayerStatus } from './components/BroadcastPlayer.tsx';
import { OffAirScreen } from './components/OffAirScreen.tsx';
import { NetworkFooter, NetworkHeader, type PageRoute } from './components/HeaderFooter.tsx';
import {
  AboutNetworkPage,
  AboutSocietyPage,
  ArchivePage,
  CategoriesPage,
  ContactPage,
  SchedulePage,
} from './components/PublicPages.tsx';
import { AdminLoginPage } from './components/AdminLoginPage.tsx';
import { AdminPanel } from './components/AdminPanel.tsx';
import { TopographicBg } from './components/TopographicBg.tsx';

const VALID_HASH_ROUTES: readonly PageRoute[] = [
  'home',
  'live',
  'schedule',
  'archive',
  'categories',
  'about-network',
  'about-society',
  'contact',
  'off-air',
  'admin-login',
];

function readPageFromHash(): PageRoute {
  if (typeof window === 'undefined') return 'home';
  const raw = window.location.hash.replace(/^#\/?/, '').trim() as PageRoute;
  return VALID_HASH_ROUTES.includes(raw) ? raw : 'home';
}

export default function App() {
  const [page, setPage] = useState<PageRoute>(() => readPageFromHash());
  const [archiveCategory, setArchiveCategory] = useState<string | undefined>(undefined);
  const [adminUser, setAdminUser] = useState<AdminUserPublic | null>(null);

  const [broadcast, setBroadcast] = useState<BroadcastState | null>(null);
  const [backendConnected, setBackendConnected] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [connectionOk, setConnectionOk] = useState(true);
  const [realPlayerStatus, setRealPlayerStatus] = useState<RealPlayerStatus>('no_media');
  const [tickNowMs, setTickNowMs] = useState<number>(Date.now());

  const broadcastRef = useRef<BroadcastState | null>(null);
  broadcastRef.current = broadcast;

  const serverOffsetRef = useRef<number>(0);
  const retryDelayRef = useRef<number>(5000);
  const lastSlotIdRef = useRef<string | null>(null);

  const loadBroadcast = useCallback(async () => {
    try {
      const data = await fetchBroadcastNow();
      serverOffsetRef.current = data.serverNowMs - Date.now();
      setBroadcast(data);
      setBackendConnected(true);
      setLoadError(null);
      setConnectionOk(true);
      retryDelayRef.current = 5000;
      lastSlotIdRef.current = data.currentSlot?.slot.id ?? null;
    } catch (err) {
      setConnectionOk(false);
      setLoadError(
        err instanceof Error ? err.message : 'در ارتباط با سرور مرکزی پخش اختلال رخ داده است.',
      );
      if (!broadcastRef.current) {
        serverOffsetRef.current = 0;
        setBroadcast(buildStaticBroadcastState(Date.now()));
        setBackendConnected(false);
      }
      retryDelayRef.current = Math.min(60_000, retryDelayRef.current * 1.8);
    }
  }, []);

  // Sync browser hash navigation (enables refresh & back/forward on GitHub Pages)
  useEffect(() => {
    const onHashChange = () => {
      const next = readPageFromHash();
      setPage(next);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Initial fetch + gentle 30s background sync when Backend is active
  useEffect(() => {
    void loadBroadcast();
    if (!backendConnected) return;
    let timer: ReturnType<typeof setTimeout>;
    const scheduleNext = () => {
      timer = setTimeout(async () => {
        await loadBroadcast();
        scheduleNext();
      }, connectionOk ? 30_000 : retryDelayRef.current);
    };
    scheduleNext();
    return () => clearTimeout(timer);
  }, [loadBroadcast, connectionOk, backendConnected]);

  // Smooth 1-second local tick derived from authoritative server offset
  useEffect(() => {
    const id = setInterval(() => {
      setTickNowMs(Date.now() + serverOffsetRef.current);
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // Derived real-time Tehran clock & elapsed/remaining seconds between server polls
  const liveTehran = getTehranParts(tickNowMs);
  const deltaSinceFetchSec = broadcast
    ? Math.max(0, Math.floor((tickNowMs - broadcast.serverNowMs) / 1000))
    : 0;

  const currentSlotDuration = broadcast?.currentSlot?.slot.durationSeconds
    ?? broadcast?.currentVideo?.durationSeconds
    ?? 0;

  const liveElapsedSeconds = broadcast
    ? broadcast.currentVideo
      ? Math.min(Math.max(1, currentSlotDuration), broadcast.elapsedSeconds + deltaSinceFetchSec)
      : 0
    : 0;
  const liveRemainingSeconds = broadcast
    ? broadcast.currentVideo
      ? Math.max(0, broadcast.remainingSeconds - deltaSinceFetchSec)
      : 0
    : 0;
  const liveProgressPercent = broadcast?.currentVideo
    ? Math.min(100, (liveElapsedSeconds / Math.max(1, currentSlotDuration)) * 100)
    : 0;

  const liveSecondsUntilOpen = broadcast
    ? Math.max(0, broadcast.secondsUntilOpen - deltaSinceFetchSec)
    : 0;

  // Auto-refresh from server (or recompute static schedule) when program transitions
  useEffect(() => {
    if (!broadcast) return;
    if (!backendConnected) {
      if (!broadcast.isOffAir && broadcast.currentSlot && liveRemainingSeconds <= 0) {
        setBroadcast(buildStaticBroadcastState(Date.now()));
      }
      return;
    }
    if (!broadcast.isOffAir && broadcast.currentSlot && liveRemainingSeconds <= 0) {
      void loadBroadcast();
    } else if (broadcast.isOffAir && liveSecondsUntilOpen <= 0) {
      void loadBroadcast();
    }
  }, [broadcast, backendConnected, liveRemainingSeconds, liveSecondsUntilOpen, loadBroadcast]);

  const navigate = (nextPage: PageRoute) => {
    const resolved = nextPage === 'admin' && !adminUser ? 'admin-login' : nextPage;
    setPage(resolved);
    if (typeof window !== 'undefined' && resolved !== 'admin') {
      const targetHash = resolved === 'home' ? '#/' : `#/${resolved}`;
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Loading state
  if (!broadcast) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F6F8FB] px-6 text-center">
        <div className="space-y-3">
          <p className="text-base font-bold text-[#0E223D]">IKIU GeoTV</p>
          <p className="text-sm text-[#52647A]">
            در حال اتصال به شبکه…
          </p>
          {loadError && (
            <button
              type="button"
              onClick={() => void loadBroadcast()}
              className="mt-2 rounded-lg bg-[#0E223D] px-4 py-2 text-xs font-semibold text-white"
            >
              تلاش مجدد
            </button>
          )}
        </div>
      </div>
    );
  }

  // Dedicated Off-Air View (automatic during 01:00–07:00 Asia/Tehran on home/live, or manual preview route)
  const shouldShowOffAir =
    page === 'off-air' || (broadcast.isOffAir && (page === 'home' || page === 'live'));

  if (shouldShowOffAir) {
    return (
      <OffAirScreen
        state={broadcast}
        secondsUntilOpen={liveSecondsUntilOpen || broadcast.secondsUntilOpen}
        tehranTimeStr={liveTehran.timeStr}
        onOpenSchedule={() => navigate('schedule')}
        onOpenAdmin={() => navigate('admin-login')}
      />
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F8FB] text-[#0E223D]">
      <NetworkHeader
        currentPage={page}
        logoDataUrl={broadcast.network.logoDataUrl}
        tehranTimeStr={liveTehran.timeStr}
        isOffAir={broadcast.isOffAir}
        onNavigate={navigate}
      />

      <main className="flex-1">
        {!backendConnected && (
          <div className="border-b border-amber-200 bg-amber-50/95 text-[#0E223D]">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs sm:px-6 lg:px-8">
              <span>
                <strong>حالت پیش‌نمایش ایستا (GitHub Pages):</strong> رابط کاربری و پخش دمو فعال است؛ جدول مشترک سرور، پنل مدیریت، ذخیره منابع و ترجمه خودکار نیازمند اتصال سرور Backend هستند.
              </span>
              <button
                type="button"
                onClick={() => void loadBroadcast()}
                className="shrink-0 rounded-md border border-[#0E223D]/20 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0E223D] hover:bg-[#E4F0F8]"
              >
                تلاش مجدد اتصال Backend
              </button>
            </div>
          </div>
        )}

        {/* ------------------ HOME & LIVE TELEVISION PAGE ------------------ */}
        {(page === 'home' || page === 'live') && (
          <div className="bg-topo-pattern">
            {/* Broadcast Info Ticker Strip */}
            <div className="border-b border-[#1B3B66] bg-[#0E223D] text-white">
              <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs sm:px-6 lg:px-8">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-[#F2D58B]">
                    {(realPlayerStatus === 'playing' || realPlayerStatus === 'iframe_loaded') && connectionOk ? (
                      <>
                        <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                        <span>پخش زنده</span>
                      </>
                    ) : (
                      <span>برنامه جاری</span>
                    )}
                  </span>
                  <span className="truncate font-medium text-white">
                    {broadcast.currentVideo?.title ?? 'برنامه در حال آماده‌سازی'}
                  </span>
                  {broadcast.currentSlot && (
                    <span className="hidden md:inline shrink-0 font-mono text-slate-300 tabular-nums">
                      ({toPersianDigits(broadcast.currentSlot.startLabel)} –{' '}
                      {toPersianDigits(broadcast.currentSlot.endLabel)})
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-4 shrink-0 text-slate-200">
                  {broadcast.nextVideo && (
                    <span className="hidden lg:inline max-w-xs truncate">
                      <span className="text-slate-400">برنامه بعدی: </span>
                      {broadcast.nextVideo.title}
                    </span>
                  )}
                  <span className="font-mono font-semibold text-[#F2D58B] tabular-nums">
                    {toPersianDigits(liveTehran.timeStr)}
                  </span>
                </div>
              </div>
            </div>

            {/* Main Live Broadcast Stage */}
            <section className="relative mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
              <TopographicBg className="absolute inset-0 h-full w-full opacity-35" />

              <div className="relative z-10 grid grid-cols-1 gap-8 lg:grid-cols-12">
                {/* Primary Live Player (8 cols) */}
                <div className="lg:col-span-8 space-y-5">
                  <BroadcastPlayer
                    state={{ ...broadcast, tehranTimeStr: liveTehran.timeStr }}
                    liveElapsedSeconds={liveElapsedSeconds}
                    liveRemainingSeconds={liveRemainingSeconds}
                    liveProgressPercent={liveProgressPercent}
                    connectionOk={connectionOk}
                    backendConnected={backendConnected}
                    onRequestRefresh={() => void loadBroadcast()}
                    onRealStatusChange={setRealPlayerStatus}
                  />

                  {/* Current Program Info Card */}
                  {broadcast.currentVideo && (
                    <div className="rounded-xl border border-[#DDE4EE] bg-white p-6 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#52647A]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#1D6FA5]">
                            {broadcast.currentVideo.category}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-700 font-medium">روی آنتن</span>
                        </div>
                        {broadcast.currentSlot && (
                          <span className="font-mono text-[#0E223D] tabular-nums">
                            {toPersianDigits(broadcast.currentSlot.startLabel)} –{' '}
                            {toPersianDigits(broadcast.currentSlot.endLabel)}
                          </span>
                        )}
                      </div>

                      <h1 className="text-xl sm:text-2xl font-bold leading-snug text-[#0E223D]">
                        {broadcast.currentVideo.title}
                      </h1>
                      <p className="text-sm leading-7 text-[#3A4D65]">
                        {broadcast.currentVideo.description}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EEF2F7] pt-3 text-xs text-[#52647A]">
                        <span>تولیدکننده: {broadcast.currentVideo.creatorName}</span>
                        <span className="font-mono tabular-nums">
                          مدت: {toPersianDigits(formatDurationPersian(broadcast.currentVideo.durationSeconds))}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Right Sidebar: Next Program + Today's Highlights (4 cols) */}
                <div className="lg:col-span-4 space-y-6">
                  {/* Independent Next Program Card */}
                  <div className="overflow-hidden rounded-xl border border-[#DDE4EE] bg-white">
                    <div className="flex items-center justify-between border-b border-[#EEF2F7] bg-[#F8FAFC] px-4 py-3">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#0E223D]">
                        <Tv className="h-4 w-4 text-[#C9972C]" />
                        <span>برنامه بعدی</span>
                      </div>
                      {broadcast.nextSlot && (
                        <span className="font-mono text-xs font-semibold text-[#1D6FA5] tabular-nums">
                          ساعت {toPersianDigits(broadcast.nextSlot.startLabel)}
                        </span>
                      )}
                    </div>

                    {broadcast.nextVideo ? (
                      <div className="p-4 space-y-3">
                        <div className="aspect-video w-full overflow-hidden rounded-lg bg-[#E4F0F8]">
                          <img
                            src={resolveAssetUrl(broadcast.nextVideo.thumbnail)}
                            alt={broadcast.nextVideo.title}
                            className="h-full w-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        </div>
                        <div className="space-y-1">
                          <p className="text-xs font-medium text-[#1D6FA5]">
                            {broadcast.nextVideo.category}
                          </p>
                          <h2 className="text-sm sm:text-base font-bold leading-snug text-[#0E223D]">
                            {broadcast.nextVideo.title}
                          </h2>
                          <p className="line-clamp-2 text-xs leading-6 text-[#52647A]">
                            {broadcast.nextVideo.description}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="p-6 text-center text-xs text-[#52647A]">
                        آخرین برنامه امروز در حال پخش است و بلافاصله جدول روز جدید آغاز می‌شود.
                      </div>
                    )}
                  </div>

                  {/* Quick Network Identity Card */}
                  <div className="rounded-xl border border-[#DDE4EE] bg-[#0E223D] p-5 text-white space-y-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#F2D58B]">
                      <Radio className="h-4 w-4" />
                      <span>هویت رسمی شبکه</span>
                    </div>
                    <p className="text-sm font-bold leading-6">
                      {broadcast.network.officialName}
                    </p>
                    <p className="text-xs leading-6 text-slate-300">
                      پخش زنده ۲۴ ساعته در ۷ روز هفته به وقت تهران با زمان‌بندی مشترک برای تمام مخاطبان.
                    </p>
                    <div className="flex items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => navigate('schedule')}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#F2D58B] hover:underline"
                      >
                        مشاهده جدول کامل
                        <ArrowLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('archive')}
                        className="text-xs text-slate-300 hover:text-white"
                      >
                        آرشیو علمی
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Today's Broadcast Schedule Strip */}
            <section className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-8">
              <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-[#DDE4EE] pb-4">
                <div>
                  <div className="flex items-center gap-2 text-xs font-medium text-[#1D6FA5]">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>{broadcast.tehranDateStr}</span>
                  </div>
                  <h2 className="mt-1 text-xl font-bold text-[#0E223D]">جدول پخش امروز</h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('schedule')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D6FA5] hover:text-[#0E223D]"
                >
                  مشاهده جدول هفتگی
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {broadcast.todaySchedule.slice(0, 12).map((item) => {
                  const isLive = item.status === 'live';
                  const isPast = item.status === 'past';
                  return (
                    <div
                      key={item.slot.id}
                      className={`flex items-start gap-3 rounded-xl border p-4 transition-colors ${
                        isLive
                          ? 'border-[#C9972C] bg-[#FBF4E2]/70'
                          : isPast
                            ? 'border-[#E6ECF3] bg-[#F8FAFC] opacity-65'
                            : 'border-[#DDE4EE] bg-white'
                      }`}
                    >
                      <div className="shrink-0 pt-0.5 text-center">
                        <span className="block font-mono text-xs font-bold text-[#0E223D] tabular-nums">
                          {toPersianDigits(item.startLabel)}
                        </span>
                        <span className="block font-mono text-[11px] text-[#64748B] tabular-nums">
                          {toPersianDigits(item.endLabel)}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate font-medium text-[#1D6FA5]">
                            {item.video.category}
                          </span>
                          {isLive ? (
                            <span className="shrink-0 font-bold text-red-700">در حال پخش</span>
                          ) : isPast ? (
                            <span className="shrink-0 text-[#64748B]">پخش‌شده</span>
                          ) : (
                            <span className="shrink-0 inline-flex items-center gap-1 text-[#52647A]">
                              <Clock className="h-3 w-3" />
                              آینده
                            </span>
                          )}
                        </div>
                        <h3 className="line-clamp-2 text-xs sm:text-sm font-bold leading-6 text-[#0E223D]">
                          {item.video.title}
                        </h3>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {page === 'schedule' && (
          <SchedulePage broadcast={broadcast} backendConnected={backendConnected} />
        )}
        {page === 'archive' && (
          <ArchivePage initialCategory={archiveCategory} backendConnected={backendConnected} />
        )}
        {page === 'categories' && (
          <CategoriesPage
            onSelectCategory={(cat) => {
              setArchiveCategory(cat);
              navigate('archive');
            }}
          />
        )}
        {page === 'about-network' && <AboutNetworkPage />}
        {page === 'about-society' && <AboutSocietyPage />}
        {page === 'contact' && <ContactPage backendConnected={backendConnected} />}

        {page === 'admin-login' && (
          <AdminLoginPage
            backendConnected={backendConnected}
            onSuccess={(u) => {
              setAdminUser(u);
              setPage('admin');
            }}
            onBack={() => navigate('home')}
          />
        )}

        {page === 'admin' && adminUser && (
          <AdminPanel
            user={adminUser}
            onLogout={() => {
              setAdminUser(null);
              navigate('home');
            }}
            onPublicRefresh={() => void loadBroadcast()}
          />
        )}
      </main>

      <NetworkFooter logoDataUrl={broadcast.network.logoDataUrl} onNavigate={navigate} />
    </div>
  );
}
