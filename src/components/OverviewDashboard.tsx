import { useEffect, useState, useCallback } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { apiRequest, formatIstanbulDate } from '../lib/api.ts';
import {
  ALL_DELEGATED_PERMISSIONS,
  GLOBAL_ROLE_LABELS,
  RESOLUTION_STATUS_LABELS,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  type DashboardPersona,
  type DelegatedPermissionKey,
  type GlobalRole,
  type ResolutionStatus,
  type TaskPriority,
  type TaskStatus,
  type UnitRecord,
} from '../domain/types.ts';
import { RoleBadge } from './ui/CmpUi.tsx';

interface OverviewDashboardProps {
  user: { id: number; fullName: string; globalRole: GlobalRole; title: string };
  dashboardPersona: DashboardPersona;
  onNavigatePath: (path: string, extra?: { taskId?: number; unitId?: number }) => void;
  onQuickCreateTask: () => void;
}

const PERSONA_HEADER: Record<DashboardPersona, { eyebrow: string; title: string }> = {
  general_artistic_director: {
    eyebrow: 'ÇAĞDAŞ MÜZİK PLATFORMU · ÜST YÖNETİM',
    title: 'Genel Sanat Yönetmeni Yönetim Paneli',
  },
  secretary_general: {
    eyebrow: 'GENEL SEKRETERLİK · KURUMSAL KOORDİNASYON',
    title: 'Genel Sekreterlik Operasyon Merkezi',
  },
  unit_coordinator: {
    eyebrow: 'KOORDİNATÖRLÜK YÖNETİMİ · BİRİM LİDERLİĞİ',
    title: 'Koordinatör Çalışma Merkezi',
  },
  unit_responsible: {
    eyebrow: 'BİRİM SORUMLUSU · DEVREDİLEN YETKİ ALANI',
    title: 'Birim Sorumlusu Operasyon Özeti',
  },
  unit_member: {
    eyebrow: 'KURUMSAL ÜYE · GÖREV VE İŞBİRLİĞİ',
    title: 'Çalışma Alanım ve Görevlerim',
  },
  ensemble_member: {
    eyebrow: 'ENSEMBLE CONSENSUS · SANATSAL ÜRETİM',
    title: 'Ensemble Consensus Prodüksiyon Özeti',
  },
  advisory_board: {
    eyebrow: 'DANIŞMA KURULU · KURUMSAL İZLEME',
    title: 'Danışma Kurulu Bilgilendirme Özeti',
  },
};

const PERM_LABEL_MAP = new Map<DelegatedPermissionKey, string>(
  ALL_DELEGATED_PERMISSIONS.map((p) => [p.key, p.label]),
);

