import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Globe,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import { FinanceOverviewPanel } from './Stage10Panels.tsx';

interface FundingOpportunitiesWorkspaceProps {
  units: { id: number; name: string }[];
  isExecutive: boolean;
}

const ELIGIBILITY_LABELS: Record<string, { label: string; cls: string }> = {
  derneklesme_oncesi_uygun: { label: 'Dernekleşme Öncesi Uygun', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  derneklesme_sonrasi_uygun: { label: 'Dernekleşme Sonrası Uygun', cls: 'bg-[#EFF6FF] text-[#004AC6] border-[#BFDBFE]' },
  ortak_kurum_gerekli: { label: 'Ortak Kurum Gerekli', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  inceleniyor: { label: 'İnceleniyor', cls: 'bg-[#F3F3F3] text-[#434655] border-[#E8E8E8]' },
  uygun_degil: { label: 'Uygun Değil', cls: 'bg-red-50 text-red-700 border-red-200' },
  suresi_doldu: { label: 'Süresi Doldu', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const APP_STATUS_LABELS: Record<string, string> = {
  takipte: 'Takipte',
  hazirlikta: 'Başvuru Hazırlığında',
  basvuruldu: 'Başvuruldu',
  kabul_edildi: 'Kabul Edildi',
  reddedildi: 'Reddedildi',
  arsivlendi: 'Arşivlendi',
};

export const FundingOpportunitiesWorkspace: React.FC<FundingOpportunitiesWorkspaceProps> = ({ units }) => {
  const [sources, setSources] = useState<any[]>([]);
  const [opportunities, setOpportunities] = useState<any[]>([]);
  const [scanLogs, setScanLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [tab, setTab] = useState<'opportunities' | 'finance' | 'sources' | 'logs'>('opportunities');
  const [filterEligibility, setFilterEligibility] = useState('all');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [showOppForm, setShowOppForm] = useState(false);
  const [oppTitle, setOppTitle] = useState('');
  const [oppFunder, setOppFunder] = useState('');
  const [oppUrl, setOppUrl] = useState('');
  const [oppDeadline, setOppDeadline] = useState('');
  const [oppBudgetMax, setOppBudgetMax] = useState('');
  const [oppCurrency, setOppCurrency] = useState('EUR');
  const [oppEligibility, setOppEligibility] = useState('derneklesme_sonrasi_uygun');
  const [oppUnitId, setOppUnitId] = useState('');
  const [oppSummary, setOppSummary] = useState('');
  const [oppAiNote, setOppAiNote] = useState('');

  const [showSrcForm, setShowSrcForm] = useState(false);
  const [srcName, setSrcName] = useState('');
  const [srcUrl, setSrcUrl] = useState('');
  const [srcRegion, setSrcRegion] = useState('Avrupa Birliği / Uluslararası');

  const loadData = useCallback(async () => {
    setError('');
    try {
      const res = await api.get<{ sources: any[]; opportunities: any[]; scanLogs: any[] }>('/funding/overview');
      setSources(res.sources || []);
      setOpportunities(res.opportunities || []);
      setScanLogs(res.scanLogs || []);
    } catch (e: any) {
      setError(e?.message || 'Fon takip verileri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleAddOpportunity(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api.post('/funding/opportunities', {
        title: oppTitle,
        funderName: oppFunder,
        officialUrl: oppUrl,
        deadlineDate: oppDeadline || null,
        budgetMax: Number(oppBudgetMax) || 0,
        currency: oppCurrency,
        eligibilityStatus: oppEligibility,
        ownerUnitId: oppUnitId ? Number(oppUnitId) : null,
        officialSummary: oppSummary,
        aiCommentary: oppAiNote,
      });
      setOppTitle('');
      setOppFunder('');
      setOppUrl('');
      setOppSummary('');
      setOppAiNote('');
      setShowOppForm(false);
      setFeedback('Doğrulanmış fon fırsatı kaydı eklendi.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Fon fırsatı eklenemedi.');
    }
  }

  async function handleAddSource(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api.post('/funding/sources', {
        name: srcName,
        officialUrl: srcUrl,
        countryRegion: srcRegion,
      });
      setSrcName('');
      setSrcUrl('');
      setShowSrcForm(false);
      setFeedback('Resmi fon kaynağı tarama listesine eklendi.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Fon kaynağı eklenemedi.');
    }
  }

  async function handleRunScan() {
    setScanning(true);
    setError('');
    setFeedback('');
    try {
      const res = await api.post<{ scannedCount: number }>('/funding/scan', {});
      setFeedback(`${res.scannedCount} resmi fon kaynağı doğrulandı. Ayrıntılar Tarama Günlükleri sekmesinde kaydedildi.`);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Kaynak doğrulama taraması başarısız.');
    } finally {
      setScanning(false);
    }
  }

  async function handleUpdateOppStatus(id: number, patch: Record<string, any>) {
    try {
      await api.patch(`/funding/opportunities/${id}`, patch);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Durum güncellenemedi.');
    }
  }

  const filteredOpps =
    filterEligibility === 'all'
      ? opportunities
      : opportunities.filter((o) => o.eligibilityStatus === filterEligibility);

  return (
    <div className="space-y-5 cmp-enter">
      {/* Header */}
      <div className="bg-white border border-[#E8E8E8] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#004AC6]">
            Kaynak Geliştirme & Hibe Merkezi
          </p>
          <h1 className="text-xl font-bold text-[#1A1C1C] mt-0.5 tracking-tight">
            Fon Takip, Tüzel Kişilik Uygunluğu & Kaynak Doğrulama
          </h1>
          <p className="text-xs text-[#434655] mt-1">
            Tüm fon fırsatları yalnızca doğrulanabilir resmi HTTPS bağlantıları ile kaydedilir; resmi özet ve yapay zekâ/ekip yorumu kesin olarak ayrılır.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRunScan}
            disabled={scanning || sources.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[#E8E8E8] bg-white text-[#1A1C1C] hover:bg-[#F3F3F3] disabled:opacity-45"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Kaynaklar Doğrulanıyor...' : 'Resmi Kaynakları Doğrula'}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('opportunities');
              setShowOppForm((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#004AC6] text-white hover:bg-[#2563EB]"
          >
            <Plus className="w-3.5 h-3.5" />
            Fon Fırsatı Ekle
          </button>
        </div>
      </div>

      {/* Policy Notice */}
      <div className="bg-[#EFF6FF] border border-[#BFDBFE] rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-[#004AC6]">
        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
        <p>
          <strong>Doğrulama İlkesi:</strong> ÇMP Core hiçbir zaman uydurma fon veya sahte son başvuru tarihi üretmez.
          Her kayıt resmi <code className="font-mono">https://</code> kaynağı, doğrulama tarihi ve ÇMP&apos;nin dernekleşme/tüzel kişilik uygunluk statüsüyle birlikte tutulur.
        </p>
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>}
      {feedback && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700">{feedback}</div>}

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E8E8] pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['opportunities', `Fon Fırsatları (${opportunities.length})`],
              ['finance', 'Bütçe & Sponsorluk'],
              ['sources', `Resmi Kaynak Listesi (${sources.length})`],
              ['logs', `Doğrulama Tarama Günlükleri (${scanLogs.length})`],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                tab === k ? 'bg-[#1A1C1C] text-white' : 'bg-white border border-[#E8E8E8] text-[#434655] hover:bg-[#F3F3F3]'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        {tab === 'opportunities' && (
          <select
            value={filterEligibility}
            onChange={(e) => setFilterEligibility(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[#E8E8E8] bg-white text-xs text-[#1A1C1C]"
          >
            <option value="all">Tüm Uygunluk Durumları</option>
            {Object.entries(ELIGIBILITY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Inline Add Opportunity Form */}
      {showOppForm && tab === 'opportunities' && (
        <form onSubmit={handleAddOpportunity} className="bg-white border border-[#004AC6]/25 rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#1A1C1C]">Yeni Doğrulanmış Fon / Hibe Fırsatı</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              required
              value={oppTitle}
              onChange={(e) => setOppTitle(e.target.value)}
              placeholder="Fon / Çağrı Başlığı *"
              className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
            />
            <input
              required
              value={oppFunder}
              onChange={(e) => setOppFunder(e.target.value)}
              placeholder="Fon Sağlayıcı Kurum *"
              className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
            />
            <input
              required
              type="url"
              value={oppUrl}
              onChange={(e) => setOppUrl(e.target.value)}
              placeholder="Resmi Kaynak URL (https://...) *"
              className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
            />
            <select
              value={oppEligibility}
              onChange={(e) => setOppEligibility(e.target.value)}
              className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
            >
              {Object.entries(ELIGIBILITY_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={oppDeadline}
              onChange={(e) => setOppDeadline(e.target.value)}
              className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
            />
            <div className="flex gap-2">
              <input
                type="number"
                value={oppBudgetMax}
                onChange={(e) => setOppBudgetMax(e.target.value)}
                placeholder="Üst Bütçe"
                className="flex-1 px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
              />
              <select
                value={oppCurrency}
                onChange={(e) => setOppCurrency(e.target.value)}
                className="w-24 px-2 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
              >
                <option value="EUR">EUR</option>
                <option value="USD">USD</option>
                <option value="TRY">TRY</option>
              </select>
            </div>
            <select
              value={oppUnitId}
              onChange={(e) => setOppUnitId(e.target.value)}
              className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
            >
              <option value="">Sorumlu Birim (Opsiyonel)</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
            <textarea
              value={oppSummary}
              onChange={(e) => setOppSummary(e.target.value)}
              placeholder="Resmi çağrı özeti (doğrudan kaynaktan doğrulanan şartlar)"
              rows={2}
              className="md:col-span-2 px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
            />
            <textarea
              value={oppAiNote}
              onChange={(e) => setOppAiNote(e.target.value)}
              placeholder="Kurumsal Değerlendirme / Yapay Zekâ Taslak Yorumu (resmi şartlardan ayrı tutulur)"
              rows={2}
              className="md:col-span-3 px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowOppForm(false)}
              className="px-3.5 py-2 rounded-lg border border-[#E8E8E8] text-xs font-medium text-[#434655]"
            >
              İptal
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#004AC6] text-white text-xs font-semibold hover:bg-[#2563EB]"
            >
              Fon Kaydını Oluştur
            </button>
          </div>
        </form>
      )}

      {/* Tab Content */}
      {loading ? (
        <div className="bg-white border border-[#E8E8E8] rounded-xl p-10 text-center text-sm text-[#434655]">
          Yükleniyor...
        </div>
      ) : tab === 'opportunities' ? (
        filteredOpps.length === 0 ? (
          <div className="bg-white border border-[#E8E8E8] rounded-xl p-10 text-center space-y-2">
            <Globe className="w-8 h-8 text-[#434655]/40 mx-auto" />
            <p className="text-sm font-semibold text-[#1A1C1C]">Henüz doğrulanmış fon fırsatı kaydı bulunmamaktadır.</p>
            <p className="text-xs text-[#434655]">
              &ldquo;Fon Fırsatı Ekle&rdquo; ile resmi bağlantısı doğrulanmış kültür-sanat hibelerini takip etmeye başlayabilirsiniz.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredOpps.map((o) => {
              const elig = ELIGIBILITY_LABELS[o.eligibilityStatus] || ELIGIBILITY_LABELS.inceleniyor;
              return (
                <div key={o.id} className="bg-white border border-[#E8E8E8] rounded-xl p-5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded border ${elig.cls}`}>
                        {elig.label}
                      </span>
                      <h3 className="text-base font-bold text-[#1A1C1C] mt-1.5">{o.title}</h3>
                      <p className="text-xs text-[#434655]">{o.funderName}</p>
                    </div>
                    <a
                      href={o.officialUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F3F3F3] text-[#004AC6] text-xs font-medium hover:bg-[#EFF6FF] shrink-0"
                    >
                      Resmi Kaynak
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs bg-[#F9F9F9] rounded-lg p-2.5 border border-[#E8E8E8]">
                    <div>
                      <span className="text-[10px] text-[#434655] block">Son Başvuru</span>
                      <span className="font-semibold text-[#1A1C1C]">{o.deadlineDate || 'Belirtilmedi'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-[#434655] block">Üst Bütçe</span>
                      <span className="font-semibold text-[#1A1C1C]">
                        {o.budgetMax > 0 ? `${o.budgetMax.toLocaleString('tr-TR')} ${o.currency}` : 'Değişken'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-[#434655] block">Doğrulama</span>
                      <span className="font-semibold text-[#1A1C1C]">{String(o.verifiedAt || '').slice(0, 10)}</span>
                    </div>
                  </div>

                  {o.officialSummary && (
                    <div className="text-xs text-[#1A1C1C] leading-relaxed">
                      <span className="font-semibold text-[#434655] block mb-0.5">Resmi Çağrı Özeti:</span>
                      {o.officialSummary}
                    </div>
                  )}

                  {o.aiCommentary && (
                    <div className="p-2.5 rounded-lg bg-[#EFF6FF]/60 border border-[#BFDBFE] text-xs text-[#1A1C1C]">
                      <span className="inline-flex items-center gap-1 font-semibold text-[#004AC6] mb-0.5">
                        <Sparkles className="w-3 h-3" /> Kurumsal Değerlendirme / Yorum:
                      </span>
                      <p>{o.aiCommentary}</p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E8E8E8]">
                    <select
                      value={o.applicationStatus}
                      onChange={(e) => handleUpdateOppStatus(o.id, { applicationStatus: e.target.value })}
                      className="px-2.5 py-1 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs font-medium text-[#1A1C1C]"
                    >
                      {Object.entries(APP_STATUS_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => handleUpdateOppStatus(o.id, { markVerified: true })}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#004AC6] hover:underline"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Bugün Doğrulandı İşaretle
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : tab === 'sources' ? (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowSrcForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1A1C1C] text-white text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              Resmi Kaynak Ekle
            </button>
          </div>
          {showSrcForm && (
            <form onSubmit={handleAddSource} className="bg-white border border-[#E8E8E8] rounded-xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                required
                value={srcName}
                onChange={(e) => setSrcName(e.target.value)}
                placeholder="Kurum / Fon Kaynağı Adı *"
                className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
              />
              <input
                required
                type="url"
                value={srcUrl}
                onChange={(e) => setSrcUrl(e.target.value)}
                placeholder="Resmi HTTPS URL *"
                className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
              />
              <input
                value={srcRegion}
                onChange={(e) => setSrcRegion(e.target.value)}
                placeholder="Bölge / Kapsam"
                className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
              />
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#004AC6] text-white text-xs font-semibold">
                Kaynağı Kaydet
              </button>
            </form>
          )}
          <div className="bg-white border border-[#E8E8E8] rounded-xl divide-y divide-[#E8E8E8]">
            {sources.length === 0 ? (
              <p className="p-8 text-center text-xs text-[#434655]">Henüz kayıtlı resmi fon kaynağı yok.</p>
            ) : (
              sources.map((s) => (
                <div key={s.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-[#1A1C1C]">{s.name}</p>
                    <a href={s.officialUrl} target="_blank" rel="noreferrer" className="text-xs text-[#004AC6] hover:underline">
                      {s.officialUrl}
                    </a>
                  </div>
                  <div className="text-right text-xs text-[#434655]">
                    <p>{s.countryRegion}</p>
                    <p className="text-[11px]">Son kontrol: {s.lastCheckedAt || 'Henüz taranmadı'}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : tab === 'finance' ? (
        <FinanceOverviewPanel units={units} />
      ) : (
        <div className="bg-white border border-[#E8E8E8] rounded-xl divide-y divide-[#E8E8E8]">
          {scanLogs.length === 0 ? (
            <p className="p-8 text-center text-xs text-[#434655]">Henüz kaynak doğrulama taraması yapılmadı.</p>
          ) : (
            scanLogs.map((l) => (
              <div key={l.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-semibold text-[#1A1C1C]">{l.sourceName}</p>
                  <p className="text-[#434655] mt-0.5">{l.message}</p>
                </div>
                <div className="text-right shrink-0">
                  <span
                    className={`inline-block px-2 py-0.5 rounded font-semibold ${
                      l.status === 'success'
                        ? 'bg-emerald-50 text-emerald-700'
                        : l.status === 'blocked'
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {l.status} {l.httpStatus ? `(HTTP ${l.httpStatus})` : ''}
                  </span>
                  <p className="text-[11px] text-[#434655] mt-0.5">{String(l.createdAt).slice(0, 16)}</p>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
