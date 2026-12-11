import React, { useEffect, useState } from 'react';
import {
  Scale,
  Calendar,
  ClipboardList,
  Plus,
  CheckCircle2,
  Users,
  Video,
  FileText,
  Trash2,
  Edit3,
  Clock,
} from 'lucide-react';
import { apiRequest, formatIstanbulDate } from '../lib/api.ts';
import {
  RESOLUTION_STATUS_LABELS,
  type ResolutionStatus,
  type UnitRecord,
  type UserSummary,
} from '../domain/types.ts';
import { RoleBadge, UserAvatar } from './ui/CmpUi.tsx';

interface SecretariatWorkspaceProps {
  currentUser: UserSummary;
  units: UnitRecord[];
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

export function SecretariatWorkspace({
  currentUser,
  units,
  onTaskCreated,
  onNavigatePath,
}: SecretariatWorkspaceProps) {
  const [subTab, setSubTab] = useState<'resolutions' | 'meetings' | 'board' | 'requests'>('resolutions');
  const [meetings, setMeetings] = useState<any[]>([]);
  const [resolutions, setResolutions] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [boardMembers, setBoardMembers] = useState<BoardMemberItem[]>([]);
  const [boardRule, setBoardRule] = useState<string>('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Resolution form
  const [resText, setResText] = useState('');
  const [resUnitId, setResUnitId] = useState('');
  const [resDeadline, setResDeadline] = useState('');

  // Meeting form (never pre-fill fabricated meeting hour; user configures explicitly)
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

  async function loadAll() {
    setError(null);
    const [m, r, er, bm] = await Promise.all([
      apiRequest<{ meetings: any[] } | any[]>('/meetings').catch(() => ({ meetings: [] })),
      apiRequest<{ resolutions: any[] } | any[]>('/resolutions').catch(() => ({ resolutions: [] })),
      isExec
        ? apiRequest<{ requests: any[] } | any[]>('/executive-requests').catch(() => ({ requests: [] }))
        : Promise.resolve({ requests: [] }),
      apiRequest<{ chair: BoardMemberItem | null; members: BoardMemberItem[]; governanceRule?: string }>(
        '/secretariat/board-members',
      ).catch(() => ({ chair: null, members: [], governanceRule: '' })),
    ]);
    setMeetings(Array.isArray(m) ? m : m.meetings ?? []);
    setResolutions(Array.isArray(r) ? r : r.resolutions ?? []);
    setRequests(Array.isArray(er) ? er : er.requests ?? []);
    setBoardMembers(bm.members || []);
    setBoardRule(
      bm.governanceRule ||
        'Yürütme Kurulu, Genel Sekreter başkanlığında tüm aktif Birim Koordinatörlerinden oluşur (otomatik dinamik senkronizasyon).',
    );
  }

  useEffect(() => {
    void loadAll();
  }, [isExec]);

  async function handleCreateResolution(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      await apiRequest('/resolutions', {
        method: 'POST',
        body: {
          decisionText: resText,
          responsibleUnitId: resUnitId ? Number(resUnitId) : null,
          deadline: resDeadline || null,
          status: 'adopted',
        },
      });
      setResText('');
      setResDeadline('');
      await loadAll();
      setMessage('Yeni Yürütme Kurulu kararı benzersiz referans koduyla kaydedildi.');
    } catch (err: any) {
      setError(err?.message || 'Karar kaydedilemedi.');
    }
  }

  async function handleResolutionStatus(id: number, status: ResolutionStatus) {
    await apiRequest(`/resolutions/${id}`, {
      method: 'PATCH',
      body: { status, note: `Durum "${RESOLUTION_STATUS_LABELS[status]}" olarak güncellendi.` },
    });
    await loadAll();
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
          meetingType: isExec ? 'executive_board' : 'unit',
          scheduledAt: meetDate,
          durationMinutes: meetDuration,
          recurrenceRule: recurrenceLabel,
          location: meetLocation,
          googleMeetUrl: meetGoogleMeetUrl.trim() || null,
          googleDocsUrl: meetGoogleDocsUrl.trim() || null,
          attendeeIds: boardMembers.map((b) => b.userId),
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
          googleMeetUrl: editMeetUrl.trim() || null,
          googleDocsUrl: editDocsUrl.trim() || null,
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
          assigneeId: currentUser.id,
        },
      });
      setMessage(`"${agendaItem}" maddesi kurumsal görev olarak oluşturuldu${res.code ? ` (${res.code})` : ''}.`);
      onTaskCreated?.();
    } catch (err: any) {
      setError(err?.message || 'Görev oluşturulamadı.');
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

  return (
    <div className="space-y-6 cmp-enter">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-[#E8E8E8] dark:border-slate-800">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#434655] dark:text-slate-400">
            GENEL SEKRETERLİK · YÜRÜTME KURULU
          </p>
          <h1 className="font-bold text-2xl sm:text-3xl tracking-tight text-[#1A1C1C] dark:text-white mt-1">
            Yürütme Kurulu ve Kurumsal Kararlar
          </h1>
          <p className="text-xs sm:text-sm text-[#434655] dark:text-slate-400 mt-1">
            Dinamik Yürütme Kurulu bileşimi, her ayın 2. ve 4. Pazartesi toplantıları, Google Meet/Docs tutanakları ve karar defteri
          </p>
        </div>

        <div className="inline-flex flex-wrap border border-[#E8E8E8] dark:border-slate-700 rounded-xl overflow-hidden bg-white dark:bg-[#161B22] self-start lg:self-auto">
          {[
            { id: 'resolutions', label: 'Karar Defteri', icon: Scale },
            { id: 'meetings', label: 'Toplantılar & Tutanaklar', icon: Calendar },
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
        <div className="p-3.5 text-xs border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 rounded-xl">
          {error}
        </div>
      )}

      {/* TAB 1: RESOLUTIONS */}
      {subTab === 'resolutions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {isExec && (
            <form
              onSubmit={handleCreateResolution}
              className="lg:col-span-4 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-3 text-xs self-start"
            >
              <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white">Yeni Yürütme Kurulu Kararı</h2>
              <p className="text-[#434655] dark:text-slate-400">
                Kabul edilen karar metni sessizce değiştirilemez; her durum geçişi revizyon tarihçesine işlenir.
              </p>
              <textarea
                rows={4}
                required
                minLength={10}
                value={resText}
                onChange={(e) => setResText(e.target.value)}
                placeholder="Resmî karar metnini yazın..."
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
                <Plus className="w-3.5 h-3.5" /> Kararı Kaydet
              </button>
            </form>
          )}

          <div className={`${isExec ? 'lg:col-span-8' : 'lg:col-span-12'} space-y-3`}>
            {resolutions.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161B22] p-10 text-center text-xs text-[#434655] dark:text-slate-400">
                Henüz kayıtlı Yürütme Kurulu kararı bulunmuyor.
              </div>
            ) : (
              resolutions.map((r) => (
                <article
                  key={r.id}
                  className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E8E8E8] dark:border-slate-800">
                    <span className="font-mono text-xs text-[#004AC6] dark:text-blue-400 font-semibold">
                      {r.refCode} · {formatIstanbulDate(r.decisionDate)}
                    </span>
                    <div className="flex items-center gap-2 text-xs">
                      {r.deadline && (
                        <span className="font-mono text-[#434655] dark:text-slate-400">
                          Termin: {formatIstanbulDate(r.deadline)}
                        </span>
                      )}
                      {isExec ? (
                        <select
                          value={r.status}
                          onChange={(e) => handleResolutionStatus(r.id, e.target.value as ResolutionStatus)}
                          className="px-2.5 py-1 text-xs bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-lg text-[#1A1C1C] dark:text-slate-100"
                        >
                          {Object.entries(RESOLUTION_STATUS_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="font-mono text-[#1A1C1C] dark:text-slate-200">
                          {RESOLUTION_STATUS_LABELS[r.status as ResolutionStatus]}
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="text-sm text-[#1A1C1C] dark:text-slate-100 mt-3 leading-relaxed">
                    {r.decisionText}
                  </p>
                  <p className="text-xs text-[#434655] dark:text-slate-400 mt-2">
                    Sorumlu Birim: {r.responsibleUnitName ?? 'Genel Sekreterlik'}
                  </p>
                  {r.revisionHistory?.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-[#F3F3F3] dark:border-slate-800 space-y-1 text-[11px] font-mono text-[#434655] dark:text-slate-400">
                      {r.revisionHistory.map((rev: any, idx: number) => (
                        <p key={idx}>
                          {rev.date} — {rev.note}
                        </p>
                      ))}
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: MEETINGS & MINUTES */}
      {subTab === 'meetings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateMeeting}
            className="lg:col-span-4 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-3 text-xs self-start"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white">Toplantı Planla</h2>
              <span className="text-[10px] font-mono text-[#004AC6] dark:text-blue-400">2. & 4. Pazartesi</span>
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
                title="Yapılandırılabilir sabit saat (opsiyonel)"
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

          <div className="lg:col-span-8 space-y-4">
            {meetings.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161B22] p-10 text-center text-xs text-[#434655] dark:text-slate-400">
                Planlanmış toplantı bulunmuyor. Soldaki formdan yeni Yürütme Kurulu veya birim toplantısı oluşturabilirsiniz.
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
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMeetingId(editingMeetingId === m.id ? null : m.id);
                          setEditMinutes(m.minutesText || '');
                          setEditDecisions(m.decisionsSummary || '');
                          setEditMeetUrl(m.googleMeetUrl || '');
                          setEditDocsUrl(m.googleDocsUrl || '');
                        }}
                        className="p-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
                        title="Tutanak ve bağlantıları düzenle"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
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

                  {/* Meet & Docs quick links */}
                  {(m.googleMeetUrl || m.googleDocsUrl) && (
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
                      {m.googleDocsUrl && (
                        <a
                          href={m.googleDocsUrl}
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
                        Gündem Maddeleri (Tek Tıkla Göreve Dönüştür)
                      </p>
                      <div className="divide-y divide-[#F3F3F3] dark:divide-slate-800">
                        {m.agenda.map((item: string, idx: number) => (
                          <div key={idx} className="py-2 flex items-center justify-between gap-3 text-xs">
                            <span className="text-[#1A1C1C] dark:text-slate-200">
                              <span className="font-mono text-[#434655] dark:text-slate-400 mr-2">
                                0{idx + 1}
                              </span>
                              {item}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleConvertAgendaToTask(m.id, item)}
                              className="text-[11px] font-semibold text-[#004AC6] dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                            >
                              + Göreve Dönüştür
                            </button>
                          </div>
                        ))}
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
                            <strong className="text-[#1A1C1C] dark:text-white">Tutanak Notu:</strong>{' '}
                            {m.minutesText}
                          </p>
                        )}
                        {m.decisionsSummary && (
                          <p>
                            <strong className="text-[#1A1C1C] dark:text-white">Karar Özeti:</strong>{' '}
                            {m.decisionsSummary}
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
          <div className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5">
            <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">
              Dinamik Yürütme Kurulu Üyeleri
            </h2>
            <p className="text-xs text-[#434655] dark:text-slate-400 mt-1">{boardRule}</p>
          </div>

          {boardMembers.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161B22] p-10 text-center text-xs text-[#434655] dark:text-slate-400">
              Aktif Genel Sekreter veya Birim Koordinatörü ataması yapıldığında Yürütme Kurulu listesi otomatik oluşur.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {boardMembers.map((bm) => (
                <button
                  key={`${bm.userId}-${bm.unitId ?? 'chair'}`}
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
                        <p className="font-bold text-sm text-[#1A1C1C] dark:text-white truncate">
                          {bm.fullName}
                        </p>
                        <p className="text-xs text-[#434655] dark:text-slate-400 truncate">
                          {bm.boardRole}
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F3F3F3] dark:border-slate-800">
                    <RoleBadge
                      globalRole={bm.globalRole}
                      isCoordinator={Boolean(bm.unitName)}
                      roleLabel={bm.unitName ? `${bm.unitName.replace(' Koordinatörlüğü', '')} Koor.` : undefined}
                    />
                    <span className="text-[11px] font-semibold text-[#004AC6] dark:text-blue-400">
                      Profil →
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: EXECUTIVE REQUESTS */}
      {subTab === 'requests' && isExec && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateRequest}
            className="lg:col-span-4 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-3 text-xs self-start"
          >
            <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white">Yeni Yönetim Talebi</h2>
            <p className="text-[#434655] dark:text-slate-400">
              Genel Sanat Yönetmeni ile Genel Sekreterlik arasındaki idari koordinasyon taleplerini takip eder.
            </p>
            <input
              type="text"
              required
              value={reqTitle}
              onChange={(e) => setReqTitle(e.target.value)}
              placeholder="Talep başlığı"
              className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
            />
            <textarea
              rows={3}
              value={reqDesc}
              onChange={(e) => setReqDesc(e.target.value)}
              placeholder="Ayrıntılar ve beklenen çıktı"
              className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={reqPriority}
                onChange={(e) => setReqPriority(e.target.value)}
                className="px-2.5 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
              >
                <option value="normal">Normal</option>
                <option value="high">Yüksek</option>
                <option value="critical">Kritik</option>
              </select>
              <input
                type="date"
                value={reqDueDate}
                onChange={(e) => setReqDueDate(e.target.value)}
                className="px-2.5 py-2 font-mono bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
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
            {requests.map((req) => (
              <div
                key={req.id}
                className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
              >
                <div>
                  <p className="font-mono text-[11px] text-[#434655] dark:text-slate-400">
                    Talep Eden: {req.requestedByName}{' '}
                    {req.dueDate ? `· Termin: ${formatIstanbulDate(req.dueDate)}` : ''}
                  </p>
                  <h3 className="text-sm font-semibold text-[#1A1C1C] dark:text-white mt-1">{req.title}</h3>
                  {req.description && (
                    <p className="text-xs text-[#434655] dark:text-slate-400 mt-1">{req.description}</p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {req.status === 'completed' ? (
                    <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="w-4 h-4" /> Tamamlandı
                    </span>
                  ) : (
                    <select
                      value={req.status}
                      onChange={(e) => handleUpdateRequestStatus(req.id, e.target.value)}
                      className="px-2.5 py-1 text-xs bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-lg text-[#1A1C1C] dark:text-slate-100"
                    >
                      <option value="open">Açık</option>
                      <option value="in_progress">İşlemde</option>
                      <option value="waiting">Yanıt Bekleniyor</option>
                      <option value="completed">Tamamlandı</option>
                    </select>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
