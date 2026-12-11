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

export function canAccessUnitWorkspace(ctx: AuthzContext, unitId: number): boolean {
  if (isExecutive(ctx.actor)) return true;
  if (ctx.actor.globalRole === 'advisory_board' && unitId === ctx.artisticUnitId) {
    return true;
  }
  const eff = getEffectiveUnitPermissions(ctx.actor, unitId, ctx.snapshot);
  return eff.isMember || eff.isCoordinator || eff.isResponsible;
}

/**
 * Confidential HR records (volunteer applications, personal emails, onboarding notes):
 * Restricted to GAD, Secretary General, and active members/officers of İnsan Kaynakları unit.
 */
export function canAccessHrRecords(ctx: AuthzContext): boolean {
  if (isExecutive(ctx.actor)) return true;
  if (!ctx.hrUnitId) return false;
  const eff = getEffectiveUnitPermissions(ctx.actor, ctx.hrUnitId, ctx.snapshot);
  return eff.isCoordinator || eff.isResponsible || eff.isMember;
}

/**
 * User lifecycle management (direct user creation, invitations, user deletion/deactivation):
 * Authorized for General Artistic Director, Secretary General,
 * active İnsan Kaynakları Coordinator, and active İnsan Kaynakları Unit Responsible.
 */
export function canManageUsers(ctx: AuthzContext): boolean {
  if (isExecutive(ctx.actor)) return true;
  if (!ctx.hrUnitId) return false;
  const isHrCoord = ctx.snapshot.activeCoordinators.some(
    (c) => c.unitId === ctx.hrUnitId && c.userId === ctx.actor.id,
  );
  if (isHrCoord) return true;
  const isHrResp = ctx.snapshot.activeResponsibles.some(
    (r) => r.unitId === ctx.hrUnitId && r.userId === ctx.actor.id,
  );
  return isHrResp;
}

export function canCreateUserWithRole(ctx: AuthzContext, targetRole: GlobalRole): ValidationResult {
  if (!canManageUsers(ctx)) {
    return {
      allowed: false,
      reason:
        'Yeni kullanıcı oluşturma yetkisi yalnızca Genel Sanat Yönetmeni, Genel Sekreter ve İnsan Kaynakları Birim Koordinatörü / Sorumlusuna aittir.',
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
        'Kullanıcı silme yetkisi yalnızca Genel Sanat Yönetmeni, Genel Sekreter ve İnsan Kaynakları Birim Koordinatörü / Sorumlusuna aittir.',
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
        'Kullanıcı yaşam döngüsü ve profil yönetimi yalnızca Genel Sanat Yönetmeni, Genel Sekreter ve İnsan Kaynakları Birim Koordinatörü / Sorumlusuna aittir.',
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
    return ctx.snapshot.activeCoordinators.some((c) => c.userId === ctx.actor.id);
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
  if (canAccessExecutiveBoard(ctx.actor)) return true;
  if (ctx.snapshot.activeCoordinators.some((c) => c.userId === ctx.actor.id)) return true;
  if (resolution.responsibleUserId === ctx.actor.id) return true;
  return false;
}

/**
 * Approvals: GAD, SG, requester, or Coordinator of the submitting unit.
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
    return ctx.snapshot.activeCoordinators.some((c) => c.userId === ctx.actor.id);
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
  if (ev.scope === 'organization' || ev.scope === 'project') return true;
  if (ev.scope === 'executive') {
    return ctx.snapshot.activeCoordinators.some((c) => c.userId === ctx.actor.id);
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
    return ctx.snapshot.activeCoordinators.some((c) => c.userId === ctx.actor.id);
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
    return ctx.snapshot.activeCoordinators.some((c) => c.userId === ctx.actor.id);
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
  if (isExecutive(ctx.actor)) return true;
  if (isArtisticCoordinator(ctx)) return true;
  if (ctx.artisticUnitId && canAccessUnitWorkspace(ctx, ctx.artisticUnitId)) return true;
  return false;
}

