import React, { useEffect, useState, useCallback } from 'react';
import { ShieldAlert, Plus, CheckCircle2, FileText, Users, Building2, Wallet } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

const LEGAL_STATUS_LABELS: Record<string, string> = {
  pre_incorporation: 'Kuruluş Öncesi Hazırlık (Henüz Tescil Edilmedi)',
  incorporating: 'Resmi Kuruluş Sürecinde',
  incorporated: 'Tüzel Kişilik Kazanıldı',
  active: 'Aktif',
};

const FOUNDING_STATUS_LABELS: Record<string, string> = {
  pending: 'Bekliyor',
  in_progress: 'Hazırlanıyor',
  review: 'Hukuki İncelemede',
  completed: 'Tamamlandı',
  blocked: 'Blokeli',
};

const MEMBER_TYPE_LABELS: Record<string, string> = {
  candidate: 'Aday Üye',
  founding: 'Kurucu Üye',
  active: 'Asil Üye',
  resigned: 'Ayrılmış',
};

const ORGAN_LABELS: Record<string, string> = {
  genel_kurul: 'Genel Kurul',
  yonetim_kurulu: 'Yönetim Kurulu',
  denetim_kurulu: 'Denetim Kurulu',
  komisyon: 'Komisyon',
};

const FINANCE_TYPE_LABELS: Record<string, string> = {
  income: 'Gelir',
  expense: 'Gider',
  dues: 'Aidat',
  donation: 'Bağış',
  in_kind: 'Ayni Destek',
  founding_support: 'Kuruluş Desteği',
};

