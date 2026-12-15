import React, { useEffect, useState, useCallback } from 'react';
import { apiRequest, formatIstanbulDate } from '../lib/api.ts';
import {
  GLOBAL_ROLE_LABELS,
  TASK_WORKFLOW_STAGE_LABELS,
  type DashboardPersona,
  type TaskWorkflowStage,
  type UnitRecord,
  type UserSummary,
} from '../domain/types.ts';
import { InstantQuickCommandBar } from './InstantQuickCommandBar.tsx';
import { CmpPulsePanel } from './CmpPulsePanel.tsx';

interface OverviewDashboardProps {
  user: UserSummary;
  dashboardPersona: DashboardPersona;
  units: (UnitRecord & { hasAccess?: boolean })[];
  users?: UserSummary[];
  onNavigatePath: (path: string) => void;
  onTasksChanged?: () => void;
}

interface OverviewPayload {
  todayIstanbul: string;
  persona: DashboardPersona;
  kpis: {
    activeUnits: number;
    accessibleUnits: number;
    openTasks: number;
    completedTasks: number;
    overdueTasks: number;
    myOpenTasks: number;
    pendingApprovals: number;
    openResolutions: number;
    activeUsers: number | null;
    visibleProductions: number;
  };
  todayTasks: {
    id: number;
    code: string;
    title: string;
    status: string;
    workflowStage?: TaskWorkflowStage;
    priority: string;
    unitId: number | null;
    unitName: string | null;
    dueDate: string | null;
    assigneeId: number | null;
    assigneeName: string | null;
  }[];
  myTasks: {
    id: number;
    code: string;
    title: string;
    status: string;
    workflowStage?: TaskWorkflowStage;
    priority: string;
    unitId: number | null;
    unitName: string | null;
    dueDate: string | null;
    assigneeId: number | null;
    assigneeName: string | null;
  }[];
  upcomingDates: {
    id: string;
    kind: string;
    title: string;
    date: string;
    subtitle: string;
    path: string;
  }[];
  pendingApprovals: {
    id: number;
    title: string;
    category: string;
    status: string;
    unitName: string | null;
    canDecide?: boolean;
    createdAt: string;
  }[];
  upcomingBoardMeetings?: {
    id: number;
    title: string;
    meetingType: string;
    scheduledAt: string;
    status: string;
  }[];
  recentResolutions?: {
    id: number;
    refCode: string;
    decisionDate: string;
    decisionText: string;
    status: string;
  }[];
}

