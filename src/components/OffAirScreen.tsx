import { Clock, CalendarClock } from 'lucide-react';
import type { BroadcastState } from '../../shared/types.ts';
import { toPersianDigits } from '../../shared/broadcast.ts';
import { SocietyLogo } from './SocietyLogo.tsx';
import { TopographicBg } from './TopographicBg.tsx';

interface OffAirScreenProps {
  state: BroadcastState;
  secondsUntilOpen: number;
  tehranTimeStr: string;
  onOpenSchedule: () => void;
  onOpenAdmin: () => void;
}

export function OffAirScreen({
  state,
  secondsUntilOpen,
  tehranTimeStr,
  onOpenSchedule,
  onOpenAdmin,
}: OffAirScreenProps) {
  const safeSec = Math.max(0, Math.floor(secondsUntilOpen));
  const h = Math.floor(safeSec / 3600);
  const m = Math.floor((safeSec % 3600) / 60);
  const s = safeSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#0E223D] px-6 py-16 text-white">
      {/* Subtle geological strata & topographic contour layers */}
      <TopographicBg variant="navy" className="absolute inset-0 h-full w-full opacity-90" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#081526] to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-l from-[#C9972C] via-[#1D6FA5] to-[#C9972C]"
      />

      <div className="relative z-10 flex w-full max-w-2xl flex-col items-center text-center">
        <SocietyLogo logoDataUrl={state.network.logoDataUrl} size="xl" variant="navy" />

        <p className="mt-6 text-xs font-medium tracking-wide text-[#F2D58B]">
          پخش شبانه‌روزی ۲۴ ساعته در ۷ روز هفته (به وقت تهران)
        </p>

        <h1 className="mt-3 text-2xl sm:text-3xl font-bold leading-relaxed text-white text-balance">
          {state.network.officialName}
        </h1>

        <p className="mt-1.5 font-mono text-xs text-slate-300/90" dir="ltr">
          {state.network.englishName}
        </p>

        <div className="my-8 h-px w-full max-w-md bg-white/15" />

        <div className="space-y-2.5">
          <p className="text-lg sm:text-xl font-semibold text-white">
            {state.network.offAirHeadline}
          </p>
          <p className="text-sm sm:text-base text-slate-200">
            {state.network.offAirSubtitle}
          </p>
        </div>

        {/* Countdown Timer */}
        <div className="mt-9 w-full max-w-md rounded-xl border border-white/15 bg-[#081526]/70 px-6 py-6 backdrop-blur-sm">
          <div className="flex items-center justify-center gap-2 text-xs text-[#F2D58B]">
            <Clock className="h-4 w-4" />
            <span>شمارش معکوس تا آغاز پخش روزانه</span>
          </div>
          <div
            className="mt-3 flex items-center justify-center gap-3 font-mono text-4xl sm:text-5xl font-semibold tracking-wider text-white tabular-nums"
            dir="ltr"
          >
            <div className="flex flex-col items-center">
              <span>{toPersianDigits(pad(h))}</span>
              <span className="mt-1 font-sans text-[11px] font-normal text-slate-400">ساعت</span>
            </div>
            <span className="pb-5 text-[#C9972C]">:</span>
            <div className="flex flex-col items-center">
              <span>{toPersianDigits(pad(m))}</span>
              <span className="mt-1 font-sans text-[11px] font-normal text-slate-400">دقیقه</span>
            </div>
            <span className="pb-5 text-[#C9972C]">:</span>
            <div className="flex flex-col items-center">
              <span>{toPersianDigits(pad(s))}</span>
              <span className="mt-1 font-sans text-[11px] font-normal text-slate-400">ثانیه</span>
            </div>
          </div>
          <p className="mt-4 text-xs text-slate-400 tabular-nums">
            ساعت رسمی تهران: {toPersianDigits(tehranTimeStr)} · {state.tehranDateStr}
          </p>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onOpenSchedule}
            className="inline-flex items-center gap-2 rounded-lg bg-[#C9972C] px-5 py-2.5 text-sm font-semibold text-[#081526] transition-colors hover:bg-[#dfb046]"
          >
            <CalendarClock className="h-4 w-4" />
            مشاهده جدول پخش شبکه
          </button>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="rounded-lg border border-white/25 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/10"
          >
            ورود مدیران
          </button>
        </div>
      </div>
    </div>
  );
}
