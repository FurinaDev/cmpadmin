import React, { useEffect, useRef, useState } from 'react';
import { GLOBAL_ROLE_LABELS, type GlobalRole } from '../../domain/types.ts';

/* ============================================================================
 * ÇMP CORE v2.6.0 — UNIFIED DESIGN SYSTEM & SHARED UI COMPONENT LIBRARY
 * ============================================================================ */

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-[#E8E8E8] dark:border-slate-800">
      <div className="min-w-0">
        {eyebrow && (
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.15em] text-[#004AC6] dark:text-blue-400">
            {eyebrow}
          </p>
        )}
        <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-[#1A1C1C] dark:text-white mt-1 leading-tight">
          {title}
        </h1>
        {subtitle && (
          <p className="text-xs sm:text-sm text-[#434655] dark:text-slate-400 mt-1 leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
    </div>
  );
}

export function SectionHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white leading-snug">{title}</h2>
        {subtitle && <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function SurfaceCard({
  children,
  className = '',
  padded = true,
}: {
  children: React.ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 ${
        padded ? 'p-4 sm:p-5' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}

export function PrimaryButton({
  children,
  className = '',
  type = 'button',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      {...props}
      className={`h-9 px-4 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] active:bg-[#003185] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 shadow-xs cmp-interactive cursor-pointer ${className}`}
    >
      {children}
    </button>
  );
}

export function SecondaryButton({
  children,
  className = '',
  type = 'button',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      {...props}
      className={`h-9 px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 disabled:opacity-50 text-[#1A1C1C] dark:text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cmp-interactive cursor-pointer ${className}`}
    >
      {children}
    </button>
  );
}

export function IconButton({
  icon,
  label,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: string; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className={`h-9 w-9 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center justify-center shrink-0 cmp-interactive cursor-pointer ${className}`}
    >
      <span className="material-symbols-outlined text-[19px]">{icon}</span>
    </button>
  );
}

export function DropdownButton({
  label,
  icon,
  children,
  align = 'right',
}: {
  label: string;
  icon?: string;
  children: React.ReactNode;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative inline-block">
      <SecondaryButton onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {icon && <span className="material-symbols-outlined text-[16px]">{icon}</span>}
        <span>{label}</span>
        <span className="material-symbols-outlined text-[16px]">expand_more</span>
      </SecondaryButton>
      {open && (
        <div
          onClick={() => setOpen(false)}
          className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} mt-2 min-w-[200px] rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-700 shadow-xl z-40 p-1.5 cmp-dropdown`}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export function FormField({
  label,
  hint,
  error,
  children,
  className = '',
}: {
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`block space-y-1.5 ${className}`}>
      <span className="block text-xs font-semibold text-[#1A1C1C] dark:text-slate-200">{label}</span>
      {children}
      {hint && !error && <span className="block text-[11px] text-[#434655] dark:text-slate-400">{hint}</span>}
      {error && <span className="block text-[11px] text-rose-600 dark:text-rose-400">{error}</span>}
    </label>
  );
}

export function SelectField({
  className = '',
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={`h-9 px-3 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-xs text-[#1A1C1C] dark:text-slate-100 focus:outline-none focus:border-[#004AC6] ${className}`}
    >
      {children}
    </select>
  );
}

export function FilterBar({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`flex flex-wrap items-center justify-between gap-2.5 ${className}`}>
      {children}
    </div>
  );
}

export function DataTable({
  headers,
  children,
  emptyText = 'Görüntülenecek kayıt bulunmuyor.',
  isEmpty = false,
}: {
  headers: string[];
  children: React.ReactNode;
  emptyText?: string;
  isEmpty?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="border-b border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-slate-900/60 text-[11px] font-mono uppercase tracking-wider text-[#434655] dark:text-slate-400">
            {headers.map((h) => (
              <th key={h} className="py-3 px-4 font-semibold whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#E8E8E8] dark:divide-slate-800 text-xs">
          {isEmpty ? (
            <tr>
              <td colSpan={headers.length} className="py-10 px-4 text-center text-[#434655] dark:text-slate-400">
                {emptyText}
              </td>
            </tr>
          ) : (
            children
          )}
        </tbody>
      </table>
    </div>
  );
}

export function StatusBadge({
  tone = 'neutral',
  label,
}: {
  tone?: 'neutral' | 'blue' | 'emerald' | 'amber' | 'rose';
  label: string;
}) {
  const styles: Record<string, string> = {
    neutral: 'bg-[#F3F3F3] dark:bg-slate-800 text-[#434655] dark:text-slate-300 border-[#E8E8E8] dark:border-slate-700',
    blue: 'bg-blue-50 dark:bg-blue-950/50 text-[#004AC6] dark:text-blue-300 border-blue-200 dark:border-blue-800',
    emerald: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
    amber: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
    rose: 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
  };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-semibold whitespace-nowrap ${styles[tone]}`}
    >
      {label}
    </span>
  );
}

/**
 * Kurumsal Rol Rozeti:
 * - Genel Sanat Yönetmeni: özel kırmızımtrak/bordo parlak rozet (subtle crimson glow)
 * - Genel Sekreter: koyu lacivert kurumsal rozet
 * - Birim Koordinatörü: kurumsal mavi
 * - Birim Sorumlusu: teal
 * - Ensemble Consensus: indigo
 * - Danışma Kurulu: amber
 * - Standart Üye / Dış Sanatçı: nötr slate
 */
export function RoleBadge({
  globalRole,
  roleLabel,
  size = 'sm',
  isCoordinator = false,
  isResponsible = false,
}: {
  globalRole?: GlobalRole | string;
  roleLabel?: string;
  size?: 'xs' | 'sm';
  isCoordinator?: boolean;
  isResponsible?: boolean;
}) {
  const effectiveLabel =
    roleLabel ||
    (globalRole && globalRole in GLOBAL_ROLE_LABELS
      ? GLOBAL_ROLE_LABELS[globalRole as GlobalRole]
      : isCoordinator
        ? 'Birim Koordinatörü'
        : isResponsible
          ? 'Birim Sorumlusu'
          : 'Üye');

  const isGAD = globalRole === 'general_artistic_director';
  const isSG = globalRole === 'secretary_general';
  const isEnsemble = globalRole === 'ensemble_only';
  const isAdvisory = globalRole === 'advisory_board';

  const pad = size === 'xs' ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-0.5 text-[11px]';

  if (isGAD) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full font-semibold whitespace-nowrap border border-rose-400/70 bg-gradient-to-r from-[#B91C1C] via-[#DC2626] to-[#991B1B] text-white shadow-[0_0_12px_rgba(220,38,38,0.42)] cmp-badge-hover ${pad}`}
      >
        <span className="material-symbols-outlined text-[12px]">workspace_premium</span>
        <span>{effectiveLabel}</span>
      </span>
    );
  }
  if (isSG) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full font-semibold whitespace-nowrap border border-slate-700 bg-[#0C1527] text-blue-100 shadow-xs cmp-badge-hover ${pad}`}
      >
        <span className="material-symbols-outlined text-[12px] text-blue-300">gavel</span>
        <span>{effectiveLabel}</span>
      </span>
    );
  }
  if (isCoordinator) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full font-semibold whitespace-nowrap border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-[#004AC6] dark:text-blue-300 cmp-badge-hover ${pad}`}
      >
        <span>{effectiveLabel}</span>
      </span>
    );
  }
  if (isResponsible) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full font-semibold whitespace-nowrap border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 cmp-badge-hover ${pad}`}
      >
        <span>{effectiveLabel}</span>
      </span>
    );
  }
  if (isEnsemble) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full font-semibold whitespace-nowrap border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 cmp-badge-hover ${pad}`}
      >
        <span className="material-symbols-outlined text-[12px]">music_note</span>
        <span>{effectiveLabel}</span>
      </span>
    );
  }
  if (isAdvisory) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full font-semibold whitespace-nowrap border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 cmp-badge-hover ${pad}`}
      >
        <span>{effectiveLabel}</span>
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center rounded-full font-medium whitespace-nowrap border border-[#E8E8E8] dark:border-slate-700 bg-[#F3F3F3] dark:bg-slate-800 text-[#434655] dark:text-slate-300 ${pad}`}
    >
      {effectiveLabel}
    </span>
  );
}

