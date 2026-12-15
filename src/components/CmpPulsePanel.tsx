import React, { useEffect, useState, useCallback } from 'react';
import { apiRequest, formatIstanbulDate } from '../lib/api.ts';
import {
  UNIT_OPERATIONAL_STATUS_LABELS,
  type UnitOperationalStatus,
  type UserSummary,
} from '../domain/types.ts';

interface PulseUnit {
  id: number;
  slug: string;
  name: string;
  shortName: string;
  accentColor: string;
  operationalStatus: UnitOperationalStatus;
  operationalStatusLabel: string;
  operationalStatusNote: string;
  operationalStatusUpdatedAt: string | null;
  coordinatorName: string | null;
  openTaskCount: number;
  activeProjectCount: number;
  upcomingEventCount: number;
  canEditStatus: boolean;
}

interface PulsePayload {
  units: PulseUnit[];
  activeProjects: { id: number; code: string; title: string; status: string; unitName?: string; endDate?: string }[];
  upcomingEvents: { id: number; title: string; eventDate: string; venue?: string; unitName?: string }[];
  recentAnnouncements: { id: number; title: string; body: string; isPinned: boolean; createdAt: string; authorName?: string }[];
  openCalls: { id: number; title: string; callType: string; deadlineDate?: string }[];
  recentCompletions: { id: number; code: string; title: string; unitName?: string; completedAt?: string }[];
  opportunities: {
    id: number;
    unitId: number;
    unitName: string;
    title: string;
    description: string;
    effortLevel: string;
    dueDate?: string;
    pendingInterestCount: number;
    myInterestStatus: string | null;
  }[];
  pendingInterests: {
    id: number;
    opportunityId: number;
    opportunityTitle: string;
    unitId: number;
    unitName: string;
    userId: number;
    userName: string;
    note: string;
    createdAt: string;
  }[];
}

