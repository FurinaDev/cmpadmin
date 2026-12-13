import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canAppointCoordinator,
  canAppointResponsible,
  canConfigureDelegatedPermissions,
  canManageExecutiveBoardRoster,
  canModifyGlobalRole,
  canAccessScoreAsset,
  getEffectiveUnitPermissions,
  isExecutiveBoardMember,
  resolveBoardChairpersonUserId,
  validateBoardChairpersonAssignment,
  validateCoordinatorAppointment,
  validateExecutiveBoardMemberCandidate,
  validateResponsibleAppointment,
} from './governance.ts';
import {
  canAccessArtisticPipeline,
  canAccessApproval,
  canAccessCalendarEvent,
  canAccessChannel,
  canAccessDocument,
  canAccessHrRecords,
  canAccessMeeting,
  canAccessTask,
  canAccessUnitMailbox,
  canAccessUnitWorkspace,
  canDecideApproval,
  canManageArtistPortal,
  canManageFinancialRecords,
  canManageImpactReport,
  canManageOrgDiagrams,
  canManageSystemAdministration,
  canManageTargetUser,
  canManageUsers,
  canPublishAnnouncement,
  canUploadEnsembleScore,
  canViewFinancialRecords,
  canViewHrCapacity,
  isExternalArtistOnly,
  type AuthzContext,
} from './authorization.ts';
import { getRoleOnboardingGuide } from './roleGuides.ts';
import { auditProductionEnv } from '../server/config/envAudit.ts';
import { resolveUnitBlueprint } from './moduleRegistry.ts';
import {
  canManageJourneyEvents,
  canManageRoadmap,
  canViewJourneyEvent,
  canViewRoadmapTechnicalDetails,
  isSafeJourneyDocumentUrl,
  matchLegacyTaskProject,
} from './relations.ts';
import {
  buildGoogleDrivePreviewUrl,
  buildResolutionRefCode,
  buildTaskCode,
  computeUnitWorkloadMetrics,
  computeWorkProgress,
  formatWhatsAppUrl,
  isTaskOverdue,
  mapTaskStatusToPrimaryBucket,
  parseGoogleDriveFileId,
  sanitizeLinkedinUrl,
} from './tasks.ts';
import {
  computeResolutionExecutionSummary,
  evaluateBoardVoting,
  parseBoardVotingPolicy,
  validateVotingPolicyInput,
} from './boardVoting.ts';
import {
  isWithinQuietHours,
  parseNotificationPreferences,
  shouldDeliverNotification,
} from './notificationPolicy.ts';
import {
  canCreateCalendarEntry,
  computeShiftedEventTaskDueDate,
  dedupeCalendarItems,
  getCoordinatedUnitIds,
  getUserCalendarUnitIds,
  matchesCalendarTypeFilter,
  parseUnitIdList,
} from './calendar.ts';
import type { GovernanceSnapshot } from './types.ts';

