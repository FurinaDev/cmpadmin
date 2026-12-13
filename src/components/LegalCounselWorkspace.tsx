import React, { useEffect, useState, useCallback } from 'react';
import { Scale, ShieldAlert, Plus } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

interface LegalCounselWorkspaceProps {
  canAccessParantezLegal: boolean;
  canAccessCmpLegal: boolean;
}

const CASE_STATUS_LABELS: Record<string, string> = {
  open: 'Açık',
  in_review: 'Hukuki İncelemede',
  awaiting_info: 'Bilgi/Belge Bekleniyor',
  approved: 'Onaylandı',
  closed: 'Kapatıldı',
};

const CASE_CAT_LABELS: Record<string, string> = {
  founding: 'Dernek Kuruluşu',
  bylaws: 'Tüzük İncelemesi',
  contract: 'Sözleşme',
  partnership: 'İş Birliği Protokolü',
  artist_agreement: 'Sanatçı Sözleşmesi',
  event_permit: 'Etkinlik İzni',
  ip_rights: 'Telif & Haklar',
  compliance: 'Uyum / KVKK',
  general: 'Genel Hukuk',
};

export function LegalCounselWorkspace({
  canAccessParantezLegal,
  canAccessCmpLegal,
}: LegalCounselWorkspaceProps) {
  const defaultScope: 'parantez_legal' | 'cmp_legal' = canAccessCmpLegal ? 'cmp_legal' : 'parantez_legal';
  const [scope, setScope] = useState<'parantez_legal' | 'cmp_legal'>(defaultScope);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(scope === 'parantez_legal' ? 'bylaws' : 'contract');
  const [priority, setPriority] = useState('normal');
  const [documentUrl, setDocumentUrl] = useState('');
  const [counselNotes, setCounselNotes] = useState('');

  const loadCases = useCallback(async (targetScope: 'parantez_legal' | 'cmp_legal') => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<any>(`/v4/legal/${targetScope}`);
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Hukuki çalışma alanına erişilemedi.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCases(scope);
  }, [scope, loadCases]);

  const addCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await apiRequest(`/v4/legal/${scope}/cases`, {
      method: 'POST',
      body: JSON.stringify({ title: title.trim(), category, priority, documentUrl, counselNotes }),
    });
    setTitle('');
    setDocumentUrl('');
    setCounselNotes('');
    await loadCases(scope);
  };

  const updateStatus = async (id: number, status: string) => {
    await apiRequest(`/v4/legal/${scope}/cases/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadCases(scope);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#1A1C1C] dark:text-white">
            Hukuki Danışmanlık Çalışma Alanları
          </h1>
          <p className="text-xs text-[#6B7280] dark:text-slate-400">
            Parantez Hukuk ve CMP Hukuk dosyaları API düzeyinde sıkı biçimde ayrıştırılmıştır ve her erişim denetim kaydına alınır.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canAccessCmpLegal && (
            <button
              type="button"
              onClick={() => {
                setScope('cmp_legal');
                setCategory('contract');
              }}
              className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                scope === 'cmp_legal'
                  ? 'bg-[#004AC6] text-white'
                  : 'border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#161B22] text-[#434655] dark:text-slate-300'
              }`}
            >
              <Scale className="w-3.5 h-3.5" />
              CMP Hukuk Alanı
            </button>
          )}
          {canAccessParantezLegal && (
            <button
              type="button"
              onClick={() => {
                setScope('parantez_legal');
                setCategory('bylaws');
              }}
              className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                scope === 'parantez_legal'
                  ? 'bg-[#004AC6] text-white'
                  : 'border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#161B22] text-[#434655] dark:text-slate-300'
              }`}
            >
              <Scale className="w-3.5 h-3.5" />
              Parantez Hukuk Alanı
            </button>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
        <ShieldAlert className="w-4 h-4 shrink-0" />
        <span>
          {data?.disclaimer ||
            'CMP OS hukuki belge ve süreç takip aracıdır; resmi hukuki danışmanlık yerine geçmez.'}
        </span>
      </div>

      {error ? (
        <div role="alert" className="rounded-xl border border-rose-200 dark:border-rose-900/50 bg-white dark:bg-[#161B22] p-5 text-xs text-rose-700 dark:text-rose-400">
          {error}
        </div>
      ) : (
        <>
          <form
            onSubmit={addCase}
            className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 grid grid-cols-1 md:grid-cols-5 gap-2.5"
          >
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                scope === 'parantez_legal'
                  ? 'Parantez hukuki dosya başlığı (örn. Tüzük Madde 4 İncelemesi)'
                  : 'CMP hukuki dosya başlığı (örn. Sanatçı Telif Sözleşmesi)'
              }
              className="md:col-span-2 h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
              required
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
            >
              {Object.entries(CASE_CAT_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <input
              type="url"
              value={documentUrl}
              onChange={(e) => setDocumentUrl(e.target.value)}
              placeholder="Belge bağlantısı (opsiyonel)"
              className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
            />
            <button
              type="submit"
              className="h-9 px-3 rounded-lg bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Dosya Ekle
            </button>
          </form>

          <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] divide-y divide-[#F0F1F3] dark:divide-slate-800">
            {loading ? (
              <div className="p-6 text-xs text-[#6B7280]">Hukuki dosyalar yükleniyor...</div>
            ) : (data?.cases || []).length === 0 ? (
              <div className="p-6 text-center text-xs text-[#6B7280]">
                {data?.scopeLabel} kapsamında henüz dosya kaydı bulunmuyor.
              </div>
            ) : (
              (data?.cases || []).map((c: any) => (
                <div key={c.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5">
                    <div className="text-sm font-medium text-[#1A1C1C] dark:text-white">{c.title}</div>
                    <div className="text-[#6B7280]">
                      {CASE_CAT_LABELS[c.category] || c.category} · Öncelik: {c.priority}
                      {c.counselNotes ? ` · ${c.counselNotes}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {c.documentUrl && (
                      <a href={c.documentUrl} target="_blank" rel="noreferrer" className="text-[#004AC6] dark:text-blue-400 font-semibold hover:underline">
                        Belge
                      </a>
                    )}
                    <select
                      aria-label={`Durum: ${c.title}`}
                      value={c.status}
                      onChange={(e) => void updateStatus(c.id, e.target.value)}
                      className="h-8 px-2 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                    >
                      {Object.entries(CASE_STATUS_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}
