import type {
  DelegatedPermissionKey,
  EnsembleRole,
  GlobalRole,
  GovernanceSnapshot,
} from './types.ts';
import { ALL_DELEGATED_PERMISSIONS } from './types.ts';

export interface GovernanceActor {
  id: number;
  globalRole: GlobalRole;
}

export interface ValidationResult {
  allowed: boolean;
  reason?: string;
}

const VALID_DELEGATED_KEYS = new Set<string>(ALL_DELEGATED_PERMISSIONS.map((p) => p.key));

/**
 * Only the General Artistic Director may appoint or replace Unit Coordinators.
 */
export function canAppointCoordinator(actor: GovernanceActor): ValidationResult {
  if (actor.globalRole === 'general_artistic_director') {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: 'Birim koordinatörü atama veya değiştirme yetkisi yalnızca Genel Sanat Yönetmenine aittir.',
  };
}

/**
 * Enforces:
 * - Maximum one active coordinator per unit (handled via replace-or-reject policy).
 * - Per CMP OS Stage 1A organizational model, a user MAY be active coordinator
 *   of one or more units simultaneously.
 */
export function validateCoordinatorAppointment(
  snapshot: GovernanceSnapshot,
  targetUnitId: number,
  candidateUserId: number,
  allowReplaceExistingForUnit = true,
): ValidationResult {
  const existingForUnit = snapshot.activeCoordinators.find(
    (c) => c.unitId === targetUnitId && c.userId !== candidateUserId,
  );
  if (existingForUnit && !allowReplaceExistingForUnit) {
    return {
      allowed: false,
      reason: 'Bu koordinatörlükte zaten aktif bir birim koordinatörü bulunmaktadır.',
    };
  }

  return { allowed: true };
}

/**
 * A Unit Coordinator may appoint/replace the Unit Responsible ONLY within their own unit.
 * The General Artistic Director may also appoint/replace a Unit Responsible for governance continuity.
 * A Unit Responsible cannot appoint or replace themselves or alter another unit.
 */
export function canAppointResponsible(
  actor: GovernanceActor,
  targetUnitId: number,
  snapshot: GovernanceSnapshot,
): ValidationResult {
  if (actor.globalRole === 'general_artistic_director') {
    return { allowed: true };
  }

  const isUnitCoordinator = snapshot.activeCoordinators.some(
    (c) => c.unitId === targetUnitId && c.userId === actor.id,
  );

  if (isUnitCoordinator) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: 'Birim sorumlusu yalnızca ilgili birimin aktif koordinatörü veya Genel Sanat Yönetmeni tarafından atanabilir.',
  };
}

/**
 * Enforces:
 * - Maximum one active responsible per unit (if allowReplaceExistingForUnit is false, rejects).
 * - A user MAY hold Unit Responsible office in multiple units simultaneously.
 */
export function validateResponsibleAppointment(
  snapshot: GovernanceSnapshot,
  targetUnitId: number,
  candidateUserId: number,
  allowReplaceExistingForUnit = true,
): ValidationResult {
  const existingForUnit = snapshot.activeResponsibles.find(
    (r) => r.unitId === targetUnitId && r.userId !== candidateUserId,
  );
  if (existingForUnit && !allowReplaceExistingForUnit) {
    return {
      allowed: false,
      reason: 'Her aktif birimde yalnızca bir adet aktif birim sorumlusu bulunabilir.',
    };
  }
  // Multi-unit responsible is explicitly valid per institutional constitution §8.6
  return { allowed: true };
}

/**
 * Unit Coordinator (for own unit) or General Artistic Director may configure delegated permissions.
 * A Unit Responsible CANNOT grant themselves extra permissions or alter coordinator rights.
 */
export function canConfigureDelegatedPermissions(
  actor: GovernanceActor,
  targetUnitId: number,
  snapshot: GovernanceSnapshot,
  requestedPermissions: string[],
): ValidationResult {
  const auth = canAppointResponsible(actor, targetUnitId, snapshot);
  if (!auth.allowed) {
    return {
      allowed: false,
      reason: 'Devredilen birim yetkileri yalnızca ilgili birim koordinatörü veya Genel Sanat Yönetmeni tarafından düzenlenebilir.',
    };
  }

  for (const perm of requestedPermissions) {
    if (!VALID_DELEGATED_KEYS.has(perm)) {
      return {
        allowed: false,
        reason: `Geçersiz yetki anahtarı: ${perm}`,
      };
    }
  }

  return { allowed: true };
}

/**
 * Prevents privilege escalation:
 * - Only General Artistic Director may assign or change global roles (including appointing Secretary General).
 * - Secretary General CANNOT promote themselves or modify the General Artistic Director's role.
 */
