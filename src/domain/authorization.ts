import type {
  ChannelType,
  DelegatedPermissionKey,
  EnsembleRole,
  GlobalRole,
  GovernanceSnapshot,
} from './types.ts';
import {
  canAccessExecutiveBoard,
  canAccessScoreAsset,
  getEffectiveUnitPermissions,
  isExecutiveBoardMember,
  type GovernanceActor,
  type ValidationResult,
} from './governance.ts';

export interface AuthzContext {
  actor: GovernanceActor;
  snapshot: GovernanceSnapshot;
  artisticUnitId: number | null;
  hrUnitId: number | null;
  ensembleAssignments: { productionId: number; ensembleRole: EnsembleRole; instrument: string }[];
  projectMemberIds?: Set<number>;
}

export function isExecutive(actor: GovernanceActor): boolean {
  return (
    actor.globalRole === 'general_artistic_director' ||
    actor.globalRole === 'secretary_general'
  );
}

export function isUnitCoordinator(actorId: number, unitId: number, snapshot: GovernanceSnapshot): boolean {
  return snapshot.activeCoordinators.some((c) => c.unitId === unitId && c.userId === actorId);
}

export function isUnitResponsible(actorId: number, unitId: number, snapshot: GovernanceSnapshot): boolean {
  return snapshot.activeResponsibles.some((r) => r.unitId === unitId && r.userId === actorId);
}

export function getUserUnitIds(actorId: number, snapshot: GovernanceSnapshot): Set<number> {
  const ids = new Set<number>();
  for (const c of snapshot.activeCoordinators) {
    if (c.userId === actorId) ids.add(c.unitId);
  }
  for (const r of snapshot.activeResponsibles) {
    if (r.userId === actorId) ids.add(r.unitId);
  }
  for (const m of snapshot.memberships) {
    if (m.userId === actorId) ids.add(m.unitId);
  }
  return ids;
}

export function isArtisticCoordinator(ctx: AuthzContext): boolean {
  if (!ctx.artisticUnitId) return false;
  return isUnitCoordinator(ctx.actor.id, ctx.artisticUnitId, ctx.snapshot);
}

export function hasUnitPermission(
  ctx: AuthzContext,
  unitId: number | null,
  permission: DelegatedPermissionKey,
): boolean {
  if (ctx.actor.globalRole === 'general_artistic_director') return true;
  if (unitId === null) {
    return ctx.actor.globalRole === 'secretary_general';
  }
  const eff = getEffectiveUnitPermissions(ctx.actor, unitId, ctx.snapshot);
  return eff.permissions.has(permission);
}

export function isAdvisoryBoard(actor: GovernanceActor): boolean {
  return actor.globalRole === 'advisory_board';
}

export function canAccessUnitWorkspace(ctx: AuthzContext, unitId: number): boolean {
  if (ctx.actor.globalRole === 'advisory_board' || ctx.actor.globalRole === 'external_collaborator') {
    return false;
  }
  if (isExecutive(ctx.actor)) return true;
  const eff = getEffectiveUnitPermissions(ctx.actor, unitId, ctx.snapshot);
  return eff.isMember || eff.isCoordinator || eff.isResponsible;
}

/**
 * Confidential HR records (volunteer applications, personal emails, onboarding notes):
 * Restricted to GAD, Secretary General, and active members/officers of İnsan Kaynakları unit.
 */
export function canAccessHrRecords(ctx: AuthzContext): boolean {
  if (ctx.actor.globalRole === 'advisory_board' || ctx.actor.globalRole === 'external_collaborator') {
    return false;
  }
  if (isExecutive(ctx.actor)) return true;
  if (!ctx.hrUnitId) return false;
  const eff = getEffectiveUnitPermissions(ctx.actor, ctx.hrUnitId, ctx.snapshot);
  return eff.isCoordinator || eff.isResponsible || eff.isMember;
}

/**
 * System-level administration (API tokens, webhooks, integration secrets, system-wide audit logs, DB health):
 * Strictly separated from HR operations and Unit Responsible roles.
 */
export function canManageSystemAdministration(ctx: AuthzContext): boolean {
  return isExecutive(ctx.actor);
}

/**
 * User lifecycle management (direct user creation, invitations, account status transitions, user deletion):
 * Strictly separated from HR Unit Responsible and System Administration:
 * Authorized for General Artistic Director, Secretary General, and active İnsan Kaynakları Coordinator ONLY.
 * HR Unit Responsible handles HR operational records (`canAccessHrRecords`) and does NOT automatically
 * inherit account lifecycle, deletion, password reset, or audit-log privileges.
 */
export function canManageUsers(ctx: AuthzContext): boolean {
  if (isExecutive(ctx.actor)) return true;
  if (!ctx.hrUnitId) return false;
  return ctx.snapshot.activeCoordinators.some(
    (c) => c.unitId === ctx.hrUnitId && c.userId === ctx.actor.id,
  );
}

export function canCreateUserWithRole(ctx: AuthzContext, targetRole: GlobalRole): ValidationResult {
  if (!canManageUsers(ctx)) {
    return {
      allowed: false,
      reason:
        'Yeni kullanıcı oluşturma yetkisi yalnızca Genel Sanat Yönetmeni, Genel Sekreter ve İnsan Kaynakları Birim Koordinatörüne aittir.',
    };
  }
  if (
    (targetRole === 'general_artistic_director' || targetRole === 'secretary_general') &&
    ctx.actor.globalRole !== 'general_artistic_director'
  ) {
    return {
      allowed: false,
      reason: 'Genel Sanat Yönetmeni veya Genel Sekreter hesabı yalnızca Genel Sanat Yönetmeni tarafından oluşturulabilir.',
    };
  }
  return { allowed: true };
}

