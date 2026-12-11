import React from 'react';
import cmpLogoWhite from '../assets/branding/cmp-logo-white.png';
import cmpLogoNavy from '../assets/branding/cmp-logo-navy.png';
import cmpMarkWhite from '../assets/branding/cmp-mark-white.png';

interface CmpBrandLogoProps {
  variant?: 'full' | 'compact' | 'icon';
  tone?: 'on-dark' | 'on-light' | 'navy' | 'terracotta';
  className?: string;
}

/**
 * Official Çağdaş Müzik Platformu brand lockup & geometric architectural stave mark.
 * Uses transparent PNG assets derived directly from the official ÇMP brand lockup.
 */
export function CmpBrandLogo({
  variant = 'compact',
  tone = 'on-light',
  className = '',
}: CmpBrandLogoProps) {
  const tileBg = tone === 'terracotta' ? '#C84B24' : '#1C2F66';

  if (variant === 'icon') {
    return (
      <div
        className={`inline-flex items-center justify-center rounded-xl shrink-0 border border-white/10 p-1.5 ${className}`}
        style={{ backgroundColor: tileBg }}
        aria-label="Çağdaş Müzik Platformu"
      >
        <img
          src={cmpMarkWhite}
          alt="Çağdaş Müzik Platformu"
          className="w-full h-full object-contain select-none"
          draggable={false}
          decoding="async"
        />
      </div>
    );
  }

  if (variant === 'full') {
    if (tone === 'on-dark') {
      return (
        <img
          src={cmpLogoWhite}
          alt="Çağdaş Müzik Platformu"
          className={`w-auto object-contain select-none ${className}`}
          draggable={false}
          decoding="async"
        />
      );
    }

    if (tone === 'navy' || tone === 'terracotta') {
      return (
        <img
          src={cmpLogoNavy}
          alt="Çağdaş Müzik Platformu"
          className={`w-auto object-contain select-none ${className}`}
          draggable={false}
          decoding="async"
        />
      );
    }

    return (
      <span className={`inline-flex items-center select-none ${className}`}>
        <img
          src={cmpLogoNavy}
          alt="Çağdaş Müzik Platformu"
          className="h-full w-auto object-contain dark:hidden"
          draggable={false}
          decoding="async"
        />
        <img
          src={cmpLogoWhite}
          alt="Çağdaş Müzik Platformu"
          className="h-full w-auto object-contain hidden dark:block"
          draggable={false}
          decoding="async"
        />
      </span>
    );
  }

  // variant === 'compact'
  return (
    <div className={`inline-flex items-center gap-2.5 min-w-0 select-none ${className}`}>
      <div
        className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0 border border-white/10 p-1.5"
        style={{ backgroundColor: tileBg }}
      >
        <img
          src={cmpMarkWhite}
          alt=""
          aria-hidden="true"
          className="w-full h-full object-contain"
          draggable={false}
          decoding="async"
        />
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
            tone === 'on-dark' ? 'text-blue-200/80' : 'text-[#4A4E5A] dark:text-slate-400'
          }`}
        >
          Çağdaş Müzik Platformu
        </p>
      </div>
    </div>
  );
}
