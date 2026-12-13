import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api.ts';
import { ROADMAP_STATUS_LABELS } from '../domain/relations.ts';
import type { RoadmapItemRecord, RoadmapStatus } from '../domain/types.ts';

interface RoadmapSummary {
  counts: {
    total: number;
    completed: number;
    inProgress: number;
    planned: number;
    deferred: number;
    blocked: number;
  };
  currentStage: {
    id: number;
    phaseCode: string;
    title: string;
    status: RoadmapStatus;
  } | null;
  nextMilestone: {
    id: number;
    phaseCode: string;
    milestoneLabel: string;
    title: string;
    plannedDate: string | null;
  } | null;
}

interface RoadmapApiResponse {
  items: RoadmapItemRecord[];
  phases: string[];
  summary: RoadmapSummary;
  canManage: boolean;
  canViewTechnical: boolean;
}

const STATUS_ORDER: RoadmapStatus[] = ['completed', 'in_progress', 'planned', 'deferred', 'blocked'];

const STATUS_STYLE: Record<
  RoadmapStatus,
  { icon: string; dotClass: string; textClass: string; barClass: string }
> = {
  completed: {
    icon: 'check_circle',
    dotClass: 'bg-emerald-600 text-white',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    barClass: 'bg-emerald-600',
  },
  in_progress: {
    icon: 'autorenew',
    dotClass: 'bg-[#004AC6] text-white',
    textClass: 'text-[#004AC6] dark:text-blue-400',
    barClass: 'bg-[#004AC6]',
  },
  planned: {
    icon: 'schedule',
    dotClass: 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200',
    textClass: 'text-slate-600 dark:text-slate-300',
    barClass: 'bg-slate-500',
  },
  deferred: {
    icon: 'pause_circle',
    dotClass: 'bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300',
    textClass: 'text-amber-700 dark:text-amber-400',
    barClass: 'bg-amber-500',
  },
  blocked: {
    icon: 'error',
    dotClass: 'bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300',
    textClass: 'text-rose-700 dark:text-rose-400',
    barClass: 'bg-rose-600',
  },
};

function formatRoadmapDate(raw: string | null): string {
  if (!raw) return 'Tarih planlanmadı';
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return raw;
  const [, y, m, d] = match;
  return `${d}.${m}.${y}`;
}

interface RoadmapDraft {
  id: number | null;
  phaseCode: string;
  phaseOrder: string;
  milestoneLabel: string;
  title: string;
  shortDescription: string;
  technicalDetails: string;
  plannedDate: string;
  completedDate: string;
  status: RoadmapStatus;
  ownerLabel: string;
  progressNote: string;
  progressPct: string;
}

const EMPTY_DRAFT: RoadmapDraft = {
  id: null,
  phaseCode: '',
  phaseOrder: '90',
  milestoneLabel: '',
  title: '',
  shortDescription: '',
  technicalDetails: '',
  plannedDate: '',
  completedDate: '',
  status: 'planned',
  ownerLabel: '',
  progressNote: '',
  progressPct: '',
};

