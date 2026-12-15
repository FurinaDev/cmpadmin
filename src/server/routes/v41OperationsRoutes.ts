import type { Router } from 'express';
import { GoogleGenAI } from '@google/genai';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import { createDedupedNotificationAsync, dbClient, notifyUnitLeadersAsync, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { requireAuth, requireInternalUser, type AuthedRequest } from '../middleware/auth.ts';
import { safeJsonParse } from '../security.ts';
import {
  canAccessSgDesk,
  canAccessVenture,
  canCreateTaskInUnit,
  canManageVenture,
  canPerformUnitAction,
  isExecutive,
  isUnitCoordinator,
  isUnitResponsible,
  type EntityMembershipLite,
} from '../../domain/authorization.ts';
import { buildTaskCode } from '../../domain/tasks.ts';
import { parseQuickCaptureDeterministic } from '../../domain/quickCapture.ts';
import { UNIT_OPERATIONAL_STATUS_LABELS, type UnitOperationalStatus } from '../../domain/types.ts';

const VALID_OPERATIONAL_STATUSES: UnitOperationalStatus[] = [
  'active_production',
  'planning',
  'awaiting_assignment',
  'needs_support',
  'quiet',
];

async function getUserEntityMemberships(userId: number): Promise<EntityMembershipLite[]> {
  return dbClient.query<{ entitySlug: string; roleKey: string; status: string }>(
    `SELECT e.slug AS entitySlug, em.role_key AS roleKey, em.status
     FROM entity_memberships em
     JOIN entities e ON e.id = em.entity_id
     WHERE em.user_id = ?`,
    [userId],
  );
}

/**
 * Non-blocking background Gemini enrichment for Instant Quick Capture.
 * NEVER blocks the initial save response and NEVER mutates critical records without user confirmation.
 */
function enrichQuickCaptureInBackground(params: {
  recordType: 'directive' | 'task' | 'capture';
  recordId: number;
  rawText: string;
  units: { id: number; slug: string; name: string }[];
  people: { id: number; fullName: string }[];
}): void {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return;

  void (async () => {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const unitList = params.units.map((u) => `${u.id}:${u.name} (${u.slug})`).join(', ');
      const peopleList = params.people.slice(0, 30).map((p) => `${p.id}:${p.fullName}`).join(', ');
      const prompt = [
        'Sen CMP OS kurumsal operasyon asistanısın. Aşağıdaki hızlı kaydı analiz et ve YALNIZCA geçerli JSON döndür.',
        'Asla uydurma kişi veya birim icat etme; sadece verilen listeden seç.',
        `Birimler: ${unitList}`,
        `Kişiler: ${peopleList}`,
        `Metin: """${params.rawText}"""`,
        'JSON şeması: {"suggestedTitle": string, "suggestedUnitId": number|null, "suggestedAssigneeId": number|null, "suggestedDueDate": "YYYY-MM-DD"|"", "suggestedPriority": "low"|"normal"|"high"|"critical", "summaryNote": string, "clarificationQuestion": string|null}',
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
      });

      const rawOutput = (response.text || '').trim();
      const jsonMatch = rawOutput.match(/\{[\s\S]*\}/);
      const parsed = jsonMatch ? safeJsonParse<Record<string, unknown>>(jsonMatch[0], {}) : {};

      const table =
        params.recordType === 'directive'
          ? 'executive_directives'
          : params.recordType === 'capture'
            ? 'quick_capture_items'
            : null;
      if (table) {
        await dbClient.run(
          `UPDATE ${table} SET ai_status = 'ready', ai_suggestions_json = ? WHERE id = ?`,
          [JSON.stringify({ model: 'gemini-4-hydrogen', ...parsed }), params.recordId],
        );
      }
    } catch {
      const table =
        params.recordType === 'directive'
          ? 'executive_directives'
          : params.recordType === 'capture'
            ? 'quick_capture_items'
            : null;
      if (table) {
        await dbClient.run(
          `UPDATE ${table} SET ai_status = 'failed' WHERE id = ?`,
          [params.recordId],
        ).catch(() => {});
      }
    }
  })();
}