export function canDeleteTargetUser(
  ctx: AuthzContext,
  targetUser: { id: number; globalRole: GlobalRole },
): ValidationResult {
  if (!canManageUsers(ctx)) {
    return {
      allowed: false,
      reason:
        'Kullanıcı silme yetkisi yalnızca Genel Sanat Yönetmeni, Genel Sekreter ve İnsan Kaynakları Birim Koordinatörüne aittir.',
    };
  }
  if (targetUser.id === ctx.actor.id) {
    return {
      allowed: false,
      reason: 'Kendi aktif kullanıcı hesabınızı silemezsiniz.',
    };
  }
  if (
    (targetUser.globalRole === 'general_artistic_director' || targetUser.globalRole === 'secretary_general') &&
    ctx.actor.globalRole !== 'general_artistic_director'
  ) {
    return {
      allowed: false,
      reason: 'Genel Sanat Yönetmeni veya Genel Sekreter hesabı yalnızca Genel Sanat Yönetmeni tarafından kaldırılabilir.',
    };
  }
  return { allowed: true };
}

export function canManageTargetUser(
  ctx: AuthzContext,
  targetUser: { id: number; globalRole: GlobalRole },
  intent: 'edit_profile' | 'status_change' | 'security_action' = 'edit_profile',
): ValidationResult {
  if (!canManageUsers(ctx)) {
    return {
      allowed: false,
      reason:
        'Kullanıcı yaşam döngüsü ve profil yönetimi yalnızca Genel Sanat Yönetmeni, Genel Sekreter ve İnsan Kaynakları Birim Koordinatörüne aittir.',
    };
  }
  if (intent === 'status_change' && targetUser.id === ctx.actor.id) {
    return {
      allowed: false,
      reason: 'Kendi aktif kullanıcı hesabınızı donduramaz veya arşivleyemezsiniz.',
    };
  }
  if (
    (targetUser.globalRole === 'general_artistic_director' || targetUser.globalRole === 'secretary_general') &&
    ctx.actor.globalRole !== 'general_artistic_director'
  ) {
    return {
      allowed: false,
      reason: 'Genel Sanat Yönetmeni veya Genel Sekreter hesabı üzerinde değişiklik yalnızca Genel Sanat Yönetmeni tarafından yapılabilir.',
    };
  }
  return { allowed: true };
}

/**
 * Full user directory with emails/skills is restricted to executives, coordinators, and HR/officers
 * with `view_members`. Standard members only see public collaboration directory (id, fullName, title, globalRole).
 */
export function canViewFullUserDirectory(ctx: AuthzContext): boolean {
  if (isExecutive(ctx.actor)) return true;
  if (ctx.snapshot.activeCoordinators.some((c) => c.userId === ctx.actor.id)) return true;
  if (ctx.snapshot.activeResponsibles.some((r) => r.userId === ctx.actor.id && r.delegatedPermissions.includes('view_members'))) {
    return true;
  }
  if (canAccessHrRecords(ctx)) return true;
  return false;
}

/**
 * Task read isolation:
 * - GAD & SG: all tasks.
 * - Creator or assignee: always allowed.
 * - Cross-unit task: visible to members of any active unit (excluding ensemble_only/external unless assigned).
 * - Unit task: visible to active members/officers of that unit.
 */
export function canAccessTask(
  ctx: AuthzContext,
  task: { unitId: number | null; creatorId: number; assigneeId: number | null; isCrossUnit: boolean },
): boolean {
  if (isExecutive(ctx.actor)) return true;
  if (task.creatorId === ctx.actor.id || task.assigneeId === ctx.actor.id) return true;
  if (ctx.actor.globalRole === 'advisory_board' || ctx.actor.globalRole === 'external_collaborator') {
    return false;
  }
  if (task.unitId !== null) {
    const eff = getEffectiveUnitPermissions(ctx.actor, task.unitId, ctx.snapshot);
    if (eff.isMember || eff.permissions.has('view_tasks')) return true;
  }
  if (task.isCrossUnit && ctx.actor.globalRole === 'member') {
    return getUserUnitIds(ctx.actor.id, ctx.snapshot).size > 0;
  }
  return false;
}

export function canCreateTaskInUnit(ctx: AuthzContext, unitId: number | null): ValidationResult {
  if (isExecutive(ctx.actor)) return { allowed: true };
  if (unitId === null) {
    return {
      allowed: false,
      reason: 'Birim dışı genel görev oluşturma yetkisi Yürütme ve Genel Sekreterliğe aittir.',
    };
  }
  const eff = getEffectiveUnitPermissions(ctx.actor, unitId, ctx.snapshot);
  if (eff.isCoordinator || eff.permissions.has('create_tasks')) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: 'Bu birimde görev oluşturma yetkiniz bulunmamaktadır.',
  };
}

export function canMutateTask(
  ctx: AuthzContext,
  task: { unitId: number | null; creatorId: number; assigneeId: number | null },
  intent: 'status_update' | 'full_edit' | 'delete',
): ValidationResult {
  if (isExecutive(ctx.actor)) return { allowed: true };

  if (intent === 'delete') {
    if (task.unitId !== null && isUnitCoordinator(ctx.actor.id, task.unitId, ctx.snapshot)) {
      return { allowed: true };
    }
    if (task.creatorId === ctx.actor.id) return { allowed: true };
    return { allowed: false, reason: 'Görevi silme yetkiniz bulunmamaktadır.' };
  }

  if (intent === 'status_update' && task.assigneeId === ctx.actor.id) {
    return { allowed: true };
  }

  if (task.unitId !== null) {
    const eff = getEffectiveUnitPermissions(ctx.actor, task.unitId, ctx.snapshot);
    if (eff.isCoordinator || eff.permissions.has('edit_tasks')) {
      return { allowed: true };
    }
  }

  if (task.creatorId === ctx.actor.id) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: 'Bu görevi düzenleme yetkiniz bulunmamaktadır.',
  };
}

/**
 * Meetings:
 * - executive_board -> GAD, Secretary General, or any active Unit Coordinator (Board member).
 * - unit -> GAD, Secretary General, or members/officers of that unit.
 * - advisory / artistic_board -> GAD, SG, advisory_board, or Sanat unit members.
 * - ensemble -> GAD, SG, Artistic Coord, or assigned ensemble members.
 */