export function CmpRoadmapWorkspace() {
  const [items, setItems] = useState<RoadmapItemRecord[]>([]);
  const [phases, setPhases] = useState<string[]>([]);
  const [summary, setSummary] = useState<RoadmapSummary | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [canViewTechnical, setCanViewTechnical] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState<'all' | RoadmapStatus>('all');
  const [phaseFilter, setPhaseFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);

  // Technical detail disclosures
  const [expandedTechIds, setExpandedTechIds] = useState<Record<number, boolean>>({});

  // Inline create/edit state
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<RoadmapDraft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);

  const loadRoadmap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (phaseFilter !== 'all') qs.set('phase', phaseFilter);
      if (searchQuery.trim()) qs.set('q', searchQuery.trim());
      if (includeArchived) qs.set('includeArchived', '1');
      const res = await apiRequest<RoadmapApiResponse>(`/roadmap${qs.toString() ? `?${qs.toString()}` : ''}`);
      setItems(res.items || []);
      setPhases(res.phases || []);
      setSummary(res.summary || null);
      setCanManage(Boolean(res.canManage));
      setCanViewTechnical(Boolean(res.canViewTechnical));
    } catch (err) {
      setError((err as Error).message || 'CMP OS gelişim yol haritası yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, phaseFilter, searchQuery, includeArchived]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadRoadmap();
    }, searchQuery ? 180 : 0);
    return () => window.clearTimeout(timer);
  }, [loadRoadmap, searchQuery]);

  const openCreateEditor = () => {
    setDraft(EMPTY_DRAFT);
    setEditorOpen(true);
    setError(null);
    setNotice(null);
  };

  const openEditEditor = (item: RoadmapItemRecord) => {
    setDraft({
      id: item.id,
      phaseCode: item.phaseCode,
      phaseOrder: String(item.phaseOrder),
      milestoneLabel: item.milestoneLabel,
      title: item.title,
      shortDescription: item.shortDescription,
      technicalDetails: item.technicalDetails || '',
      plannedDate: item.plannedDate || '',
      completedDate: item.completedDate || '',
      status: item.status,
      ownerLabel: item.ownerLabel,
      progressNote: item.progressNote,
      progressPct: item.progressPct !== null && item.progressPct !== undefined ? String(item.progressPct) : '',
    });
    setEditorOpen(true);
    setError(null);
    setNotice(null);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload = {
        phaseCode: draft.phaseCode.trim(),
        phaseOrder: Number(draft.phaseOrder) || 50,
        milestoneLabel: draft.milestoneLabel.trim(),
        title: draft.title.trim(),
        shortDescription: draft.shortDescription.trim(),
        technicalDetails: draft.technicalDetails.trim(),
        plannedDate: draft.plannedDate.trim() || null,
        completedDate: draft.completedDate.trim() || null,
        status: draft.status,
        ownerLabel: draft.ownerLabel.trim(),
        progressNote: draft.progressNote.trim(),
        progressPct: draft.progressPct.trim() === '' ? null : Number(draft.progressPct),
      };
      if (draft.id) {
        await apiRequest(`/roadmap/${draft.id}`, { method: 'PATCH', body: payload });
        setNotice('Yol haritası kaydı güncellendi.');
      } else {
        await apiRequest('/roadmap', { method: 'POST', body: payload });
        setNotice('Yeni yol haritası aşaması eklendi.');
      }
      setEditorOpen(false);
      await loadRoadmap();
    } catch (err) {
      setError((err as Error).message || 'Yol haritası kaydı kaydedilemedi.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleArchive = async (item: RoadmapItemRecord) => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/roadmap/${item.id}`, {
        method: 'PATCH',
        body: { isArchived: !item.isArchived },
      });
      setNotice(item.isArchived ? 'Kayıt arşivden çıkarıldı.' : 'Kayıt arşivlendi.');
      await loadRoadmap();
    } catch (err) {
      setError((err as Error).message || 'Arşiv durumu güncellenemedi.');
    }
  };

  const toggleTech = (id: number) => {
    setExpandedTechIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const counts = summary?.counts;

  return (
    <div className="space-y-4">
      {/* Top Header & Orientation Strip */}
      <section
        aria-labelledby="cmp-roadmap-heading"
        className="rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 overflow-hidden"
      >
        <div className="px-5 py-5 sm:px-6 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#004AC6] dark:text-blue-400">
              Platform Gelişim Durumu
            </p>
            <h1
              id="cmp-roadmap-heading"
              className="text-2xl sm:text-[26px] font-semibold tracking-tight text-slate-900 dark:text-white"
            >
              CMP OS Gelişim Yol Haritası
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              CMP OS yazılımının hangi aşamada olduğunu, tamamlanan özellikleri ve sıradaki geliştirme adımlarını şeffaf biçimde takip edin.
            </p>
          </div>

          {canManage && (
            <button
              type="button"
              onClick={openCreateEditor}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold inline-flex items-center gap-1.5 self-start lg:self-auto cursor-pointer"
            >
              <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                add
              </span>
              Yeni Aşama Ekle
            </button>
          )}
        </div>

        {/* Orientation Summary Grid: Current Stage · Stage Counts · Next Milestone */}
        {summary && counts && (
          <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800 bg-slate-50/60 dark:bg-[#111620]">
            <div className="p-4 sm:px-6 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {summary.currentStage?.status === 'in_progress' ? 'Aktif Çalışılan Aşama' : 'Son Tamamlanan Aşama'}
              </p>
              {summary.currentStage ? (
                <>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {summary.currentStage.phaseCode} · {summary.currentStage.title}
                  </p>
                  <p className={`text-xs font-medium ${STATUS_STYLE[summary.currentStage.status].textClass}`}>
                    {ROADMAP_STATUS_LABELS[summary.currentStage.status]}
                  </p>
                </>
              ) : (
                <p className="text-sm text-slate-500">Henüz aktif aşama kaydı yok.</p>
              )}
            </div>

            <div className="p-4 sm:px-6 space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Aşama Dağılımı
              </p>
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm tabular-nums">
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  {counts.completed} Tamamlandı
                </span>
                {counts.inProgress > 0 && (
                  <span className="font-semibold text-[#004AC6] dark:text-blue-400">
                    {counts.inProgress} Devam Ediyor
                  </span>
                )}
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {counts.planned} Planlandı
                </span>
                {counts.deferred > 0 && (
                  <span className="text-xs text-amber-700 dark:text-amber-400">{counts.deferred} Ertelendi</span>
                )}
                {counts.blocked > 0 && (
                  <span className="text-xs text-rose-700 dark:text-rose-400">{counts.blocked} Engellendi</span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Toplam {counts.total} doğrulanmış geliştirme kaydı
              </p>
            </div>

            <div className="p-4 sm:px-6 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Sıradaki Kilometre Taşı
              </p>
              {summary.nextMilestone ? (
                <>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {summary.nextMilestone.phaseCode} · {summary.nextMilestone.title}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                    {summary.nextMilestone.milestoneLabel ? `${summary.nextMilestone.milestoneLabel} · ` : ''}
                    {formatRoadmapDate(summary.nextMilestone.plannedDate)}
                  </p>
                </>
              ) : (
                <p className="text-sm text-slate-500">Planlanan yeni kilometre taşı bulunmuyor.</p>
              )}
            </div>
          </div>
        )}

        {/* Filter Bar */}
        <div className="px-5 py-3.5 sm:px-6 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
          <div
            role="group"
            aria-label="Duruma göre filtrele"
            className="inline-flex flex-wrap rounded-lg bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-0.5"
          >
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              aria-pressed={statusFilter === 'all'}
              className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                statusFilter === 'all'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Tümü
            </button>
            {STATUS_ORDER.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                aria-pressed={statusFilter === st}
                className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  statusFilter === st
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {ROADMAP_STATUS_LABELS[st]}
              </button>
            ))}
          </div>

          <select
            aria-label="Aşama filtresi"
            value={phaseFilter}
            onChange={(e) => setPhaseFilter(e.target.value)}
            className="min-h-[36px] rounded-lg bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 px-3 py-1 text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="all">Tüm Aşamalar</option>
            {phases.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <span
              className="material-symbols-outlined text-[16px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            >
              search
            </span>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Aşama veya özellik ara..."
              aria-label="Yol haritasında ara"
              className="w-full min-h-[36px] pl-9 pr-3 py-1 rounded-lg bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white placeholder:text-slate-400"
            />
          </div>

          {canManage && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer ml-auto">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(e) => setIncludeArchived(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 h-4 w-4 accent-[#004AC6]"
              />
              Arşivlenenleri göster
            </label>
          )}
        </div>

        {(error || notice) && (
          <div
            role="status"
            className={`px-5 sm:px-6 py-2.5 text-xs flex items-center justify-between border-t border-slate-200 dark:border-slate-800 ${
              error
                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
            }`}
          >
            <span>{error || notice}</span>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setNotice(null);
              }}
              className="underline cursor-pointer"
            >
              Kapat
            </button>
          </div>
        )}

        {/* Inline Editor (Management / BT Coordinator Only) */}
        {canManage && editorOpen && (
          <form
            onSubmit={handleSave}
            className="px-5 py-5 sm:px-6 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F172A] space-y-4"
            aria-label={draft.id ? 'Yol haritası aşamasını düzenle' : 'Yeni yol haritası aşaması ekle'}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                {draft.id ? 'Yol Haritası Kaydını Düzenle' : 'Yeni Yol Haritası Kaydı'}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="min-h-[34px] px-2.5 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                Vazgeç
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <label className="space-y-1 text-xs">
                <span className="text-slate-600 dark:text-slate-300">Aşama Kodu *</span>
                <input
                  type="text"
                  required
                  value={draft.phaseCode}
                  onChange={(e) => setDraft((d) => ({ ...d, phaseCode: e.target.value }))}
                  placeholder="Örn. Aşama 2C"
                  className="w-full min-h-[38px] rounded-lg bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-white"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-slate-600 dark:text-slate-300">Kilometre Taşı</span>
                <input
                  type="text"
                  value={draft.milestoneLabel}
                  onChange={(e) => setDraft((d) => ({ ...d, milestoneLabel: e.target.value }))}
                  placeholder="Örn. Takvim Bütünleşmesi"
                  className="w-full min-h-[38px] rounded-lg bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-white"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-slate-600 dark:text-slate-300">Durum</span>
                <select
                  value={draft.status}
                  onChange={(e) => setDraft((d) => ({ ...d, status: e.target.value as RoadmapStatus }))}
                  className="w-full min-h-[38px] rounded-lg bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-white"
                >
                  {STATUS_ORDER.map((st) => (
                    <option key={st} value={st}>
                      {ROADMAP_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-slate-600 dark:text-slate-300">Sıra No</span>
                <input
                  type="number"
                  value={draft.phaseOrder}
                  onChange={(e) => setDraft((d) => ({ ...d, phaseOrder: e.target.value }))}
                  className="w-full min-h-[38px] rounded-lg bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-white"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="space-y-1 text-xs md:col-span-2">
                <span className="text-slate-600 dark:text-slate-300">Başlık *</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={draft.title}
                  onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                  className="w-full min-h-[38px] rounded-lg bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-white"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-slate-600 dark:text-slate-300">Sorumlu Ekip / Kişi</span>
                <input
                  type="text"
                  value={draft.ownerLabel}
                  onChange={(e) => setDraft((d) => ({ ...d, ownerLabel: e.target.value }))}
                  placeholder="Örn. Yazılım Ekibi"
                  className="w-full min-h-[38px] rounded-lg bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-white"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-slate-600 dark:text-slate-300">Sade Açıklama (Tüm ekip görür)</span>
              <textarea
                rows={2}
                value={draft.shortDescription}
                onChange={(e) => setDraft((d) => ({ ...d, shortDescription: e.target.value }))}
                className="w-full rounded-lg bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 p-2.5 text-slate-900 dark:text-white"
              />
            </label>

            <label className="block space-y-1 text-xs">
              <span className="text-slate-600 dark:text-slate-300">
                Teknik Ayrıntılar (Yalnızca yönetim ve koordinatörler görür)
              </span>
              <textarea
                rows={2}
                value={draft.technicalDetails}
                onChange={(e) => setDraft((d) => ({ ...d, technicalDetails: e.target.value }))}
                className="w-full rounded-lg bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 p-2.5 text-slate-900 dark:text-white"
              />
            </label>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <label className="space-y-1 text-xs">
                <span className="text-slate-600 dark:text-slate-300">Planlanan Tarih (Opsiyonel)</span>
                <input
                  type="date"
                  value={draft.plannedDate}
                  onChange={(e) => setDraft((d) => ({ ...d, plannedDate: e.target.value }))}
                  className="w-full min-h-[38px] rounded-lg bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-white"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-slate-600 dark:text-slate-300">Tamamlanma Tarihi (Opsiyonel)</span>
                <input
                  type="date"
                  value={draft.completedDate}
                  onChange={(e) => setDraft((d) => ({ ...d, completedDate: e.target.value }))}
                  className="w-full min-h-[38px] rounded-lg bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-white"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-slate-600 dark:text-slate-300">İlerleme Notu</span>
                <input
                  type="text"
                  value={draft.progressNote}
                  onChange={(e) => setDraft((d) => ({ ...d, progressNote: e.target.value }))}
                  className="w-full min-h-[38px] rounded-lg bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-white"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-slate-600 dark:text-slate-300">Ölçülü İlerleme % (Boş bırakılabilir)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={draft.progressPct}
                  onChange={(e) => setDraft((d) => ({ ...d, progressPct: e.target.value }))}
                  placeholder="Boş = belirsiz"
                  className="w-full min-h-[38px] rounded-lg bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-white"
                />
              </label>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {saving ? 'Kaydediliyor...' : draft.id ? 'Güncelle' : 'Aşamayı Ekle'}
              </button>
            </div>
          </form>
        )}

        {/* Ordered Stage Track */}
        {loading ? (
          <div className="px-6 py-14 text-center text-sm text-slate-500">Yol haritası yükleniyor...</div>
        ) : items.length === 0 ? (
          <div className="px-6 py-14 text-center text-sm text-slate-500">
            Seçili filtrelere uygun yol haritası aşaması bulunamadı.
          </div>
        ) : (
          <ol className="divide-y divide-slate-200 dark:divide-slate-800" aria-label="CMP OS geliştirme aşamaları">
            {items.map((item) => {
              const st = STATUS_STYLE[item.status];
              const techOpen = Boolean(expandedTechIds[item.id]);
              return (
                <li
                  key={item.id}
                  className={`px-5 py-5 sm:px-6 transition-colors ${
                    item.isArchived ? 'opacity-65 bg-slate-50/70 dark:bg-slate-900/30' : ''
                  }`}
                >
                  <div className="flex items-start gap-4">
                    {/* Status Marker */}
                    <div
                      className={`mt-0.5 h-8 w-8 rounded-full shrink-0 flex items-center justify-center ${st.dotClass}`}
                      aria-hidden="true"
                    >
                      <span className="material-symbols-outlined text-[18px]">{st.icon}</span>
                    </div>

                    <div className="flex-1 min-w-0 space-y-2">
                      {/* Top Metadata Row */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                            {item.phaseCode}
                          </span>
                          {item.milestoneLabel && (
                            <>
                              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                                ·
                              </span>
                              <span className="text-slate-600 dark:text-slate-400">{item.milestoneLabel}</span>
                            </>
                          )}
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                            ·
                          </span>
                          <span className={`font-semibold ${st.textClass}`}>
                            {ROADMAP_STATUS_LABELS[item.status]}
                          </span>
                          {item.isArchived && (
                            <>
                              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                                ·
                              </span>
                              <span className="text-amber-700 dark:text-amber-400 font-medium">Arşivlendi</span>
                            </>
                          )}
                        </div>

                        {canManage && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditEditor(item)}
                              className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Düzenle
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleArchive(item)}
                              className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              {item.isArchived ? 'Geri Al' : 'Arşivle'}
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Title & Description */}
                      <div className="space-y-1">
                        <h2 className="text-base font-semibold text-slate-900 dark:text-white">{item.title}</h2>
                        {item.shortDescription && (
                          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                            {item.shortDescription}
                          </p>
                        )}
                      </div>

                      {/* Dates, Owner & Progress Note */}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {item.ownerLabel && (
                          <span>
                            Sorumlu: <strong className="font-medium text-slate-700 dark:text-slate-200">{item.ownerLabel}</strong>
                          </span>
                        )}
                        {item.completedDate ? (
                          <span>Tamamlanma: {formatRoadmapDate(item.completedDate)}</span>
                        ) : (
                          <span>Planlanan: {formatRoadmapDate(item.plannedDate)}</span>
                        )}
                        {item.progressNote && <span>{item.progressNote}</span>}
                      </div>

                      {/* Measured Progress Bar — ONLY shown when server provides an actual measured percentage */}
                      {item.progressPct !== null && item.progressPct !== undefined && (
                        <div className="flex items-center gap-3 max-w-sm pt-0.5">
                          <div
                            className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
                            role="progressbar"
                            aria-valuenow={item.progressPct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${item.phaseCode} ilerleme`}
                          >
                            <div
                              className={`h-full rounded-full ${st.barClass}`}
                              style={{ width: `${item.progressPct}%` }}
                            />
                          </div>
                          <span className="text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                            %{item.progressPct}
                          </span>
                        </div>
                      )}

                      {/* Role-Gated Technical Details (Omitted by API & UI for regular members) */}
                      {canViewTechnical && item.technicalDetails && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => toggleTech(item.id)}
                            aria-expanded={techOpen}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                              {techOpen ? 'expand_less' : 'code'}
                            </span>
                            {techOpen ? 'Teknik ayrıntıları gizle' : 'Teknik ayrıntılar'}
                          </button>
                          {techOpen && (
                            <p className="mt-2 p-3 rounded-xl bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 font-mono leading-relaxed">
                              {item.technicalDetails}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
