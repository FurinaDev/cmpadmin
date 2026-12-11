import React, { useCallback, useEffect, useState } from 'react';
import {
  Accessibility,
  Building2,
  CheckCircle2,
  FileCheck2,
  MessageSquarePlus,
  Music,
  Plus,
} from 'lucide-react';
import { api } from '../lib/api.ts';

const BRAILLE_STAGES = [
  { key: 'requested', label: '1. Talep Edildi' },
  { key: 'format_check', label: '2. Format Kontrolü' },
  { key: 'transcription', label: '3. Braille Transkripsiyon' },
  { key: 'proofing', label: '4. Son Okuma & Kontrol' },
  { key: 'delivered', label: '5. Teslim Edildi' },
];

export const AccessibilityCenterWorkspace: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'braille' | 'venues' | 'documents' | 'events' | 'requests'>('braille');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Braille form
  const [bTitle, setBTitle] = useState('');
  const [bComposer, setBComposer] = useState('');
  const [bPart, setBPart] = useState('Tam Partitür');
  const [bDue, setBDue] = useState('');

  // Venue form
  const [vName, setVName] = useState('');
  const [vCity, setVCity] = useState('İstanbul');
  const [vStepFree, setVStepFree] = useState(true);
  const [vRestroom, setVRestroom] = useState(true);
  const [vHearing, setVHearing] = useState(false);
  const [vTactile, setVTactile] = useState(false);
  const [vVerified, setVVerified] = useState(true);

  // Document QA form
  const [dTitle, setDTitle] = useState('');
  const [dAlt, setDAlt] = useState(true);
  const [dContrast, setDContrast] = useState(true);
  const [dScreenReader, setDScreenReader] = useState(false);

  // Request intake
  const [rCategory, setRCategory] = useState('Etkinlik Erişimi');
  const [rDesc, setRDesc] = useState('');

  const loadOverview = useCallback(async () => {
    setError('');
    try {
      const res = await api.get<any>('/accessibility/overview');
      setData(res);
    } catch (e: any) {
      setError(e?.message || 'Erişilebilirlik Merkezi verileri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  async function handleAddBraille(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/accessibility/braille', {
        workTitle: bTitle,
        composerName: bComposer,
        partName: bPart,
        dueDate: bDue || null,
      });
      setBTitle('');
      setBComposer('');
      setFeedback('Braille nota üretim iş akışı başlatıldı.');
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Braille kaydı oluşturulamadı.');
    }
  }

  async function handleStageChange(id: number, stage: string) {
    try {
      await api.patch(`/accessibility/braille/${id}`, { stage });
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Aşama güncellenemedi.');
    }
  }

  async function handleAddVenue(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/accessibility/venues', {
        venueName: vName,
        city: vCity,
        stepFreeEntry: vStepFree,
        accessibleRestroom: vRestroom,
        hearingLoop: vHearing,
        tactileGuidance: vTactile,
        isVerified: vVerified,
      });
      setVName('');
      setFeedback('Mekân erişilebilirlik profili kaydedildi.');
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Mekân profili kaydedilemedi.');
    }
  }

  async function handleAddDocCheck(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/accessibility/documents', {
        documentTitle: dTitle,
        altTextChecked: dAlt,
        contrastChecked: dContrast,
        screenReaderChecked: dScreenReader,
      });
      setDTitle('');
      setFeedback('Dijital belge erişilebilirlik kontrolü kaydedildi.');
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Belge kontrolü eklenemedi.');
    }
  }

  async function handleAddRequest(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/accessibility/requests', { category: rCategory, description: rDesc });
      setRDesc('');
      setFeedback('Erişilebilirlik talebi/geri bildirimi kaydedildi.');
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Talep kaydedilemedi.');
    }
  }

  async function handleResolveRequest(id: number, status: string) {
    try {
      await api.patch(`/accessibility/requests/${id}`, { status });
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Talep durumu güncellenemedi.');
    }
  }

  return (
    <div className="space-y-5 cmp-enter">
      <div className="bg-white border border-[#E8E8E8] rounded-xl p-5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#004AC6]">
          ÇMP Erişilebilirlik Merkezi · Kurum Geneli Standartlar
        </p>
        <h1 className="text-xl font-bold text-[#1A1C1C] mt-0.5 tracking-tight">
          Braille Nota Üretimi, Mekân Erişilebilirliği & Dijital Uyum Denetimi
        </h1>
        <p className="text-xs text-[#434655] mt-1">
          Konser mekânı profilleri, Braille nota transkripsiyon aşamaları, erişilebilir dijital yayın kontrolleri ve katılımcı geri bildirimleri tek merkezden yönetilir.
        </p>
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>}
      {feedback && <div className="p-3 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-xs text-[#004AC6]">{feedback}</div>}

      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#E8E8E8] pb-3">
        {(
          [
            ['braille', `Braille Nota Hattı (${data?.brailleJobs?.length || 0})`],
            ['venues', `Mekân Profilleri (${data?.venues?.length || 0})`],
            ['documents', `Dijital Belge QA (${data?.docChecks?.length || 0})`],
            ['events', `Etkinlik Kontrol (${data?.eventChecklists?.length || 0})`],
            ['requests', `Talep & Geri Bildirim (${data?.requests?.length || 0})`],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              tab === k ? 'bg-[#1A1C1C] text-white' : 'bg-white border border-[#E8E8E8] text-[#434655] hover:bg-[#F3F3F3]'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="bg-white border border-[#E8E8E8] rounded-xl p-10 text-center text-sm text-[#434655]">Yükleniyor...</div>
      ) : tab === 'braille' ? (
        <div className="space-y-4">
          <form onSubmit={handleAddBraille} className="bg-white border border-[#E8E8E8] rounded-xl p-4 grid grid-cols-1 md:grid-cols-5 gap-3">
            <input
              required
              value={bTitle}
              onChange={(e) => setBTitle(e.target.value)}
              placeholder="Eser Başlığı *"
              className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
            />
            <input
              value={bComposer}
              onChange={(e) => setBComposer(e.target.value)}
              placeholder="Besteci"
              className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
            />
            <input
              value={bPart}
              onChange={(e) => setBPart(e.target.value)}
              placeholder="Parti (Örn: Piyano / Tam)"
              className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
            />
            <input
              type="date"
              value={bDue}
              onChange={(e) => setBDue(e.target.value)}
              className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
            />
            <button type="submit" className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#004AC6] text-white text-xs font-semibold">
              <Plus className="w-3.5 h-3.5" />
              Braille İşi Başlat
            </button>
          </form>

          <div className="bg-white border border-[#E8E8E8] rounded-xl divide-y divide-[#E8E8E8]">
            {(data?.brailleJobs || []).length === 0 ? (
              <p className="p-8 text-center text-xs text-[#434655]">Henüz Braille nota üretim kaydı bulunmamaktadır.</p>
            ) : (
              data.brailleJobs.map((job: any) => (
                <div key={job.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-[#1A1C1C] flex items-center gap-1.5">
                      <Music className="w-4 h-4 text-[#004AC6]" />
                      {job.workTitle} {job.composerName ? `— ${job.composerName}` : ''}
                    </p>
                    <p className="text-xs text-[#434655] mt-0.5">
                      Parti: {job.partName} · Format: {job.sourceFormat} {job.dueDate ? `· Hedef: ${job.dueDate}` : ''}
                    </p>
                  </div>
                  <select
                    value={job.stage}
                    onChange={(e) => handleStageChange(job.id, e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs font-semibold text-[#1A1C1C]"
                  >
                    {BRAILLE_STAGES.map((st) => (
                      <option key={st.key} value={st.key}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </div>
              ))
            )}
          </div>
        </div>
      ) : tab === 'venues' ? (
        <div className="space-y-4">
          <form onSubmit={handleAddVenue} className="bg-white border border-[#E8E8E8] rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                required
                value={vName}
                onChange={(e) => setVName(e.target.value)}
                placeholder="Konser Salonu / Mekân Adı *"
                className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
              />
              <input
                value={vCity}
                onChange={(e) => setVCity(e.target.value)}
                placeholder="Şehir"
                className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
              />
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#004AC6] text-white text-xs font-semibold">
                Mekân Profili Ekle
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-[#434655]">
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={vStepFree} onChange={(e) => setVStepFree(e.target.checked)} />
                Basamaksız Giriş
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={vRestroom} onChange={(e) => setVRestroom(e.target.checked)} />
                Erişilebilir Tuvalet
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={vHearing} onChange={(e) => setVHearing(e.target.checked)} />
                İşitme Döngüsü (Hearing Loop)
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={vTactile} onChange={(e) => setVTactile(e.target.checked)} />
                Hissedilebilir Yüzey
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#004AC6]">
                <input type="checkbox" checked={vVerified} onChange={(e) => setVVerified(e.target.checked)} />
                Yerinde Doğrulandı
              </label>
            </div>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(data?.venues || []).length === 0 ? (
              <div className="md:col-span-2 bg-white border border-[#E8E8E8] rounded-xl p-8 text-center text-xs text-[#434655]">
                Henüz kayıtlı mekân erişilebilirlik profili bulunmamaktadır.
              </div>
            ) : (
              data.venues.map((v: any) => (
                <div key={v.id} className="bg-white border border-[#E8E8E8] rounded-xl p-4 space-y-2.5">
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-[#1A1C1C] flex items-center gap-1.5">
                        <Building2 className="w-4 h-4 text-[#004AC6]" />
                        {v.venueName}
                      </h3>
                      <p className="text-xs text-[#434655]">{v.city}</p>
                    </div>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                        v.isVerified ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {v.isVerified ? `Doğrulandı (${v.verifiedAt || 'Evet'})` : 'Doğrulama Bekliyor'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {v.stepFreeEntry && <span className="px-2 py-0.5 rounded bg-[#F3F3F3] text-[#1A1C1C]">Basamaksız Giriş</span>}
                    {v.accessibleRestroom && <span className="px-2 py-0.5 rounded bg-[#F3F3F3] text-[#1A1C1C]">Erişilebilir WC</span>}
                    {v.hearingLoop && <span className="px-2 py-0.5 rounded bg-[#F3F3F3] text-[#1A1C1C]">İşitme Döngüsü</span>}
                    {v.tactileGuidance && <span className="px-2 py-0.5 rounded bg-[#F3F3F3] text-[#1A1C1C]">Hissedilebilir Yüzey</span>}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : tab === 'documents' ? (
        <div className="space-y-4">
          <form onSubmit={handleAddDocCheck} className="bg-white border border-[#E8E8E8] rounded-xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                required
                value={dTitle}
                onChange={(e) => setDTitle(e.target.value)}
                placeholder="Denetlenen Dijital Yayın / PDF / Program Kitapçığı *"
                className="flex-1 px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
              />
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#004AC6] text-white text-xs font-semibold">
                QA Kaydı Ekle
              </button>
            </div>
            <div className="flex flex-wrap gap-4 text-xs text-[#434655]">
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={dAlt} onChange={(e) => setDAlt(e.target.checked)} />
                Alt Metin (Alt Text)
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={dContrast} onChange={(e) => setDContrast(e.target.checked)} />
                WCAG Kontrast Oranı
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={dScreenReader} onChange={(e) => setDScreenReader(e.target.checked)} />
                Ekran Okuyucu Doğrulaması
              </label>
            </div>
          </form>
          <div className="bg-white border border-[#E8E8E8] rounded-xl divide-y divide-[#E8E8E8]">
            {(data?.docChecks || []).length === 0 ? (
              <p className="p-8 text-center text-xs text-[#434655]">Henüz dijital belge erişilebilirlik kontrolü yapılmadı.</p>
            ) : (
              data.docChecks.map((d: any) => (
                <div key={d.id} className="p-4 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-semibold text-[#1A1C1C] flex items-center gap-1.5">
                      <FileCheck2 className="w-4 h-4 text-[#004AC6]" />
                      {d.documentTitle}
                    </p>
                    <p className="text-[#434655] mt-0.5">Kontrol eden: {d.checkerName}</p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded font-semibold ${
                      d.status === 'compliant' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {d.status === 'compliant' ? 'Uyumlu' : 'İncelemede'}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      ) : tab === 'events' ? (
        <div className="bg-white border border-[#E8E8E8] rounded-xl divide-y divide-[#E8E8E8]">
          {(data?.eventChecklists || []).length === 0 ? (
            <p className="p-8 text-center text-xs text-[#434655]">Etkinlik erişilebilirlik kontrol listesi bulunmamaktadır.</p>
          ) : (
            data.eventChecklists.map((ev: any) => (
              <div key={ev.eventId} className="p-4 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold text-[#1A1C1C] flex items-center gap-1.5">
                    <Accessibility className="w-4 h-4 text-[#004AC6]" />
                    {ev.eventTitle}
                  </p>
                  <p className="text-[#434655]">{ev.eventDate}</p>
                </div>
                <span className="font-semibold text-[#1A1C1C] bg-[#F3F3F3] px-3 py-1 rounded-lg">
                  {ev.completedItems} / {ev.totalItems} madde tamamlandı
                </span>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <form onSubmit={handleAddRequest} className="bg-white border border-[#E8E8E8] rounded-xl p-4 flex flex-col sm:flex-row gap-3">
            <select
              value={rCategory}
              onChange={(e) => setRCategory(e.target.value)}
              className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
            >
              <option value="Etkinlik Erişimi">Etkinlik Erişimi</option>
              <option value="Braille / Nota Talebi">Braille / Nota Talebi</option>
              <option value="Dijital Erişilebilirlik">Dijital Erişilebilirlik</option>
              <option value="İyileştirme Önerisi">İyileştirme Önerisi</option>
            </select>
            <input
              required
              value={rDesc}
              onChange={(e) => setRDesc(e.target.value)}
              placeholder="Erişilebilirlik talebinizi veya geri bildiriminizi yazın..."
              className="flex-1 px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
            />
            <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#004AC6] text-white text-xs font-semibold">
              <MessageSquarePlus className="w-3.5 h-3.5" />
              Kaydet
            </button>
          </form>
          <div className="bg-white border border-[#E8E8E8] rounded-xl divide-y divide-[#E8E8E8]">
            {(data?.requests || []).length === 0 ? (
              <p className="p-8 text-center text-xs text-[#434655]">Henüz erişilebilirlik talebi veya geri bildirimi yok.</p>
            ) : (
              data.requests.map((r: any) => (
                <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-semibold text-[#1A1C1C]">
                      {r.category} · {r.requesterName}
                    </p>
                    <p className="text-[#434655] mt-0.5">{r.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleResolveRequest(r.id, r.status === 'resolved' ? 'open' : 'resolved')}
                    className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg font-semibold ${
                      r.status === 'resolved' ? 'bg-emerald-50 text-emerald-700' : 'bg-[#F3F3F3] text-[#1A1C1C]'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {r.status === 'resolved' ? 'Çözüldü' : 'Çözüldü İşaretle'}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
