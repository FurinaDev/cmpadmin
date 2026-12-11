import React, { useEffect, useState, useCallback } from 'react';
import {
  FolderKanban,
  CalendarClock,
  ClipboardList,
  Plus,
  Download,
  CheckCircle2,
  Clock,
  BarChart3,
} from 'lucide-react';
import type {
  EventRecord,
  ProjectRecord,
  SurveyRecord,
  UnitRecord,
} from '../domain/types.ts';
import { apiRequest, downloadAuthenticatedFile, formatIstanbulDate } from '../lib/api.ts';

interface ProjectsEventsSurveysProps {
  mode: 'projects' | 'events' | 'surveys';
  units: UnitRecord[];
}

export function ProjectsEventsSurveysWorkspace({ mode, units }: ProjectsEventsSurveysProps) {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [surveys, setSurveys] = useState<SurveyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Project create state
  const [showNewProject, setShowNewProject] = useState(false);
  const [pTitle, setPTitle] = useState('');
  const [pFunder, setPFunder] = useState('');
  const [pBudget, setPBudget] = useState('100000');
  const [pStart, setPStart] = useState('2026-12-01');
  const [pEnd, setPEnd] = useState('2027-06-30');
  const [pSummary, setPSummary] = useState('');
  const [msTitle, setMsTitle] = useState<Record<number, string>>({});
  const [draggingMilestone, setDraggingMilestone] = useState<{ projectId: number; milestoneId: number } | null>(null);

  // Event create state
  const [showNewEvent, setShowNewEvent] = useState(false);
  const [eTitle, setETitle] = useState('');
  const [eDate, setEDate] = useState('2027-02-15T20:00');
  const [eVenue, setEVenue] = useState('');
  const [eCap, setECap] = useState('180');
  const [eRider, setERider] = useState('');
  const [rosSlot, setRosSlot] = useState<Record<number, string>>({});
  const [rosTitle, setRosTitle] = useState<Record<number, string>>({});

  // Survey state
  const [showNewSurvey, setShowNewSurvey] = useState(false);
  const [sTitle, setSTitle] = useState('');
  const [sDesc, setSDesc] = useState('');
  const [sAnon, setSAnon] = useState(false);
  const [sQPrompt, setSQPrompt] = useState('');
  const [sQType, setSQType] = useState<'single_choice' | 'multiple_choice' | 'availability' | 'rating' | 'text'>('availability');
  const [sQOptions, setSQOptions] = useState('Pazartesi 19:00, Çarşamba 19:00, Cumartesi 14:00');

  const [surveyAnswers, setSurveyAnswers] = useState<Record<number, Record<string, any>>>({});
  const [surveyResults, setSurveyResults] = useState<Record<number, any>>({});

  // Real Event QR Code Check-In state
  const [qrOpenEventId, setQrOpenEventId] = useState<number | null>(null);
  const [attendeesByEvent, setAttendeesByEvent] = useState<Record<number, any[]>>({});
  const [newAttendeeName, setNewAttendeeName] = useState('');
  const [newAttendeeEmail, setNewAttendeeEmail] = useState('');
  const [scanCode, setScanCode] = useState('');
  const [checkinMessage, setCheckinMessage] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (mode === 'projects') {
        const res = await apiRequest<{ projects: ProjectRecord[] }>('/projects');
        setProjects(res.projects);
      } else if (mode === 'events') {
        const res = await apiRequest<{ events: EventRecord[] }>('/events');
        setEvents(res.events);
      } else {
        const res = await apiRequest<{ surveys: SurveyRecord[] }>('/surveys');
        setSurveys(res.surveys);
      }
    } catch (err: any) {
      setError(err?.message || 'Veriler yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    const projUnit = units.find((u) => u.slug === 'proje-yonetimi');
    await apiRequest('/projects', {
      method: 'POST',
      body: {
        title: pTitle,
        summary: pSummary,
        unitId: projUnit?.id ?? null,
        funderName: pFunder,
        budgetTotal: Number(pBudget) || 0,
        startDate: pStart,
        endDate: pEnd,
      },
    });
    setShowNewProject(false);
    setPTitle('');
    setPSummary('');
    await loadData();
  }

  async function handleAddMilestone(projectId: number) {
    const title = (msTitle[projectId] || '').trim();
    if (!title) return;
    await apiRequest(`/projects/${projectId}/milestones`, {
      method: 'POST',
      body: { title, progress: 0, status: 'planned' },
    });
    setMsTitle((prev) => ({ ...prev, [projectId]: '' }));
    await loadData();
  }

  async function handleUpdateMilestone(projectId: number, mid: number, progress: number) {
    await apiRequest(`/projects/${projectId}/milestones/${mid}`, {
      method: 'PATCH',
      body: {
        progress,
        status: progress >= 100 ? 'completed' : progress > 0 ? 'in_progress' : 'planned',
      },
    });
    await loadData();
  }

  async function handleReorderMilestones(projectId: number, orderedIds: number[]) {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        const map = new Map(p.milestones.map((m) => [m.id, m]));
        const next = orderedIds.map((id) => map.get(id)).filter(Boolean) as typeof p.milestones;
        return { ...p, milestones: next };
      }),
    );
    try {
      await apiRequest(`/projects/${projectId}/milestones/reorder`, {
        method: 'PATCH',
        body: { milestoneIds: orderedIds },
      });
    } catch (err: any) {
      setError(err?.message || 'Kilometre taşı sırası kaydedilemedi.');
      await loadData();
    }
  }

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault();
    const evUnit = units.find((u) => u.slug === 'etkinlik-yonetimi');
    await apiRequest('/events', {
      method: 'POST',
      body: {
        title: eTitle,
        eventDate: eDate,
        venue: eVenue,
        capacity: Number(eCap) || 150,
        technicalRider: eRider,
        unitId: evUnit?.id ?? null,
      },
    });
    setShowNewEvent(false);
    setETitle('');
    setEVenue('');
    setERider('');
    await loadData();
  }

  async function handleAddRunOfShow(eventId: number) {
    const timeSlot = (rosSlot[eventId] || '').trim();
    const title = (rosTitle[eventId] || '').trim();
    if (!timeSlot || !title) return;
    await apiRequest(`/events/${eventId}/run-of-show`, {
      method: 'POST',
      body: { timeSlot, title, durationMin: 20 },
    });
    setRosSlot((p) => ({ ...p, [eventId]: '' }));
    setRosTitle((p) => ({ ...p, [eventId]: '' }));
    await loadData();
  }

  async function handleToggleAccessibility(eventId: number, itemId: number, isCompleted: boolean) {
    await apiRequest(`/events/${eventId}/accessibility/${itemId}`, {
      method: 'PATCH',
      body: { isCompleted },
    });
    await loadData();
  }

  async function loadEventAttendees(eventId: number) {
    const res = await apiRequest<{ attendees: any[] }>(`/events/${eventId}/attendees`);
    setAttendeesByEvent((prev) => ({ ...prev, [eventId]: res.attendees || [] }));
  }

  async function handleToggleQrPanel(eventId: number) {
    setCheckinMessage(null);
    if (qrOpenEventId === eventId) {
      setQrOpenEventId(null);
      return;
    }
    setQrOpenEventId(eventId);
    await loadEventAttendees(eventId);
  }

  async function handleRegisterAttendee(eventId: number) {
    if (!newAttendeeName.trim()) return;
    setCheckinMessage(null);
    await apiRequest(`/events/${eventId}/attendees`, {
      method: 'POST',
      body: { fullName: newAttendeeName.trim(), email: newAttendeeEmail.trim() },
    });
    setNewAttendeeName('');
    setNewAttendeeEmail('');
    await loadEventAttendees(eventId);
    await loadData();
  }

  async function handleCheckinByCode(eventId: number, explicitCode?: string) {
    const code = (explicitCode ?? scanCode).trim();
    if (!code) return;
    setCheckinMessage(null);
    try {
      const res = await apiRequest<any>(`/events/${eventId}/checkin`, {
        method: 'POST',
        body: { checkinCode: code },
      });
      setCheckinMessage(
        res.alreadyCheckedIn
          ? `${res.fullName} daha önce giriş yapmış (${res.checkedInAt}).`
          : `✓ ${res.fullName} QR check-in onaylandı.`,
      );
      if (!explicitCode) setScanCode('');
      await loadEventAttendees(eventId);
    } catch (err: any) {
      setCheckinMessage(err?.message || 'QR kodu doğrulanamadı.');
    }
  }

  async function handleCreateSurvey(e: React.FormEvent) {
    e.preventDefault();
    const options =
      sQType === 'text'
        ? []
        : sQType === 'rating'
          ? ['1', '2', '3', '4', '5']
          : sQOptions
              .split(',')
              .map((o) => o.trim())
              .filter(Boolean);

    await apiRequest('/surveys', {
      method: 'POST',
      body: {
        title: sTitle,
        description: sDesc,
        isAnonymous: sAnon,
        audienceType: 'organization',
        questions: [{ prompt: sQPrompt, questionType: sQType, options, required: true }],
      },
    });
    setShowNewSurvey(false);
    setSTitle('');
    setSDesc('');
    setSQPrompt('');
    await loadData();
  }

  async function handleSubmitSurvey(surveyId: number) {
    await apiRequest(`/surveys/${surveyId}/responses`, {
      method: 'POST',
      body: { answers: surveyAnswers[surveyId] || {} },
    });
    await loadData();
  }

  async function handleLoadSurveyResults(surveyId: number) {
    const res = await apiRequest<any>(`/surveys/${surveyId}/results`);
    setSurveyResults((prev) => ({ ...prev, [surveyId]: res }));
  }

  if (loading) {
    return <div className="py-12 text-center text-sm text-[#434655]">Modül verileri yükleniyor...</div>;
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3.5 rounded border border-[#DC2626]/30 bg-[#FEF2F2] text-xs text-[#991B1B]">{error}</div>
      )}

      {/* PROJECTS MODE */}
      {mode === 'projects' && (
        <>
          <header className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#E8E8E8] dark:border-slate-800">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#434655]">PROJE & HİBE PORTFÖYÜ</p>
              <h1 className="font-bold text-2xl sm:text-3xl tracking-tight text-[#1A1C1C] dark:text-white mt-1">Kurumsal Projeler & Fon Takibi</h1>
            </div>
            <button
              type="button"
              onClick={() => setShowNewProject((v) => !v)}
              className="px-3.5 py-2 rounded bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-medium flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Yeni Proje</span>
            </button>
          </header>

          {showNewProject && (
            <form
              onSubmit={handleCreateProject}
              className="p-5 rounded border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#111622] grid grid-cols-1 md:grid-cols-2 gap-3"
            >
              <input
                type="text"
                required
                value={pTitle}
                onChange={(e) => setPTitle(e.target.value)}
                placeholder="Proje başlığı"
                className="px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded"
              />
              <input
                type="text"
                value={pFunder}
                onChange={(e) => setPFunder(e.target.value)}
                placeholder="Fon / Hibe Kurumu"
                className="px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded"
              />
              <input
                type="number"
                value={pBudget}
                onChange={(e) => setPBudget(e.target.value)}
                placeholder="Toplam bütçe (TRY)"
                className="px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded"
              />
              <div className="grid grid-cols-2 gap-2">
                <input type="date" value={pStart} onChange={(e) => setPStart(e.target.value)} className="px-2.5 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded" />
                <input type="date" value={pEnd} onChange={(e) => setPEnd(e.target.value)} className="px-2.5 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded" />
              </div>
              <textarea
                rows={2}
                value={pSummary}
                onChange={(e) => setPSummary(e.target.value)}
                placeholder="Proje özeti ve sosyal etki hedefi..."
                className="md:col-span-2 px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded"
              />
              <div className="md:col-span-2 flex justify-end gap-2">
                <button type="button" onClick={() => setShowNewProject(false)} className="px-3 py-1.5 text-xs">İptal</button>
                <button type="submit" className="px-4 py-1.5 rounded bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-medium">Kaydet</button>
              </div>
            </form>
          )}

          <div className="space-y-5">
            {projects.map((p) => {
              const burnPct = p.budgetTotal > 0 ? Math.min(100, Math.round((p.budgetSpent / p.budgetTotal) * 100)) : 0;
              return (
                <article key={p.id} className="p-5 rounded border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#111622] space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-[11px] text-[#434655]">{p.code} · {p.funderName || 'Kurumsal Kaynak'}</p>
                      <h2 className="font-bold text-xl tracking-tight mt-0.5">{p.title}</h2>
                      <p className="text-xs text-[#434655] mt-1 max-w-3xl">{p.summary}</p>
                    </div>
                    <div className="text-right font-mono text-xs">
                      <p className="font-medium tabular-nums">
                        {p.budgetSpent.toLocaleString('tr-TR')} / {p.budgetTotal.toLocaleString('tr-TR')} {p.currency}
                      </p>
                      <p className="text-[11px] text-[#434655]">Bütçe kullanımı: %{burnPct}</p>
                      <div className="w-40 h-1.5 bg-[#E8E8E8] dark:bg-[#232228] rounded mt-1.5 overflow-hidden">
                        <div className="h-full bg-[#004AC6]" style={{ width: `${burnPct}%` }} />
                      </div>
                    </div>
                  </div>

                  {/* Gantt-style Milestone Progress Bars */}
                  <div className="pt-3 border-t border-[#E8E8E8] dark:border-slate-800 space-y-2.5">
                    <p className="text-[11px] font-mono uppercase tracking-wider text-[#434655] flex items-center gap-1.5">
                      <FolderKanban className="w-3.5 h-3.5" />
                      <span>Kilometre Taşları & Zaman Çizelgesi ({formatIstanbulDate(p.startDate)} – {formatIstanbulDate(p.endDate)})</span>
                    </p>
                    {p.milestones.map((ms, msIdx) => (
                      <div
                        key={ms.id}
                        draggable
                        onDragStart={() => setDraggingMilestone({ projectId: p.id, milestoneId: ms.id })}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => {
                          if (!draggingMilestone || draggingMilestone.projectId !== p.id || draggingMilestone.milestoneId === ms.id) return;
                          const ids = p.milestones.map((m) => m.id);
                          const fromIdx = ids.indexOf(draggingMilestone.milestoneId);
                          const toIdx = ids.indexOf(ms.id);
                          if (fromIdx >= 0 && toIdx >= 0) {
                            const [moved] = ids.splice(fromIdx, 1);
                            ids.splice(toIdx, 0, moved);
                            void handleReorderMilestones(p.id, ids);
                          }
                          setDraggingMilestone(null);
                        }}
                        onDragEnd={() => setDraggingMilestone(null)}
                        className={`grid grid-cols-1 sm:grid-cols-12 items-center gap-2 text-xs p-2 rounded-lg border transition ${
                          draggingMilestone?.milestoneId === ms.id
                            ? 'border-[#004AC6] bg-blue-50/40'
                            : 'border-transparent hover:border-[#E8E8E8] hover:bg-[#F9F9F9]'
                        }`}
                      >
                        <div className="sm:col-span-5 flex items-start gap-2">
                          <span className="cursor-grab text-slate-400 select-none mt-0.5" title="Sürükleyerek sırala">⋮⋮</span>
                          <div>
                            <p className="font-medium text-[#1A1C1C] dark:text-white">{ms.title}</p>
                            <p className="text-[11px] text-[#434655]">{ms.ownerName || 'Proje Ekibi'} · Hedef: {formatIstanbulDate(ms.dueDate)}</p>
                          </div>
                        </div>
                        <div className="sm:col-span-4 flex items-center gap-2">
                          <div className="flex-1 h-2 bg-[#F3F3F3] dark:bg-slate-800 rounded-full overflow-hidden">
                            <div className="h-full bg-[#004AC6]" style={{ width: `${ms.progress}%` }} />
                          </div>
                          <span className="font-mono text-[11px] w-9 text-right tabular-nums">%{ms.progress}</span>
                        </div>
                        <div className="sm:col-span-3 flex justify-end gap-1">
                          <button
                            type="button"
                            disabled={msIdx === 0}
                            onClick={() => {
                              const ids = p.milestones.map((m) => m.id);
                              [ids[msIdx - 1], ids[msIdx]] = [ids[msIdx], ids[msIdx - 1]];
                              void handleReorderMilestones(p.id, ids);
                            }}
                            aria-label="Kilometre taşını yukarı taşı"
                            className="px-1.5 py-0.5 rounded border border-[#E8E8E8] text-[11px] hover:bg-[#F3F3F3] disabled:opacity-30"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            disabled={msIdx === p.milestones.length - 1}
                            onClick={() => {
                              const ids = p.milestones.map((m) => m.id);
                              [ids[msIdx + 1], ids[msIdx]] = [ids[msIdx], ids[msIdx + 1]];
                              void handleReorderMilestones(p.id, ids);
                            }}
                            aria-label="Kilometre taşını aşağı taşı"
                            className="px-1.5 py-0.5 rounded border border-[#E8E8E8] text-[11px] hover:bg-[#F3F3F3] disabled:opacity-30"
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpdateMilestone(p.id, ms.id, Math.min(100, ms.progress + 25))}
                            className="px-2 py-0.5 rounded border border-[#E8E8E8] dark:border-slate-700 text-[11px] hover:bg-[#F3F3F3]"
                          >
                            +%25
                          </button>
                        </div>
                      </div>
                    ))}
                    <div className="flex gap-2 pt-1">
                      <input
                        type="text"
                        value={msTitle[p.id] || ''}
                        onChange={(e) => setMsTitle((prev) => ({ ...prev, [p.id]: e.target.value }))}
                        placeholder="Yeni kilometre taşı ekle..."
                        className="flex-1 px-2.5 py-1.5 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded"
                      />
                      <button
                        type="button"
                        onClick={() => void handleAddMilestone(p.id)}
                        className="px-3 py-1.5 rounded border border-[#E8E8E8] dark:border-slate-700 text-xs font-medium"
                      >
                        Ekle
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {/* EVENTS MODE */}
      {mode === 'events' && (
        <>
          <header className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#E8E8E8] dark:border-slate-800">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#434655]">KONSER & ETKİNLİK PRODÜKSİYONU</p>
              <h1 className="font-bold text-2xl sm:text-3xl tracking-tight text-[#1A1C1C] dark:text-white mt-1">Etkinlikler, Run of Show & Erişilebilirlik</h1>
            </div>
            <button
              type="button"
              onClick={() => setShowNewEvent((v) => !v)}
              className="px-3.5 py-2 rounded bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-medium flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Yeni Etkinlik</span>
            </button>
          </header>

          {showNewEvent && (
            <form
              onSubmit={handleCreateEvent}
              className="p-5 rounded border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#111622] grid grid-cols-1 md:grid-cols-2 gap-3"
            >
              <input type="text" required value={eTitle} onChange={(e) => setETitle(e.target.value)} placeholder="Etkinlik adı" className="px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded" />
              <input type="datetime-local" required value={eDate} onChange={(e) => setEDate(e.target.value)} className="px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded" />
              <input type="text" value={eVenue} onChange={(e) => setEVenue(e.target.value)} placeholder="Mekân" className="px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded" />
              <input type="number" value={eCap} onChange={(e) => setECap(e.target.value)} placeholder="Kapasite" className="px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded" />
              <textarea rows={2} value={eRider} onChange={(e) => setERider(e.target.value)} placeholder="Teknik rider ve sahne ihtiyaçları..." className="md:col-span-2 px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded" />
              <div className="md:col-span-2 flex justify-end gap-2">
                <button type="button" onClick={() => setShowNewEvent(false)} className="px-3 py-1.5 text-xs">İptal</button>
                <button type="submit" className="px-4 py-1.5 rounded bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-medium">Oluştur</button>
              </div>
            </form>
          )}

          <div className="space-y-6">
            {events.map((ev) => (
              <article key={ev.id} className="p-5 rounded border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#111622] space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-[11px] text-[#434655]">
                      {formatIstanbulDate(ev.eventDate, true)} · {ev.venue || 'Mekân belirlenecek'}
                    </p>
                    <h2 className="font-bold text-xl tracking-tight mt-0.5">{ev.title}</h2>
                  </div>
                  <div className="text-right font-mono text-xs">
                    <p className="tabular-nums">Kayıtlı Katılımcı: {ev.registeredCount} / {ev.capacity}</p>
                  </div>
                </div>

                {ev.technicalRider && (
                  <div className="p-3.5 rounded bg-[#F3F3F3] dark:bg-[#161B26] text-xs">
                    <p className="font-mono text-[10px] uppercase text-[#434655] mb-1">Teknik Rider</p>
                    <p className="text-[#4A4640] dark:text-[#C8C2B8]">{ev.technicalRider}</p>
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Run of Show */}
                  <div className="lg:col-span-7 space-y-2.5">
                    <h3 className="text-xs font-mono uppercase tracking-wider text-[#434655] flex items-center gap-1.5">
                      <CalendarClock className="w-3.5 h-3.5" />
                      <span>Dakika Dakika Akış (Run of Show)</span>
                    </h3>
                    <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800 border border-[#E8E8E8] dark:border-slate-800 rounded">
                      {ev.runOfShow.map((row) => (
                        <div key={row.id} className="p-2.5 flex items-start justify-between gap-3 text-xs">
                          <div className="flex items-start gap-2.5">
                            <span className="font-mono font-semibold text-[#004AC6] dark:text-[#93C5FD] w-12 shrink-0">
                              {row.timeSlot}
                            </span>
                            <div>
                              <p className="font-medium">{row.title}</p>
                              <p className="text-[11px] text-[#434655]">
                                {row.responsibleName} {row.technicalCue ? `· ${row.technicalCue}` : ''}
                              </p>
                            </div>
                          </div>
                          <span className="font-mono text-[10px] text-[#434655] shrink-0">{row.durationMin} dk</span>
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={rosSlot[ev.id] || ''}
                        onChange={(e) => setRosSlot((p) => ({ ...p, [ev.id]: e.target.value }))}
                        placeholder="Saat (18:30)"
                        className="w-24 px-2.5 py-1.5 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded"
                      />
                      <input
                        type="text"
                        value={rosTitle[ev.id] || ''}
                        onChange={(e) => setRosTitle((p) => ({ ...p, [ev.id]: e.target.value }))}
                        placeholder="Akış adımı..."
                        className="flex-1 px-2.5 py-1.5 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded"
                      />
                      <button
                        type="button"
                        onClick={() => void handleAddRunOfShow(ev.id)}
                        className="px-3 py-1.5 rounded border border-[#E8E8E8] dark:border-slate-700 text-xs font-medium"
                      >
                        Ekle
                      </button>
                    </div>
                  </div>

                  {/* Accessibility Checklist */}
                  <div className="lg:col-span-5 space-y-2.5">
                    <h3 className="text-xs font-mono uppercase tracking-wider text-[#434655]">
                      Erişilebilirlik Kontrol Listesi
                    </h3>
                    <div className="space-y-2">
                      {ev.accessibilityItems.map((item) => (
                        <label
                          key={item.id}
                          className="flex items-start gap-2.5 p-2.5 rounded border border-[#E8E8E8] dark:border-slate-800 text-xs cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={item.isCompleted}
                            onChange={() => void handleToggleAccessibility(ev.id, item.id, !item.isCompleted)}
                            className="mt-0.5"
                          />
                          <div>
                            <p className={item.isCompleted ? 'line-through text-[#434655]' : 'font-medium'}>
                              {item.requirement}
                            </p>
                            {item.notes && <p className="text-[11px] text-[#434655] mt-0.5">{item.notes}</p>}
                          </div>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Real QR Code Check-In Drawer */}
                <div className="pt-4 mt-4 border-t border-[#E8E8E8] dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleQrPanel(ev.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px]">qr_code_2</span>
                      <span>
                        {qrOpenEventId === ev.id ? 'QR Check-In Panelini Gizle' : 'QR Bilet & Katılımcı Check-In'}
                      </span>
                    </button>
                    <span className="text-xs font-mono text-slate-500">
                      Kayıtlı Katılımcı: {ev.registeredCount ?? 0} / {ev.capacity}
                    </span>
                  </div>

                  {qrOpenEventId === ev.id && (
                    <div className="mt-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-4">
                      {checkinMessage && (
                        <div className="px-3 py-2 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-xs text-blue-800 dark:text-blue-200">
                          {checkinMessage}
                        </div>
                      )}

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                            1. Yeni Katılımcı & QR Bilet Üret
                          </p>
                          <div className="flex gap-2">
                            <input
                              value={newAttendeeName}
                              onChange={(e) => setNewAttendeeName(e.target.value)}
                              placeholder="Ad Soyad"
                              className="flex-1 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                            />
                            <input
                              value={newAttendeeEmail}
                              onChange={(e) => setNewAttendeeEmail(e.target.value)}
                              placeholder="E-posta (opsiyonel)"
                              className="flex-1 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => void handleRegisterAttendee(ev.id)}
                              className="px-3 h-9 rounded-lg bg-[#2563EB] text-white text-xs font-semibold cursor-pointer"
                            >
                              QR Üret
                            </button>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                            2. QR Kodu ile Kapı Girişi Doğrula
                          </p>
                          <div className="flex gap-2">
                            <input
                              value={scanCode}
                              onChange={(e) => setScanCode(e.target.value)}
                              placeholder="CMP-EV...-XXXXXXXX"
                              className="flex-1 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => void handleCheckinByCode(ev.id)}
                              className="px-3 h-9 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                            >
                              Giriş Onayla
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {(attendeesByEvent[ev.id] || []).map((att) => (
                          <div
                            key={att.id}
                            className="p-3 rounded-xl bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 flex items-center gap-3"
                          >
                            <img
                              src={att.qrDataUrl}
                              alt={`QR ${att.checkinCode}`}
                              className="w-16 h-16 rounded border border-slate-200 shrink-0 bg-white p-0.5"
                            />
                            <div className="min-w-0 flex-1 space-y-1">
                              <p className="text-xs font-bold truncate">{att.fullName}</p>
                              <p className="font-mono text-[10px] text-slate-500 truncate">{att.checkinCode}</p>
                              {att.checkedInAt ? (
                                <span className="inline-block text-[10px] font-semibold text-emerald-600">
                                  ✓ Giriş yapıldı
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void handleCheckinByCode(ev.id, att.checkinCode)}
                                  className="text-[11px] font-semibold text-[#2563EB] hover:underline cursor-pointer"
                                >
                                  Hızlı Check-In →
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {/* SURVEYS MODE */}
      {mode === 'surveys' && (
        <>
          <header className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#E8E8E8] dark:border-slate-800">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#434655]">GERİ BİLDİRİM & MÜSAİTLİK</p>
              <h1 className="font-bold text-2xl sm:text-3xl tracking-tight text-[#1A1C1C] dark:text-white mt-1">Anketler ve Müsaitlik Yoklamaları</h1>
            </div>
            <button
              type="button"
              onClick={() => setShowNewSurvey((v) => !v)}
              className="px-3.5 py-2 rounded bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-medium flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Yeni Anket</span>
            </button>
          </header>

          {showNewSurvey && (
            <form
              onSubmit={handleCreateSurvey}
              className="p-5 rounded border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#111622] space-y-3"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input type="text" required value={sTitle} onChange={(e) => setSTitle(e.target.value)} placeholder="Anket başlığı" className="px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded" />
                <select value={sQType} onChange={(e) => setSQType(e.target.value as any)} className="px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded">
                  <option value="availability">Müsaitlik Yoklaması (Çoklu Seçim)</option>
                  <option value="single_choice">Tek Seçim</option>
                  <option value="multiple_choice">Çoklu Seçim</option>
                  <option value="rating">1–5 Derecelendirme</option>
                  <option value="text">Açık Uçlu Metin</option>
                </select>
              </div>
              <input type="text" value={sDesc} onChange={(e) => setSDesc(e.target.value)} placeholder="Açıklama" className="w-full px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded" />
              <input type="text" required value={sQPrompt} onChange={(e) => setSQPrompt(e.target.value)} placeholder="Ana soru metni" className="w-full px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded" />
              {sQType !== 'text' && sQType !== 'rating' && (
                <input type="text" value={sQOptions} onChange={(e) => setSQOptions(e.target.value)} placeholder="Seçenekler (virgülle ayırın)" className="w-full px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded" />
              )}
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input type="checkbox" checked={sAnon} onChange={(e) => setSAnon(e.target.checked)} />
                  <span>Anonim yanıt topla (katılımcı adları gizlenir)</span>
                </label>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setShowNewSurvey(false)} className="px-3 py-1.5 text-xs">İptal</button>
                  <button type="submit" className="px-4 py-1.5 rounded bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-medium">Yayınla</button>
                </div>
              </div>
            </form>
          )}

          <div className="space-y-5">
            {surveys.map((s) => {
              const ans = surveyAnswers[s.id] || {};
              const result = surveyResults[s.id];
              return (
                <article key={s.id} className="p-5 rounded border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#111622] space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-[11px] text-[#434655]">
                        {s.isAnonymous ? 'ANONİM ANKET' : 'İSİMLİ ANKET'} · {s.responseCount} yanıt · Son: {formatIstanbulDate(s.closesAt)}
                      </p>
                      <h2 className="font-bold text-xl tracking-tight mt-0.5">{s.title}</h2>
                      <p className="text-xs text-[#434655] mt-1">{s.description}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleLoadSurveyResults(s.id)}
                        className="px-2.5 py-1.5 rounded border border-[#E8E8E8] dark:border-slate-700 text-xs flex items-center gap-1"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        <span>Sonuçlar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void downloadAuthenticatedFile(`/surveys/${s.id}/export.csv`, `cmp-anket-${s.id}.csv`)}
                        className="px-2.5 py-1.5 rounded border border-[#E8E8E8] dark:border-slate-700 text-xs flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>CSV</span>
                      </button>
                    </div>
                  </div>

                  {s.hasResponded ? (
                    <div className="p-3 rounded bg-[#F0FDF4] dark:bg-[#122619] text-xs text-[#166534] dark:text-[#86EFAC] flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Bu anketi yanıtladınız. Katılımınız için teşekkür ederiz.</span>
                    </div>
                  ) : (
                    <div className="space-y-4 pt-2 border-t border-[#E8E8E8] dark:border-slate-800">
                      {s.questions.map((q) => (
                        <div key={q.id} className="space-y-1.5">
                          <p className="text-xs font-medium">{q.prompt}</p>
                          {(q.questionType === 'availability' || q.questionType === 'multiple_choice') && (
                            <div className="flex flex-wrap gap-2">
                              {q.options.map((opt) => {
                                const currentList: string[] = Array.isArray(ans[String(q.id)]) ? ans[String(q.id)] : [];
                                const checked = currentList.includes(opt);
                                return (
                                  <label
                                    key={opt}
                                    className={`px-3 py-1.5 rounded border text-xs cursor-pointer flex items-center gap-1.5 ${
                                      checked ? 'border-[#004AC6] bg-[#EFF6FF] dark:bg-[#1B253B]' : 'border-[#E8E8E8] dark:border-slate-700'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => {
                                        const next = checked ? currentList.filter((x) => x !== opt) : [...currentList, opt];
                                        setSurveyAnswers((prev) => ({
                                          ...prev,
                                          [s.id]: { ...ans, [String(q.id)]: next },
                                        }));
                                      }}
                                    />
                                    <span>{opt}</span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                          {(q.questionType === 'single_choice' || q.questionType === 'rating') && (
                            <div className="flex flex-wrap gap-2">
                              {q.options.map((opt) => (
                                <label
                                  key={opt}
                                  className={`px-3 py-1.5 rounded border text-xs cursor-pointer flex items-center gap-1.5 ${
                                    ans[String(q.id)] === opt ? 'border-[#004AC6] bg-[#EFF6FF] dark:bg-[#1B253B]' : 'border-[#E8E8E8] dark:border-slate-700'
                                  }`}
                                >
                                  <input
                                    type="radio"
                                    name={`survey-${s.id}-q-${q.id}`}
                                    checked={ans[String(q.id)] === opt}
                                    onChange={() =>
                                      setSurveyAnswers((prev) => ({
                                        ...prev,
                                        [s.id]: { ...ans, [String(q.id)]: opt },
                                      }))
                                    }
                                  />
                                  <span>{opt}</span>
                                </label>
                              ))}
                            </div>
                          )}
                          {q.questionType === 'text' && (
                            <input
                              type="text"
                              value={ans[String(q.id)] || ''}
                              onChange={(e) =>
                                setSurveyAnswers((prev) => ({
                                  ...prev,
                                  [s.id]: { ...ans, [String(q.id)]: e.target.value },
                                }))
                              }
                              placeholder="Yanıtınız..."
                              className="w-full px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded"
                            />
                          )}
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => void handleSubmitSurvey(s.id)}
                        className="px-4 py-2 rounded bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-medium"
                      >
                        Yanıtı Gönder
                      </button>
                    </div>
                  )}

                  {result && (
                    <div className="pt-3 border-t border-[#E8E8E8] dark:border-slate-800 space-y-2.5 text-xs">
                      <p className="font-mono text-[11px] uppercase text-[#434655]">
                        Anket Analizi ({result.totalResponses} toplam yanıt)
                      </p>
                      {result.analytics.map((a: any) => (
                        <div key={a.questionId} className="p-3 rounded bg-[#F3F3F3] dark:bg-[#161B26]">
                          <p className="font-medium mb-1.5">{a.prompt}</p>
                          {Object.keys(a.counts).length > 0 ? (
                            <div className="space-y-1">
                              {Object.entries(a.counts).map(([label, count]) => (
                                <div key={label} className="flex items-center justify-between gap-2">
                                  <span>{label}</span>
                                  <span className="font-mono font-semibold">{String(count)} oy</span>
                                </div>
                              ))}
                            </div>
                          ) : a.textAnswers.length > 0 ? (
                            <ul className="list-disc pl-4 space-y-1 text-[#434655] dark:text-[#94A3B8]">
                              {a.textAnswers.map((t: string, idx: number) => (
                                <li key={idx}>{t}</li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-[#434655]">Henüz yanıt yok.</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}

      <span className="hidden" aria-hidden="true">
        <ClipboardList />
        <Clock />
      </span>
    </div>
  );
}
