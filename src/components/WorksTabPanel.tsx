import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Calendar, CheckCircle2, MapPin, Plus, QrCode, Sparkles, X } from 'lucide-react';
import { apiRequest, formatIstanbulDate } from '../lib/api.ts';
import type { UnitRecord } from '../domain/types.ts';
import { DriveAttachmentsBlock } from './DriveAttachmentsBlock.tsx';

export type WorksSubTab = 'all' | 'projects' | 'events' | 'funding' | 'open_calls' | 'productions';

interface WorksTabPanelProps {
  units: UnitRecord[];
  initialSubTab?: WorksSubTab;
  onTasksChanged?: () => void;
  onNavigatePath?: (path: string, extra?: { taskId?: number; unitId?: number }) => void;
}

export function WorksTabPanel({
  units,
  initialSubTab = 'all',
  onTasksChanged,
  onNavigatePath,
}: WorksTabPanelProps) {
  const [subTab, setSubTab] = useState<WorksSubTab>(initialSubTab);
  const [works, setWorks] = useState<{
    projects: any[];
    events: any[];
    funding: any[];
    openCalls: any[];
    productions: any[];
  }>({ projects: [], events: [], funding: [], openCalls: [], productions: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Selected project or event detail
  const [selectedKind, setSelectedKind] = useState<'project' | 'event' | null>(null);
  const [selectedItem, setSelectedItem] = useState<any | null>(null);

  // Event extras: Venue booking + Attendees + Template tasks
  const [venues, setVenues] = useState<any[]>([]);
  const [venueBookings, setVenueBookings] = useState<any[]>([]);
  const [bookingResourceId, setBookingResourceId] = useState('');
  const [bookingStart, setBookingStart] = useState('');
  const [bookingEnd, setBookingEnd] = useState('');
  const [bookingBusy, setBookingBusy] = useState(false);

  const [attendees, setAttendees] = useState<any[]>([]);
  const [attName, setAttName] = useState('');
  const [attEmail, setAttEmail] = useState('');
  const [checkinCodeInput, setCheckinCodeInput] = useState('');
  const [templateBusy, setTemplateBusy] = useState(false);

  // Quick create inline forms
  const [showNewProject, setShowNewProject] = useState(false);
  const [projTitle, setProjTitle] = useState('');
  const [projUnitId, setProjUnitId] = useState('');
  const [projFunder, setProjFunder] = useState('');

  const [showNewEvent, setShowNewEvent] = useState(false);
  const [evTitle, setEvTitle] = useState('');
  const [evDate, setEvDate] = useState('');
  const [evVenue, setEvVenue] = useState('');
  const [evUnitId, setEvUnitId] = useState('');

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const loadWorks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<any>('/works');
      setWorks({
        projects: res.projects ?? [],
        events: res.events ?? [],
        funding: res.funding ?? [],
        openCalls: res.openCalls ?? [],
        productions: res.productions ?? [],
      });
    } catch (err: any) {
      setError(err?.message || 'Çalışmalar yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorks();
  }, [loadWorks]);

  async function openEventDetail(ev: any) {
    setSelectedKind('event');
    setSelectedItem(ev);
    setError(null);
    const defaultDate = String(ev.eventDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
    setBookingStart(`${defaultDate}T18:00`);
    setBookingEnd(`${defaultDate}T22:00`);
    try {
      const [vb, att] = await Promise.all([
        apiRequest<{ venues: any[]; bookings: any[] }>(`/events/${ev.id}/venue-booking`),
        apiRequest<{ attendees: any[] }>(`/events/${ev.id}/attendees`),
      ]);
      setVenues(vb.venues ?? []);
      setVenueBookings(vb.bookings ?? []);
      setAttendees(att.attendees ?? []);
      if ((vb.venues ?? []).length > 0 && !bookingResourceId) {
        setBookingResourceId(String(vb.venues[0].id));
      }
    } catch {
      // non-fatal
    }
  }

  async function handleGenerateTemplateTasks(eventId: number) {
    setTemplateBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ createdTasks: { id: number; code: string; title: string }[] }>(
        `/events/${eventId}/generate-template-tasks`,
        { method: 'POST' },
      );
      setNotice(`Etkinlik için ${res.createdTasks?.length ?? 3} hazırlık görevi ve kontrol listesi oluşturuldu.`);
      await loadWorks();
      onTasksChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Şablon görevler oluşturulamadı.');
    } finally {
      setTemplateBusy(false);
    }
  }

  async function handleBookVenue(e: FormEvent) {
    e.preventDefault();
    if (!selectedItem || selectedKind !== 'event' || !bookingResourceId) return;
    setBookingBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/events/${selectedItem.id}/venue-booking`, {
        method: 'POST',
        body: {
          resourceId: Number(bookingResourceId),
          startAt: bookingStart,
          endAt: bookingEnd,
        },
      });
      setNotice('Salon rezervasyonu etkinlik kaydına işlendi.');
      await Promise.all([loadWorks(), openEventDetail(selectedItem)]);
    } catch (err: any) {
      setError(err?.message || 'Salon rezervasyonu oluşturulamadı.');
    } finally {
      setBookingBusy(false);
    }
  }

  async function handleAddAttendee(e: FormEvent) {
    e.preventDefault();
    if (!selectedItem || selectedKind !== 'event' || !attName.trim()) return;
    setError(null);
    try {
      await apiRequest(`/events/${selectedItem.id}/attendees`, {
        method: 'POST',
        body: { fullName: attName.trim(), email: attEmail.trim() },
      });
      setAttName('');
      setAttEmail('');
      await openEventDetail(selectedItem);
    } catch (err: any) {
      setError(err?.message || 'Katılımcı eklenemedi.');
    }
  }

  async function handleCheckinSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedItem || selectedKind !== 'event' || !checkinCodeInput.trim()) return;
    setError(null);
    try {
      const res = await apiRequest<{ fullName?: string; alreadyCheckedIn?: boolean }>(
        `/events/${selectedItem.id}/checkin`,
        {
          method: 'POST',
          body: { checkinCode: checkinCodeInput.trim() },
        },
      );
      setNotice(
        res.alreadyCheckedIn
          ? `${res.fullName} daha önce giriş yapmış.`
          : `${res.fullName} için QR check-in onaylandı.`,
      );
      setCheckinCodeInput('');
      await openEventDetail(selectedItem);
    } catch (err: any) {
      setError(err?.message || 'QR kodu doğrulanamadı.');
    }
  }

  async function handleCreateProject(e: FormEvent) {
    e.preventDefault();
    if (!projTitle.trim()) return;
    setError(null);
    try {
      await apiRequest('/projects', {
        method: 'POST',
        body: {
          title: projTitle.trim(),
          unitId: projUnitId ? Number(projUnitId) : null,
          funderName: projFunder.trim(),
        },
      });
      setProjTitle('');
      setProjFunder('');
      setShowNewProject(false);
      setNotice('Yeni proje oluşturuldu.');
      await loadWorks();
    } catch (err: any) {
      setError(err?.message || 'Proje oluşturulamadı.');
    }
  }

  async function handleCreateEvent(e: FormEvent) {
    e.preventDefault();
    if (!evTitle.trim() || !evDate) return;
    setError(null);
    try {
      await apiRequest('/events', {
        method: 'POST',
        body: {
          title: evTitle.trim(),
          eventDate: evDate,
          venue: evVenue.trim(),
          unitId: evUnitId ? Number(evUnitId) : null,
        },
      });
      setEvTitle('');
      setEvDate('');
      setEvVenue('');
      setShowNewEvent(false);
      setNotice('Yeni etkinlik oluşturuldu.');
      await loadWorks();
    } catch (err: any) {
      setError(err?.message || 'Etkinlik oluşturulamadı.');
    }
  }

  const activeUnits = units.filter((u) => u.isActive);

  const subTabs: { id: WorksSubTab; label: string; count: number }[] = [
    {
      id: 'all',
      label: 'Tümü',
      count:
        works.projects.length +
        works.events.length +
        works.funding.length +
        works.openCalls.length +
        works.productions.length,
    },
    { id: 'projects', label: 'Projeler', count: works.projects.length },
    { id: 'events', label: 'Etkinlikler', count: works.events.length },
    { id: 'funding', label: 'Fon & Hibeler', count: works.funding.length },
    { id: 'open_calls', label: 'Açık Çağrılar', count: works.openCalls.length },
    { id: 'productions', label: 'Prodüksiyonlar', count: works.productions.length },
  ];

  const showProjects = subTab === 'all' || subTab === 'projects';
  const showEvents = subTab === 'all' || subTab === 'events';
  const showFunding = subTab === 'all' || subTab === 'funding';
  const showOpenCalls = subTab === 'all' || subTab === 'open_calls';
  const showProductions = subTab === 'all' || subTab === 'productions';

  const hasVisibleWorks =
    (showProjects && works.projects.length > 0) ||
    (showEvents && works.events.length > 0) ||
    (showFunding && works.funding.length > 0) ||
    (showOpenCalls && works.openCalls.length > 0) ||
    (showProductions && works.productions.length > 0);

  return (
    <div className="space-y-5 cmp-enter">
      {/* Sub-filter & Quick Create Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap gap-1.5">
          {subTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                subTab === t.id
                  ? 'bg-[#004AC6] text-white'
                  : 'bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800'
              }`}
            >
              {t.label} ({t.count})
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowNewProject((v) => !v);
              setShowNewEvent(false);
            }}
            className="px-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-[#161B22] text-xs font-semibold text-[#1A1C1C] dark:text-white hover:bg-[#F3F3F3] inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#004AC6]" />
            <span>Yeni Proje</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowNewEvent((v) => !v);
              setShowNewProject(false);
            }}
            className="px-3 py-1.5 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Yeni Etkinlik</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2"
        >
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2"
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {showNewProject && (
        <form
          onSubmit={handleCreateProject}
          className="p-4 rounded-2xl bg-white dark:bg-[#161B22] border border-[#004AC6]/30 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs"
        >
          <input
            type="text"
            required
            value={projTitle}
            onChange={(e) => setProjTitle(e.target.value)}
            placeholder="Proje adı *"
            className="md:col-span-2 px-3 py-2 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700"
          />
          <select
            value={projUnitId}
            onChange={(e) => setProjUnitId(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700"
          >
            <option value="">Sorumlu Birim</option>
            {activeUnits.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <input
              type="text"
              value={projFunder}
              onChange={(e) => setProjFunder(e.target.value)}
              placeholder="Fon / Hibe Kurumu"
              className="flex-1 px-3 py-2 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#004AC6] text-white font-semibold cursor-pointer"
            >
              Kaydet
            </button>
          </div>
        </form>
      )}

      {showNewEvent && (
        <form
          onSubmit={handleCreateEvent}
          className="p-4 rounded-2xl bg-white dark:bg-[#161B22] border border-[#004AC6]/30 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs"
        >
          <input
            type="text"
            required
            value={evTitle}
            onChange={(e) => setEvTitle(e.target.value)}
            placeholder="Etkinlik / Konser adı *"
            className="px-3 py-2 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700"
          />
          <input
            type="date"
            required
            value={evDate}
            onChange={(e) => setEvDate(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 font-mono"
          />
          <input
            type="text"
            value={evVenue}
            onChange={(e) => setEvVenue(e.target.value)}
            placeholder="Mekân / Salon (Opsiyonel)"
            className="px-3 py-2 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700"
          />
          <div className="flex gap-2">
            <select
              value={evUnitId}
              onChange={(e) => setEvUnitId(e.target.value)}
              className="flex-1 px-3 py-2 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700"
            >
              <option value="">Birim (Etkinlik)</option>
              {activeUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#004AC6] text-white font-semibold cursor-pointer"
            >
              Oluştur
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="h-48 rounded-2xl bg-[#EFECE4]/70 dark:bg-slate-800/50 animate-pulse" />
      ) : (
        <div className={selectedItem ? 'grid grid-cols-1 xl:grid-cols-12 gap-5 items-start' : 'space-y-5'}>
          <div className={selectedItem ? 'xl:col-span-7 space-y-5' : 'space-y-5'}>
            {!hasVisibleWorks && (
              <div className="rounded-2xl bg-white dark:bg-[#161B22] border border-dashed border-[#E5E1D8] dark:border-slate-800 p-8 text-center space-y-3">
                <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">
                  Bu görünümde henüz kayıtlı çalışma bulunmuyor.
                </p>
                <p className="text-xs text-[#4A4E5A] dark:text-slate-400 max-w-md mx-auto">
                  Yeni bir proje veya konser/etkinlik oluşturarak aşama ilerlemesini ve bağlı görev şablonlarını buradan yönetebilirsiniz.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewProject(true);
                      setShowNewEvent(false);
                    }}
                    className="px-3.5 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-xs font-semibold text-[#1A1C1C] dark:text-white hover:bg-[#EFECE4] cursor-pointer"
                  >
                    + İlk Projeyi Oluştur
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewEvent(true);
                      setShowNewProject(false);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold cursor-pointer"
                  >
                    + İlk Etkinliği Oluştur
                  </button>
                </div>
              </div>
            )}

            {/* Projects */}
            {showProjects && works.projects.length > 0 && (
              <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 p-5 space-y-3">
                <h2 className="text-sm font-bold text-[#1A1C1C] dark:text-white">Projeler ({works.projects.length})</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {works.projects.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelectedKind('project');
                        setSelectedItem(p);
                      }}
                      className={`text-left p-4 rounded-xl border transition-colors space-y-2.5 cursor-pointer ${
                        selectedKind === 'project' && selectedItem?.id === p.id
                          ? 'border-[#004AC6] bg-blue-50/40 dark:bg-blue-950/20'
                          : 'border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9]/70 dark:bg-slate-900/60 hover:border-[#004AC6]/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#434655] dark:text-slate-400">
                        <span>{p.code || 'PRJ'}</span>
                        <span className="font-semibold text-[#004AC6] dark:text-blue-400">%{p.progressPct ?? 0}</span>
                      </div>
                      <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">{p.title}</p>
                      <div className="h-1.5 rounded-full bg-[#E8E8E8] dark:bg-slate-800 overflow-hidden">
                        <div className="h-full rounded-full bg-[#004AC6]" style={{ width: `${p.progressPct ?? 0}%` }} />
                      </div>
                      <p className="text-[11px] text-[#434655] dark:text-slate-400">
                        {p.unitName || 'Kurum Geneli'} {p.funderName ? `· ${p.funderName}` : ''}
                      </p>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Events */}
            {showEvents && works.events.length > 0 && (
              <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 p-5 space-y-3">
                <h2 className="text-sm font-bold text-[#1A1C1C] dark:text-white">Etkinlikler ({works.events.length})</h2>
                <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800">
                  {works.events.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => void openEventDetail(ev)}
                      className="w-full text-left py-3 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:opacity-85 cursor-pointer"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white truncate">{ev.title}</p>
                        <p className="text-xs text-[#434655] dark:text-slate-400 flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Calendar className="w-3.5 h-3.5 text-[#004AC6]" />
                            {formatIstanbulDate(ev.eventDate)}
                          </span>
                          {ev.venue && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3.5 h-3.5 text-[#004AC6]" />
                              {ev.venue}
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 text-xs font-mono">
                        <span className="text-[#434655] dark:text-slate-400">
                          {ev.registeredCount ?? 0}/{ev.capacity ?? 150}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-[#EFF6FF] dark:bg-blue-950/50 text-[#004AC6] dark:text-blue-300 font-semibold">
                          %{ev.progressPct ?? 0}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Funding Opportunities */}
            {showFunding && works.funding.length > 0 && (
              <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 p-5 space-y-3">
                <h2 className="text-sm font-bold text-[#1A1C1C] dark:text-white">
                  Fon & Hibe Fırsatları ({works.funding.length})
                </h2>
                <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800">
                  {works.funding.map((f) => (
                    <div key={f.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">{f.title}</p>
                        <p className="text-[#434655] dark:text-slate-400 mt-0.5">
                          {f.funderName} · {f.programCategory} · Durum: {f.applicationStatus}
                        </p>
                      </div>
                      <span className="font-mono text-[#004AC6] dark:text-blue-400 shrink-0">
                        {f.deadlineDate ? formatIstanbulDate(f.deadlineDate) : 'Açık Çağrı'}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Open Calls */}
            {showOpenCalls && works.openCalls.length > 0 && (
              <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 p-5 space-y-3">
                <h2 className="text-sm font-bold text-[#1A1C1C] dark:text-white">
                  Açık Çağrılar ({works.openCalls.length})
                </h2>
                <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800">
                  {works.openCalls.map((o) => (
                    <div key={o.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">{o.title}</p>
                        <p className="text-[#434655] dark:text-slate-400 mt-0.5">
                          {o.category} · {o.submissionCount ?? 0} başvuru · {o.status}
                        </p>
                      </div>
                      <span className="font-mono text-[#434655] shrink-0">
                        {o.deadline ? formatIstanbulDate(o.deadline) : 'Sürekli'}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Productions */}
            {showProductions && works.productions.length > 0 && (
              <section className="rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[#1A1C1C] dark:text-white">
                    Sanatsal Prodüksiyonlar ({works.productions.length})
                  </h2>
                  {onNavigatePath && (
                    <button
                      type="button"
                      onClick={() => onNavigatePath('/ensemble')}
                      className="text-xs font-semibold text-[#004AC6] hover:underline cursor-pointer"
                    >
                      Ensemble Consensus →
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {works.productions.map((pr) => (
                    <div
                      key={pr.id}
                      className="p-3.5 rounded-xl border border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9]/70 dark:bg-slate-900/60 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[#434655]">{pr.seasonTag || 'Sezon'}</span>
                        <span className="font-mono font-semibold text-[#004AC6]">%{pr.progressPct ?? 0}</span>
                      </div>
                      <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">{pr.title}</p>
                      <div className="h-1.5 rounded-full bg-[#E8E8E8] dark:bg-slate-800 overflow-hidden">
                        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pr.progressPct ?? 0}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Selected Work Detail Panel */}
          {selectedItem && (
            <aside className="xl:col-span-5 rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 p-5 space-y-5">
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E8E8E8] dark:border-slate-800">
                <div className="min-w-0">
                  <p className="font-mono text-[11px] uppercase text-[#004AC6] dark:text-blue-400">
                    {selectedKind === 'event' ? 'ETKİNLİK ÇALIŞMASI' : 'PROJE ÇALIŞMASI'}
                  </p>
                  <h3 className="text-lg font-bold text-[#1A1C1C] dark:text-white mt-0.5">{selectedItem.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedItem(null);
                    setSelectedKind(null);
                  }}
                  aria-label="Detayı kapat"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {selectedKind === 'project' && (
                <div className="space-y-4">
                  <div className="space-y-1.5 text-xs">
                    <div className="flex justify-between font-mono">
                      <span className="text-[#434655] dark:text-slate-400">Otomatik İlerleme</span>
                      <span className="font-semibold text-[#004AC6]">%{selectedItem.progressPct ?? 0}</span>
                    </div>
                    <div className="h-2 rounded-full bg-[#E8E8E8] dark:bg-slate-800 overflow-hidden">
                      <div className="h-full bg-[#004AC6]" style={{ width: `${selectedItem.progressPct ?? 0}%` }} />
                    </div>
                    {selectedItem.summary && (
                      <p className="text-xs text-[#434655] dark:text-slate-300 pt-2">{selectedItem.summary}</p>
                    )}
                  </div>

                  {(selectedItem.milestones ?? []).length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-mono uppercase text-[#434655]">Kilometre Taşları</p>
                      {(selectedItem.milestones ?? []).map((m: any) => (
                        <div
                          key={m.id}
                          className="p-2.5 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 flex items-center justify-between text-xs"
                        >
                          <span className="font-medium text-[#1A1C1C] dark:text-white">{m.title}</span>
                          <span className="font-mono text-[#004AC6]">%{m.progress ?? 0}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <DriveAttachmentsBlock entityType="project" entityId={selectedItem.id} />
                </div>
              )}

              {selectedKind === 'event' && (
                <div className="space-y-5">
                  {/* 1-click Template Task Generator */}
                  <div className="p-3.5 rounded-xl bg-[#EFF6FF] dark:bg-blue-950/30 border border-[#BFDBFE] dark:border-blue-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="text-xs">
                      <p className="font-semibold text-[#004AC6] dark:text-blue-300">Hazırlık Şablonu</p>
                      <p className="text-[#434655] dark:text-slate-300 mt-0.5">
                        Mekân, QR kayıt ve prova akışı görevlerini kontrol listeleriyle tek tıkta açar.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={templateBusy}
                      onClick={() => void handleGenerateTemplateTasks(selectedItem.id)}
                      className="px-3 py-2 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{templateBusy ? 'Oluşturuluyor...' : 'Etkinlik Görev Şablonu Oluştur'}</span>
                    </button>
                  </div>

                  {/* Embedded Venue / Room Booking */}
                  <div className="space-y-2.5 pt-2 border-t border-[#E8E8E8] dark:border-slate-800">
                    <p className="text-[11px] font-mono uppercase text-[#434655] dark:text-slate-400">
                      Salon / Mekân Rezervasyonu
                    </p>
                    {venueBookings.length > 0 && (
                      <div className="space-y-1.5">
                        {venueBookings.map((b) => (
                          <div
                            key={b.id}
                            className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs flex items-center justify-between gap-2"
                          >
                            <span className="font-semibold text-emerald-900 dark:text-emerald-200">
                              {b.resourceName}
                            </span>
                            <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                              {b.startAt.slice(0, 16).replace('T', ' ')}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    <form onSubmit={handleBookVenue} className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <select
                        value={bookingResourceId}
                        onChange={(e) => setBookingResourceId(e.target.value)}
                        className="sm:col-span-2 px-3 py-2 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700"
                      >
                        {venues.length === 0 ? (
                          <option value="">Tanımlı salon bulunamadı</option>
                        ) : (
                          venues.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name} ({v.location || v.code})
                            </option>
                          ))
                        )}
                      </select>
                      <input
                        type="datetime-local"
                        required
                        value={bookingStart}
                        onChange={(e) => setBookingStart(e.target.value)}
                        className="px-2.5 py-1.5 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 font-mono"
                      />
                      <input
                        type="datetime-local"
                        required
                        value={bookingEnd}
                        onChange={(e) => setBookingEnd(e.target.value)}
                        className="px-2.5 py-1.5 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 font-mono"
                      />
                      <button
                        type="submit"
                        disabled={bookingBusy || !bookingResourceId}
                        className="sm:col-span-2 py-2 rounded-xl bg-[#1A1C1C] dark:bg-white text-white dark:text-[#1A1C1C] font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {bookingBusy ? 'Rezerve ediliyor...' : 'Etkinlik İçin Salon Rezerve Et'}
                      </button>
                    </form>
                  </div>

                  {/* QR Check-in & Attendees */}
                  <div className="space-y-2.5 pt-2 border-t border-[#E8E8E8] dark:border-slate-800">
                    <p className="text-[11px] font-mono uppercase text-[#434655] dark:text-slate-400 flex items-center gap-1.5">
                      <QrCode className="w-3.5 h-3.5 text-[#004AC6]" />
                      <span>Katılımcılar & QR Check-In ({attendees.length})</span>
                    </p>
                    <form onSubmit={handleCheckinSubmit} className="flex gap-2 text-xs">
                      <input
                        type="text"
                        value={checkinCodeInput}
                        onChange={(e) => setCheckinCodeInput(e.target.value)}
                        placeholder="QR Kod doğrulama (CMP-EV...)"
                        className="flex-1 px-3 py-1.5 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 font-mono"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-semibold cursor-pointer"
                      >
                        Check-In
                      </button>
                    </form>
                    <form onSubmit={handleAddAttendee} className="flex flex-col sm:flex-row gap-2 text-xs">
                      <input
                        type="text"
                        required
                        value={attName}
                        onChange={(e) => setAttName(e.target.value)}
                        placeholder="Katılımcı adı"
                        className="flex-1 px-3 py-1.5 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700"
                      />
                      <input
                        type="email"
                        value={attEmail}
                        onChange={(e) => setAttEmail(e.target.value)}
                        placeholder="E-posta"
                        className="flex-1 px-3 py-1.5 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 font-semibold cursor-pointer"
                      >
                        Ekle
                      </button>
                    </form>
                    {attendees.length > 0 && (
                      <div className="max-h-44 overflow-y-auto space-y-1.5">
                        {attendees.map((a) => (
                          <div
                            key={a.id}
                            className="p-2 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {a.qrDataUrl && (
                                <img src={a.qrDataUrl} alt={a.checkinCode} className="w-8 h-8 rounded bg-white p-0.5" />
                              )}
                              <div className="min-w-0">
                                <p className="font-semibold text-[#1A1C1C] dark:text-white truncate">{a.fullName}</p>
                                <p className="font-mono text-[10px] text-[#434655]">{a.checkinCode}</p>
                              </div>
                            </div>
                            {a.checkedInAt ? (
                              <span className="inline-flex items-center gap-1 text-emerald-600 font-semibold shrink-0">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Giriş Yaptı
                              </span>
                            ) : (
                              <span className="text-[#434655] shrink-0">Bekliyor</span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <DriveAttachmentsBlock entityType="event" entityId={selectedItem.id} />
                </div>
              )}
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
