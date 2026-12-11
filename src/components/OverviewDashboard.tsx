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

const PERSONA_HEADER: Record<DashboardPersona, { eyebrow: string; title: string; guide: string }> = {
  general_artistic_director: {
    eyebrow: 'ÇAĞDAŞ MÜZİK PLATFORMU · ÜST YÖNETİM',
    title: 'Genel Sanat Yönetmeni Yönetim Paneli',
    guide: 'Bekleyen onayları, geciken görevleri ve tüm koordinatörlüklerin güncel durumunu tek ekrandan takip edin.',
  },
  secretary_general: {
    eyebrow: 'GENEL SEKRETERLİK · KURUMSAL KOORDİNASYON',
    title: 'Genel Sekreterlik Operasyon Merkezi',
    guide: 'Yürütme Kurulu toplantıları, birimler arası görev akışı ve günlük kurumsal işleyişi yönetin.',
  },
  unit_coordinator: {
    eyebrow: 'KOORDİNATÖRLÜK YÖNETİMİ · BİRİM LİDERLİĞİ',
    title: 'Koordinatör Çalışma Merkezi',
    guide: 'Sorumlu olduğunuz birimin açık görevlerini, toplantılarını ve ekip kapasitesini buradan yönlendirin.',
  },
  unit_responsible: {
    eyebrow: 'BİRİM SORUMLUSU · DEVREDİLEN YETKİ ALANI',
    title: 'Birim Sorumlusu Operasyon Özeti',
    guide: 'Size devredilen yetkiler kapsamındaki görevleri, takvim kayıtlarını ve birim süreçlerini takip edin.',
  },
  unit_member: {
    eyebrow: 'KURUMSAL ÜYE · GÖREV VE İŞBİRLİĞİ',
    title: 'Çalışma Alanım ve Görevlerim',
    guide: 'Bugün yapmanız gereken işleri, yaklaşan takvim kayıtlarını ve kurumsal duyuruları buradan görebilirsiniz.',
  },
  ensemble_member: {
    eyebrow: 'ENSEMBLE CONSENSUS · SANATSAL ÜRETİM',
    title: 'Ensemble Consensus Prodüksiyon Özeti',
    guide: 'Atandığınız prodüksiyonları, prova tarihlerini, partisyon durumlarını ve açık görevlerinizi takip edin.',
  },
  advisory_board: {
    eyebrow: 'DANIŞMA KURULU · KURUMSAL İZLEME',
    title: 'Danışma Kurulu Bilgilendirme Özeti',
    guide: 'Kurumsal ilerlemeyi, sezon takvimini ve resmi kurul duyurularını buradan izleyebilirsiniz.',
  },
};

const PERM_LABEL_MAP = new Map<DelegatedPermissionKey, string>(
  ALL_DELEGATED_PERMISSIONS.map((p) => [p.key, p.label]),
);

