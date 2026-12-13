import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Calendar, Check, CheckCircle2, Lock, MapPin, Megaphone, Plus, QrCode, Send, Sparkles, Trash2, X } from 'lucide-react';
import { apiRequest, formatIstanbulDate } from '../lib/api.ts';
import type { ProjectUpdateRecord, UnitRecord } from '../domain/types.ts';
import { getIstanbulTodayIso } from '../domain/tasks.ts';
import { DriveAttachmentsBlock } from './DriveAttachmentsBlock.tsx';

export type WorksSubTab = 'all' | 'projects' | 'events' | 'funding' | 'open_calls' | 'productions';
type ProjectDetailTab = 'overview' | 'tasks' | 'events_comms' | 'requests_files';

interface WorksTabPanelProps {
  units: UnitRecord[];
  initialSubTab?: WorksSubTab;
  onTasksChanged?: () => void;
  onNavigatePath?: (path: string, extra?: { taskId?: number; unitId?: number }) => void;
}

const UPDATE_TYPE_STYLES: Record<
  ProjectUpdateRecord['entryType'],
  { label: string; badge: string; dot: string }
> = {
  progress: {
    label: 'Gelişme',
    badge: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60',
    dot: 'bg-blue-500',
  },
  decision: {
    label: 'Karar',
    badge: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800/60',
    dot: 'bg-violet-500',
  },
  addition: {
    label: 'Ekleme',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
    dot: 'bg-emerald-500',
  },
  risk: {
    label: 'Risk',
    badge: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
    dot: 'bg-rose-500',
  },
};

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
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [projectDetailTab, setProjectDetailTab] = useState<ProjectDetailTab>('overview');

  // Project Milestone & Updates Quick Forms
  const [newMilestoneTitle, setNewMilestoneTitle] = useState('');
  const [newMilestoneDue, setNewMilestoneDue] = useState('');
  const [milestoneBusy, setMilestoneBusy] = useState(false);

  const [newUpdateType, setNewUpdateType] = useState<ProjectUpdateRecord['entryType']>('progress');
  const [newUpdateDate, setNewUpdateDate] = useState<string>(getIstanbulTodayIso());
  const [newUpdateContent, setNewUpdateContent] = useState('');
  const [updateBusy, setUpdateBusy] = useState(false);

  // Project Linked Tasks Quick Form (Stage 2B real project_id relation)
  const [newProjectTaskTitle, setNewProjectTaskTitle] = useState('');
  const [newProjectTaskDue, setNewProjectTaskDue] = useState('');
  const [projectTaskBusy, setProjectTaskBusy] = useState(false);

  // Stage 2D Project Cross-Unit Request Inline Form
  const [projReqTargetUnitId, setProjReqTargetUnitId] = useState('');
  const [projReqType, setProjReqType] = useState<'general' | 'comms_content' | 'hr_volunteer' | 'event_info' | 'logistics'>('general');
  const [projReqTitle, setProjReqTitle] = useState('');
  const [projReqDueDate, setProjReqDueDate] = useState('');
  const [projReqBusy, setProjReqBusy] = useState(false);

  // Event extras: Venue booking + Attendees + Template tasks + Stage 2D Meta & Comms Request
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

  const [editEventDate, setEditEventDate] = useState('');
  const [editEventProjectId, setEditEventProjectId] = useState('');
  const [editEventPostNotes, setEditEventPostNotes] = useState('');
  const [eventSaveBusy, setEventSaveBusy] = useState(false);
  const [commsReqBusy, setCommsReqBusy] = useState(false);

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
  const [evProjectId, setEvProjectId] = useState('');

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

  const selectedItem =
    selectedKind === 'project' && selectedId
      ? works.projects.find((p) => p.id === selectedId) ?? null
      : selectedKind === 'event' && selectedId
        ? works.events.find((e) => e.id === selectedId) ?? null
        : null;

  async function openEventDetail(ev: any) {
    setSelectedKind('event');
    setSelectedId(ev.id);
    setError(null);
    const defaultDate = String(ev.eventDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
    setEditEventDate(defaultDate);
    setEditEventProjectId(ev.projectId ? String(ev.projectId) : '');
    setEditEventPostNotes(ev.postEventNotes || '');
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

  // ---- Project Milestones ----
  async function handleAddMilestone(e: FormEvent) {
    e.preventDefault();
    if (!selectedItem || selectedKind !== 'project' || !newMilestoneTitle.trim() || milestoneBusy) return;
    setMilestoneBusy(true);
    setError(null);
    try {
      await apiRequest(`/projects/${selectedItem.id}/milestones`, {
        method: 'POST',
        body: {
          title: newMilestoneTitle.trim(),
          dueDate: newMilestoneDue || null,
          progress: 0,
          status: 'planned',
        },
      });
      setNewMilestoneTitle('');
      setNewMilestoneDue('');
      await loadWorks();
    } catch (err: any) {
      setError(err?.message || 'Kilometre taşı eklenemedi.');
    } finally {
      setMilestoneBusy(false);
    }
  }

  async function handleUpdateMilestone(milestoneId: number, patch: { status?: string; progress?: number }) {
    if (!selectedItem || selectedKind !== 'project') return;
    setError(null);
    try {
      await apiRequest(`/projects/${selectedItem.id}/milestones/${milestoneId}`, {
        method: 'PATCH',
        body: patch,
      });
      await loadWorks();
    } catch (err: any) {
      setError(err?.message || 'Kilometre taşı güncellenemedi.');
    }
  }

  async function handleDeleteMilestone(milestoneId: number) {
    if (!selectedItem || selectedKind !== 'project') return;
    setError(null);
    try {
      await apiRequest(`/projects/${selectedItem.id}/milestones/${milestoneId}`, {
        method: 'DELETE',
      });
      await loadWorks();
    } catch (err: any) {
      setError(err?.message || 'Kilometre taşı silinemedi.');
    }
  }

  // ---- Project Updates & Decisions ----
  async function handleAddProjectUpdate(e: FormEvent) {
    e.preventDefault();
    if (!selectedItem || selectedKind !== 'project' || !newUpdateContent.trim() || updateBusy) return;
    setUpdateBusy(true);
    setError(null);
    try {
      await apiRequest(`/projects/${selectedItem.id}/updates`, {
        method: 'POST',
        body: {
          entryType: newUpdateType,
          entryDate: newUpdateDate || getIstanbulTodayIso(),
          content: newUpdateContent.trim(),
        },
      });
      setNewUpdateContent('');
      await loadWorks();
    } catch (err: any) {
      setError(err?.message || 'Proje kaydı eklenemedi.');
    } finally {
      setUpdateBusy(false);
    }
  }

  async function handleDeleteProjectUpdate(updateId: number) {
    if (!selectedItem || selectedKind !== 'project') return;
    setError(null);
    try {
      await apiRequest(`/projects/${selectedItem.id}/updates/${updateId}`, {
        method: 'DELETE',
      });
      await loadWorks();
    } catch (err: any) {
      setError(err?.message || 'Kayıt silinemedi.');
    }
  }

  async function handleAddProjectTask(e: FormEvent) {
    e.preventDefault();
    if (!selectedItem || selectedKind !== 'project' || !newProjectTaskTitle.trim() || projectTaskBusy) return;
    setProjectTaskBusy(true);
    setError(null);
    try {
      await apiRequest('/tasks', {
        method: 'POST',
        body: {
          title: newProjectTaskTitle.trim(),
          projectId: selectedItem.id,
          unitId: selectedItem.unitId ?? null,
          dueDate: newProjectTaskDue || null,
          status: 'planned',
          priority: 'normal',
        },
      });
      setNewProjectTaskTitle('');
      setNewProjectTaskDue('');
      await loadWorks();
      onTasksChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Proje görevi oluşturulamadı.');
    } finally {
      setProjectTaskBusy(false);
    }
  }

  async function handleToggleProjectTaskStatus(taskId: number, currentStatus: string) {
    setError(null);
    try {
      const nextStatus = currentStatus === 'completed' ? 'in_progress' : 'completed';
      await apiRequest(`/tasks/${taskId}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      await loadWorks();
      onTasksChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Görev durumu güncellenemedi.');
    }
  }

  async function handleCreateProjectRequest(e: FormEvent) {
    e.preventDefault();
    if (!selectedItem || selectedKind !== 'project' || !projReqTargetUnitId || !projReqTitle.trim() || projReqBusy) return;
    setProjReqBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ code: string }>('/cross-unit-requests', {
        method: 'POST',
        body: {
          targetUnitId: Number(projReqTargetUnitId),
          requestType: projReqType,
          projectId: selectedItem.id,
          title: projReqTitle.trim(),
          dueDate: projReqDueDate || null,
        },
      });
      setProjReqTitle('');
      setProjReqDueDate('');
      setNotice(`Birimler arası talep (${res.code}) hedef birim koordinatörüne iletildi.`);
      await loadWorks();
    } catch (err: any) {
      setError(err?.message || 'Birim talebi oluşturulamadı.');
    } finally {
      setProjReqBusy(false);
    }
  }

  async function handleSaveEventMeta(e: FormEvent) {
    e.preventDefault();
    if (!selectedItem || selectedKind !== 'event' || eventSaveBusy) return;
    setEventSaveBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ shiftedTaskCount?: number; skippedLockedTaskCount?: number }>(
        `/events/${selectedItem.id}`,
        {
          method: 'PATCH',
          body: {
            eventDate: editEventDate || undefined,
            projectId: editEventProjectId ? Number(editEventProjectId) : null,
            postEventNotes: editEventPostNotes,
          },
        },
      );
      const shifted = Number(res.shiftedTaskCount ?? 0);
      const locked = Number(res.skippedLockedTaskCount ?? 0);
      let msg = 'Etkinlik bilgileri güncellendi.';
      if (shifted > 0 || locked > 0) {
        msg = `Etkinlik tarihi güncellendi · ${shifted} hazırlık görevi kaydırıldı${locked > 0 ? `, ${locked} özel tarihli görev korundu` : ''}.`;
      }
      setNotice(msg);
      await loadWorks();
      onTasksChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Etkinlik güncellenemedi.');
    } finally {
      setEventSaveBusy(false);
    }
  }

  async function handleRequestEventComms(ev: any) {
    if (commsReqBusy) return;
    setCommsReqBusy(true);
    setError(null);
    setNotice(null);
    try {
      const dateStr = String(ev.eventDate || '').slice(0, 10);
      const res = await apiRequest<{ code: string }>('/cross-unit-requests', {
        method: 'POST',
        body: {
          targetUnitSlug: 'kurumsal-iletisim',
          requestType: 'comms_content',
          eventId: ev.id,
          projectId: ev.projectId ?? null,
          title: `${ev.title} — Duyuru ve Yayın İçeriği`,
          description: `Etkinlik tarihi: ${dateStr || 'Belirleniyor'}${ev.venue ? ` · Mekân: ${ev.venue}` : ''}. Etkinlik için kurumsal duyuru ve paylaşım içeriği talep edilmektedir.`,
          dueDate: dateStr || null,
        },
      });
      setNotice(`Kurumsal İletişim talebi oluşturuldu (${res.code}) ve birim koordinatörüne bildirildi.`);
      await loadWorks();
    } catch (err: any) {
      setError(err?.message || 'Kurumsal İletişim talebi gönderilemedi.');
    } finally {
      setCommsReqBusy(false);
    }
  }

  // ---- Event Actions ----
  async function handleGenerateTemplateTasks(eventId: number) {
    setTemplateBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ createdTasks: { id: number; code: string; title: string }[] }>(
        `/events/${eventId}/generate-template-tasks`,
        { method: 'POST' },
      );
      setNotice(`${res.createdTasks?.length ?? 3} hazırlık görevi oluşturuldu.`);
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
      setNotice('Salon rezervasyonu işlendi.');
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
      const created = await apiRequest<{ id?: number; project?: { id: number } }>('/projects', {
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
      await loadWorks();
      const newId = created?.id ?? created?.project?.id;
      if (newId) {
        setSelectedKind('project');
        setSelectedId(newId);
      }
      setNotice('Proje oluşturuldu.');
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
          projectId: evProjectId ? Number(evProjectId) : null,
        },
      });
      setEvTitle('');
      setEvDate('');
      setEvVenue('');
      setEvProjectId('');
      setShowNewEvent(false);
      setNotice('Etkinlik oluşturuldu.');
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
    { id: 'funding', label: 'Fon & Hibe', count: works.funding.length },
    { id: 'open_calls', label: 'Açık Çağrılar', count: works.openCalls.length },
    { id: 'productions', label: 'Prodüksiyon', count: works.productions.length },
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
    <div className="space-y-4 cmp-enter">
      {/* Sub-filter & Quick Create Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex flex-wrap gap-1.5">
          {subTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                subTab === t.id
                  ? 'bg-[#004AC6] text-white'
                  : 'bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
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
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-xs font-semibold text-slate-800 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer cmp-interactive"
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
            className="px-3 py-1.5 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer cmp-interactive"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Yeni Etkinlik</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2"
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
          className="px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2"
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
          className="p-3.5 rounded-2xl bg-white dark:bg-[#111827] border border-[#004AC6]/30 grid grid-cols-1 md:grid-cols-4 gap-2.5 text-xs cmp-modal-enter"
        >
          <input
            type="text"
            required
            value={projTitle}
            onChange={(e) => setProjTitle(e.target.value)}
            placeholder="Proje adı *"
            className="md:col-span-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
          />
          <select
            value={projUnitId}
            onChange={(e) => setProjUnitId(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white"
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
              placeholder="Fon / Kurum"
              className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold cursor-pointer"
            >
              Kaydet
            </button>
          </div>
        </form>
      )}

      {showNewEvent && (
        <form
          onSubmit={handleCreateEvent}
          className="p-3.5 rounded-2xl bg-white dark:bg-[#111827] border border-[#004AC6]/30 grid grid-cols-1 md:grid-cols-5 gap-2.5 text-xs cmp-modal-enter"
        >
          <input
            type="text"
            required
            value={evTitle}
            onChange={(e) => setEvTitle(e.target.value)}
            placeholder="Etkinlik adı *"
            className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
          />
          <input
            type="date"
            required
            value={evDate}
            onChange={(e) => setEvDate(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white"
          />
          <input
            type="text"
            value={evVenue}
            onChange={(e) => setEvVenue(e.target.value)}
            placeholder="Mekân / Salon"
            className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
          />
          <select
            aria-label="Bağlı Proje"
            value={evProjectId}
            onChange={(e) => setEvProjectId(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white"
          >
            <option value="">Bağlı Proje (opsiyonel)</option>
            {works.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <select
              value={evUnitId}
              onChange={(e) => setEvUnitId(e.target.value)}
              className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white"
            >
              <option value="">Birim</option>
              {activeUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold cursor-pointer"
            >
              Oluştur
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="h-44 rounded-2xl bg-slate-100 dark:bg-slate-800/50 animate-pulse" />
      ) : (
        <div className={selectedItem ? 'grid grid-cols-1 xl:grid-cols-12 gap-4 items-start' : 'space-y-4'}>
          <div className={selectedItem ? 'xl:col-span-6 space-y-4' : 'space-y-4'}>
            {!hasVisibleWorks && (
              <div className="rounded-2xl bg-white dark:bg-[#111827] border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Kayıtlı çalışma bulunmuyor</p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewProject(true);
                      setShowNewEvent(false);
                    }}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-white hover:bg-slate-100 cursor-pointer"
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
              <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Projeler ({works.projects.length})</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 cmp-stagger">
                  {works.projects.map((p) => {
                    const msList = p.milestones ?? [];
                    const msDone = msList.filter((m: any) => m.status === 'completed' || m.progress === 100).length;
                    const updatesCount = (p.updates ?? []).length;
                    const active = selectedKind === 'project' && selectedId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setSelectedKind('project');
                          setSelectedId(p.id);
                          setProjectDetailTab('overview');
                        }}
                        className={`text-left p-3.5 rounded-xl border cmp-card-lift space-y-2 cursor-pointer ${
                          active
                            ? 'border-[#004AC6] bg-blue-50/40 dark:bg-blue-950/20 ring-1 ring-[#004AC6]/30'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          <span>{p.code || 'PRJ'}</span>
                          <span
                            className={`font-semibold ${
                              (p.progressPct ?? 0) >= 100
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : (p.progressPct ?? 0) > 0
                                  ? 'text-[#004AC6] dark:text-blue-400'
                                  : 'text-slate-500'
                            }`}
                          >
                            %{p.progressPct ?? 0}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">{p.title}</p>
                        <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              (p.progressPct ?? 0) >= 100 ? 'bg-emerald-500' : 'bg-[#004AC6]'
                            }`}
                            style={{ width: `${p.progressPct ?? 0}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="truncate">
                            {p.unitName ? p.unitName.replace(' Koordinatörlüğü', '') : 'Kurum Geneli'}
                          </span>
                          <span className="font-mono shrink-0">
                            {msDone}/{msList.length} aşama · {updatesCount} kayıt
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Events */}
            {showEvents && works.events.length > 0 && (
              <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Etkinlikler ({works.events.length})</h2>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {works.events.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => void openEventDetail(ev)}
                      className="w-full text-left py-2.5 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:opacity-85 cursor-pointer"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{ev.title}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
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
                      <div className="flex items-center gap-2.5 shrink-0 text-xs font-mono">
                        <span className="text-slate-500 dark:text-slate-400">
                          {ev.registeredCount ?? 0}/{ev.capacity ?? 150}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-[#004AC6] dark:text-blue-300 font-semibold">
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
              <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Fon & Hibe ({works.funding.length})
                </h2>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {works.funding.map((f) => (
                    <div key={f.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">{f.title}</p>
                        <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                          {f.funderName} · {f.programCategory} · {f.applicationStatus}
                        </p>
                      </div>
                      <span className="font-mono text-[#004AC6] dark:text-blue-400 shrink-0">
                        {f.deadlineDate ? formatIstanbulDate(f.deadlineDate) : 'Açık'}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Open Calls */}
            {showOpenCalls && works.openCalls.length > 0 && (
              <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Açık Çağrılar ({works.openCalls.length})
                </h2>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {works.openCalls.map((o) => (
                    <div key={o.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">{o.title}</p>
                        <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                          {o.category} · {o.submissionCount ?? 0} başvuru · {o.status}
                        </p>
                      </div>
                      <span className="font-mono text-slate-500 shrink-0">
                        {o.deadline ? formatIstanbulDate(o.deadline) : 'Sürekli'}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Productions */}
            {showProductions && works.productions.length > 0 && (
              <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Prodüksiyonlar ({works.productions.length})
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
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-slate-500">{pr.seasonTag || 'Sezon'}</span>
                        <span className="font-mono font-semibold text-[#004AC6]">%{pr.progressPct ?? 0}</span>
                      </div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">{pr.title}</p>
                      <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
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
            <aside className="xl:col-span-6 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 space-y-5 shadow-xs cmp-enter">
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="min-w-0">
                  <p className="font-mono text-[11px] uppercase text-[#004AC6] dark:text-blue-400">
                    {selectedKind === 'event' ? 'ETKİNLİK' : `${selectedItem.code || 'PROJE'} · ${selectedItem.unitName ? selectedItem.unitName.replace(' Koordinatörlüğü', '') : 'Kurum Geneli'}`}
                  </p>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">{selectedItem.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(null);
                    setSelectedKind(null);
                  }}
                  aria-label="Detayı kapat"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {selectedKind === 'project' && (
                <div className="space-y-4">
                  {/* Live Auto-Calculated Progress Bar + Involved Units */}
                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between font-mono">
                      <span className="text-slate-500 dark:text-slate-400">İlerleme</span>
                      <span className="font-bold text-[#004AC6] dark:text-blue-400">%{selectedItem.progressPct ?? 0}</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          (selectedItem.progressPct ?? 0) >= 100 ? 'bg-emerald-500' : 'bg-[#004AC6]'
                        }`}
                        style={{ width: `${selectedItem.progressPct ?? 0}%` }}
                      />
                    </div>
                    {selectedItem.summary && (
                      <p className="text-xs text-slate-600 dark:text-slate-300">{selectedItem.summary}</p>
                    )}
                    {(selectedItem.involvedUnits ?? []).length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[10px] font-mono uppercase text-slate-400">İlgili Birimler:</span>
                        {(selectedItem.involvedUnits as string[]).map((uName) => (
                          <span
                            key={uName}
                            className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-300"
                          >
                            {uName.replace(' Koordinatörlüğü', '')}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Clean Segmented Tabs for Project Hub (Avoids long vertical scroll) */}
                  <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
                    {[
                      { id: 'overview' as const, label: `Genel (${(selectedItem.milestones ?? []).length})` },
                      { id: 'tasks' as const, label: `Görevler (${(selectedItem.tasks ?? []).length})` },
                      {
                        id: 'events_comms' as const,
                        label: `Etkinlik & İletişim (${(selectedItem.events ?? []).length + (selectedItem.commsItems ?? []).length})`,
                      },
                      {
                        id: 'requests_files' as const,
                        label: `Talepler & Belgeler (${(selectedItem.crossUnitRequests ?? []).length})`,
                      },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setProjectDetailTab(tab.id)}
                        className={`flex-1 min-w-[110px] px-2.5 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                          projectDetailTab === tab.id
                            ? 'bg-white dark:bg-[#111827] text-[#004AC6] dark:text-blue-400 shadow-2xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {/* PROJECT TAB 1: OVERVIEW (Milestones + Updates) */}
                  {projectDetailTab === 'overview' && (
                    <div className="space-y-5">
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-bold text-slate-900 dark:text-white">
                            Kilometre Taşları ({(selectedItem.milestones ?? []).length})
                          </p>
                          <span className="text-[11px] font-mono text-slate-400">
                            {(selectedItem.milestones ?? []).filter((m: any) => m.status === 'completed' || m.progress === 100).length}/
                            {(selectedItem.milestones ?? []).length} tamamlandı
                          </span>
                        </div>

                        <form onSubmit={handleAddMilestone} className="flex flex-col sm:flex-row gap-1.5 text-xs">
                          <input
                            type="text"
                            aria-label="Yeni kilometre taşı"
                            value={newMilestoneTitle}
                            onChange={(e) => setNewMilestoneTitle(e.target.value)}
                            placeholder="Yeni aşama / kilometre taşı ekle..."
                            className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-[#004AC6]"
                          />
                          <input
                            type="date"
                            aria-label="Kilometre taşı tarihi"
                            value={newMilestoneDue}
                            onChange={(e) => setNewMilestoneDue(e.target.value)}
                            className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-700 dark:text-slate-200 sm:w-36"
                          />
                          <button
                            type="submit"
                            disabled={milestoneBusy || !newMilestoneTitle.trim()}
                            className="px-3.5 py-2 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold cursor-pointer disabled:opacity-50 shrink-0 cmp-interactive"
                          >
                            Ekle
                          </button>
                        </form>

                        {(selectedItem.milestones ?? []).length === 0 ? (
                          <p className="text-xs text-slate-400 py-1">Henüz kilometre taşı eklenmemiş.</p>
                        ) : (
                          <div className="space-y-1.5">
                            {(selectedItem.milestones ?? []).map((m: any) => {
                              const isDone = m.status === 'completed' || Number(m.progress) >= 100;
                              const pct = isDone ? 100 : Number(m.progress ?? 0);
                              return (
                                <div
                                  key={m.id}
                                  className="group p-2.5 rounded-xl bg-slate-50/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <button
                                      type="button"
                                      role="checkbox"
                                      aria-checked={isDone}
                                      aria-label={`${m.title} tamamlandı`}
                                      onClick={() =>
                                        void handleUpdateMilestone(m.id, {
                                          status: isDone ? 'in_progress' : 'completed',
                                          progress: isDone ? 50 : 100,
                                        })
                                      }
                                      className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                                        isDone
                                          ? 'bg-emerald-600 border-emerald-600 text-white cmp-check-pop'
                                          : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:border-[#004AC6]'
                                      }`}
                                    >
                                      {isDone && <Check className="w-3 h-3 stroke-[3]" />}
                                    </button>
                                    <div className="min-w-0">
                                      <p
                                        className={`font-medium truncate ${
                                          isDone ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'
                                        }`}
                                      >
                                        {m.title}
                                      </p>
                                      {m.dueDate && (
                                        <p className="text-[10px] font-mono text-slate-400">
                                          {formatIstanbulDate(m.dueDate)}
                                        </p>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    {[0, 50, 100].map((val) => (
                                      <button
                                        key={val}
                                        type="button"
                                        onClick={() =>
                                          void handleUpdateMilestone(m.id, {
                                            progress: val,
                                            status: val === 100 ? 'completed' : val === 50 ? 'in_progress' : 'planned',
                                          })
                                        }
                                        className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] font-semibold transition-colors cursor-pointer ${
                                          pct === val
                                            ? val === 100
                                              ? 'bg-emerald-600 text-white'
                                              : val === 50
                                                ? 'bg-amber-500 text-white'
                                                : 'bg-indigo-600 text-white'
                                            : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-white'
                                        }`}
                                      >
                                        %{val}
                                      </button>
                                    ))}
                                    <button
                                      type="button"
                                      aria-label={`${m.title} sil`}
                                      onClick={() => void handleDeleteMilestone(m.id)}
                                      className="p-1 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                        <p className="text-xs font-bold text-slate-900 dark:text-white">
                          Proje Günlüğü & Kararlar ({(selectedItem.updates ?? []).length})
                        </p>

                        <form onSubmit={handleAddProjectUpdate} className="space-y-2 text-xs">
                          <div className="flex flex-wrap gap-1.5">
                            <select
                              aria-label="Kayıt türü"
                              value={newUpdateType}
                              onChange={(e) => setNewUpdateType(e.target.value as ProjectUpdateRecord['entryType'])}
                              className="px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-medium"
                            >
                              <option value="progress">Gelişme</option>
                              <option value="decision">Karar</option>
                              <option value="addition">Ekleme</option>
                              <option value="risk">Risk</option>
                            </select>
                            <input
                              type="date"
                              aria-label="Kayıt tarihi"
                              value={newUpdateDate}
                              onChange={(e) => setNewUpdateDate(e.target.value)}
                              className="px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-700 dark:text-slate-200"
                            />
                          </div>
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              aria-label="Proje güncelleme metni"
                              value={newUpdateContent}
                              onChange={(e) => setNewUpdateContent(e.target.value)}
                              placeholder="Ne karar alındı, ne eklendi veya ne yapıldı?"
                              className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-[#004AC6]"
                            />
                            <button
                              type="submit"
                              disabled={updateBusy || !newUpdateContent.trim()}
                              className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold cursor-pointer disabled:opacity-50 shrink-0 cmp-interactive"
                            >
                              Ekle
                            </button>
                          </div>
                        </form>

                        {(selectedItem.updates ?? []).length === 0 ? (
                          <p className="text-xs text-slate-400 py-1">Henüz tarihli güncelleme veya karar kaydı yok.</p>
                        ) : (
                          <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                            {(selectedItem.updates as ProjectUpdateRecord[]).map((u) => {
                              const st = UPDATE_TYPE_STYLES[u.entryType] ?? UPDATE_TYPE_STYLES.progress;
                              return (
                                <div
                                  key={u.id}
                                  className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 space-y-1 text-xs"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <span className={`px-1.5 py-0.5 rounded-md border text-[10px] font-semibold ${st.badge}`}>
                                        {st.label}
                                      </span>
                                      <span className="font-mono text-[11px] text-slate-500">
                                        {formatIstanbulDate(u.entryDate)}
                                      </span>
                                      {u.authorName && (
                                        <span className="text-[11px] text-slate-400">· {u.authorName}</span>
                                      )}
                                    </div>
                                    <button
                                      type="button"
                                      aria-label="Kaydı sil"
                                      onClick={() => void handleDeleteProjectUpdate(u.id)}
                                      className="p-0.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                  <p className="text-slate-800 dark:text-slate-200 leading-relaxed">{u.content}</p>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* PROJECT TAB 2: TASKS & LINKED MEETINGS */}
                  {projectDetailTab === 'tasks' && (
                    <div className="space-y-4">
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-slate-900 dark:text-white">
                            Bağlı Görevler ({(selectedItem.tasks ?? []).length})
                          </p>
                          <span className="text-[11px] font-mono tabular-nums text-slate-400">
                            {selectedItem.openTaskCount ?? 0} açık
                          </span>
                        </div>

                        <form onSubmit={handleAddProjectTask} className="flex flex-col sm:flex-row gap-1.5 text-xs">
                          <input
                            type="text"
                            aria-label="Projeye yeni görev ekle"
                            value={newProjectTaskTitle}
                            onChange={(e) => setNewProjectTaskTitle(e.target.value)}
                            placeholder="Bu projeye bağlı yeni görev ekle..."
                            className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-[#004AC6]"
                          />
                          <input
                            type="date"
                            aria-label="Görev teslim tarihi"
                            value={newProjectTaskDue}
                            onChange={(e) => setNewProjectTaskDue(e.target.value)}
                            className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-700 dark:text-slate-200 sm:w-36"
                          />
                          <button
                            type="submit"
                            disabled={projectTaskBusy || !newProjectTaskTitle.trim()}
                            className="px-3.5 py-2 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold cursor-pointer disabled:opacity-50 shrink-0 cmp-interactive"
                          >
                            Görev Ekle
                          </button>
                        </form>

                        {(selectedItem.tasks ?? []).length === 0 ? (
                          <p className="text-xs text-slate-400 py-1">
                            Bu projeye bağlı görev bulunmuyor. Eklediğiniz görevler İşler ekranında da aynı kayıt olarak görünür.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {(selectedItem.tasks ?? []).map((t: any) => {
                              const isDone = t.status === 'completed';
                              return (
                                <div
                                  key={t.id}
                                  className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <button
                                      type="button"
                                      role="checkbox"
                                      aria-checked={isDone}
                                      aria-label={`${t.title} tamamlandı`}
                                      onClick={() => void handleToggleProjectTaskStatus(t.id, t.status)}
                                      className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                                        isDone
                                          ? 'bg-emerald-600 border-emerald-600 text-white'
                                          : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:border-[#004AC6]'
                                      }`}
                                    >
                                      {isDone && <Check className="w-3 h-3 stroke-[3]" />}
                                    </button>
                                    <div className="min-w-0">
                                      <button
                                        type="button"
                                        onClick={() => onNavigatePath?.('/tasks', { taskId: t.id })}
                                        className={`text-left font-medium truncate block hover:underline cursor-pointer ${
                                          isDone ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'
                                        }`}
                                      >
                                        <span className="font-mono text-[11px] text-slate-400 mr-1.5">{t.code}</span>
                                        {t.title}
                                      </button>
                                      <p className="text-[11px] text-slate-400">
                                        {t.assigneeName || 'Atanmadı'}
                                        {t.unitName ? ` · ${t.unitName.replace(' Koordinatörlüğü', '')}` : ''}
                                        {t.dueDate ? ` · ${formatIstanbulDate(t.dueDate)}` : ''}
                                      </p>
                                    </div>
                                  </div>
                                  <span
                                    className={`text-[11px] font-medium shrink-0 ${
                                      isDone ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#004AC6] dark:text-blue-400'
                                    }`}
                                  >
                                    {isDone ? 'Tamamlandı' : t.status === 'in_progress' ? 'Devam Ediyor' : 'Planlandı'}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {(selectedItem.meetings ?? []).length > 0 && (
                        <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                          <p className="text-xs font-bold text-slate-900 dark:text-white">
                            İlgili Toplantılar ({selectedItem.meetings.length})
                          </p>
                          <div className="space-y-1.5">
                            {selectedItem.meetings.map((m: any) => (
                              <div
                                key={m.id}
                                className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                              >
                                <span className="font-medium text-slate-900 dark:text-white truncate">{m.title}</span>
                                <span className="font-mono text-[11px] text-slate-500 shrink-0">
                                  {formatIstanbulDate(m.scheduledAt, true)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* PROJECT TAB 3: LINKED EVENTS & COMMS CONTENT */}
                  {projectDetailTab === 'events_comms' && (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-bold text-slate-900 dark:text-white">
                            Bağlı Etkinlikler ({(selectedItem.events ?? []).length})
                          </p>
                        </div>
                        {(selectedItem.events ?? []).length === 0 ? (
                          <p className="text-xs text-slate-400">
                            Bu projeye bağlı etkinlik yok. Yeni etkinlik oluştururken bu projeyi seçebilirsiniz.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {(selectedItem.events ?? []).map((ev: any) => (
                              <button
                                key={ev.id}
                                type="button"
                                onClick={() => {
                                  const fullEv = works.events.find((e) => e.id === ev.id) ?? ev;
                                  void openEventDetail(fullEv);
                                }}
                                className="w-full text-left p-2.5 rounded-xl bg-slate-50/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 hover:border-[#004AC6] flex items-center justify-between gap-2 text-xs cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-900 dark:text-white truncate">{ev.title}</p>
                                  <p className="text-[11px] text-slate-500">
                                    {ev.venue || 'Mekân belirleniyor'}
                                    {ev.unitName ? ` · ${ev.unitName.replace(' Koordinatörlüğü', '')}` : ''}
                                  </p>
                                </div>
                                <span className="font-mono text-[11px] text-[#004AC6] dark:text-blue-400 shrink-0">
                                  {formatIstanbulDate(ev.eventDate)}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                        <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Megaphone className="w-3.5 h-3.5 text-[#004AC6]" />
                          <span>İletişim & Yayın İçerikleri ({(selectedItem.commsItems ?? []).length})</span>
                        </p>
                        {(selectedItem.commsItems ?? []).length === 0 ? (
                          <p className="text-xs text-slate-400">
                            Bu projeye bağlı görünür iletişim içeriği bulunmuyor.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {(selectedItem.commsItems ?? []).map((c: any) => (
                              <div
                                key={c.id}
                                className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <p className="font-medium text-slate-900 dark:text-white truncate">{c.title}</p>
                                  <p className="text-[11px] text-slate-500 font-mono">
                                    {String(c.channel || '').toUpperCase()}
                                    {c.ownerName ? ` · ${c.ownerName}` : ''}
                                    {c.scheduledFor ? ` · ${formatIstanbulDate(c.scheduledFor)}` : ''}
                                  </p>
                                </div>
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-semibold shrink-0 ${
                                    c.approvalStatus === 'approved'
                                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                      : 'bg-blue-50 text-[#004AC6] dark:bg-blue-950/40 dark:text-blue-300'
                                  }`}
                                >
                                  {c.approvalStatus === 'approved' ? 'Onaylandı' : c.stage}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* PROJECT TAB 4: CROSS-UNIT REQUESTS & DRIVE FILES */}
                  {projectDetailTab === 'requests_files' && (
                    <div className="space-y-4">
                      <div className="space-y-2.5">
                        <p className="text-xs font-bold text-slate-900 dark:text-white">
                          Birimler Arası Talepler ({(selectedItem.crossUnitRequests ?? []).length})
                        </p>

                        <form
                          onSubmit={handleCreateProjectRequest}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <select
                              required
                              aria-label="Hedef birim"
                              value={projReqTargetUnitId}
                              onChange={(e) => setProjReqTargetUnitId(e.target.value)}
                              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                            >
                              <option value="">Hedef birim seçin *</option>
                              {activeUnits.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.name}
                                </option>
                              ))}
                            </select>
                            <select
                              aria-label="Talep türü"
                              value={projReqType}
                              onChange={(e) => setProjReqType(e.target.value as any)}
                              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                            >
                              <option value="comms_content">İletişim / İçerik Talebi</option>
                              <option value="hr_volunteer">Gönüllü / İK Desteği</option>
                              <option value="event_info">Etkinlik Bilgisi</option>
                              <option value="logistics">Lojistik / Teknik</option>
                              <option value="general">Genel Birim Talebi</option>
                            </select>
                          </div>
                          <div className="flex flex-col sm:flex-row gap-1.5">
                            <input
                              type="text"
                              required
                              value={projReqTitle}
                              onChange={(e) => setProjReqTitle(e.target.value)}
                              placeholder="Kısa talep başlığı..."
                              className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                            />
                            <input
                              type="date"
                              value={projReqDueDate}
                              onChange={(e) => setProjReqDueDate(e.target.value)}
                              className="px-2 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono sm:w-32"
                            />
                            <button
                              type="submit"
                              disabled={projReqBusy || !projReqTargetUnitId || !projReqTitle.trim()}
                              className="px-3 py-1.5 rounded-lg bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <Send className="w-3 h-3" /> Gönder
                            </button>
                          </div>
                        </form>

                        {(selectedItem.crossUnitRequests ?? []).length === 0 ? (
                          <p className="text-xs text-slate-400">Bu projeye bağlı birim talebi bulunmuyor.</p>
                        ) : (
                          <div className="space-y-1.5">
                            {(selectedItem.crossUnitRequests ?? []).map((r: any) => (
                              <div
                                key={r.id}
                                className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <p className="font-medium text-slate-900 dark:text-white truncate">
                                    <span className="font-mono text-[11px] text-slate-400 mr-1.5">{r.code}</span>
                                    {r.title}
                                  </p>
                                  <p className="text-[11px] text-slate-500">
                                    Hedef: {r.targetUnitName?.replace(' Koordinatörlüğü', '')}
                                    {r.dueDate ? ` · ${formatIstanbulDate(r.dueDate)}` : ''}
                                  </p>
                                </div>
                                <span className="px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 text-[10px] font-semibold text-slate-700 dark:text-slate-300 shrink-0">
                                  {r.status === 'completed'
                                    ? 'Tamamlandı'
                                    : r.status === 'in_progress'
                                      ? 'İşlemde'
                                      : r.status === 'declined'
                                        ? 'Reddedildi'
                                        : 'Açık'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                        <DriveAttachmentsBlock entityType="project" entityId={selectedItem.id} />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {selectedKind === 'event' && (
                <div className="space-y-5">
                  {/* Stage 2D: Event Metadata (Project Link, Safe Date Change Cascade, Post-Event Notes) */}
                  <form
                    onSubmit={handleSaveEventMeta}
                    className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-mono uppercase text-slate-500 mb-1">
                          Etkinlik Tarihi (Takvim & Görevlere Yansır)
                        </label>
                        <input
                          type="date"
                          value={editEventDate}
                          onChange={(e) => setEditEventDate(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-mono uppercase text-slate-500 mb-1">
                          Bağlı Proje
                        </label>
                        <select
                          value={editEventProjectId}
                          onChange={(e) => setEditEventProjectId(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                        >
                          <option value="">Bağımsız Etkinlik</option>
                          {works.projects.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.title}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-slate-500 mb-1">
                        Etkinlik Sonrası Değerlendirme / Notlar
                      </label>
                      <textarea
                        rows={2}
                        value={editEventPostNotes}
                        onChange={(e) => setEditEventPostNotes(e.target.value)}
                        placeholder="Etkinlik çıktıları, katılım gözlemleri ve takip notları..."
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">
                        {selectedItem.ownerName ? `Sorumlu: ${selectedItem.ownerName}` : 'Tarih değişiminde özel tarihli görevler korunur.'}
                      </span>
                      <button
                        type="submit"
                        disabled={eventSaveBusy}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {eventSaveBusy ? 'Kaydediliyor...' : 'Değişiklikleri Kaydet'}
                      </button>
                    </div>
                  </form>

                  {/* Quick Actions: Template Tasks + Request Comms Content */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={templateBusy}
                      onClick={() => void handleGenerateTemplateTasks(selectedItem.id)}
                      className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900 text-left hover:border-[#004AC6] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <span className="text-xs font-semibold text-[#004AC6] dark:text-blue-300 inline-flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5" />
                        {templateBusy ? 'Oluşturuluyor...' : 'Hazırlık Görevleri Aç'}
                      </span>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                        Mekân, QR ve prova görevlerini etkinliğe bağlar.
                      </p>
                    </button>
                    <button
                      type="button"
                      disabled={commsReqBusy}
                      onClick={() => void handleRequestEventComms(selectedItem)}
                      className="p-3 rounded-xl bg-violet-50/70 dark:bg-violet-950/30 border border-violet-200/80 dark:border-violet-900 text-left hover:border-violet-500 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <span className="text-xs font-semibold text-violet-700 dark:text-violet-300 inline-flex items-center gap-1.5">
                        <Megaphone className="w-3.5 h-3.5" />
                        {commsReqBusy ? 'Gönderiliyor...' : 'Kurumsal İletişimden İçerik İste'}
                      </span>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                        İletişim koordinatörlüğüne doğrudan talep açar.
                      </p>
                    </button>
                  </div>

                  {/* Linked Prep Tasks (Relational event_id) */}
                  {(selectedItem.linkedTasks ?? []).length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <p className="text-[11px] font-mono uppercase text-slate-500 dark:text-slate-400">
                        Bağlı Hazırlık Görevleri ({selectedItem.linkedTasks.length})
                      </p>
                      <div className="space-y-1.5">
                        {selectedItem.linkedTasks.map((t: any) => {
                          const isDone = t.status === 'completed';
                          return (
                            <div
                              key={t.id}
                              className="p-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                            >
                              <button
                                type="button"
                                onClick={() => void handleToggleProjectTaskStatus(t.id, t.status)}
                                className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                              >
                                <span
                                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                    isDone
                                      ? 'bg-emerald-600 border-emerald-600 text-white'
                                      : 'border-slate-300 dark:border-slate-600'
                                  }`}
                                >
                                  {isDone && <Check className="w-2.5 h-2.5" />}
                                </span>
                                <span className={`truncate ${isDone ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white font-medium'}`}>
                                  <span className="font-mono text-[10px] text-slate-400 mr-1">{t.code}</span>
                                  {t.title}
                                </span>
                              </button>
                              <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                                {t.dueDateLocked && (
                                  <span
                                    title="Kullanıcı tarafından özel teslim tarihi belirlendi; etkinlik tarihi değiştiğinde korunur."
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300"
                                  >
                                    <Lock className="w-2.5 h-2.5" /> Özel
                                  </span>
                                )}
                                <span className="text-slate-500">{t.dueDate ? formatIstanbulDate(t.dueDate) : '—'}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Linked Comms & Cross-Unit Requests for Event */}
                  {((selectedItem.linkedComms ?? []).length > 0 || (selectedItem.linkedRequests ?? []).length > 0) && (
                    <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                      <p className="text-[11px] font-mono uppercase text-slate-500 dark:text-slate-400">
                        İletişim & Birimler Arası Akış ({(selectedItem.linkedComms ?? []).length + (selectedItem.linkedRequests ?? []).length})
                      </p>
                      <div className="space-y-1.5">
                        {(selectedItem.linkedComms ?? []).map((c: any) => (
                          <div key={`c-${c.id}`} className="p-2 rounded-xl bg-violet-50/50 dark:bg-violet-950/20 border border-violet-200/60 dark:border-violet-900/50 flex items-center justify-between gap-2">
                            <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                              [İçerik] {c.title}
                            </span>
                            <span className="font-mono text-[10px] text-violet-700 dark:text-violet-300 shrink-0">
                              {c.approvalStatus === 'approved' ? 'Onaylandı' : c.stage}
                            </span>
                          </div>
                        ))}
                        {(selectedItem.linkedRequests ?? []).map((r: any) => (
                          <div key={`r-${r.id}`} className="p-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2">
                            <span className="truncate text-slate-800 dark:text-slate-200">
                              <span className="font-mono text-[10px] text-slate-400 mr-1">{r.code}</span>
                              {r.title}
                            </span>
                            <span className="font-mono text-[10px] text-[#004AC6] dark:text-blue-400 shrink-0">
                              {r.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Embedded Venue / Room Booking */}
                  <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <p className="text-[11px] font-mono uppercase text-slate-500 dark:text-slate-400">
                      Salon Rezervasyonu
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
                        className="sm:col-span-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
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
                        className="px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
                      />
                      <input
                        type="datetime-local"
                        required
                        value={bookingEnd}
                        onChange={(e) => setBookingEnd(e.target.value)}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
                      />
                      <button
                        type="submit"
                        disabled={bookingBusy || !bookingResourceId}
                        className="sm:col-span-2 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {bookingBusy ? 'Rezerve ediliyor...' : 'Salon Rezerve Et'}
                      </button>
                    </form>
                  </div>

                  {/* QR Check-in & Attendees */}
                  <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <p className="text-[11px] font-mono uppercase text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <QrCode className="w-3.5 h-3.5 text-[#004AC6]" />
                      <span>Katılımcılar & QR ({attendees.length})</span>
                    </p>
                    <form onSubmit={handleCheckinSubmit} className="flex gap-2 text-xs">
                      <input
                        type="text"
                        value={checkinCodeInput}
                        onChange={(e) => setCheckinCodeInput(e.target.value)}
                        placeholder="QR Kod (CMP-EV...)"
                        className="flex-1 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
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
                        className="flex-1 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                      />
                      <input
                        type="email"
                        value={attEmail}
                        onChange={(e) => setAttEmail(e.target.value)}
                        placeholder="E-posta"
                        className="flex-1 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer"
                      >
                        Ekle
                      </button>
                    </form>
                    {attendees.length > 0 && (
                      <div className="max-h-44 overflow-y-auto space-y-1.5">
                        {attendees.map((a) => (
                          <div
                            key={a.id}
                            className="p-2 rounded-xl bg-slate-50 dark:bg-slate-900 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {a.qrDataUrl && (
                                <img src={a.qrDataUrl} alt={a.checkinCode} className="w-8 h-8 rounded bg-white p-0.5" />
                              )}
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900 dark:text-white truncate">{a.fullName}</p>
                                <p className="font-mono text-[10px] text-slate-500">{a.checkinCode}</p>
                              </div>
                            </div>
                            {a.checkedInAt ? (
                              <span className="inline-flex items-center gap-1 text-emerald-600 font-semibold shrink-0">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Giriş
                              </span>
                            ) : (
                              <span className="text-slate-500 shrink-0">Bekliyor</span>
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
