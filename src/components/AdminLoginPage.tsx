import { useEffect, useState } from 'react';
import { Lock, ShieldCheck, ArrowRight } from 'lucide-react';
import type { AdminUserPublic } from '../../shared/types.ts';
import { fetchAuthStatus, loginAdmin, setAdminToken, setupInitialAdmin } from '../lib/api.ts';
import { TopographicBg } from './TopographicBg.tsx';
import { BACKEND_REQUIRED_FEATURES } from '../lib/staticFallback.ts';

interface AdminLoginPageProps {
  backendConnected?: boolean;
  onSuccess: (user: AdminUserPublic) => void;
  onBack: () => void;
}

export function AdminLoginPage({
  backendConnected = true,
  onSuccess,
  onBack,
}: AdminLoginPageProps) {
  const [needsSetup, setNeedsSetup] = useState(false);
  const [checking, setChecking] = useState(backendConnected);
  const [username, setUsername] = useState('admin');
  const [displayName, setDisplayName] = useState('مدیر ارشد شبکه');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!backendConnected) {
      setChecking(false);
      return;
    }
    let active = true;
    fetchAuthStatus()
      .then((res) => {
        if (!active) return;
        setNeedsSetup(res.needsSetup);
      })
      .catch(() => {
        if (active) setNeedsSetup(false);
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [backendConnected]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (needsSetup) {
      if (password.length < 8) {
        setError('رمز عبور مدیر ارشد باید حداقل ۸ نویسه باشد.');
        return;
      }
      if (password !== confirmPassword) {
        setError('رمز عبور و تکرار آن یکسان نیستند.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = needsSetup
        ? await setupInitialAdmin({ username, displayName, password })
        : await loginAdmin({ username, password });
      setAdminToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ورود ناموفق بود.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-[calc(100vh-80px)] items-center justify-center px-4 py-12">
      <TopographicBg className="absolute inset-0 h-full w-full opacity-50" />

      <div className="relative z-10 w-full max-w-md rounded-xl border border-[#DDE4EE] bg-white p-8 shadow-sm">
        <button
          type="button"
          onClick={onBack}
          className="mb-6 inline-flex items-center gap-1.5 text-xs font-medium text-[#52647A] hover:text-[#0E223D]"
        >
          <ArrowRight className="h-3.5 w-3.5" />
          بازگشت به صفحه اصلی شبکه
        </button>

        <div className="mb-6 space-y-2">
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-[#0E223D] text-[#E6BE60]">
            {needsSetup ? <ShieldCheck className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
          </div>
          <h1 className="text-xl font-bold text-[#0E223D]">
            {needsSetup ? 'راه‌اندازی اولیه حساب مدیر ارشد' : 'ورود به پنل مدیریت IKIU GeoTV'}
          </h1>
          <p className="text-xs leading-6 text-[#52647A]">
            {needsSetup
              ? 'هیچ حساب مدیری هنوز ثبت نشده است. لطفاً نام کاربری و رمز عبور امن خود را تعیین کنید تا این فرم پس از راه‌اندازی قفل شود.'
              : 'دسترسی به این بخش فقط برای مدیران مجاز شبکه امکان‌پذیر است. اطلاعات ورود به‌صورت هش‌شده روی سرور بررسی می‌شوند.'}
          </p>
        </div>

        {!backendConnected ? (
          <div className="space-y-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-6 text-amber-950">
            <p className="font-bold">پنل مدیریت و ورود کاربران به سرور Backend متصل نیاز دارد.</p>
            <p>
              این نسخه رابط کاربری به‌صورت ایستا (Static / GitHub Pages) اجرا شده و به سرور Backend متصل نیست. قابلیت‌های زیر صرفاً با راه‌اندازی سرور Node.js و تنظیم{' '}
              <code dir="ltr" className="font-mono font-semibold">VITE_API_BASE_URL</code> فعال می‌شوند:
            </p>
            <ul className="list-disc list-inside space-y-1">
              {BACKEND_REQUIRED_FEATURES.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ) : checking ? (
          <div className="py-8 text-center text-sm text-[#52647A]">در حال بررسی وضعیت…</div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {error}
              </div>
            )}

            <label className="block space-y-1.5 text-xs font-medium text-[#3A4D65]">
              <span>نام کاربری (انگلیسی)</span>
              <input
                required
                dir="ltr"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2.5 text-sm text-[#0E223D] focus:border-[#1D6FA5] focus:outline-none"
              />
            </label>

            {needsSetup && (
              <label className="block space-y-1.5 text-xs font-medium text-[#3A4D65]">
                <span>نام نمایشی</span>
                <input
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2.5 text-sm text-[#0E223D] focus:border-[#1D6FA5] focus:outline-none"
                />
              </label>
            )}

            <label className="block space-y-1.5 text-xs font-medium text-[#3A4D65]">
              <span>رمز عبور</span>
              <input
                required
                type="password"
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={needsSetup ? 'new-password' : 'current-password'}
                className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2.5 text-sm text-[#0E223D] focus:border-[#1D6FA5] focus:outline-none"
              />
            </label>

            {needsSetup && (
              <label className="block space-y-1.5 text-xs font-medium text-[#3A4D65]">
                <span>تکرار رمز عبور</span>
                <input
                  required
                  type="password"
                  dir="ltr"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  className="w-full rounded-lg border border-[#CBD6E4] px-3 py-2.5 text-sm text-[#0E223D] focus:border-[#1D6FA5] focus:outline-none"
                />
              </label>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-[#0E223D] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1B3B66] disabled:opacity-60"
            >
              {submitting
                ? 'در حال بررسی…'
                : needsSetup
                  ? 'ایجاد مدیر ارشد و ورود'
                  : 'ورود به پنل'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