describe('ÇMP Core Governance & Authorization Rules (Spec §69.1)', () => {
  const gad = { id: 1, globalRole: 'general_artistic_director' as const };
  const sg = { id: 2, globalRole: 'secretary_general' as const };
  const coordArt = { id: 3, globalRole: 'member' as const };
  const respArt = { id: 4, globalRole: 'member' as const };
  const regularMember = { id: 5, globalRole: 'member' as const };

  const baseSnapshot: GovernanceSnapshot = {
    activeCoordinators: [{ unitId: 3, userId: coordArt.id }],
    activeResponsibles: [
      {
        unitId: 3,
        userId: respArt.id,
        delegatedPermissions: ['view_tasks', 'create_tasks', 'assign_tasks'],
      },
    ],
    memberships: [
      { unitId: 3, userId: coordArt.id },
      { unitId: 3, userId: respArt.id },
      { unitId: 1, userId: respArt.id },
      { unitId: 2, userId: regularMember.id },
    ],
  };

  it('allows only General Artistic Director to appoint Unit Coordinators', () => {
    assert.equal(canAppointCoordinator(gad).allowed, true);
    assert.equal(canAppointCoordinator(sg).allowed, false);
    assert.equal(canAppointCoordinator(coordArt).allowed, false);
    assert.equal(canAppointCoordinator(respArt).allowed, false);
  });

  it('allows assigning the same user as active coordinator of multiple units simultaneously (Stage 1A)', () => {
    const res = validateCoordinatorAppointment(baseSnapshot, 4, coordArt.id);
    assert.equal(res.allowed, true);
  });

  it('prevents two active coordinators on the same unit when replace is disabled', () => {
    const res = validateCoordinatorAppointment(baseSnapshot, 3, regularMember.id, false);
    assert.equal(res.allowed, false);
  });

  it('enforces Stage 1A independent Executive Board membership and assignable Chairperson rules', () => {
    const advisory = { id: 9, globalRole: 'advisory_board' as const, isActive: true };
    const extArtist = { id: 10, globalRole: 'external_collaborator' as const, isActive: true };
    const boardSnap: GovernanceSnapshot = {
      ...baseSnapshot,
      executiveBoardMembers: [
        { userId: regularMember.id, seatTitle: 'Bağımsız YK Üyesi', membershipType: 'appointed' },
      ],
      boardChairpersonUserId: null,
    };

    // Board membership evaluation (GAD, SG, Coordinator, Appointed Board Member -> true; Advisory / External / Non-board -> false)
    assert.equal(isExecutiveBoardMember(gad, boardSnap), true);
    assert.equal(isExecutiveBoardMember(sg, boardSnap), true);
    assert.equal(isExecutiveBoardMember(coordArt, boardSnap), true);
    assert.equal(isExecutiveBoardMember(regularMember, boardSnap), true);
    assert.equal(isExecutiveBoardMember(respArt, boardSnap), false);
    assert.equal(isExecutiveBoardMember(advisory, boardSnap), false);
    assert.equal(isExecutiveBoardMember(extArtist, boardSnap), false);

    // Roster management authority (GAD & SG allowed; regular members/coordinators denied)
    assert.equal(canManageExecutiveBoardRoster(gad).allowed, true);
    assert.equal(canManageExecutiveBoardRoster(sg).allowed, true);
    assert.equal(canManageExecutiveBoardRoster(coordArt).allowed, false);
    assert.equal(canManageExecutiveBoardRoster(regularMember).allowed, false);

    // Candidate validation for independent appointed board membership
    assert.equal(
      validateExecutiveBoardMemberCandidate({ id: respArt.id, globalRole: 'member', isActive: true }, boardSnap).allowed,
      true,
    );
    assert.equal(
      validateExecutiveBoardMemberCandidate({ id: regularMember.id, globalRole: 'member', isActive: true }, boardSnap).allowed,
      false,
    ); // already appointed
    assert.equal(validateExecutiveBoardMemberCandidate(advisory, boardSnap).allowed, false);
    assert.equal(validateExecutiveBoardMemberCandidate(extArtist, boardSnap).allowed, false);
    assert.equal(
      validateExecutiveBoardMemberCandidate({ id: 99, globalRole: 'member', isActive: false }, boardSnap).allowed,
      false,
    );

    // Assignable Chairperson resolution: defaults to Secretary General when unassigned
    const defaultChair = resolveBoardChairpersonUserId(boardSnap, sg.id);
    assert.deepEqual(defaultChair, { userId: sg.id, source: 'secretary_general_default' });

    // Explicit chair assignment to an active board member overrides default
    const assignedSnap: GovernanceSnapshot = { ...boardSnap, boardChairpersonUserId: regularMember.id };
    assert.deepEqual(resolveBoardChairpersonUserId(assignedSnap, sg.id), {
      userId: regularMember.id,
      source: 'assigned',
    });

    // Chairperson candidate validation: accepts active board member or null reset; rejects non-board/advisory/external
    assert.equal(validateBoardChairpersonAssignment(null, boardSnap).allowed, true);
    assert.equal(
      validateBoardChairpersonAssignment({ id: regularMember.id, globalRole: 'member', isActive: true }, boardSnap).allowed,
      true,
    );
    assert.equal(
      validateBoardChairpersonAssignment({ id: coordArt.id, globalRole: 'member', isActive: true }, boardSnap).allowed,
      true,
    );
    assert.equal(
      validateBoardChairpersonAssignment({ id: respArt.id, globalRole: 'member', isActive: true }, boardSnap).allowed,
      false,
    );
    assert.equal(validateBoardChairpersonAssignment(advisory, boardSnap).allowed, false);
    assert.equal(validateBoardChairpersonAssignment(extArtist, boardSnap).allowed, false);
  });

  it('allows coordinator to appoint responsible ONLY within their own unit', () => {
    assert.equal(canAppointResponsible(coordArt, 3, baseSnapshot).allowed, true);
    assert.equal(canAppointResponsible(coordArt, 1, baseSnapshot).allowed, false);
    assert.equal(canAppointResponsible(respArt, 3, baseSnapshot).allowed, false);
    assert.equal(canAppointResponsible(gad, 1, baseSnapshot).allowed, true);
  });

  it('allows one user to be Unit Responsible in multiple units simultaneously', () => {
    const res = validateResponsibleAppointment(baseSnapshot, 1, respArt.id, true);
    assert.equal(res.allowed, true);
  });

  it('prevents two active responsibles in the same unit when replace is disabled', () => {
    const res = validateResponsibleAppointment(baseSnapshot, 3, regularMember.id, false);
    assert.equal(res.allowed, false);
  });

  it('prevents Unit Responsible from escalating their own delegated permissions', () => {
    assert.equal(
      canConfigureDelegatedPermissions(respArt, 3, baseSnapshot, ['view_tasks', 'publish_announcements']).allowed,
      false,
    );
    assert.equal(
      canConfigureDelegatedPermissions(coordArt, 3, baseSnapshot, ['view_tasks', 'publish_announcements']).allowed,
      true,
    );
  });

  it('prevents Secretary General from self-promoting or altering General Artistic Director', () => {
    assert.equal(canModifyGlobalRole(sg, sg, 'general_artistic_director').allowed, false);
    assert.equal(canModifyGlobalRole(sg, gad, 'member').allowed, false);
    assert.equal(canModifyGlobalRole(gad, regularMember, 'secretary_general').allowed, true);
  });

  it('computes effective unit permissions strictly within delegated scope', () => {
    const respPerms = getEffectiveUnitPermissions(respArt, 3, baseSnapshot);
    assert.equal(respPerms.isResponsible, true);
    assert.equal(respPerms.permissions.has('assign_tasks'), true);
    assert.equal(respPerms.permissions.has('publish_announcements'), false);

    const outsiderPerms = getEffectiveUnitPermissions(regularMember, 3, baseSnapshot);
    assert.equal(outsiderPerms.isMember, false);
    assert.equal(outsiderPerms.permissions.size, 0);
  });

  it('enforces record-level isolation across tasks, documents, HR, meetings, announcements, and channels', () => {
    const hrMemberCtx: AuthzContext = {
      actor: regularMember,
      snapshot: baseSnapshot,
      artisticUnitId: 3,
      hrUnitId: 2,
      ensembleAssignments: [],
    };
    const artRespCtx: AuthzContext = {
      actor: respArt,
      snapshot: baseSnapshot,
      artisticUnitId: 3,
      hrUnitId: 2,
      ensembleAssignments: [],
    };

    assert.equal(canAccessHrRecords(hrMemberCtx), true);
    assert.equal(canAccessHrRecords(artRespCtx), false);

    assert.equal(canAccessTask(hrMemberCtx, { unitId: 3, creatorId: 1, assigneeId: 3, isCrossUnit: false }), false);
    assert.equal(canAccessTask(artRespCtx, { unitId: 3, creatorId: 1, assigneeId: 3, isCrossUnit: false }), true);

    assert.equal(canAccessDocument(hrMemberCtx, { accessLevel: 'unit', unitId: 3, uploadedBy: 1 }), false);
    assert.equal(canAccessDocument(hrMemberCtx, { accessLevel: 'executive', unitId: null, uploadedBy: 1 }), false);

    assert.equal(canAccessMeeting(hrMemberCtx, { meetingType: 'executive_board', unitId: null, createdBy: 1 }), false);
    assert.equal(canPublishAnnouncement(hrMemberCtx, 'organization', null).allowed, false);

    assert.equal(canAccessChannel(hrMemberCtx, { channelType: 'unit', unitId: 3, productionId: null }), false);
    assert.equal(canAccessChannel(hrMemberCtx, { channelType: 'unit', unitId: 2, productionId: null }), true);
    assert.equal(canUploadEnsembleScore(hrMemberCtx, 1).allowed, false);
  });

  it('restricts Organization & Personnel Diagrams strictly to GAD and active HR Coordinator, and isolates external artists', () => {
    const hrCoord = { id: 6, globalRole: 'member' as const };
    const extArtist = { id: 7, globalRole: 'external_collaborator' as const };
    const snapWithHrCoord: GovernanceSnapshot = {
      ...baseSnapshot,
      activeCoordinators: [
        ...baseSnapshot.activeCoordinators,
        { unitId: 2, userId: hrCoord.id },
      ],
    };
    const mkCtx = (actor: { id: number; globalRole: any }): AuthzContext => ({
      actor,
      snapshot: snapWithHrCoord,
      artisticUnitId: 3,
      hrUnitId: 2,
      ensembleAssignments: [],
    });

    assert.equal(canManageOrgDiagrams(mkCtx(gad)), true);
    assert.equal(canManageOrgDiagrams(mkCtx(hrCoord)), true);
    assert.equal(canManageOrgDiagrams(mkCtx(sg)), false);
    assert.equal(canManageOrgDiagrams(mkCtx(coordArt)), false);
    assert.equal(canManageOrgDiagrams(mkCtx(regularMember)), false);
    assert.equal(canManageOrgDiagrams(mkCtx(extArtist)), false);

    assert.equal(isExternalArtistOnly(mkCtx(extArtist)), true);
    assert.equal(isExternalArtistOnly(mkCtx(regularMember)), false);
  });
});

