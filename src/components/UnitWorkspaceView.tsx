import React, { useEffect, useState, useCallback } from 'react';
import {
  Plus,
  CheckSquare,
  MessageSquare,
  Calendar,
  FileText,
  Mail,
  Lock,
  Music,
  Sparkles,
  Download,
  ArrowUpRight,
  Check,
  Users,
  Send,
  ShieldCheck,
  UserPlus,
  CheckCircle2,
} from 'lucide-react';
import {
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  type ArtisticOpenCall,
  type ArtisticRepertoireItem,
  type CommContentItem,
  type ContentStage,
  type CrossUnitRequestRecord,
  type HrApplicationRecord,
  type HrApplicationStage,
  type UserSummary,
} from '../domain/types.ts';
import type { UnitModuleId } from '../domain/moduleRegistry.ts';
import type { UnitRecord } from '../domain/types.ts';
import { apiRequest, downloadAuthenticatedFile, formatIstanbulDate } from '../lib/api.ts';
import { TasksWorkspace } from './TasksWorkspace.tsx';
import { CalendarWorkspace } from './CalendarWorkspace.tsx';
import { ConnectWorkspace } from './ConnectWorkspace.tsx';
import { MailCenterWorkspace } from './MailCenterWorkspace.tsx';
import { ProjectsEventsSurveysWorkspace } from './ProjectsEventsSurveysWorkspace.tsx';
import { EnsembleWorkspace } from './EnsembleWorkspace.tsx';

interface UnitWorkspaceViewProps {
  unitSlug: string;
  activeModule: UnitModuleId;
  currentUser: UserSummary;
  users?: UserSummary[];
  allUnits?: UnitRecord[];
  onSelectModule: (mod: UnitModuleId) => void;
  onNavigatePath: (path: string) => void;
}

const CONTENT_STAGES: { id: ContentStage; label: string }[] = [
  { id: 'idea', label: 'Fikir' },
  { id: 'draft', label: 'Taslak' },
  { id: 'review', label: 'İnceleme' },
  { id: 'approved', label: 'Onaylandı' },
  { id: 'scheduled', label: 'Planlandı' },
  { id: 'published', label: 'Yayında' },
];

const HR_STAGES: { id: HrApplicationStage; label: string }[] = [
  { id: 'received', label: 'Alındı' },
  { id: 'screening', label: 'Ön Değerlendirme' },
  { id: 'interview', label: 'Görüşme' },
  { id: 'onboarding', label: 'Oryantasyon' },
  { id: 'accepted', label: 'Kabul Edildi' },
  { id: 'archived', label: 'Arşiv' },
];