export function ParantezWorkspace() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'founding' | 'members' | 'organs' | 'bylaws' | 'finances'>('founding');

  // Form states
  const [itemTitle, setItemTitle] = useState('');
  const [itemCat, setItemCat] = useState('document');
  const [itemOwner, setItemOwner] = useState('');
  const [itemDue, setItemDue] = useState('');

  const [memName, setMemName] = useState('');
  const [memEmail, setMemEmail] = useState('');
  const [memType, setMemType] = useState('founding');
  const [memRole, setMemRole] = useState('');

  const [meetOrgan, setMeetOrgan] = useState('yonetim_kurulu');
  const [meetTitle, setMeetTitle] = useState('');
  const [meetDate, setMeetDate] = useState('');

  const [bylawVer, setBylawVer] = useState('');
  const [bylawSummary, setBylawSummary] = useState('');
  const [bylawUrl, setBylawUrl] = useState('');

  const [finType, setFinType] = useState('founding_support');
  const [finTitle, setFinTitle] = useState('');
  const [finAmount, setFinAmount] = useState('');
  const [finCounterparty, setFinCounterparty] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<any>('/v4/parantez/overview');
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Parantez Derneği verileri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const addFoundingItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemTitle.trim()) return;
    await apiRequest('/v4/parantez/founding-items', {
      method: 'POST',
      body: JSON.stringify({ category: itemCat, title: itemTitle.trim(), ownerName: itemOwner, dueDate: itemDue }),
    });
    setItemTitle('');
    setItemOwner('');
    setItemDue('');
    await loadData();
  };

  const updateFoundingStatus = async (id: number, status: string) => {
    await apiRequest(`/v4/parantez/founding-items/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadData();
  };

  const addMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memName.trim()) return;
    await apiRequest('/v4/parantez/members', {
      method: 'POST',
      body: JSON.stringify({ fullName: memName.trim(), email: memEmail, memberType: memType, organRole: memRole }),
    });
    setMemName('');
    setMemEmail('');
    setMemRole('');
    await loadData();
  };

  const addMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meetTitle.trim()) return;
    await apiRequest('/v4/parantez/meetings', {
      method: 'POST',
      body: JSON.stringify({ organType: meetOrgan, title: meetTitle.trim(), meetingDate: meetDate }),
    });
    setMeetTitle('');
    setMeetDate('');
    await loadData();
  };

  const addBylaw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bylawVer.trim()) return;
    await apiRequest('/v4/parantez/bylaws', {
      method: 'POST',
      body: JSON.stringify({ versionLabel: bylawVer.trim(), summary: bylawSummary, documentUrl: bylawUrl }),
    });
    setBylawVer('');
    setBylawSummary('');
    setBylawUrl('');
    await loadData();
  };

  const addFinance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!finTitle.trim()) return;
    await apiRequest('/v4/parantez/finances', {
      method: 'POST',
      body: JSON.stringify({
        entryType: finType,
        title: finTitle.trim(),
        amount: Number(finAmount || 0),
        counterparty: finCounterparty,
      }),
    });
    setFinTitle('');
    setFinAmount('');
    setFinCounterparty('');
    await loadData();
  };

  if (loading && !data) {
    return <div className="p-6 text-sm text-[#6B7280]">Parantez Derneği çalışma alanı yükleniyor...</div>;
  }

  if (error && !data) {
    return (
      <div role="alert" className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-[#161B22] p-6 text-sm text-rose-700 dark:text-rose-400">
        {error}
      </div>
    );
  }

  const canManage = Boolean(data?.canManage);
  const entity = data?.entity || {};
  const finSummary = data?.financeSummary || { totalInflow: 0, totalExpense: 0, netBalance: 0 };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-[#1A1C1C] dark:text-white">
            Parantez Derneği — Bağımsız Gençlik Derneği
          </h1>
          <p className="text-xs text-[#6B7280] dark:text-slate-400">
            Hukuki Durum: <span className="font-semibold text-amber-700 dark:text-amber-400">{LEGAL_STATUS_LABELS[entity.legalStatus] || entity.legalStatus}</span> · CMP’den ayrı tüzel yapı, ayrı üyelik ve izole mali kayıtlar
          </p>
        </div>
      </div>

      {/* Mandatory legal disclaimer */}
      <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
        <ShieldAlert className="w-4 h-4 shrink-0" />
        <span>{data?.disclaimer}</span>
      </div>

      {/* Navigation tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#E5E7EB] dark:border-slate-800 pb-2">
        {[
          { id: 'founding', label: `Kuruluş Süreci (${(data?.foundingItems || []).length})`, icon: CheckCircle2 },
          { id: 'members', label: `Dernek Üyeliği (${(data?.members || []).length})`, icon: Users },
          { id: 'organs', label: `Dernek Organları (${(data?.meetings || []).length})`, icon: Building2 },
          { id: 'bylaws', label: `Tüzük & Resmi Belgeler (${(data?.bylaws || []).length})`, icon: FileText },
          { id: 'finances', label: `İzole Dernek Finansı (${(data?.finances || []).length})`, icon: Wallet },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as any)}
              className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                tab === t.id
                  ? 'bg-[#004AC6] text-white'
                  : 'text-[#434655] dark:text-slate-400 hover:bg-[#F3F4F6] dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'founding' && (
        <div className="space-y-4">
          {canManage && (
            <form
              onSubmit={addFoundingItem}
              className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 grid grid-cols-1 md:grid-cols-5 gap-2.5"
            >
              <input
                type="text"
                value={itemTitle}
                onChange={(e) => setItemTitle(e.target.value)}
                placeholder="Kuruluş adımı veya eksik belge (örn. Kuruluş Bildirimi)"
                className="md:col-span-2 h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                required
              />
              <select
                value={itemCat}
                onChange={(e) => setItemCat(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
              >
                <option value="document">Belge</option>
                <option value="legal_review">Hukuki İnceleme</option>
                <option value="official_filing">Resmi Başvuru</option>
                <option value="founder_prep">Kurucu Hazırlık</option>
                <option value="governance">Organ Yapısı</option>
              </select>
              <input
                type="text"
                value={itemOwner}
                onChange={(e) => setItemOwner(e.target.value)}
                placeholder="Sorumlu kişi"
                className="h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
              />
              <button
                type="submit"
                className="h-9 px-3 rounded-lg bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Adım Ekle
              </button>
            </form>
          )}

          <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] divide-y divide-[#F0F1F3] dark:divide-slate-800">
            {(data?.foundingItems || []).length === 0 ? (
              <div className="p-6 text-center text-xs text-[#6B7280]">
                Henüz kuruluş hazırlık maddesi eklenmedi. Tüzük, kurucu imzaları ve DERBİS başvuru adımlarını buradan takip edin.
              </div>
            ) : (
              (data?.foundingItems || []).map((item: any) => (
                <div key={item.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium text-[#1A1C1C] dark:text-white">{item.title}</div>
                    <div className="text-xs text-[#6B7280]">
                      {item.category} · {item.ownerName || 'Sorumlu atanmadı'}
                      {item.dueDate ? ` · Hedef: ${item.dueDate}` : ''}
                    </div>
                  </div>
                  {canManage ? (
                    <select
                      aria-label={`Durum: ${item.title}`}
                      value={item.status}
                      onChange={(e) => void updateFoundingStatus(item.id, e.target.value)}
                      className="h-8 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                    >
                      {Object.entries(FOUNDING_STATUS_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="text-xs font-semibold text-[#434655] dark:text-slate-300">
                      {FOUNDING_STATUS_LABELS[item.status] || item.status}
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'members' && (
        <div className="space-y-4">
          {canManage && (
            <form
              onSubmit={addMember}
              className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 grid grid-cols-1 md:grid-cols-5 gap-2.5"
            >
              <input
                type="text"
                value={memName}
                onChange={(e) => setMemName(e.target.value)}
                placeholder="Üye adı soyadı"
                className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                required
              />
              <input
                type="email"
                value={memEmail}
                onChange={(e) => setMemEmail(e.target.value)}
                placeholder="E-posta"
                className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
              />
              <select
                value={memType}
                onChange={(e) => setMemType(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
              >
                {Object.entries(MEMBER_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={memRole}
                onChange={(e) => setMemRole(e.target.value)}
                placeholder="Organ görevi (örn. Yönetim Kurulu)"
                className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
              />
              <button
                type="submit"
                className="h-9 px-3 rounded-lg bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Dernek Üyesi Ekle
              </button>
            </form>
          )}
          <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] divide-y divide-[#F0F1F3] dark:divide-slate-800">
            {(data?.members || []).length === 0 ? (
              <div className="p-6 text-center text-xs text-[#6B7280]">
                Parantez Derneği üye defteri boştur. CMP gönüllüleri buraya otomatik aktarılmaz; dernek üyeliği bağımsız kaydedilir.
              </div>
            ) : (
              (data?.members || []).map((m: any) => (
                <div key={m.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="text-sm font-medium text-[#1A1C1C] dark:text-white">{m.fullName}</div>
                    <div className="text-[#6B7280]">
                      {MEMBER_TYPE_LABELS[m.memberType] || m.memberType}
                      {m.organRole ? ` · ${m.organRole}` : ''}
                      {m.email ? ` · ${m.email}` : ''}
                    </div>
                  </div>
                  <span className="text-[#6B7280] tabular-nums">{m.applicationDate || ''}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'organs' && (
        <div className="space-y-4">
          {canManage && (
            <form
              onSubmit={addMeeting}
              className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 grid grid-cols-1 md:grid-cols-4 gap-2.5"
            >
              <select
                value={meetOrgan}
                onChange={(e) => setMeetOrgan(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
              >
                {Object.entries(ORGAN_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={meetTitle}
                onChange={(e) => setMeetTitle(e.target.value)}
                placeholder="Organ toplantı başlığı"
                className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                required
              />
              <input
                type="date"
                value={meetDate}
                onChange={(e) => setMeetDate(e.target.value)}
                className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
              />
              <button
                type="submit"
                className="h-9 px-3 rounded-lg bg-[#004AC6] text-white text-xs font-semibold cursor-pointer"
              >
                Toplantı Planla
              </button>
            </form>
          )}
          <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] divide-y divide-[#F0F1F3] dark:divide-slate-800">
            {(data?.meetings || []).length === 0 ? (
              <div className="p-6 text-center text-xs text-[#6B7280]">
                Henüz dernek organ toplantısı kaydedilmedi. CMP Yürütme Kurulu toplantılarından tamamen ayrı tutulur.
              </div>
            ) : (
              (data?.meetings || []).map((m: any) => (
                <div key={m.id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="text-sm font-medium text-[#1A1C1C] dark:text-white">{m.title}</div>
                    <div className="text-[#6B7280]">{ORGAN_LABELS[m.organType] || m.organType}</div>
                  </div>
                  <span className="text-[#6B7280] tabular-nums">{m.meetingDate || 'Tarih belirlenmedi'}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'bylaws' && (
        <div className="space-y-4">
          {canManage && (
            <form
              onSubmit={addBylaw}
              className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 grid grid-cols-1 md:grid-cols-4 gap-2.5"
            >
              <input
                type="text"
                value={bylawVer}
                onChange={(e) => setBylawVer(e.target.value)}
                placeholder="Sürüm (örn. Tüzük v0.2)"
                className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                required
              />
              <input
                type="text"
                value={bylawSummary}
                onChange={(e) => setBylawSummary(e.target.value)}
                placeholder="Değişiklik / hukuk inceleme özeti"
                className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
              />
              <input
                type="url"
                value={bylawUrl}
                onChange={(e) => setBylawUrl(e.target.value)}
                placeholder="Belge linki (Drive/Docs)"
                className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
              />
              <button
                type="submit"
                className="h-9 px-3 rounded-lg bg-[#004AC6] text-white text-xs font-semibold cursor-pointer"
              >
                Sürüm Ekle
              </button>
            </form>
          )}
          <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] divide-y divide-[#F0F1F3] dark:divide-slate-800">
            {(data?.bylaws || []).length === 0 ? (
              <div className="p-6 text-center text-xs text-[#6B7280]">Henüz tüzük sürümü eklenmedi.</div>
            ) : (
              (data?.bylaws || []).map((b: any) => (
                <div key={b.id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="text-sm font-medium text-[#1A1C1C] dark:text-white">{b.versionLabel}</div>
                    <div className="text-[#6B7280]">{b.summary || 'Özet girilmedi'} · Durum: {b.status}</div>
                  </div>
                  {b.documentUrl && (
                    <a
                      href={b.documentUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#004AC6] dark:text-blue-400 font-semibold hover:underline"
                    >
                      Belgeyi Aç
                    </a>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'finances' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-3.5">
              <div className="text-[11px] text-[#6B7280]">Toplam Dernek Girişi (İzole)</div>
              <div className="text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                {Number(finSummary.totalInflow || 0).toLocaleString('tr-TR')} TRY
              </div>
            </div>
            <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-3.5">
              <div className="text-[11px] text-[#6B7280]">Toplam Dernek Gideri</div>
              <div className="text-xl font-bold tabular-nums text-rose-700 dark:text-rose-400 mt-1">
                {Number(finSummary.totalExpense || 0).toLocaleString('tr-TR')} TRY
              </div>
            </div>
            <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-3.5">
              <div className="text-[11px] text-[#6B7280]">Net Bakiye (CMP’den Ayrı)</div>
              <div className="text-xl font-bold tabular-nums text-[#1A1C1C] dark:text-white mt-1">
                {Number(finSummary.netBalance || 0).toLocaleString('tr-TR')} TRY
              </div>
            </div>
          </div>

          {canManage && (
            <form
              onSubmit={addFinance}
              className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 grid grid-cols-1 md:grid-cols-5 gap-2.5"
            >
              <select
                value={finType}
                onChange={(e) => setFinType(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
              >
                {Object.entries(FINANCE_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={finTitle}
                onChange={(e) => setFinTitle(e.target.value)}
                placeholder="Kalem açıklaması"
                className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                required
              />
              <input
                type="number"
                step="0.01"
                value={finAmount}
                onChange={(e) => setFinAmount(e.target.value)}
                placeholder="Tutar (TRY)"
                className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white tabular-nums"
                required
              />
              <input
                type="text"
                value={finCounterparty}
                onChange={(e) => setFinCounterparty(e.target.value)}
                placeholder="Karşı taraf / destekçi"
                className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
              />
              <button
                type="submit"
                className="h-9 px-3 rounded-lg bg-[#004AC6] text-white text-xs font-semibold cursor-pointer"
              >
                Mali Kayıt Ekle
              </button>
            </form>
          )}

          <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] divide-y divide-[#F0F1F3] dark:divide-slate-800">
            {(data?.finances || []).length === 0 ? (
              <div className="p-6 text-center text-xs text-[#6B7280]">Henüz Parantez Derneği mali kaydı bulunmuyor.</div>
            ) : (
              (data?.finances || []).map((f: any) => (
                <div key={f.id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="text-sm font-medium text-[#1A1C1C] dark:text-white">{f.title}</div>
                    <div className="text-[#6B7280]">
                      {FINANCE_TYPE_LABELS[f.entryType] || f.entryType}
                      {f.counterparty ? ` · ${f.counterparty}` : ''} · {f.entryDate}
                    </div>
                  </div>
                  <span className="font-semibold tabular-nums text-[#1A1C1C] dark:text-white">
                    {Number(f.amount || 0).toLocaleString('tr-TR')} {f.currency || 'TRY'}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