export function OverviewDashboard({
  user,
  dashboardPersona,
  onNavigatePath,
  onQuickCreateTask,
}: OverviewDashboardProps) {
  const [overview, setOverview] = useState<any>(null);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyApprovalId, setBusyApprovalId] = useState<number | null>(null);
  const [ackBusyId, setAckBusyId] = useState<number | null>(null);
  const DEFAULT_WIDGET_ORDER = ['kpis', 'bento', 'units', 'announcements', 'governance'] as const;
  const [widgetOrder, setWidgetOrder] = useState<string[]>([...DEFAULT_WIDGET_ORDER]);
  const [draggingWidget, setDraggingWidget] = useState<string | null>(null);
  const [layoutSavedNotice, setLayoutSavedNotice] = useState<string | null>(null);

  const isGAD = user.globalRole === 'general_artistic_director';
  const isSG = user.globalRole === 'secretary_general';
  const isExec = isGAD || isSG;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, ap, layoutRes] = await Promise.all([
        apiRequest<any>('/dashboard/overview'),
        isExec
          ? apiRequest<{ approvals: any[] } | any[]>('/approvals').catch(() => ({ approvals: [] }))
          : Promise.resolve({ approvals: [] }),
        apiRequest<{ layout?: { widgetOrder?: string[] } }>('/settings/dashboard-layout').catch(() => ({})),
      ]);
      setOverview(ov);
      setApprovals(Array.isArray(ap) ? ap : ap.approvals ?? []);
      const savedOrder = (layoutRes as any)?.layout?.widgetOrder;
      if (Array.isArray(savedOrder) && savedOrder.length > 0) {
        const merged = [
          ...savedOrder.filter((id: string) => (DEFAULT_WIDGET_ORDER as readonly string[]).includes(id)),
          ...DEFAULT_WIDGET_ORDER.filter((id) => !savedOrder.includes(id)),
        ];
        setWidgetOrder(merged);
      }
    } catch (err: any) {
      setError(err?.message || 'Genel görünüm verileri alınamadı.');
    } finally {
      setLoading(false);
    }
  }, [isExec]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function persistWidgetOrder(nextOrder: string[]) {
    setWidgetOrder(nextOrder);
    try {
      await apiRequest('/settings/dashboard-layout', {
        method: 'PUT',
        body: { layout: { widgetOrder: nextOrder } },
      });
      setLayoutSavedNotice('Pano düzeni kaydedildi');
      setTimeout(() => setLayoutSavedNotice(null), 2200);
    } catch {
      // Non-blocking save notice
    }
  }

  function moveWidget(widgetId: string, direction: -1 | 1) {
    const idx = widgetOrder.indexOf(widgetId);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= widgetOrder.length) return;
    const next = [...widgetOrder];
    const [removed] = next.splice(idx, 1);
    next.splice(target, 0, removed);
    void persistWidgetOrder(next);
  }

  function handleWidgetDrop(targetId: string) {
    if (!draggingWidget || draggingWidget === targetId) return;
    const next = [...widgetOrder];
    const fromIdx = next.indexOf(draggingWidget);
    const toIdx = next.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setDraggingWidget(null);
    void persistWidgetOrder(next);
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
      <div className="space-y-6 animate-pulse">
        <div className="h-28 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="h-28 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
          <div className="h-28 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
          <div className="h-28 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 h-72 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
          <div className="lg:col-span-5 h-72 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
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

  const kpis = overview.kpis || {};
  const accessibleUnits: (UnitRecord & { blueprint?: { shortTitle: string; accentHex: string; tagline: string } })[] =
    overview.accessibleUnits ?? [];
  const headerMeta = PERSONA_HEADER[dashboardPersona] || PERSONA_HEADER.unit_member;

  const radarChartData = (overview.workloadRadar || []).map((w: any) => ({
    name: w.unitName.replace(' Koordinatörlüğü', ''),
    Açık: w.openTasks,
    Tamamlanan: w.completedTasks,
    Geciken: w.overdueTasks,
  }));

  const pendingApprovals = approvals.filter((a) => a.status === 'submitted' || a.status === 'under_review');
  const officialAnnouncements = overview.officialAnnouncements ?? [];
  const myTasks = overview.myTasks ?? [];
  const openSurveys = overview.openSurveys ?? [];
  const delegatedSummary = overview.delegatedSummary ?? [];
  const coordinatedUnits = overview.coordinatedUnits ?? [];
  const visibleProductions = overview.visibleProductions ?? [];
  const execMetrics = overview.executiveMetrics || {};
  const upcomingBoardMeetings = overview.upcomingBoardMeetings ?? [];
  const unifiedActivityFeed = overview.unifiedActivityFeed ?? [];
  const unitCapacityBreakdown = overview.unitCapacityBreakdown ?? [];

  const kpiCards = isGAD
    ? [
        { label: 'Aktif Koordinatörlük', value: kpis.activeUnits ?? 0, icon: 'account_tree', tone: 'blue' },
        { label: 'Aktif Kurum Üyesi', value: execMetrics.activeMembers ?? 0, icon: 'groups', tone: 'slate' },
        { label: 'Açık Görevler', value: kpis.openTasks ?? 0, icon: 'task_alt', tone: 'slate' },
        { label: 'Tamamlanan Görev', value: kpis.completedTasks ?? 0, icon: 'check_circle', tone: 'emerald' },
        { label: 'Geciken Kayıt', value: kpis.overdueTasks ?? 0, icon: 'schedule', tone: (kpis.overdueTasks ?? 0) > 0 ? 'rose' : 'slate' },
        { label: 'Bekleyen Onay', value: kpis.pendingApprovals ?? 0, icon: 'verified', tone: (kpis.pendingApprovals ?? 0) > 0 ? 'amber' : 'slate' },
        { label: 'Aktif Kararlar', value: kpis.openResolutions ?? 0, icon: 'gavel', tone: 'slate' },
        { label: 'Aktif Projeler', value: execMetrics.activeProjects ?? 0, icon: 'work', tone: 'blue' },
        { label: 'Yaklaşan Etkinlik', value: execMetrics.upcomingEventsCount ?? 0, icon: 'event', tone: 'emerald' },
        { label: 'Ensemble Prodüksiyon', value: execMetrics.activeProductions ?? 0, icon: 'music_note', tone: 'blue' },
        { label: 'Fon & Hibe Takibi', value: execMetrics.fundingOpportunities ?? 0, icon: 'savings', tone: 'emerald' },
        { label: 'Aktif Risk / Destek', value: (execMetrics.openRisks ?? 0) + (execMetrics.openHelpdesk ?? 0), icon: 'shield', tone: ((execMetrics.openRisks ?? 0) > 0 ? 'amber' : 'slate') },
      ]
    : isSG
      ? [
          { label: 'Aktif Koordinatörlük', value: kpis.activeUnits ?? 0, icon: 'account_tree', tone: 'blue' },
          { label: 'Yürütme Kurulu Toplantısı', value: upcomingBoardMeetings.length, icon: 'groups_3', tone: 'blue' },
          { label: 'Aktif Kararlar', value: kpis.openResolutions ?? 0, icon: 'gavel', tone: 'slate' },
          { label: 'Bekleyen Onaylar', value: kpis.pendingApprovals ?? 0, icon: 'verified', tone: (kpis.pendingApprovals ?? 0) > 0 ? 'amber' : 'slate' },
          { label: 'Kurum Açık Görev', value: kpis.openTasks ?? 0, icon: 'task_alt', tone: 'slate' },
          { label: 'Geciken Görevler', value: kpis.overdueTasks ?? 0, icon: 'schedule', tone: (kpis.overdueTasks ?? 0) > 0 ? 'rose' : 'slate' },
          { label: 'Aktif Üye Sayısı', value: execMetrics.activeMembers ?? 0, icon: 'groups', tone: 'emerald' },
          { label: 'Açık Anket / Oylama', value: openSurveys.length, icon: 'poll', tone: 'emerald' },
        ]
      : dashboardPersona === 'ensemble_member'
        ? [
            { label: 'Prodüksiyonlarım', value: kpis.visibleProductions ?? 0, icon: 'music_note', tone: 'blue' },
            { label: 'Görevlerim', value: kpis.myOpenTasks ?? 0, icon: 'task_alt', tone: 'slate' },
            { label: 'Geciken', value: kpis.overdueTasks ?? 0, icon: 'schedule', tone: (kpis.overdueTasks ?? 0) > 0 ? 'rose' : 'slate' },
            { label: 'Açık Anket', value: openSurveys.length, icon: 'poll', tone: 'emerald' },
          ]
        : [
            { label: 'Erişilebilir Birim', value: kpis.accessibleUnits ?? 0, icon: 'account_tree', tone: 'blue' },
            { label: 'Üzerimdeki Görev', value: kpis.myOpenTasks ?? 0, icon: 'assignment_ind', tone: 'slate' },
            { label: 'Kapsam Açık Görev', value: kpis.openTasks ?? 0, icon: 'task_alt', tone: 'emerald' },
            { label: 'Geciken Kayıt', value: kpis.overdueTasks ?? 0, icon: 'schedule', tone: (kpis.overdueTasks ?? 0) > 0 ? 'rose' : 'slate' },
          ];

  return (
    <div className="space-y-6 cmp-enter">
      {/* Greeting Header Card */}
      <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-2xs">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[#004AC6] dark:text-blue-400">
            {headerMeta.eyebrow}
          </p>
          <div className="flex flex-wrap items-center gap-2.5 mt-1">
            <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-[#1A1C1C] dark:text-white">
              {headerMeta.title}
            </h1>
            <RoleBadge globalRole={user.globalRole} />
          </div>
          <p className="text-sm text-[#434655] dark:text-slate-400 mt-1">
            Hoş geldiniz, <strong className="font-semibold text-[#1A1C1C] dark:text-slate-200">{user.fullName}</strong> ·{' '}
            {GLOBAL_ROLE_LABELS[user.globalRole]} ·{' '}
            {formatIstanbulDate(overview.todayIstanbul || new Date().toISOString())}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {layoutSavedNotice && (
            <span className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
              {layoutSavedNotice}
            </span>
          )}
          <button
            type="button"
            onClick={() => void persistWidgetOrder([...DEFAULT_WIDGET_ORDER])}
            className="h-10 px-3 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 text-xs font-medium text-[#434655] dark:text-slate-300 flex items-center gap-1 cursor-pointer"
            title="Pano kart sırasını varsayılana sıfırla"
          >
            <span className="material-symbols-outlined text-[16px]">drag_indicator</span>
            <span className="hidden sm:inline">Düzeni Sıfırla</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigatePath('/connect')}
            className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[17px]">forum</span>
            ÇMP Connect
          </button>
          {(isExec || dashboardPersona === 'unit_coordinator') && (
            <button
              type="button"
              onClick={() => onNavigatePath('/automation')}
              className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[17px] text-[#2563EB]">bolt</span>
              Otomasyon
            </button>
          )}
          {dashboardPersona !== 'advisory_board' && (
            <button
              type="button"
              onClick={onQuickCreateTask}
              className="h-10 px-4 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">add</span>
              Yeni Görev
            </button>
          )}
        </div>
      </section>

      {/* Reorderable Dashboard Widget Stream (Persisted per-user via /api/settings/dashboard-layout) */}
      <div className="space-y-5">
        {widgetOrder.map((widgetId, wIdx) => {
          const widgetLabel =
            widgetId === 'kpis'
              ? 'Temel Göstergeler'
              : widgetId === 'bento'
                ? 'İş Yükü & Öncelikler'
                : widgetId === 'units'
                  ? 'Koordinatörlükler'
                  : widgetId === 'announcements'
                    ? 'Resmi Kurum Duyuruları'
                    : 'Kararlar & Denetim Özeti';

          const isVisible =
            widgetId === 'kpis' ||
            widgetId === 'bento' ||
            (widgetId === 'units' && accessibleUnits.length > 0) ||
            (widgetId === 'announcements' && officialAnnouncements.length > 0) ||
            (widgetId === 'governance' &&
              ((overview.recentResolutions?.length ?? 0) > 0 || (overview.recentAudit?.length ?? 0) > 0));

          if (!isVisible) return null;

          return (
            <div
              key={widgetId}
              draggable
              onDragStart={() => setDraggingWidget(widgetId)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => handleWidgetDrop(widgetId)}
              onDragEnd={() => setDraggingWidget(null)}
              className={`group/widget relative rounded-2xl transition ${
                draggingWidget === widgetId ? 'opacity-60 ring-2 ring-[#004AC6]' : ''
              }`}
            >
              <div className="flex items-center justify-between mb-1.5 px-1">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#434655] cursor-grab active:cursor-grabbing select-none">
                  <span className="material-symbols-outlined text-[15px] text-slate-400">drag_indicator</span>
                  <span>{widgetLabel}</span>
                </div>
                <div className="flex items-center gap-1 opacity-70 group-hover/widget:opacity-100">
                  <button
                    type="button"
                    disabled={wIdx === 0}
                    onClick={() => moveWidget(widgetId, -1)}
                    aria-label={`${widgetLabel} yukarı taşı`}
                    className="px-1.5 py-0.5 text-[11px] rounded border border-[#E8E8E8] bg-white dark:bg-slate-900 dark:border-slate-700 hover:bg-[#F3F3F3] disabled:opacity-30"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={wIdx === widgetOrder.length - 1}
                    onClick={() => moveWidget(widgetId, 1)}
                    aria-label={`${widgetLabel} aşağı taşı`}
                    className="px-1.5 py-0.5 text-[11px] rounded border border-[#E8E8E8] bg-white dark:bg-slate-900 dark:border-slate-700 hover:bg-[#F3F3F3] disabled:opacity-30"
                  >
                    ↓
                  </button>
                </div>
              </div>

              {widgetId === 'kpis' && (
                <div
                  className={`grid grid-cols-2 ${
                    kpiCards.length >= 8
                      ? 'sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6'
                      : 'sm:grid-cols-2 lg:grid-cols-4'
                  } gap-3.5 cmp-stagger`}
                >
                  {kpiCards.map((metric) => (
                    <div
                      key={metric.label}
                      className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 p-4 flex flex-col justify-between gap-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[#434655] dark:text-slate-400 leading-snug">
                          {metric.label}
                        </span>
                        <span
                          className={`material-symbols-outlined text-[19px] shrink-0 ${
                            metric.tone === 'rose'
                              ? 'text-rose-500'
                              : metric.tone === 'amber'
                                ? 'text-amber-500'
                                : metric.tone === 'emerald'
                                  ? 'text-emerald-500'
                                  : 'text-[#004AC6] dark:text-blue-400'
                          }`}
                        >
                          {metric.icon}
                        </span>
                      </div>
                      <p className="text-2xl font-bold tabular-nums text-[#1A1C1C] dark:text-white">
                        {metric.value}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {widgetId === 'bento' && (
                <div className="space-y-5">

      {/* Role-Specific Spotlight Banners */}
      {dashboardPersona === 'unit_coordinator' && coordinatedUnits.length > 0 && (
        <section className="rounded-2xl bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
              AKTİF KOORDİNATÖRLÜK GÖREVİNİZ
            </p>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">{coordinatedUnits[0].unitName}</h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
              Birim modüllerini, özel kanalları, görev dağılımını ve birim sorumlusu yetkilerini yönetin.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigatePath(`/units/${coordinatedUnits[0].unitSlug}`)}
            className="px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1.5 self-start sm:self-auto whitespace-nowrap cursor-pointer"
          >
            <span>Birim Alanına Gir</span>
            <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
          </button>
        </section>
      )}

      {dashboardPersona === 'unit_responsible' && delegatedSummary.length > 0 && (
        <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200/80 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[#2563EB]">verified_user</span>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Devredilen Yetki Kapsamım</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {delegatedSummary.map((d: any) => (
              <div key={d.unitId} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-sm text-slate-900 dark:text-white">{d.unitName}</p>
                  <button
                    type="button"
                    onClick={() => onNavigatePath(`/units/${d.unitSlug}`)}
                    className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                  >
                    Birime Git →
                  </button>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                  {(d.delegatedPermissions || [])
                    .map((k: DelegatedPermissionKey) => PERM_LABEL_MAP.get(k) || k)
                    .join(' · ') || 'Henüz ek operasyonel yetki devredilmedi.'}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Main 12-Col Bento Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left 7 Columns: Workload Radar or My Tasks */}
        {radarChartData.length > 0 && dashboardPersona !== 'ensemble_member' && dashboardPersona !== 'advisory_board' ? (
          <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3 mb-5">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Birim İş Yükü Dağılımı</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Yetki kapsamınızdaki canlı görev kayıtlarının koordinatörlüklere göre durumu
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigatePath('/tasks')}
                className="text-xs font-semibold text-[#2563EB] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer shrink-0"
              >
                Tüm görevler
                <span className="material-symbols-outlined text-[15px]">arrow_outward</span>
              </button>
            </div>

            {radarChartData.every((r: any) => r.Açık === 0 && r.Tamamlanan === 0 && r.Geciken === 0) ? (
              <div className="py-12 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
                <span className="material-symbols-outlined text-3xl text-slate-400">assignment</span>
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300 mt-2">
                  Henüz atanmış birim görevi bulunmuyor
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Yeni görev oluşturduğunuzda canlı koordinatörlük dağılımı burada otomatik olarak güncellenir.
                </p>
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={radarChartData} margin={{ top: 8, right: 8, left: -18, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0C1527',
                        border: 'none',
                        borderRadius: '10px',
                        color: '#fff',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="Açık" fill="#2563EB" radius={[5, 5, 0, 0]} maxBarSize={26} />
                    <Bar dataKey="Tamamlanan" fill="#10B981" radius={[5, 5, 0, 0]} maxBarSize={26} />
                    <Bar dataKey="Geciken" fill="#EF4444" radius={[5, 5, 0, 0]} maxBarSize={26} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>
        ) : (
          <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Üzerimdeki Açık Görevler</h2>
              <button
                type="button"
                onClick={() => onNavigatePath('/tasks')}
                className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
              >
                Görev panosu →
              </button>
            </div>
            {myTasks.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">Üzerinizde açık görev bulunmamaktadır.</div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {myTasks.map((t: any) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onNavigatePath('/tasks', { taskId: t.id })}
                    className="w-full text-left py-3 flex items-center justify-between gap-3 hover:opacity-80 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-mono text-slate-500">
                        {t.code} · {TASK_STATUS_LABELS[t.status as TaskStatus] || t.status} ·{' '}
                        {TASK_PRIORITY_LABELS[t.priority as TaskPriority] || t.priority}
                      </p>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5 truncate">{t.title}</p>
                    </div>
                    <span className="font-mono text-xs text-slate-500 shrink-0">
                      {t.dueDate ? formatIstanbulDate(t.dueDate) : '—'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Right 5 Columns: Dark Featured Institutional / Priority Card (#2F3131) */}
        <section className="lg:col-span-5 rounded-2xl bg-[#2F3131] dark:bg-[#192235] text-white p-5 sm:p-6 flex flex-col justify-between shadow-sm">
          <div>
            {isExec ? (
              <>
                <div className="flex items-center justify-between gap-2 mb-4">
                  <div>
                    <span className="text-[10.5px] font-mono uppercase tracking-wider text-blue-300">
                      ÖNCELİKLİ YÜRÜTME KUYRUĞU
                    </span>
                    <h2 className="text-base font-bold text-white mt-0.5">Üst Yönetim Onayları</h2>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-white/10 font-mono text-xs tabular-nums">
                    {pendingApprovals.length} bekliyor
                  </span>
                </div>

                {pendingApprovals.length === 0 ? (
                  <div className="py-6 text-center rounded-xl bg-white/5 border border-white/10 text-xs text-slate-300">
                    Bekleyen üst yönetim onayı bulunmuyor.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {pendingApprovals.slice(0, 3).map((item) => (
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
                )}
              </>
            ) : dashboardPersona === 'ensemble_member' ? (
              <>
                <span className="text-[10.5px] font-mono uppercase tracking-wider text-blue-300">
                  ENSEMBLE CONSENSUS
                </span>
                <h2 className="text-base font-bold text-white mt-0.5 mb-4">Atandığım Prodüksiyonlar</h2>
                {visibleProductions.length === 0 ? (
                  <p className="text-xs text-slate-300 py-4">Henüz aktif prodüksiyon atamanız bulunmuyor.</p>
                ) : (
                  <div className="space-y-2.5">
                    {visibleProductions.map((p: any) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onNavigatePath('/ensemble')}
                        className="w-full text-left p-3.5 rounded-xl bg-white/8 hover:bg-white/12 border border-white/10 cursor-pointer"
                      >
                        <p className="text-[11px] font-mono text-blue-300">
                          {formatIstanbulDate(p.concertDate)} · {p.venue}
                        </p>
                        <p className="text-sm font-semibold text-white mt-0.5">{p.title}</p>
                      </button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-base font-bold text-white">Açık Anketler & Müsaitlik</h2>
                  <button
                    type="button"
                    onClick={() => onNavigatePath('/surveys')}
                    className="text-xs text-blue-300 hover:underline cursor-pointer"
                  >
                    Tümü
                  </button>
                </div>
                {openSurveys.length === 0 ? (
                  <p className="text-xs text-slate-300 py-4">Şu anda aktif anket bulunmuyor.</p>
                ) : (
                  <div className="space-y-2">
                    {openSurveys.slice(0, 3).map((s: any) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => onNavigatePath('/surveys')}
                        className="w-full text-left p-3 rounded-xl bg-white/8 hover:bg-white/12 flex items-center justify-between gap-2 text-xs cursor-pointer"
                      >
                        <span className="font-medium truncate">{s.title}</span>
                        <span className="font-mono text-blue-300 shrink-0">
                          {s.hasResponded ? 'Yanıtlandı' : 'Yanıtla →'}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-white/15">
            <div className="flex items-center justify-between mb-3">
              <span className="text-[11px] font-mono uppercase tracking-wider text-slate-300">Yaklaşan Takvim</span>
              <button
                type="button"
                onClick={() => onNavigatePath('/calendar')}
                className="text-xs text-blue-300 hover:underline cursor-pointer"
              >
                Takvimi aç →
              </button>
            </div>
            {(overview.upcomingEvents || []).length === 0 ? (
              <p className="text-xs text-slate-400">Yaklaşan kurumsal takvim kaydı bulunmuyor.</p>
            ) : (
              <div className="space-y-2">
                {(overview.upcomingEvents || []).slice(0, 3).map((ev: any) => (
                  <div key={ev.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-slate-100 font-medium">{ev.title}</span>
                    <span className="font-mono text-slate-300 shrink-0">{formatIstanbulDate(ev.startAt)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
                </div>
              )}

      {/* Coordination Units Grid */}
      {widgetId === 'units' && accessibleUnits.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {isExec ? 'Beş Koordinatörlük Çalışma Alanı' : 'Yetkili Olduğum Koordinatörlükler'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Her koordinatörlüğün kendine özgü modül paketi, görev panosu ve birim iletişim kanalı bulunur.
              </p>
            </div>
            {isExec && (
              <button
                type="button"
                onClick={() => onNavigatePath('/governance')}
                className="text-xs font-semibold text-[#2563EB] dark:text-blue-400 hover:underline cursor-pointer"
              >
                Yetki ve atamaları yönet →
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {accessibleUnits.map((unit) => {
              const w = (overview.workloadRadar || []).find((r: any) => r.unitId === unit.id);
              return (
                <div
                  key={unit.id}
                  className="rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200/80 dark:border-slate-800 p-5 flex flex-col justify-between hover:border-blue-300 dark:hover:border-blue-800 transition-colors"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-[10.5px] text-slate-400 truncate">
                          {unit.officialEmail || unit.slug}
                        </p>
                        <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5 leading-snug">
                          {unit.name}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigatePath(`/units/${unit.slug}`)}
                        className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-[#2563EB] dark:text-blue-300 text-xs font-semibold shrink-0 cursor-pointer"
                      >
                        Aç →
                      </button>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 line-clamp-2 leading-relaxed">
                      {unit.description}
                    </p>
                    <dl className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs">
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">Koordinatör</dt>
                        <dd className="font-semibold text-slate-800 dark:text-slate-200 text-right">
                          {unit.coordinator?.userName ?? 'Atama bekleniyor'}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">Birim Sorumlusu</dt>
                        <dd className="font-medium text-slate-700 dark:text-slate-300 text-right">
                          {unit.responsible?.userName ?? 'Atama bekleniyor'}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs font-mono tabular-nums text-slate-500">
                    <span>
                      {unit.memberCount} üye · {w?.openTasks ?? 0} açık
                    </span>
                    <span className={(w?.overdueTasks ?? 0) > 0 ? 'text-rose-600 font-semibold' : ''}>
                      {w?.overdueTasks ?? 0} geciken
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Official Institutional Announcements Band */}
      {widgetId === 'announcements' && officialAnnouncements.length > 0 && (
        <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200/80 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px] text-[#2563EB]">campaign</span>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Resmi Kurum Duyuruları</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigatePath('/announcements')}
              className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
            >
              Tüm duyurular →
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {officialAnnouncements.slice(0, 3).map((ann: any) => (
              <div key={ann.id} className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-mono text-slate-500">
                    {ann.unitName || 'Tüm Kurum'} · {ann.authorName} · {formatIstanbulDate(ann.publishedAt)}
                  </p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">{ann.title}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2">{ann.body}</p>
                </div>
                <div className="shrink-0">
                  {ann.acknowledged ? (
                    <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">✓ Teyit Edildi</span>
                  ) : (
                    <button
                      type="button"
                      disabled={ackBusyId === ann.id}
                      onClick={() => handleAcknowledgeAnnouncement(ann.id)}
                      className="px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 text-xs font-semibold text-[#2563EB] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                    >
                      {ann.requiresAcknowledgement ? 'Okudum & Teyit Et' : 'Okundu İşaretle'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Unified Activity Feed (27.1) + Real Unit Capacity Breakdown (27.5) + Secretary General Board Schedule */}
      {widgetId === 'governance' && (
        <div className="space-y-5">
          {isSG && upcomingBoardMeetings.length > 0 && (
            <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 p-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                    Yürütme Kurulu Toplantı Takvimi
                  </h2>
                  <p className="text-xs text-[#434655] dark:text-slate-400">
                    Her ayın 2. ve 4. Pazartesi · Genel Sekreter başkanlığında tüm birim koordinatörleri
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigatePath('/secretariat')}
                  className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Yürütme Kurulu →
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {upcomingBoardMeetings.slice(0, 3).map((m: any) => (
                  <div
                    key={m.id}
                    className="p-3.5 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800 space-y-1"
                  >
                    <p className="text-[11px] font-mono text-[#004AC6] dark:text-blue-400">
                      {formatIstanbulDate(m.scheduledAt, true)}
                    </p>
                    <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">{m.title}</p>
                    {m.googleMeetUrl && (
                      <a
                        href={m.googleMeetUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                      >
                        <span className="material-symbols-outlined text-[14px]">videocam</span>
                        Google Meet Bağlantısı
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {(unitCapacityBreakdown.length > 0 || unifiedActivityFeed.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {unitCapacityBreakdown.length > 0 && (
                <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 p-5">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                        Birim Kapasite & İş Yükü Analizi
                      </h2>
                      <p className="text-xs text-[#434655] dark:text-slate-400">
                        Üye sayısı, aktif görev ve kişi başına düşen gerçek yük oranı
                      </p>
                    </div>
                  </div>
                  <div className="space-y-3">
                    {unitCapacityBreakdown.map((u: any) => (
                      <div key={u.unitId} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#1A1C1C] dark:text-white truncate">
                            {u.unitName.replace(' Koordinatörlüğü', '')}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-[#434655] dark:text-slate-400 shrink-0">
                            {u.memberCount} üye · {u.openTasks} açık · yük {u.tasksPerMember}/kişi
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#F3F3F3] dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              u.overdueTasks > 0 ? 'bg-rose-500' : 'bg-[#004AC6]'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(8, Math.round((u.completionRate ?? 0) * 100)))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {unifiedActivityFeed.length > 0 && (
                <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                      Birleşik Kurumsal Aktivite Akışı
                    </h2>
                    <span className="font-mono text-[11px] text-[#434655] dark:text-slate-400">Canlı kayıtlar</span>
                  </div>
                  <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800">
                    {unifiedActivityFeed.slice(0, 8).map((act: any, idx: number) => (
                      <button
                        key={`${act.type}-${act.id ?? idx}`}
                        type="button"
                        onClick={() => {
                          if (act.linkPath) onNavigatePath(act.linkPath);
                        }}
                        className="w-full text-left py-2.5 flex items-center justify-between gap-3 hover:opacity-80 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#1A1C1C] dark:text-white truncate">{act.title}</p>
                          <p className="text-[11px] text-[#434655] dark:text-slate-400 truncate">
                            {act.actorName || 'Sistem'} · {act.category || act.type}
                          </p>
                        </div>
                        <span className="font-mono text-[10.5px] text-[#434655]/80 dark:text-slate-400 shrink-0 tabular-nums">
                          {act.timestamp ? formatIstanbulDate(act.timestamp, true) : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      )}

      {/* Resolutions & Recent Audit */}
      {widgetId === 'governance' &&
        ((overview.recentResolutions?.length ?? 0) > 0 || (overview.recentAudit?.length ?? 0) > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {(overview.recentResolutions?.length ?? 0) > 0 && (
            <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200/80 dark:border-slate-800 p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Son Yürütme Kurulu Kararları</h2>
                <button
                  type="button"
                  onClick={() => onNavigatePath('/secretariat')}
                  className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                >
                  Karar defteri →
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {overview.recentResolutions.map((r: any) => (
                  <div key={r.id} className="py-2.5">
                    <div className="flex justify-between text-[11px] font-mono text-slate-500">
                      <span>{r.refCode} · {formatIstanbulDate(r.decisionDate)}</span>
                      <span className="text-[#2563EB]">{RESOLUTION_STATUS_LABELS[r.status as ResolutionStatus] ?? r.status}</span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">{r.decisionText}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {isExec && (overview.recentAudit?.length ?? 0) > 0 && (
            <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200/80 dark:border-slate-800 p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Son Kurumsal İşlem Kayıtları</h2>
                <button
                  type="button"
                  onClick={() => onNavigatePath('/audit')}
                  className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                >
                  Denetim izi →
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {overview.recentAudit.slice(0, 6).map((log: any) => (
                  <div key={log.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="truncate">
                      <span className="font-semibold text-slate-900 dark:text-white">{log.actorName}</span>
                      <span className="text-slate-500"> · {log.action.replace(/[_.]/g, ' ')}</span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400 shrink-0">
                      {formatIstanbulDate(log.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