export function canModifyGlobalRole(
  actor: GovernanceActor,
  targetUser: { id: number; globalRole: GlobalRole },
  newRole: GlobalRole,
): ValidationResult {
  if (actor.globalRole !== 'general_artistic_director') {
    return {
      allowed: false,
      reason: 'Kurumsal üst düzey rol değişiklikleri yalnızca Genel Sanat Yönetmeni tarafından yapılabilir.',
    };
  }

  if (targetUser.id === actor.id && newRole !== 'general_artistic_director') {
    return {
      allowed: false,
      reason: 'Genel Sanat Yönetmeni kendi yetkisini doğrudan kaldıramaz; önce devir prosedürü uygulanmalıdır.',
    };
  }

  return { allowed: true };
}

/**
 * Computes effective unit permissions for an actor inside a given unit.
 */
export function getEffectiveUnitPermissions(
  actor: GovernanceActor,
  unitId: number,
  snapshot: GovernanceSnapshot,
): {
  isCoordinator: boolean;
  isResponsible: boolean;
  isMember: boolean;
  permissions: Set<DelegatedPermissionKey>;
} {
  const isCoordinator = snapshot.activeCoordinators.some(
    (c) => c.unitId === unitId && c.userId === actor.id,
  );
  const responsibleRecord = snapshot.activeResponsibles.find(
    (r) => r.unitId === unitId && r.userId === actor.id,
  );
  const isResponsible = Boolean(responsibleRecord);
  const isMember =
    isCoordinator ||
    isResponsible ||
    snapshot.memberships.some((m) => m.unitId === unitId && m.userId === actor.id);

  if (actor.globalRole === 'general_artistic_director' || isCoordinator) {
    return {
      isCoordinator,
      isResponsible,
      isMember: true,
      permissions: new Set(ALL_DELEGATED_PERMISSIONS.map((p) => p.key)),
    };
  }

  if (actor.globalRole === 'secretary_general') {
    // Broad operational coordination permissions (cannot appoint coordinators or override GAD)
    return {
      isCoordinator: false,
      isResponsible: false,
      isMember: true,
      permissions: new Set<DelegatedPermissionKey>([
        'view_tasks',
        'create_tasks',
        'assign_tasks',
        'edit_tasks',
        'view_calendar',
        'create_calendar',
        'create_meetings',
        'edit_minutes',
        'view_members',
        'publish_announcements',
        'prepare_reports',
      ]),
    };
  }

  if (isResponsible && responsibleRecord) {
    return {
      isCoordinator: false,
      isResponsible: true,
      isMember: true,
      permissions: new Set(responsibleRecord.delegatedPermissions),
    };
  }

  if (isMember) {
    return {
      isCoordinator: false,
      isResponsible: false,
      isMember: true,
      permissions: new Set<DelegatedPermissionKey>(['view_tasks', 'view_calendar', 'view_members']),
    };
  }

  return {
    isCoordinator: false,
    isResponsible: false,
    isMember: false,
    permissions: new Set<DelegatedPermissionKey>(),
  };
}

/**
 * Ensemble Consensus assignment-based score asset access check (Spec §40.3 & §69.3).
 * - General Artistic Director, Conductor, Librarian, and Artistic Coordinator assigned to the production can view full scores & all parts.
 * - Composer can view their own uploaded/assigned works.
 * - Performer can ONLY view their assigned instrument part, program notes, and audio references — NEVER unassigned instrument parts or restricted full scores.
 */
export interface ScoreAccessInput {
  actor: GovernanceActor;
  isArtisticUnitCoordinator: boolean;
  assignments: { productionId: number; ensembleRole: EnsembleRole; instrument: string }[];
  score: {
    productionId: number;
    accessScope: 'full_score' | 'part' | 'audio_ref' | 'program_note';
    partName: string;
    uploadedBy: number;
  };
}

export function canAccessScoreAsset(input: ScoreAccessInput): ValidationResult {
  const { actor, isArtisticUnitCoordinator, assignments, score } = input;

  if (actor.globalRole === 'general_artistic_director' || isArtisticUnitCoordinator) {
    return { allowed: true };
  }

  const prodAssignments = assignments.filter((a) => a.productionId === score.productionId);
  if (prodAssignments.length === 0) {
    return {
      allowed: false,
      reason: 'Bu prodüksiyonun nota arşivine erişim yetkiniz bulunmamaktadır.',
    };
  }

  const hasElevatedEnsembleRole = prodAssignments.some((a) =>
    ['conductor', 'librarian', 'coordinator'].includes(a.ensembleRole),
  );
  if (hasElevatedEnsembleRole) {
    return { allowed: true };
  }

  const isComposerOwner =
    score.uploadedBy === actor.id &&
    prodAssignments.some((a) => a.ensembleRole === 'composer');
  if (isComposerOwner) {
    return { allowed: true };
  }

  if (score.accessScope === 'program_note' || score.accessScope === 'audio_ref') {
    return { allowed: true };
  }

  if (score.accessScope === 'full_score') {
    return {
      allowed: false,
      reason: 'Tam partitür yalnızca şef, nota kütüphanecisi ve yetkili sanat yönetimine açıktır.',
    };
  }

  // accessScope === 'part' -> must match one of the performer's assigned instruments
  const normalizedPart = score.partName.trim().toLocaleLowerCase('tr-TR');
  const matchesInstrument = prodAssignments.some(
    (a) => a.instrument.trim().toLocaleLowerCase('tr-TR') === normalizedPart,
  );

  if (matchesInstrument) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: 'Yalnızca size atanan çalgı partisine erişebilirsiniz.',
  };
}