export function OverviewDashboard({
  user,
  dashboardPersona,
  units,
  onNavigatePath,
  onTasksChanged,
}: OverviewDashboardProps) {
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [latestSgReport, setLatestSgReport] = useState<any | null>(null);
  const [sgDirectives, setSgDirectives] = useState<any[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const isFounder = dashboardPersona === 'general_artistic_director' || user.globalRole === 'general_artistic_director';
  const isSg = dashboardPersona === 'secretary_general' || user.globalRole === 'secretary_general';
  const isCoordinator = dashboardPersona === 'unit_coordinator';
  const isResponsible = dashboardPersona === 'unit_responsible';
  const isMember = dashboardPersona === 'unit_member';
  const isEbMember = dashboardPersona === 'executive_board_member';
  const isAdvisory = dashboardPersona === 'advisory_board' || user.globalRole === 'advisory_board';
  const isEnsemble = dashboardPersona === 'ensemble_member' || user.globalRole === 'ensemble_only';

  const loadData = useCallback(async () => {
    try {
      const overview = await apiRequest<OverviewPayload>('/dashboard/overview');
      setData(overview);
      if (isFounder || isSg) {
        const [repRes, dirRes] = await Promise.all([
          apiRequest<{ reports: any[] }>('/v41/sg/reports').catch(() => ({ reports: [] })),
          apiRequest<{ directives: any[] }>('/v4/sg-desk/directives').catch(() => ({ directives: [] })),
        ]);
        setLatestSgReport(repRes.reports?.[0] || null);
        setSgDirectives((dirRes.directives || []).filter((d) => d.status === 'new' || d.status === 'in_review').slice(0, 5));
      }
    } catch {
      // keep safe state
    } finally {
      setLoading(false);
    }
  }, [isFounder, isSg]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleQuickCompleteTask(taskId: number) {
    try {
      await apiRequest(`/tasks/${taskId}`, {
        method: 'PATCH',
        body: { status: 'completed' },
      });
      setStatusMessage('Görev tamamlandı olarak işaretlendi.');
      await loadData();
      onTasksChanged?.();
    } catch (err: any) {
      setStatusMessage(err?.message || 'Görev güncellenemedi.');
    }
  }

  const firstName = user.fullName.split(' ')[0] || user.fullName;
  const todayLabel = data?.todayIstanbul ? formatIstanbulDate(data.todayIstanbul) : formatIstanbulDate(new Date().toISOString());

  const roleHeadline = isFounder
    ? 'Kurucu Kontrol Merkezi'
    : isSg
      ? 'Genel Sekreterlik Operasyon Merkezi'
      : isCoordinator
        ? 'Birim Koordinatörlük Paneli'
        : isResponsible
          ? 'Birim Sorumlusu Çalışma Alanı'
          : isEbMember
            ? 'Yürütme Kurulu Özeti'
            : isAdvisory
              ? 'Bağımsız Danışma Kurulu'
              : isEnsemble
                ? 'Ensemble Consensus'
                : 'Çalışma Alanım';

  const priorityTasks = (data?.todayTasks || []).filter(
    (t) =>
      t.priority === 'critical' ||
      t.priority === 'high' ||
      (t.dueDate && data?.todayIstanbul && t.dueDate < data.todayIstanbul),
  );

  const unassignedCount = (data?.todayTasks || []).filter((t) => !t.assigneeId).length;
  const feedbackPendingTasks = (data?.myTasks || []).filter((t) => t.workflowStage === 'feedback_requested');

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-20 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-20 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
          ))}
        </div>
        <div className="h-64 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Clean Role Greeting Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {todayLabel} · {GLOBAL_ROLE_LABELS[user.globalRole]}
          </p>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight mt-0.5">
            Merhaba, {firstName} — {roleHeadline}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSg && (
            <button
              type="button"
              onClick={() => onNavigatePath('/sg-desk')}
              className="h-9 px-3.5 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold cursor-pointer"
            >
              GS Operasyon Masası
            </button>
          )}
          {isEnsemble && (
            <button
              type="button"
              onClick={() => onNavigatePath('/ensemble')}
              className="h-9 px-3.5 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold cursor-pointer"
            >
              Ensemble Alanına Git
            </button>
          )}
          {!isAdvisory && !isEnsemble && (
            <button
              type="button"
              onClick={() => onNavigatePath('/tasks')}
              className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Tüm Görevler
            </button>
          )}
        </div>
      </div>

      {statusMessage && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
          <span>{statusMessage}</span>
          <button type="button" onClick={() => setStatusMessage(null)} className="font-bold cursor-pointer">
            ×
          </button>
        </div>
      )}

      {/* Instant Quick Command Bar for Founder, SG, Coordinator, Responsible */}
      {(isFounder || isSg || isCoordinator || isResponsible) && (
        <InstantQuickCommandBar
          actorRole={user.globalRole}
          units={units}
          onNavigatePath={onNavigatePath}
          onSaved={() => {
            void loadData();
            onTasksChanged?.();
          }}
        />
      )}

      {/* Compact Scannable KPI Strip (4 items max, tabular numerals, zero noise) */}
      {data && !isAdvisory && !isEnsemble && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => onNavigatePath('/tasks')}
            className="text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 hover:border-[#004AC6]/40 transition-colors cursor-pointer"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {isMember ? 'Bana Atanan Görevler' : 'Açık Görevler'}
            </p>
            <p className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
              {isMember ? data.kpis.myOpenTasks : data.kpis.openTasks}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigatePath('/tasks')}
            className="text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 hover:border-[#004AC6]/40 transition-colors cursor-pointer"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {isSg ? 'Bekleyen Kurucu Direktifi' : 'Geciken Görevler'}
            </p>
            <p
              className={`text-2xl font-bold tabular-nums mt-1 ${
                (isSg ? sgDirectives.length : data.kpis.overdueTasks) > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {isSg ? sgDirectives.length : data.kpis.overdueTasks}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigatePath(isFounder || isSg || isCoordinator ? '/approvals' : '/calendar')}
            className="text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 hover:border-[#004AC6]/40 transition-colors cursor-pointer"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {isMember
                ? 'Geri Bildirim Talebi'
                : isSg
                  ? 'Atama Bekleyen İş'
                  : 'Bekleyen Onay'}
            </p>
            <p className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
              {isMember
                ? feedbackPendingTasks.length
                : isSg
                  ? unassignedCount
                  : data.kpis.pendingApprovals}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigatePath('/calendar')}
            className="text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 hover:border-[#004AC6]/40 transition-colors cursor-pointer"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {isEbMember ? 'Açık YK Kararı' : 'Yaklaşan Tarih'}
            </p>
            <p className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
              {isEbMember ? data.kpis.openResolutions : data.upcomingDates.length}
            </p>
          </button>
        </div>
      )}

      {/* ROLE-SPECIFIC PRIMARY WORK SECTION */}
      {/* 1. FOUNDER FOCUS: Öncelikli Konular + Son Genel Sekreterlik Raporu */}
      {isFounder && data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <section className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Öncelikli Konular</h2>
                <p className="text-xs text-slate-500">Yalnızca karar, onay veya takip gerektiren kritik başlıklar.</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigatePath('/approvals')}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
              >
                Onay Merkezi →
              </button>
            </div>

            {priorityTasks.length === 0 && data.pendingApprovals.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Şu anda Kurucu müdahalesi bekleyen kritik konu bulunmuyor.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.pendingApprovals.slice(0, 3).map((ap) => (
                  <div key={`ap-${ap.id}`} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">{ap.title}</p>
                      <p className="text-[11px] text-slate-500">Onay talebi · {ap.unitName || 'CMP'}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigatePath('/approvals')}
                      className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-[#004AC6] dark:text-blue-300 text-[11px] font-semibold shrink-0 cursor-pointer"
                    >
                      İncele
                    </button>
                  </div>
                ))}
                {priorityTasks.slice(0, 4).map((t) => (
                  <div key={`pt-${t.id}`} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                        <span className="font-mono text-slate-400 mr-1.5">{t.code}</span>
                        {t.title}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {t.unitName || 'CMP'} · {t.assigneeName || 'Atama bekliyor'}
                        {t.dueDate ? ` · Son: ${formatIstanbulDate(t.dueDate)}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigatePath('/tasks')}
                      className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                    >
                      Aç
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between gap-3">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Genel Sekreterlik Özeti</h2>
                <button
                  type="button"
                  onClick={() => onNavigatePath('/sg-desk')}
                  className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
                >
                  GS Masası →
                </button>
              </div>
              {latestSgReport ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">{latestSgReport.title}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line line-clamp-6">
                    {latestSgReport.summaryText}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-500 leading-relaxed">
                  Henüz paylaşılmış bir Genel Sekreterlik operasyon raporu bulunmuyor. Pınar Hanım GS Operasyon Masasından tek tıkla günlük, haftalık veya aylık özet iletebilir.
                </p>
              )}
            </div>
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
              <span>Bekleyen direktif: <strong className="text-slate-800 dark:text-slate-200 tabular-nums">{sgDirectives.length}</strong></span>
              <button
                type="button"
                onClick={() => onNavigatePath('/sg-desk')}
                className="font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
              >
                Raporları Gör
              </button>
            </div>
          </section>
        </div>
      )}

      {/* 2. SECRETARY GENERAL FOCUS: Gelen Direktifler + Operasyonel Dikkat */}
      {isSg && data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <section className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Kurucudan Gelen Direktifler</h2>
              <button
                type="button"
                onClick={() => onNavigatePath('/sg-desk')}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
              >
                Masayı Aç →
              </button>
            </div>
            {sgDirectives.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">İşlem bekleyen yeni direktif bulunmuyor.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {sgDirectives.map((d) => (
                  <div key={d.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">{d.title}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {d.suggestedUnitName || 'Birim seçilecek'} {d.dueDate ? `· ${formatIstanbulDate(d.dueDate)}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigatePath('/sg-desk')}
                      className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-[#004AC6] dark:text-blue-300 text-[11px] font-semibold shrink-0 cursor-pointer"
                    >
                      İşle
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Takip Gerektiren İşler</h2>
              <button
                type="button"
                onClick={() => onNavigatePath('/tasks')}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
              >
                Görevlere Git →
              </button>
            </div>
            {data.todayTasks.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">Açık görev bulunmuyor.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.todayTasks.slice(0, 5).map((t) => (
                  <div key={t.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">{t.title}</p>
                      <p className="text-[11px] text-slate-500">
                        {t.unitName || 'CMP'} · {t.assigneeName || 'Atama bekliyor'}
                      </p>
                    </div>
                    {t.dueDate && (
                      <span className="text-[11px] font-mono text-slate-500 shrink-0 tabular-nums">
                        {formatIstanbulDate(t.dueDate)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* 3. MEMBER / COORDINATOR / RESPONSIBLE PERSONAL & UNIT WORK */}
      {(isMember || isCoordinator || isResponsible) && data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <section className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                {isMember ? 'Bana Atanan Görevler' : 'Aktif Birim & Kişisel Görevler'}
              </h2>
              <button
                type="button"
                onClick={() => onNavigatePath('/tasks')}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
              >
                Tümünü Gör →
              </button>
            </div>
            {(isMember ? data.myTasks : data.todayTasks).length === 0 ? (
              <p className="text-xs text-slate-500 py-4">
                Şu anda açık göreviniz bulunmuyor. Aşağıdaki destek ihtiyaçlarından görev talep edebilirsiniz.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {(isMember ? data.myTasks : data.todayTasks).slice(0, 6).map((t) => (
                  <div key={t.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                        <span className="font-mono text-slate-400 mr-1.5">{t.code}</span>
                        {t.title}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {t.unitName || 'CMP'}
                        {t.workflowStage ? ` · ${TASK_WORKFLOW_STAGE_LABELS[t.workflowStage]}` : ''}
                        {t.dueDate ? ` · Son: ${formatIstanbulDate(t.dueDate)}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {t.status !== 'completed' && (
                        <button
                          type="button"
                          onClick={() => void handleQuickCompleteTask(t.id)}
                          className="px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-[11px] font-semibold cursor-pointer"
                        >
                          Tamamla
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Yaklaşan Tarihler</h2>
              <button
                type="button"
                onClick={() => onNavigatePath('/calendar')}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
              >
                Takvim →
              </button>
            </div>
            {data.upcomingDates.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Yaklaşan etkinlik veya teslim tarihi bulunmuyor.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.upcomingDates.slice(0, 5).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onNavigatePath(item.path)}
                    className="w-full text-left py-2.5 flex items-center justify-between gap-2 hover:text-[#004AC6] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">{item.title}</p>
                      <p className="text-[11px] text-slate-500 truncate">{item.subtitle}</p>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500 shrink-0 tabular-nums">
                      {formatIstanbulDate(item.date)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* 4. EXECUTIVE BOARD MEMBER FOCUS */}
      {isEbMember && data && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Yaklaşan YK Toplantıları</h2>
              <button
                type="button"
                onClick={() => onNavigatePath('/secretariat')}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
              >
                Toplantılar &amp; YK →
              </button>
            </div>
            {(data.upcomingBoardMeetings || []).length === 0 ? (
              <p className="text-xs text-slate-500 py-3">Planlanmış Yürütme Kurulu toplantısı bulunmuyor.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data.upcomingBoardMeetings || []).slice(0, 4).map((m) => (
                  <div key={m.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">{m.title}</span>
                    <span className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                      {formatIstanbulDate(m.scheduledAt, true)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Son YK Kararları</h2>
              <button
                type="button"
                onClick={() => onNavigatePath('/secretariat')}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
              >
                Kararları İncele →
              </button>
            </div>
            {(data.recentResolutions || []).length === 0 ? (
              <p className="text-xs text-slate-500 py-3">Henüz kayıtlı karar bulunmuyor.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data.recentResolutions || []).slice(0, 4).map((r) => (
                  <div key={r.id} className="py-2.5 space-y-0.5 text-xs">
                    <p className="font-mono text-[11px] text-slate-500">{r.refCode}</p>
                    <p className="text-slate-800 dark:text-slate-100 line-clamp-2">{r.decisionText}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* 5. PLATFORM-WIDE INSTITUTIONAL PULSE ("CMP'de Şu An") — Visible to all internal roles without private leaks */}
      <CmpPulsePanel
        currentUser={user}
        onNavigatePath={onNavigatePath}
        onChanged={() => {
          void loadData();
          onTasksChanged?.();
        }}
      />
    </div>
  );
}
