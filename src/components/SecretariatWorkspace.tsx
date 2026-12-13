import React, { useEffect, useState } from 'react';
import {
  Scale,
  Calendar,
  ClipboardList,
  Plus,
  Users,
  Video,
  FileText,
  Trash2,
  Edit3,
  Clock,
  Vote,
  ShieldAlert,
  Settings2,
  CheckCircle2,
  XCircle,
  MinusCircle,
  ListChecks,
} from 'lucide-react';
import { apiRequest, formatIstanbulDate } from '../lib/api.ts';
import {
  RESOLUTION_STATUS_LABELS,
  type ResolutionStatus,
  type UnitRecord,
  type UserSummary,
} from '../domain/types.ts';
import type { BoardVotingPolicy, BoardVoteChoice } from '../domain/boardVoting.ts';
import { RoleBadge, UserAvatar } from './ui/CmpUi.tsx';

interface SecretariatWorkspaceProps {
  currentUser: UserSummary;
  units: UnitRecord[];
  users?: UserSummary[];
  isExecutiveBoardMember?: boolean;
  isBoardChair?: boolean;
  onTaskCreated?: () => void;
  onNavigatePath?: (path: string) => void;
}

interface BoardMemberItem {
  userId: number;
  fullName: string;
  email: string;
  title: string;
  globalRole: string;
  boardRole: string;
  unitId: number | null;
  unitName: string | null;
  unitSlug: string | null;
  avatarUrl?: string | null;
  isChair?: boolean;
}

interface ResolutionTaskDraft {
  title: string;
  unitId: string;
  assigneeId: string;
  dueDate: string;
  priority: 'normal' | 'high' | 'critical';
}

const MEETING_TEMPLATES: { label: string; agenda: string[]; duration: number }[] = [
  {
    label: 'Olağan Yürütme Kurulu (2. / 4. Pazartesi)',
    duration: 90,
    agenda: [
      'Önceki Yürütme Kurulu kararlarının uygulama kontrolü',
      'Koordinatörlüklerin haftalık ilerleme ve risk raporları',
      'Yaklaşan konser, proje ve hibe takviminin değerlendirilmesi',
      'Yeni karar önergeleri ve görev dağılımı',
    ],
  },
  {
    label: 'Sezon & Sanat Programı Değerlendirme',
    duration: 90,
    agenda: [
      'Sezon repertuvarı ve eser sipariş durumu',
      'Ensemble Consensus prova ve erişilebilirlik hazırlıkları',
      'Salon, teknik prodüksiyon ve bütçe onayları',
    ],
  },
];

const EXECUTION_STATUS_LABELS: Record<string, string> = {
  not_started: 'Uygulama Başlamadı',
  in_progress: 'Uygulamada',
  completed: 'Uygulama Tamamlandı',
};

const VOTE_LABELS: Record<BoardVoteChoice, string> = {
  approve: 'Kabul',
  reject: 'Ret',
  abstain: 'Çekimser',
};

