import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { apiRequest } from '../lib/api.ts';
import {
  JOURNEY_CATEGORY_LABELS,
  JOURNEY_DATE_PRECISION_LABELS,
  JOURNEY_VISIBILITY_LABELS,
} from '../domain/relations.ts';
import type {
  JourneyCategory,
  JourneyDatePrecision,
  JourneyEventRecord,
  JourneyVisibility,
} from '../domain/types.ts';

interface LinkOptions {
  projects: { id: number; code: string; title: string }[];
  events: { id: number; title: string; eventDate: string }[];
  units: { id: number; name: string }[];
}

interface JourneyApiResponse {
  events: JourneyEventRecord[];
  years: string[];
  canManage: boolean;
  linkOptions: LinkOptions | null;
}

interface CmpJourneyWorkspaceProps {
  onNavigatePath?: (path: string) => void;
}

const MONTH_NAMES_TR = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

const CATEGORY_ORDER: JourneyCategory[] = [
  'founding',
  'event_concert',
  'project',
  'artistic_production',
  'new_unit',
  'meeting_decision',
  'collaboration',
  'milestone',
];

const VISIBILITY_ORDER: JourneyVisibility[] = [
  'public_all',
  'internal_all',
  'board_and_coordinators',
  'executives_only',
];

function formatJourneyDate(isoDate: string, precision: JourneyDatePrecision): string {
  const parts = isoDate.slice(0, 10).split('-').map((n) => Number(n));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return isoDate;
  const [year, month, day] = parts;
  if (precision === 'year') return String(year);
  const monthName = MONTH_NAMES_TR[Math.max(0, Math.min(11, month - 1))] || '';
  if (precision === 'month') return `${monthName} ${year}`;
  return `${day} ${monthName} ${year}`;
}

function formatAxisTickDate(isoDate: string, precision: JourneyDatePrecision): string {
  const parts = isoDate.slice(0, 10).split('-').map((n) => Number(n));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return isoDate;
  const [year, month, day] = parts;
  if (precision === 'year') return String(year);
  const shortMonth = (MONTH_NAMES_TR[Math.max(0, Math.min(11, month - 1))] || '').slice(0, 3);
  if (precision === 'month') return `${shortMonth} ${year}`;
  return `${day} ${shortMonth} ${year}`;
}

interface EditorDraft {
  id: number | null;
  eventDate: string;
  datePrecision: JourneyDatePrecision;
  title: string;
  category: JourneyCategory;
  shortSummary: string;
  detailedDescription: string;
  relatedProjectId: string;
  relatedEventId: string;
  relatedUnitId: string;
  documentUrl: string;
  documentLabel: string;
  visibility: JourneyVisibility;
  isFuturePlan: boolean;
}

const EMPTY_DRAFT: EditorDraft = {
  id: null,
  eventDate: new Date().toISOString().slice(0, 10),
  datePrecision: 'day',
  title: '',
  category: 'milestone',
  shortSummary: '',
  detailedDescription: '',
  relatedProjectId: '',
  relatedEventId: '',
  relatedUnitId: '',
  documentUrl: '',
  documentLabel: '',
  visibility: 'internal_all',
  isFuturePlan: false,
};