export function canAccessMeeting(
  ctx: AuthzContext,
  meeting: { meetingType: string; unitId: number | null; createdBy: number },
): boolean {
  if (isExecutive(ctx.actor)) return true;
  if (meeting.createdBy === ctx.actor.id) return true;

  if (meeting.meetingType === 'executive_board') {
    return isExecutiveBoardMember(ctx.actor, ctx.snapshot);
  }
  if (meeting.meetingType === 'ensemble') {
    return isArtisticCoordinator(ctx) || ctx.ensembleAssignments.length > 0;
  }
  if (meeting.meetingType === 'advisory') {
    return (
      ctx.actor.globalRole === 'advisory_board' ||
      (ctx.artisticUnitId !== null && canAccessUnitWorkspace(ctx, ctx.artisticUnitId))
    );
  }
  if (meeting.unitId !== null) {
    return canAccessUnitWorkspace(ctx, meeting.unitId);
  }
  return false;
}

export function canCreateMeeting(
  ctx: AuthzContext,
  meetingType: string,
  unitId: number | null,
): ValidationResult {
  if (isExecutive(ctx.actor)) return { allowed: true };
  if (meetingType === 'executive_board') {
    return {
      allowed: false,
      reason: 'Yürütme Kurulu toplantıları yalnızca Genel Sanat Yönetmeni veya Genel Sekreter tarafından planlanabilir.',
    };
  }
  if (unitId !== null) {
    const eff = getEffectiveUnitPermissions(ctx.actor, unitId, ctx.snapshot);
    if (eff.isCoordinator || eff.permissions.has('create_meetings')) {
      return { allowed: true };
    }
  }
  return {
    allowed: false,
    reason: 'Bu kapsamda toplantı planlama yetkiniz bulunmamaktadır.',
  };
}

/**
 * Executive Board resolutions: GAD, SG, active Unit Coordinators (Board members), or explicitly assigned responsible user.
 */
export function canAccessResolution(
  ctx: AuthzContext,
  resolution: { responsibleUnitId: number | null; responsibleUserId: number | null },
): boolean {
  if (isExecutiveBoardMember(ctx.actor, ctx.snapshot)) return true;
  if (resolution.responsibleUserId === ctx.actor.id) return true;
  return false;
}

/**
 * Approvals Visibility: GAD & SG have institutional visibility, plus requester and owning Unit Coordinator.
 * Note (Stage 1B): Visibility does NOT automatically grant approval decision authority (`canDecideApproval`).
 */
export function canAccessApproval(
  ctx: AuthzContext,
  approval: { unitId: number | null; requestedBy: number },
): boolean {
  if (canAccessExecutiveBoard(ctx.actor)) return true;
  if (approval.requestedBy === ctx.actor.id) return true;
  if (approval.unitId !== null && isUnitCoordinator(ctx.actor.id, approval.unitId, ctx.snapshot)) {
    return true;
  }
  return false;
}

const GAD_DESIGNATED_APPROVAL_CATEGORIES = new Set([
  'artistic',
  'strategic',
  'executive',
  'general_artistic',
  'repertoire',
  'production',
  'sanat',
  'stratejik',
]);

const SECRETARIAT_APPROVAL_CATEGORIES = new Set([
  'governance',
  'secretariat',
  'meeting',
  'kurul',
  'sekreterya',
]);

/**
 * Stage 1B — Separation of Institutional Visibility vs Default Approval Authority:
 * - General Artistic Director (GAD) has institution-wide visibility (`canAccessApproval`),
 *   but is NOT automatically the default approver for every unit operational or secretariat item.
 * - GAD approves explicitly designated artistic/strategic/executive categories, or unit items
 *   when that unit has no active Unit Coordinator.
 * - Active Unit Coordinators approve their own unit's operational requests.
 * - Secretary General (or assigned Executive Board Chair) approves governance/secretariat requests.
 */
export function canDecideApproval(
  ctx: AuthzContext,
  approval: { category: string; unitId: number | null; requestedBy: number },
): ValidationResult {
  const cat = String(approval.category || '').trim().toLowerCase();

  if (GAD_DESIGNATED_APPROVAL_CATEGORIES.has(cat)) {
    if (ctx.actor.globalRole === 'general_artistic_director') {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: 'Bu sanatsal veya stratejik onay talebi Genel Sanat Yönetmeninin onayına tanımlanmıştır.',
    };
  }

  if (SECRETARIAT_APPROVAL_CATEGORIES.has(cat)) {
    const isBoardChair =
      ctx.snapshot.boardChairpersonUserId !== undefined &&
      ctx.snapshot.boardChairpersonUserId !== null &&
      ctx.snapshot.boardChairpersonUserId === ctx.actor.id;
    if (ctx.actor.globalRole === 'secretary_general' || isBoardChair) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason:
        'Kurul ve sekreterya düzeyindeki koordinasyon onayları Genel Sekreter veya Yürütme Kurulu Başkanı tarafından sonuçlandırılır.',
    };
  }

  // Unit-level operational approvals
  if (approval.unitId !== null) {
    if (isUnitCoordinator(ctx.actor.id, approval.unitId, ctx.snapshot)) {
      return { allowed: true };
    }
    const unitHasActiveCoordinator = ctx.snapshot.activeCoordinators.some(
      (c) => c.unitId === approval.unitId,
    );
    if (!unitHasActiveCoordinator && isExecutive(ctx.actor)) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: unitHasActiveCoordinator
        ? 'Bu birim düzeyindeki operasyonel onay talebi ilgili Birim Koordinatörünün yetkisindedir. Genel Sanat Yönetmeni görünürlüğe sahiptir ancak otomatik varsayılan onay makamı değildir.'
        : 'Bu birim onay talebini sonuçlandırma yetkiniz bulunmamaktadır.',
    };
  }

  // Institution-wide uncategorized fallback: explicitly scoped to GAD or SG
  if (isExecutive(ctx.actor)) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: 'Bu onay talebini sonuçlandırma yetkiniz bulunmamaktadır.',
  };
}

/**
 * Announcements:
 * - organization -> everyone logged in.
 * - executive_board -> GAD, SG, or active Unit Coordinators.
 * - unit -> GAD, SG, or members of that unit.
 * - ensemble -> GAD, SG, Artistic Coord, or assigned ensemble members / ensemble_only.
 */
