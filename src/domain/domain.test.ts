import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canAppointCoordinator,
  canAppointResponsible,
  canConfigureDelegatedPermissions,
  canModifyGlobalRole,
  canAccessScoreAsset,
  getEffectiveUnitPermissions,
  validateCoordinatorAppointment,
  validateResponsibleAppointment,
} from './governance.ts';
import {
  canAccessChannel,
  canAccessDocument,
  canAccessHrRecords,
  canAccessMeeting,
  canAccessTask,
  canManageOrgDiagrams,
  canManageTargetUser,
  canPublishAnnouncement,
  canUploadEnsembleScore,
  isExternalArtistOnly,
  type AuthzContext,
} from './authorization.ts';
import { resolveUnitBlueprint } from './moduleRegistry.ts';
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

  it('rejects assigning a user as active coordinator of two units simultaneously', () => {
    const res = validateCoordinatorAppointment(baseSnapshot, 4, coordArt.id);
    assert.equal(res.allowed, false);
    assert.match(res.reason ?? '', /aynı anda birden fazla/i);
  });

  it('prevents two active coordinators on the same unit when replace is disabled', () => {
    const res = validateCoordinatorAppointment(baseSnapshot, 3, regularMember.id, false);
    assert.equal(res.allowed, false);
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

    // SG, HR Coord, HR Resp can manage regular members, but NEVER GAD/SG or self status_change
    for (const actor of [sg, hrCoord, hrResp]) {
      const ctx = mkCtx(actor);
      assert.equal(canManageTargetUser(ctx, regularMember, 'edit_profile').allowed, true);
      assert.equal(canManageTargetUser(ctx, regularMember, 'status_change').allowed, true);
      assert.equal(canManageTargetUser(ctx, regularMember, 'security_action').allowed, true);
      assert.equal(canManageTargetUser(ctx, gad, 'edit_profile').allowed, false);
      assert.equal(canManageTargetUser(ctx, sg, 'edit_profile').allowed, false);
      assert.equal(canManageTargetUser(ctx, actor, 'status_change').allowed, false);
    }

    // Non-HR Coordinator and regular member are denied all user lifecycle actions
    assert.equal(canManageTargetUser(mkCtx(unitCoord), regularMember, 'edit_profile').allowed, false);
    assert.equal(canManageTargetUser(mkCtx(regularMember), regularMember, 'edit_profile').allowed, false);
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


