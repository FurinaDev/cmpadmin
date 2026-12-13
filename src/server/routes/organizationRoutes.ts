import type { Router } from 'express';
import type {
  AccountStatus,
  DelegatedPermissionKey,
  ExecutiveBoardChairpersonSource,
  ExecutiveBoardRosterMember,
  GlobalRole,
  UnitRecord,
} from '../../domain/types.ts';
import { DEFAULT_RESPONSIBLE_PERMISSIONS } from '../../domain/types.ts';
import {
  canAppointCoordinator,
  canAppointResponsible,
  canConfigureDelegatedPermissions,
  canManageExecutiveBoardRoster,
  canModifyGlobalRole,
  getEffectiveUnitPermissions,
  isExecutiveBoardMember,
  resolveBoardChairpersonUserId,
  validateBoardChairpersonAssignment,
  validateCoordinatorAppointment,
  validateExecutiveBoardMemberCandidate,
  validateResponsibleAppointment,
} from '../../domain/governance.ts';
import {
  canAccessAnnouncement,
  canAccessApproval,
  canAccessCalendarEvent,
  canAccessDocument,
  canAccessEnsembleProduction,
  canAccessHrRecords,
  canAccessMeeting,
  canAccessTask,
  canAccessUnitMailbox,
  canAccessUnitWorkspace,
  canCreateTaskInUnit,
  canCreateUserWithRole,
  canDecideApproval,
  canDeleteTargetUser,
  canManageTargetUser,
  canManageUsers,
  canViewFullUserDirectory,
  getUserUnitIds,
  isExecutive,
  type AuthzContext,
} from '../../domain/authorization.ts';
import { resolveUnitBlueprint } from '../../domain/moduleRegistry.ts';
import { computeUnitWorkloadMetrics, getIstanbulTodayIso, isTaskOverdue, sanitizeLinkedinUrl } from '../../domain/tasks.ts';
import { dbClient, getGovernanceSnapshotAsync, writeAuditLogAsync } from '../db.ts';
import { utcNowSql, utcOffsetSql } from '../database/client.ts';
import { generateOpaqueToken, hashPassword, hashToken, isValidEmail, safeJsonParse } from '../security.ts';
import { requireAuth, requireInternalUser, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import { sendHostingerMail } from '../integrations/hostingerMail.ts';

export async function buildUnitRecordsAsync(authz?: AuthzContext): Promise<
  (UnitRecord & {
    hasAccess: boolean;
    blueprint: ReturnType<typeof resolveUnitBlueprint>;
  })[]
> {
  const [units, coords, resps, memberships] = await Promise.all([
    dbClient.query<{
      id: number;
      slug: string;
      name: string;
      description: string;
      officialEmail: string;
      mailboxModel: 'independent' | 'alias' | 'forwarder';
      isActive: number;
      isFutureTemplate: number;
      enabledModulesJson: string;
      sortOrder: number;
    }>(
      `SELECT id, slug, name, description, official_email AS officialEmail,
              mailbox_model AS mailboxModel, is_active AS isActive,
              is_future_template AS isFutureTemplate, enabled_modules_json AS enabledModulesJson,
              sort_order AS sortOrder
       FROM units
       ORDER BY sort_order ASC, id ASC`,
    ),
    dbClient.query<{
      unitId: number;
      userId: number;
      assignedAt: string;
      userName: string;
      userEmail: string;
    }>(
      `SELECT c.unit_id AS unitId, c.user_id AS userId, c.assigned_at AS assignedAt,
              u.full_name AS userName, u.email AS userEmail
       FROM active_unit_coordinators c
       JOIN users u ON u.id = c.user_id`,
    ),
    dbClient.query<{
      unitId: number;
      userId: number;
      assignedAt: string;
      permJson: string;
      userName: string;
      userEmail: string;
    }>(
      `SELECT r.unit_id AS unitId, r.user_id AS userId, r.assigned_at AS assignedAt,
              r.delegated_permissions_json AS permJson,
              u.full_name AS userName, u.email AS userEmail
       FROM active_unit_responsibles r
       JOIN users u ON u.id = r.user_id`,
    ),
    dbClient.query<{ unitId: number; userId: number }>(
      'SELECT unit_id AS unitId, user_id AS userId FROM unit_memberships WHERE is_active = 1',
    ),
  ]);

  const coordMap = new Map(coords.map((c) => [Number(c.unitId), c]));
  const respMap = new Map(resps.map((r) => [Number(r.unitId), r]));

  return units.map((u) => {
    const unitId = Number(u.id);
    const memberIds = memberships.filter((m) => Number(m.unitId) === unitId).map((m) => Number(m.userId));
    const coord = coordMap.get(unitId);
    const resp = respMap.get(unitId);
    const showEmails = authz ? canViewFullUserDirectory(authz) : false;

    return {
      id: unitId,
      slug: u.slug,
      name: u.name,
      description: u.description,
      officialEmail: u.officialEmail,
      mailboxModel: u.mailboxModel,
      isActive: Boolean(u.isActive),
      isFutureTemplate: Boolean(u.isFutureTemplate),
      enabledModules: safeJsonParse<string[]>(u.enabledModulesJson, []),
      sortOrder: Number(u.sortOrder),
      coordinator: coord
        ? {
            unitId: Number(coord.unitId),
            userId: Number(coord.userId),
            userName: coord.userName,
            userEmail: showEmails ? coord.userEmail : undefined,
            assignedAt: coord.assignedAt,
          }
        : null,
      responsible: resp
        ? {
            unitId: Number(resp.unitId),
            userId: Number(resp.userId),
            userName: resp.userName,
            userEmail: showEmails ? resp.userEmail : undefined,
            assignedAt: resp.assignedAt,
            delegatedPermissions: safeJsonParse<DelegatedPermissionKey[]>(resp.permJson, []),
          }
        : null,
      memberCount: memberIds.length,
      memberIds,
      hasAccess: authz ? canAccessUnitWorkspace(authz, unitId) : false,
      blueprint: resolveUnitBlueprint({
        slug: u.slug,
        name: u.name,
        description: u.description,
        officialEmail: u.officialEmail,
      }),
    };
  });
}

export async function buildExecutiveBoardRosterAsync(showEmails = false): Promise<{
  chair: {
    id: number;
    fullName: string;
    title: string;
    globalRole: GlobalRole;
    source: ExecutiveBoardChairpersonSource;
    assignedAt: string | null;
  } | null;
  chairSource: ExecutiveBoardChairpersonSource;
  generalArtisticDirector: { id: number; fullName: string; title: string; globalRole: GlobalRole } | null;
  secretaryGeneral: { id: number; fullName: string; title: string; globalRole: GlobalRole } | null;
  coordinators: Array<{
    userId: number;
    fullName: string;
    title: string;
    globalRole: GlobalRole;
    unitId: number;
    unitName: string;
    unitSlug: string;
    assignedAt: string;
  }>;
  appointedMembers: Array<{
    userId: number;
    fullName: string;
    email?: string;
    title: string;
    globalRole: GlobalRole;
    seatTitle: string;
    membershipType: 'appointed' | 'ex_officio';
    appointedAt: string;
    notes: string;
  }>;
  members: ExecutiveBoardRosterMember[];
  governanceRule: string;
  recurrencePolicy: {
    cadence: string;
    defaultDurationMinutes: number;
    rrule: string;
    timeConfigurableNote: string;
  };
}> {
  const [sg, gad, coordinators, appointedRows, settingsRow] = await Promise.all([
    dbClient.get<{ id: number; fullName: string; email: string; title: string; globalRole: GlobalRole }>(
      `SELECT id, full_name AS fullName, email, title, global_role AS globalRole
       FROM users WHERE global_role = 'secretary_general' AND is_active = 1 ORDER BY id ASC LIMIT 1`,
    ),
    dbClient.get<{ id: number; fullName: string; email: string; title: string; globalRole: GlobalRole }>(
      `SELECT id, full_name AS fullName, email, title, global_role AS globalRole
       FROM users WHERE global_role = 'general_artistic_director' AND is_active = 1 ORDER BY id ASC LIMIT 1`,
    ),
    dbClient.query<{
      userId: number;
      fullName: string;
      email: string;
      title: string;
      globalRole: GlobalRole;
      unitId: number;
      unitName: string;
      unitSlug: string;
      assignedAt: string;
    }>(
      `SELECT u.id AS userId, u.full_name AS fullName, u.email, u.title, u.global_role AS globalRole,
              un.id AS unitId, un.name AS unitName, un.slug AS unitSlug, c.assigned_at AS assignedAt
       FROM active_unit_coordinators c
       JOIN users u ON u.id = c.user_id AND u.is_active = 1
       JOIN units un ON un.id = c.unit_id AND un.is_active = 1
       ORDER BY un.sort_order ASC, un.id ASC`,
    ),
    dbClient
      .query<{
        userId: number;
        fullName: string;
        email: string;
        title: string;
        globalRole: GlobalRole;
        seatTitle: string;
        membershipType: 'appointed' | 'ex_officio';
        appointedAt: string;
        notes: string;
      }>(
        `SELECT e.user_id AS userId, u.full_name AS fullName, u.email, u.title, u.global_role AS globalRole,
                e.seat_title AS seatTitle, e.membership_type AS membershipType,
                e.appointed_at AS appointedAt, COALESCE(e.notes, '') AS notes
         FROM executive_board_members e
         JOIN users u ON u.id = e.user_id AND u.is_active = 1
         WHERE e.is_active = 1
         ORDER BY e.appointed_at ASC, e.id ASC`,
      )
      .catch(() => []),
    dbClient
      .get<{
        chairpersonUserId: number | null;
        chairpersonSource: ExecutiveBoardChairpersonSource;
        chairpersonAssignedAt: string | null;
      }>(
        `SELECT s.chairperson_user_id AS chairpersonUserId,
                s.chairperson_source AS chairpersonSource,
                s.chairperson_assigned_at AS chairpersonAssignedAt
         FROM executive_board_settings s
         WHERE s.id = 1`,
      )
      .catch(() => undefined),
  ]);

  const rosterMap = new Map<
    number,
    {
      userId: number;
      fullName: string;
      email: string;
      title: string;
      globalRole: GlobalRole;
      seatTitle: string;
      sources: Set<'general_artistic_director' | 'secretary_general' | 'unit_coordinator' | 'appointed'>;
      coordinatedUnits: { unitId: number; unitName: string; unitSlug: string }[];
    }
  >();

  const ensureEntry = (u: { id: number; fullName: string; email: string; title: string; globalRole: GlobalRole }) => {
    const uid = Number(u.id);
    let entry = rosterMap.get(uid);
    if (!entry) {
      entry = {
        userId: uid,
        fullName: u.fullName,
        email: u.email,
        title: u.title,
        globalRole: u.globalRole,
        seatTitle: '',
        sources: new Set(),
        coordinatedUnits: [],
      };
      rosterMap.set(uid, entry);
    }
    return entry;
  };

  if (sg) {
    ensureEntry(sg).sources.add('secretary_general');
  }
  if (gad) {
    ensureEntry(gad).sources.add('general_artistic_director');
  }
  for (const c of coordinators) {
    const entry = ensureEntry({
      id: Number(c.userId),
      fullName: c.fullName,
      email: c.email,
      title: c.title,
      globalRole: c.globalRole,
    });
    entry.sources.add('unit_coordinator');
    if (!entry.coordinatedUnits.some((u) => u.unitId === Number(c.unitId))) {
      entry.coordinatedUnits.push({
        unitId: Number(c.unitId),
        unitName: c.unitName,
        unitSlug: c.unitSlug,
      });
    }
  }
  for (const a of appointedRows) {
    const entry = ensureEntry({
      id: Number(a.userId),
      fullName: a.fullName,
      email: a.email,
      title: a.title,
      globalRole: a.globalRole,
    });
    entry.sources.add('appointed');
    if (a.seatTitle) entry.seatTitle = a.seatTitle;
  }

  // Resolve chairperson: explicit assigned chair (only if still an active board member), else Secretary General default
  const explicitChairId =
    settingsRow?.chairpersonUserId && rosterMap.has(Number(settingsRow.chairpersonUserId))
      ? Number(settingsRow.chairpersonUserId)
      : null;

  const chairResolution = resolveBoardChairpersonUserId(
    {
      activeCoordinators: coordinators.map((c) => ({ unitId: Number(c.unitId), userId: Number(c.userId) })),
      activeResponsibles: [],
      memberships: [],
      executiveBoardMembers: appointedRows.map((a) => ({
        userId: Number(a.userId),
        seatTitle: a.seatTitle,
        membershipType: a.membershipType,
      })),
      boardChairpersonUserId: explicitChairId,
    },
    sg ? Number(sg.id) : null,
  );

  const chairEntry = chairResolution.userId ? rosterMap.get(chairResolution.userId) || null : null;

  const members: ExecutiveBoardRosterMember[] = Array.from(rosterMap.values()).map((entry) => {
    const isChair = chairEntry !== null && entry.userId === chairEntry.userId;
    const isAppointed = entry.sources.has('appointed');
    const isNatural =
      entry.sources.has('general_artistic_director') ||
      entry.sources.has('secretary_general') ||
      entry.sources.has('unit_coordinator');

    const roleParts: string[] = [];
    if (isChair) roleParts.push('Yürütme Kurulu Başkanı');
    if (entry.sources.has('secretary_general')) roleParts.push('Genel Sekreter');
    if (entry.sources.has('general_artistic_director')) roleParts.push('Genel Sanat Yönetmeni');
    if (entry.coordinatedUnits.length === 1) {
      roleParts.push(`${entry.coordinatedUnits[0].unitName} Koordinatörü`);
    } else if (entry.coordinatedUnits.length > 1) {
      roleParts.push(
        `${entry.coordinatedUnits.map((u) => u.unitName.replace(' Koordinatörlüğü', '')).join(' & ')} Koordinatörü`,
      );
    }
    if (isAppointed && !isNatural) {
      roleParts.push(entry.seatTitle || 'Yürütme Kurulu Üyesi');
    }

    const firstUnit = entry.coordinatedUnits[0] || null;
    return {
      userId: entry.userId,
      fullName: entry.fullName,
      email: showEmails ? entry.email : undefined,
      title: entry.title,
      globalRole: entry.globalRole,
      boardRole: roleParts.join(' · ') || 'Yürütme Kurulu Üyesi',
      seatTitle: entry.seatTitle || (isAppointed && !isNatural ? 'Yürütme Kurulu Üyesi' : ''),
      membershipSources: Array.from(entry.sources),
      isAppointedMember: isAppointed,
      isNaturalMember: isNatural,
      isChair,
      coordinatedUnits: entry.coordinatedUnits,
      unitId: firstUnit ? firstUnit.unitId : null,
      unitName: firstUnit ? firstUnit.unitName : null,
      unitSlug: firstUnit ? firstUnit.unitSlug : null,
    };
  });

  // Sort deterministically: Chair -> GAD -> SG -> Coordinators -> Appointed Members
  members.sort((a, b) => {
    if (a.isChair !== b.isChair) return a.isChair ? -1 : 1;
    const rank = (m: ExecutiveBoardRosterMember) => {
      if (m.membershipSources.includes('general_artistic_director')) return 1;
      if (m.membershipSources.includes('secretary_general')) return 2;
      if (m.membershipSources.includes('unit_coordinator')) return 3;
      return 4;
    };
    const diff = rank(a) - rank(b);
    return diff !== 0 ? diff : a.fullName.localeCompare(b.fullName, 'tr');
  });

  return {
    chair: chairEntry
      ? {
          id: chairEntry.userId,
          fullName: chairEntry.fullName,
          title: chairEntry.title,
          globalRole: chairEntry.globalRole,
          source: chairResolution.source,
          assignedAt: chairResolution.source === 'assigned' ? settingsRow?.chairpersonAssignedAt || null : null,
        }
      : null,
    chairSource: chairResolution.source,
    generalArtisticDirector: gad
      ? { id: Number(gad.id), fullName: gad.fullName, title: gad.title, globalRole: gad.globalRole }
      : null,
    secretaryGeneral: sg
      ? { id: Number(sg.id), fullName: sg.fullName, title: sg.title, globalRole: sg.globalRole }
      : null,
    coordinators: coordinators.map((c) => ({
      userId: Number(c.userId),
      fullName: c.fullName,
      title: c.title,
      globalRole: c.globalRole,
      unitId: Number(c.unitId),
      unitName: c.unitName,
      unitSlug: c.unitSlug,
      assignedAt: c.assignedAt,
    })),
    appointedMembers: appointedRows.map((a) => ({
      userId: Number(a.userId),
      fullName: a.fullName,
      email: showEmails ? a.email : undefined,
      title: a.title,
      globalRole: a.globalRole,
      seatTitle: a.seatTitle || 'Yürütme Kurulu Üyesi',
      membershipType: a.membershipType === 'ex_officio' ? 'ex_officio' : 'appointed',
      appointedAt: a.appointedAt,
      notes: a.notes || '',
    })),
    members,
    governanceRule:
      'Yürütme Kurulu; aktif Birim Koordinatörleri (bir kişi birden fazla birimin koordinatörü olabilir), koordinatör olmayan atanmış Kurul Üyeleri, Genel Sekreter ve Genel Sanat Yönetmeninden oluşur. Kurul başkanlığı varsayılan olarak Genel Sekreterdedir ve gerektiğinde başka bir Kurul üyesine devredilebilir.',
    recurrencePolicy: {
      cadence: 'Ayda 2 kez (Her ayın 2. ve 4. Pazartesi akşamı)',
      defaultDurationMinutes: 60,
      rrule: 'FREQ=MONTHLY;BYDAY=2MO,4MO',
      timeConfigurableNote: 'Başlangıç saati kurul takvimine göre belirlenir.',
    },
  };
}

export function createOrganizationRouter(): Router {
  const router = createAsyncRouter();
  router.use('/units', requireAuth, requireInternalUser);
  router.use('/users', requireAuth, requireInternalUser);
  router.use('/executive-board', requireAuth, requireInternalUser);

  // Strictly role-scoped dashboard overview
  router.get('/dashboard/overview', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const authz = req.authz!;
    const exec = isExecutive(user);
    const isAnyCoordinator = authz.snapshot.activeCoordinators.some((c) => c.userId === user.id);

    const [
      units,
      rawTasks,
      pendingApprovals,
      openExecutiveRequests,
      recentResolutions,
      rawEvents,
      rawAnnouncements,
      recentAudit,
      activeProductions,
      rawSurveys,
      activeUserRow,
      openResolutionsRow,
    ] = await Promise.all([
      buildUnitRecordsAsync(authz),
      dbClient.query<{
        id: number;
        code: string;
        title: string;
        status: string;
        priority: string;
        unitId: number | null;
        unitName: string | null;
        dueDate: string | null;
        assigneeId: number | null;
        creatorId: number;
        isCrossUnit: number;
        assigneeName: string | null;
      }>(
        `SELECT t.id, t.code, t.title, t.status, t.priority, t.unit_id AS unitId,
                u.name AS unitName, t.due_date AS dueDate, t.assignee_id AS assigneeId,
                t.creator_id AS creatorId, t.is_cross_unit AS isCrossUnit,
                au.full_name AS assigneeName
         FROM tasks t
         LEFT JOIN units u ON u.id = t.unit_id
         LEFT JOIN users au ON au.id = t.assignee_id`,
      ),
      exec || isAnyCoordinator
        ? dbClient.query<{
            id: number;
            title: string;
            category: string;
            status: string;
            unitId: number | null;
            requestedBy: number;
            createdAt: string;
            unitName: string | null;
          }>(
            `SELECT a.id, a.title, a.category, a.status, a.unit_id AS unitId, a.requested_by AS requestedBy,
                    a.created_at AS createdAt, u.name AS unitName
             FROM approvals a
             LEFT JOIN units u ON u.id = a.unit_id
             WHERE a.status IN ('submitted', 'under_review')
             ORDER BY a.created_at DESC
             LIMIT 12`,
          )
        : Promise.resolve([]),
      exec
        ? dbClient.query(
            `SELECT id, title, priority, status, due_date AS dueDate
             FROM executive_requests
             WHERE status != 'completed'
             ORDER BY due_date ASC
             LIMIT 6`,
          )
        : Promise.resolve([]),
      exec || isAnyCoordinator
        ? dbClient.query(
            `SELECT r.id, r.ref_code AS refCode, r.decision_date AS decisionDate,
                    r.decision_text AS decisionText, r.status, r.deadline, u.name AS unitName
             FROM board_resolutions r
             LEFT JOIN units u ON u.id = r.responsible_unit_id
             ORDER BY r.decision_date DESC, r.id DESC
             LIMIT 5`,
          )
        : Promise.resolve([]),
      dbClient.query<{
        id: number;
        title: string;
        scope: string;
        unitId: number | null;
        startAt: string;
        location: string;
        eventType: string;
        creatorId: number;
      }>(
        `SELECT id, title, scope, unit_id AS unitId, start_at AS startAt, location, event_type AS eventType, creator_id AS creatorId
         FROM calendar_events
         ORDER BY start_at ASC
         LIMIT 25`,
      ),
      dbClient.query<any>(
        `SELECT a.id, a.title, a.body, a.audience_type AS audienceType, a.unit_id AS unitId,
                a.is_pinned AS isPinned, a.requires_acknowledgement AS requiresAcknowledgement,
                a.published_at AS publishedAt, a.expires_at AS expiresAt,
                u.full_name AS authorName, un.name AS unitName,
                EXISTS(SELECT 1 FROM announcement_reads r WHERE r.announcement_id = a.id AND r.user_id = ?) AS acknowledged
         FROM announcements a
         JOIN users u ON u.id = a.author_id
         LEFT JOIN units un ON un.id = a.unit_id
         ORDER BY a.is_pinned DESC, a.published_at DESC
         LIMIT 15`,
        [user.id],
      ),
      exec
        ? dbClient.query(
            `SELECT id, actor_name AS actorName, action, target_type AS targetType, target_id AS targetId, created_at AS createdAt
             FROM audit_logs
             ORDER BY id DESC
             LIMIT 8`,
          )
        : Promise.resolve([]),
      dbClient.query<{
        id: number;
        title: string;
        concertDate: string;
        venue: string;
        status: string;
        accessibilityStatus: string;
      }>(
        'SELECT id, title, concert_date AS concertDate, venue, status, accessibility_status AS accessibilityStatus FROM ensemble_productions ORDER BY concert_date ASC',
      ),
      dbClient.query<any>(
        `SELECT id, title, audience_type AS audienceType, unit_id AS unitId, closes_at AS closesAt,
                EXISTS(SELECT 1 FROM survey_responses sr WHERE sr.survey_id = surveys.id AND sr.respondent_id = ?) AS hasResponded
         FROM surveys WHERE status = 'active'
         ORDER BY created_at DESC LIMIT 6`,
        [user.id],
      ),
      exec
        ? dbClient.get<{ c: number }>('SELECT COUNT(*) AS c FROM users WHERE is_active = 1')
        : Promise.resolve(undefined),
      exec || isAnyCoordinator
        ? dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM board_resolutions WHERE status IN ('adopted', 'in_progress')")
        : Promise.resolve(undefined),
    ]);

    const visibleTasks = rawTasks.filter((t) =>
      canAccessTask(authz, {
        unitId: t.unitId !== null ? Number(t.unitId) : null,
        creatorId: Number(t.creatorId),
        assigneeId: t.assigneeId !== null ? Number(t.assigneeId) : null,
        isCrossUnit: Boolean(t.isCrossUnit),
      }),
    );

    const todayIstanbul = getIstanbulTodayIso();
    const openTasks = visibleTasks.filter((t) => !['completed', 'cancelled'].includes(t.status));
    const completedTasks = visibleTasks.filter((t) => t.status === 'completed');
    const overdueTasks = visibleTasks.filter((t) =>
      isTaskOverdue({ status: t.status as any, dueDate: t.dueDate }, todayIstanbul),
    );
    const myTasks = openTasks.filter((t) => Number(t.assigneeId) === user.id);

    const coordinatedUnitIds = new Set(
      authz.snapshot.activeCoordinators.filter((c) => c.userId === user.id).map((c) => c.unitId),
    );
    const responsibleUnitIds = new Set(
      authz.snapshot.activeResponsibles.filter((r) => r.userId === user.id).map((r) => r.unitId),
    );

    const visibleUnitsForRadar = exec
      ? units.filter((u) => u.isActive)
      : coordinatedUnitIds.size > 0
        ? units.filter((u) => u.isActive && coordinatedUnitIds.has(u.id))
        : responsibleUnitIds.size > 0
          ? units.filter((u) => u.isActive && responsibleUnitIds.has(u.id))
          : [];

    const scopedPendingApprovals = pendingApprovals
      .filter((a) =>
        canAccessApproval(authz, {
          unitId: a.unitId !== null ? Number(a.unitId) : null,
          requestedBy: Number(a.requestedBy),
        }),
      )
      .map((a) => ({
        ...a,
        canDecide: canDecideApproval(authz, {
          category: a.category,
          unitId: a.unitId !== null ? Number(a.unitId) : null,
          requestedBy: Number(a.requestedBy),
        }).allowed,
      }))
      .slice(0, 8);

    const canCreateTask =
      exec ||
      units.some((u) => u.isActive && u.hasAccess && canCreateTaskInUnit(authz, u.id).allowed);

    const workloadRadar = computeUnitWorkloadMetrics(
      visibleUnitsForRadar.map((u) => ({ id: u.id, name: u.name, slug: u.slug, isActive: u.isActive })),
      visibleTasks.map((t) => ({
        unitId: t.unitId !== null ? Number(t.unitId) : null,
        status: t.status as any,
        priority: t.priority as any,
        dueDate: t.dueDate,
      })),
      todayIstanbul,
    );

    const upcomingEvents = rawEvents
      .filter((ev) => canAccessCalendarEvent(authz, ev))
      .slice(0, 6);

    const officialAnnouncements = rawAnnouncements
      .filter((a) => canAccessAnnouncement(authz, { audienceType: a.audienceType, unitId: a.unitId }))
      .slice(0, 5)
      .map((a) => ({
        ...a,
        isPinned: Boolean(a.isPinned),
        requiresAcknowledgement: Boolean(a.requiresAcknowledgement),
        acknowledged: Boolean(a.acknowledged),
      }));

    const visibleProductions = activeProductions.filter((p) => canAccessEnsembleProduction(authz, Number(p.id)));

    const openSurveys = rawSurveys.filter((s) => {
      if (exec || s.audienceType === 'organization') return true;
      if (s.audienceType === 'unit' && s.unitId) return canAccessUnitWorkspace(authz, Number(s.unitId));
      if (s.audienceType === 'ensemble') return authz.ensembleAssignments.length > 0 || user.globalRole === 'ensemble_only';
      if (s.audienceType === 'executive_board') return isAnyCoordinator;
      return false;
    });

    const activeUserCount = exec ? Number(activeUserRow?.c || 0) : null;
    const openResolutionsCount = exec || isAnyCoordinator ? Number(openResolutionsRow?.c || 0) : 0;

    const delegatedSummary = authz.snapshot.activeResponsibles
      .filter((r) => r.userId === user.id)
      .map((r) => {
        const unit = units.find((u) => u.id === r.unitId);
        return {
          unitId: r.unitId,
          unitName: unit?.name || '',
          unitSlug: unit?.slug || '',
          delegatedPermissions: r.delegatedPermissions,
        };
      });

    const coordinatedUnits = authz.snapshot.activeCoordinators
      .filter((c) => c.userId === user.id)
      .map((c) => {
        const unit = units.find((u) => u.id === c.unitId);
        return {
          unitId: c.unitId,
          unitName: unit?.name || '',
          unitSlug: unit?.slug || '',
        };
      });

    // Real DB metrics for distinct GAD & Secretary General dashboards + Activity Feed & Unit Capacity
    const [
      activeProjectsRow,
      upcomingEventsCountRow,
      openCallsRow,
      activeFundingRow,
      pendingAutoRow,
      openRisksRow,
      openHelpdeskRow,
      activeContractsRow,
      braillePendingRow,
      upcomingBoardMeetings,
      recentMeetings,
      recentDocs,
    ] = await Promise.all([
      dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM projects WHERE status NOT IN ('completed','archived')"),
      dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM events WHERE status NOT IN ('completed','cancelled')"),
      dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM artistic_open_calls WHERE status IN ('open','jury_review')"),
      dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM funding_opportunities WHERE application_status IN ('takipte','hazirlikta','basvuruldu')"),
      exec
        ? dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM automation_approval_queue WHERE status = 'pending_approval'")
        : Promise.resolve({ c: 0 }),
      exec
        ? dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM risk_register WHERE status != 'closed'")
        : Promise.resolve({ c: 0 }),
      exec
        ? dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM helpdesk_tickets WHERE status IN ('open','in_progress')")
        : Promise.resolve({ c: 0 }),
      exec
        ? dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM contracts WHERE status IN ('active','expiring_soon')")
        : Promise.resolve({ c: 0 }),
      dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM accessibility_braille_jobs WHERE stage != 'delivered'"),
      exec || isAnyCoordinator
        ? dbClient.query<any>(
            `SELECT id, title, meeting_type AS meetingType, scheduled_at AS scheduledAt, google_meet_url AS googleMeetUrl, status
             FROM board_meetings WHERE status != 'cancelled' ORDER BY scheduled_at DESC LIMIT 5`,
          )
        : Promise.resolve([]),
      dbClient.query<any>(
        `SELECT id, title, meeting_type AS meetingType, unit_id AS unitId, created_by AS createdBy, scheduled_at AS scheduledAt, created_at AS createdAt
         FROM board_meetings ORDER BY id DESC LIMIT 6`,
      ),
      dbClient.query<any>(
        `SELECT id, title, category, access_level AS accessLevel, unit_id AS unitId, uploaded_by AS uploadedBy, created_at AS createdAt
         FROM documents ORDER BY id DESC LIMIT 6`,
      ),
    ]);

    const unitCapacityBreakdown = visibleUnitsForRadar.map((u) => {
      const unitTasks = visibleTasks.filter((t) => Number(t.unitId) === u.id);
      const open = unitTasks.filter((t) => !['completed', 'cancelled'].includes(t.status)).length;
      const done = unitTasks.filter((t) => t.status === 'completed').length;
      const overdue = unitTasks.filter((t) =>
        isTaskOverdue({ status: t.status as any, dueDate: t.dueDate }, todayIstanbul),
      ).length;
      const members = Math.max(0, u.memberCount);
      return {
        unitId: u.id,
        unitSlug: u.slug,
        unitName: u.name,
        memberCount: members,
        coordinatorName: u.coordinator?.userName || null,
        responsibleName: u.responsible?.userName || null,
        openTasks: open,
        completedTasks: done,
        overdueTasks: overdue,
        tasksPerMember: members > 0 ? Number((open / members).toFixed(1)) : open,
      };
    });

    const unifiedActivityFeed: {
      id: string;
      type: 'task' | 'announcement' | 'resolution' | 'meeting' | 'document' | 'audit';
      title: string;
      subtitle: string;
      timestamp: string;
      path: string;
    }[] = [];

    for (const a of officialAnnouncements.slice(0, 4)) {
      unifiedActivityFeed.push({
        id: `ann-${a.id}`,
        type: 'announcement',
        title: a.title,
        subtitle: `Resmi Duyuru · ${a.authorName}`,
        timestamp: a.publishedAt,
        path: '/announcements',
      });
    }
    for (const m of recentMeetings) {
      if (
        canAccessMeeting(authz, {
          meetingType: m.meetingType,
          unitId: m.unitId !== null ? Number(m.unitId) : null,
          createdBy: Number(m.createdBy),
        })
      ) {
        unifiedActivityFeed.push({
          id: `mtg-${m.id}`,
          type: 'meeting',
          title: m.title,
          subtitle: m.meetingType === 'executive_board' ? 'Yürütme Kurulu Toplantısı' : 'Birim Toplantısı',
          timestamp: m.createdAt || m.scheduledAt,
          path: '/secretariat',
        });
      }
    }
    for (const d of recentDocs) {
      if (
        canAccessDocument(authz, {
          accessLevel: d.accessLevel,
          unitId: d.unitId !== null ? Number(d.unitId) : null,
          uploadedBy: Number(d.uploadedBy),
        })
      ) {
        unifiedActivityFeed.push({
          id: `doc-${d.id}`,
          type: 'document',
          title: d.title,
          subtitle: `Belge · ${d.category}`,
          timestamp: d.createdAt,
          path: '/documents',
        });
      }
    }
    for (const r of (recentResolutions as any[]).slice(0, 3)) {
      unifiedActivityFeed.push({
        id: `res-${r.id}`,
        type: 'resolution',
        title: `${r.refCode} · ${String(r.decisionText).slice(0, 64)}`,
        subtitle: `Yürütme Kurulu Kararı`,
        timestamp: r.decisionDate,
        path: '/secretariat',
      });
    }
    unifiedActivityFeed.sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));

    const persona =
      user.globalRole === 'general_artistic_director'
        ? 'general_artistic_director'
        : user.globalRole === 'secretary_general'
          ? 'secretary_general'
          : user.globalRole === 'ensemble_only'
            ? 'ensemble_member'
            : user.globalRole === 'advisory_board'
              ? 'advisory_board'
              : coordinatedUnits.length > 0
                ? 'unit_coordinator'
                : delegatedSummary.length > 0
                  ? 'unit_responsible'
                  : 'unit_member';

    const todayTasks =
      persona === 'unit_member' || persona === 'advisory_board' || persona === 'ensemble_member'
        ? myTasks.slice(0, 10)
        : openTasks
            .filter(
              (t) =>
                (t.dueDate && String(t.dueDate).slice(0, 10) <= todayIstanbul) ||
                Number(t.assigneeId) === user.id ||
                t.priority === 'critical' ||
                t.priority === 'high',
            )
            .slice(0, 10);

    const upcomingDates: {
      id: string;
      kind: 'calendar' | 'task' | 'production';
      title: string;
      date: string;
      subtitle: string;
      path: string;
    }[] = [
      ...upcomingEvents.map((ev) => ({
        id: `cal-${ev.id}`,
        kind: 'calendar' as const,
        title: ev.title,
        date: ev.startAt,
        subtitle: ev.location || 'Takvim Etkinliği',
        path: '/calendar',
      })),
      ...(persona === 'advisory_board'
        ? []
        : (persona === 'unit_member' ? myTasks : openTasks)
            .filter((t) => Boolean(t.dueDate))
            .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))
            .slice(0, 5)
            .map((t) => ({
              id: `task-${t.id}`,
              kind: 'task' as const,
              title: `${t.code} · ${t.title}`,
              date: String(t.dueDate),
              subtitle: t.unitName ? `${t.unitName} · Görev Teslimi` : 'Görev Teslimi',
              path: '/tasks',
            }))),
      ...(persona === 'advisory_board'
        ? []
        : visibleProductions
            .filter((p) => Boolean(p.concertDate))
            .slice(0, 3)
            .map((p) => ({
              id: `prod-${p.id}`,
              kind: 'production' as const,
              title: p.title,
              date: p.concertDate,
              subtitle: p.venue || 'Ensemble Prodüksiyonu',
              path: '/ensemble',
            }))),
    ]
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))
      .slice(0, 8);

    res.json({
      todayIstanbul,
      persona,
      canCreateTask,
      kpis: {
        activeUnits: units.filter((u) => u.isActive).length,
        accessibleUnits: units.filter((u) => u.isActive && u.hasAccess).length,
        openTasks: persona === 'unit_member' ? myTasks.length : openTasks.length,
        completedTasks: completedTasks.length,
        overdueTasks:
          persona === 'unit_member'
            ? myTasks.filter((t) => isTaskOverdue({ status: t.status as any, dueDate: t.dueDate }, todayIstanbul)).length
            : overdueTasks.length,
        myOpenTasks: myTasks.length,
        pendingApprovals: scopedPendingApprovals.filter((a) => a.canDecide).length,
        openResolutions: openResolutionsCount,
        activeUsers: activeUserCount,
        visibleProductions: visibleProductions.length,
      },
      executiveMetrics: {
        activeProjects: Number(activeProjectsRow?.c || 0),
        upcomingConcertsAndEvents: Number(upcomingEventsCountRow?.c || 0),
        activeOpenCalls: Number(openCallsRow?.c || 0),
        activeFundingOpportunities: Number(activeFundingRow?.c || 0),
        pendingAutomationApprovals: Number(pendingAutoRow?.c || 0),
        openRisks: Number(openRisksRow?.c || 0),
        openHelpdeskTickets: Number(openHelpdeskRow?.c || 0),
        activeContracts: Number(activeContractsRow?.c || 0),
        braillePendingJobs: Number(braillePendingRow?.c || 0),
        unacknowledgedAnnouncements: officialAnnouncements.filter((a) => a.requiresAcknowledgement && !a.acknowledged).length,
      },
      upcomingBoardMeetings,
      unifiedActivityFeed: unifiedActivityFeed.slice(0, 10),
      unitCapacityBreakdown,
      workloadRadar,
      todayTasks,
      upcomingDates,
      myTasks: myTasks.slice(0, 10),
      overdueList: overdueTasks.slice(0, 6),
      pendingApprovals: scopedPendingApprovals,
      openExecutiveRequests,
      recentResolutions,
      upcomingEvents,
      officialAnnouncements,
      openSurveys,
      visibleProductions,
      recentAudit,
      coordinatedUnits,
      delegatedSummary,
      accessibleUnits: units.filter((u) => u.isActive && u.hasAccess),
    });
  });

  // Users directory (restricts sensitive fields and lifecycle visibility to authorized directory viewers / user managers)
  router.get('/users', requireAuth, async (req: AuthedRequest, res) => {
    const fullAccess = canViewFullUserDirectory(req.authz!);
    const userMgmt = canManageUsers(req.authz!);
    const rawStatus = String(req.query.status || 'active');
    const statusFilter = userMgmt && ['active', 'frozen', 'archived', 'all'].includes(rawStatus) ? rawStatus : 'active';

    let whereClause = "WHERE is_active = 1 AND (account_status IS NULL OR account_status = 'active')";
    if (statusFilter === 'frozen') {
      whereClause = "WHERE account_status = 'frozen'";
    } else if (statusFilter === 'archived') {
      whereClause = "WHERE account_status = 'archived' OR (is_active = 0 AND (account_status IS NULL OR account_status = 'archived'))";
    } else if (statusFilter === 'all') {
      whereClause = '';
    }

    const [rows, memberships, coords, resps, boardMembers, boardSettings] = await Promise.all([
      dbClient.query<{
        id: number;
        email: string;
        archivedEmail: string;
        fullName: string;
        globalRole: GlobalRole;
        title: string;
        phone: string;
        linkedinUrl: string;
        skillsJson: string;
        isActive: number;
        accountStatus?: AccountStatus;
        emailVerified?: number;
        mustResetPassword?: number;
        frozenAt?: string | null;
        archivedAt?: string | null;
        createdAt: string;
      }>(
        `SELECT id, email, archived_email AS archivedEmail, full_name AS fullName, global_role AS globalRole,
                title, phone, linkedin_url AS linkedinUrl, skills_json AS skillsJson, is_active AS isActive,
                account_status AS accountStatus, email_verified AS emailVerified,
                must_reset_password AS mustResetPassword, frozen_at AS frozenAt,
                archived_at AS archivedAt, created_at AS createdAt
         FROM users
         ${whereClause}
         ORDER BY id ASC`,
      ),
      fullAccess || userMgmt
        ? dbClient.query<{ userId: number; unitId: number }>('SELECT user_id AS userId, unit_id AS unitId FROM unit_memberships WHERE is_active = 1')
        : Promise.resolve([]),
      dbClient.query<{ userId: number; unitId: number }>('SELECT user_id AS userId, unit_id AS unitId FROM active_unit_coordinators'),
      fullAccess || userMgmt
        ? dbClient.query<{ userId: number; unitId: number }>('SELECT user_id AS userId, unit_id AS unitId FROM active_unit_responsibles')
        : Promise.resolve([]),
      dbClient
        .query<{ userId: number; seatTitle: string }>('SELECT user_id AS userId, seat_title AS seatTitle FROM executive_board_members WHERE is_active = 1')
        .catch(() => []),
      dbClient
        .get<{ chairpersonUserId: number | null }>(
          'SELECT u.id AS chairpersonUserId FROM executive_board_settings s JOIN users u ON u.id = s.chairperson_user_id AND u.is_active = 1 WHERE s.id = 1',
        )
        .catch(() => undefined),
    ]);

    const appointedBoardMap = new Map(boardMembers.map((b) => [Number(b.userId), b.seatTitle || 'Yürütme Kurulu Üyesi']));
    const sgRow = rows.find((u) => u.globalRole === 'secretary_general' && Boolean(u.isActive));
    const resolvedChairId = boardSettings?.chairpersonUserId
      ? Number(boardSettings.chairpersonUserId)
      : sgRow
        ? Number(sgRow.id)
        : null;

    res.json({
      fullDirectoryAccess: fullAccess,
      canManageUsers: userMgmt,
      users: rows.map((u) => {
        const uid = Number(u.id);
        const canSeePrivate = fullAccess || userMgmt || uid === req.user!.id;
        const resolvedStatus: AccountStatus = (u.accountStatus || (u.isActive ? 'active' : 'archived')) as AccountStatus;
        const displayEmail = resolvedStatus === 'archived' && u.archivedEmail ? u.archivedEmail : u.email;
        const userCoordUnits = coords.filter((c) => Number(c.userId) === uid).map((c) => Number(c.unitId));
        const isAppointedBoard = appointedBoardMap.has(uid);
        const isBoardMember =
          Boolean(u.isActive) &&
          u.globalRole !== 'advisory_board' &&
          u.globalRole !== 'external_collaborator' &&
          (u.globalRole === 'general_artistic_director' ||
            u.globalRole === 'secretary_general' ||
            userCoordUnits.length > 0 ||
            isAppointedBoard);
        return {
          id: uid,
          email: canSeePrivate ? displayEmail : '',
          fullName: u.fullName,
          globalRole: u.globalRole,
          title: u.title,
          phone: canSeePrivate ? u.phone || '' : '',
          linkedinUrl: u.linkedinUrl || '',
          skills: canSeePrivate ? safeJsonParse<string[]>(u.skillsJson, []) : [],
          isActive: Boolean(u.isActive),
          accountStatus: resolvedStatus,
          emailVerified: u.emailVerified !== undefined ? Boolean(u.emailVerified) : true,
          mustResetPassword: userMgmt || uid === req.user!.id ? Boolean(u.mustResetPassword) : false,
          frozenAt: userMgmt ? u.frozenAt || null : null,
          archivedAt: userMgmt ? u.archivedAt || null : null,
          unitIds: fullAccess || userMgmt ? memberships.filter((m) => Number(m.userId) === uid).map((m) => Number(m.unitId)) : undefined,
          coordinatorUnitIds: fullAccess || userMgmt ? userCoordUnits : undefined,
          responsibleUnitIds: fullAccess || userMgmt ? resps.filter((r) => Number(r.userId) === uid).map((r) => Number(r.unitId)) : undefined,
          isExecutiveBoardMember: isBoardMember,
          isAppointedBoardMember: isAppointedBoard,
          isBoardChair: isBoardMember && resolvedChairId === uid,
          boardSeatTitle: appointedBoardMap.get(uid) || '',
          createdAt: u.createdAt,
        };
      }),
    });
  });

  // Direct institutional user creation (GAD, Secretary General, HR Coordinator, HR Unit Responsible)
  router.post('/users', requireAuth, async (req: AuthedRequest, res) => {
    const { fullName, email, password, globalRole, title, phone, linkedinUrl, skills, unitId, unitIds } = req.body ?? {};
    const allowedRoles: GlobalRole[] = [
      'general_artistic_director',
      'secretary_general',
      'member',
      'ensemble_only',
      'advisory_board',
      'external_collaborator',
    ];
    const requestedRole: GlobalRole = allowedRoles.includes(globalRole) ? globalRole : 'member';

    const permCheck = canCreateUserWithRole(req.authz!, requestedRole);
    if (!permCheck.allowed) {
      return res.status(403).json({ error: permCheck.reason });
    }

    const cleanName = String(fullName || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const rawPassword = String(password || '');
    const cleanTitle = String(title || '').trim();
    const cleanPhone = String(phone || '').trim();
    const rawLinkedin = String(linkedinUrl || '').trim();
    const cleanLinkedin = rawLinkedin ? sanitizeLinkedinUrl(rawLinkedin) : '';

    if (cleanName.length < 2) {
      return res.status(400).json({ error: 'Lütfen en az 2 karakterli geçerli bir ad soyad girin.' });
    }
    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ error: 'Lütfen geçerli bir e-posta adresi girin.' });
    }
    if (rawPassword.length < 8) {
      return res.status(400).json({ error: 'Başlangıç parolası en az 8 karakter olmalıdır.' });
    }
    if (rawLinkedin && !cleanLinkedin) {
      return res.status(400).json({ error: 'Lütfen geçerli bir LinkedIn profil adresi girin (örn. https://linkedin.com/in/...).' });
    }

    const existing = await dbClient.get<{ id: number; isActive: number }>(
      'SELECT id, is_active AS isActive FROM users WHERE email = ?',
      [cleanEmail],
    );
    if (existing) {
      return res.status(409).json({ error: 'Bu e-posta adresiyle kayıtlı bir kullanıcı zaten mevcut.' });
    }

    const parsedUnitIds: number[] = Array.from(
      new Set(
        [
          ...(Array.isArray(unitIds) ? unitIds : []),
          ...(unitId !== undefined && unitId !== null && unitId !== '' ? [unitId] : []),
        ]
          .map((v) => Number(v))
          .filter((n) => Number.isInteger(n) && n > 0),
      ),
    );

    const parsedSkills = Array.isArray(skills)
      ? skills.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
      : typeof skills === 'string'
        ? skills
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 20)
        : [];

    const passwordHash = hashPassword(rawPassword);

    const createdUserId = await dbClient.transaction(async (tx) => {
      const ins = await tx.run(
        `INSERT INTO users (email, full_name, password_hash, global_role, title, phone, linkedin_url, skills_json, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [cleanEmail, cleanName, passwordHash, requestedRole, cleanTitle, cleanPhone, cleanLinkedin, JSON.stringify(parsedSkills)],
      );
      const newId = Number(ins.lastInsertRowid);

      for (const uid of parsedUnitIds) {
        const unitExists = await tx.get<{ id: number }>('SELECT id FROM units WHERE id = ? AND is_active = 1', [uid]);
        if (unitExists) {
          await tx.run('INSERT OR IGNORE INTO unit_memberships (unit_id, user_id) VALUES (?, ?)', [uid, newId]);
        }
      }

      const firstBadge = await tx.get<{ id: number }>("SELECT id FROM badges WHERE slug = 'ilk-adim'");
      if (firstBadge) {
        await tx.run('INSERT OR IGNORE INTO user_badges (user_id, badge_id, awarded_by, reason) VALUES (?, ?, ?, ?)', [
          newId,
          Number(firstBadge.id),
          req.user!.id,
          'Kurumsal kullanıcı hesabı yetkili tarafından oluşturuldu.',
        ]);
      }

      return newId;
    });

    await writeAuditLogAsync(req.user!, 'user_created', 'user', createdUserId, {
      email: cleanEmail,
      fullName: cleanName,
      globalRole: requestedRole,
      title: cleanTitle,
      unitIds: parsedUnitIds,
    });

    return res.status(201).json({
      id: createdUserId,
      user: {
        id: createdUserId,
        email: cleanEmail,
        fullName: cleanName,
        globalRole: requestedRole,
        title: cleanTitle,
        skills: parsedSkills,
        isActive: true,
      },
    });
  });

  // User deletion / revocation (GAD, Secretary General, HR Coordinator, HR Unit Responsible) with mandatory audit log
  router.delete('/users/:id', requireAuth, async (req: AuthedRequest, res) => {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Geçersiz kullanıcı kimliği.' });
    }

    const target = await dbClient.get<{
      id: number;
      email: string;
      fullName: string;
      globalRole: GlobalRole;
      isActive: number;
    }>(
      'SELECT id, email, full_name AS fullName, global_role AS globalRole, is_active AS isActive FROM users WHERE id = ?',
      [targetId],
    );

    if (!target || !target.isActive) {
      return res.status(404).json({ error: 'Aktif kullanıcı bulunamadı.' });
    }

    const permCheck = canDeleteTargetUser(req.authz!, {
      id: Number(target.id),
      globalRole: target.globalRole,
    });
    if (!permCheck.allowed) {
      return res.status(403).json({ error: permCheck.reason });
    }

    const reason = String(req.body?.reason || req.query?.reason || 'Yetkili kullanıcı silme işlemi').trim().slice(0, 240);
    const archivedEmail = `deleted_${targetId}_${Date.now()}_${target.email}`;

    await dbClient.transaction(async (tx) => {
      // Immediately terminate all active sessions
      await tx.run('DELETE FROM user_sessions WHERE user_id = ?', [targetId]);
      // Clear all active unit coordinator offices (multi-unit safe) and record history
      const coordRows = await tx.query<{ unitId: number }>(
        'SELECT unit_id AS unitId FROM active_unit_coordinators WHERE user_id = ?',
        [targetId],
      );
      for (const c of coordRows) {
        await tx.run(
          `INSERT INTO unit_office_assignment_history (unit_id, user_id, office_type, action, performed_by, notes)
           VALUES (?, ?, 'coordinator', 'removed', ?, ?)`,
          [Number(c.unitId), targetId, req.user!.id, 'Kullanıcı hesabı silindiği için görev sonlandırıldı.'],
        );
      }
      if (coordRows.length > 0) {
        await tx.run('DELETE FROM active_unit_coordinators WHERE user_id = ?', [targetId]);
      }

      // Clear independent Executive Board membership and reset chairperson if needed
      await tx.run(
        "UPDATE executive_board_members SET is_active = 0, removed_by = ?, removed_at = ?, notes = 'Kullanıcı hesabı silindi.' WHERE user_id = ? AND is_active = 1",
        [req.user!.id, utcNowSql(), targetId],
      );
      await tx.run(
        "UPDATE executive_board_settings SET chairperson_user_id = NULL, chairperson_source = 'secretary_general_default', updated_at = ? WHERE id = 1 AND chairperson_user_id = ?",
        [utcNowSql(), targetId],
      );

      const respRows = await tx.query<{ unitId: number }>(
        'SELECT unit_id AS unitId FROM active_unit_responsibles WHERE user_id = ?',
        [targetId],
      );
      for (const r of respRows) {
        await tx.run(
          `INSERT INTO unit_office_assignment_history (unit_id, user_id, office_type, action, performed_by, notes)
           VALUES (?, ?, 'responsible', 'removed', ?, ?)`,
          [Number(r.unitId), targetId, req.user!.id, 'Kullanıcı hesabı silindiği için görev sonlandırıldı.'],
        );
      }
      if (respRows.length > 0) {
        await tx.run('DELETE FROM active_unit_responsibles WHERE user_id = ?', [targetId]);
      }

      await tx.run('DELETE FROM unit_memberships WHERE user_id = ?', [targetId]);
      await tx.run('DELETE FROM chat_channel_members WHERE user_id = ?', [targetId]);
      await tx.run('DELETE FROM user_favorites WHERE user_id = ?', [targetId]);

      // Deactivate account, revoke password hash, and free original email for future use while keeping FK audit integrity
      await tx.run(
        `UPDATE users
         SET is_active = 0, account_status = 'archived', archived_at = ?, archived_email = ?, email = ?, password_hash = '!revoked!'
         WHERE id = ?`,
        [utcNowSql(), target.email, archivedEmail, targetId],
      );
    });

    await writeAuditLogAsync(req.user!, 'user_deleted', 'user', targetId, {
      deletedEmail: target.email,
      deletedFullName: target.fullName,
      deletedGlobalRole: target.globalRole,
      reason,
    });

    return res.json({
      ok: true,
      deletedUserId: targetId,
      message: `${target.fullName} hesabı kaldırıldı, aktif oturumları sonlandırıldı ve denetim kaydına işlendi.`,
    });
  });

  // Update user profile, global role, verification, and unit memberships
  router.patch('/users/:id', requireAuth, async (req: AuthedRequest, res) => {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Geçersiz kullanıcı kimliği.' });
    }

    const target = await dbClient.get<{
      id: number;
      email: string;
      fullName: string;
      globalRole: GlobalRole;
      title: string;
      phone: string;
      linkedinUrl: string;
      skillsJson: string;
      emailVerified: number;
      accountStatus: AccountStatus;
    }>(
      `SELECT id, email, full_name AS fullName, global_role AS globalRole, title, phone,
              linkedin_url AS linkedinUrl, skills_json AS skillsJson, email_verified AS emailVerified,
              account_status AS accountStatus
       FROM users WHERE id = ?`,
      [targetId],
    );

    if (!target) {
      return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
    }

    const permCheck = canManageTargetUser(
      req.authz!,
      { id: Number(target.id), globalRole: target.globalRole },
      'edit_profile',
    );
    if (!permCheck.allowed) {
      return res.status(403).json({ error: permCheck.reason });
    }

    const { fullName, email, title, phone, linkedinUrl, globalRole, emailVerified, skills, unitIds } = req.body ?? {};
    const nextName = fullName !== undefined ? String(fullName).trim() : target.fullName;
    if (nextName.length < 2) {
      return res.status(400).json({ error: 'Ad soyad en az 2 karakter olmalıdır.' });
    }

    let nextEmail = target.email;
    if (email !== undefined && target.accountStatus !== 'archived') {
      const cleanEmail = String(email).trim().toLowerCase();
      if (!isValidEmail(cleanEmail)) {
        return res.status(400).json({ error: 'Lütfen geçerli bir e-posta adresi girin.' });
      }
      if (cleanEmail !== target.email) {
        const dup = await dbClient.get<{ id: number }>('SELECT id FROM users WHERE email = ? AND id != ?', [
          cleanEmail,
          targetId,
        ]);
        if (dup) {
          return res.status(409).json({ error: 'Bu e-posta adresi başka bir hesapta kullanılıyor.' });
        }
        nextEmail = cleanEmail;
      }
    }

    const allowedRoles: GlobalRole[] = [
      'general_artistic_director',
      'secretary_general',
      'member',
      'ensemble_only',
      'advisory_board',
      'external_collaborator',
    ];
    let nextRole: GlobalRole = target.globalRole;
    if (globalRole !== undefined && globalRole !== target.globalRole) {
      if (!allowedRoles.includes(globalRole)) {
        return res.status(400).json({ error: 'Geçersiz rol değeri.' });
      }
      const roleCheck = canModifyGlobalRole(req.user!, { id: Number(target.id), globalRole: target.globalRole }, globalRole);
      if (!roleCheck.allowed) {
        return res.status(403).json({ error: roleCheck.reason });
      }
      nextRole = globalRole;
    }

    const nextTitle = title !== undefined ? String(title).trim() : target.title;
    const nextPhone = phone !== undefined ? String(phone).trim() : target.phone;
    let nextLinkedin = target.linkedinUrl || '';
    if (linkedinUrl !== undefined) {
      const rawLi = String(linkedinUrl || '').trim();
      if (!rawLi) {
        nextLinkedin = '';
      } else {
        const validLi = sanitizeLinkedinUrl(rawLi);
        if (!validLi) {
          return res.status(400).json({ error: 'Lütfen geçerli bir LinkedIn profil adresi girin (örn. https://linkedin.com/in/...).' });
        }
        nextLinkedin = validLi;
      }
    }
    const nextEmailVerified = emailVerified !== undefined ? (emailVerified ? 1 : 0) : Number(target.emailVerified ?? 1);
    const nextSkillsJson =
      skills !== undefined
        ? JSON.stringify(
            Array.isArray(skills)
              ? skills.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
              : String(skills)
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .slice(0, 20),
          )
        : target.skillsJson;

    const parsedUnitIds: number[] | null = Array.isArray(unitIds)
      ? Array.from(new Set(unitIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0)))
      : null;

    await dbClient.transaction(async (tx) => {
      await tx.run(
        `UPDATE users
         SET full_name = ?, email = ?, global_role = ?, title = ?, phone = ?, linkedin_url = ?, email_verified = ?, skills_json = ?
         WHERE id = ?`,
        [nextName, nextEmail, nextRole, nextTitle, nextPhone, nextLinkedin, nextEmailVerified, nextSkillsJson, targetId],
      );

      if (parsedUnitIds !== null && target.accountStatus !== 'archived') {
        await tx.run('DELETE FROM unit_memberships WHERE user_id = ?', [targetId]);
        for (const uid of parsedUnitIds) {
          const unitRow = await tx.get<{ id: number }>('SELECT id FROM units WHERE id = ? AND is_active = 1', [uid]);
          if (unitRow) {
            await tx.run('INSERT OR IGNORE INTO unit_memberships (unit_id, user_id) VALUES (?, ?)', [uid, targetId]);
          }
        }
      }
    });

    await writeAuditLogAsync(req.user!, 'user_updated', 'user', targetId, {
      fullName: nextName,
      email: nextEmail,
      globalRole: nextRole,
      unitIds: parsedUnitIds ?? undefined,
    });

    return res.json({ ok: true, message: `${nextName} profil bilgileri güncellendi.` });
  });

  // Account lifecycle status transition: freeze / reactivate / archive / restore
  router.patch('/users/:id/status', requireAuth, async (req: AuthedRequest, res) => {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Geçersiz kullanıcı kimliği.' });
    }

    const { action, reason, restoreEmail } = req.body ?? {};
    if (!['freeze', 'reactivate', 'archive', 'restore'].includes(action)) {
      return res.status(400).json({ error: 'Geçersiz durum işlemi.' });
    }

    const target = await dbClient.get<{
      id: number;
      email: string;
      archivedEmail: string;
      fullName: string;
      globalRole: GlobalRole;
      isActive: number;
      accountStatus: AccountStatus;
      passwordHash: string;
    }>(
      `SELECT id, email, archived_email AS archivedEmail, full_name AS fullName,
              global_role AS globalRole, is_active AS isActive, account_status AS accountStatus,
              password_hash AS passwordHash
       FROM users WHERE id = ?`,
      [targetId],
    );

    if (!target) {
      return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
    }

    const permCheck = canManageTargetUser(
      req.authz!,
      { id: Number(target.id), globalRole: target.globalRole },
      'status_change',
    );
    if (!permCheck.allowed) {
      return res.status(403).json({ error: permCheck.reason });
    }

    const currentStatus: AccountStatus = (target.accountStatus || (target.isActive ? 'active' : 'archived')) as AccountStatus;
    const cleanReason = String(reason || '').trim().slice(0, 240);
    const nowSql = utcNowSql();

    if (action === 'freeze') {
      if (currentStatus !== 'active') {
        return res.status(409).json({ error: 'Yalnızca aktif kullanıcı hesapları dondurulabilir.' });
      }
      await dbClient.transaction(async (tx) => {
        await tx.run('DELETE FROM user_sessions WHERE user_id = ?', [targetId]);
        await tx.run(
          "UPDATE users SET account_status = 'frozen', is_active = 0, frozen_at = ? WHERE id = ?",
          [nowSql, targetId],
        );
      });
      await writeAuditLogAsync(req.user!, 'user_status_changed', 'user', targetId, {
        action: 'freeze',
        previousStatus: currentStatus,
        newStatus: 'frozen',
        reason: cleanReason,
      });
      return res.json({ ok: true, accountStatus: 'frozen', message: `${target.fullName} hesabı donduruldu.` });
    }

    if (action === 'reactivate') {
      if (currentStatus !== 'frozen') {
        return res.status(409).json({ error: 'Yalnızca dondurulmuş hesaplar yeniden aktifleştirilebilir.' });
      }
      await dbClient.run(
        "UPDATE users SET account_status = 'active', is_active = 1, frozen_at = NULL WHERE id = ?",
        [targetId],
      );
      await writeAuditLogAsync(req.user!, 'user_status_changed', 'user', targetId, {
        action: 'reactivate',
        previousStatus: currentStatus,
        newStatus: 'active',
        reason: cleanReason,
      });
      return res.json({ ok: true, accountStatus: 'active', message: `${target.fullName} hesabı yeniden aktifleştirildi.` });
    }

    if (action === 'archive') {
      if (currentStatus === 'archived') {
        return res.status(409).json({ error: 'Kullanıcı zaten ayrılanlar arşivinde.' });
      }
      const originalEmail = target.archivedEmail || target.email;
      const maskedEmail = `archived_${targetId}_${Date.now()}_${originalEmail}`;

      await dbClient.transaction(async (tx) => {
        await tx.run('DELETE FROM user_sessions WHERE user_id = ?', [targetId]);
        const coordRows = await tx.query<{ unitId: number }>(
          'SELECT unit_id AS unitId FROM active_unit_coordinators WHERE user_id = ?',
          [targetId],
        );
        for (const c of coordRows) {
          await tx.run(
            `INSERT INTO unit_office_assignment_history (unit_id, user_id, office_type, action, performed_by, notes)
             VALUES (?, ?, 'coordinator', 'removed', ?, ?)`,
            [Number(c.unitId), targetId, req.user!.id, 'Kullanıcı ayrılanlar arşivine alındığı için görev sonlandırıldı.'],
          );
        }
        if (coordRows.length > 0) {
          await tx.run('DELETE FROM active_unit_coordinators WHERE user_id = ?', [targetId]);
        }
        await tx.run(
          "UPDATE executive_board_members SET is_active = 0, removed_by = ?, removed_at = ?, notes = 'Kullanıcı arşive alındı.' WHERE user_id = ? AND is_active = 1",
          [req.user!.id, nowSql, targetId],
        );
        await tx.run(
          "UPDATE executive_board_settings SET chairperson_user_id = NULL, chairperson_source = 'secretary_general_default', updated_at = ? WHERE id = 1 AND chairperson_user_id = ?",
          [nowSql, targetId],
        );
        const respRows = await tx.query<{ unitId: number }>(
          'SELECT unit_id AS unitId FROM active_unit_responsibles WHERE user_id = ?',
          [targetId],
        );
        for (const r of respRows) {
          await tx.run(
            `INSERT INTO unit_office_assignment_history (unit_id, user_id, office_type, action, performed_by, notes)
             VALUES (?, ?, 'responsible', 'removed', ?, ?)`,
            [Number(r.unitId), targetId, req.user!.id, 'Kullanıcı ayrılanlar arşivine alındığı için görev sonlandırıldı.'],
          );
        }
        if (respRows.length > 0) {
          await tx.run('DELETE FROM active_unit_responsibles WHERE user_id = ?', [targetId]);
        }
        await tx.run('DELETE FROM unit_memberships WHERE user_id = ?', [targetId]);
        await tx.run('DELETE FROM chat_channel_members WHERE user_id = ?', [targetId]);

        await tx.run(
          `UPDATE users
           SET account_status = 'archived', is_active = 0, archived_at = ?, archived_email = ?, email = ?
           WHERE id = ?`,
          [nowSql, originalEmail, maskedEmail, targetId],
        );
      });

      await writeAuditLogAsync(req.user!, 'user_status_changed', 'user', targetId, {
        action: 'archive',
        previousStatus: currentStatus,
        newStatus: 'archived',
        archivedEmail: originalEmail,
        reason: cleanReason,
      });
      return res.json({ ok: true, accountStatus: 'archived', message: `${target.fullName} ayrılanlar arşivine taşındı.` });
    }

    // restore
    if (currentStatus !== 'archived') {
      return res.status(409).json({ error: 'Yalnızca arşivdeki hesaplar geri yüklenebilir.' });
    }
    const candidateEmail = String(restoreEmail || target.archivedEmail || '')
      .trim()
      .toLowerCase();
    if (!isValidEmail(candidateEmail) || candidateEmail.startsWith('deleted_') || candidateEmail.startsWith('archived_')) {
      return res.status(400).json({ error: 'Geri yükleme için geçerli bir kurumsal e-posta adresi belirtin.' });
    }
    const dup = await dbClient.get<{ id: number }>('SELECT id FROM users WHERE email = ? AND id != ?', [
      candidateEmail,
      targetId,
    ]);
    if (dup) {
      return res.status(409).json({
        error: 'Önceki e-posta adresi başka bir kullanıcı tarafından kullanılıyor. Lütfen yeni bir e-posta belirtin.',
      });
    }

    const needsPasswordReset = target.passwordHash === '!revoked!';
    const nextHash = needsPasswordReset ? hashPassword(generateOpaqueToken(16)) : target.passwordHash;

    await dbClient.run(
      `UPDATE users
       SET account_status = 'active', is_active = 1, frozen_at = NULL, archived_at = NULL,
           archived_email = '', email = ?, password_hash = ?, must_reset_password = ?
       WHERE id = ?`,
      [candidateEmail, nextHash, needsPasswordReset ? 1 : 0, targetId],
    );

    await writeAuditLogAsync(req.user!, 'user_status_changed', 'user', targetId, {
      action: 'restore',
      previousStatus: currentStatus,
      newStatus: 'active',
      restoredEmail: candidateEmail,
      reason: cleanReason,
    });

    return res.json({ ok: true, accountStatus: 'active', message: `${target.fullName} hesabı yeniden aktifleştirildi.` });
  });

  // Force password reset: supports direct temporary password OR single-use reset link + optional SMTP email delivery
  router.post('/users/:id/force-password-reset', requireAuth, async (req: AuthedRequest, res) => {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Geçersiz kullanıcı kimliği.' });
    }

    const target = await dbClient.get<{ id: number; email: string; fullName: string; globalRole: GlobalRole }>(
      'SELECT id, email, full_name AS fullName, global_role AS globalRole FROM users WHERE id = ?',
      [targetId],
    );
    if (!target) {
      return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
    }

    const permCheck = canManageTargetUser(
      req.authz!,
      { id: Number(target.id), globalRole: target.globalRole },
      'security_action',
    );
    if (!permCheck.allowed) {
      return res.status(403).json({ error: permCheck.reason });
    }

    const rawNewPassword = req.body?.newPassword ? String(req.body.newPassword) : '';
    const revokeSessions = req.body?.revokeSessions !== false;

    if (rawNewPassword) {
      if (rawNewPassword.length < 8) {
        return res.status(400).json({ error: 'Yeni parola en az 8 karakter olmalıdır.' });
      }
      await dbClient.transaction(async (tx) => {
        await tx.run('UPDATE users SET password_hash = ?, must_reset_password = 1 WHERE id = ?', [
          hashPassword(rawNewPassword),
          targetId,
        ]);
        if (revokeSessions && targetId !== req.user!.id) {
          await tx.run('DELETE FROM user_sessions WHERE user_id = ?', [targetId]);
        }
      });
      await writeAuditLogAsync(req.user!, 'user_password_reset_direct', 'user', targetId, { revokeSessions });
      return res.json({
        ok: true,
        mode: 'direct',
        emailSent: false,
        message: `${target.fullName} için yeni parola atandı ve sonraki girişte parola değişikliği işaretlendi.`,
      });
    }

    const rawToken = generateOpaqueToken(24);
    const resetPath = `/?resetToken=${encodeURIComponent(rawToken)}`;

    await dbClient.transaction(async (tx) => {
      await tx.run('UPDATE users SET must_reset_password = 1 WHERE id = ?', [targetId]);
      await tx.run(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES (?, ?, ?)`,
        [targetId, hashToken(rawToken), utcOffsetSql(24 * 60 * 60 * 1000)],
      );
      if (revokeSessions && targetId !== req.user!.id) {
        await tx.run('DELETE FROM user_sessions WHERE user_id = ?', [targetId]);
      }
    });

    let emailSent = false;
    const shouldSendEmail = req.body?.sendEmail !== false;
    if (shouldSendEmail && target.email && isValidEmail(target.email)) {
      const appUrl = String(process.env.APP_URL || 'https://app.cagdasmuzik.com').replace(/\/$/, '');
      const fullLink = `${appUrl}${resetPath}`;
      const smtpRes = await sendHostingerMail({
        mailboxEmail: process.env.MAIL_SMTP_USER || 'sekreterya@cagdasmuzik.com',
        fromAddress: process.env.MAIL_SMTP_USER || 'sekreterya@cagdasmuzik.com',
        toAddress: target.email,
        subject: 'ÇMP Core — Parola Sıfırlama Bağlantısı',
        bodyText: `Sayın ${target.fullName},\n\nÇMP Core hesabınız için tek kullanımlık parola sıfırlama bağlantısı oluşturulmuştur (24 saat geçerlidir):\n${fullLink}\n\nSıfırlama Kodu: ${rawToken}\n\nÇağdaş Müzik Platformu`,
      });
      emailSent = Boolean(smtpRes.ok);
    }

    await writeAuditLogAsync(req.user!, 'user_force_password_reset', 'user', targetId, {
      revokeSessions,
      emailSent,
    });

    const previewResetToken =
      !process.env.MAIL_SMTP_HOST && process.env.NODE_ENV !== 'production' ? rawToken : undefined;

    return res.json({
      ok: true,
      mode: 'link',
      emailSent,
      resetPath,
      previewResetToken,
      message: emailSent
        ? `${target.fullName} (${target.email}) adresine parola sıfırlama bağlantısı gönderildi.`
        : `${target.fullName} için parola sıfırlama bağlantısı üretildi (SMTP yapılandırılmadığı için bağlantıyı kopyalayıp paylaşabilirsiniz).`,
    });
  });

  // Revoke all active sessions for a user
  router.post('/users/:id/revoke-sessions', requireAuth, async (req: AuthedRequest, res) => {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Geçersiz kullanıcı kimliği.' });
    }

    const target = await dbClient.get<{ id: number; fullName: string; globalRole: GlobalRole }>(
      'SELECT id, full_name AS fullName, global_role AS globalRole FROM users WHERE id = ?',
      [targetId],
    );
    if (!target) {
      return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
    }

    const permCheck = canManageTargetUser(
      req.authz!,
      { id: Number(target.id), globalRole: target.globalRole },
      'security_action',
    );
    if (!permCheck.allowed) {
      return res.status(403).json({ error: permCheck.reason });
    }

    await dbClient.run('DELETE FROM user_sessions WHERE user_id = ?', [targetId]);
    await writeAuditLogAsync(req.user!, 'user_sessions_revoked', 'user', targetId);

    return res.json({
      ok: true,
      message: `${target.fullName} kullanıcısının tüm aktif oturumları sonlandırıldı.`,
    });
  });

  const updateGlobalRoleHandler = async (req: AuthedRequest, res: any) => {
    const targetId = Number(req.params.id);
    const { globalRole, title } = req.body ?? {};
    const target = await dbClient.get<{ id: number; fullName: string; globalRole: GlobalRole }>(
      'SELECT id, full_name AS fullName, global_role AS globalRole FROM users WHERE id = ?',
      [targetId],
    );

    if (!target) {
      return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
    }

    const allowedRoles: GlobalRole[] = [
      'general_artistic_director',
      'secretary_general',
      'member',
      'ensemble_only',
      'advisory_board',
      'external_collaborator',
    ];
    if (!allowedRoles.includes(globalRole)) {
      return res.status(400).json({ error: 'Geçersiz rol değeri.' });
    }

    const check = canModifyGlobalRole(req.user!, target, globalRole);
    if (!check.allowed) {
      return res.status(403).json({ error: check.reason });
    }

    await dbClient.run('UPDATE users SET global_role = ?, title = COALESCE(?, title) WHERE id = ?', [
      globalRole,
      title !== undefined ? String(title).trim() : null,
      targetId,
    ]);

    await writeAuditLogAsync(req.user!, 'user_global_role_updated', 'user', targetId, {
      previousRole: target.globalRole,
      newRole: globalRole,
    });

    res.json({ ok: true });
  };
  router.patch('/users/:id/role', requireAuth, updateGlobalRoleHandler);
  router.patch('/users/:id/global-role', requireAuth, updateGlobalRoleHandler);

  // Units & Governance Offices
  router.get('/units', requireAuth, async (req: AuthedRequest, res) => {
    const units = await buildUnitRecordsAsync(req.authz!);
    res.json({ units });
  });

  router.get('/units/history', requireAuth, async (_req: AuthedRequest, res) => {
    const rows = await dbClient.query(
      `SELECT h.id, h.unit_id AS unitId, u.name AS unitName, h.user_id AS userId,
              usr.full_name AS userName, h.office_type AS officeType, h.action,
              p.full_name AS performedByName, h.notes, h.created_at AS createdAt
       FROM unit_office_assignment_history h
       JOIN units u ON u.id = h.unit_id
       JOIN users usr ON usr.id = h.user_id
       JOIN users p ON p.id = h.performed_by
       ORDER BY h.id DESC
       LIMIT 60`,
    );
    res.json({ history: rows });
  });

  router.patch('/units/:id/toggle-active', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user!.globalRole !== 'general_artistic_director') {
      return res.status(403).json({ error: 'Birim etkinleştirme yalnızca Genel Sanat Yönetmeni tarafından yapılabilir.' });
    }
    const unitId = Number(req.params.id);
    const existing = await dbClient.get<{ id: number; slug: string; name: string; isActive: number }>(
      'SELECT id, slug, name, is_active AS isActive FROM units WHERE id = ?',
      [unitId],
    );
    if (!existing) return res.status(404).json({ error: 'Birim bulunamadı.' });
    const nextActive = existing.isActive ? 0 : 1;
    await dbClient.run(
      'UPDATE units SET is_active = ?, is_future_template = CASE WHEN ? = 1 THEN 0 ELSE is_future_template END WHERE id = ?',
      [nextActive, nextActive, unitId],
    );
    if (nextActive) {
      await dbClient.run(
        `INSERT OR IGNORE INTO chat_channels (slug, name, description, channel_type, unit_id, created_by)
         VALUES (?, ?, ?, 'unit', ?, ?)`,
        [`birim-${existing.slug}`, `#${existing.slug}`, `${existing.name} özel ekip çalışma kanalı.`, unitId, req.user!.id],
      );
    }
    await writeAuditLogAsync(req.user!, 'unit_toggled', 'unit', unitId, { isActive: Boolean(nextActive) });
    res.json({ ok: true, isActive: Boolean(nextActive) });
  });

  router.post('/units', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user!.globalRole !== 'general_artistic_director') {
      return res.status(403).json({ error: 'Yeni koordinatörlük oluşturma yetkisi yalnızca Genel Sanat Yönetmenine aittir.' });
    }
    const { name, slug, description, officialEmail, mailboxModel, isActive, enabledModules } = req.body ?? {};
    if (!name || String(name).trim().length < 2) {
      return res.status(400).json({ error: 'Birim adı zorunludur.' });
    }
    const computedSlug = String(slug || name)
      .toLocaleLowerCase('tr-TR')
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ş/g, 's')
      .replace(/ı/g, 'i')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    if (!computedSlug) {
      return res.status(400).json({ error: 'Geçerli bir birim kısa adı (slug) üretilemedi.' });
    }

    try {
      const unitId = await dbClient.transaction(async (tx) => {
        const ins = await tx.run(
          `INSERT INTO units (slug, name, description, official_email, mailbox_model, is_active, is_future_template, enabled_modules_json, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, 20)`,
          [
            computedSlug,
            String(name).trim(),
            String(description || '').trim(),
            String(officialEmail || '').trim(),
            ['independent', 'alias', 'forwarder'].includes(mailboxModel) ? mailboxModel : 'independent',
            isActive === false ? 0 : 1,
            JSON.stringify(Array.isArray(enabledModules) ? enabledModules : ['Görevler', 'Takvim', 'Belgeler']),
          ],
        );
        const createdUnitId = Number(ins.lastInsertRowid);

        await tx.run(
          `INSERT OR IGNORE INTO chat_channels (slug, name, description, channel_type, unit_id, created_by)
           VALUES (?, ?, ?, 'unit', ?, ?)`,
          [
            `birim-${computedSlug}`,
            `#${computedSlug}`,
            `${String(name).trim()} özel ekip çalışma kanalı.`,
            createdUnitId,
            req.user!.id,
          ],
        );

        return createdUnitId;
      });

      await writeAuditLogAsync(req.user!, 'unit_created', 'unit', unitId, { name, slug: computedSlug });
      res.status(201).json({ id: unitId, slug: computedSlug });
    } catch {
      res.status(409).json({ error: 'Bu kısa ada sahip bir birim zaten mevcut.' });
    }
  });

  router.patch('/units/:id', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user!.globalRole !== 'general_artistic_director') {
      return res.status(403).json({ error: 'Birim yapılandırması yalnızca Genel Sanat Yönetmeni tarafından değiştirilebilir.' });
    }
    const unitId = Number(req.params.id);
    const existing = await dbClient.get<{ id: number; slug: string; name: string }>(
      'SELECT id, slug, name FROM units WHERE id = ?',
      [unitId],
    );
    if (!existing) {
      return res.status(404).json({ error: 'Birim bulunamadı.' });
    }

    const { isActive, officialEmail, mailboxModel, description, enabledModules } = req.body ?? {};
    await dbClient.run(
      `UPDATE units
       SET is_active = COALESCE(?, is_active),
           is_future_template = CASE WHEN ? = 1 THEN 0 ELSE is_future_template END,
           official_email = COALESCE(?, official_email),
           mailbox_model = COALESCE(?, mailbox_model),
           description = COALESCE(?, description),
           enabled_modules_json = COALESCE(?, enabled_modules_json)
       WHERE id = ?`,
      [
        isActive !== undefined ? (isActive ? 1 : 0) : null,
        isActive !== undefined ? (isActive ? 1 : 0) : null,
        officialEmail !== undefined ? String(officialEmail).trim() : null,
        ['independent', 'alias', 'forwarder'].includes(mailboxModel) ? mailboxModel : null,
        description !== undefined ? String(description).trim() : null,
        Array.isArray(enabledModules) ? JSON.stringify(enabledModules) : null,
        unitId,
      ],
    );

    if (isActive) {
      await dbClient.run(
        `INSERT OR IGNORE INTO chat_channels (slug, name, description, channel_type, unit_id, created_by)
         VALUES (?, ?, ?, 'unit', ?, ?)`,
        [`birim-${existing.slug}`, `#${existing.slug}`, `${existing.name} özel ekip çalışma kanalı.`, unitId, req.user!.id],
      );
    }

    await writeAuditLogAsync(req.user!, 'unit_updated', 'unit', unitId, { isActive, officialEmail });
    res.json({ ok: true });
  });

  router.delete('/units/:id', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user!.globalRole !== 'general_artistic_director') {
      return res.status(403).json({ error: 'Birim silme yetkisi yalnızca Genel Sanat Yönetmenine aittir.' });
    }
    const unitId = Number(req.params.id);
    if (!Number.isInteger(unitId) || unitId <= 0) {
      return res.status(400).json({ error: 'Geçersiz birim kimliği.' });
    }
    const existing = await dbClient.get<{ id: number; slug: string; name: string }>(
      'SELECT id, slug, name FROM units WHERE id = ?',
      [unitId],
    );
    if (!existing) {
      return res.status(404).json({ error: 'Birim bulunamadı.' });
    }

    await dbClient.transaction(async (tx) => {
      await tx.run('DELETE FROM active_unit_coordinators WHERE unit_id = ?', [unitId]);
      await tx.run('DELETE FROM active_unit_responsibles WHERE unit_id = ?', [unitId]);
      await tx.run('DELETE FROM unit_memberships WHERE unit_id = ?', [unitId]);
      await tx.run('DELETE FROM unit_office_assignment_history WHERE unit_id = ?', [unitId]);
      await tx.run('DELETE FROM units WHERE id = ?', [unitId]);
    });

    await writeAuditLogAsync(req.user!, 'unit_deleted', 'unit', unitId, {
      slug: existing.slug,
      name: existing.name,
    });
    res.json({ ok: true, message: `${existing.name} kaldırıldı.` });
  });

  const assignCoordinator = async (
    actor: { id: number; fullName: string },
    unitId: number,
    unitName: string,
    candidateUserId: number,
    candidateFullName: string,
    sendNotification: boolean,
  ) => {
    const nowSql = utcNowSql();
    await dbClient.transaction(async (tx) => {
      const existing = await tx.get<{ userId: number }>(
        'SELECT user_id AS userId FROM active_unit_coordinators WHERE unit_id = ?',
        [unitId],
      );

      if (existing) {
        if (Number(existing.userId) !== candidateUserId) {
          await tx.run(
            `INSERT INTO unit_office_assignment_history (unit_id, user_id, office_type, action, performed_by, notes)
             VALUES (?, ?, 'coordinator', 'replaced', ?, ?)`,
            [unitId, Number(existing.userId), actor.id, `Yerine ${candidateFullName} atandı.`],
          );
        }
        await tx.run(
          'UPDATE active_unit_coordinators SET user_id = ?, assigned_by = ?, assigned_at = ? WHERE unit_id = ?',
          [candidateUserId, actor.id, nowSql, unitId],
        );
      } else {
        await tx.run(
          'INSERT INTO active_unit_coordinators (unit_id, user_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?)',
          [unitId, candidateUserId, actor.id, nowSql],
        );
      }

      await tx.run('INSERT OR IGNORE INTO unit_memberships (unit_id, user_id) VALUES (?, ?)', [
        unitId,
        candidateUserId,
      ]);

      await tx.run(
        `INSERT INTO unit_office_assignment_history (unit_id, user_id, office_type, action, performed_by, notes)
         VALUES (?, ?, 'coordinator', 'appointed', ?, ?)`,
        [unitId, candidateUserId, actor.id, `${unitName} Birim Koordinatörü atandı.`],
      );

      if (sendNotification) {
        await tx.run(
          'INSERT INTO notifications (user_id, category, title, message, link_path) VALUES (?, ?, ?, ?, ?)',
          [
            candidateUserId,
            'governance',
            'Birim Koordinatörü Ataması',
            `${unitName} aktif Birim Koordinatörü olarak atandınız.`,
            '/governance',
          ],
        );
      }
    });
  };

  router.post('/units/:id/coordinator', requireAuth, async (req: AuthedRequest, res) => {
    const auth = canAppointCoordinator(req.user!);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });

    const unitId = Number(req.params.id);
    const candidateUserId = Number(req.body?.userId);
    if (!candidateUserId) return res.status(400).json({ error: 'Atanacak kullanıcı seçilmelidir.' });

    const [unit, candidate, snapshot] = await Promise.all([
      dbClient.get<{ id: number; name: string; isActive: number }>(
        'SELECT id, name, is_active AS isActive FROM units WHERE id = ?',
        [unitId],
      ),
      dbClient.get<{ id: number; fullName: string; globalRole: GlobalRole }>(
        'SELECT id, full_name AS fullName, global_role AS globalRole FROM users WHERE id = ? AND is_active = 1',
        [candidateUserId],
      ),
      getGovernanceSnapshotAsync(),
    ]);

    if (!unit || !unit.isActive) {
      return res.status(400).json({ error: 'Yalnızca aktif koordinatörlüklere koordinatör atanabilir.' });
    }
    if (!candidate) return res.status(404).json({ error: 'Seçilen kullanıcı bulunamadı.' });
    if (candidate.globalRole === 'advisory_board' || candidate.globalRole === 'external_collaborator') {
      return res.status(400).json({
        error: 'Bağımsız Danışma Kurulu üyeleri ve dış iş birlikçiler birim koordinatörü olarak atanamaz.',
      });
    }

    const validation = validateCoordinatorAppointment(snapshot, unitId, candidateUserId, true);
    if (!validation.allowed) {
      return res.status(409).json({ error: validation.reason });
    }

    await assignCoordinator(req.user!, unitId, unit.name, candidateUserId, candidate.fullName, true);
    await writeAuditLogAsync(req.user!, 'coordinator_appointed', 'unit', unitId, {
      candidateUserId,
      candidateName: candidate.fullName,
    });
    return res.json({ ok: true });
  });

  router.delete('/units/:id/coordinator', requireAuth, async (req: AuthedRequest, res) => {
    const auth = canAppointCoordinator(req.user!);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });

    const unitId = Number(req.params.id);
    const existing = await dbClient.get<{ userId: number }>(
      'SELECT user_id AS userId FROM active_unit_coordinators WHERE unit_id = ?',
      [unitId],
    );
    if (!existing) return res.status(404).json({ error: 'Bu birimde aktif koordinatör bulunmuyor.' });

    await dbClient.transaction(async (tx) => {
      await tx.run('DELETE FROM active_unit_coordinators WHERE unit_id = ?', [unitId]);
      await tx.run(
        `INSERT INTO unit_office_assignment_history (unit_id, user_id, office_type, action, performed_by, notes)
         VALUES (?, ?, 'coordinator', 'removed', ?, 'Görev sonlandırıldı.')`,
        [unitId, Number(existing.userId), req.user!.id],
      );
    });

    await writeAuditLogAsync(req.user!, 'coordinator_removed', 'unit', unitId, {
      removedUserId: Number(existing.userId),
    });
    res.json({ ok: true });
  });

  // PUT /units/:id/coordinator (assign or clear when userId is null)
  router.put('/units/:id/coordinator', requireAuth, async (req: AuthedRequest, res) => {
    const auth = canAppointCoordinator(req.user!);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });

    const unitId = Number(req.params.id);
    const rawUserId = req.body?.userId;
    if (rawUserId === null || rawUserId === '' || rawUserId === undefined) {
      const existing = await dbClient.get<{ userId: number }>(
        'SELECT user_id AS userId FROM active_unit_coordinators WHERE unit_id = ?',
        [unitId],
      );
      if (existing) {
        await dbClient.transaction(async (tx) => {
          await tx.run('DELETE FROM active_unit_coordinators WHERE unit_id = ?', [unitId]);
          await tx.run(
            `INSERT INTO unit_office_assignment_history (unit_id, user_id, office_type, action, performed_by, notes)
             VALUES (?, ?, 'coordinator', 'removed', ?, 'Görev sonlandırıldı.')`,
            [unitId, Number(existing.userId), req.user!.id],
          );
        });
        await writeAuditLogAsync(req.user!, 'coordinator_removed', 'unit', unitId, {
          removedUserId: Number(existing.userId),
        });
      }
      return res.json({ ok: true });
    }

    const candidateUserId = Number(rawUserId);
    const [unit, candidate, snapshot] = await Promise.all([
      dbClient.get<{ id: number; name: string; isActive: number }>(
        'SELECT id, name, is_active AS isActive FROM units WHERE id = ?',
        [unitId],
      ),
      dbClient.get<{ id: number; fullName: string; globalRole: GlobalRole }>(
        'SELECT id, full_name AS fullName, global_role AS globalRole FROM users WHERE id = ? AND is_active = 1',
        [candidateUserId],
      ),
      getGovernanceSnapshotAsync(),
    ]);

    if (!unit || !unit.isActive) {
      return res.status(400).json({ error: 'Yalnızca aktif koordinatörlüklere koordinatör atanabilir.' });
    }
    if (!candidate) return res.status(404).json({ error: 'Seçilen kullanıcı bulunamadı.' });
    if (candidate.globalRole === 'advisory_board' || candidate.globalRole === 'external_collaborator') {
      return res.status(400).json({
        error: 'Bağımsız Danışma Kurulu üyeleri ve dış iş birlikçiler birim koordinatörü olarak atanamaz.',
      });
    }

    const validation = validateCoordinatorAppointment(snapshot, unitId, candidateUserId, true);
    if (!validation.allowed) return res.status(409).json({ error: validation.reason });

    await assignCoordinator(req.user!, unitId, unit.name, candidateUserId, candidate.fullName, false);
    await writeAuditLogAsync(req.user!, 'coordinator_appointed', 'unit', unitId, {
      candidateUserId,
      candidateName: candidate.fullName,
    });
    return res.json({ ok: true });
  });

  const assignResponsible = async (
    actor: { id: number; fullName: string },
    unitId: number,
    unitName: string,
    unitSlug: string,
    candidateUserId: number,
    candidateFullName: string,
    requestedPerms: string[],
    sendNotification: boolean,
  ) => {
    const nowSql = utcNowSql();
    await dbClient.transaction(async (tx) => {
      const existing = await tx.get<{ userId: number }>(
        'SELECT user_id AS userId FROM active_unit_responsibles WHERE unit_id = ?',
        [unitId],
      );
      if (existing) {
        if (Number(existing.userId) !== candidateUserId) {
          await tx.run(
            `INSERT INTO unit_office_assignment_history (unit_id, user_id, office_type, action, performed_by, notes)
             VALUES (?, ?, 'responsible', 'replaced', ?, ?)`,
            [unitId, Number(existing.userId), actor.id, `Yerine ${candidateFullName} atandı.`],
          );
        }
        await tx.run(
          `UPDATE active_unit_responsibles
           SET user_id = ?, assigned_by = ?, assigned_at = ?, delegated_permissions_json = ?
           WHERE unit_id = ?`,
          [candidateUserId, actor.id, nowSql, JSON.stringify(requestedPerms), unitId],
        );
      } else {
        await tx.run(
          `INSERT INTO active_unit_responsibles (unit_id, user_id, assigned_by, assigned_at, delegated_permissions_json)
           VALUES (?, ?, ?, ?, ?)`,
          [unitId, candidateUserId, actor.id, nowSql, JSON.stringify(requestedPerms)],
        );
      }

      await tx.run('INSERT OR IGNORE INTO unit_memberships (unit_id, user_id) VALUES (?, ?)', [
        unitId,
        candidateUserId,
      ]);

      await tx.run(
        `INSERT INTO unit_office_assignment_history (unit_id, user_id, office_type, action, performed_by, notes)
         VALUES (?, ?, 'responsible', 'appointed', ?, ?)`,
        [unitId, candidateUserId, actor.id, `${requestedPerms.length} devredilmiş yetki ile atandı.`],
      );

      if (sendNotification) {
        await tx.run(
          'INSERT INTO notifications (user_id, category, title, message, link_path) VALUES (?, ?, ?, ?, ?)',
          [
            candidateUserId,
            'governance',
            'Birim Sorumlusu Ataması',
            `${unitName} için Birim Sorumlusu olarak atandınız.`,
            `/units/${unitSlug}`,
          ],
        );
      }
    });
  };

  router.post('/units/:id/responsible', requireAuth, async (req: AuthedRequest, res) => {
    const unitId = Number(req.params.id);
    const candidateUserId = Number(req.body?.userId);
    const requestedPerms = Array.isArray(req.body?.delegatedPermissions)
      ? (req.body.delegatedPermissions as string[])
      : DEFAULT_RESPONSIBLE_PERMISSIONS;

    const snapshot = await getGovernanceSnapshotAsync();
    const auth = canAppointResponsible(req.user!, unitId, snapshot);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });

    const permCheck = canConfigureDelegatedPermissions(req.user!, unitId, snapshot, requestedPerms);
    if (!permCheck.allowed) return res.status(400).json({ error: permCheck.reason });

    const validation = validateResponsibleAppointment(snapshot, unitId, candidateUserId, true);
    if (!validation.allowed) return res.status(409).json({ error: validation.reason });

    const [candidate, unit] = await Promise.all([
      dbClient.get<{ id: number; fullName: string }>(
        'SELECT id, full_name AS fullName FROM users WHERE id = ? AND is_active = 1',
        [candidateUserId],
      ),
      dbClient.get<{ id: number; name: string; slug: string }>('SELECT id, name, slug FROM units WHERE id = ?', [unitId]),
    ]);
    if (!candidate) return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
    if (!unit) return res.status(404).json({ error: 'Birim bulunamadı.' });

    await assignResponsible(req.user!, unitId, unit.name, unit.slug, candidateUserId, candidate.fullName, requestedPerms, true);
    await writeAuditLogAsync(req.user!, 'responsible_appointed', 'unit', unitId, {
      candidateUserId,
      delegatedPermissions: requestedPerms,
    });
    res.json({ ok: true });
  });

  router.delete('/units/:id/responsible', requireAuth, async (req: AuthedRequest, res) => {
    const unitId = Number(req.params.id);
    const snapshot = await getGovernanceSnapshotAsync();
    const auth = canAppointResponsible(req.user!, unitId, snapshot);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });

    const existing = await dbClient.get<{ userId: number }>(
      'SELECT user_id AS userId FROM active_unit_responsibles WHERE unit_id = ?',
      [unitId],
    );
    if (!existing) return res.status(404).json({ error: 'Bu birimde aktif birim sorumlusu bulunmuyor.' });

    await dbClient.transaction(async (tx) => {
      await tx.run('DELETE FROM active_unit_responsibles WHERE unit_id = ?', [unitId]);
      await tx.run(
        `INSERT INTO unit_office_assignment_history (unit_id, user_id, office_type, action, performed_by, notes)
         VALUES (?, ?, 'responsible', 'removed', ?, 'Birim sorumlusu görevi sonlandırıldı.')`,
        [unitId, Number(existing.userId), req.user!.id],
      );
    });

    await writeAuditLogAsync(req.user!, 'responsible_removed', 'unit', unitId, {
      removedUserId: Number(existing.userId),
    });
    res.json({ ok: true });
  });

  // PUT /units/:id/responsible (assign or clear when userId is null)
  router.put('/units/:id/responsible', requireAuth, async (req: AuthedRequest, res) => {
    const unitId = Number(req.params.id);
    const snapshot = await getGovernanceSnapshotAsync();
    const auth = canAppointResponsible(req.user!, unitId, snapshot);
    if (!auth.allowed) return res.status(403).json({ error: auth.reason });

    const rawUserId = req.body?.userId;
    if (rawUserId === null || rawUserId === '' || rawUserId === undefined) {
      const existing = await dbClient.get<{ userId: number }>(
        'SELECT user_id AS userId FROM active_unit_responsibles WHERE unit_id = ?',
        [unitId],
      );
      if (existing) {
        await dbClient.transaction(async (tx) => {
          await tx.run('DELETE FROM active_unit_responsibles WHERE unit_id = ?', [unitId]);
          await tx.run(
            `INSERT INTO unit_office_assignment_history (unit_id, user_id, office_type, action, performed_by, notes)
             VALUES (?, ?, 'responsible', 'removed', ?, 'Birim sorumlusu görevi sonlandırıldı.')`,
            [unitId, Number(existing.userId), req.user!.id],
          );
        });
        await writeAuditLogAsync(req.user!, 'responsible_removed', 'unit', unitId, {
          removedUserId: Number(existing.userId),
        });
      }
      return res.json({ ok: true });
    }

    const candidateUserId = Number(rawUserId);
    const requestedPerms = Array.isArray(req.body?.delegatedPermissions)
      ? (req.body.delegatedPermissions as string[])
      : DEFAULT_RESPONSIBLE_PERMISSIONS;
    const permCheck = canConfigureDelegatedPermissions(req.user!, unitId, snapshot, requestedPerms);
    if (!permCheck.allowed) return res.status(400).json({ error: permCheck.reason });

    const validation = validateResponsibleAppointment(snapshot, unitId, candidateUserId, true);
    if (!validation.allowed) return res.status(409).json({ error: validation.reason });

    const [candidate, unit] = await Promise.all([
      dbClient.get<{ id: number; fullName: string }>(
        'SELECT id, full_name AS fullName FROM users WHERE id = ? AND is_active = 1',
        [candidateUserId],
      ),
      dbClient.get<{ id: number; name: string; slug: string }>('SELECT id, name, slug FROM units WHERE id = ?', [unitId]),
    ]);
    if (!candidate) return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
    if (!unit) return res.status(404).json({ error: 'Birim bulunamadı.' });

    await assignResponsible(req.user!, unitId, unit.name, unit.slug, candidateUserId, candidate.fullName, requestedPerms, false);
    await writeAuditLogAsync(req.user!, 'responsible_appointed', 'unit', unitId, {
      candidateUserId,
      delegatedPermissions: requestedPerms,
    });
    res.json({ ok: true });
  });

  router.patch('/units/:id/responsible/permissions', requireAuth, async (req: AuthedRequest, res) => {
    const unitId = Number(req.params.id);
    const requestedPerms = Array.isArray(req.body?.delegatedPermissions) ? (req.body.delegatedPermissions as string[]) : [];
    const snapshot = await getGovernanceSnapshotAsync();
    const check = canConfigureDelegatedPermissions(req.user!, unitId, snapshot, requestedPerms);
    if (!check.allowed) return res.status(403).json({ error: check.reason });

    const existing = await dbClient.get<{ userId: number }>(
      'SELECT user_id AS userId FROM active_unit_responsibles WHERE unit_id = ?',
      [unitId],
    );
    if (!existing) return res.status(404).json({ error: 'Bu birimde aktif birim sorumlusu bulunmuyor.' });

    await dbClient.transaction(async (tx) => {
      await tx.run('UPDATE active_unit_responsibles SET delegated_permissions_json = ? WHERE unit_id = ?', [
        JSON.stringify(requestedPerms),
        unitId,
      ]);
      await tx.run(
        `INSERT INTO unit_office_assignment_history (unit_id, user_id, office_type, action, performed_by, notes)
         VALUES (?, ?, 'responsible', 'permissions_updated', ?, ?)`,
        [unitId, Number(existing.userId), req.user!.id, `Yetki sayısı: ${requestedPerms.length}`],
      );
    });

    await writeAuditLogAsync(req.user!, 'responsible_permissions_updated', 'unit', unitId, {
      responsibleUserId: Number(existing.userId),
      delegatedPermissions: requestedPerms,
    });
    res.json({ ok: true });
  });

  router.post('/units/:id/members', requireAuth, async (req: AuthedRequest, res) => {
    const unitId = Number(req.params.id);
    const userId = Number(req.body?.userId);
    const action = req.body?.action === 'remove' ? 'remove' : 'add';
    const snapshot = await getGovernanceSnapshotAsync();
    const auth = canAppointResponsible(req.user!, unitId, snapshot);
    if (!auth.allowed && req.user!.globalRole !== 'secretary_general') {
      return res.status(403).json({ error: 'Birim üyesi düzenleme yetkiniz bulunmamaktadır.' });
    }
    if (!userId) return res.status(400).json({ error: 'Kullanıcı seçilmelidir.' });

    if (action === 'remove') {
      await dbClient.run('DELETE FROM unit_memberships WHERE unit_id = ? AND user_id = ?', [unitId, userId]);
      await writeAuditLogAsync(req.user!, 'unit_member_removed', 'unit', unitId, { userId });
    } else {
      await dbClient.run('INSERT OR IGNORE INTO unit_memberships (unit_id, user_id) VALUES (?, ?)', [unitId, userId]);
      await writeAuditLogAsync(req.user!, 'unit_member_added', 'unit', unitId, { userId });
    }
    res.json({ ok: true });
  });

  router.delete('/units/:id/members/:userId', requireAuth, async (req: AuthedRequest, res) => {
    const unitId = Number(req.params.id);
    const userId = Number(req.params.userId);
    const snapshot = await getGovernanceSnapshotAsync();
    const auth = canAppointResponsible(req.user!, unitId, snapshot);
    if (!auth.allowed && req.user!.globalRole !== 'secretary_general') {
      return res.status(403).json({ error: 'Birim üyesi çıkarma yetkiniz bulunmamaktadır.' });
    }
    await dbClient.run('DELETE FROM unit_memberships WHERE unit_id = ? AND user_id = ?', [unitId, userId]);
    await writeAuditLogAsync(req.user!, 'unit_member_removed', 'unit', unitId, { userId });
    res.json({ ok: true });
  });

  // Dynamic Dedicated Unit Workspace endpoint
  router.get('/units/:slug/workspace', requireAuth, async (req: AuthedRequest, res) => {
    const slug = String(req.params.slug);
    const authz = req.authz!;
    const allUnits = await buildUnitRecordsAsync(authz);
    const unit = allUnits.find((u) => u.slug === slug);
    if (!unit) return res.status(404).json({ error: 'Koordinatörlük bulunamadı.' });

    if (!canAccessUnitWorkspace(authz, unit.id)) {
      return res.status(403).json({
        error: `${unit.name} çalışma alanına erişim yetkiniz bulunmamaktadır.`,
      });
    }

    const eff = getEffectiveUnitPermissions(req.user!, unit.id, authz.snapshot);

    const [
      tasks,
      rawMeetings,
      rawDocuments,
      rawCalendarEvents,
      channel,
      mailboxRow,
      contentRow,
      hrRow,
      repRow,
      openCallsRow,
      eventsRow,
      projectsRow,
      unitMembers,
    ] = await Promise.all([
      dbClient.query<any>(
        `SELECT t.id, t.code, t.title, t.status, t.priority, t.due_date AS dueDate,
                t.assignee_id AS assigneeId, au.full_name AS assigneeName, t.project_name AS projectName
         FROM tasks t
         LEFT JOIN users au ON au.id = t.assignee_id
         WHERE t.unit_id = ?
         ORDER BY t.due_date ASC, t.id DESC`,
        [unit.id],
      ),
      dbClient.query<any>(
        `SELECT id, title, meeting_type AS meetingType, unit_id AS unitId, scheduled_at AS scheduledAt,
                location, status, agenda_json AS agendaJson, minutes_text AS minutesText, created_by AS createdBy
         FROM board_meetings
         WHERE unit_id = ?
         ORDER BY scheduled_at DESC
         LIMIT 12`,
        [unit.id],
      ),
      dbClient.query<any>(
        `SELECT d.id, d.title, d.category, d.unit_id AS unitId, d.access_level AS accessLevel,
                d.file_format AS fileFormat, d.file_name AS fileName, d.version, d.summary,
                d.uploaded_by AS uploadedBy, u.full_name AS uploadedByName, d.created_at AS createdAt
         FROM documents d
         JOIN users u ON u.id = d.uploaded_by
         WHERE d.unit_id = ?
         ORDER BY d.created_at DESC
         LIMIT 20`,
        [unit.id],
      ),
      dbClient.query<any>(
        `SELECT id, title, description, scope, unit_id AS unitId, start_at AS startAt, end_at AS endAt,
                location, event_type AS eventType, creator_id AS creatorId
         FROM calendar_events
         WHERE unit_id = ?
         ORDER BY start_at ASC
         LIMIT 15`,
        [unit.id],
      ),
      dbClient.get<{ id: number; slug: string; name: string; description: string }>(
        "SELECT id, slug, name, description FROM chat_channels WHERE unit_id = ? AND channel_type = 'unit' LIMIT 1",
        [unit.id],
      ),
      canAccessUnitMailbox(authz, unit.id)
        ? dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM mail_messages WHERE unit_id = ? AND folder != 'archived'", [unit.id])
        : Promise.resolve(undefined),
      dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM comm_content_items WHERE unit_id = ? AND stage != 'published'", [unit.id]),
      slug === 'insan-kaynaklari' && canAccessHrRecords(authz)
        ? dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM hr_applications WHERE unit_id = ? AND stage != 'archived'", [unit.id])
        : Promise.resolve(undefined),
      dbClient.get<{ c: number }>('SELECT COUNT(*) AS c FROM artistic_repertoire WHERE unit_id = ?', [unit.id]),
      dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM artistic_open_calls WHERE unit_id = ? AND status != 'closed'", [unit.id]),
      dbClient.get<{ c: number }>(
        "SELECT COUNT(*) AS c FROM events WHERE (unit_id = ? OR ? = 'etkinlik-yonetimi') AND status != 'cancelled'",
        [unit.id, slug],
      ),
      dbClient.get<{ c: number }>(
        "SELECT COUNT(*) AS c FROM projects WHERE (unit_id = ? OR ? = 'proje-yonetimi') AND status != 'archived'",
        [unit.id, slug],
      ),
      dbClient.query(
        `SELECT u.id, u.full_name AS fullName, u.title, u.global_role AS globalRole
         FROM unit_memberships um
         JOIN users u ON u.id = um.user_id
         WHERE um.unit_id = ? AND um.is_active = 1 AND u.is_active = 1
         ORDER BY u.full_name ASC`,
        [unit.id],
      ),
    ]);

    const openTasks = tasks.filter((t) => !['completed', 'cancelled'].includes(t.status));
    const meetings = rawMeetings
      .filter((m) => canAccessMeeting(authz, m))
      .map((m) => ({ ...m, agenda: safeJsonParse<string[]>(m.agendaJson, []) }));
    const documents = rawDocuments.filter((d) => canAccessDocument(authz, d));
    const calendarEvents = rawCalendarEvents.filter((ev) => canAccessCalendarEvent(authz, ev));

    res.json({
      unit,
      effectivePermissions: {
        isCoordinator: eff.isCoordinator,
        isResponsible: eff.isResponsible,
        isMember: eff.isMember,
        permissions: Array.from(eff.permissions),
      },
      metrics: {
        openTasks: openTasks.length,
        totalTasks: tasks.length,
        memberCount: unit.memberCount,
        documentCount: documents.length,
        mailboxCount: Number(mailboxRow?.c || 0),
        contentPipeline: Number(contentRow?.c || 0),
        hrApplications: Number(hrRow?.c || 0),
        repertoireCount: Number(repRow?.c || 0),
        openCallsCount: Number(openCallsRow?.c || 0),
        eventsCount: Number(eventsRow?.c || 0),
        projectsCount: Number(projectsRow?.c || 0),
      },
      tasks,
      meetings,
      documents,
      calendarEvents,
      channel: channel || null,
      members: unitMembers,
    });
  });

  // ============================================================================
  // STAGE 1A: EXECUTIVE BOARD MEMBERSHIP & ASSIGNABLE CHAIRPERSON MANAGEMENT
  // ============================================================================
  router.get('/executive-board', async (req: AuthedRequest, res) => {
    const showEmails = canViewFullUserDirectory(req.authz!);
    const [roster, history] = await Promise.all([
      buildExecutiveBoardRosterAsync(showEmails),
      dbClient
        .query<{
          id: number;
          userId: number;
          userName: string;
          action: string;
          performedByName: string;
          notes: string;
          createdAt: string;
        }>(
          `SELECT h.id, h.user_id AS userId, u.full_name AS userName, h.action,
                  p.full_name AS performedByName, COALESCE(h.notes, '') AS notes, h.created_at AS createdAt
           FROM executive_board_membership_history h
           JOIN users u ON u.id = h.user_id
           JOIN users p ON p.id = h.performed_by
           ORDER BY h.id DESC
           LIMIT 40`,
        )
        .catch(() => []),
    ]);

    return res.json({
      ...roster,
      canManageBoard: canManageExecutiveBoardRoster(req.user!).allowed,
      history,
    });
  });

  router.post('/executive-board/members', async (req: AuthedRequest, res) => {
    const authCheck = canManageExecutiveBoardRoster(req.user!);
    if (!authCheck.allowed) {
      return res.status(403).json({ error: authCheck.reason });
    }

    const candidateUserId = Number(req.body?.userId);
    if (!Number.isInteger(candidateUserId) || candidateUserId <= 0) {
      return res.status(400).json({ error: 'Yürütme Kurulu üyesi olarak atanacak geçerli bir kullanıcı seçilmelidir.' });
    }

    const seatTitle = String(req.body?.seatTitle || 'Yürütme Kurulu Üyesi').trim().slice(0, 160) || 'Yürütme Kurulu Üyesi';
    const notes = String(req.body?.notes || '').trim().slice(0, 400);

    const [candidate, snapshot] = await Promise.all([
      dbClient.get<{ id: number; fullName: string; globalRole: GlobalRole; isActive: number }>(
        'SELECT id, full_name AS fullName, global_role AS globalRole, is_active AS isActive FROM users WHERE id = ?',
        [candidateUserId],
      ),
      getGovernanceSnapshotAsync(),
    ]);

    if (!candidate) {
      return res.status(404).json({ error: 'Seçilen kullanıcı bulunamadı.' });
    }

    const check = validateExecutiveBoardMemberCandidate(
      { id: Number(candidate.id), globalRole: candidate.globalRole, isActive: Boolean(candidate.isActive) },
      snapshot,
    );
    if (!check.allowed) {
      return res.status(400).json({ error: check.reason });
    }

    const nowSql = utcNowSql();
    await dbClient.transaction(async (tx) => {
      const existing = await tx.get<{ id: number }>('SELECT id FROM executive_board_members WHERE user_id = ?', [
        candidateUserId,
      ]);
      if (existing) {
        await tx.run(
          `UPDATE executive_board_members
           SET is_active = 1, membership_type = 'appointed', seat_title = ?, appointed_by = ?, appointed_at = ?,
               removed_by = NULL, removed_at = NULL, notes = ?
           WHERE user_id = ?`,
          [seatTitle, req.user!.id, nowSql, notes, candidateUserId],
        );
      } else {
        await tx.run(
          `INSERT INTO executive_board_members (user_id, membership_type, seat_title, is_active, appointed_by, appointed_at, notes)
           VALUES (?, 'appointed', ?, 1, ?, ?, ?)`,
          [candidateUserId, seatTitle, req.user!.id, nowSql, notes],
        );
      }

      await tx.run(
        `INSERT INTO executive_board_membership_history (user_id, action, performed_by, notes)
         VALUES (?, 'appointed', ?, ?)`,
        [candidateUserId, req.user!.id, notes || `${seatTitle} olarak Yürütme Kuruluna atandı.`],
      );

      await tx.run(
        'INSERT INTO notifications (user_id, category, title, message, link_path) VALUES (?, ?, ?, ?, ?)',
        [
          candidateUserId,
          'governance',
          'Yürütme Kurulu Üyeliği Ataması',
          `${seatTitle} olarak Yürütme Kuruluna atandınız.`,
          '/governance',
        ],
      );
    });

    await writeAuditLogAsync(req.user!, 'executive_board_member_appointed', 'executive_board', candidateUserId, {
      candidateUserId,
      candidateName: candidate.fullName,
      seatTitle,
      notes,
    });

    return res.status(201).json({
      ok: true,
      message: `${candidate.fullName} Yürütme Kurulu üyesi olarak atandı.`,
    });
  });

  router.delete('/executive-board/members/:userId', async (req: AuthedRequest, res) => {
    const authCheck = canManageExecutiveBoardRoster(req.user!);
    if (!authCheck.allowed) {
      return res.status(403).json({ error: authCheck.reason });
    }

    const targetUserId = Number(req.params.userId);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      return res.status(400).json({ error: 'Geçersiz kullanıcı kimliği.' });
    }

    const existing = await dbClient.get<{ id: number; fullName: string; globalRole: GlobalRole }>(
      `SELECT e.id, u.full_name AS fullName, u.global_role AS globalRole
       FROM executive_board_members e
       JOIN users u ON u.id = e.user_id
       WHERE e.user_id = ? AND e.is_active = 1`,
      [targetUserId],
    );
    if (!existing) {
      return res.status(404).json({ error: 'Bu kullanıcı için aktif atanmış Yürütme Kurulu üyeliği bulunamadı.' });
    }

    const notes = String(req.body?.notes || req.query?.notes || 'Atanmış Yürütme Kurulu üyeliği sonlandırıldı.')
      .trim()
      .slice(0, 400);
    const nowSql = utcNowSql();

    await dbClient.transaction(async (tx) => {
      await tx.run(
        `UPDATE executive_board_members
         SET is_active = 0, removed_by = ?, removed_at = ?, notes = ?
         WHERE user_id = ?`,
        [req.user!.id, nowSql, notes, targetUserId],
      );

      await tx.run(
        `INSERT INTO executive_board_membership_history (user_id, action, performed_by, notes)
         VALUES (?, 'removed', ?, ?)`,
        [targetUserId, req.user!.id, notes],
      );

      // If this member was assigned Chair and is not otherwise a natural board member, reset Chair safely to default
      const coordCheck = await tx.get<{ unitId: number }>(
        'SELECT unit_id AS unitId FROM active_unit_coordinators WHERE user_id = ? LIMIT 1',
        [targetUserId],
      );
      const stillNaturalMember =
        existing.globalRole === 'general_artistic_director' ||
        existing.globalRole === 'secretary_general' ||
        Boolean(coordCheck);

      if (!stillNaturalMember) {
        const chairRow = await tx.get<{ chairpersonUserId: number | null }>(
          'SELECT chairperson_user_id AS chairpersonUserId FROM executive_board_settings WHERE id = 1',
        );
        if (chairRow && Number(chairRow.chairpersonUserId) === targetUserId) {
          await tx.run(
            `UPDATE executive_board_settings
             SET chairperson_user_id = NULL, chairperson_source = 'secretary_general_default',
                 chairperson_assigned_by = ?, chairperson_assigned_at = ?, updated_at = ?
             WHERE id = 1`,
            [req.user!.id, nowSql, nowSql],
          );
          await tx.run(
            `INSERT INTO executive_board_membership_history (user_id, action, performed_by, notes)
             VALUES (?, 'chair_reset_default', ?, ?)`,
            [targetUserId, req.user!.id, 'Kurul üyeliği sona erdiği için başkanlık varsayılan Genel Sekreterliğe döndürüldü.'],
          );
        }
      }
    });

    await writeAuditLogAsync(req.user!, 'executive_board_member_removed', 'executive_board', targetUserId, {
      targetUserId,
      targetName: existing.fullName,
      notes,
    });

    return res.json({
      ok: true,
      message: `${existing.fullName} atanmış Yürütme Kurulu üyeliğinden çıkarıldı.`,
    });
  });

  router.put('/executive-board/chair', async (req: AuthedRequest, res) => {
    const authCheck = canManageExecutiveBoardRoster(req.user!);
    if (!authCheck.allowed) {
      return res.status(403).json({ error: authCheck.reason });
    }

    const rawUserId = req.body?.userId;
    const notes = String(req.body?.notes || '').trim().slice(0, 400);
    const nowSql = utcNowSql();

    // Reset chairperson back to default (Secretary General)
    if (rawUserId === null || rawUserId === '' || rawUserId === undefined) {
      await dbClient.transaction(async (tx) => {
        await tx.run(
          `INSERT OR IGNORE INTO executive_board_settings (id, chairperson_source) VALUES (1, 'secretary_general_default')`,
        );
        await tx.run(
          `UPDATE executive_board_settings
           SET chairperson_user_id = NULL, chairperson_source = 'secretary_general_default',
               chairperson_assigned_by = ?, chairperson_assigned_at = ?, updated_at = ?
           WHERE id = 1`,
          [req.user!.id, nowSql, nowSql],
        );
        await tx.run(
          `INSERT INTO executive_board_membership_history (user_id, action, performed_by, notes)
           VALUES (?, 'chair_reset_default', ?, ?)`,
          [req.user!.id, req.user!.id, notes || 'Yürütme Kurulu başkanlığı varsayılan Genel Sekreterliğe döndürüldü.'],
        );
      });

      await writeAuditLogAsync(req.user!, 'executive_board_chair_reset', 'executive_board', 1, {
        source: 'secretary_general_default',
        notes,
      });

      return res.json({
        ok: true,
        source: 'secretary_general_default',
        message: 'Yürütme Kurulu başkanlığı varsayılan Genel Sekreterlik görevine döndürüldü.',
      });
    }

    const candidateUserId = Number(rawUserId);
    if (!Number.isInteger(candidateUserId) || candidateUserId <= 0) {
      return res.status(400).json({ error: 'Geçersiz kullanıcı kimliği.' });
    }

    const [candidate, snapshot] = await Promise.all([
      dbClient.get<{ id: number; fullName: string; globalRole: GlobalRole; isActive: number }>(
        'SELECT id, full_name AS fullName, global_role AS globalRole, is_active AS isActive FROM users WHERE id = ?',
        [candidateUserId],
      ),
      getGovernanceSnapshotAsync(),
    ]);

    if (!candidate) {
      return res.status(404).json({ error: 'Seçilen kullanıcı bulunamadı.' });
    }

    const check = validateBoardChairpersonAssignment(
      { id: Number(candidate.id), globalRole: candidate.globalRole, isActive: Boolean(candidate.isActive) },
      snapshot,
    );
    if (!check.allowed) {
      return res.status(400).json({ error: check.reason });
    }

    await dbClient.transaction(async (tx) => {
      await tx.run(
        `INSERT OR IGNORE INTO executive_board_settings (id, chairperson_source) VALUES (1, 'assigned')`,
      );
      await tx.run(
        `UPDATE executive_board_settings
         SET chairperson_user_id = ?, chairperson_source = 'assigned',
             chairperson_assigned_by = ?, chairperson_assigned_at = ?, updated_at = ?
         WHERE id = 1`,
        [candidateUserId, req.user!.id, nowSql, nowSql],
      );
      await tx.run(
        `INSERT INTO executive_board_membership_history (user_id, action, performed_by, notes)
         VALUES (?, 'chair_assigned', ?, ?)`,
        [candidateUserId, req.user!.id, notes || `${candidate.fullName} Yürütme Kurulu Başkanı olarak atandı.`],
      );
      await tx.run(
        'INSERT INTO notifications (user_id, category, title, message, link_path) VALUES (?, ?, ?, ?, ?)',
        [
          candidateUserId,
          'governance',
          'Yürütme Kurulu Başkanlığı Ataması',
          'Yürütme Kurulu Başkanı olarak görevlendirildiniz.',
          '/governance',
        ],
      );
    });

    await writeAuditLogAsync(req.user!, 'executive_board_chair_assigned', 'executive_board', candidateUserId, {
      chairpersonUserId: candidateUserId,
      chairpersonName: candidate.fullName,
      notes,
    });

    return res.json({
      ok: true,
      chairpersonUserId: candidateUserId,
      source: 'assigned',
      message: `${candidate.fullName} Yürütme Kurulu Başkanı olarak atandı.`,
    });
  });

  void getUserUnitIds;
  void isExecutiveBoardMember;

  return router;
}