export function UnitWorkspaceView({
  unitSlug,
  activeModule,
  currentUser,
  users = [],
  allUnits = [],
  onSelectModule,
  onNavigatePath,
}: UnitWorkspaceViewProps) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Specialized module states
  const [commsItems, setCommsItems] = useState<CommContentItem[]>([]);
  const [commsCanApprove, setCommsCanApprove] = useState(false);
  const [commsNotice, setCommsNotice] = useState<string | null>(null);
  const [commsError, setCommsError] = useState<string | null>(null);
  const [hrApps, setHrApps] = useState<HrApplicationRecord[]>([]);
  const [repertoire, setRepertoire] = useState<ArtisticRepertoireItem[]>([]);
  const [openCalls, setOpenCalls] = useState<ArtisticOpenCall[]>([]);

  // Stage 2D Cross-Unit Requests + Project/Event reference list
  const [unitRequests, setUnitRequests] = useState<CrossUnitRequestRecord[]>([]);
  const [reqDirection, setReqDirection] = useState<'incoming' | 'outgoing' | 'all'>('all');
  const [showNewUnitReq, setShowNewUnitReq] = useState(false);
  const [newReqTargetUnitId, setNewReqTargetUnitId] = useState('');
  const [newReqType, setNewReqType] = useState<'general' | 'comms_content' | 'hr_volunteer' | 'event_info' | 'logistics'>('general');
  const [newReqTitle, setNewReqTitle] = useState('');
  const [newReqDesc, setNewReqDesc] = useState('');
  const [newReqDue, setNewReqDue] = useState('');
  const [reqNotice, setReqNotice] = useState<string | null>(null);
  const [reqError, setReqError] = useState<string | null>(null);
  const [reqBusy, setReqBusy] = useState(false);

  const [worksRefs, setWorksRefs] = useState<{ projects: { id: number; title: string }[]; events: { id: number; title: string }[] }>({
    projects: [],
    events: [],
  });

  // Inline create form states
  const [newContentTitle, setNewContentTitle] = useState('');
  const [newContentChannel, setNewContentChannel] = useState<'instagram' | 'linkedin' | 'press_release' | 'website' | 'newsletter'>('instagram');
  const [newContentDate, setNewContentDate] = useState('');
  const [newContentCopy, setNewContentCopy] = useState('');
  const [newContentOwnerId, setNewContentOwnerId] = useState(String(currentUser.id));
  const [newContentProjectId, setNewContentProjectId] = useState('');
  const [newContentEventId, setNewContentEventId] = useState('');

  const [newHrName, setNewHrName] = useState('');
  const [newHrEmail, setNewHrEmail] = useState('');
  const [newHrTargetUnit, setNewHrTargetUnit] = useState(
    allUnits.find((u) => u.isActive)?.slug || '',
  );
  const [newHrRole, setNewHrRole] = useState('');
  const [newHrNotes, setNewHrNotes] = useState('');
  const [hrDecisionNotes, setHrDecisionNotes] = useState<Record<number, string>>({});
  const [hrOnboardUnits, setHrOnboardUnits] = useState<Record<number, string>>({});
  const [hrOnboardBusyId, setHrOnboardBusyId] = useState<number | null>(null);
  const [hrNotice, setHrNotice] = useState<string | null>(null);
  const [hrError, setHrError] = useState<string | null>(null);

  const [newRepTitle, setNewRepTitle] = useState('');
  const [newRepComposer, setNewRepComposer] = useState('');
  const [newRepInst, setNewRepInst] = useState('');
  const [newRepDur, setNewRepDur] = useState('10');

  const [newCallTitle, setNewCallTitle] = useState('');
  const [newCallDeadline, setNewCallDeadline] = useState('');
  const [newCallSummary, setNewCallSummary] = useState('');

  // Weekly Unit Meetings (v2.6.0 — max 60 min configurable weekly unit meetings)
  const [unitMeetTitle, setUnitMeetTitle] = useState('');
  const [unitMeetDate, setUnitMeetDate] = useState('');
  const [unitMeetDuration, setUnitMeetDuration] = useState(45);
  const [unitMeetWeekday, setUnitMeetWeekday] = useState('Çarşamba');
  const [unitMeetTime, setUnitMeetTime] = useState('');
  const [unitMeetLocation, setUnitMeetLocation] = useState('Çevrimiçi / Google Meet');
  const [unitMeetGoogleUrl, setUnitMeetGoogleUrl] = useState('');
  const [unitMeetDocsUrl, setUnitMeetDocsUrl] = useState('');
  const [unitMeetAgenda, setUnitMeetAgenda] = useState('');
  const [editingUnitMeetId, setEditingUnitMeetId] = useState<number | null>(null);
  const [editUnitMeetMinutes, setEditUnitMeetMinutes] = useState('');
  const [editUnitMeetDecisions, setEditUnitMeetDecisions] = useState('');
  const [unitMeetNotice, setUnitMeetNotice] = useState<string | null>(null);
  const [unitMeetError, setUnitMeetError] = useState<string | null>(null);
  const [convertingMeetKey, setConvertingMeetKey] = useState<string | null>(null);
  const [meetActionAssigneeId, setMeetActionAssigneeId] = useState(String(currentUser.id));
  const [meetActionDueDate, setMeetActionDueDate] = useState('');
  const [meetActionProjectId, setMeetActionProjectId] = useState('');

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const ws = await apiRequest<any>(`/units/${encodeURIComponent(unitSlug)}/workspace`);
      setData(ws);

      const unitId = ws?.unit?.id ? Number(ws.unit.id) : null;
      const [reqRes, worksRes] = await Promise.all([
        unitId
          ? apiRequest<{ requests: CrossUnitRequestRecord[] }>(`/cross-unit-requests?unitId=${unitId}`).catch(() => ({
              requests: [],
            }))
          : Promise.resolve({ requests: [] }),
        apiRequest<{ projects?: any[]; events?: any[] }>('/works').catch(() => ({ projects: [], events: [] })),
      ]);
      setUnitRequests(reqRes.requests ?? []);
      setWorksRefs({
        projects: (worksRes.projects ?? []).map((p: any) => ({ id: Number(p.id), title: String(p.title) })),
        events: (worksRes.events ?? []).map((e: any) => ({ id: Number(e.id), title: String(e.title) })),
      });

      if (unitSlug === 'kurumsal-iletisim') {
        const res = await apiRequest<{ items: CommContentItem[]; canApproveContent?: boolean }>(
          '/unit-modules/comms/content',
        ).catch(() => ({ items: [], canApproveContent: false }));
        setCommsItems(res.items);
        setCommsCanApprove(Boolean(res.canApproveContent));
      } else if (unitSlug === 'insan-kaynaklari') {
        const res = await apiRequest<{ applications: HrApplicationRecord[] }>('/unit-modules/hr/applications').catch(() => ({ applications: [] }));
        setHrApps(res.applications);
      } else if (unitSlug === 'sanat') {
        const [rep, calls] = await Promise.all([
          apiRequest<{ items: ArtisticRepertoireItem[] }>('/unit-modules/artistic/repertoire').catch(() => ({ items: [] })),
          apiRequest<{ calls: ArtisticOpenCall[] }>('/unit-modules/artistic/open-calls').catch(() => ({ calls: [] })),
        ]);
        setRepertoire(rep.items);
        setOpenCalls(calls.calls);
      }
    } catch (err: any) {
      setError(err?.message || 'Koordinatörlük çalışma alanı yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [unitSlug]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  async function handleAddContent(e: React.FormEvent) {
    e.preventDefault();
    if (!newContentTitle.trim()) return;
    setCommsError(null);
    setCommsNotice(null);
    try {
      await apiRequest('/unit-modules/comms/content', {
        method: 'POST',
        body: {
          title: newContentTitle,
          channel: newContentChannel,
          scheduledFor: newContentDate || null,
          copyText: newContentCopy,
          ownerId: newContentOwnerId ? Number(newContentOwnerId) : currentUser.id,
          projectId: newContentProjectId ? Number(newContentProjectId) : null,
          eventId: newContentEventId ? Number(newContentEventId) : null,
        },
      });
      setNewContentTitle('');
      setNewContentCopy('');
      setNewContentDate('');
      setNewContentProjectId('');
      setNewContentEventId('');
      setCommsNotice('İçerik kaydı yayın hattına eklendi.');
      await loadWorkspace();
    } catch (err: any) {
      setCommsError(err?.message || 'İçerik kaydı oluşturulamadı.');
    }
  }

  async function handleUpdateContent(id: number, patch: Record<string, unknown>, noticeMsg?: string) {
    setCommsError(null);
    setCommsNotice(null);
    try {
      await apiRequest(`/unit-modules/comms/content/${id}`, {
        method: 'PATCH',
        body: patch,
      });
      if (noticeMsg) setCommsNotice(noticeMsg);
      await loadWorkspace();
    } catch (err: any) {
      setCommsError(err?.message || 'İçerik güncellenemedi.');
    }
  }

  async function handleApproveContent(id: number) {
    setCommsError(null);
    setCommsNotice(null);
    try {
      await apiRequest(`/unit-modules/comms/content/${id}/approve`, { method: 'POST' });
      setCommsNotice('İçerik kurumsal olarak onaylandı ve takvim görünümüne işlendi.');
      await loadWorkspace();
    } catch (err: any) {
      setCommsError(err?.message || 'İçerik onaylanamadı.');
    }
  }

  async function handleCreateCrossUnitRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!data?.unit?.id || !newReqTargetUnitId || !newReqTitle.trim() || reqBusy) return;
    setReqBusy(true);
    setReqError(null);
    setReqNotice(null);
    try {
      const res = await apiRequest<{ code: string }>('/cross-unit-requests', {
        method: 'POST',
        body: {
          requesterUnitId: data.unit.id,
          targetUnitId: Number(newReqTargetUnitId),
          requestType: newReqType,
          title: newReqTitle.trim(),
          description: newReqDesc.trim(),
          dueDate: newReqDue || null,
        },
      });
      setNewReqTitle('');
      setNewReqDesc('');
      setNewReqDue('');
      setShowNewUnitReq(false);
      setReqNotice(`Talep (${res.code}) hedef birim koordinatörüne iletildi.`);
      await loadWorkspace();
    } catch (err: any) {
      setReqError(err?.message || 'Talep oluşturulamadı.');
    } finally {
      setReqBusy(false);
    }
  }

  async function handleUpdateCrossUnitRequest(id: number, body: Record<string, unknown>, successMsg: string) {
    setReqError(null);
    setReqNotice(null);
    try {
      await apiRequest(`/cross-unit-requests/${id}`, {
        method: 'PATCH',
        body,
      });
      setReqNotice(successMsg);
      await loadWorkspace();
    } catch (err: any) {
      setReqError(err?.message || 'Talep güncellenemedi.');
    }
  }

  async function handleAddHrApp(e: React.FormEvent) {
    e.preventDefault();
    if (!newHrName.trim()) return;
    setHrNotice(null);
    setHrError(null);
    await apiRequest('/unit-modules/hr/applications', {
      method: 'POST',
      body: {
        applicantName: newHrName,
        applicantEmail: newHrEmail,
        targetUnitSlug: newHrTargetUnit || allUnits.find((u) => u.isActive)?.slug || '',
        roleInterest: newHrRole,
        notes: newHrNotes,
      },
    });
    setNewHrName('');
    setNewHrEmail('');
    setNewHrRole('');
    setNewHrNotes('');
    setHrNotice('Yeni gönüllü başvurusu kaydedildi.');
    await loadWorkspace();
  }

  async function handleUpdateHrApp(id: number, patch: Record<string, unknown>, noticeMsg?: string) {
    setHrNotice(null);
    setHrError(null);
    await apiRequest(`/unit-modules/hr/applications/${id}`, {
      method: 'PATCH',
      body: patch,
    });
    if (noticeMsg) setHrNotice(noticeMsg);
    await loadWorkspace();
  }

  async function handleOnboardHrApplicant(app: HrApplicationRecord) {
    setHrNotice(null);
    setHrError(null);
    setHrOnboardBusyId(app.id);
    try {
      const targetSlug =
        hrOnboardUnits[app.id] || app.targetUnitSlug || allUnits.find((u) => u.isActive)?.slug || '';
      const res = await apiRequest<{ createdTasks?: { code: string }[]; accountCreated?: boolean }>(
        `/unit-modules/hr/applications/${app.id}/onboard`,
        {
          method: 'POST',
          body: { targetUnitSlug: targetSlug, createOnboardingTasks: true },
        },
      );
      setHrNotice(
        `${app.applicantName} kabul edildi, hedef birime atandı ve ${res.createdTasks?.length ?? 2} oryantasyon görevi oluşturuldu.`,
      );
      await loadWorkspace();
    } catch (err: any) {
      setHrError(err?.message || 'Oryantasyon işlemi tamamlanamadı.');
    } finally {
      setHrOnboardBusyId(null);
    }
  }

  async function handleAddRepertoire(e: React.FormEvent) {
    e.preventDefault();
    if (!newRepTitle.trim() || !newRepComposer.trim()) return;
    await apiRequest('/unit-modules/artistic/repertoire', {
      method: 'POST',
      body: {
        workTitle: newRepTitle,
        composerName: newRepComposer,
        instrumentation: newRepInst,
        durationMin: Number(newRepDur) || 8,
      },
    });
    setNewRepTitle('');
    setNewRepComposer('');
    setNewRepInst('');
    await loadWorkspace();
  }

  async function handleUpdateRepStatus(id: number, reviewStatus: string) {
    await apiRequest(`/unit-modules/artistic/repertoire/${id}`, {
      method: 'PATCH',
      body: { reviewStatus },
    });
    await loadWorkspace();
  }

  async function handleAddOpenCall(e: React.FormEvent) {
    e.preventDefault();
    if (!newCallTitle.trim()) return;
    await apiRequest('/unit-modules/artistic/open-calls', {
      method: 'POST',
      body: {
        title: newCallTitle,
        deadline: newCallDeadline,
        summary: newCallSummary,
      },
    });
    setNewCallTitle('');
    setNewCallDeadline('');
    setNewCallSummary('');
    await loadWorkspace();
  }

  if (loading) {
    return <div className="py-16 text-center text-sm text-[#434655]">Koordinatörlük çalışma alanı hazırlanıyor...</div>;
  }

  if (error || !data) {
    return (
      <div className="p-6 rounded border border-[#DC2626]/30 bg-[#FEF2F2] dark:bg-[#2A1415] text-sm text-[#991B1B] dark:text-[#FCA5A5]">
        {error || 'Bu birime erişim yetkiniz bulunmamaktadır.'}
      </div>
    );
  }

  const { unit, effectivePermissions, metrics, tasks, meetings, documents, calendarEvents, channel, members } = data;
  const blueprint = unit.blueprint;

  return (
    <div className="space-y-6">
      {/* Unit Architectural Header */}
      <section className="pb-5 border-b border-[#E8E8E8] dark:border-slate-800">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.14em] text-[#434655] dark:text-[#9A948A]">
              <span
                className="inline-block w-2 h-2 rounded-full"
                style={{ backgroundColor: blueprint.accentHex }}
                aria-hidden="true"
              />
              <span>KOORDİNATÖRLÜK ÇALIŞMA ALANI</span>
              {unit.officialEmail && (
                <>
                  <span>·</span>
                  <span>{unit.officialEmail}</span>
                </>
              )}
            </div>
            <h1 className="font-bold text-2xl sm:text-3xl tracking-tight text-[#1A1C1C] dark:text-white tracking-tight mt-1.5">
              {unit.name}
            </h1>
            <p className="text-sm text-[#434655] dark:text-[#9A948A] mt-1 max-w-2xl">
              {blueprint.tagline}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {channel && (
              <button
                type="button"
                onClick={() => onSelectModule('connect')}
                className="px-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>{channel.name}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onSelectModule('mail')}
              className="px-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Birim E-posta</span>
            </button>
            {unit.slug === 'sanat' && (
              <button
                type="button"
                onClick={() => onNavigatePath('/ensemble')}
                className="px-3 py-1.5 rounded bg-[#004AC6] hover:bg-[#003EA6] text-white font-medium flex items-center gap-1.5"
              >
                <Music className="w-3.5 h-3.5" />
                <span>Ensemble Consensus</span>
              </button>
            )}
          </div>
        </div>

        {/* Governance Officers Strip */}
        <div className="mt-4 pt-3 border-t border-[#E8E8E8] dark:border-[#222127] flex flex-wrap gap-x-6 gap-y-2 text-xs text-[#434655] dark:text-[#94A3B8]">
          <div>
            <span className="text-[#434655]">Birim Koordinatörü: </span>
            <span className="font-medium text-[#1A1C1C] dark:text-[#F3F3F3]">
              {unit.coordinator?.userName || 'Atama bekleniyor'}
            </span>
          </div>
          <div>
            <span className="text-[#434655]">Birim Sorumlusu: </span>
            <span className="font-medium text-[#1A1C1C] dark:text-[#F3F3F3]">
              {unit.responsible?.userName || 'Atanmadı'}
            </span>
          </div>
          <div>
            <span className="text-[#434655]">Aktif Üye: </span>
            <span className="font-mono tabular-nums font-medium text-[#1A1C1C] dark:text-[#F3F3F3]">
              {members.length}
            </span>
          </div>
          {effectivePermissions.isResponsible && !effectivePermissions.isCoordinator && (
            <div className="text-[#004AC6] dark:text-[#93C5FD]">
              Devredilmiş Yetki Sayısı: <span className="font-mono">{effectivePermissions.permissions.length}</span>
            </div>
          )}
        </div>
      </section>

      {/* Mobile-only compact module tabs (Desktop uses the left sidebar to avoid duplicate navigation) */}
      <div className="flex lg:hidden gap-1.5 overflow-x-auto pb-1 border-b border-[#E8E8E8] dark:border-slate-800">
        {blueprint.modules.map((mod: any) => {
          const active = activeModule === mod.id;
          return (
            <button
              key={mod.id}
              type="button"
              onClick={() => onSelectModule(mod.id)}
              className={`px-3 py-2 text-xs font-medium whitespace-nowrap border-b-2 transition-colors flex items-center gap-1.5 ${
                active
                  ? 'border-[#004AC6] text-[#004AC6] dark:border-blue-400 dark:text-blue-400'
                  : 'border-transparent text-[#434655] dark:text-slate-400 hover:text-[#1A1C1C]'
              }`}
            >
              {mod.confidential && <Lock className="w-3 h-3" />}
              <span>{mod.label}</span>
            </button>
          );
        })}
      </div>

      {/* OVERVIEW MODULE */}
      {activeModule === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {blueprint.widgets.map((w: any) => (
              <div
                key={w.id}
                className="p-4 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] cmp-card-hover"
              >
                <p className="text-[11px] font-mono uppercase tracking-wider text-[#434655] dark:text-slate-400">
                  {w.title}
                </p>
                <p className="font-bold text-3xl mt-2 tabular-nums text-[#1A1C1C] dark:text-white">
                  {metrics[w.metricKey] ?? 0}
                </p>
                <p className="text-xs text-[#434655] dark:text-slate-400 mt-1">{w.subtitle}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-5">
              <div className="p-5 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22]">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white">Birim Görev Akışı</h2>
                  <button
                    type="button"
                    onClick={() => onNavigatePath('/tasks')}
                    className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <span>Tüm görevler</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                {tasks.length === 0 ? (
                  <p className="text-xs text-[#434655] dark:text-slate-400 py-6 text-center">Bu birime ait açık görev bulunmuyor.</p>
                ) : (
                  <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800">
                    {tasks.slice(0, 6).map((t: any) => (
                      <div key={t.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#1A1C1C] dark:text-white truncate">
                            <span className="font-mono text-[#434655] dark:text-slate-400 mr-2">{t.code}</span>
                            {t.title}
                          </p>
                          <p className="text-[#434655] dark:text-slate-400 mt-0.5">
                            {TASK_STATUS_LABELS[t.status as keyof typeof TASK_STATUS_LABELS] || t.status} ·{' '}
                            {TASK_PRIORITY_LABELS[t.priority as keyof typeof TASK_PRIORITY_LABELS] || t.priority}
                            {t.assigneeName ? ` · ${t.assigneeName}` : ''}
                          </p>
                        </div>
                        <span className="font-mono text-[11px] text-[#434655] dark:text-slate-400 shrink-0">
                          {formatIstanbulDate(t.dueDate)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Stage 2D: Lightweight Cross-Unit Requests Hub */}
              <div className="p-5 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white">
                      Birimler Arası Talepler ({unitRequests.length})
                    </h2>
                    <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5 text-[11px]">
                      {(
                        [
                          { id: 'all', label: 'Tümü' },
                          { id: 'incoming', label: 'Gelen' },
                          { id: 'outgoing', label: 'Giden' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setReqDirection(opt.id)}
                          className={`px-2 py-0.5 rounded-md font-medium cursor-pointer ${
                            reqDirection === opt.id
                              ? 'bg-white dark:bg-slate-800 text-[#004AC6] dark:text-blue-400'
                              : 'text-slate-500'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNewUnitReq((v) => !v)}
                    className="px-2.5 py-1 rounded-lg bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    <span>{showNewUnitReq ? 'Kapat' : 'Talep Aç'}</span>
                  </button>
                </div>

                {reqNotice && (
                  <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
                    {reqNotice}
                  </div>
                )}
                {reqError && (
                  <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
                    {reqError}
                  </div>
                )}

                {showNewUnitReq && (
                  <form
                    onSubmit={handleCreateCrossUnitRequest}
                    className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 space-y-2 text-xs"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        required
                        aria-label="Hedef birim"
                        value={newReqTargetUnitId}
                        onChange={(e) => setNewReqTargetUnitId(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                      >
                        <option value="">Hedef birim seçin *</option>
                        {allUnits
                          .filter((u) => u.isActive && u.id !== unit.id)
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                      </select>
                      <select
                        aria-label="Talep türü"
                        value={newReqType}
                        onChange={(e) => setNewReqType(e.target.value as any)}
                        className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                      >
                        <option value="comms_content">İletişim / İçerik Talebi</option>
                        <option value="hr_volunteer">Gönüllü / İK Desteği</option>
                        <option value="event_info">Etkinlik Bilgisi</option>
                        <option value="logistics">Lojistik / Teknik</option>
                        <option value="general">Genel Talep</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        required
                        value={newReqTitle}
                        onChange={(e) => setNewReqTitle(e.target.value)}
                        placeholder="Talep başlığı *"
                        className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                      />
                      <input
                        type="date"
                        value={newReqDue}
                        onChange={(e) => setNewReqDue(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                      />
                    </div>
                    <input
                      type="text"
                      value={newReqDesc}
                      onChange={(e) => setNewReqDesc(e.target.value)}
                      placeholder="Kısa açıklama (opsiyonel)..."
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={reqBusy || !newReqTargetUnitId || !newReqTitle.trim()}
                        className="px-3.5 py-1.5 rounded-lg bg-[#004AC6] hover:bg-[#003EA6] text-white font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {reqBusy ? 'Gönderiliyor...' : 'Hedef Birime İlet'}
                      </button>
                    </div>
                  </form>
                )}

                {(() => {
                  const filteredReqs = unitRequests.filter((r) => {
                    if (reqDirection === 'incoming') return r.targetUnitId === unit.id;
                    if (reqDirection === 'outgoing') return r.requesterUnitId === unit.id;
                    return true;
                  });
                  if (filteredReqs.length === 0) {
                    return (
                      <p className="text-xs text-[#434655] dark:text-slate-400 py-3 text-center">
                        Bu filtrede kayıtlı birimler arası talep bulunmuyor.
                      </p>
                    );
                  }
                  return (
                    <div className="space-y-2">
                      {filteredReqs.slice(0, 8).map((r) => {
                        const isIncoming = r.targetUnitId === unit.id;
                        return (
                          <div
                            key={r.id}
                            className="p-3 rounded-xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800 space-y-2 text-xs"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-semibold text-[#1A1C1C] dark:text-white">
                                  <span className="font-mono text-[11px] text-[#004AC6] dark:text-blue-400 mr-1.5">
                                    {r.code}
                                  </span>
                                  {r.title}
                                </p>
                                <p className="text-[11px] text-[#434655] dark:text-slate-400 mt-0.5">
                                  {isIncoming
                                    ? `Gelen · ${r.requesterUnitName?.replace(' Koordinatörlüğü', '') || r.requesterName}`
                                    : `Giden → ${r.targetUnitName.replace(' Koordinatörlüğü', '')}`}
                                  {r.projectTitle ? ` · Proje: ${r.projectTitle}` : ''}
                                  {r.eventTitle ? ` · Etkinlik: ${r.eventTitle}` : ''}
                                  {r.dueDate ? ` · ${formatIstanbulDate(r.dueDate)}` : ''}
                                </p>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold shrink-0 ${
                                  r.status === 'completed'
                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                    : r.status === 'in_progress'
                                      ? 'bg-blue-50 text-[#004AC6] dark:bg-blue-950/40 dark:text-blue-300'
                                      : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                {r.status === 'completed'
                                  ? 'Tamamlandı'
                                  : r.status === 'in_progress'
                                    ? 'İşlemde'
                                    : r.status === 'declined'
                                      ? 'Reddedildi'
                                      : 'Açık'}
                              </span>
                            </div>
                            {isIncoming && r.status !== 'completed' && r.status !== 'declined' && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                {!r.linkedTaskId && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleUpdateCrossUnitRequest(
                                        r.id,
                                        { convertTo: 'task' },
                                        `${r.code} birim görevine dönüştürüldü.`,
                                      )
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#004AC6] dark:text-blue-400 hover:border-[#004AC6] cursor-pointer"
                                  >
                                    + Göreve Dönüştür
                                  </button>
                                )}
                                {unit.slug === 'kurumsal-iletisim' && !r.linkedContentId && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleUpdateCrossUnitRequest(
                                        r.id,
                                        { convertTo: 'comms_content' },
                                        `${r.code} İçerik Stüdyosuna aktarıldı.`,
                                      )
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-violet-50 dark:bg-violet-950/40 border border-violet-200 dark:border-violet-800 text-[11px] font-semibold text-violet-700 dark:text-violet-300 cursor-pointer"
                                  >
                                    + İçerik Stüdyosuna Aktar
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleUpdateCrossUnitRequest(
                                      r.id,
                                      { status: 'completed' },
                                      `${r.code} tamamlandı olarak işaretlendi.`,
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  Tamamla
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>

            <div className="lg:col-span-5 space-y-5">
              <div className="p-5 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22]">
                <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white mb-3 flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#004AC6] dark:text-blue-400" />
                  <span>Birim Ekibi</span>
                </h2>
                {members.length === 0 ? (
                  <p className="text-xs text-[#434655] dark:text-slate-400">Henüz birim üyesi eklenmemiş.</p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {members.map((m: any) => (
                      <li key={m.id} className="flex items-center justify-between py-1.5 border-b border-[#F3F3F3] dark:border-slate-800 last:border-0">
                        <span className="font-semibold text-[#1A1C1C] dark:text-white">{m.fullName}</span>
                        <span className="text-[#434655] dark:text-slate-400">{m.title || 'Birim Üyesi'}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="p-5 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22]">
                <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white mb-3">Yaklaşan Birim Takvimi</h2>
                {calendarEvents.length === 0 ? (
                  <p className="text-xs text-[#434655] dark:text-slate-400">Planlanmış birim takvim kaydı yok.</p>
                ) : (
                  <ul className="space-y-2.5 text-xs">
                    {calendarEvents.slice(0, 4).map((ev: any) => (
                      <li key={ev.id} className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-[#1A1C1C] dark:text-white">{ev.title}</p>
                          <p className="text-[#434655] dark:text-slate-400">{ev.location || 'Çevrimiçi'}</p>
                        </div>
                        <span className="font-mono text-[11px] text-[#434655] dark:text-slate-400 shrink-0">
                          {formatIstanbulDate(ev.startAt, true)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* KURUMSAL İLETİŞİM: CONTENT STUDIO */}
      {activeModule === 'content_studio' && (
        <div className="space-y-4">
          {commsNotice && (
            <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-800 dark:text-emerald-300">
              {commsNotice}
            </div>
          )}
          {commsError && (
            <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
              {commsError}
            </div>
          )}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleAddContent}
              className="lg:col-span-4 p-5 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#111622] space-y-3 h-fit"
            >
              <h2 className="font-bold text-lg flex items-center gap-2 text-[#1A1C1C] dark:text-white">
                <Sparkles className="w-4 h-4 text-[#004AC6]" />
                <span>Yeni İçerik / Basın Bülteni</span>
              </h2>
              <input
                type="text"
                required
                value={newContentTitle}
                onChange={(e) => setNewContentTitle(e.target.value)}
                placeholder="İçerik başlığı"
                className="w-full px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newContentChannel}
                  onChange={(e) => setNewContentChannel(e.target.value as any)}
                  className="px-2.5 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
                >
                  <option value="instagram">Instagram</option>
                  <option value="linkedin">LinkedIn</option>
                  <option value="press_release">Basın Bülteni</option>
                  <option value="website">Web Sitesi</option>
                  <option value="newsletter">Bülten</option>
                </select>
                <input
                  type="date"
                  aria-label="Planlanan yayın tarihi"
                  value={newContentDate}
                  onChange={(e) => setNewContentDate(e.target.value)}
                  className="px-2.5 py-2 text-xs font-mono bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
                />
              </div>
              <select
                aria-label="İçerik sorumlusu"
                value={newContentOwnerId}
                onChange={(e) => setNewContentOwnerId(e.target.value)}
                className="w-full px-2.5 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
              >
                <option value={currentUser.id}>Sorumlu: {currentUser.fullName}</option>
                {users
                  .filter((u) => u.id !== currentUser.id)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      Sorumlu: {u.fullName}
                    </option>
                  ))}
              </select>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  aria-label="Bağlı proje"
                  value={newContentProjectId}
                  onChange={(e) => setNewContentProjectId(e.target.value)}
                  className="px-2.5 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
                >
                  <option value="">Proje (opsiyonel)</option>
                  {worksRefs.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Bağlı etkinlik"
                  value={newContentEventId}
                  onChange={(e) => setNewContentEventId(e.target.value)}
                  className="px-2.5 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
                >
                  <option value="">Etkinlik (opsiyonel)</option>
                  {worksRefs.events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                rows={3}
                value={newContentCopy}
                onChange={(e) => setNewContentCopy(e.target.value)}
                placeholder="Taslak yayın metni..."
                className="w-full px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
              />
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>İçerik Hattına Ekle</span>
              </button>
            </form>

            <div className="lg:col-span-8 space-y-3">
              {commsItems.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#434655] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl">
                  Henüz içerik kaydı bulunmuyor.
                </div>
              ) : (
                commsItems.map((item) => (
                  <div
                    key={item.id}
                    className="p-4 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#111622] space-y-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">{item.title}</p>
                          {item.approvalStatus === 'approved' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                              <ShieldCheck className="w-3 h-3" /> Onaylandı
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                              Onay Bekliyor
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-mono text-[#434655] dark:text-slate-400 mt-0.5">
                          {item.channel.toUpperCase()} · Yayın: {formatIstanbulDate(item.scheduledFor)}
                          {item.ownerName ? ` · Sorumlu: ${item.ownerName}` : ''}
                        </p>
                        {(item.projectTitle || item.eventTitle) && (
                          <p className="text-[11px] text-[#004AC6] dark:text-blue-400 mt-0.5">
                            {item.projectTitle ? `Proje: ${item.projectTitle}` : ''}
                            {item.projectTitle && item.eventTitle ? ' · ' : ''}
                            {item.eventTitle ? `Etkinlik: ${item.eventTitle}` : ''}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          aria-label="İçerik sorumlusu değiştir"
                          value={item.ownerId ?? ''}
                          onChange={(e) =>
                            void handleUpdateContent(
                              item.id,
                              { ownerId: e.target.value ? Number(e.target.value) : null },
                              'İçerik sorumlusu güncellendi.',
                            )
                          }
                          className="px-2 py-1 text-[11px] bg-[#F3F3F3] dark:bg-[#1E1E24] border border-[#E8E8E8] dark:border-slate-700 rounded-lg max-w-[140px]"
                        >
                          <option value="">Sorumlu</option>
                          {users.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.fullName}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="İçerik aşaması"
                          value={item.stage}
                          onChange={(e) =>
                            void handleUpdateContent(item.id, { stage: e.target.value as ContentStage })
                          }
                          className="px-2.5 py-1 text-xs bg-[#F3F3F3] dark:bg-[#1E1E24] border border-[#E8E8E8] dark:border-slate-700 rounded-lg"
                        >
                          {CONTENT_STAGES.map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.label}
                            </option>
                          ))}
                        </select>
                        {commsCanApprove && item.approvalStatus !== 'approved' && (
                          <button
                            type="button"
                            onClick={() => void handleApproveContent(item.id)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" /> Onayla
                          </button>
                        )}
                      </div>
                    </div>
                    {item.copyText && (
                      <p className="text-xs text-[#434655] dark:text-[#94A3B8] leading-relaxed">{item.copyText}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* İNSAN KAYNAKLARI: CONFIDENTIAL VOLUNTEER APPLICATIONS */}
      {activeModule === 'hr_applications' && (
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl border border-[#2E5A4C]/30 bg-[#F3F8F6] dark:bg-[#12201C] text-xs flex items-center gap-2 text-[#1F4237] dark:text-[#A7D7C5]">
            <Lock className="w-4 h-4 shrink-0" />
            <span>
              Gizli KVKK Alanı: Bu kayıtlar sunucu tarafından yalnızca İnsan Kaynakları Koordinatörlüğü ve Yürütme için doğrulanır.
            </span>
          </div>

          {hrNotice && (
            <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-800 dark:text-emerald-300">
              {hrNotice}
            </div>
          )}
          {hrError && (
            <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
              {hrError}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleAddHrApp}
              className="lg:col-span-4 p-5 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#161B22] space-y-3 h-fit"
            >
              <h2 className="font-bold text-lg text-[#1A1C1C] dark:text-white">Yeni Gönüllü Başvurusu Kaydet</h2>
              <input
                type="text"
                required
                value={newHrName}
                onChange={(e) => setNewHrName(e.target.value)}
                placeholder="Başvuran ad soyad"
                className="w-full px-3 py-2 text-xs bg-[#F8FAFC] dark:bg-[#0D1117] border border-[#E2E8F0] dark:border-slate-700 rounded-xl"
              />
              <input
                type="email"
                value={newHrEmail}
                onChange={(e) => setNewHrEmail(e.target.value)}
                placeholder="E-posta"
                className="w-full px-3 py-2 text-xs bg-[#F8FAFC] dark:bg-[#0D1117] border border-[#E2E8F0] dark:border-slate-700 rounded-xl"
              />
              <div>
                <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                  Hedef Koordinatörlük
                </label>
                <select
                  value={newHrTargetUnit}
                  onChange={(e) => setNewHrTargetUnit(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#F8FAFC] dark:bg-[#0D1117] border border-[#E2E8F0] dark:border-slate-700 rounded-xl"
                >
                  {allUnits
                    .filter((u) => u.isActive)
                    .map((u) => (
                      <option key={u.slug} value={u.slug}>
                        {u.name}
                      </option>
                    ))}
                </select>
              </div>
              <input
                type="text"
                value={newHrRole}
                onChange={(e) => setNewHrRole(e.target.value)}
                placeholder="İlgi alanı / rol (ör. Etkinlik Saha Gönüllüsü)"
                className="w-full px-3 py-2 text-xs bg-[#F8FAFC] dark:bg-[#0D1117] border border-[#E2E8F0] dark:border-slate-700 rounded-xl"
              />
              <textarea
                rows={2}
                value={newHrNotes}
                onChange={(e) => setNewHrNotes(e.target.value)}
                placeholder="Değerlendirme notu..."
                className="w-full px-3 py-2 text-xs bg-[#F8FAFC] dark:bg-[#0D1117] border border-[#E2E8F0] dark:border-slate-700 rounded-xl"
              />
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-semibold cursor-pointer"
              >
                Başvuruyu Kaydet
              </button>
            </form>

            <div className="lg:col-span-8 space-y-3">
              {hrApps.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#434655] border border-[#E2E8F0] dark:border-slate-800 rounded-2xl bg-white dark:bg-[#161B22]">
                  Henüz gönüllü başvurusu kaydı bulunmuyor.
                </div>
              ) : (
                hrApps.map((app) => {
                  const targetUnitLabel =
                    allUnits.find((u) => u.slug === app.targetUnitSlug)?.name || app.targetUnitSlug || 'Belirtilmedi';
                  const currentDecisionNote = hrDecisionNotes[app.id] ?? app.decisionNotes ?? '';
                  return (
                    <div
                      key={app.id}
                      className="p-4 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#161B22] space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">{app.applicantName}</p>
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#F1F5F9] dark:bg-slate-800 text-[#434655] dark:text-slate-300">
                              {targetUnitLabel}
                            </span>
                          </div>
                          <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                            {app.roleInterest || 'Gönüllü Adayı'} · <span className="font-mono">{app.applicantEmail}</span>
                          </p>
                        </div>
                        <select
                          aria-label="Başvuru aşaması"
                          value={app.stage}
                          onChange={(e) =>
                            void handleUpdateHrApp(app.id, { stage: e.target.value }, 'Başvuru aşaması güncellendi.')
                          }
                          className="px-2.5 py-1.5 text-xs bg-[#F8FAFC] dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-xl"
                        >
                          {HR_STAGES.map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[#E2E8F0] dark:border-slate-800 text-xs">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                            Değerlendirmeye Atanan Sorumlu
                          </label>
                          <select
                            aria-label={`${app.applicantName} sorumlu ataması`}
                            value={app.assignedTo ?? ''}
                            onChange={(e) =>
                              void handleUpdateHrApp(
                                app.id,
                                { assignedTo: e.target.value ? Number(e.target.value) : null },
                                'Değerlendirici ataması kaydedildi.',
                              )
                            }
                            className="w-full px-2.5 py-1.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700"
                          >
                            <option value="">Atanmadı</option>
                            {users.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.fullName}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                            Karar / Ön Değerlendirme Notu
                          </label>
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              value={currentDecisionNote}
                              onChange={(e) =>
                                setHrDecisionNotes((prev) => ({ ...prev, [app.id]: e.target.value }))
                              }
                              placeholder="Görüşme / karar gerekçesi..."
                              className="flex-1 px-2.5 py-1.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateHrApp(
                                  app.id,
                                  { decisionNotes: currentDecisionNote },
                                  'Karar notu kaydedildi.',
                                )
                              }
                              className="px-3 py-1.5 rounded-xl bg-[#004AC6] hover:bg-[#003EA6] text-white font-semibold whitespace-nowrap cursor-pointer"
                            >
                              Kaydet
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Stage 2D: 1-Click Volunteer Acceptance -> Unit Assignment -> Onboarding Tasks (Zero PII leakage) */}
                      <div className="pt-2 border-t border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                        {app.onboardedUserId ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Oryantasyon Başlatıldı ({targetUnitLabel})
                          </span>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                aria-label={`${app.applicantName} atanacak birim`}
                                value={
                                  hrOnboardUnits[app.id] ??
                                  app.targetUnitSlug ??
                                  allUnits.find((u) => u.isActive)?.slug ??
                                  ''
                                }
                                onChange={(e) =>
                                  setHrOnboardUnits((prev) => ({ ...prev, [app.id]: e.target.value }))
                                }
                                className="px-2.5 py-1.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 text-xs"
                              >
                                {allUnits
                                  .filter((u) => u.isActive)
                                  .map((u) => (
                                    <option key={u.slug} value={u.slug}>
                                      {u.name}
                                    </option>
                                  ))}
                              </select>
                              <button
                                type="button"
                                disabled={hrOnboardBusyId === app.id}
                                onClick={() => void handleOnboardHrApplicant(app)}
                                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <UserPlus className="w-3.5 h-3.5" />
                                <span>
                                  {hrOnboardBusyId === app.id ? 'İşleniyor...' : 'Kabul Et & Birime Ata'}
                                </span>
                              </button>
                            </div>
                            <span className="text-[11px] text-[#434655] dark:text-slate-400">
                              Kişisel notlar aktarılmadan 2 standart oryantasyon görevi açılır.
                            </span>
                          </>
                        )}
                      </div>

                      {app.onboardingChecklist.length > 0 && (
                        <div className="pt-2 border-t border-[#E2E8F0] dark:border-slate-800 space-y-1.5">
                          <p className="text-[11px] font-mono uppercase text-[#434655]">Oryantasyon Kontrolü</p>
                          {app.onboardingChecklist.map((item, idx) => (
                            <label key={idx} className="flex items-center gap-2 text-xs cursor-pointer">
                              <input
                                type="checkbox"
                                checked={item.done}
                                onChange={() => {
                                  const next = app.onboardingChecklist.map((c, i) =>
                                    i === idx ? { ...c, done: !c.done } : c,
                                  );
                                  void handleUpdateHrApp(app.id, { onboardingChecklist: next });
                                }}
                              />
                              <span className={item.done ? 'line-through text-[#434655]' : ''}>{item.label}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* SANAT: REPERTOIRE ARCHIVE */}
      {activeModule === 'artistic_repertoire' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddRepertoire}
            className="lg:col-span-4 p-5 rounded border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#111622] space-y-3 h-fit"
          >
            <h2 className="font-bold text-lg">Repertuvara Eser Ekle</h2>
            <input
              type="text"
              required
              value={newRepTitle}
              onChange={(e) => setNewRepTitle(e.target.value)}
              placeholder="Eser adı"
              className="w-full px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded"
            />
            <input
              type="text"
              required
              value={newRepComposer}
              onChange={(e) => setNewRepComposer(e.target.value)}
              placeholder="Besteci adı"
              className="w-full px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded"
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                value={newRepInst}
                onChange={(e) => setNewRepInst(e.target.value)}
                placeholder="Çalgılama (Flüt, Keman...)"
                className="col-span-2 px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded"
              />
              <input
                type="number"
                value={newRepDur}
                onChange={(e) => setNewRepDur(e.target.value)}
                placeholder="Dakika"
                className="px-2.5 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 rounded bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-medium"
            >
              Arşive Kaydet
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            {repertoire.map((w) => (
              <div
                key={w.id}
                className="p-4 rounded border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#111622] flex flex-wrap items-start justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-medium">{w.workTitle}</p>
                  <p className="text-xs text-[#434655] mt-0.5">
                    {w.composerName} · {w.instrumentation} · <span className="font-mono">{w.durationMin} dk</span>
                  </p>
                  {w.notes && <p className="text-xs text-[#434655] mt-1">{w.notes}</p>}
                </div>
                <select
                  aria-label="Sanat Kurulu inceleme durumu"
                  value={w.reviewStatus}
                  onChange={(e) => handleUpdateRepStatus(w.id, e.target.value)}
                  className="px-2.5 py-1 text-xs bg-[#F3F3F3] dark:bg-[#1E1E24] border border-[#E8E8E8] dark:border-slate-700 rounded"
                >
                  <option value="proposed">Önerildi</option>
                  <option value="artistic_board_review">Sanat Kurulu İncelemesinde</option>
                  <option value="selected">Sezon Programına Seçildi</option>
                  <option value="performed">İcra Edildi</option>
                  <option value="archived">Arşivlendi</option>
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SANAT: OPEN CALLS */}
      {activeModule === 'artistic_open_calls' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddOpenCall}
            className="lg:col-span-4 p-5 rounded border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#111622] space-y-3 h-fit"
          >
            <h2 className="font-bold text-lg">Yeni Açık Çağrı Oluştur</h2>
            <input
              type="text"
              required
              value={newCallTitle}
              onChange={(e) => setNewCallTitle(e.target.value)}
              placeholder="Çağrı başlığı"
              className="w-full px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded"
            />
            <input
              type="date"
              value={newCallDeadline}
              onChange={(e) => setNewCallDeadline(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded"
            />
            <textarea
              rows={3}
              value={newCallSummary}
              onChange={(e) => setNewCallSummary(e.target.value)}
              placeholder="Başvuru koşulları özeti..."
              className="w-full px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-700 rounded"
            />
            <button
              type="submit"
              className="w-full py-2 rounded bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-medium"
            >
              Çağrıyı Yayınla
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            {openCalls.map((call) => (
              <div key={call.id} className="p-4 rounded border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#111622]">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">{call.title}</p>
                  <span className="font-mono text-xs text-[#004AC6] dark:text-[#93C5FD]">
                    Son tarih: {formatIstanbulDate(call.deadline)}
                  </span>
                </div>
                <p className="text-xs text-[#434655] mt-1.5">{call.summary}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* UNIT DOCUMENTS MODULE */}
      {activeModule === 'documents' && (
        <div className="p-5 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22]">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#004AC6] dark:text-blue-400" />
              <span>Birim Belgeleri</span>
            </h2>
            <button
              type="button"
              onClick={() => onNavigatePath('/documents')}
              className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
            >
              Belge Kütüphanesinde Yükle →
            </button>
          </div>
          {documents.length === 0 ? (
            <p className="text-xs text-[#434655] dark:text-slate-400 py-6 text-center">Bu birime ait kayıtlı belge yok.</p>
          ) : (
            <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800">
              {documents.map((doc: any) => (
                <div key={doc.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-semibold text-[#1A1C1C] dark:text-white">{doc.title}</p>
                    <p className="text-[#434655] dark:text-slate-400 mt-0.5">
                      {doc.fileFormat} · {doc.version} · {doc.uploadedByName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void downloadAuthenticatedFile(`/documents/${doc.id}/download`, doc.fileName || `${doc.title}.txt`)}
                    className="px-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer cmp-interactive"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>İndir</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* UNIT MEETINGS MODULE — Haftalık Birim Toplantıları (Max 60 dk, Google Meet/Docs, Aksiyon -> Görev) */}
      {activeModule === 'meetings' && (
        <div className="space-y-5">
          {unitMeetNotice && (
            <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-800 dark:text-emerald-300">
              {unitMeetNotice}
            </div>
          )}
          {unitMeetError && (
            <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-300">
              {unitMeetError}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setUnitMeetNotice(null);
                setUnitMeetError(null);
                try {
                  const clampedDuration = Math.min(60, Math.max(15, Number(unitMeetDuration) || 45));
                  await apiRequest('/meetings', {
                    method: 'POST',
                    body: {
                      title: unitMeetTitle.trim() || `${unit.name} Haftalık Toplantısı`,
                      meetingType: 'unit',
                      unitId: unit.id,
                      scheduledAt: unitMeetDate,
                      durationMinutes: clampedDuration,
                      recurrenceRule: `Haftalık · ${unitMeetWeekday}${unitMeetTime ? ` ${unitMeetTime}` : ''} (Maks. ${clampedDuration} dk)`,
                      location: unitMeetLocation.trim() || 'Çevrimiçi',
                      googleMeetUrl: unitMeetGoogleUrl.trim() || null,
                      googleDocsUrl: unitMeetDocsUrl.trim() || null,
                      agenda: unitMeetAgenda
                        .split('\n')
                        .map((l) => l.trim())
                        .filter(Boolean),
                    },
                  });
                  setUnitMeetTitle('');
                  setUnitMeetDate('');
                  setUnitMeetGoogleUrl('');
                  setUnitMeetDocsUrl('');
                  setUnitMeetAgenda('');
                  setUnitMeetNotice('Haftalık birim toplantısı oluşturuldu ve birim takvimine işlendi.');
                  await loadWorkspace();
                } catch (err: any) {
                  setUnitMeetError(err?.message || 'Toplantı oluşturulamadı.');
                }
              }}
              className="lg:col-span-4 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-3 text-xs self-start"
            >
              <div>
                <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white">
                  Haftalık Birim Toplantısı Planla
                </h2>
                <p className="text-[#434655] dark:text-slate-400 mt-0.5">
                  Koordinatörlük içi haftalık toplantılar en fazla 60 dakika olacak şekilde planlanır.
                </p>
              </div>
              <input
                type="text"
                required
                value={unitMeetTitle}
                onChange={(e) => setUnitMeetTitle(e.target.value)}
                placeholder={`${unit.name.replace(' Koordinatörlüğü', '')} Haftalık Değerlendirme`}
                className="w-full px-3 py-2 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-100"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="datetime-local"
                  required
                  value={unitMeetDate}
                  onChange={(e) => setUnitMeetDate(e.target.value)}
                  className="px-2.5 py-2 font-mono rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-100"
                />
                <input
                  type="number"
                  min={15}
                  max={60}
                  value={unitMeetDuration}
                  onChange={(e) => setUnitMeetDuration(Math.min(60, Math.max(15, Number(e.target.value) || 45)))}
                  placeholder="Süre (maks 60 dk)"
                  className="px-2.5 py-2 font-mono rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={unitMeetWeekday}
                  onChange={(e) => setUnitMeetWeekday(e.target.value)}
                  className="px-2.5 py-2 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-100"
                >
                  {['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'].map((day) => (
                    <option key={day} value={day}>
                      Her {day}
                    </option>
                  ))}
                </select>
                <input
                  type="time"
                  value={unitMeetTime}
                  onChange={(e) => setUnitMeetTime(e.target.value)}
                  aria-label="Haftalık toplantı saati"
                  className="px-2.5 py-2 font-mono rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-100"
                />
              </div>
              <input
                type="text"
                value={unitMeetLocation}
                onChange={(e) => setUnitMeetLocation(e.target.value)}
                placeholder="Konum / Salon"
                className="w-full px-3 py-2 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-100"
              />
              <input
                type="url"
                value={unitMeetGoogleUrl}
                onChange={(e) => setUnitMeetGoogleUrl(e.target.value)}
                placeholder="Google Meet URL (opsiyonel)"
                className="w-full px-3 py-2 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-100"
              />
              <input
                type="url"
                value={unitMeetDocsUrl}
                onChange={(e) => setUnitMeetDocsUrl(e.target.value)}
                placeholder="Google Docs Tutanak URL (opsiyonel)"
                className="w-full px-3 py-2 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-100"
              />
              <textarea
                rows={3}
                value={unitMeetAgenda}
                onChange={(e) => setUnitMeetAgenda(e.target.value)}
                placeholder="Gündem maddeleri (her satıra bir madde)"
                className="w-full px-3 py-2 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-100"
              />
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-[#004AC6] hover:bg-[#003EA6] text-white font-semibold cursor-pointer"
              >
                Birim Toplantısını Oluştur
              </button>
            </form>

            <div className="lg:col-span-8 space-y-3">
              {meetings.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161B22] p-10 text-center text-xs text-[#434655] dark:text-slate-400">
                  Bu birim için henüz kayıtlı haftalık toplantı bulunmuyor.
                </div>
              ) : (
                meetings.map((m: any) => {
                  const agendaItems: string[] = Array.isArray(m.agenda)
                    ? m.agenda
                    : typeof m.agendaJson === 'string'
                      ? (() => {
                          try {
                            return JSON.parse(m.agendaJson);
                          } catch {
                            return [];
                          }
                        })()
                      : [];
                  return (
                    <div
                      key={m.id}
                      className="p-5 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-[#E8E8E8] dark:border-slate-800">
                        <div>
                          <p className="font-mono text-[11px] text-[#434655] dark:text-slate-400">
                            {m.recurrenceRule || 'Birim Toplantısı'} · {m.durationMinutes || 60} dk · {m.location || 'Çevrimiçi'}
                          </p>
                          <h3 className="font-bold text-base text-[#1A1C1C] dark:text-white mt-0.5">{m.title}</h3>
                        </div>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono text-[#004AC6] dark:text-blue-400 font-semibold">
                            {formatIstanbulDate(m.scheduledAt, true)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingUnitMeetId(editingUnitMeetId === m.id ? null : m.id);
                              setEditUnitMeetMinutes(m.minutesText || '');
                              setEditUnitMeetDecisions(m.decisionsSummary || '');
                            }}
                            className="px-2.5 py-1 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Tutanak
                          </button>
                        </div>
                      </div>

                      {(m.googleMeetUrl || m.googleDocsUrl) && (
                        <div className="flex flex-wrap gap-2 text-xs">
                          {m.googleMeetUrl && (
                            <a
                              href={m.googleMeetUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 font-semibold hover:underline"
                            >
                              Google Meet Bağlantısı
                            </a>
                          )}
                          {m.googleDocsUrl && (
                            <a
                              href={m.googleDocsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-[#004AC6] dark:text-blue-300 font-semibold hover:underline"
                            >
                              Google Docs Tutanağı
                            </a>
                          )}
                        </div>
                      )}

                      {agendaItems.length > 0 && (
                        <div className="space-y-1.5 text-xs">
                          <p className="font-mono text-[10px] uppercase text-[#434655] dark:text-slate-400">
                            Gündem Maddeleri (Sorumlu & Tarih ile Göreve Dönüştür)
                          </p>
                          {agendaItems.map((item, idx) => {
                            const mKey = `${m.id}-${idx}`;
                            const isOpen = convertingMeetKey === mKey;
                            return (
                              <div key={idx} className="py-1 space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[#1A1C1C] dark:text-slate-200">
                                    {idx + 1}. {item}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isOpen) {
                                        setConvertingMeetKey(null);
                                      } else {
                                        setConvertingMeetKey(mKey);
                                        setMeetActionAssigneeId(String(currentUser.id));
                                        setMeetActionDueDate('');
                                        setMeetActionProjectId('');
                                      }
                                    }}
                                    className="text-[11px] font-semibold text-[#004AC6] dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                                  >
                                    {isOpen ? 'Kapat' : '+ Göreve Dönüştür'}
                                  </button>
                                </div>
                                {isOpen && (
                                  <div className="p-2 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 grid grid-cols-1 sm:grid-cols-4 gap-1.5">
                                    <select
                                      aria-label="Sorumlu kişi"
                                      value={meetActionAssigneeId}
                                      onChange={(e) => setMeetActionAssigneeId(e.target.value)}
                                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]"
                                    >
                                      <option value={currentUser.id}>Ben ({currentUser.fullName})</option>
                                      {users
                                        .filter((u) => u.id !== currentUser.id)
                                        .map((u) => (
                                          <option key={u.id} value={u.id}>
                                            {u.fullName}
                                          </option>
                                        ))}
                                    </select>
                                    <input
                                      type="date"
                                      aria-label="Teslim tarihi"
                                      value={meetActionDueDate}
                                      onChange={(e) => setMeetActionDueDate(e.target.value)}
                                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                                    />
                                    <select
                                      aria-label="İlgili proje"
                                      value={meetActionProjectId}
                                      onChange={(e) => setMeetActionProjectId(e.target.value)}
                                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]"
                                    >
                                      <option value="">Proje (opsiyonel)</option>
                                      {worksRefs.projects.map((p) => (
                                        <option key={p.id} value={p.id}>
                                          {p.title}
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        try {
                                          const res = await apiRequest<{ code?: string }>(
                                            `/meetings/${m.id}/action-to-task`,
                                            {
                                              method: 'POST',
                                              body: {
                                                title: item,
                                                unitId: unit.id,
                                                assigneeId: meetActionAssigneeId ? Number(meetActionAssigneeId) : currentUser.id,
                                                dueDate: meetActionDueDate || null,
                                                projectId: meetActionProjectId ? Number(meetActionProjectId) : null,
                                              },
                                            },
                                          );
                                          setConvertingMeetKey(null);
                                          setUnitMeetNotice(
                                            `"${item}" maddesi birim görevine dönüştürüldü${res.code ? ` (${res.code})` : ''}.`,
                                          );
                                          await loadWorkspace();
                                        } catch (err: any) {
                                          setUnitMeetError(err?.message || 'Görev oluşturulamadı.');
                                        }
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-[#004AC6] hover:bg-[#003EA6] text-white font-semibold text-[11px] cursor-pointer"
                                    >
                                      Görevi Aç
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {(m.linkedTasks?.length ?? 0) > 0 && (
                        <div className="pt-2 border-t border-[#E8E8E8]/60 dark:border-slate-800 space-y-1 text-xs">
                          <p className="font-mono text-[10px] uppercase text-[#434655] dark:text-slate-400">
                            Toplantıya Bağlı Görevler ({m.linkedTasks.length})
                          </p>
                          {m.linkedTasks.map((t: any) => {
                            const done = t.status === 'completed';
                            return (
                              <div
                                key={t.id}
                                className="flex items-center justify-between gap-2 py-1 px-2 rounded-lg bg-[#F9F9F9] dark:bg-slate-900/70"
                              >
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await apiRequest(`/tasks/${t.id}`, {
                                      method: 'PATCH',
                                      body: { status: done ? 'in_progress' : 'completed' },
                                    });
                                    await loadWorkspace();
                                  }}
                                  className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                                >
                                  <span
                                    className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 text-[10px] ${
                                      done
                                        ? 'bg-emerald-600 border-emerald-600 text-white'
                                        : 'border-slate-300 dark:border-slate-600'
                                    }`}
                                  >
                                    {done ? '✓' : ''}
                                  </span>
                                  <span className={`truncate ${done ? 'line-through text-slate-400' : 'text-[#1A1C1C] dark:text-slate-200'}`}>
                                    <span className="font-mono text-[10px] text-[#434655] mr-1">{t.code}</span>
                                    {t.title}
                                  </span>
                                </button>
                                <span className={`text-[10px] shrink-0 ${done ? 'text-emerald-600' : 'text-[#004AC6]'}`}>
                                  {done ? 'Tamamlandı' : t.status === 'in_progress' ? 'Devam Ediyor' : 'Planlandı'}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {editingUnitMeetId === m.id ? (
                        <div className="pt-2 border-t border-[#E8E8E8] dark:border-slate-800 space-y-2 text-xs">
                          <textarea
                            rows={3}
                            value={editUnitMeetMinutes}
                            onChange={(e) => setEditUnitMeetMinutes(e.target.value)}
                            placeholder="Toplantı notları ve tutanak..."
                            className="w-full px-3 py-2 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-100"
                          />
                          <textarea
                            rows={2}
                            value={editUnitMeetDecisions}
                            onChange={(e) => setEditUnitMeetDecisions(e.target.value)}
                            placeholder="Alınan kararlar özeti..."
                            className="w-full px-3 py-2 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-100"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingUnitMeetId(null)}
                              className="px-3 py-1 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-[#434655] dark:text-slate-300 cursor-pointer"
                            >
                              İptal
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest(`/meetings/${m.id}`, {
                                  method: 'PATCH',
                                  body: {
                                    minutesText: editUnitMeetMinutes,
                                    decisionsSummary: editUnitMeetDecisions,
                                  },
                                });
                                setEditingUnitMeetId(null);
                                setUnitMeetNotice('Birim toplantısı tutanağı kaydedildi.');
                                await loadWorkspace();
                              }}
                              className="px-3 py-1 rounded-lg bg-[#004AC6] text-white font-semibold cursor-pointer"
                            >
                              Kaydet
                            </button>
                          </div>
                        </div>
                      ) : (
                        (m.minutesText || m.decisionsSummary) && (
                          <div className="pt-2 border-t border-[#F3F3F3] dark:border-slate-800 text-xs text-[#434655] dark:text-slate-300 space-y-1">
                            {m.minutesText && <p>Tutanak: {m.minutesText}</p>}
                            {m.decisionsSummary && <p>Kararlar: {m.decisionsSummary}</p>}
                          </div>
                        )
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* INLINE EMBEDDED UNIT MODULES (No redirect out of the unit workspace!) */}
      {activeModule === 'tasks' && (
        <TasksWorkspace
          currentUser={currentUser}
          units={allUnits.length > 0 ? allUnits : [unit]}
          users={users}
          initialUnitFilter={unit.id}
          onTasksChanged={() => void loadWorkspace()}
        />
      )}

      {activeModule === 'calendar' && (
        <CalendarWorkspace
          units={allUnits.length > 0 ? allUnits : [unit]}
          lockedUnitId={unit.id}
          lockedUnitName={unit.name}
          isExecutive={
            currentUser.globalRole === 'general_artistic_director' ||
            currentUser.globalRole === 'secretary_general'
          }
        />
      )}

      {activeModule === 'connect' && (
        <ConnectWorkspace
          currentUser={currentUser}
          users={users}
          units={allUnits.length > 0 ? allUnits : [unit]}
          lockedUnitId={unit.id}
        />
      )}

      {activeModule === 'mail' && (
        <MailCenterWorkspace
          units={allUnits.length > 0 ? allUnits : [unit]}
          lockedUnitId={unit.id}
          lockedUnitName={unit.name}
          lockedMailboxEmail={unit.officialEmail}
        />
      )}

      {activeModule === 'surveys' && (
        <ProjectsEventsSurveysWorkspace
          mode="surveys"
          units={allUnits.length > 0 ? allUnits : [unit]}
        />
      )}

      {activeModule === 'event_productions' && (
        <ProjectsEventsSurveysWorkspace
          mode="events"
          units={allUnits.length > 0 ? allUnits : [unit]}
        />
      )}

      {activeModule === 'project_portfolio' && (
        <ProjectsEventsSurveysWorkspace
          mode="projects"
          units={allUnits.length > 0 ? allUnits : [unit]}
        />
      )}

      {activeModule === 'ensemble_bridge' && (
        <EnsembleWorkspace
          users={users}
        />
      )}

      {/* Unused icon references cleanup */}
      <span className="hidden" aria-hidden="true">
        <CheckSquare />
        <Calendar />
      </span>
    </div>
  );
}
