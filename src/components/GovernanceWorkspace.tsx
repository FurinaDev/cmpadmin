import React, { useEffect, useMemo, useState } from 'react';
import {
  Shield,
  UserPlus,
  Copy,
  Check,
  History,
  Building2,
  Plus,
  Trash2,
  Search,
  Users,
  KeyRound,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest, formatIstanbulDate } from '../lib/api.ts';
import {
  ALL_DELEGATED_PERMISSIONS,
  GLOBAL_ROLE_LABELS,
  type DelegatedPermissionKey,
  type GlobalRole,
  type UnitRecord,
  type UserSummary,
} from '../domain/types.ts';
import {
  ConfirmationDialog,
  PageHeader,
  PrimaryButton,
  RoleBadge,
  SecondaryButton,
  StatusBadge,
  SurfaceCard,
  UserAvatar,
} from './ui/CmpUi.tsx';

interface GovernanceWorkspaceProps {
  currentUser: UserSummary;
  canManageUsers?: boolean;
  units: UnitRecord[];
  users: UserSummary[];
  initialUnitId?: number | null;
  onRefreshCore: () => Promise<void>;
}

export function GovernanceWorkspace({
  currentUser,
  canManageUsers = false,
  units,
  users,
  initialUnitId = null,
  onRefreshCore,
}: GovernanceWorkspaceProps) {
  const [section, setSection] = useState<'units' | 'users' | 'history'>('units');
  const [selectedUnitId, setSelectedUnitId] = useState<number>(
    initialUnitId ?? units.find((u) => u.isActive)?.id ?? units[0]?.id ?? 0,
  );
  const [history, setHistory] = useState<any[]>([]);
  const [invitations, setInvitations] = useState<any[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [userSubMode, setUserSubMode] = useState<'direct' | 'invite'>('direct');

  // Direct User Creation form
  const [newFullName, setNewFullName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newRole, setNewRole] = useState<GlobalRole>('member');
  const [newUnitIds, setNewUnitIds] = useState<number[]>([]);
  const [creatingUser, setCreatingUser] = useState(false);

  // User deletion confirmation dialog
  const [deleteTarget, setDeleteTarget] = useState<UserSummary | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deletingUser, setDeletingUser] = useState(false);

  // Invitation form
  const [invEmail, setInvEmail] = useState('');
  const [invName, setInvName] = useState('');
  const [invRole, setInvRole] = useState<GlobalRole>('member');
  const [invUnitId, setInvUnitId] = useState<string>('');
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // New Unit form state
  const [showNewUnit, setShowNewUnit] = useState(false);
  const [newUnitName, setNewUnitName] = useState('');
  const [newUnitSlug, setNewUnitSlug] = useState('');
  const [newUnitDesc, setNewUnitDesc] = useState('');
  const [newUnitEmail, setNewUnitEmail] = useState('');

  const isGAD = currentUser.globalRole === 'general_artistic_director';
  const canManageAccounts =
    canManageUsers || isGAD || currentUser.globalRole === 'secretary_general';

  const selectedUnit = units.find((u) => u.id === selectedUnitId) ?? units[0];
  const isCoordinatorOfSelected = selectedUnit?.coordinator?.userId === currentUser.id;
  const canManageResponsible = isGAD || isCoordinatorOfSelected;

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLocaleLowerCase('tr-TR');
    if (!q) return users;
    return users.filter((u) =>
      `${u.fullName} ${u.email} ${u.title} ${GLOBAL_ROLE_LABELS[u.globalRole]}`
        .toLocaleLowerCase('tr-TR')
        .includes(q),
    );
  }, [users, userSearch]);

  const activeUnits = useMemo(() => units.filter((u) => u.isActive), [units]);

  async function loadExtras() {
    const [histRes, invRes] = await Promise.all([
      apiRequest<{ history: any[] } | any[]>('/units/history').catch(() => ({ history: [] })),
      canManageAccounts
        ? apiRequest<{ invitations: any[] } | any[]>('/invitations').catch(() => ({ invitations: [] }))
        : Promise.resolve({ invitations: [] }),
    ]);
    setHistory(Array.isArray(histRes) ? histRes : histRes.history ?? []);
    setInvitations(Array.isArray(invRes) ? invRes : invRes.invitations ?? []);
  }

  useEffect(() => {
    void loadExtras();
  }, [canManageAccounts]);

  useEffect(() => {
    if (initialUnitId) setSelectedUnitId(initialUnitId);
  }, [initialUnitId]);

  async function handleAssignCoordinator(userIdStr: string) {
    if (!selectedUnit) return;
    setFeedback(null);
    try {
      await apiRequest(`/units/${selectedUnit.id}/coordinator`, {
        method: 'PUT',
        body: { userId: userIdStr ? Number(userIdStr) : null },
      });
      await Promise.all([onRefreshCore(), loadExtras()]);
      setFeedback({ type: 'ok', text: `${selectedUnit.name} koordinatörlük ataması güncellendi.` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Koordinatör ataması yapılamadı.' });
    }
  }

  async function handleAssignResponsible(userIdStr: string) {
    if (!selectedUnit) return;
    setFeedback(null);
    try {
      await apiRequest(`/units/${selectedUnit.id}/responsible`, {
        method: 'PUT',
        body: {
          userId: userIdStr ? Number(userIdStr) : null,
          delegatedPermissions: selectedUnit.responsible?.delegatedPermissions,
        },
      });
      await Promise.all([onRefreshCore(), loadExtras()]);
      setFeedback({ type: 'ok', text: `${selectedUnit.name} birim sorumlusu ataması güncellendi.` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Birim sorumlusu ataması yapılamadı.' });
    }
  }

  async function handleTogglePermission(permKey: DelegatedPermissionKey) {
    if (!selectedUnit || !selectedUnit.responsible) return;
    setFeedback(null);
    const current = new Set(selectedUnit.responsible.delegatedPermissions ?? []);
    if (current.has(permKey)) current.delete(permKey);
    else current.add(permKey);

    try {
      await apiRequest(`/units/${selectedUnit.id}/responsible/permissions`, {
        method: 'PATCH',
        body: { delegatedPermissions: Array.from(current) },
      });
      await Promise.all([onRefreshCore(), loadExtras()]);
      setFeedback({ type: 'ok', text: 'Devredilen birim sorumlusu yetkileri kaydedildi.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Yetki güncellenemedi.' });
    }
  }

  async function handleToggleMember(userId: number, isCurrentlyMember: boolean) {
    if (!selectedUnit) return;
    setFeedback(null);
    try {
      await apiRequest(`/units/${selectedUnit.id}/members`, {
        method: 'POST',
        body: { userId, action: isCurrentlyMember ? 'remove' : 'add' },
      });
      await onRefreshCore();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Üyelik güncellenemedi.' });
    }
  }

  async function handleToggleUnitActive(unitId: number) {
    setFeedback(null);
    try {
      await apiRequest(`/units/${unitId}/toggle-active`, { method: 'PATCH' });
      await onRefreshCore();
      setFeedback({ type: 'ok', text: 'Koordinatörlük durumu güncellendi.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Durum değiştirilemedi.' });
    }
  }

  async function handleCreateUnit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/units', {
        method: 'POST',
        body: {
          name: newUnitName,
          slug: newUnitSlug,
          description: newUnitDesc,
          officialEmail: newUnitEmail,
        },
      });
      setShowNewUnit(false);
      setNewUnitName('');
      setNewUnitSlug('');
      setNewUnitDesc('');
      setNewUnitEmail('');
      await onRefreshCore();
      setFeedback({ type: 'ok', text: 'Yeni koordinatörlük kurumsal kayıt defterine eklendi.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Birim oluşturulamadı.' });
    }
  }

  async function handleCreateDirectUser(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setCreatingUser(true);
    try {
      await apiRequest('/users', {
        method: 'POST',
        body: {
          fullName: newFullName.trim(),
          email: newEmail.trim(),
          password: newPassword,
          globalRole: newRole,
          title: newTitle.trim(),
          unitIds: newUnitIds,
        },
      });
      setNewFullName('');
      setNewEmail('');
      setNewPassword('');
      setNewTitle('');
      setNewRole('member');
      setNewUnitIds([]);
      await Promise.all([onRefreshCore(), loadExtras()]);
      setFeedback({
        type: 'ok',
        text: 'Yeni kullanıcı hesabı oluşturuldu ve denetim kayıtlarına (user_created) işlendi.',
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Kullanıcı oluşturulamadı.' });
    } finally {
      setCreatingUser(false);
    }
  }

  async function handleConfirmDeleteUser() {
    if (!deleteTarget) return;
    setDeletingUser(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ message?: string }>(`/users/${deleteTarget.id}`, {
        method: 'DELETE',
        body: { reason: deleteReason.trim() || 'Yetkili tarafından hesap kaldırıldı.' },
      });
      setDeleteTarget(null);
      setDeleteReason('');
      await Promise.all([onRefreshCore(), loadExtras()]);
      setFeedback({
        type: 'ok',
        text: res.message || 'Kullanıcı hesabı kaldırıldı ve denetim kaydına işlendi.',
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Kullanıcı silinemedi.' });
      setDeleteTarget(null);
    } finally {
      setDeletingUser(false);
    }
  }

  async function handleCreateInvitation(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setGeneratedLink(null);
    try {
      const res = await apiRequest<any>('/invitations', {
        method: 'POST',
        body: {
          email: invEmail,
          fullName: invName,
          globalRole: invRole,
          unitId: invUnitId ? Number(invUnitId) : null,
        },
      });
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      setGeneratedLink(`${origin}/?invite=${res.inviteToken}`);
      setInvEmail('');
      setInvName('');
      await loadExtras();
      setFeedback({ type: 'ok', text: 'Tek kullanımlık davet bağlantısı oluşturuldu ve denetim kaydına işlendi.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Davet oluşturulamadı.' });
    }
  }

  async function handleGlobalRoleChange(userId: number, globalRole: GlobalRole) {
    setFeedback(null);
    try {
      await apiRequest(`/users/${userId}/global-role`, {
        method: 'PATCH',
        body: { globalRole },
      });
      await onRefreshCore();
      setFeedback({ type: 'ok', text: 'Kurumsal üst rol güncellendi ve denetim kaydına işlendi.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Rol değiştirilemedi.' });
    }
  }

  function canDeleteUserRow(u: UserSummary): boolean {
    if (!canManageAccounts) return false;
    if (u.id === currentUser.id) return false;
    if (!isGAD && (u.globalRole === 'general_artistic_director' || u.globalRole === 'secretary_general')) {
      return false;
    }
    return true;
  }

  function getUserUnitBadges(userId: number) {
    const badges: { label: string; kind: 'coord' | 'resp' | 'member' }[] = [];
    for (const u of units) {
      const short = u.name.replace(' Koordinatörlüğü', '');
      if (u.coordinator?.userId === userId) {
        badges.push({ label: `${short} · Koord.`, kind: 'coord' });
      } else if (u.responsible?.userId === userId) {
        badges.push({ label: `${short} · Sorumlu`, kind: 'resp' });
      } else if (u.memberIds.includes(userId)) {
        badges.push({ label: short, kind: 'member' });
      }
    }
    return badges;
  }

  return (
    <div className="space-y-6 cmp-page-enter">
      <PageHeader
        eyebrow="YÖNETİŞİM · 4 SEVİYELİ KURUMSAL HİYERARŞİ"
        title="Birimler, Atamalar ve Yetki Matrisi"
        subtitle="Koordinatörlük kayıt defteri, tekil koordinatör kısıtı, devredilen birim sorumlusu yetkileri ve denetim kayıtlı kullanıcı yaşam döngüsü."
        actions={
          <div className="inline-flex p-1 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] shadow-2xs">
            {[
              { id: 'units', label: 'Koordinatörlükler', icon: Building2 },
              { id: 'users', label: `Kullanıcılar (${users.length})`, icon: Users },
              { id: 'history', label: 'Atama Geçmişi', icon: History },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSection(t.id as any)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer cmp-interactive ${
                    section === t.id
                      ? 'bg-[#004AC6] text-white shadow-xs'
                      : 'text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        }
      />

      {/* Quick KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 cmp-stagger">
        <SurfaceCard className="p-4 cmp-card-lift">
          <div className="flex items-center justify-between text-xs text-[#434655] dark:text-slate-400">
            <span>Aktif Koordinatörlük</span>
            <span className="material-symbols-outlined text-[18px] text-[#004AC6]">account_tree</span>
          </div>
          <p className="text-2xl font-bold text-[#1A1C1C] dark:text-white mt-1.5 tabular-nums">
            {activeUnits.length}
            <span className="text-xs font-normal text-[#434655] dark:text-slate-400 ml-1">/ {units.length}</span>
          </p>
        </SurfaceCard>
        <SurfaceCard className="p-4 cmp-card-lift">
          <div className="flex items-center justify-between text-xs text-[#434655] dark:text-slate-400">
            <span>Aktif Kurumsal Hesap</span>
            <span className="material-symbols-outlined text-[18px] text-[#2563EB]">groups</span>
          </div>
          <p className="text-2xl font-bold text-[#1A1C1C] dark:text-white mt-1.5 tabular-nums">{users.length}</p>
        </SurfaceCard>
        <SurfaceCard className="p-4 cmp-card-lift">
          <div className="flex items-center justify-between text-xs text-[#434655] dark:text-slate-400">
            <span>Atanmış Koordinatör</span>
            <span className="material-symbols-outlined text-[18px] text-emerald-600">verified</span>
          </div>
          <p className="text-2xl font-bold text-[#1A1C1C] dark:text-white mt-1.5 tabular-nums">
            {activeUnits.filter((u) => u.coordinator).length}
          </p>
        </SurfaceCard>
        <SurfaceCard className="p-4 cmp-card-lift">
          <div className="flex items-center justify-between text-xs text-[#434655] dark:text-slate-400">
            <span>Atanmış Birim Sorumlusu</span>
            <span className="material-symbols-outlined text-[18px] text-amber-600">shield_person</span>
          </div>
          <p className="text-2xl font-bold text-[#1A1C1C] dark:text-white mt-1.5 tabular-nums">
            {activeUnits.filter((u) => u.responsible).length}
          </p>
        </SurfaceCard>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3.5 text-xs rounded-2xl border flex items-center justify-between gap-3 cmp-enter ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs opacity-70 hover:opacity-100 cursor-pointer"
            aria-label="Bildirimi kapat"
          >
            ✕
          </button>
        </div>
      )}

      {/* TAB 1: UNITS & OFFICES */}
      {section === 'units' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Dynamic Unit Registry Sidebar */}
          <div className="lg:col-span-4 space-y-3">
            <div className="flex items-center justify-between px-1">
              <p className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[#434655] dark:text-slate-400">
                Birim Kayıt Defteri
              </p>
              {isGAD && (
                <button
                  type="button"
                  onClick={() => setShowNewUnit((v) => !v)}
                  className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Yeni Birim
                </button>
              )}
            </div>

            {showNewUnit && isGAD && (
              <SurfaceCard className="p-4 space-y-2.5 text-xs cmp-enter">
                <form onSubmit={handleCreateUnit} className="space-y-2.5">
                  <p className="font-bold text-sm text-[#1A1C1C] dark:text-white">
                    Yeni Koordinatörlük / Çalışma Grubu
                  </p>
                  <input
                    type="text"
                    required
                    value={newUnitName}
                    onChange={(e) => {
                      setNewUnitName(e.target.value);
                      setNewUnitSlug(
                        e.target.value
                          .toLowerCase()
                          .replace(/ğ/g, 'g')
                          .replace(/ü/g, 'u')
                          .replace(/ş/g, 's')
                          .replace(/ı/g, 'i')
                          .replace(/ö/g, 'o')
                          .replace(/ç/g, 'c')
                          .replace(/[^a-z0-9]+/g, '-')
                          .replace(/^-|-$/g, ''),
                      );
                    }}
                    placeholder="Birim adı"
                    className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white"
                  />
                  <input
                    type="text"
                    required
                    value={newUnitSlug}
                    onChange={(e) => setNewUnitSlug(e.target.value)}
                    placeholder="kisa-ad-slug"
                    className="w-full px-3 py-2 font-mono bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white"
                  />
                  <input
                    type="text"
                    value={newUnitDesc}
                    onChange={(e) => setNewUnitDesc(e.target.value)}
                    placeholder="Birim kapsam açıklaması"
                    className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white"
                  />
                  <input
                    type="email"
                    value={newUnitEmail}
                    onChange={(e) => setNewUnitEmail(e.target.value)}
                    placeholder="birim@cagdasmuzik.com (opsiyonel)"
                    className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white"
                  />
                  <div className="flex justify-end gap-2 pt-1">
                    <SecondaryButton className="h-8 px-3" onClick={() => setShowNewUnit(false)}>
                      Vazgeç
                    </SecondaryButton>
                    <PrimaryButton className="h-8 px-3" type="submit">
                      Oluştur
                    </PrimaryButton>
                  </div>
                </form>
              </SurfaceCard>
            )}

            <SurfaceCard className="overflow-hidden divide-y divide-[#E8E8E8] dark:divide-slate-800">
              {units.map((u) => {
                const active = selectedUnit?.id === u.id;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setSelectedUnitId(u.id)}
                    className={`w-full text-left p-4 transition-all cursor-pointer ${
                      active
                        ? 'bg-[#004AC6]/[0.07] dark:bg-blue-500/15 border-l-3 border-l-[#004AC6]'
                        : 'hover:bg-[#F9F9F9] dark:hover:bg-slate-900/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white leading-snug">
                        {u.name}
                      </p>
                      <StatusBadge tone={u.isActive ? 'emerald' : 'neutral'} label={u.isActive ? 'Aktif' : 'Pasif'} />
                    </div>
                    <p className="text-[11px] text-[#434655] dark:text-slate-400 mt-1.5 font-mono truncate">
                      {u.coordinator?.userName ? `Koord: ${u.coordinator.userName}` : 'Koordinatör atanmadı'} ·{' '}
                      {u.memberCount} üye
                    </p>
                  </button>
                );
              })}
            </SurfaceCard>
          </div>

          {/* Selected Unit Governance Panel */}
          {selectedUnit && (
            <div className="lg:col-span-8 space-y-5">
              <SurfaceCard className="p-6">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-[#E8E8E8] dark:border-slate-800">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#F3F3F3] dark:bg-slate-800 text-[#434655] dark:text-slate-300">
                        {selectedUnit.slug}
                      </span>
                      <span className="font-mono text-[11px] text-[#434655] dark:text-slate-400">
                        {selectedUnit.officialEmail || 'Resmî e-posta yapılandırılmadı'}
                      </span>
                    </div>
                    <h2 className="font-bold text-xl tracking-tight text-[#1A1C1C] dark:text-white mt-2">
                      {selectedUnit.name}
                    </h2>
                    <p className="text-xs text-[#434655] dark:text-slate-400 mt-1 leading-relaxed">
                      {selectedUnit.description}
                    </p>
                  </div>
                  {isGAD && (
                    <SecondaryButton className="h-8 px-3" onClick={() => void handleToggleUnitActive(selectedUnit.id)}>
                      {selectedUnit.isActive ? 'Pasife Al' : 'Birimi Etkinleştir'}
                    </SecondaryButton>
                  )}
                </div>

                {/* Office Holders (Coordinator & Unit Responsible) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-5">
                  <div className="p-4 rounded-2xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold uppercase tracking-wider text-[#1A1C1C] dark:text-white">
                          Birim Koordinatörü
                        </p>
                        <StatusBadge tone="blue" label="Tekil Makam" />
                      </div>
                      <p className="text-xs text-[#434655] dark:text-slate-400 mt-2 leading-relaxed">
                        Yalnızca Genel Sanat Yönetmeni atar. Bir kişi aynı anda yalnızca bir birimin aktif koordinatörü olabilir.
                      </p>
                    </div>
                    <select
                      aria-label="Birim Koordinatörü seçimi"
                      disabled={!isGAD || !selectedUnit.isActive}
                      value={selectedUnit.coordinator?.userId ?? ''}
                      onChange={(e) => void handleAssignCoordinator(e.target.value)}
                      className="mt-3.5 w-full px-3 py-2 text-xs bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white disabled:opacity-60"
                    >
                      <option value="">— Atanmamış —</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName} {u.email ? `(${u.email})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="p-4 rounded-2xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold uppercase tracking-wider text-[#1A1C1C] dark:text-white">
                          Birim Sorumlusu
                        </p>
                        <StatusBadge tone="amber" label="Çoklu Birim" />
                      </div>
                      <p className="text-xs text-[#434655] dark:text-slate-400 mt-2 leading-relaxed">
                        İlgili Birim Koordinatörü veya Genel Sanat Yönetmeni tarafından devredilen yetkilerle atanır.
                      </p>
                    </div>
                    <select
                      aria-label="Birim Sorumlusu seçimi"
                      disabled={!canManageResponsible || !selectedUnit.isActive}
                      value={selectedUnit.responsible?.userId ?? ''}
                      onChange={(e) => void handleAssignResponsible(e.target.value)}
                      className="mt-3.5 w-full px-3 py-2 text-xs bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white disabled:opacity-60"
                    >
                      <option value="">— Atanmamış —</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName} {u.email ? `(${u.email})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Delegated Permission Matrix */}
                <div className="mt-6 pt-5 border-t border-[#E8E8E8] dark:border-slate-800">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <Shield className="w-4 h-4 text-[#004AC6] dark:text-blue-400" />
                      <h3 className="text-sm font-bold text-[#1A1C1C] dark:text-white">
                        Birim Sorumlusu Devredilen Yetki Matrisi
                      </h3>
                    </div>
                    <span className="text-[11px] font-mono text-[#434655] dark:text-slate-400">
                      {selectedUnit.responsible
                        ? `${selectedUnit.responsible.delegatedPermissions?.length ?? 0} / ${ALL_DELEGATED_PERMISSIONS.length} yetki`
                        : 'Önce birim sorumlusu atayın'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    {ALL_DELEGATED_PERMISSIONS.map((perm) => {
                      const checked = Boolean(selectedUnit.responsible?.delegatedPermissions?.includes(perm.key));
                      return (
                        <label
                          key={perm.key}
                          className={`flex items-center gap-3 p-3 border rounded-xl transition-colors ${
                            checked
                              ? 'border-[#004AC6]/35 bg-[#004AC6]/[0.04] dark:bg-blue-500/10'
                              : 'border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9]/50 dark:bg-slate-900/40'
                          } ${
                            canManageResponsible && selectedUnit.responsible
                              ? 'cursor-pointer hover:border-[#004AC6]/50'
                              : 'opacity-65'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!canManageResponsible || !selectedUnit.responsible}
                            checked={checked}
                            onChange={() => void handleTogglePermission(perm.key)}
                            className="w-4 h-4 rounded accent-[#004AC6]"
                          />
                          <div>
                            <p className="font-semibold text-[#1A1C1C] dark:text-white">{perm.label}</p>
                            <p className="text-[10px] font-mono text-[#434655] dark:text-slate-400">{perm.group}</p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Multi-unit Membership Selector */}
                <div className="mt-6 pt-5 border-t border-[#E8E8E8] dark:border-slate-800">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-bold text-[#1A1C1C] dark:text-white">
                      Birim Üyeleri (Çoklu Birim Üyeliği Desteklenir)
                    </h3>
                    <span className="text-xs font-mono text-[#434655] dark:text-slate-400">
                      {selectedUnit.memberIds.length} aktif üye
                    </span>
                  </div>
                  <div className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 divide-y divide-[#E8E8E8] dark:divide-slate-800 overflow-hidden max-h-[360px] overflow-y-auto">
                    {users.map((u) => {
                      const isMember = selectedUnit.memberIds.includes(u.id);
                      return (
                        <div
                          key={u.id}
                          className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-[#F9F9F9] dark:hover:bg-slate-900/50 transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <UserAvatar fullName={u.fullName} size="sm" />
                            <div className="min-w-0">
                              <p className="font-semibold text-[#1A1C1C] dark:text-white truncate">{u.fullName}</p>
                              <p className="text-[11px] text-[#434655] dark:text-slate-400 truncate">
                                {u.email || '—'} · {GLOBAL_ROLE_LABELS[u.globalRole]}
                              </p>
                            </div>
                          </div>
                          {(canManageResponsible || currentUser.globalRole === 'secretary_general') && (
                            <button
                              type="button"
                              onClick={() => void handleToggleMember(u.id, isMember)}
                              className={`px-3 py-1.5 rounded-xl border text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${
                                isMember
                                  ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100'
                                  : 'border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F3F3F3] dark:hover:bg-slate-800'
                              }`}
                            >
                              {isMember ? 'Üyelikten Çıkar' : 'Birime Ekle'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </SurfaceCard>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: USERS, DIRECT CREATE / DELETE & INVITATIONS */}
      {section === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Panel: Create User or Send Invitation */}
          {canManageAccounts && (
            <SurfaceCard className="lg:col-span-5 p-6 space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E8E8E8] dark:border-slate-800">
                <div>
                  <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white">
                    Yeni Kullanıcı & Davet İşlemleri
                  </h2>
                  <p className="text-[11px] text-[#434655] dark:text-slate-400 mt-0.5">
                    Tüm hesap oluşturma ve silme işlemleri otomatik denetim kaydına yazılır.
                  </p>
                </div>
              </div>

              <div className="p-1 rounded-xl bg-[#F3F3F3] dark:bg-slate-900 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setUserSubMode('direct')}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    userSubMode === 'direct'
                      ? 'bg-white dark:bg-[#161B22] text-[#004AC6] dark:text-blue-400 shadow-2xs'
                      : 'text-[#434655] dark:text-slate-400'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" /> Doğrudan Hesap Aç
                </button>
                <button
                  type="button"
                  onClick={() => setUserSubMode('invite')}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    userSubMode === 'invite'
                      ? 'bg-white dark:bg-[#161B22] text-[#004AC6] dark:text-blue-400 shadow-2xs'
                      : 'text-[#434655] dark:text-slate-400'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" /> Davet Bağlantısı Üret
                </button>
              </div>

              {userSubMode === 'direct' ? (
                <form onSubmit={handleCreateDirectUser} className="space-y-3 text-xs">
                  <div>
                    <label className="block font-semibold text-[#434655] dark:text-slate-300 mb-1">Ad Soyad</label>
                    <input
                      type="text"
                      required
                      value={newFullName}
                      onChange={(e) => setNewFullName(e.target.value)}
                      placeholder="Örn: Deniz Aydın"
                      className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#434655] dark:text-slate-300 mb-1">
                      Kurumsal E-posta
                    </label>
                    <input
                      type="email"
                      required
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="ad.soyad@cagdasmuzik.com"
                      className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-[#434655] dark:text-slate-300 mb-1">
                        Başlangıç Parolası (min. 8)
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="En az 8 karakter"
                        className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#434655] dark:text-slate-300 mb-1">
                        Kurumsal Unvan
                      </label>
                      <input
                        type="text"
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                        placeholder="Örn: Proje Uzmanı"
                        className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-[#434655] dark:text-slate-300 mb-1">Kurumsal Rol</label>
                    <select
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value as GlobalRole)}
                      className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white"
                    >
                      <option value="member">Kurumsal Üye</option>
                      {isGAD && <option value="secretary_general">Genel Sekreter</option>}
                      {isGAD && <option value="general_artistic_director">Genel Sanat Yönetmeni</option>}
                      <option value="ensemble_only">Ensemble Consensus Üyesi (Müzisyen)</option>
                      <option value="advisory_board">Danışma Kurulu Üyesi</option>
                      <option value="external_collaborator">Dış Sanatçı / İşbirlikçi</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-[#434655] dark:text-slate-300 mb-1.5">
                      Başlangıç Koordinatörlükleri (Çoklu Seçim)
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {activeUnits.map((u) => {
                        const checked = newUnitIds.includes(u.id);
                        return (
                          <label
                            key={u.id}
                            className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border cursor-pointer transition-colors ${
                              checked
                                ? 'border-[#004AC6]/40 bg-[#004AC6]/[0.06] text-[#004AC6] dark:text-blue-300'
                                : 'border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-slate-900 text-[#434655] dark:text-slate-300'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setNewUnitIds((prev) =>
                                  prev.includes(u.id) ? prev.filter((id) => id !== u.id) : [...prev, u.id],
                                )
                              }
                              className="accent-[#004AC6]"
                            />
                            <span className="truncate">{u.name.replace(' Koordinatörlüğü', '')}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                  <PrimaryButton type="submit" disabled={creatingUser} className="w-full justify-center">
                    {creatingUser ? 'Oluşturuluyor...' : 'Kullanıcı Hesabını Oluştur'}
                  </PrimaryButton>
                </form>
              ) : (
                <div className="space-y-3">
                  <form onSubmit={handleCreateInvitation} className="space-y-3 text-xs">
                    <div>
                      <label className="block font-semibold text-[#434655] dark:text-slate-300 mb-1">Ad Soyad</label>
                      <input
                        type="text"
                        required
                        value={invName}
                        onChange={(e) => setInvName(e.target.value)}
                        placeholder="Davet edilen kişi"
                        className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#434655] dark:text-slate-300 mb-1">E-posta Adresi</label>
                      <input
                        type="email"
                        required
                        value={invEmail}
                        onChange={(e) => setInvEmail(e.target.value)}
                        placeholder="kisi@cagdasmuzik.com"
                        className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#434655] dark:text-slate-300 mb-1">Kurumsal Rol</label>
                      <select
                        value={invRole}
                        onChange={(e) => setInvRole(e.target.value as GlobalRole)}
                        className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white"
                      >
                        <option value="member">Kurumsal Üye</option>
                        {isGAD && <option value="secretary_general">Genel Sekreter</option>}
                        <option value="ensemble_only">Ensemble Consensus Üyesi</option>
                        <option value="advisory_board">Danışma Kurulu Üyesi</option>
                        <option value="external_collaborator">Dış Sanatçı / İşbirlikçi</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-[#434655] dark:text-slate-300 mb-1">
                        Başlangıç Birimi (Opsiyonel)
                      </label>
                      <select
                        value={invUnitId}
                        onChange={(e) => setInvUnitId(e.target.value)}
                        className="w-full px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white"
                      >
                        <option value="">Birim seçilmedi</option>
                        {activeUnits.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <PrimaryButton type="submit" className="w-full justify-center">
                      7 Günlük Davet Bağlantısı Üret
                    </PrimaryButton>
                  </form>

                  {generatedLink && (
                    <div className="p-3.5 bg-blue-50/70 dark:bg-blue-950/40 border border-[#004AC6]/30 rounded-xl space-y-2 cmp-enter">
                      <p className="text-[11px] font-mono font-semibold uppercase text-[#004AC6] dark:text-blue-300">
                        Paylaşılabilir Tek Kullanımlık Davet Bağlantısı
                      </p>
                      <p className="text-xs font-mono break-all select-all text-[#1A1C1C] dark:text-slate-100">
                        {generatedLink}
                      </p>
                      <SecondaryButton
                        className="h-8 px-3"
                        onClick={() => {
                          navigator.clipboard?.writeText(generatedLink);
                          setCopied(true);
                          setTimeout(() => setCopied(false), 1800);
                        }}
                      >
                        {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copied ? 'Kopyalandı' : 'Bağlantıyı Kopyala'}</span>
                      </SecondaryButton>
                    </div>
                  )}
                </div>
              )}
            </SurfaceCard>
          )}

          {/* Right Panel: Active Users Directory & Role/Delete Controls */}
          <div className={`${canManageAccounts ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-5`}>
            <SurfaceCard className="p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white">
                    Kayıtlı Kurumsal Kullanıcılar ({filteredUsers.length})
                  </h2>
                  <p className="text-xs text-[#434655] dark:text-slate-400">
                    Genel Sanat Yönetmeni, Genel Sekreter ve İK yetkilileri hesap oluşturabilir ve kaldırabilir.
                  </p>
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Ad, e-posta veya rol ara..."
                    className="pl-8 pr-3 py-2 text-xs w-full sm:w-56 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-white"
                  />
                </div>
              </div>

              <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800">
                {filteredUsers.map((u) => {
                  const unitBadges = getUserUnitBadges(u.id);
                  const canDeleteThis = canDeleteUserRow(u);
                  return (
                    <div
                      key={u.id}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <UserAvatar fullName={u.fullName} size="md" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-sm text-[#1A1C1C] dark:text-white truncate">
                              {u.fullName}
                            </p>
                            {u.id === currentUser.id && (
                              <StatusBadge tone="blue" label="Siz" />
                            )}
                          </div>
                          <p className="text-xs font-mono text-[#434655] dark:text-slate-400 truncate">
                            {u.email || 'E-posta gizli'} {u.title ? `· ${u.title}` : ''}
                          </p>
                          {unitBadges.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mt-1.5">
                              {unitBadges.map((b, i) => (
                                <span
                                  key={`${u.id}-${i}`}
                                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                                    b.kind === 'coord'
                                      ? 'bg-blue-50 text-[#004AC6] dark:bg-blue-950/60 dark:text-blue-300'
                                      : b.kind === 'resp'
                                        ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                        : 'bg-[#F3F3F3] text-[#434655] dark:bg-slate-800 dark:text-slate-300'
                                  }`}
                                >
                                  {b.label}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        {isGAD && u.id !== currentUser.id ? (
                          <select
                            aria-label={`${u.fullName} kurumsal rolü`}
                            value={u.globalRole}
                            onChange={(e) => void handleGlobalRoleChange(u.id, e.target.value as GlobalRole)}
                            className="px-2.5 py-1.5 text-xs bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white"
                          >
                            {Object.entries(GLOBAL_ROLE_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <RoleBadge globalRole={u.globalRole} />
                        )}

                        {canDeleteThis && (
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteTarget(u);
                              setDeleteReason('');
                            }}
                            title={`${u.fullName} hesabını kaldır`}
                            aria-label={`${u.fullName} hesabını kaldır`}
                            className="p-2 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </SurfaceCard>

            {canManageAccounts && invitations.length > 0 && (
              <SurfaceCard className="p-6">
                <h3 className="font-bold text-base text-[#1A1C1C] dark:text-white mb-3">
                  Gönderilen Davetler ({invitations.length})
                </h3>
                <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800 text-xs">
                  {invitations.map((inv) => (
                    <div key={inv.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#1A1C1C] dark:text-white truncate">
                          {inv.fullName || inv.email}
                        </p>
                        <p className="text-[#434655] dark:text-slate-400 truncate">
                          {inv.email} · {GLOBAL_ROLE_LABELS[inv.globalRole as GlobalRole] ?? inv.globalRole}
                          {inv.unitName ? ` · ${inv.unitName}` : ''}
                        </p>
                      </div>
                      <StatusBadge
                        tone={inv.acceptedAt ? 'emerald' : 'amber'}
                        label={inv.acceptedAt ? 'Kabul Edildi' : `Son: ${formatIstanbulDate(inv.expiresAt)}`}
                      />
                    </div>
                  ))}
                </div>
              </SurfaceCard>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: ASSIGNMENT HISTORY */}
      {section === 'history' && (
        <SurfaceCard className="overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E8E8E8] dark:border-slate-800 flex items-center justify-between">
            <div>
              <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white">Makam ve Yetki Atama Geçmişi</h2>
              <p className="text-xs text-[#434655] dark:text-slate-400">
                Birim koordinatörü ve birim sorumlusu atama, devir ve yetki güncellemelerinin kronolojik defteri.
              </p>
            </div>
            <span className="font-mono text-xs text-[#434655] dark:text-slate-400">{history.length} kayıt</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-slate-900/60 font-mono text-[11px] uppercase tracking-wider text-[#434655] dark:text-slate-400">
                  <th className="py-3 px-4">Tarih</th>
                  <th className="py-3 px-4">Birim</th>
                  <th className="py-3 px-4">Makam</th>
                  <th className="py-3 px-4">Kişi</th>
                  <th className="py-3 px-4">İşlem Notu</th>
                  <th className="py-3 px-4">Yetkili</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E8] dark:divide-slate-800">
                {history.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-[#434655] dark:text-slate-400">
                      Henüz görev atama veya devir kaydı oluşmadı.
                    </td>
                  </tr>
                ) : (
                  history.map((h) => (
                    <tr key={h.id} className="hover:bg-[#F9F9F9] dark:hover:bg-slate-900/40 transition-colors">
                      <td className="py-3 px-4 font-mono tabular-nums text-[#434655] dark:text-slate-400 whitespace-nowrap">
                        {formatIstanbulDate(h.createdAt, true)}
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#1A1C1C] dark:text-white">{h.unitName}</td>
                      <td className="py-3 px-4">
                        <StatusBadge
                          tone={h.officeType === 'coordinator' ? 'blue' : 'amber'}
                          label={h.officeType === 'coordinator' ? 'Birim Koordinatörü' : 'Birim Sorumlusu'}
                        />
                      </td>
                      <td className="py-3 px-4 font-medium text-[#1A1C1C] dark:text-slate-200">{h.userName}</td>
                      <td className="py-3 px-4 text-[#434655] dark:text-slate-400">{h.notes}</td>
                      <td className="py-3 px-4 text-[#1A1C1C] dark:text-slate-300">{h.performedByName}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </SurfaceCard>
      )}

      {/* User Delete Confirmation Dialog */}
      <ConfirmationDialog
        open={Boolean(deleteTarget)}
        title="Kullanıcı Hesabını Kaldır"
        description={
          deleteTarget
            ? `${deleteTarget.fullName} (${deleteTarget.email}) hesabını kaldırmak üzeresiniz. Tüm aktif oturumları anında kapatılacak, birim makamları boşaltılacak ve işlem Denetim Kayıtlarına (user_deleted) yazılacaktır.`
            : ''
        }
        confirmLabel={deletingUser ? 'Kaldırılıyor...' : 'Hesabı Kaldır & Denetime İşle'}
        cancelLabel="Vazgeç"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDeleteUser()}
      >
        <div className="mt-3 space-y-2">
          <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 rounded-xl p-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Bu işlem geri alınamaz; denetim kaydında işlem gerekçesi saklanır.</span>
          </div>
          <input
            type="text"
            value={deleteReason}
            onChange={(e) => setDeleteReason(e.target.value)}
            placeholder="Kaldırma gerekçesi (opsiyonel — denetim kaydına yazılır)"
            className="w-full px-3 py-2 text-xs rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-white"
          />
        </div>
      </ConfirmationDialog>
    </div>
  );
}
