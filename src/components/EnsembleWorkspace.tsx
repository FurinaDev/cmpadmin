import React, { useEffect, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  apiRequest,
  downloadAuthenticatedFile,
  formatFileSize,
  formatIstanbulDate,
  readFileAsBase64,
} from '../lib/api.ts';
import {
  TASK_PRIORITY_LABELS,
  BRAILLE_STATUS_LABELS,
  SCORE_APPROVAL_LABELS,
  type BrailleStatus,
  type ScoreApprovalStatus,
  type TaskRecord,
  type UserSummary,
} from '../domain/types.ts';
import { DriveAttachmentsBlock } from './DriveAttachmentsBlock.tsx';
import { ArtisticPipelinePanel } from './Stage10Panels.tsx';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  PrimaryButton,
  SecondaryButton,
  SectionHeader,
  SelectField,
  StatusBadge,
  SurfaceCard,
  UserAvatar,
} from './ui/CmpUi.tsx';

interface EnsembleWorkspaceProps {
  users?: UserSummary[];
}

const ENSEMBLE_ROLE_LABELS: Record<string, string> = {
  conductor: 'Şef',
  composer: 'Besteci',
  performer: 'İcracı',
  librarian: 'Nota Arşivcisi',
  coordinator: 'Prodüksiyon Koordinatörü',
  technical_crew: 'Teknik Ekip',
};

const SCOPE_LABELS: Record<string, string> = {
  full_score: 'Tam Partitür',
  part: 'Çalgı Partisi',
  program_note: 'Program Notu',
  audio_ref: 'Ses Referansı',
};

function approvalTone(status: string): 'emerald' | 'blue' | 'amber' | 'rose' | 'neutral' {
  if (status === 'distributed' || status === 'approved') return 'emerald';
  if (status === 'under_review' || status === 'submitted') return 'blue';
  if (status === 'revision_requested') return 'amber';
  if (status === 'superseded') return 'neutral';
  return 'neutral';
}

function brailleTone(status: string): 'emerald' | 'blue' | 'amber' | 'neutral' {
  if (status === 'verified' || status === 'completed') return 'emerald';
  if (status === 'in_progress') return 'blue';
  if (status === 'pending' || status === 'requested') return 'amber';
  return 'neutral';
}