describe('Dynamic Unit Module Registry', () => {
  it('resolves distinct specialized module packages for each canonical unit and dynamic fallback for new units', () => {
    const comms = resolveUnitBlueprint({ slug: 'kurumsal-iletisim', name: 'Kurumsal İletişim Koordinatörlüğü' });
    const hr = resolveUnitBlueprint({ slug: 'insan-kaynaklari', name: 'İnsan Kaynakları Koordinatörlüğü' });
    const sanat = resolveUnitBlueprint({ slug: 'sanat', name: 'Sanat Koordinatörlüğü' });
    const future = resolveUnitBlueprint({ slug: 'uluslararasi-iliskiler', name: 'Uluslararası İlişkiler Koordinatörlüğü' });

    assert.equal(comms.modules.some((m) => m.id === 'content_studio'), true);
    assert.equal(hr.modules.some((m) => m.id === 'hr_applications' && m.confidential), true);
    assert.equal(sanat.modules.some((m) => m.id === 'artistic_repertoire'), true);
    assert.equal(future.defaultChannelSlug, 'birim-uluslararasi-iliskiler');
    assert.equal(future.modules.some((m) => m.id === 'tasks'), true);
  });
});

describe('Ensemble Consensus Score Access Rules (Spec §69.3)', () => {
  const violinist = { id: 20, globalRole: 'ensemble_only' as const };
  const conductor = { id: 21, globalRole: 'ensemble_only' as const };

  it('grants violinist access to violin part and denies cello part & full score', () => {
    const assignments = [{ productionId: 10, ensembleRole: 'performer' as const, instrument: 'Keman' }];

    assert.equal(
      canAccessScoreAsset({
        actor: violinist,
        isArtisticUnitCoordinator: false,
        assignments,
        score: { productionId: 10, accessScope: 'part', partName: 'Keman', uploadedBy: 99 },
      }).allowed,
      true,
    );

    assert.equal(
      canAccessScoreAsset({
        actor: violinist,
        isArtisticUnitCoordinator: false,
        assignments,
        score: { productionId: 10, accessScope: 'part', partName: 'Viyolonsel', uploadedBy: 99 },
      }).allowed,
      false,
    );

    assert.equal(
      canAccessScoreAsset({
        actor: violinist,
        isArtisticUnitCoordinator: false,
        assignments,
        score: { productionId: 10, accessScope: 'full_score', partName: 'Tam Partitür', uploadedBy: 99 },
      }).allowed,
      false,
    );
  });

  it('grants assigned conductor full score access', () => {
    const assignments = [{ productionId: 10, ensembleRole: 'conductor' as const, instrument: 'Şef' }];
    assert.equal(
      canAccessScoreAsset({
        actor: conductor,
        isArtisticUnitCoordinator: false,
        assignments,
        score: { productionId: 10, accessScope: 'full_score', partName: 'Tam Partitür', uploadedBy: 99 },
      }).allowed,
      true,
    );
  });
});

