import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Trash2, Rocket, LayoutGrid, Milestone, Briefcase, Wallet, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

interface VentureEntityLite {
  id: number;
  slug: string;
  name: string;
  entityType: string;
  stage: string;
  description?: string;
}

const BMC_BLOCKS: { key: string; label: string; hint: string; span?: string }[] = [
  { key: 'key_partners', label: 'Kilit Ortaklar', hint: 'Stratejik partnerler, kurumlar, tedarikçiler' },
  { key: 'key_activities', label: 'Temel Faaliyetler', hint: 'Ürün geliştirme, topluluk, operasyon' },
  { key: 'value_propositions', label: 'Değer Önerisi', hint: 'Çözülen problem ve temel fark' },
  { key: 'customer_relationships', label: 'Müşteri İlişkileri', hint: 'Topluluk, destek, sadakat modeli' },
  { key: 'customer_segments', label: 'Müşteri Segmentleri', hint: 'Hedef kullanıcı ve alıcı grupları' },
  { key: 'key_resources', label: 'Temel Kaynaklar', hint: 'Ekip, teknoloji, fikri mülkiyet' },
  { key: 'channels', label: 'Kanallar', hint: 'Erişim, dağıtım ve satış kanalları' },
  { key: 'cost_structure', label: 'Maliyet Yapısı', hint: 'Sabit ve değişken gider kalemleri' },
  { key: 'revenue_streams', label: 'Gelir Akışları', hint: 'Komisyon, abonelik, sponsorluk, satış' },
];

