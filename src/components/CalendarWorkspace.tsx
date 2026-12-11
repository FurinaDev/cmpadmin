import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Globe,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api.ts';

interface CalendarItem {
  id: string;
  numericId: number;
  sourceType: 'calendar_event' | 'event' | 'rehearsal' | 'open_call' | 'task';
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
  version?: number;
  creatorName?: string;
}

interface CalendarWorkspaceProps {
  units: { id: number; name: string; slug: string }[];
  lockedUnitId?: number | null;
  lockedUnitName?: string;
  isExecutive: boolean;
  onNavigatePath?: (path: string, extra?: { taskId?: number; unitId?: number }) => void;
}

const VIEW_MODES = [
  { key: 'master', label: 'Ana Takvim' },
  { key: 'unit', label: 'Birimler' },
  { key: 'event', label: 'Etkinlik & Konser' },
  { key: 'ensemble', label: 'Ensemble' },
  { key: 'rehearsal', label: 'Provalar' },
  { key: 'meeting', label: 'Toplantılar' },
  { key: 'open_call', label: 'Açık Çağrılar' },
  { key: 'tasks', label: 'Görev Terminleri' },
];

const CATEGORIES = [
  { value: 'meeting', label: 'Toplantı', color: '#004AC6' },
  { value: 'rehearsal', label: 'Prova', color: '#2563EB' },
  { value: 'concert', label: 'Konser / Etkinlik', color: '#0F766E' },
  { value: 'production', label: 'Prodüksiyon', color: '#0369A1' },
  { value: 'open_call', label: 'Açık Çağrı / Son Tarih', color: '#7C3AED' },
  { value: 'deadline', label: 'Kurumsal Termin', color: '#D97706' },
];

const WEEKDAYS_TR = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const HOURS_SLOTS = Array.from({ length: 13 }, (_, i) => `${String(i + 9).padStart(2, '0')}:00`);

function formatIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const CalendarWorkspace: React.FC<CalendarWorkspaceProps> = ({
  units,
  lockedUnitId = null,
  lockedUnitName,
  isExecutive,
  onNavigatePath,
}) => {
  const [items, setItems] = useState<CalendarItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [conflicts, setConflicts] = useState<{ id: number; title: string; startAt: string; location: string }[]>([]);
  const [impactNotice, setImpactNotice] = useState<string>('');
  const [viewMode, setViewMode] = useState<string>(lockedUnitId ? 'unit' : 'master');
  const [selectedUnitFilter, setSelectedUnitFilter] = useState<string>(lockedUnitId ? String(lockedUnitId) : 'all');
  const [displayMode, setDisplayMode] = useState<'month' | 'week' | 'day' | 'agenda'>('month');
  const [cursorDate, setCursorDate] = useState<Date>(() => new Date());
  const [dragItemId, setDragItemId] = useState<string | null>(null);
  const [hoverDropKey, setHoverDropKey] = useState<string | null>(null);
  const [lastMoveUndo, setLastMoveUndo] = useState<{ id: string; prevStart: string; prevEnd: string } | null>(null);

  // Inline creation / detail drawer (no fixed modal popup)
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [selectedItem, setSelectedItem] = useState<CalendarItem | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDate, setFormDate] = useState(() => formatIsoDate(new Date()));
  const [formTime, setFormTime] = useState('14:00');
  const [formCategory, setFormCategory] = useState('meeting');
  const [formLocation, setFormLocation] = useState('');
  const [formGoogleMeetUrl, setFormGoogleMeetUrl] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formUnitId, setFormUnitId] = useState<string>(lockedUnitId ? String(lockedUnitId) : '');
  const [formSharedToMaster, setFormSharedToMaster] = useState(true);
  const [showExtraCreateFields, setShowExtraCreateFields] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncingGoogle, setSyncingGoogle] = useState(false);

  const loadEvents = useCallback(async () => {
    setError('');
    try {
      const qs = new URLSearchParams({ viewMode: lockedUnitId ? 'unit' : viewMode });
      const activeUnit = lockedUnitId ? String(lockedUnitId) : selectedUnitFilter !== 'all' ? selectedUnitFilter : '';
      if (activeUnit) qs.set('unitId', activeUnit);
      const res = await api.get<{ items: CalendarItem[] }>(`/calendar/v2/events?${qs.toString()}`);
      setItems(res.items || []);
    } catch (e: any) {
      setError(e?.message || 'Takvim verileri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [lockedUnitId, selectedUnitFilter, viewMode]);

  useEffect(() => {
    loadEvents();
    const timer = setInterval(loadEvents, 30000);
    return () => clearInterval(timer);
  }, [loadEvents]);

  useEffect(() => {
    if (!showCreateForm && !selectedItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowCreateForm(false);
        setSelectedItem(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCreateForm, selectedItem]);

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

  async function moveEventToDateTime(item: CalendarItem, targetIsoDate: string, targetTime?: string) {
    if (!item.editable) {
      setError('Bu kayıt takvim üzerinden taşınamaz (yalnızca ilgili kaynaktan düzenlenebilir).');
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
      setFeedback(`"${item.title}" kaydı ${targetIsoDate} ${nextTime} zamanına taşındı ve kaydedildi.`);
      setSaveState('saved');
      setTimeout(() => setSaveState('idle'), 2500);

      if (resp.conflicts && resp.conflicts.length > 0) {
        setConflicts(resp.conflicts);
      }
      if (resp.impactAnalysis?.approvalProposed) {
        setImpactNotice(
          `Etki analizi: Etkilenebilecek ${resp.impactAnalysis.affectedTasks} görev ve ${resp.impactAnalysis.affectedRehearsals} prova belirlendi; Otomasyon Merkezi onay kuyruğuna bildirim/aksiyon önerisi eklendi.`,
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
      const unitIdNum = lockedUnitId ? lockedUnitId : formUnitId ? Number(formUnitId) : null;
      const catMeta = CATEGORIES.find((c) => c.value === formCategory);
      await api.post('/calendar/v2/events', {
        title: formTitle.trim(),
        description: formGoogleMeetUrl.trim()
          ? `${formDesc.trim()}${formDesc.trim() ? '\n' : ''}Google Meet: ${formGoogleMeetUrl.trim()}`
          : formDesc.trim(),
        scope: unitIdNum ? 'unit' : 'organization',
        unitId: unitIdNum,
        startAt: `${formDate}T${formTime}:00`,
        endAt: `${formDate}T${formTime}:00`,
        location: formLocation.trim(),
        category: formCategory,
        colorHex: catMeta?.color || '#004AC6',
        sharedToMaster: formSharedToMaster,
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
      const res = await api.post<{ message?: string; syncedCount?: number; ok?: boolean; unconfigured?: boolean }>(
        '/google-workspace/calendar/sync',
        calendarEventId ? { calendarEventId } : {},
      );
      setFeedback(
        res.message || `Google Takvim senkronizasyonu tamamlandı (${res.syncedCount ?? 0} kayıt).`,
      );
      await loadEvents();
    } catch (err: any) {
      setError(
        err?.message ||
          'Google Takvim bağlı değil. Ayarlar & Yönetim > Google Workspace bölümünden bağlantı durumunu kontrol edebilirsiniz.',
      );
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
          ? 'Kayıt Kurumsal Ana Takvime yansıtıldı.'
          : 'Kaydın Kurumsal Ana Takvim paylaşımı kapatıldı.',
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

  const todayIso = formatIsoDate(new Date());
  const cursorIso = formatIsoDate(cursorDate);
  const monthLabel = cursorDate.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });

  return (
    <div className="space-y-5 cmp-enter">
      {/* Header */}
      <div className="bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#004AC6] dark:text-blue-400">
              {lockedUnitName ? `${lockedUnitName} · Birim Takvimi` : 'Birleşik Kurumsal Takvim Sistemi'}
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
          </div>
          <h1 className="text-xl font-bold text-[#1A1C1C] dark:text-white mt-0.5 tracking-tight">
            {lockedUnitName ? `${lockedUnitName} Çalışma Takvimi` : 'Kurumsal Ana Takvim & Birim Planlama'}
          </h1>
          <p className="text-xs text-[#434655] dark:text-slate-400 mt-1">
            Aylık görünümde günler arası, haftalık ve günlük görünümlerde saat dilimleri arası sürükle-bırak ile taşıyın; mobilde ve klavyede taşıma menüsünü kullanın.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {lastMoveUndo && (
            <button
              type="button"
              onClick={handleUndoMove}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-[#F3F3F3] dark:bg-slate-800 text-[#1A1C1C] dark:text-slate-200 hover:bg-[#E8E8E8] dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Son Taşımayı Geri Al
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleGoogleCalendarSync()}
            disabled={syncingGoogle}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingGoogle ? 'animate-spin' : ''}`} />
            {syncingGoogle ? 'Eşitleniyor...' : 'Google Takvim Senkron'}
          </button>
          {onNavigatePath && (
            <button
              type="button"
              onClick={() => onNavigatePath('/timeline')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-[#E5E1D8] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#434655] dark:text-slate-300 hover:bg-[#F7F5F0] dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5 text-[#004AC6]" />
              Kurumsal İlerleme
            </button>
          )}
          <button
            type="button"
            onClick={() => loadEvents()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-[#E5E1D8] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#434655] dark:text-slate-300 hover:bg-[#F7F5F0] dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Yenile
          </button>
          <button
            type="button"
            onClick={() => {
              setShowCreateForm((v) => !v);
              setSelectedItem(null);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#004AC6] text-white hover:bg-[#003EA6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {showCreateForm ? 'Formu Kapat' : 'Yeni Takvim Kaydı'}
          </button>
        </div>
      </div>

      {/* Feedback, Impact Analysis & Conflict Alerts */}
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
        <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-xs text-indigo-900 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
          <span>{impactNotice}</span>
        </div>
      )}
      {conflicts.length > 0 && (
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Aynı günde başka kurumsal kayıtlar tespit edildi:</p>
            <ul className="mt-1 space-y-0.5 text-amber-800">
              {conflicts.map((c) => (
                <li key={c.id}>
                  • {c.title} ({c.startAt.slice(11, 16) || 'Gün içi'} {c.location ? `· ${c.location}` : ''})
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Right Slide-Over Drawer: New Calendar Event */}
      {showCreateForm &&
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
                    HIZLI PLANLAMA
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

              {/* 4 Primary Fields */}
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
                    placeholder="Örn: Sanat Kurulu Sezon Değerlendirme Toplantısı"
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
                  {showExtraCreateFields ? '− Ek Seçenekleri Gizle' : '+ Ek Seçenekler (Konum, Birim, Meet, Not)'}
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
                    {!lockedUnitId && (
                      <div>
                        <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                          Bağlı Koordinatörlük
                        </label>
                        <select
                          value={formUnitId}
                          onChange={(e) => setFormUnitId(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-sm text-[#1A1C1C] dark:text-slate-100"
                        >
                          <option value="">Kurum Geneli (Ana Takvim)</option>
                          {units.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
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
                    <label className="inline-flex items-center gap-2 text-xs text-[#434655] dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formSharedToMaster}
                        onChange={(e) => setFormSharedToMaster(e.target.checked)}
                        className="rounded border-[#E8E8E8] text-[#004AC6]"
                      />
                      Kurumsal Ana Takvime yansıt
                    </label>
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

      {/* Toolbar */}
      <div className="bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl p-4 space-y-3">
        {!lockedUnitId && (
          <div className="flex flex-wrap items-center gap-2 border-b border-[#E8E8E8] dark:border-slate-800 pb-3">
            {VIEW_MODES.map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setViewMode(m.key)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  viewMode === m.key
                    ? 'bg-[#1A1C1C] dark:bg-white text-white dark:text-[#1A1C1C]'
                    : 'bg-[#F3F3F3] dark:bg-slate-800 text-[#434655] dark:text-slate-300 hover:bg-[#E8E8E8] dark:hover:bg-slate-700'
                }`}
              >
                {m.label}
              </button>
            ))}
            {viewMode === 'unit' && (
              <select
                value={selectedUnitFilter}
                onChange={(e) => setSelectedUnitFilter(e.target.value)}
                className="ml-auto px-3 py-1.5 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs font-medium text-[#1A1C1C]"
              >
                <option value="all">Tüm Erişilebilir Birimler</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => shiftCursor(-1)}
              className="p-1.5 rounded-lg border border-[#E8E8E8] hover:bg-[#F3F3F3] text-[#1A1C1C]"
              aria-label="Önceki dönem"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setCursorDate(new Date())}
              className="px-3 py-1.5 rounded-lg border border-[#E8E8E8] text-xs font-medium text-[#1A1C1C] hover:bg-[#F3F3F3]"
            >
              Bugün
            </button>
            <button
              type="button"
              onClick={() => shiftCursor(1)}
              className="p-1.5 rounded-lg border border-[#E8E8E8] hover:bg-[#F3F3F3] text-[#1A1C1C]"
              aria-label="Sonraki dönem"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <span className="ml-2 text-sm font-bold text-[#1A1C1C] capitalize">{monthLabel}</span>
          </div>

          <div className="inline-flex rounded-lg border border-[#E8E8E8] bg-[#F3F3F3] p-0.5">
            {(
              [
                ['month', 'Ay'],
                ['week', 'Hafta (Saatlik)'],
                ['day', 'Gün (Saatlik)'],
                ['agenda', 'Ajanda'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setDisplayMode(k)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  displayMode === k ? 'bg-white text-[#1A1C1C] shadow-xs' : 'text-[#434655] hover:text-[#1A1C1C]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Layout (Always Full-Width Calendar Grid) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-12">
          {loading ? (
            <div className="bg-white border border-[#E8E8E8] rounded-xl p-12 text-center text-sm text-[#434655]">
              Takvim yükleniyor...
            </div>
          ) : displayMode === 'month' ? (
            <div className="bg-white border border-[#E8E8E8] rounded-xl overflow-hidden">
              <div className="grid grid-cols-7 border-b border-[#E8E8E8] bg-[#F9F9F9]">
                {WEEKDAYS_TR.map((wd) => (
                  <div key={wd} className="py-2.5 text-center text-[11px] font-semibold uppercase tracking-wider text-[#434655]">
                    {wd}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 divide-x divide-y divide-[#E8E8E8]">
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
                        if (found) moveEventToDateTime(found, cell.iso);
                      }}
                      className={`min-h-[104px] p-1.5 transition-all ${
                        isHover
                          ? 'bg-[#EFF6FF] ring-2 ring-inset ring-[#004AC6]'
                          : cell.inMonth
                            ? 'bg-white'
                            : 'bg-[#F9F9F9]/70'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <button
                          type="button"
                          onClick={() => {
                            setFormDate(cell.iso);
                            setShowCreateForm(true);
                          }}
                          className={`w-6 h-6 rounded-full text-[11px] font-semibold flex items-center justify-center ${
                            isToday
                              ? 'bg-[#004AC6] text-white'
                              : cell.inMonth
                                ? 'text-[#1A1C1C] hover:bg-[#F3F3F3]'
                                : 'text-[#434655]/50'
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
                            onClick={() => setSelectedItem(ev)}
                            className={`px-1.5 py-1 rounded text-[11px] font-medium truncate cursor-pointer transition-opacity ${
                              ev.editable ? 'cursor-grab active:cursor-grabbing' : ''
                            }`}
                            style={{
                              backgroundColor: `${ev.colorHex}18`,
                              color: ev.colorHex,
                              borderLeft: `3px solid ${ev.colorHex}`,
                            }}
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
                            className="text-[10px] font-semibold text-[#004AC6] px-1 hover:underline"
                          >
                            +{dayItems.length - 3} kayıt daha
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : displayMode === 'week' ? (
            <div className="bg-white border border-[#E8E8E8] rounded-xl overflow-x-auto">
              <div className="min-w-[760px]">
                <div className="grid grid-cols-8 border-b border-[#E8E8E8] bg-[#F9F9F9]">
                  <div className="p-2 text-[11px] font-semibold text-[#434655] text-center">Saat</div>
                  {weekDays.map((wd, idx) => (
                    <div key={wd.iso} className="p-2 text-center border-l border-[#E8E8E8]">
                      <span className="text-[11px] font-semibold text-[#434655] block">{WEEKDAYS_TR[idx]}</span>
                      <span
                        className={`inline-block text-xs font-bold px-2 py-0.5 rounded-full mt-0.5 ${
                          wd.iso === todayIso ? 'bg-[#004AC6] text-white' : 'text-[#1A1C1C]'
                        }`}
                      >
                        {wd.date.getDate()}
                      </span>
                    </div>
                  ))}
                </div>
                {HOURS_SLOTS.map((hour) => (
                  <div key={hour} className="grid grid-cols-8 border-b border-[#E8E8E8] last:border-b-0">
                    <div className="p-2 text-[11px] font-mono text-[#434655] bg-[#F9F9F9]/60 text-center">{hour}</div>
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
                            if (found) moveEventToDateTime(found, wd.iso, hour);
                          }}
                          className={`min-h-[44px] p-1 border-l border-[#E8E8E8] transition-colors ${
                            isHover ? 'bg-[#EFF6FF] ring-2 ring-inset ring-[#004AC6]' : ''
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
                              onClick={() => setSelectedItem(ev)}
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
            <div className="bg-white border border-[#E8E8E8] rounded-xl overflow-hidden">
              <div className="px-5 py-3 border-b border-[#E8E8E8] bg-[#F9F9F9] flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#1A1C1C]">
                  {cursorDate.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                </h3>
                <span className="text-[11px] text-[#434655]">Saat dilimleri arasında sürükleyerek saati değiştirin</span>
              </div>
              <div className="divide-y divide-[#E8E8E8]">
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
                        if (found) moveEventToDateTime(found, cursorIso, hour);
                      }}
                      className={`flex items-stretch min-h-[52px] transition-colors ${
                        isHover ? 'bg-[#EFF6FF] ring-2 ring-inset ring-[#004AC6]' : ''
                      }`}
                    >
                      <div className="w-20 shrink-0 px-3 py-2.5 text-xs font-mono text-[#434655] bg-[#F9F9F9]/70 border-r border-[#E8E8E8]">
                        {hour}
                      </div>
                      <div className="flex-1 p-1.5 space-y-1.5">
                        {slotEvents.map((ev) => (
                          <div
                            key={ev.id}
                            draggable={ev.editable}
                            onDragStart={() => setDragItemId(ev.id)}
                            onDragEnd={() => {
                              setDragItemId(null);
                              setHoverDropKey(null);
                            }}
                            onClick={() => setSelectedItem(ev)}
                            className="p-2.5 rounded-lg border border-[#E8E8E8] bg-white hover:border-[#004AC6] cursor-pointer flex items-center justify-between gap-2"
                            style={{ borderLeft: `4px solid ${ev.colorHex}` }}
                          >
                            <div>
                              <p className="text-xs font-semibold text-[#1A1C1C]">{ev.title}</p>
                              <p className="text-[11px] text-[#434655]">
                                {ev.startAt.slice(11, 16) || hour} {ev.location ? `· ${ev.location}` : ''}
                              </p>
                            </div>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-[#F3F3F3] text-[#434655]">
                              {ev.unitName || 'Kurumsal'}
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
            <div className="bg-white border border-[#E8E8E8] rounded-xl divide-y divide-[#E8E8E8]">
              {items.length === 0 ? (
                <div className="p-10 text-center text-sm text-[#434655]">
                  Seçili görünümde henüz takvim kaydı bulunmamaktadır.
                </div>
              ) : (
                items.map((ev) => (
                  <div
                    key={ev.id}
                    onClick={() => setSelectedItem(ev)}
                    className="p-4 hover:bg-[#F9F9F9] cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0" style={{ backgroundColor: ev.colorHex }} />
                      <div>
                        <p className="text-sm font-semibold text-[#1A1C1C]">{ev.title}</p>
                        <p className="text-xs text-[#434655] mt-0.5">
                          {ev.startAt.slice(0, 10)} · {ev.startAt.slice(11, 16) || 'Gün içi'}
                          {ev.location ? ` · ${ev.location}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {ev.sharedToMaster && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#EFF6FF] text-[#004AC6]">
                          Ana Takvim
                        </span>
                      )}
                      <span className="text-[11px] text-[#434655] bg-[#F3F3F3] px-2.5 py-1 rounded">
                        {ev.unitName || 'Kurumsal'}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Right Slide-Over Drawer: Event Detail & Accessible Move Menu */}
        {selectedItem &&
          createPortal(
            <div
              className="fixed inset-0 z-[60] flex justify-end bg-slate-950/45 backdrop-blur-xs"
              onClick={() => setSelectedItem(null)}
              role="dialog"
              aria-modal="true"
              aria-label={selectedItem.title}
            >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md h-full overflow-y-auto bg-white dark:bg-[#161B22] border-l border-[#E8E8E8] dark:border-slate-800 p-6 space-y-4 shadow-2xl cmp-modal-enter"
            >
              <div className="flex items-start justify-between gap-2 border-b border-[#E8E8E8] dark:border-slate-800 pb-3">
                <div>
                  <span
                    className="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded mb-1.5"
                    style={{ backgroundColor: `${selectedItem.colorHex}18`, color: selectedItem.colorHex }}
                  >
                    {selectedItem.sourceType === 'task'
                      ? 'Görev Termini'
                      : selectedItem.sourceType === 'event'
                        ? 'Kurumsal Etkinlik'
                        : selectedItem.sourceType === 'rehearsal'
                          ? 'Ensemble Provası'
                          : 'Takvim Kaydı'}
                  </span>
                  <h3 className="text-base font-bold text-[#1A1C1C] dark:text-white">{selectedItem.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedItem(null)}
                  aria-label="Detayı kapat"
                  className="p-1.5 rounded-lg text-[#434655] dark:text-slate-400 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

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
                  <p className="p-3 rounded-lg bg-[#F7F5F0] dark:bg-slate-900 border border-[#E5E1D8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {selectedItem.description}
                  </p>
                )}
              </div>

              {onNavigatePath && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E5E1D8] dark:border-slate-800">
                  {selectedItem.sourceType === 'task' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedItem(null);
                        onNavigatePath('/tasks', { taskId: selectedItem.numericId });
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#004AC6] text-white text-xs font-semibold hover:bg-[#003EA6] cursor-pointer"
                    >
                      Görev Panosuna Git
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedItem(null);
                      onNavigatePath('/timeline');
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[#E5E1D8] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F7F5F0] dark:hover:bg-slate-800 cursor-pointer"
                  >
                    İlerleme Çizelgesi
                  </button>
                </div>
              )}

              {/* Accessible Keyboard & Mobile Move Menu */}
              {selectedItem.editable && (
                <div className="pt-3 border-t border-[#E8E8E8] dark:border-slate-800 space-y-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#434655] dark:text-slate-400">
                    Tarih & Saat Taşı
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date(`${selectedItem.startAt.slice(0, 10)}T12:00:00`);
                        d.setDate(d.getDate() - 1);
                        moveEventToDateTime(selectedItem, formatIsoDate(d));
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
                        moveEventToDateTime(selectedItem, formatIsoDate(d));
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
                        if (e.target.value) moveEventToDateTime(selectedItem, e.target.value);
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-xs text-[#1A1C1C] dark:text-white"
                    />
                    <select
                      aria-label="Yeni saat seç"
                      value={selectedItem.startAt.includes('T') ? `${selectedItem.startAt.slice(11, 13)}:00` : '14:00'}
                      onChange={(e) => moveEventToDateTime(selectedItem, selectedItem.startAt.slice(0, 10), e.target.value)}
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

              {selectedItem.sourceType === 'calendar_event' && (
                <div className="pt-3 border-t border-[#E8E8E8] dark:border-slate-800 space-y-2.5">
                  <button
                    type="button"
                    disabled={syncingGoogle}
                    onClick={() => void handleGoogleCalendarSync(selectedItem.numericId)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-xs font-semibold text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-[#004AC6] ${syncingGoogle ? 'animate-spin' : ''}`} />
                    <span>Google Takvime Gönder / Eşitle</span>
                  </button>

                  {selectedItem.editable && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleShareToMaster(selectedItem)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          selectedItem.sharedToMaster
                            ? 'bg-[#EFF6FF] border-[#BFDBFE] text-[#004AC6]'
                            : 'bg-white dark:bg-slate-900 border-[#E8E8E8] dark:border-slate-700 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3]'
                        }`}
                      >
                        {selectedItem.sharedToMaster ? 'Ana Takvimde Paylaşılıyor' : 'Ana Takvime Yansıt'}
                      </button>
                      {(isExecutive || selectedItem.editable) && (
                        <button
                          type="button"
                          onClick={() => handleDeleteItem(selectedItem)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Sil
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>,
            document.body,
          )}
      </div>
    </div>
  );
};
