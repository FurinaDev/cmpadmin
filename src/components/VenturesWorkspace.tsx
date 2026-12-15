import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Trash2, Rocket, LayoutGrid, Milestone, Briefcase, Wallet, Users, CheckSquare, Edit3, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

interface VentureEntityLite {
  id: number;
  slug: string;
  name: string;
  entityType: string;
  stage: string;
  description?: string;
}

const VENTURE_ROLE_LABELS: Record<string, string> = {
  founder: 'Kurucu',
  lead: 'Girişim Lideri',
  operations: 'Operasyon Sorumlusu',
  project: 'Proje Yöneticisi',
  finance: 'Mali Sorumlu',
  member: 'Ekip Üyesi',
};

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
  const [ventureTasks, setVentureTasks] = useState<any[]>([]);
  const [directoryUsers, setDirectoryUsers] = useState<{ id: number; fullName: string; email: string }[]>([]);
  const [tab, setTab] = useState<'canvas' | 'tasks' | 'team' | 'roadmap' | 'investors' | 'finances'>('canvas');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create new venture form
  const [showNewForm, setShowNewForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newStage, setNewStage] = useState('fikir');
  const [newVision, setNewVision] = useState('');

  // Edit venture profile
  const [editingProfile, setEditingProfile] = useState(false);
  const [editName, setEditName] = useState('');
  const [editStage, setEditStage] = useState('fikir');
  const [editVision, setEditVision] = useState('');
  const [editDescription, setEditDescription] = useState('');

  // Team member form
  const [memberUserId, setMemberUserId] = useState('');
  const [memberRoleKey, setMemberRoleKey] = useState('member');
  const [memberTitle, setMemberTitle] = useState('');

  // Venture task form
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [taskAssigneeId, setTaskAssigneeId] = useState('');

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
      const [res, tasksRes, usersRes] = await Promise.all([
        apiRequest<any>(`/v4/ventures/${encodeURIComponent(slug)}`),
        apiRequest<{ tasks: any[] }>(`/v41/ventures/${encodeURIComponent(slug)}/tasks`).catch(() => ({ tasks: [] })),
        apiRequest<{ users: any[] } | any[]>('/users').catch(() => ({ users: [] })),
      ]);
      setDetail(res);
      setVentureTasks(tasksRes.tasks || []);
      const uList = Array.isArray(usersRes) ? usersRes : usersRes.users || [];
      setDirectoryUsers(uList.filter((u: any) => u.isActive));
      setEditName(res.entity?.name || '');
      setEditStage(res.entity?.stage || 'fikir');
      setEditVision(res.entity?.vision || '');
      setEditDescription(res.entity?.description || '');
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

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(`/v4/entities/${encodeURIComponent(activeSlug)}`, {
        method: 'PATCH',
        body: {
          name: editName.trim(),
          stage: editStage,
          vision: editVision.trim(),
          description: editDescription.trim(),
        },
      });
      setEditingProfile(false);
      setNotice('Girişim bilgileri güncellendi.');
      await Promise.all([loadVentures(), loadDetail(activeSlug)]);
    } catch (err: any) {
      setError(err?.message || 'Girişim profili güncellenemedi.');
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberUserId) return;
    setError(null);
    try {
      await apiRequest(`/v4/entities/${encodeURIComponent(activeSlug)}/memberships`, {
        method: 'POST',
        body: {
          userId: Number(memberUserId),
          roleKey: memberRoleKey,
          title: memberTitle.trim() || VENTURE_ROLE_LABELS[memberRoleKey] || 'Ekip Üyesi',
        },
      });
      setMemberUserId('');
      setMemberTitle('');
      setNotice('Girişim ekip üyesi eklendi.');
      await loadDetail(activeSlug);
    } catch (err: any) {
      setError(err?.message || 'Üye eklenemedi.');
    }
  };

  const handleRemoveMember = async (membershipId: number) => {
    try {
      await apiRequest(`/v4/entities/${encodeURIComponent(activeSlug)}/memberships/${membershipId}`, {
        method: 'DELETE',
      });
      setNotice('Girişim üyeliği kaldırıldı.');
      await loadDetail(activeSlug);
    } catch (err: any) {
      setError(err?.message || 'Üye kaldırılamadı.');
    }
  };

  const handleCreateVentureTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    try {
      await apiRequest(`/v41/ventures/${encodeURIComponent(activeSlug)}/tasks`, {
        method: 'POST',
        body: {
          title: taskTitle.trim(),
          dueDate: taskDue || null,
          assigneeId: taskAssigneeId ? Number(taskAssigneeId) : null,
        },
      });
      setTaskTitle('');
      setTaskDue('');
      setNotice('Girişim görevi oluşturuldu.');
      await loadDetail(activeSlug);
    } catch (err: any) {
      setError(err?.message || 'Görev oluşturulamadı.');
    }
  };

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

      {notice && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-bold cursor-pointer">×</button>
        </div>
      )}

      {loading && !detail ? (
        <div className="text-xs text-[#6B7280]">Girişim verileri yükleniyor...</div>
      ) : detail ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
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
              <div className="flex items-center gap-3">
                <div className="text-xs text-[#6B7280] tabular-nums">
                  Ekip: {(detail.team || []).length} kişi · Görev: {ventureTasks.length} · Net Bakiye: {Number(detail.financeSummary?.netBalance || 0).toLocaleString('tr-TR')} TRY
                </div>
                {detail.canManage && (
                  <button
                    type="button"
                    onClick={() => setEditingProfile((v) => !v)}
                    className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Düzenle
                  </button>
                )}
              </div>
            </div>

            {editingProfile && (
              <form onSubmit={handleSaveProfile} className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-4 gap-2.5 text-xs">
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Girişim adı"
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
                <select
                  value={editStage}
                  onChange={(e) => setEditStage(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                >
                  <option value="fikir">Fikir</option>
                  <option value="dogrulama">Doğrulama</option>
                  <option value="mvp">MVP</option>
                  <option value="pilot">Pilot</option>
                  <option value="buyume">Büyüme</option>
                </select>
                <input
                  type="text"
                  value={editVision}
                  onChange={(e) => setEditVision(e.target.value)}
                  placeholder="Kısa vizyon"
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
                <button type="submit" className="h-9 px-4 rounded-lg bg-[#004AC6] text-white font-semibold cursor-pointer">
                  Değişiklikleri Kaydet
                </button>
              </form>
            )}
          </div>

          {/* Sub-tabs */}
          <div className="flex flex-wrap items-center gap-2 border-b border-[#E5E7EB] dark:border-slate-800 pb-2">
            {[
              { id: 'canvas', label: 'İş Modeli Kanvası', icon: LayoutGrid },
              { id: 'tasks', label: `Görevler (${ventureTasks.length})`, icon: CheckSquare },
              { id: 'team', label: `Ekip & Roller (${(detail.team || []).length})`, icon: Users },
              { id: 'roadmap', label: `Yol Haritası (${(detail.milestones || []).length})`, icon: Milestone },
              { id: 'investors', label: `Yatırımcılar (${(detail.investors || []).length})`, icon: Briefcase },
              { id: 'finances', label: `Finans (${(detail.finances || []).length})`, icon: Wallet },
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
          {tab === 'tasks' && (
            <div className="space-y-3">
              {detail.canManage && (
                <form
                  onSubmit={handleCreateVentureTask}
                  className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 grid grid-cols-1 md:grid-cols-4 gap-2.5 text-xs"
                >
                  <input
                    type="text"
                    required
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    placeholder="Girişim görevi başlığı"
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                  <select
                    value={taskAssigneeId}
                    onChange={(e) => setTaskAssigneeId(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  >
                    <option value="">Sorumlu seçin</option>
                    {(detail.team || []).map((m: any) => (
                      <option key={m.userId} value={m.userId}>
                        {m.fullName}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={taskDue}
                    onChange={(e) => setTaskDue(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                  <button type="submit" className="h-9 px-3 rounded-lg bg-[#004AC6] text-white font-semibold cursor-pointer">
                    Görev Ekle
                  </button>
                </form>
              )}
              <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] divide-y divide-[#F0F1F3] dark:divide-slate-800">
                {ventureTasks.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#6B7280]">Bu girişime ait görev bulunmuyor.</div>
                ) : (
                  ventureTasks.map((t) => (
                    <div key={t.id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">
                          <span className="font-mono text-slate-400 mr-1.5">{t.code}</span>
                          {t.title}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {t.assigneeName || 'Atama bekliyor'}{t.dueDate ? ` · Son: ${t.dueDate}` : ''}
                        </p>
                      </div>
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">{t.status}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'team' && (
            <div className="space-y-3">
              {detail.canManage && (
                <form
                  onSubmit={handleAddMember}
                  className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 grid grid-cols-1 md:grid-cols-4 gap-2.5 text-xs"
                >
                  <select
                    required
                    value={memberUserId}
                    onChange={(e) => setMemberUserId(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  >
                    <option value="">Kişi seçin</option>
                    {directoryUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={memberTitle}
                    onChange={(e) => setMemberTitle(e.target.value)}
                    placeholder="Özel pozisyon unvanı (örn. Ürün Sorumlusu)"
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                  <select
                    value={memberRoleKey}
                    onChange={(e) => setMemberRoleKey(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  >
                    <option value="lead">Girişim Lideri</option>
                    <option value="operations">Operasyon</option>
                    <option value="project">Proje</option>
                    <option value="finance">Finans</option>
                    <option value="member">Üye</option>
                  </select>
                  <button type="submit" className="h-9 px-3 rounded-lg bg-[#004AC6] text-white font-semibold cursor-pointer">
                    Ekibe Ekle
                  </button>
                </form>
              )}

              <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] divide-y divide-[#F0F1F3] dark:divide-slate-800">
                {(detail.team || []).length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#6B7280]">Henüz ekip üyesi atanmadı.</div>
                ) : (
                  (detail.team || []).map((m: any) => (
                    <div key={m.id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">{m.fullName}</p>
                        <p className="text-[11px] text-slate-500">
                          {m.title || VENTURE_ROLE_LABELS[m.roleKey] || m.roleKey} · Yetki: {VENTURE_ROLE_LABELS[m.roleKey] || m.roleKey}
                        </p>
                      </div>
                      {detail.canManage && m.roleKey !== 'founder' && (
                        <button
                          type="button"
                          onClick={() => void handleRemoveMember(m.id)}
                          aria-label={`${m.fullName} üyeliğini kaldır`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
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
