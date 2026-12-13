import React, { useEffect, useState, useCallback } from 'react';
import {
  Megaphone,
  Calendar,
  FileText,
  Award,
  Sparkles,
  Pin,
  Check,
  Plus,
  ShieldAlert,
  Mail,
  Send,
  Upload,
  Download,
  Edit3,
  History,
  ExternalLink,
  Trash2,
  Search,
  Copy,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
} from 'lucide-react';
import {
  apiRequest,
  downloadAuthenticatedFile,
  formatFileSize,
  formatIstanbulDate,
  readFileAsBase64,
} from '../lib/api.ts';
import {
  AI_PERSONA_LABELS,
  type AiPersonaKey,
  type UnitRecord,
  type UserSummary,
} from '../domain/types.ts';
import {
  PageHeader,
  PrimaryButton,
  RecognitionBadgeEmblem,
  SecondaryButton,
  StatusBadge,
  SurfaceCard,
} from './ui/CmpUi.tsx';

interface SharedModuleProps {
  mode: 'announcements' | 'calendar' | 'documents' | 'recognition' | 'intelligence' | 'audit';
  currentUser: UserSummary;
  units: UnitRecord[];
  users: UserSummary[];
  systemStatus: {
    googleWorkspaceConfigured: boolean;
    hostingerMailConfigured: boolean;
    aiConfigured: boolean;
  };
  onNavigatePath?: (path: string) => void;
}