describe('Task Management & Workload Radar Rules', () => {
  it('identifies overdue tasks accurately without flagging completed tasks', () => {
    assert.equal(isTaskOverdue({ status: 'in_progress', dueDate: '2026-11-20' }, '2026-11-28'), true);
    assert.equal(isTaskOverdue({ status: 'completed', dueDate: '2026-11-20' }, '2026-11-28'), false);
    assert.equal(isTaskOverdue({ status: 'planned', dueDate: '2026-12-05' }, '2026-11-28'), false);
  });

  it('computes traceable per-unit workload radar metrics', () => {
    const units = [
      { id: 1, name: 'Sanat Koordinatörlüğü', slug: 'sanat', isActive: true },
      { id: 2, name: 'BT ve Yazılım', slug: 'bt-yazilim', isActive: false },
    ];
    const tasks = [
      { unitId: 1, status: 'completed' as const, priority: 'normal' as const, dueDate: '2026-11-10' },
      { unitId: 1, status: 'in_progress' as const, priority: 'critical' as const, dueDate: '2026-11-20' },
      { unitId: 1, status: 'planned' as const, priority: 'normal' as const, dueDate: '2026-12-10' },
      { unitId: 1, status: 'cancelled' as const, priority: 'low' as const, dueDate: '2026-11-01' },
    ];
    const radar = computeUnitWorkloadMetrics(units, tasks, '2026-11-28');
    assert.equal(radar.length, 1);
    assert.equal(radar[0].openTasks, 2);
    assert.equal(radar[0].completedTasks, 1);
    assert.equal(radar[0].overdueTasks, 1);
    assert.equal(radar[0].criticalTasks, 1);
    assert.equal(radar[0].completionRate, 33);
  });

  it('builds consistent institutional resolution and task codes', () => {
    assert.equal(buildResolutionRefCode(2026, 7), 'YK-2026-007');
    assert.equal(buildTaskCode(12), 'CMP-012');
  });

  it('enforces canManageTargetUser lifecycle matrix across GAD, SG, HR officers, and regular members', () => {
    const gad = { id: 1, globalRole: 'general_artistic_director' as const };
    const sg = { id: 2, globalRole: 'secretary_general' as const };
    const regularMember = { id: 5, globalRole: 'member' as const };
    const hrCoord = { id: 6, globalRole: 'member' as const };
    const hrResp = { id: 7, globalRole: 'member' as const };
    const unitCoord = { id: 8, globalRole: 'member' as const };

    const snap: GovernanceSnapshot = {
      activeCoordinators: [
        { unitId: 2, userId: hrCoord.id },
        { unitId: 3, userId: unitCoord.id },
      ],
      activeResponsibles: [
        { unitId: 2, userId: hrResp.id, delegatedPermissions: ['view_members'] },
      ],
      memberships: [
        { unitId: 2, userId: hrCoord.id },
        { unitId: 2, userId: hrResp.id },
        { unitId: 3, userId: unitCoord.id },
        { unitId: 1, userId: regularMember.id },
      ],
    };

    const mkCtx = (actor: { id: number; globalRole: any }): AuthzContext => ({
      actor,
      snapshot: snap,
      artisticUnitId: 3,
      hrUnitId: 2,
      ensembleAssignments: [],
    });

    // GAD can manage SG, members, and edit own profile, but cannot freeze/archive self
    assert.equal(canManageTargetUser(mkCtx(gad), sg, 'edit_profile').allowed, true);
    assert.equal(canManageTargetUser(mkCtx(gad), sg, 'status_change').allowed, true);
    assert.equal(canManageTargetUser(mkCtx(gad), gad, 'edit_profile').allowed, true);
    assert.equal(canManageTargetUser(mkCtx(gad), gad, 'status_change').allowed, false);

    // SG and HR Coordinator can manage regular members, but NEVER GAD/SG or self status_change
    for (const actor of [sg, hrCoord]) {
      const ctx = mkCtx(actor);
      assert.equal(canManageUsers(ctx), true);
      assert.equal(canManageTargetUser(ctx, regularMember, 'edit_profile').allowed, true);
      assert.equal(canManageTargetUser(ctx, regularMember, 'status_change').allowed, true);
      assert.equal(canManageTargetUser(ctx, regularMember, 'security_action').allowed, true);
      assert.equal(canManageTargetUser(ctx, gad, 'edit_profile').allowed, false);
      assert.equal(canManageTargetUser(ctx, sg, 'edit_profile').allowed, false);
      assert.equal(canManageTargetUser(ctx, actor, 'status_change').allowed, false);
    }

    // Stage 1B: HR Unit Responsible has HR record access, but is SEPARATED from user lifecycle & system administration
    assert.equal(canAccessHrRecords(mkCtx(hrResp)), true);
    assert.equal(canManageUsers(mkCtx(hrResp)), false);
    assert.equal(canManageSystemAdministration(mkCtx(hrResp)), false);
    assert.equal(canManageTargetUser(mkCtx(hrResp), regularMember, 'edit_profile').allowed, false);
    assert.equal(canManageTargetUser(mkCtx(hrResp), regularMember, 'status_change').allowed, false);
    assert.equal(canManageTargetUser(mkCtx(hrResp), regularMember, 'security_action').allowed, false);

    // Stage 1B: HR Coordinator has user lifecycle management, but is SEPARATED from System Administration
    assert.equal(canManageSystemAdministration(mkCtx(hrCoord)), false);
    assert.equal(canManageSystemAdministration(mkCtx(gad)), true);
    assert.equal(canManageSystemAdministration(mkCtx(sg)), true);

    // Non-HR Coordinator and regular member are denied all user lifecycle actions
    assert.equal(canManageTargetUser(mkCtx(unitCoord), regularMember, 'edit_profile').allowed, false);
    assert.equal(canManageTargetUser(mkCtx(regularMember), regularMember, 'edit_profile').allowed, false);
  });

  it('enforces Stage 1B Advisory Board isolation and GAD visibility vs default approval separation', () => {
    const gad = { id: 1, globalRole: 'general_artistic_director' as const };
    const sg = { id: 2, globalRole: 'secretary_general' as const };
    const sanatCoord = { id: 3, globalRole: 'member' as const };
    const advisory = { id: 9, globalRole: 'advisory_board' as const };

    const snap: GovernanceSnapshot = {
      activeCoordinators: [{ unitId: 3, userId: sanatCoord.id }],
      activeResponsibles: [],
      memberships: [{ unitId: 3, userId: sanatCoord.id }],
    };

    const mkCtx = (actor: { id: number; globalRole: any }): AuthzContext => ({
      actor,
      snapshot: snap,
      artisticUnitId: 3,
      hrUnitId: 2,
      ensembleAssignments: [],
    });

    // 1. Advisory Board MUST NOT access Sanat workspace, HR, unit mailboxes, Artist Portal, unit tasks, or unit/project calendar
    const advCtx = mkCtx(advisory);
    assert.equal(canAccessUnitWorkspace(advCtx, 3), false);
    assert.equal(canAccessUnitWorkspace(advCtx, 2), false);
    assert.equal(canAccessHrRecords(advCtx), false);
    assert.equal(canAccessUnitMailbox(advCtx, 3), false);
    assert.equal(canManageArtistPortal(advCtx), false);
    assert.equal(canAccessTask(advCtx, { unitId: 3, creatorId: 1, assigneeId: 3, isCrossUnit: false }), false);
    assert.equal(canAccessTask(advCtx, { unitId: null, creatorId: 1, assigneeId: null, isCrossUnit: true }), false);
    assert.equal(canAccessCalendarEvent(advCtx, { scope: 'unit', unitId: 3, creatorId: 1 }), false);
    assert.equal(canAccessCalendarEvent(advCtx, { scope: 'project', unitId: 3, creatorId: 1 }), false);
    // Positive: Advisory Board CAN access organization calendar & advisory meetings
    assert.equal(canAccessCalendarEvent(advCtx, { scope: 'organization', unitId: null, creatorId: 1 }), true);
    assert.equal(canAccessMeeting(advCtx, { meetingType: 'advisory', unitId: null, createdBy: 1 }), true);

    // 2. GAD Visibility vs Default Approval Separation
    const unitOpApproval = { category: 'unit_operation', unitId: 3, requestedBy: 5 };
    const artisticApproval = { category: 'artistic', unitId: 3, requestedBy: 5 };
    const secretariatApproval = { category: 'secretariat', unitId: null, requestedBy: 5 };
    const unmannedUnitApproval = { category: 'unit_operation', unitId: 2, requestedBy: 5 };

    // GAD has full visibility across all approvals
    assert.equal(canAccessApproval(mkCtx(gad), unitOpApproval), true);
    assert.equal(canAccessApproval(mkCtx(gad), secretariatApproval), true);

    // GAD approves explicitly designated artistic/strategic approvals, and units with NO active coordinator
    assert.equal(canDecideApproval(mkCtx(gad), artisticApproval).allowed, true);
    assert.equal(canDecideApproval(mkCtx(gad), unmannedUnitApproval).allowed, true);

    // GAD is NOT automatic default approver for unit operational approvals where a Coordinator is active, nor secretariat approvals
    assert.equal(canDecideApproval(mkCtx(gad), unitOpApproval).allowed, false);
    assert.equal(canDecideApproval(mkCtx(gad), secretariatApproval).allowed, false);

    // Owning Unit Coordinator CAN approve their own unit operational approval, but NOT artistic GAD-designated approval
    assert.equal(canDecideApproval(mkCtx(sanatCoord), unitOpApproval).allowed, true);
    assert.equal(canDecideApproval(mkCtx(sanatCoord), artisticApproval).allowed, false);

    // Secretary General CAN approve secretariat/governance approvals, but NOT artistic GAD-designated approval
    assert.equal(canDecideApproval(mkCtx(sg), secretariatApproval).allowed, true);
    assert.equal(canDecideApproval(mkCtx(sg), artisticApproval).allowed, false);
  });

  it('maps statuses to 3 primary Kanban buckets, computes automatic work progress, and parses Google Drive URLs', () => {
    assert.equal(mapTaskStatusToPrimaryBucket('backlog'), 'todo');
    assert.equal(mapTaskStatusToPrimaryBucket('planned'), 'todo');
    assert.equal(mapTaskStatusToPrimaryBucket('waiting'), 'todo');
    assert.equal(mapTaskStatusToPrimaryBucket('blocked'), 'todo');
    assert.equal(mapTaskStatusToPrimaryBucket('in_progress'), 'in_progress');
    assert.equal(mapTaskStatusToPrimaryBucket('under_review'), 'in_progress');
    assert.equal(mapTaskStatusToPrimaryBucket('completed'), 'completed');
    assert.equal(mapTaskStatusToPrimaryBucket('cancelled'), 'completed');

    assert.deepEqual(computeWorkProgress({}), { progressPct: 0, completedCount: 0, totalCount: 0 });
    assert.deepEqual(
      computeWorkProgress({
        milestones: [
          { status: 'completed', progress: 100 },
          { status: 'in_progress', progress: 40 },
        ],
        linkedTasks: [
          { status: 'completed' },
          { status: 'in_progress' },
          { status: 'cancelled' },
        ],
      }),
      { progressPct: 73, completedCount: 2, totalCount: 4 },
    );

    const fileUrl = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz1234/view?usp=sharing';
    assert.equal(parseGoogleDriveFileId(fileUrl), '1AbCdEfGhIjKlMnOpQrStUvWxYz1234');
    assert.equal(
      buildGoogleDrivePreviewUrl(fileUrl),
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz1234/preview',
    );
    assert.equal(
      buildGoogleDrivePreviewUrl('https://docs.google.com/document/d/9XyZAbCdEfGhIjKlMnOpQr123456/edit'),
      'https://docs.google.com/document/d/9XyZAbCdEfGhIjKlMnOpQr123456/preview',
    );
    assert.equal(
      buildGoogleDrivePreviewUrl('https://docs.google.com/spreadsheets/d/8AbCdEfGhIjKlMnOpQrStUv12345/edit'),
      'https://docs.google.com/spreadsheets/d/8AbCdEfGhIjKlMnOpQrStUv12345/preview',
    );
  });

  it('sanitizes LinkedIn URLs securely and formats Turkish WhatsApp numbers', () => {
    assert.equal(
      sanitizeLinkedinUrl('https://www.linkedin.com/in/pinar-cmp'),
      'https://www.linkedin.com/in/pinar-cmp',
    );
    assert.equal(
      sanitizeLinkedinUrl('linkedin.com/in/efe-ozkan'),
      'https://linkedin.com/in/efe-ozkan',
    );
    assert.equal(sanitizeLinkedinUrl('javascript:alert(1)'), '');
    assert.equal(sanitizeLinkedinUrl('https://evil.example/in/fake'), '');
    assert.equal(sanitizeLinkedinUrl(''), '');

    assert.equal(formatWhatsAppUrl('0532 111 22 33'), 'https://wa.me/905321112233');
    assert.equal(formatWhatsAppUrl('+90 533 444 55 66'), 'https://wa.me/905334445566');
    assert.equal(formatWhatsAppUrl('5351234567'), 'https://wa.me/905351234567');
    assert.equal(formatWhatsAppUrl('12345'), '');
  });
});

