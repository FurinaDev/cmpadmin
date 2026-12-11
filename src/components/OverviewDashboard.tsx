import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  CheckCircle2,
  Circle,
  Calendar,
  ArrowRight,
  Plus,
  Bell,
  Clock,
  Check,
  Music,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest, formatIstanbulDate } from '../lib/api.ts';
import {
  GLOBAL_ROLE_LABELS,
  type DashboardPersona,
  type UnitRecord,
  type UserSummary,
} from '../domain/types.ts';
import { mapTaskStatusToPrimaryBucket, TASK_BUCKET_STYLES } from '../domain/tasks.ts';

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
    unitName: string | null;
    createdAt: string;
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
}

function getCompactRoleSubtitle(
  user: UserSummary,
  persona: DashboardPersona,
  data: OverviewPayload | null,
): string {
  if (user.globalRole === 'general_artistic_director') return 'Genel Sanat Yönetmeni';
  if (user.globalRole === 'secretary_general') return 'Genel Sekreter';
  if (persona === 'unit_coordinator' && data?.coordinatedUnits?.length) {
    return `${data.coordinatedUnits[0].unitName.replace(' Koordinatörlüğü', '')} Koordinatörü`;
  }
  if (persona === 'unit_responsible' && data?.delegatedSummary?.length) {
    return `${data.delegatedSummary[0].unitName.replace(' Koordinatörlüğü', '')} Sorumlusu`;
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

  const [leftTab, setLeftTab] = useState<'today' | 'mine'>('today');
  const [rightTab, setRightTab] = useState<'upcoming' | 'announcements' | 'approvals'>('upcoming');

  const [quickTitle, setQuickTitle] = useState('');
  const [quickUnitId, setQuickUnitId] = useState<string>('');
  const [quickAssigneeId, setQuickAssigneeId] = useState<string>(String(user.id));
  const [creating, setCreating] = useState(false);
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

  const activeUnits = useMemo(
    () => units.filter((u) => u.isActive && (u.hasAccess || user.globalRole === 'general_artistic_director' || user.globalRole === 'secretary_general')),
    [units, user.globalRole],
  );

  const assignableUsers = useMemo(() => {
    const active = users.filter((u) => u.isActive && u.globalRole !== 'external_collaborator');
    const roleOrder: Record<string, number> = {
      general_artistic_director: 0,
      secretary_general: 1,
      member: 2,
      ensemble_only: 3,
      advisory_board: 4,
    };
    return [...active].sort((a, b) => (roleOrder[a.globalRole] ?? 9) - (roleOrder[b.globalRole] ?? 9) || a.fullName.localeCompare(b.fullName, 'tr'));
  }, [users]);

  useEffect(() => {
    if (!quickUnitId && activeUnits.length > 0 && user.globalRole !== 'general_artistic_director' && user.globalRole !== 'secretary_general') {
      setQuickUnitId(String(activeUnits[0].id));
    }
  }, [activeUnits, quickUnitId, user.globalRole]);

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (quickTitle.trim().length < 2) return;
    setCreating(true);
    try {
      await apiRequest('/tasks', {
        method: 'POST',
        body: {
          title: quickTitle.trim(),
          unitId: quickUnitId ? Number(quickUnitId) : null,
          assigneeId: quickAssigneeId ? Number(quickAssigneeId) : user.id,
          dueDate: data?.todayIstanbul || new Date().toISOString().slice(0, 10),
          status: 'planned',
          priority: 'normal',
        },
      });
      setQuickTitle('');
      await loadOverview();
      onTasksChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Görev eklenemedi.');
    } finally {
      setCreating(false);
    }
  };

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
        <div className="h-12 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 h-72 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
          <div className="lg:col-span-5 h-72 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
        </div>
      </div>
    );
  }

  const persona = data?.persona || dashboardPersona;
  const isAdvisory = persona === 'advisory_board';
  const isEnsemble = persona === 'ensemble_member';
  const isExec = user.globalRole === 'general_artistic_director' || user.globalRole === 'secretary_general';

  const todayTasks = data?.todayTasks || [];
  const myTasks = data?.myTasks || [];
  const upcomingDates = data?.upcomingDates || [];
  const pendingApprovals = data?.pendingApprovals || [];
  const announcements = data?.officialAnnouncements || [];
  const unitsSummary = data?.unitCapacityBreakdown || [];
  const productions = data?.visibleProductions || [];

  const activeTaskList = leftTab === 'today' ? todayTasks : myTasks;

  const formattedToday = data?.todayIstanbul
    ? new Date(`${data.todayIstanbul}T12:00:00`).toLocaleDateString('tr-TR', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '';

  const roleSubtitle = getCompactRoleSubtitle(user, persona, data);

  return (
    <div className="space-y-3.5 cmp-enter">
      {/* Compact Header Row — Zero duplicate role text, zero red overflowing tag */}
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

        {/* Restrained inline KPI counters — no heavy metric cards */}
        <div className="flex flex-wrap items-center gap-3 text-xs shrink-0">
          <button
            type="button"
            onClick={() => onNavigatePath('/tasks')}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#004AC6]/50 transition-colors cursor-pointer cmp-interactive"
          >
            <span className="w-2 h-2 rounded-full bg-indigo-500" />
            <span className="text-slate-500 dark:text-slate-400">Açık</span>
            <span className="font-bold text-slate-900 dark:text-white tabular-nums">{data?.kpis.openTasks ?? 0}</span>
          </button>
          {(data?.kpis.overdueTasks ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => onNavigatePath('/tasks')}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 cursor-pointer cmp-interactive"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Geciken</span>
              <span className="font-bold tabular-nums">{data?.kpis.overdueTasks}</span>
            </button>
          )}
          {isExec && pendingApprovals.length > 0 && (
            <button
              type="button"
              onClick={() => setRightTab('approvals')}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300 cursor-pointer cmp-interactive"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Onay</span>
              <span className="font-bold tabular-nums">{pendingApprovals.length}</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="px-3.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Compact 1-Line Quick Task Bar with Unit + Assignee (supports assigning directly to Pınar Hanım / GAD / team) */}
      {!isAdvisory && !isEnsemble && (
        <form
          onSubmit={handleQuickAdd}
          className="flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 p-2 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="flex items-center gap-2 flex-1 min-w-[200px] px-2">
            <Plus className="w-4 h-4 text-[#004AC6] shrink-0" />
            <input
              type="text"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder="Hızlı görev ekle..."
              className="w-full bg-transparent text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
            />
          </div>
          {activeUnits.length > 0 && (
            <select
              aria-label="Birim"
              value={quickUnitId}
              onChange={(e) => setQuickUnitId(e.target.value)}
              className="h-8 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#004AC6]"
            >
              {isExec && <option value="">Kurum Geneli</option>}
              {activeUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name.replace(' Koordinatörlüğü', '')}
                </option>
              ))}
            </select>
          )}
          {assignableUsers.length > 0 && (
            <select
              aria-label="Atanan kişi"
              value={quickAssigneeId}
              onChange={(e) => setQuickAssigneeId(e.target.value)}
              className="h-8 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 max-w-[200px] focus:outline-none focus:border-[#004AC6]"
            >
              {assignableUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === user.id ? `${u.fullName} (Ben)` : u.fullName}
                  {u.globalRole === 'general_artistic_director'
                    ? ' · GSY'
                    : u.globalRole === 'secretary_general'
                      ? ' · GS'
                      : ''}
                </option>
              ))}
            </select>
          )}
          <button
            type="submit"
            disabled={creating || quickTitle.trim().length < 2}
            className="h-8 px-3.5 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] disabled:opacity-40 text-white text-xs font-semibold shrink-0 cursor-pointer cmp-interactive"
          >
            {creating ? 'Ekleniyor...' : 'Ekle'}
          </button>
        </form>
      )}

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
                  className="text-left p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 hover:border-[#004AC6]/50 transition-colors cursor-pointer cmp-card-lift"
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

      {/* Core 2-Column Workspace — Internally scrollable lists so page fits cleanly above fold */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        {/* Left: Tasks Card (Bugün / Bana Atananlar tabs) */}
        <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 p-4 flex flex-col h-[320px] sm:h-[340px]">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-0.5 rounded-xl">
              <button
                type="button"
                onClick={() => setLeftTab('today')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  leftTab === 'today'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Bugün <span className="ml-1 text-[11px] tabular-nums opacity-75">{todayTasks.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('mine')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  leftTab === 'mine'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Bana Atananlar <span className="ml-1 text-[11px] tabular-nums opacity-75">{myTasks.length}</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => onNavigatePath('/tasks')}
              className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              Tümü <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto mt-2 pr-1">
            {activeTaskList.length === 0 ? (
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
                  const isOverdue = Boolean(task.dueDate && data?.todayIstanbul && task.dueDate.slice(0, 10) < data.todayIstanbul && !isDone);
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
                          {isDone ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <Circle className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigatePath(`/tasks?openTask=${task.id}`)}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <p className={`text-xs font-medium truncate ${isDone ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white group-hover:text-[#004AC6] dark:group-hover:text-blue-400'}`}>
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

        {/* Right: Tabbed Calendar / Announcements / Approvals Card */}
        <section className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 p-4 flex flex-col h-[320px] sm:h-[340px]">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-0.5 rounded-xl">
              <button
                type="button"
                onClick={() => setRightTab('upcoming')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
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
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  rightTab === 'announcements'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Duyuru <span className="ml-0.5 text-[11px] opacity-75 tabular-nums">{announcements.length}</span>
              </button>
              {isExec && (
                <button
                  type="button"
                  onClick={() => setRightTab('approvals')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    rightTab === 'approvals'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Onay <span className="ml-0.5 text-[11px] opacity-75 tabular-nums">{pendingApprovals.length}</span>
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() =>
                onNavigatePath(
                  rightTab === 'upcoming' ? '/calendar' : rightTab === 'announcements' ? '/announcements' : '/secretariat',
                )
              }
              className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              Aç <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto mt-2 pr-1">
            {rightTab === 'upcoming' && (
              upcomingDates.length === 0 ? (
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
              )
            )}

            {rightTab === 'announcements' && (
              announcements.length === 0 ? (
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
              )
            )}

            {rightTab === 'approvals' && (
              pendingApprovals.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-400 py-8">
                  <ShieldCheck className="w-6 h-6 mb-2 text-emerald-500/70" />
                  <p>Bekleyen onay yok.</p>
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
                          </p>
                        </div>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </button>
                    </li>
                  ))}
                </ul>
              )
            )}
          </div>
        </section>
      </div>

      {/* Single-Row Compact 5-Column Unit Status Strip */}
      {unitsSummary.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Birimler
            </h2>
            <button
              type="button"
              onClick={() => onNavigatePath('/governance')}
              className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              Ekip & Birimler <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2.5 cmp-stagger">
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
                    {u.coordinatorName || 'Koordinatör atanmadı'}
                  </p>
                  <div className="mt-2 h-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#004AC6] cmp-poll-bar"
                      style={{ width: `${pct}%` }}
                    />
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
    </div>
  );
}