export function canAccessAnnouncement(
  ctx: AuthzContext,
  ann: { audienceType: string; unitId: number | null },
): boolean {
  if (isExecutive(ctx.actor)) return true;
  if (ann.audienceType === 'organization') return true;
  if (ann.audienceType === 'executive_board') {
    return isExecutiveBoardMember(ctx.actor, ctx.snapshot);
  }
  if (ann.audienceType === 'ensemble') {
    return (
      ctx.actor.globalRole === 'ensemble_only' ||
      isArtisticCoordinator(ctx) ||
      ctx.ensembleAssignments.length > 0
    );
  }
  if (ann.audienceType === 'unit' && ann.unitId !== null) {
    return canAccessUnitWorkspace(ctx, ann.unitId);
  }
  return false;
}

export function canPublishAnnouncement(
  ctx: AuthzContext,
  audienceType: string,
  unitId: number | null,
): ValidationResult {
  if (isExecutive(ctx.actor)) return { allowed: true };
  if (audienceType === 'organization' || audienceType === 'executive_board') {
    return {
      allowed: false,
      reason: 'Kurum geneli ve Yürütme Kurulu duyuruları yalnızca Genel Sanat Yönetmeni veya Genel Sekreter tarafından yayınlanabilir.',
    };
  }
  if (audienceType === 'ensemble') {
    if (isArtisticCoordinator(ctx)) return { allowed: true };
    return {
      allowed: false,
      reason: 'Ensemble duyuruları yalnızca Sanat Yönetimi tarafından yayınlanabilir.',
    };
  }
  if (audienceType === 'unit' && unitId !== null) {
    const eff = getEffectiveUnitPermissions(ctx.actor, unitId, ctx.snapshot);
    if (eff.isCoordinator || eff.permissions.has('publish_announcements')) {
      return { allowed: true };
    }
  }
  return {
    allowed: false,
    reason: 'Bu hedef kitleye duyuru yayınlama yetkiniz bulunmamaktadır.',
  };
}

/**
 * Calendar events:
 */
export function canAccessCalendarEvent(
  ctx: AuthzContext,
  ev: { scope: string; unitId: number | null; creatorId: number },
): boolean {
  if (isExecutive(ctx.actor)) return true;
  if (ev.creatorId === ctx.actor.id) return true;
  if (ctx.actor.globalRole === 'advisory_board') {
    return ev.scope === 'organization';
  }
  if (ev.scope === 'organization' || ev.scope === 'project') return true;
  if (ev.scope === 'executive') {
    return isExecutiveBoardMember(ctx.actor, ctx.snapshot);
  }
  if (ev.scope === 'personal') {
    return ev.creatorId === ctx.actor.id;
  }
  if (ev.scope === 'ensemble') {
    return (
      ctx.actor.globalRole === 'ensemble_only' ||
      isArtisticCoordinator(ctx) ||
      ctx.ensembleAssignments.length > 0
    );
  }
  if (ev.scope === 'unit' && ev.unitId !== null) {
    return canAccessUnitWorkspace(ctx, ev.unitId);
  }
  return false;
}

/**
 * Documents:
 * - organization -> everyone except external_collaborator (unless uploaded by them).
 * - executive -> GAD, SG, active Unit Coordinators.
 * - unit -> GAD, SG, or members/officers of that unit.
 * - ensemble -> GAD, SG, Artistic Coord, or assigned ensemble members.
 */
export function canAccessDocument(
  ctx: AuthzContext,
  doc: { accessLevel: string; unitId: number | null; uploadedBy: number },
): boolean {
  if (isExecutive(ctx.actor)) return true;
  if (doc.uploadedBy === ctx.actor.id) return true;

  if (doc.accessLevel === 'organization') {
    return ctx.actor.globalRole !== 'external_collaborator';
  }
  if (doc.accessLevel === 'executive') {
    return isExecutiveBoardMember(ctx.actor, ctx.snapshot);
  }
  if (doc.accessLevel === 'ensemble') {
    return (
      ctx.actor.globalRole === 'ensemble_only' ||
      isArtisticCoordinator(ctx) ||
      ctx.ensembleAssignments.length > 0
    );
  }
  if (doc.accessLevel === 'unit' && doc.unitId !== null) {
    return canAccessUnitWorkspace(ctx, doc.unitId);
  }
  return false;
}

export function canUploadDocument(
  ctx: AuthzContext,
  accessLevel: string,
  unitId: number | null,
): ValidationResult {
  if (isExecutive(ctx.actor)) return { allowed: true };
  if (accessLevel === 'executive') {
    return {
      allowed: false,
      reason: 'Yürütme Kurulu belgeleri yalnızca Genel Sanat Yönetmeni veya Genel Sekreter tarafından yüklenebilir.',
    };
  }
  if (accessLevel === 'ensemble') {
    const canEnsemble =
      isArtisticCoordinator(ctx) ||
      ctx.ensembleAssignments.some((a) => ['conductor', 'librarian', 'coordinator'].includes(a.ensembleRole));
    return canEnsemble
      ? { allowed: true }
      : { allowed: false, reason: 'Ensemble belgesi yükleme yetkiniz bulunmamaktadır.' };
  }
  if (unitId !== null) {
    const eff = getEffectiveUnitPermissions(ctx.actor, unitId, ctx.snapshot);
    if (eff.isCoordinator || eff.permissions.has('upload_documents')) {
      return { allowed: true };
    }
    return { allowed: false, reason: 'Bu birime belge yükleme yetkiniz bulunmamaktadır.' };
  }
  if (ctx.snapshot.activeCoordinators.some((c) => c.userId === ctx.actor.id)) {
    return { allowed: true };
  }
  return { allowed: false, reason: 'Kurum geneli belge yükleme yetkiniz bulunmamaktadır.' };
}

/**
 * Ensemble Consensus production & score write/review permissions:
 */
export function canAccessEnsembleProduction(ctx: AuthzContext, productionId: number): boolean {
  if (ctx.actor.globalRole === 'general_artistic_director') return true;
  if (isArtisticCoordinator(ctx)) return true;
  return ctx.ensembleAssignments.some((a) => a.productionId === productionId);
}

export function canUploadEnsembleScore(ctx: AuthzContext, productionId: number): ValidationResult {
  if (ctx.actor.globalRole === 'general_artistic_director' || isArtisticCoordinator(ctx)) {
    return { allowed: true };
  }
  const hasUploadRole = ctx.ensembleAssignments.some(
    (a) =>
      a.productionId === productionId &&
      ['composer', 'conductor', 'librarian', 'coordinator'].includes(a.ensembleRole),
  );
  if (hasUploadRole) return { allowed: true };
  return {
    allowed: false,
    reason: 'Nota yükleme yetkisi yalnızca besteci, şef, kütüphaneci, Sanat Koordinatörü ve Genel Sanat Yönetmenine aittir.',
  };
}

