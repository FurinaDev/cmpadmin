import React from 'react';

interface CmpBrandLogoProps {
  variant?: 'full' | 'compact' | 'icon';
  tone?: 'on-dark' | 'on-light' | 'navy' | 'terracotta';
  className?: string;
}

/**
 * Official Çağdaş Müzik Platformu brand lockup & geometric architectural mark.
 * Faithfully matches the official transparent white lockup:
 * - Stacked geometric lowercase wordmark ("çağdaş / müzik / platformu")
 * - Interlocking right-side architectural rectangles tucked into the negative space
 *   beside "müzik" and above the right half of "platformu".
 */
export function CmpBrandLogo({
  variant = 'compact',
  tone = 'on-light',
  className = '',
}: CmpBrandLogoProps) {
  const isDarkSurface = tone === 'on-dark';
  const fillAndStroke = isDarkSurface
    ? '#FFFFFF'
    : tone === 'terracotta'
      ? '#D94D1E'
      : '#1C2F66';

  const tileBg = tone === 'terracotta' ? '#D94D1E' : '#1C2F66';

  // Interlocking geometric rectangles mark (exact official ÇMP architectural geometry)
  const GeometricMark = ({ stroke = '#FFFFFF', size = 28 }: { stroke?: string; size?: number }) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      {/* Top-center wide rectangle */}
      <rect x="19" y="8" width="30" height="16" stroke={stroke} strokeWidth="2.1" />
      {/* Middle-left tucked rectangle */}
      <rect x="6" y="20" width="34" height="14" stroke={stroke} strokeWidth="2.1" />
      {/* Upper-right overlapping frame */}
      <rect x="33" y="14" width="25" height="28" stroke={stroke} strokeWidth="2.1" />
      {/* Bottom-right architectural extension */}
      <rect x="40" y="24" width="18" height="30" stroke={stroke} strokeWidth="2.1" />
      {/* Musical staff inner lines & vertical spine */}
      <line x1="40" y1="30" x2="58" y2="30" stroke={stroke} strokeWidth="1.8" />
      <line x1="40" y1="34" x2="58" y2="34" stroke={stroke} strokeWidth="1.8" />
      <line x1="49" y1="24" x2="49" y2="42" stroke={stroke} strokeWidth="1.8" />
    </svg>
  );

  if (variant === 'icon') {
    return (
      <div
        className={`inline-flex items-center justify-center rounded-xl shrink-0 shadow-xs border border-white/10 ${className}`}
        style={{ backgroundColor: tileBg }}
        aria-label="Çağdaş Müzik Platformu"
      >
        <GeometricMark stroke="#FFFFFF" size={26} />
      </div>
    );
  }

  if (variant === 'full') {
    const svgColorClass =
      tone === 'on-dark'
        ? 'text-white'
        : tone === 'terracotta'
          ? 'text-[#D94D1E]'
          : 'text-[#1C2F66] dark:text-white';

    return (
      <div
        className={`inline-flex items-center select-none ${svgColorClass} ${className}`}
        role="img"
        aria-label="Çağdaş Müzik Platformu"
      >
        <svg
          viewBox="0 0 426 186"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="h-full w-auto block overflow-visible"
          aria-hidden="true"
        >
          {/* Unified 3-line geometric lowercase wordmark aligned precisely with the interlocking rectangles */}
          <g
            fill={isDarkSurface ? '#FFFFFF' : 'currentColor'}
            style={{
              fontFamily: "'Poppins', 'DM Sans', system-ui, sans-serif",
              fontWeight: 700,
              letterSpacing: '-0.025em',
            }}
          >
            <text x="2" y="54" fontSize="52">
              çağdaş
            </text>
            <text x="1" y="110" fontSize="52">
              müzik
            </text>
            <text x="2" y="166" fontSize="50">
              platformu
            </text>
          </g>

          {/* Official interlocking geometric rectangles & architectural staff lines */}
          <g
            stroke={isDarkSurface ? '#FFFFFF' : fillAndStroke}
            className={tone === 'on-light' ? 'dark:stroke-white' : undefined}
            strokeWidth="3.6"
            strokeLinejoin="miter"
            strokeLinecap="square"
            fill="none"
          >
            {/* Top-center wide rectangle (cleanly right of "çağdaş") */}
            <rect x="222" y="16" width="118" height="54" />
            {/* Middle-left wide rectangle (tucked cleanly right of "müzik" and above right half of "platformu") */}
            <rect x="178" y="74" width="128" height="40" />
            {/* Upper-right overlapping frame (cleanly right of "platformu") */}
            <rect x="288" y="38" width="122" height="108" />
            {/* Bottom-right architectural extension aligned with "platformu" baseline */}
            <rect x="312" y="74" width="98" height="94" />
            {/* Internal horizontal musical staff bars & vertical intersection spine */}
            <line x1="312" y1="90" x2="410" y2="90" />
            <line x1="312" y1="102" x2="410" y2="102" />
            <line x1="312" y1="109" x2="410" y2="109" />
            <line x1="354" y1="74" x2="354" y2="146" />
          </g>
        </svg>
      </div>
    );
  }

  // variant === 'compact'
  return (
    <div className={`inline-flex items-center gap-2.5 min-w-0 select-none ${className}`}>
      <div
        className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0 shadow-xs border border-white/10"
        style={{ backgroundColor: tileBg }}
      >
        <GeometricMark stroke="#FFFFFF" size={24} />
      </div>
      <div className="min-w-0">
        <p
          className={`font-display font-bold text-sm leading-tight truncate ${
            tone === 'on-dark' ? 'text-white' : 'text-[#1C2F66] dark:text-white'
          }`}
        >
          ÇMP Core
        </p>
        <p
          className={`text-[11px] truncate ${
            tone === 'on-dark' ? 'text-blue-200/80' : 'text-[#434655] dark:text-slate-400'
          }`}
        >
          Çağdaş Müzik Platformu
        </p>
      </div>
    </div>
  );
}
