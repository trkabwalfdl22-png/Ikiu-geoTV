interface TopographicBgProps {
  className?: string;
  variant?: 'light' | 'navy';
}

export function TopographicBg({ className = '', variant = 'light' }: TopographicBgProps) {
  const stroke = variant === 'navy' ? 'rgba(201, 151, 44, 0.22)' : 'rgba(14, 34, 61, 0.08)';
  const strokeSecondary =
    variant === 'navy' ? 'rgba(125, 179, 224, 0.14)' : 'rgba(29, 111, 165, 0.08)';

  return (
    <svg
      aria-hidden="true"
      className={`pointer-events-none select-none ${className}`}
      viewBox="0 0 1440 720"
      fill="none"
      preserveAspectRatio="xMidYMid slice"
    >
      <path
        d="M-60 540 C160 470, 320 610, 560 510 C800 410, 960 560, 1180 460 C1310 400, 1410 420, 1500 390"
        stroke={stroke}
        strokeWidth="1.2"
      />
      <path
        d="M-60 590 C180 510, 350 660, 590 555 C830 450, 990 610, 1220 500 C1350 440, 1420 465, 1500 440"
        stroke={strokeSecondary}
        strokeWidth="1"
      />
      <path
        d="M-60 485 C140 425, 310 550, 540 455 C770 360, 950 500, 1160 410 C1300 350, 1410 370, 1500 340"
        stroke={strokeSecondary}
        strokeWidth="1"
      />
      <path
        d="M-60 420 C170 355, 350 480, 590 385 C830 290, 1010 430, 1230 340 C1350 290, 1420 310, 1500 285"
        stroke={stroke}
        strokeWidth="0.9"
        strokeDasharray="6 6"
      />
      <path
        d="M-60 190 C190 120, 360 250, 620 160 C880 70, 1050 210, 1290 125 C1390 90, 1440 100, 1500 85"
        stroke={strokeSecondary}
        strokeWidth="1"
      />
      <path
        d="M-60 240 C210 175, 380 300, 640 205 C900 110, 1070 255, 1310 165 C1400 130, 1445 140, 1500 125"
        stroke={stroke}
        strokeWidth="0.9"
      />
      {/* Subtle stratigraphic closed contours */}
      <ellipse
        cx="260"
        cy="310"
        rx="160"
        ry="58"
        transform="rotate(-10 260 310)"
        stroke={strokeSecondary}
        strokeWidth="1"
      />
      <ellipse
        cx="260"
        cy="310"
        rx="105"
        ry="36"
        transform="rotate(-10 260 310)"
        stroke={stroke}
        strokeWidth="0.9"
      />
      <ellipse
        cx="1190"
        cy="260"
        rx="185"
        ry="62"
        transform="rotate(8 1190 260)"
        stroke={strokeSecondary}
        strokeWidth="1"
      />
      <ellipse
        cx="1190"
        cy="260"
        rx="115"
        ry="38"
        transform="rotate(8 1190 260)"
        stroke={stroke}
        strokeWidth="0.9"
      />
    </svg>
  );
}
