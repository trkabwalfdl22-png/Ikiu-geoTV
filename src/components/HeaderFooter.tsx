import { useEffect, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { SocietyLogo } from './SocietyLogo.tsx';
import { toPersianDigits } from '../../shared/broadcast.ts';

export type PageRoute =
  | 'home'
  | 'live'
  | 'schedule'
  | 'archive'
  | 'categories'
  | 'about-network'
  | 'about-society'
  | 'contact'
  | 'off-air'
  | 'admin-login'
  | 'admin';

interface HeaderProps {
  currentPage: PageRoute;
  logoDataUrl?: string;
  tehranTimeStr: string;
  isOffAir: boolean;
  onNavigate: (page: PageRoute) => void;
}

const NAV_ITEMS: Array<{ id: PageRoute; label: string }> = [
  { id: 'home', label: 'پخش زنده' },
  { id: 'schedule', label: 'جدول پخش' },
  { id: 'archive', label: 'آرشیو برنامه‌ها' },
  { id: 'categories', label: 'دسته‌بندی‌ها' },
  { id: 'about-network', label: 'درباره شبکه' },
  { id: 'contact', label: 'ارتباط با ما' },
];

export function NetworkHeader({
  currentPage,
  logoDataUrl,
  tehranTimeStr,
  isOffAir,
  onNavigate,
}: HeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [currentPage]);

  return (
    <header className="sticky top-0 z-40 border-b border-[#DDE4EE] bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:gap-6 lg:px-8">
        {/* Brand */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="flex min-w-0 items-center gap-2.5 sm:gap-3 text-right focus-visible:outline-2 focus-visible:outline-[#1D6FA5]"
        >
          <SocietyLogo logoDataUrl={logoDataUrl} size="sm" />
          <div className="min-w-0">
            <span className="block text-xs font-bold leading-5 text-[#0E223D] sm:text-sm lg:text-[15px]">
              تلویزیون اینترنتی انجمن علمی زمین‌شناسی دانشگاه بین‌المللی امام خمینی (ره)
            </span>
            <span className="flex items-center gap-2 text-[11px] font-medium text-[#52647A]">
              <span dir="ltr" className="font-mono font-semibold text-[#1D6FA5]">
                IKIU GeoTV
              </span>
              <span className="hidden sm:inline text-[#C9972C]" aria-hidden="true">
                |
              </span>
              <span className="hidden sm:inline truncate">رسانه تخصصی علوم زمین</span>
            </span>
          </div>
        </button>

        {/* Desktop Direct Navigation */}
        <nav
          aria-label="منوی اصلی"
          className="hidden md:flex items-center gap-4 lg:gap-5 text-sm font-medium text-[#3A4D65] shrink-0"
        >
          {NAV_ITEMS.map((item) => {
            const active =
              currentPage === item.id || (item.id === 'home' && currentPage === 'live');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative whitespace-nowrap shrink-0 py-1.5 transition-colors hover:text-[#0E223D] ${
                  active ? 'text-[#0E223D] font-semibold' : ''
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute inset-x-0 -bottom-[13px] h-0.5 bg-[#C9972C]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Actions */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden 2xl:flex items-center gap-2 text-xs text-[#52647A] font-mono tabular-nums">
            <span>{isOffAir ? 'خارج از ساعت پخش' : 'تهران'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-[#0E223D]">{toPersianDigits(tehranTimeStr)}</span>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('admin-login')}
            className="hidden sm:inline-flex whitespace-nowrap shrink-0 items-center rounded-lg bg-[#0E223D] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1B3B66]"
          >
            پنل مدیریت
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#DDE4EE] text-[#0E223D] md:hidden"
            aria-label="باز کردن منو"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="border-t border-[#DDE4EE] bg-white px-4 py-3 md:hidden">
          <div className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const active = currentPage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`rounded-lg px-3 py-2.5 text-right text-sm font-medium ${
                    active ? 'bg-[#E4F0F8] text-[#0E223D] font-semibold' : 'text-[#3A4D65]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => onNavigate('about-society')}
              className="rounded-lg px-3 py-2.5 text-right text-sm font-medium text-[#3A4D65]"
            >
              درباره انجمن علمی زمین‌شناسی
            </button>
            <button
              type="button"
              onClick={() => onNavigate('admin-login')}
              className="mt-2 rounded-lg bg-[#0E223D] px-3 py-2.5 text-center text-sm font-semibold text-white"
            >
              ورود مدیر / پنل مدیریت
            </button>
          </div>
        </div>
      )}
    </header>
  );
}

interface FooterProps {
  logoDataUrl?: string;
  onNavigate: (page: PageRoute) => void;
}

export function NetworkFooter({ logoDataUrl, onNavigate }: FooterProps) {
  return (
    <footer className="mt-16 border-t border-[#DDE4EE] bg-[#0E223D] text-slate-200">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <SocietyLogo logoDataUrl={logoDataUrl} size="md" variant="navy" />
              <div>
                <p className="text-sm font-bold leading-6 text-white">
                  تلویزیون اینترنتی انجمن علمی زمین‌شناسی دانشگاه بین‌المللی امام خمینی (ره)
                </p>
                <p className="text-xs text-[#F2D58B]">
                  <span dir="ltr" className="font-mono">IKIU GeoTV</span> · پخش ۲۴ ساعته در ۷ روز هفته
                </p>
              </div>
            </div>
            <p className="text-xs leading-7 text-slate-300">
              رسانه تخصصی ترویج دانش زمین‌شناسی، آموزش دانشگاهی، اکتشاف و مستندهای علمی ایران و جهان.
            </p>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-white">دسترسی سریع</h3>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-300">
              <button type="button" onClick={() => onNavigate('home')} className="text-right hover:text-[#F2D58B]">
                صفحه اصلی شبکه
              </button>
              <button type="button" onClick={() => onNavigate('live')} className="text-right hover:text-[#F2D58B]">
                صفحه پخش زنده
              </button>
              <button type="button" onClick={() => onNavigate('schedule')} className="text-right hover:text-[#F2D58B]">
                جدول پخش
              </button>
              <button type="button" onClick={() => onNavigate('archive')} className="text-right hover:text-[#F2D58B]">
                آرشیو برنامه‌ها
              </button>
              <button type="button" onClick={() => onNavigate('about-network')} className="text-right hover:text-[#F2D58B]">
                درباره شبکه
              </button>
              <button type="button" onClick={() => onNavigate('about-society')} className="text-right hover:text-[#F2D58B]">
                درباره انجمن علمی
              </button>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-white">ارتباط و مدیریت</h3>
            <div className="mt-3 space-y-2 text-xs text-slate-300">
              <p>قزوین، دانشگاه بین‌المللی امام خمینی (ره)، دانشکده علوم پایه</p>
              <div className="flex flex-wrap gap-4 pt-2">
                <button type="button" onClick={() => onNavigate('contact')} className="text-[#F2D58B] hover:underline">
                  فرم ارتباط با ما
                </button>
                <button type="button" onClick={() => onNavigate('off-air')} className="text-slate-300 hover:underline">
                  پیش‌نمایش صفحه خارج از ساعت پخش
                </button>
                <button type="button" onClick={() => onNavigate('admin-login')} className="text-slate-300 hover:underline">
                  ورود مدیر
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-center justify-between gap-2 border-t border-white/10 pt-6 text-xs text-slate-400 sm:flex-row">
          <p>© تمامی حقوق برای انجمن علمی زمین‌شناسی دانشگاه بین‌المللی امام خمینی (ره) محفوظ است.</p>
          <p className="font-mono" dir="ltr">Asia/Tehran · 24/7 Live</p>
        </div>
      </div>
    </footer>
  );
}