export function EnsembleWorkspace({ users = [] }: EnsembleWorkspaceProps) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedProdId, setSelectedProdId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<'scores' | 'rehearsals' | 'tasks' | 'announcements' | 'pipeline'>('scores');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'full_score' | 'part' | 'program_note' | 'audio_ref'>('all');
  const [musicianTasks, setMusicianTasks] = useState<TaskRecord[]>([]);
  const [announcements, setAnnouncements] = useState<any[]>([]);

  const [showUpload, setShowUpload] = useState(false);
  const [showRoster, setShowRoster] = useState(false);
  const [showNewRehearsal, setShowNewRehearsal] = useState(false);
  const [activeScoreForNotes, setActiveScoreForNotes] = useState<any | null>(null);

  // Score upload form
  const [workTitle, setWorkTitle] = useState('');
  const [composerName, setComposerName] = useState('');
  const [instrumentation, setInstrumentation] = useState('');
  const [version, setVersion] = useState('v1.0');
  const [partName, setPartName] = useState('Tam Partitür');
  const [accessScope, setAccessScope] = useState<'full_score' | 'part' | 'audio_ref' | 'program_note'>('full_score');
  const [brailleStatus, setBrailleStatus] = useState<BrailleStatus>('pending');
  const [revisionNotes, setRevisionNotes] = useState('');
  const [scoreFile, setScoreFile] = useState<{ fileName: string; mimeType: string; contentBase64: string; size: number } | null>(null);

  // Roster assignment form
  const [assignUserId, setAssignUserId] = useState('');
  const [assignRole, setAssignRole] = useState('performer');
  const [assignInstrument, setAssignInstrument] = useState('');

  // Annotation form
  const [measureRef, setMeasureRef] = useState('');
  const [annotationText, setAnnotationText] = useState('');

  // Rehearsal form
  const [rehTitle, setRehTitle] = useState('');
  const [rehDate, setRehDate] = useState('');
  const [rehLoc, setRehLoc] = useState('');
  const [rehWorks, setRehWorks] = useState('');

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, tasksRes, annRes] = await Promise.all([
        apiRequest<any>('/ensemble/workspace'),
        apiRequest<{ tasks?: TaskRecord[] } | TaskRecord[]>('/tasks').catch(() => ({ tasks: [] })),
        apiRequest<{ announcements?: any[] }>('/announcements').catch(() => ({ announcements: [] })),
      ]);
      setData(res);
      const tList = Array.isArray(tasksRes) ? tasksRes : tasksRes?.tasks ?? [];
      setMusicianTasks(tList.filter((t) => t.status !== 'cancelled'));
      setAnnouncements(annRes?.announcements ?? []);
      if (res.productions?.length > 0 && !selectedProdId) {
        setSelectedProdId(res.productions[0].id);
      }
      if (activeScoreForNotes) {
        const refreshed = (res.scores || []).find((s: any) => s.id === activeScoreForNotes.id);
        if (refreshed) setActiveScoreForNotes(refreshed);
      }
    } catch (err: any) {
      setError(err?.message || 'Ensemble Consensus çalışma alanı yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [selectedProdId, activeScoreForNotes]);

  useEffect(() => {
    void loadWorkspace();
  }, []);

  async function handleToggleMusicianTask(task: TaskRecord) {
    const nextStatus = task.status === 'completed' ? 'in_progress' : 'completed';
    setMusicianTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status: nextStatus } : t)));
    try {
      await apiRequest(`/tasks/${task.id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
    } catch {
      await loadWorkspace();
    }
  }

  async function handleAckAnnouncement(id: number) {
    try {
      await apiRequest(`/announcements/${id}/acknowledge`, { method: 'POST' });
      setAnnouncements((prev) => prev.map((a) => (a.id === id ? { ...a, acknowledged: true } : a)));
    } catch (err: any) {
      setError(err?.message || 'Duyuru onayı kaydedilemedi.');
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError('Nota dosyası en fazla 10 MB olabilir.');
      return;
    }
    try {
      const encoded = await readFileAsBase64(file);
      setScoreFile({ ...encoded, size: file.size });
    } catch {
      setError('Seçilen dosya okunamadı.');
    }
  }

  async function handleUploadScore(e: React.FormEvent) {
    e.preventDefault();
    const prodId = selectedProdId || data?.productions?.[0]?.id;
    if (!prodId) return;
    setError(null);
    try {
      await apiRequest('/ensemble/scores', {
        method: 'POST',
        body: {
          productionId: prodId,
          workTitle,
          composerName,
          instrumentation,
          version,
          partName,
          accessScope,
          brailleStatus,
          revisionNotes,
          file: scoreFile
            ? {
                fileName: scoreFile.fileName,
                mimeType: scoreFile.mimeType,
                contentBase64: scoreFile.contentBase64,
              }
            : undefined,
        },
      });
      setShowUpload(false);
      setWorkTitle('');
      setComposerName('');
      setInstrumentation('');
      setRevisionNotes('');
      setScoreFile(null);
      setNotice('Nota sürümü kaydedildi ve çalgı atamasına göre erişime açıldı.');
      await loadWorkspace();
    } catch (err: any) {
      setError(err?.message || 'Nota yüklenemedi.');
    }
  }

  async function handleScoreStatus(id: number, patch: { approvalStatus?: ScoreApprovalStatus; brailleStatus?: BrailleStatus }) {
    setError(null);
    try {
      await apiRequest(`/ensemble/scores/${id}/status`, {
        method: 'PATCH',
        body: patch,
      });
      setNotice('Nota kaydı güncellendi.');
      await loadWorkspace();
    } catch (err: any) {
      setError(err?.message || 'Durum güncellenemedi.');
    }
  }

  async function handleAddAnnotation(e: React.FormEvent) {
    e.preventDefault();
    if (!activeScoreForNotes || !annotationText.trim()) return;
    try {
      await apiRequest(`/ensemble/scores/${activeScoreForNotes.id}/annotations`, {
        method: 'POST',
        body: { measureRef: measureRef.trim() || 'Genel', note: annotationText.trim() },
      });
      setMeasureRef('');
      setAnnotationText('');
      await loadWorkspace();
    } catch (err: any) {
      setError(err?.message || 'Ölçü notu eklenemedi.');
    }
  }

  async function handleAssignMember(e: React.FormEvent) {
    e.preventDefault();
    const prodId = selectedProdId || data?.productions?.[0]?.id;
    if (!prodId || !assignUserId) return;
    try {
      await apiRequest('/ensemble/assignments', {
        method: 'POST',
        body: {
          productionId: prodId,
          userId: Number(assignUserId),
          ensembleRole: assignRole,
          instrument: assignInstrument.trim(),
        },
      });
      setAssignUserId('');
      setAssignInstrument('');
      setNotice('Kadro ataması kaydedildi.');
      await loadWorkspace();
    } catch (err: any) {
      setError(err?.message || 'Kadro ataması kaydedilemedi.');
    }
  }

  async function handleDeleteAssignment(id: number) {
    try {
      await apiRequest(`/ensemble/assignments/${id}`, { method: 'DELETE' });
      setNotice('Kadro ataması kaldırıldı.');
      await loadWorkspace();
    } catch (err: any) {
      setError(err?.message || 'Kadro ataması kaldırılamadı.');
    }
  }

  async function handleCreateRehearsal(e: React.FormEvent) {
    e.preventDefault();
    const prodId = selectedProdId || data?.productions?.[0]?.id;
    if (!prodId) return;
    try {
      await apiRequest('/ensemble/rehearsals', {
        method: 'POST',
        body: {
          productionId: prodId,
          title: rehTitle,
          scheduledAt: rehDate,
          location: rehLoc,
          worksNote: rehWorks,
        },
      });
      setShowNewRehearsal(false);
      setRehTitle('');
      setRehDate('');
      setRehLoc('');
      setRehWorks('');
      setNotice('Yeni prova takvime işlendi.');
      await loadWorkspace();
    } catch (err: any) {
      setError(err?.message || 'Prova oluşturulamadı.');
    }
  }

  async function handleAvailability(rehearsalId: number, status: 'available' | 'maybe' | 'unavailable') {
    try {
      await apiRequest(`/ensemble/rehearsals/${rehearsalId}/availability`, {
        method: 'PATCH',
        body: { status },
      });
      await loadWorkspace();
    } catch (err: any) {
      setError(err?.message || 'Müsaitlik yanıtı kaydedilemedi.');
    }
  }

  if (loading && !data) {
    return <LoadingState rows={4} />;
  }

  if (!data) {
    return (
      <ErrorState
        message={error || 'Ensemble Consensus verileri alınamadı.'}
        onRetry={() => void loadWorkspace()}
      />
    );
  }

  const productions: any[] = data.productions || [];
  const production =
    productions.find((p: any) => p.id === selectedProdId) || productions[0] || null;
  const prodScores = (data.scores || []).filter((s: any) => !production || s.productionId === production.id);
  const filteredScores =
    scopeFilter === 'all' ? prodScores : prodScores.filter((s: any) => s.accessScope === scopeFilter);
  const prodRehearsals = (data.rehearsals || []).filter((r: any) => !production || r.productionId === production.id);
  const prodAssignments = (data.allAssignments || []).filter((a: any) => !production || a.productionId === production.id);
  const brailleReadyCount = prodScores.filter(
    (s: any) => s.brailleStatus === 'verified' || s.brailleStatus === 'completed' || s.brailleStatus === 'not_required',
  ).length;
  const completedSteps = (production?.timeline || []).filter((st: any) => st.status === 'completed').length;
  const totalSteps = (production?.timeline || []).length;

  const inputCls =
    'w-full h-10 px-3 text-xs rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#004AC6] transition-colors';

  return (
    <div className="space-y-6 cmp-page-enter">
      <PageHeader
        eyebrow="ENSEMBLE CONSENSUS · SANATSAL ÜRETİM & PARTİTÜR ALANI"
        title={production?.title ?? 'Ensemble Consensus'}
        subtitle={
          production
            ? `${production.venue || 'Salon belirlenmedi'} · Konser: ${formatIstanbulDate(production.concertDate)}`
            : 'Çağdaş oda müziği topluluğu prodüksiyonları, partitür sürümleri, Braille nota erişimi ve prova takvimi.'
        }
        actions={
          <>
            {data.canManageRoster && (
              <SecondaryButton onClick={() => { setShowRoster((v) => !v); setShowUpload(false); }}>
                <span className="material-symbols-outlined text-[17px]">groups</span>
                <span>Kadro Atamaları ({prodAssignments.length})</span>
              </SecondaryButton>
            )}
            {data.canUploadScores && (
              <PrimaryButton onClick={() => { setShowUpload((v) => !v); setShowRoster(false); }}>
                <span className="material-symbols-outlined text-[17px]">upload_file</span>
                <span>Yeni Nota Yükle</span>
              </PrimaryButton>
            )}
          </>
        }
      />

      {/* Focused Sub-Navigation Tabs + Production Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap p-1 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22]">
          {(
            [
              { id: 'scores', label: `Eserler & Partisyonlar (${prodScores.length})` },
              { id: 'rehearsals', label: `Provalar & Katılım (${prodRehearsals.length})` },
              { id: 'tasks', label: `Görevlerim (${musicianTasks.filter((t) => t.status !== 'completed').length})` },
              { id: 'announcements', label: `Duyurular (${announcements.length})` },
              { id: 'pipeline', label: 'Sanatsal Üretim Zinciri' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-[#004AC6] text-white'
                  : 'text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {productions.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            {productions.map((p: any) => {
              const active = production?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedProdId(p.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all cmp-interactive cursor-pointer flex items-center gap-2 ${
                    active
                      ? 'bg-[#1A1C1C] dark:bg-white text-white dark:text-[#1A1C1C] border-[#1A1C1C]'
                      : 'bg-white dark:bg-[#161B22] border-[#E8E8E8] dark:border-slate-800 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="material-symbols-outlined text-[16px]">music_note</span>
                  <span>{p.title}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {error && <ErrorState message={error} onRetry={() => void loadWorkspace()} />}
      {notice && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2 cmp-enter"
        >
          <span className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">check_circle</span>
            <span>{notice}</span>
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Bildirimi kapat"
            className="text-emerald-700 dark:text-emerald-300 hover:opacity-75 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">close</span>
          </button>
        </div>
      )}

      {activeTab === 'pipeline' && <ArtisticPipelinePanel />}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <SurfaceCard className="cmp-card-hover">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-mono uppercase tracking-wider text-[#434655] dark:text-slate-400">
              Nota & Parti Sürümü
            </p>
            <span className="h-8 w-8 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#004AC6] dark:text-blue-300 flex items-center justify-center">
              <span className="material-symbols-outlined text-[18px]">library_music</span>
            </span>
          </div>
          <p className="text-2xl font-bold text-[#1A1C1C] dark:text-white mt-2 tabular-nums">
            {prodScores.length}
          </p>
          <p className="text-[11px] text-[#434655] dark:text-slate-400 mt-0.5">
            Yetkili erişim kapsamındaki dosyalar
          </p>
        </SurfaceCard>

        <SurfaceCard className="cmp-card-hover">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-mono uppercase tracking-wider text-[#434655] dark:text-slate-400">
              Braille Erişilebilirlik
            </p>
            <span className="h-8 w-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
              <span className="material-symbols-outlined text-[18px]">accessibility_new</span>
            </span>
          </div>
          <p className="text-2xl font-bold text-[#1A1C1C] dark:text-white mt-2 tabular-nums">
            {brailleReadyCount}
            <span className="text-sm font-medium text-[#434655] dark:text-slate-400"> / {prodScores.length}</span>
          </p>
          <p className="text-[11px] text-[#434655] dark:text-slate-400 mt-0.5">
            Braille doğrulaması tamamlanan nota
          </p>
        </SurfaceCard>

        <SurfaceCard className="cmp-card-hover">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-mono uppercase tracking-wider text-[#434655] dark:text-slate-400">
              Planlı Provalar
            </p>
            <span className="h-8 w-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 flex items-center justify-center">
              <span className="material-symbols-outlined text-[18px]">event_available</span>
            </span>
          </div>
          <p className="text-2xl font-bold text-[#1A1C1C] dark:text-white mt-2 tabular-nums">
            {prodRehearsals.length}
          </p>
          <p className="text-[11px] text-[#434655] dark:text-slate-400 mt-0.5">
            Katılım müsaitliği takipli oturum
          </p>
        </SurfaceCard>

        <SurfaceCard className="cmp-card-hover">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-mono uppercase tracking-wider text-[#434655] dark:text-slate-400">
              Kadro & Hazırlık
            </p>
            <span className="h-8 w-8 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 flex items-center justify-center">
              <span className="material-symbols-outlined text-[18px]">groups</span>
            </span>
          </div>
          <p className="text-2xl font-bold text-[#1A1C1C] dark:text-white mt-2 tabular-nums">
            {prodAssignments.length}
          </p>
          <p className="text-[11px] text-[#434655] dark:text-slate-400 mt-0.5">
            {totalSteps > 0 ? `${completedSteps}/${totalSteps} prodüksiyon aşaması tamamlandı` : 'Atanmış sanatçı ve ekip'}
          </p>
        </SurfaceCard>
      </div>

      {/* Upload Score Form with Drag & Drop File Picker */}
      {showUpload && data.canUploadScores && (
        <SurfaceCard className="cmp-enter space-y-4">
          <SectionHeader
            title="Yeni Dijital Nota / Parti Sürümü Yükle"
            subtitle="Parti bazlı erişim kapsamı atanmış icracılara göre otomatik uygulanır."
            action={
              <button
                type="button"
                onClick={() => setShowUpload(false)}
                aria-label="Nota yükleme formunu kapat"
                className="p-1.5 rounded-xl text-[#434655] dark:text-slate-400 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            }
          />
          <form onSubmit={handleUploadScore} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <input
              type="text"
              required
              value={workTitle}
              onChange={(e) => setWorkTitle(e.target.value)}
              placeholder="Eser adı"
              className={inputCls}
            />
            <input
              type="text"
              value={composerName}
              onChange={(e) => setComposerName(e.target.value)}
              placeholder="Besteci adı"
              className={inputCls}
            />
            <input
              type="text"
              value={instrumentation}
              onChange={(e) => setInstrumentation(e.target.value)}
              placeholder="Çalgılama (Örn: Flüt, Keman, Viyolonsel, Piyano)"
              className={inputCls}
            />
            <input
              type="text"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder="Sürüm (v1.0, v2.0)"
              className={`${inputCls} font-mono`}
            />
            <input
              type="text"
              value={partName}
              onChange={(e) => setPartName(e.target.value)}
              placeholder="Parti adı (Tam Partitür, Keman I, Viyolonsel...)"
              className={inputCls}
            />
            <SelectField
              value={accessScope}
              onChange={(e) => setAccessScope(e.target.value as any)}
              className="h-10 w-full"
            >
              <option value="full_score">Tam Partitür (Şef & Sanat Yönetimi)</option>
              <option value="part">Çalgı Partisi (Yalnızca Atanan İcracı)</option>
              <option value="program_note">Program Notu</option>
              <option value="audio_ref">Ses Referansı</option>
            </SelectField>
            <SelectField
              value={brailleStatus}
              onChange={(e) => setBrailleStatus(e.target.value as BrailleStatus)}
              className="h-10 w-full"
            >
              {Object.entries(BRAILLE_STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  Braille: {v}
                </option>
              ))}
            </SelectField>
            <input
              type="text"
              value={revisionNotes}
              onChange={(e) => setRevisionNotes(e.target.value)}
              placeholder="Revizyon notları (ölçü, dinamik, düzenleme)"
              className={`${inputCls} sm:col-span-2`}
            />
            <div className="sm:col-span-2 lg:col-span-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#E8E8E8] dark:border-slate-800">
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'copy';
                }}
                onDrop={async (e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  if (!file) return;
                  if (file.size > 10 * 1024 * 1024) {
                    setError('Nota dosyası en fazla 10 MB olabilir.');
                    return;
                  }
                  const encoded = await readFileAsBase64(file);
                  setScoreFile({ ...encoded, size: file.size });
                }}
                className="inline-flex items-center gap-2 cursor-pointer px-4 py-2.5 border border-dashed border-[#004AC6]/45 dark:border-blue-500/40 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 hover:bg-blue-50/70 dark:hover:bg-blue-950/30 transition-colors text-[#1A1C1C] dark:text-slate-200"
              >
                <span className="material-symbols-outlined text-[18px] text-[#004AC6] dark:text-blue-400">
                  cloud_upload
                </span>
                <span>
                  {scoreFile
                    ? `${scoreFile.fileName} (${formatFileSize(scoreFile.size)})`
                    : 'Nota Dosyasını Sürükleyip Bırakın veya Seçin (PDF, MusicXML, MP3, WAV · maks. 10 MB)'}
                </span>
                <input
                  type="file"
                  accept=".pdf,.xml,.musicxml,.mxl,.txt,.mp3,.wav,.png,.jpg,.jpeg,.docx"
                  onChange={handleFileSelect}
                  className="sr-only"
                />
              </label>
              <div className="flex justify-end gap-2">
                <SecondaryButton onClick={() => setShowUpload(false)}>Vazgeç</SecondaryButton>
                <PrimaryButton type="submit">
                  <span className="material-symbols-outlined text-[16px]">save</span>
                  <span>Sürümü Kaydet</span>
                </PrimaryButton>
              </div>
            </div>
          </form>
        </SurfaceCard>
      )}

      {/* Roster Assignment Manager */}
      {showRoster && data.canManageRoster && (
        <SurfaceCard className="cmp-enter space-y-4">
          <SectionHeader
            title="Prodüksiyon Kadrosu ve Parti Erişim Atamaları"
            subtitle="İcracılar yalnızca kendilerine burada tanımlanan çalgı adına eşleşen çalgı partilerini indirebilir."
            action={
              <button
                type="button"
                onClick={() => setShowRoster(false)}
                aria-label="Kadro yönetimini kapat"
                className="p-1.5 rounded-xl text-[#434655] dark:text-slate-400 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            }
          />

          <form onSubmit={handleAssignMember} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
            <SelectField
              required
              value={assignUserId}
              onChange={(e) => setAssignUserId(e.target.value)}
              className="h-10 w-full"
            >
              <option value="">Üye veya müzisyen seçin</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </SelectField>
            <SelectField
              value={assignRole}
              onChange={(e) => setAssignRole(e.target.value)}
              className="h-10 w-full"
            >
              {Object.entries(ENSEMBLE_ROLE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </SelectField>
            <input
              type="text"
              value={assignInstrument}
              onChange={(e) => setAssignInstrument(e.target.value)}
              placeholder="Çalgı (Örn: Keman I, Viyolonsel)"
              className={inputCls}
            />
            <PrimaryButton type="submit" className="h-10 w-full">
              <span className="material-symbols-outlined text-[16px]">person_add</span>
              <span>Kadroya Ekle</span>
            </PrimaryButton>
          </form>

          {prodAssignments.length === 0 ? (
            <EmptyState
              icon="group_add"
              title="Henüz kadro ataması yok"
              description="Yukarıdaki formdan müzisyen, şef veya besteci atayarak çalgı partisi izolasyonunu başlatın."
            />
          ) : (
            <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800 border-t border-[#E8E8E8] dark:border-slate-800">
              {prodAssignments.map((a: any) => (
                <div key={a.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar fullName={a.userName || 'Üye'} size="sm" tone="blue" />
                    <div className="min-w-0">
                      <p className="font-semibold text-[#1A1C1C] dark:text-white truncate">{a.userName}</p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                        <StatusBadge
                          tone={a.ensembleRole === 'conductor' ? 'blue' : 'neutral'}
                          label={ENSEMBLE_ROLE_LABELS[a.ensembleRole] || a.ensembleRole}
                        />
                        {a.instrument && (
                          <StatusBadge tone="emerald" label={a.instrument} />
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteAssignment(a.id)}
                    className="px-2.5 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <span className="material-symbols-outlined text-[15px]">delete</span>
                    <span>Kaldır</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      )}

      {/* Production Timeline */}
      {production?.timeline?.length > 0 && (
        <SurfaceCard className="space-y-4">
          <SectionHeader
            title="Prodüksiyon Zaman Çizelgesi"
            subtitle="Repertuvar teslimi, Braille erişilebilirlik doğrulaması ve genel prova kilometre taşları"
            action={
              <StatusBadge
                tone="blue"
                label={`${completedSteps}/${totalSteps} Aşama Tamamlandı`}
              />
            }
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {production.timeline.map((step: any) => {
              const isDone = step.status === 'completed';
              const isActive = step.status === 'in_progress';
              return (
                <div
                  key={step.step}
                  className={`p-3.5 rounded-2xl border transition-all cmp-card-hover ${
                    isDone
                      ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25'
                      : isActive
                        ? 'border-[#004AC6]/45 dark:border-blue-700 bg-blue-50/60 dark:bg-blue-950/25'
                        : 'border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9]/70 dark:bg-slate-900/50'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        isDone
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : isActive
                            ? 'text-[#004AC6] dark:text-blue-300'
                            : 'text-[#434655] dark:text-slate-400'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[14px]">
                        {isDone ? 'check_circle' : isActive ? 'pending' : 'radio_button_unchecked'}
                      </span>
                      {String(step.step).padStart(2, '0')}
                    </span>
                    <span className="text-[#434655] dark:text-slate-400">
                      {formatIstanbulDate(step.dueDate)}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[#1A1C1C] dark:text-white mt-2 leading-snug">
                    {step.title}
                  </p>
                </div>
              );
            })}
          </div>
        </SurfaceCard>
      )}

      {activeTab === 'scores' && (
        <>
      {/* Digital Score Library */}
      <SurfaceCard padded={false} className="overflow-hidden">
        <div className="p-5 border-b border-[#E8E8E8] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px] text-[#004AC6] dark:text-blue-400">
                library_music
              </span>
              <span>Dijital Nota ve Repertuvar Kütüphanesi</span>
            </h2>
            <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
              Dosya yükleme/indirme, sürüm takibi ve çalgı partisi bazlı erişim kontrolü
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SelectField
              aria-label="Kapsam filtresi"
              value={scopeFilter}
              onChange={(e) => setScopeFilter(e.target.value as any)}
            >
              <option value="all">Tüm Kapsamlar ({prodScores.length})</option>
              <option value="full_score">Tam Partitür</option>
              <option value="part">Çalgı Partisi</option>
              <option value="program_note">Program Notu</option>
              <option value="audio_ref">Ses Referansı</option>
            </SelectField>
            <StatusBadge tone="emerald" label="Yetkili Dosya İndirme Aktif" />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-slate-900/60 font-mono text-[11px] uppercase tracking-wider text-[#434655] dark:text-slate-400">
                <th className="py-3 px-4 font-semibold">Eser & Besteci</th>
                <th className="py-3 px-4 font-semibold">Parti / Kapsam</th>
                <th className="py-3 px-4 font-semibold">Sürüm</th>
                <th className="py-3 px-4 font-semibold">Onay & Dağıtım</th>
                <th className="py-3 px-4 font-semibold">Braille</th>
                <th className="py-3 px-4 font-semibold text-right">Dosya & Ölçü Notları</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E8E8E8] dark:divide-slate-800">
              {filteredScores.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-[#434655] dark:text-slate-400">
                    Bu filtrede erişilebilir nota veya parti kaydı bulunmuyor.
                  </td>
                </tr>
              ) : (
                filteredScores.map((s: any) => (
                  <tr
                    key={s.id}
                    className={`hover:bg-[#F9F9F9]/70 dark:hover:bg-slate-800/30 transition-colors ${
                      s.approvalStatus === 'superseded' ? 'opacity-55' : ''
                    }`}
                  >
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-sm text-[#1A1C1C] dark:text-white">{s.workTitle}</p>
                      <p className="text-[11px] text-[#434655] dark:text-slate-400 mt-0.5">
                        {s.composerName}
                        {s.instrumentation ? ` · ${s.instrumentation}` : ''}
                      </p>
                      {s.revisionNotes && (
                        <p className="text-[11px] text-[#434655]/90 dark:text-slate-400 mt-1 italic">
                          {s.revisionNotes}
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-[#1A1C1C] dark:text-slate-100">{s.partName}</p>
                      <p className="text-[11px] font-mono text-[#434655] dark:text-slate-400 mt-0.5">
                        {SCOPE_LABELS[s.accessScope] || s.accessScope}
                      </p>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="inline-flex px-2 py-0.5 rounded-lg bg-[#F3F3F3] dark:bg-slate-800 font-mono font-semibold text-[11px] text-[#1A1C1C] dark:text-slate-200 tabular-nums">
                        {s.version}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      {data.canReviewScores ? (
                        <SelectField
                          aria-label={`${s.workTitle} onay durumu`}
                          value={s.approvalStatus}
                          onChange={(e) =>
                            void handleScoreStatus(s.id, { approvalStatus: e.target.value as ScoreApprovalStatus })
                          }
                          className="h-8 px-2.5"
                        >
                          {Object.entries(SCORE_APPROVAL_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </SelectField>
                      ) : (
                        <StatusBadge
                          tone={approvalTone(s.approvalStatus)}
                          label={SCORE_APPROVAL_LABELS[s.approvalStatus as ScoreApprovalStatus] || s.approvalStatus}
                        />
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[16px] text-[#434655] dark:text-slate-400">
                          accessibility_new
                        </span>
                        {data.canReviewScores ? (
                          <SelectField
                            aria-label={`${s.workTitle} Braille durumu`}
                            value={s.brailleStatus}
                            onChange={(e) =>
                              void handleScoreStatus(s.id, { brailleStatus: e.target.value as BrailleStatus })
                            }
                            className="h-8 px-2.5"
                          >
                            {Object.entries(BRAILLE_STATUS_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </SelectField>
                        ) : (
                          <StatusBadge
                            tone={brailleTone(s.brailleStatus)}
                            label={BRAILLE_STATUS_LABELS[s.brailleStatus as BrailleStatus] || s.brailleStatus}
                          />
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void downloadAuthenticatedFile(
                              `/ensemble/scores/${s.id}/download`,
                              s.fileName || `CMP-Nota-${s.id}-${s.version}.txt`,
                            )
                          }
                          className="h-8 px-3 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 text-[#1A1C1C] dark:text-slate-200 font-medium inline-flex items-center gap-1.5 cursor-pointer cmp-interactive"
                          title={s.fileName ? `${s.fileName} (${formatFileSize(s.fileSize)})` : 'Nota kaydını indir'}
                        >
                          <span className="material-symbols-outlined text-[16px] text-[#004AC6] dark:text-blue-400">
                            download
                          </span>
                          <span>{s.hasUploadedFile ? 'İndir' : 'Özet'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveScoreForNotes(s)}
                          className="h-8 px-3 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 text-[#1A1C1C] dark:text-slate-200 font-medium inline-flex items-center gap-1.5 cursor-pointer cmp-interactive"
                          aria-label={`${s.workTitle} ölçü notları`}
                        >
                          <span className="material-symbols-outlined text-[15px]">comment</span>
                          <span className="font-mono tabular-nums">{s.annotations?.length ?? 0}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </SurfaceCard>

      {production && (
        <SurfaceCard>
          <DriveAttachmentsBlock
            entityType="production"
            entityId={production.id}
            title="Prodüksiyon Drive Dosyaları & Sahne Notları"
            compact
          />
        </SurfaceCard>
      )}
        </>
      )}

      {activeTab === 'rehearsals' && (
      <SurfaceCard className="space-y-4">
        <SectionHeader
          title="Provalar ve Katılım Müsaitlik Anketi"
          subtitle="Yaklaşan prova oturumları ve icracı katılım durumları"
          action={
            data.canReviewScores ? (
              <SecondaryButton onClick={() => setShowNewRehearsal((v) => !v)}>
                <span className="material-symbols-outlined text-[16px]">add_circle</span>
                <span>Prova Planla</span>
              </SecondaryButton>
            ) : undefined
          }
        />

        {showNewRehearsal && data.canReviewScores && (
          <form
            onSubmit={handleCreateRehearsal}
            className="p-4 rounded-2xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs cmp-enter"
          >
            <input
              type="text"
              required
              value={rehTitle}
              onChange={(e) => setRehTitle(e.target.value)}
              placeholder="Prova başlığı"
              className={inputCls}
            />
            <input
              type="datetime-local"
              required
              value={rehDate}
              onChange={(e) => setRehDate(e.target.value)}
              className={`${inputCls} font-mono`}
            />
            <input
              type="text"
              value={rehLoc}
              onChange={(e) => setRehLoc(e.target.value)}
              placeholder="Stüdyo / Salon"
              className={inputCls}
            />
            <input
              type="text"
              value={rehWorks}
              onChange={(e) => setRehWorks(e.target.value)}
              placeholder="Çalışılacak eserler"
              className={inputCls}
            />
            <div className="sm:col-span-2 flex justify-end gap-2">
              <SecondaryButton onClick={() => setShowNewRehearsal(false)}>İptal</SecondaryButton>
              <PrimaryButton type="submit">Provayı Kaydet</PrimaryButton>
            </div>
          </form>
        )}

        {prodRehearsals.length === 0 ? (
          <EmptyState
            icon="calendar_today"
            title="Planlanmış prova bulunmuyor"
            description="Yeni bir prova oturumu eklendiğinde icracılar buradan müsaitlik yanıtı verebilir."
          />
        ) : (
          <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800">
            {prodRehearsals.map((r: any) => (
              <div key={r.id} className="py-4 first:pt-1 last:pb-1 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="font-mono text-[11px] font-semibold text-[#004AC6] dark:text-blue-400">
                    {formatIstanbulDate(r.scheduledAt, true)} · {r.location || 'Salon belirlenmedi'}
                  </p>
                  <h3 className="text-sm font-bold text-[#1A1C1C] dark:text-white">{r.title}</h3>
                  {r.worksNote && (
                    <p className="text-xs text-[#434655] dark:text-slate-300">Program: {r.worksNote}</p>
                  )}
                  {r.preparationNotes && (
                    <p className="text-xs text-[#434655] dark:text-slate-400">{r.preparationNotes}</p>
                  )}
                  {Object.keys(r.availability || {}).length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
                      {Object.entries(r.availability).map(([name, st]) => (
                        <StatusBadge
                          key={name}
                          tone={st === 'available' ? 'emerald' : st === 'maybe' ? 'amber' : 'rose'}
                          label={`${name}: ${st === 'available' ? 'Müsait' : st === 'maybe' ? 'Belirsiz' : 'Uygun değil'}`}
                        />
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
                  <button
                    type="button"
                    onClick={() => void handleAvailability(r.id, 'available')}
                    className="h-8 px-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/70 font-semibold inline-flex items-center gap-1.5 cursor-pointer cmp-interactive"
                  >
                    <span className="material-symbols-outlined text-[15px]">check_circle</span>
                    <span>Müsaitim</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAvailability(r.id, 'maybe')}
                    className="h-8 px-3 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 text-[#434655] dark:text-slate-200 font-medium cursor-pointer cmp-interactive"
                  >
                    Belirsiz
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAvailability(r.id, 'unavailable')}
                    className="h-8 px-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300 hover:bg-rose-100/70 dark:hover:bg-rose-950/60 font-medium cursor-pointer cmp-interactive"
                  >
                    Uygun Değilim
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </SurfaceCard>
      )}

      {activeTab === 'tasks' && (
        <SurfaceCard className="space-y-3">
          <SectionHeader
            title="Görevlerim"
            subtitle="Üzerinize atanan veya erişiminizdeki hazırlık ve prodüksiyon görevleri"
          />
          {musicianTasks.length === 0 ? (
            <EmptyState
              icon="task_alt"
              title="Aktif görev bulunmuyor"
              description="Size atanan prova veya sahne hazırlık görevleri burada listelenir."
            />
          ) : (
            <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800">
              {musicianTasks.map((t) => {
                const done = t.status === 'completed';
                return (
                  <div key={t.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={done}
                        aria-label={`"${t.title}" tamamlandı işaretle`}
                        onClick={() => void handleToggleMusicianTask(t)}
                        className={`mt-0.5 h-5 w-5 rounded-full border-2 flex items-center justify-center shrink-0 cursor-pointer ${
                          done
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-slate-300 dark:border-slate-600 hover:border-[#004AC6]'
                        }`}
                      >
                        {done && <span className="material-symbols-outlined text-[13px]">check</span>}
                      </button>
                      <div className="min-w-0">
                        <p className={`text-sm font-medium ${done ? 'line-through text-slate-400' : 'text-[#1A1C1C] dark:text-white'}`}>
                          {t.title}
                        </p>
                        <p className="text-[11px] font-mono text-[#434655] dark:text-slate-400 mt-0.5">
                          {t.code} · {TASK_PRIORITY_LABELS[t.priority]} {t.dueDate ? `· ${formatIstanbulDate(t.dueDate)}` : ''}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SurfaceCard>
      )}

      {activeTab === 'announcements' && (
        <SurfaceCard className="space-y-3">
          <SectionHeader
            title="Duyurular"
            subtitle="Sanatsal yönetim ve koordinatörlük duyuruları"
          />
          {announcements.length === 0 ? (
            <EmptyState
              icon="campaign"
              title="Duyuru bulunmuyor"
              description="Kurum içi ve topluluk duyuruları burada yayımlanır."
            />
          ) : (
            <div className="space-y-3">
              {announcements.map((a) => (
                <div
                  key={a.id}
                  className="p-4 rounded-xl border border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9]/70 dark:bg-slate-900/50 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#1A1C1C] dark:text-white">{a.title}</h3>
                    <span className="font-mono text-[11px] text-[#434655] dark:text-slate-400">
                      {formatIstanbulDate(a.publishedAt)}
                    </span>
                  </div>
                  <p className="text-[#434655] dark:text-slate-300 whitespace-pre-wrap leading-relaxed">{a.body}</p>
                  {a.requiresAcknowledgement && !a.acknowledged && (
                    <button
                      type="button"
                      onClick={() => void handleAckAnnouncement(a.id)}
                      className="px-3 py-1.5 rounded-lg bg-[#004AC6] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Okudum / Onaylıyorum
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      )}

      {/* Score Measure Annotations Drawer */}
      {activeScoreForNotes &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex justify-end bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setActiveScoreForNotes(null)}
            role="dialog"
            aria-modal="true"
            aria-label="Nota ölçü notları"
          >
          <div
            className="w-full max-w-md bg-white dark:bg-[#161B22] h-full overflow-y-auto border-l border-[#E8E8E8] dark:border-slate-800 p-6 flex flex-col justify-between shadow-2xl cmp-modal-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#E8E8E8] dark:border-slate-800">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-wider text-[#004AC6] dark:text-blue-400">
                    {activeScoreForNotes.partName} · {activeScoreForNotes.version}
                  </p>
                  <h3 className="font-bold text-lg text-[#1A1C1C] dark:text-white mt-0.5">
                    {activeScoreForNotes.workTitle}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveScoreForNotes(null)}
                  aria-label="Ölçü notları çekmecesini kapat"
                  className="p-1.5 rounded-xl text-[#434655] dark:text-slate-400 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>

              <div className="mt-4 space-y-3">
                {(activeScoreForNotes.annotations || []).length === 0 ? (
                  <EmptyState
                    icon="edit_note"
                    title="Henüz ölçü notu yok"
                    description="Yay, nefes, dinamik veya prova işareti notlarınızı aşağıdan ekleyebilirsiniz."
                  />
                ) : (
                  (activeScoreForNotes.annotations || []).map((a: any) => (
                    <div
                      key={a.id}
                      className="p-3.5 rounded-xl border border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-slate-900/70 text-xs"
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="font-semibold text-[#004AC6] dark:text-blue-400">{a.measureRef}</span>
                        <span className="text-[#434655] dark:text-slate-400">{a.authorName}</span>
                      </div>
                      <p className="mt-1.5 leading-relaxed text-[#1A1C1C] dark:text-slate-200">{a.note}</p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <form
              onSubmit={handleAddAnnotation}
              className="mt-6 pt-4 border-t border-[#E8E8E8] dark:border-slate-800 space-y-2.5 text-xs"
            >
              <input
                type="text"
                value={measureRef}
                onChange={(e) => setMeasureRef(e.target.value)}
                placeholder="Ölçü / Bölüm (Örn: Ölçü 42–48, Prova işareti B)"
                className={inputCls}
              />
              <textarea
                rows={3}
                required
                value={annotationText}
                onChange={(e) => setAnnotationText(e.target.value)}
                placeholder="Yay, nefes, dinamik veya düzeltme notunuz..."
                className="w-full px-3 py-2 text-xs rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#004AC6]"
              />
              <PrimaryButton type="submit" className="w-full h-10">
                <span className="material-symbols-outlined text-[16px]">add_comment</span>
                <span>Ölçü Notu Ekle</span>
              </PrimaryButton>
            </form>
          </div>
        </div>,
          document.body,
        )}
    </div>
  );
}