export function canManageInvitations(actor: GovernanceActor): boolean {
  return (
    actor.globalRole === 'general_artistic_director' ||
    actor.globalRole === 'secretary_general'
  );
}

export function canAccessExecutiveBoard(actor: GovernanceActor): boolean {
  return (
    actor.globalRole === 'general_artistic_director' ||
    actor.globalRole === 'secretary_general'
  );
}

/**
 * Determines whether a user is a member of the Executive Board:
 * - Natural members: General Artistic Director, Secretary General, and any active Unit Coordinator
 * - Independent members: Explicitly appointed non-coordinator members in `executive_board_members`
 * Advisory Board members and external collaborators are never Executive Board members.
 */
export function isExecutiveBoardMember(
  actor: GovernanceActor,
  snapshot: GovernanceSnapshot,
): boolean {
  if (actor.globalRole === 'advisory_board' || actor.globalRole === 'external_collaborator') {
    return false;
  }
  if (
    actor.globalRole === 'general_artistic_director' ||
    actor.globalRole === 'secretary_general'
  ) {
    return true;
  }
  if (snapshot.activeCoordinators.some((c) => c.userId === actor.id)) {
    return true;
  }
  return Boolean(snapshot.executiveBoardMembers?.some((m) => m.userId === actor.id));
}

/**
 * Resolves the active Executive Board Chairperson:
 * - If an explicit chairperson is assigned in `executive_board_settings`, returns that userId.
 * - Otherwise defaults to the active Secretary General for backwards compatibility.
 */
export function resolveBoardChairpersonUserId(
  snapshot: GovernanceSnapshot,
  fallbackSecretaryGeneralUserId: number | null,
): { userId: number | null; source: 'assigned' | 'secretary_general_default' } {
  if (snapshot.boardChairpersonUserId && Number.isInteger(snapshot.boardChairpersonUserId)) {
    return { userId: snapshot.boardChairpersonUserId, source: 'assigned' };
  }
  return { userId: fallbackSecretaryGeneralUserId, source: 'secretary_general_default' };
}

/**
 * Executive Board roster & chairperson management gate (Stage 1A).
 * Currently restricted to existing executive offices (GAD / Secretary General);
 * final institutional delegation rules remain configurable for later governance decision.
 */
export function canManageExecutiveBoardRoster(actor: GovernanceActor): ValidationResult {
  if (
    actor.globalRole === 'general_artistic_director' ||
    actor.globalRole === 'secretary_general'
  ) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: 'Yürütme Kurulu üyeliği ve başkanlık düzenlemeleri yalnızca yetkili üst yönetim makamlarınca yapılabilir.',
  };
}

/**
 * Validates whether a user can be appointed as an independent (non-coordinator) Executive Board member.
 * Prevents advisory board / external collaborator role contamination and inactive accounts.
 */
export function validateExecutiveBoardMemberCandidate(
  target: { id: number; globalRole: GlobalRole; isActive: boolean },
  snapshot: GovernanceSnapshot,
): ValidationResult {
  if (!target.isActive) {
    return { allowed: false, reason: 'Yalnızca aktif kullanıcı hesapları Yürütme Kurulu üyesi olarak atanabilir.' };
  }
  if (target.globalRole === 'advisory_board') {
    return {
      allowed: false,
      reason: 'Bağımsız Danışma Kurulu üyeleri operasyonel Yürütme Kurulu üyesi olarak atanamaz.',
    };
  }
  if (target.globalRole === 'external_collaborator') {
    return {
      allowed: false,
      reason: 'Dış sanatçı/iş birlikçi hesapları Yürütme Kurulu üyesi olarak atanamaz.',
    };
  }
  if (snapshot.executiveBoardMembers?.some((m) => m.userId === target.id)) {
    return {
      allowed: false,
      reason: 'Bu kullanıcı zaten atanmış Yürütme Kurulu üyesi olarak kayıtlı.',
    };
  }
  return { allowed: true };
}

/**
 * Validates whether a user may be assigned as Executive Board Chairperson.
 * Passing `null` resets chairperson to the default Secretary General role.
 */
export function validateBoardChairpersonAssignment(
  target: { id: number; globalRole: GlobalRole; isActive: boolean } | null,
  snapshot: GovernanceSnapshot,
): ValidationResult {
  if (target === null) {
    return { allowed: true };
  }
  if (!target.isActive) {
    return { allowed: false, reason: 'Yalnızca aktif bir Yürütme Kurulu üyesi kurul başkanı olarak atanabilir.' };
  }
  if (!isExecutiveBoardMember({ id: target.id, globalRole: target.globalRole }, snapshot)) {
    return {
      allowed: false,
      reason: 'Kurul başkanı olarak atanacak kişi aktif bir Yürütme Kurulu üyesi olmalıdır.',
    };
  }
  return { allowed: true };
}