const STATUS_STYLE: Record<UnitOperationalStatus, string> = {
  active_production: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900',
  planning: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-900',
  awaiting_assignment: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900',
  needs_support: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900',
  quiet: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

interface CmpPulsePanelProps {
  currentUser: UserSummary;
  onNavigatePath: (path: string) => void;
  onChanged?: () => void;
}

export function CmpPulsePanel({ currentUser, onNavigatePath, onChanged }: CmpPulsePanelProps) {
  const [pulse, setPulse] = useState<PulsePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [editingUnitId, setEditingUnitId] = useState<number | null>(null);
  const [editStatus, setEditStatus] = useState<UnitOperationalStatus>('active_production');
  const [editNote, setEditNote] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);

  const [showNewOpp, setShowNewOpp] = useState(false);
  const [oppUnitId, setOppUnitId] = useState('');
  const [oppTitle, setOppTitle] = useState('');
  const [oppDesc, setOppDesc] = useState('');
  const [oppDue, setOppDue] = useState('');
  const [savingOpp, setSavingOpp] = useState(false);

  const [interestOppId, setInterestOppId] = useState<number | null>(null);
  const [interestNote, setInterestNote] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const isAdvisory = currentUser.globalRole === 'advisory_board';

  const loadPulse = useCallback(async () => {
    try {
      const data = await apiRequest<PulsePayload>('/v41/pulse');
      setPulse(data);
      if (!oppUnitId && data.units.length > 0) {
        const editable = data.units.find((u) => u.canEditStatus) || data.units[0];
        if (editable) setOppUnitId(String(editable.id));
      }
    } catch {
      // keep silent if unauthorized
    } finally {
      setLoading(false);
    }
  }, [oppUnitId]);

  useEffect(() => {
    void loadPulse();
  }, [loadPulse]);

  async function handleSaveUnitStatus(unitId: number) {
    setSavingStatus(true);
    try {
      await apiRequest(`/v41/units/${unitId}/status`, {
        method: 'PATCH',
        body: { operationalStatus: editStatus, operationalStatusNote: editNote },
      });
      setEditingUnitId(null);
      setFeedback('Birim durumu güncellendi.');
      await loadPulse();
    } catch (err: any) {
      setFeedback(err?.message || 'Durum güncellenemedi.');
    } finally {
      setSavingStatus(false);
    }
  }

  async function handleCreateOpportunity(e: React.FormEvent) {
    e.preventDefault();
    if (!oppUnitId || !oppTitle.trim()) return;
    setSavingOpp(true);
    try {
      await apiRequest('/v41/opportunities', {
        method: 'POST',
        body: {
          unitId: Number(oppUnitId),
          title: oppTitle.trim(),
          description: oppDesc.trim(),
          dueDate: oppDue,
        },
      });
      setOppTitle('');
      setOppDesc('');
      setOppDue('');
      setShowNewOpp(false);
      setFeedback('Destek ihtiyacı platformda paylaşıldı.');
      await loadPulse();
    } catch (err: any) {
      setFeedback(err?.message || 'Destek ihtiyacı eklenemedi.');
    } finally {
      setSavingOpp(false);
    }
  }

  async function handleSubmitInterest(oppId: number) {
    try {
      await apiRequest(`/v41/opportunities/${oppId}/interest`, {
        method: 'POST',
        body: { note: interestNote.trim() },
      });
      setInterestOppId(null);
      setInterestNote('');
      setFeedback('Görev alma talebiniz ilgili birim koordinatörüne iletildi.');
      await loadPulse();
    } catch (err: any) {
      setFeedback(err?.message || 'Talep gönderilemedi.');
    }
  }

  async function handleDecideInterest(interestId: number, status: 'accepted' | 'declined') {
    try {
      const res = await apiRequest<{ createdTaskCode?: string }>(`/v41/opportunities/interests/${interestId}`, {
        method: 'PATCH',
        body: { status, createTask: status === 'accepted' },
      });
      setFeedback(
        status === 'accepted'
          ? `Talep onaylandı${res.createdTaskCode ? ` ve ${res.createdTaskCode} görevi atandı.` : '.'}`
          : 'Talep kapatıldı.',
      );
      await loadPulse();
      onChanged?.();
    } catch (err: any) {
      setFeedback(err?.message || 'İşlem tamamlanamadı.');
    }
  }

  if (loading) {
    return (
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 animate-pulse space-y-3">
        <div className="h-5 w-40 rounded bg-slate-200 dark:bg-slate-800" />
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-slate-100 dark:bg-slate-800/70" />
          ))}
        </div>
      </section>
    );
  }

  if (!pulse) return null;

  const canCreateOpp = pulse.units.some((u) => u.canEditStatus);

  return (
    <section
      aria-label="CMP'de Şu An"
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
            CMP&apos;de Şu An
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Birimlerin güncel durumu, yaklaşan etkinlikler, duyurular ve destek ihtiyaçları.
          </p>
        </div>
        {feedback && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
            <span>{feedback}</span>
            <button type="button" onClick={() => setFeedback(null)} className="font-bold cursor-pointer">
              ×
            </button>
          </div>
        )}
      </div>

      {/* 5 Active Units Strip (Manual Operational Status + Real Open Counts, ZERO Fake %) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
        {pulse.units.map((u) => {
          const isEditing = editingUnitId === u.id;
          return (
            <div
              key={u.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 flex flex-col justify-between gap-2.5"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => !isAdvisory && onNavigatePath(`/units/${u.slug}`)}
                    className={`text-left text-xs font-bold text-slate-900 dark:text-white truncate ${
                      !isAdvisory ? 'hover:text-[#004AC6] cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    {u.name.replace(' Koordinatörlüğü', '')}
                  </button>
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: u.accentColor || '#004AC6' }}
                  />
                </div>

                {!isEditing ? (
                  <>
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                          STATUS_STYLE[u.operationalStatus]
                        }`}
                      >
                        {u.operationalStatusLabel}
                      </span>
                      {u.canEditStatus && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingUnitId(u.id);
                            setEditStatus(u.operationalStatus);
                            setEditNote(u.operationalStatusNote || '');
                          }}
                          className="text-[11px] font-medium text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          Değiştir
                        </button>
                      )}
                    </div>
                    {u.operationalStatusNote && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                        {u.operationalStatusNote}
                      </p>
                    )}
                  </>
                ) : (
                  <div className="space-y-2 pt-1">
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as UnitOperationalStatus)}
                      className="w-full px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                    >
                      {(Object.keys(UNIT_OPERATIONAL_STATUS_LABELS) as UnitOperationalStatus[]).map((k) => (
                        <option key={k} value={k}>
                          {UNIT_OPERATIONAL_STATUS_LABELS[k]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      placeholder="Kısa durum notu (isteğe bağlı)"
                      className="w-full px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                    />
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={savingStatus}
                        onClick={() => void handleSaveUnitStatus(u.id)}
                        className="px-2.5 py-1 rounded-lg bg-[#004AC6] text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Kaydet
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingUnitId(null)}
                        className="px-2 py-1 rounded-lg text-[11px] text-slate-500 hover:bg-slate-200/70 cursor-pointer"
                      >
                        İptal
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-200/70 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {!isAdvisory ? (
                  <span>{u.openTaskCount} açık iş</span>
                ) : (
                  <span>{u.activeProjectCount} proje</span>
                )}
                <span>
                  {u.activeProjectCount} proje · {u.upcomingEventCount} etkinlik
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Institutional Pulse Columns: Projects / Events / Announcements + Completions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Active Projects & Upcoming Events */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Yaklaşan Etkinlikler &amp; Projeler
            </h3>
            {!isAdvisory && (
              <button
                type="button"
                onClick={() => onNavigatePath('/events')}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
              >
                Tümü
              </button>
            )}
          </div>
          {pulse.upcomingEvents.length === 0 && pulse.activeProjects.length === 0 ? (
            <p className="text-xs text-slate-500">Yaklaşan etkinlik veya aktif proje kaydı henüz bulunmuyor.</p>
          ) : (
            <div className="space-y-2">
              {pulse.upcomingEvents.slice(0, 3).map((ev) => (
                <div
                  key={`ev-${ev.id}`}
                  className="flex items-start justify-between gap-2 text-xs pb-2 border-b border-slate-100 dark:border-slate-800 last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">{ev.title}</p>
                    <p className="text-[11px] text-slate-500 truncate">{ev.venue || ev.unitName || 'CMP Etkinliği'}</p>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 shrink-0 tabular-nums">
                    {formatIstanbulDate(ev.eventDate)}
                  </span>
                </div>
              ))}
              {pulse.activeProjects.slice(0, 3).map((pr) => (
                <div
                  key={`pr-${pr.id}`}
                  className="flex items-start justify-between gap-2 text-xs pb-2 border-b border-slate-100 dark:border-slate-800 last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">{pr.title}</p>
                    <p className="text-[11px] text-slate-500 truncate">{pr.unitName || 'Kurumsal Proje'}</p>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 shrink-0">{pr.code}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Announcements & Open Calls */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Duyurular &amp; Açık Çağrılar
            </h3>
            <button
              type="button"
              onClick={() => onNavigatePath('/announcements')}
              className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
            >
              Tümü
            </button>
          </div>
          {pulse.recentAnnouncements.length === 0 && pulse.openCalls.length === 0 ? (
            <p className="text-xs text-slate-500">Yayımlanmış yeni kurum duyurusu bulunmuyor.</p>
          ) : (
            <div className="space-y-2">
              {pulse.recentAnnouncements.slice(0, 3).map((a) => (
                <div
                  key={`ann-${a.id}`}
                  className="text-xs pb-2 border-b border-slate-100 dark:border-slate-800 last:border-0 last:pb-0"
                >
                  <p className="font-semibold text-slate-800 dark:text-slate-100 line-clamp-1">{a.title}</p>
                  <p className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">{a.body}</p>
                </div>
              ))}
              {pulse.openCalls.slice(0, 2).map((c) => (
                <div
                  key={`call-${c.id}`}
                  className="flex items-center justify-between gap-2 text-xs pt-1"
                >
                  <span className="font-medium text-[#004AC6] dark:text-blue-400 truncate">{c.title}</span>
                  {c.deadlineDate && (
                    <span className="text-[11px] font-mono text-slate-500 shrink-0 tabular-nums">
                      Son: {formatIstanbulDate(c.deadlineDate)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Görev Fırsatları & Destek İhtiyaçları (or Recent Completions for Advisory) */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {isAdvisory ? 'Kurumsal Takip' : 'Destek İhtiyaçları & Görev Fırsatları'}
            </h3>
            {canCreateOpp && !isAdvisory && (
              <button
                type="button"
                onClick={() => setShowNewOpp((v) => !v)}
                className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
              >
                {showNewOpp ? 'Kapat' : '+ İhtiyaç Ekle'}
              </button>
            )}
          </div>

          {showNewOpp && (
            <form onSubmit={handleCreateOpportunity} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 space-y-2 text-xs">
              <select
                value={oppUnitId}
                onChange={(e) => setOppUnitId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {pulse.units
                  .filter((u) => u.canEditStatus)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
              </select>
              <input
                type="text"
                required
                value={oppTitle}
                onChange={(e) => setOppTitle(e.target.value)}
                placeholder="Destek ihtiyacı başlığı"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="text"
                value={oppDesc}
                onChange={(e) => setOppDesc(e.target.value)}
                placeholder="Kısa açıklama (isteğe bağlı)"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={oppDue}
                  onChange={(e) => setOppDue(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="submit"
                  disabled={savingOpp}
                  className="px-3 py-1.5 rounded-lg bg-[#004AC6] text-white font-semibold cursor-pointer"
                >
                  Paylaş
                </button>
              </div>
            </form>
          )}

          {!isAdvisory && pulse.pendingInterests.length > 0 && (
            <div className="p-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 space-y-2">
              <p className="text-[11px] font-bold text-amber-900 dark:text-amber-300">
                Onay Bekleyen Görev Alma Talepleri ({pulse.pendingInterests.length})
              </p>
              {pulse.pendingInterests.slice(0, 3).map((req) => (
                <div key={req.id} className="text-xs flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {req.userName} → {req.opportunityTitle}
                    </p>
                    {req.note && <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">{req.note}</p>}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleDecideInterest(req.id, 'accepted')}
                      className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Onayla
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDecideInterest(req.id, 'declined')}
                      className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] cursor-pointer"
                    >
                      Reddet
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {!isAdvisory ? (
            pulse.opportunities.length === 0 ? (
              <div className="space-y-2">
                <p className="text-xs text-slate-500">Şu anda açık destek ihtiyacı bulunmuyor.</p>
                {pulse.recentCompletions.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                    <p className="text-[11px] font-semibold text-slate-500">Son Tamamlanan İşler</p>
                    {pulse.recentCompletions.slice(0, 3).map((c) => (
                      <p key={c.id} className="text-xs text-slate-700 dark:text-slate-300 truncate">
                        ✓ {c.title}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                {pulse.opportunities.slice(0, 4).map((opp) => (
                  <div
                    key={opp.id}
                    className="pb-2.5 border-b border-slate-100 dark:border-slate-800 last:border-0 last:pb-0 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">{opp.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {opp.unitName}
                          {opp.dueDate ? ` · Hedef: ${formatIstanbulDate(opp.dueDate)}` : ''}
                        </p>
                      </div>
                      {opp.myInterestStatus === 'pending' ? (
                        <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 shrink-0">
                          Talep iletildi
                        </span>
                      ) : opp.myInterestStatus === 'accepted' ? (
                        <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 shrink-0">
                          Atandı
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setInterestOppId(interestOppId === opp.id ? null : opp.id)}
                          className="px-2.5 py-1 rounded-lg border border-[#004AC6]/30 text-[#004AC6] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-[11px] font-semibold shrink-0 cursor-pointer"
                        >
                          Görev Almak İstiyorum
                        </button>
                      )}
                    </div>
                    {interestOppId === opp.id && (
                      <div className="flex items-center gap-1.5 pt-1">
                        <input
                          type="text"
                          value={interestNote}
                          onChange={(e) => setInterestNote(e.target.value)}
                          placeholder="Kısa notunuz (isteğe bağlı)"
                          className="flex-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSubmitInterest(opp.id)}
                          className="px-3 py-1 rounded-lg bg-[#004AC6] text-white text-xs font-semibold cursor-pointer"
                        >
                          Gönder
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )
          ) : (
            <p className="text-xs text-slate-500">
              Kurumsal duyurular ve ortak takvim üzerinden CMP faaliyetlerini düzenli olarak izleyebilirsiniz.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