export function canManageEnsembleScoreStatus(ctx: AuthzContext, productionId: number): ValidationResult {
  if (ctx.actor.globalRole === 'general_artistic_director' || isArtisticCoordinator(ctx)) {
    return { allowed: true };
  }
  const canReview = ctx.ensembleAssignments.some(
    (a) =>
      a.productionId === productionId &&
      ['conductor', 'librarian', 'coordinator'].includes(a.ensembleRole),
  );
  if (canReview) return { allowed: true };
  return {
    allowed: false,
    reason: 'Nota onay ve Braille durumunu değiştirme yetkisi yalnızca şef, nota kütüphanecisi ve sanat yönetimine aittir.',
  };
}

export function checkEnsembleScoreRead(
  ctx: AuthzContext,
  score: {
    productionId: number;
    accessScope: 'full_score' | 'part' | 'audio_ref' | 'program_note';
    partName: string;
    uploadedBy: number;
  },
): ValidationResult {
  return canAccessScoreAsset({
    actor: ctx.actor,
    isArtisticUnitCoordinator: isArtisticCoordinator(ctx),
    assignments: ctx.ensembleAssignments,
    score,
  });
}

/**
 * CMP Connect Channel Access:
 * - organization / announcements -> all active institutional users (external_collaborator only if explicitly added)
 * - executive -> GAD, SG, active Unit Coordinators
 * - unit -> GAD, SG, or unit members/officers
 * - ensemble -> GAD, SG, Artistic Coord, or assigned ensemble members
 * - project / event -> GAD, SG, unit members of owning unit, or explicit channel members
 */
export function canAccessChannel(
  ctx: AuthzContext,
  channel: {
    channelType: ChannelType;
    unitId: number | null;
    productionId: number | null;
    explicitMemberIds?: Set<number>;
  },
): boolean {
  if (isExecutive(ctx.actor)) return true;
  if (channel.explicitMemberIds?.has(ctx.actor.id)) return true;

  if (channel.channelType === 'organization' || channel.channelType === 'announcements') {
    return ctx.actor.globalRole !== 'external_collaborator';
  }
  if (channel.channelType === 'executive') {
    return isExecutiveBoardMember(ctx.actor, ctx.snapshot);
  }
  if (channel.channelType === 'unit' && channel.unitId !== null) {
    return canAccessUnitWorkspace(ctx, channel.unitId);
  }
  if (channel.channelType === 'ensemble') {
    if (isArtisticCoordinator(ctx)) return true;
    if (channel.productionId !== null) {
      return ctx.ensembleAssignments.some((a) => a.productionId === channel.productionId);
    }
    return ctx.actor.globalRole === 'ensemble_only' || ctx.ensembleAssignments.length > 0;
  }
  if ((channel.channelType === 'project' || channel.channelType === 'event') && channel.unitId !== null) {
    return canAccessUnitWorkspace(ctx, channel.unitId);
  }
  return false;
}

/**
 * Unit Mailbox Access:
 * - GAD & SG: all institutional mailboxes
 * - Unit Coordinator / Responsible / Members of that unit: own unit mailbox
 */
export function canAccessUnitMailbox(ctx: AuthzContext, unitId: number | null): boolean {
  if (isExecutive(ctx.actor)) return true;
  if (unitId === null) return false;
  return canAccessUnitWorkspace(ctx, unitId);
}

/**
 * Organization & Personnel Diagrams (Organizasyon Şeması & Teşkilat Şeması):
 * Strictly restricted to General Artistic Director (GAD) and active İnsan Kaynakları Coordinator ONLY.
 * Even Secretary General and other unit coordinators are excluded per institutional rule.
 */
export function canManageOrgDiagrams(ctx: AuthzContext): boolean {
  if (ctx.actor.globalRole === 'general_artistic_director') return true;
  if (ctx.hrUnitId && isUnitCoordinator(ctx.actor.id, ctx.hrUnitId, ctx.snapshot)) {
    return true;
  }
  return false;
}

/**
 * External Artist & Composer Portal isolation helper:
 * External collaborators/artists can ONLY access /api/artist-portal/* and their own assigned records.
 */
export function isExternalArtistOnly(ctx: AuthzContext): boolean {
  return ctx.actor.globalRole === 'external_collaborator';
}

export function canManageArtistPortal(ctx: AuthzContext): boolean {
  if (ctx.actor.globalRole === 'advisory_board' || ctx.actor.globalRole === 'external_collaborator') {
    return false;
  }
  if (isExecutive(ctx.actor)) return true;
  if (isArtisticCoordinator(ctx)) return true;
  if (ctx.artisticUnitId && canAccessUnitWorkspace(ctx, ctx.artisticUnitId)) return true;
  return false;
}

/**
 * Stage 10C — Financial, Budget & Resource Visibility/Management:
 * Sensitive institutional finance records are strictly blocked from regular volunteers/members,
 * Advisory Board, and External Collaborators.
 * - Executives (GAD & SG) and active coordinators of designated finance/project/resource units can manage.
 * - Active unit coordinators can view budget summaries scoped to their own unit's projects/events.
 */
export function canManageFinancialRecords(ctx: AuthzContext, financeUnitIds: number[] = []): boolean {
  if (ctx.actor.globalRole === 'advisory_board' || ctx.actor.globalRole === 'external_collaborator') {
    return false;
  }
  if (isExecutive(ctx.actor)) return true;
  if (financeUnitIds.length > 0) {
    return financeUnitIds.some((uid) => isUnitCoordinator(ctx.actor.id, uid, ctx.snapshot));
  }
  return false;
}

export function canViewFinancialRecords(
  ctx: AuthzContext,
  options?: { financeUnitIds?: number[]; scopedUnitId?: number | null },
): boolean {
  if (ctx.actor.globalRole === 'advisory_board' || ctx.actor.globalRole === 'external_collaborator') {
    return false;
  }
  if (canManageFinancialRecords(ctx, options?.financeUnitIds)) return true;
  if (options?.scopedUnitId && isUnitCoordinator(ctx.actor.id, options.scopedUnitId, ctx.snapshot)) {
    return true;
  }
  return false;
}