describe('Stage 2B & Stage 3 Relations, Journey, and Roadmap Domain Rules', () => {
  it('matches legacy task project_name strictly by unique exact code or title without fuzzy guessing', () => {
    const projects = [
      { id: 10, code: 'PRJ-010', title: 'Yeni Sezon Konser Dizisi' },
      { id: 11, code: 'PRJ-011', title: 'Oda Müziği Serisi' },
      { id: 12, code: 'PRJ-012', title: 'Oda Müziği Serisi' },
    ];

    assert.deepEqual(matchLegacyTaskProject('', projects), {
      status: 'empty',
      matchedProjectId: null,
      candidateIds: [],
    });

    const exactCode = matchLegacyTaskProject('  prj-010 ', projects);
    assert.equal(exactCode.status, 'matched');
    assert.equal(exactCode.matchedProjectId, 10);

    const exactTitle = matchLegacyTaskProject('yeni sezon konser dizisi', projects);
    assert.equal(exactTitle.status, 'matched');
    assert.equal(exactTitle.matchedProjectId, 10);

    // Duplicate title MUST report ambiguous instead of guessing
    const ambiguous = matchLegacyTaskProject('Oda Müziği Serisi', projects);
    assert.equal(ambiguous.status, 'ambiguous');
    assert.equal(ambiguous.matchedProjectId, null);
    assert.deepEqual(ambiguous.candidateIds, [11, 12]);

    // Substring MUST NOT match (eliminates legacy LIKE false positives)
    const partial = matchLegacyTaskProject('Konser', projects);
    assert.equal(partial.status, 'unmatched');
    assert.equal(partial.matchedProjectId, null);
  });

  it('validates Journey document URLs strictly (HTTPS or safe internal path only)', () => {
    assert.equal(isSafeJourneyDocumentUrl(''), true);
    assert.equal(isSafeJourneyDocumentUrl('/documents'), true);
    assert.equal(isSafeJourneyDocumentUrl('https://cagdasmuzik.com/arsiv/2026'), true);
    assert.equal(isSafeJourneyDocumentUrl('http://cagdasmuzik.com/insecure'), false);
    assert.equal(isSafeJourneyDocumentUrl('javascript:alert(1)'), false);
    assert.equal(isSafeJourneyDocumentUrl('//evil.example/phish'), false);
  });

  it('enforces Stage 3A Journey visibility/edit separation and Stage 3B Roadmap technical detail gating', () => {
    const gad = { id: 1, globalRole: 'general_artistic_director' as const };
    const sg = { id: 2, globalRole: 'secretary_general' as const };
    const coord = { id: 3, globalRole: 'member' as const };
    const btCoord = { id: 4, globalRole: 'member' as const };
    const indBoard = { id: 5, globalRole: 'member' as const };
    const member = { id: 6, globalRole: 'member' as const };
    const advisory = { id: 7, globalRole: 'advisory_board' as const };
    const external = { id: 8, globalRole: 'external_collaborator' as const };

    const snapshot: GovernanceSnapshot = {
      activeCoordinators: [
        { unitId: 1, userId: coord.id },
        { unitId: 7, userId: btCoord.id },
      ],
      activeResponsibles: [],
      memberships: [
        { unitId: 1, userId: coord.id },
        { unitId: 7, userId: btCoord.id },
        { unitId: 1, userId: member.id },
      ],
      executiveBoardMembers: [
        { userId: indBoard.id, seatTitle: 'Bağımsız Üye', membershipType: 'appointed' },
      ],
    };

    const mkCtx = (actor: { id: number; globalRole: any }): AuthzContext => ({
      actor,
      snapshot,
      artisticUnitId: 3,
      hrUnitId: 2,
      ensembleAssignments: [],
    });

    // Journey viewing matrix
    assert.equal(canViewJourneyEvent(mkCtx(gad), 'executives_only'), true);
    assert.equal(canViewJourneyEvent(mkCtx(coord), 'executives_only'), false);
    assert.equal(canViewJourneyEvent(mkCtx(coord), 'board_and_coordinators'), true);
    assert.equal(canViewJourneyEvent(mkCtx(indBoard), 'board_and_coordinators'), true);
    assert.equal(canViewJourneyEvent(mkCtx(member), 'board_and_coordinators'), false);
    assert.equal(canViewJourneyEvent(mkCtx(member), 'internal_all'), true);
    assert.equal(canViewJourneyEvent(mkCtx(advisory), 'internal_all'), true);
    assert.equal(canViewJourneyEvent(mkCtx(advisory), 'board_and_coordinators'), false);
    assert.equal(canViewJourneyEvent(mkCtx(external), 'public_all'), true);
    assert.equal(canViewJourneyEvent(mkCtx(external), 'internal_all'), false);

    // Journey editing matrix
    assert.equal(canManageJourneyEvents(mkCtx(gad)), true);
    assert.equal(canManageJourneyEvents(mkCtx(sg)), true);
    assert.equal(canManageJourneyEvents(mkCtx(coord)), true);
    assert.equal(canManageJourneyEvents(mkCtx(member)), false);
    assert.equal(canManageJourneyEvents(mkCtx(advisory)), false);
    assert.equal(canManageJourneyEvents(mkCtx(external)), false);

    // Roadmap technical detail visibility & management
    assert.equal(canViewRoadmapTechnicalDetails(mkCtx(gad)), true);
    assert.equal(canViewRoadmapTechnicalDetails(mkCtx(coord)), true);
    assert.equal(canViewRoadmapTechnicalDetails(mkCtx(member)), false);
    assert.equal(canViewRoadmapTechnicalDetails(mkCtx(advisory)), false);

    assert.equal(canManageRoadmap(mkCtx(gad), 7), true);
    assert.equal(canManageRoadmap(mkCtx(sg), 7), true);
    assert.equal(canManageRoadmap(mkCtx(btCoord), 7), true);
    assert.equal(canManageRoadmap(mkCtx(coord), 7), false);
    assert.equal(canManageRoadmap(mkCtx(member), 7), false);
    assert.equal(canManageRoadmap(mkCtx(advisory), 7), false);
  });
});