export function CmpJourneyWorkspace({ onNavigatePath }: CmpJourneyWorkspaceProps) {
  const [events, setEvents] = useState<JourneyEventRecord[]>([]);
  const [years, setYears] = useState<string[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [linkOptions, setLinkOptions] = useState<LinkOptions | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters & view state
  const [viewMode, setViewMode] = useState<'horizontal' | 'list'>('horizontal');
  const [categoryFilter, setCategoryFilter] = useState<'all' | JourneyCategory>('all');
  const [timeframeFilter, setTimeframeFilter] = useState<'all' | 'past' | 'future'>('all');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);

  // Selected timeline event
  const [selectedId, setSelectedId] = useState<number | null>(null);

  // Inline create/edit state
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<EditorDraft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);

  const railRef = useRef<HTMLDivElement | null>(null);
  const nodeButtonRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  const loadJourney = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (categoryFilter !== 'all') qs.set('category', categoryFilter);
      if (timeframeFilter !== 'all') qs.set('timeframe', timeframeFilter);
      if (yearFilter !== 'all') qs.set('year', yearFilter);
      if (searchQuery.trim()) qs.set('q', searchQuery.trim());
      if (includeArchived) qs.set('includeArchived', '1');
      const res = await apiRequest<JourneyApiResponse>(`/journey${qs.toString() ? `?${qs.toString()}` : ''}`);
      setEvents(res.events || []);
      setYears(res.years || []);
      setCanManage(Boolean(res.canManage));
      setLinkOptions(res.linkOptions || null);
      setSelectedId((prev) => {
        if (prev && (res.events || []).some((e) => e.id === prev)) return prev;
        return res.events?.[0]?.id ?? null;
      });
    } catch (err) {
      setError((err as Error).message || "CMP'nin Yolculuğu kayıtları yüklenemedi.");
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, timeframeFilter, yearFilter, searchQuery, includeArchived]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadJourney();
    }, searchQuery ? 180 : 0);
    return () => window.clearTimeout(timer);
  }, [loadJourney, searchQuery]);

  const selectedIndex = useMemo(
    () => events.findIndex((e) => e.id === selectedId),
    [events, selectedId],
  );
  const selectedEvent = selectedIndex >= 0 ? events[selectedIndex] : events[0] || null;

  const focusAndSelectIndex = useCallback(
    (nextIndex: number) => {
      if (events.length === 0) return;
      const clamped = Math.max(0, Math.min(events.length - 1, nextIndex));
      const target = events[clamped];
      if (!target) return;
      setSelectedId(target.id);
      const btn = nodeButtonRefs.current.get(target.id);
      if (btn) {
        btn.focus({ preventScroll: false });
        btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
    },
    [events],
  );

  const handleTimelineKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      focusAndSelectIndex(idx + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      focusAndSelectIndex(idx - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusAndSelectIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusAndSelectIndex(events.length - 1);
    }
  };

  const scrollRailBy = (delta: number) => {
    railRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const openCreateEditor = () => {
    setDraft(EMPTY_DRAFT);
    setEditorOpen(true);
    setError(null);
    setNotice(null);
  };

  const openEditEditor = (ev: JourneyEventRecord) => {
    setDraft({
      id: ev.id,
      eventDate: ev.eventDate.slice(0, 10),
      datePrecision: ev.datePrecision,
      title: ev.title,
      category: ev.category,
      shortSummary: ev.shortSummary,
      detailedDescription: ev.detailedDescription,
      relatedProjectId: ev.relatedProjectId ? String(ev.relatedProjectId) : '',
      relatedEventId: ev.relatedEventId ? String(ev.relatedEventId) : '',
      relatedUnitId: ev.relatedUnitId ? String(ev.relatedUnitId) : '',
      documentUrl: ev.documentUrl,
      documentLabel: ev.documentLabel,
      visibility: ev.visibility,
      isFuturePlan: ev.isFuturePlan,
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
        eventDate: draft.eventDate,
        datePrecision: draft.datePrecision,
        title: draft.title.trim(),
        category: draft.category,
        shortSummary: draft.shortSummary.trim(),
        detailedDescription: draft.detailedDescription.trim(),
        relatedProjectId: draft.relatedProjectId ? Number(draft.relatedProjectId) : null,
        relatedEventId: draft.relatedEventId ? Number(draft.relatedEventId) : null,
        relatedUnitId: draft.relatedUnitId ? Number(draft.relatedUnitId) : null,
        documentUrl: draft.documentUrl.trim(),
        documentLabel: draft.documentLabel.trim(),
        visibility: draft.visibility,
        isFuturePlan: draft.isFuturePlan,
      };
      if (draft.id) {
        await apiRequest(`/journey/${draft.id}`, { method: 'PATCH', body: payload });
        setNotice('Zaman çizelgesi kaydı güncellendi.');
      } else {
        const res = await apiRequest<{ id: number }>('/journey', { method: 'POST', body: payload });
        setSelectedId(res.id);
        setNotice('Yeni kurumsal dönüm noktası eklendi.');
      }
      setEditorOpen(false);
      await loadJourney();
    } catch (err) {
      setError((err as Error).message || 'Kayıt kaydedilemedi.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleArchive = async (ev: JourneyEventRecord) => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/journey/${ev.id}`, {
        method: 'PATCH',
        body: { isArchived: !ev.isArchived },
      });
      setNotice(ev.isArchived ? 'Kayıt arşivden çıkarıldı.' : 'Kayıt arşivlendi.');
      await loadJourney();
    } catch (err) {
      setError((err as Error).message || 'Arşiv durumu güncellenemedi.');
    }
  };

  const clearFilters = () => {
    setCategoryFilter('all');
    setTimeframeFilter('all');
    setYearFilter('all');
    setSearchQuery('');
  };

  const hasActiveFilters =
    categoryFilter !== 'all' || timeframeFilter !== 'all' || yearFilter !== 'all' || Boolean(searchQuery.trim());

  const pastCount = events.filter((e) => !e.isFuturePlan).length;
  const futureCount = events.filter((e) => e.isFuturePlan).length;

  return (
    <div className="space-y-4">
      {/* Main Anthracite Gallery Surface */}
      <section
        aria-labelledby="cmp-journey-heading"
        className="rounded-2xl bg-[#14171A] text-[#F3F4F6] border border-white/10 overflow-hidden"
      >
        {/* Header Bar */}
        <div className="px-5 py-5 sm:px-7 sm:py-6 border-b border-white/10 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#34D399]">
              Kurumsal Hafıza &amp; Kronoloji
            </p>
            <h1 id="cmp-journey-heading" className="text-2xl sm:text-[28px] font-semibold tracking-tight text-white">
              CMP&apos;nin Yolculuğu
            </h1>
            <p className="text-sm text-[#D1D5DB] leading-relaxed">
              Çağdaş Müzik Platformu&apos;nun kuruluşundan bugüne uzanan kurumsal hafızası, sanatsal üretimleri ve gelecek dönem hedefleri.
            </p>
          </div>

          <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">
            {/* View Mode Toggle: Horizontal Timeline vs Accessible Chronological List */}
            <div
              role="group"
              aria-label="Görünüm seçimi"
              className="inline-flex rounded-xl bg-white/[0.05] border border-white/10 p-1"
            >
              <button
                type="button"
                onClick={() => setViewMode('horizontal')}
                aria-pressed={viewMode === 'horizontal'}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10B981] ${
                  viewMode === 'horizontal'
                    ? 'bg-[#10B981] text-[#052E1F] font-semibold'
                    : 'text-[#D1D5DB] hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  linear_scale
                </span>
                Yatay Çizelge
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-pressed={viewMode === 'list'}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10B981] ${
                  viewMode === 'list'
                    ? 'bg-[#10B981] text-[#052E1F] font-semibold'
                    : 'text-[#D1D5DB] hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  format_list_bulleted
                </span>
                Kronolojik Liste
              </button>
            </div>

            {canManage && (
              <button
                type="button"
                onClick={openCreateEditor}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#052E1F] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                  add
                </span>
                Yeni Dönüm Noktası
              </button>
            )}
          </div>
        </div>

        {/* Filter & Year Navigation Strip */}
        <div className="px-5 py-3.5 sm:px-7 border-b border-white/10 bg-[#181C20] flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Timeframe filter */}
            <div role="group" aria-label="Dönem filtresi" className="inline-flex rounded-lg bg-white/[0.04] border border-white/10 p-0.5">
              {(
                [
                  { id: 'all', label: 'Tümü' },
                  { id: 'past', label: 'Geçmiş & Bugün' },
                  { id: 'future', label: 'Planlanan Hedefler' },
                ] as const
              ).map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setTimeframeFilter(tf.id)}
                  aria-pressed={timeframeFilter === tf.id}
                  className={`min-h-[36px] px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#10B981] ${
                    timeframeFilter === tf.id
                      ? 'bg-white/15 text-white font-semibold'
                      : 'text-[#D1D5DB] hover:text-white'
                  }`}
                >
                  {tf.label}
                </button>
              ))}
            </div>

            {/* Category filter */}
            <label className="inline-flex items-center gap-2 text-xs text-[#D1D5DB]">
              <span className="sr-only">Kategori filtresi</span>
              <select
                aria-label="Kategori filtresi"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'all' | JourneyCategory)}
                className="min-h-[38px] rounded-lg bg-[#14171A] border border-white/15 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#10B981]"
              >
                <option value="all">Tüm Kategoriler</option>
                {CATEGORY_ORDER.map((cat) => (
                  <option key={cat} value={cat}>
                    {JOURNEY_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </label>

            {/* Search input */}
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <span
                className="material-symbols-outlined text-[16px] text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              >
                search
              </span>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Başlık veya özet ara..."
                aria-label="Yolculuk kayıtlarında ara"
                className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-lg bg-[#14171A] border border-white/15 text-xs text-white placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#10B981]"
              />
            </div>

            {canManage && (
              <label className="inline-flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer select-none ml-auto">
                <input
                  type="checkbox"
                  checked={includeArchived}
                  onChange={(e) => setIncludeArchived(e.target.checked)}
                  className="rounded border-white/30 bg-[#14171A] accent-[#10B981] h-4 w-4"
                />
                Arşivlenenleri göster
              </label>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="min-h-[36px] px-2.5 text-xs text-[#34D399] hover:text-[#6EE7B7] underline underline-offset-4 cursor-pointer"
              >
                Filtreleri temizle
              </button>
            )}
          </div>

          {/* Year Jump Row + Summary counts */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Yıllara göre gezinme">
              <span className="text-[11px] uppercase tracking-wider text-[#9CA3AF] mr-1">Yıllar:</span>
              <button
                type="button"
                onClick={() => setYearFilter('all')}
                aria-pressed={yearFilter === 'all'}
                className={`min-h-[32px] px-2.5 py-1 rounded-md text-xs font-medium tabular-nums transition-colors cursor-pointer ${
                  yearFilter === 'all'
                    ? 'text-[#34D399] bg-[#10B981]/15 font-semibold'
                    : 'text-[#D1D5DB] hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                Tümü
              </button>
              {years.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setYearFilter(yr)}
                  aria-pressed={yearFilter === yr}
                  className={`min-h-[32px] px-2.5 py-1 rounded-md text-xs font-medium tabular-nums transition-colors cursor-pointer ${
                    yearFilter === yr
                      ? 'text-[#34D399] bg-[#10B981]/15 font-semibold'
                      : 'text-[#D1D5DB] hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>

            <p className="text-xs text-[#9CA3AF] tabular-nums">
              {events.length} kayıt · {pastCount} gerçekleşen · {futureCount} planlanan hedef
            </p>
          </div>
        </div>

        {/* Inline Feedback Banners */}
        {(error || notice) && (
          <div
            role="status"
            className={`px-5 sm:px-7 py-3 text-xs flex items-center justify-between border-b border-white/10 ${
              error ? 'bg-rose-950/50 text-rose-200' : 'bg-[#064E3B]/45 text-[#A7F3D0]'
            }`}
          >
            <span>{error || notice}</span>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setNotice(null);
              }}
              className="text-current opacity-80 hover:opacity-100 underline cursor-pointer"
            >
              Kapat
            </button>
          </div>
        )}

        {/* Inline Editor Drawer (Authorized Managers Only) */}
        {canManage && editorOpen && (
          <form
            onSubmit={handleSave}
            className="px-5 py-5 sm:px-7 border-b border-white/10 bg-[#1B2026] space-y-4"
            aria-label={draft.id ? 'Zaman çizelgesi kaydını düzenle' : 'Yeni zaman çizelgesi kaydı ekle'}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">
                {draft.id ? 'Dönüm Noktasını Düzenle' : 'Yeni Dönüm Noktası Ekle'}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="min-h-[36px] px-2.5 rounded-lg text-xs text-[#D1D5DB] hover:bg-white/10 cursor-pointer"
              >
                Vazgeç
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="space-y-1 text-xs">
                <span className="text-[#D1D5DB]">Tarih *</span>
                <input
                  type="date"
                  required
                  value={draft.eventDate}
                  onChange={(e) => setDraft((d) => ({ ...d, eventDate: e.target.value }))}
                  className="w-full min-h-[40px] rounded-lg bg-[#14171A] border border-white/15 px-3 text-white focus:outline-none focus:border-[#10B981]"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-[#D1D5DB]">Tarih Hassasiyeti</span>
                <select
                  value={draft.datePrecision}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, datePrecision: e.target.value as JourneyDatePrecision }))
                  }
                  className="w-full min-h-[40px] rounded-lg bg-[#14171A] border border-white/15 px-3 text-white focus:outline-none focus:border-[#10B981]"
                >
                  {(Object.keys(JOURNEY_DATE_PRECISION_LABELS) as JourneyDatePrecision[]).map((p) => (
                    <option key={p} value={p}>
                      {JOURNEY_DATE_PRECISION_LABELS[p]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-[#D1D5DB]">Kategori *</span>
                <select
                  value={draft.category}
                  onChange={(e) => setDraft((d) => ({ ...d, category: e.target.value as JourneyCategory }))}
                  className="w-full min-h-[40px] rounded-lg bg-[#14171A] border border-white/15 px-3 text-white focus:outline-none focus:border-[#10B981]"
                >
                  {CATEGORY_ORDER.map((cat) => (
                    <option key={cat} value={cat}>
                      {JOURNEY_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="space-y-1 text-xs md:col-span-2">
                <span className="text-[#D1D5DB]">Başlık *</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={draft.title}
                  onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                  placeholder="Örn. Yeni Sezon Açılış Konseri veya Kurumsal İş Birliği"
                  className="w-full min-h-[40px] rounded-lg bg-[#14171A] border border-white/15 px-3 text-white placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#10B981]"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-[#D1D5DB]">Görünürlük Seviyesi</span>
                <select
                  value={draft.visibility}
                  onChange={(e) => setDraft((d) => ({ ...d, visibility: e.target.value as JourneyVisibility }))}
                  className="w-full min-h-[40px] rounded-lg bg-[#14171A] border border-white/15 px-3 text-white focus:outline-none focus:border-[#10B981]"
                >
                  {VISIBILITY_ORDER.map((vis) => (
                    <option key={vis} value={vis}>
                      {JOURNEY_VISIBILITY_LABELS[vis]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-[#D1D5DB]">Kısa Özet</span>
              <input
                type="text"
                value={draft.shortSummary}
                onChange={(e) => setDraft((d) => ({ ...d, shortSummary: e.target.value }))}
                placeholder="Zaman çizelgesinde ilk bakışta görünecek kısa özet..."
                className="w-full min-h-[40px] rounded-lg bg-[#14171A] border border-white/15 px-3 text-white placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#10B981]"
              />
            </label>

            <label className="block space-y-1 text-xs">
              <span className="text-[#D1D5DB]">Detaylı Açıklama (Opsiyonel)</span>
              <textarea
                rows={3}
                value={draft.detailedDescription}
                onChange={(e) => setDraft((d) => ({ ...d, detailedDescription: e.target.value }))}
                placeholder="Arşiv notları, arka plan bilgisi veya katkılar..."
                className="w-full rounded-lg bg-[#14171A] border border-white/15 p-3 text-white placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#10B981]"
              />
            </label>

            {linkOptions && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className="space-y-1 text-xs">
                  <span className="text-[#D1D5DB]">İlgili Birim (Opsiyonel)</span>
                  <select
                    value={draft.relatedUnitId}
                    onChange={(e) => setDraft((d) => ({ ...d, relatedUnitId: e.target.value }))}
                    className="w-full min-h-[40px] rounded-lg bg-[#14171A] border border-white/15 px-3 text-white focus:outline-none focus:border-[#10B981]"
                  >
                    <option value="">Seçilmedi</option>
                    {linkOptions.units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-[#D1D5DB]">İlgili Proje (Opsiyonel)</span>
                  <select
                    value={draft.relatedProjectId}
                    onChange={(e) => setDraft((d) => ({ ...d, relatedProjectId: e.target.value }))}
                    className="w-full min-h-[40px] rounded-lg bg-[#14171A] border border-white/15 px-3 text-white focus:outline-none focus:border-[#10B981]"
                  >
                    <option value="">Seçilmedi</option>
                    {linkOptions.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} · {p.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-[#D1D5DB]">İlgili Etkinlik (Opsiyonel)</span>
                  <select
                    value={draft.relatedEventId}
                    onChange={(e) => setDraft((d) => ({ ...d, relatedEventId: e.target.value }))}
                    className="w-full min-h-[40px] rounded-lg bg-[#14171A] border border-white/15 px-3 text-white focus:outline-none focus:border-[#10B981]"
                  >
                    <option value="">Seçilmedi</option>
                    {linkOptions.events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.title}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs">
                <span className="text-[#D1D5DB]">Belge / Bağlantı URL (HTTPS veya /yol)</span>
                <input
                  type="text"
                  value={draft.documentUrl}
                  onChange={(e) => setDraft((d) => ({ ...d, documentUrl: e.target.value }))}
                  placeholder="https://... veya /documents"
                  className="w-full min-h-[40px] rounded-lg bg-[#14171A] border border-white/15 px-3 text-white placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#10B981]"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-[#D1D5DB]">Bağlantı Etiketi</span>
                <input
                  type="text"
                  value={draft.documentLabel}
                  onChange={(e) => setDraft((d) => ({ ...d, documentLabel: e.target.value }))}
                  placeholder="Örn. Basın Bülteni veya Program Kitapçığı"
                  className="w-full min-h-[40px] rounded-lg bg-[#14171A] border border-white/15 px-3 text-white placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#10B981]"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <label className="inline-flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.isFuturePlan}
                  onChange={(e) => setDraft((d) => ({ ...d, isFuturePlan: e.target.checked }))}
                  className="rounded border-white/30 bg-[#14171A] accent-[#10B981] h-4 w-4"
                />
                Gelecek dönem planlanan hedef / dönüm noktası olarak işaretle
              </label>

              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-[#052E1F] text-xs font-semibold cursor-pointer"
              >
                {saving ? 'Kaydediliyor...' : draft.id ? 'Değişiklikleri Kaydet' : 'Kaydı Ekle'}
              </button>
            </div>
          </form>
        )}

        {/* Loading / Empty State */}
        {loading ? (
          <div className="px-6 py-16 text-center text-sm text-[#9CA3AF]">
            Kurumsal zaman çizelgesi yükleniyor...
          </div>
        ) : events.length === 0 ? (
          <div className="px-6 py-16 text-center space-y-3">
            <p className="text-sm text-[#D1D5DB]">Seçili filtrelere uygun zaman çizelgesi kaydı bulunamadı.</p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="min-h-[38px] px-4 py-1.5 rounded-lg border border-white/15 text-xs text-[#34D399] hover:bg-white/[0.06] cursor-pointer"
              >
                Tüm Kayıtları Göster
              </button>
            )}
          </div>
        ) : viewMode === 'horizontal' ? (
          /* HORIZONTAL INTERACTIVE TIMELINE MODE */
          <div>
            {/* Navigation controls above the axis */}
            <div className="px-5 sm:px-7 pt-5 pb-2 flex items-center justify-between gap-3">
              <p className="text-xs text-[#9CA3AF]">
                Bir noktaya tıklayarak veya sol/sağ ok tuşlarıyla yıllar arasında gezinin.
              </p>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (selectedIndex > 0) focusAndSelectIndex(selectedIndex - 1);
                    else scrollRailBy(-260);
                  }}
                  disabled={selectedIndex <= 0}
                  aria-label="Önceki dönüm noktası"
                  className="min-h-[38px] min-w-[38px] px-2.5 rounded-lg border border-white/15 text-[#D1D5DB] hover:text-white hover:bg-white/[0.06] disabled:opacity-35 inline-flex items-center justify-center gap-1 text-xs cursor-pointer focus-visible:outline-2 focus-visible:outline-[#10B981]"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    chevron_left
                  </span>
                  <span className="hidden sm:inline">Önceki</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedIndex >= 0 && selectedIndex < events.length - 1) {
                      focusAndSelectIndex(selectedIndex + 1);
                    } else {
                      scrollRailBy(260);
                    }
                  }}
                  disabled={selectedIndex >= events.length - 1}
                  aria-label="Sonraki dönüm noktası"
                  className="min-h-[38px] min-w-[38px] px-2.5 rounded-lg border border-white/15 text-[#D1D5DB] hover:text-white hover:bg-white/[0.06] disabled:opacity-35 inline-flex items-center justify-center gap-1 text-xs cursor-pointer focus-visible:outline-2 focus-visible:outline-[#10B981]"
                >
                  <span className="hidden sm:inline">Sonraki</span>
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    chevron_right
                  </span>
                </button>
              </div>
            </div>

            {/* Scrollable Horizontal Rail */}
            <div
              ref={railRef}
              className="relative overflow-x-auto px-5 sm:px-7 py-6 focus-within:outline-none"
              aria-label="CMP'nin Yolculuğu yatay zaman çizelgesi"
            >
              <div className="relative inline-flex items-start min-w-full">
                {/* Delicate Thin Horizontal Axis */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 right-0 top-[54px] h-px bg-white/15"
                />

                <div
                  role="tablist"
                  aria-label="Kronolojik olaylar"
                  className="relative flex items-start gap-4 sm:gap-8 min-w-full justify-between"
                >
                  {events.map((ev, idx) => {
                    const isSelected = selectedEvent?.id === ev.id;
                    const prevYear = idx > 0 ? events[idx - 1].eventDate.slice(0, 4) : null;
                    const currYear = ev.eventDate.slice(0, 4);
                    const showYearBadge = prevYear !== currYear;

                    return (
                      <div
                        key={ev.id}
                        className="relative flex flex-col items-center shrink-0 w-[180px] sm:w-[220px]"
                      >
                        {/* Year + Date Label above axis (no duplicate year when precision is 'year') */}
                        <div className="h-[32px] flex flex-col items-center justify-end pb-1">
                          {ev.datePrecision === 'year' ? (
                            <span
                              className={`text-xs font-semibold tracking-wider tabular-nums ${
                                isSelected ? 'text-[#34D399]' : 'text-[#D1D5DB]'
                              }`}
                            >
                              {currYear}
                            </span>
                          ) : (
                            <>
                              {showYearBadge && (
                                <span
                                  className={`text-[10px] font-semibold tracking-wider tabular-nums ${
                                    isSelected ? 'text-[#34D399]' : 'text-[#9CA3AF]'
                                  }`}
                                >
                                  {currYear}
                                </span>
                              )}
                              <span className="text-[11px] text-[#D1D5DB] tabular-nums">
                                {formatAxisTickDate(ev.eventDate, ev.datePrecision)}
                              </span>
                            </>
                          )}
                        </div>

                        {/* Interactive Dot Button (44x44 accessible target) */}
                        <button
                          ref={(el) => {
                            if (el) nodeButtonRefs.current.set(ev.id, el);
                            else nodeButtonRefs.current.delete(ev.id);
                          }}
                          type="button"
                          role="tab"
                          id={`journey-tab-${ev.id}`}
                          aria-selected={isSelected}
                          aria-controls="journey-detail-panel"
                          tabIndex={isSelected ? 0 : -1}
                          onClick={() => setSelectedId(ev.id)}
                          onKeyDown={(e) => handleTimelineKeyDown(e, idx)}
                          className="group relative z-10 h-11 w-11 flex items-center justify-center rounded-full cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10B981]"
                          aria-label={`${formatJourneyDate(ev.eventDate, ev.datePrecision)}: ${ev.title}`}
                        >
                          {ev.isFuturePlan ? (
                            <span
                              className={`block rounded-full transition-all ${
                                isSelected
                                  ? 'h-4 w-4 border-2 border-dashed border-[#10B981] bg-[#10B981]/30 ring-4 ring-[#10B981]/25 scale-110'
                                  : 'h-3.5 w-3.5 border-2 border-dashed border-[#9CA3AF] bg-[#14171A] group-hover:border-[#34D399]'
                              }`}
                            />
                          ) : (
                            <span
                              className={`block rounded-full transition-all ${
                                isSelected
                                  ? 'h-4 w-4 bg-[#10B981] ring-4 ring-[#10B981]/30 scale-110'
                                  : 'h-3 w-3 bg-[#9CA3AF] group-hover:bg-[#34D399] group-hover:scale-110'
                              }`}
                            />
                          )}
                        </button>

                        {/* Vertical emerald highlight connector for active item */}
                        <div
                          aria-hidden="true"
                          className={`w-px h-3 transition-colors ${
                            isSelected ? 'bg-[#10B981]' : 'bg-white/10'
                          }`}
                        />

                        {/* Node Caption below axis */}
                        <button
                          type="button"
                          onClick={() => setSelectedId(ev.id)}
                          tabIndex={-1}
                          className={`mt-1.5 text-center px-2 py-1.5 rounded-lg transition-colors cursor-pointer w-full ${
                            isSelected
                              ? 'bg-white/[0.06] text-white'
                              : 'text-[#D1D5DB] hover:text-white hover:bg-white/[0.03]'
                          }`}
                        >
                          <p
                            className={`text-xs leading-snug line-clamp-2 ${
                              isSelected ? 'font-semibold text-white' : 'font-medium'
                            }`}
                          >
                            {ev.title}
                          </p>
                          <p className="mt-1 text-[11px] text-[#9CA3AF] truncate">
                            {ev.isFuturePlan ? 'Planlanan Hedef · ' : ''}
                            {JOURNEY_CATEGORY_LABELS[ev.category]}
                          </p>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Selected Event Detail Panel */}
            {selectedEvent && (
              <div
                id="journey-detail-panel"
                role="tabpanel"
                aria-labelledby={`journey-tab-${selectedEvent.id}`}
                className="border-t border-white/10 bg-[#181C20] px-5 py-6 sm:px-7 sm:py-7"
              >
                <div className="max-w-4xl space-y-4">
                  {/* Metadata Line (Zero static pill clutter — clean typographic dot separators) */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                      <span className="font-semibold text-[#34D399] tabular-nums">
                        {formatJourneyDate(selectedEvent.eventDate, selectedEvent.datePrecision)}
                      </span>
                      <span aria-hidden="true" className="text-white/25">
                        ·
                      </span>
                      <span className="text-[#E5E7EB]">
                        {JOURNEY_CATEGORY_LABELS[selectedEvent.category]}
                      </span>
                      <span aria-hidden="true" className="text-white/25">
                        ·
                      </span>
                      <span className="text-[#9CA3AF]">
                        {selectedEvent.isFuturePlan ? 'Planlanan Hedef' : 'Gerçekleşen Kayıt'}
                      </span>
                      <span aria-hidden="true" className="text-white/25">
                        ·
                      </span>
                      <span className="text-[#9CA3AF]">
                        {JOURNEY_VISIBILITY_LABELS[selectedEvent.visibility]}
                      </span>
                      {selectedEvent.isArchived && (
                        <>
                          <span aria-hidden="true" className="text-white/25">
                            ·
                          </span>
                          <span className="text-amber-300 font-medium">Arşivlendi</span>
                        </>
                      )}
                    </div>

                    {canManage && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditEditor(selectedEvent)}
                          className="min-h-[36px] px-3 py-1 rounded-lg border border-white/15 text-xs text-[#E5E7EB] hover:bg-white/[0.07] cursor-pointer"
                        >
                          Düzenle
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleArchive(selectedEvent)}
                          className="min-h-[36px] px-3 py-1 rounded-lg border border-white/15 text-xs text-[#D1D5DB] hover:bg-white/[0.07] cursor-pointer"
                        >
                          {selectedEvent.isArchived ? 'Arşivden Çıkar' : 'Arşivle'}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Title & Descriptions */}
                  <div className="space-y-2.5">
                    <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-white">
                      {selectedEvent.title}
                    </h2>
                    {selectedEvent.shortSummary && (
                      <p className="text-sm sm:text-[15px] text-[#E5E7EB] leading-relaxed">
                        {selectedEvent.shortSummary}
                      </p>
                    )}
                    {selectedEvent.detailedDescription && (
                      <p className="text-sm text-[#B8C0CC] leading-relaxed whitespace-pre-line">
                        {selectedEvent.detailedDescription}
                      </p>
                    )}
                  </div>

                  {/* Related Institutional Links & Document */}
                  {(selectedEvent.relatedUnitName ||
                    selectedEvent.relatedProjectTitle ||
                    selectedEvent.relatedEventTitle ||
                    selectedEvent.documentUrl) && (
                    <div className="pt-4 border-t border-white/10 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
                      {selectedEvent.relatedUnitName && (
                        <span className="inline-flex items-center gap-1.5 text-[#D1D5DB]">
                          <span className="material-symbols-outlined text-[15px] text-[#34D399]" aria-hidden="true">
                            account_tree
                          </span>
                          Birim: <strong className="font-medium text-white">{selectedEvent.relatedUnitName}</strong>
                        </span>
                      )}
                      {selectedEvent.relatedProjectTitle && (
                        <button
                          type="button"
                          onClick={() => onNavigatePath?.('/projects')}
                          className="inline-flex items-center gap-1.5 text-[#D1D5DB] hover:text-[#34D399] cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[15px] text-[#34D399]" aria-hidden="true">
                            work
                          </span>
                          Proje: <span className="underline underline-offset-4">{selectedEvent.relatedProjectTitle}</span>
                        </button>
                      )}
                      {selectedEvent.relatedEventTitle && (
                        <button
                          type="button"
                          onClick={() => onNavigatePath?.('/events')}
                          className="inline-flex items-center gap-1.5 text-[#D1D5DB] hover:text-[#34D399] cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[15px] text-[#34D399]" aria-hidden="true">
                            event
                          </span>
                          Etkinlik: <span className="underline underline-offset-4">{selectedEvent.relatedEventTitle}</span>
                        </button>
                      )}
                      {selectedEvent.documentUrl &&
                        (selectedEvent.documentUrl.startsWith('/') ? (
                          <button
                            type="button"
                            onClick={() => onNavigatePath?.(selectedEvent.documentUrl)}
                            className="inline-flex items-center gap-1.5 text-[#34D399] hover:text-[#6EE7B7] font-medium cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                              description
                            </span>
                            {selectedEvent.documentLabel || 'İlgili Belgeyi Aç'}
                          </button>
                        ) : (
                          <a
                            href={selectedEvent.documentUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-[#34D399] hover:text-[#6EE7B7] font-medium"
                          >
                            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                              open_in_new
                            </span>
                            {selectedEvent.documentLabel || 'Bağlantıyı Aç'}
                          </a>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          /* ACCESSIBLE CHRONOLOGICAL LIST VIEW */
          <ol className="divide-y divide-white/10" aria-label="CMP'nin Yolculuğu kronolojik listesi">
            {events.map((ev) => (
              <li
                key={ev.id}
                className="px-5 py-5 sm:px-7 hover:bg-white/[0.025] transition-colors"
              >
                <div className="flex flex-col sm:flex-row sm:items-start gap-4">
                  <div className="sm:w-44 shrink-0 space-y-0.5">
                    <p className="text-sm font-semibold text-[#34D399] tabular-nums">
                      {formatJourneyDate(ev.eventDate, ev.datePrecision)}
                    </p>
                    <p className="text-xs text-[#9CA3AF]">
                      {ev.isFuturePlan ? 'Planlanan Hedef' : 'Gerçekleşen Kayıt'}
                    </p>
                  </div>

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-base font-semibold text-white">{ev.title}</h2>
                      {canManage && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditEditor(ev)}
                            className="min-h-[34px] px-2.5 rounded-lg border border-white/15 text-xs text-[#E5E7EB] hover:bg-white/[0.07] cursor-pointer"
                          >
                            Düzenle
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleArchive(ev)}
                            className="min-h-[34px] px-2.5 rounded-lg border border-white/15 text-xs text-[#D1D5DB] hover:bg-white/[0.07] cursor-pointer"
                          >
                            {ev.isArchived ? 'Arşivden Çıkar' : 'Arşivle'}
                          </button>
                        </div>
                      )}
                    </div>

                    <p className="text-xs text-[#9CA3AF]">
                      {JOURNEY_CATEGORY_LABELS[ev.category]} · {JOURNEY_VISIBILITY_LABELS[ev.visibility]}
                      {ev.relatedUnitName ? ` · ${ev.relatedUnitName}` : ''}
                      {ev.isArchived ? ' · Arşivlendi' : ''}
                    </p>

                    {ev.shortSummary && <p className="text-sm text-[#E5E7EB] leading-relaxed">{ev.shortSummary}</p>}
                    {ev.detailedDescription && (
                      <p className="text-xs text-[#B8C0CC] leading-relaxed whitespace-pre-line">
                        {ev.detailedDescription}
                      </p>
                    )}

                    {ev.documentUrl &&
                      (ev.documentUrl.startsWith('/') ? (
                        <button
                          type="button"
                          onClick={() => onNavigatePath?.(ev.documentUrl)}
                          className="inline-flex items-center gap-1 text-xs text-[#34D399] hover:text-[#6EE7B7] font-medium cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                            description
                          </span>
                          {ev.documentLabel || 'İlgili Belgeyi Aç'}
                        </button>
                      ) : (
                        <a
                          href={ev.documentUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-[#34D399] hover:text-[#6EE7B7] font-medium"
                        >
                          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                            open_in_new
                          </span>
                          {ev.documentLabel || 'Bağlantıyı Aç'}
                        </a>
                      ))}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