export function SecretariatWorkspace({
  currentUser,
  units,
  users = [],
  isExecutiveBoardMember = false,
  isBoardChair = false,
  onTaskCreated,
  onNavigatePath,
}: SecretariatWorkspaceProps) {
  const [subTab, setSubTab] = useState<'resolutions' | 'meetings' | 'board' | 'requests'>('resolutions');
  const [meetings, setMeetings] = useState<any[]>([]);
  const [resolutions, setResolutions] = useState<any[]>([]);
  const [agendaProposals, setAgendaProposals] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [projects, setProjects] = useState<{ id: number; title: string }[]>([]);
  const [eventsList, setEventsList] = useState<{ id: number; title: string }[]>([]);
  const [boardMembers, setBoardMembers] = useState<BoardMemberItem[]>([]);
  const [boardChair, setBoardChair] = useState<BoardMemberItem | null>(null);
  const [boardRule, setBoardRule] = useState<string>('');
  const [votingPolicy, setVotingPolicy] = useState<BoardVotingPolicy>({ configured: false });
  const [eligibleMemberCount, setEligibleMemberCount] = useState<number>(0);
  const [canManageBoard, setCanManageBoard] = useState<boolean>(false);
  const [isBoardMember, setIsBoardMember] = useState<boolean>(isExecutiveBoardMember);

  const [resFilter, setResFilter] = useState<'all' | 'active' | 'adopted' | 'archive'>('all');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Voting policy config panel
  const [policyDrawerOpen, setPolicyDrawerOpen] = useState(false);
  const [polQuorumMode, setPolQuorumMode] = useState<'percentage_of_members' | 'minimum_count'>('percentage_of_members');
  const [polQuorumValue, setPolQuorumValue] = useState('');
  const [polMajorityMode, setPolMajorityMode] = useState<
    'simple_of_votes_cast' | 'absolute_of_all_members' | 'qualified_percentage'
  >('simple_of_votes_cast');
  const [polMajorityPercent, setPolMajorityPercent] = useState('');
  const [polAbstainPolicy, setPolAbstainPolicy] = useState<'exclude_from_denominator' | 'include_in_denominator'>(
    'exclude_from_denominator',
  );
  const [polTieBreaker, setPolTieBreaker] = useState<'reject_on_tie' | 'chair_tiebreaker' | 'defer_for_revote'>(
    'defer_for_revote',
  );
  const [polNote, setPolNote] = useState('');

  // Resolution / proposal form
  const [resTitle, setResTitle] = useState('');
  const [resText, setResText] = useState('');
  const [resUnitId, setResUnitId] = useState('');
  const [resDeadline, setResDeadline] = useState('');

  // Multi-task builder from adopted resolution (Stage 4C)
  const [taskBuilderResId, setTaskBuilderResId] = useState<number | null>(null);
  const [taskDrafts, setTaskDrafts] = useState<ResolutionTaskDraft[]>([
    { title: '', unitId: '', assigneeId: '', dueDate: '', priority: 'high' },
  ]);

  // Agenda proposal form (Stage 4A)
  const [propTitle, setPropTitle] = useState('');
  const [propDesc, setPropDesc] = useState('');
  const [propMeetingId, setPropMeetingId] = useState('');

  // Stage 2D inline action-to-task picker state
  const [convertingKey, setConvertingKey] = useState<string | null>(null);
  const [actionAssigneeId, setActionAssigneeId] = useState<string>(String(currentUser.id));
  const [actionDueDate, setActionDueDate] = useState<string>('');
  const [actionProjectId, setActionProjectId] = useState<string>('');
  const [actionEventId, setActionEventId] = useState<string>('');

  // Meeting form
  const [meetTitle, setMeetTitle] = useState('');
  const [meetDate, setMeetDate] = useState('');
  const [meetDuration, setMeetDuration] = useState(90);
  const [meetRecurrence, setMeetRecurrence] = useState<'none' | '2nd_4th_monday' | 'weekly'>('2nd_4th_monday');
  const [meetConfiguredTime, setMeetConfiguredTime] = useState('');
  const [meetLocation, setMeetLocation] = useState('Çevrimiçi / İstanbul');
  const [meetGoogleMeetUrl, setMeetGoogleMeetUrl] = useState('');
  const [meetGoogleDocsUrl, setMeetGoogleDocsUrl] = useState('');
  const [meetAgenda, setMeetAgenda] = useState('');

  // Inline minutes & decisions editing
  const [editingMeetingId, setEditingMeetingId] = useState<number | null>(null);
  const [editMinutes, setEditMinutes] = useState('');
  const [editDecisions, setEditDecisions] = useState('');
  const [editMeetUrl, setEditMeetUrl] = useState('');
  const [editDocsUrl, setEditDocsUrl] = useState('');

  // Executive request form
  const [reqTitle, setReqTitle] = useState('');
  const [reqDesc, setReqDesc] = useState('');
  const [reqPriority, setReqPriority] = useState('high');
  const [reqDueDate, setReqDueDate] = useState('');

  const isExec =
    currentUser.globalRole === 'general_artistic_director' ||
    currentUser.globalRole === 'secretary_general';
  const effectiveCanManage = canManageBoard || isExec || isBoardChair;
  const effectiveIsBoardMember = isBoardMember || isExecutiveBoardMember || effectiveCanManage;

  async function loadAll() {
    setError(null);
    const [m, r, er, bm, w, propsRes] = await Promise.all([
      apiRequest<{ meetings: any[] } | any[]>('/meetings').catch(() => ({ meetings: [] })),
      apiRequest<{
        resolutions: any[];
        votingPolicy?: BoardVotingPolicy;
        eligibleMemberCount?: number;
        canManageBoard?: boolean;
        isBoardMember?: boolean;
      }>('/resolutions').catch(
        (): {
          resolutions: any[];
          votingPolicy?: BoardVotingPolicy;
          eligibleMemberCount?: number;
          canManageBoard?: boolean;
          isBoardMember?: boolean;
        } => ({ resolutions: [] }),
      ),
      isExec
        ? apiRequest<{ requests: any[] } | any[]>('/executive-requests').catch(() => ({ requests: [] }))
        : Promise.resolve({ requests: [] }),
      apiRequest<{ chair: BoardMemberItem | null; members: BoardMemberItem[]; governanceRule?: string }>(
        '/secretariat/board-members',
      ).catch(() => ({ chair: null, members: [], governanceRule: '' })),
      apiRequest<{ projects?: any[]; events?: any[] }>('/works').catch(() => ({ projects: [], events: [] })),
      apiRequest<{ proposals: any[] }>('/board/agenda-proposals').catch(() => ({ proposals: [] })),
    ]);

    setMeetings(Array.isArray(m) ? m : m.meetings ?? []);
    const resObj = Array.isArray(r) ? { resolutions: r } : r;
    setResolutions(resObj.resolutions ?? []);
    if (resObj.votingPolicy) {
      setVotingPolicy(resObj.votingPolicy);
      if (resObj.votingPolicy.configured) {
        setPolQuorumMode(resObj.votingPolicy.quorumMode || 'percentage_of_members');
        setPolQuorumValue(String(resObj.votingPolicy.quorumValue ?? ''));
        setPolMajorityMode(resObj.votingPolicy.majorityMode || 'simple_of_votes_cast');
        setPolMajorityPercent(
          resObj.votingPolicy.majorityPercent !== undefined ? String(resObj.votingPolicy.majorityPercent) : '',
        );
        setPolAbstainPolicy(resObj.votingPolicy.abstainPolicy || 'exclude_from_denominator');
        setPolTieBreaker(resObj.votingPolicy.tieBreakerPolicy || 'defer_for_revote');
        setPolNote(resObj.votingPolicy.policyNote || '');
      }
    }
    if (typeof resObj.eligibleMemberCount === 'number') setEligibleMemberCount(resObj.eligibleMemberCount);
    if (typeof resObj.canManageBoard === 'boolean') setCanManageBoard(resObj.canManageBoard);
    if (typeof resObj.isBoardMember === 'boolean') setIsBoardMember(resObj.isBoardMember);

    setAgendaProposals(propsRes.proposals ?? []);
    setRequests(Array.isArray(er) ? er : er.requests ?? []);
    setProjects((w.projects ?? []).map((p: any) => ({ id: Number(p.id), title: String(p.title) })));
    setEventsList((w.events ?? []).map((ev: any) => ({ id: Number(ev.id), title: String(ev.title) })));
    setBoardChair(bm.chair || null);
    setBoardMembers(bm.members || []);
    setBoardRule(
      bm.governanceRule ||
        'Yürütme Kurulu; atanan Kurul Başkanı, tüm aktif Birim Koordinatörleri ve bağımsız Yürütme Kurulu üyelerinden oluşur.',
    );
  }

  useEffect(() => {
    void loadAll();
  }, [isExec]);

  async function handleSaveVotingPolicy(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await apiRequest('/board/voting-policy', {
        method: 'PUT',
        body: {
          quorumMode: polQuorumMode,
          quorumValue: Number(polQuorumValue),
          majorityMode: polMajorityMode,
          majorityPercent: polMajorityMode === 'qualified_percentage' ? Number(polMajorityPercent) : undefined,
          abstainPolicy: polAbstainPolicy,
          tieBreakerPolicy: polTieBreaker,
          policyNote: polNote,
        },
      });
      setPolicyDrawerOpen(false);
      await loadAll();
      setMessage('Kurul yeter sayı ve karar çoğunluğu kuralları kaydedildi.');
    } catch (err: any) {
      setError(err?.message || 'Oylama kuralları kaydedilemedi.');
    }
  }

  async function handleCreateResolution(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      await apiRequest('/resolutions', {
        method: 'POST',
        body: {
          proposalTitle: resTitle,
          decisionText: resText,
          responsibleUnitId: resUnitId ? Number(resUnitId) : null,
          deadline: resDeadline || null,
          status: 'draft',
        },
      });
      setResTitle('');
      setResText('');
      setResDeadline('');
      await loadAll();
      setMessage('Yeni karar önerisi benzersiz referans koduyla taslak olarak kaydedildi.');
    } catch (err: any) {
      setError(err?.message || 'Karar önerisi kaydedilemedi.');
    }
  }

  async function handleOpenVoting(resId: number) {
    setError(null);
    setMessage(null);
    try {
      await apiRequest(`/resolutions/${resId}/voting/open`, { method: 'POST', body: {} });
      await loadAll();
      setMessage('Kurul oylaması açıldı. Aktif Yürütme Kurulu üyeleri oylarını kullanabilir.');
    } catch (err: any) {
      setError(err?.message || 'Oylama başlatılamadı.');
    }
  }

  async function handleCastVote(resId: number, vote: BoardVoteChoice) {
    setError(null);
    setMessage(null);
    try {
      await apiRequest(`/resolutions/${resId}/vote`, { method: 'POST', body: { vote } });
      await loadAll();
      setMessage(`Oyunuz kaydedildi (${VOTE_LABELS[vote]}).`);
    } catch (err: any) {
      setError(err?.message || 'Oy kaydedilemedi.');
    }
  }

  async function handleCloseVoting(resId: number) {
    setError(null);
    setMessage(null);
    try {
      const resp = await apiRequest<{ evaluation?: { outcomeLabel?: string } }>(`/resolutions/${resId}/voting/close`, {
        method: 'POST',
        body: {},
      });
      await loadAll();
      setMessage(`Oylama sonuçlandırıldı: ${resp.evaluation?.outcomeLabel || 'Tamamlandı'}.`);
    } catch (err: any) {
      setError(err?.message || 'Oylama sonuçlandırılamadı.');
    }
  }

  async function handleResolutionStatus(id: number, status: ResolutionStatus) {
    setError(null);
    try {
      await apiRequest(`/resolutions/${id}`, {
        method: 'PATCH',
        body: { status, note: `Durum "${RESOLUTION_STATUS_LABELS[status]}" olarak güncellendi.` },
      });
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Karar durumu güncellenemedi.');
    }
  }

  async function handleCreateResolutionTasks(resolutionId: number) {
    setError(null);
    setMessage(null);
    const validItems = taskDrafts
      .filter((d) => d.title.trim().length >= 2)
      .map((d) => ({
        title: d.title.trim(),
        unitId: d.unitId ? Number(d.unitId) : null,
        assigneeId: d.assigneeId ? Number(d.assigneeId) : null,
        dueDate: d.dueDate || null,
        priority: d.priority,
      }));
    if (validItems.length === 0) {
      setError('Lütfen en az bir geçerli görev başlığı yazın.');
      return;
    }
    try {
      const resp = await apiRequest<{ createdTasks: any[]; skippedDuplicates: any[] }>(
        `/resolutions/${resolutionId}/tasks`,
        { method: 'POST', body: { items: validItems } },
      );
      setTaskBuilderResId(null);
      setTaskDrafts([{ title: '', unitId: '', assigneeId: '', dueDate: '', priority: 'high' }]);
      await loadAll();
      onTaskCreated?.();
      const dupMsg =
        resp.skippedDuplicates?.length > 0
          ? ` (${resp.skippedDuplicates.length} mükerrer madde atlandı)`
          : '';
      setMessage(`Karardan ${resp.createdTasks?.length || 0} görev oluşturuldu${dupMsg}.`);
    } catch (err: any) {
      setError(err?.message || 'Karardan görev oluşturulamadı.');
    }
  }

  async function handleSubmitAgendaProposal(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await apiRequest('/board/agenda-proposals', {
        method: 'POST',
        body: {
          title: propTitle,
          description: propDesc,
          meetingId: propMeetingId ? Number(propMeetingId) : null,
        },
      });
      setPropTitle('');
      setPropDesc('');
      setPropMeetingId('');
      await loadAll();
      setMessage('Gündem öneriniz Yürütme Kurulu başkanlığına iletildi.');
    } catch (err: any) {
      setError(err?.message || 'Gündem önerisi gönderilemedi.');
    }
  }

  async function handleReviewProposal(id: number, status: 'accepted' | 'deferred' | 'rejected', meetingId?: number | null) {
    setError(null);
    try {
      await apiRequest(`/board/agenda-proposals/${id}`, {
        method: 'PATCH',
        body: { status, meetingId: meetingId ?? undefined },
      });
      await loadAll();
      setMessage(
        status === 'accepted'
          ? 'Gündem önerisi kabul edildi ve toplantı gündemine eklendi.'
          : status === 'deferred'
            ? 'Gündem önerisi ertelendi.'
            : 'Gündem önerisi reddedildi.',
      );
    } catch (err: any) {
      setError(err?.message || 'Gündem önerisi güncellenemedi.');
    }
  }

  async function handleCreateMeeting(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      const recurrenceLabel =
        meetRecurrence === '2nd_4th_monday'
          ? `Her ayın 2. ve 4. Pazartesi${meetConfiguredTime ? ` · Saat ${meetConfiguredTime}` : ' (Saat yapılandırılabilir)'}`
          : meetRecurrence === 'weekly'
            ? `Haftalık${meetConfiguredTime ? ` · Saat ${meetConfiguredTime}` : ''}`
            : null;
      await apiRequest('/meetings', {
        method: 'POST',
        body: {
          title: meetTitle,
          meetingType: effectiveCanManage ? 'executive_board' : 'unit',
          scheduledAt: meetDate,
          durationMinutes: meetDuration,
          recurrenceRule: recurrenceLabel,
          location: meetLocation,
          googleMeetUrl: meetGoogleMeetUrl.trim() || '',
          googleDocUrl: meetGoogleDocsUrl.trim() || '',
          agenda: meetAgenda
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean),
        },
      });
      setMeetTitle('');
      setMeetDate('');
      setMeetGoogleMeetUrl('');
      setMeetGoogleDocsUrl('');
      setMeetAgenda('');
      await loadAll();
      setMessage('Toplantı oluşturuldu ve kurumsal takvime eklendi.');
    } catch (err: any) {
      setError(err?.message || 'Toplantı oluşturulamadı.');
    }
  }

  async function handleSaveMeetingDetails(meetingId: number) {
    setError(null);
    try {
      await apiRequest(`/meetings/${meetingId}`, {
        method: 'PATCH',
        body: {
          minutesText: editMinutes,
          decisionsSummary: editDecisions,
          googleMeetUrl: editMeetUrl.trim() || '',
          googleDocUrl: editDocsUrl.trim() || '',
        },
      });
      setEditingMeetingId(null);
      await loadAll();
      setMessage('Toplantı tutanağı ve karar özeti güncellendi.');
    } catch (err: any) {
      setError(err?.message || 'Toplantı güncellenemedi.');
    }
  }

  async function handleDeleteMeeting(meetingId: number) {
    setError(null);
    try {
      await apiRequest(`/meetings/${meetingId}`, { method: 'DELETE' });
      await loadAll();
      setMessage('Toplantı kaydı silindi.');
    } catch (err: any) {
      setError(err?.message || 'Toplantı silinemedi.');
    }
  }

  async function handleConvertAgendaToTask(meetingId: number, agendaItem: string) {
    setError(null);
    try {
      const res = await apiRequest<{ code?: string }>(`/meetings/${meetingId}/action-to-task`, {
        method: 'POST',
        body: {
          title: agendaItem,
          assigneeId: actionAssigneeId ? Number(actionAssigneeId) : currentUser.id,
          dueDate: actionDueDate || null,
          projectId: actionProjectId ? Number(actionProjectId) : null,
          eventId: actionEventId ? Number(actionEventId) : null,
        },
      });
      setConvertingKey(null);
      setActionDueDate('');
      setActionProjectId('');
      setActionEventId('');
      setMessage(`"${agendaItem}" maddesi kurumsal görev olarak oluşturuldu${res.code ? ` (${res.code})` : ''}.`);
      await loadAll();
      onTaskCreated?.();
    } catch (err: any) {
      setError(err?.message || 'Görev oluşturulamadı.');
    }
  }

  async function handleToggleLinkedTask(taskId: number, currentStatus: string) {
    setError(null);
    try {
      await apiRequest(`/tasks/${taskId}`, {
        method: 'PATCH',
        body: { status: currentStatus === 'completed' ? 'in_progress' : 'completed' },
      });
      await loadAll();
      onTaskCreated?.();
    } catch (err: any) {
      setError(err?.message || 'Görev durumu güncellenemedi.');
    }
  }

  async function handleCreateRequest(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/executive-requests', {
        method: 'POST',
        body: { title: reqTitle, description: reqDesc, priority: reqPriority, dueDate: reqDueDate || null },
      });
      setReqTitle('');
      setReqDesc('');
      setReqDueDate('');
      await loadAll();
      setMessage('Yönetim talebi Genel Sekreterlik takip listesine iletildi.');
    } catch (err: any) {
      setError(err?.message || 'Talep kaydedilemedi.');
    }
  }

  async function handleUpdateRequestStatus(id: number, status: string) {
    await apiRequest(`/executive-requests/${id}`, {
      method: 'PATCH',
      body: { status },
    });
    await loadAll();
  }

  const filteredResolutions = resolutions.filter((r) => {
    if (resFilter === 'active') return r.status === 'draft' || r.status === 'under_review' || r.votingStatus === 'open';
    if (resFilter === 'adopted') return r.status === 'adopted';
    if (resFilter === 'archive') return r.status === 'completed' || r.status === 'cancelled';
    return true;
  });

  const ebMeetings = meetings.filter((m) => m.meetingType === 'executive_board');

  return (
    <div className="space-y-5 cmp-enter">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-[#E8E8E8] dark:border-slate-800">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#434655] dark:text-slate-400">
            YÜRÜTME KURULU · KARAR &amp; OYLAMA SİSTEMİ
          </p>
          <h1 className="font-bold text-2xl sm:text-3xl tracking-tight text-[#1A1C1C] dark:text-white mt-1">
            Yürütme Kurulu ve Kurumsal Kararlar
          </h1>
          <p className="text-xs sm:text-sm text-[#434655] dark:text-slate-400 mt-1">
            {boardChair ? `Kurul Başkanı: ${boardChair.fullName} · ` : ''}
            Aktif Kurul Üyesi: {eligibleMemberCount || boardMembers.length} · Yapılandırılabilir oylama ve karar-görev takibi
          </p>
        </div>

        <div className="inline-flex flex-wrap border border-[#E8E8E8] dark:border-slate-700 rounded-xl overflow-hidden bg-white dark:bg-[#161B22] self-start lg:self-auto">
          {[
            { id: 'resolutions', label: `Kararlar & Oylama (${resolutions.length})`, icon: Scale },
            { id: 'meetings', label: `Toplantılar & Gündem (${meetings.length})`, icon: Calendar },
            { id: 'board', label: `Kurul Üyeleri (${boardMembers.length})`, icon: Users },
            ...(isExec ? [{ id: 'requests', label: 'Yönetim Talepleri', icon: ClipboardList }] : []),
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id as any)}
                className={`px-3 py-2 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  subTab === t.id
                    ? 'bg-[#004AC6] text-white'
                    : 'text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {message && (
        <div className="p-3.5 text-xs border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 rounded-xl">
          {message}
        </div>
      )}
      {error && (
        <div role="alert" className="p-3.5 text-xs border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 rounded-xl">
          {error}
        </div>
      )}

      {/* TAB 1: RESOLUTIONS, CONFIGURABLE VOTING & RESOLUTION->TASKS */}
      {subTab === 'resolutions' && (
        <div className="space-y-4">
          {/* Voting Policy Banner */}
          <div
            className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              votingPolicy.configured
                ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20'
                : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25'
            }`}
          >
            <div className="flex items-start gap-2.5 text-xs">
              {votingPolicy.configured ? (
                <Vote className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              )}
              <div>
                <p className="font-bold text-[#1A1C1C] dark:text-white">
                  {votingPolicy.configured
                    ? 'Yürütme Kurulu Oylama Politikası Aktif'
                    : 'Oylama ve Yeter Sayı Kuralları Henüz Yapılandırılmadı'}
                </p>
                <p className="text-[#434655] dark:text-slate-300 mt-0.5">
                  {votingPolicy.configured
                    ? `Yeter sayı: ${
                        votingPolicy.quorumMode === 'percentage_of_members'
                          ? `Üyelerin %${votingPolicy.quorumValue}`
                          : `En az ${votingPolicy.quorumValue} üye`
                      } · Çoğunluk: ${
                        votingPolicy.majorityMode === 'simple_of_votes_cast'
                          ? 'Kullanılan oyların basit çoğunluğu'
                          : votingPolicy.majorityMode === 'absolute_of_all_members'
                            ? 'Tüm kurul üyelerinin salt çoğunluğu'
                            : `Nitelikli (%${votingPolicy.majorityPercent})`
                      } · Eşitlik: ${
                        votingPolicy.tieBreakerPolicy === 'chair_tiebreaker'
                          ? 'Kurul Başkanı oyu belirleyici'
                          : votingPolicy.tieBreakerPolicy === 'defer_for_revote'
                            ? 'Yeniden görüşmeye ertelenir'
                            : 'Reddedilir'
                      }`
                    : 'Resmî kurul kararıyla yeter sayı ve çoğunluk kuralı tanımlanmadan öneriler kesinleşmiş karar olarak onaylanamaz.'}
                </p>
              </div>
            </div>
            {effectiveCanManage && (
              <button
                type="button"
                onClick={() => setPolicyDrawerOpen((v) => !v)}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-xs font-semibold text-[#1A1C1C] dark:text-slate-100 hover:border-[#004AC6] flex items-center gap-1.5 self-start sm:self-auto shrink-0 cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5" />
                {policyDrawerOpen ? 'Kapat' : votingPolicy.configured ? 'Kuralları Düzenle' : 'Oylama Kuralı Tanımla'}
              </button>
            )}
          </div>

          {/* Configurable Voting Policy Form */}
          {policyDrawerOpen && effectiveCanManage && (
            <form
              onSubmit={handleSaveVotingPolicy}
              className="rounded-2xl border border-[#004AC6]/30 bg-white dark:bg-[#161B22] p-5 space-y-3 text-xs"
            >
              <h2 className="font-bold text-sm text-[#1A1C1C] dark:text-white">
                Yürütme Kurulu Yeter Sayı ve Karar Çoğunluğu Ayarları
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold mb-1 text-[#434655] dark:text-slate-300">Yeter Sayı Yöntemi</label>
                  <select
                    value={polQuorumMode}
                    onChange={(e) => setPolQuorumMode(e.target.value as any)}
                    className="w-full px-2.5 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900"
                  >
                    <option value="percentage_of_members">Üye Yüzdesi (%)</option>
                    <option value="minimum_count">Asgari Üye Sayısı</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1 text-[#434655] dark:text-slate-300">
                    {polQuorumMode === 'percentage_of_members' ? 'Yeter Sayı Yüzdesi (1-100)' : 'Asgari Katılım Sayısı'}
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={polQuorumMode === 'percentage_of_members' ? 100 : 99}
                    value={polQuorumValue}
                    onChange={(e) => setPolQuorumValue(e.target.value)}
                    placeholder={polQuorumMode === 'percentage_of_members' ? 'Örn: 50' : 'Örn: 3'}
                    className="w-full px-2.5 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1 text-[#434655] dark:text-slate-300">Karar Çoğunluğu</label>
                  <select
                    value={polMajorityMode}
                    onChange={(e) => setPolMajorityMode(e.target.value as any)}
                    className="w-full px-2.5 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900"
                  >
                    <option value="simple_of_votes_cast">Kullanılan Oyların Basit Çoğunluğu</option>
                    <option value="absolute_of_all_members">Tüm Kurul Üyelerinin Salt Çoğunluğu</option>
                    <option value="qualified_percentage">Nitelikli Yüzde (%)</option>
                  </select>
                </div>
                {polMajorityMode === 'qualified_percentage' ? (
                  <div>
                    <label className="block font-semibold mb-1 text-[#434655] dark:text-slate-300">Nitelikli Yüzde (%)</label>
                    <input
                      type="number"
                      required
                      min={1}
                      max={100}
                      value={polMajorityPercent}
                      onChange={(e) => setPolMajorityPercent(e.target.value)}
                      placeholder="Örn: 67"
                      className="w-full px-2.5 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 font-mono"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block font-semibold mb-1 text-[#434655] dark:text-slate-300">Çekimser Oy Etkisi</label>
                    <select
                      value={polAbstainPolicy}
                      onChange={(e) => setPolAbstainPolicy(e.target.value as any)}
                      className="w-full px-2.5 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900"
                    >
                      <option value="exclude_from_denominator">Hesaplama Dışı (Yalnız Kabul/Ret)</option>
                      <option value="include_in_denominator">Paydaya Dahil</option>
                    </select>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1 text-[#434655] dark:text-slate-300">Eşitlik Kuralı</label>
                  <select
                    value={polTieBreaker}
                    onChange={(e) => setPolTieBreaker(e.target.value as any)}
                    className="w-full px-2.5 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900"
                  >
                    <option value="defer_for_revote">Yeniden Görüşmeye Ertelenir</option>
                    <option value="reject_on_tie">Öneri Reddedilir</option>
                    <option value="chair_tiebreaker">Kurul Başkanının Oyu Belirleyici</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1 text-[#434655] dark:text-slate-300">Tüzük / Dayanak Notu</label>
                  <input
                    type="text"
                    value={polNote}
                    onChange={(e) => setPolNote(e.target.value)}
                    placeholder="Örn: Yürütme Kurulu İç Yönergesi md. 4"
                    className="w-full px-2.5 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPolicyDrawerOpen(false)}
                  className="px-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 cursor-pointer"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-[#004AC6] hover:bg-[#003EA6] text-white font-semibold cursor-pointer"
                >
                  Oylama Kuralını Kaydet
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {effectiveIsBoardMember && (
              <form
                onSubmit={handleCreateResolution}
                className="lg:col-span-4 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-3 text-xs self-start"
              >
                <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white">Yeni Karar Önerisi</h2>
                <p className="text-[#434655] dark:text-slate-400">
                  Öneri taslak olarak açılır; Kurul oylaması sonuçlandıktan sonra kesinleşmiş karara dönüşür ve görevlere bölünebilir.
                </p>
                <input
                  type="text"
                  value={resTitle}
                  onChange={(e) => setResTitle(e.target.value)}
                  placeholder="Kısa başlık (opsiyonel)"
                  className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                />
                <textarea
                  rows={4}
                  required
                  minLength={10}
                  value={resText}
                  onChange={(e) => setResText(e.target.value)}
                  placeholder="Karar önerisi metnini yazın..."
                  className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                />
                <select
                  value={resUnitId}
                  onChange={(e) => setResUnitId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                >
                  <option value="">Sorumlu koordinatörlük seçin (opsiyonel)</option>
                  {units
                    .filter((u) => u.isActive)
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                </select>
                <input
                  type="date"
                  value={resDeadline}
                  onChange={(e) => setResDeadline(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-[#004AC6] hover:bg-[#003EA6] text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Öneriyi Kaydet
                </button>
              </form>
            )}

            <div className={`${effectiveIsBoardMember ? 'lg:col-span-8' : 'lg:col-span-12'} space-y-3`}>
              {/* Archive filter bar */}
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {[
                  { id: 'all', label: `Tümü (${resolutions.length})` },
                  {
                    id: 'active',
                    label: `Taslak & Oylama (${resolutions.filter((r) => r.status === 'draft' || r.status === 'under_review' || r.votingStatus === 'open').length})`,
                  },
                  { id: 'adopted', label: `Kabul Edilen (${resolutions.filter((r) => r.status === 'adopted').length})` },
                  {
                    id: 'archive',
                    label: `Arşiv (${resolutions.filter((r) => r.status === 'completed' || r.status === 'cancelled').length})`,
                  },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setResFilter(f.id as any)}
                    className={`px-3 py-1.5 rounded-xl font-semibold border cursor-pointer transition-colors ${
                      resFilter === f.id
                        ? 'bg-[#004AC6] text-white border-[#004AC6]'
                        : 'bg-white dark:bg-[#161B22] text-[#434655] dark:text-slate-300 border-[#E8E8E8] dark:border-slate-800'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {filteredResolutions.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161B22] p-10 text-center text-xs text-[#434655] dark:text-slate-400">
                  Bu filtrede kayıtlı Yürütme Kurulu kararı bulunmuyor.
                </div>
              ) : (
                filteredResolutions.map((r) => {
                  const evalData = r.votingEvaluation;
                  const execSum = r.executionSummary || { totalTasks: 0, completedTasks: 0, executionStatus: r.executionStatus || 'not_started', progressPct: 0 };
                  return (
                    <article
                      key={r.id}
                      className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E8E8E8] dark:border-slate-800">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-[#004AC6] dark:text-blue-400 font-semibold">
                            {r.refCode} · {formatIstanbulDate(r.decisionDate)}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                              r.status === 'adopted'
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                : r.status === 'cancelled'
                                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                                  : 'bg-blue-50 dark:bg-blue-950/40 text-[#004AC6] dark:text-blue-300'
                            }`}
                          >
                            Karar: {RESOLUTION_STATUS_LABELS[r.status as ResolutionStatus] || r.status}
                          </span>
                          {r.status === 'adopted' && (
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-[#434655] dark:text-slate-300">
                              {EXECUTION_STATUS_LABELS[execSum.executionStatus] || 'Uygulama'}
                              {execSum.totalTasks > 0 ? ` (${execSum.completedTasks}/${execSum.totalTasks})` : ''}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-xs">
                          {r.deadline && (
                            <span className="font-mono text-[#434655] dark:text-slate-400">
                              Termin: {formatIstanbulDate(r.deadline)}
                            </span>
                          )}
                          {effectiveCanManage && r.status !== 'adopted' && (
                            <select
                              aria-label="Karar durumu"
                              value={r.status}
                              onChange={(e) => void handleResolutionStatus(r.id, e.target.value as ResolutionStatus)}
                              className="px-2 py-1 text-xs bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-lg text-[#1A1C1C] dark:text-slate-100"
                            >
                              {Object.entries(RESOLUTION_STATUS_LABELS).map(([k, v]) => (
                                <option key={k} value={k}>
                                  {v}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>

                      {r.proposalTitle && (
                        <h3 className="font-bold text-sm text-[#1A1C1C] dark:text-white">{r.proposalTitle}</h3>
                      )}
                      <p className="text-sm text-[#1A1C1C] dark:text-slate-100 leading-relaxed">{r.decisionText}</p>
                      <p className="text-xs text-[#434655] dark:text-slate-400">
                        Sorumlu Birim: {r.responsibleUnitName ?? 'Genel Sekreterlik'}
                      </p>

                      {/* Voting Section (Stage 4B) */}
                      <div className="p-3 rounded-xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800 space-y-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                            <span className="font-semibold text-[#1A1C1C] dark:text-white">
                              Oylama:{' '}
                              {r.votingStatus === 'open'
                                ? 'Açık'
                                : r.votingStatus === 'closed'
                                  ? 'Sonuçlandı'
                                  : 'Başlatılmadı'}
                            </span>
                            {evalData && (
                              <span className="text-[#434655] dark:text-slate-400">
                                Kabul {evalData.approveCount} · Ret {evalData.rejectCount} · Çekimser {evalData.abstainCount} (
                                {evalData.totalVotesCast}/{evalData.eligibleMemberCount})
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {effectiveCanManage && r.votingStatus === 'not_started' && r.status !== 'adopted' && (
                              <button
                                type="button"
                                onClick={() => void handleOpenVoting(r.id)}
                                className="px-2.5 py-1 rounded-lg bg-[#004AC6] hover:bg-[#003EA6] text-white font-semibold cursor-pointer"
                              >
                                Oylamayı Aç
                              </button>
                            )}
                            {effectiveCanManage && r.votingStatus === 'open' && (
                              <button
                                type="button"
                                onClick={() => void handleCloseVoting(r.id)}
                                className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold cursor-pointer"
                              >
                                Oylamayı Sonuçlandır
                              </button>
                            )}
                          </div>
                        </div>

                        {r.votingStatus === 'open' && effectiveIsBoardMember && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <span className="text-[11px] text-[#434655] dark:text-slate-400">Oyunuz:</span>
                            {(
                              [
                                { id: 'approve', label: 'Kabul', icon: CheckCircle2, cls: 'emerald' },
                                { id: 'reject', label: 'Ret', icon: XCircle, cls: 'rose' },
                                { id: 'abstain', label: 'Çekimser', icon: MinusCircle, cls: 'slate' },
                              ] as const
                            ).map((opt) => {
                              const Icon = opt.icon;
                              const selected = r.myVote === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => void handleCastVote(r.id, opt.id)}
                                  className={`px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                    selected
                                      ? 'bg-[#004AC6] text-white border-[#004AC6]'
                                      : 'bg-white dark:bg-slate-800 text-[#1A1C1C] dark:text-slate-200 border-[#E8E8E8] dark:border-slate-700 hover:border-[#004AC6]'
                                  }`}
                                >
                                  <Icon className="w-3.5 h-3.5" />
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {r.votes?.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                            {r.votes.map((v: any) => (
                              <span
                                key={v.id}
                                className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-[#E8E8E8] dark:border-slate-700 text-[#434655] dark:text-slate-300"
                              >
                                {v.voterName}: <strong>{VOTE_LABELS[v.vote as BoardVoteChoice]}</strong>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Resolution -> Tasks Execution Section (Stage 4C) */}
                      {r.status === 'adopted' && (
                        <div className="pt-2 border-t border-[#F3F3F3] dark:border-slate-800 space-y-2.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <ListChecks className="w-4 h-4 text-[#004AC6]" />
                              <span className="font-semibold text-[#1A1C1C] dark:text-white">
                                Karar Uygulama Görevleri ({execSum.completedTasks}/{execSum.totalTasks})
                              </span>
                              {execSum.totalTasks > 0 && (
                                <span className="font-mono text-[11px] text-[#004AC6] dark:text-blue-400">
                                  %{execSum.progressPct}
                                </span>
                              )}
                            </div>
                            {effectiveCanManage && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (taskBuilderResId === r.id) {
                                    setTaskBuilderResId(null);
                                  } else {
                                    setTaskBuilderResId(r.id);
                                    setTaskDrafts([
                                      {
                                        title: r.proposalTitle || r.decisionText.slice(0, 80),
                                        unitId: r.responsibleUnitId ? String(r.responsibleUnitId) : '',
                                        assigneeId: '',
                                        dueDate: r.deadline || '',
                                        priority: 'high',
                                      },
                                    ]);
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg bg-[#004AC6]/10 text-[#004AC6] dark:text-blue-300 font-semibold hover:bg-[#004AC6]/20 cursor-pointer"
                              >
                                {taskBuilderResId === r.id ? 'Kapat' : '+ Karardan Görevler Oluştur'}
                              </button>
                            )}
                          </div>

                          {taskBuilderResId === r.id && (
                            <div className="p-3 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 space-y-2">
                              {taskDrafts.map((d, idx) => (
                                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                                  <input
                                    type="text"
                                    value={d.title}
                                    onChange={(e) =>
                                      setTaskDrafts((prev) =>
                                        prev.map((row, i) => (i === idx ? { ...row, title: e.target.value } : row)),
                                      )
                                    }
                                    placeholder={`Görev başlığı #${idx + 1}`}
                                    className="sm:col-span-4 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                                  />
                                  <select
                                    value={d.unitId}
                                    onChange={(e) =>
                                      setTaskDrafts((prev) =>
                                        prev.map((row, i) => (i === idx ? { ...row, unitId: e.target.value } : row)),
                                      )
                                    }
                                    className="sm:col-span-3 px-2 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                                  >
                                    <option value="">Birim</option>
                                    {units
                                      .filter((u) => u.isActive)
                                      .map((u) => (
                                        <option key={u.id} value={u.id}>
                                          {u.name}
                                        </option>
                                      ))}
                                  </select>
                                  <select
                                    value={d.assigneeId}
                                    onChange={(e) =>
                                      setTaskDrafts((prev) =>
                                        prev.map((row, i) => (i === idx ? { ...row, assigneeId: e.target.value } : row)),
                                      )
                                    }
                                    className="sm:col-span-3 px-2 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                                  >
                                    <option value="">Sorumlu Kişi</option>
                                    {users.map((u) => (
                                      <option key={u.id} value={u.id}>
                                        {u.fullName}
                                      </option>
                                    ))}
                                  </select>
                                  <input
                                    type="date"
                                    value={d.dueDate}
                                    onChange={(e) =>
                                      setTaskDrafts((prev) =>
                                        prev.map((row, i) => (i === idx ? { ...row, dueDate: e.target.value } : row)),
                                      )
                                    }
                                    className="sm:col-span-2 px-2 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                                  />
                                </div>
                              ))}
                              <div className="flex items-center justify-between pt-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTaskDrafts((prev) => [
                                      ...prev,
                                      { title: '', unitId: '', assigneeId: '', dueDate: r.deadline || '', priority: 'normal' },
                                    ])
                                  }
                                  className="text-[#004AC6] dark:text-blue-400 font-semibold hover:underline cursor-pointer"
                                >
                                  + Satır Ekle
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleCreateResolutionTasks(r.id)}
                                  className="px-3 py-1.5 rounded-lg bg-[#004AC6] text-white font-semibold cursor-pointer"
                                >
                                  Görevleri Oluştur
                                </button>
                              </div>
                            </div>
                          )}

                          {r.linkedTasks?.length > 0 && (
                            <div className="space-y-1">
                              {r.linkedTasks.map((t: any) => {
                                const done = t.status === 'completed';
                                return (
                                  <div
                                    key={t.id}
                                    className="flex items-center justify-between gap-2 py-1.5 px-2.5 rounded-xl bg-[#F9F9F9] dark:bg-slate-900/60 border border-[#E8E8E8] dark:border-slate-800"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => void handleToggleLinkedTask(t.id, t.status)}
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
                                      <span
                                        className={`truncate ${
                                          done ? 'line-through text-slate-400' : 'text-[#1A1C1C] dark:text-slate-200 font-medium'
                                        }`}
                                      >
                                        <span className="font-mono text-[11px] text-[#434655] dark:text-slate-400 mr-1.5">
                                          {t.code}
                                        </span>
                                        {t.title}
                                      </span>
                                    </button>
                                    <span className="text-[11px] text-[#434655] dark:text-slate-400 shrink-0">
                                      {t.assigneeName || t.unitName || 'Atanmadı'}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {r.revisionHistory?.length > 0 && (
                        <div className="pt-2 border-t border-[#F3F3F3] dark:border-slate-800 space-y-1 text-[11px] font-mono text-[#434655] dark:text-slate-400">
                          {r.revisionHistory.slice(-4).map((rev: any, idx: number) => (
                            <p key={idx}>
                              {rev.date} — {rev.note}
                            </p>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: MEETINGS, MINUTES & MEMBER AGENDA PROPOSALS */}
      {subTab === 'meetings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 space-y-5 self-start">
            {/* Stage 4A: Agenda Proposal submission for ALL active EB members */}
            {effectiveIsBoardMember && (
              <form
                onSubmit={handleSubmitAgendaProposal}
                className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-3 text-xs"
              >
                <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white">Gündem Maddesi Öner</h2>
                <p className="text-[#434655] dark:text-slate-400">
                  Tüm Yürütme Kurulu üyeleri yaklaşan kurul toplantıları için gündem önerisi gönderebilir.
                </p>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={propTitle}
                  onChange={(e) => setPropTitle(e.target.value)}
                  placeholder="Gündem maddesi başlığı"
                  className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                />
                <select
                  value={propMeetingId}
                  onChange={(e) => setPropMeetingId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                >
                  <option value="">Toplantı seçin (opsiyonel)</option>
                  {ebMeetings.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
                <textarea
                  rows={2}
                  value={propDesc}
                  onChange={(e) => setPropDesc(e.target.value)}
                  placeholder="Kısa gerekçe veya bağlam..."
                  className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="w-full py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white font-semibold cursor-pointer"
                >
                  Öneriyi Gönder
                </button>
              </form>
            )}

            {effectiveCanManage && (
              <form
                onSubmit={handleCreateMeeting}
                className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white">Toplantı Planla</h2>
                  <span className="text-[10px] font-mono text-[#004AC6] dark:text-blue-400">2. &amp; 4. Pazartesi</span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {MEETING_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.label}
                      type="button"
                      onClick={() => {
                        setMeetTitle(tpl.label);
                        setMeetDuration(tpl.duration);
                        setMeetAgenda(tpl.agenda.join('\n'));
                      }}
                      className="px-2 py-1 rounded-lg bg-[#F3F3F3] dark:bg-slate-800 text-[11px] font-medium text-[#434655] dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                    >
                      Şablon: {tpl.label.split(' ')[0]}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  required
                  value={meetTitle}
                  onChange={(e) => setMeetTitle(e.target.value)}
                  placeholder="Toplantı başlığı"
                  className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="datetime-local"
                    required
                    value={meetDate}
                    onChange={(e) => setMeetDate(e.target.value)}
                    className="w-full px-2.5 py-2 font-mono bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                  />
                  <input
                    type="number"
                    min={15}
                    max={240}
                    value={meetDuration}
                    onChange={(e) => setMeetDuration(Number(e.target.value) || 60)}
                    placeholder="Süre (dk)"
                    className="w-full px-2.5 py-2 font-mono bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={meetRecurrence}
                    onChange={(e) => setMeetRecurrence(e.target.value as any)}
                    className="px-2.5 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                  >
                    <option value="2nd_4th_monday">Her ayın 2. ve 4. Pazartesi</option>
                    <option value="weekly">Haftalık Tekrar</option>
                    <option value="none">Tek Seferlik</option>
                  </select>
                  <input
                    type="time"
                    value={meetConfiguredTime}
                    onChange={(e) => setMeetConfiguredTime(e.target.value)}
                    aria-label="Yapılandırılabilir toplantı saati"
                    className="px-2.5 py-2 font-mono bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                  />
                </div>
                <input
                  type="text"
                  value={meetLocation}
                  onChange={(e) => setMeetLocation(e.target.value)}
                  placeholder="Konum veya salon"
                  className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                />
                <input
                  type="url"
                  value={meetGoogleMeetUrl}
                  onChange={(e) => setMeetGoogleMeetUrl(e.target.value)}
                  placeholder="Google Meet bağlantısı (https://meet.google.com/...)"
                  className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                />
                <input
                  type="url"
                  value={meetGoogleDocsUrl}
                  onChange={(e) => setMeetGoogleDocsUrl(e.target.value)}
                  placeholder="Google Docs tutanak bağlantısı (https://docs.google.com/...)"
                  className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                />
                <textarea
                  rows={4}
                  value={meetAgenda}
                  onChange={(e) => setMeetAgenda(e.target.value)}
                  placeholder="Gündem maddeleri (her satıra bir madde)"
                  className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-[#004AC6] hover:bg-[#003EA6] text-white font-semibold cursor-pointer"
                >
                  Toplantıyı Oluştur
                </button>
              </form>
            )}
          </div>

          <div className="lg:col-span-8 space-y-4">
            {/* Pending / Recent Agenda Proposals */}
            {agendaProposals.length > 0 && (
              <div className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#434655] dark:text-slate-400">
                  Kurul Üyesi Gündem Önerileri ({agendaProposals.length})
                </h3>
                <div className="divide-y divide-[#F3F3F3] dark:divide-slate-800">
                  {agendaProposals.map((p) => (
                    <div key={p.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#1A1C1C] dark:text-white">{p.title}</p>
                        <p className="text-[11px] text-[#434655] dark:text-slate-400">
                          Öneren: {p.proposerName}
                          {p.meetingTitle ? ` · ${p.meetingTitle}` : ''}
                          {p.description ? ` — ${p.description}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {(p.status === 'proposed' || p.status === 'submitted') && effectiveCanManage ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void handleReviewProposal(p.id, 'accepted', p.meetingId || ebMeetings[0]?.id || null)
                              }
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                            >
                              Gündeme Al
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleReviewProposal(p.id, 'deferred', p.meetingId)}
                              className="px-2 py-1 rounded-lg border border-[#E8E8E8] dark:border-slate-700 cursor-pointer"
                            >
                              Ertele
                            </button>
                          </>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md bg-[#F3F3F3] dark:bg-slate-800 text-[11px] font-semibold">
                            {p.status === 'accepted'
                              ? 'Gündeme Alındı'
                              : p.status === 'deferred'
                                ? 'Ertelendi'
                                : p.status === 'rejected'
                                  ? 'Reddedildi'
                                  : 'İncelemede'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {meetings.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161B22] p-10 text-center text-xs text-[#434655] dark:text-slate-400">
                Planlanmış toplantı bulunmuyor.
              </div>
            ) : (
              meetings.map((m) => (
                <div
                  key={m.id}
                  className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#E8E8E8] dark:border-slate-800">
                    <div>
                      <p className="font-mono text-[11px] uppercase text-[#434655] dark:text-slate-400">
                        {m.meetingType === 'executive_board'
                          ? 'Yürütme Kurulu'
                          : m.unitName ?? 'Birim Toplantısı'}{' '}
                        · {m.location || 'İstanbul'}
                        {m.durationMinutes ? ` · ${m.durationMinutes} dk` : ''}
                      </p>
                      <h3 className="font-bold text-lg text-[#1A1C1C] dark:text-white mt-0.5">{m.title}</h3>
                      {m.recurrenceRule && (
                        <p className="inline-flex items-center gap-1 text-[11px] text-[#004AC6] dark:text-blue-400 mt-1">
                          <Clock className="w-3 h-3" /> {m.recurrenceRule}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-xs tabular-nums text-[#004AC6] dark:text-blue-400 font-semibold">
                        {formatIstanbulDate(m.scheduledAt, true)}
                      </span>
                      {effectiveCanManage && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMeetingId(editingMeetingId === m.id ? null : m.id);
                            setEditMinutes(m.minutesText || '');
                            setEditDecisions(m.decisionsSummary || '');
                            setEditMeetUrl(m.googleMeetUrl || '');
                            setEditDocsUrl(m.googleDocUrl || '');
                          }}
                          className="p-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
                          title="Tutanak ve bağlantıları düzenle"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {isExec && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteMeeting(m.id)}
                          className="p-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title="Toplantıyı sil"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {(m.googleMeetUrl || m.googleDocUrl) && (
                    <div className="flex flex-wrap gap-2 text-xs">
                      {m.googleMeetUrl && (
                        <a
                          href={m.googleMeetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 font-semibold hover:underline"
                        >
                          <Video className="w-3.5 h-3.5" /> Google Meet ile Katıl
                        </a>
                      )}
                      {m.googleDocUrl && (
                        <a
                          href={m.googleDocUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-[#004AC6] dark:text-blue-300 font-semibold hover:underline"
                        >
                          <FileText className="w-3.5 h-3.5" /> Google Docs Tutanağı
                        </a>
                      )}
                    </div>
                  )}

                  {m.agenda?.length > 0 && (
                    <div>
                      <p className="text-[11px] font-mono uppercase tracking-wider text-[#434655] dark:text-slate-400 mb-2">
                        Gündem Maddeleri (Sorumlu &amp; Tarih ile Göreve Dönüştür)
                      </p>
                      <div className="divide-y divide-[#F3F3F3] dark:divide-slate-800">
                        {m.agenda.map((item: string, idx: number) => {
                          const itemKey = `${m.id}-${idx}`;
                          const isOpen = convertingKey === itemKey;
                          return (
                            <div key={idx} className="py-2 space-y-2 text-xs">
                              <div className="flex items-center justify-between gap-3">
                                <span className="text-[#1A1C1C] dark:text-slate-200">
                                  <span className="font-mono text-[#434655] dark:text-slate-400 mr-2">0{idx + 1}</span>
                                  {item}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isOpen) {
                                      setConvertingKey(null);
                                    } else {
                                      setConvertingKey(itemKey);
                                      setActionAssigneeId(String(currentUser.id));
                                      setActionDueDate('');
                                      setActionProjectId('');
                                      setActionEventId('');
                                    }
                                  }}
                                  className="text-[11px] font-semibold text-[#004AC6] dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                                >
                                  {isOpen ? 'Kapat' : '+ Göreve Dönüştür'}
                                </button>
                              </div>
                              {isOpen && (
                                <div className="p-2.5 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                                  <select
                                    aria-label="Sorumlu kişi"
                                    value={actionAssigneeId}
                                    onChange={(e) => setActionAssigneeId(e.target.value)}
                                    className="px-2 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]"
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
                                    value={actionDueDate}
                                    onChange={(e) => setActionDueDate(e.target.value)}
                                    className="px-2 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                                  />
                                  <select
                                    aria-label="İlgili proje"
                                    value={actionProjectId}
                                    onChange={(e) => setActionProjectId(e.target.value)}
                                    className="px-2 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]"
                                  >
                                    <option value="">Proje (opsiyonel)</option>
                                    {projects.map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.title}
                                      </option>
                                    ))}
                                  </select>
                                  <select
                                    aria-label="İlgili etkinlik"
                                    value={actionEventId}
                                    onChange={(e) => setActionEventId(e.target.value)}
                                    className="px-2 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]"
                                  >
                                    <option value="">Etkinlik (opsiyonel)</option>
                                    {eventsList.map((ev) => (
                                      <option key={ev.id} value={ev.id}>
                                        {ev.title}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() => void handleConvertAgendaToTask(m.id, item)}
                                    className="px-3 py-1.5 rounded-lg bg-[#004AC6] hover:bg-[#003EA6] text-white font-semibold text-[11px] cursor-pointer"
                                  >
                                    Görevi Aç
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {(m.linkedTasks?.length ?? 0) > 0 && (
                    <div className="pt-2 border-t border-[#F3F3F3] dark:border-slate-800 space-y-1.5">
                      <p className="text-[11px] font-mono uppercase tracking-wider text-[#434655] dark:text-slate-400">
                        Toplantıdan Oluşturulan Görevler ({m.linkedTasks.length})
                      </p>
                      <div className="space-y-1">
                        {m.linkedTasks.map((t: any) => {
                          const done = t.status === 'completed';
                          return (
                            <div
                              key={t.id}
                              className="flex items-center justify-between gap-2 py-1.5 px-2.5 rounded-xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800 text-xs"
                            >
                              <button
                                type="button"
                                onClick={() => void handleToggleLinkedTask(t.id, t.status)}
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
                                <span
                                  className={`truncate ${done ? 'line-through text-slate-400' : 'text-[#1A1C1C] dark:text-slate-200 font-medium'}`}
                                >
                                  <span className="font-mono text-[11px] text-[#434655] dark:text-slate-400 mr-1.5">
                                    {t.code}
                                  </span>
                                  {t.title}
                                </span>
                              </button>
                              <span
                                className={`text-[11px] shrink-0 ${done ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#004AC6] dark:text-blue-400'}`}
                              >
                                {done ? 'Tamamlandı' : t.status === 'in_progress' ? 'Devam Ediyor' : 'Planlandı'}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {editingMeetingId === m.id ? (
                    <div className="pt-3 border-t border-[#E8E8E8] dark:border-slate-800 space-y-2.5 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="url"
                          value={editMeetUrl}
                          onChange={(e) => setEditMeetUrl(e.target.value)}
                          placeholder="Google Meet URL"
                          className="px-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-[#1A1C1C] dark:text-slate-100"
                        />
                        <input
                          type="url"
                          value={editDocsUrl}
                          onChange={(e) => setEditDocsUrl(e.target.value)}
                          placeholder="Google Docs Tutanak URL"
                          className="px-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-[#1A1C1C] dark:text-slate-100"
                        />
                      </div>
                      <textarea
                        rows={3}
                        value={editMinutes}
                        onChange={(e) => setEditMinutes(e.target.value)}
                        placeholder="Toplantı tutanağı..."
                        className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-[#1A1C1C] dark:text-slate-100"
                      />
                      <textarea
                        rows={2}
                        value={editDecisions}
                        onChange={(e) => setEditDecisions(e.target.value)}
                        placeholder="Alınan kararlar özeti..."
                        className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-[#1A1C1C] dark:text-slate-100"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingMeetingId(null)}
                          className="px-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 text-[#434655] dark:text-slate-300 cursor-pointer"
                        >
                          İptal
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSaveMeetingDetails(m.id)}
                          className="px-3.5 py-1.5 rounded-xl bg-[#004AC6] text-white font-semibold cursor-pointer"
                        >
                          Tutanağı Kaydet
                        </button>
                      </div>
                    </div>
                  ) : (
                    (m.minutesText || m.decisionsSummary) && (
                      <div className="pt-3 border-t border-[#F3F3F3] dark:border-slate-800 space-y-1.5 text-xs text-[#434655] dark:text-slate-300">
                        {m.minutesText && (
                          <p>
                            <strong className="text-[#1A1C1C] dark:text-white">Tutanak Notu:</strong> {m.minutesText}
                          </p>
                        )}
                        {m.decisionsSummary && (
                          <p>
                            <strong className="text-[#1A1C1C] dark:text-white">Karar Özeti:</strong> {m.decisionsSummary}
                          </p>
                        )}
                      </div>
                    )
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: DYNAMIC EXECUTIVE BOARD COMPOSITION */}
      {subTab === 'board' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                Yürütme Kurulu Üyeleri ve Başkanlık
              </h2>
              <p className="text-xs text-[#434655] dark:text-slate-400 mt-1">{boardRule}</p>
            </div>
            {boardChair && (
              <div className="px-3.5 py-2 rounded-xl bg-[#004AC6]/10 text-[#004AC6] dark:text-blue-300 text-xs font-semibold shrink-0">
                Kurul Başkanı: {boardChair.fullName}
              </div>
            )}
          </div>

          {boardMembers.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161B22] p-10 text-center text-xs text-[#434655] dark:text-slate-400">
              Aktif Yürütme Kurulu üyesi bulunmamaktadır.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {boardMembers.map((bm) => (
                <button
                  key={`${bm.userId}-${bm.unitId ?? 'seat'}`}
                  type="button"
                  onClick={() => onNavigatePath?.(`/members/${bm.userId}`)}
                  className="text-left rounded-2xl border border-[#E8E8E8] dark:border-slate-800 hover:border-[#004AC6] bg-white dark:bg-[#161B22] p-5 transition-colors cursor-pointer space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar
                        fullName={bm.fullName}
                        size="md"
                        tone={
                          bm.globalRole === 'general_artistic_director'
                            ? 'crimson'
                            : bm.globalRole === 'secretary_general'
                              ? 'navy'
                              : 'blue'
                        }
                      />
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-[#1A1C1C] dark:text-white truncate">{bm.fullName}</p>
                        <p className="text-xs text-[#434655] dark:text-slate-400 truncate">{bm.boardRole}</p>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F3F3F3] dark:border-slate-800">
                    <RoleBadge
                      globalRole={bm.globalRole}
                      isCoordinator={Boolean(bm.unitName)}
                      roleLabel={bm.unitName ? `${bm.unitName}` : bm.boardRole}
                    />
                    {bm.email && <span className="font-mono text-[11px] text-[#434655] dark:text-slate-400">{bm.email}</span>}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: EXECUTIVE REQUESTS (Exec only) */}
      {subTab === 'requests' && isExec && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateRequest}
            className="lg:col-span-4 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-3 text-xs self-start"
          >
            <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white">Yeni Yönetim Talebi</h2>
            <input
              type="text"
              required
              value={reqTitle}
              onChange={(e) => setReqTitle(e.target.value)}
              placeholder="Talep başlığı"
              className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
            />
            <textarea
              rows={3}
              value={reqDesc}
              onChange={(e) => setReqDesc(e.target.value)}
              placeholder="Detaylı açıklama..."
              className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={reqPriority}
                onChange={(e) => setReqPriority(e.target.value)}
                className="px-2.5 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
              >
                <option value="normal">Normal</option>
                <option value="high">Yüksek</option>
                <option value="critical">Kritik</option>
              </select>
              <input
                type="date"
                value={reqDueDate}
                onChange={(e) => setReqDueDate(e.target.value)}
                className="px-2.5 py-2 font-mono bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#004AC6] hover:bg-[#003EA6] text-white font-semibold cursor-pointer"
            >
              Talebi Kaydet
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            {requests.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161B22] p-10 text-center text-xs text-[#434655] dark:text-slate-400">
                Kayıtlı yönetim talebi bulunmuyor.
              </div>
            ) : (
              requests.map((rq) => (
                <div
                  key={rq.id}
                  className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="font-bold text-sm text-[#1A1C1C] dark:text-white">{rq.title}</p>
                    {rq.description && <p className="text-[#434655] dark:text-slate-400 mt-1">{rq.description}</p>}
                  </div>
                  <select
                    value={rq.status}
                    onChange={(e) => void handleUpdateRequestStatus(rq.id, e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900"
                  >
                    <option value="open">Açık</option>
                    <option value="in_progress">İşlemde</option>
                    <option value="completed">Tamamlandı</option>
                  </select>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