describe('Stage 2C Calendar Domain & Safe Event Date Shifting Rules', () => {
  it('parses single and comma-separated multi-unit filters without duplicates', () => {
    assert.deepEqual(parseUnitIdList('3', undefined), [3]);
    assert.deepEqual(parseUnitIdList(undefined, '2,4,2,invalid,-1,5'), [2, 4, 5]);
    assert.deepEqual(parseUnitIdList('1', '1,3'), [1, 3]);
    assert.deepEqual(parseUnitIdList('all', ''), []);
  });

  it('deduplicates calendar records by stable id while preserving order', () => {
    const deduped = dedupeCalendarItems([
      { id: 'ev-1', title: 'A' },
      { id: 'task-2', title: 'B' },
      { id: 'ev-1', title: 'A duplicate' },
      { id: 'mtg-3', title: 'C' },
    ]);
    assert.deepEqual(
      deduped.map((x) => x.id),
      ['ev-1', 'task-2', 'mtg-3'],
    );
  });

  it('enforces Stage 2C calendar entry creation RBAC and multi-unit coordinator discovery', () => {
    const gad = { id: 1, globalRole: 'general_artistic_director' as const };
    const multiCoord = { id: 4, globalRole: 'member' as const };
    const unitMember = { id: 5, globalRole: 'member' as const };
    const advisory = { id: 9, globalRole: 'advisory_board' as const };
    const external = { id: 10, globalRole: 'external_collaborator' as const };

    const snap: GovernanceSnapshot = {
      activeCoordinators: [
        { unitId: 2, userId: multiCoord.id },
        { unitId: 4, userId: multiCoord.id },
      ],
      activeResponsibles: [],
      memberships: [
        { unitId: 2, userId: multiCoord.id },
        { unitId: 4, userId: multiCoord.id },
        { unitId: 2, userId: unitMember.id },
      ],
    };

    const mkCtx = (actor: { id: number; globalRole: any }): AuthzContext => ({
      actor,
      snapshot: snap,
      artisticUnitId: 3,
      hrUnitId: 2,
      ensembleAssignments: [],
    });

    assert.deepEqual(getCoordinatedUnitIds(mkCtx(multiCoord)).sort(), [2, 4]);
    assert.deepEqual(getUserCalendarUnitIds(mkCtx(multiCoord)).sort(), [2, 4]);
    assert.deepEqual(getUserCalendarUnitIds(mkCtx(advisory)), []);

    // Advisory & External cannot create any calendar entry
    assert.equal(canCreateCalendarEntry(mkCtx(advisory), 'personal', null).allowed, false);
    assert.equal(canCreateCalendarEntry(mkCtx(advisory), 'organization', null).allowed, false);
    assert.equal(canCreateCalendarEntry(mkCtx(external), 'personal', null).allowed, false);

    // Regular member can create personal entry, cannot create org-wide or another unit entry
    assert.equal(canCreateCalendarEntry(mkCtx(unitMember), 'personal', null).allowed, true);
    assert.equal(canCreateCalendarEntry(mkCtx(unitMember), 'organization', null).allowed, false);
    assert.equal(canCreateCalendarEntry(mkCtx(unitMember), 'unit', 2).allowed, false);

    // Multi-unit coordinator can create in both coordinated units, not in unit 3
    assert.equal(canCreateCalendarEntry(mkCtx(multiCoord), 'unit', 2).allowed, true);
    assert.equal(canCreateCalendarEntry(mkCtx(multiCoord), 'unit', 4).allowed, true);
    assert.equal(canCreateCalendarEntry(mkCtx(multiCoord), 'unit', 3).allowed, false);

    // GAD can create org-wide and unit entries
    assert.equal(canCreateCalendarEntry(mkCtx(gad), 'organization', null).allowed, true);
    assert.equal(canCreateCalendarEntry(mkCtx(gad), 'unit', 3).allowed, true);
  });

  it('filters calendar items by type and safely shifts unlocked event task due dates only', () => {
    assert.equal(matchesCalendarTypeFilter({ sourceType: 'event', category: 'concert' }, 'event'), true);
    assert.equal(matchesCalendarTypeFilter({ sourceType: 'meeting', category: 'meeting' }, 'meeting'), true);
    assert.equal(matchesCalendarTypeFilter({ sourceType: 'task', category: 'deadline' }, 'task'), true);
    assert.equal(matchesCalendarTypeFilter({ sourceType: 'comms_content', category: 'comms' }, 'comms_announcement'), true);
    assert.equal(matchesCalendarTypeFilter({ sourceType: 'announcement', category: 'announcement' }, 'comms_announcement'), true);
    assert.equal(matchesCalendarTypeFilter({ sourceType: 'rehearsal', category: 'rehearsal' }, 'rehearsal_call'), true);
    assert.equal(matchesCalendarTypeFilter({ sourceType: 'task', category: 'deadline' }, 'event'), false);

    // Unlocked task shifts by exact delta (+5 days)
    assert.equal(
      computeShiftedEventTaskDueDate({
        taskDueDate: '2027-06-10',
        dueDateLocked: false,
        oldEventDate: '2027-06-15',
        newEventDate: '2027-06-20',
      }),
      '2027-06-15',
    );

    // Locked (user-customized) task MUST NOT be overwritten
    assert.equal(
      computeShiftedEventTaskDueDate({
        taskDueDate: '2027-06-10',
        dueDateLocked: true,
        oldEventDate: '2027-06-15',
        newEventDate: '2027-06-20',
      }),
      null,
    );
  });
});

