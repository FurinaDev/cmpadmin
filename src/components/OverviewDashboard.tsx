import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  CheckCircle2,
  Circle,
  Calendar,
  ArrowRight,
  Bell,
  Clock,
  Check,
  Music,
  ShieldCheck,
  FileText,
  Users,
  BookOpen,
  ClipboardList,
} from 'lucide-react';
import { apiRequest, formatIstanbulDate } from '../lib/api.ts';
import {
  GLOBAL_ROLE_LABELS,
  type DashboardPersona,
  type UnitRecord,
  type UserSummary,
} from '../domain/types.ts';
import { mapTaskStatusToPrimaryBucket, TASK_BUCKET_STYLES } from '../domain/tasks.ts';
import { RoleOnboardingBanner } from './RoleOnboardingBanner.tsx';
import { QuickCaptureBar } from './QuickCaptureBar.tsx';
import { UnitCapacityRiskPanel } from './UnitCapacityRiskPanel.tsx';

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
  canCreateTask?: boolean;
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
  executiveMetrics?: {
    activeProjects: number;
    upcomingConcertsAndEvents: number;
    activeOpenCalls: number;
    activeFundingOpportunities: number;
    pendingAutomationApprovals: number;
    openRisks: number;
    openHelpdeskTickets: number;
    activeContracts: number;
    braillePendingJobs: number;
    unacknowledgedAnnouncements: number;
  };
  todayTasks: {
    id: number;
    code: string;
    title: string;
    status: string;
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
    priority: string;
    unitId: number | null;
    unitName: string | null;
    dueDate: string | null;
    assigneeId: number | null;
    assigneeName: string | null;
  }[];
  upcomingDates: {
    id: string;
    kind: 'calendar' | 'task' | 'production';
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
    unitId?: number | null;
    unitName: string | null;
    canDecide?: boolean;
    createdAt: string;
  }[];
  upcomingBoardMeetings?: {
    id: number;
    title: string;
    meetingType: string;
    scheduledAt: string;
    googleMeetUrl?: string;
    status: string;
  }[];
  recentResolutions?: {
    id: number;
    refCode: string;
    decisionDate: string;
    decisionText: string;
    status: string;
    deadline: string | null;
    unitName: string | null;
  }[];
  openExecutiveRequests?: {
    id: number;
    title: string;
    priority: string;
    status: string;
    dueDate: string | null;
  }[];
  officialAnnouncements: {
    id: number;
    title: string;
    authorName: string;
    publishedAt: string;
    requiresAcknowledgement: boolean;
    acknowledged: boolean;
  }[];
  unitCapacityBreakdown: {
    unitId: number;
    unitSlug: string;
    unitName: string;
    memberCount: number;
    coordinatorName: string | null;
    responsibleName: string | null;
    openTasks: number;
    completedTasks: number;
    overdueTasks: number;
  }[];
  visibleProductions: {
    id: number;
    title: string;
    concertDate: string;
    venue: string;
    status: string;
    accessibilityStatus: string;
  }[];
  coordinatedUnits: { unitId: number; unitName: string; unitSlug: string }[];
  delegatedSummary: { unitId: number; unitName: string; unitSlug: string; delegatedPermissions: string[] }[];
  accessibleUnits?: { id: number; name: string; slug: string }[];
}

function getCompactRoleSubtitle(
  user: UserSummary,
  persona: DashboardPersona,
  data: OverviewPayload | null,
): string {
  if (user.globalRole === 'general_artistic_director') return 'Genel Sanat Yönetmeni';
  if (user.globalRole === 'secretary_general') return 'Genel Sekreter';
  if (persona === 'unit_coordinator' && data?.coordinatedUnits?.length) {
    const names = data.coordinatedUnits.map((u) => u.unitName.replace(' Koordinatörlüğü', ''));
    return `${names.join(' & ')} Koordinatörü`;
  }
  if (persona === 'unit_responsible' && data?.delegatedSummary?.length) {
    const names = data.delegatedSummary.map((u) => u.unitName.replace(' Koordinatörlüğü', ''));
    return `${names.join(' & ')} Sorumlusu`;
  }
  if (persona === 'unit_member' && data?.accessibleUnits?.length) {
    const unitLabel = data.accessibleUnits[0].name.replace(' Koordinatörlüğü', '');
    return `${unitLabel} Ekibi`;
  }
  return GLOBAL_ROLE_LABELS[user.globalRole] || 'Kurumsal Üye';
}