const DEFAULT_WIDGET_ORDER = ['kpis', 'bento', 'units', 'announcements', 'governance'] as const;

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
  const [widgetOrder, setWidgetOrder] = useState<string[]>([...DEFAULT_WIDGET_ORDER]);
  const [draggingWidget, setDraggingWidget] = useState<string | null>(null);
  const [layoutSavedNotice, setLayoutSavedNotice] = useState<string | null>(null);
  const [showCustomizeOrder, setShowCustomizeOrder] = useState(false);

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
      setLayoutSavedNotice('Pano sırası kaydedildi');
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
      <div className="space-y-5 animate-pulse">
        <div className="h-32 rounded-2xl bg-[#EFECE4] dark:bg-slate-800/60" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="h-24 rounded-2xl bg-[#EFECE4] dark:bg-slate-800/60" />
          <div className="h-24 rounded-2xl bg-[#EFECE4] dark:bg-slate-800/60" />
          <div className="h-24 rounded-2xl bg-[#EFECE4] dark:bg-slate-800/60" />
          <div className="h-24 rounded-2xl bg-[#EFECE4] dark:bg-slate-800/60" />
        </div>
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
  const overdueList = overview.overdueList ?? [];
  const upcomingEvents = overview.upcomingEvents ?? [];
  const openSurveys = overview.openSurveys ?? [];
  const delegatedSummary = overview.delegatedSummary ?? [];
  const coordinatedUnits = overview.coordinatedUnits ?? [];
  const visibleProductions = overview.visibleProductions ?? [];
  const execMetrics = overview.executiveMetrics || {};
  const upcomingBoardMeetings = overview.upcomingBoardMeetings ?? [];
  const unifiedActivityFeed = overview.unifiedActivityFeed ?? [];
  const unitCapacityBreakdown = overview.unitCapacityBreakdown ?? [];

  // Concise 4-metric strip (role-differentiated without 12-card clutter)
  const kpiCards = isGAD
    ? [
        {
          label: 'Üzerimdeki Açık Görev',
          value: kpis.myOpenTasks ?? 0,
          hint: `${kpis.openTasks ?? 0} kurum geneli açık`,
          icon: 'assignment_ind',
          tone: 'blue',
          path: '/tasks',
        },
        {
          label: 'Bekleyen Onay',
          value: kpis.pendingApprovals ?? 0,
          hint: `${kpis.openResolutions ?? 0} aktif kurul kararı`,
          icon: 'verified',
          tone: (kpis.pendingApprovals ?? 0) > 0 ? 'amber' : 'emerald',
          path: '/secretariat',
        },
        {
          label: 'Geciken Kayıt',
          value: kpis.overdueTasks ?? 0,
          hint: `${kpis.completedTasks ?? 0} tamamlanan görev`,
          icon: 'schedule',
          tone: (kpis.overdueTasks ?? 0) > 0 ? 'rose' : 'emerald',
          path: '/tasks',
        },
        {
          label: 'Aktif Proje & Etkinlik',
          value: (execMetrics.activeProjects ?? 0) + (execMetrics.upcomingConcertsAndEvents ?? 0),
          hint: `${kpis.activeUnits ?? 0} aktif koordinatörlük`,
          icon: 'timeline',
          tone: 'blue',
          path: '/timeline',
        },
      ]
    : isSG
      ? [
          {
            label: 'Üzerimdeki Açık Görev',
            value: kpis.myOpenTasks ?? 0,
            hint: `${kpis.openTasks ?? 0} kurum geneli açık`,
            icon: 'assignment_ind',
            tone: 'blue',
            path: '/tasks',
          },
          {
            label: 'Geciken Kayıt',
            value: kpis.overdueTasks ?? 0,
            hint: `${kpis.pendingApprovals ?? 0} onay bekliyor`,
            icon: 'schedule',
            tone: (kpis.overdueTasks ?? 0) > 0 ? 'rose' : 'emerald',
            path: '/tasks',
          },
          {
            label: 'Yürütme Kurulu',
            value: upcomingBoardMeetings.length,
            hint: `${kpis.openResolutions ?? 0} aktif karar`,
            icon: 'gavel',
            tone: 'blue',
            path: '/secretariat',
          },
          {
            label: 'Yaklaşan Takvim',
            value: upcomingEvents.length,
            hint: `${openSurveys.length} açık anket`,
            icon: 'calendar_month',
            tone: 'emerald',
            path: '/calendar',
          },
        ]
      : dashboardPersona === 'ensemble_member'
        ? [
            {
              label: 'Prodüksiyonlarım',
              value: kpis.visibleProductions ?? 0,
              hint: 'Aktif sanat üretimi',
              icon: 'music_note',
              tone: 'blue',
              path: '/ensemble',
            },
            {
              label: 'Üzerimdeki Görev',
              value: kpis.myOpenTasks ?? 0,
              hint: 'Atanmış sorumluluk',
              icon: 'task_alt',
              tone: 'blue',
              path: '/tasks',
            },
            {
              label: 'Geciken Kayıt',
              value: kpis.overdueTasks ?? 0,
              hint: 'Acil takip gereken',
              icon: 'schedule',
              tone: (kpis.overdueTasks ?? 0) > 0 ? 'rose' : 'emerald',
              path: '/tasks',
            },
            {
              label: 'Yaklaşan Prova / Takvim',
              value: upcomingEvents.length,
              hint: `${openSurveys.length} açık anket`,
              icon: 'calendar_month',
              tone: 'emerald',
              path: '/calendar',
            },
          ]
        : dashboardPersona === 'unit_coordinator'
          ? [
              {
                label: 'Üzerimdeki Açık Görev',
                value: kpis.myOpenTasks ?? 0,
                hint: 'Kişisel görev sıram',
                icon: 'assignment_ind',
                tone: 'blue',
                path: '/tasks',
              },
              {
                label: 'Birim Açık Görev',
                value: kpis.openTasks ?? 0,
                hint: `${kpis.accessibleUnits ?? 0} yetkili birim`,
                icon: 'task_alt',
                tone: 'blue',
                path: '/tasks',
              },
              {
                label: 'Geciken Kayıt',
                value: kpis.overdueTasks ?? 0,
                hint: 'Öncelikli inceleme',
                icon: 'schedule',
                tone: (kpis.overdueTasks ?? 0) > 0 ? 'rose' : 'emerald',
                path: '/tasks',
              },
              {
                label: 'Yaklaşan Etkinlik & Toplantı',
                value: upcomingEvents.length,
                hint: 'Kurumsal ve birim takvimi',
                icon: 'calendar_month',
                tone: 'emerald',
                path: '/calendar',
              },
            ]
          : [
              {
                label: 'Üzerimdeki Açık Görev',
                value: kpis.myOpenTasks ?? 0,
                hint: `${kpis.openTasks ?? 0} kapsam içi görev`,
                icon: 'assignment_ind',
                tone: 'blue',
                path: '/tasks',
              },
              {
                label: 'Geciken Kayıt',
                value: kpis.overdueTasks ?? 0,
                hint: 'Termin tarihi geçen',
                icon: 'schedule',
                tone: (kpis.overdueTasks ?? 0) > 0 ? 'rose' : 'emerald',
                path: '/tasks',
              },
              {
                label: 'Yaklaşan Takvim',
                value: upcomingEvents.length,
                hint: 'Toplantı ve etkinlikler',
                icon: 'calendar_month',
                tone: 'blue',
                path: '/calendar',
              },
              {
                label: 'Yetkili Birimler',
                value: kpis.accessibleUnits ?? 0,
                hint: `${officialAnnouncements.filter((a: any) => !a.acknowledged).length} okunmamış duyuru`,
                icon: 'account_tree',
                tone: 'emerald',
                path: '/timeline',
              },
            ];

  // Build identity/authority summary chips from actual leadership & membership
  const authorityBadges: { label: string; path?: string; tone: 'blue' | 'amber' | 'neutral' }[] = [];
  for (const cu of coordinatedUnits) {
    authorityBadges.push({
      label: `Koordinatör: ${cu.unitName.replace(' Koordinatörlüğü', '')}`,
      path: `/units/${cu.unitSlug}`,
      tone: 'blue',
    });
  }
  for (const du of delegatedSummary) {
    const count = (du.delegatedPermissions || []).length;
    authorityBadges.push({
      label: `Birim Sorumlusu: ${du.unitName.replace(' Koordinatörlüğü', '')} (${count} yetki)`,
      path: `/units/${du.unitSlug}`,
      tone: 'amber',
    });
  }
  for (const u of accessibleUnits) {
    const alreadyListed =
      coordinatedUnits.some((c: any) => c.unitId === u.id) ||
      delegatedSummary.some((d: any) => d.unitId === u.id);
    if (!alreadyListed) {
      authorityBadges.push({
        label: u.name.replace(' Koordinatörlüğü', ''),
        path: `/units/${u.slug}`,
        tone: 'neutral',
      });
    }
  }

  return (
    <div className="space-y-6 cmp-enter">
      {/* Identity & Authority Summary Card */}
      <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[#004AC6] dark:text-blue-400">
              {headerMeta.eyebrow}
            </p>
            <div className="flex flex-wrap items-center gap-2.5 mt-1">
              <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-[#1A1C1C] dark:text-white">
                {headerMeta.title}
              </h1>
              <RoleBadge globalRole={user.globalRole} />
            </div>
            <p className="text-sm text-[#4A4E5A] dark:text-slate-300 mt-1">
              Hoş geldiniz, <strong className="font-semibold text-[#1A1C1C] dark:text-white">{user.fullName}</strong> ·{' '}
              {user.title || GLOBAL_ROLE_LABELS[user.globalRole]} ·{' '}
              {formatIstanbulDate(overview.todayIstanbul || new Date().toISOString())}
            </p>
            <p className="text-xs text-[#4A4E5A] dark:text-slate-400 mt-1 leading-relaxed">
              {headerMeta.guide}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {layoutSavedNotice && (
              <span className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                {layoutSavedNotice}
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowCustomizeOrder((v) => !v)}
              className="h-9 px-3 rounded-xl border border-[#E5E1D8] dark:border-slate-700 bg-[#F7F5F0] dark:bg-slate-900 hover:bg-[#EFECE4] dark:hover:bg-slate-800 text-xs font-medium text-[#4A4E5A] dark:text-slate-300 flex items-center gap-1.5 cursor-pointer"
              title="Pano kart sıralamasını düzenle"
            >
              <span className="material-symbols-outlined text-[16px]">tune</span>
              <span className="hidden sm:inline">{showCustomizeOrder ? 'Düzeni Kapat' : 'Görünüm Sırası'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigatePath('/timeline')}
              className="h-9 px-3.5 rounded-xl border border-[#E5E1D8] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F7F5F0] dark:hover:bg-slate-800 text-xs font-semibold text-[#1A1C1C] dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px] text-[#004AC6]">timeline</span>
              Kurumsal İlerleme
            </button>
            <button
              type="button"
              onClick={() => onNavigatePath('/calendar')}
              className="h-9 px-3.5 rounded-xl border border-[#E5E1D8] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F7F5F0] dark:hover:bg-slate-800 text-xs font-semibold text-[#1A1C1C] dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px] text-[#004AC6]">calendar_month</span>
              Takvim
            </button>
            {dashboardPersona !== 'advisory_board' && (
              <button
                type="button"
                onClick={() => onNavigatePath('/connect')}
                className="h-9 px-3.5 rounded-xl border border-[#E5E1D8] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F7F5F0] dark:hover:bg-slate-800 text-xs font-semibold text-[#1A1C1C] dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px] text-[#004AC6]">forum</span>
                ÇMP Connect
              </button>
            )}
            {dashboardPersona === 'unit_coordinator' && coordinatedUnits[0] && (
              <button
                type="button"
                onClick={() => onNavigatePath(`/units/${coordinatedUnits[0].unitSlug}`)}
                className="h-9 px-3.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 hover:bg-blue-100/70 text-xs font-semibold text-[#004AC6] dark:text-blue-300 flex items-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">domain</span>
                Birim Alanım
              </button>
            )}
            {dashboardPersona !== 'advisory_board' && (
              <button
                type="button"
                onClick={onQuickCreateTask}
                className="h-9 px-4 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <span className="material-symbols-outlined text-[17px]">add</span>
                Yeni Görev
              </button>
            )}
          </div>
        </div>

        {/* Active unit memberships & delegated summary strip */}
        {authorityBadges.length > 0 && (
          <div className="pt-3 border-t border-[#E5E1D8] dark:border-slate-800 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#4A4E5A] dark:text-slate-400 mr-1">
              Yetki & Birimlerim:
            </span>
            {authorityBadges.slice(0, 8).map((b, i) => (
              <button
                key={`${b.label}-${i}`}
                type="button"
                onClick={() => b.path && onNavigatePath(b.path)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                  b.tone === 'blue'
                    ? 'border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-[#004AC6] dark:text-blue-300'
                    : b.tone === 'amber'
                      ? 'border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                      : 'border-[#E5E1D8] dark:border-slate-700 bg-[#F7F5F0] dark:bg-slate-900 text-[#4A4E5A] dark:text-slate-300'
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>
        )}
      </section>

      {showCustomizeOrder && (
        <div className="rounded-2xl bg-[#EFECE4]/70 dark:bg-slate-900/70 border border-[#E5E1D8] dark:border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-[#4A4E5A] dark:text-slate-300">
            Bölüm başlıklarındaki okları kullanarak veya sürükleyerek pano sırasını özelleştirebilirsiniz.
          </span>
          <button
            type="button"
            onClick={() => void persistWidgetOrder([...DEFAULT_WIDGET_ORDER])}
            className="px-3 py-1.5 rounded-lg border border-[#E5E1D8] dark:border-slate-700 bg-white dark:bg-slate-800 text-[#1A1C1C] dark:text-white font-medium cursor-pointer"
          >
            Varsayılana Sıfırla
          </button>
        </div>
      )}

      {/* Reorderable Dashboard Stream */}
      <div className="space-y-5">
        {widgetOrder.map((widgetId, wIdx) => {
          const widgetLabel =
            widgetId === 'kpis'
              ? 'Temel Durum Göstergeleri'
              : widgetId === 'bento'
                ? 'Öncelikli Görevler, Onaylar ve Takvim'
                : widgetId === 'units'
                  ? 'Koordinatörlükler ve Kapasite'
                  : widgetId === 'announcements'
                    ? 'Resmi Kurum Duyuruları'
                    : 'Kararlar ve Kurumsal Aktivite';

          const isVisible =
            widgetId === 'kpis' ||
            widgetId === 'bento' ||
            (widgetId === 'units' && accessibleUnits.length > 0) ||
            (widgetId === 'announcements' && officialAnnouncements.length > 0) ||
            (widgetId === 'governance' &&
              ((overview.recentResolutions?.length ?? 0) > 0 ||
                (overview.recentAudit?.length ?? 0) > 0 ||
                unifiedActivityFeed.length > 0 ||
                (isSG && upcomingBoardMeetings.length > 0)));

          if (!isVisible) return null;

          return (
            <div
              key={widgetId}
              draggable={showCustomizeOrder}
              onDragStart={() => showCustomizeOrder && setDraggingWidget(widgetId)}
              onDragOver={(e) => showCustomizeOrder && e.preventDefault()}
              onDrop={() => showCustomizeOrder && handleWidgetDrop(widgetId)}
              onDragEnd={() => setDraggingWidget(null)}
              className={`relative rounded-2xl transition ${
                draggingWidget === widgetId ? 'opacity-60 ring-2 ring-[#004AC6]' : ''
              }`}
            >
              {showCustomizeOrder && (
                <div className="flex items-center justify-between mb-2 px-1">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#4A4E5A] dark:text-slate-400 cursor-grab select-none">
                    <span className="material-symbols-outlined text-[15px]">drag_indicator</span>
                    <span>{widgetLabel}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={wIdx === 0}
                      onClick={() => moveWidget(widgetId, -1)}
                      aria-label={`${widgetLabel} yukarı taşı`}
                      className="px-2 py-0.5 text-[11px] rounded border border-[#E5E1D8] bg-white dark:bg-slate-900 dark:border-slate-700 disabled:opacity-30 cursor-pointer"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={wIdx === widgetOrder.length - 1}
                      onClick={() => moveWidget(widgetId, 1)}
                      aria-label={`${widgetLabel} aşağı taşı`}
                      className="px-2 py-0.5 text-[11px] rounded border border-[#E5E1D8] bg-white dark:bg-slate-900 dark:border-slate-700 disabled:opacity-30 cursor-pointer"
                    >
                      ↓
                    </button>
                  </div>
                </div>
              )}

              {/* 1. CONCISE 4-METRIC STRIP */}
              {widgetId === 'kpis' && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {kpiCards.map((metric) => (
                    <button
                      key={metric.label}
                      type="button"
                      onClick={() => metric.path && onNavigatePath(metric.path)}
                      className="text-left rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-800 hover:border-[#004AC6]/50 p-4 flex flex-col justify-between gap-2 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[#4A4E5A] dark:text-slate-400 leading-snug">
                          {metric.label}
                        </span>
                        <span
                          className={`material-symbols-outlined text-[19px] shrink-0 ${
                            metric.tone === 'rose'
                              ? 'text-rose-600'
                              : metric.tone === 'amber'
                                ? 'text-amber-600'
                                : metric.tone === 'emerald'
                                  ? 'text-emerald-600'
                                  : 'text-[#004AC6] dark:text-blue-400'
                          }`}
                        >
                          {metric.icon}
                        </span>
                      </div>
                      <div>
                        <p className="text-2xl font-bold tabular-nums text-[#1A1C1C] dark:text-white">
                          {metric.value}
                        </p>
                        <p className="text-[11px] text-[#4A4E5A] dark:text-slate-400 mt-0.5 truncate">
                          {metric.hint}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {/* 2. ACTION-FIRST WORKSPACE BENTO */}
              {widgetId === 'bento' && (
                <div className="space-y-5">
                  {dashboardPersona === 'unit_responsible' && delegatedSummary.length > 0 && (
                    <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-800 p-5 space-y-3">
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-[#004AC6]">verified_user</span>
                        <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">Devredilen Yetki Kapsamım</h2>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {delegatedSummary.map((d: any) => (
                          <div
                            key={d.unitId}
                            className="p-4 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E5E1D8] dark:border-slate-800"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-semibold text-sm text-[#1A1C1C] dark:text-white">{d.unitName}</p>
                              <button
                                type="button"
                                onClick={() => onNavigatePath(`/units/${d.unitSlug}`)}
                                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
                              >
                                Birime Git →
                              </button>
                            </div>
                            <p className="text-xs text-[#4A4E5A] dark:text-slate-400 mt-2 leading-relaxed">
                              {(d.delegatedPermissions || [])
                                .map((k: DelegatedPermissionKey) => PERM_LABEL_MAP.get(k) || k)
                                .join(' · ') || 'Henüz ek operasyonel yetki devredilmedi.'}
                            </p>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    {/* Left 7 Columns: Actionable My Tasks & Overdue + Workload Chart for Execs/Coordinators */}
                    <div className="lg:col-span-7 space-y-5">
                      <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-800 p-5 sm:p-6">
                        <div className="flex items-center justify-between gap-3 mb-4">
                          <div>
                            <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                              Üzerimdeki Açık Görevler ve Gecikenler
                            </h2>
                            <p className="text-xs text-[#4A4E5A] dark:text-slate-400 mt-0.5">
                              Doğrudan görev detayına atlamak için herhangi bir satıra tıklayın
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onNavigatePath('/tasks')}
                            className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                          >
                            Görev Panosu →
                          </button>
                        </div>

                        {overdueList.length > 0 && (
                          <div className="mb-4 p-3.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 space-y-2">
                            <p className="text-[11px] font-mono font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                              Termin Tarihi Geçenler ({overdueList.length})
                            </p>
                            <div className="space-y-1.5">
                              {overdueList.slice(0, 3).map((t: any) => (
                                <button
                                  key={`ov-${t.id}`}
                                  type="button"
                                  onClick={() => onNavigatePath('/tasks', { taskId: t.id })}
                                  className="w-full text-left flex items-center justify-between gap-2 text-xs hover:underline cursor-pointer"
                                >
                                  <span className="font-semibold text-rose-900 dark:text-rose-200 truncate">
                                    {t.code} · {t.title}
                                  </span>
                                  <span className="font-mono text-[11px] text-rose-700 dark:text-rose-300 shrink-0 tabular-nums">
                                    {formatIstanbulDate(t.dueDate)}
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {myTasks.length === 0 ? (
                          <div className="py-8 text-center rounded-xl border border-dashed border-[#E5E1D8] dark:border-slate-800 text-xs text-[#4A4E5A] dark:text-slate-400">
                            Şu anda üzerinizde açık görev bulunmuyor.
                          </div>
                        ) : (
                          <div className="divide-y divide-[#E5E1D8] dark:divide-slate-800">
                            {myTasks.slice(0, 6).map((t: any) => (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => onNavigatePath('/tasks', { taskId: t.id })}
                                className="w-full text-left py-3 flex items-center justify-between gap-3 hover:bg-[#F7F5F0]/70 dark:hover:bg-slate-900/40 px-2 -mx-2 rounded-xl transition-colors cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <p className="text-[11px] font-mono text-[#4A4E5A] dark:text-slate-400">
                                    {t.code} · {TASK_STATUS_LABELS[t.status as TaskStatus] || t.status} ·{' '}
                                    {TASK_PRIORITY_LABELS[t.priority as TaskPriority] || t.priority}
                                  </p>
                                  <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white mt-0.5 truncate">
                                    {t.title}
                                  </p>
                                </div>
                                <span className="font-mono text-xs text-[#4A4E5A] dark:text-slate-400 shrink-0 tabular-nums">
                                  {t.dueDate ? formatIstanbulDate(t.dueDate) : 'Tarihsiz'}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </section>

                      {radarChartData.length > 0 &&
                        dashboardPersona !== 'ensemble_member' &&
                        dashboardPersona !== 'advisory_board' &&
                        !radarChartData.every((r: any) => r.Açık === 0 && r.Tamamlanan === 0 && r.Geciken === 0) && (
                          <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-800 p-5 sm:p-6">
                            <div className="flex items-center justify-between gap-3 mb-4">
                              <div>
                                <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                                  Birim İş Yükü Dağılımı
                                </h2>
                                <p className="text-xs text-[#4A4E5A] dark:text-slate-400 mt-0.5">
                                  Yetki kapsamınızdaki görev kayıtlarının koordinatörlüklere göre durumu
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => onNavigatePath('/timeline')}
                                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                              >
                                İlerleme Çizelgesi →
                              </button>
                            </div>
                            <div className="h-56 w-full">
                              <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={radarChartData} margin={{ top: 8, right: 8, left: -18, bottom: 4 }}>
                                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" vertical={false} />
                                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#4A4E5A' }} axisLine={false} tickLine={false} />
                                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#4A4E5A' }} axisLine={false} tickLine={false} />
                                  <Tooltip
                                    contentStyle={{
                                      backgroundColor: '#0C1527',
                                      border: 'none',
                                      borderRadius: '10px',
                                      color: '#fff',
                                      fontSize: '12px',
                                    }}
                                  />
                                  <Bar dataKey="Açık" fill="#004AC6" radius={[5, 5, 0, 0]} maxBarSize={26} />
                                  <Bar dataKey="Tamamlanan" fill="#10B981" radius={[5, 5, 0, 0]} maxBarSize={26} />
                                  <Bar dataKey="Geciken" fill="#DC2626" radius={[5, 5, 0, 0]} maxBarSize={26} />
                                </BarChart>
                              </ResponsiveContainer>
                            </div>
                          </section>
                        )}
                    </div>

                    {/* Right 5 Columns: Priority Approvals / Ensemble / Surveys + Upcoming Calendar */}
                    <section className="lg:col-span-5 rounded-2xl bg-[#1A202C] dark:bg-[#192235] text-white p-5 sm:p-6 flex flex-col justify-between">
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
                                Tümü →
                              </button>
                            </div>
                            {openSurveys.length === 0 ? (
                              <p className="text-xs text-slate-300 py-4">Şu anda açık anket veya müsaitlik formu yok.</p>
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
                          <span className="text-[11px] font-mono uppercase tracking-wider text-slate-300">
                            Yaklaşan Takvim & Toplantılar
                          </span>
                          <button
                            type="button"
                            onClick={() => onNavigatePath('/calendar')}
                            className="text-xs text-blue-300 hover:underline cursor-pointer"
                          >
                            Takvimi aç →
                          </button>
                        </div>
                        {upcomingEvents.length === 0 ? (
                          <p className="text-xs text-slate-400">Yaklaşan kurumsal takvim kaydı bulunmuyor.</p>
                        ) : (
                          <div className="space-y-2.5">
                            {upcomingEvents.slice(0, 4).map((ev: any) => (
                              <button
                                key={ev.id}
                                type="button"
                                onClick={() => onNavigatePath('/calendar')}
                                className="w-full text-left flex items-center justify-between gap-2 text-xs hover:opacity-85 cursor-pointer"
                              >
                                <span className="truncate text-slate-100 font-medium">{ev.title}</span>
                                <span className="font-mono text-slate-300 shrink-0 tabular-nums">
                                  {formatIstanbulDate(ev.startAt)}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </section>
                  </div>
                </div>
              )}

              {/* 3. ACCESSIBLE UNITS + CAPACITY PROGRESS */}
              {widgetId === 'units' && accessibleUnits.length > 0 && (
                <section className="space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                        {isExec ? 'Beş Koordinatörlük Çalışma Alanı' : 'Yetkili Olduğum Koordinatörlükler'}
                      </h2>
                      <p className="text-xs text-[#4A4E5A] dark:text-slate-400 mt-0.5">
                        Koordinatör, birim sorumlusu, açık görev sayısı ve doğrudan birim çalışma alanına geçiş
                      </p>
                    </div>
                    {isExec && (
                      <button
                        type="button"
                        onClick={() => onNavigatePath('/governance')}
                        className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                      >
                        Yönetim & Kişiler →
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {accessibleUnits.map((unit) => {
                      const cap = unitCapacityBreakdown.find((c: any) => c.unitId === unit.id);
                      const totalUnitTasks = (cap?.openTasks ?? 0) + (cap?.completedTasks ?? 0);
                      const completionPct =
                        totalUnitTasks > 0 ? Math.round(((cap?.completedTasks ?? 0) / totalUnitTasks) * 100) : 0;
                      return (
                        <div
                          key={unit.id}
                          className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-800 p-5 flex flex-col justify-between hover:border-[#004AC6]/50 transition-colors"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-mono text-[10.5px] text-[#4A4E5A] dark:text-slate-400 truncate">
                                  {unit.officialEmail || unit.slug}
                                </p>
                                <h3 className="text-base font-bold text-[#1A1C1C] dark:text-white mt-0.5 leading-snug">
                                  {unit.name}
                                </h3>
                              </div>
                              <button
                                type="button"
                                onClick={() => onNavigatePath(`/units/${unit.slug}`)}
                                className="px-2.5 py-1 rounded-lg bg-[#EFECE4] dark:bg-blue-950/50 text-[#004AC6] dark:text-blue-300 hover:bg-[#004AC6] hover:text-white text-xs font-semibold shrink-0 transition-colors cursor-pointer"
                              >
                                Aç →
                              </button>
                            </div>
                            <p className="text-xs text-[#4A4E5A] dark:text-slate-400 mt-2 line-clamp-2 leading-relaxed">
                              {unit.description}
                            </p>
                            <dl className="mt-4 pt-3 border-t border-[#E5E1D8] dark:border-slate-800 space-y-1.5 text-xs">
                              <div className="flex justify-between gap-2">
                                <dt className="text-[#4A4E5A] dark:text-slate-400">Koordinatör</dt>
                                <dd className="font-semibold text-[#1A1C1C] dark:text-slate-200 text-right">
                                  {unit.coordinator?.userName ?? 'Atama bekleniyor'}
                                </dd>
                              </div>
                              <div className="flex justify-between gap-2">
                                <dt className="text-[#4A4E5A] dark:text-slate-400">Birim Sorumlusu</dt>
                                <dd className="font-medium text-[#1A1C1C] dark:text-slate-300 text-right">
                                  {unit.responsible?.userName ?? 'Atama bekleniyor'}
                                </dd>
                              </div>
                            </dl>
                          </div>

                          <div className="mt-4 pt-3 border-t border-[#E5E1D8] dark:border-slate-800 space-y-2">
                            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#4A4E5A] dark:text-slate-400">
                              <span>
                                {unit.memberCount} üye · {cap?.openTasks ?? 0} açık
                              </span>
                              <span className={(cap?.overdueTasks ?? 0) > 0 ? 'text-rose-600 font-semibold' : ''}>
                                {cap?.overdueTasks ?? 0} geciken
                              </span>
                            </div>
                            {totalUnitTasks > 0 && (
                              <div className="h-1.5 rounded-full bg-[#EFECE4] dark:bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[#004AC6]"
                                  style={{ width: `${Math.max(6, completionPct)}%` }}
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 4. OFFICIAL ANNOUNCEMENTS */}
              {widgetId === 'announcements' && officialAnnouncements.length > 0 && (
                <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-800 p-5">
                  <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[#E5E1D8] dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-[20px] text-[#004AC6]">campaign</span>
                      <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">Resmi Kurum Duyuruları</h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigatePath('/announcements')}
                      className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Tüm duyurular →
                    </button>
                  </div>
                  <div className="divide-y divide-[#E5E1D8] dark:divide-slate-800">
                    {officialAnnouncements.slice(0, 3).map((ann: any) => (
                      <div
                        key={ann.id}
                        className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-[11px] font-mono text-[#4A4E5A] dark:text-slate-400">
                            {ann.unitName || 'Tüm Kurum'} · {ann.authorName} · {formatIstanbulDate(ann.publishedAt)}
                          </p>
                          <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white mt-0.5">{ann.title}</p>
                          <p className="text-xs text-[#4A4E5A] dark:text-slate-300 mt-0.5 line-clamp-2">{ann.body}</p>
                        </div>
                        <div className="shrink-0">
                          {ann.acknowledged ? (
                            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                              ✓ Teyit Edildi
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={ackBusyId === ann.id}
                              onClick={() => handleAcknowledgeAnnouncement(ann.id)}
                              className="px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 text-xs font-semibold text-[#004AC6] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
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

              {/* 5. BOARD MEETINGS, RESOLUTIONS & ACTIVITY */}
              {widgetId === 'governance' && (
                <div className="space-y-5">
                  {isSG && upcomingBoardMeetings.length > 0 && (
                    <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-800 p-5">
                      <div className="flex items-center justify-between mb-3">
                        <div>
                          <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                            Yürütme Kurulu Toplantı Takvimi
                          </h2>
                          <p className="text-xs text-[#4A4E5A] dark:text-slate-400">
                            Genel Sekreter koordinasyonunda planlanan yürütme toplantıları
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
                            className="p-3.5 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E5E1D8] dark:border-slate-800 space-y-1"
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

                  {((overview.recentResolutions?.length ?? 0) > 0 ||
                    unifiedActivityFeed.length > 0 ||
                    (isExec && (overview.recentAudit?.length ?? 0) > 0)) && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                      {unifiedActivityFeed.length > 0 && (
                        <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-800 p-5">
                          <div className="flex items-center justify-between mb-3">
                            <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                              Son Kurumsal Hareketler
                            </h2>
                            <button
                              type="button"
                              onClick={() => onNavigatePath('/timeline')}
                              className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
                            >
                              Zaman Çizelgesi →
                            </button>
                          </div>
                          <div className="divide-y divide-[#E5E1D8] dark:divide-slate-800">
                            {unifiedActivityFeed.slice(0, 6).map((act: any, idx: number) => (
                              <button
                                key={`${act.type}-${act.id ?? idx}`}
                                type="button"
                                onClick={() => {
                                  const target = act.path || act.linkPath;
                                  if (target) onNavigatePath(target);
                                }}
                                className="w-full text-left py-2.5 flex items-center justify-between gap-3 hover:opacity-80 cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-[#1A1C1C] dark:text-white truncate">
                                    {act.title}
                                  </p>
                                  <p className="text-[11px] text-[#4A4E5A] dark:text-slate-400 truncate">
                                    {act.subtitle || act.category || act.type}
                                  </p>
                                </div>
                                <span className="font-mono text-[10.5px] text-[#4A4E5A] dark:text-slate-400 shrink-0 tabular-nums">
                                  {act.timestamp ? formatIstanbulDate(act.timestamp, true) : ''}
                                </span>
                              </button>
                            ))}
                          </div>
                        </section>
                      )}

                      {(overview.recentResolutions?.length ?? 0) > 0 ? (
                        <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-800 p-5">
                          <div className="flex items-center justify-between mb-3">
                            <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                              Son Yürütme Kurulu Kararları
                            </h2>
                            <button
                              type="button"
                              onClick={() => onNavigatePath('/secretariat')}
                              className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
                            >
                              Karar Defteri →
                            </button>
                          </div>
                          <div className="divide-y divide-[#E5E1D8] dark:divide-slate-800">
                            {overview.recentResolutions.map((r: any) => (
                              <div key={r.id} className="py-2.5">
                                <div className="flex justify-between text-[11px] font-mono text-[#4A4E5A] dark:text-slate-400">
                                  <span>
                                    {r.refCode} · {formatIstanbulDate(r.decisionDate)}
                                  </span>
                                  <span className="text-[#004AC6] dark:text-blue-400 font-semibold">
                                    {RESOLUTION_STATUS_LABELS[r.status as ResolutionStatus] ?? r.status}
                                  </span>
                                </div>
                                <p className="text-xs text-[#1A1C1C] dark:text-slate-300 mt-1">{r.decisionText}</p>
                              </div>
                            ))}
                          </div>
                        </section>
                      ) : isExec && (overview.recentAudit?.length ?? 0) > 0 ? (
                        <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-800 p-5">
                          <div className="flex items-center justify-between mb-3">
                            <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                              Son Denetim Kayıtları
                            </h2>
                            <button
                              type="button"
                              onClick={() => onNavigatePath('/audit')}
                              className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
                            >
                              Denetim İzi →
                            </button>
                          </div>
                          <div className="divide-y divide-[#E5E1D8] dark:divide-slate-800">
                            {overview.recentAudit.slice(0, 6).map((log: any) => (
                              <div key={log.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                                <div className="truncate">
                                  <span className="font-semibold text-[#1A1C1C] dark:text-white">{log.actorName}</span>
                                  <span className="text-[#4A4E5A] dark:text-slate-400">
                                    {' '}
                                    · {log.action.replace(/[_.]/g, ' ')}
                                  </span>
                                </div>
                                <span className="font-mono text-[11px] text-[#4A4E5A] dark:text-slate-400 shrink-0 tabular-nums">
                                  {formatIstanbulDate(log.createdAt)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </section>
                      ) : null}
                    </div>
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
