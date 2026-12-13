import type { Router } from 'express';
import {
  canAccessArtisticPipeline,
  canAccessHrRecords,
  canAccessUnitWorkspace,
  canManageArtistPortal,
  canManageFinancialRecords,
  canManageImpactReport,
  canViewFinancialRecords,
  canViewHrCapacity,
  isExecutive,
} from '../../domain/authorization.ts';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { requireAuth, requireInternalUser, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import { safeJsonParse } from '../security.ts';

async function getFinanceUnitIdsAsync(): Promise<number[]> {
  const units = await dbClient.query<{ id: number; slug: string }>(
    'SELECT id, slug FROM units WHERE is_active = 1',
  );
  return units
    .filter((u) => /kaynak|finans|proje|mali/.test(String(u.slug || '').toLowerCase()))
    .map((u) => Number(u.id));
}

function getScopedCoordinatorUnitIds(req: AuthedRequest): number[] {
  const authz = req.authz!;
  return authz.snapshot.activeCoordinators
    .filter((c) => c.userId === authz.actor.id)
    .map((c) => c.unitId);
}

function getScopedOfficerUnitIds(req: AuthedRequest): number[] {
  const authz = req.authz!;
  const set = new Set<number>();
  for (const c of authz.snapshot.activeCoordinators) {
    if (c.userId === authz.actor.id) set.add(c.unitId);
  }
  for (const r of authz.snapshot.activeResponsibles) {
    if (r.userId === authz.actor.id) set.add(r.unitId);
  }
  return Array.from(set);
}

function deriveOrientationStatus(stepsJson: string | null | undefined): 'not_started' | 'in_progress' | 'completed' {
  const steps = safeJsonParse<any[]>(stepsJson, []);
  if (!steps.length) return 'not_started';
  const done = steps.filter((s) => Boolean(s?.done || s?.completed)).length;
  if (done >= steps.length) return 'completed';
  if (done > 0) return 'in_progress';
  return 'not_started';
}

export function createStage10ExpansionRouter(): Router {
  const router = createAsyncRouter();

  // ============================================================================
  // STAGE 10C — FINANCE, BUDGET & RESOURCE MANAGEMENT (Strict RBAC)
  // ============================================================================
  router.get('/finance/overview', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const financeUnitIds = await getFinanceUnitIdsAsync();
    const canManage = canManageFinancialRecords(authz, financeUnitIds);
    const coordUnitIds = getScopedCoordinatorUnitIds(req);
    const canViewAny = canViewFinancialRecords(authz, { financeUnitIds }) || coordUnitIds.length > 0;

    if (!canViewAny || authz.actor.globalRole === 'advisory_board') {
      return res.status(403).json({
        error:
          'Finans, bütçe ve kaynak yönetimi kayıtlarına yalnızca yetkili yönetim, kaynak birimi ve ilgili birim koordinatörleri erişebilir.',
      });
    }

    const [rawEntries, rawProjects, rawEvents, rawSponsorships, rawFunding] = await Promise.all([
      dbClient.query<any>(
        `SELECT b.*, u.name AS unit_name, p.code AS project_code, p.title AS project_title,
                e.title AS event_title, f.title AS funding_title
         FROM budget_entries b
         LEFT JOIN units u ON u.id = b.unit_id
         LEFT JOIN projects p ON p.id = b.project_id
         LEFT JOIN events e ON e.id = b.event_id
         LEFT JOIN funding_opportunities f ON f.id = b.funding_opportunity_id
         ORDER BY b.id DESC`,
      ),
      dbClient.query<any>(
        `SELECT p.id, p.code, p.title, p.status, p.unit_id, u.name AS unit_name
         FROM projects p
         LEFT JOIN units u ON u.id = p.unit_id
         ORDER BY p.id DESC`,
      ),
      dbClient.query<any>(
        `SELECT e.id, e.title, e.event_date, e.status, e.unit_id, u.name AS unit_name
         FROM events e
         LEFT JOIN units u ON u.id = e.unit_id
         ORDER BY e.event_date DESC
         LIMIT 60`,
      ),
      dbClient.query<any>(
        `SELECT s.*, u.name AS unit_name, p.title AS project_title, e.title AS event_title
         FROM sponsorship_records s
         LEFT JOIN units u ON u.id = s.unit_id
         LEFT JOIN projects p ON p.id = s.project_id
         LEFT JOIN events e ON e.id = s.event_id
         ORDER BY s.id DESC`,
      ),
      dbClient.query<any>(
        `SELECT id, title, funder_name, program_category AS category, deadline_date AS deadline,
                budget_max AS amount_estimate, currency, application_status AS status
         FROM funding_opportunities
         ORDER BY CASE WHEN deadline_date IS NULL OR deadline_date = '' THEN 1 ELSE 0 END, deadline_date ASC
         LIMIT 40`,
      ),
    ]);

    const scopeAllow = (unitId: number | null) =>
      canManage || (unitId !== null && coordUnitIds.includes(Number(unitId)));

    const entries = rawEntries.filter((e: any) => scopeAllow(e.unit_id ? Number(e.unit_id) : null));
    const sponsorships = rawSponsorships.filter((s: any) =>
      scopeAllow(s.unit_id ? Number(s.unit_id) : null),
    );
    const projects = rawProjects.filter((p: any) => scopeAllow(p.unit_id ? Number(p.unit_id) : null));
    const events = rawEvents.filter((e: any) => scopeAllow(e.unit_id ? Number(e.unit_id) : null));

    let totalPlannedIncome = 0;
    let totalActualIncome = 0;
    let totalPlannedExpense = 0;
    let totalActualExpense = 0;
    let totalPlannedGrant = 0;
    let totalActualGrant = 0;

    for (const row of entries) {
      const planned = Number(row.planned_amount || 0);
      const actual = Number(row.actual_amount || 0);
      if (row.entry_type === 'income') {
        totalPlannedIncome += planned;
        totalActualIncome += actual;
      } else if (row.entry_type === 'grant_allocation') {
        totalPlannedGrant += planned;
        totalActualGrant += actual;
      } else {
        totalPlannedExpense += planned;
        totalActualExpense += actual;
      }
    }

    const projectBudgets = projects.map((p: any) => {
      const linked = entries.filter((e: any) => Number(e.project_id) === Number(p.id));
      const plannedExpense = linked
        .filter((e: any) => e.entry_type === 'expense')
        .reduce((sum: number, e: any) => sum + Number(e.planned_amount || 0), 0);
      const actualExpense = linked
        .filter((e: any) => e.entry_type === 'expense')
        .reduce((sum: number, e: any) => sum + Number(e.actual_amount || 0), 0);
      const plannedIncome = linked
        .filter((e: any) => e.entry_type !== 'expense')
        .reduce((sum: number, e: any) => sum + Number(e.planned_amount || 0), 0);
      const actualIncome = linked
        .filter((e: any) => e.entry_type !== 'expense')
        .reduce((sum: number, e: any) => sum + Number(e.actual_amount || 0), 0);
      return {
        projectId: Number(p.id),
        code: p.code,
        title: p.title,
        status: p.status,
        unitName: p.unit_name || 'Kurumsal',
        entryCount: linked.length,
        hasBudget: linked.length > 0,
        plannedExpense,
        actualExpense,
        plannedIncome,
        actualIncome,
      };
    });

    const eventBudgets = events.map((ev: any) => {
      const linked = entries.filter((e: any) => Number(e.event_id) === Number(ev.id));
      const plannedExpense = linked
        .filter((e: any) => e.entry_type === 'expense')
        .reduce((sum: number, e: any) => sum + Number(e.planned_amount || 0), 0);
      const actualExpense = linked
        .filter((e: any) => e.entry_type === 'expense')
        .reduce((sum: number, e: any) => sum + Number(e.actual_amount || 0), 0);
      const plannedIncome = linked
        .filter((e: any) => e.entry_type !== 'expense')
        .reduce((sum: number, e: any) => sum + Number(e.planned_amount || 0), 0);
      const actualIncome = linked
        .filter((e: any) => e.entry_type !== 'expense')
        .reduce((sum: number, e: any) => sum + Number(e.actual_amount || 0), 0);
      return {
        eventId: Number(ev.id),
        title: ev.title,
        eventDate: ev.event_date,
        unitName: ev.unit_name || 'Kurumsal',
        entryCount: linked.length,
        hasBudget: linked.length > 0,
        plannedExpense,
        actualExpense,
        plannedIncome,
        actualIncome,
      };
    });

    return res.json({
      disclaimer:
        'Bu alan kurumsal bütçe, hibe ve kaynak planlama takibi içindir; resmi muhasebe veya mali müşavirlik yazılımı yerine geçmez.',
      canManage,
      summary: {
        entriesCount: entries.length,
        sponsorshipsCount: sponsorships.length,
        totalPlannedIncome,
        totalActualIncome,
        totalPlannedExpense,
        totalActualExpense,
        totalPlannedGrant,
        totalActualGrant,
        netPlanned: totalPlannedIncome + totalPlannedGrant - totalPlannedExpense,
        netActual: totalActualIncome + totalActualGrant - totalActualExpense,
      },
      entries,
      sponsorships,
      projectBudgets,
      eventBudgets,
      fundingCalendar: rawFunding,
    });
  });

  router.get(
    '/finance/entity/:entityType/:entityId',
    requireAuth,
    requireInternalUser,
    async (req: AuthedRequest, res) => {
      const entityType = String(req.params.entityType);
      const entityId = Number(req.params.entityId);
      if (!['project', 'event'].includes(entityType) || !Number.isInteger(entityId) || entityId <= 0) {
        return res.status(400).json({ error: 'Geçersiz kayıt türü veya kimliği.' });
      }

      const entity =
        entityType === 'project'
          ? await dbClient.get<{ id: number; title: string; unit_id: number | null }>(
              'SELECT id, title, unit_id FROM projects WHERE id = ?',
              [entityId],
            )
          : await dbClient.get<{ id: number; title: string; unit_id: number | null }>(
              'SELECT id, title, unit_id FROM events WHERE id = ?',
              [entityId],
            );

      if (!entity) {
        return res.status(404).json({ error: 'İlgili proje veya etkinlik bulunamadı.' });
      }

      const financeUnitIds = await getFinanceUnitIdsAsync();
      const allowed = canViewFinancialRecords(req.authz!, {
        financeUnitIds,
        scopedUnitId: entity.unit_id ? Number(entity.unit_id) : null,
      });

      if (!allowed) {
        return res.status(403).json({
          error: 'Bu projenin/etkinliğin finansal kayıtlarını görüntüleme yetkiniz bulunmamaktadır.',
        });
      }

      const column = entityType === 'project' ? 'project_id' : 'event_id';
      const [entries, sponsorships] = await Promise.all([
        dbClient.query<any>(`SELECT * FROM budget_entries WHERE ${column} = ? ORDER BY id DESC`, [
          entityId,
        ]),
        dbClient.query<any>(
          `SELECT * FROM sponsorship_records WHERE ${column} = ? ORDER BY id DESC`,
          [entityId],
        ),
      ]);

      const totals = entries.reduce(
        (acc: any, row: any) => {
          const p = Number(row.planned_amount || 0);
          const a = Number(row.actual_amount || 0);
          if (row.entry_type === 'expense') {
            acc.plannedExpense += p;
            acc.actualExpense += a;
          } else {
            acc.plannedIncome += p;
            acc.actualIncome += a;
          }
          return acc;
        },
        { plannedIncome: 0, actualIncome: 0, plannedExpense: 0, actualExpense: 0 },
      );

      return res.json({
        entityType,
        entityId,
        entityTitle: entity.title,
        canManage: canManageFinancialRecords(req.authz!, financeUnitIds),
        entries,
        sponsorships,
        totals,
      });
    },
  );

  router.post(
    '/finance/sponsorships',
    requireAuth,
    requireInternalUser,
    async (req: AuthedRequest, res) => {
      const financeUnitIds = await getFinanceUnitIdsAsync();
      if (!canManageFinancialRecords(req.authz!, financeUnitIds)) {
        return res.status(403).json({
          error: 'Sponsorluk ve destek kaydı oluşturma yetkisi yalnızca yetkili yönetim veya kaynak birimine aittir.',
        });
      }
      const {
        sponsorName,
        supportType = 'sponsorship',
        stage = 'prospect',
        estimatedAmount = 0,
        confirmedAmount,
        committedAmount,
        currency = 'TRY',
        projectId = null,
        eventId = null,
        unitId = null,
        contactName = '',
        deadline = '',
        notes = '',
      } = req.body || {};

      if (!sponsorName || String(sponsorName).trim().length < 2) {
        return res.status(400).json({ error: 'Sponsor veya destekçi kurum adı zorunludur.' });
      }
      const supportMap: Record<string, string> = {
        grant: 'grant',
        sponsorship: 'sponsorship',
        financial: 'sponsorship',
        in_kind: 'in_kind',
        venue: 'in_kind',
        media: 'in_kind',
        institutional: 'institutional_support',
        institutional_support: 'institutional_support',
      };
      const stageMap: Record<string, string> = {
        prospect: 'prospect',
        proposal_sent: 'proposal_sent',
        negotiation: 'negotiation',
        confirmed: 'confirmed',
        committed: 'confirmed',
        received: 'received',
        declined: 'declined',
      };
      const validSupportType = supportMap[String(supportType)] || 'sponsorship';
      const validStage = stageMap[String(stage)] || 'prospect';
      const resolvedConfirmed = Number(confirmedAmount ?? committedAmount ?? 0) || 0;

      const r = await dbClient.run(
        `INSERT INTO sponsorship_records
         (sponsor_name, support_type, stage, estimated_amount, confirmed_amount, currency, project_id, event_id, unit_id, deadline, contact_name, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          String(sponsorName).trim(),
          validSupportType,
          validStage,
          Number(estimatedAmount) || 0,
          resolvedConfirmed,
          String(currency || 'TRY').slice(0, 8),
          projectId ? Number(projectId) : null,
          eventId ? Number(eventId) : null,
          unitId ? Number(unitId) : null,
          String(deadline || '').trim(),
          String(contactName || '').trim(),
          String(notes || '').trim(),
          req.user!.id,
        ],
      );
      await writeAuditLogAsync(req.user!, 'sponsorship.created', 'sponsorship_record', r.lastInsertRowid, {
        sponsorName: String(sponsorName).trim(),
        stage: validStage,
      });
      return res.status(201).json({ id: r.lastInsertRowid });
    },
  );

  router.patch(
    '/finance/sponsorships/:id',
    requireAuth,
    requireInternalUser,
    async (req: AuthedRequest, res) => {
      const financeUnitIds = await getFinanceUnitIdsAsync();
      if (!canManageFinancialRecords(req.authz!, financeUnitIds)) {
        return res.status(403).json({ error: 'Sponsorluk kaydını güncelleme yetkiniz yok.' });
      }
      const id = Number(req.params.id);
      const { stage, estimatedAmount, confirmedAmount, committedAmount, deadline, notes } = req.body || {};
      const stageMap: Record<string, string> = {
        prospect: 'prospect',
        proposal_sent: 'proposal_sent',
        negotiation: 'negotiation',
        confirmed: 'confirmed',
        committed: 'confirmed',
        received: 'received',
        declined: 'declined',
      };
      const validStage = stage ? stageMap[String(stage)] || null : null;
      const nextConfirmed =
        confirmedAmount !== undefined
          ? Number(confirmedAmount)
          : committedAmount !== undefined
            ? Number(committedAmount)
            : null;
      await dbClient.run(
        `UPDATE sponsorship_records
         SET stage = COALESCE(?, stage),
             estimated_amount = COALESCE(?, estimated_amount),
             confirmed_amount = COALESCE(?, confirmed_amount),
             deadline = COALESCE(?, deadline),
             notes = COALESCE(?, notes),
             updated_at = ?
         WHERE id = ?`,
        [
          validStage,
          estimatedAmount !== undefined ? Number(estimatedAmount) : null,
          nextConfirmed,
          deadline !== undefined ? String(deadline).trim() : null,
          notes !== undefined ? String(notes).trim() : null,
          utcNowSql(),
          id,
        ],
      );
      await writeAuditLogAsync(req.user!, 'sponsorship.updated', 'sponsorship_record', id, {
        stage: validStage,
      });
      return res.json({ ok: true });
    },
  );

  router.delete(
    '/finance/sponsorships/:id',
    requireAuth,
    requireInternalUser,
    async (req: AuthedRequest, res) => {
      const financeUnitIds = await getFinanceUnitIdsAsync();
      if (!canManageFinancialRecords(req.authz!, financeUnitIds)) {
        return res.status(403).json({ error: 'Sponsorluk kaydını silme yetkiniz yok.' });
      }
      const id = Number(req.params.id);
      await dbClient.run('DELETE FROM sponsorship_records WHERE id = ?', [id]);
      await writeAuditLogAsync(req.user!, 'sponsorship.deleted', 'sponsorship_record', id, {});
      return res.json({ ok: true });
    },
  );

  // ============================================================================
  // STAGE 10D — VOLUNTEER CAPACITY & SUSTAINABLE HR WORKLOAD (No Scoring/Ranking)
  // ============================================================================
  router.get('/members/me/capacity', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const profile = await dbClient.get<any>(
      `SELECT availability_status, weekly_hours_capacity, volunteer_preferences_json,
              orientation_steps_json, work_areas_json, training_records_json, availability_note
       FROM user_profiles
       WHERE user_id = ?`,
      [req.user!.id],
    );
    const openTaskRow = await dbClient.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM tasks WHERE assignee_id = ? AND status NOT IN ('completed', 'cancelled')`,
      [req.user!.id],
    );
    const prefsObj = safeJsonParse<any>(profile?.volunteer_preferences_json, {});
    const volunteerPreferences =
      typeof prefsObj === 'string'
        ? prefsObj
        : String(prefsObj?.note || profile?.availability_note || '');
    return res.json({
      availabilityStatus: profile?.availability_status || 'available',
      weeklyHoursCapacity: Number(profile?.weekly_hours_capacity ?? 6),
      volunteerPreferences,
      orientationStatus: deriveOrientationStatus(profile?.orientation_steps_json),
      skills: safeJsonParse<string[]>(profile?.work_areas_json, []),
      trainingRecords: safeJsonParse<{ title: string; date: string; provider?: string }[]>(
        profile?.training_records_json,
        [],
      ),
      openTasksCount: Number(openTaskRow?.cnt || 0),
    });
  });

  router.put('/members/me/capacity', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const {
      availabilityStatus = 'available',
      weeklyHoursCapacity = 6,
      volunteerPreferences = '',
      skills,
      trainingRecords,
    } = req.body || {};

    const validAvailability = ['available', 'limited', 'busy', 'on_leave'].includes(
      String(availabilityStatus),
    )
      ? String(availabilityStatus)
      : 'available';
    const safeHours = Math.max(0, Math.min(40, Number(weeklyHoursCapacity) || 0));
    const cleanPrefs = String(volunteerPreferences || '').trim().slice(0, 800);
    const cleanSkills = Array.isArray(skills)
      ? skills
          .map((s) => String(s || '').trim())
          .filter(Boolean)
          .slice(0, 20)
      : null;
    const cleanTrainings = Array.isArray(trainingRecords)
      ? trainingRecords
          .map((t: any) => ({
            title: String(t?.title || '').trim().slice(0, 120),
            date: String(t?.date || '').trim().slice(0, 20),
            provider: String(t?.provider || '').trim().slice(0, 80),
          }))
          .filter((t) => t.title)
          .slice(0, 25)
      : null;

    const existing = await dbClient.get<{ user_id: number }>(
      'SELECT user_id FROM user_profiles WHERE user_id = ?',
      [req.user!.id],
    );
    const nowSql = utcNowSql();
    const prefsJson = JSON.stringify({ note: cleanPrefs });

    if (!existing) {
      await dbClient.run(
        `INSERT INTO user_profiles
         (user_id, availability_status, weekly_hours_capacity, availability_note, volunteer_preferences_json, work_areas_json, training_records_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          req.user!.id,
          validAvailability,
          safeHours,
          cleanPrefs,
          prefsJson,
          JSON.stringify(cleanSkills || []),
          JSON.stringify(cleanTrainings || []),
          nowSql,
        ],
      );
    } else {
      await dbClient.run(
        `UPDATE user_profiles
         SET availability_status = ?,
             weekly_hours_capacity = ?,
             availability_note = ?,
             volunteer_preferences_json = ?,
             work_areas_json = COALESCE(?, work_areas_json),
             training_records_json = COALESCE(?, training_records_json),
             updated_at = ?
         WHERE user_id = ?`,
        [
          validAvailability,
          safeHours,
          cleanPrefs,
          prefsJson,
          cleanSkills ? JSON.stringify(cleanSkills) : null,
          cleanTrainings ? JSON.stringify(cleanTrainings) : null,
          nowSql,
          req.user!.id,
        ],
      );
    }

    await writeAuditLogAsync(req.user!, 'member.capacity.updated', 'user_profile', req.user!.id, {
      availabilityStatus: validAvailability,
      weeklyHoursCapacity: safeHours,
    });
    return res.json({ ok: true });
  });

  router.get('/hr/capacity', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const unitFilter = req.query.unitId ? Number(req.query.unitId) : null;
    if (!canViewHrCapacity(authz, unitFilter)) {
      return res.status(403).json({
        error:
          'Gönüllü kapasite ve birim iş yükü görünümüne yalnızca İK, üst yönetim ve birim sorumluları/koordinatörleri erişebilir.',
      });
    }

    const canSeeAll = isExecutive(authz.actor) || canAccessHrRecords(authz);
    const officerUnits = getScopedOfficerUnitIds(req);
    const todayIso = new Date().toISOString().slice(0, 10);

    // IMPORTANT: Never select personal contact fields (email, phone) in capacity overview
    const [rawUsers, rawUnits, rawOpenTasks] = await Promise.all([
      dbClient.query<any>(
        `SELECT u.id, u.full_name, u.title, u.global_role,
                p.availability_status, p.weekly_hours_capacity, p.availability_note,
                p.volunteer_preferences_json, p.orientation_steps_json,
                p.work_areas_json, p.training_records_json
         FROM users u
         LEFT JOIN user_profiles p ON p.user_id = u.id
         WHERE u.is_active = 1 AND u.global_role NOT IN ('external_collaborator', 'advisory_board')
         ORDER BY u.full_name ASC`,
      ),
      dbClient.query<{ id: number; name: string; slug: string }>(
        `SELECT id, name, slug FROM units WHERE is_active = 1 ORDER BY sort_order ASC`,
      ),
      dbClient.query<{ assignee_id: number | null; unit_id: number | null; due_date: string | null }>(
        `SELECT assignee_id, unit_id, due_date FROM tasks WHERE status NOT IN ('completed', 'cancelled')`,
      ),
    ]);

    const unitMap = new Map<number, { id: number; name: string; slug: string }>();
    rawUnits.forEach((u) => unitMap.set(Number(u.id), u));

    const userUnitsMap = new Map<number, { unitId: number; unitName: string; roleType: string }[]>();
    const addAssignment = (uid: number, unitId: number, roleType: string) => {
      const unit = unitMap.get(Number(unitId));
      if (!unit) return;
      const arr = userUnitsMap.get(uid) || [];
      const existing = arr.find((x) => x.unitId === Number(unit.id));
      if (!existing) {
        arr.push({ unitId: Number(unit.id), unitName: unit.name, roleType });
        userUnitsMap.set(uid, arr);
      }
    };
    for (const c of authz.snapshot.activeCoordinators) addAssignment(c.userId, c.unitId, 'coordinator');
    for (const r of authz.snapshot.activeResponsibles) addAssignment(r.userId, r.unitId, 'responsible');
    for (const m of authz.snapshot.memberships) addAssignment(m.userId, m.unitId, 'member');

    const openByUser = new Map<number, { open: number; overdue: number }>();
    for (const t of rawOpenTasks) {
      if (!t.assignee_id) continue;
      const uid = Number(t.assignee_id);
      const cur = openByUser.get(uid) || { open: 0, overdue: 0 };
      cur.open += 1;
      if (t.due_date && String(t.due_date).slice(0, 10) < todayIso) cur.overdue += 1;
      openByUser.set(uid, cur);
    }

    const members = rawUsers
      .map((u: any) => {
        const uid = Number(u.id);
        const units = userUnitsMap.get(uid) || [];
        const availabilityStatus = String(u.availability_status || 'available');
        const weeklyHoursCapacity = Number(u.weekly_hours_capacity ?? 6);
        const counts = openByUser.get(uid) || { open: 0, overdue: 0 };
        const suggestedMaxTasks = Math.max(1, Math.round(weeklyHoursCapacity / 2));

        let workloadState: 'balanced' | 'near_capacity' | 'overloaded' | 'unavailable' = 'balanced';
        if (availabilityStatus === 'on_leave' || weeklyHoursCapacity === 0) {
          workloadState = 'unavailable';
        } else if (counts.open > suggestedMaxTasks + 1 || (availabilityStatus === 'busy' && counts.open >= 2)) {
          workloadState = 'overloaded';
        } else if (counts.open >= suggestedMaxTasks || availabilityStatus === 'limited') {
          workloadState = 'near_capacity';
        }

        const prefsObj = safeJsonParse<any>(u.volunteer_preferences_json, {});
        const volunteerPreferences =
          typeof prefsObj === 'string' ? prefsObj : String(prefsObj?.note || u.availability_note || '');

        return {
          userId: uid,
          fullName: u.full_name,
          title: u.title || '',
          units,
          availabilityStatus,
          weeklyHoursCapacity,
          volunteerPreferences,
          orientationStatus: deriveOrientationStatus(u.orientation_steps_json),
          skills: safeJsonParse<string[]>(u.work_areas_json, []),
          trainingRecords: safeJsonParse<{ title: string; date: string; provider?: string }[]>(
            u.training_records_json,
            [],
          ),
          openTasksCount: counts.open,
          overdueTasksCount: counts.overdue,
          workloadState,
        };
      })
      .filter((m) => {
        if (unitFilter && !m.units.some((u) => u.unitId === unitFilter)) return false;
        if (canSeeAll) return true;
        return m.units.some((u) => officerUnits.includes(u.unitId));
      });

    const visibleUnits = rawUnits.filter((u) => {
      if (unitFilter && Number(u.id) !== unitFilter) return false;
      if (canSeeAll) return true;
      return officerUnits.includes(Number(u.id));
    });

    const unitWorkloads = visibleUnits.map((u) => {
      const uid = Number(u.id);
      const unitMembers = members.filter((m) => m.units.some((mu) => mu.unitId === uid));
      const unitTasks = rawOpenTasks.filter((t) => Number(t.unit_id) === uid);
      const overdueCount = unitTasks.filter(
        (t) => t.due_date && String(t.due_date).slice(0, 10) < todayIso,
      ).length;
      return {
        unitId: uid,
        unitName: u.name,
        slug: u.slug,
        memberCount: unitMembers.length,
        openTaskCount: unitTasks.length,
        overdueTaskCount: overdueCount,
        availableMembers: unitMembers.filter((m) => m.availabilityStatus === 'available').length,
        limitedMembers: unitMembers.filter((m) => m.availabilityStatus === 'limited').length,
        overloadedMembers: unitMembers.filter((m) => m.workloadState === 'overloaded').length,
      };
    });

    return res.json({
      policyNote:
        'Bu ekran gönüllü emeğini korumak ve birim içi iş yükünü adil dağıtmak için tasarlanmıştır; performans puanlaması veya kişi sıralaması yapılmaz.',
      canManageOrientation: canSeeAll,
      unitWorkloads,
      members,
    });
  });

  router.put('/hr/capacity/:userId', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    if (!isExecutive(authz.actor) && !canAccessHrRecords(authz)) {
      return res.status(403).json({
        error: 'Oryantasyon ve gelişim kayıtlarını güncelleme yetkisi İK ve üst yönetime aittir.',
      });
    }
    const targetUserId = Number(req.params.userId);
    const { orientationStatus, trainingRecords, availabilityStatus, weeklyHoursCapacity } = req.body || {};
    const validOrientation =
      orientationStatus &&
      ['not_started', 'in_progress', 'completed'].includes(String(orientationStatus))
        ? String(orientationStatus)
        : null;
    const validAvail =
      availabilityStatus &&
      ['available', 'limited', 'busy', 'on_leave'].includes(String(availabilityStatus))
        ? String(availabilityStatus)
        : null;
    const cleanTrainings = Array.isArray(trainingRecords)
      ? JSON.stringify(
          trainingRecords
            .map((t: any) => ({
              title: String(t?.title || '').trim().slice(0, 120),
              date: String(t?.date || '').trim().slice(0, 20),
              provider: String(t?.provider || '').trim().slice(0, 80),
            }))
            .filter((t) => t.title)
            .slice(0, 25),
        )
      : null;

    const orientationStepsJson = validOrientation
      ? JSON.stringify([
          {
            step: 'Kurumsal Tanıtım & Tüzük',
            done: validOrientation === 'in_progress' || validOrientation === 'completed',
          },
          {
            step: 'Birim Oryantasyonu & Dijital Araçlar',
            done: validOrientation === 'completed',
          },
        ])
      : null;

    const existing = await dbClient.get<{ user_id: number }>(
      'SELECT user_id FROM user_profiles WHERE user_id = ?',
      [targetUserId],
    );
    const nowSql = utcNowSql();

    if (!existing) {
      await dbClient.run(
        `INSERT INTO user_profiles
         (user_id, availability_status, weekly_hours_capacity, orientation_steps_json, training_records_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          targetUserId,
          validAvail || 'available',
          weeklyHoursCapacity !== undefined ? Math.max(0, Math.min(40, Number(weeklyHoursCapacity))) : 6,
          orientationStepsJson || '[]',
          cleanTrainings || '[]',
          nowSql,
        ],
      );
    } else {
      await dbClient.run(
        `UPDATE user_profiles
         SET orientation_steps_json = COALESCE(?, orientation_steps_json),
             availability_status = COALESCE(?, availability_status),
             weekly_hours_capacity = COALESCE(?, weekly_hours_capacity),
             training_records_json = COALESCE(?, training_records_json),
             updated_at = ?
         WHERE user_id = ?`,
        [
          orientationStepsJson,
          validAvail,
          weeklyHoursCapacity !== undefined ? Math.max(0, Math.min(40, Number(weeklyHoursCapacity))) : null,
          cleanTrainings,
          nowSql,
          targetUserId,
        ],
      );
    }
    await writeAuditLogAsync(req.user!, 'hr.capacity.updated', 'user_profile', targetUserId, {
      orientationStatus: validOrientation,
    });
    return res.json({ ok: true });
  });

  // ============================================================================
  // STAGE 10E — EVENT & PROJECT IMPACT REPORTING (No Fabricated Metrics)
  // ============================================================================
  router.get('/impact/reports', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    if (authz.actor.globalRole === 'advisory_board') {
      return res.status(403).json({ error: 'Bağımsız Danışma Kurulu operasyonel etki kayıtlarına erişemez.' });
    }
    const isExec = isExecutive(authz.actor);

    const [rawReports, rawEvents, rawProjects] = await Promise.all([
      dbClient.query<any>(
        `SELECT r.*, u.name AS unit_name, cb.full_name AS author_name
         FROM impact_reports r
         LEFT JOIN units u ON u.id = r.unit_id
         LEFT JOIN users cb ON cb.id = r.recorded_by
         ORDER BY r.updated_at DESC`,
      ),
      dbClient.query<any>('SELECT id, title, event_date, unit_id FROM events ORDER BY event_date DESC LIMIT 50'),
      dbClient.query<any>('SELECT id, code, title, status, unit_id FROM projects ORDER BY id DESC LIMIT 50'),
    ]);

    const eventMap = new Map<number, any>();
    rawEvents.forEach((e: any) => eventMap.set(Number(e.id), e));
    const projectMap = new Map<number, any>();
    rawProjects.forEach((p: any) => projectMap.set(Number(p.id), p));

    const visibleReports = rawReports
      .filter((r: any) => {
        if (isExec) return true;
        if (r.unit_id && canAccessUnitWorkspace(authz, Number(r.unit_id))) return true;
        return Number(r.recorded_by) === authz.actor.id;
      })
      .map((r: any) => {
        const ref =
          r.entity_type === 'event'
            ? eventMap.get(Number(r.entity_id))
            : projectMap.get(Number(r.entity_id));
        const plannedOutputs = safeJsonParse<any>(r.planned_outputs_json, {});
        const actualOutputs = safeJsonParse<any>(r.actual_outputs_json, {});
        const target =
          plannedOutputs?.targetAttendeeCount !== undefined && plannedOutputs?.targetAttendeeCount !== null
            ? Number(plannedOutputs.targetAttendeeCount)
            : null;
        const actual = r.attendee_count !== null ? Number(r.attendee_count) : null;
        const attendanceRealizationPct =
          target !== null && target > 0 && actual !== null ? Math.round((actual / target) * 100) : null;

        return {
          id: Number(r.id),
          entityType: r.entity_type,
          entityId: Number(r.entity_id),
          entityTitle: ref?.title || `${r.entity_type === 'event' ? 'Etkinlik' : 'Proje'} #${r.entity_id}`,
          entityDate: ref?.event_date || null,
          unitId: r.unit_id ? Number(r.unit_id) : null,
          unitName: r.unit_name || 'Kurumsal',
          attendeeCount: actual,
          targetAttendeeCount: target,
          attendanceRealizationPct,
          accessibilityPractices: r.accessibility_notes || '',
          accessibilityList: safeJsonParse<string[]>(r.accessibility_practices_json, []),
          artistFeedbackSummary: r.artist_feedback || '',
          participantFeedbackSummary: r.participant_feedback || '',
          socialReach: r.social_reach !== null ? Number(r.social_reach) : null,
          socialEngagement: r.social_engagement !== null ? Number(r.social_engagement) : null,
          plannedOutputs: plannedOutputs?.summary || '',
          actualOutputs: actualOutputs?.summary || '',
          postEventEvaluation: r.evaluation_summary || '',
          authorName: r.author_name || '',
          updatedAt: r.updated_at,
        };
      });

    // Strict zero-fabrication summary: null when no underlying real measurements exist
    const withAttendees = visibleReports.filter((r) => r.attendeeCount !== null);
    const withReach = visibleReports.filter((r) => r.socialReach !== null);
    const withRealization = visibleReports.filter((r) => r.attendanceRealizationPct !== null);

    return res.json({
      scope: isExec ? 'institution' : 'unit',
      summary: {
        reportCount: visibleReports.length,
        totalRecordedAttendees: withAttendees.length
          ? withAttendees.reduce((s, r) => s + (r.attendeeCount || 0), 0)
          : null,
        totalRecordedReach: withReach.length
          ? withReach.reduce((s, r) => s + (r.socialReach || 0), 0)
          : null,
        avgAttendanceRealizationPct: withRealization.length
          ? Math.round(
              withRealization.reduce((s, r) => s + (r.attendanceRealizationPct || 0), 0) /
                withRealization.length,
            )
          : null,
      },
      reports: visibleReports,
      availableEvents: rawEvents
        .filter((e: any) => isExec || !e.unit_id || canAccessUnitWorkspace(authz, Number(e.unit_id)))
        .map((e: any) => ({ id: Number(e.id), title: e.title, eventDate: e.event_date, unitId: e.unit_id })),
      availableProjects: rawProjects
        .filter((p: any) => isExec || !p.unit_id || canAccessUnitWorkspace(authz, Number(p.unit_id)))
        .map((p: any) => ({ id: Number(p.id), code: p.code, title: p.title, unitId: p.unit_id })),
    });
  });

  router.put(
    '/impact/reports/:entityType/:entityId',
    requireAuth,
    requireInternalUser,
    async (req: AuthedRequest, res) => {
      const entityType = String(req.params.entityType);
      const entityId = Number(req.params.entityId);
      if (!['event', 'project'].includes(entityType) || !Number.isInteger(entityId) || entityId <= 0) {
        return res.status(400).json({ error: 'Geçersiz etki raporu hedefi.' });
      }

      const entity =
        entityType === 'event'
          ? await dbClient.get<{ id: number; unit_id: number | null }>(
              'SELECT id, unit_id FROM events WHERE id = ?',
              [entityId],
            )
          : await dbClient.get<{ id: number; unit_id: number | null }>(
              'SELECT id, unit_id FROM projects WHERE id = ?',
              [entityId],
            );

      if (!entity) {
        return res.status(404).json({ error: 'İlgili etkinlik veya proje bulunamadı.' });
      }

      const unitId = entity.unit_id ? Number(entity.unit_id) : null;
      if (!canManageImpactReport(req.authz!, unitId)) {
        return res.status(403).json({
          error: 'Bu kayıt için etki raporu düzenleme yetkisi ilgili birim sorumlusu, koordinatörü veya üst yönetime aittir.',
        });
      }

      const parseOptInt = (v: unknown): number | null => {
        if (v === null || v === undefined || v === '') return null;
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
      };

      const {
        attendeeCount,
        targetAttendeeCount,
        accessibilityPractices = '',
        accessibilityList = [],
        artistFeedbackSummary = '',
        participantFeedbackSummary = '',
        socialReach,
        socialEngagement,
        plannedOutputs = '',
        actualOutputs = '',
        postEventEvaluation = '',
      } = req.body || {};

      const plannedJson = JSON.stringify({
        summary: String(plannedOutputs || '').trim(),
        targetAttendeeCount: parseOptInt(targetAttendeeCount),
      });
      const actualJson = JSON.stringify({
        summary: String(actualOutputs || '').trim(),
      });
      const practicesListJson = JSON.stringify(
        Array.isArray(accessibilityList)
          ? accessibilityList.map((s) => String(s || '').trim()).filter(Boolean)
          : String(accessibilityPractices || '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
      );

      const existing = await dbClient.get<{ id: number }>(
        'SELECT id FROM impact_reports WHERE entity_type = ? AND entity_id = ?',
        [entityType, entityId],
      );
      const nowSql = utcNowSql();

      if (existing) {
        await dbClient.run(
          `UPDATE impact_reports
           SET unit_id = ?, attendee_count = ?,
               accessibility_practices_json = ?, accessibility_notes = ?,
               artist_feedback = ?, participant_feedback = ?,
               social_reach = ?, social_engagement = ?,
               planned_outputs_json = ?, actual_outputs_json = ?, evaluation_summary = ?,
               updated_at = ?
           WHERE id = ?`,
          [
            unitId,
            parseOptInt(attendeeCount),
            practicesListJson,
            String(accessibilityPractices || '').trim(),
            String(artistFeedbackSummary || '').trim(),
            String(participantFeedbackSummary || '').trim(),
            parseOptInt(socialReach),
            parseOptInt(socialEngagement),
            plannedJson,
            actualJson,
            String(postEventEvaluation || '').trim(),
            nowSql,
            Number(existing.id),
          ],
        );
        await writeAuditLogAsync(req.user!, 'impact.report.updated', 'impact_report', existing.id, {
          entityType,
          entityId,
        });
        return res.json({ id: Number(existing.id), updated: true });
      }

      const r = await dbClient.run(
        `INSERT INTO impact_reports
         (entity_type, entity_id, unit_id, attendee_count,
          accessibility_practices_json, accessibility_notes,
          artist_feedback, participant_feedback,
          social_reach, social_engagement, planned_outputs_json, actual_outputs_json,
          evaluation_summary, recorded_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          entityType,
          entityId,
          unitId,
          parseOptInt(attendeeCount),
          practicesListJson,
          String(accessibilityPractices || '').trim(),
          String(artistFeedbackSummary || '').trim(),
          String(participantFeedbackSummary || '').trim(),
          parseOptInt(socialReach),
          parseOptInt(socialEngagement),
          plannedJson,
          actualJson,
          String(postEventEvaluation || '').trim(),
          req.user!.id,
          nowSql,
        ],
      );
      await writeAuditLogAsync(req.user!, 'impact.report.created', 'impact_report', r.lastInsertRowid, {
        entityType,
        entityId,
      });
      return res.status(201).json({ id: r.lastInsertRowid, created: true });
    },
  );

  // ============================================================================
  // STAGE 10F — UNIFIED ARTISTIC PRODUCTION & PROGRAM CHAIN (Isolation Preserved)
  // ============================================================================
  router.get('/artistic/pipeline', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    if (!canAccessArtisticPipeline(authz)) {
      return res.status(403).json({
        error:
          'Sanatsal üretim ve program akışı yalnızca yetkili Sanat birimi, Topluluk üyeleri, birim koordinatörleri ve üst yönetim erişimine açıktır.',
      });
    }

    const isExec = isExecutive(authz.actor);
    const canManage = canManageArtistPortal(authz);

    // Note: Never expose part-isolated score files or blind applicant identity to unauthorized callers!
    const [
      openCalls,
      submissions,
      repertoire,
      productions,
      ensembleProductions,
      rehearsals,
      events,
      projects,
      tasks,
      impacts,
    ] = await Promise.all([
      dbClient.query<any>('SELECT id, title, category, deadline, status FROM artistic_open_calls ORDER BY id DESC LIMIT 30'),
      dbClient.query<any>(
        `SELECT s.id, s.open_call_id, s.blind_code, s.work_title, s.instrumentation, s.status,
                ${isExec ? 's.applicant_name,' : "'' AS applicant_name,"}
                (SELECT COUNT(*) FROM jury_evaluations j WHERE j.submission_id = s.id) AS eval_count
         FROM open_call_submissions s
         ORDER BY s.id DESC LIMIT 40`,
      ),
      dbClient.query<any>(
        `SELECT id, work_title, composer_name, instrumentation, review_status, notes
         FROM artistic_repertoire ORDER BY id DESC LIMIT 40`,
      ),
      dbClient.query<any>(
        `SELECT l.*, u.name AS unit_name
         FROM production_lifecycle_items l
         LEFT JOIN units u ON u.id = l.lead_unit_id
         ORDER BY l.id DESC LIMIT 40`,
      ),
      dbClient.query<any>(
        `SELECT id, title, concert_date, venue, status FROM ensemble_productions ORDER BY id DESC LIMIT 30`,
      ),
      dbClient.query<any>(
        `SELECT id, production_id, title, scheduled_at, location FROM ensemble_rehearsals ORDER BY scheduled_at ASC LIMIT 50`,
      ),
      dbClient.query<any>('SELECT id, title, event_date, venue, status FROM events ORDER BY event_date DESC LIMIT 40'),
      dbClient.query<any>('SELECT id, code, title, status FROM projects ORDER BY id DESC LIMIT 40'),
      dbClient.query<any>(
        `SELECT id, code, title, status, project_id, due_date FROM tasks WHERE project_id IS NOT NULL ORDER BY id DESC LIMIT 80`,
      ),
      dbClient.query<any>(
        `SELECT entity_type, entity_id, attendee_count, evaluation_summary FROM impact_reports`,
      ),
    ]);

    const openCallMap = new Map<number, any>();
    openCalls.forEach((c: any) => openCallMap.set(Number(c.id), c));
    const repMap = new Map<number, any>();
    repertoire.forEach((r: any) => repMap.set(Number(r.id), r));
    const ensMap = new Map<number, any>();
    ensembleProductions.forEach((ep: any) => ensMap.set(Number(ep.id), ep));
    const evMap = new Map<number, any>();
    events.forEach((e: any) => evMap.set(Number(e.id), e));
    const projMap = new Map<number, any>();
    projects.forEach((p: any) => projMap.set(Number(p.id), p));

    const chains = productions.map((prod: any) => {
      const oc = prod.open_call_id ? openCallMap.get(Number(prod.open_call_id)) : null;
      const rep = prod.repertoire_id ? repMap.get(Number(prod.repertoire_id)) : null;
      const ens = prod.ensemble_production_id
        ? ensMap.get(Number(prod.ensemble_production_id))
        : null;
      const ev = prod.event_id ? evMap.get(Number(prod.event_id)) : null;
      const proj = prod.project_id ? projMap.get(Number(prod.project_id)) : null;
      const linkedRehearsals = ens
        ? rehearsals.filter((r: any) => Number(r.production_id) === Number(ens.id))
        : [];
      const linkedTasks = proj
        ? tasks.filter((t: any) => Number(t.project_id) === Number(proj.id))
        : [];
      const linkedImpact = ev
        ? impacts.find((i: any) => i.entity_type === 'event' && Number(i.entity_id) === Number(ev.id))
        : null;

      return {
        id: Number(prod.id),
        title: prod.title,
        seasonTag: prod.season_tag,
        stageIndex: Number(prod.stage_index || 1),
        stageKey: prod.stage_key,
        targetConcertDate: prod.target_concert_date || '',
        accessibilityVerified: Boolean(prod.accessibility_verified),
        archiveSummary: prod.archive_summary || '',
        openCall: oc ? { id: Number(oc.id), title: oc.title, status: oc.status } : null,
        repertoire: rep
          ? { id: Number(rep.id), workTitle: rep.work_title, composerName: rep.composer_name }
          : null,
        ensembleProduction: ens
          ? {
              id: Number(ens.id),
              title: ens.title,
              concertDate: ens.concert_date,
              rehearsalCount: linkedRehearsals.length,
            }
          : null,
        project: proj
          ? {
              id: Number(proj.id),
              code: proj.code,
              title: proj.title,
              openTasksCount: linkedTasks.filter((t: any) => t.status !== 'completed').length,
              totalTasksCount: linkedTasks.length,
            }
          : null,
        event: ev ? { id: Number(ev.id), title: ev.title, eventDate: ev.event_date, venue: ev.venue } : null,
        hasImpactArchive: Boolean(linkedImpact || prod.archive_summary),
      };
    });

    return res.json({
      canManage,
      isolationNote:
        'Kör jüri kimlik gizliliği, partitür/parti izolasyonu ve harici sanatçı sınırları bu zincir görünümünde de eksiksiz korunur.',
      counts: {
        openCalls: openCalls.length,
        submissions: submissions.length,
        repertoire: repertoire.length,
        productions: productions.length,
        ensembleProductions: ensembleProductions.length,
        rehearsals: rehearsals.length,
      },
      chains,
      catalogs: {
        openCalls,
        repertoire,
        ensembleProductions,
        events,
        projects,
      },
    });
  });

  router.patch(
    '/artistic/pipeline/:id/links',
    requireAuth,
    requireInternalUser,
    async (req: AuthedRequest, res) => {
      if (!canManageArtistPortal(req.authz!)) {
        return res.status(403).json({
          error: 'Sanatsal üretim zinciri bağlantılarını güncelleme yetkiniz bulunmamaktadır.',
        });
      }
      const id = Number(req.params.id);
      const existing = await dbClient.get<{ id: number }>(
        'SELECT id FROM production_lifecycle_items WHERE id = ?',
        [id],
      );
      if (!existing) {
        return res.status(404).json({ error: 'Prodüksiyon kaydı bulunamadı.' });
      }
      const {
        openCallId = null,
        repertoireId = null,
        ensembleProductionId = null,
        projectId = null,
        eventId = null,
        archiveSummary = null,
      } = req.body || {};

      await dbClient.run(
        `UPDATE production_lifecycle_items
         SET open_call_id = ?,
             repertoire_id = ?,
             ensemble_production_id = ?,
             project_id = ?,
             event_id = ?,
             archive_summary = COALESCE(?, archive_summary),
             updated_at = ?
         WHERE id = ?`,
        [
          openCallId ? Number(openCallId) : null,
          repertoireId ? Number(repertoireId) : null,
          ensembleProductionId ? Number(ensembleProductionId) : null,
          projectId ? Number(projectId) : null,
          eventId ? Number(eventId) : null,
          archiveSummary !== null ? String(archiveSummary).trim() : null,
          utcNowSql(),
          id,
        ],
      );
      await writeAuditLogAsync(req.user!, 'artistic.pipeline.linked', 'production_lifecycle_item', id, {
        openCallId,
        repertoireId,
        ensembleProductionId,
        projectId,
        eventId,
      });
      return res.json({ ok: true });
    },
  );

  return router;
}