/**
 * Stage 10D — Sustainable Volunteer Capacity & Unit Workload:
 * Accessible to Executives, HR unit members/officers, and active Unit Coordinators/Responsibles
 * for balancing workload without exposing sensitive personal contact data.
 */
export function canViewHrCapacity(ctx: AuthzContext, targetUnitId?: number | null): boolean {
  if (ctx.actor.globalRole === 'advisory_board' || ctx.actor.globalRole === 'external_collaborator') {
    return false;
  }
  if (isExecutive(ctx.actor) || canAccessHrRecords(ctx)) return true;
  if (targetUnitId) {
    return (
      isUnitCoordinator(ctx.actor.id, targetUnitId, ctx.snapshot) ||
      ctx.snapshot.activeResponsibles.some((r) => r.unitId === targetUnitId && r.userId === ctx.actor.id)
    );
  }
  return (
    ctx.snapshot.activeCoordinators.some((c) => c.userId === ctx.actor.id) ||
    ctx.snapshot.activeResponsibles.some((r) => r.userId === ctx.actor.id)
  );
}

/**
 * Stage 10E — Event & Project Impact Reporting:
 * Units view & record their own unit's impact reports; GS & GAD see institution-wide summaries.
 */
export function canManageImpactReport(ctx: AuthzContext, unitId: number | null): boolean {
  if (ctx.actor.globalRole === 'advisory_board' || ctx.actor.globalRole === 'external_collaborator') {
    return false;
  }
  if (isExecutive(ctx.actor)) return true;
  if (unitId !== null) {
    const eff = getEffectiveUnitPermissions(ctx.actor, unitId, ctx.snapshot);
    return eff.isCoordinator || eff.isResponsible;
  }
  return false;
}

/**
 * Stage 10F — Unified Artistic Production Chain:
 * Preserves Advisory Board & External Collaborator isolation while uniting Artistic, Ensemble,
 * Production, and Executive coordination.
 */
export function canAccessArtisticPipeline(ctx: AuthzContext): boolean {
  if (ctx.actor.globalRole === 'advisory_board' || ctx.actor.globalRole === 'external_collaborator') {
    return false;
  }
  if (isExecutive(ctx.actor)) return true;
  if (isArtisticCoordinator(ctx)) return true;
  if (ctx.artisticUnitId && canAccessUnitWorkspace(ctx, ctx.artisticUnitId)) return true;
  if (ctx.snapshot.activeCoordinators.some((c) => c.userId === ctx.actor.id)) return true;
  if (ctx.ensembleAssignments.length > 0) return true;
  return false;
}

/**
 * CMP OS v4.0.0 — Multi-Entity, Legal Counsel & Delegated Mailbox Authorization
 *
 * Single user identity can hold roles across multiple entities (`entity_memberships`),
 * while membership in one entity NEVER grants automatic access to another entity.
 */
export interface EntityMembershipLite {
  entitySlug: string;
  roleKey: string;
  status: string;
}

export interface MailboxDelegationLite {
  mailboxEmail: string;
  delegateUserId: number;
  canRead: boolean;
  canDraft: boolean;
  canSend: boolean;
  isActive: boolean;
}

export type LegalScope = 'parantez_legal' | 'cmp_legal';

export function hasEntityRole(
  memberships: EntityMembershipLite[],
  entitySlug: string,
  allowedRoles?: string[],
): boolean {
  return memberships.some(
    (m) =>
      m.status === 'active' &&
      m.entitySlug === entitySlug &&
      (!allowedRoles || allowedRoles.includes(m.roleKey)),
  );
}

/**
 * Founder (GAD) has institutional oversight across entities; Secretary General coordinates CMP & Parantez founding;
 * non-executives ONLY access Parantez if they hold an active membership on `parantez`.
 */
export function canAccessParantez(
  actor: GovernanceActor,
  memberships: EntityMembershipLite[],
): boolean {
  if (actor.globalRole === 'general_artistic_director' || actor.globalRole === 'secretary_general') {
    return true;
  }
  if (actor.globalRole === 'advisory_board') return false;
  return hasEntityRole(memberships, 'parantez', [
    'founder',
    'board_member',
    'audit_board',
    'founding_member',
    'member',
    'general_assembly',
    'legal_counsel_parantez',
  ]);
}

export function canManageParantez(
  actor: GovernanceActor,
  memberships: EntityMembershipLite[],
): boolean {
  if (actor.globalRole === 'general_artistic_director' || actor.globalRole === 'secretary_general') {
    return true;
  }
  if (actor.globalRole === 'advisory_board') return false;
  return hasEntityRole(memberships, 'parantez', ['founder', 'board_member', 'founding_member']);
}

export function canAccessVenture(
  actor: GovernanceActor,
  ventureSlug: string,
  memberships: EntityMembershipLite[],
): boolean {
  if (actor.globalRole === 'general_artistic_director') return true;
  if (actor.globalRole === 'advisory_board') return false;
  // CMP OS v4.1: Secretary General does NOT implicitly access all/new ventures;
  // explicit active entity_memberships (e.g. SanatSahnede, OyunEkipman.com) are required.
  return hasEntityRole(memberships, ventureSlug, [
    'founder',
    'lead',
    'operations',
    'project',
    'member',
    'finance',
    'advisor',
  ]);
}

export function canManageVenture(
  actor: GovernanceActor,
  ventureSlug: string,
  memberships: EntityMembershipLite[],
): boolean {
  if (actor.globalRole === 'general_artistic_director') return true;
  if (actor.globalRole === 'advisory_board') return false;
  return hasEntityRole(memberships, ventureSlug, ['founder', 'lead', 'operations']);
}