describe('Stage 4 Configurable Executive Board Voting & Execution Rules', () => {
  it('blocks decision finalization when voting policy is unconfigured (zero hardcoded defaults)', () => {
    const emptyPolicy = parseBoardVotingPolicy(null);
    assert.equal(emptyPolicy.configured, false);

    const evalRes = evaluateBoardVoting({
      policy: emptyPolicy,
      eligibleMemberCount: 3,
      ballots: [
        { voterId: 1, vote: 'approve' },
        { voterId: 2, vote: 'approve' },
      ],
      chairpersonUserId: 1,
    });
    assert.equal(evalRes.policyConfigured, false);
    assert.equal(evalRes.canFinalize, false);
    assert.equal(evalRes.outcome, 'policy_unconfigured');
  });

  it('evaluates configured quorum, majority, abstain handling, and chair tie-break without GAD veto', () => {
    const validated = validateVotingPolicyInput({
      quorumMode: 'percentage_of_members',
      quorumValue: 50,
      majorityMode: 'simple_of_votes_cast',
      abstainPolicy: 'exclude_from_denominator',
      tieBreakerPolicy: 'chair_tiebreaker',
      allowVoteWeight: false,
      policyNote: 'YK 2026 İç Yönetmelik Kararı',
    });
    assert.equal(validated.ok, true);
    assert.ok(validated.policy);

    // 2 approve vs 2 reject among 4 eligible voters (chair #2 approved -> chair tie-break adopts!)
    const tieAdopted = evaluateBoardVoting({
      policy: validated.policy!,
      eligibleMemberCount: 4,
      ballots: [
        { voterId: 1, vote: 'reject' }, // even if user #1 is GAD, zero automatic veto!
        { voterId: 2, vote: 'approve' },
        { voterId: 3, vote: 'approve' },
        { voterId: 4, vote: 'reject' },
      ],
      chairpersonUserId: 2,
    });
    assert.equal(tieAdopted.quorumMet, true);
    assert.equal(tieAdopted.canFinalize, true);
    assert.equal(tieAdopted.outcome, 'adopted');

    // Quorum not met (only 1 of 4 voted when 50% required)
    const noQuorum = evaluateBoardVoting({
      policy: validated.policy!,
      eligibleMemberCount: 4,
      ballots: [{ voterId: 2, vote: 'approve' }],
      chairpersonUserId: 2,
    });
    assert.equal(noQuorum.quorumMet, false);
    assert.equal(noQuorum.outcome, 'quorum_not_met');
  });

  it('computes resolution execution summary independently from historical decision status', () => {
    assert.equal(computeResolutionExecutionSummary([]).executionStatus, 'not_started');
    assert.deepEqual(
      computeResolutionExecutionSummary([
        { status: 'completed' },
        { status: 'in_progress' },
        { status: 'cancelled' },
      ]),
      {
        executionStatus: 'in_progress',
        totalTasks: 2,
        completedTasks: 1,
        inProgressTasks: 1,
        progressPct: 50,
      },
    );
    assert.equal(
      computeResolutionExecutionSummary([{ status: 'completed' }, { status: 'completed' }]).executionStatus,
      'completed',
    );
  });
});

describe('Stage 7 Notification Preferences & Quiet Hours Policy', () => {
  it('evaluates overnight and same-day quiet hours accurately in Europe/Istanbul (UTC+3)', () => {
    // 2026-12-12T20:30:00Z == 23:30 Europe/Istanbul (inside 22:00-08:00)
    assert.equal(isWithinQuietHours(new Date('2026-12-12T20:30:00Z'), '22:00', '08:00', 3), true);
    // 2026-12-12T04:15:00Z == 07:15 Europe/Istanbul (inside 22:00-08:00)
    assert.equal(isWithinQuietHours(new Date('2026-12-12T04:15:00Z'), '22:00', '08:00', 3), true);
    // 2026-12-12T09:00:00Z == 12:00 Europe/Istanbul (outside 22:00-08:00)
    assert.equal(isWithinQuietHours(new Date('2026-12-12T09:00:00Z'), '22:00', '08:00', 3), false);
    // Same-day range 13:00-14:00 -> 10:30Z == 13:30 TRT
    assert.equal(isWithinQuietHours(new Date('2026-12-12T10:30:00Z'), '13:00', '14:00', 3), true);
  });

  it('suppresses non-urgent automated reminders during quiet hours or muted categories while allowing urgent alerts', () => {
    const prefs = parseNotificationPreferences({
      tasks: true,
      automations: true,
      quietHoursEnabled: true,
      quietHoursStart: '22:00',
      quietHoursEnd: '08:00',
    });

    const nightUtc = new Date('2026-12-12T20:30:00Z'); // 23:30 TRT
    assert.deepEqual(
      shouldDeliverNotification({ prefs, category: 'automation', isAutomated: true, isUrgent: false, nowDate: nightUtc }),
      { allow: false, suppressedReason: 'quiet_hours' },
    );
    assert.deepEqual(
      shouldDeliverNotification({ prefs, category: 'automation', isAutomated: true, isUrgent: true, nowDate: nightUtc }),
      { allow: true },
    );
    const mutedAuto = parseNotificationPreferences({ automations: false });
    assert.deepEqual(
      shouldDeliverNotification({ prefs: mutedAuto, category: 'automation', isAutomated: true, isUrgent: false }),
      { allow: false, suppressedReason: 'category_muted' },
    );
  });
});