export function OverviewDashboard({
  user,
  dashboardPersona,
  units,
  users = [],
  onNavigatePath,
  onTasksChanged,
}: OverviewDashboardProps) {
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const initialLeftTab: 'today' | 'mine' | 'coordination' | 'resolutions' =
    dashboardPersona === 'secretary_general'
      ? 'coordination'
      : dashboardPersona === 'unit_member'
        ? 'mine'
        : 'today';
  const [leftTab, setLeftTab] = useState<'today' | 'mine' | 'coordination' | 'resolutions'>(initialLeftTab);
  const [rightTab, setRightTab] = useState<'upcoming' | 'announcements' | 'approvals' | 'requests'>('upcoming');

  const [togglingIds, setTogglingIds] = useState<Set<number>>(new Set());

  const loadOverview = useCallback(async () => {
    try {
      const payload = await apiRequest<OverviewPayload>('/dashboard/overview');
      setData(payload);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Veriler yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const persona = data?.persona || dashboardPersona;
  const isAdvisory = persona === 'advisory_board';
  const isEnsemble = persona === 'ensemble_member';
  const isMember = persona === 'unit_member';
  const isResponsible = persona === 'unit_responsible';
  const isCoordinator = persona === 'unit_coordinator';
  const isSG = persona === 'secretary_general';
  const isGAD = persona === 'general_artistic_director';
  const isExec = isGAD || isSG;

  // Keep default tab synced when persona resolves from server
  useEffect(() => {
    if (persona === 'secretary_general') setLeftTab('coordination');
    else if (persona === 'unit_member') setLeftTab('mine');
    else setLeftTab('today');
  }, [persona]);

  const activeUnits = useMemo(() => {
    if (isExec) return units.filter((u) => u.isActive);
    if (isCoordinator && data?.coordinatedUnits?.length) {
      const ids = new Set(data.coordinatedUnits.map((c) => c.unitId));
      return units.filter((u) => u.isActive && ids.has(u.id));
    }
    if (isResponsible && data?.delegatedSummary?.length) {
      const ids = new Set(data.delegatedSummary.map((d) => d.unitId));
      return units.filter((u) => u.isActive && ids.has(u.id));
    }
    return units.filter((u) => u.isActive && u.hasAccess);
  }, [units, isExec, isCoordinator, isResponsible, data?.coordinatedUnits, data?.delegatedSummary]);



  const handleQuickToggleDone = async (taskId: number, currentStatus: string) => {
    setTogglingIds((prev) => new Set(prev).add(taskId));
    try {
      const nextStatus = currentStatus === 'completed' ? 'in_progress' : 'completed';
      await apiRequest(`/tasks/${taskId}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      await loadOverview();
      onTasksChanged?.();
    } finally {
      setTogglingIds((prev) => {
        const next = new Set(prev);
        next.delete(taskId);
        return next;
      });
    }
  };

  const handleAckAnnouncement = async (announcementId: number) => {
    await apiRequest(`/announcements/${announcementId}/acknowledge`, { method: 'POST' });
    await loadOverview();
  };

  if (loading && !data) {
    return (
      <div className="space-y-3 animate-pulse">
        <div className="h-12 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 h-72 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
          <div className="lg:col-span-5 h-72 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
        </div>
      </div>
    );
  }

  const todayTasks = data?.todayTasks || [];
  const myTasks = data?.myTasks || [];
  const upcomingDates = data?.upcomingDates || [];
  const pendingApprovals = data?.pendingApprovals || [];
  const actionableApprovals = pendingApprovals.filter((a) => a.canDecide !== false);
  const announcements = data?.officialAnnouncements || [];
  const unitsSummary = data?.unitCapacityBreakdown || [];
  const productions = data?.visibleProductions || [];
  const boardMeetings = data?.upcomingBoardMeetings || [];
  const recentResolutions = data?.recentResolutions || [];
  const executiveRequests = data?.openExecutiveRequests || [];

  const formattedToday = data?.todayIstanbul
    ? new Date(`${data.todayIstanbul}T12:00:00`).toLocaleDateString('tr-TR', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '';

  const roleSubtitle = getCompactRoleSubtitle(user, persona, data);

  // ============================================================================
  // ADVISORY BOARD DEDICATED ISOLATED WORKSPACE (Stage 1B + 2A)
  // ============================================================================
  if (isAdvisory) {
    return (
      <div className="space-y-4 cmp-enter">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
              Merhaba, {user.fullName}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
              <span className="font-medium text-[#004AC6] dark:text-blue-400">Bağımsız Danışma Kurulu</span>
              {formattedToday && (
                <>
                  <span className="text-slate-300 dark:text-slate-600">·</span>
                  <span>{formattedToday}</span>
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigatePath('/knowledge')}
              className="h-8 px-3 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#004AC6]/50 flex items-center gap-1.5 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#004AC6]" />
              Bilgi Bankası
            </button>
            <button
              type="button"
              onClick={() => onNavigatePath('/calendar')}
              className="h-8 px-3 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Calendar className="w-3.5 h-3.5" />
              Ortak Takvim
            </button>
          </div>
        </div>

        <RoleOnboardingBanner
          userId={user.id}
          persona={persona}
          globalRole={user.globalRole}
          onNavigatePath={onNavigatePath}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 p-4 flex flex-col min-h-[280px]">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#004AC6]" />
                Resmi Duyurular
              </h2>
              <button
                type="button"
                onClick={() => onNavigatePath('/announcements')}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                Tümü <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto mt-2">
              {announcements.length === 0 ? (
                <p className="text-xs text-slate-400 py-10 text-center">Henüz yayınlanmış resmi duyuru bulunmuyor.</p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {announcements.map((a) => (
                    <li key={a.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 dark:text-white truncate">{a.title}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {a.authorName} · {formatIstanbulDate(a.publishedAt)}
                        </p>
                      </div>
                      {a.requiresAcknowledgement && !a.acknowledged && (
                        <button
                          type="button"
                          onClick={() => void handleAckAnnouncement(a.id)}
                          className="h-7 px-2.5 rounded-lg bg-[#004AC6] text-white text-[11px] font-semibold shrink-0 flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3 h-3" /> Okudum
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 p-4 flex flex-col min-h-[280px]">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#004AC6]" />
                Yaklaşan Ortak Etkinlikler
              </h2>
              <button
                type="button"
                onClick={() => onNavigatePath('/calendar')}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                Takvim <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto mt-2">
              {upcomingDates.length === 0 ? (
                <p className="text-xs text-slate-400 py-10 text-center">Yaklaşan ortak takvim kaydı bulunmuyor.</p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {upcomingDates.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onNavigatePath(item.path)}
                        className="w-full text-left py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/40 px-2 -mx-2 rounded-xl cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-900 dark:text-white truncate">{item.title}</p>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">{item.subtitle}</p>
                        </div>
                        <span className="text-[11px] font-medium text-[#004AC6] dark:text-blue-400 tabular-nums shrink-0">
                          {formatIstanbulDate(item.date)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      </div>
    );
  }

  // ============================================================================
  // REGULAR MEMBER / VOLUNTEER — ULTRA-SIMPLE PERSONAL HOME (Stage 2A)
  // ============================================================================
  if (isMember) {
    const memberUnits = data?.accessibleUnits || activeUnits;
    return (
      <div className="space-y-3.5 cmp-enter">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
              Merhaba, {user.fullName}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
              <span className="font-medium text-[#004AC6] dark:text-blue-400">{roleSubtitle}</span>
              {formattedToday && (
                <>
                  <span className="text-slate-300 dark:text-slate-600">·</span>
                  <span>{formattedToday}</span>
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs shrink-0">
            <button
              type="button"
              onClick={() => onNavigatePath('/tasks')}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#004AC6]/50 cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full bg-indigo-500" />
              <span className="text-slate-500 dark:text-slate-400">Görevlerim</span>
              <span className="font-bold text-slate-900 dark:text-white tabular-nums">{myTasks.length}</span>
            </button>
            {(data?.kpis.overdueTasks ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => onNavigatePath('/tasks')}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 cursor-pointer"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Geciken</span>
                <span className="font-bold tabular-nums">{data?.kpis.overdueTasks}</span>
              </button>
            )}
          </div>
        </div>

        {error && (
          <div role="alert" className="px-3.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <QuickCaptureBar
          actorRole={user.globalRole}
          onCommitted={() => {
            void loadOverview();
            onTasksChanged?.();
          }}
          onNavigate={onNavigatePath}
        />

        <RoleOnboardingBanner
          userId={user.id}
          persona={persona}
          globalRole={user.globalRole}
          onNavigatePath={onNavigatePath}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
          {/* Personal Task Checklist Only — Zero management clutter */}
          <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 p-4 flex flex-col h-[340px]">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-[#004AC6]" />
                Bana Atanan Görevler
                <span className="text-xs font-semibold text-slate-400 tabular-nums">({myTasks.length})</span>
              </h2>
              <button
                type="button"
                onClick={() => onNavigatePath('/tasks')}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                Tüm İşler <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto mt-2 pr-1">
              {myTasks.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-400 py-8">
                  <CheckCircle2 className="w-7 h-7 text-emerald-500/70 mb-2" />
                  <p className="font-medium text-slate-600 dark:text-slate-300">
                    Şu an üzerinizde bekleyen görev bulunmuyor.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {myTasks.map((task) => {
                    const isDone = task.status === 'completed';
                    const bucket = mapTaskStatusToPrimaryBucket(task.status);
                    const style = TASK_BUCKET_STYLES[bucket];
                    const isOverdue = Boolean(
                      task.dueDate && data?.todayIstanbul && task.dueDate.slice(0, 10) < data.todayIstanbul && !isDone,
                    );
                    return (
                      <li
                        key={task.id}
                        className="py-2.5 flex items-center justify-between gap-2.5 group hover:bg-slate-50/80 dark:hover:bg-slate-800/40 px-2 -mx-2 rounded-xl transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <button
                            type="button"
                            disabled={togglingIds.has(task.id)}
                            onClick={() => void handleQuickToggleDone(task.id, task.status)}
                            aria-label={isDone ? 'Yeniden aç' : 'Tamamlandı işaretle'}
                            className="text-slate-400 hover:text-emerald-600 transition-colors cursor-pointer shrink-0"
                          >
                            {isDone ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <Circle className="w-4 h-4" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => onNavigatePath(`/tasks?openTask=${task.id}`)}
                            className="text-left min-w-0 flex-1 cursor-pointer"
                          >
                            <p className={`text-xs font-medium truncate ${isDone ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white group-hover:text-[#004AC6]'}`}>
                              {task.title}
                            </p>
                            <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                              <span className={`w-1.5 h-1.5 rounded-full ${style.dotClass}`} />
                              <span>{style.label}</span>
                              {task.unitName && (
                                <>
                                  <span>·</span>
                                  <span className="truncate">{task.unitName.replace(' Koordinatörlüğü', '')}</span>
                                </>
                              )}
                            </div>
                          </button>
                        </div>
                        {task.dueDate && (
                          <span className={`text-[11px] tabular-nums shrink-0 ${isOverdue ? 'text-rose-600 font-semibold' : 'text-slate-500'}`}>
                            {formatIstanbulDate(task.dueDate)}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          {/* Upcoming Calendar & Official Announcements */}
          <section className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 p-4 flex flex-col h-[340px]">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-0.5 rounded-xl">
                <button
                  type="button"
                  onClick={() => setRightTab('upcoming')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                    rightTab === 'upcoming'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Yaklaşan <span className="ml-0.5 text-[11px] opacity-75 tabular-nums">{upcomingDates.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('announcements')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                    rightTab === 'announcements'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Duyuru <span className="ml-0.5 text-[11px] opacity-75 tabular-nums">{announcements.length}</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => onNavigatePath(rightTab === 'upcoming' ? '/calendar' : '/announcements')}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                Aç <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto mt-2 pr-1">
              {rightTab === 'upcoming' ? (
                upcomingDates.length === 0 ? (
                  <p className="text-xs text-slate-400 py-10 text-center">Yaklaşan tarih bulunmuyor.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {upcomingDates.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => onNavigatePath(item.path)}
                          className="w-full text-left py-2 px-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/40 flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-900 dark:text-white truncate">{item.title}</p>
                            <p className="text-[11px] text-slate-500 truncate mt-0.5">{item.subtitle}</p>
                          </div>
                          <span className="text-[11px] font-medium text-[#004AC6] dark:text-blue-400 tabular-nums shrink-0">
                            {formatIstanbulDate(item.date)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              ) : announcements.length === 0 ? (
                <p className="text-xs text-slate-400 py-10 text-center">Güncel duyuru bulunmuyor.</p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {announcements.map((a) => (
                    <li key={a.id} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 dark:text-white truncate">{a.title}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {a.authorName} · {formatIstanbulDate(a.publishedAt)}
                        </p>
                      </div>
                      {a.requiresAcknowledgement && !a.acknowledged && (
                        <button
                          type="button"
                          onClick={() => void handleAckAnnouncement(a.id)}
                          className="h-7 px-2.5 rounded-lg bg-[#004AC6] text-white text-[11px] font-semibold shrink-0 flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3 h-3" /> Okudum
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>

        {/* Simple quick links to member's own unit(s) — NOT a management dashboard */}
        {memberUnits.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-[11px] font-semibold text-slate-500">Birim Çalışma Alanım:</span>
            {memberUnits.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => onNavigatePath(`/units/${u.slug}`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#004AC6]/60 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5 text-[#004AC6]" />
                {u.name.replace(' Koordinatörlüğü', '')}
                <ArrowRight className="w-3 h-3 text-slate-400" />
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // ROLE-TAILORED WORKSPACES: UNIT RESPONSIBLE · COORDINATOR · SG · GAD · ENSEMBLE
  // ============================================================================
  const activeTaskList = leftTab === 'mine' ? myTasks : todayTasks;
  const showApprovalsTab = isGAD || isCoordinator || isSG;
  const unitSectionTitle = isCoordinator
    ? 'Sorumlu Olduğum Birimler'
    : isResponsible
      ? 'Birimimin Durumu'
      : isSG
        ? 'Birim Koordinasyon Durumu'
        : 'Kurum Birimleri (Genel Görünüm)';

  return (
    <div className="space-y-3.5 cmp-enter">
      {/* Compact Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
            Merhaba, {user.fullName}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
            <span className="font-medium text-[#004AC6] dark:text-blue-400">{roleSubtitle}</span>
            {formattedToday && (
              <>
                <span className="text-slate-300 dark:text-slate-600">·</span>
                <span>{formattedToday}</span>
              </>
            )}
          </p>
        </div>

        {/* Role-scoped restrained inline KPI counters */}
        <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
          <button
            type="button"
            onClick={() => onNavigatePath('/tasks')}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#004AC6]/50 transition-colors cursor-pointer"
          >
            <span className="w-2 h-2 rounded-full bg-indigo-500" />
            <span className="text-slate-500 dark:text-slate-400">
              {isResponsible ? 'Birim Açık' : 'Açık'}
            </span>
            <span className="font-bold text-slate-900 dark:text-white tabular-nums">{data?.kpis.openTasks ?? 0}</span>
          </button>

          {(data?.kpis.overdueTasks ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => onNavigatePath('/tasks')}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Geciken</span>
              <span className="font-bold tabular-nums">{data?.kpis.overdueTasks}</span>
            </button>
          )}

          {isSG && (
            <button
              type="button"
              onClick={() => onNavigatePath('/secretariat')}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#004AC6]/50 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[#004AC6]" />
              <span className="text-slate-500 dark:text-slate-400">Açık Karar</span>
              <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                {data?.kpis.openResolutions ?? 0}
              </span>
            </button>
          )}

          {isGAD && (data?.executiveMetrics?.activeProjects ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => onNavigatePath('/projects')}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#004AC6]/50 cursor-pointer"
            >
              <span className="text-slate-500 dark:text-slate-400">Aktif Proje</span>
              <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                {data?.executiveMetrics?.activeProjects}
              </span>
            </button>
          )}

          {showApprovalsTab && actionableApprovals.length > 0 && (
            <button
              type="button"
              onClick={() => setRightTab('approvals')}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{isGAD ? 'Tanımlı Onay' : 'Onay'}</span>
              <span className="font-bold tabular-nums">{actionableApprovals.length}</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="px-3.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {!isEnsemble && (
        <QuickCaptureBar
          actorRole={user.globalRole}
          onCommitted={() => {
            void loadOverview();
            onTasksChanged?.();
          }}
          onNavigate={onNavigatePath}
        />
      )}

      <RoleOnboardingBanner
        userId={user.id}
        persona={persona}
        globalRole={user.globalRole}
        onNavigatePath={onNavigatePath}
      />

      {/* Ensemble Musician Compact Strip */}
      {isEnsemble && (
        <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Music className="w-4 h-4 text-[#004AC6]" />
              Ensemble Prodüksiyonlarım
            </h2>
            <button
              type="button"
              onClick={() => onNavigatePath('/ensemble')}
              className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              Çalışma Alanı <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {productions.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">Aktif prodüksiyon ataması bulunmuyor.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {productions.slice(0, 4).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onNavigatePath('/ensemble')}
                  className="text-left p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 hover:border-[#004AC6]/50 transition-colors cursor-pointer"
                >
                  <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{p.title}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    {p.concertDate ? formatIstanbulDate(p.concertDate) : 'Tarih planlanıyor'}
                    {p.venue ? ` · ${p.venue}` : ''}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Core 2-Column Workspace — Tailored per role */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        {/* Left Card */}
        <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 p-4 flex flex-col h-[320px] sm:h-[340px]">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-0.5 rounded-xl overflow-x-auto">
              {isSG && (
                <button
                  type="button"
                  onClick={() => setLeftTab('coordination')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                    leftTab === 'coordination'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Toplantı & Karar{' '}
                  <span className="ml-1 text-[11px] tabular-nums opacity-75">
                    {boardMeetings.length + recentResolutions.length}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setLeftTab('today')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  leftTab === 'today'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {isResponsible
                  ? 'Birim İşleri'
                  : isCoordinator
                    ? 'Birimlerimin İşleri'
                    : isGAD
                      ? 'Kurum Öncelikleri'
                      : 'Bugün'}{' '}
                <span className="ml-1 text-[11px] tabular-nums opacity-75">{todayTasks.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('mine')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  leftTab === 'mine'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Bana Atananlar <span className="ml-1 text-[11px] tabular-nums opacity-75">{myTasks.length}</span>
              </button>
              {isGAD && (
                <button
                  type="button"
                  onClick={() => setLeftTab('resolutions')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                    leftTab === 'resolutions'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Son Kararlar <span className="ml-1 text-[11px] tabular-nums opacity-75">{recentResolutions.length}</span>
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() =>
                onNavigatePath(leftTab === 'coordination' || leftTab === 'resolutions' ? '/secretariat' : '/tasks')
              }
              className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline flex items-center gap-1 shrink-0 cursor-pointer"
            >
              Tümü <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto mt-2 pr-1">
            {leftTab === 'coordination' || leftTab === 'resolutions' ? (
              <div className="space-y-3">
                {leftTab === 'coordination' && (
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                      Toplantılar ({boardMeetings.length})
                    </p>
                    {boardMeetings.length === 0 ? (
                      <p className="text-xs text-slate-400 py-2">Planlı kurul veya birim toplantısı bulunmuyor.</p>
                    ) : (
                      <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {boardMeetings.slice(0, 3).map((m) => (
                          <li key={m.id}>
                            <button
                              type="button"
                              onClick={() => onNavigatePath('/secretariat')}
                              className="w-full text-left py-2 px-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/40 flex items-center justify-between gap-2 cursor-pointer"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-slate-900 dark:text-white truncate">{m.title}</p>
                                <p className="text-[11px] text-slate-500">
                                  {m.meetingType === 'executive_board' ? 'Yürütme Kurulu' : 'Birim Toplantısı'}
                                </p>
                              </div>
                              <span className="text-[11px] font-medium text-[#004AC6] dark:text-blue-400 tabular-nums shrink-0">
                                {formatIstanbulDate(m.scheduledAt)}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Karar Takibi ({recentResolutions.length})
                  </p>
                  {recentResolutions.length === 0 ? (
                    <p className="text-xs text-slate-400 py-3">Kayıtlı Yürütme Kurulu kararı bulunmuyor.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {recentResolutions.map((r) => (
                        <li key={r.id}>
                          <button
                            type="button"
                            onClick={() => onNavigatePath('/secretariat')}
                            className="w-full text-left py-2 px-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/40 flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-slate-900 dark:text-white truncate">
                                <span className="font-mono text-[#004AC6] dark:text-blue-400 mr-1.5">{r.refCode}</span>
                                {r.decisionText}
                              </p>
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                {r.unitName || 'Kurum Geneli'} · {r.status}
                              </p>
                            </div>
                            {r.deadline && (
                              <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                                {formatIstanbulDate(r.deadline)}
                              </span>
                            )}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            ) : activeTaskList.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-400 dark:text-slate-500 py-8">
                <CheckCircle2 className="w-7 h-7 text-emerald-500/70 mb-2" />
                <p className="font-medium text-slate-600 dark:text-slate-300">
                  {leftTab === 'today' ? 'Bugün için açık iş yok.' : 'Size atanmış açık görev bulunmuyor.'}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {activeTaskList.map((task) => {
                  const isDone = task.status === 'completed';
                  const bucket = mapTaskStatusToPrimaryBucket(task.status);
                  const style = TASK_BUCKET_STYLES[bucket];
                  const isOverdue = Boolean(
                    task.dueDate && data?.todayIstanbul && task.dueDate.slice(0, 10) < data.todayIstanbul && !isDone,
                  );
                  return (
                    <li
                      key={task.id}
                      className="py-2 flex items-center justify-between gap-2.5 group hover:bg-slate-50/80 dark:hover:bg-slate-800/40 px-2 -mx-2 rounded-xl transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <button
                          type="button"
                          disabled={togglingIds.has(task.id)}
                          onClick={() => void handleQuickToggleDone(task.id, task.status)}
                          aria-label={isDone ? 'Yeniden aç' : 'Tamamlandı işaretle'}
                          className={`text-slate-400 hover:text-emerald-600 transition-colors cursor-pointer shrink-0 ${
                            togglingIds.has(task.id) ? 'cmp-check-pop' : ''
                          }`}
                        >
                          {isDone ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <Circle className="w-4 h-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigatePath(`/tasks?openTask=${task.id}`)}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <p
                            className={`text-xs font-medium truncate ${
                              isDone
                                ? 'line-through text-slate-400'
                                : 'text-slate-900 dark:text-white group-hover:text-[#004AC6] dark:group-hover:text-blue-400'
                            }`}
                          >
                            {task.title}
                          </p>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            <span className={`w-1.5 h-1.5 rounded-full ${style.dotClass}`} />
                            <span>{style.label}</span>
                            {task.unitName && (
                              <>
                                <span>·</span>
                                <span className="truncate">{task.unitName.replace(' Koordinatörlüğü', '')}</span>
                              </>
                            )}
                            {task.assigneeName && leftTab === 'today' && (
                              <>
                                <span>·</span>
                                <span className="truncate">{task.assigneeName}</span>
                              </>
                            )}
                          </div>
                        </button>
                      </div>
                      {task.dueDate && (
                        <span
                          className={`text-[11px] tabular-nums shrink-0 ${
                            isOverdue ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {formatIstanbulDate(task.dueDate)}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        {/* Right: Tabbed Calendar / Announcements / Approvals / Requests Card */}
        <section className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 p-4 flex flex-col h-[320px] sm:h-[340px]">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-0.5 rounded-xl overflow-x-auto">
              <button
                type="button"
                onClick={() => setRightTab('upcoming')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  rightTab === 'upcoming'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Yaklaşan <span className="ml-0.5 text-[11px] opacity-75 tabular-nums">{upcomingDates.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setRightTab('announcements')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  rightTab === 'announcements'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Duyuru <span className="ml-0.5 text-[11px] opacity-75 tabular-nums">{announcements.length}</span>
              </button>
              {isSG && (
                <button
                  type="button"
                  onClick={() => setRightTab('requests')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                    rightTab === 'requests'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Talepler <span className="ml-0.5 text-[11px] opacity-75 tabular-nums">{executiveRequests.length}</span>
                </button>
              )}
              {showApprovalsTab && (
                <button
                  type="button"
                  onClick={() => setRightTab('approvals')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                    rightTab === 'approvals'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Onay <span className="ml-0.5 text-[11px] opacity-75 tabular-nums">{actionableApprovals.length}</span>
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() =>
                onNavigatePath(
                  rightTab === 'upcoming'
                    ? '/calendar'
                    : rightTab === 'announcements'
                      ? '/announcements'
                      : '/secretariat',
                )
              }
              className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline flex items-center gap-1 shrink-0 cursor-pointer"
            >
              Aç <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto mt-2 pr-1">
            {rightTab === 'upcoming' &&
              (upcomingDates.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-400 py-8">
                  <Calendar className="w-6 h-6 mb-2 opacity-60" />
                  <p>Yaklaşan tarih bulunmuyor.</p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {upcomingDates.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onNavigatePath(item.path)}
                        className="w-full text-left py-2 px-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/40 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-900 dark:text-white truncate">{item.title}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{item.subtitle}</p>
                        </div>
                        <span className="text-[11px] font-medium text-[#004AC6] dark:text-blue-400 tabular-nums shrink-0">
                          {formatIstanbulDate(item.date)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ))}

            {rightTab === 'announcements' &&
              (announcements.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-400 py-8">
                  <Bell className="w-6 h-6 mb-2 opacity-60" />
                  <p>Güncel duyuru yok.</p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {announcements.map((a) => (
                    <li key={a.id} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 dark:text-white truncate">{a.title}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {a.authorName} · {formatIstanbulDate(a.publishedAt)}
                        </p>
                      </div>
                      {a.requiresAcknowledgement && !a.acknowledged && (
                        <button
                          type="button"
                          onClick={() => void handleAckAnnouncement(a.id)}
                          className="h-7 px-2.5 rounded-lg bg-[#004AC6] hover:bg-[#003DA5] text-white text-[11px] font-semibold shrink-0 flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3 h-3" /> Okudum
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              ))}

            {rightTab === 'requests' &&
              (executiveRequests.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-400 py-8">
                  <ClipboardList className="w-6 h-6 mb-2 opacity-60" />
                  <p>Açık yürütme koordinasyon talebi bulunmuyor.</p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {executiveRequests.map((rq) => (
                    <li key={rq.id}>
                      <button
                        type="button"
                        onClick={() => onNavigatePath('/secretariat')}
                        className="w-full text-left py-2 px-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/40 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-900 dark:text-white truncate">{rq.title}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">{rq.status}</p>
                        </div>
                        {rq.dueDate && (
                          <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                            {formatIstanbulDate(rq.dueDate)}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              ))}

            {rightTab === 'approvals' &&
              (pendingApprovals.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-400 py-8">
                  <ShieldCheck className="w-6 h-6 mb-2 text-emerald-500/70" />
                  <p>Bekleyen onay kaydı yok.</p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {pendingApprovals.map((ap) => (
                    <li key={ap.id}>
                      <button
                        type="button"
                        onClick={() => onNavigatePath('/secretariat')}
                        className="w-full text-left py-2 px-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/40 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-900 dark:text-white truncate">{ap.title}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {ap.unitName || ap.category}
                            {ap.canDecide === false ? ' · Yalnızca İzleme' : ' · Onay Bekliyor'}
                          </p>
                        </div>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </button>
                    </li>
                  ))}
                </ul>
              ))}
          </div>
        </section>
      </div>

      {/* Role-Scoped Unit Status Strip (Hidden for unit_member; scoped to own unit(s) for Coordinator & Responsible; full for SG/GAD) */}
      {unitsSummary.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {unitSectionTitle}
            </h2>
            {(isExec || isCoordinator) && (
              <button
                type="button"
                onClick={() => onNavigatePath('/governance')}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                Ekip & Birimler <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
          <div
            className={`grid gap-2.5 cmp-stagger ${
              unitsSummary.length === 1
                ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                : unitsSummary.length === 2
                  ? 'grid-cols-1 sm:grid-cols-2'
                  : 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-5'
            }`}
          >
            {unitsSummary.map((u) => {
              const total = u.openTasks + u.completedTasks;
              const pct = total > 0 ? Math.round((u.completedTasks / total) * 100) : 0;
              return (
                <button
                  key={u.unitId}
                  type="button"
                  onClick={() => onNavigatePath(`/units/${u.unitSlug}`)}
                  className="text-left rounded-xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 hover:border-[#004AC6]/60 p-3 cmp-card-lift cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {u.unitName.replace(' Koordinatörlüğü', '')}
                    </p>
                    <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                      {u.memberCount} kişi
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                    {isCoordinator
                      ? u.responsibleName
                        ? `Sorumlu: ${u.responsibleName}`
                        : 'Birim sorumlusu atanmadı'
                      : u.coordinatorName || 'Koordinatör atanmadı'}
                  </p>
                  <div className="mt-2 h-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div className="h-full rounded-full bg-[#004AC6] cmp-poll-bar" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[10.5px] tabular-nums text-slate-500 dark:text-slate-400">
                    <span>{u.openTasks} açık</span>
                    {u.overdueTasks > 0 ? (
                      <span className="text-rose-600 dark:text-rose-400 font-semibold">{u.overdueTasks} geciken</span>
                    ) : (
                      <span>%{pct}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {!isEnsemble && (
        <UnitCapacityRiskPanel onSelectUnit={(slug) => onNavigatePath(`/units/${slug}`)} />
      )}
    </div>
  );
}