export function canAssignVentureRole(
  actor: GovernanceActor,
  targetRoleKey: string,
  ventureSlug: string,
  memberships: EntityMembershipLite[],
): ValidationResult {
  if (actor.globalRole === 'general_artistic_director') return { allowed: true };
  const cleanRole = String(targetRoleKey || '').trim().toLowerCase();
  if (cleanRole === 'founder') {
    return {
      allowed: false,
      reason: 'Kurucu (founder) yetkisi yalnızca Kurucu / Genel Sanat Yönetmeni tarafından atanabilir.',
    };
  }
  if (!hasEntityRole(memberships, ventureSlug, ['founder', 'lead'])) {
    return {
      allowed: false,
      reason: 'Bu girişimde ekip üyesi ve rol atama yetkisi yalnızca Kurucu ve Girişim Liderine aittir.',
    };
  }
  return { allowed: true };
}

export type UnitAction =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'assign'
  | 'publish'
  | 'approve'
  | 'delegate'
  | 'report';

/**
 * CMP OS v4.1 — Action-Based Server-Side Unit Permission Matrix:
 * Plain unit membership (`isMember`) grants `view` and `report` (own progress/feedback),
 * and NEVER automatically grants official publish, project/event mutation, management meeting creation,
 * task assignment to others, or delegation powers.
 */
export function canPerformUnitAction(
  ctx: AuthzContext,
  unitId: number | null,
  action: UnitAction,
): ValidationResult {
  if (ctx.actor.globalRole === 'advisory_board' || ctx.actor.globalRole === 'external_collaborator') {
    return { allowed: false, reason: 'Bu birim işlemine erişim yetkiniz bulunmamaktadır.' };
  }
  if (isExecutive(ctx.actor)) {
    return { allowed: true };
  }
  if (unitId === null) {
    return { allowed: false, reason: 'Kurum geneli bu işlem yalnızca üst yönetim tarafından yapılabilir.' };
  }
  const eff = getEffectiveUnitPermissions(ctx.actor, unitId, ctx.snapshot);
  if (eff.isCoordinator) {
    return { allowed: true };
  }
  if (action === 'view') {
    return eff.isMember || eff.isResponsible
      ? { allowed: true }
      : { allowed: false, reason: 'Bu birimi görüntüleme yetkiniz bulunmamaktadır.' };
  }
  if (action === 'report') {
    return eff.isMember || eff.isResponsible
      ? { allowed: true }
      : { allowed: false, reason: 'Bu birime geri bildirim/rapor gönderme yetkiniz bulunmamaktadır.' };
  }
  if (eff.isResponsible) {
    const permMap: Partial<Record<UnitAction, DelegatedPermissionKey[]>> = {
      create: ['create_tasks', 'create_calendar', 'create_meetings'],
      edit: ['edit_tasks', 'edit_minutes'],
      assign: ['assign_tasks'],
      publish: ['publish_announcements'],
      report: ['prepare_reports'],
    };
    const required = permMap[action] || [];
    if (required.some((k) => eff.permissions.has(k))) {
      return { allowed: true };
    }
  }
  return {
    allowed: false,
    reason:
      action === 'publish'
        ? 'Resmi duyuru veya yayın işlemi yalnızca Birim Koordinatörü, yetkili Sorumlu veya Yürütme tarafından yapılabilir.'
        : 'Bu yönetim veya düzenleme işlemi için birim yetkiniz bulunmamaktadır.',
  };
}

export interface LandingExperience {
  dashboardPersona:
    | 'general_artistic_director'
    | 'secretary_general'
    | 'unit_coordinator'
    | 'unit_responsible'
    | 'unit_member'
    | 'executive_board_member'
    | 'ensemble_member'
    | 'advisory_board'
    | 'external_artist'
    | 'legal_counsel'
    | 'venture_lead'
    | 'venture_member';
  defaultRoute: string;
  isExternalArtist: boolean;
  legalScopes: LegalScope[];
  accessibleVentureSlugs: string[];
}

/**
 * CMP OS v4.1 — Entity-First Post-Login Routing Resolver:
 * Prevents Legal Counsels (`legal_counsel_parantez`, `legal_counsel_cmp`) and Venture/Parantez
 * specialists from ever being misrouted into the External Artist Portal.
 */