export function createV41OperationsRouter(): Router {
  const router = createAsyncRouter();

  // ==========================================================================
  // 1. CMP'DE ŞU AN (Platform-Wide Institutional Pulse — Zero Private Leaks)
  // ==========================================================================
  router.get('/v41/pulse', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const userId = req.user!.id;
    const isAdvisory = req.user!.globalRole === 'advisory_board';

    // 5 Active operational units + manual operational status + real supporting open counts (zero fake %)
    const unitRows = await dbClient.query<any>(
      `SELECT u.id, u.slug, u.name,
              COALESCE(u.operational_status, 'active_production') AS operationalStatus,
              COALESCE(u.operational_status_note, '') AS operationalStatusNote,
              u.operational_status_updated_at AS operationalStatusUpdatedAt,
              (SELECT cu.full_name FROM active_unit_coordinators auc JOIN users cu ON cu.id = auc.user_id WHERE auc.unit_id = u.id LIMIT 1) AS coordinatorName,
              (SELECT COUNT(*) FROM tasks t
               WHERE t.unit_id = u.id
                 AND t.status NOT IN ('completed', 'cancelled')
                 AND COALESCE(t.visibility_scope, 'unit') <> 'private') AS openTaskCount,
              (SELECT COUNT(*) FROM projects p
               WHERE p.unit_id = u.id AND p.status IN ('planning', 'active')) AS activeProjectCount,
              (SELECT COUNT(*) FROM events e
               WHERE e.unit_id = u.id AND e.status IN ('planning', 'published')
                 AND e.event_date >= ?) AS upcomingEventCount
       FROM units u
       WHERE u.is_active = 1
       ORDER BY u.sort_order ASC, u.id ASC`,
      [new Date().toISOString().slice(0, 10)],
    );

    const UNIT_ACCENTS: Record<string, string> = {
      'insan-kaynaklari': '#2563eb',
      'etkinlik-yonetimi': '#d97706',
      'proje-yonetimi': '#059669',
      'kurumsal-iletisim': '#7c3aed',
      'sanat-yonetimi': '#be123c',
    };

    const units = unitRows.map((u) => {
      const uid = Number(u.id);
      const st = (VALID_OPERATIONAL_STATUSES.includes(u.operationalStatus)
        ? u.operationalStatus
        : 'active_production') as UnitOperationalStatus;
      const shortName = String(u.name || '')
        .replace(/\s+Koordinatörlüğü$/i, '')
        .replace(/\s+Birimi$/i, '')
        .trim();
      return {
        id: uid,
        slug: u.slug,
        name: u.name,
        shortName: shortName || u.name,
        accentColor: UNIT_ACCENTS[u.slug] || '#1e3a5f',
        operationalStatus: st,
        operationalStatusLabel: UNIT_OPERATIONAL_STATUS_LABELS[st],
        operationalStatusNote: u.operationalStatusNote || '',
        operationalStatusUpdatedAt: u.operationalStatusUpdatedAt || null,
        coordinatorName: u.coordinatorName || null,
        openTaskCount: isAdvisory ? 0 : Number(u.openTaskCount || 0),
        activeProjectCount: Number(u.activeProjectCount || 0),
        upcomingEventCount: Number(u.upcomingEventCount || 0),
        canEditStatus: isExecutive(req.user!) || isUnitCoordinator(userId, uid, authz.snapshot),
      };
    });

    // Non-sensitive active projects
    const activeProjects = await dbClient.query<any>(
      `SELECT p.id, p.code, p.title, p.status, p.unit_id AS unitId, u.name AS unitName,
              p.start_date AS startDate, p.end_date AS endDate
       FROM projects p
       LEFT JOIN units u ON u.id = p.unit_id
       WHERE p.status IN ('planning', 'active')
       ORDER BY p.id DESC
       LIMIT 8`,
    );

    // Upcoming institutional events
    const todayIso = new Date().toISOString().slice(0, 10);
    const upcomingEvents = await dbClient.query<any>(
      `SELECT e.id, e.title, e.event_type AS eventType, e.status, e.event_date AS eventDate,
              e.venue, u.name AS unitName
       FROM events e
       LEFT JOIN units u ON u.id = e.unit_id
       WHERE e.status IN ('planning', 'published') AND e.event_date >= ?
       ORDER BY e.event_date ASC
       LIMIT 8`,
      [todayIso],
    );

    // Organization-wide public announcements only (never private/board/restricted)
    const recentAnnouncements = await dbClient.query<any>(
      `SELECT a.id, a.title, a.body, a.is_pinned AS isPinned, a.created_at AS createdAt,
              u.full_name AS authorName
       FROM announcements a
       LEFT JOIN users u ON u.id = a.author_id
       WHERE a.audience_type = 'organization'
       ORDER BY a.is_pinned DESC, a.created_at DESC
       LIMIT 5`,
    );

    // Active open calls (safe institutional public calls)
    let openCalls: any[] = [];
    try {
      openCalls = await dbClient.query<any>(
        `SELECT id, title, call_type AS callType, status, deadline_date AS deadlineDate
         FROM artistic_open_calls
         WHERE status = 'open'
         ORDER BY deadline_date ASC, id DESC
         LIMIT 5`,
      );
    } catch {
      openCalls = [];
    }

    // Recent public completions (excluding private tasks and advisory-restricted operational detail)
    const recentCompletions = isAdvisory
      ? []
      : await dbClient.query<any>(
          `SELECT t.id, t.code, t.title, u.name AS unitName, t.completed_at AS completedAt
           FROM tasks t
           LEFT JOIN units u ON u.id = t.unit_id
           WHERE t.status = 'completed'
             AND COALESCE(t.visibility_scope, 'unit') <> 'private'
           ORDER BY t.completed_at DESC, t.updated_at DESC
           LIMIT 6`,
        );

    // Open support opportunities & user's own interest status
    const rawOpps = isAdvisory
      ? []
      : await dbClient.query<any>(
          `SELECT o.id, o.unit_id AS unitId, u.name AS unitName, o.title, o.description,
                  o.slots_needed AS slotsNeeded, o.status,
                  o.created_by AS createdBy, cu.full_name AS createdByName, o.created_at AS createdAt,
                  (SELECT COUNT(*) FROM opportunity_interests oi WHERE oi.opportunity_id = o.id AND oi.status = 'pending') AS pendingInterestCount,
                  (SELECT oi.status FROM opportunity_interests oi WHERE oi.opportunity_id = o.id AND oi.user_id = ? LIMIT 1) AS myInterestStatus
           FROM unit_opportunities o
           JOIN units u ON u.id = o.unit_id
           LEFT JOIN users cu ON cu.id = o.created_by
           WHERE o.status = 'open'
           ORDER BY o.id DESC
           LIMIT 12`,
          [userId],
        );

    const opportunities = rawOpps.map((o) => ({
      ...o,
      id: Number(o.id),
      unitId: Number(o.unitId),
      slotsNeeded: Number(o.slotsNeeded || 1),
      pendingInterestCount: Number(o.pendingInterestCount || 0),
      myInterestStatus: o.myInterestStatus || null,
    }));

    // Pending interest requests visible ONLY to relevant unit Coordinators/Responsibles & Executives
    let pendingInterests: any[] = [];
    if (!isAdvisory) {
      const allPending = await dbClient.query<any>(
        `SELECT oi.id, oi.opportunity_id AS opportunityId, o.title AS opportunityTitle,
                o.unit_id AS unitId, u.name AS unitName,
                oi.user_id AS userId, usr.full_name AS userName, oi.note, oi.status,
                oi.created_at AS createdAt
         FROM opportunity_interests oi
         JOIN unit_opportunities o ON o.id = oi.opportunity_id
         JOIN units u ON u.id = o.unit_id
         JOIN users usr ON usr.id = oi.user_id
         WHERE oi.status = 'pending'
         ORDER BY oi.created_at DESC
         LIMIT 20`,
      );
      pendingInterests = allPending
        .filter(
          (item) =>
            isExecutive(req.user!) ||
            isUnitCoordinator(userId, Number(item.unitId), authz.snapshot) ||
            isUnitResponsible(userId, Number(item.unitId), authz.snapshot),
        )
        .map((item) => ({
          ...item,
          id: Number(item.id),
          opportunityId: Number(item.opportunityId),
          unitId: Number(item.unitId),
          userId: Number(item.userId),
        }));
    }

    res.json({
      units,
      activeProjects: activeProjects.map((p) => ({ ...p, id: Number(p.id) })),
      upcomingEvents: upcomingEvents.map((e) => ({ ...e, id: Number(e.id) })),
      recentAnnouncements: recentAnnouncements.map((a) => ({
        ...a,
        id: Number(a.id),
        isPinned: Boolean(a.isPinned),
      })),
      openCalls: openCalls.map((c) => ({ ...c, id: Number(c.id) })),
      recentCompletions: recentCompletions.map((t) => ({ ...t, id: Number(t.id) })),
      opportunities,
      pendingInterests,
    });
  });

  // ==========================================================================
  // 2. UNIT MANUAL OPERATIONAL STATUS UPDATE (Coordinator / SG / Founder ONLY)
  // ==========================================================================
  router.patch('/v41/units/:id/status', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const unitId = Number(req.params.id);
    if (!Number.isFinite(unitId)) return res.status(400).json({ error: 'Geçersiz birim kimliği.' });
    const unit = await dbClient.get<{ id: number; name: string }>('SELECT id, name FROM units WHERE id = ?', [unitId]);
    if (!unit) return res.status(404).json({ error: 'Birim bulunamadı.' });

    const allowed = isExecutive(req.user!) || isUnitCoordinator(req.user!.id, unitId, req.authz!.snapshot);
    if (!allowed) {
      return res.status(403).json({
        error: 'Birim operasyonel durumunu yalnızca ilgili birim koordinatörü veya yönetim güncelleyebilir.',
      });
    }

    const status = String(req.body?.operationalStatus || '').trim() as UnitOperationalStatus;
    const note = String(req.body?.operationalStatusNote || '').trim().slice(0, 240);
    if (!VALID_OPERATIONAL_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Geçersiz birim operasyonel durumu.' });
    }

    const nowSql = utcNowSql();
    await dbClient.run(
      `UPDATE units
       SET operational_status = ?, operational_status_note = ?, operational_status_updated_at = ?
       WHERE id = ?`,
      [status, note, nowSql, unitId],
    );
    await writeAuditLogAsync(req.user!, 'unit_operational_status_updated', 'unit', unitId, {
      unitName: unit.name,
      status,
      note,
    });
    res.json({
      ok: true,
      unitId,
      operationalStatus: status,
      operationalStatusLabel: UNIT_OPERATIONAL_STATUS_LABELS[status],
      operationalStatusNote: note,
      operationalStatusUpdatedAt: nowSql,
    });
  });

  // ==========================================================================
  // 3. UNIT OPPORTUNITIES & CONTROLLED "GÖREV ALMAK İSTİYORUM" WORKFLOW
  // ==========================================================================
  router.get('/v41/opportunities', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    if (req.user!.globalRole === 'advisory_board') {
      return res.status(403).json({ error: 'Bağımsız Danışma Kurulu üyeleri iç görev fırsatlarına erişemez.' });
    }
    const rows = await dbClient.query<any>(
      `SELECT o.id, o.unit_id AS unitId, u.name AS unitName, o.title, o.description,
              o.slots_needed AS slotsNeeded, o.status,
              o.created_by AS createdBy, cu.full_name AS createdByName, o.created_at AS createdAt,
              (SELECT oi.status FROM opportunity_interests oi WHERE oi.opportunity_id = o.id AND oi.user_id = ? LIMIT 1) AS myInterestStatus
       FROM unit_opportunities o
       JOIN units u ON u.id = o.unit_id
       LEFT JOIN users cu ON cu.id = o.created_by
       ORDER BY CASE o.status WHEN 'open' THEN 1 ELSE 2 END, o.id DESC`,
      [req.user!.id],
    );
    res.json({
      opportunities: rows.map((o) => ({ ...o, id: Number(o.id), unitId: Number(o.unitId), slotsNeeded: Number(o.slotsNeeded || 1) })),
    });
  });

  router.post('/v41/opportunities', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const { unitId, title, description, slotsNeeded, entitySlug } = req.body ?? {};
    const uid = Number(unitId);
    if (!Number.isFinite(uid) || !String(title || '').trim()) {
      return res.status(400).json({ error: 'Birim ve destek ihtiyacı başlığı zorunludur.' });
    }
    const check = canPerformUnitAction(req.authz!, uid, 'create');
    if (!check.allowed) {
      return res.status(403).json({ error: check.reason });
    }
    const slots = Math.max(1, Math.min(20, Number(slotsNeeded) || 1));
    const ins = await dbClient.run(
      `INSERT INTO unit_opportunities (unit_id, entity_slug, title, description, slots_needed, status, created_by)
       VALUES (?, ?, ?, ?, ?, 'open', ?)`,
      [uid, String(entitySlug || 'cmp').trim(), String(title).trim(), String(description || '').trim(), slots, req.user!.id],
    );
    const id = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'unit_opportunity_created', 'unit_opportunity', id, { unitId: uid, title });
    res.status(201).json({ id });
  });

  router.post('/v41/opportunities/:id/interest', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    if (req.user!.globalRole === 'advisory_board') {
      return res.status(403).json({ error: 'Bağımsız Danışma Kurulu üyeleri operasyonel görev talebinde bulunamaz.' });
    }
    const oppId = Number(req.params.id);
    const opp = await dbClient.get<{ id: number; unitId: number; title: string; status: string }>(
      'SELECT id, unit_id AS unitId, title, status FROM unit_opportunities WHERE id = ?',
      [oppId],
    );
    if (!opp) return res.status(404).json({ error: 'Destek ihtiyacı bulunamadı.' });
    if (opp.status !== 'open') {
      return res.status(409).json({ error: 'Bu görev fırsatı artık açık değildir.' });
    }

    const note = String(req.body?.note || '').trim().slice(0, 300);
    const existing = await dbClient.get<{ id: number; status: string }>(
      'SELECT id, status FROM opportunity_interests WHERE opportunity_id = ? AND user_id = ?',
      [oppId, req.user!.id],
    );
    let interestId: number;
    if (existing) {
      await dbClient.run(
        "UPDATE opportunity_interests SET note = ?, status = 'pending' WHERE id = ?",
        [note, existing.id],
      );
      interestId = Number(existing.id);
    } else {
      const ins = await dbClient.run(
        `INSERT INTO opportunity_interests (opportunity_id, user_id, note, status)
         VALUES (?, ?, ?, 'pending')`,
        [oppId, req.user!.id, note],
      );
      interestId = Number(ins.lastInsertRowid);
    }

    await notifyUnitLeadersAsync({
      unitId: Number(opp.unitId),
      excludeUserId: req.user!.id,
      category: 'task',
      title: `Yeni görev alma talebi: ${opp.title}`,
      message: `${req.user!.fullName} bu destek ihtiyacı için görev almak istediğini bildirdi.${note ? ` Not: ${note}` : ''}`,
      linkPath: '/dashboard',
      dedupePrefix: `opp:interest:${oppId}:u${req.user!.id}`,
    });

    await writeAuditLogAsync(req.user!, 'opportunity_interest_submitted', 'opportunity_interest', interestId, {
      opportunityId: oppId,
      unitId: Number(opp.unitId),
    });
    res.status(201).json({ id: interestId, status: 'pending' });
  });

  router.patch(
    '/v41/opportunities/interests/:interestId',
    requireAuth,
    requireInternalUser,
    async (req: AuthedRequest, res) => {
      const interestId = Number(req.params.interestId);
      const interest = await dbClient.get<any>(
        `SELECT oi.id, oi.opportunity_id AS opportunityId, oi.user_id AS userId, oi.status,
                o.unit_id AS unitId, o.title AS opportunityTitle, o.description AS opportunityDescription,
                u.full_name AS userName
         FROM opportunity_interests oi
         JOIN unit_opportunities o ON o.id = oi.opportunity_id
         JOIN users u ON u.id = oi.user_id
         WHERE oi.id = ?`,
        [interestId],
      );
      if (!interest) return res.status(404).json({ error: 'Görev alma talebi bulunamadı.' });

      const uid = Number(interest.unitId);
      const canReview =
        isExecutive(req.user!) ||
        isUnitCoordinator(req.user!.id, uid, req.authz!.snapshot) ||
        isUnitResponsible(req.user!.id, uid, req.authz!.snapshot);
      if (!canReview) {
        return res.status(403).json({
          error: 'Görev alma taleplerini yalnızca ilgili birim koordinatörü, sorumlu veya yönetim onaylayabilir.',
        });
      }

      const decision = String(req.body?.status || '').trim();
      if (decision !== 'accepted' && decision !== 'declined') {
        return res.status(400).json({ error: 'Geçerli karar değeri (accepted veya declined) gönderilmelidir.' });
      }
      const createTask = req.body?.createTask !== false;
      const nowSql = utcNowSql();

      let createdTaskId: number | null = null;
      let createdTaskCode: string | null = null;

      if (decision === 'accepted' && createTask) {
        const result = await dbClient.transaction(async (tx) => {
          const maxRow = await tx.get<{ m: number }>('SELECT COALESCE(MAX(id), 0) AS m FROM tasks');
          const code = buildTaskCode(Number(maxRow?.m || 0) + 1);
          const ins = await tx.run(
            `INSERT INTO tasks (code, title, description, status, workflow_stage, source_role, delegated_by, priority, unit_id, creator_id, assignee_id, due_date, labels_json, is_cross_unit, visibility_scope)
             VALUES (?, ?, ?, 'planned', 'assigned', ?, ?, 'normal', ?, ?, ?, ?, ?, 0, 'unit')`,
            [
              code,
              interest.opportunityTitle,
              interest.opportunityDescription || 'Görev alma talebi onaylanarak oluşturuldu.',
              req.user!.globalRole,
              req.user!.id,
              uid,
              req.user!.id,
              Number(interest.userId),
              null,
              JSON.stringify(['destek-talebi']),
            ],
          );
          return { id: Number(ins.lastInsertRowid), code };
        });
        createdTaskId = result.id;
        createdTaskCode = result.code;

        await dbClient.run("UPDATE unit_opportunities SET status = 'filled' WHERE id = ?", [
          Number(interest.opportunityId),
        ]);
      }

      await dbClient.run(
        `UPDATE opportunity_interests
         SET status = ?, reviewed_by = ?, reviewed_at = ?, linked_task_id = COALESCE(?, linked_task_id)
         WHERE id = ?`,
        [decision, req.user!.id, nowSql, createdTaskId, interestId],
      );

      await createDedupedNotificationAsync({
        userId: Number(interest.userId),
        category: 'task',
        title:
          decision === 'accepted'
            ? `Görev alma talebiniz onaylandı${createdTaskCode ? ` (${createdTaskCode})` : ''}`
            : `Görev alma talebiniz hakkında bilgilendirme`,
        message:
          decision === 'accepted'
            ? `"${interest.opportunityTitle}" görevi size atandı.`
            : `"${interest.opportunityTitle}" için talebiniz bu aşamada değerlendirmeye alınamadı.`,
        linkPath: decision === 'accepted' ? '/tasks' : '/dashboard',
        dedupeKey: `opp:decision:${interestId}:${decision}`,
      });

      await writeAuditLogAsync(req.user!, 'opportunity_interest_decided', 'opportunity_interest', interestId, {
        decision,
        createdTaskId,
      });

      res.json({
        ok: true,
        status: decision,
        createdTaskId,
        createdTaskCode,
      });
    },
  );

  // ==========================================================================
  // 4. INSTANT NON-BLOCKING QUICK CAPTURE (<50ms DB Save + Background Gemini)
  // ==========================================================================
  router.post('/v41/quick-capture/instant', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const {
      rawText,
      actionMode,
      unitId,
      assigneeId,
      dueDate,
      priority,
      entitySlug,
      attachmentUrl,
      idempotencyKey,
    } = req.body ?? {};

    const cleanText = String(rawText || '').trim();
    if (cleanText.length < 3) {
      return res.status(400).json({ error: 'Lütfen en az 3 karakterlik bir talimat, görev veya not yazın.' });
    }

    const cleanIdemKey = String(idempotencyKey || '').trim().slice(0, 80) || null;
    if (cleanIdemKey) {
      const [dupDirective, dupCapture] = await Promise.all([
        dbClient.get<{ id: number; title: string }>(
          'SELECT id, title FROM executive_directives WHERE idempotency_key = ?',
          [cleanIdemKey],
        ),
        dbClient.get<{ id: number; title: string; itemKind: string }>(
          'SELECT id, title, item_kind AS itemKind FROM quick_capture_items WHERE idempotency_key = ?',
          [cleanIdemKey],
        ),
      ]);
      if (dupDirective) {
        return res.status(200).json({
          duplicate: true,
          recordType: 'directive',
          id: Number(dupDirective.id),
          title: dupDirective.title,
          message: 'Bu kayıt zaten kaydedildi.',
        });
      }
      if (dupCapture) {
        return res.status(200).json({
          duplicate: true,
          recordType: 'capture',
          id: Number(dupCapture.id),
          title: dupCapture.title,
          detectedKind: dupCapture.itemKind,
          message: 'Bu kayıt zaten kaydedildi.',
        });
      }
    }

    const [units, people] = await Promise.all([
      dbClient.query<{ id: number; slug: string; name: string }>(
        'SELECT id, slug, name FROM units WHERE is_active = 1 ORDER BY sort_order ASC',
      ),
      dbClient.query<{ id: number; fullName: string }>(
        "SELECT id, full_name AS fullName FROM users WHERE is_active = 1 AND global_role <> 'external_collaborator'",
      ),
    ]);

    const analysis = parseQuickCaptureDeterministic({
      rawText: cleanText,
      actorRole: req.user!.globalRole,
      units: units.map((u) => ({ id: Number(u.id), slug: u.slug, name: u.name })),
      people: people.map((p) => ({ id: Number(p.id), fullName: p.fullName })),
    });

    const resolvedUnitId = unitId ? Number(unitId) : analysis.suggestedUnitId;
    const resolvedAssigneeId = assigneeId ? Number(assigneeId) : analysis.suggestedAssigneeId;
    const resolvedDueDate = String(dueDate || analysis.dueDate || '').trim();
    const resolvedPriority = ['low', 'normal', 'high', 'critical'].includes(String(priority))
      ? String(priority)
      : analysis.priority;
    const resolvedEntitySlug = String(entitySlug || analysis.entitySlug || 'cmp').trim();
    const resolvedAttachment = String(attachmentUrl || '').trim().slice(0, 500);
    const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
    const initialAiStatus = hasGemini ? 'pending' : 'skipped';

    const mode = String(actionMode || '').trim();
    const shouldCreateDirective =
      mode === 'sg' ||
      (mode === '' && req.user!.globalRole === 'general_artistic_director' && analysis.routeToSgDesk);
    const shouldCreateTask = mode === 'task';

    // Route A: Executive Directive -> SG Command Desk
    if (shouldCreateDirective) {
      if (req.user!.globalRole !== 'general_artistic_director' && req.user!.globalRole !== 'secretary_general') {
        return res.status(403).json({ error: 'Genel Sekreterlik masasına direktif gönderme yetkisi Kurucuya aittir.' });
      }
      const sgUser = await dbClient.get<{ id: number }>(
        "SELECT id FROM users WHERE global_role = 'secretary_general' AND is_active = 1 ORDER BY id ASC LIMIT 1",
      );
      const ins = await dbClient.run(
        `INSERT INTO executive_directives
         (raw_text, detected_kind, title, entity_slug, unit_id, target_user_id, related_person_name,
          expected_output, priority, status, follow_up_date, ai_source, ai_confidence,
          idempotency_key, ai_status, attachment_url, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, 'deterministic', ?, ?, ?, ?, ?, ?)`,
        [
          cleanText,
          analysis.detectedKind === 'decision_proposal' ? 'decision_proposal' : 'directive',
          analysis.title,
          resolvedEntitySlug,
          resolvedUnitId,
          resolvedAssigneeId || (sgUser ? Number(sgUser.id) : null),
          analysis.relatedPersonName || '',
          analysis.expectedOutput || '',
          resolvedPriority,
          resolvedDueDate,
          analysis.confidence || 0.75,
          cleanIdemKey,
          initialAiStatus,
          resolvedAttachment,
          req.user!.id,
          req.user!.id,
        ],
      );
      const id = Number(ins.lastInsertRowid);
      if (sgUser && Number(sgUser.id) !== req.user!.id) {
        await createDedupedNotificationAsync({
          userId: Number(sgUser.id),
          category: 'directive',
          title: 'Yeni Kurucu Direktifi',
          message: analysis.title,
          linkPath: '/sg-desk',
          dedupeKey: `v41:directive:${id}`,
        });
      }
      await writeAuditLogAsync(req.user!, 'instant_directive_created', 'executive_directive', id, {
        title: analysis.title,
        priority: resolvedPriority,
      });

      if (hasGemini) {
        enrichQuickCaptureInBackground({
          recordType: 'directive',
          recordId: id,
          rawText: cleanText,
          units: units.map((u) => ({ id: Number(u.id), slug: u.slug, name: u.name })),
          people: people.map((p) => ({ id: Number(p.id), fullName: p.fullName })),
        });
      }

      return res.status(201).json({
        recordType: 'directive',
        id,
        title: analysis.title,
        priority: resolvedPriority,
        dueDate: resolvedDueDate,
        suggestedUnitId: resolvedUnitId,
        suggestedUnitName: analysis.suggestedUnitName,
        aiStatus: initialAiStatus,
        message: 'Pınar Hanım (Genel Sekreterlik Masası) için anında kaydedildi.',
      });
    }

    // Route B: Direct Task Creation
    if (shouldCreateTask) {
      const targetUnitId = resolvedUnitId || (units[0] ? Number(units[0].id) : null);
      const createCheck = canCreateTaskInUnit(req.authz!, targetUnitId);
      if (!createCheck.allowed) {
        return res.status(403).json({ error: createCheck.reason });
      }
      const { taskId, code } = await dbClient.transaction(async (tx) => {
        const maxRow = await tx.get<{ m: number }>('SELECT COALESCE(MAX(id), 0) AS m FROM tasks');
        const generatedCode = buildTaskCode(Number(maxRow?.m || 0) + 1);
        const stage = resolvedAssigneeId ? 'assigned' : 'new';
        const ins = await tx.run(
          `INSERT INTO tasks (code, title, description, status, workflow_stage, source_role, delegated_by, priority, unit_id, creator_id, assignee_id, due_date, labels_json, is_cross_unit, entity_slug, visibility_scope)
           VALUES (?, ?, ?, 'planned', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'unit')`,
          [
            generatedCode,
            analysis.title,
            resolvedAttachment ? `${cleanText}\nEk: ${resolvedAttachment}` : cleanText,
            stage,
            req.user!.globalRole,
            req.user!.id,
            resolvedPriority,
            targetUnitId,
            req.user!.id,
            resolvedAssigneeId,
            resolvedDueDate || null,
            JSON.stringify(['hizli-gorev']),
            resolvedEntitySlug,
          ],
        );
        return { taskId: Number(ins.lastInsertRowid), code: generatedCode };
      });

      if (resolvedAssigneeId && resolvedAssigneeId !== req.user!.id) {
        await createDedupedNotificationAsync({
          userId: resolvedAssigneeId,
          category: 'task',
          title: `Yeni görev atandı: ${code}`,
          message: analysis.title,
          linkPath: '/tasks',
          dedupeKey: `v41:task:${taskId}`,
        });
      }
      await writeAuditLogAsync(req.user!, 'instant_task_created', 'task', taskId, { code, title: analysis.title });
      return res.status(201).json({
        recordType: 'task',
        id: taskId,
        code,
        title: analysis.title,
        priority: resolvedPriority,
        dueDate: resolvedDueDate,
        suggestedUnitId: targetUnitId,
        aiStatus: 'skipped',
        message: `Görev anında oluşturuldu (${code}).`,
      });
    }

    // Route C: Fast Capture Item (note / idea / reminder / decision_proposal)
    const allowedKinds = ['note', 'idea', 'reminder', 'decision_proposal'];
    const detectedKind = allowedKinds.includes(mode)
      ? mode
      : allowedKinds.includes(analysis.detectedKind)
        ? analysis.detectedKind
        : 'note';

    const ins = await dbClient.run(
      `INSERT INTO quick_capture_items
       (item_kind, title, body_text, entity_slug, unit_id, due_date, status,
        created_by, idempotency_key, ai_status, attachment_url)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`,
      [
        detectedKind,
        analysis.title,
        cleanText,
        resolvedEntitySlug,
        resolvedUnitId,
        resolvedDueDate,
        req.user!.id,
        cleanIdemKey,
        initialAiStatus,
        resolvedAttachment,
      ],
    );
    const id = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'instant_quick_capture', 'quick_capture', id, {
      detectedKind,
      title: analysis.title,
    });

    if (hasGemini) {
      enrichQuickCaptureInBackground({
        recordType: 'capture',
        recordId: id,
        rawText: cleanText,
        units: units.map((u) => ({ id: Number(u.id), slug: u.slug, name: u.name })),
        people: people.map((p) => ({ id: Number(p.id), fullName: p.fullName })),
      });
    }

    res.status(201).json({
      recordType: 'capture',
      id,
      detectedKind,
      title: analysis.title,
      priority: resolvedPriority,
      dueDate: resolvedDueDate,
      suggestedUnitId: resolvedUnitId,
      suggestedUnitName: analysis.suggestedUnitName,
      aiStatus: initialAiStatus,
      message: 'Kayıt anında oluşturuldu.',
    });
  });

  router.get(
    '/v41/quick-capture/:recordType/:id',
    requireAuth,
    requireInternalUser,
    async (req: AuthedRequest, res) => {
      const recordType = String(req.params.recordType || '');
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'Geçersiz kayıt kimliği.' });

      if (recordType === 'directive') {
        const row = await dbClient.get<any>(
          `SELECT id, title, ai_status AS aiStatus, ai_suggestions_json AS aiSuggestionsJson,
                  created_by AS createdBy
           FROM executive_directives WHERE id = ?`,
          [id],
        );
        if (!row) return res.status(404).json({ error: 'Direktif bulunamadı.' });
        if (!canAccessSgDesk(req.user!) && Number(row.createdBy) !== req.user!.id) {
          return res.status(403).json({ error: 'Erişim yetkiniz yok.' });
        }
        return res.json({
          id: Number(row.id),
          recordType: 'directive',
          title: row.title,
          aiStatus: row.aiStatus || 'skipped',
          suggestions: safeJsonParse(row.aiSuggestionsJson, null),
        });
      }

      if (recordType === 'capture') {
        const row = await dbClient.get<any>(
          `SELECT id, title, created_by AS userId, ai_status AS aiStatus, ai_suggestions_json AS aiSuggestionsJson
           FROM quick_capture_items WHERE id = ?`,
          [id],
        );
        if (!row) return res.status(404).json({ error: 'Kayıt bulunamadı.' });
        if (Number(row.userId) !== req.user!.id && !isExecutive(req.user!)) {
          return res.status(403).json({ error: 'Erişim yetkiniz yok.' });
        }
        return res.json({
          id: Number(row.id),
          recordType: 'capture',
          title: row.title,
          aiStatus: row.aiStatus || 'skipped',
          suggestions: safeJsonParse(row.aiSuggestionsJson, null),
        });
      }

      return res.status(400).json({ error: 'Desteklenmeyen kayıt türü.' });
    },
  );

  router.post(
    '/v41/quick-capture/:recordType/:id/apply-suggestion',
    requireAuth,
    requireInternalUser,
    async (req: AuthedRequest, res) => {
      const recordType = String(req.params.recordType || '');
      const id = Number(req.params.id);
      const { suggestedTitle, suggestedUnitId, suggestedDueDate, suggestedPriority } = req.body ?? {};

      if (recordType === 'directive') {
        if (!canAccessSgDesk(req.user!)) return res.status(403).json({ error: 'Yetkiniz bulunmamaktadır.' });
        await dbClient.run(
          `UPDATE executive_directives
           SET title = COALESCE(?, title),
               unit_id = COALESCE(?, unit_id),
               follow_up_date = COALESCE(?, follow_up_date),
               priority = COALESCE(?, priority)
           WHERE id = ?`,
          [
            suggestedTitle ? String(suggestedTitle).trim() : null,
            suggestedUnitId ? Number(suggestedUnitId) : null,
            suggestedDueDate ? String(suggestedDueDate).trim() : null,
            suggestedPriority ? String(suggestedPriority).trim() : null,
            id,
          ],
        );
        return res.json({ ok: true });
      }

      if (recordType === 'capture') {
        const existing = await dbClient.get<{ userId: number }>(
          'SELECT created_by AS userId FROM quick_capture_items WHERE id = ?',
          [id],
        );
        if (!existing) return res.status(404).json({ error: 'Kayıt bulunamadı.' });
        if (Number(existing.userId) !== req.user!.id && !isExecutive(req.user!)) {
          return res.status(403).json({ error: 'Yetkiniz bulunmamaktadır.' });
        }
        await dbClient.run(
          `UPDATE quick_capture_items
           SET title = COALESCE(?, title),
               unit_id = COALESCE(?, unit_id),
               due_date = COALESCE(?, due_date)
           WHERE id = ?`,
          [
            suggestedTitle ? String(suggestedTitle).trim() : null,
            suggestedUnitId ? Number(suggestedUnitId) : null,
            suggestedDueDate ? String(suggestedDueDate).trim() : null,
            id,
          ],
        );
        return res.json({ ok: true });
      }

      return res.status(400).json({ error: 'Geçersiz kayıt türü.' });
    },
  );

  // ==========================================================================
  // 5. SG OPERATIONAL REPORTS (Daily / Weekly / Monthly + Send to Founder)
  // ==========================================================================
  router.get('/v41/sg/reports', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    if (!canAccessSgDesk(req.user!)) {
      return res.status(403).json({ error: 'Operasyon raporları yalnızca Kurucu ve Genel Sekreterliğe açıktır.' });
    }
    const rows = await dbClient.query<any>(
      `SELECT r.id, r.period_type AS periodType, r.title,
              r.summary_text AS summaryText, r.metrics_json AS metricsJson, r.ai_summary AS aiSummary,
              r.sent_to_founder AS sentToFounder, r.sent_at AS sentToFounderAt, r.created_by AS createdBy,
              u.full_name AS createdByName, r.created_at AS createdAt
       FROM operational_reports r
       LEFT JOIN users u ON u.id = r.created_by
       ORDER BY r.id DESC
       LIMIT 20`,
    );
    res.json({
      reports: rows.map((r) => ({
        ...r,
        id: Number(r.id),
        source: r.aiSummary ? 'gemini' : 'deterministic',
        sentToFounderAt: r.sentToFounder ? r.sentToFounderAt || r.createdAt : null,
        metrics: safeJsonParse(r.metricsJson, {}),
      })),
    });
  });

  router.post('/v41/sg/reports/generate', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    if (!canAccessSgDesk(req.user!)) {
      return res.status(403).json({ error: 'Operasyon raporu üretme yetkisi yalnızca Kurucu ve Genel Sekreterliğe aittir.' });
    }
    const periodType = ['daily', 'weekly', 'monthly'].includes(String(req.body?.periodType))
      ? String(req.body.periodType)
      : 'weekly';
    const sendToFounder = Boolean(req.body?.sendToFounder);

    const today = new Date();
    const todayIso = today.toISOString().slice(0, 10);
    const daysBack = periodType === 'daily' ? 1 : periodType === 'weekly' ? 7 : 30;
    const sinceDate = new Date(today.getTime() - daysBack * 86400_000).toISOString().slice(0, 10);
    const periodLabels: Record<string, string> = {
      daily: `Günlük Operasyon Özeti (${todayIso})`,
      weekly: `Haftalık Operasyon Özeti (${sinceDate} – ${todayIso})`,
      monthly: `Aylık Operasyon Özeti (${sinceDate} – ${todayIso})`,
    };

    const [
      openTaskRow,
      overdueRow,
      unassignedRow,
      feedbackPendingRow,
      blockedRow,
      completedInPeriodRow,
      newDirectivesRow,
      pendingApprovalsRow,
      unitStats,
    ] = await Promise.all([
      dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM tasks WHERE status NOT IN ('completed','cancelled')"),
      dbClient.get<{ c: number }>(
        "SELECT COUNT(*) AS c FROM tasks WHERE status NOT IN ('completed','cancelled') AND due_date IS NOT NULL AND due_date <> '' AND due_date < ?",
        [todayIso],
      ),
      dbClient.get<{ c: number }>(
        "SELECT COUNT(*) AS c FROM tasks WHERE status NOT IN ('completed','cancelled') AND assignee_id IS NULL",
      ),
      dbClient.get<{ c: number }>(
        "SELECT COUNT(*) AS c FROM tasks WHERE workflow_stage = 'feedback_requested' AND status NOT IN ('completed','cancelled')",
      ),
      dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM tasks WHERE status = 'blocked'"),
      dbClient.get<{ c: number }>(
        "SELECT COUNT(*) AS c FROM tasks WHERE status = 'completed' AND completed_at >= ?",
        [sinceDate],
      ),
      dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM executive_directives WHERE status IN ('new','in_review')"),
      dbClient.get<{ c: number }>(
        "SELECT COUNT(*) AS c FROM approvals WHERE status IN ('submitted','under_review','revision_requested')",
      ),
      dbClient.query<any>(
        `SELECT u.id, u.name, COALESCE(u.operational_status, 'active_production') AS operationalStatus,
                (SELECT COUNT(*) FROM tasks t WHERE t.unit_id = u.id AND t.status NOT IN ('completed','cancelled')) AS openCount,
                (SELECT COUNT(*) FROM tasks t WHERE t.unit_id = u.id AND t.status NOT IN ('completed','cancelled') AND t.due_date IS NOT NULL AND t.due_date <> '' AND t.due_date < ?) AS overdueCount
         FROM units u
         WHERE u.is_active = 1
         ORDER BY u.sort_order ASC`,
        [todayIso],
      ),
    ]);

    const metrics = {
      periodType,
      sinceDate,
      todayIso,
      openTasks: Number(openTaskRow?.c || 0),
      overdueTasks: Number(overdueRow?.c || 0),
      unassignedTasks: Number(unassignedRow?.c || 0),
      feedbackRequestedTasks: Number(feedbackPendingRow?.c || 0),
      blockedTasks: Number(blockedRow?.c || 0),
      completedInPeriod: Number(completedInPeriodRow?.c || 0),
      pendingDirectives: Number(newDirectivesRow?.c || 0),
      pendingApprovals: Number(pendingApprovalsRow?.c || 0),
      units: unitStats.map((u) => ({
        id: Number(u.id),
        name: u.name,
        operationalStatus: u.operationalStatus,
        operationalStatusLabel:
          UNIT_OPERATIONAL_STATUS_LABELS[u.operationalStatus as UnitOperationalStatus] || 'Aktif üretim',
        openCount: Number(u.openCount || 0),
        overdueCount: Number(u.overdueCount || 0),
      })),
    };

    const deterministicSummary = [
      `${periodLabels[periodType]} kapsamında CMP genelinde ${metrics.openTasks} açık görev, ${metrics.completedInPeriod} tamamlanan görev ve ${metrics.pendingDirectives} bekleyen Kurucu direktifi bulunmaktadır.`,
      metrics.overdueTasks > 0 || metrics.blockedTasks > 0
        ? `Öncelikli dikkat gerektiren kalemler: ${metrics.overdueTasks} geciken görev, ${metrics.blockedTasks} engellenen görev, ${metrics.unassignedTasks} atama bekleyen görev ve ${metrics.feedbackRequestedTasks} geri bildirim bekleyen kayıt.`
        : `Geciken veya engellenen kritik görev bulunmamaktadır; ${metrics.unassignedTasks} atama bekleyen görev takip edilmektedir.`,
      `Birim durumları: ${metrics.units.map((u) => `${u.name} (${u.operationalStatusLabel}, ${u.openCount} açık)`).join(' · ')}.`,
      metrics.pendingApprovals > 0
        ? `Onay merkezinde işlem bekleyen ${metrics.pendingApprovals} kurumsal talep mevcuttur.`
        : 'Onay merkezinde bekleyen acil talep bulunmamaktadır.',
    ].join('\n\n');

    let summaryText = deterministicSummary;
    let source: 'gemini' | 'deterministic' = 'deterministic';

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (apiKey) {
      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: [
            'Sen Çağdaş Müzik Platformu Genel Sekreterlik operasyon raporlama yardımcısısın.',
            'SADECE aşağıdaki doğrulanmış veritabanı metriklerini kullanarak 3-4 kısa paragraftan oluşan resmi, sade Türkçe bir yönetici özeti yaz.',
            'Asla yeni sayı, kişi adı veya sahte yüzde uydurma.',
            JSON.stringify(metrics),
          ].join('\n'),
        });
        const candidate = (response.text || '').trim();
        if (candidate.length >= 40) {
          summaryText = candidate;
          source = 'gemini';
        }
      } catch {
        // Clean deterministic fallback preserved
      }
    }

    const nowSql = utcNowSql();
    const sentAt = sendToFounder ? nowSql : '';
    const ins = await dbClient.run(
      `INSERT INTO operational_reports (period_type, title, summary_text, metrics_json, ai_summary, sent_to_founder, sent_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        periodType,
        periodLabels[periodType],
        summaryText,
        JSON.stringify(metrics),
        source === 'gemini' ? summaryText : null,
        sendToFounder ? 1 : 0,
        sentAt,
        req.user!.id,
      ],
    );
    const reportId = Number(ins.lastInsertRowid);

    if (sendToFounder) {
      const founder = await dbClient.get<{ id: number }>(
        "SELECT id FROM users WHERE global_role = 'general_artistic_director' AND is_active = 1 ORDER BY id ASC LIMIT 1",
      );
      if (founder && Number(founder.id) !== req.user!.id) {
        await createDedupedNotificationAsync({
          userId: Number(founder.id),
          category: 'directive',
          title: `Yeni Genel Sekreterlik Raporu: ${periodLabels[periodType]}`,
          message: summaryText.slice(0, 180),
          linkPath: '/dashboard',
          dedupeKey: `v41:sg-report:${reportId}`,
        });
      }
    }

    await writeAuditLogAsync(req.user!, 'sg_operational_report_generated', 'operational_report', reportId, {
      periodType,
      sendToFounder,
      source,
    });

    res.status(201).json({
      id: reportId,
      periodType,
      periodLabel: `${sinceDate} – ${todayIso}`,
      title: periodLabels[periodType],
      summaryText,
      metrics,
      source,
      sentToFounderAt: sentAt,
    });
  });

  // ==========================================================================
  // 6. VENTURE-SCOPED TASKS (Explicit Venture Access Only)
  // ==========================================================================
  router.get('/v41/ventures/:slug/tasks', requireAuth, async (req: AuthedRequest, res) => {
    const slug = String(req.params.slug || '').trim();
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!canAccessVenture(req.user!, slug, memberships)) {
      return res.status(403).json({ error: 'Bu girişimin görevlerine erişim yetkiniz bulunmamaktadır.' });
    }
    const rows = await dbClient.query<any>(
      `SELECT t.id, t.code, t.title, t.description, t.status, t.workflow_stage AS workflowStage,
              t.priority, t.assignee_id AS assigneeId, au.full_name AS assigneeName,
              t.creator_id AS creatorId, cu.full_name AS creatorName,
              t.due_date AS dueDate, t.entity_slug AS entitySlug, t.created_at AS createdAt
       FROM tasks t
       JOIN users cu ON cu.id = t.creator_id
       LEFT JOIN users au ON au.id = t.assignee_id
       WHERE t.entity_slug = ?
       ORDER BY CASE t.status WHEN 'completed' THEN 2 WHEN 'cancelled' THEN 3 ELSE 1 END,
                t.due_date ASC, t.id DESC`,
      [slug],
    );
    res.json({
      tasks: rows.map((r) => ({ ...r, id: Number(r.id) })),
    });
  });

  router.post('/v41/ventures/:slug/tasks', requireAuth, async (req: AuthedRequest, res) => {
    const slug = String(req.params.slug || '').trim();
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!canManageVenture(req.user!, slug, memberships)) {
      return res.status(403).json({ error: 'Bu girişimde görev oluşturma yetkiniz bulunmamaktadır.' });
    }
    const { title, description, priority, assigneeId, dueDate } = req.body ?? {};
    if (!String(title || '').trim()) {
      return res.status(400).json({ error: 'Görev başlığı zorunludur.' });
    }

    const { taskId, code } = await dbClient.transaction(async (tx) => {
      const maxRow = await tx.get<{ m: number }>('SELECT COALESCE(MAX(id), 0) AS m FROM tasks');
      const generatedCode = buildTaskCode(Number(maxRow?.m || 0) + 1);
      const numAssignee = assigneeId ? Number(assigneeId) : null;
      const ins = await tx.run(
        `INSERT INTO tasks (code, title, description, status, workflow_stage, source_role, delegated_by, priority, unit_id, creator_id, assignee_id, due_date, labels_json, is_cross_unit, entity_slug, visibility_scope)
         VALUES (?, ?, ?, 'planned', ?, ?, ?, ?, NULL, ?, ?, ?, ?, 0, ?, 'entity')`,
        [
          generatedCode,
          String(title).trim(),
          String(description || '').trim(),
          numAssignee ? 'assigned' : 'new',
          req.user!.globalRole,
          req.user!.id,
          ['low', 'normal', 'high', 'critical'].includes(String(priority)) ? String(priority) : 'normal',
          req.user!.id,
          numAssignee,
          dueDate || null,
          JSON.stringify([`girisim:${slug}`]),
          slug,
        ],
      );
      return { taskId: Number(ins.lastInsertRowid), code: generatedCode };
    });

    await writeAuditLogAsync(req.user!, 'venture_task_created', 'task', taskId, { slug, code, title });
    res.status(201).json({ id: taskId, code, entitySlug: slug });
  });

  return router;
}