/**
 * Kurumsal Takdir & Başarı Rozeti (Özel SVG tasarım — emoji yerine kurumsal amblem)
 */
export function RecognitionBadgeEmblem({
  name,
  category,
  iconName = 'crest',
  colorHex = '#004AC6',
  tierStyle = 'classic',
  size = 44,
}: {
  name: string;
  category?: string;
  iconName?: string;
  colorHex?: string;
  tierStyle?: string;
  size?: number;
}) {
  const safeColor = /^#[0-9a-fA-F]{6}$/.test(colorHex || '') ? colorHex : '#004AC6';
  const isCrimson = tierStyle === 'crimson';
  const isGold = tierStyle === 'gold';
  const fillPrimary = isCrimson ? '#DC2626' : isGold ? '#B45309' : safeColor;
  const ringStroke = isCrimson ? '#FCA5A5' : isGold ? '#FDE68A' : '#BFDBFE';

  const glyphPath = (() => {
    switch (iconName) {
      case 'laurel':
      case 'star':
        return 'M24 12l3.4 7.2 7.8 1-5.8 5.4 1.5 7.7L24 29.6l-6.9 3.7 1.5-7.7-5.8-5.4 7.8-1L24 12z';
      case 'note':
      case 'clef':
        return 'M29 13v13.5a4.5 4.5 0 1 1-2-3.7V17l-8 2v9.5a4.5 4.5 0 1 1-2-3.7V16.5L29 13z';
      case 'quill':
        return 'M33 13c-6 1-12 6-15 13l-3 7 2 .8 2.5-5.5c3.5.5 7.5-1 10.5-4.5 2.5-3 3.5-7 3-10.8z';
      case 'compass':
        return 'M24 12a12 12 0 1 0 0 24 12 12 0 0 0 0-24zm4.8 7.2l-2.6 7-7 2.6 2.6-7 7-2.6z';
      case 'heart':
        return 'M24 34s-10-6.2-10-13a6 6 0 0 1 10-4.4A6 6 0 0 1 34 21c0 6.8-10 13-10 13z';
      default:
        // Institutional shield crest
        return 'M24 12l10 4v8.2c0 5.6-4.2 10.5-10 12.3-5.8-1.8-10-6.7-10-12.3V16l10-4zm-1.2 16.2l6.2-6.4-1.6-1.5-4.6 4.7-2.2-2.2-1.6 1.5 3.8 3.9z';
    }
  })();

  return (
    <div
      className="inline-flex items-center justify-center shrink-0 cmp-badge-hover"
      title={`${name}${category ? ` · ${category}` : ''}`}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 48 48" width={size} height={size} role="img" aria-label={name}>
        <defs>
          <linearGradient id={`cmp-bg-${name.replace(/[^a-z0-9]/gi, '').slice(0, 8)}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={fillPrimary} stopOpacity="1" />
            <stop offset="100%" stopColor="#0C1527" stopOpacity="0.95" />
          </linearGradient>
        </defs>
        <path
          d="M24 3l17 6.5v13.2c0 10.5-7.1 19.3-17 22.3C14.1 42 7 33.2 7 22.7V9.5L24 3z"
          fill={`url(#cmp-bg-${name.replace(/[^a-z0-9]/gi, '').slice(0, 8)})`}
          stroke={ringStroke}
          strokeWidth="1.75"
        />
        <path d={glyphPath} fill="#FFFFFF" fillOpacity="0.96" />
      </svg>
    </div>
  );
}

export function EmptyState({
  icon = 'inbox',
  title,
  description,
  action,
}: {
  icon?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-[#E8E8E8] dark:border-slate-800 bg-white/70 dark:bg-[#161B22]/60 p-8 sm:p-10 text-center space-y-2.5">
      <span className="material-symbols-outlined text-[32px] text-[#434655]/60 dark:text-slate-500">{icon}</span>
      <p className="text-sm font-bold text-[#1A1C1C] dark:text-white">{title}</p>
      {description && (
        <p className="text-xs text-[#434655] dark:text-slate-400 max-w-md mx-auto leading-relaxed">{description}</p>
      )}
      {action && <div className="pt-2 flex justify-center">{action}</div>}
    </div>
  );
}

export function LoadingState({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3 animate-pulse">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-16 rounded-2xl bg-[#E8E8E8]/80 dark:bg-slate-800/60" />
      ))}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300"
    >
      <div className="flex items-center gap-2">
        <span className="material-symbols-outlined text-[18px]">error</span>
        <span>{message}</span>
      </div>
      {onRetry && (
        <SecondaryButton onClick={onRetry} className="h-8">
          Yeniden Dene
        </SecondaryButton>
      )}
    </div>
  );
}

