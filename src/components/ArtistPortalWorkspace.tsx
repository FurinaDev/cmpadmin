import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileAudio,
  FileText,
  Music,
  Plus,
  Send,
  Upload,
  UserCircle,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api.ts';

export const ArtistPortalWorkspace: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'works' | 'invitations' | 'calls' | 'contracts' | 'profile' | 'management'>('works');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Profile form
  const [discipline, setDiscipline] = useState('');
  const [bio, setBio] = useState('');
  const [website, setWebsite] = useState('');
  const [city, setCity] = useState('');

  // New work form + drag-drop score file
  const [showWorkForm, setShowWorkForm] = useState(false);
  const [workTitle, setWorkTitle] = useState('');
  const [workType, setWorkType] = useState('chamber');
  const [workDuration, setWorkDuration] = useState('8');
  const [workInstr, setWorkInstr] = useState('');
  const [workNote, setWorkNote] = useState('');
  const [scoreFile, setScoreFile] = useState<{ fileName: string; mimeType: string; contentBase64: string } | null>(null);
  const [dropActive, setDropActive] = useState(false);

  // Management invitation form
  const [invArtistId, setInvArtistId] = useState('');
  const [invTitle, setInvTitle] = useState('');
  const [invRole, setInvRole] = useState('');
  const [invDate, setInvDate] = useState('');
  const [invVenue, setInvVenue] = useState('');

  const loadPortal = useCallback(async () => {
    setError('');
    try {
      const res = await api.get<any>('/artist-portal/me');
      setData(res);
      setDiscipline(res.profile?.artistDiscipline || '');
      setBio(res.profile?.biography || '');
      setWebsite(res.profile?.websiteUrl || '');
      setCity(res.profile?.cityCountry || '');
    } catch (e: any) {
      setError(e?.message || 'Sanatçı portalı verileri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPortal();
  }, [loadPortal]);

  function handleFileRead(file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      setScoreFile({
        fileName: file.name,
        mimeType: file.type || 'application/pdf',
        contentBase64: base64,
      });
    };
    reader.readAsDataURL(file);
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.put('/artist-portal/profile', {
        artistDiscipline: discipline,
        biography: bio,
        websiteUrl: website,
        cityCountry: city,
      });
      setFeedback('Sanatçı profiliniz güncellendi.');
      await loadPortal();
    } catch (err: any) {
      setError(err?.message || 'Profil kaydedilemedi.');
    }
  }

  async function handleSubmitWork(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/artist-portal/works', {
        title: workTitle,
        workType,
        durationMin: Number(workDuration) || 8,
        instrumentation: workInstr,
        programNote: workNote,
        scoreFile,
      });
      setWorkTitle('');
      setWorkInstr('');
      setWorkNote('');
      setScoreFile(null);
      setShowWorkForm(false);
      setFeedback('Eser ve partitür tesliminiz Sanat Koordinatörlüğü incelemesine kaydedildi.');
      await loadPortal();
    } catch (err: any) {
      setError(err?.message || 'Eser yüklenemedi.');
    }
  }

  async function handleRespondInvitation(id: number, status: 'accepted' | 'declined') {
    try {
      await api.post(`/artist-portal/invitations/${id}/respond`, { status });
      setFeedback(
        status === 'accepted'
          ? 'Davet kabul edildi. Sanat ve sekreterlik koordinasyonu bilgilendirildi.'
          : 'Davet reddedildi olarak kaydedildi.',
      );
      await loadPortal();
    } catch (err: any) {
      setError(err?.message || 'Yanıt gönderilemedi.');
    }
  }

  async function handleApplyOpenCall(callId: number) {
    const titleInput = window.prompt('Başvurmak istediğiniz eser başlığını girin:');
    if (!titleInput || titleInput.trim().length < 2) return;
    try {
      const res = await api.post<{ blindCode: string }>(`/artist-portal/open-calls/${callId}/apply`, {
        workTitle: titleInput.trim(),
      });
      setFeedback(`Başvurunuz kör jüri kodu (${res.blindCode}) ile kaydedildi.`);
      await loadPortal();
    } catch (err: any) {
      setError(err?.message || 'Başvuru gönderilemedi.');
    }
  }

  async function handleSendInvitation(e: React.FormEvent) {
    e.preventDefault();
    if (!invArtistId || !invTitle) return;
    try {
      await api.post('/artist-portal/invitations', {
        artistUserId: Number(invArtistId),
        title: invTitle,
        roleDescription: invRole,
        eventDate: invDate,
        venue: invVenue,
      });
      setInvTitle('');
      setInvRole('');
      setFeedback('Sanatçı prodüksiyon daveti gönderildi.');
      await loadPortal();
    } catch (err: any) {
      setError(err?.message || 'Davet gönderilemedi.');
    }
  }

  if (loading) {
    return <div className="bg-white border border-[#E8E8E8] rounded-xl p-10 text-center text-sm text-[#434655]">Yükleniyor...</div>;
  }

  return (
    <div className="space-y-5 cmp-enter">
      <div className="bg-white border border-[#E8E8E8] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#004AC6]">
            ÇMP Sanatçı & Besteci Portalı {data?.isExternalArtist ? '· İzole Harici Çalışma Alanı' : '· Sanat Koordinasyonu'}
          </p>
          <h1 className="text-xl font-bold text-[#1A1C1C] mt-0.5 tracking-tight">
            Eser Teslimleri, Prodüksiyon Davetleri & Açık Çağrılar
          </h1>
          <p className="text-xs text-[#434655] mt-1">
            Harici besteci ve icracı hesapları yalnızca kendi eser, davet, başvuru ve sözleşme kayıtlarını görür; kurum içi alanlardan tamamen izoledir.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setTab('works');
            setShowWorkForm((v) => !v);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#004AC6] text-white hover:bg-[#2563EB]"
        >
          <Plus className="w-3.5 h-3.5" />
          Yeni Eser / Partitür Teslimi
        </button>
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>}
      {feedback && <div className="p-3 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-xs text-[#004AC6]">{feedback}</div>}

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#E8E8E8] pb-3">
        {(
          [
            ['works', `Eser & Partitürler (${data?.works?.length || 0})`],
            ['invitations', `Prodüksiyon Davetleri (${data?.invitations?.length || 0})`],
            ['calls', `Açık Çağrılar (${data?.openCalls?.length || 0})`],
            ['contracts', `Sözleşmelerim (${data?.myContracts?.length || 0})`],
            ['profile', 'Sanatçı Profilim'],
            ...(data?.canManagePortal && !data?.isExternalArtist ? [['management', 'Portal Yönetimi (İç Ekip)']] : []),
          ] as [typeof tab, string][]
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

      {tab === 'works' && (
        <div className="space-y-4">
          {showWorkForm && (
            <form onSubmit={handleSubmitWork} className="bg-white border border-[#004AC6]/25 rounded-xl p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#1A1C1C]">Eser & Partitür Teslim Formu</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  required
                  value={workTitle}
                  onChange={(e) => setWorkTitle(e.target.value)}
                  placeholder="Eser Başlığı *"
                  className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
                />
                <select
                  value={workType}
                  onChange={(e) => setWorkType(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
                >
                  <option value="solo">Solo</option>
                  <option value="chamber">Oda Müziği</option>
                  <option value="ensemble">Ensemble</option>
                  <option value="electroacoustic">Elektroakustik</option>
                  <option value="multimedia">Multimedya</option>
                </select>
                <input
                  value={workInstr}
                  onChange={(e) => setWorkInstr(e.target.value)}
                  placeholder="Çalgı Topluluğu (Örn: Flüt, Viyolonsel, Piyano)"
                  className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
                />
                <input
                  type="number"
                  value={workDuration}
                  onChange={(e) => setWorkDuration(e.target.value)}
                  placeholder="Süre (dk)"
                  className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
                />
                <input
                  value={workNote}
                  onChange={(e) => setWorkNote(e.target.value)}
                  placeholder="Program notu veya teknik açıklama"
                  className="md:col-span-2 px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
                />
              </div>

              {/* Real Drag & Drop File Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropActive(true);
                }}
                onDragLeave={() => setDropActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDropActive(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) handleFileRead(f);
                }}
                className={`p-5 rounded-xl border-2 border-dashed text-center transition-colors ${
                  dropActive ? 'border-[#004AC6] bg-[#EFF6FF]' : 'border-[#E8E8E8] bg-[#F9F9F9]'
                }`}
              >
                <Upload className="w-6 h-6 text-[#004AC6] mx-auto mb-1.5" />
                <p className="text-xs font-medium text-[#1A1C1C]">
                  {scoreFile
                    ? `Seçili dosya: ${scoreFile.fileName}`
                    : 'Partitür dosyasını (PDF, MusicXML, ZIP) buraya sürükleyip bırakın veya seçin'}
                </p>
                <label className="inline-block mt-2 px-3 py-1 rounded-lg bg-white border border-[#E8E8E8] text-xs font-medium text-[#004AC6] cursor-pointer hover:bg-[#EFF6FF]">
                  Dosya Seç
                  <input
                    type="file"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFileRead(f);
                    }}
                  />
                </label>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowWorkForm(false)}
                  className="px-3.5 py-2 rounded-lg border border-[#E8E8E8] text-xs font-medium text-[#434655]"
                >
                  İptal
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#004AC6] text-white text-xs font-semibold">
                  Eseri Gönder
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(data?.works || []).length === 0 ? (
              <div className="md:col-span-2 bg-white border border-[#E8E8E8] rounded-xl p-10 text-center text-xs text-[#434655]">
                Henüz gönderilmiş eser kaydınız bulunmamaktadır.
              </div>
            ) : (
              data.works.map((w: any) => (
                <div key={w.id} className="bg-white border border-[#E8E8E8] rounded-xl p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[#1A1C1C] flex items-center gap-1.5">
                        <Music className="w-4 h-4 text-[#004AC6]" />
                        {w.title}
                      </h3>
                      <p className="text-xs text-[#434655]">
                        {w.instrumentation || w.work_type} · {w.duration_min} dk
                      </p>
                    </div>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#F3F3F3] text-[#434655]">
                      {w.review_status}
                    </span>
                  </div>
                  {w.program_note && <p className="text-xs text-[#434655]">{w.program_note}</p>}
                  {w.score_file_name && (
                    <a
                      href={`/api/artist-portal/works/${w.id}/download`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#004AC6] hover:underline"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {w.score_file_name}
                    </a>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'invitations' && (
        <div className="space-y-3">
          {(data?.invitations || []).length === 0 ? (
            <div className="bg-white border border-[#E8E8E8] rounded-xl p-10 text-center text-xs text-[#434655]">
              Aktif prodüksiyon davetiniz bulunmamaktadır.
            </div>
          ) : (
            data.invitations.map((inv: any) => (
              <div key={inv.id} className="bg-white border border-[#E8E8E8] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#1A1C1C]">{inv.title}</h3>
                  <p className="text-xs text-[#434655] mt-0.5">
                    {inv.role_description} {inv.event_date ? `· ${inv.event_date}` : ''} {inv.venue ? `· ${inv.venue}` : ''}
                  </p>
                  <p className="text-[11px] text-[#434655] mt-1">Davet Eden: {inv.invited_by_name}</p>
                </div>
                <div className="flex items-center gap-2">
                  {inv.status === 'pending' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleRespondInvitation(inv.id, 'accepted')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Kabul Et
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRespondInvitation(inv.id, 'declined')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 text-red-700 text-xs font-semibold hover:bg-red-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reddet
                      </button>
                    </>
                  ) : (
                    <span className="text-xs font-semibold px-2.5 py-1 rounded bg-[#F3F3F3] text-[#1A1C1C]">
                      {inv.status === 'accepted' ? 'Kabul Edildi' : inv.status === 'declined' ? 'Reddedildi' : inv.status}
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'calls' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(data?.openCalls || []).length === 0 ? (
              <div className="md:col-span-2 bg-white border border-[#E8E8E8] rounded-xl p-10 text-center text-xs text-[#434655]">
                Şu anda açık başvuruya açık çağrı bulunmamaktadır.
              </div>
            ) : (
              data.openCalls.map((c: any) => (
                <div key={c.id} className="bg-white border border-[#E8E8E8] rounded-xl p-4 space-y-2">
                  <div className="flex items-start justify-between">
                    <h3 className="text-sm font-bold text-[#1A1C1C]">{c.title}</h3>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#EFF6FF] text-[#004AC6]">
                      {c.deadline || 'Sürekli'}
                    </span>
                  </div>
                  <p className="text-xs text-[#434655]">{c.summary}</p>
                  {c.status === 'open' && (
                    <button
                      type="button"
                      onClick={() => handleApplyOpenCall(c.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#004AC6] text-white text-xs font-semibold"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Kör Jüri Başvurusu Gönder
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
          {(data?.mySubmissions || []).length > 0 && (
            <div className="bg-white border border-[#E8E8E8] rounded-xl p-4 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#434655]">Gönderdiğim Açık Çağrı Başvuruları</h3>
              {data.mySubmissions.map((s: any) => (
                <div key={s.id} className="flex items-center justify-between text-xs py-2 border-b border-[#E8E8E8] last:border-0">
                  <div>
                    <span className="font-mono text-[#004AC6] mr-2">{s.blind_code}</span>
                    <span className="font-semibold text-[#1A1C1C]">{s.work_title}</span>
                    <span className="text-[#434655] ml-2">({s.open_call_title})</span>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-[#F3F3F3] text-[#434655]">{s.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'contracts' && (
        <div className="bg-white border border-[#E8E8E8] rounded-xl divide-y divide-[#E8E8E8]">
          {(data?.myContracts || []).length === 0 ? (
            <p className="p-10 text-center text-xs text-[#434655]">Adınıza tanımlı sözleşme veya eser kullanım izni kaydı bulunmamaktadır.</p>
          ) : (
            data.myContracts.map((c: any) => (
              <div key={c.id} className="p-4 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold text-[#1A1C1C]">
                    <FileText className="w-3.5 h-3.5 inline mr-1.5 text-[#004AC6]" />
                    {c.code} · {c.title}
                  </p>
                  <p className="text-[#434655] mt-0.5">{c.rights_scope || c.contract_type}</p>
                </div>
                <span className="px-2.5 py-1 rounded bg-[#F3F3F3] font-semibold text-[#1A1C1C]">{c.status}</span>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'profile' && (
        <form onSubmit={handleSaveProfile} className="bg-white border border-[#E8E8E8] rounded-xl p-5 space-y-3 max-w-2xl">
          <h2 className="text-sm font-bold text-[#1A1C1C] flex items-center gap-2">
            <UserCircle className="w-4 h-4 text-[#004AC6]" />
            Sanatçı & Besteci Profil Bilgileri
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              value={discipline}
              onChange={(e) => setDiscipline(e.target.value)}
              placeholder="Disiplin (Besteci, İcracı, Ses Tasarımcısı)"
              className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
            />
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Şehir / Ülke"
              className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
            />
            <input
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder="Web Sitesi / Portföy URL"
              className="sm:col-span-2 px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
            />
            <textarea
              rows={4}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Sanatsal özgeçmiş ve güncel çalışmalar..."
              className="sm:col-span-2 px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-sm"
            />
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-[#004AC6] text-white text-xs font-semibold">
            Profili Kaydet
          </button>
        </form>
      )}

      {tab === 'management' && data?.management && (
        <div className="space-y-5">
          <form onSubmit={handleSendInvitation} className="bg-white border border-[#E8E8E8] rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#1A1C1C]">Sanatçıya Prodüksiyon Daveti Gönder</h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <select
                required
                value={invArtistId}
                onChange={(e) => setInvArtistId(e.target.value)}
                className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
              >
                <option value="">Sanatçı Seçin *</option>
                {data.management.artists.map((a: any) => (
                  <option key={a.id} value={a.id}>
                    {a.full_name} ({a.email})
                  </option>
                ))}
              </select>
              <input
                required
                value={invTitle}
                onChange={(e) => setInvTitle(e.target.value)}
                placeholder="Prodüksiyon / Konser Başlığı *"
                className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
              />
              <input
                value={invRole}
                onChange={(e) => setInvRole(e.target.value)}
                placeholder="Rol (Konuk Besteci / İcracı)"
                className="px-3 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
              />
              <div className="flex gap-2">
                <input
                  type="date"
                  value={invDate}
                  onChange={(e) => setInvDate(e.target.value)}
                  className="flex-1 px-2 py-2 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
                />
                <button type="submit" className="px-3.5 py-2 rounded-lg bg-[#004AC6] text-white text-xs font-semibold">
                  Davet Et
                </button>
              </div>
            </div>
          </form>

          <div className="bg-white border border-[#E8E8E8] rounded-xl p-5 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#434655]">
              Gelen Sanatçı Eser Teslimleri ({data.management.works.length})
            </h3>
            {data.management.works.length === 0 ? (
              <p className="text-xs text-[#434655]">Henüz gelen eser teslimi bulunmamaktadır.</p>
            ) : (
              <div className="divide-y divide-[#E8E8E8]">
                {data.management.works.map((w: any) => (
                  <div key={w.id} className="py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-semibold text-[#1A1C1C]">
                        <FileAudio className="w-3.5 h-3.5 inline mr-1.5 text-[#004AC6]" />
                        {w.title} — <span className="text-[#434655] font-normal">{w.artist_name}</span>
                      </p>
                      <p className="text-[11px] text-[#434655]">{w.instrumentation} · {w.duration_min} dk</p>
                    </div>
                    {w.score_file_name && (
                      <a href={`/api/artist-portal/works/${w.id}/download`} className="text-[#004AC6] font-semibold hover:underline">
                        Partitürü İndir
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
