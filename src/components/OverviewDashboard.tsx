import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { apiRequest, formatIstanbulDate } from '../lib/api.ts';
import {
  GLOBAL_ROLE_LABELS,
  TASK_PRIORITY_LABELS,
  type DashboardPersona,
  type GlobalRole,
  type TaskPriority,
  type UnitRecord,
} from '../domain/types.ts';
import { RoleBadge } from './ui/CmpUi.tsx';

interface OverviewDashboardProps {
  user: { id: number; fullName: string; globalRole: GlobalRole; title: string };
  dashboardPersona: DashboardPersona;
  units?: (UnitRecord & { hasAccess?: boolean })[];
  onNavigatePath: (path: string, extra?: { taskId?: number; unitId?: number }) => void;
  onTasksChanged?: () => void;
}

export function OverviewDashboard({
  user,
  dashboardPersona,
  units = [],
  onNavigatePath,
  onTasksChanged,
}: OverviewDashboardProps) {
  const [overview, setOverview] = useState<any>(null);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 1-line quick task add state
  const [quickTitle, setQuickTitle] = useState('');
  const [quickUnitId, setQuickUnitId] = useState<string>('');
  const [quickSaving, setQuickSaving] = useState(false);
  const [quickFeedback, setQuickFeedback] = useState<string | null>(null);

  // Action states
  const [completingTaskIds, setCompletingTaskIds] = useState<Record<number, boolean>>({});
  const [busyApprovalId, setBusyApprovalId] = useState<number | null>(null);
  const [ackBusyId, setAckBusyId] = useState<number | null>(null);

  const isGAD = user.globalRole === 'general_artistic_director';
  const isSG = user.globalRole === 'secretary_general';
  const isExec = isGAD || isSG;
  const isAdvisory = dashboardPersona === 'advisory_board';

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, ap] = await Promise.all([
        apiRequest<any>('/dashboard/overview'),
        isExec
          ? apiRequest<{ approvals: any[] } | any[]>('/approvals').catch(() => ({ approvals: [] }))
          : Promise.resolve({ approvals: [] }),
      ]);
      setOverview(ov);
      setApprovals(Array.isArray(ap) ? ap : ap.approvals ?? []);
    } catch (err: any) {
      setError(err?.message || 'Ana sayfa verileri alınamadı.');
    } finally {
      setLoading(false);
    }
  }, [isExec]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const accessibleUnits: (UnitRecord & { hasAccess?: boolean })[] =
    overview?.accessibleUnits ?? units.filter((u) => u.isActive && (u.hasAccess || isExec));

  useEffect(() => {
    if (quickUnitId === '' && accessibleUnits.length > 0 && !isExec) {
      setQuickUnitId(String(accessibleUnits[0].id));
    }
  }, [accessibleUnits, isExec, quickUnitId]);

  async function handleQuickTaskSubmit(e: FormEvent) {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title || quickSaving) return;

    const resolvedUnitId =
      quickUnitId !== ''
        ? Number(quickUnitId)
        : isExec
          ? null
          : accessibleUnits[0]?.id ?? null;

    setQuickSaving(true);
    setQuickFeedback(null);
    try {
      await apiRequest('/tasks', {
        method: 'POST',
        body: {
          title,
          unitId: resolvedUnitId,
          assigneeId: user.id,
          priority: 'normal',
          status: 'planned',
          dueDate: overview?.todayIstanbul || null,
        },
      });
      setQuickTitle('');
      setQuickFeedback('Görev eklendi');
      setTimeout(() => setQuickFeedback(null), 2200);
      await loadData();
      onTasksChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Görev oluşturulamadı.');
    } finally {
      setQuickSaving(false);
    }
  }

  async function handleCompleteTask(taskId: number) {
    if (completingTaskIds[taskId]) return;
    setCompletingTaskIds((prev) => ({ ...prev, [taskId]: true }));
    try {
      await apiRequest(`/tasks/${taskId}`, {
        method: 'PATCH',
        body: { status: 'completed' },
      });
      await loadData();
      onTasksChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Görev tamamlanamadı.');
    } finally {
      setCompletingTaskIds((prev) => ({ ...prev, [taskId]: false }));
    }
  }

  async function handleApprovalDecision(id: number, status: 'approved' | 'revision_requested' | 'rejected') {
    setBusyApprovalId(id);
    try {
      await apiRequest(`/approvals/${id}`, { method: 'PATCH', body: { status } });
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Onay güncellenemedi.');
    } finally {
      setBusyApprovalId(null);
    }
  }

  async function handleAcknowledgeAnnouncement(id: number) {
    setAckBusyId(id);
    try {
      await apiRequest(`/announcements/${id}/acknowledge`, { method: 'POST' });
      await loadData();
    } finally {
      setAckBusyId(null);
    }
  }

  if (loading && !overview) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="h-28 rounded-2xl bg-[#EFECE4] dark:bg-slate-800/60" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 h-72 rounded-2xl bg-[#EFECE4] dark:bg-slate-800/60" />
          <div className="lg:col-span-5 h-72 rounded-2xl bg-[#EFECE4] dark:bg-slate-800/60" />
        </div>
      </div>
    );
  }

  if (error && !overview) {
    return (
      <div className="p-6 rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-700 dark:text-rose-300">
        {error}
      </div>
    );
  }

  const todayTasks: any[] = overview?.todayTasks ?? [];
  const myTasks: any[] = overview?.myTasks ?? [];
  const upcomingDates: any[] = overview?.upcomingDates ?? [];
  const pendingApprovals = approvals.filter((a) => a.status === 'submitted' || a.status === 'under_review');
  const unreadAnnouncements = (overview?.officialAnnouncements ?? []).filter((a: any) => !a.acknowledged);
  const unitCapacityBreakdown: any[] = overview?.unitCapacityBreakdown ?? [];

  const todayTaskIds = new Set(todayTasks.map((t) => t.id));
  const assignedOutsideToday = myTasks.filter((t) => !todayTaskIds.has(t.id));

  return (
    <div className="space-y-6 cmp-enter">
      {/* Clean Editorial Header + 1-Line Inline Task Quick Add */}
      <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1C1C] dark:text-white">
                Merhaba, {user.fullName}
              </h1>
              <RoleBadge globalRole={user.globalRole} />
            </div>
            <p className="text-xs sm:text-sm text-[#4A4E5A] dark:text-slate-400 mt-1">
              {user.title || GLOBAL_ROLE_LABELS[user.globalRole]} ·{' '}
              {formatIstanbulDate(overview?.todayIstanbul || new Date().toISOString())}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigatePath('/tasks')}
              className="h-9 px-3.5 rounded-xl border border-[#E5E1D8] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F7F5F0] dark:hover:bg-slate-800 text-xs font-semibold text-[#1A1C1C] dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px] text-[#004AC6]">task_alt</span>
              Tüm İşler
            </button>
            <button
              type="button"
              onClick={() => onNavigatePath('/calendar')}
              className="h-9 px-3.5 rounded-xl border border-[#E5E1D8] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F7F5F0] dark:hover:bg-slate-800 text-xs font-semibold text-[#1A1C1C] dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px] text-[#004AC6]">calendar_month</span>
              Takvim
            </button>
          </div>
        </div>

        {!isAdvisory && (
          <form
            onSubmit={handleQuickTaskSubmit}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-[#E5E1D8] dark:border-slate-800"
          >
            <div className="flex-1 flex items-center gap-2 px-3.5 h-10 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E5E1D8] dark:border-slate-700 focus-within:border-[#004AC6]">
              <span className="material-symbols-outlined text-[18px] text-[#004AC6] shrink-0">add_task</span>
              <input
                type="text"
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="Bugün yapılacak hızlı bir görev ekleyin (Enter ile kaydedin)..."
                aria-label="Hızlı görev ekle"
                className="flex-1 bg-transparent text-sm text-[#1A1C1C] dark:text-white placeholder:text-[#4A4E5A]/70 focus:outline-none"
              />
            </div>

            {accessibleUnits.length > 1 && (
              <select
                value={quickUnitId}
                onChange={(e) => setQuickUnitId(e.target.value)}
                aria-label="Görev birimi"
                className="h-10 px-3 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E5E1D8] dark:border-slate-700 text-xs font-medium text-[#1A1C1C] dark:text-slate-200"
              >
                {isExec && <option value="">Kurum Geneli</option>}
                {accessibleUnits.map((u) => (
                  <option key={u.id} value={String(u.id)}>
                    {u.name.replace(' Koordinatörlüğü', '')}
                  </option>
                ))}
              </select>
            )}

            <button
              type="submit"
              disabled={quickSaving || !quickTitle.trim()}
              className="h-10 px-4 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] disabled:opacity-45 text-white text-xs font-semibold shrink-0 cursor-pointer transition-colors"
            >
              {quickSaving ? 'Ekleniyor...' : 'Hızlı Ekle'}
            </button>

            {quickFeedback && (
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 px-2 self-center">
                ✓ {quickFeedback}
              </span>
            )}
          </form>
        )}

        {error && (
          <div role="alert" className="text-xs text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}
      </section>

      {/* Main 2-Column Daily Work Surface */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left 7 Cols: Today's Tasks + Assigned to Me */}
        <div className="lg:col-span-7 space-y-5">
          {/* Bugün Yapılacaklarım */}
          <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-800 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                  Bugün Yapılacaklarım
                </h2>
                <p className="text-xs text-[#4A4E5A] dark:text-slate-400 mt-0.5">
                  Termin tarihi bugün/geçmiş veya öncelikli işleriniz · Kutucuğa basarak tek tıkla tamamlayın
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigatePath('/tasks')}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer shrink-0"
              >
                İşler →
              </button>
            </div>

            {todayTasks.length === 0 ? (
              <div className="py-7 text-center rounded-xl border border-dashed border-[#E5E1D8] dark:border-slate-800 text-xs text-[#4A4E5A] dark:text-slate-400">
                Bugün için bekleyen acil işiniz yok. Yukarıdan yeni bir görev ekleyebilirsiniz.
              </div>
            ) : (
              <ul className="divide-y divide-[#E5E1D8] dark:divide-slate-800">
                {todayTasks.map((t) => {
                  const isOverdue = t.dueDate && String(t.dueDate).slice(0, 10) < (overview?.todayIstanbul || '');
                  const busy = Boolean(completingTaskIds[t.id]);
                  return (
                    <li key={t.id} className="py-3 first:pt-1 last:pb-1 flex items-center gap-3">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCompleteTask(t.id)}
                        aria-label={`${t.title} görevini tamamlandı işaretle`}
                        title="Tamamlandı olarak işaretle"
                        className="h-5 w-5 rounded-md border-2 border-[#004AC6]/60 hover:border-[#004AC6] hover:bg-[#004AC6]/10 flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40"
                      >
                        {busy && <span className="h-2.5 w-2.5 rounded-xs bg-[#004AC6] animate-pulse" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => onNavigatePath('/tasks', { taskId: t.id })}
                        className="flex-1 min-w-0 text-left flex items-center justify-between gap-3 hover:opacity-80 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white truncate">
                            {t.title}
                          </p>
                          <p className="text-[11px] text-[#4A4E5A] dark:text-slate-400 truncate mt-0.5">
                            {t.unitName ? t.unitName.replace(' Koordinatörlüğü', '') : 'Kurum Geneli'} ·{' '}
                            {TASK_PRIORITY_LABELS[t.priority as TaskPriority] || t.priority}
                          </p>
                        </div>
                        <span
                          className={`font-mono text-xs shrink-0 tabular-nums ${
                            isOverdue
                              ? 'text-rose-600 dark:text-rose-400 font-semibold'
                              : 'text-[#4A4E5A] dark:text-slate-400'
                          }`}
                        >
                          {t.dueDate ? formatIstanbulDate(t.dueDate) : 'Bugün'}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Bana Atanan İşler */}
          <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-800 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                Bana Atanan Diğer İşler
              </h2>
              <span className="text-xs font-mono text-[#4A4E5A] dark:text-slate-400 tabular-nums">
                {assignedOutsideToday.length} açık
              </span>
            </div>

            {assignedOutsideToday.length === 0 ? (
              <p className="text-xs text-[#4A4E5A] dark:text-slate-400 py-3">
                Yukarıdaki liste dışında üzerinize atanmış açık görev bulunmuyor.
              </p>
            ) : (
              <ul className="divide-y divide-[#E5E1D8] dark:divide-slate-800">
                {assignedOutsideToday.slice(0, 6).map((t) => {
                  const busy = Boolean(completingTaskIds[t.id]);
                  return (
                    <li key={t.id} className="py-2.5 flex items-center gap-3">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCompleteTask(t.id)}
                        aria-label={`${t.title} görevini tamamlandı işaretle`}
                        title="Tamamlandı olarak işaretle"
                        className="h-5 w-5 rounded-md border border-[#4A4E5A]/45 hover:border-[#004AC6] hover:bg-[#004AC6]/10 flex items-center justify-center shrink-0 cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() => onNavigatePath('/tasks', { taskId: t.id })}
                        className="flex-1 min-w-0 text-left flex items-center justify-between gap-3 hover:opacity-80 cursor-pointer"
                      >
                        <span className="text-sm font-medium text-[#1A1C1C] dark:text-slate-100 truncate">
                          {t.title}
                        </span>
                        <span className="font-mono text-xs text-[#4A4E5A] dark:text-slate-400 shrink-0 tabular-nums">
                          {t.dueDate ? formatIstanbulDate(t.dueDate) : 'Tarihsiz'}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Right 5 Cols: Conditional Pending Approvals + Upcoming Dates + Unread Announcements */}
        <div className="lg:col-span-5 space-y-5">
          {isExec && pendingApprovals.length > 0 && (
            <section className="rounded-2xl bg-[#1A202C] dark:bg-[#192235] text-white p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-white">Bekleyen Onaylar</h2>
                <span className="px-2.5 py-0.5 rounded-lg bg-white/15 font-mono text-xs tabular-nums">
                  {pendingApprovals.length}
                </span>
              </div>
              <div className="space-y-2.5">
                {pendingApprovals.slice(0, 4).map((item) => (
                  <div key={item.id} className="p-3.5 rounded-xl bg-white/8 border border-white/10 space-y-2">
                    <p className="text-[11px] font-mono uppercase text-amber-300">
                      {item.category} {item.unitName ? `· ${item.unitName}` : ''}
                    </p>
                    <p className="text-sm font-semibold text-white">{item.title}</p>
                    {isGAD && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busyApprovalId === item.id}
                          onClick={() => handleApprovalDecision(item.id, 'approved')}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                        >
                          Onayla
                        </button>
                        <button
                          type="button"
                          disabled={busyApprovalId === item.id}
                          onClick={() => handleApprovalDecision(item.id, 'revision_requested')}
                          className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-medium cursor-pointer"
                        >
                          Revizyon
                        </button>
                        <button
                          type="button"
                          disabled={busyApprovalId === item.id}
                          onClick={() => handleApprovalDecision(item.id, 'rejected')}
                          className="px-2.5 py-1 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 text-rose-200 text-xs font-medium cursor-pointer"
                        >
                          Reddet
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Yaklaşan Tarihler */}
          <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-800 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">Yaklaşan Tarihler</h2>
              <button
                type="button"
                onClick={() => onNavigatePath('/calendar')}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
              >
                Takvimi Aç →
              </button>
            </div>

            {upcomingDates.length === 0 ? (
              <p className="text-xs text-[#4A4E5A] dark:text-slate-400 py-4">
                Yaklaşan takvim kaydı veya termin tarihi bulunmuyor.
              </p>
            ) : (
              <div className="divide-y divide-[#E5E1D8] dark:divide-slate-800">
                {upcomingDates.slice(0, 6).map((item: any) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      onNavigatePath(item.path || '/calendar', item.taskId ? { taskId: item.taskId } : undefined)
                    }
                    className="w-full text-left py-2.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3 hover:opacity-80 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#1A1C1C] dark:text-white truncate">{item.title}</p>
                      <p className="text-[11px] text-[#4A4E5A] dark:text-slate-400 truncate">{item.subtitle}</p>
                    </div>
                    <span className="font-mono text-xs text-[#004AC6] dark:text-blue-400 shrink-0 tabular-nums">
                      {formatIstanbulDate(item.date)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Unread Announcements (conditional) */}
          {unreadAnnouncements.length > 0 && (
            <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-800 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">Resmi Duyurular</h2>
                <button
                  type="button"
                  onClick={() => onNavigatePath('/announcements')}
                  className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Tümü →
                </button>
              </div>
              <div className="space-y-3">
                {unreadAnnouncements.slice(0, 2).map((ann: any) => (
                  <div key={ann.id} className="p-3 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 space-y-1.5">
                    <p className="text-xs font-semibold text-[#1A1C1C] dark:text-white">{ann.title}</p>
                    <p className="text-xs text-[#4A4E5A] dark:text-slate-400 line-clamp-2">{ann.body}</p>
                    <button
                      type="button"
                      disabled={ackBusyId === ann.id}
                      onClick={() => void handleAcknowledgeAnnouncement(ann.id)}
                      className="text-[11px] font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      {ann.requiresAcknowledgement ? 'Okudum & Teyit Et' : 'Okundu İşaretle'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Calm Unit Progress List for Execs */}
      {isExec && unitCapacityBreakdown.length > 0 && (
        <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-800 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">Birim Durumu</h2>
              <p className="text-xs text-[#4A4E5A] dark:text-slate-400 mt-0.5">
                Koordinatörlüklerin mevcut görev ilerlemesi ve açık iş yoğunluğu
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigatePath('/governance')}
              className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer shrink-0"
            >
              Ekip & Birimler →
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {unitCapacityBreakdown.map((u) => {
              const total = (u.openTasks ?? 0) + (u.completedTasks ?? 0);
              const pct = total > 0 ? Math.round(((u.completedTasks ?? 0) / total) * 100) : 0;
              return (
                <button
                  key={u.unitId}
                  type="button"
                  onClick={() => onNavigatePath(`/units/${u.unitSlug}`)}
                  className="text-left p-4 rounded-xl bg-[#F7F5F0]/70 dark:bg-slate-900 border border-[#E5E1D8] dark:border-slate-800 hover:border-[#004AC6]/50 transition-colors space-y-2.5 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white leading-snug">
                      {u.unitName.replace(' Koordinatörlüğü', '')}
                    </p>
                    <span className="font-mono text-xs font-semibold text-[#004AC6] dark:text-blue-400 tabular-nums shrink-0">
                      %{pct}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#E5E1D8] dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#004AC6] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#4A4E5A] dark:text-slate-400 tabular-nums">
                    <span>{u.openTasks ?? 0} açık · {u.completedTasks ?? 0} bitti</span>
                    <span className={(u.overdueTasks ?? 0) > 0 ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''}>
                      {u.overdueTasks ?? 0} geciken
                    </span>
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