export function InlineEditor({
  value,
  onSave,
  placeholder,
}: {
  value: string;
  onSave: (next: string) => Promise<void> | void;
  placeholder?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);

  useEffect(() => setDraft(value), [value]);

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="text-left hover:underline decoration-dotted text-inherit cursor-pointer"
        title="Düzenlemek için tıklayın"
      >
        {value || placeholder || 'Düzenle...'}
      </button>
    );
  }

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!draft.trim()) return;
        setSaving(true);
        try {
          await onSave(draft.trim());
          setEditing(false);
        } finally {
          setSaving(false);
        }
      }}
      className="flex items-center gap-1.5"
    >
      <input
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        autoFocus
        className="px-2 py-1 text-xs rounded-lg border border-[#004AC6] bg-white dark:bg-slate-900 text-[#1A1C1C] dark:text-white"
      />
      <PrimaryButton type="submit" disabled={saving} className="h-7 px-2.5">
        Kaydet
      </PrimaryButton>
      <SecondaryButton onClick={() => setEditing(false)} className="h-7 px-2">
        İptal
      </SecondaryButton>
    </form>
  );
}

export function NotificationItem({
  title,
  message,
  timestamp,
  isRead,
  onClick,
}: {
  title: string;
  message: string;
  timestamp: string;
  isRead: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full text-left p-3.5 text-xs hover:bg-[#F9F9F9] dark:hover:bg-slate-800/60 transition-colors cursor-pointer ${
        isRead ? 'opacity-65' : 'bg-blue-50/35 dark:bg-blue-950/20'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold text-[#1A1C1C] dark:text-white leading-snug">{title}</p>
        {!isRead && <span className="w-2 h-2 rounded-full bg-[#004AC6] shrink-0 mt-1" aria-label="Okunmadı" />}
      </div>
      <p className="text-[#434655] dark:text-slate-300 mt-0.5 leading-relaxed">{message}</p>
      <p className="font-mono text-[10px] text-[#434655]/75 dark:text-slate-400 mt-1 tabular-nums">{timestamp}</p>
    </button>
  );
}

export function UserAvatar({
  fullName,
  size = 'md',
  tone = 'blue',
}: {
  fullName: string;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'blue' | 'crimson' | 'navy';
}) {
  const initials = (fullName || 'ÜY')
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  const dims = size === 'sm' ? 'h-7 w-7 text-[11px]' : size === 'lg' ? 'h-12 w-12 text-sm' : 'h-9 w-9 text-xs';
  const colors =
    tone === 'crimson'
      ? 'bg-rose-600/15 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 ring-1 ring-rose-500/30'
      : tone === 'navy'
        ? 'bg-[#0C1527] text-blue-100'
        : 'bg-[#004AC6]/12 text-[#004AC6] dark:bg-blue-500/20 dark:text-blue-300';
  return (
    <div className={`${dims} ${colors} rounded-xl font-bold flex items-center justify-center shrink-0 select-none`}>
      {initials}
    </div>
  );
}

export function ProfileCard({
  fullName,
  title,
  globalRole,
  onClick,
  trailing,
}: {
  fullName: string;
  title?: string;
  globalRole: GlobalRole | string;
  onClick?: () => void;
  trailing?: React.ReactNode;
}) {
  const avatarTone =
    globalRole === 'general_artistic_director'
      ? 'crimson'
      : globalRole === 'secretary_general'
        ? 'navy'
        : 'blue';
  return (
    <div className="flex items-center justify-between gap-2.5 min-w-0">
      <button
        type="button"
        onClick={onClick}
        className="flex items-center gap-2.5 min-w-0 text-left group cursor-pointer"
        title={`${fullName} · Profilim`}
      >
        <UserAvatar fullName={fullName} size="md" tone={avatarTone} />
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#1A1C1C] dark:text-white truncate group-hover:text-[#004AC6] dark:group-hover:text-blue-400">
            {fullName}
          </p>
          <div className="mt-0.5 flex items-center gap-1 min-w-0">
            <RoleBadge globalRole={globalRole} size="xs" />
          </div>
          {title && <p className="text-[10.5px] text-[#434655] dark:text-slate-400 truncate mt-0.5">{title}</p>}
        </div>
      </button>
      {trailing}
    </div>
  );
}

export function ConfirmationDialog({
  open,
  title,
  description,
  confirmLabel = 'Onayla',
  cancelLabel = 'Vazgeç',
  destructive = false,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-700 p-5 shadow-2xl space-y-4 cmp-modal-enter"
      >
        <div>
          <h3 className="text-base font-bold text-[#1A1C1C] dark:text-white">{title}</h3>
          <p className="text-xs text-[#434655] dark:text-slate-300 mt-1.5 leading-relaxed">{description}</p>
          {children}
        </div>
        <div className="flex items-center justify-end gap-2">
          <SecondaryButton onClick={onCancel}>{cancelLabel}</SecondaryButton>
          <button
            type="button"
            onClick={onConfirm}
            className={`h-9 px-4 rounded-xl text-xs font-semibold text-white cursor-pointer ${
              destructive ? 'bg-rose-600 hover:bg-rose-700' : 'bg-[#004AC6] hover:bg-[#003DA5]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
