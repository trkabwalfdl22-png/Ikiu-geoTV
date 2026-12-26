import { useEffect, useState } from 'react';
import { resolveAssetUrl } from '../lib/assets.ts';

export const DEFAULT_SOCIETY_LOGO =
  '/assets/aistudio/file_00000000328081f4a41ba5a0888c08e9_72f02371.webp';

interface SocietyLogoProps {
  logoDataUrl?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'light' | 'navy';
}

const SIZE_CLASSES: Record<NonNullable<SocietyLogoProps['size']>, string> = {
  sm: 'h-10 w-10 sm:h-11 sm:w-11',
  md: 'h-12 w-12',
  lg: 'h-16 w-16',
  xl: 'h-28 w-28',
};

/**
 * Renders the official logo of the IKIU Geological Society (with admin override support).
 */
export function SocietyLogo({
  logoDataUrl,
  size = 'md',
  variant = 'light',
}: SocietyLogoProps) {
  const effectiveSrc = resolveAssetUrl(logoDataUrl || DEFAULT_SOCIETY_LOGO);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [effectiveSrc]);

  if (!failed) {
    return (
      <div
        className={`${SIZE_CLASSES[size]} shrink-0 overflow-hidden rounded-lg border ${
          variant === 'navy'
            ? 'border-white/25 bg-white'
            : 'border-[#DDE4EE] bg-white'
        } p-0.5 shadow-xs`}
      >
        <img
          src={effectiveSrc}
          alt="لوگوی رسمی انجمن علمی زمین‌شناسی دانشگاه بین‌المللی امام خمینی (ره)"
          className="h-full w-full object-contain"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      </div>
    );
  }

  return (
    <div
      className={`${SIZE_CLASSES[size]} shrink-0 flex items-center justify-center rounded-lg border ${
        variant === 'navy'
          ? 'border-[#C9972C]/50 bg-[#163256] text-[#F2D58B]'
          : 'border-[#CBD6E4] bg-[#0E223D] text-[#E6BE60]'
      }`}
      title="لوگوی رسمی انجمن علمی زمین‌شناسی دانشگاه بین‌المللی امام خمینی (ره)"
    >
      <span className="text-[10px] font-bold">IKIU</span>
    </div>
  );
}
