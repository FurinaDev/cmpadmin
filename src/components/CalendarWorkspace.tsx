import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Globe,
  Layers,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { api } from '../lib/api.ts';

interface CalendarItem {
  id: string;
  numericId: number;
  sourceType:
    | 'calendar_event'
    | 'event'
    | 'meeting'
    | 'rehearsal'
    | 'open_call'
    | 'task'
    | 'announcement'
    | 'comms_content';
  editable: boolean;
  title: string;
  description: string;
  scope: string;
  unitId: number | null;
  unitName: string | null;
  startAt: string;
  endAt: string;
  location: string;
  category: string;
  colorHex: string;
  sharedToMaster: boolean;
  visibilityNote?: string;
  version?: number;
  creatorName?: string;
  detailPath?: string;
  detailLabel?: string;
}

interface CalendarMeta {
  viewMode: string;
  typeFilter: string;
  canCreate: boolean;
  isAdvisory: boolean;
  accessibleUnits: { id: number; name: string; slug: string }[];
  myUnitIds: number[];
  coordinatedUnitIds: number[];
  isMultiUnitCoordinator: boolean;
}

interface GoogleWorkspaceStatus {
  configured?: boolean;
  connected?: boolean;
}

interface CalendarWorkspaceProps {
  units: { id: number; name: string; slug: string }[];
  lockedUnitId?: number | null;
  lockedUnitName?: string;
  isExecutive: boolean;
  onNavigatePath?: (path: string, extra?: { taskId?: number; unitId?: number }) => void;
}

type PrimaryLens = 'master' | 'personal' | 'unit';
type TypeFilterKey = 'all' | 'event' | 'meeting' | 'task' | 'comms_announcement' | 'rehearsal_call';

const TYPE_FILTERS: { key: TypeFilterKey; label: string; hideForAdvisory?: boolean }[] = [
  { key: 'all', label: 'Tümü' },
  { key: 'event', label: 'Etkinlik & Konser' },
  { key: 'meeting', label: 'Toplantılar' },
  { key: 'task', label: 'Görev Terminleri', hideForAdvisory: true },
  { key: 'comms_announcement', label: 'Duyuru & Yayın' },
  { key: 'rehearsal_call', label: 'Prova & Çağrılar' },
];

const CATEGORIES = [
  { value: 'meeting', label: 'Toplantı', color: '#004AC6' },
  { value: 'concert', label: 'Konser / Etkinlik', color: '#0F766E' },
  { value: 'deadline', label: 'Kurumsal Tarih / Termin', color: '#D97706' },
  { value: 'production', label: 'Birim Çalışması / Prodüksiyon', color: '#0369A1' },
  { value: 'rehearsal', label: 'Prova', color: '#2563EB' },
  { value: 'open_call', label: 'Açık Çağrı / Son Başvuru', color: '#7C3AED' },
];

const WEEKDAYS_TR = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const HOURS_SLOTS = Array.from({ length: 13 }, (_, i) => `${String(i + 9).padStart(2, '0')}:00`);

function formatIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function sourceTypeBadgeLabel(sourceType: CalendarItem['sourceType']): string {
  switch (sourceType) {
    case 'task':
      return 'Görev Termini';
    case 'event':
      return 'Kurumsal Etkinlik';
    case 'meeting':
      return 'Kurumsal Toplantı';
    case 'rehearsal':
      return 'Ensemble Provası';
    case 'open_call':
      return 'Açık Çağrı';
    case 'announcement':
      return 'Kurumsal Duyuru';
    case 'comms_content':
      return 'İletişim Yayını';
    default:
      return 'Takvim Kaydı';
  }
}