export function resolveUserLandingExperience(
  ctx: AuthzContext,
  memberships: EntityMembershipLite[],
  allVentureSlugs: string[] = ['sanatsahnede', 'oyunekipman'],
): LandingExperience {
  const activeMemberships = memberships.filter((m) => m.status === 'active');
  const legalScopes: LegalScope[] = [];
  if (canAccessLegalScope(ctx.actor, 'parantez_legal', activeMemberships)) legalScopes.push('parantez_legal');
  if (canAccessLegalScope(ctx.actor, 'cmp_legal', activeMemberships)) legalScopes.push('cmp_legal');

  const ventureMemberships = activeMemberships.filter(
    (m) => m.entitySlug !== 'cmp' && m.entitySlug !== 'parantez',
  );
  const accessibleVentureSlugs = allVentureSlugs.filter((slug) =>
    canAccessVenture(ctx.actor, slug, activeMemberships),
  );
  for (const vm of ventureMemberships) {
    if (!accessibleVentureSlugs.includes(vm.entitySlug)) {
      accessibleVentureSlugs.push(vm.entitySlug);
    }
  }

  const role = ctx.actor.globalRole;
  const isCoord = ctx.snapshot.activeCoordinators.some((c) => c.userId === ctx.actor.id);
  const isResp = ctx.snapshot.activeResponsibles.some((r) => r.userId === ctx.actor.id);
  const isUnitMem = getUserUnitIds(ctx.actor.id, ctx.snapshot).size > 0;
  const isAppointedBoard = Boolean(
    ctx.snapshot.executiveBoardMembers?.some((m) => m.userId === ctx.actor.id),
  );

  // 1. Executives
  if (role === 'general_artistic_director') {
    return {
      dashboardPersona: 'general_artistic_director',
      defaultRoute: '/dashboard',
      isExternalArtist: false,
      legalScopes,
      accessibleVentureSlugs,
    };
  }
  if (role === 'secretary_general') {
    return {
      dashboardPersona: 'secretary_general',
      defaultRoute: '/dashboard',
      isExternalArtist: false,
      legalScopes,
      accessibleVentureSlugs,
    };
  }

  // 2. Specialized external/entity roles checked BEFORE Artist Portal fallback!
  const hasLegalCounselRole = activeMemberships.some(
    (m) => m.roleKey === 'legal_counsel_parantez' || m.roleKey === 'legal_counsel_cmp',
  );
  if (hasLegalCounselRole && !isCoord && !isUnitMem) {
    return {
      dashboardPersona: 'legal_counsel',
      defaultRoute: '/legal',
      isExternalArtist: false,
      legalScopes,
      accessibleVentureSlugs,
    };
  }

  if (role === 'external_collaborator') {
    if (ventureMemberships.length > 0) {
      const isLead = ventureMemberships.some((m) => m.roleKey === 'founder' || m.roleKey === 'lead');
      return {
        dashboardPersona: isLead ? 'venture_lead' : 'venture_member',
        defaultRoute: '/ventures',
        isExternalArtist: false,
        legalScopes,
        accessibleVentureSlugs,
      };
    }
    if (activeMemberships.some((m) => m.entitySlug === 'parantez')) {
      return {
        dashboardPersona: 'unit_member',
        defaultRoute: '/parantez',
        isExternalArtist: false,
        legalScopes,
        accessibleVentureSlugs,
      };
    }
    return {
      dashboardPersona: 'external_artist',
      defaultRoute: '/artist-portal',
      isExternalArtist: true,
      legalScopes,
      accessibleVentureSlugs,
    };
  }

  // 3. Internal institutional personas
  if (role === 'advisory_board') {
    return {
      dashboardPersona: 'advisory_board',
      defaultRoute: '/dashboard',
      isExternalArtist: false,
      legalScopes,
      accessibleVentureSlugs,
    };
  }
  if (role === 'ensemble_only') {
    return {
      dashboardPersona: 'ensemble_member',
      defaultRoute: '/dashboard',
      isExternalArtist: false,
      legalScopes,
      accessibleVentureSlugs,
    };
  }
  if (isCoord) {
    return {
      dashboardPersona: 'unit_coordinator',
      defaultRoute: '/dashboard',
      isExternalArtist: false,
      legalScopes,
      accessibleVentureSlugs,
    };
  }
  if (isResp) {
    return {
      dashboardPersona: 'unit_responsible',
      defaultRoute: '/dashboard',
      isExternalArtist: false,
      legalScopes,
      accessibleVentureSlugs,
    };
  }
  if (isAppointedBoard) {
    return {
      dashboardPersona: 'executive_board_member',
      defaultRoute: '/dashboard',
      isExternalArtist: false,
      legalScopes,
      accessibleVentureSlugs,
    };
  }
  if (!isUnitMem && ventureMemberships.length > 0) {
    const isLead = ventureMemberships.some((m) => m.roleKey === 'founder' || m.roleKey === 'lead');
    return {
      dashboardPersona: isLead ? 'venture_lead' : 'venture_member',
      defaultRoute: '/ventures',
      isExternalArtist: false,
      legalScopes,
      accessibleVentureSlugs,
    };
  }
  return {
    dashboardPersona: 'unit_member',
    defaultRoute: '/dashboard',
    isExternalArtist: false,
    legalScopes,
    accessibleVentureSlugs,
  };
}

/**
 * Strict Cross-Counsel Isolation:
 * - `parantez_legal` -> Founder (GAD), SG, or explicitly assigned `legal_counsel_parantez` on `parantez`.
 * - `cmp_legal` -> Founder (GAD), SG, or explicitly assigned `legal_counsel_cmp` on `cmp`.
 * - A counsel assigned to `parantez_legal` receives 403 on `cmp_legal` and vice-versa.
 * - Advisory Board & regular CMP members receive 403.
 */
export function canAccessLegalScope(
  actor: GovernanceActor,
  scope: LegalScope,
  memberships: EntityMembershipLite[],
): boolean {
  if (actor.globalRole === 'advisory_board') return false;
  if (actor.globalRole === 'general_artistic_director' || actor.globalRole === 'secretary_general') {
    return true;
  }
  if (scope === 'parantez_legal') {
    return hasEntityRole(memberships, 'parantez', ['legal_counsel_parantez']);
  }
  if (scope === 'cmp_legal') {
    return hasEntityRole(memberships, 'cmp', ['legal_counsel_cmp']);
  }
  return false;
}

export function canAccessSgDesk(actor: GovernanceActor): boolean {
  return (
    actor.globalRole === 'secretary_general' ||
    actor.globalRole === 'general_artistic_director'
  );
}

/**
 * Strict Delegated Mailbox Access:
 * - Founder (GAD) accesses `efe.ozkan@cagdasmuzik.com` and institutional mailboxes.
 * - Secretary General accesses `pinar.azizoglu@cagdasmuzik.com`, plus `efe.ozkan@cagdasmuzik.com`
 *   (or another mailbox) ONLY when explicitly granted via `mailbox_delegations`.
 * - Unit coordinators/members ONLY access their own assigned unit mailbox(es) or explicitly delegated mailboxes.
 */
export function canAccessMailboxEmail(params: {
  actor: GovernanceActor & { email?: string };
  mailboxEmail: string;
  ownUnitMailboxEmails: string[];
  activeDelegations: MailboxDelegationLite[];
  intent?: 'read' | 'draft' | 'send';
}): boolean {
  const email = params.mailboxEmail.trim().toLowerCase();
  const intent = params.intent || 'read';
  if (!email) return false;
  if (params.actor.globalRole === 'advisory_board' || params.actor.globalRole === 'external_collaborator') {
    return false;
  }
  if (params.actor.globalRole === 'general_artistic_director') {
    return true;
  }
  if (params.actor.email && email === params.actor.email.trim().toLowerCase()) {
    return true;
  }
  if (
    params.actor.globalRole === 'secretary_general' &&
    (email === 'pinar.azizoglu@cagdasmuzik.com' || email === 'sekreterya@cagdasmuzik.com')
  ) {
    return true;
  }
  const normalizedOwn = params.ownUnitMailboxEmails.map((e) => e.trim().toLowerCase());
  if (normalizedOwn.includes(email)) {
    return true;
  }
  const delegation = params.activeDelegations.find(
    (d) =>
      d.isActive &&
      d.delegateUserId === params.actor.id &&
      d.mailboxEmail.trim().toLowerCase() === email,
  );
  if (!delegation) return false;
  if (intent === 'send') return delegation.canSend;
  if (intent === 'draft') return delegation.canDraft;
  return delegation.canRead;
}