export function SharedModulesWorkspace({
  mode,
  currentUser,
  units,
  users,
  systemStatus,
  onNavigatePath,
}: SharedModuleProps) {
  const [items, setItems] = useState<any[]>([]);
  const [badgeData, setBadgeData] = useState<{ badges: any[]; myBadges: any[]; recentAwards: any[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Forms
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [unitId, setUnitId] = useState('');
  const [extraA, setExtraA] = useState('');
  const [extraB, setExtraB] = useState('');
  const [accessLevel, setAccessLevel] = useState<'organization' | 'unit' | 'executive' | 'hr_confidential'>('organization');
  const [flagA, setFlagA] = useState(false);
  const [flagB, setFlagB] = useState(false);
  const [docFile, setDocFile] = useState<{ fileName: string; mimeType: string; contentBase64: string; size: number } | null>(null);
  const [docGoogleDriveUrl, setDocGoogleDriveUrl] = useState('');
  const [docDropActive, setDocDropActive] = useState(false);
  const [draggingDocId, setDraggingDocId] = useState<number | null>(null);

  // Announcement inline edit + revision history (v2.6.0)
  const [editingAnnId, setEditingAnnId] = useState<number | null>(null);
  const [editAnnTitle, setEditAnnTitle] = useState('');
  const [editAnnBody, setEditAnnBody] = useState('');
  const [editAnnNote, setEditAnnNote] = useState('');
  const [annRevisionsTarget, setAnnRevisionsTarget] = useState<number | null>(null);
  const [annRevisions, setAnnRevisions] = useState<any[]>([]);

  // Badge award & Custom SVG Badge Designer (v2.6.0)
  const [awardUserId, setAwardUserId] = useState('');
  const [awardBadgeId, setAwardBadgeId] = useState('');
  const [awardReason, setAwardReason] = useState('');
  const [newBadgeName, setNewBadgeName] = useState('');
  const [newBadgeDesc, setNewBadgeDesc] = useState('');
  const [newBadgeCategory, setNewBadgeCategory] = useState('sanat');
  const [newBadgeIcon, setNewBadgeIcon] = useState('music_note');
  const [newBadgeColor, setNewBadgeColor] = useState('#004AC6');
  const [newBadgeTier, setNewBadgeTier] = useState<'gold' | 'silver' | 'crimson' | 'cobalt' | 'emerald'>('cobalt');

  // AI state (10 institutional personas + Stage 11 live RBAC quick brief)
  const [persona, setPersona] = useState<AiPersonaKey>('executive_briefing');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiResult, setAiResult] = useState<{
    personaLabel?: string;
    persona?: string;
    provider: string;
    model: string;
    output?: string;
    response?: string;
    sources: { type: string; code?: string; id?: string; title?: string; label?: string; path?: string }[];
  } | null>(null);
  const [aiProviderStatus, setAiProviderStatus] = useState<{ provider?: string; activeProvider?: string; model: string; configured: boolean } | null>(null);
  const [quickBrief, setQuickBrief] = useState<{
    generatedAt: string;
    sections: {
      id: string;
      question: string;
      summary: string;
      count: number;
      restricted?: boolean;
      items: { code: string; title: string; meta: string; path: string }[];
    }[];
  } | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiCopied, setAiCopied] = useState(false);

  // Audit filter & expandable detail state
  const [auditQuery, setAuditQuery] = useState('');
  const [auditCategory, setAuditCategory] = useState<'all' | 'users' | 'governance' | 'auth' | 'content'>('all');
  const [expandedAuditId, setExpandedAuditId] = useState<number | null>(null);

  const isExec =
    currentUser.globalRole === 'general_artistic_director' ||
    currentUser.globalRole === 'secretary_general';

  const loadModeData = useCallback(async () => {
    setActionError(null);
    if (mode === 'intelligence') {
      apiRequest<{ status: { provider: string; model: string; configured: boolean } }>('/ai/status')
        .then((res) => setAiProviderStatus(res.status))
        .catch(() => {});
      return;
    }
    setLoading(true);
    try {
      if (mode === 'announcements') {
        const res = await apiRequest<{ announcements: any[] } | any[]>('/announcements');
        setItems(Array.isArray(res) ? res : res.announcements ?? []);
      } else if (mode === 'calendar') {
        const res = await apiRequest<{ events: any[] } | any[]>('/calendar');
        setItems(Array.isArray(res) ? res : res.events ?? []);
      } else if (mode === 'documents') {
        const res = await apiRequest<{ documents: any[] } | any[]>('/documents');
        setItems(Array.isArray(res) ? res : res.documents ?? []);
      } else if (mode === 'recognition') {
        const res = await apiRequest<{ badges: any[]; myBadges: any[]; recentAwards: any[] }>('/recognition');
        setBadgeData(res);
      } else if (mode === 'audit') {
        const res = await apiRequest<{ logs: any[] } | any[]>('/audit');
        setItems(Array.isArray(res) ? res : res.logs ?? []);
      } else if (mode === 'intelligence') {
        const [st, brief] = await Promise.all([
          apiRequest<{ status: any }>('/ai/status').catch(() => null),
          apiRequest<any>('/ai/quick-brief').catch(() => null),
        ]);
        if (st?.status) setAiProviderStatus(st.status);
        if (brief?.sections) setQuickBrief(brief);
      }
    } catch (err: any) {
      setActionError(err?.message || 'Kayıtlar yüklenemedi.');
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    setTitle('');
    setBody('');
    setExtraA('');
    setExtraB('');
    setDocFile(null);
    void loadModeData();
  }, [mode, loadModeData]);

  if (mode === 'announcements') {
    async function handlePublish(e: React.FormEvent) {
      e.preventDefault();
      setActionError(null);
      try {
        await apiRequest('/announcements', {
          method: 'POST',
          body: {
            title,
            body,
            audienceType: unitId ? 'unit' : 'organization',
            unitId: unitId ? Number(unitId) : null,
            isPinned: flagA,
            requiresAcknowledgement: flagB,
          },
        });
        setTitle('');
        setBody('');
        setFlagA(false);
        setFlagB(false);
        await loadModeData();
      } catch (err: any) {
        setActionError(err?.message || 'Duyuru yayınlanamadı.');
      }
    }

    async function handleAck(id: number) {
      await apiRequest(`/announcements/${id}/acknowledge`, { method: 'POST' });
      await loadModeData();
    }

    async function handleSaveAnnouncementEdit(id: number) {
      setActionError(null);
      try {
        await apiRequest(`/announcements/${id}`, {
          method: 'PATCH',
          body: {
            title: editAnnTitle.trim(),
            body: editAnnBody.trim(),
            changeNote: editAnnNote.trim() || 'Duyuru metni güncellendi',
          },
        });
        setEditingAnnId(null);
        setEditAnnNote('');
        await loadModeData();
      } catch (err: any) {
        setActionError(err?.message || 'Duyuru güncellenemedi.');
      }
    }

    async function handleOpenAnnRevisions(id: number) {
      if (annRevisionsTarget === id) {
        setAnnRevisionsTarget(null);
        return;
      }
      setAnnRevisionsTarget(id);
      try {
        const res = await apiRequest<{ revisions: any[] }>(`/announcements/${id}/revisions`);
        setAnnRevisions(res.revisions || []);
      } catch {
        setAnnRevisions([]);
      }
    }

    return (
      <div className="space-y-6">
        <div className="pb-5 border-b border-[#E8E8E8] dark:border-[#26252B] flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#434655] dark:text-slate-400">KURUMSAL İLETİŞİM</p>
            <h1 className="font-bold text-2xl sm:text-3xl tracking-tight text-[#1A1C1C] dark:text-white mt-1">Resmi Duyurular ve Bilgilendirmeler</h1>
          </div>
          {onNavigatePath && (
            <button
              type="button"
              onClick={() => onNavigatePath('/connect')}
              className="text-xs font-semibold text-[#004AC6] dark:text-[#93C5FD] hover:underline self-start sm:self-auto cursor-pointer"
            >
              #duyurular kanalını aç →
            </button>
          )}
        </div>

        {actionError && (
          <div className="p-3 text-xs border border-[#DC2626]/30 bg-[#FEF2F2] dark:bg-[#2A1415] text-[#991B1B] dark:text-[#FCA5A5] rounded-xl">
            {actionError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handlePublish}
            className="lg:col-span-4 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-3 text-xs self-start"
          >
            <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#004AC6] dark:text-[#93C5FD]" /> Yeni Duyuru Yayınla
            </h2>
            <p className="text-[#434655] dark:text-slate-400">
              Yayınlanan duyurular ilgili ÇMP Connect kanalına (<span className="font-mono">#duyurular</span> veya birim kanalı) otomatik yansıtılır.
            </p>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Duyuru başlığı"
              className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
            />
            <textarea
              rows={4}
              required
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Duyuru içeriği..."
              className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
            />
            <select
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
              className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
            >
              {isExec && <option value="">Hedef: Tüm Kurum</option>}
              {units
                .filter((u) => u.isActive)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    Hedef Birim: {u.name}
                  </option>
                ))}
            </select>
            <label className="flex items-center gap-2 cursor-pointer text-[#1A1C1C] dark:text-slate-200">
              <input type="checkbox" checked={flagA} onChange={(e) => setFlagA(e.target.checked)} className="accent-[#004AC6]" />
              <span>Üstte sabitle</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-[#1A1C1C] dark:text-slate-200">
              <input type="checkbox" checked={flagB} onChange={(e) => setFlagB(e.target.checked)} className="accent-[#004AC6]" />
              <span>Okudum ve teyit ediyorum (zorunlu onay) iste</span>
            </label>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#004AC6] hover:bg-[#003EA6] text-white font-semibold cursor-pointer"
            >
              Duyuruyu Yayınla
            </button>
          </form>

          <div className="lg:col-span-8 space-y-4">
            {items.map((a) => {
              const canEditAnn = isExec || a.authorId === currentUser.id;
              return (
                <article key={a.id} className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[#434655] dark:text-slate-400">
                    <span className="flex items-center gap-1.5">
                      {a.isPinned && <Pin className="w-3.5 h-3.5 text-[#004AC6] dark:text-[#93C5FD]" />}
                      {a.unitName ?? 'Tüm Kurum'} · {a.authorName}
                    </span>
                    <div className="flex items-center gap-2">
                      <span>{formatIstanbulDate(a.publishedAt)}</span>
                      {canEditAnn && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAnnId(editingAnnId === a.id ? null : a.id);
                            setEditAnnTitle(a.title);
                            setEditAnnBody(a.body);
                            setEditAnnNote('');
                          }}
                          className="p-1 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
                          title="Duyuruyu düzenle"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleOpenAnnRevisions(a.id)}
                        className="p-1 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
                        title="Revizyon geçmişi"
                      >
                        <History className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {editingAnnId === a.id ? (
                    <div className="mt-3 space-y-2 text-xs">
                      <input
                        type="text"
                        value={editAnnTitle}
                        onChange={(e) => setEditAnnTitle(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-[#1A1C1C] dark:text-slate-100"
                      />
                      <textarea
                        rows={4}
                        value={editAnnBody}
                        onChange={(e) => setEditAnnBody(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-[#1A1C1C] dark:text-slate-100"
                      />
                      <input
                        type="text"
                        value={editAnnNote}
                        onChange={(e) => setEditAnnNote(e.target.value)}
                        placeholder="Değişiklik notu (denetim ve revizyon kaydı için)"
                        className="w-full px-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-[#1A1C1C] dark:text-slate-100"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingAnnId(null)}
                          className="px-3 py-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-[#434655] dark:text-slate-300 cursor-pointer"
                        >
                          İptal
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSaveAnnouncementEdit(a.id)}
                          className="px-3.5 py-1.5 rounded-lg bg-[#004AC6] text-white font-semibold cursor-pointer"
                        >
                          Değişiklikleri Kaydet
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <h3 className="font-bold text-lg text-[#1A1C1C] dark:text-white mt-2">{a.title}</h3>
                      <p className="text-sm text-[#3E3B36] dark:text-slate-300 mt-2 leading-relaxed whitespace-pre-wrap">{a.body}</p>
                    </>
                  )}

                  {annRevisionsTarget === a.id && (
                    <div className="mt-3 p-3 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800 space-y-1.5 text-xs">
                      <p className="font-semibold text-[#1A1C1C] dark:text-white">Revizyon Geçmişi</p>
                      {annRevisions.length === 0 ? (
                        <p className="text-[#434655] dark:text-slate-400">Bu duyuru henüz düzenlenmemiş.</p>
                      ) : (
                        annRevisions.map((rev: any) => (
                          <div key={rev.id} className="text-[11px] font-mono text-[#434655] dark:text-slate-400">
                            {formatIstanbulDate(rev.createdAt || rev.created_at, true)} · {rev.editorName || rev.editor_name} — {rev.changeNote || rev.change_note}
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  <div className="mt-4 pt-3 border-t border-[#E8E8E8] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span className="font-mono text-[#434655] dark:text-slate-400 tabular-nums">{a.ackCount ?? 0} teyit kaydı</span>
                    {a.acknowledged ? (
                      <span className="text-[#15803D] dark:text-[#4ADE80] font-mono flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> Teyit Edildi
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleAck(a.id)}
                        className="px-3 py-1 rounded-xl border border-[#004AC6]/40 text-[#004AC6] dark:text-[#93C5FD] hover:bg-[#EFF6FF] dark:hover:bg-[#121D33] font-semibold cursor-pointer"
                      >
                        {a.requiresAcknowledgement ? 'Okudum ve Teyit Ediyorum' : 'Okundu İşaretle'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'calendar') {
    async function handleAddEvent(e: React.FormEvent) {
      e.preventDefault();
      setActionError(null);
      try {
        await apiRequest('/calendar', {
          method: 'POST',
          body: {
            title,
            description: body,
            startAt: extraA,
            location: extraB,
            scope: unitId ? 'unit' : 'organization',
            unitId: unitId ? Number(unitId) : null,
          },
        });
        setTitle('');
        setBody('');
        setExtraA('');
        setExtraB('');
        await loadModeData();
      } catch (err: any) {
        setActionError(err?.message || 'Takvim kaydı eklenemedi.');
      }
    }

    return (
      <div className="space-y-6">
        <div className="pb-5 border-b border-[#E8E8E8] dark:border-[#26252B]">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#434655]">
            TAKVİM · EUROPE/ISTANBUL
          </p>
          <h1 className="font-bold text-2xl sm:text-3xl tracking-tight text-[#1A1C1C] dark:text-white mt-1">Kurumsal Takvim ve Etkinlik Programı</h1>
        </div>

        {actionError && (
          <div className="p-3 text-xs border border-[#DC2626]/30 bg-[#FEF2F2] dark:bg-[#2A1415] text-[#991B1B] dark:text-[#FCA5A5] rounded">
            {actionError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddEvent}
            className="lg:col-span-4 border border-[#E8E8E8] dark:border-[#26252B] bg-white dark:bg-[#141418] p-5 space-y-3 text-xs self-start"
          >
            <h2 className="font-bold text-lg font-medium flex items-center gap-2">
              <Plus className="w-4 h-4" /> Yeni Takvim Kaydı
            </h2>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Etkinlik, prova veya toplantı adı"
              className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-[#1D1D23] border border-[#E8E8E8] dark:border-slate-700 rounded"
            />
            <input
              type="datetime-local"
              required
              value={extraA}
              onChange={(e) => setExtraA(e.target.value)}
              className="w-full px-3 py-2 font-mono bg-[#F9F9F9] dark:bg-[#1D1D23] border border-[#E8E8E8] dark:border-slate-700 rounded"
            />
            <input
              type="text"
              value={extraB}
              onChange={(e) => setExtraB(e.target.value)}
              placeholder="Konum / Salon / Çevrimiçi"
              className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-[#1D1D23] border border-[#E8E8E8] dark:border-slate-700 rounded"
            />
            <select
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
              className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-[#1D1D23] border border-[#E8E8E8] dark:border-slate-700 rounded"
            >
              <option value="">Kapsam: Kurum Geneli</option>
              {units
                .filter((u) => u.isActive)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    Birim: {u.name}
                  </option>
                ))}
            </select>
            <textarea
              rows={2}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Kısa notlar"
              className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-[#1D1D23] border border-[#E8E8E8] dark:border-slate-700 rounded"
            />
            <button
              type="submit"
              className="w-full py-2 rounded bg-[#004AC6] hover:bg-[#003EA6] text-white font-medium"
            >
              Takvime Ekle
            </button>
          </form>

          <div className="lg:col-span-8 border border-[#E8E8E8] dark:border-[#26252B] bg-white dark:bg-[#141418] divide-y divide-[#E8E8E8] dark:divide-slate-800">
            {items.map((ev) => (
              <div key={ev.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <Calendar className="w-4 h-4 text-[#004AC6] dark:text-[#93C5FD] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium">{ev.title}</p>
                    <p className="text-xs text-[#434655] mt-0.5">
                      {ev.location || 'İstanbul'} · {ev.unitName ?? ev.scope}
                    </p>
                    {ev.description && <p className="text-xs text-[#434655] mt-1">{ev.description}</p>}
                  </div>
                </div>
                <span className="font-mono text-xs tabular-nums text-[#4A4640] dark:text-[#C4BEB3] shrink-0">
                  {formatIstanbulDate(ev.startAt, true)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'documents') {
    async function attachDocFile(f: File) {
      const encoded = await readFileAsBase64(f);
      setDocFile({ ...encoded, size: f.size });
      if (!title.trim()) {
        setTitle(f.name.replace(/\.[^.]+$/, ''));
      }
    }

    async function handleFilePick(e: React.ChangeEvent<HTMLInputElement>) {
      const f = e.target.files?.[0];
      if (!f) return;
      await attachDocFile(f);
    }

    async function handleReorderDocs(orderedIds: number[]) {
      const map = new Map(items.map((d) => [d.id, d]));
      setItems(orderedIds.map((id) => map.get(id)).filter(Boolean));
      try {
        await apiRequest('/documents/reorder', {
          method: 'PATCH',
          body: { documentIds: orderedIds },
        });
      } catch (err: any) {
        setActionError(err?.message || 'Belge sıralaması kaydedilemedi.');
        await loadModeData();
      }
    }

    async function handleAddDoc(e: React.FormEvent) {
      e.preventDefault();
      setActionError(null);
      try {
        await apiRequest('/documents', {
          method: 'POST',
          body: {
            title,
            summary: body,
            category: extraA || 'Genel Sekreterlik',
            version: extraB || 'v1.0',
            accessLevel,
            unitId: unitId ? Number(unitId) : null,
            googleDriveUrl: docGoogleDriveUrl.trim() || null,
            file: docFile
              ? {
                  fileName: docFile.fileName,
                  mimeType: docFile.mimeType,
                  contentBase64: docFile.contentBase64,
                }
              : undefined,
          },
        });
        setTitle('');
        setBody('');
        setExtraA('');
        setExtraB('');
        setDocGoogleDriveUrl('');
        setDocFile(null);
        await loadModeData();
      } catch (err: any) {
        setActionError(err?.message || 'Belge yüklenemedi.');
      }
    }

    return (
      <div className="space-y-6">
        <div className="pb-5 border-b border-[#E8E8E8] dark:border-[#26252B]">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#434655]">KURUMSAL BELGE ARŞİVİ</p>
          <h1 className="font-bold text-2xl sm:text-3xl tracking-tight text-[#1A1C1C] dark:text-white mt-1">Belge Kütüphanesi ve Dosya Yönetimi</h1>
        </div>

        {actionError && (
          <div className="p-3 text-xs border border-[#DC2626]/30 bg-[#FEF2F2] dark:bg-[#2A1415] text-[#991B1B] dark:text-[#FCA5A5] rounded">
            {actionError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddDoc}
            className="lg:col-span-4 border border-[#E8E8E8] dark:border-[#26252B] bg-white dark:bg-[#141418] p-5 space-y-3 text-xs self-start"
          >
            <h2 className="font-bold text-lg font-medium flex items-center gap-2">
              <FileText className="w-4 h-4" /> Yeni Belge Yükle
            </h2>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Belge başlığı"
              className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-[#1D1D23] border border-[#E8E8E8] dark:border-slate-700 rounded"
            />
            <input
              type="text"
              value={extraA}
              onChange={(e) => setExtraA(e.target.value)}
              placeholder="Kategori (Örn: Sanat, Etkinlikler, Raporlar)"
              className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-[#1D1D23] border border-[#E8E8E8] dark:border-slate-700 rounded"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={extraB}
                onChange={(e) => setExtraB(e.target.value)}
                placeholder="Sürüm (v1.0)"
                className="px-3 py-2 font-mono bg-[#F9F9F9] dark:bg-[#1D1D23] border border-[#E8E8E8] dark:border-slate-700 rounded"
              />
              <select
                value={accessLevel}
                onChange={(e) => setAccessLevel(e.target.value as any)}
                className="px-2.5 py-2 bg-[#F9F9F9] dark:bg-[#1D1D23] border border-[#E8E8E8] dark:border-slate-700 rounded"
              >
                <option value="organization">Kurum Geneli</option>
                <option value="unit">Birim İçi</option>
                {isExec && <option value="executive">Yalnızca Yürütme</option>}
                {isExec && <option value="hr_confidential">İK Gizli</option>}
              </select>
            </div>
            <select
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
              className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-[#1D1D23] border border-[#E8E8E8] dark:border-slate-700 rounded"
            >
              <option value="">İlgili Birim (Opsiyonel)</option>
              {units
                .filter((u) => u.isActive)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
            </select>
            <textarea
              rows={2}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Belge özeti ve kapsamı"
              className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
            />
            <input
              type="url"
              value={docGoogleDriveUrl}
              onChange={(e) => setDocGoogleDriveUrl(e.target.value)}
              placeholder="Google Drive / Docs bağlantısı (opsiyonel)"
              className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
            />
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDocDropActive(true);
              }}
              onDragLeave={() => setDocDropActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDocDropActive(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void attachDocFile(f);
              }}
              className={`flex flex-col items-center justify-center gap-1.5 cursor-pointer px-3 py-4 border-2 border-dashed rounded-xl transition ${
                docDropActive
                  ? 'border-[#004AC6] bg-blue-50/70'
                  : 'border-[#E8E8E8] dark:border-slate-700 hover:bg-[#F9F9F9] dark:hover:bg-slate-900'
              }`}
            >
              <Upload className="w-4 h-4 text-[#004AC6]" />
              <span className="truncate max-w-full text-center font-medium text-[#1A1C1C] dark:text-slate-200">
                {docFile
                  ? `${docFile.fileName} (${formatFileSize(docFile.size)})`
                  : 'Dosyayı buraya sürükleyip bırakın veya seçin'}
              </span>
              <span className="text-[11px] text-[#434655]">PDF, DOCX, XLSX, CSV, TXT, PNG, JPG</span>
              <input
                type="file"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.md,.png,.jpg,.jpeg"
                onChange={handleFilePick}
                className="sr-only"
              />
            </label>
            <button
              type="submit"
              className="w-full py-2 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold"
            >
              Arşive Kaydet
            </button>
          </form>

          <div className="lg:col-span-8 border border-[#E8E8E8] dark:border-slate-800 rounded-2xl bg-white dark:bg-[#14171F] divide-y divide-[#E8E8E8] dark:divide-slate-800 overflow-hidden">
            {items.map((d, dIdx) => (
              <div
                key={d.id}
                draggable
                onDragStart={() => setDraggingDocId(d.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (draggingDocId === null || draggingDocId === d.id) return;
                  const ids = items.map((x) => x.id);
                  const fromIdx = ids.indexOf(draggingDocId);
                  const toIdx = ids.indexOf(d.id);
                  if (fromIdx >= 0 && toIdx >= 0) {
                    const [moved] = ids.splice(fromIdx, 1);
                    ids.splice(toIdx, 0, moved);
                    void handleReorderDocs(ids);
                  }
                  setDraggingDocId(null);
                }}
                onDragEnd={() => setDraggingDocId(null)}
                className={`p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4 transition ${
                  draggingDocId === d.id ? 'bg-blue-50/50 ring-1 ring-[#004AC6]' : 'hover:bg-[#F9F9F9] dark:hover:bg-slate-900/50'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className="cursor-grab text-slate-400 select-none mt-1" title="Sürükleyerek belge sırasını değiştir">
                    ⋮⋮
                  </span>
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] text-[#434655]">
                      {d.category} · {d.fileFormat} · {d.version} · {d.accessLevel}
                    </p>
                    <h3 className="text-sm font-semibold text-[#1A1C1C] dark:text-white mt-1">{d.title}</h3>
                    {d.summary && <p className="text-xs text-[#434655] mt-1">{d.summary}</p>}
                    <p className="text-[11px] font-mono text-slate-400 mt-1">
                      Yükleyen: {d.uploadedByName} · {formatIstanbulDate(d.createdAt)}
                      {d.fileName ? ` · ${d.fileName} (${formatFileSize(d.fileSize)})` : ''}
                    </p>
                    {d.googleDriveUrl && (
                      <a
                        href={d.googleDriveUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 mt-1.5 text-[11px] font-semibold text-[#004AC6] dark:text-blue-400 hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" /> Google Drive / Docs Aç
                      </a>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 self-start">
                  <button
                    type="button"
                    disabled={dIdx === 0}
                    onClick={() => {
                      const ids = items.map((x) => x.id);
                      [ids[dIdx - 1], ids[dIdx]] = [ids[dIdx], ids[dIdx - 1]];
                      void handleReorderDocs(ids);
                    }}
                    aria-label="Belgeyi yukarı taşı"
                    className="px-2 py-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-xs hover:bg-[#F3F3F3] dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={dIdx === items.length - 1}
                    onClick={() => {
                      const ids = items.map((x) => x.id);
                      [ids[dIdx + 1], ids[dIdx]] = [ids[dIdx], ids[dIdx + 1]];
                      void handleReorderDocs(ids);
                    }}
                    aria-label="Belgeyi aşağı taşı"
                    className="px-2 py-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-xs hover:bg-[#F3F3F3] dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadAuthenticatedFile(`/documents/${d.id}/download`, d.fileName || `CMP-Belge-${d.id}.txt`)
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-xs hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> İndir
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'recognition') {
    async function handleAward(e: React.FormEvent) {
      e.preventDefault();
      setActionError(null);
      try {
        await apiRequest('/recognition/award', {
          method: 'POST',
          body: { userId: Number(awardUserId), badgeId: Number(awardBadgeId), reason: awardReason },
        });
        setAwardReason('');
        await loadModeData();
      } catch (err: any) {
        setActionError(err?.message || 'Rozet verilemedi.');
      }
    }

    async function handleCreateCustomBadge(e: React.FormEvent) {
      e.preventDefault();
      setActionError(null);
      try {
        await apiRequest('/recognition/badges', {
          method: 'POST',
          body: {
            name: newBadgeName.trim(),
            description: newBadgeDesc.trim(),
            category: newBadgeCategory,
            iconName: newBadgeIcon,
            colorHex: newBadgeColor,
            tierStyle: newBadgeTier,
          },
        });
        setNewBadgeName('');
        setNewBadgeDesc('');
        await loadModeData();
      } catch (err: any) {
        setActionError(err?.message || 'Özel rozet oluşturulamadı.');
      }
    }

    async function handleDeleteCustomBadge(id: number) {
      setActionError(null);
      try {
        await apiRequest(`/recognition/badges/${id}`, { method: 'DELETE' });
        await loadModeData();
      } catch (err: any) {
        setActionError(err?.message || 'Rozet silinemedi.');
      }
    }

    return (
      <div className="space-y-6">
        <div className="pb-5 border-b border-[#E8E8E8] dark:border-slate-800">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#434655] dark:text-slate-400">
            GÖNÜLLÜ TAKDİR VE KATKI SİSTEMİ
          </p>
          <h1 className="font-bold text-2xl sm:text-3xl tracking-tight text-[#1A1C1C] dark:text-white mt-1">
            Katkı Rozetleri ve Özel Tasarım Rozetler
          </h1>
          <p className="text-xs sm:text-sm text-[#434655] dark:text-slate-400 mt-1">
            Gönüllü motivasyonunu destekleyen gerçek katkı kayıtları ve özgün vektörel kurumsal rozet amblemleri
          </p>
        </div>

        {actionError && (
          <div className="p-3 text-xs border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 rounded-xl">
            {actionError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-6">
            <section className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5">
              <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white mb-3">
                Kişisel Katkı Rozetlerim
              </h2>
              {(badgeData?.myBadges ?? []).length === 0 ? (
                <p className="text-xs text-[#434655] dark:text-slate-400">Henüz rozet kaydı bulunmuyor.</p>
              ) : (
                <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800">
                  {(badgeData?.myBadges ?? []).map((b) => (
                    <div key={b.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <RecognitionBadgeEmblem
                          name={b.name}
                          iconName={b.iconName}
                          colorHex={b.colorHex}
                          tierStyle={b.tierStyle}
                          size={38}
                        />
                        <div>
                          <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">{b.name}</p>
                          <p className="text-xs text-[#434655] dark:text-slate-400">{b.reason || b.description}</p>
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-[#434655] dark:text-slate-400 shrink-0">
                        {formatIstanbulDate(b.awardedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5">
              <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white mb-3">
                Kurumsal Rozet Kataloğu ({(badgeData?.badges ?? []).length} Rozet)
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {(badgeData?.badges ?? []).map((b) => (
                  <div
                    key={b.id}
                    className="p-3.5 rounded-xl border border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-slate-900/60 flex items-start justify-between gap-2 cmp-badge-hover"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <RecognitionBadgeEmblem
                        name={b.name}
                        iconName={b.iconName}
                        colorHex={b.colorHex}
                        tierStyle={b.tierStyle}
                        size={34}
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-[#1A1C1C] dark:text-white truncate">{b.name}</p>
                        <p className="text-[#434655] dark:text-slate-400 mt-0.5 line-clamp-2">{b.description}</p>
                      </div>
                    </div>
                    {isExec && b.isCustom && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteCustomBadge(b.id)}
                        className="p-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded cursor-pointer shrink-0"
                        title="Özel rozeti sil"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </div>

          <div className="lg:col-span-5 space-y-6">
            {isExec && (
              <>
                <form
                  onSubmit={handleAward}
                  className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-3 text-xs"
                >
                  <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white">Takdir Rozeti Ver</h2>
                  <select
                    required
                    value={awardUserId}
                    onChange={(e) => setAwardUserId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                  >
                    <option value="">Üye seçin</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName}
                      </option>
                    ))}
                  </select>
                  <select
                    required
                    value={awardBadgeId}
                    onChange={(e) => setAwardBadgeId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                  >
                    <option value="">Rozet seçin</option>
                    {(badgeData?.badges ?? []).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={awardReason}
                    onChange={(e) => setAwardReason(e.target.value)}
                    placeholder="Katkı açıklaması"
                    className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-[#004AC6] hover:bg-[#003EA6] text-white font-semibold cursor-pointer"
                  >
                    Rozeti Takdim Et
                  </button>
                </form>

                {/* Custom SVG Badge Designer */}
                <form
                  onSubmit={handleCreateCustomBadge}
                  className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white">
                      Özel Kurumsal Rozet Tasarla
                    </h2>
                    <RecognitionBadgeEmblem
                      name={newBadgeName || 'Özel Kurumsal Rozet'}
                      iconName={newBadgeIcon}
                      colorHex={newBadgeColor}
                      tierStyle={newBadgeTier}
                      size={36}
                    />
                  </div>
                  <input
                    type="text"
                    required
                    value={newBadgeName}
                    onChange={(e) => setNewBadgeName(e.target.value)}
                    placeholder="Özel rozet adı (Örn: Sezon Açılış Öncüsü)"
                    className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                  />
                  <input
                    type="text"
                    required
                    value={newBadgeDesc}
                    onChange={(e) => setNewBadgeDesc(e.target.value)}
                    placeholder="Kısa açıklama"
                    className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      value={newBadgeIcon}
                      onChange={(e) => setNewBadgeIcon(e.target.value)}
                      className="px-2 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                    >
                      <option value="music_note">Müzik</option>
                      <option value="star">Yıldız</option>
                      <option value="shield">Kalkan</option>
                      <option value="accessibility">Erişim</option>
                      <option value="spark">Kıvılcım</option>
                    </select>
                    <select
                      value={newBadgeTier}
                      onChange={(e) => setNewBadgeTier(e.target.value as any)}
                      className="px-2 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                    >
                      <option value="cobalt">Kobalt</option>
                      <option value="crimson">Bordo</option>
                      <option value="gold">Altın</option>
                      <option value="emerald">Zümrüt</option>
                      <option value="silver">Gümüş</option>
                    </select>
                    <input
                      type="color"
                      value={newBadgeColor}
                      onChange={(e) => setNewBadgeColor(e.target.value)}
                      aria-label="Rozet rengi"
                      className="w-full h-9 p-1 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 cursor-pointer"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-[#1A1C1C] dark:bg-white text-white dark:text-[#1A1C1C] font-semibold hover:bg-[#004AC6] dark:hover:bg-blue-100 cursor-pointer"
                  >
                    Özel Rozeti Kataloğa Ekle
                  </button>
                </form>
              </>
            )}

            <section className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5">
              <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white mb-3">
                Ekip Düzeyi Son Takdirler
              </h2>
              <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800 text-xs">
                {(badgeData?.recentAwards ?? []).map((r) => (
                  <div key={r.id} className="py-2.5 flex items-start gap-2.5">
                    <Award className="w-4 h-4 text-[#004AC6] dark:text-blue-400 mt-0.5 shrink-0" />
                    <div>
                      <p className="font-semibold text-[#1A1C1C] dark:text-white">
                        {r.userName} · <span className="text-[#004AC6] dark:text-blue-400">{r.badgeName}</span>
                      </p>
                      {r.reason && <p className="text-[#434655] dark:text-slate-400 mt-0.5">{r.reason}</p>}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'audit') {
    const AUDIT_ACTION_META: Record<string, { label: string; tone: 'blue' | 'emerald' | 'amber' | 'rose' | 'neutral' }> = {
      user_created: { label: 'Kullanıcı Oluşturuldu', tone: 'emerald' },
      user_deleted: { label: 'Kullanıcı Kaldırıldı', tone: 'rose' },
      user_global_role_updated: { label: 'Üst Rol Güncellendi', tone: 'amber' },
      invitation_created: { label: 'Davet Oluşturuldu', tone: 'blue' },
      invitation_accepted: { label: 'Davet Kabul Edildi', tone: 'emerald' },
      coordinator_appointed: { label: 'Koordinatör Atandı', tone: 'blue' },
      coordinator_removed: { label: 'Koordinatör Kaldırıldı', tone: 'amber' },
      responsible_appointed: { label: 'Birim Sorumlusu Atandı', tone: 'blue' },
      responsible_removed: { label: 'Birim Sorumlusu Kaldırıldı', tone: 'amber' },
      responsible_permissions_updated: { label: 'Devredilen Yetki Güncellendi', tone: 'amber' },
      unit_member_added: { label: 'Birim Üyesi Eklendi', tone: 'emerald' },
      unit_member_removed: { label: 'Birim Üyesi Çıkarıldı', tone: 'amber' },
      auth_login: { label: 'Oturum Açıldı', tone: 'neutral' },
      workspace_bootstrap: { label: 'İlk Kurulum', tone: 'blue' },
      ai_assist_used: { label: 'CMP Intelligence Taslak', tone: 'blue' },
    };

    const filteredLogs = items.filter((log) => {
      const act = String(log.action || '');
      if (auditCategory === 'users') {
        if (!['user_created', 'user_deleted', 'user_global_role_updated', 'invitation_created', 'invitation_accepted'].includes(act)) {
          return false;
        }
      } else if (auditCategory === 'governance') {
        if (!act.includes('coordinator') && !act.includes('responsible') && !act.includes('unit_') && !act.includes('resolution')) {
          return false;
        }
      } else if (auditCategory === 'auth') {
        if (!act.includes('auth') && !act.includes('password') && !act.includes('bootstrap')) {
          return false;
        }
      } else if (auditCategory === 'content') {
        if (!act.includes('task') && !act.includes('document') && !act.includes('announcement') && !act.includes('ai_')) {
          return false;
        }
      }
      const q = auditQuery.trim().toLocaleLowerCase('tr-TR');
      if (q) {
        const hay = `${log.actorName || ''} ${act} ${log.targetType || ''} ${log.targetId || ''} ${JSON.stringify(log.details || {})}`.toLocaleLowerCase('tr-TR');
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const userEventsCount = items.filter((l) => ['user_created', 'user_deleted', 'user_global_role_updated'].includes(l.action)).length;
    const govEventsCount = items.filter((l) => String(l.action || '').includes('coordinator') || String(l.action || '').includes('responsible')).length;

    const handleExportAuditCsv = () => {
      const headers = ['ID', 'Zaman', 'Yetkili', 'Eylem', 'Hedef Tipi', 'Hedef ID', 'Detaylar'];
      const rows = filteredLogs.map((l) => [
        l.id,
        l.createdAt,
        `"${String(l.actorName || '').replace(/"/g, '""')}"`,
        l.action,
        l.targetType,
        l.targetId,
        `"${JSON.stringify(l.details || {}).replace(/"/g, '""')}"`,
      ]);
      const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cmp-denetim-kayitlari-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    };

    return (
      <div className="space-y-6 cmp-page-enter">
        <PageHeader
          eyebrow="GÜVENLİK, UYUM VE DEĞİŞMEZ KAYIT DEFTERİ"
          title="Kurumsal Denetim Kayıtları"
          subtitle="Kullanıcı oluşturma/silme, rol değişiklikleri, birim atamaları ve güvenlik olaylarının zaman damgalı kayıt arşivi."
          actions={
            <SecondaryButton onClick={handleExportAuditCsv}>
              <Download className="w-3.5 h-3.5" />
              <span>CSV Dışa Aktar</span>
            </SecondaryButton>
          }
        />

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 cmp-stagger">
          <SurfaceCard className="p-4 cmp-card-lift">
            <p className="text-xs text-[#434655] dark:text-slate-400">Listelenen Kayıt</p>
            <p className="text-2xl font-bold text-[#1A1C1C] dark:text-white mt-1 tabular-nums">{filteredLogs.length}</p>
          </SurfaceCard>
          <SurfaceCard className="p-4 cmp-card-lift">
            <p className="text-xs text-[#434655] dark:text-slate-400">Kullanıcı Yaşam Döngüsü</p>
            <p className="text-2xl font-bold text-[#004AC6] dark:text-blue-400 mt-1 tabular-nums">{userEventsCount}</p>
          </SurfaceCard>
          <SurfaceCard className="p-4 cmp-card-lift">
            <p className="text-xs text-[#434655] dark:text-slate-400">Makam & Yetki Ataması</p>
            <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">{govEventsCount}</p>
          </SurfaceCard>
          <SurfaceCard className="p-4 cmp-card-lift">
            <p className="text-xs text-[#434655] dark:text-slate-400">Bütünlük Durumu</p>
            <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400 mt-2 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" /> Aktif & Kaydediliyor
            </p>
          </SurfaceCard>
        </div>

        {/* Search & Category Filter Bar */}
        <SurfaceCard className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: 'Tümü' },
              { id: 'users', label: 'Kullanıcı İşlemleri' },
              { id: 'governance', label: 'Yönetişim & Atamalar' },
              { id: 'auth', label: 'Oturum & Güvenlik' },
              { id: 'content', label: 'Görev, Belge & AI' },
            ].map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setAuditCategory(cat.id as any)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer cmp-interactive ${
                  auditCategory === cat.id
                    ? 'bg-[#004AC6] text-white shadow-xs'
                    : 'bg-[#F3F3F3] dark:bg-slate-900 text-[#434655] dark:text-slate-300 hover:bg-[#E8E8E8]/80 dark:hover:bg-slate-800'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={auditQuery}
              onChange={(e) => setAuditQuery(e.target.value)}
              placeholder="Yetkili, eylem veya e-posta ara..."
              className="pl-8 pr-3 py-2 text-xs w-full sm:w-64 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-white"
            />
          </div>
        </SurfaceCard>

        <SurfaceCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-slate-900/60 font-mono text-[11px] uppercase tracking-wider text-[#434655] dark:text-slate-400">
                  <th className="py-3 px-4">Zaman (İstanbul)</th>
                  <th className="py-3 px-4">İşlemi Yapan</th>
                  <th className="py-3 px-4">Eylem</th>
                  <th className="py-3 px-4">Hedef</th>
                  <th className="py-3 px-4 text-right">Detay</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E8] dark:divide-slate-800">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#434655] dark:text-slate-400">
                      Denetim kayıtları yükleniyor...
                    </td>
                  </tr>
                ) : filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#434655] dark:text-slate-400">
                      Seçili filtrelerle eşleşen denetim kaydı bulunamadı.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log) => {
                    const meta = AUDIT_ACTION_META[log.action] || {
                      label: log.action,
                      tone: 'neutral' as const,
                    };
                    const expanded = expandedAuditId === log.id;
                    const hasDetails = log.details && Object.keys(log.details).length > 0;
                    return (
                      <React.Fragment key={log.id}>
                        <tr className="hover:bg-[#F9F9F9] dark:hover:bg-slate-900/50 transition-colors">
                          <td className="py-3 px-4 font-mono tabular-nums text-[#434655] dark:text-slate-400 whitespace-nowrap">
                            {formatIstanbulDate(log.createdAt, true)}
                          </td>
                          <td className="py-3 px-4 font-semibold text-[#1A1C1C] dark:text-white">
                            {log.actorName}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusBadge tone={meta.tone} label={meta.label} />
                              <span className="font-mono text-[10px] text-[#434655] dark:text-slate-500">
                                {log.action}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono text-[#434655] dark:text-slate-400">
                            {log.targetType} #{log.targetId}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {hasDetails ? (
                              <button
                                type="button"
                                onClick={() => setExpandedAuditId(expanded ? null : log.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-[11px] font-medium text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <span>{expanded ? 'Gizle' : 'İncele'}</span>
                                {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                              </button>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                        {expanded && hasDetails && (
                          <tr className="bg-[#F9F9F9] dark:bg-slate-900/70">
                            <td colSpan={5} className="px-4 py-3">
                              <pre className="text-[11px] font-mono text-[#1A1C1C] dark:text-slate-200 bg-white dark:bg-[#0D1117] border border-[#E8E8E8] dark:border-slate-800 rounded-xl p-3 overflow-x-auto">
                                {JSON.stringify(log.details, null, 2)}
                              </pre>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </SurfaceCard>
      </div>
    );
  }

  // mode === 'intelligence'
  async function handleAskAi(e: React.FormEvent) {
    e.preventDefault();
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    setAiError(null);
    setAiCopied(false);
    try {
      const res = await apiRequest<any>('/ai/assist', {
        method: 'POST',
        body: { persona, prompt: aiPrompt.trim() },
      });
      setAiResult(res);
    } catch (err: any) {
      setAiError(err?.message || 'Asistan yanıt veremedi.');
    } finally {
      setAiLoading(false);
    }
  }

  const QUICK_PROMPTS: { label: string; persona: AiPersonaKey; prompt: string }[] = [
    {
      label: 'Geciken Görevler & Öncelikler',
      persona: 'knowledge_search',
      prompt: 'Yetki kapsamımdaki geciken görevleri ve en acil aksiyonları kaynak kodlarıyla özetle.',
    },
    {
      label: 'Eksik Bütçeli Projeler',
      persona: 'executive_briefing',
      prompt: 'Bütçe kaydı eksik projeleri ve yaklaşan etkinlik hazırlık durumunu kaynaklarıyla raporla.',
    },
    {
      label: 'Uygulanmayan YK Kararları',
      persona: 'secretary_minutes',
      prompt: 'Uygulanması devam eden Yürütme Kurulu kararlarını ve bekleyen birimler arası talepleri özetle.',
    },
    {
      label: 'Etkinlik Basın Duyurusu',
      persona: 'comms_copy',
      prompt: 'Yaklaşan konser ve etkinlik kayıtlarımızdan yola çıkarak kurumsal üslupta basın duyurusu taslağı hazırla.',
    },
    {
      label: 'Erişilebilirlik Kontrol Listesi',
      persona: 'event_runsheet',
      prompt: 'Braille nota hazırlığı ve konser salonu erişilebilirliği için mevcut kayıtlarımıza dayalı kontrol listesi çıkar.',
    },
  ];

  return (
    <div className="space-y-6 cmp-page-enter">
      <PageHeader
        eyebrow="CMP INTELLIGENCE · YETKİLİ KURUMSAL ASİSTAN"
        title="Kurumsal Durum Özeti ve Taslak Asistanı"
        subtitle="Yalnızca yetkili olduğunuz canlı CMP kayıtlarından ve Bilgi Bankasından ([KB-id]) kaynak atıflı yanıt üretir — asla uydurma yapmaz veya otomatik işlem uygulamaz."
        actions={
          <StatusBadge
            tone={aiProviderStatus?.configured ? 'emerald' : 'blue'}
            label={
              aiProviderStatus?.configured
                ? `Canlı Model · ${aiProviderStatus.model}`
                : 'Yetkili Canlı Özet Modu'
            }
          />
        }
      />

      {/* Stage 11 — Live RBAC Quick Institutional Brief (Zero-Hallucination) */}
      {quickBrief && quickBrief.sections?.length > 0 && (
        <SurfaceCard className="p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[#004AC6] dark:text-blue-400">
                CANLI YETKİLİ KURUMSAL ÖZET · KAYNAK BAĞLANTILI
              </p>
              <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                Veritabanındaki güncel ve yetki kapsamınızdaki gerçek kayıtlardan doğrudan üretilir.
              </p>
            </div>
            <StatusBadge tone="amber" label="Salt Okunur · Otomatik İşlem Yapmaz" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {quickBrief.sections.map((sec) => (
              <div
                key={sec.id}
                className="rounded-xl border border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-slate-900/50 p-3.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-bold text-[#1A1C1C] dark:text-white">{sec.question}</p>
                  <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-[#E8E8E8] dark:border-slate-700 text-[#004AC6] dark:text-blue-300 shrink-0">
                    {sec.restricted ? 'Yetkili' : sec.count}
                  </span>
                </div>
                <p className="text-[11px] text-[#434655] dark:text-slate-300 leading-snug">
                  {sec.summary}
                </p>
                {sec.items.length > 0 && (
                  <ul className="space-y-1 pt-1 border-t border-[#E8E8E8] dark:border-slate-800">
                    {sec.items.slice(0, 3).map((item, idx) => (
                      <li key={`${sec.id}-${item.code}-${idx}`}>
                        <button
                          type="button"
                          onClick={() => onNavigatePath?.(item.path)}
                          className="w-full text-left text-[11px] hover:text-[#004AC6] dark:hover:text-blue-400 transition-colors cursor-pointer"
                        >
                          <span className="font-mono text-[10px] text-[#004AC6] dark:text-blue-400 mr-1">
                            [{item.code}]
                          </span>
                          <span className="font-medium text-[#1A1C1C] dark:text-slate-200">
                            {item.title}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </SurfaceCard>
      )}

      {/* Quick Prompt Chips */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-mono uppercase tracking-wider text-[#434655] dark:text-slate-400 mr-1">
          Hızlı Taslaklar:
        </span>
        {QUICK_PROMPTS.map((qp) => (
          <button
            key={qp.label}
            type="button"
            onClick={() => {
              setPersona(qp.persona);
              setAiPrompt(qp.prompt);
            }}
            className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 text-xs font-medium text-[#1A1C1C] dark:text-slate-200 hover:border-[#004AC6] hover:text-[#004AC6] dark:hover:text-blue-400 transition-all cursor-pointer cmp-interactive"
          >
            + {qp.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Orchestrator Column */}
        <div className="lg:col-span-8 space-y-5">
          <SurfaceCard className="p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#E8E8E8] dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-[#004AC6]/10 dark:bg-blue-500/20 text-[#004AC6] dark:text-blue-300 flex items-center justify-center">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white">
                    CMP Intelligence Orkestratörü
                  </h2>
                  <p className="text-xs text-[#434655] dark:text-slate-400">
                    10 uzman kurum personası · Kaynak atıflı & insan onaylı taslak üretimi
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-mono px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-900/50">
                Yalnızca Taslak · Salt Okunur Bağlam
              </span>
            </div>

            {/* Interactive Persona Selector Grid */}
            <div>
              <p className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[#434655] dark:text-slate-400 mb-2.5">
                Uzman Asistan Rolü Seçin ({Object.keys(AI_PERSONA_LABELS).length} Persona)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {Object.entries(AI_PERSONA_LABELS).map(([k, meta]) => {
                  const active = persona === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setPersona(k as AiPersonaKey)}
                      className={`text-left p-3 rounded-xl border transition-all cursor-pointer cmp-interactive ${
                        active
                          ? 'border-[#004AC6] bg-[#004AC6]/[0.06] dark:bg-blue-500/15 ring-1 ring-[#004AC6]/30'
                          : 'border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9]/70 dark:bg-slate-900/50 hover:border-[#2563EB]/50'
                      }`}
                    >
                      <p className={`text-xs font-bold ${active ? 'text-[#004AC6] dark:text-blue-300' : 'text-[#1A1C1C] dark:text-white'}`}>
                        {meta.label}
                      </p>
                      <p className="text-[11px] text-[#434655] dark:text-slate-400 mt-0.5 line-clamp-1">
                        {meta.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <form onSubmit={handleAskAi} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold uppercase tracking-wider text-[#434655] dark:text-slate-300 mb-1.5">
                  İstem / Taslak Talebi
                </label>
                <textarea
                  rows={4}
                  required
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder='Örn: "Yaklaşan konser prodüksiyonumuz için açık görevlere, takvime ve bilgi bankasına dayalı haftalık koordinasyon özeti taslağı hazırla."'
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white focus:border-[#004AC6]"
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] text-[#434655] dark:text-slate-400">
                  Yetki kapsamı: <strong>{currentUser.fullName}</strong>
                </span>
                <PrimaryButton type="submit" disabled={aiLoading}>
                  <Send className="w-3.5 h-3.5" />
                  <span>{aiLoading ? 'Taslak hazırlanıyor...' : 'Taslak Oluştur'}</span>
                </PrimaryButton>
              </div>
            </form>

            {aiError && (
              <div className="p-3.5 text-xs border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 rounded-xl">
                {aiError}
              </div>
            )}

            {aiResult && (
              <div className="p-5 bg-[#F9F9F9] dark:bg-slate-900/80 border border-[#E8E8E8] dark:border-slate-800 rounded-2xl space-y-4 cmp-enter">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E8E8E8] dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone="amber" label="YALNIZCA TASLAK — İNSAN ONAYI GEREKLİDİR" />
                    <span className="text-[11px] font-mono text-[#434655] dark:text-slate-400">
                      {aiResult.personaLabel ||
                        (aiResult.persona && AI_PERSONA_LABELS[aiResult.persona as AiPersonaKey]?.label) ||
                        'Kurumsal Asistan'}{' '}
                      · {aiResult.model}
                    </span>
                  </div>
                  <SecondaryButton
                    className="h-8 px-3"
                    onClick={() => {
                      navigator.clipboard?.writeText(aiResult.output || aiResult.response || '');
                      setAiCopied(true);
                      setTimeout(() => setAiCopied(false), 1800);
                    }}
                  >
                    {aiCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{aiCopied ? 'Kopyalandı' : 'Taslağı Kopyala'}</span>
                  </SecondaryButton>
                </div>

                <div className="text-sm whitespace-pre-wrap leading-relaxed text-[#1A1C1C] dark:text-slate-100">
                  {aiResult.output || aiResult.response}
                </div>

                {aiResult.sources?.length > 0 && (
                  <div className="pt-3 border-t border-[#E8E8E8] dark:border-slate-800">
                    <p className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[#434655] dark:text-slate-400 mb-2">
                      Yetki Kapsamından Alınan Kaynak Atıfları ({aiResult.sources.length})
                    </p>
                    <div className="flex flex-wrap gap-2 text-[11px] font-mono">
                      {aiResult.sources.map((src, i) => {
                        const code = src.code || src.id || String(i + 1);
                        const label = src.title || src.label || '';
                        return (
                          <button
                            key={`${code}-${i}`}
                            type="button"
                            onClick={() => src.path && onNavigatePath?.(src.path)}
                            className="bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-700 text-[#004AC6] dark:text-blue-300 hover:border-[#004AC6] px-2.5 py-1 rounded-lg cursor-pointer transition-colors"
                          >
                            [{code}] {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </SurfaceCard>
        </div>

        {/* Right Column: Safety Contract & Honest Integration Readiness */}
        <div className="lg:col-span-4 space-y-4">
          <SurfaceCard className="p-5 space-y-3 cmp-card-lift">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <h3 className="font-bold text-sm text-[#1A1C1C] dark:text-white">Güvenlik & Yetki İzolasyonu</h3>
            </div>
            <ul className="space-y-2 text-xs text-[#434655] dark:text-slate-400 leading-relaxed">
              <li className="flex items-start gap-2">
                <span className="text-emerald-600 mt-0.5">•</span>
                <span>Tüm veri okumaları mevcut oturumunuzun birim ve rol kısıtlarından geçirilir.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-emerald-600 mt-0.5">•</span>
                <span>Otomatik e-posta gönderimi, duyuru yayını veya karar onayı yapılmaz.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-emerald-600 mt-0.5">•</span>
                <span>Her sorgu güvenlik amacıyla denetim kayıtlarına (ai_assist_used) işlenir.</span>
              </li>
            </ul>
          </SurfaceCard>

          <SurfaceCard className="p-5 space-y-3 cmp-card-lift">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold text-sm text-[#1A1C1C] dark:text-white flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#004AC6]" /> Hostinger Mail Center
              </h3>
              <StatusBadge
                tone={systemStatus.hostingerMailConfigured ? 'emerald' : 'amber'}
                label={systemStatus.hostingerMailConfigured ? 'Bağlı' : 'Taslak Modu'}
              />
            </div>
            <p className="text-xs text-[#434655] dark:text-slate-400 leading-relaxed">
              Birim e-postaları (<span className="font-mono">sekreterya@, ik@, sanat@, etkinlik@, proje@, iletisim@cagdasmuzik.com</span>) yapılandırılabilir kayıt defterinde yönetilir.
            </p>
            {onNavigatePath && (
              <button
                type="button"
                onClick={() => onNavigatePath('/mail')}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
              >
                E-posta Merkezini Aç →
              </button>
            )}
          </SurfaceCard>

          <SurfaceCard className="p-5 space-y-3 cmp-card-lift">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold text-sm text-[#1A1C1C] dark:text-white flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-[#2563EB]" /> Google Workspace
              </h3>
              <StatusBadge
                tone={systemStatus.googleWorkspaceConfigured ? 'emerald' : 'neutral'}
                label={systemStatus.googleWorkspaceConfigured ? 'Yapılandırıldı' : 'Bekliyor'}
              />
            </div>
            <p className="text-xs text-[#434655] dark:text-slate-400 leading-relaxed">
              Sunucu OAuth değişkenleri tanımlandığında Google Takvim, Meet, Drive ve Docs eşzamanlaması otomatik olarak etkinleşir.
            </p>
            {onNavigatePath && (
              <button
                type="button"
                onClick={() => onNavigatePath('/settings')}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
              >
                Entegrasyon Ayarlarına Git →
              </button>
            )}
          </SurfaceCard>
        </div>
      </div>
    </div>
  );
}
