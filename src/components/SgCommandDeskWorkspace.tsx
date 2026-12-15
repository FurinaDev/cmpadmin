import React, { useEffect, useState, useCallback } from 'react';
import { CheckCircle2, ArrowUpRight, ClipboardList, RefreshCw, AlertCircle, Calendar, Mail } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

interface SgCommandDeskWorkspaceProps {
  actorRole: string;
  units: { id: number; name: string; slug: string }[];
  onNavigate?: (path: string) => void;
}

const STATUS_LABELS: Record<string, string> = {
  new: 'Yeni Direktif',
  triaged: 'İncelendi',
  in_progress: 'İşlemde',
  delegated: 'Birime Aktarıldı',
  escalated_to_founder: 'Kurucu İncelemesinde',
  resolved: 'Çözüldü',
};

const PRIORITY_LABELS: Record<string, string> = {
  low: 'Düşük',
  normal: 'Normal',
  high: 'Yüksek',
  critical: 'Kritik',
};

export function SgCommandDeskWorkspace({ actorRole, units, onNavigate }: SgCommandDeskWorkspaceProps) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'directives' | 'escalations' | 'operations' | 'reports'>('directives');
  const [noteById, setNoteById] = useState<Record<number, string>>({});
  const [unitById, setUnitById] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [reports, setReports] = useState<any[]>([]);
  const [reportPeriod, setReportPeriod] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [generatingReport, setGeneratingReport] = useState(false);
  const [reportNotice, setReportNotice] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, repRes] = await Promise.all([
        apiRequest<any>('/v4/sg-desk/overview'),
        apiRequest<{ reports: any[] }>('/v41/sg/reports').catch(() => ({ reports: [] })),
      ]);
      setData(res);
      setReports(repRes.reports || []);
    } catch (err: any) {
      setError(err?.message || 'Genel Sekreterlik Operasyon Masası yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleGenerateReport = async (sendToFounder: boolean) => {
    setGeneratingReport(true);
    setReportNotice(null);
    try {
      await apiRequest('/v41/sg/reports/generate', {
        method: 'POST',
        body: { periodType: reportPeriod, sendToFounder },
      });
      setReportNotice(
        sendToFounder
          ? 'Operasyon raporu oluşturuldu ve Kurucuya iletildi.'
          : 'Operasyon raporu taslağı oluşturuldu.',
      );
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Rapor üretilemedi.');
    } finally {
      setGeneratingReport(false);
    }
  };

  const updateDirective = async (
    id: number,
    payload: {
      status?: string;
      convertToTask?: boolean;
      sgNotes?: string;
      founderEscalationNote?: string;
      unitId?: number | null;
    },
  ) => {
    setBusyId(id);
    try {
      await apiRequest(`/v4/sg-desk/directives/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Direktif güncellenemedi.');
    } finally {
      setBusyId(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="p-6 text-sm text-[#6B7280] dark:text-slate-400">
        Genel Sekreterlik Operasyon Masası yükleniyor...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div role="alert" className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-[#161B22] p-6 text-sm text-rose-700 dark:text-rose-400">
        {error}
      </div>
    );
  }

  const counts = data?.counts || {};
  const directives: any[] = data?.directives || [];
  const escalations: any[] = data?.founderEscalations || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#1A1C1C] dark:text-white">
            Genel Sekreterlik Operasyon Masası
          </h1>
          <p className="text-xs text-[#6B7280] dark:text-slate-400">
            Kurucu direktifleri, geciken işler, bekleyen onaylar ve yalnızca üst karar gerektiren eskalasyon kuyruğu
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#161B22] text-xs font-medium text-[#1A1C1C] dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Yenile
        </button>
      </div>

      {/* Single-elevation KPI strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-3.5">
          <div className="text-[11px] font-medium text-[#6B7280] dark:text-slate-400">Yeni Direktif</div>
          <div className="text-2xl font-bold tabular-nums text-[#1A1C1C] dark:text-white mt-1">
            {counts.newDirectives ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-3.5">
          <div className="text-[11px] font-medium text-[#6B7280] dark:text-slate-400">Kurucu İncelemesi</div>
          <div className="text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400 mt-1">
            {counts.escalatedToFounder ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-3.5">
          <div className="text-[11px] font-medium text-[#6B7280] dark:text-slate-400">Gecikmiş Görev</div>
          <div className="text-2xl font-bold tabular-nums text-rose-700 dark:text-rose-400 mt-1">
            {counts.overdueTasks ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-3.5">
          <div className="text-[11px] font-medium text-[#6B7280] dark:text-slate-400">Bekleyen Onay</div>
          <div className="text-2xl font-bold tabular-nums text-[#1A1C1C] dark:text-white mt-1">
            {counts.pendingApprovals ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-3.5">
          <div className="text-[11px] font-medium text-[#6B7280] dark:text-slate-400">Birimler Arası Talep</div>
          <div className="text-2xl font-bold tabular-nums text-[#1A1C1C] dark:text-white mt-1">
            {counts.openCrossUnit ?? 0}
          </div>
        </div>
      </div>

      {/* Tab selector */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#E5E7EB] dark:border-slate-800 pb-2">
        {[
          { id: 'directives', label: `Direktif Gelen Kutusu (${directives.length})` },
          { id: 'escalations', label: `Kurucu İnceleme Kuyruğu (${escalations.length})` },
          { id: 'operations', label: 'Operasyonel İzleme' },
          { id: 'reports', label: `Operasyon Raporları (${reports.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as any)}
            className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              activeTab === tab.id
                ? 'bg-[#004AC6] text-white'
                : 'text-[#434655] dark:text-slate-400 hover:bg-[#F3F4F6] dark:hover:bg-slate-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'directives' && (
        <div className="space-y-3">
          {directives.length === 0 ? (
            <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-6 text-center text-xs text-[#6B7280] dark:text-slate-400">
              Henüz yönlendirilmiş kurucu direktifi bulunmuyor. Ana sayfadaki Hızlı Yakalama çubuğundan tek satırda talimat oluşturabilirsiniz.
            </div>
          ) : (
            directives.map((d) => (
              <div
                key={d.id}
                className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-[#1A1C1C] dark:text-white">{d.title}</h3>
                    <p className="text-xs text-[#6B7280] dark:text-slate-400">
                      {STATUS_LABELS[d.status] || d.status} · Öncelik: {PRIORITY_LABELS[d.priority] || d.priority} · Yapı: {d.entitySlug}
                      {d.unitName ? ` · Birim: ${d.unitName}` : ''}
                      {d.followUpDate ? ` · Takip: ${d.followUpDate}` : ''}
                    </p>
                  </div>
                  {d.linkedTaskId && (
                    <button
                      type="button"
                      onClick={() => onNavigate?.('/tasks')}
                      className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      Görev #{d.linkedTaskId} <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {d.rawText && d.rawText !== d.title && (
                  <p className="text-xs text-[#434655] dark:text-slate-300 bg-[#F9FAFB] dark:bg-[#0D1117] rounded-lg p-2.5">
                    {d.rawText}
                  </p>
                )}

                {d.sgNotes && (
                  <p className="text-xs text-[#1A1C1C] dark:text-slate-200">
                    <span className="font-semibold">Genel Sekreterlik Notu:</span> {d.sgNotes}
                  </p>
                )}

                {d.status !== 'resolved' && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-2 border-t border-[#F0F1F3] dark:border-slate-800">
                    <select
                      aria-label={`Direktif #${d.id} birim seçimi`}
                      value={unitById[d.id] ?? (d.unitId ? String(d.unitId) : '')}
                      onChange={(e) => setUnitById((prev) => ({ ...prev, [d.id]: e.target.value }))}
                      className="h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                    >
                      <option value="">Birim seç (isteğe bağlı)</option>
                      {units.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={noteById[d.id] ?? ''}
                      onChange={(e) => setNoteById((prev) => ({ ...prev, [d.id]: e.target.value }))}
                      placeholder="Koordinasyon veya eskalasyon notu..."
                      className="h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                    />
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {!d.linkedTaskId && (
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() =>
                            void updateDirective(d.id, {
                              convertToTask: true,
                              unitId: unitById[d.id] ? Number(unitById[d.id]) : d.unitId,
                              sgNotes: noteById[d.id] || d.sgNotes,
                            })
                          }
                          className="h-8 px-2.5 rounded-lg bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ClipboardList className="w-3.5 h-3.5" />
                          Göreve Dönüştür
                        </button>
                      )}
                      {d.status !== 'escalated_to_founder' && (
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() =>
                            void updateDirective(d.id, {
                              status: 'escalated_to_founder',
                              founderEscalationNote: noteById[d.id] || 'Kurucu onayı/kararı gerekiyor.',
                            })
                          }
                          className="h-8 px-2.5 rounded-lg border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-xs font-semibold cursor-pointer"
                        >
                          Kurucuya Eskale Et
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === d.id}
                        onClick={() =>
                          void updateDirective(d.id, {
                            status: 'resolved',
                            sgNotes: noteById[d.id] || d.sgNotes,
                          })
                        }
                        className="h-8 px-2.5 rounded-lg border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Çözüldü
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === 'escalations' && (
        <div className="space-y-3">
          {escalations.length === 0 ? (
            <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-6 text-center text-xs text-[#6B7280] dark:text-slate-400">
              Kurucu incelemesi bekleyen eskalasyon kaydı yok. Rutin operasyon Genel Sekreterlik tarafından yönetiliyor.
            </div>
          ) : (
            escalations.map((e) => (
              <div
                key={e.id}
                className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-white dark:bg-[#161B22] p-4 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#1A1C1C] dark:text-white">{e.title}</h3>
                  <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                    {PRIORITY_LABELS[e.priority] || e.priority}
                  </span>
                </div>
                {e.founderEscalationNote && (
                  <p className="text-xs text-[#434655] dark:text-slate-300">
                    Eskalasyon Gerekçesi: {e.founderEscalationNote}
                  </p>
                )}
                {actorRole === 'general_artistic_director' && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => void updateDirective(e.id, { status: 'resolved', sgNotes: 'Kurucu tarafından onaylanarak sonuçlandırıldı.' })}
                      className="h-8 px-3 rounded-lg bg-[#004AC6] text-white text-xs font-semibold cursor-pointer"
                    >
                      Kurucu Kararıyla Kapat
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === 'operations' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280] flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-rose-600" /> Gecikmiş Görevler
            </h3>
            {(data?.overdueTasks || []).length === 0 ? (
              <p className="text-xs text-[#6B7280]">Gecikmiş görev kaydı yok.</p>
            ) : (
              <ul className="divide-y divide-[#F0F1F3] dark:divide-slate-800 text-xs">
                {(data?.overdueTasks || []).map((t: any) => (
                  <li key={t.id} className="py-2 flex items-center justify-between gap-2">
                    <span className="font-medium text-[#1A1C1C] dark:text-slate-100">{t.title}</span>
                    <span className="text-[#6B7280] tabular-nums shrink-0">
                      {t.unitName || 'Genel'} · {t.dueDate}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280] flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#004AC6]" /> Bekleyen Onaylar & Birimler Arası Talepler
            </h3>
            {(data?.pendingApprovals || []).length === 0 && (data?.openCrossUnit || []).length === 0 ? (
              <p className="text-xs text-[#6B7280]">Bekleyen onay veya açık birim talebi yok.</p>
            ) : (
              <ul className="divide-y divide-[#F0F1F3] dark:divide-slate-800 text-xs">
                {(data?.pendingApprovals || []).map((a: any) => (
                  <li key={`a-${a.id}`} className="py-2 flex items-center justify-between gap-2">
                    <span className="font-medium text-[#1A1C1C] dark:text-slate-100">{a.title}</span>
                    <span className="text-[#6B7280] shrink-0">Onay · {a.unitName || a.category}</span>
                  </li>
                ))}
                {(data?.openCrossUnit || []).map((c: any) => (
                  <li key={`c-${c.id}`} className="py-2 flex items-center justify-between gap-2">
                    <span className="font-medium text-[#1A1C1C] dark:text-slate-100">{c.title}</span>
                    <span className="text-[#6B7280] shrink-0">{c.code} · {c.targetUnitName}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 space-y-2.5 lg:col-span-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280] flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-[#004AC6]" /> Yanıt Bekleyen Kurumsal E-postalar
            </h3>
            {(data?.unansweredMail || []).length === 0 ? (
              <p className="text-xs text-[#6B7280]">Yanıt bekleyen e-posta kaydı yok.</p>
            ) : (
              <ul className="divide-y divide-[#F0F1F3] dark:divide-slate-800 text-xs">
                {(data?.unansweredMail || []).map((m: any) => (
                  <li key={m.id} className="py-2 flex items-center justify-between gap-2">
                    <span className="font-medium text-[#1A1C1C] dark:text-slate-100">{m.subject}</span>
                    <span className="text-[#6B7280] shrink-0">{m.mailboxEmail} · {m.fromAddress}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {activeTab === 'reports' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="text-sm font-bold text-[#1A1C1C] dark:text-white">
                Günlük / Haftalık / Aylık Operasyon Raporu
              </h2>
              <p className="text-xs text-[#6B7280] dark:text-slate-400">
                Gerçek görev, birim ve onay verilerinden özet oluşturup tek tıkla Kurucuya iletin.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Rapor dönemi"
                value={reportPeriod}
                onChange={(e) => setReportPeriod(e.target.value as any)}
                className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs font-semibold"
              >
                <option value="daily">Günlük Rapor</option>
                <option value="weekly">Haftalık Rapor</option>
                <option value="monthly">Aylık Rapor</option>
              </select>
              <button
                type="button"
                disabled={generatingReport}
                onClick={() => void handleGenerateReport(false)}
                className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 text-xs font-semibold text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F3F4F6] dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                Taslak Oluştur
              </button>
              <button
                type="button"
                disabled={generatingReport}
                onClick={() => void handleGenerateReport(true)}
                className="h-9 px-4 rounded-lg bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {generatingReport ? 'Hazırlanıyor...' : 'Oluştur ve Kurucuya Gönder'}
              </button>
            </div>
          </div>

          {reportNotice && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
              {reportNotice}
            </div>
          )}

          {reports.length === 0 ? (
            <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-6 text-center text-xs text-[#6B7280]">
              Henüz oluşturulmuş operasyon raporu bulunmuyor.
            </div>
          ) : (
            <div className="space-y-3">
              {reports.map((rep) => (
                <article
                  key={rep.id}
                  className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[#1A1C1C] dark:text-white">{rep.title}</h3>
                      <p className="text-[11px] text-[#6B7280] dark:text-slate-400">
                        Hazırlayan: {rep.createdByName} · {rep.sentToFounderAt ? 'Kurucuya iletildi' : 'Taslak'}
                      </p>
                    </div>
                    <span className="text-[11px] font-mono text-[#6B7280] tabular-nums">
                      {rep.metrics?.openTasks ?? 0} açık · {rep.metrics?.completedInPeriod ?? 0} tamamlanan
                    </span>
                  </div>
                  <p className="text-xs text-[#1A1C1C] dark:text-slate-200 leading-relaxed whitespace-pre-line">
                    {rep.summaryText}
                  </p>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