export const CalendarWorkspace: React.FC<CalendarWorkspaceProps> = ({
  units,
  lockedUnitId = null,
  lockedUnitName,
  isExecutive,
  onNavigatePath,
}) => {
  const [items, setItems] = useState<CalendarItem[]>([]);
  const [meta, setMeta] = useState<CalendarMeta>({
    viewMode: lockedUnitId ? 'unit' : 'master',
    typeFilter: 'all',
    canCreate: true,
    isAdvisory: false,
    accessibleUnits: units,
    myUnitIds: [],
    coordinatedUnitIds: [],
    isMultiUnitCoordinator: false,
  });
  const [googleStatus, setGoogleStatus] = useState<GoogleWorkspaceStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [conflicts, setConflicts] = useState<{ id: number; title: string; startAt: string; location: string }[]>([]);
  const [impactNotice, setImpactNotice] = useState<string>('');

  // Primary navigation & filters
  const [lens, setLens] = useState<PrimaryLens>(lockedUnitId ? 'unit' : 'master');
  const [typeFilter, setTypeFilter] = useState<TypeFilterKey>('all');
  const [unitSelectionMode, setUnitSelectionMode] = useState<'my_units' | 'all' | 'custom'>('my_units');
  const [selectedUnitIds, setSelectedUnitIds] = useState<number[]>(lockedUnitId ? [lockedUnitId] : []);
  const [displayMode, setDisplayMode] = useState<'month' | 'week' | 'day' | 'agenda'>('month');
  const [cursorDate, setCursorDate] = useState<Date>(() => new Date());

  // Drag & undo
  const [dragItemId, setDragItemId] = useState<string | null>(null);
  const [hoverDropKey, setHoverDropKey] = useState<string | null>(null);
  const [lastMoveUndo, setLastMoveUndo] = useState<{ id: string; prevStart: string; prevEnd: string } | null>(null);

  // Create & Detail drawers
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [selectedItem, setSelectedItem] = useState<CalendarItem | null>(null);
  const [isEditingDetail, setIsEditingDetail] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [savingDetail, setSavingDetail] = useState(false);

  const [formTitle, setFormTitle] = useState('');
  const [formDate, setFormDate] = useState(() => formatIsoDate(new Date()));
  const [formTime, setFormTime] = useState('14:00');
  const [formCategory, setFormCategory] = useState('meeting');
  const [formScope, setFormScope] = useState<'organization' | 'unit' | 'personal'>(
    lockedUnitId ? 'unit' : isExecutive ? 'organization' : 'unit',
  );
  const [formLocation, setFormLocation] = useState('');
  const [formGoogleMeetUrl, setFormGoogleMeetUrl] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formUnitId, setFormUnitId] = useState<string>(lockedUnitId ? String(lockedUnitId) : '');
  const [formSharedToMaster, setFormSharedToMaster] = useState(true);
  const [showExtraCreateFields, setShowExtraCreateFields] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncingGoogle, setSyncingGoogle] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .get<GoogleWorkspaceStatus>('/google-workspace/status')
      .then((res) => {
        if (active) setGoogleStatus(res);
      })
      .catch(() => {
        if (active) setGoogleStatus({ configured: false, connected: false });
      });
    return () => {
      active = false;
    };
  }, []);

  const loadEvents = useCallback(async () => {
    setError('');
    try {
      const activeViewMode = lockedUnitId ? 'unit' : lens;
      const qs = new URLSearchParams({
        viewMode: activeViewMode,
        typeFilter,
      });

      if (lockedUnitId) {
        qs.set('unitId', String(lockedUnitId));
      } else if (lens === 'unit') {
        if (unitSelectionMode === 'custom' && selectedUnitIds.length > 0) {
          qs.set('unitIds', selectedUnitIds.join(','));
        } else if (unitSelectionMode === 'my_units') {
          qs.set('unitScope', 'my_units');
        }
      }

      const res = await api.get<{ items: CalendarItem[]; meta?: CalendarMeta }>(`/calendar/v2/events?${qs.toString()}`);
      setItems(res.items || []);
      if (res.meta) {
        setMeta(res.meta);
        if (!lockedUnitId && !formUnitId && res.meta.accessibleUnits.length > 0) {
          setFormUnitId(String(res.meta.accessibleUnits[0].id));
        }
        if (res.meta.accessibleUnits.length === 0 && !isExecutive) {
          setFormScope('personal');
        }
      }
    } catch (e: any) {
      setError(e?.message || 'Takvim verileri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [lockedUnitId, lens, typeFilter, unitSelectionMode, selectedUnitIds, formUnitId, isExecutive]);

  useEffect(() => {
    void loadEvents();
    const timer = setInterval(() => void loadEvents(), 30000);
    return () => clearInterval(timer);
  }, [loadEvents]);

  useEffect(() => {
    if (!showCreateForm && !selectedItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowCreateForm(false);
        setSelectedItem(null);
        setIsEditingDetail(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCreateForm, selectedItem]);

  const accessibleUnits = meta.accessibleUnits.length > 0 ? meta.accessibleUnits : units;
  const todayIso = formatIsoDate(new Date());
  const cursorIso = formatIsoDate(cursorDate);
  const monthLabel = cursorDate.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });

  const monthDays = useMemo(() => {
    const year = cursorDate.getFullYear();
    const month = cursorDate.getMonth();
    const first = new Date(year, month, 1);
    const startOffset = (first.getDay() + 6) % 7;
    const start = new Date(year, month, 1 - startOffset);
    const cells: { date: Date; iso: string; inMonth: boolean }[] = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      cells.push({ date: d, iso: formatIsoDate(d), inMonth: d.getMonth() === month });
    }
    return cells;
  }, [cursorDate]);

  const weekDays = useMemo(() => {
    const dayOffset = (cursorDate.getDay() + 6) % 7;
    const monday = new Date(cursorDate.getFullYear(), cursorDate.getMonth(), cursorDate.getDate() - dayOffset);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
      return { date: d, iso: formatIsoDate(d) };
    });
  }, [cursorDate]);

  const itemsByDay = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of items) {
      const dayKey = String(item.startAt).slice(0, 10);
      if (!map.has(dayKey)) map.set(dayKey, []);
      map.get(dayKey)!.push(item);
    }
    return map;
  }, [items]);

  const upcomingItems = useMemo(() => {
    return items
      .filter((it) => String(it.startAt).slice(0, 10) >= todayIso)
      .slice(0, 5);
  }, [items, todayIso]);

  function openDetail(item: CalendarItem) {
    setSelectedItem(item);
    setIsEditingDetail(false);
    setEditTitle(item.title);
    setEditLocation(item.location || '');
    setEditDesc(item.description || '');
  }

  function toggleCustomUnit(unitId: number) {
    setUnitSelectionMode('custom');
    setSelectedUnitIds((prev) => {
      if (prev.includes(unitId)) {
        const next = prev.filter((id) => id !== unitId);
        if (next.length === 0) {
          setUnitSelectionMode(meta.myUnitIds.length > 0 ? 'my_units' : 'all');
        }
        return next;
      }
      return [...prev, unitId];
    });
  }

  async function moveEventToDateTime(item: CalendarItem, targetIsoDate: string, targetTime?: string) {
    if (!item.editable) {
      setError('Bu kayıt takvim üzerinden taşınamaz; ilgili kaynak ekranından güncellenebilir.');
      return;
    }
    const existingTime = item.startAt.includes('T') ? item.startAt.slice(11, 16) : '14:00';
    const nextTime = targetTime || existingTime;
    const nextStart = `${targetIsoDate}T${nextTime}:00`;
    const prevStart = item.startAt;
    const prevEnd = item.endAt;

    setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, startAt: nextStart, endAt: nextStart } : x)));
    setConflicts([]);
    setImpactNotice('');
    setSaveState('saving');

    try {
      const resp = await api.patch<{
        ok: boolean;
        version?: number;
        conflicts?: any[];
        impactAnalysis?: { dateChanged: boolean; affectedTasks: number; affectedRehearsals: number; approvalProposed: boolean };
      }>(`/calendar/v2/events/${encodeURIComponent(item.id)}`, {
        startAt: nextStart,
        endAt: nextStart,
        expectedVersion: item.version,
      });

      const nextVersion = resp.version ?? (item.version ? item.version + 1 : 1);
      setItems((prev) =>
        prev.map((x) => (x.id === item.id ? { ...x, startAt: nextStart, endAt: nextStart, version: nextVersion } : x)),
      );
      setLastMoveUndo({ id: item.id, prevStart, prevEnd });
      setFeedback(`"${item.title}" kaydı ${targetIsoDate} ${nextTime} zamanına taşındı.`);
      setSaveState('saved');
      setTimeout(() => setSaveState('idle'), 2500);

      if (resp.conflicts && resp.conflicts.length > 0) {
        setConflicts(resp.conflicts);
      }
      if (resp.impactAnalysis?.approvalProposed) {
        setImpactNotice(
          `Etki analizi: Etkilenebilecek ${resp.impactAnalysis.affectedTasks} görev ve ${resp.impactAnalysis.affectedRehearsals} prova belirlendi; Otomasyon Merkezi onay kuyruğuna öneri eklendi.`,
        );
      }
      if (selectedItem?.id === item.id) {
        setSelectedItem({ ...item, startAt: nextStart, endAt: nextStart, version: nextVersion });
      }
    } catch (e: any) {
      setSaveState('idle');
      setError(e?.message || 'Takvim kaydı taşınamadı.');
      await loadEvents();
    }
  }

  async function handleSaveDetailEdits(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedItem || !selectedItem.editable || !editTitle.trim()) return;
    setSavingDetail(true);
    setError('');
    try {
      const resp = await api.patch<{ ok: boolean; version?: number }>(
        `/calendar/v2/events/${encodeURIComponent(selectedItem.id)}`,
        {
          title: editTitle.trim(),
          location: editLocation.trim(),
          description: editDesc.trim(),
          expectedVersion: selectedItem.version,
        },
      );
      const nextVersion = resp.version ?? (selectedItem.version ? selectedItem.version + 1 : 1);
      const updated = {
        ...selectedItem,
        title: editTitle.trim(),
        location: editLocation.trim(),
        description: editDesc.trim(),
        version: nextVersion,
      };
      setSelectedItem(updated);
      setIsEditingDetail(false);
      setFeedback('Takvim kaydı güncellendi.');
      await loadEvents();
    } catch (err: any) {
      setError(err?.message || 'Takvim kaydı güncellenemedi.');
    } finally {
      setSavingDetail(false);
    }
  }

  async function handleUndoMove() {
    if (!lastMoveUndo) return;
    setSaveState('saving');
    try {
      await api.patch(`/calendar/v2/events/${encodeURIComponent(lastMoveUndo.id)}`, {
        startAt: lastMoveUndo.prevStart,
        endAt: lastMoveUndo.prevEnd,
      });
      setLastMoveUndo(null);
      setConflicts([]);
      setImpactNotice('');
      setFeedback('Son taşıma işlemi geri alındı.');
      setSaveState('saved');
      setTimeout(() => setSaveState('idle'), 2000);
      await loadEvents();
    } catch (e: any) {
      setSaveState('idle');
      setError(e?.message || 'Geri alma başarısız.');
    }
  }

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!formTitle.trim()) return;
    setSaving(true);
    setError('');
    try {
      const resolvedScope = lockedUnitId ? 'unit' : formScope;
      const unitIdNum = lockedUnitId
        ? lockedUnitId
        : resolvedScope === 'unit' && formUnitId
          ? Number(formUnitId)
          : null;
      const catMeta = CATEGORIES.find((c) => c.value === formCategory);
      await api.post('/calendar/v2/events', {
        title: formTitle.trim(),
        description: formGoogleMeetUrl.trim()
          ? `${formDesc.trim()}${formDesc.trim() ? '\n' : ''}Google Meet: ${formGoogleMeetUrl.trim()}`
          : formDesc.trim(),
        scope: resolvedScope,
        unitId: unitIdNum,
        startAt: `${formDate}T${formTime}:00`,
        endAt: `${formDate}T${formTime}:00`,
        location: formLocation.trim(),
        category: formCategory,
        colorHex: catMeta?.color || '#004AC6',
        sharedToMaster: resolvedScope === 'organization' ? true : resolvedScope === 'personal' ? false : formSharedToMaster,
      });
      setFormTitle('');
      setFormDesc('');
      setFormLocation('');
      setFormGoogleMeetUrl('');
      setShowCreateForm(false);
      setFeedback('Yeni takvim kaydı oluşturuldu.');
      await loadEvents();
    } catch (err: any) {
      setError(err?.message || 'Takvim kaydı oluşturulamadı.');
    } finally {
      setSaving(false);
    }
  }

  async function handleGoogleCalendarSync(calendarEventId?: number) {
    setSyncingGoogle(true);
    setError('');
    setFeedback('');
    try {
      const res = await api.post<{ message?: string; syncedCount?: number; ok?: boolean }>(
        '/google-workspace/calendar/sync',
        calendarEventId ? { calendarEventId } : {},
      );
      setFeedback(res.message || `Google Takvim eşitlemesi tamamlandı (${res.syncedCount ?? 0} kayıt).`);
      await loadEvents();
    } catch (err: any) {
      setError(err?.message || 'Google Takvim bağlantısı aktif değil.');
    } finally {
      setSyncingGoogle(false);
    }
  }

  async function handleToggleShareToMaster(item: CalendarItem) {
    try {
      await api.patch(`/calendar/v2/events/${encodeURIComponent(item.id)}`, {
        sharedToMaster: !item.sharedToMaster,
        expectedVersion: item.version,
      });
      setFeedback(
        !item.sharedToMaster
          ? 'Kayıt Ortak CMP Takvimine yansıtıldı.'
          : 'Kaydın Ortak CMP Takvimi paylaşımı kapatıldı.',
      );
      await loadEvents();
      setSelectedItem({ ...item, sharedToMaster: !item.sharedToMaster, version: (item.version || 1) + 1 });
    } catch (e: any) {
      setError(e?.message || 'Paylaşım ayarı güncellenemedi.');
    }
  }

  async function handleDeleteItem(item: CalendarItem) {
    if (item.sourceType !== 'calendar_event') return;
    try {
      await api.delete(`/calendar/v2/events/${encodeURIComponent(item.id)}`);
      setSelectedItem(null);
      setFeedback('Takvim kaydı silindi.');
      await loadEvents();
    } catch (e: any) {
      setError(e?.message || 'Takvim kaydı silinemedi.');
    }
  }

  function shiftCursor(dir: -1 | 1) {
    const next = new Date(cursorDate);
    if (displayMode === 'month') next.setMonth(next.getMonth() + dir);
    else if (displayMode === 'week') next.setDate(next.getDate() + dir * 7);
    else next.setDate(next.getDate() + dir);
    setCursorDate(next);
  }

  const googleConnected = Boolean(googleStatus?.configured && googleStatus?.connected);

  return (
    <div className="space-y-4 cmp-enter">
      {/* Header */}
      <div className="bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#004AC6] dark:text-blue-400">
              {lockedUnitName
                ? `${lockedUnitName} · Birim Takvimi`
                : lens === 'personal'
                  ? 'Kişisel Çalışma Takvimi'
                  : lens === 'unit'
                    ? 'Birim Takvimleri'
                    : 'Ortak CMP Takvimi'}
            </p>
            {saveState === 'saving' && (
              <span className="inline-flex items-center gap-1 text-[11px] text-[#004AC6] dark:text-blue-300 bg-[#EFF6FF] dark:bg-blue-950/50 px-2 py-0.5 rounded-md">
                <Loader2 className="w-3 h-3 animate-spin" /> Kaydediliyor...
              </span>
            )}
            {saveState === 'saved' && (
              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-md">
                <Check className="w-3 h-3" /> Kaydedildi
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              {googleConnected ? 'Google Takvim Bağlı' : 'Yerel CMP Takvimi Aktif · Google Takvim Bağlı Değil'}
            </span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-[#1A1C1C] dark:text-white mt-0.5 tracking-tight">
            {lockedUnitName ? `${lockedUnitName} Çalışma Takvimi` : 'CMP Ortak & Birim Takvimleri'}
          </h1>
          <p className="text-xs text-[#434655] dark:text-slate-400 mt-1">
            {meta.isAdvisory
              ? 'Kurumsal etkinlikler, konserler, açık duyurular ve katıldığınız toplantıları salt-okunur olarak takip edin.'
              : 'Kurumsal etkinlikler, toplantılar, görev teslim tarihleri ve birim planlamalarını tek merkezden yönetin.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {lastMoveUndo && (
            <button
              type="button"
              onClick={handleUndoMove}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-[#F3F3F3] dark:bg-slate-800 text-[#1A1C1C] dark:text-slate-200 hover:bg-[#E8E8E8] dark:hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Geri Al
            </button>
          )}
          {googleConnected && (
            <button
              type="button"
              onClick={() => void handleGoogleCalendarSync()}
              disabled={syncingGoogle}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingGoogle ? 'animate-spin' : ''}`} />
              {syncingGoogle ? 'Eşitleniyor...' : 'Google Takvim Eşitle'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadEvents()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#434655] dark:text-slate-300 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Yenile
          </button>
          {meta.canCreate && (
            <button
              type="button"
              onClick={() => {
                setShowCreateForm((v) => !v);
                setSelectedItem(null);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#004AC6] text-white hover:bg-[#003EA6] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {showCreateForm ? 'Formu Kapat' : 'Yeni Kayıt'}
            </button>
          )}
        </div>
      </div>

      {/* Feedback & Alerts */}
      {error && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="text-rose-500 hover:text-rose-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-xl bg-[#EFF6FF] dark:bg-blue-950/40 border border-[#BFDBFE] dark:border-blue-900 text-xs text-[#004AC6] dark:text-blue-300 flex items-center justify-between gap-2">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback('')} className="text-[#004AC6] dark:text-blue-300 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {impactNotice && (
        <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900 text-xs text-indigo-900 dark:text-indigo-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
          <span>{impactNotice}</span>
        </div>
      )}
      {conflicts.length > 0 && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Aynı günde başka kurumsal kayıtlar tespit edildi:</p>
            <ul className="mt-1 space-y-0.5">
              {conflicts.map((c) => (
                <li key={c.id}>
                  • {c.title} ({c.startAt.slice(11, 16) || 'Gün içi'} {c.location ? `· ${c.location}` : ''})
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Calm Primary Toolbar */}
      <div className="bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl p-4 space-y-3">
        {/* 3 Primary Lenses */}
        {!lockedUnitId && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E8E8] dark:border-slate-800 pb-3">
            <div className="inline-flex flex-wrap rounded-xl bg-[#F3F3F3] dark:bg-slate-800/80 p-1 gap-1">
              <button
                type="button"
                onClick={() => setLens('master')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  lens === 'master'
                    ? 'bg-[#1A1C1C] dark:bg-white text-white dark:text-[#1A1C1C] shadow-xs'
                    : 'text-[#434655] dark:text-slate-300 hover:text-[#1A1C1C] dark:hover:text-white'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                Ortak CMP Takvimi
              </button>
              <button
                type="button"
                onClick={() => setLens('personal')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  lens === 'personal'
                    ? 'bg-[#1A1C1C] dark:bg-white text-white dark:text-[#1A1C1C] shadow-xs'
                    : 'text-[#434655] dark:text-slate-300 hover:text-[#1A1C1C] dark:hover:text-white'
                }`}
              >
                <User className="w-3.5 h-3.5" />
                Kişisel Takvimim
              </button>
              {!meta.isAdvisory && accessibleUnits.length > 0 && (
                <button
                  type="button"
                  onClick={() => setLens('unit')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    lens === 'unit'
                      ? 'bg-[#1A1C1C] dark:bg-white text-white dark:text-[#1A1C1C] shadow-xs'
                      : 'text-[#434655] dark:text-slate-300 hover:text-[#1A1C1C] dark:hover:text-white'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  Birim Takvimleri
                </button>
              )}
            </div>

            {/* Type Filter Strip */}
            <div className="flex flex-wrap items-center gap-1.5">
              {TYPE_FILTERS.filter((f) => !(meta.isAdvisory && f.hideForAdvisory)).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setTypeFilter(f.key)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                    typeFilter === f.key
                      ? 'border-[#004AC6] bg-[#EFF6FF] dark:bg-blue-950/60 text-[#004AC6] dark:text-blue-300'
                      : 'border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#434655] dark:text-slate-300 hover:bg-[#F9F9F9] dark:hover:bg-slate-800'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Unit Selector Bar (supports Multi-Unit Merge) */}
        {!lockedUnitId && lens === 'unit' && accessibleUnits.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-[#E8E8E8] dark:border-slate-800">
            <span className="text-[11px] font-semibold text-[#434655] dark:text-slate-400 mr-1">Birim Seçimi:</span>
            {meta.myUnitIds.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setUnitSelectionMode('my_units');
                  setSelectedUnitIds([]);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  unitSelectionMode === 'my_units'
                    ? 'bg-[#004AC6] text-white'
                    : 'bg-[#F3F3F3] dark:bg-slate-800 text-[#434655] dark:text-slate-300 hover:bg-[#E8E8E8] dark:hover:bg-slate-700'
                }`}
              >
                {meta.isMultiUnitCoordinator ? 'Sorumlu Olduğum Birimler (Birleşik)' : 'Kendi Birimlerim'}
              </button>
            )}
            {isExecutive && (
              <button
                type="button"
                onClick={() => {
                  setUnitSelectionMode('all');
                  setSelectedUnitIds([]);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  unitSelectionMode === 'all'
                    ? 'bg-[#004AC6] text-white'
                    : 'bg-[#F3F3F3] dark:bg-slate-800 text-[#434655] dark:text-slate-300 hover:bg-[#E8E8E8] dark:hover:bg-slate-700'
                }`}
              >
                Tüm Birimler
              </button>
            )}
            {accessibleUnits.map((u) => {
              const active = unitSelectionMode === 'custom' && selectedUnitIds.includes(u.id);
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => toggleCustomUnit(u.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                    active
                      ? 'border-[#004AC6] bg-[#EFF6FF] dark:bg-blue-950/60 text-[#004AC6] dark:text-blue-300'
                      : 'border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#434655] dark:text-slate-300 hover:bg-[#F9F9F9] dark:hover:bg-slate-800'
                  }`}
                >
                  {u.name}
                </button>
              );
            })}
          </div>
        )}

        {/* Date Navigation & Display Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => shiftCursor(-1)}
              className="p-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 text-[#1A1C1C] dark:text-slate-200 cursor-pointer"
              aria-label="Önceki dönem"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setCursorDate(new Date())}
              className="px-3 py-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-xs font-medium text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
            >
              Bugün
            </button>
            <button
              type="button"
              onClick={() => shiftCursor(1)}
              className="p-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 text-[#1A1C1C] dark:text-slate-200 cursor-pointer"
              aria-label="Sonraki dönem"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <span className="ml-1 sm:ml-2 text-sm font-bold text-[#1A1C1C] dark:text-white capitalize">{monthLabel}</span>
          </div>

          <div className="inline-flex rounded-lg border border-[#E8E8E8] dark:border-slate-700 bg-[#F3F3F3] dark:bg-slate-800 p-0.5">
            {(
              [
                ['month', 'Ay'],
                ['week', 'Hafta'],
                ['day', 'Gün'],
                ['agenda', 'Yaklaşanlar'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setDisplayMode(k)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  displayMode === k
                    ? 'bg-white dark:bg-slate-900 text-[#1A1C1C] dark:text-white shadow-xs'
                    : 'text-[#434655] dark:text-slate-400 hover:text-[#1A1C1C] dark:hover:text-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Compact Upcoming Strip (shown in Month/Week/Day views when items exist) */}
      {!loading && displayMode !== 'agenda' && upcomingItems.length > 0 && (
        <div className="bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl px-4 py-3">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#434655] dark:text-slate-400">
              Yaklaşan Önemli Tarihler ({upcomingItems.length})
            </span>
            <button
              type="button"
              onClick={() => setDisplayMode('agenda')}
              className="text-[11px] font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
            >
              Tümünü Gör
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            {upcomingItems.map((it) => (
              <button
                key={it.id}
                type="button"
                onClick={() => openDetail(it)}
                className="text-left p-2.5 rounded-xl border border-[#E8E8E8] dark:border-slate-800 hover:border-[#004AC6] dark:hover:border-blue-500 bg-[#F9FAFB] dark:bg-slate-900/60 transition-colors cursor-pointer min-w-0"
                style={{ borderLeft: `3px solid ${it.colorHex}` }}
              >
                <p className="text-[10px] font-mono text-[#434655] dark:text-slate-400">
                  {it.startAt.slice(0, 10)} {it.startAt.includes('T') ? `· ${it.startAt.slice(11, 16)}` : ''}
                </p>
                <p className="text-xs font-semibold text-[#1A1C1C] dark:text-slate-100 truncate mt-0.5">{it.title}</p>
                <p className="text-[10px] text-[#434655] dark:text-slate-400 truncate mt-0.5">
                  {sourceTypeBadgeLabel(it.sourceType)}
                  {it.unitName ? ` · ${it.unitName}` : ''}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Calendar Canvas */}
      <div>
        {loading ? (
          <div className="bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl p-12 text-center text-sm text-[#434655] dark:text-slate-400">
            Takvim yükleniyor...
          </div>
        ) : displayMode === 'month' ? (
          <div className="bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="grid grid-cols-7 border-b border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-slate-900/70">
              {WEEKDAYS_TR.map((wd) => (
                <div
                  key={wd}
                  className="py-2 text-center text-[11px] font-semibold uppercase tracking-wider text-[#434655] dark:text-slate-400"
                >
                  {wd}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 divide-x divide-y divide-[#E8E8E8] dark:divide-slate-800">
              {monthDays.map((cell) => {
                const dayItems = itemsByDay.get(cell.iso) || [];
                const isToday = cell.iso === todayIso;
                const isHover = hoverDropKey === cell.iso;
                return (
                  <div
                    key={cell.iso}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragItemId && hoverDropKey !== cell.iso) setHoverDropKey(cell.iso);
                    }}
                    onDragLeave={() => {
                      if (hoverDropKey === cell.iso) setHoverDropKey(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setHoverDropKey(null);
                      if (!dragItemId) return;
                      const found = items.find((x) => x.id === dragItemId);
                      setDragItemId(null);
                      if (found) void moveEventToDateTime(found, cell.iso);
                    }}
                    className={`min-h-[82px] sm:min-h-[104px] p-1 sm:p-1.5 transition-all min-w-0 ${
                      isHover
                        ? 'bg-[#EFF6FF] dark:bg-blue-950/40 ring-2 ring-inset ring-[#004AC6]'
                        : cell.inMonth
                          ? 'bg-white dark:bg-[#161B22]'
                          : 'bg-[#F9F9F9]/70 dark:bg-slate-900/40'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (!meta.canCreate) {
                            setCursorDate(cell.date);
                            setDisplayMode('day');
                            return;
                          }
                          setFormDate(cell.iso);
                          setShowCreateForm(true);
                        }}
                        className={`w-6 h-6 rounded-full text-[11px] font-semibold flex items-center justify-center cursor-pointer ${
                          isToday
                            ? 'bg-[#004AC6] text-white'
                            : cell.inMonth
                              ? 'text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F3F3F3] dark:hover:bg-slate-800'
                              : 'text-[#434655]/50 dark:text-slate-600'
                        }`}
                      >
                        {cell.date.getDate()}
                      </button>
                    </div>
                    <div className="space-y-1">
                      {dayItems.slice(0, 3).map((ev) => (
                        <div
                          key={ev.id}
                          draggable={ev.editable}
                          onDragStart={() => setDragItemId(ev.id)}
                          onDragEnd={() => {
                            setDragItemId(null);
                            setHoverDropKey(null);
                          }}
                          onClick={() => openDetail(ev)}
                          className={`px-1 sm:px-1.5 py-0.5 sm:py-1 rounded text-[10px] sm:text-[11px] font-medium truncate cursor-pointer transition-opacity ${
                            ev.editable ? 'cursor-grab active:cursor-grabbing' : ''
                          }`}
                          style={{
                            backgroundColor: `${ev.colorHex}18`,
                            color: ev.colorHex,
                            borderLeft: `3px solid ${ev.colorHex}`,
                          }}
                          title={ev.title}
                        >
                          {ev.title}
                        </div>
                      ))}
                      {dayItems.length > 3 && (
                        <button
                          type="button"
                          onClick={() => {
                            setCursorDate(cell.date);
                            setDisplayMode('day');
                          }}
                          className="text-[10px] font-semibold text-[#004AC6] dark:text-blue-400 px-1 hover:underline cursor-pointer"
                        >
                          +{dayItems.length - 3} daha
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : displayMode === 'week' ? (
          <div className="bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl overflow-x-auto">
            <div className="min-w-[720px]">
              <div className="grid grid-cols-8 border-b border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-slate-900/70">
                <div className="p-2 text-[11px] font-semibold text-[#434655] dark:text-slate-400 text-center">Saat</div>
                {weekDays.map((wd, idx) => (
                  <div key={wd.iso} className="p-2 text-center border-l border-[#E8E8E8] dark:border-slate-800">
                    <span className="text-[11px] font-semibold text-[#434655] dark:text-slate-400 block">
                      {WEEKDAYS_TR[idx]}
                    </span>
                    <span
                      className={`inline-block text-xs font-bold px-2 py-0.5 rounded-full mt-0.5 ${
                        wd.iso === todayIso ? 'bg-[#004AC6] text-white' : 'text-[#1A1C1C] dark:text-slate-200'
                      }`}
                    >
                      {wd.date.getDate()}
                    </span>
                  </div>
                ))}
              </div>
              {HOURS_SLOTS.map((hour) => (
                <div key={hour} className="grid grid-cols-8 border-b border-[#E8E8E8] dark:border-slate-800 last:border-b-0">
                  <div className="p-2 text-[11px] font-mono text-[#434655] dark:text-slate-400 bg-[#F9F9F9]/60 dark:bg-slate-900/40 text-center">
                    {hour}
                  </div>
                  {weekDays.map((wd) => {
                    const slotKey = `${wd.iso}_${hour}`;
                    const slotHour = hour.slice(0, 2);
                    const slotEvents = (itemsByDay.get(wd.iso) || []).filter((ev) => {
                      const h = ev.startAt.includes('T') ? ev.startAt.slice(11, 13) : '12';
                      return h === slotHour || (slotHour === '09' && Number(h) < 9) || (slotHour === '21' && Number(h) > 21);
                    });
                    const isHover = hoverDropKey === slotKey;
                    return (
                      <div
                        key={slotKey}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (dragItemId && hoverDropKey !== slotKey) setHoverDropKey(slotKey);
                        }}
                        onDragLeave={() => {
                          if (hoverDropKey === slotKey) setHoverDropKey(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          setHoverDropKey(null);
                          if (!dragItemId) return;
                          const found = items.find((x) => x.id === dragItemId);
                          setDragItemId(null);
                          if (found) void moveEventToDateTime(found, wd.iso, hour);
                        }}
                        className={`min-h-[44px] p-1 border-l border-[#E8E8E8] dark:border-slate-800 transition-colors ${
                          isHover ? 'bg-[#EFF6FF] dark:bg-blue-950/40 ring-2 ring-inset ring-[#004AC6]' : ''
                        }`}
                      >
                        {slotEvents.map((ev) => (
                          <div
                            key={ev.id}
                            draggable={ev.editable}
                            onDragStart={() => setDragItemId(ev.id)}
                            onDragEnd={() => {
                              setDragItemId(null);
                              setHoverDropKey(null);
                            }}
                            onClick={() => openDetail(ev)}
                            className="px-1.5 py-1 rounded text-[11px] font-medium truncate cursor-pointer mb-0.5"
                            style={{
                              backgroundColor: `${ev.colorHex}18`,
                              color: ev.colorHex,
                              borderLeft: `3px solid ${ev.colorHex}`,
                            }}
                          >
                            {ev.title}
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        ) : displayMode === 'day' ? (
          <div className="bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-3 border-b border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-slate-900/70 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#1A1C1C] dark:text-white">
                {cursorDate.toLocaleDateString('tr-TR', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </h3>
              <span className="text-[11px] text-[#434655] dark:text-slate-400">
                {(itemsByDay.get(cursorIso) || []).length} kayıt
              </span>
            </div>
            <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800">
              {HOURS_SLOTS.map((hour) => {
                const slotKey = `day_${cursorIso}_${hour}`;
                const slotHour = hour.slice(0, 2);
                const slotEvents = (itemsByDay.get(cursorIso) || []).filter((ev) => {
                  const h = ev.startAt.includes('T') ? ev.startAt.slice(11, 13) : '12';
                  return h === slotHour || (slotHour === '09' && Number(h) < 9) || (slotHour === '21' && Number(h) > 21);
                });
                const isHover = hoverDropKey === slotKey;
                return (
                  <div
                    key={hour}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragItemId && hoverDropKey !== slotKey) setHoverDropKey(slotKey);
                    }}
                    onDragLeave={() => {
                      if (hoverDropKey === slotKey) setHoverDropKey(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setHoverDropKey(null);
                      if (!dragItemId) return;
                      const found = items.find((x) => x.id === dragItemId);
                      setDragItemId(null);
                      if (found) void moveEventToDateTime(found, cursorIso, hour);
                    }}
                    className={`flex items-stretch min-h-[52px] transition-colors ${
                      isHover ? 'bg-[#EFF6FF] dark:bg-blue-950/40 ring-2 ring-inset ring-[#004AC6]' : ''
                    }`}
                  >
                    <div className="w-16 sm:w-20 shrink-0 px-3 py-2.5 text-xs font-mono text-[#434655] dark:text-slate-400 bg-[#F9F9F9]/70 dark:bg-slate-900/50 border-r border-[#E8E8E8] dark:border-slate-800">
                      {hour}
                    </div>
                    <div className="flex-1 p-1.5 space-y-1.5 min-w-0">
                      {slotEvents.map((ev) => (
                        <div
                          key={ev.id}
                          draggable={ev.editable}
                          onDragStart={() => setDragItemId(ev.id)}
                          onDragEnd={() => {
                            setDragItemId(null);
                            setHoverDropKey(null);
                          }}
                          onClick={() => openDetail(ev)}
                          className="p-2.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#004AC6] cursor-pointer flex items-center justify-between gap-2"
                          style={{ borderLeft: `4px solid ${ev.colorHex}` }}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#1A1C1C] dark:text-white truncate">{ev.title}</p>
                            <p className="text-[11px] text-[#434655] dark:text-slate-400 truncate">
                              {ev.startAt.slice(11, 16) || hour} {ev.location ? `· ${ev.location}` : ''}
                            </p>
                          </div>
                          <span className="text-[10px] px-2 py-0.5 rounded bg-[#F3F3F3] dark:bg-slate-800 text-[#434655] dark:text-slate-300 shrink-0">
                            {ev.unitName || sourceTypeBadgeLabel(ev.sourceType)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl divide-y divide-[#E8E8E8] dark:divide-slate-800">
            {items.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#434655] dark:text-slate-400">
                Seçili görünümde henüz takvim kaydı bulunmamaktadır.
              </div>
            ) : (
              items.map((ev) => (
                <div
                  key={ev.id}
                  onClick={() => openDetail(ev)}
                  className="p-4 hover:bg-[#F9F9F9] dark:hover:bg-slate-800/50 cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0"
                      style={{ backgroundColor: ev.colorHex }}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white truncate">{ev.title}</p>
                      <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                        {ev.startAt.slice(0, 10)} · {ev.startAt.slice(11, 16) || 'Gün içi'}
                        {ev.location ? ` · ${ev.location}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span
                      className="text-[10px] font-semibold px-2 py-0.5 rounded"
                      style={{ backgroundColor: `${ev.colorHex}18`, color: ev.colorHex }}
                    >
                      {sourceTypeBadgeLabel(ev.sourceType)}
                    </span>
                    <span className="text-[11px] text-[#434655] dark:text-slate-300 bg-[#F3F3F3] dark:bg-slate-800 px-2.5 py-1 rounded">
                      {ev.unitName || 'Kurumsal'}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Right Slide-Over Drawer: Create Calendar Event */}
      {showCreateForm &&
        meta.canCreate &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex justify-end bg-slate-950/45 backdrop-blur-xs"
            onClick={() => setShowCreateForm(false)}
            role="dialog"
            aria-modal="true"
            aria-label="Yeni Takvim Kaydı"
          >
            <form
              onSubmit={handleCreateEvent}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md h-full overflow-y-auto bg-white dark:bg-[#161B22] border-l border-[#E8E8E8] dark:border-slate-800 p-6 flex flex-col justify-between gap-5 shadow-2xl cmp-modal-enter"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-[#E8E8E8] dark:border-slate-800 pb-3">
                  <div>
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[#004AC6] dark:text-blue-400">
                      TAKVİM PLANLAMA
                    </p>
                    <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">Yeni Takvim Kaydı</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(false)}
                    aria-label="Çekmeceyi kapat"
                    className="p-1.5 rounded-lg text-[#434655] dark:text-slate-400 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                      Başlık *
                    </label>
                    <input
                      value={formTitle}
                      onChange={(e) => setFormTitle(e.target.value)}
                      required
                      autoFocus
                      placeholder="Örn: Bahar Sezonu Değerlendirme Toplantısı"
                      className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-sm text-[#1A1C1C] dark:text-slate-100 focus:border-[#004AC6] outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                        Tarih *
                      </label>
                      <input
                        type="date"
                        value={formDate}
                        onChange={(e) => setFormDate(e.target.value)}
                        required
                        className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-sm text-[#1A1C1C] dark:text-slate-100 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                        Saat *
                      </label>
                      <input
                        type="time"
                        value={formTime}
                        onChange={(e) => setFormTime(e.target.value)}
                        required
                        className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-sm text-[#1A1C1C] dark:text-slate-100 font-mono"
                      />
                    </div>
                  </div>

                  {!lockedUnitId && (
                    <div>
                      <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                        Kapsam
                      </label>
                      <select
                        value={formScope}
                        onChange={(e) => setFormScope(e.target.value as 'organization' | 'unit' | 'personal')}
                        className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-sm text-[#1A1C1C] dark:text-slate-100"
                      >
                        {isExecutive && <option value="organization">Ortak CMP Takvimi (Kurum Geneli)</option>}
                        {accessibleUnits.length > 0 && <option value="unit">Birim Takvimi</option>}
                        <option value="personal">Kişisel Takvimim</option>
                      </select>
                    </div>
                  )}

                  {!lockedUnitId && formScope === 'unit' && accessibleUnits.length > 0 && (
                    <div>
                      <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                        İlgili Birim
                      </label>
                      <select
                        value={formUnitId}
                        onChange={(e) => setFormUnitId(e.target.value)}
                        required
                        className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-sm text-[#1A1C1C] dark:text-slate-100"
                      >
                        {accessibleUnits.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                      Kategori
                    </label>
                    <select
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-sm text-[#1A1C1C] dark:text-slate-100"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Collapsible Optional Fields */}
                <div className="pt-2 border-t border-[#E8E8E8] dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowExtraCreateFields((v) => !v)}
                    className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    {showExtraCreateFields ? '− Ek Seçenekleri Gizle' : '+ Ek Seçenekler (Konum, Meet, Açıklama)'}
                  </button>

                  {showExtraCreateFields && (
                    <div className="mt-3 space-y-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                          Konum / Salon
                        </label>
                        <input
                          value={formLocation}
                          onChange={(e) => setFormLocation(e.target.value)}
                          placeholder="Örn: Çevrimiçi / Salon A"
                          className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-sm text-[#1A1C1C] dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                          Google Meet Bağlantısı
                        </label>
                        <input
                          type="url"
                          value={formGoogleMeetUrl}
                          onChange={(e) => setFormGoogleMeetUrl(e.target.value)}
                          placeholder="https://meet.google.com/..."
                          className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-sm text-[#1A1C1C] dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                          Açıklama
                        </label>
                        <textarea
                          rows={2}
                          value={formDesc}
                          onChange={(e) => setFormDesc(e.target.value)}
                          placeholder="Gündem, katılımcı veya hazırlık notu..."
                          className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-sm text-[#1A1C1C] dark:text-slate-100"
                        />
                      </div>
                      {(lockedUnitId || formScope === 'unit') && (
                        <label className="inline-flex items-center gap-2 text-xs text-[#434655] dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={formSharedToMaster}
                            onChange={(e) => setFormSharedToMaster(e.target.checked)}
                            className="rounded border-[#E8E8E8] text-[#004AC6]"
                          />
                          Ortak CMP Takvimine temel bilgi olarak yansıt
                        </label>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E8E8E8] dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="px-4 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 text-xs font-medium text-[#434655] dark:text-slate-300 cursor-pointer"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-[#004AC6] text-white text-xs font-semibold hover:bg-[#003EA6] disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Kaydediliyor...' : 'Takvime Ekle'}
                </button>
              </div>
            </form>
          </div>,
          document.body,
        )}

      {/* Right Slide-Over Drawer: Event Detail & Inline Edit */}
      {selectedItem &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex justify-end bg-slate-950/45 backdrop-blur-xs"
            onClick={() => {
              setSelectedItem(null);
              setIsEditingDetail(false);
            }}
            role="dialog"
            aria-modal="true"
            aria-label={selectedItem.title}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md h-full overflow-y-auto bg-white dark:bg-[#161B22] border-l border-[#E8E8E8] dark:border-slate-800 p-6 space-y-4 shadow-2xl cmp-modal-enter"
            >
              <div className="flex items-start justify-between gap-2 border-b border-[#E8E8E8] dark:border-slate-800 pb-3">
                <div className="min-w-0">
                  <span
                    className="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded mb-1.5"
                    style={{ backgroundColor: `${selectedItem.colorHex}18`, color: selectedItem.colorHex }}
                  >
                    {sourceTypeBadgeLabel(selectedItem.sourceType)}
                  </span>
                  <h3 className="text-base font-bold text-[#1A1C1C] dark:text-white break-words">
                    {selectedItem.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedItem(null);
                    setIsEditingDetail(false);
                  }}
                  aria-label="Detayı kapat"
                  className="p-1.5 rounded-lg text-[#434655] dark:text-slate-400 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {isEditingDetail && selectedItem.editable ? (
                <form onSubmit={handleSaveDetailEdits} className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                      Başlık
                    </label>
                    <input
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-sm text-[#1A1C1C] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                      Konum / Salon
                    </label>
                    <input
                      value={editLocation}
                      onChange={(e) => setEditLocation(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-sm text-[#1A1C1C] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                      Açıklama
                    </label>
                    <textarea
                      rows={3}
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-sm text-[#1A1C1C] dark:text-white"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIsEditingDetail(false)}
                      className="px-3 py-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-xs font-medium text-[#434655] dark:text-slate-300 cursor-pointer"
                    >
                      İptal
                    </button>
                    <button
                      type="submit"
                      disabled={savingDetail}
                      className="px-4 py-1.5 rounded-lg bg-[#004AC6] text-white text-xs font-semibold hover:bg-[#003EA6] disabled:opacity-50 cursor-pointer"
                    >
                      {savingDetail ? 'Kaydediliyor...' : 'Değişiklikleri Kaydet'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-2.5 text-xs text-[#434655] dark:text-slate-300">
                  <div className="flex items-center gap-2">
                    <CalendarIcon className="w-4 h-4 text-[#004AC6]" />
                    <span className="font-medium text-[#1A1C1C] dark:text-white">{selectedItem.startAt.slice(0, 10)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#004AC6]" />
                    <span>{selectedItem.startAt.slice(11, 16) || 'Gün içi'}</span>
                  </div>
                  {selectedItem.location && (
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-[#004AC6]" />
                      <span>{selectedItem.location}</span>
                    </div>
                  )}
                  {selectedItem.unitName && (
                    <div className="flex items-center gap-2">
                      <Globe className="w-4 h-4 text-[#004AC6]" />
                      <span>{selectedItem.unitName}</span>
                    </div>
                  )}
                  {selectedItem.description && (
                    <p className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                      {selectedItem.description}
                    </p>
                  )}
                  {selectedItem.visibilityNote && (
                    <p className="text-[11px] italic text-[#64748B] dark:text-slate-400">
                      {selectedItem.visibilityNote}
                    </p>
                  )}
                </div>
              )}

              {/* Source Screen Navigation */}
              {onNavigatePath && selectedItem.detailPath && (
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E2E8F0] dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      const targetPath = selectedItem.detailPath!;
                      const extra =
                        selectedItem.sourceType === 'task'
                          ? { taskId: selectedItem.numericId }
                          : selectedItem.unitId
                            ? { unitId: selectedItem.unitId }
                            : undefined;
                      setSelectedItem(null);
                      onNavigatePath(targetPath, extra);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#004AC6] text-white text-xs font-semibold hover:bg-[#003EA6] cursor-pointer"
                  >
                    <span>{selectedItem.detailLabel || 'Kaynak Ekrana Git'}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Accessible Keyboard & Mobile Date/Time Move */}
              {selectedItem.editable && (
                <div className="pt-3 border-t border-[#E8E8E8] dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#434655] dark:text-slate-400">
                      Tarih & Saat Güncelle
                    </p>
                    {!isEditingDetail && (
                      <button
                        type="button"
                        onClick={() => setIsEditingDetail(true)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Bilgileri Düzenle
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date(`${selectedItem.startAt.slice(0, 10)}T12:00:00`);
                        d.setDate(d.getDate() - 1);
                        void moveEventToDateTime(selectedItem, formatIsoDate(d));
                      }}
                      className="flex-1 py-2 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-xs font-medium text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
                    >
                      ← 1 Gün Önce
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date(`${selectedItem.startAt.slice(0, 10)}T12:00:00`);
                        d.setDate(d.getDate() + 1);
                        void moveEventToDateTime(selectedItem, formatIsoDate(d));
                      }}
                      className="flex-1 py-2 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-xs font-medium text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
                    >
                      1 Gün Sonra →
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      aria-label="Yeni tarih seç"
                      value={selectedItem.startAt.slice(0, 10)}
                      onChange={(e) => {
                        if (e.target.value) void moveEventToDateTime(selectedItem, e.target.value);
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-xs text-[#1A1C1C] dark:text-white"
                    />
                    <select
                      aria-label="Yeni saat seç"
                      value={selectedItem.startAt.includes('T') ? `${selectedItem.startAt.slice(11, 13)}:00` : '14:00'}
                      onChange={(e) =>
                        void moveEventToDateTime(selectedItem, selectedItem.startAt.slice(0, 10), e.target.value)
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-xs text-[#1A1C1C] dark:text-white"
                    >
                      {HOURS_SLOTS.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* Share & Delete Actions */}
              {selectedItem.sourceType === 'calendar_event' && selectedItem.editable && (
                <div className="pt-3 border-t border-[#E8E8E8] dark:border-slate-800 space-y-2.5">
                  {googleConnected && (
                    <button
                      type="button"
                      disabled={syncingGoogle}
                      onClick={() => void handleGoogleCalendarSync(selectedItem.numericId)}
                      className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-xs font-semibold text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 text-[#004AC6] ${syncingGoogle ? 'animate-spin' : ''}`} />
                      <span>Google Takvime Gönder</span>
                    </button>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {selectedItem.scope !== 'personal' && (
                      <button
                        type="button"
                        onClick={() => void handleToggleShareToMaster(selectedItem)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          selectedItem.sharedToMaster
                            ? 'bg-[#EFF6FF] dark:bg-blue-950/50 border-[#BFDBFE] dark:border-blue-800 text-[#004AC6] dark:text-blue-300'
                            : 'bg-white dark:bg-slate-900 border-[#E8E8E8] dark:border-slate-700 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800'
                        }`}
                      >
                        {selectedItem.sharedToMaster ? 'Ortak Takvimde Paylaşılıyor' : 'Ortak Takvime Yansıt'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteItem(selectedItem)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer ml-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Sil
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
