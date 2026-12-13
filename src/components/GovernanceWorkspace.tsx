import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Mail,
  Phone,
  Settings,
  Plus,
  UserPlus,
  Link2,
  History,
  Search,
  X,
  Edit3,
  KeyRound,
  Snowflake,
  PlayCircle,
  Trash2,
  LogOut,
  Copy,
  Check,
  Shield,
  Users,
  MessageCircle,
  RefreshCw,
} from 'lucide-react';
import {
  ALL_DELEGATED_PERMISSIONS,
  GLOBAL_ROLE_LABELS,
  type AccountStatus,
  type DelegatedPermissionKey,
  type ExecutiveBoardChairpersonSource,
  type ExecutiveBoardRosterMember,
  type GlobalRole,
  type UnitRecord,
  type UserSummary,
} from '../domain/types.ts';
import { formatWhatsAppUrl, sanitizeLinkedinUrl } from '../domain/tasks.ts';
import { apiRequest, formatIstanbulDate } from '../lib/api.ts';
import { ConfirmationDialog, RoleBadge, UserAvatar } from './ui/CmpUi.tsx';
import { VisualOrgMap } from './VisualOrgMap.tsx';

interface GovernanceWorkspaceProps {
  currentUser: UserSummary;
  canManageUsers?: boolean;
  units: UnitRecord[];
  users: UserSummary[];
  initialUnitId?: number | null;
  onRefreshCore: () => Promise<void>;
  onOpenMailCompose?: (to: string, subject?: string) => void;
}

type DirectoryFilter =
  | { kind: 'all' }
  | { kind: 'executive_board' }
  | { kind: 'advisory_board' }
  | { kind: 'unit'; unitId: number };

function LinkedInIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M19 3A2 2 0 0 1 21 5V19A2 2 0 0 1 19 21H5A2 2 0 0 1 3 19V5A2 2 0 0 1 5 3H19M8.34 17V10.67H6.24V17H8.34M7.29 9.8A1.22 1.22 0 1 0 7.29 7.36A1.22 1.22 0 0 0 7.29 9.8M17.76 17V13.45C17.76 11.55 16.75 10.67 15.39 10.67C14.3 10.67 13.81 11.27 13.54 11.69V10.67H11.44C11.47 11.26 11.44 17 11.44 17H13.54V13.46C13.54 13.27 13.55 13.08 13.61 12.95C13.76 12.57 14.11 12.18 14.69 12.18C15.45 12.18 15.76 12.76 15.76 13.61V17H17.76Z" />
    </svg>
  );
}

function generateStrongPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$';
  let out = 'Cmp26!';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function GovernanceWorkspace({
  currentUser,
  canManageUsers: canManageUsersProp,
  units,
  users,
  initialUnitId,
  onRefreshCore,
  onOpenMailCompose,
}: GovernanceWorkspaceProps) {
  const isGAD = currentUser.globalRole === 'general_artistic_director';
  const isSG = currentUser.globalRole === 'secretary_general';
  const isExec = isGAD || isSG;
  const canManageUsers = Boolean(canManageUsersProp || isExec);

  const [managedUsers, setManagedUsers] = useState<UserSummary[]>(users);
  const [statusFilter, setStatusFilter] = useState<'active' | 'frozen' | 'archived' | 'all'>('active');
  const [directoryFilter, setDirectoryFilter] = useState<DirectoryFilter>(
    initialUnitId ? { kind: 'unit', unitId: initialUnitId } : { kind: 'all' },
  );
  const [searchQuery, setSearchQuery] = useState('');

  // Slide-over & modal state
  const [unitDrawerId, setUnitDrawerId] = useState<number | null>(null);
  const [boardDrawerOpen, setBoardDrawerOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserSummary | null>(null);
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [createUnitOpen, setCreateUnitOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [showOrgMap, setShowOrgMap] = useState(false);

  // Feedback
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState<string | null>(null);

  // Confirmation dialogs
  const [deleteUserTarget, setDeleteUserTarget] = useState<UserSummary | null>(null);
  const [deleteUnitTarget, setDeleteUnitTarget] = useState<UnitRecord | null>(null);

  // Unit drawer fields
  const [coordCandidate, setCoordCandidate] = useState('');
  const [respCandidate, setRespCandidate] = useState('');
  const [permDraft, setPermDraft] = useState<DelegatedPermissionKey[]>([]);
  const [addMemberCandidate, setAddMemberCandidate] = useState('');
  const [unitEmailDraft, setUnitEmailDraft] = useState('');

  // Create user fields
  const [newFullName, setNewFullName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newGlobalRole, setNewGlobalRole] = useState<GlobalRole>('member');
  const [newTitle, setNewTitle] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newLinkedin, setNewLinkedin] = useState('');
  const [newUnitIds, setNewUnitIds] = useState<number[]>([]);
  const [savingUser, setSavingUser] = useState(false);

  // Edit user & security fields
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editLinkedin, setEditLinkedin] = useState('');
  const [editRole, setEditRole] = useState<GlobalRole>('member');
  const [editUnitIds, setEditUnitIds] = useState<number[]>([]);
  const [directResetPassword, setDirectResetPassword] = useState('');
  const [generatedResetLink, setGeneratedResetLink] = useState<string | null>(null);

  // Invite link modal
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<GlobalRole>('member');
  const [inviteUnitId, setInviteUnitId] = useState('');
  const [generatedInvite, setGeneratedInvite] = useState<string | null>(null);

  // Create unit modal
  const [newUnitName, setNewUnitName] = useState('');
  const [newUnitEmail, setNewUnitEmail] = useState('');
  const [newUnitDesc, setNewUnitDesc] = useState('');

  // History data & Stage 1A Executive Board roster state
  const [history, setHistory] = useState<any[]>([]);
  const [boardRoster, setBoardRoster] = useState<{
    chair: { id: number; fullName: string; title: string; globalRole: GlobalRole; source: ExecutiveBoardChairpersonSource; assignedAt: string | null } | null;
    chairSource: ExecutiveBoardChairpersonSource;
    members: ExecutiveBoardRosterMember[];
    appointedMembers: Array<{ userId: number; fullName: string; title: string; seatTitle: string; appointedAt: string; notes: string }>;
    canManageBoard: boolean;
    history: Array<{ id: number; userId: number; userName: string; action: string; performedByName: string; notes: string; createdAt: string }>;
  } | null>(null);
  const [boardMemberCandidate, setBoardMemberCandidate] = useState('');
  const [boardSeatTitle, setBoardSeatTitle] = useState('Yürütme Kurulu Üyesi');
  const [boardChairCandidate, setBoardChairCandidate] = useState('');
  const [savingBoard, setSavingBoard] = useState(false);

  const loadExecutiveBoard = useCallback(async () => {
    try {
      const res = await apiRequest<{
        chair: { id: number; fullName: string; title: string; globalRole: GlobalRole; source: ExecutiveBoardChairpersonSource; assignedAt: string | null } | null;
        chairSource: ExecutiveBoardChairpersonSource;
        members: ExecutiveBoardRosterMember[];
        appointedMembers: Array<{ userId: number; fullName: string; title: string; seatTitle: string; appointedAt: string; notes: string }>;
        canManageBoard: boolean;
        history: Array<{ id: number; userId: number; userName: string; action: string; performedByName: string; notes: string; createdAt: string }>;
      }>('/executive-board');
      setBoardRoster(res);
      setBoardChairCandidate(res.chair ? String(res.chair.id) : '');
    } catch {
      // keep fallback derived roster
    }
  }, []);

  const loadManagedUsers = useCallback(async () => {
    try {
      const qs = canManageUsers ? `?status=${statusFilter}` : '';
      const res = await apiRequest<{ users: UserSummary[] }>(`/users${qs}`);
      setManagedUsers(res.users);
    } catch {
      setManagedUsers(users);
    }
  }, [canManageUsers, statusFilter, users]);

  useEffect(() => {
    void loadManagedUsers();
  }, [loadManagedUsers]);

  useEffect(() => {
    void loadExecutiveBoard();
  }, [loadExecutiveBoard]);

  const loadHistory = useCallback(async () => {
    try {
      const res = await apiRequest<{ history: any[] }>('/units/history');
      setHistory(res.history);
    } catch {
      setHistory([]);
    }
  }, []);

  useEffect(() => {
    if (historyOpen) void loadHistory();
  }, [historyOpen, loadHistory]);

  const activeUnitForDrawer = useMemo(
    () => units.find((u) => u.id === unitDrawerId) || null,
    [units, unitDrawerId],
  );

  useEffect(() => {
    if (activeUnitForDrawer) {
      setCoordCandidate(activeUnitForDrawer.coordinator ? String(activeUnitForDrawer.coordinator.userId) : '');
      setRespCandidate(activeUnitForDrawer.responsible ? String(activeUnitForDrawer.responsible.userId) : '');
      setPermDraft(activeUnitForDrawer.responsible?.delegatedPermissions ?? []);
      setUnitEmailDraft(activeUnitForDrawer.officialEmail || '');
      setAddMemberCandidate('');
    }
  }, [activeUnitForDrawer]);

  const openEditUser = (u: UserSummary) => {
    setEditingUser(u);
    setEditName(u.fullName);
    setEditEmail(u.email || '');
    setEditTitle(u.title || '');
    setEditPhone(u.phone || '');
    setEditLinkedin(u.linkedinUrl || '');
    setEditRole(u.globalRole);
    setEditUnitIds(u.unitIds || []);
    setDirectResetPassword('');
    setGeneratedResetLink(null);
    setError(null);
  };

  const copyToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedText(text);
      setTimeout(() => setCopiedText(null), 2000);
    } catch {
      // ignore
    }
  };

  const activeUnits = useMemo(() => units.filter((u) => u.isActive), [units]);
  const passiveUnits = useMemo(() => units.filter((u) => !u.isActive), [units]);

  // Governance body member sets (natural + independent appointed Executive Board members)
  const coordinatorUserIds = useMemo(
    () => new Set(activeUnits.map((u) => u.coordinator?.userId).filter((id): id is number => Boolean(id))),
    [activeUnits],
  );

  const executiveBoardUserIds = useMemo(() => {
    if (boardRoster?.members?.length) {
      return new Set(boardRoster.members.map((m) => m.userId));
    }
    return new Set(
      managedUsers
        .filter(
          (u) =>
            u.isActive &&
            (u.isExecutiveBoardMember ||
              u.globalRole === 'general_artistic_director' ||
              u.globalRole === 'secretary_general' ||
              coordinatorUserIds.has(u.id)),
        )
        .map((u) => u.id),
    );
  }, [boardRoster, managedUsers, coordinatorUserIds]);

  const executiveBoardMembers = useMemo(
    () => managedUsers.filter((u) => u.isActive && executiveBoardUserIds.has(u.id)),
    [managedUsers, executiveBoardUserIds],
  );

  const advisoryBoardMembers = useMemo(
    () => managedUsers.filter((u) => u.isActive && u.globalRole === 'advisory_board'),
    [managedUsers],
  );

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return managedUsers.filter((u) => {
      if (directoryFilter.kind === 'executive_board') {
        if (!executiveBoardUserIds.has(u.id)) return false;
      } else if (directoryFilter.kind === 'advisory_board') {
        if (u.globalRole !== 'advisory_board') return false;
      } else if (directoryFilter.kind === 'unit') {
        const unit = units.find((item) => item.id === directoryFilter.unitId);
        const inUnit =
          unit?.memberIds.includes(u.id) ||
          unit?.coordinator?.userId === u.id ||
          unit?.responsible?.userId === u.id ||
          u.unitIds?.includes(directoryFilter.unitId);
        if (!inUnit) return false;
      }
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.title || '').toLowerCase().includes(q) ||
        (GLOBAL_ROLE_LABELS[u.globalRole] || '').toLowerCase().includes(q)
      );
    });
  }, [managedUsers, directoryFilter, searchQuery, executiveBoardUserIds, units]);

  const canModifyTarget = (target: UserSummary) => {
    if (!canManageUsers) return false;
    if (
      (target.globalRole === 'general_artistic_director' || target.globalRole === 'secretary_general') &&
      !isGAD
    ) {
      return false;
    }
    return true;
  };

  const handleMailAction = (email: string, subject?: string) => {
    if (!email) return;
    if (onOpenMailCompose) {
      onOpenMailCompose(email, subject);
    } else {
      window.location.href = `mailto:${encodeURIComponent(email)}`;
    }
  };

  // Actions
  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSavingUser(true);
    try {
      await apiRequest('/users', {
        method: 'POST',
        body: {
          fullName: newFullName,
          email: newEmail,
          password: newPassword,
          globalRole: newGlobalRole,
          title: newTitle,
          phone: newPhone,
          linkedinUrl: newLinkedin,
          unitIds: newUnitIds,
        },
      });
      setNotice(`${newFullName.trim()} hesabı oluşturuldu.`);
      setCreateUserOpen(false);
      setNewFullName('');
      setNewEmail('');
      setNewPassword('');
      setNewTitle('');
      setNewPhone('');
      setNewLinkedin('');
      setNewUnitIds([]);
      await Promise.all([onRefreshCore(), loadManagedUsers()]);
    } catch (err: any) {
      setError(err?.message || 'Kullanıcı oluşturulamadı.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setError(null);
    setNotice(null);
    setSavingUser(true);
    try {
      const res = await apiRequest<{ message: string }>(`/users/${editingUser.id}`, {
        method: 'PATCH',
        body: {
          fullName: editName,
          email: editEmail,
          title: editTitle,
          phone: editPhone,
          linkedinUrl: editLinkedin,
          globalRole: editRole,
          unitIds: editUnitIds,
        },
      });
      setNotice(res.message);
      setEditingUser(null);
      await Promise.all([onRefreshCore(), loadManagedUsers()]);
    } catch (err: any) {
      setError(err?.message || 'Kullanıcı güncellenemedi.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleSendResetLink = async (userId: number) => {
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        message: string;
        emailSent?: boolean;
        resetPath?: string;
        previewResetToken?: string;
      }>(`/users/${userId}/force-password-reset`, {
        method: 'POST',
        body: { sendEmail: true, revokeSessions: true },
      });
      setNotice(res.message);
      if (res.resetPath && typeof window !== 'undefined') {
        setGeneratedResetLink(`${window.location.origin}${res.resetPath}`);
      }
      await loadManagedUsers();
    } catch (err: any) {
      setError(err?.message || 'Sıfırlama bağlantısı üretilemedi.');
    }
  };

  const handleDirectPasswordReset = async (userId: number) => {
    if (directResetPassword.length < 8) {
      setError('Yeni parola en az 8 karakter olmalıdır.');
      return;
    }
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ message: string }>(`/users/${userId}/force-password-reset`, {
        method: 'POST',
        body: { newPassword: directResetPassword, revokeSessions: true },
      });
      setNotice(res.message);
      setDirectResetPassword('');
      await loadManagedUsers();
    } catch (err: any) {
      setError(err?.message || 'Parola güncellenemedi.');
    }
  };

  const handleStatusChange = async (user: UserSummary, action: 'freeze' | 'reactivate' | 'archive' | 'restore') => {
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ message: string }>(`/users/${user.id}/status`, {
        method: 'PATCH',
        body: { action },
      });
      setNotice(res.message);
      setEditingUser(null);
      await Promise.all([onRefreshCore(), loadManagedUsers()]);
    } catch (err: any) {
      setError(err?.message || 'Durum değiştirilemedi.');
    }
  };

  const handleRevokeSessions = async (userId: number) => {
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ message: string }>(`/users/${userId}/revoke-sessions`, { method: 'POST' });
      setNotice(res.message);
    } catch (err: any) {
      setError(err?.message || 'Oturumlar sonlandırılamadı.');
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteUserTarget) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ message: string }>(`/users/${deleteUserTarget.id}`, { method: 'DELETE' });
      setNotice(res.message);
      setDeleteUserTarget(null);
      setEditingUser(null);
      await Promise.all([onRefreshCore(), loadManagedUsers()]);
    } catch (err: any) {
      setError(err?.message || 'Kullanıcı silinemedi.');
      setDeleteUserTarget(null);
    }
  };

  const handleGenerateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiRequest<{ invitePath: string }>('/invitations', {
        method: 'POST',
        body: { email: inviteEmail, globalRole: inviteRole, unitId: inviteUnitId ? Number(inviteUnitId) : null },
      });
      const fullUrl = typeof window !== 'undefined' ? `${window.location.origin}${res.invitePath}` : res.invitePath;
      setGeneratedInvite(fullUrl);
      setNotice('Tek kullanımlık davet bağlantısı üretildi.');
    } catch (err: any) {
      setError(err?.message || 'Davet üretilemedi.');
    }
  };

  const handleCreateUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/units', {
        method: 'POST',
        body: { name: newUnitName, officialEmail: newUnitEmail, description: newUnitDesc, isActive: true },
      });
      setNotice(`${newUnitName} oluşturuldu.`);
      setCreateUnitOpen(false);
      setNewUnitName('');
      setNewUnitEmail('');
      setNewUnitDesc('');
      await onRefreshCore();
    } catch (err: any) {
      setError(err?.message || 'Birim oluşturulamadı.');
    }
  };

  const handleConfirmDeleteUnit = async () => {
    if (!deleteUnitTarget) return;
    setError(null);
    try {
      const res = await apiRequest<{ message: string }>(`/units/${deleteUnitTarget.id}`, { method: 'DELETE' });
      setNotice(res.message);
      if (unitDrawerId === deleteUnitTarget.id) setUnitDrawerId(null);
      if (directoryFilter.kind === 'unit' && directoryFilter.unitId === deleteUnitTarget.id) {
        setDirectoryFilter({ kind: 'all' });
      }
      setDeleteUnitTarget(null);
      await onRefreshCore();
    } catch (err: any) {
      setError(err?.message || 'Birim silinemedi.');
      setDeleteUnitTarget(null);
    }
  };

  // Unit Drawer mutations
  const handleSaveUnitCoordinator = async () => {
    if (!activeUnitForDrawer) return;
    setError(null);
    try {
      await apiRequest(`/units/${activeUnitForDrawer.id}/coordinator`, {
        method: 'PUT',
        body: { userId: coordCandidate ? Number(coordCandidate) : null },
      });
      setNotice('Koordinatör güncellendi.');
      await Promise.all([onRefreshCore(), loadManagedUsers(), loadExecutiveBoard()]);
    } catch (err: any) {
      setError(err?.message || 'Koordinatör atanamadı.');
    }
  };

  // Stage 1A: Executive Board independent member & assignable chairperson mutations
  const handleAddBoardMember = async () => {
    if (!boardMemberCandidate) return;
    setError(null);
    setSavingBoard(true);
    try {
      const res = await apiRequest<{ message: string }>('/executive-board/members', {
        method: 'POST',
        body: {
          userId: Number(boardMemberCandidate),
          seatTitle: boardSeatTitle.trim() || 'Yürütme Kurulu Üyesi',
        },
      });
      setNotice(res.message);
      setBoardMemberCandidate('');
      setBoardSeatTitle('Yürütme Kurulu Üyesi');
      await Promise.all([loadExecutiveBoard(), loadManagedUsers(), onRefreshCore()]);
    } catch (err: any) {
      setError(err?.message || 'Yürütme Kurulu üyesi eklenemedi.');
    } finally {
      setSavingBoard(false);
    }
  };

  const handleRemoveBoardMember = async (userId: number) => {
    setError(null);
    setSavingBoard(true);
    try {
      const res = await apiRequest<{ message: string }>(`/executive-board/members/${userId}`, {
        method: 'DELETE',
      });
      setNotice(res.message);
      await Promise.all([loadExecutiveBoard(), loadManagedUsers(), onRefreshCore()]);
    } catch (err: any) {
      setError(err?.message || 'Yürütme Kurulu üyesi çıkarılamadı.');
    } finally {
      setSavingBoard(false);
    }
  };

  const handleSaveBoardChair = async (resetToDefault = false) => {
    setError(null);
    setSavingBoard(true);
    try {
      const res = await apiRequest<{ message: string }>('/executive-board/chair', {
        method: 'PUT',
        body: { userId: resetToDefault ? null : boardChairCandidate ? Number(boardChairCandidate) : null },
      });
      setNotice(res.message);
      await Promise.all([loadExecutiveBoard(), loadManagedUsers(), onRefreshCore()]);
    } catch (err: any) {
      setError(err?.message || 'Yürütme Kurulu başkanı güncellenemedi.');
    } finally {
      setSavingBoard(false);
    }
  };

  const handleSaveUnitResponsible = async () => {
    if (!activeUnitForDrawer) return;
    setError(null);
    try {
      await apiRequest(`/units/${activeUnitForDrawer.id}/responsible`, {
        method: 'PUT',
        body: { userId: respCandidate ? Number(respCandidate) : null, delegatedPermissions: permDraft },
      });
      setNotice('Birim sorumlusu güncellendi.');
      await Promise.all([onRefreshCore(), loadManagedUsers()]);
    } catch (err: any) {
      setError(err?.message || 'Birim sorumlusu atanamadı.');
    }
  };

  const handleSaveDelegatedPerms = async () => {
    if (!activeUnitForDrawer) return;
    setError(null);
    try {
      await apiRequest(`/units/${activeUnitForDrawer.id}/responsible/permissions`, {
        method: 'PUT',
        body: { delegatedPermissions: permDraft },
      });
      setNotice('Devredilen yetkiler kaydedildi.');
      await onRefreshCore();
    } catch (err: any) {
      setError(err?.message || 'Yetkiler kaydedilemedi.');
    }
  };

  const handleAddUnitMember = async () => {
    if (!activeUnitForDrawer || !addMemberCandidate) return;
    setError(null);
    try {
      await apiRequest(`/units/${activeUnitForDrawer.id}/members`, {
        method: 'POST',
        body: { userId: Number(addMemberCandidate) },
      });
      setAddMemberCandidate('');
      setNotice('Üye birime eklendi.');
      await Promise.all([onRefreshCore(), loadManagedUsers()]);
    } catch (err: any) {
      setError(err?.message || 'Üye eklenemedi.');
    }
  };

  const handleRemoveUnitMember = async (memberId: number) => {
    if (!activeUnitForDrawer) return;
    setError(null);
    try {
      await apiRequest(`/units/${activeUnitForDrawer.id}/members/${memberId}`, { method: 'DELETE' });
      setNotice('Üye birimden çıkarıldı.');
      await Promise.all([onRefreshCore(), loadManagedUsers()]);
    } catch (err: any) {
      setError(err?.message || 'Üye çıkarılamadı.');
    }
  };

  const handleUpdateUnitEmail = async () => {
    if (!activeUnitForDrawer) return;
    setError(null);
    try {
      await apiRequest(`/units/${activeUnitForDrawer.id}`, {
        method: 'PATCH',
        body: { officialEmail: unitEmailDraft.trim() },
      });
      setNotice('Birim e-posta adresi güncellendi.');
      await onRefreshCore();
    } catch (err: any) {
      setError(err?.message || 'Birim güncellenemedi.');
    }
  };

  const handleToggleUnitActive = async (unit: UnitRecord) => {
    setError(null);
    try {
      await apiRequest(`/units/${unit.id}/toggle-active`, { method: 'PATCH' });
      setNotice(`${unit.name} durumu değiştirildi.`);
      await onRefreshCore();
    } catch (err: any) {
      setError(err?.message || 'Durum değiştirilemedi.');
    }
  };

  const canManageActiveUnit =
    activeUnitForDrawer &&
    (isGAD ||
      isSG ||
      activeUnitForDrawer.coordinator?.userId === currentUser.id);

  const filterBadgeLabel =
    directoryFilter.kind === 'executive_board'
      ? 'Yürütme Kurulu'
      : directoryFilter.kind === 'advisory_board'
        ? 'Bağımsız Danışma Kurulu'
        : directoryFilter.kind === 'unit'
          ? units.find((u) => u.id === directoryFilter.unitId)?.name.replace(' Koordinatörlüğü', '') || 'Birim'
          : null;

  return (
    <div className="space-y-4 cmp-enter">
      {/* Compact Header & Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">Ekip</h1>
          <button
            type="button"
            onClick={() => setShowOrgMap((v) => !v)}
            className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              showOrgMap
                ? 'bg-[#004AC6] text-white'
                : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {showOrgMap ? 'Organizasyon Haritasını Gizle' : 'Görsel Organizasyon Haritası'}
          </button>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {managedUsers.filter((u) => u.isActive).length} aktif üye · {activeUnits.length} birim
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageUsers && (
            <>
              <button
                type="button"
                onClick={() => {
                  setCreateUserOpen(true);
                  setError(null);
                }}
                className="h-8 px-3 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer cmp-interactive"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Yeni Kişi
              </button>
              <button
                type="button"
                onClick={() => {
                  setInviteModalOpen(true);
                  setGeneratedInvite(null);
                  setError(null);
                }}
                className="h-8 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer cmp-interactive"
              >
                <Link2 className="w-3.5 h-3.5" />
                Davet Bağlantısı
              </button>
            </>
          )}
          {isGAD && (
            <button
              type="button"
              onClick={() => {
                setCreateUnitOpen(true);
                setError(null);
              }}
              className="h-8 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer cmp-interactive"
            >
              <Plus className="w-3.5 h-3.5" />
              Yeni Birim
            </button>
          )}
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="h-8 px-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer cmp-interactive"
            title="Atama geçmişi"
          >
            <History className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Geçmiş</span>
          </button>
        </div>
      </div>

      {showOrgMap && <VisualOrgMap />}

      {notice && (
        <div className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2 cmp-enter">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-700 hover:text-emerald-900 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {error && (
        <div role="alert" className="px-3.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2 cmp-enter">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-rose-600 hover:text-rose-900 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Governance Bodies + Units Overview — All Scannable Above the Fold */}
      <section className="space-y-2.5">
        {/* Top Compact Row: Executive Board + Independent Advisory Board */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <div
            className={`rounded-xl p-3 border transition-all flex items-center justify-between gap-2.5 cmp-card-lift ${
              directoryFilter.kind === 'executive_board'
                ? 'bg-[#004AC6]/[0.06] border-[#004AC6] dark:bg-blue-950/40 dark:border-blue-500'
                : 'bg-white dark:bg-[#111827] border-slate-200/90 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <button
              type="button"
              onClick={() =>
                setDirectoryFilter((prev) =>
                  prev.kind === 'executive_board' ? { kind: 'all' } : { kind: 'executive_board' },
                )
              }
              className="text-left min-w-0 flex-1 cursor-pointer"
            >
              <div className="flex items-center gap-2 flex-wrap">
                <Shield className="w-4 h-4 text-[#004AC6] shrink-0" />
                <span className="text-xs font-bold text-slate-900 dark:text-white">Yürütme Kurulu</span>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {boardRoster?.members.length ?? executiveBoardMembers.length} üye
                </span>
                {boardRoster?.chair && (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    · Başkan: <strong className="font-semibold text-slate-700 dark:text-slate-200">{boardRoster.chair.fullName}</strong>
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                {boardRoster?.members.length
                  ? boardRoster.members.map((m) => m.fullName).join(', ')
                  : executiveBoardMembers.length > 0
                    ? executiveBoardMembers.map((m) => m.fullName).join(', ')
                    : 'Koordinatörler, Atanmış Kurul Üyeleri, Genel Sekreter ve GSY'}
              </p>
            </button>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setDirectoryFilter((prev) =>
                    prev.kind === 'executive_board' ? { kind: 'all' } : { kind: 'executive_board' },
                  )
                }
                className="text-[11px] font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer px-1"
              >
                {directoryFilter.kind === 'executive_board' ? 'Seçili' : 'Listele'}
              </button>
              {boardRoster?.canManageBoard && (
                <button
                  type="button"
                  onClick={() => {
                    setBoardDrawerOpen(true);
                    setError(null);
                  }}
                  title="Yürütme Kurulu üyelik ve başkanlık yönetimi"
                  aria-label="Yürütme Kurulu ayarları"
                  className="h-7 w-7 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              setDirectoryFilter((prev) =>
                prev.kind === 'advisory_board' ? { kind: 'all' } : { kind: 'advisory_board' },
              )
            }
            className={`text-left rounded-xl p-3 border transition-all flex items-center justify-between gap-3 cursor-pointer cmp-card-lift ${
              directoryFilter.kind === 'advisory_board'
                ? 'bg-amber-50/70 border-amber-500 dark:bg-amber-950/35 dark:border-amber-500'
                : 'bg-white dark:bg-[#111827] border-slate-200/90 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="text-xs font-bold text-slate-900 dark:text-white">Bağımsız Danışma Kurulu</span>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {advisoryBoardMembers.length} üye
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                {advisoryBoardMembers.length > 0
                  ? advisoryBoardMembers.map((m) => m.fullName).join(', ')
                  : 'Danışma kurulu üyesi henüz eklenmedi'}
              </p>
            </div>
            <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 shrink-0">
              {directoryFilter.kind === 'advisory_board' ? 'Seçili' : 'Listele'}
            </span>
          </button>
        </div>

        {/* Units Grid: Member/Coordinator/Responsible counts + Direct Unit Mail + Gear Drawer */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5 cmp-stagger">
          {activeUnits.map((unit) => {
            const isSelected = directoryFilter.kind === 'unit' && directoryFilter.unitId === unit.id;
            const coordCount = unit.coordinator ? 1 : 0;
            const respCount = unit.responsible ? 1 : 0;
            return (
              <div
                key={unit.id}
                className={`rounded-xl border p-3 transition-all flex flex-col justify-between gap-2 cmp-card-lift ${
                  isSelected
                    ? 'bg-[#004AC6]/[0.05] border-[#004AC6] dark:bg-blue-950/35 dark:border-blue-500'
                    : 'bg-white dark:bg-[#111827] border-slate-200/90 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setDirectoryFilter((prev) =>
                        prev.kind === 'unit' && prev.unitId === unit.id ? { kind: 'all' } : { kind: 'unit', unitId: unit.id },
                      )
                    }
                    className="text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {unit.name.replace(' Koordinatörlüğü', '')}
                    </p>
                    <p className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      {unit.memberCount} üye · {coordCount} koord · {respCount} sorumlu
                    </p>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {unit.officialEmail && (
                      <button
                        type="button"
                        onClick={() => handleMailAction(unit.officialEmail, unit.name)}
                        title={`${unit.name} e-posta: ${unit.officialEmail}`}
                        aria-label={`${unit.name} birimine e-posta gönder`}
                        className="h-7 w-7 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-[#004AC6] hover:border-[#004AC6]/50 hover:bg-blue-50/50 dark:hover:bg-blue-950/40 flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Mail className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {(isExec || unit.coordinator?.userId === currentUser.id) && (
                      <button
                        type="button"
                        onClick={() => setUnitDrawerId(unit.id)}
                        title="Birim ayarları ve devredilen yetkiler"
                        aria-label={`${unit.name} ayarları`}
                        className="h-7 w-7 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Settings className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-0.5 text-[11px]">
                  <p className="truncate text-slate-700 dark:text-slate-300">
                    <span className="text-slate-400">Koord:</span>{' '}
                    {unit.coordinator?.userName || <span className="italic text-slate-400">Atanmadı</span>}
                  </p>
                  <p className="truncate text-slate-600 dark:text-slate-400">
                    <span className="text-slate-400">Sorumlu:</span>{' '}
                    {unit.responsible?.userName || <span className="italic text-slate-400">—</span>}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Passive / Future Template Units (compact inline pills if any) */}
        {isGAD && passiveUnits.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
            <span className="font-medium">Pasif / Şablon:</span>
            {passiveUnits.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => setUnitDrawerId(u.id)}
                className="px-2 py-0.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-[#004AC6] hover:text-[#004AC6] transition-colors cursor-pointer"
              >
                {u.name}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* People Directory Filter Row */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Üye ara..."
                className="w-full h-8 pl-8 pr-3 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#004AC6]"
              />
            </div>

            {filterBadgeLabel && (
              <button
                type="button"
                onClick={() => setDirectoryFilter({ kind: 'all' })}
                className="h-8 px-2.5 rounded-xl bg-[#004AC6]/10 text-[#004AC6] dark:text-blue-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>{filterBadgeLabel}</span>
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {canManageUsers && (
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-0.5 rounded-xl text-xs">
              {(
                [
                  { id: 'active', label: 'Aktif' },
                  { id: 'frozen', label: 'Dondurulan' },
                  { id: 'archived', label: 'Arşiv' },
                  { id: 'all', label: 'Tümü' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Visual Person Cards Grid with LinkedIn, Phone, WhatsApp, Mail + Management Controls */}
        {filteredUsers.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-10 text-center text-xs text-slate-500">
            Bu filtrede üye bulunamadı.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 cmp-stagger">
            {filteredUsers.map((person) => {
              const userUnits = units.filter(
                (u) =>
                  u.memberIds.includes(person.id) ||
                  u.coordinator?.userId === person.id ||
                  u.responsible?.userId === person.id,
              );
              const safeLinkedin = person.linkedinUrl ? sanitizeLinkedinUrl(person.linkedinUrl) : '';
              const waUrl = person.phone ? formatWhatsAppUrl(person.phone) : '';
              const status: AccountStatus = person.accountStatus || (person.isActive ? 'active' : 'archived');
              const editable = canModifyTarget(person);
              const isCoord = units.some((u) => u.coordinator?.userId === person.id);
              const isResp = units.some((u) => u.responsible?.userId === person.id);

              return (
                <div
                  key={person.id}
                  className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 p-3.5 flex flex-col justify-between gap-3 cmp-card-lift"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <UserAvatar
                          fullName={person.fullName}
                          size="md"
                          tone={
                            person.globalRole === 'general_artistic_director' || person.globalRole === 'secretary_general'
                              ? 'navy'
                              : 'blue'
                          }
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{person.fullName}</p>
                          <div className="mt-0.5">
                            <RoleBadge
                              globalRole={person.globalRole}
                              isCoordinator={isCoord && person.globalRole === 'member'}
                              isResponsible={!isCoord && isResp && person.globalRole === 'member'}
                              roleLabel={
                                person.globalRole === 'member' && isCoord
                                  ? 'Birim Koordinatörü'
                                  : person.globalRole === 'member' && isResp
                                    ? 'Birim Sorumlusu'
                                    : undefined
                              }
                              size="xs"
                            />
                          </div>
                        </div>
                      </div>

                      {editable && (
                        <button
                          type="button"
                          onClick={() => openEditUser(person)}
                          title="Kişiyi ve hesabı yönet"
                          aria-label={`${person.fullName} hesabını düzenle`}
                          className="h-7 w-7 rounded-lg text-slate-400 hover:text-[#004AC6] hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {person.title &&
                      person.title.trim().toLocaleLowerCase('tr-TR') !==
                        (person.globalRole === 'member' && isCoord
                          ? 'birim koordinatörü'
                          : person.globalRole === 'member' && isResp
                            ? 'birim sorumlusu'
                            : GLOBAL_ROLE_LABELS[person.globalRole].toLocaleLowerCase('tr-TR')) && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-2">{person.title}</p>
                      )}

                    {/* Unit memberships + non-active status */}
                    <div className="flex flex-wrap items-center gap-1 mt-2 min-h-[20px]">
                      {status === 'frozen' && (
                        <span className="text-[10.5px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 px-1.5 py-0.5 rounded-md">
                          Donduruldu
                        </span>
                      )}
                      {status === 'archived' && (
                        <span className="text-[10.5px] font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 px-1.5 py-0.5 rounded-md">
                          Arşiv
                        </span>
                      )}
                      {person.isBoardChair && (
                        <span className="text-[10.5px] font-semibold text-[#004AC6] dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 px-1.5 py-0.5 rounded-md">
                          YK Başkanı
                        </span>
                      )}
                      {!person.isBoardChair && person.isAppointedBoardMember && !isCoord && (
                        <span className="text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded-md">
                          {person.boardSeatTitle || 'YK Üyesi'}
                        </span>
                      )}
                      {userUnits.slice(0, 4).map((u) => {
                        const roleTag =
                          u.coordinator?.userId === person.id
                            ? ' (K)'
                            : u.responsible?.userId === person.id
                              ? ' (S)'
                              : '';
                        return (
                          <span
                            key={u.id}
                            className="text-[10.5px] text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/80 px-1.5 py-0.5 rounded-md truncate max-w-[140px]"
                          >
                            {u.name.replace(' Koordinatörlüğü', '')}
                            {roleTag}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  {/* Direct 1-Click Contact Row: LinkedIn, Phone, WhatsApp, Mail */}
                  <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {safeLinkedin && (
                        <a
                          href={safeLinkedin}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="LinkedIn profili"
                          aria-label={`${person.fullName} LinkedIn`}
                          className="h-7 w-7 rounded-lg bg-[#0A66C2]/10 text-[#0A66C2] hover:bg-[#0A66C2] hover:text-white flex items-center justify-center transition-colors"
                        >
                          <LinkedInIcon className="w-3.5 h-3.5" />
                        </a>
                      )}
                      {person.phone && (
                        <a
                          href={`tel:${person.phone.replace(/\s+/g, '')}`}
                          title={`Ara: ${person.phone}`}
                          aria-label={`${person.fullName} telefon`}
                          className="h-7 w-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-900 hover:text-white dark:hover:bg-white dark:hover:text-slate-900 flex items-center justify-center transition-colors"
                        >
                          <Phone className="w-3.5 h-3.5" />
                        </a>
                      )}
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="WhatsApp ile mesaj gönder"
                          aria-label={`${person.fullName} WhatsApp`}
                          className="h-7 w-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white flex items-center justify-center transition-colors"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                        </a>
                      )}
                      {person.email && (
                        <button
                          type="button"
                          onClick={() => handleMailAction(person.email)}
                          title={`E-posta: ${person.email}`}
                          aria-label={`${person.fullName} e-posta gönder`}
                          className="h-7 w-7 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-[#004AC6] dark:text-blue-400 hover:bg-[#004AC6] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Mail className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {person.email && (
                      <span className="text-[10.5px] text-slate-400 truncate max-w-[120px]" title={person.email}>
                        {person.email}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ===================================================================== */}
      {/* UNIT MANAGEMENT & DELEGATED PERMISSIONS GEAR DRAWER (Portaled z-[60]) */}
      {/* ===================================================================== */}
      {activeUnitForDrawer &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-slate-950/45 backdrop-blur-xs flex justify-end"
            onClick={() => setUnitDrawerId(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`${activeUnitForDrawer.name} Yönetimi`}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg h-full bg-white dark:bg-[#0F172A] border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col cmp-drawer-right"
            >
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
                    {activeUnitForDrawer.name}
                  </h2>
                  <p className="text-xs text-slate-500 truncate">{activeUnitForDrawer.officialEmail || 'E-posta tanımlı değil'}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setUnitDrawerId(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
                {/* Official Email + Status */}
                {isGAD && (
                  <div className="space-y-2">
                    <label className="block font-semibold text-slate-800 dark:text-slate-200">Resmi Birim E-postası</label>
                    <div className="flex gap-2">
                      <input
                        type="email"
                        value={unitEmailDraft}
                        onChange={(e) => setUnitEmailDraft(e.target.value)}
                        placeholder="birim@cagdasmuzik.com"
                        className="flex-1 h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => void handleUpdateUnitEmail()}
                        className="h-9 px-3.5 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold cursor-pointer"
                      >
                        Kaydet
                      </button>
                    </div>
                  </div>
                )}

                {/* Coordinator Assignment */}
                {isGAD && activeUnitForDrawer.isActive && (
                  <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <label className="block font-semibold text-slate-800 dark:text-slate-200">Birim Koordinatörü</label>
                    <div className="flex gap-2">
                      <select
                        value={coordCandidate}
                        onChange={(e) => setCoordCandidate(e.target.value)}
                        className="flex-1 h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      >
                        <option value="">Koordinatör atanmadı</option>
                        {managedUsers
                          .filter((u) => u.isActive)
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.fullName}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleSaveUnitCoordinator()}
                        className="h-9 px-3.5 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold cursor-pointer"
                      >
                        Ata
                      </button>
                    </div>
                  </div>
                )}

                {/* Unit Responsible + Delegated Permissions */}
                {canManageActiveUnit && activeUnitForDrawer.isActive && (
                  <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <label className="block font-semibold text-slate-800 dark:text-slate-200">Birim Sorumlusu</label>
                    <div className="flex gap-2">
                      <select
                        value={respCandidate}
                        onChange={(e) => setRespCandidate(e.target.value)}
                        className="flex-1 h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      >
                        <option value="">Birim sorumlusu atanmadı</option>
                        {managedUsers
                          .filter((u) => u.isActive)
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.fullName}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleSaveUnitResponsible()}
                        className="h-9 px-3.5 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold cursor-pointer"
                      >
                        Ata
                      </button>
                    </div>

                    {activeUnitForDrawer.responsible && (
                      <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            Devredilen Yetkiler ({permDraft.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleSaveDelegatedPerms()}
                            className="h-7 px-3 rounded-lg bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold cursor-pointer"
                          >
                            Yetkileri Kaydet
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {ALL_DELEGATED_PERMISSIONS.map((perm) => {
                            const checked = permDraft.includes(perm.key);
                            return (
                              <label
                                key={perm.key}
                                className="flex items-center gap-2 p-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setPermDraft((prev) =>
                                      prev.includes(perm.key)
                                        ? prev.filter((k) => k !== perm.key)
                                        : [...prev, perm.key],
                                    )
                                  }
                                  className="rounded border-slate-300 text-[#004AC6]"
                                />
                                <span className="text-[11px] text-slate-700 dark:text-slate-300">{perm.label}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Unit Members */}
                <div className="space-y-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <span className="block font-semibold text-slate-800 dark:text-slate-200">
                    Birim Üyeleri ({activeUnitForDrawer.memberIds.length})
                  </span>
                  {canManageActiveUnit && (
                    <div className="flex gap-2">
                      <select
                        value={addMemberCandidate}
                        onChange={(e) => setAddMemberCandidate(e.target.value)}
                        className="flex-1 h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      >
                        <option value="">Üye seç ve ekle...</option>
                        {managedUsers
                          .filter((u) => u.isActive && !activeUnitForDrawer.memberIds.includes(u.id))
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.fullName}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        disabled={!addMemberCandidate}
                        onClick={() => void handleAddUnitMember()}
                        className="h-9 px-3.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        Ekle
                      </button>
                    </div>
                  )}
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {activeUnitForDrawer.memberIds.map((mid) => {
                      const m = managedUsers.find((u) => u.id === mid);
                      if (!m) return null;
                      return (
                        <div key={mid} className="py-2 flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-800 dark:text-slate-200">{m.fullName}</span>
                          {canManageActiveUnit && (
                            <button
                              type="button"
                              onClick={() => void handleRemoveUnitMember(mid)}
                              className="text-[11px] text-rose-600 hover:underline cursor-pointer"
                            >
                              Çıkar
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Danger / Lifecycle Zone */}
                {isGAD && (
                  <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleUnitActive(activeUnitForDrawer)}
                      className="h-8 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium cursor-pointer"
                    >
                      {activeUnitForDrawer.isActive ? 'Pasife Al' : 'Aktifleştir'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteUnitTarget(activeUnitForDrawer)}
                      className="h-8 px-3 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Birimi Sil
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* ===================================================================== */}
      {/* STAGE 1A: EXECUTIVE BOARD MEMBERSHIP & CHAIRPERSON DRAWER (z-[60])    */}
      {/* ===================================================================== */}
      {boardDrawerOpen &&
        boardRoster &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-slate-950/45 backdrop-blur-xs flex justify-end"
            onClick={() => setBoardDrawerOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Yürütme Kurulu Üyelik ve Başkanlık Yönetimi"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg h-full bg-white dark:bg-[#0F172A] border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col cmp-drawer-right"
            >
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
                    Yürütme Kurulu Yönetimi
                  </h2>
                  <p className="text-xs text-slate-500 truncate">
                    Atanabilir başkanlık, doğal üyeler ve koordinatör olmayan kurul üyeleri
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBoardDrawerOpen(false)}
                  aria-label="Yürütme Kurulu panelini kapat"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
                {/* 1. Assignable Chairperson */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="eb-chair-select" className="font-semibold text-slate-800 dark:text-slate-200">
                      Yürütme Kurulu Başkanı
                    </label>
                    <span className="text-[11px] text-slate-500">
                      {boardRoster.chairSource === 'assigned'
                        ? 'Özel olarak atandı'
                        : 'Varsayılan: Genel Sekreter'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 min-w-0">
                    <select
                      id="eb-chair-select"
                      value={boardChairCandidate}
                      onChange={(e) => setBoardChairCandidate(e.target.value)}
                      className="flex-1 min-w-0 w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white truncate"
                    >
                      <option value="">Varsayılan (Genel Sekreter)</option>
                      {boardRoster.members.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.fullName}
                          {m.isChair ? ' (Aktif Başkan)' : ''}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={savingBoard}
                      onClick={() => void handleSaveBoardChair(false)}
                      className="h-9 px-3.5 shrink-0 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      Kaydet
                    </button>
                  </div>
                  {boardRoster.chairSource === 'assigned' && (
                    <button
                      type="button"
                      disabled={savingBoard}
                      onClick={() => void handleSaveBoardChair(true)}
                      className="text-[11px] font-medium text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Varsayılan Genel Sekreter başkanlığına dön
                    </button>
                  )}
                </div>

                {/* 2. Independent (Non-Coordinator) Executive Board Members */}
                <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <span className="block font-semibold text-slate-800 dark:text-slate-200">
                      Koordinatör Olmayan Kurul Üyeleri ({boardRoster.appointedMembers.length})
                    </span>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Birim koordinatörü olmayan aktif iç üyeler bağımsız Yürütme Kurulu üyesi olarak atanabilir.
                    </p>
                  </div>

                  <div className="space-y-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-3">
                    <select
                      aria-label="Yürütme Kurulu üyesi seç"
                      value={boardMemberCandidate}
                      onChange={(e) => setBoardMemberCandidate(e.target.value)}
                      className="w-full min-w-0 h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                    >
                      <option value="">Kurul üyesi olarak eklenecek kişiyi seçin...</option>
                      {managedUsers
                        .filter(
                          (u) =>
                            u.isActive &&
                            u.globalRole !== 'advisory_board' &&
                            u.globalRole !== 'external_collaborator' &&
                            !boardRoster.appointedMembers.some((a) => a.userId === u.id),
                        )
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.fullName} ({GLOBAL_ROLE_LABELS[u.globalRole]})
                          </option>
                        ))}
                    </select>
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="text"
                        value={boardSeatTitle}
                        onChange={(e) => setBoardSeatTitle(e.target.value)}
                        placeholder="Kurul görevi / sıfatı (örn. Yürütme Kurulu Üyesi)"
                        className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        disabled={!boardMemberCandidate || savingBoard}
                        onClick={() => void handleAddBoardMember()}
                        className="h-9 px-3.5 shrink-0 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        Üye Ekle
                      </button>
                    </div>
                  </div>

                  {boardRoster.appointedMembers.length === 0 ? (
                    <p className="text-[11px] text-slate-500 italic">
                      Henüz koordinatör olmayan bağımsız Yürütme Kurulu üyesi atanmadı.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {boardRoster.appointedMembers.map((m) => (
                        <div key={m.userId} className="py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">{m.fullName}</p>
                            <p className="text-[11px] text-slate-500 truncate">{m.seatTitle}</p>
                          </div>
                          <button
                            type="button"
                            disabled={savingBoard}
                            onClick={() => void handleRemoveBoardMember(m.userId)}
                            className="text-[11px] text-rose-600 hover:underline shrink-0 cursor-pointer"
                          >
                            Çıkar
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 3. Full Deduplicated Executive Board Roster */}
                <div className="space-y-2 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <span className="block font-semibold text-slate-800 dark:text-slate-200">
                    Güncel Yürütme Kurulu Listesi ({boardRoster.members.length})
                  </span>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {boardRoster.members.map((m) => (
                      <div key={m.userId} className="py-2 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                            {m.fullName}
                            {m.isChair && (
                              <span className="ml-1.5 text-[10px] font-semibold text-[#004AC6] dark:text-blue-400">
                                (Başkan)
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">{m.boardRole}</p>
                        </div>
                        <span className="text-[10.5px] text-slate-400 shrink-0">
                          {m.isNaturalMember ? 'Doğal Üye' : 'Atanmış Üye'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 4. Recent Board Governance History */}
                {boardRoster.history.length > 0 && (
                  <div className="space-y-2 pt-4 border-t border-slate-100 dark:border-slate-800">
                    <span className="block font-semibold text-slate-800 dark:text-slate-200">
                      Son Kurul Üyelik / Başkanlık Kayıtları
                    </span>
                    <div className="space-y-1.5">
                      {boardRoster.history.slice(0, 6).map((h) => (
                        <div
                          key={h.id}
                          className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">{h.userName}</span>
                            <span className="text-[10px] text-slate-400 shrink-0">{formatIstanbulDate(h.createdAt, true)}</span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">{h.notes || h.action}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* ===================================================================== */}
      {/* USER EDIT, PASSWORD RESET & LIFECYCLE DRAWER (Portaled z-[60])       */}
      {/* ===================================================================== */}
      {editingUser &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-slate-950/45 backdrop-blur-xs flex justify-end"
            onClick={() => setEditingUser(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`${editingUser.fullName} Hesap Yönetimi`}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg h-full bg-white dark:bg-[#0F172A] border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col cmp-drawer-right"
            >
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">{editingUser.fullName}</h2>
                  <p className="text-xs text-slate-500 truncate">{editingUser.email}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
                <form onSubmit={handleSaveEditUser} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Ad Soyad</label>
                      <input
                        type="text"
                        required
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">E-posta</label>
                      <input
                        type="email"
                        required
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Telefon</label>
                      <input
                        type="tel"
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        placeholder="+90 5xx xxx xx xx"
                        className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Unvan</label>
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        placeholder="Örn. İletişim Uzmanı"
                        className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">LinkedIn Profili</label>
                    <input
                      type="url"
                      value={editLinkedin}
                      onChange={(e) => setEditLinkedin(e.target.value)}
                      placeholder="https://linkedin.com/in/kullanici"
                      className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>

                  {isGAD && (
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Kurumsal Rol</label>
                      <select
                        value={editRole}
                        onChange={(e) => setEditRole(e.target.value as GlobalRole)}
                        className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      >
                        {(Object.keys(GLOBAL_ROLE_LABELS) as GlobalRole[]).map((role) => (
                          <option key={role} value={role}>
                            {GLOBAL_ROLE_LABELS[role]}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1.5">Birim Üyelikleri</label>
                    <div className="flex flex-wrap gap-1.5">
                      {activeUnits.map((u) => {
                        const checked = editUnitIds.includes(u.id);
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() =>
                              setEditUnitIds((prev) =>
                                prev.includes(u.id) ? prev.filter((id) => id !== u.id) : [...prev, u.id],
                              )
                            }
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                              checked
                                ? 'bg-[#004AC6] border-[#004AC6] text-white'
                                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {u.name.replace(' Koordinatörlüğü', '')}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex justify-end pt-1">
                    <button
                      type="submit"
                      disabled={savingUser}
                      className="h-9 px-4 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      {savingUser ? 'Kaydediliyor...' : 'Bilgileri Kaydet'}
                    </button>
                  </div>
                </form>

                {/* Password Reset & Link Delivery */}
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-[#004AC6]" /> Parola & Güvenlik
                  </p>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSendResetLink(editingUser.id)}
                      className="h-8 px-3 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#004AC6] dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Mail className="w-3.5 h-3.5" /> Sıfırlama Bağlantısı Gönder / Üret
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRevokeSessions(editingUser.id)}
                      className="h-8 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" /> Oturumları Kapat
                    </button>
                  </div>

                  {generatedResetLink && (
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                      <code className="text-[11px] text-slate-700 dark:text-slate-300 truncate">{generatedResetLink}</code>
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(generatedResetLink)}
                        className="h-7 px-2.5 rounded-lg bg-[#004AC6] text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {copiedText === generatedResetLink ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        Kopyala
                      </button>
                    </div>
                  )}

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={directResetPassword}
                      onChange={(e) => setDirectResetPassword(e.target.value)}
                      placeholder="Doğrudan yeni geçici parola (min 8 karakter)"
                      className="flex-1 h-8 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setDirectResetPassword(generateStrongPassword())}
                      title="Güçlü parola üret"
                      className="h-8 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={directResetPassword.length < 8}
                      onClick={() => void handleDirectPasswordReset(editingUser.id)}
                      className="h-8 px-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      Yenile
                    </button>
                  </div>
                </div>

                {/* Account Lifecycle: Freeze / Reactivate / Delete */}
                {editingUser.id !== currentUser.id && (
                  <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {(editingUser.accountStatus === 'frozen' || (!editingUser.isActive && editingUser.accountStatus !== 'archived')) ? (
                        <button
                          type="button"
                          onClick={() => void handleStatusChange(editingUser, 'reactivate')}
                          className="h-8 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <PlayCircle className="w-3.5 h-3.5" /> Erişimi Aç
                        </button>
                      ) : editingUser.accountStatus === 'archived' ? (
                        <button
                          type="button"
                          onClick={() => void handleStatusChange(editingUser, 'restore')}
                          className="h-8 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <PlayCircle className="w-3.5 h-3.5" /> Geri Yükle
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleStatusChange(editingUser, 'freeze')}
                          className="h-8 px-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Snowflake className="w-3.5 h-3.5" /> Dondur / Erişimi Kes
                        </button>
                      )}
                    </div>

                    {editingUser.isActive && (
                      <button
                        type="button"
                        onClick={() => setDeleteUserTarget(editingUser)}
                        className="h-8 px-3 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Hesabı Sil
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* ===================================================================== */}
      {/* CREATE USER MODAL (Portaled z-[60])                                   */}
      {/* ===================================================================== */}
      {createUserOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-slate-950/45 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setCreateUserOpen(false)}
          >
            <form
              onSubmit={handleCreateUser}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-3.5 text-xs cmp-modal-enter"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Yeni Kişi Ekle</h2>
                <button type="button" onClick={() => setCreateUserOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Ad Soyad *</label>
                  <input
                    type="text"
                    required
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">E-posta *</label>
                  <input
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Geçici Parola *</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Min 8 karakter"
                      className="flex-1 h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setNewPassword(generateStrongPassword())}
                      title="Otomatik parola üret"
                      className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Rol</label>
                  <select
                    value={newGlobalRole}
                    onChange={(e) => setNewGlobalRole(e.target.value as GlobalRole)}
                    className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  >
                    {(Object.keys(GLOBAL_ROLE_LABELS) as GlobalRole[])
                      .filter((r) => isGAD || (r !== 'general_artistic_director' && r !== 'secretary_general'))
                      .map((r) => (
                        <option key={r} value={r}>
                          {GLOBAL_ROLE_LABELS[r]}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Telefon</label>
                  <input
                    type="tel"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="+90 5xx xxx xx xx"
                    className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Unvan</label>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Örn. Proje Uzmanı"
                    className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">LinkedIn (İsteğe bağlı)</label>
                <input
                  type="url"
                  value={newLinkedin}
                  onChange={(e) => setNewLinkedin(e.target.value)}
                  placeholder="https://linkedin.com/in/..."
                  className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1.5">Birimler</label>
                <div className="flex flex-wrap gap-1.5">
                  {activeUnits.map((u) => {
                    const checked = newUnitIds.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() =>
                          setNewUnitIds((prev) =>
                            prev.includes(u.id) ? prev.filter((id) => id !== u.id) : [...prev, u.id],
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                          checked
                            ? 'bg-[#004AC6] border-[#004AC6] text-white'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {u.name.replace(' Koordinatörlüğü', '')}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateUserOpen(false)}
                  className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-medium cursor-pointer"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="h-9 px-4 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {savingUser ? 'Oluşturuluyor...' : 'Oluştur'}
                </button>
              </div>
            </form>
          </div>,
          document.body,
        )}

      {/* INVITE LINK MODAL */}
      {inviteModalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-slate-950/45 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setInviteModalOpen(false)}
          >
            <form
              onSubmit={handleGenerateInvite}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-3.5 text-xs cmp-modal-enter"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Davet Bağlantısı Üret</h2>
                <button type="button" onClick={() => setInviteModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Davetli E-postası *</label>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Rol</label>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as GlobalRole)}
                    className="w-full h-9 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  >
                    {(Object.keys(GLOBAL_ROLE_LABELS) as GlobalRole[])
                      .filter((r) => isGAD || (r !== 'general_artistic_director' && r !== 'secretary_general'))
                      .map((r) => (
                        <option key={r} value={r}>
                          {GLOBAL_ROLE_LABELS[r]}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Birim</label>
                  <select
                    value={inviteUnitId}
                    onChange={(e) => setInviteUnitId(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  >
                    <option value="">Seçimsiz</option>
                    {activeUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name.replace(' Koordinatörlüğü', '')}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {generatedInvite && (
                <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-2">
                  <code className="text-[11px] text-emerald-900 dark:text-emerald-200 truncate">{generatedInvite}</code>
                  <button
                    type="button"
                    onClick={() => void copyToClipboard(generatedInvite)}
                    className="h-7 px-2.5 rounded-lg bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    {copiedText === generatedInvite ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    Kopyala
                  </button>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setInviteModalOpen(false)}
                  className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-medium cursor-pointer"
                >
                  Kapat
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold cursor-pointer"
                >
                  Üret
                </button>
              </div>
            </form>
          </div>,
          document.body,
        )}

      {/* CREATE UNIT MODAL */}
      {createUnitOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-slate-950/45 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setCreateUnitOpen(false)}
          >
            <form
              onSubmit={handleCreateUnit}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-3.5 text-xs cmp-modal-enter"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Yeni Birim Ekle</h2>
                <button type="button" onClick={() => setCreateUnitOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Birim Adı *</label>
                <input
                  type="text"
                  required
                  value={newUnitName}
                  onChange={(e) => setNewUnitName(e.target.value)}
                  placeholder="Örn. Uluslararası İlişkiler Koordinatörlüğü"
                  className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Resmi E-posta</label>
                <input
                  type="email"
                  value={newUnitEmail}
                  onChange={(e) => setNewUnitEmail(e.target.value)}
                  placeholder="birim@cagdasmuzik.com"
                  className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Kısa Açıklama</label>
                <input
                  type="text"
                  value={newUnitDesc}
                  onChange={(e) => setNewUnitDesc(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCreateUnitOpen(false)}
                  className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-medium cursor-pointer"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold cursor-pointer"
                >
                  Oluştur
                </button>
              </div>
            </form>
          </div>,
          document.body,
        )}

      {/* HISTORY DRAWER */}
      {historyOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-slate-950/45 backdrop-blur-xs flex justify-end"
            onClick={() => setHistoryOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Atama Geçmişi"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md h-full bg-white dark:bg-[#0F172A] border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col cmp-drawer-right"
            >
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Atama Geçmişi</h2>
                <button type="button" onClick={() => setHistoryOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {history.length === 0 ? (
                  <p className="py-10 text-center text-slate-400">Henüz atama kaydı bulunmuyor.</p>
                ) : (
                  history.map((h) => (
                    <div key={h.id} className="py-2.5 space-y-0.5">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {h.userName} · {h.unitName}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">{h.notes}</p>
                      <p className="text-[11px] text-slate-400">
                        {h.performedByName} · {formatIstanbulDate(h.createdAt, true)}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Confirmation Dialogs */}
      <ConfirmationDialog
        open={Boolean(deleteUserTarget)}
        title="Hesabı Sil"
        description={
          deleteUserTarget
            ? `${deleteUserTarget.fullName} hesabı kaldırılacak, aktif oturumları sonlandırılacak ve denetim kaydına işlenecektir.`
            : ''
        }
        confirmLabel="Sil"
        destructive
        onConfirm={() => void handleConfirmDeleteUser()}
        onCancel={() => setDeleteUserTarget(null)}
      />

      <ConfirmationDialog
        open={Boolean(deleteUnitTarget)}
        title="Birimi Sil"
        description={
          deleteUnitTarget
            ? `${deleteUnitTarget.name} birimi ve birim üyelik atamaları kaldırılacaktır. Bu işlem denetim kaydına işlenir.`
            : ''
        }
        confirmLabel="Birimi Sil"
        destructive
        onConfirm={() => void handleConfirmDeleteUnit()}
        onCancel={() => setDeleteUnitTarget(null)}
      />
    </div>
  );
}