export function VenturesWorkspace({ initialSlug }: { initialSlug?: string }) {
  const [ventures, setVentures] = useState<VentureEntityLite[]>([]);
  const [canCreate, setCanCreate] = useState(false);
  const [activeSlug, setActiveSlug] = useState<string>(initialSlug || 'sanatsahnede');
  const [detail, setDetail] = useState<any>(null);
  const [tab, setTab] = useState<'canvas' | 'roadmap' | 'investors' | 'finances'>('canvas');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create new venture form
  const [showNewForm, setShowNewForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newStage, setNewStage] = useState('fikir');
  const [newVision, setNewVision] = useState('');

  // Canvas card draft per block
  const [draftByBlock, setDraftByBlock] = useState<Record<string, string>>({});

  // Milestone / Investor / Finance form states
  const [msTitle, setMsTitle] = useState('');
  const [msType, setMsType] = useState('roadmap');
  const [msDate, setMsDate] = useState('');

  const [invName, setInvName] = useState('');
  const [invType, setInvType] = useState('angel');
  const [invStage, setInvStage] = useState('research');
  const [invTicket, setInvTicket] = useState('');

  const [finType, setFinType] = useState('expense');
  const [finTitle, setFinTitle] = useState('');
  const [finAmount, setFinAmount] = useState('');

  const loadVentures = useCallback(async () => {
    try {
      const res = await apiRequest<{ entities: VentureEntityLite[]; access: { canCreateVenture: boolean } }>('/v4/entities');
      const list = (res.entities || []).filter((e) => e.entityType === 'venture');
      setVentures(list);
      setCanCreate(Boolean(res.access?.canCreateVenture));
      if (list.length > 0 && !list.some((v) => v.slug === activeSlug)) {
        setActiveSlug(list[0].slug);
      }
    } catch (err: any) {
      setError(err?.message || 'Girişim listesi yüklenemedi.');
    }
  }, [activeSlug]);

  const loadDetail = useCallback(async (slug: string) => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<any>(`/v4/ventures/${encodeURIComponent(slug)}`);
      setDetail(res);
    } catch (err: any) {
      setError(err?.message || 'Girişim çalışma alanı yüklenemedi.');
      setDetail(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadVentures();
  }, [loadVentures]);

  useEffect(() => {
    if (activeSlug) void loadDetail(activeSlug);
  }, [activeSlug, loadDetail]);

  const handleCreateVenture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const res = await apiRequest<{ slug: string }>('/v4/entities', {
        method: 'POST',
        body: JSON.stringify({
          name: newName.trim(),
          entityType: 'venture',
          legalStatus: 'pre_incorporation',
          stage: newStage,
          vision: newVision.trim(),
        }),
      });
      setShowNewForm(false);
      setNewName('');
      setNewVision('');
      await loadVentures();
      setActiveSlug(res.slug);
    } catch (err: any) {
      setError(err?.message || 'Yeni girişim oluşturulamadı.');
    }
  };

  const addCanvasCard = async (blockKey: string) => {
    const text = (draftByBlock[blockKey] || '').trim();
    if (!text || !detail) return;
    const currentCards = detail.canvas?.[blockKey] || [];
    const nextCards = [...currentCards, { id: `${Date.now()}`, text }];
    await apiRequest(`/v4/ventures/${encodeURIComponent(activeSlug)}/canvas`, {
      method: 'PUT',
      body: JSON.stringify({ blockKey, cards: nextCards }),
    });
    setDraftByBlock((prev) => ({ ...prev, [blockKey]: '' }));
    await loadDetail(activeSlug);
  };

  const removeCanvasCard = async (blockKey: string, cardId: string) => {
    if (!detail) return;
    const currentCards = detail.canvas?.[blockKey] || [];
    const nextCards = currentCards.filter((c: any) => c.id !== cardId);
    await apiRequest(`/v4/ventures/${encodeURIComponent(activeSlug)}/canvas`, {
      method: 'PUT',
      body: JSON.stringify({ blockKey, cards: nextCards }),
    });
    await loadDetail(activeSlug);
  };

  const addMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msTitle.trim()) return;
    await apiRequest(`/v4/ventures/${encodeURIComponent(activeSlug)}/milestones`, {
      method: 'POST',
      body: JSON.stringify({ title: msTitle.trim(), milestoneType: msType, targetDate: msDate }),
    });
    setMsTitle('');
    setMsDate('');
    await loadDetail(activeSlug);
  };

  const addInvestor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invName.trim()) return;
    await apiRequest(`/v4/ventures/${encodeURIComponent(activeSlug)}/investors`, {
      method: 'POST',
      body: JSON.stringify({ name: invName.trim(), investorType: invType, stage: invStage, ticketEstimate: invTicket }),
    });
    setInvName('');
    setInvTicket('');
    await loadDetail(activeSlug);
  };

  const addFinance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!finTitle.trim()) return;
    await apiRequest(`/v4/ventures/${encodeURIComponent(activeSlug)}/finances`, {
      method: 'POST',
      body: JSON.stringify({ entryType: finType, title: finTitle.trim(), amount: Number(finAmount || 0) }),
    });
    setFinTitle('');
    setFinAmount('');
    await loadDetail(activeSlug);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#1A1C1C] dark:text-white">
            Sosyal İnovasyon & Ticari Girişimler
          </h1>
          <p className="text-xs text-[#6B7280] dark:text-slate-400">
            Her girişimin bağımsız İş Modeli Kanvası, yol haritası, yatırımcı hattı ve CMP’den izole mali kayıtları
          </p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={() => setShowNewForm((s) => !s)}
            className="h-9 px-3.5 rounded-lg bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Yeni Girişim Oluştur
          </button>
        )}
      </div>

      {showNewForm && (
        <form
          onSubmit={handleCreateVenture}
          className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#1A1C1C] dark:text-white">Yeni Girişim Çalışma Alanı</h2>
            <button type="button" onClick={() => setShowNewForm(false)} aria-label="Formu kapat" className="text-[#6B7280] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Girişim adı (örn. AkustikLab)"
              className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
              required
            />
            <select
              value={newStage}
              onChange={(e) => setNewStage(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
            >
              <option value="fikir">Fikir</option>
              <option value="dogrulama">Doğrulama</option>
              <option value="mvp">MVP / Pilot</option>
              <option value="buyume">Büyüme</option>
            </select>
            <input
              type="text"
              value={newVision}
              onChange={(e) => setNewVision(e.target.value)}
              placeholder="Kısa vizyon / değer önerisi"
              className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
            />
            <button
              type="submit"
              className="h-9 px-3 rounded-lg bg-[#004AC6] text-white text-xs font-semibold cursor-pointer"
            >
              Girişimi Oluştur
            </button>
          </div>
        </form>
      )}

      {/* Venture Switcher */}
      <div className="flex flex-wrap items-center gap-2">
        {ventures.map((v) => (
          <button
            key={v.slug}
            type="button"
            onClick={() => setActiveSlug(v.slug)}
            className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
              activeSlug === v.slug
                ? 'bg-[#1A1C1C] dark:bg-white text-white dark:text-[#1A1C1C] border-transparent'
                : 'bg-white dark:bg-[#161B22] text-[#434655] dark:text-slate-300 border-[#E5E7EB] dark:border-slate-800 hover:bg-[#F3F4F6] dark:hover:bg-slate-800'
            }`}
          >
            <Rocket className="w-3.5 h-3.5" />
            {v.name}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 dark:border-rose-900/50 bg-white dark:bg-[#161B22] p-4 text-xs text-rose-700 dark:text-rose-400">
          {error}
        </div>
      )}

      {loading && !detail ? (
        <div className="text-xs text-[#6B7280]">Girişim verileri yükleniyor...</div>
      ) : detail ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#1A1C1C] dark:text-white">{detail.entity?.name}</h2>
              <p className="text-xs text-[#6B7280] dark:text-slate-400">
                Aşama:{' '}
                <span className="font-semibold text-[#1A1C1C] dark:text-slate-200">
                  {({
                    fikir: 'Fikir',
                    dogrulama: 'Doğrulama',
                    mvp: 'MVP',
                    pilot: 'Pilot',
                    buyume: 'Büyüme',
                    olgunluk: 'Olgunluk',
                  } as Record<string, string>)[String(detail.entity?.stage || '')] || detail.entity?.stage}
                </span>{' '}
                · {detail.entity?.vision || detail.entity?.description}
              </p>
            </div>
            <div className="text-xs text-[#6B7280] tabular-nums">
              Ekip: {(detail.team || []).length} kişi · Yatırımcı: {(detail.investors || []).length} · Net Bakiye: {Number(detail.financeSummary?.netBalance || 0).toLocaleString('tr-TR')} TRY
            </div>
          </div>

          {/* Sub-tabs */}
          <div className="flex flex-wrap items-center gap-2 border-b border-[#E5E7EB] dark:border-slate-800 pb-2">
            {[
              { id: 'canvas', label: 'Görsel İş Modeli Kanvası (9 Blok)', icon: LayoutGrid },
              { id: 'roadmap', label: `Yol Haritası & Riskler (${(detail.milestones || []).length})`, icon: Milestone },
              { id: 'investors', label: `Yatırımcı Hattı (${(detail.investors || []).length})`, icon: Briefcase },
              { id: 'finances', label: `İzole Girişim Finansı (${(detail.finances || []).length})`, icon: Wallet },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id as any)}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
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

          {tab === 'canvas' && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {BMC_BLOCKS.map((block) => {
                const cards: { id: string; text: string }[] = detail.canvas?.[block.key] || [];
                return (
                  <div
                    key={block.key}
                    className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-3.5 flex flex-col justify-between gap-2.5"
                  >
                    <div className="space-y-2">
                      <div>
                        <h3 className="text-xs font-bold text-[#1A1C1C] dark:text-white">{block.label}</h3>
                        <p className="text-[11px] text-[#6B7280]">{block.hint}</p>
                      </div>
                      {cards.length === 0 ? (
                        <p className="text-[11px] italic text-[#9CA3AF]">Henüz kart eklenmedi.</p>
                      ) : (
                        <ul className="space-y-1.5">
                          {cards.map((card) => (
                            <li
                              key={card.id}
                              className="rounded-lg bg-[#F9FAFB] dark:bg-[#0D1117] border border-[#ECEEF2] dark:border-slate-800 px-2.5 py-1.5 text-xs text-[#1A1C1C] dark:text-slate-200 flex items-start justify-between gap-2"
                            >
                              <span>{card.text}</span>
                              <button
                                type="button"
                                onClick={() => void removeCanvasCard(block.key, card.id)}
                                aria-label={`Kartı sil: ${card.text}`}
                                className="text-[#9CA3AF] hover:text-rose-600 shrink-0 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 pt-1">
                      <input
                        type="text"
                        aria-label={`${block.label} yeni kart`}
                        value={draftByBlock[block.key] || ''}
                        onChange={(e) => setDraftByBlock((prev) => ({ ...prev, [block.key]: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void addCanvasCard(block.key);
                          }
                        }}
                        placeholder="Kart ekle..."
                        className="flex-1 h-8 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => void addCanvasCard(block.key)}
                        aria-label={`${block.label} bloğuna kart ekle`}
                        className="h-8 px-2.5 rounded-lg bg-[#1A1C1C] dark:bg-slate-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        Ekle
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'roadmap' && (
            <div className="space-y-3">
              <form
                onSubmit={addMilestone}
                className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 grid grid-cols-1 md:grid-cols-4 gap-2.5"
              >
                <input
                  type="text"
                  value={msTitle}
                  onChange={(e) => setMsTitle(e.target.value)}
                  placeholder="Kilometre taşı, ortaklık veya karar başlığı"
                  className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                  required
                />
                <select
                  value={msType}
                  onChange={(e) => setMsType(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                >
                  <option value="roadmap">Yol Haritası</option>
                  <option value="partnership">Ortaklık</option>
                  <option value="meeting">Toplantı</option>
                  <option value="risk">Risk</option>
                  <option value="decision">Karar</option>
                </select>
                <input
                  type="date"
                  value={msDate}
                  onChange={(e) => setMsDate(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                />
                <button type="submit" className="h-9 px-3 rounded-lg bg-[#004AC6] text-white text-xs font-semibold cursor-pointer">
                  Kayıt Ekle
                </button>
              </form>
              <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] divide-y divide-[#F0F1F3] dark:divide-slate-800">
                {(detail.milestones || []).length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#6B7280]">Henüz yol haritası veya karar kaydı eklenmedi.</div>
                ) : (
                  (detail.milestones || []).map((m: any) => (
                    <div key={m.id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="text-sm font-medium text-[#1A1C1C] dark:text-white">{m.title}</div>
                        <div className="text-[#6B7280]">{m.milestoneType} · {m.status}</div>
                      </div>
                      <span className="text-[#6B7280] tabular-nums">{m.targetDate || ''}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'investors' && (
            <div className="space-y-3">
              <form
                onSubmit={addInvestor}
                className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 grid grid-cols-1 md:grid-cols-5 gap-2.5"
              >
                <input
                  type="text"
                  value={invName}
                  onChange={(e) => setInvName(e.target.value)}
                  placeholder="Yatırımcı / fon / hızlandırıcı adı"
                  className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                  required
                />
                <select
                  value={invType}
                  onChange={(e) => setInvType(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                >
                  <option value="angel">Melek Yatırımcı</option>
                  <option value="vc">VC Fonu</option>
                  <option value="grant">Hibe / Destek</option>
                  <option value="corporate">Kurumsal</option>
                  <option value="strategic">Stratejik</option>
                </select>
                <select
                  value={invStage}
                  onChange={(e) => setInvStage(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                >
                  <option value="research">Araştırma</option>
                  <option value="contacted">İletişime Geçildi</option>
                  <option value="meeting">Görüşme</option>
                  <option value="due_diligence">İnceleme</option>
                  <option value="committed">Taahhüt</option>
                  <option value="passed">Olumsuz</option>
                </select>
                <input
                  type="text"
                  value={invTicket}
                  onChange={(e) => setInvTicket(e.target.value)}
                  placeholder="Tahmini tutar"
                  className="h-9 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                />
                <button type="submit" className="h-9 px-3 rounded-lg bg-[#004AC6] text-white text-xs font-semibold cursor-pointer">
                  Yatırımcı Ekle
                </button>
              </form>
              <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] divide-y divide-[#F0F1F3] dark:divide-slate-800">
                {(detail.investors || []).length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#6B7280]">Henüz yatırımcı veya hibe görüşmesi kaydedilmedi.</div>
                ) : (
                  (detail.investors || []).map((inv: any) => (
                    <div key={inv.id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="text-sm font-medium text-[#1A1C1C] dark:text-white">{inv.name}</div>
                        <div className="text-[#6B7280]">{inv.investorType} · Aşama: {inv.stage}</div>
                      </div>
                      <span className="font-semibold text-[#1A1C1C] dark:text-slate-200">{inv.ticketEstimate || ''}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'finances' && (
            <div className="space-y-3">
              <form
                onSubmit={addFinance}
                className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 grid grid-cols-1 md:grid-cols-4 gap-2.5"
              >
                <select
                  value={finType}
                  onChange={(e) => setFinType(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
                >
                  <option value="expense">Gider</option>
                  <option value="revenue">Gelir</option>
                  <option value="grant">Hibe</option>
                  <option value="investment">Yatırım</option>
                  <option value="inter_entity">Yapılar Arası</option>
                </select>
                <input
                  type="text"
                  value={finTitle}
                  onChange={(e) => setFinTitle(e.target.value)}
                  placeholder="Girişim mali kalem açıklaması"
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
                <button type="submit" className="h-9 px-3 rounded-lg bg-[#004AC6] text-white text-xs font-semibold cursor-pointer">
                  Kayıt Ekle
                </button>
              </form>
              <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] divide-y divide-[#F0F1F3] dark:divide-slate-800">
                {(detail.finances || []).length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#6B7280]">Bu girişime ait izole mali kayıt bulunmuyor.</div>
                ) : (
                  (detail.finances || []).map((f: any) => (
                    <div key={f.id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="text-sm font-medium text-[#1A1C1C] dark:text-white">{f.title}</div>
                        <div className="text-[#6B7280]">{f.entryType} · {f.entryDate}</div>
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
      ) : null}
    </div>
  );
}