describe('Stages 9-12: Production Env Audit, Stage 10 RBAC & Role Onboarding Guides', () => {
  it('audits production environment variables without exposing secret values and returns production Google redirect URIs', () => {
    const fakeSecret = 'SUPER_SECRET_NEVER_LEAK_9876543210';
    const report = auditProductionEnv({
      NODE_ENV: 'production',
      DB_DIALECT: 'mysql',
      DB_HOST: '127.0.0.1',
      DB_USER: 'cmp_user',
      DB_PASSWORD: fakeSecret,
      DB_NAME: 'cmp_prod',
      SESSION_SECRET: fakeSecret,
      ENCRYPTION_KEY: fakeSecret,
      APP_URL: 'https://app.cagdasmuzik.com',
      CRON_SECRET: fakeSecret,
    });
    assert.equal(report.readyForProduction, true);
    assert.equal(report.googleRedirectUris.productionSignIn, 'https://app.cagdasmuzik.com/api/auth/google/callback');
    assert.equal(report.googleRedirectUris.productionWorkspace, 'https://app.cagdasmuzik.com/api/google-workspace/callback');
    // Ensure raw secret values are NEVER serialized anywhere in the audit output
    assert.equal(JSON.stringify(report).includes(fakeSecret), false);

    // Missing required production variables must mark readyForProduction = false
    const incomplete = auditProductionEnv({ NODE_ENV: 'production' });
    assert.equal(incomplete.readyForProduction, false);
    assert.ok(incomplete.requiredMissingCount >= 3);
  });

  it('enforces Stage 10C-10F RBAC boundaries (Finance, HR Capacity, Impact Reports, Artistic Pipeline)', () => {
    const gad = { id: 1, globalRole: 'general_artistic_director' as const };
    const financeCoord = { id: 2, globalRole: 'member' as const };
    const sanatCoord = { id: 3, globalRole: 'member' as const };
    const regularMember = { id: 4, globalRole: 'member' as const };
    const advisory = { id: 5, globalRole: 'advisory_board' as const };
    const externalArtist = { id: 6, globalRole: 'external_collaborator' as const };

    const snap: GovernanceSnapshot = {
      activeCoordinators: [
        { unitId: 10, userId: financeCoord.id },
        { unitId: 20, userId: sanatCoord.id },
      ],
      activeResponsibles: [],
      memberships: [
        { unitId: 10, userId: financeCoord.id },
        { unitId: 20, userId: sanatCoord.id },
        { unitId: 20, userId: regularMember.id },
      ],
    };

    const mk = (actor: { id: number; globalRole: any }): AuthzContext => ({
      actor,
      snapshot: snap,
      artisticUnitId: 20,
      hrUnitId: 30,
      ensembleAssignments: [],
    });

    // 10C Finance: GAD & Finance Coord manage; Sanat Coord views own unit only; Regular, Advisory, External denied
    assert.equal(canManageFinancialRecords(mk(gad), [10]), true);
    assert.equal(canManageFinancialRecords(mk(financeCoord), [10]), true);
    assert.equal(canManageFinancialRecords(mk(sanatCoord), [10]), false);
    assert.equal(canViewFinancialRecords(mk(sanatCoord), { financeUnitIds: [10], scopedUnitId: 20 }), true);
    assert.equal(canViewFinancialRecords(mk(regularMember), { financeUnitIds: [10], scopedUnitId: 20 }), false);
    assert.equal(canViewFinancialRecords(mk(advisory), { financeUnitIds: [10], scopedUnitId: 20 }), false);
    assert.equal(canViewFinancialRecords(mk(externalArtist), { financeUnitIds: [10], scopedUnitId: 20 }), false);

    // 10D HR Capacity: Executives & Coordinators allowed; Regular member, Advisory, External denied
    assert.equal(canViewHrCapacity(mk(gad)), true);
    assert.equal(canViewHrCapacity(mk(sanatCoord), 20), true);
    assert.equal(canViewHrCapacity(mk(regularMember)), false);
    assert.equal(canViewHrCapacity(mk(advisory)), false);

    // 10E Impact Reports: Unit coordinator can manage own unit; Advisory & External denied
    assert.equal(canManageImpactReport(mk(sanatCoord), 20), true);
    assert.equal(canManageImpactReport(mk(sanatCoord), 10), false);
    assert.equal(canManageImpactReport(mk(advisory), 20), false);

    // 10F Artistic Pipeline: Artistic unit members/coordinators allowed; Advisory & External strictly blocked
    assert.equal(canAccessArtisticPipeline(mk(gad)), true);
    assert.equal(canAccessArtisticPipeline(mk(sanatCoord)), true);
    assert.equal(canAccessArtisticPipeline(mk(regularMember)), true); // member of sanat unit 20
    assert.equal(canAccessArtisticPipeline(mk(advisory)), false);
    assert.equal(canAccessArtisticPipeline(mk(externalArtist)), false);
  });

  it('produces localized Turkish onboarding quick guides for all 7 institutional personas', () => {
    const cases: [any, any][] = [
      ['executive', 'general_artistic_director'],
      ['executive', 'secretary_general'],
      ['coordinator', 'member'],
      ['responsible', 'member'],
      ['member', 'member'],
      ['advisory_board', 'advisory_board'],
      ['ensemble', 'member'],
    ];
    for (const [persona, role] of cases) {
      const guide = getRoleOnboardingGuide(persona, role);
      assert.ok(guide.roleLabel.length > 3);
      assert.ok(guide.steps.length >= 3);
      assert.ok(guide.shortcuts.length >= 2);
    }
  });
});






