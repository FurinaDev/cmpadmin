import React, { useEffect, useState } from 'react';
import { ArrowRight, Compass, Keyboard, X } from 'lucide-react';
import type { DashboardPersona, GlobalRole } from '../domain/types.ts';
import { getRoleOnboardingGuide } from '../domain/roleGuides.ts';

interface RoleOnboardingBannerProps {
  userId: number;
  persona: DashboardPersona;
  globalRole: GlobalRole;
  onNavigatePath: (path: string) => void;
}

export function RoleOnboardingBanner({
  userId,
  persona,
  globalRole,
  onNavigatePath,
}: RoleOnboardingBannerProps) {
  const storageKey = `cmp_onboarding_dismissed_v340_${userId}`;
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        if (params.get('autostart') === '1') return true;
        return window.localStorage.getItem(storageKey) === '1';
      }
    } catch {
      // ignore storage errors
    }
    return false;
  });

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        setDismissed(true);
        return;
      }
      setDismissed(window.localStorage.getItem(storageKey) === '1');
    } catch {
      // ignore
    }
  }, [storageKey]);

  const guide = getRoleOnboardingGuide(persona, globalRole);

  function handleDismiss() {
    setDismissed(true);
    try {
      window.localStorage.setItem(storageKey, '1');
    } catch {
      // ignore
    }
  }

  function handleReopen() {
    setDismissed(false);
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
  }

  if (dismissed) {
    return (
      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleReopen}
          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
        >
          <Compass className="w-3.5 h-3.5" />
          <span>Rol Hızlı Rehberini Göster ({guide.roleLabel})</span>
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label="Hızlı Başlangıç Rehberi"
      className="rounded-2xl border border-[#004AC6]/20 dark:border-blue-800/50 bg-gradient-to-br from-[#F4F8FF] via-white to-[#F9FAFB] dark:from-[#121A2A] dark:via-[#111827] dark:to-[#111827] p-4 shadow-xs"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#004AC6]/10 dark:bg-blue-500/20 text-[#004AC6] dark:text-blue-300">
              <Compass className="w-3 h-3" />
              {guide.roleLabel}
            </span>
            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
              <Keyboard className="w-3 h-3" />
              {guide.shortcuts[0].keys}: {guide.shortcuts[0].label}
            </span>
          </div>
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white mt-1.5">
            {guide.welcomeTitle}
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
            {guide.summary}
          </p>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Hızlı başlangıç rehberini gizle"
          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 mt-3.5">
        {guide.steps.map((step, idx) => (
          <button
            key={step.title}
            type="button"
            onClick={() => onNavigatePath(step.path)}
            className="text-left p-3 rounded-xl bg-white dark:bg-[#161E2E] border border-slate-200/80 dark:border-slate-800 hover:border-[#004AC6]/50 transition-all group cursor-pointer flex flex-col justify-between gap-2 min-h-[84px]"
          >
            <div>
              <p className="text-[11px] font-semibold text-slate-900 dark:text-white group-hover:text-[#004AC6] dark:group-hover:text-blue-400">
                {idx + 1}. {step.title}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                {step.description}
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#004AC6] dark:text-blue-400">
              <span>{step.cta}</span>
              <ArrowRight className="w-3 h-3" />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
