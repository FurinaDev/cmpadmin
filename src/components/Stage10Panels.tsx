import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  BarChart3,
  BookOpen,
  Coins,
  ExternalLink,
  HeartHandshake,
  Link2,
  Music2,
  Plus,
  ShieldAlert,
  Sparkles,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

// ============================================================================
// 10B — INSTITUTIONAL MEMORY INDEX (Zero-Duplication Links)
// ============================================================================
export function InstitutionalMemoryPanel({
  onNavigatePath,
}: {
  onNavigatePath?: (path: string) => void;
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiRequest<any>('/knowledge/memory-index')
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 text-xs text-slate-500">
        Kurumsal hafıza dizini yükleniyor...
      </div>
    );
  }
  if (!data) return null;

  const sections = [
    {
      title: 'Temel Kararlar',
      count: data.resolutions?.length || 0,
      items: (data.resolutions || []).slice(0, 4).map((r: any) => ({
        id: r.id,
        label: `${r.ref_code} · ${String(r.decision_text || '').slice(0, 70)}`,
        meta: r.decision_date || r.status,
        path: '/secretariat',
      })),
    },
    {
      title: 'Toplantı Tutanakları',
      count: data.minutes?.length || 0,
      items: (data.minutes || []).slice(0, 4).map((m: any) => ({
        id: m.id,
        label: m.title,
        meta: String(m.scheduled_at || '').slice(0, 10),
        path: m.meeting_type === 'executive_board' ? '/secretariat' : '/calendar',
      })),
    },
    {
      title: 'Proje & Etkinlik Arşivleri',
      count: (data.projectArchives?.length || 0) + (data.eventHistories?.length || 0),
      items: [
        ...(data.projectArchives || []).slice(0, 2).map((p: any) => ({
          id: `p-${p.id}`,
          label: `${p.code} · ${p.title}`,
          meta: `Proje · ${p.status}`,
          path: '/projects',
        })),
        ...(data.eventHistories || []).slice(0, 2).map((e: any) => ({
          id: `e-${e.id}`,
          label: e.title,
          meta: `Etkinlik · ${e.event_date}`,
          path: '/events',
        })),
      ],
    },
    {
      title: 'Temel Kurum Belgeleri',
      count: data.keyDocuments?.length || 0,
      items: (data.keyDocuments || []).slice(0, 4).map((d: any) => ({
        id: d.id,
        label: d.title,
        meta: d.category,
        path: '/documents',
        externalUrl: d.google_drive_url || null,
      })),
    },
  ];

  return (
    <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Archive className="w-4 h-4 text-[#004AC6]" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Kurumsal Hafıza Dizini (Dosya Kopyalamadan Doğrudan Bağlantılar)
          </h3>
        </div>
        <span className="text-[11px] font-mono text-slate-500">
          Tek kaynak · Yetki filtreli
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        {sections.map((sec) => (
          <div
            key={sec.title}
            className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3 space-y-2"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                {sec.title}
              </span>
              <span className="text-[11px] font-mono text-[#004AC6] dark:text-blue-400">
                {sec.count}
              </span>
            </div>
            {sec.items.length === 0 ? (
              <p className="text-[11px] text-slate-400">Henüz kayıt bulunmuyor.</p>
            ) : (
              <ul className="space-y-1.5">
                {sec.items.map((item: any) => (
                  <li key={item.id} className="text-[11px]">
                    <button
                      type="button"
                      onClick={() => onNavigatePath?.(item.path)}
                      className="text-left w-full hover:text-[#004AC6] dark:hover:text-blue-400 transition-colors cursor-pointer"
                    >
                      <p className="font-medium text-slate-800 dark:text-slate-200 line-clamp-1">
                        {item.label}
                      </p>
                      <p className="text-[10px] text-slate-500">{item.meta}</p>
                    </button>
                    {item.externalUrl && (
                      <a
                        href={item.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[10px] text-[#004AC6] hover:underline mt-0.5"
                      >
                        Drive <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// 10C — FINANCE, BUDGET & SPONSORSHIP MANAGEMENT (Strictly Authorized)
// ============================================================================
export function FinanceOverviewPanel({
  units,
}: {
  units: { id: number; name: string }[];
}) {
  const [data, setData] = useState<any>(null);
  const [restricted, setRestricted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // New budget entry form
  const [showBudgetForm, setShowBudgetForm] = useState(false);
  const [bTitle, setBTitle] = useState('');
  const [bType, setBType] = useState<'income' | 'expense' | 'grant_allocation'>('expense');
  const [bCategory, setBCategory] = useState('Etkinlik & Prodüksiyon');
  const [bPlanned, setBPlanned] = useState('');
  const [bActual, setBActual] = useState('');
  const [bProjectId, setBProjectId] = useState('');
  const [bEventId, setBEventId] = useState('');
  const [bUnitId, setBUnitId] = useState('');
  const [bSource, setBSource] = useState('');

  // New sponsorship form
  const [showSponsorForm, setShowSponsorForm] = useState(false);
  const [sName, setSName] = useState('');
  const [sType, setSType] = useState('sponsorship');
  const [sStage, setSStage] = useState('prospect');
  const [sEstimated, setSEstimated] = useState('');
  const [sCommitted, setSCommitted] = useState('');
  const [sProjectId, setSProjectId] = useState('');

  const loadFinance = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<any>('/finance/overview');
      setData(res);
      setRestricted(false);
    } catch (err: any) {
      if (err?.status === 403) {
        setRestricted(true);
      } else {
        setError(err?.message || 'Bütçe verileri yüklenemedi.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFinance();
  }, [loadFinance]);

  async function handleCreateBudget(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/enterprise/budget', {
        method: 'POST',
        body: {
          title: bTitle,
          entryType: bType,
          category: bCategory,
          plannedAmount: Number(bPlanned) || 0,
          actualAmount: Number(bActual) || 0,
          projectId: bProjectId ? Number(bProjectId) : null,
          eventId: bEventId ? Number(bEventId) : null,
          unitId: bUnitId ? Number(bUnitId) : null,
          sourceName: bSource,
        },
      });
      setBTitle('');
      setBPlanned('');
      setBActual('');
      setBSource('');
      setShowBudgetForm(false);
      setNotice('Bütçe kalemi kaydedildi.');
      await loadFinance();
    } catch (err: any) {
      setError(err?.message || 'Bütçe kalemi kaydedilemedi.');
    }
  }

  async function handleCreateSponsor(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/finance/sponsorships', {
        method: 'POST',
        body: {
          sponsorName: sName,
          supportType: sType,
          stage: sStage,
          estimatedAmount: Number(sEstimated) || 0,
          confirmedAmount: Number(sCommitted) || 0,
          projectId: sProjectId ? Number(sProjectId) : null,
        },
      });
      setSName('');
      setSEstimated('');
      setSCommitted('');
      setShowSponsorForm(false);
      setNotice('Sponsorluk / destek kaydı eklendi.');
      await loadFinance();
    } catch (err: any) {
      setError(err?.message || 'Sponsorluk kaydı eklenemedi.');
    }
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-[#E8E8E8] bg-white p-6 text-xs text-slate-500">
        Bütçe ve kaynak görünümü yükleniyor...
      </div>
    );
  }

  if (restricted) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-900 flex items-start gap-2.5">
        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold">Yetkili Finans Görünümü</p>
          <p className="mt-1">
            Proje ve etkinlik bütçeleri ile sponsorluk tutarları yalnızca üst yönetim, kaynak birimi ve ilgili birim koordinatörleri tarafından görüntülenebilir.
          </p>
        </div>
      </div>
    );
  }

  const summary = data?.summary || {};
  const fmtMoney = (n: number) => `${Number(n || 0).toLocaleString('tr-TR')} ₺`;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 text-xs text-[#004AC6] flex items-start gap-2">
        <Coins className="w-4 h-4 shrink-0 mt-0.5" />
        <p>{data?.disclaimer}</p>
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>}
      {notice && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700">{notice}</div>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Planlanan Gelir + Hibe', value: fmtMoney((summary.totalPlannedIncome || 0) + (summary.totalPlannedGrant || 0)) },
          { label: 'Gerçekleşen Gelir + Hibe', value: fmtMoney((summary.totalActualIncome || 0) + (summary.totalActualGrant || 0)) },
          { label: 'Planlanan Gider', value: fmtMoney(summary.totalPlannedExpense || 0) },
          { label: 'Gerçekleşen Gider', value: fmtMoney(summary.totalActualExpense || 0) },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-xl border border-[#E8E8E8] bg-white p-4">
            <p className="text-[11px] text-[#434655]">{kpi.label}</p>
            <p className="text-lg font-bold text-[#1A1C1C] tabular-nums mt-1">{kpi.value}</p>
          </div>
        ))}
      </div>

      {data?.canManage && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowBudgetForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#004AC6] text-white hover:bg-[#003DA5] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Bütçe Kalemi Ekle
          </button>
          <button
            type="button"
            onClick={() => setShowSponsorForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-[#E8E8E8] bg-white text-[#1A1C1C] hover:bg-[#F3F3F3] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Sponsor / Destekçi Ekle
          </button>
        </div>
      )}

      {showBudgetForm && (
        <form onSubmit={handleCreateBudget} className="rounded-xl border border-blue-200 bg-white p-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <input required value={bTitle} onChange={(e) => setBTitle(e.target.value)} placeholder="Bütçe kalemi başlığı" className="px-3 py-2 rounded-lg border border-[#E8E8E8]" />
          <select value={bType} onChange={(e) => setBType(e.target.value as any)} className="px-3 py-2 rounded-lg border border-[#E8E8E8]">
            <option value="expense">Gider</option>
            <option value="income">Gelir</option>
            <option value="grant_allocation">Hibe / Fon Tahsisi</option>
          </select>
          <input value={bCategory} onChange={(e) => setBCategory(e.target.value)} placeholder="Kategori" className="px-3 py-2 rounded-lg border border-[#E8E8E8]" />
          <input type="number" min={0} value={bPlanned} onChange={(e) => setBPlanned(e.target.value)} placeholder="Tahmini Tutar (TRY)" className="px-3 py-2 rounded-lg border border-[#E8E8E8]" />
          <input type="number" min={0} value={bActual} onChange={(e) => setBActual(e.target.value)} placeholder="Gerçekleşen Tutar (TRY)" className="px-3 py-2 rounded-lg border border-[#E8E8E8]" />
          <input value={bSource} onChange={(e) => setBSource(e.target.value)} placeholder="Kaynak / Fon Kurumu (opsiyonel)" className="px-3 py-2 rounded-lg border border-[#E8E8E8]" />
          <select value={bProjectId} onChange={(e) => setBProjectId(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E8E8E8]">
            <option value="">İlgili Proje (Opsiyonel)</option>
            {(data?.projectBudgets || []).map((p: any) => (
              <option key={p.projectId} value={p.projectId}>{p.code} · {p.title}</option>
            ))}
          </select>
          <select value={bEventId} onChange={(e) => setBEventId(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E8E8E8]">
            <option value="">İlgili Etkinlik (Opsiyonel)</option>
            {(data?.eventBudgets || []).map((ev: any) => (
              <option key={ev.eventId} value={ev.eventId}>{ev.title}</option>
            ))}
          </select>
          <select value={bUnitId} onChange={(e) => setBUnitId(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E8E8E8]">
            <option value="">İlgili Birim (Opsiyonel)</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
          <div className="md:col-span-3 flex justify-end">
            <button type="submit" className="px-4 py-2 rounded-lg bg-[#004AC6] text-white font-semibold cursor-pointer">
              Bütçe Kalemini Kaydet
            </button>
          </div>
        </form>
      )}

      {showSponsorForm && (
        <form onSubmit={handleCreateSponsor} className="rounded-xl border border-blue-200 bg-white p-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <input required value={sName} onChange={(e) => setSName(e.target.value)} placeholder="Sponsor / Destekçi Kurum Adı" className="px-3 py-2 rounded-lg border border-[#E8E8E8]" />
          <select value={sType} onChange={(e) => setSType(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E8E8E8]">
            <option value="sponsorship">Sponsorluk</option>
            <option value="grant">Hibe / Fon</option>
            <option value="in_kind">Ayni Destek</option>
            <option value="institutional_support">Kurumsal Destek</option>
          </select>
          <select value={sStage} onChange={(e) => setSStage(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E8E8E8]">
            <option value="prospect">Aday</option>
            <option value="proposal_sent">Teklif İletildi</option>
            <option value="negotiation">Görüşme Aşamasında</option>
            <option value="confirmed">Kesinleşti</option>
            <option value="received">Tahsil Edildi</option>
            <option value="declined">Olumsuz</option>
          </select>
          <input type="number" min={0} value={sEstimated} onChange={(e) => setSEstimated(e.target.value)} placeholder="Tahmini Destek (TRY)" className="px-3 py-2 rounded-lg border border-[#E8E8E8]" />
          <input type="number" min={0} value={sCommitted} onChange={(e) => setSCommitted(e.target.value)} placeholder="Kesinleşen Tutar (TRY)" className="px-3 py-2 rounded-lg border border-[#E8E8E8]" />
          <select value={sProjectId} onChange={(e) => setSProjectId(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E8E8E8]">
            <option value="">İlgili Proje (Opsiyonel)</option>
            {(data?.projectBudgets || []).map((p: any) => (
              <option key={p.projectId} value={p.projectId}>{p.code} · {p.title}</option>
            ))}
          </select>
          <div className="md:col-span-3 flex justify-end">
            <button type="submit" className="px-4 py-2 rounded-lg bg-[#004AC6] text-white font-semibold cursor-pointer">
              Sponsor Kaydını Oluştur
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-[#E8E8E8] bg-white p-4 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#434655]">
            Proje Bazlı Bütçe Durumu ({data?.projectBudgets?.length || 0})
          </h3>
          {(data?.projectBudgets || []).length === 0 ? (
            <p className="text-xs text-slate-400 py-4">Henüz yetki kapsamınızda proje kaydı bulunmuyor.</p>
          ) : (
            <div className="divide-y divide-[#E8E8E8] text-xs">
              {(data.projectBudgets || []).slice(0, 8).map((p: any) => (
                <div key={p.projectId} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#1A1C1C] truncate">{p.code} · {p.title}</p>
                    <p className="text-[11px] text-[#434655]">{p.unitName}</p>
                  </div>
                  {p.hasBudget ? (
                    <span className="font-mono text-[11px] text-emerald-700 shrink-0">
                      Gider: {fmtMoney(p.actualExpense)} / {fmtMoney(p.plannedExpense)}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold shrink-0">
                      Bütçe Girilmedi
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[#E8E8E8] bg-white p-4 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#434655]">
            Sponsorluk & Kurumsal Destek Süreci ({data?.sponsorships?.length || 0})
          </h3>
          {(data?.sponsorships || []).length === 0 ? (
            <p className="text-xs text-slate-400 py-4">Henüz kayıtlı sponsorluk veya destek süreci bulunmuyor.</p>
          ) : (
            <div className="divide-y divide-[#E8E8E8] text-xs">
              {(data.sponsorships || []).slice(0, 8).map((s: any) => (
                <div key={s.id} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#1A1C1C] truncate">{s.sponsor_name}</p>
                    <p className="text-[11px] text-[#434655]">
                      {s.support_type} · Aşama: {s.stage}
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-[#004AC6] shrink-0">
                    {fmtMoney(s.confirmed_amount || s.estimated_amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 10D — VOLUNTEER CAPACITY & SUSTAINABLE WORKLOAD PANEL
// ============================================================================
export function HrCapacityPanel() {
  const [myCap, setMyCap] = useState<any>(null);
  const [orgCap, setOrgCap] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const [availability, setAvailability] = useState('available');
  const [weeklyHours, setWeeklyHours] = useState('6');
  const [preferences, setPreferences] = useState('');

  const loadCapacity = useCallback(async () => {
    try {
      const me = await apiRequest<any>('/members/me/capacity');
      setMyCap(me);
      setAvailability(me.availabilityStatus || 'available');
      setWeeklyHours(String(me.weeklyHoursCapacity ?? 6));
      setPreferences(me.volunteerPreferences || '');
    } catch {
      // ignore
    }
    try {
      const hr = await apiRequest<any>('/hr/capacity');
      setOrgCap(hr);
    } catch {
      setOrgCap(null);
    }
  }, []);

  useEffect(() => {
    void loadCapacity();
  }, [loadCapacity]);

  async function handleSaveMyCapacity(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setNotice('');
    try {
      await apiRequest('/members/me/capacity', {
        method: 'PUT',
        body: {
          availabilityStatus: availability,
          weeklyHoursCapacity: Number(weeklyHours) || 0,
          volunteerPreferences: preferences,
        },
      });
      setNotice('Müsaitlik ve gönüllülük kapasiteniz güncellendi.');
      await loadCapacity();
    } finally {
      setSaving(false);
    }
  }

  const WORKLOAD_BADGE: Record<string, { label: string; cls: string }> = {
    balanced: { label: 'Dengeli', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' },
    near_capacity: { label: 'Kapasiteye Yakın', cls: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300' },
    overloaded: { label: 'Yoğun Yük', cls: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300' },
    unavailable: { label: 'İzinli / Müsait Değil', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSaveMyCapacity}
        className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HeartHandshake className="w-4 h-4 text-[#004AC6]" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Kişisel Gönüllü Müsaitliği & Kapasite Tercihlerim
            </h3>
          </div>
          {myCap && (
            <span className="text-xs text-slate-500">
              Açık görevleriniz: <strong>{myCap.openTasksCount}</strong>
            </span>
          )}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Gönüllü emeğinin sürdürülebilirliği için haftalık ayırabileceğiniz süreyi ve ilgi alanlarınızı paylaşabilirsiniz. Bu bilgiler performans puanlaması için kullanılmaz.
        </p>

        {notice && (
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
            {notice}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Müsaitlik Durumu
            </label>
            <select
              value={availability}
              onChange={(e) => setAvailability(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            >
              <option value="available">Müsait (Yeni görev alabilir)</option>
              <option value="limited">Kısıtlı (Sadece acil / kısa işler)</option>
              <option value="busy">Yoğun (Ek görev önerilmez)</option>
              <option value="on_leave">İzinli / Geçici Ara</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Haftalık Tahmini Saat Kapasitesi
            </label>
            <input
              type="number"
              min={0}
              max={40}
              value={weeklyHours}
              onChange={(e) => setWeeklyHours(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Gönüllülük & Destek Tercihleri
            </label>
            <input
              type="text"
              value={preferences}
              onChange={(e) => setPreferences(e.target.value)}
              placeholder="Örn: Konser akşamı, dijital içerik, arşiv..."
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {saving ? 'Kaydediliyor...' : 'Kapasitemi Güncelle'}
          </button>
        </div>
      </form>

      {orgCap && (
        <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#004AC6]" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Birim İş Yükü & Sürdürülebilir Kapasite Dengesi
              </h3>
            </div>
            <span className="text-[11px] text-slate-500">Puanlama içermez · Kişisel iletişim verisi gizlidir</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {(orgCap.unitWorkloads || []).map((u: any) => (
              <div
                key={u.unitId}
                className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3 text-xs space-y-1"
              >
                <p className="font-semibold text-slate-900 dark:text-white truncate">{u.unitName}</p>
                <p className="text-slate-500">
                  {u.memberCount} üye · {u.openTaskCount} açık görev
                  {u.overdueTaskCount > 0 ? ` (${u.overdueTaskCount} gecikmiş)` : ''}
                </p>
                <p className="text-[11px] text-slate-500">
                  Müsait: {u.availableMembers} · Yoğun: {u.overloadedMembers}
                </p>
              </div>
            ))}
          </div>

          {(orgCap.members || []).length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                    <th className="py-2 pr-3">Üye</th>
                    <th className="py-2 px-3">Haftalık Kapasite</th>
                    <th className="py-2 px-3">Açık Görev</th>
                    <th className="py-2 px-3">Oryantasyon</th>
                    <th className="py-2 pl-3 text-right">Yük Dengesi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(orgCap.members || []).map((m: any) => {
                    const badge = WORKLOAD_BADGE[m.workloadState] || WORKLOAD_BADGE.balanced;
                    return (
                      <tr key={m.userId}>
                        <td className="py-2 pr-3 font-medium text-slate-900 dark:text-white">
                          {m.fullName}
                        </td>
                        <td className="py-2 px-3 tabular-nums text-slate-600 dark:text-slate-300">
                          {m.weeklyHoursCapacity} sa/hf
                        </td>
                        <td className="py-2 px-3 tabular-nums text-slate-600 dark:text-slate-300">
                          {m.openTasksCount}
                        </td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                          {m.orientationStatus === 'completed'
                            ? 'Tamamlandı'
                            : m.orientationStatus === 'in_progress'
                              ? 'Devam Ediyor'
                              : 'Planlanmadı'}
                        </td>
                        <td className="py-2 pl-3 text-right">
                          <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 10E — EVENT & PROJECT IMPACT REPORTING PANEL
// ============================================================================
export function ImpactReportsPanel() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const [entityType, setEntityType] = useState<'event' | 'project'>('event');
  const [entityId, setEntityId] = useState('');
  const [attendees, setAttendees] = useState('');
  const [targetAttendees, setTargetAttendees] = useState('');
  const [accPractices, setAccPractices] = useState('');
  const [socialReach, setSocialReach] = useState('');
  const [evaluation, setEvaluation] = useState('');

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<any>('/impact/reports');
      setData(res);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  async function handleSaveReport(e: React.FormEvent) {
    e.preventDefault();
    if (!entityId) return;
    setError('');
    setNotice('');
    try {
      await apiRequest(`/impact/reports/${entityType}/${entityId}`, {
        method: 'PUT',
        body: {
          attendeeCount: attendees === '' ? null : Number(attendees),
          targetAttendeeCount: targetAttendees === '' ? null : Number(targetAttendees),
          accessibilityPractices: accPractices,
          socialReach: socialReach === '' ? null : Number(socialReach),
          postEventEvaluation: evaluation,
        },
      });
      setNotice('Gerçekleşen etki değerlendirme kaydı güncellendi.');
      setShowForm(false);
      await loadReports();
    } catch (err: any) {
      setError(err?.message || 'Etki raporu kaydedilemedi.');
    }
  }

  if (loading || !data) return null;

  const summary = data.summary || {};
  const entityOptions =
    entityType === 'event' ? data.availableEvents || [] : data.availableProjects || [];

  return (
    <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-[#004AC6]" />
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Etkinlik & Proje Etki Raporlaması ({data.scope === 'institution' ? 'Kurum Geneli' : 'Birim Kapsamı'})
            </h3>
            <p className="text-xs text-slate-500">
              Yalnızca gerçek ölçülmüş katılımcı, erişilebilirlik ve geri bildirim verileri toplanır; eksik veride tahmini oran üretilmez.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Etki Kaydı Gir
        </button>
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-50 text-rose-700 text-xs">{error}</div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 text-xs">{notice}</div>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="rounded-xl bg-slate-50 dark:bg-slate-900/50 p-3 border border-slate-200/70 dark:border-slate-800">
          <p className="text-slate-500">Kayıtlı Etki Raporu</p>
          <p className="text-lg font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
            {summary.reportCount ?? 0}
          </p>
        </div>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-900/50 p-3 border border-slate-200/70 dark:border-slate-800">
          <p className="text-slate-500">Ölçülen Katılımcı</p>
          <p className="text-lg font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
            {summary.totalRecordedAttendees !== null ? summary.totalRecordedAttendees : 'Veri yok'}
          </p>
        </div>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-900/50 p-3 border border-slate-200/70 dark:border-slate-800">
          <p className="text-slate-500">Hedef Gerçekleşme</p>
          <p className="text-lg font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
            {summary.avgAttendanceRealizationPct !== null
              ? `%${summary.avgAttendanceRealizationPct}`
              : 'Veri yok'}
          </p>
        </div>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-900/50 p-3 border border-slate-200/70 dark:border-slate-800">
          <p className="text-slate-500">Ölçülen Dijital Erişim</p>
          <p className="text-lg font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
            {summary.totalRecordedReach !== null
              ? Number(summary.totalRecordedReach).toLocaleString('tr-TR')
              : 'Veri yok'}
          </p>
        </div>
      </div>

      {showForm && (
        <form
          onSubmit={handleSaveReport}
          className="rounded-xl border border-blue-200 dark:border-blue-900 bg-slate-50/70 dark:bg-slate-900/50 p-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs"
        >
          <select
            value={entityType}
            onChange={(e) => {
              setEntityType(e.target.value as any);
              setEntityId('');
            }}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="event">Etkinlik</option>
            <option value="project">Proje</option>
          </select>
          <select
            required
            value={entityId}
            onChange={(e) => setEntityId(e.target.value)}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 md:col-span-2"
          >
            <option value="">Kayıt seçiniz...</option>
            {entityOptions.map((item: any) => (
              <option key={item.id} value={item.id}>
                {item.code ? `${item.code} · ` : ''}
                {item.title}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={0}
            value={attendees}
            onChange={(e) => setAttendees(e.target.value)}
            placeholder="Gerçekleşen Katılımcı Sayısı"
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          <input
            type="number"
            min={0}
            value={targetAttendees}
            onChange={(e) => setTargetAttendees(e.target.value)}
            placeholder="Hedef Katılımcı Sayısı"
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          <input
            type="number"
            min={0}
            value={socialReach}
            onChange={(e) => setSocialReach(e.target.value)}
            placeholder="Sosyal Medya Erişimi"
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          <input
            value={accPractices}
            onChange={(e) => setAccPractices(e.target.value)}
            placeholder="Uygulanan erişilebilirlik pratikleri (Braille, sesli betimleme, işaret dili...)"
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 md:col-span-3"
          />
          <textarea
            rows={2}
            value={evaluation}
            onChange={(e) => setEvaluation(e.target.value)}
            placeholder="Etkinlik / proje sonrası değerlendirme ve çıkarımlar"
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 md:col-span-3"
          />
          <div className="md:col-span-3 flex justify-end">
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#004AC6] text-white font-semibold cursor-pointer"
            >
              Etki Raporunu Kaydet
            </button>
          </div>
        </form>
      )}

      {(data.reports || []).length > 0 && (
        <div className="divide-y divide-slate-200/80 dark:divide-slate-800 text-xs">
          {(data.reports || []).slice(0, 6).map((r: any) => (
            <div key={r.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-slate-900 dark:text-white truncate">
                  {r.entityTitle}
                </p>
                <p className="text-[11px] text-slate-500">
                  {r.unitName}
                  {r.accessibilityPractices ? ` · Erişilebilirlik: ${r.accessibilityPractices}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-mono shrink-0 text-slate-600 dark:text-slate-300">
                <span>Katılım: {r.attendeeCount ?? '—'}</span>
                {r.attendanceRealizationPct !== null && (
                  <span className="text-emerald-700 dark:text-emerald-400">
                    %{r.attendanceRealizationPct}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 10F — UNIFIED ARTISTIC PRODUCTION & PROGRAM CHAIN PANEL
// ============================================================================
export function ArtisticPipelinePanel() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    apiRequest<any>('/artistic/pipeline')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err: any) => {
        if (active) setError(err?.message || 'Sanatsal üretim akışı yüklenemedi.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 text-xs text-slate-500">
        Sanatsal üretim zinciri yükleniyor...
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
        {error || 'Bu görünüme erişim yetkiniz bulunmamaktadır.'}
      </div>
    );
  }

  const counts = data.counts || {};

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Music2 className="w-4 h-4 text-[#004AC6]" />
            <div>
              <h3 className="text-sm font-bold text-[#1A1C1C] dark:text-white">
                Bütünleşik Sanatsal Üretim & Program Zinciri
              </h3>
              <p className="text-xs text-[#434655] dark:text-slate-400">
                Açık Çağrı → Başvuru/Jüri → Repertuvar → Prodüksiyon → Prova → Etkinlik → Arşiv
              </p>
            </div>
          </div>
          <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
            Parti & Jüri İzolasyonu Aktif
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
          {[
            { label: 'Açık Çağrı', value: counts.openCalls ?? 0 },
            { label: 'Başvuru (Kör)', value: counts.submissions ?? 0 },
            { label: 'Repertuvar', value: counts.repertoire ?? 0 },
            { label: 'Prodüksiyon', value: counts.productions ?? 0 },
            { label: 'Topluluk Konseri', value: counts.ensembleProductions ?? 0 },
            { label: 'Prova Kaydı', value: counts.rehearsals ?? 0 },
          ].map((step) => (
            <div
              key={step.label}
              className="rounded-xl border border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-slate-900/50 p-3 text-center"
            >
              <p className="text-lg font-bold text-[#1A1C1C] dark:text-white tabular-nums">
                {step.value}
              </p>
              <p className="text-[11px] text-[#434655] dark:text-slate-400 mt-0.5">{step.label}</p>
            </div>
          ))}
        </div>

        <p className="text-[11px] text-[#434655] dark:text-slate-400">{data.isolationNote}</p>

        {(data.chains || []).length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">
            Henüz prodüksiyon zinciri kaydı oluşturulmadı.
          </p>
        ) : (
          <div className="space-y-2.5">
            {(data.chains || []).map((c: any) => (
              <div
                key={c.id}
                className="rounded-xl border border-[#E8E8E8] dark:border-slate-800 p-3.5 text-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-[#1A1C1C] dark:text-white">
                      {c.title} <span className="font-normal text-[#434655]">({c.seasonTag})</span>
                    </p>
                    <p className="text-[11px] text-[#434655]">
                      Aşama {c.stageIndex}/13 · Hedef Tarih: {c.targetConcertDate || 'Belirtilmedi'}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-[#004AC6] dark:text-blue-300">
                    {c.accessibilityVerified ? 'Erişilebilirlik Doğrulandı' : 'Erişilebilirlik Bekliyor'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    <Link2 className="w-3 h-3" />
                    Çağrı: {c.openCall ? c.openCall.title : 'Bağlı değil'}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    <BookOpen className="w-3 h-3" />
                    Repertuvar: {c.repertoire ? c.repertoire.workTitle : 'Bağlı değil'}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    <Sparkles className="w-3 h-3" />
                    Proje Görevleri: {c.project ? `${c.project.openTasksCount}/${c.project.totalTasksCount}` : '—'}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    Etkinlik: {c.event ? `${c.event.title} (${c.event.eventDate})` : 'Bağlı değil'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
