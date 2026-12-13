import type { Router } from 'express';
import {
  canAccessHrRecords,
  canAccessMeeting,
  canAccessTask,
  canAccessUnitMailbox,
  canAccessUnitWorkspace,
  canCreateTaskInUnit,
  isExecutive,
  isUnitCoordinator,
} from '../../domain/authorization.ts';
import { computeShiftedEventTaskDueDate } from '../../domain/calendar.ts';
import { buildTaskCode, computeWorkProgress } from '../../domain/tasks.ts';
import {
  createDedupedNotificationAsync,
  dbClient,
  notifyUnitLeadersAsync,
  writeAuditLogAsync,
} from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { generateOpaqueToken, hashPassword, hashToken, isValidEmail, safeJsonParse } from '../security.ts';
import { requireAuth, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import {
  fetchHostingerAttachment,
  getHostingerMailConfigStatus,
  sendHostingerMail,
  syncHostingerInbox,
} from '../integrations/hostingerMail.ts';

async function getUnitIdBySlugAsync(slug: string): Promise<number | null> {
  const row = await dbClient.get<{ id: number }>('SELECT id FROM units WHERE slug = ?', [slug]);
  return row ? Number(row.id) : null;
}

export function createUnitModulesRouter(): Router {
  const router = createAsyncRouter();

  // ============================================================================
  // PROJECTS PORTFOLIO (Independent relational module + Milestones + Budget)
  // ============================================================================
  router.get('/projects', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user!.globalRole === 'advisory_board') {
      return res.status(403).json({ error: 'Bağımsız Danışma Kurulu üyeleri iç proje operasyonlarına erişemez.' });
    }
    const authz = req.authz!;
    const rows = await dbClient.query<any>(
      `SELECT p.id, p.code, p.title, p.summary, p.unit_id AS unitId, u.name AS unitName,
              p.status, p.funder_name AS funderName, p.grant_program AS grantProgram,
              p.budget_total AS budgetTotal, p.budget_spent AS budgetSpent, p.currency,
              p.start_date AS startDate, p.end_date AS endDate, p.impact_notes AS impactNotes,
              p.evidence_summary AS evidenceSummary, p.created_at AS createdAt
       FROM projects p
       LEFT JOIN units u ON u.id = p.unit_id
       ORDER BY p.created_at DESC`,
    );

    const visibleRows = rows.filter((p) => {
      if (isExecutive(req.user!) || !p.unitId) return true;
      if (req.user!.globalRole === 'member') return true;
      return canAccessUnitWorkspace(authz, Number(p.unitId));
    });

    const projects = await Promise.all(
      visibleRows.map(async (p) => {
        const [milestones, updates, rawLinkedTasks] = await Promise.all([
          dbClient.query(
            `SELECT id, project_id AS projectId, title, owner_name AS ownerName,
                    start_date AS startDate, due_date AS dueDate, progress, status
             FROM project_milestones
             WHERE project_id = ?
             ORDER BY sort_order ASC, id ASC`,
            [Number(p.id)],
          ),
          dbClient.query(
            `SELECT pu.id, pu.project_id AS projectId, pu.entry_type AS entryType,
                    pu.content, pu.entry_date AS entryDate, pu.author_id AS authorId,
                    COALESCE(u.full_name, 'Kurumsal Kullanıcı') AS authorName, pu.created_at AS createdAt
             FROM project_updates pu
             LEFT JOIN users u ON u.id = pu.author_id
             WHERE pu.project_id = ?
             ORDER BY pu.entry_date DESC, pu.id DESC`,
            [Number(p.id)],
          ),
          dbClient.query<any>(
            `SELECT t.id, t.code, t.title, t.status, t.priority, t.unit_id AS unitId,
                    t.creator_id AS creatorId, t.assignee_id AS assigneeId,
                    au.full_name AS assigneeName, t.due_date AS dueDate, t.is_cross_unit AS isCrossUnit
             FROM tasks t
             LEFT JOIN users au ON au.id = t.assignee_id
             WHERE t.project_id = ?
             ORDER BY CASE t.status WHEN 'completed' THEN 2 WHEN 'cancelled' THEN 3 ELSE 1 END,
                      t.due_date ASC, t.id DESC`,
            [Number(p.id)],
          ),
        ]);
        const linkedTasks = rawLinkedTasks
          .filter((t) =>
            canAccessTask(authz, {
              unitId: t.unitId !== null ? Number(t.unitId) : null,
              creatorId: Number(t.creatorId),
              assigneeId: t.assigneeId !== null ? Number(t.assigneeId) : null,
              isCrossUnit: Boolean(t.isCrossUnit),
            }),
          )
          .map((t) => ({
            id: Number(t.id),
            code: t.code,
            title: t.title,
            status: t.status,
            priority: t.priority,
            unitId: t.unitId !== null ? Number(t.unitId) : null,
            assigneeId: t.assigneeId !== null ? Number(t.assigneeId) : null,
            assigneeName: t.assigneeName || null,
            dueDate: t.dueDate || null,
          }));
        const openTaskCount = linkedTasks.filter(
          (t) => t.status !== 'completed' && t.status !== 'cancelled',
        ).length;
        return { ...p, id: Number(p.id), milestones, updates, tasks: linkedTasks, openTaskCount };
      }),
    );

    res.json({ projects });
  });

  router.get('/projects/:id/tasks', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user!.globalRole === 'advisory_board') {
      return res.status(403).json({ error: 'Bağımsız Danışma Kurulu üyeleri proje görevlerine erişemez.' });
    }
    const projectId = Number(req.params.id);
    const project = await dbClient.get<{ id: number; unitId: number | null }>(
      'SELECT id, unit_id AS unitId FROM projects WHERE id = ?',
      [projectId],
    );
    if (!project) return res.status(404).json({ error: 'Proje bulunamadı.' });
    if (
      !isExecutive(req.user!) &&
      project.unitId !== null &&
      req.user!.globalRole !== 'member' &&
      !canAccessUnitWorkspace(req.authz!, Number(project.unitId))
    ) {
      return res.status(403).json({ error: 'Bu projenin görevlerini görüntüleme yetkiniz yok.' });
    }
    const rows = await dbClient.query<any>(
      `SELECT t.id, t.code, t.title, t.status, t.priority, t.unit_id AS unitId,
              t.project_id AS projectId, t.meeting_id AS meetingId,
              t.creator_id AS creatorId, t.assignee_id AS assigneeId,
              au.full_name AS assigneeName, t.due_date AS dueDate, t.is_cross_unit AS isCrossUnit
       FROM tasks t
       LEFT JOIN users au ON au.id = t.assignee_id
       WHERE t.project_id = ?
       ORDER BY CASE t.status WHEN 'completed' THEN 2 WHEN 'cancelled' THEN 3 ELSE 1 END,
                t.due_date ASC, t.id DESC`,
      [projectId],
    );
    const tasks = rows
      .filter((t) =>
        canAccessTask(req.authz!, {
          unitId: t.unitId !== null ? Number(t.unitId) : null,
          creatorId: Number(t.creatorId),
          assigneeId: t.assigneeId !== null ? Number(t.assigneeId) : null,
          isCrossUnit: Boolean(t.isCrossUnit),
        }),
      )
      .map((t) => ({
        id: Number(t.id),
        code: t.code,
        title: t.title,
        status: t.status,
        priority: t.priority,
        unitId: t.unitId !== null ? Number(t.unitId) : null,
        projectId: Number(t.projectId),
        meetingId: t.meetingId !== null ? Number(t.meetingId) : null,
        assigneeId: t.assigneeId !== null ? Number(t.assigneeId) : null,
        assigneeName: t.assigneeName || null,
        dueDate: t.dueDate || null,
      }));
    res.json({ tasks });
  });

  router.post('/projects', requireAuth, async (req: AuthedRequest, res) => {
    const { title, summary, unitId, status, funderName, grantProgram, budgetTotal, budgetSpent, currency, startDate, endDate, impactNotes, evidenceSummary } =
      req.body ?? {};
    if (!title || String(title).trim().length < 2) {
      return res.status(400).json({ error: 'Proje başlığı zorunludur.' });
    }
    const numericUnitId = unitId ? Number(unitId) : await getUnitIdBySlugAsync('proje-yonetimi');
    const canWrite =
      isExecutive(req.user!) ||
      (numericUnitId !== null && canAccessUnitWorkspace(req.authz!, numericUnitId));
    if (!canWrite) return res.status(403).json({ error: 'Proje oluşturma yetkiniz bulunmamaktadır.' });

    const countRow = await dbClient.get<{ c: number }>('SELECT COUNT(*) AS c FROM projects');
    const code = `PRJ-${new Date().getFullYear()}-${String(Number(countRow?.c || 0) + 1).padStart(2, '0')}`;

    const ins = await dbClient.run(
      `INSERT INTO projects (code, title, summary, unit_id, status, funder_name, grant_program, budget_total, budget_spent, currency, start_date, end_date, impact_notes, evidence_summary, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        code,
        String(title).trim(),
        String(summary || '').trim(),
        numericUnitId,
        status || 'planning',
        String(funderName || '').trim(),
        String(grantProgram || '').trim(),
        Number(budgetTotal) || 0,
        Number(budgetSpent) || 0,
        String(currency || 'TRY').trim(),
        String(startDate || ''),
        String(endDate || ''),
        String(impactNotes || '').trim(),
        String(evidenceSummary || '').trim(),
        req.user!.id,
      ],
    );

    const projectId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'project_created', 'project', projectId, { code, title });
    res.status(201).json({ id: projectId, code });
  });

  router.patch('/projects/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<{ id: number; unitId: number | null }>(
      'SELECT id, unit_id AS unitId FROM projects WHERE id = ?',
      [id],
    );
    if (!existing) return res.status(404).json({ error: 'Proje bulunamadı.' });
    if (!isExecutive(req.user!) && (!existing.unitId || !canAccessUnitWorkspace(req.authz!, Number(existing.unitId)))) {
      return res.status(403).json({ error: 'Bu projeyi güncelleme yetkiniz bulunmamaktadır.' });
    }

    const { status, budgetTotal, budgetSpent, impactNotes, evidenceSummary } = req.body ?? {};
    await dbClient.run(
      `UPDATE projects
       SET status = COALESCE(?, status),
           budget_total = COALESCE(?, budget_total),
           budget_spent = COALESCE(?, budget_spent),
           impact_notes = COALESCE(?, impact_notes),
           evidence_summary = COALESCE(?, evidence_summary)
       WHERE id = ?`,
      [
        status || null,
        budgetTotal !== undefined ? Number(budgetTotal) : null,
        budgetSpent !== undefined ? Number(budgetSpent) : null,
        impactNotes !== undefined ? String(impactNotes) : null,
        evidenceSummary !== undefined ? String(evidenceSummary) : null,
        id,
      ],
    );
    res.json({ ok: true });
  });

  router.delete('/projects/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<{ id: number; code: string; unitId: number | null }>(
      'SELECT id, code, unit_id AS unitId FROM projects WHERE id = ?',
      [id],
    );
    if (!existing) return res.status(404).json({ error: 'Proje bulunamadı.' });
    const canDelete =
      isExecutive(req.user!) ||
      (existing.unitId !== null && isUnitCoordinator(req.user!.id, Number(existing.unitId), req.authz!.snapshot));
    if (!canDelete) {
      return res.status(403).json({ error: 'Projeyi silme yetkisi yönetim ve ilgili birim koordinatörüne aittir.' });
    }
    // ON DELETE SET NULL keeps all linked tasks intact while clearing tasks.project_id cleanly
    await dbClient.run('UPDATE tasks SET project_id = NULL WHERE project_id = ?', [id]);
    await dbClient.run('DELETE FROM projects WHERE id = ?', [id]);
    await writeAuditLogAsync(req.user!, 'project_deleted', 'project', id, { code: existing.code });
    res.json({ ok: true });
  });

  router.post('/projects/:id/milestones', requireAuth, async (req: AuthedRequest, res) => {
    const projectId = Number(req.params.id);
    const { title, ownerName, startDate, dueDate, progress, status } = req.body ?? {};
    if (!title) return res.status(400).json({ error: 'Kilometre taşı başlığı zorunludur.' });

    const ins = await dbClient.run(
      `INSERT INTO project_milestones (project_id, title, owner_name, start_date, due_date, progress, status, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, 10)`,
      [
        projectId,
        String(title).trim(),
        String(ownerName || '').trim(),
        String(startDate || ''),
        String(dueDate || ''),
        Math.min(100, Math.max(0, Number(progress) || 0)),
        status || 'planned',
      ],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.patch('/projects/:id/milestones/:mid', requireAuth, async (req: AuthedRequest, res) => {
    const projectId = Number(req.params.id);
    const mid = Number(req.params.mid);
    const existing = await dbClient.get<{ id: number; unitId: number | null }>(
      'SELECT id, unit_id AS unitId FROM projects WHERE id = ?',
      [projectId],
    );
    if (!existing) return res.status(404).json({ error: 'Proje bulunamadı.' });
    if (!isExecutive(req.user!) && existing.unitId && !canAccessUnitWorkspace(req.authz!, Number(existing.unitId))) {
      return res.status(403).json({ error: 'Bu projede değişiklik yetkiniz yok.' });
    }
    const { progress, status, title, dueDate } = req.body ?? {};
    const validStatuses = ['planned', 'in_progress', 'completed', 'delayed'];
    const safeStatus = status && validStatuses.includes(status) ? status : null;
    await dbClient.run(
      `UPDATE project_milestones
       SET progress = COALESCE(?, progress),
           status = COALESCE(?, status),
           title = COALESCE(?, title),
           due_date = COALESCE(?, due_date)
       WHERE id = ? AND project_id = ?`,
      [
        progress !== undefined ? Math.min(100, Math.max(0, Number(progress))) : null,
        safeStatus,
        title !== undefined ? String(title).trim() : null,
        dueDate !== undefined ? String(dueDate).trim() : null,
        mid,
        projectId,
      ],
    );
    res.json({ ok: true });
  });

  router.delete('/projects/:id/milestones/:mid', requireAuth, async (req: AuthedRequest, res) => {
    const projectId = Number(req.params.id);
    const mid = Number(req.params.mid);
    const existing = await dbClient.get<{ id: number; unitId: number | null }>(
      'SELECT id, unit_id AS unitId FROM projects WHERE id = ?',
      [projectId],
    );
    if (!existing) return res.status(404).json({ error: 'Proje bulunamadı.' });
    if (!isExecutive(req.user!) && existing.unitId && !canAccessUnitWorkspace(req.authz!, Number(existing.unitId))) {
      return res.status(403).json({ error: 'Bu projede silme yetkiniz yok.' });
    }
    await dbClient.run('DELETE FROM project_milestones WHERE id = ? AND project_id = ?', [mid, projectId]);
    res.json({ ok: true });
  });

  router.get('/projects/:id/updates', requireAuth, async (req: AuthedRequest, res) => {
    const projectId = Number(req.params.id);
    const existing = await dbClient.get<{ id: number; unitId: number | null }>(
      'SELECT id, unit_id AS unitId FROM projects WHERE id = ?',
      [projectId],
    );
    if (!existing) return res.status(404).json({ error: 'Proje bulunamadı.' });
    const updates = await dbClient.query(
      `SELECT pu.id, pu.project_id AS projectId, pu.entry_type AS entryType,
              pu.content, pu.entry_date AS entryDate, pu.author_id AS authorId,
              COALESCE(u.full_name, 'Kurumsal Kullanıcı') AS authorName, pu.created_at AS createdAt
       FROM project_updates pu
       LEFT JOIN users u ON u.id = pu.author_id
       WHERE pu.project_id = ?
       ORDER BY pu.entry_date DESC, pu.id DESC`,
      [projectId],
    );
    res.json({ updates });
  });

  router.post('/projects/:id/updates', requireAuth, async (req: AuthedRequest, res) => {
    const projectId = Number(req.params.id);
    const existing = await dbClient.get<{ id: number; unitId: number | null }>(
      'SELECT id, unit_id AS unitId FROM projects WHERE id = ?',
      [projectId],
    );
    if (!existing) return res.status(404).json({ error: 'Proje bulunamadı.' });
    if (!isExecutive(req.user!) && existing.unitId && !canAccessUnitWorkspace(req.authz!, Number(existing.unitId))) {
      return res.status(403).json({ error: 'Bu projeye güncelleme ekleme yetkiniz yok.' });
    }
    const { content, entryType, entryDate } = req.body ?? {};
    const cleanContent = String(content || '').trim();
    if (cleanContent.length < 2) {
      return res.status(400).json({ error: 'Güncelleme veya karar metni zorunludur.' });
    }
    const safeType = ['progress', 'decision', 'addition', 'risk'].includes(entryType) ? entryType : 'progress';
    const cleanDate = String(entryDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const ins = await dbClient.run(
      `INSERT INTO project_updates (project_id, entry_type, content, entry_date, author_id)
       VALUES (?, ?, ?, ?, ?)`,
      [projectId, safeType, cleanContent, cleanDate, req.user!.id],
    );
    const updateId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'project_update_added', 'project', projectId, { updateId, entryType: safeType });
    res.status(201).json({ id: updateId });
  });

  router.delete('/projects/:id/updates/:uid', requireAuth, async (req: AuthedRequest, res) => {
    const projectId = Number(req.params.id);
    const uid = Number(req.params.uid);
    const existing = await dbClient.get<{ id: number; unitId: number | null }>(
      'SELECT id, unit_id AS unitId FROM projects WHERE id = ?',
      [projectId],
    );
    if (!existing) return res.status(404).json({ error: 'Proje bulunamadı.' });
    if (!isExecutive(req.user!) && existing.unitId && !canAccessUnitWorkspace(req.authz!, Number(existing.unitId))) {
      return res.status(403).json({ error: 'Bu projeden kayıt silme yetkiniz yok.' });
    }
    await dbClient.run('DELETE FROM project_updates WHERE id = ? AND project_id = ?', [uid, projectId]);
    res.json({ ok: true });
  });

  // ============================================================================
  // EVENTS PRODUCTION (Run of Show, Technical Rider, Accessibility, Project Link, Safe Date Shift)
  // ============================================================================
  router.get('/events', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user!.globalRole === 'advisory_board') {
      return res.status(403).json({ error: 'Bağımsız Danışma Kurulu üyeleri iç etkinlik operasyonlarına erişemez.' });
    }
    const authz = req.authz!;
    const commsUnitId = await getUnitIdBySlugAsync('kurumsal-iletisim');
    const canSeeComms = isExecutive(req.user!) || (commsUnitId !== null && canAccessUnitWorkspace(authz, commsUnitId));

    const [rows, allEventTasks, allCommsItems, allEventRequests] = await Promise.all([
      dbClient.query<any>(
        `SELECT e.id, e.title, e.event_type AS eventType, e.status, e.unit_id AS unitId,
                u.name AS unitName, e.project_id AS projectId, p.title AS projectTitle,
                e.owner_id AS ownerId, ou.full_name AS ownerName,
                e.event_date AS eventDate, e.venue, e.capacity,
                e.registered_count AS registeredCount, e.technical_rider AS technicalRider,
                e.accessibility_summary AS accessibilitySummary,
                COALESCE(e.post_event_notes, '') AS postEventNotes,
                e.created_at AS createdAt
         FROM events e
         LEFT JOIN units u ON u.id = e.unit_id
         LEFT JOIN projects p ON p.id = e.project_id
         LEFT JOIN users ou ON ou.id = e.owner_id
         ORDER BY e.event_date ASC`,
      ),
      dbClient.query<any>(
        `SELECT t.id, t.code, t.title, t.status, t.priority, t.unit_id AS unitId,
                t.event_id AS eventId, t.creator_id AS creatorId, t.assignee_id AS assigneeId,
                au.full_name AS assigneeName, t.due_date AS dueDate,
                COALESCE(t.due_date_locked, 0) AS dueDateLocked, t.is_cross_unit AS isCrossUnit
         FROM tasks t
         LEFT JOIN users au ON au.id = t.assignee_id
         WHERE t.event_id IS NOT NULL`,
      ),
      canSeeComms
        ? dbClient.query<any>(
            `SELECT c.id, c.title, c.channel, c.stage, c.scheduled_for AS scheduledFor,
                    c.event_id AS eventId, c.owner_id AS ownerId, u.full_name AS ownerName,
                    c.approval_status AS approvalStatus
             FROM comm_content_items c
             LEFT JOIN users u ON u.id = c.owner_id
             WHERE c.event_id IS NOT NULL`,
          )
        : Promise.resolve([]),
      dbClient.query<any>(
        `SELECT r.id, r.code, r.title, r.status, r.request_type AS requestType,
                r.target_unit_id AS targetUnitId, tu.name AS targetUnitName,
                r.requester_unit_id AS requesterUnitId, r.requester_id AS requesterId,
                r.assignee_id AS assigneeId, r.event_id AS eventId, r.due_date AS dueDate
         FROM cross_unit_requests r
         JOIN units tu ON tu.id = r.target_unit_id
         WHERE r.event_id IS NOT NULL`,
      ),
    ]);

    const events = await Promise.all(
      rows.map(async (e) => {
        const eid = Number(e.id);
        const [runOfShow, accRows] = await Promise.all([
          dbClient.query(
            `SELECT id, event_id AS eventId, time_slot AS timeSlot, duration_min AS durationMin,
                    title, responsible_name AS responsibleName, technical_cue AS technicalCue,
                    status, sort_order AS sortOrder
             FROM event_run_of_show
             WHERE event_id = ?
             ORDER BY time_slot ASC, sort_order ASC`,
            [eid],
          ),
          dbClient.query<any>(
            `SELECT id, event_id AS eventId, category, requirement, is_completed AS isCompleted, notes
             FROM event_accessibility_items
             WHERE event_id = ?
             ORDER BY id ASC`,
            [eid],
          ),
        ]);

        const linkedTasks = allEventTasks
          .filter(
            (t) =>
              Number(t.eventId) === eid &&
              canAccessTask(authz, {
                unitId: t.unitId !== null ? Number(t.unitId) : null,
                creatorId: Number(t.creatorId),
                assigneeId: t.assigneeId !== null ? Number(t.assigneeId) : null,
                isCrossUnit: Boolean(t.isCrossUnit),
              }),
          )
          .map((t) => ({
            id: Number(t.id),
            code: t.code,
            title: t.title,
            status: t.status,
            priority: t.priority,
            assigneeId: t.assigneeId !== null ? Number(t.assigneeId) : null,
            assigneeName: t.assigneeName || null,
            dueDate: t.dueDate || null,
            dueDateLocked: Boolean(t.dueDateLocked),
          }));

        const linkedComms = allCommsItems
          .filter((c) => Number(c.eventId) === eid)
          .map((c) => ({ ...c, id: Number(c.id), eventId: Number(c.eventId) }));

        const linkedRequests = allEventRequests
          .filter(
            (r) =>
              Number(r.eventId) === eid &&
              (isExecutive(req.user!) ||
                Number(r.requesterId) === req.user!.id ||
                (r.assigneeId !== null && Number(r.assigneeId) === req.user!.id) ||
                canAccessUnitWorkspace(authz, Number(r.targetUnitId)) ||
                (r.requesterUnitId !== null && canAccessUnitWorkspace(authz, Number(r.requesterUnitId)))),
          )
          .map((r) => ({ ...r, id: Number(r.id) }));

        return {
          ...e,
          id: eid,
          projectId: e.projectId !== null && e.projectId !== undefined ? Number(e.projectId) : null,
          ownerId: e.ownerId !== null && e.ownerId !== undefined ? Number(e.ownerId) : null,
          runOfShow,
          accessibilityItems: accRows.map((item) => ({ ...item, isCompleted: Boolean(item.isCompleted) })),
          linkedTasks,
          linkedComms,
          linkedRequests,
        };
      }),
    );

    res.json({ events });
  });

  router.post('/events', requireAuth, async (req: AuthedRequest, res) => {
    const {
      title,
      eventType,
      status,
      unitId,
      projectId,
      ownerId,
      eventDate,
      venue,
      capacity,
      technicalRider,
      accessibilitySummary,
      postEventNotes,
    } = req.body ?? {};
    if (!title || !eventDate) return res.status(400).json({ error: 'Etkinlik başlığı ve tarihi zorunludur.' });

    const numericUnitId = unitId ? Number(unitId) : await getUnitIdBySlugAsync('etkinlik-yonetimi');
    const canWrite =
      isExecutive(req.user!) ||
      (numericUnitId !== null && canAccessUnitWorkspace(req.authz!, numericUnitId));
    if (!canWrite) return res.status(403).json({ error: 'Etkinlik oluşturma yetkiniz bulunmamaktadır.' });

    let resolvedProjectId: number | null = null;
    if (projectId !== undefined && projectId !== null && projectId !== '') {
      const proj = await dbClient.get<{ id: number }>('SELECT id FROM projects WHERE id = ?', [Number(projectId)]);
      if (!proj) return res.status(404).json({ error: 'Bağlanmak istenen proje bulunamadı.' });
      resolvedProjectId = Number(proj.id);
    }

    const resolvedOwnerId = ownerId ? Number(ownerId) : req.user!.id;

    const ins = await dbClient.run(
      `INSERT INTO events (title, event_type, status, unit_id, project_id, owner_id, event_date, venue, capacity, technical_rider, accessibility_summary, post_event_notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(title).trim(),
        eventType || 'concert',
        status || 'planning',
        numericUnitId,
        resolvedProjectId,
        resolvedOwnerId,
        String(eventDate),
        String(venue || '').trim(),
        Number(capacity) || 150,
        String(technicalRider || '').trim(),
        String(accessibilitySummary || '').trim(),
        String(postEventNotes || '').trim(),
        req.user!.id,
      ],
    );

    const eventId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'event_created', 'event', eventId, { title, projectId: resolvedProjectId });
    res.status(201).json({ id: eventId, projectId: resolvedProjectId });
  });

  router.patch('/events/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>(
      'SELECT id, title, unit_id AS unitId, owner_id AS ownerId, event_date AS eventDate FROM events WHERE id = ?',
      [id],
    );
    if (!existing) return res.status(404).json({ error: 'Etkinlik bulunamadı.' });
    const evUnitId = existing.unitId !== null ? Number(existing.unitId) : null;
    if (!isExecutive(req.user!) && (!evUnitId || !canAccessUnitWorkspace(req.authz!, evUnitId))) {
      return res.status(403).json({ error: 'Bu etkinliği güncelleme yetkiniz bulunmamaktadır.' });
    }

    const {
      title,
      eventDate,
      venue,
      projectId,
      ownerId,
      status,
      registeredCount,
      technicalRider,
      accessibilitySummary,
      postEventNotes,
      shiftLinkedTasks = true,
    } = req.body ?? {};

    let nextProjectId: number | null = null;
    if (projectId !== undefined) {
      if (projectId === null || projectId === '') {
        nextProjectId = null;
      } else {
        const proj = await dbClient.get<{ id: number }>('SELECT id FROM projects WHERE id = ?', [Number(projectId)]);
        if (!proj) return res.status(404).json({ error: 'Bağlanmak istenen proje bulunamadı.' });
        nextProjectId = Number(proj.id);
      }
    }

    await dbClient.run(
      `UPDATE events
       SET title = COALESCE(?, title),
           event_date = COALESCE(?, event_date),
           venue = COALESCE(?, venue),
           project_id = CASE WHEN ? = 1 THEN ? ELSE project_id END,
           owner_id = CASE WHEN ? = 1 THEN ? ELSE owner_id END,
           status = COALESCE(?, status),
           registered_count = COALESCE(?, registered_count),
           technical_rider = COALESCE(?, technical_rider),
           accessibility_summary = COALESCE(?, accessibility_summary),
           post_event_notes = COALESCE(?, post_event_notes)
       WHERE id = ?`,
      [
        title !== undefined ? String(title).trim() : null,
        eventDate !== undefined ? String(eventDate).trim() : null,
        venue !== undefined ? String(venue).trim() : null,
        projectId !== undefined ? 1 : 0,
        nextProjectId,
        ownerId !== undefined ? 1 : 0,
        ownerId ? Number(ownerId) : null,
        status || null,
        registeredCount !== undefined ? Number(registeredCount) : null,
        technicalRider !== undefined ? String(technicalRider) : null,
        accessibilitySummary !== undefined ? String(accessibilitySummary) : null,
        postEventNotes !== undefined ? String(postEventNotes) : null,
        id,
      ],
    );

    const oldDateIso = String(existing.eventDate || '').slice(0, 10);
    const newDateIso = eventDate !== undefined ? String(eventDate).trim().slice(0, 10) : oldDateIso;
    let shiftedTaskCount = 0;
    let skippedLockedTaskCount = 0;

    // Stage 2D: Safe Event Date Change Cascade (calendar_events + ONLY unlocked tasks + deduplicated notifications)
    if (eventDate !== undefined && newDateIso && oldDateIso && newDateIso !== oldDateIso) {
      // 1. Update linked calendar_events preserving time part
      const linkedCals = await dbClient.query<{ id: number; startAt: string; endAt: string }>(
        'SELECT id, start_at AS startAt, end_at AS endAt FROM calendar_events WHERE event_id = ?',
        [id],
      );
      for (const cal of linkedCals) {
        const startTime = String(cal.startAt).includes('T') ? String(cal.startAt).slice(11) : '19:00:00';
        const endTime = String(cal.endAt).includes('T') ? String(cal.endAt).slice(11) : '21:00:00';
        await dbClient.run(
          'UPDATE calendar_events SET start_at = ?, end_at = ?, version = version + 1 WHERE id = ?',
          [`${newDateIso}T${startTime}`, `${newDateIso}T${endTime}`, Number(cal.id)],
        );
      }

      // 2. Shift open linked tasks ONLY if due_date_locked = 0 (never overwrite custom user deadlines!)
      const linkedTasks = await dbClient.query<{
        id: number;
        dueDate: string | null;
        dueDateLocked: number;
        assigneeId: number | null;
      }>(
        `SELECT id, due_date AS dueDate, COALESCE(due_date_locked, 0) AS dueDateLocked, assignee_id AS assigneeId
         FROM tasks
         WHERE event_id = ? AND status NOT IN ('completed', 'cancelled')`,
        [id],
      );

      const assigneeIdsToNotify = new Set<number>();
      if (existing.ownerId && Number(existing.ownerId) !== req.user!.id) {
        assigneeIdsToNotify.add(Number(existing.ownerId));
      }

      for (const t of linkedTasks) {
        if (t.assigneeId && Number(t.assigneeId) !== req.user!.id) {
          assigneeIdsToNotify.add(Number(t.assigneeId));
        }
        if (!shiftLinkedTasks) continue;
        if (Boolean(t.dueDateLocked)) {
          skippedLockedTaskCount += 1;
          continue;
        }
        const shifted = computeShiftedEventTaskDueDate({
          taskDueDate: t.dueDate,
          dueDateLocked: false,
          oldEventDate: oldDateIso,
          newEventDate: newDateIso,
        });
        if (shifted) {
          await dbClient.run('UPDATE tasks SET due_date = ?, updated_at = ? WHERE id = ?', [
            shifted,
            utcNowSql(),
            Number(t.id),
          ]);
          shiftedTaskCount += 1;
        }
      }

      // 3. Deduplicated notifications to responsible assignees + owning unit leaders
      const eventLabel = title ? String(title).trim() : existing.title;
      for (const uid of assigneeIdsToNotify) {
        await createDedupedNotificationAsync({
          userId: uid,
          category: 'event',
          title: `Etkinlik tarihi değişti: ${eventLabel}`,
          message: `Yeni tarih: ${newDateIso} (önceki: ${oldDateIso}). ${shiftedTaskCount > 0 ? `${shiftedTaskCount} bağlı hazırlık görevi güncellendi.` : ''}`.trim(),
          linkPath: '/events',
          dedupeKey: `event:date:${id}:${newDateIso}:u${uid}`,
        });
      }
      if (evUnitId) {
        await notifyUnitLeadersAsync({
          unitId: evUnitId,
          excludeUserId: req.user!.id,
          category: 'event',
          title: `Etkinlik tarihi güncellendi: ${eventLabel}`,
          message: `${oldDateIso} → ${newDateIso}`,
          linkPath: '/events',
          dedupePrefix: `event:date:${id}:${newDateIso}`,
        });
      }
      await writeAuditLogAsync(req.user!, 'event_date_changed', 'event', id, {
        oldDate: oldDateIso,
        newDate: newDateIso,
        shiftedTaskCount,
        skippedLockedTaskCount,
      });
    }

    res.json({ ok: true, shiftedTaskCount, skippedLockedTaskCount });
  });

  router.post('/events/:id/run-of-show', requireAuth, async (req: AuthedRequest, res) => {
    const eventId = Number(req.params.id);
    const { timeSlot, durationMin, title, responsibleName, technicalCue } = req.body ?? {};
    if (!timeSlot || !title) return res.status(400).json({ error: 'Saat ve akış başlığı zorunludur.' });

    const ins = await dbClient.run(
      `INSERT INTO event_run_of_show (event_id, time_slot, duration_min, title, responsible_name, technical_cue, status, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 10)`,
      [
        eventId,
        String(timeSlot).trim(),
        Number(durationMin) || 15,
        String(title).trim(),
        String(responsibleName || '').trim(),
        String(technicalCue || '').trim(),
      ],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.patch('/events/:id/run-of-show/:itemId', requireAuth, async (req: AuthedRequest, res) => {
    await dbClient.run('UPDATE event_run_of_show SET status = ? WHERE id = ? AND event_id = ?', [
      String(req.body?.status || 'ready'),
      Number(req.params.itemId),
      Number(req.params.id),
    ]);
    res.json({ ok: true });
  });

  router.post('/events/:id/accessibility', requireAuth, async (req: AuthedRequest, res) => {
    const eventId = Number(req.params.id);
    const { category, requirement, notes } = req.body ?? {};
    if (!requirement) return res.status(400).json({ error: 'Erişilebilirlik gereksinimi zorunludur.' });
    const ins = await dbClient.run(
      'INSERT INTO event_accessibility_items (event_id, category, requirement, is_completed, notes) VALUES (?, ?, ?, 0, ?)',
      [eventId, String(category || 'Mekân Erişimi').trim(), String(requirement).trim(), String(notes || '').trim()],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.patch('/events/:id/accessibility/:itemId', requireAuth, async (req: AuthedRequest, res) => {
    await dbClient.run('UPDATE event_accessibility_items SET is_completed = ? WHERE id = ? AND event_id = ?', [
      req.body?.isCompleted ? 1 : 0,
      Number(req.params.itemId),
      Number(req.params.id),
    ]);
    res.json({ ok: true });
  });

  // 1-Click Event Prep Task + Checklist Generator
  router.post('/events/:id/generate-template-tasks', requireAuth, async (req: AuthedRequest, res) => {
    const eventId = Number(req.params.id);
    const ev = await dbClient.get<any>('SELECT * FROM events WHERE id = ?', [eventId]);
    if (!ev) return res.status(404).json({ error: 'Etkinlik bulunamadı.' });
    const numericUnitId = ev.unit_id ? Number(ev.unit_id) : await getUnitIdBySlugAsync('etkinlik-yonetimi');
    const createCheck = canCreateTaskInUnit(req.authz!, numericUnitId);
    if (!createCheck.allowed && !isExecutive(req.user!)) {
      return res.status(403).json({ error: createCheck.reason });
    }

    const templateSpecs = [
      {
        title: `${ev.title} — Mekân, Sahne & Teknik Rider Hazırlığı`,
        priority: 'high',
        checklists: [
          'Mekân rezervasyonunu ve teknik sorumluyu kesinleştir',
          'Ses / ışık / sahne planı kontrol listesini tamamla',
          'Erişilebilirlik (basamaksız giriş, tekerlekli sandalye alanı) teyidi',
        ],
      },
      {
        title: `${ev.title} — Duyuru, Bilet / QR Kayıt & Program Notu`,
        priority: 'normal',
        checklists: [
          'Etkinlik afişi ve kısa metni paylaş',
          'QR check-in katılımcı listesini aç',
          'Büyük punto / erişilebilir program notunu hazırla',
        ],
      },
      {
        title: `${ev.title} — Prova Akışı ve Gün İçi Koordinasyon`,
        priority: 'normal',
        checklists: [
          'Soundcheck ve kapı açılış saatlerini teyit et',
          'Görevli ekip dağılımını yayınla',
        ],
      },
    ];

    const createdTasks: { id: number; code: string; title: string }[] = [];
    await dbClient.transaction(async (tx) => {
      const maxRow = await tx.get<{ m: number }>('SELECT COALESCE(MAX(id), 0) AS m FROM tasks');
      let seq = Number(maxRow?.m || 0) + 1;
      for (const spec of templateSpecs) {
        const code = buildTaskCode(seq++);
        const ins = await tx.run(
          `INSERT INTO tasks (code, title, description, status, priority, unit_id, project_id, event_id, event_name, creator_id, assignee_id, due_date, due_date_locked, labels_json, is_cross_unit)
           VALUES (?, ?, ?, 'planned', ?, ?, ?, ?, ?, ?, ?, ?, 0, '[]', 0)`,
          [
            code,
            spec.title,
            `Etkinlik şablonundan otomatik oluşturuldu (${ev.event_date})`,
            spec.priority,
            numericUnitId,
            ev.project_id ? Number(ev.project_id) : null,
            eventId,
            ev.title,
            req.user!.id,
            req.user!.id,
            String(ev.event_date || '').slice(0, 10) || null,
          ],
        );
        const taskId = Number(ins.lastInsertRowid);
        for (let idx = 0; idx < spec.checklists.length; idx++) {
          await tx.run(
            'INSERT INTO task_checklists (task_id, title, is_done, sort_order) VALUES (?, ?, 0, ?)',
            [taskId, spec.checklists[idx], idx + 1],
          );
        }
        createdTasks.push({ id: taskId, code, title: spec.title });
      }
    });

    await writeAuditLogAsync(req.user!, 'event.template_tasks.generated', 'event', eventId, {
      count: createdTasks.length,
    });
    return res.status(201).json({ ok: true, createdTasks });
  });

  // Consolidated Works Overview (Projects, Events, Funding, Open Calls, Productions with auto-calculated progress %)
  router.get('/works', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user!.globalRole === 'advisory_board') {
      return res.status(403).json({ error: 'Bağımsız Danışma Kurulu üyeleri iç iş ve proje takibine erişemez.' });
    }
    const authz = req.authz!;
    const commsUnitId = await getUnitIdBySlugAsync('kurumsal-iletisim');
    const canSeeComms = isExecutive(req.user!) || (commsUnitId !== null && canAccessUnitWorkspace(authz, commsUnitId));

    const [
      allTasks,
      rawProjects,
      rawMilestones,
      rawProjectUpdates,
      rawEvents,
      rawFunding,
      rawOpenCalls,
      rawProductions,
      driveLinks,
      rawComms,
      rawCrossUnitReqs,
      rawMeetings,
    ] = await Promise.all([
      dbClient.query<any>(
        `SELECT t.id, t.code, t.title, t.status, t.priority,
                t.project_id AS projectId, t.project_name AS projectName,
                t.meeting_id AS meetingId, t.event_id AS eventId, t.event_name AS eventName,
                COALESCE(t.due_date_locked, 0) AS dueDateLocked,
                t.unit_id AS unitId, u.name AS unitName,
                t.creator_id AS creatorId, t.assignee_id AS assigneeId,
                au.full_name AS assigneeName, t.due_date AS dueDate,
                t.is_cross_unit AS isCrossUnit
         FROM tasks t
         LEFT JOIN units u ON u.id = t.unit_id
         LEFT JOIN users au ON au.id = t.assignee_id
         ORDER BY CASE t.status WHEN 'completed' THEN 2 WHEN 'cancelled' THEN 3 ELSE 1 END,
                  t.due_date ASC, t.id DESC`,
      ),
      dbClient.query<any>(
        `SELECT p.id, p.code, p.title, p.summary, p.unit_id AS unitId, u.name AS unitName,
                p.status, p.funder_name AS funderName, p.grant_program AS grantProgram,
                p.start_date AS startDate, p.end_date AS endDate, p.created_at AS createdAt
         FROM projects p LEFT JOIN units u ON u.id = p.unit_id ORDER BY p.created_at DESC`,
      ),
      dbClient.query<any>(
        'SELECT id, project_id AS projectId, title, owner_name AS ownerName, due_date AS dueDate, progress, status FROM project_milestones ORDER BY sort_order ASC, id ASC',
      ),
      dbClient.query<any>(
        `SELECT pu.id, pu.project_id AS projectId, pu.entry_type AS entryType,
                pu.content, pu.entry_date AS entryDate, pu.author_id AS authorId,
                COALESCE(u.full_name, 'Kurumsal Kullanıcı') AS authorName, pu.created_at AS createdAt
         FROM project_updates pu
         LEFT JOIN users u ON u.id = pu.author_id
         ORDER BY pu.entry_date DESC, pu.id DESC`,
      ),
      dbClient.query<any>(
        `SELECT e.id, e.title, e.event_type AS eventType, e.status, e.unit_id AS unitId, u.name AS unitName,
                e.project_id AS projectId, p.title AS projectTitle,
                e.owner_id AS ownerId, ou.full_name AS ownerName,
                e.event_date AS eventDate, e.venue, e.capacity, e.registered_count AS registeredCount,
                e.technical_rider AS technicalRider, e.accessibility_summary AS accessibilitySummary,
                COALESCE(e.post_event_notes, '') AS postEventNotes
         FROM events e
         LEFT JOIN units u ON u.id = e.unit_id
         LEFT JOIN projects p ON p.id = e.project_id
         LEFT JOIN users ou ON ou.id = e.owner_id
         ORDER BY e.event_date ASC`,
      ),
      dbClient.query<any>(
        `SELECT id, title, funder_name AS funderName, program_category AS programCategory,
                official_url AS officialUrl, deadline_date AS deadlineDate,
                eligibility_status AS eligibilityStatus, application_status AS applicationStatus,
                currency, budget_max AS budgetMax
         FROM funding_opportunities ORDER BY deadline_date IS NULL, deadline_date ASC, id DESC`,
      ),
      dbClient.query<any>(
        `SELECT id, unit_id AS unitId, title, category, deadline, status, submission_count AS submissionCount, summary
         FROM artistic_open_calls ORDER BY id DESC`,
      ),
      dbClient.query<any>(
        `SELECT id, title, season_tag AS seasonTag, stage_index AS stageIndex, stage_key AS stageKey,
                lead_unit_id AS leadUnitId, target_concert_date AS targetConcertDate,
                accessibility_verified AS accessibilityVerified, notes
         FROM production_lifecycle_items ORDER BY id DESC`,
      ),
      dbClient.query<any>(
        'SELECT id, entity_type AS entityType, entity_id AS entityId, title, drive_url AS driveUrl FROM entity_drive_links',
      ),
      canSeeComms
        ? dbClient.query<any>(
            `SELECT c.id, c.title, c.channel, c.stage, c.scheduled_for AS scheduledFor,
                    c.project_id AS projectId, c.event_id AS eventId,
                    c.owner_id AS ownerId, u.full_name AS ownerName, c.approval_status AS approvalStatus
             FROM comm_content_items c
             LEFT JOIN users u ON u.id = c.owner_id
             WHERE c.project_id IS NOT NULL OR c.event_id IS NOT NULL`,
          )
        : Promise.resolve([]),
      dbClient.query<any>(
        `SELECT r.id, r.code, r.title, r.status, r.request_type AS requestType, r.priority,
                r.requester_unit_id AS requesterUnitId, ru.name AS requesterUnitName,
                r.target_unit_id AS targetUnitId, tu.name AS targetUnitName,
                r.project_id AS projectId, r.event_id AS eventId,
                r.requester_id AS requesterId, reqU.full_name AS requesterName,
                r.assignee_id AS assigneeId, asgU.full_name AS assigneeName,
                r.due_date AS dueDate, r.response_note AS responseNote
         FROM cross_unit_requests r
         LEFT JOIN units ru ON ru.id = r.requester_unit_id
         JOIN units tu ON tu.id = r.target_unit_id
         JOIN users reqU ON reqU.id = r.requester_id
         LEFT JOIN users asgU ON asgU.id = r.assignee_id`,
      ),
      dbClient.query<any>(
        `SELECT m.id, m.title, m.meeting_type AS meetingType, m.unit_id AS unitId,
                m.scheduled_at AS scheduledAt, m.status, m.created_by AS createdBy
         FROM board_meetings m`,
      ),
    ]);

    const authorizedTasks = allTasks.filter((t) =>
      canAccessTask(authz, {
        unitId: t.unitId !== null ? Number(t.unitId) : null,
        creatorId: Number(t.creatorId),
        assigneeId: t.assigneeId !== null ? Number(t.assigneeId) : null,
        isCrossUnit: Boolean(t.isCrossUnit),
      }),
    );

    const authorizedMeetingsById = new Map<number, any>();
    for (const m of rawMeetings) {
      if (
        canAccessMeeting(authz, {
          meetingType: m.meetingType,
          unitId: m.unitId !== null ? Number(m.unitId) : null,
          createdBy: Number(m.createdBy),
        })
      ) {
        authorizedMeetingsById.set(Number(m.id), {
          id: Number(m.id),
          title: m.title,
          meetingType: m.meetingType,
          scheduledAt: m.scheduledAt,
          status: m.status,
        });
      }
    }

    const authorizedRequests = rawCrossUnitReqs.filter(
      (r) =>
        isExecutive(req.user!) ||
        Number(r.requesterId) === req.user!.id ||
        (r.assigneeId !== null && Number(r.assigneeId) === req.user!.id) ||
        canAccessUnitWorkspace(authz, Number(r.targetUnitId)) ||
        (r.requesterUnitId !== null && canAccessUnitWorkspace(authz, Number(r.requesterUnitId))),
    );

    const visibleProjects = rawProjects
      .filter((p) => isExecutive(req.user!) || !p.unitId || req.user!.globalRole === 'member' || canAccessUnitWorkspace(authz, Number(p.unitId)))
      .map((p) => {
        const pid = Number(p.id);
        const ms = rawMilestones.filter((m) => Number(m.projectId) === pid);
        const ups = rawProjectUpdates.filter((u) => Number(u.projectId) === pid);
        const linkedEvents = rawEvents
          .filter((e) => e.projectId !== null && Number(e.projectId) === pid)
          .map((e) => ({
            id: Number(e.id),
            title: e.title,
            eventDate: e.eventDate,
            venue: e.venue,
            status: e.status,
            unitName: e.unitName,
          }));
        const linkedEventIds = new Set(linkedEvents.map((e) => e.id));

        const linkedTasks = authorizedTasks
          .filter((t) => t.projectId !== null && t.projectId !== undefined && Number(t.projectId) === pid)
          .map((t) => ({
            id: Number(t.id),
            code: t.code,
            title: t.title,
            status: t.status,
            priority: t.priority,
            unitName: t.unitName || null,
            assigneeId: t.assigneeId !== null ? Number(t.assigneeId) : null,
            assigneeName: t.assigneeName || null,
            dueDate: t.dueDate || null,
            meetingId: t.meetingId !== null ? Number(t.meetingId) : null,
            eventId: t.eventId !== null ? Number(t.eventId) : null,
          }));

        const linkedMeetingIds = Array.from(
          new Set(linkedTasks.map((t) => t.meetingId).filter((mid): mid is number => mid !== null)),
        );
        const linkedMeetings = linkedMeetingIds
          .map((mid) => authorizedMeetingsById.get(mid))
          .filter(Boolean);

        const linkedComms = rawComms
          .filter(
            (c) =>
              (c.projectId !== null && Number(c.projectId) === pid) ||
              (c.eventId !== null && linkedEventIds.has(Number(c.eventId))),
          )
          .map((c) => ({ ...c, id: Number(c.id) }));

        const linkedRequests = authorizedRequests
          .filter(
            (r) =>
              (r.projectId !== null && Number(r.projectId) === pid) ||
              (r.eventId !== null && linkedEventIds.has(Number(r.eventId))),
          )
          .map((r) => ({ ...r, id: Number(r.id) }));

        const involvedUnitNames = Array.from(
          new Set(
            [
              p.unitName,
              ...linkedEvents.map((e) => e.unitName),
              ...linkedTasks.map((t) => t.unitName),
              ...linkedRequests.map((r) => r.targetUnitName),
            ].filter(Boolean),
          ),
        );

        const calc = computeWorkProgress({ milestones: ms, linkedTasks });
        return {
          ...p,
          id: pid,
          progressPct: calc.progressPct,
          completedCount: calc.completedCount,
          totalCount: calc.totalCount,
          milestones: ms,
          updates: ups,
          tasks: linkedTasks,
          events: linkedEvents,
          meetings: linkedMeetings,
          commsItems: linkedComms,
          crossUnitRequests: linkedRequests,
          involvedUnits: involvedUnitNames,
          openTaskCount: linkedTasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled').length,
          driveLinkCount: driveLinks.filter((d) => d.entityType === 'project' && Number(d.entityId) === pid).length,
        };
      });

    const enrichedEvents = rawEvents.map((e) => {
      const eid = Number(e.id);
      const exactTitle = String(e.title || '').trim().toLowerCase();
      const linkedTasks = authorizedTasks
        .filter(
          (t) =>
            (t.eventId !== null && Number(t.eventId) === eid) ||
            (t.eventId === null && t.eventName && String(t.eventName).trim().toLowerCase() === exactTitle),
        )
        .map((t) => ({
          id: Number(t.id),
          code: t.code,
          title: t.title,
          status: t.status,
          priority: t.priority,
          assigneeName: t.assigneeName || null,
          dueDate: t.dueDate || null,
          dueDateLocked: Boolean(t.dueDateLocked),
        }));
      const linkedComms = rawComms
        .filter((c) => c.eventId !== null && Number(c.eventId) === eid)
        .map((c) => ({ ...c, id: Number(c.id) }));
      const linkedRequests = authorizedRequests
        .filter((r) => r.eventId !== null && Number(r.eventId) === eid)
        .map((r) => ({ ...r, id: Number(r.id) }));
      const calc = computeWorkProgress({ linkedTasks });
      return {
        ...e,
        id: eid,
        projectId: e.projectId !== null && e.projectId !== undefined ? Number(e.projectId) : null,
        ownerId: e.ownerId !== null && e.ownerId !== undefined ? Number(e.ownerId) : null,
        progressPct: calc.progressPct,
        completedCount: calc.completedCount,
        totalCount: calc.totalCount,
        linkedTasks,
        linkedComms,
        linkedRequests,
        driveLinkCount: driveLinks.filter((d) => d.entityType === 'event' && Number(d.entityId) === eid).length,
      };
    });

    return res.json({
      projects: visibleProjects,
      events: enrichedEvents,
      funding: rawFunding.map((f) => ({ ...f, id: Number(f.id) })),
      openCalls: rawOpenCalls.map((o) => ({ ...o, id: Number(o.id) })),
      productions: rawProductions.map((p) => ({
        ...p,
        id: Number(p.id),
        progressPct: Math.min(100, Math.round((Number(p.stageIndex || 1) / 8) * 100)),
      })),
    });
  });

  // ============================================================================
  // SURVEYS & AVAILABILITY POLLS
  // ============================================================================
  router.get('/surveys', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const user = req.user!;
    const rows = await dbClient.query<any>(
      `SELECT s.id, s.title, s.description, s.audience_type AS audienceType,
              s.unit_id AS unitId, u.name AS unitName, s.is_anonymous AS isAnonymous,
              s.status, s.closes_at AS closesAt, s.created_by AS createdBy,
              cu.full_name AS creatorName, s.created_at AS createdAt,
              (SELECT COUNT(*) FROM survey_responses sr WHERE sr.survey_id = s.id) AS responseCount
       FROM surveys s
       LEFT JOIN units u ON u.id = s.unit_id
       JOIN users cu ON cu.id = s.created_by
       ORDER BY s.created_at DESC`,
    );

    const myHash = hashToken(`survey-user-${user.id}`);

    const filtered = rows.filter((s) => {
      if (isExecutive(user) || Number(s.createdBy) === user.id || s.audienceType === 'organization') return true;
      if (s.audienceType === 'unit' && s.unitId) return canAccessUnitWorkspace(authz, Number(s.unitId));
      if (s.audienceType === 'ensemble') return authz.ensembleAssignments.length > 0 || user.globalRole === 'ensemble_only';
      if (s.audienceType === 'executive_board') return authz.snapshot.activeCoordinators.some((c) => c.userId === user.id);
      return false;
    });

    const visible = await Promise.all(
      filtered.map(async (s) => {
        const sid = Number(s.id);
        const [rawQuestions, respRow] = await Promise.all([
          dbClient.query<any>(
            `SELECT id, prompt, question_type AS questionType, options_json AS optionsJson, required, sort_order AS sortOrder
             FROM survey_questions WHERE survey_id = ? ORDER BY sort_order ASC, id ASC`,
            [sid],
          ),
          dbClient.get(
            'SELECT id FROM survey_responses WHERE survey_id = ? AND (respondent_id = ? OR respondent_hash = ?) LIMIT 1',
            [sid, user.id, myHash],
          ),
        ]);

        const questions = rawQuestions.map((q) => ({
          ...q,
          options: safeJsonParse<string[]>(q.optionsJson, []),
          required: Boolean(q.required),
        }));

        return {
          ...s,
          responseCount: Number(s.responseCount || 0),
          isAnonymous: Boolean(s.isAnonymous),
          questions,
          hasResponded: Boolean(respRow),
        };
      }),
    );

    res.json({ surveys: visible });
  });

  router.post('/surveys', requireAuth, async (req: AuthedRequest, res) => {
    const { title, description, audienceType, unitId, isAnonymous, closesAt, questions } = req.body ?? {};
    if (!title || !Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({ error: 'Anket başlığı ve en az bir soru zorunludur.' });
    }
    const canCreate =
      isExecutive(req.user!) ||
      req.authz!.snapshot.activeCoordinators.some((c) => c.userId === req.user!.id);
    if (!canCreate) {
      return res.status(403).json({ error: 'Anket oluşturma yetkisi Yürütme ve Birim Koordinatörlerine aittir.' });
    }

    const surveyId = await dbClient.transaction(async (tx) => {
      const ins = await tx.run(
        `INSERT INTO surveys (title, description, audience_type, unit_id, is_anonymous, status, closes_at, created_by)
         VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
        [
          String(title).trim(),
          String(description || '').trim(),
          audienceType || 'organization',
          unitId ? Number(unitId) : null,
          isAnonymous ? 1 : 0,
          closesAt || null,
          req.user!.id,
        ],
      );
      const createdId = Number(ins.lastInsertRowid);
      for (let idx = 0; idx < questions.length; idx++) {
        const q = questions[idx];
        if (!q?.prompt) continue;
        await tx.run(
          `INSERT INTO survey_questions (survey_id, prompt, question_type, options_json, required, sort_order)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            createdId,
            String(q.prompt).trim(),
            q.questionType || 'single_choice',
            JSON.stringify(Array.isArray(q.options) ? q.options : []),
            q.required === false ? 0 : 1,
            idx + 1,
          ],
        );
      }
      return createdId;
    });

    await writeAuditLogAsync(req.user!, 'survey_created', 'survey', surveyId, { title, isAnonymous: Boolean(isAnonymous) });
    res.status(201).json({ id: surveyId });
  });

  router.post('/surveys/:id/responses', requireAuth, async (req: AuthedRequest, res) => {
    const surveyId = Number(req.params.id);
    const survey = await dbClient.get<{ id: number; isAnonymous: number; status: string }>(
      'SELECT id, is_anonymous AS isAnonymous, status FROM surveys WHERE id = ?',
      [surveyId],
    );
    if (!survey || survey.status !== 'active') {
      return res.status(404).json({ error: 'Aktif anket bulunamadı.' });
    }

    const respondentHash = hashToken(`survey-user-${req.user!.id}`);
    const already = await dbClient.get(
      'SELECT id FROM survey_responses WHERE survey_id = ? AND (respondent_id = ? OR respondent_hash = ?)',
      [surveyId, req.user!.id, respondentHash],
    );
    if (already) {
      return res.status(409).json({ error: 'Bu anketi zaten yanıtladınız.' });
    }

    await dbClient.run(
      `INSERT INTO survey_responses (survey_id, respondent_id, respondent_hash, answers_json)
       VALUES (?, ?, ?, ?)`,
      [
        surveyId,
        survey.isAnonymous ? null : req.user!.id,
        respondentHash,
        JSON.stringify(req.body?.answers || {}),
      ],
    );

    res.status(201).json({ ok: true });
  });

  router.get('/surveys/:id/results', requireAuth, async (req: AuthedRequest, res) => {
    const surveyId = Number(req.params.id);
    const survey = await dbClient.get<{ id: number; title: string; isAnonymous: number; createdBy: number; unitId: number | null }>(
      'SELECT id, title, is_anonymous AS isAnonymous, created_by AS createdBy, unit_id AS unitId FROM surveys WHERE id = ?',
      [surveyId],
    );
    if (!survey) return res.status(404).json({ error: 'Anket bulunamadı.' });

    const canViewResults =
      isExecutive(req.user!) ||
      Number(survey.createdBy) === req.user!.id ||
      (survey.unitId !== null && isUnitCoordinator(req.user!.id, Number(survey.unitId), req.authz!.snapshot));
    if (!canViewResults) {
      return res.status(403).json({ error: 'Anket sonuç analizi yalnızca anket sahibi, Birim Koordinatörü ve Yürütme tarafından görüntülenebilir.' });
    }

    const [rawQuestions, responses] = await Promise.all([
      dbClient.query<any>(
        'SELECT id, prompt, question_type AS questionType, options_json AS optionsJson FROM survey_questions WHERE survey_id = ? ORDER BY sort_order ASC',
        [surveyId],
      ),
      dbClient.query<any>(
        `SELECT r.id, r.respondent_id AS respondentId, u.full_name AS respondentName,
                r.answers_json AS answersJson, r.submitted_at AS submittedAt
         FROM survey_responses r
         LEFT JOIN users u ON u.id = r.respondent_id
         WHERE r.survey_id = ?
         ORDER BY r.submitted_at DESC`,
        [surveyId],
      ),
    ]);

    const questions = rawQuestions.map((q) => ({ ...q, options: safeJsonParse<string[]>(q.optionsJson, []) }));

    const parsedResponses = responses.map((r) => ({
      id: Number(r.id),
      respondentName: survey.isAnonymous ? 'Anonim Yanıt' : r.respondentName || 'Üye',
      answers: safeJsonParse<Record<string, unknown>>(r.answersJson, {}),
      submittedAt: r.submittedAt,
    }));

    const analytics = questions.map((q) => {
      const counts: Record<string, number> = {};
      const textAnswers: string[] = [];
      for (const resp of parsedResponses) {
        const val = resp.answers[String(q.id)];
        if (Array.isArray(val)) {
          val.forEach((v) => {
            counts[String(v)] = (counts[String(v)] || 0) + 1;
          });
        } else if (val !== undefined && val !== null && String(val).trim() !== '') {
          if (q.questionType === 'text') {
            textAnswers.push(String(val).trim());
          } else {
            counts[String(val)] = (counts[String(val)] || 0) + 1;
          }
        }
      }
      return {
        questionId: Number(q.id),
        prompt: q.prompt,
        questionType: q.questionType,
        counts,
        textAnswers,
      };
    });

    res.json({
      survey: { id: Number(survey.id), title: survey.title, isAnonymous: Boolean(survey.isAnonymous) },
      totalResponses: parsedResponses.length,
      analytics,
      responses: parsedResponses,
    });
  });

  router.get('/surveys/:id/export.csv', requireAuth, async (req: AuthedRequest, res) => {
    const surveyId = Number(req.params.id);
    const survey = await dbClient.get<{ id: number; title: string; isAnonymous: number; createdBy: number; unitId: number | null }>(
      'SELECT id, title, is_anonymous AS isAnonymous, created_by AS createdBy, unit_id AS unitId FROM surveys WHERE id = ?',
      [surveyId],
    );
    if (!survey) return res.status(404).json({ error: 'Anket bulunamadı.' });

    const canExport =
      isExecutive(req.user!) ||
      Number(survey.createdBy) === req.user!.id ||
      (survey.unitId !== null && isUnitCoordinator(req.user!.id, Number(survey.unitId), req.authz!.snapshot));
    if (!canExport) return res.status(403).json({ error: 'CSV dışa aktarma yetkiniz yok.' });

    const [questions, responses] = await Promise.all([
      dbClient.query<{ id: number; prompt: string }>(
        'SELECT id, prompt FROM survey_questions WHERE survey_id = ? ORDER BY sort_order ASC',
        [surveyId],
      ),
      dbClient.query<any>(
        `SELECT r.submitted_at AS submittedAt, u.full_name AS respondentName, r.answers_json AS answersJson
         FROM survey_responses r LEFT JOIN users u ON u.id = r.respondent_id WHERE r.survey_id = ?`,
        [surveyId],
      ),
    ]);

    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Tarih', 'Katılımcı', ...questions.map((q) => q.prompt)].map(esc).join(',');
    const lines = responses.map((r) => {
      const ans = safeJsonParse<Record<string, unknown>>(r.answersJson, {});
      return [
        r.submittedAt,
        survey.isAnonymous ? 'Anonim' : r.respondentName || 'Üye',
        ...questions.map((q) => {
          const val = ans[String(q.id)];
          return Array.isArray(val) ? val.join(' | ') : val ?? '';
        }),
      ]
        .map(esc)
        .join(',');
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="cmp-anket-${surveyId}.csv"`);
    res.send(`\uFEFF${[header, ...lines].join('\n')}`);
  });

  // ============================================================================
  // UNIT-SPECIFIC SPECIALIZED MODULES (Comms Content Studio, HR Confidential, Art)
  // ============================================================================

  // 1. Kurumsal İletişim — Content Studio (Stage 2D: Project/Event Links + Comms Coordinator Approval)
  router.get('/unit-modules/comms/content', requireAuth, async (req: AuthedRequest, res) => {
    const commsId = await getUnitIdBySlugAsync('kurumsal-iletisim');
    if (!commsId || !canAccessUnitWorkspace(req.authz!, commsId)) {
      return res.status(403).json({ error: 'İçerik Stüdyosu yalnızca Kurumsal İletişim birimi ve Yürütme tarafından görüntülenebilir.' });
    }
    const items = await dbClient.query<any>(
      `SELECT c.id, c.unit_id AS unitId, c.title, c.channel, c.stage,
              c.scheduled_for AS scheduledFor, c.campaign_name AS campaignName,
              c.copy_text AS copyText, c.owner_id AS ownerId, u.full_name AS ownerName,
              c.project_id AS projectId, p.title AS projectTitle,
              c.event_id AS eventId, e.title AS eventTitle,
              c.request_id AS requestId,
              COALESCE(c.approval_status, 'not_required') AS approvalStatus,
              c.approver_id AS approverId, apu.full_name AS approverName,
              c.approved_at AS approvedAt, c.created_at AS createdAt
       FROM comm_content_items c
       LEFT JOIN users u ON u.id = c.owner_id
       LEFT JOIN projects p ON p.id = c.project_id
       LEFT JOIN events e ON e.id = c.event_id
       LEFT JOIN users apu ON apu.id = c.approver_id
       WHERE c.unit_id = ?
       ORDER BY c.created_at DESC`,
      [commsId],
    );
    const hasActiveCommsCoord = req.authz!.snapshot.activeCoordinators.some((c) => c.unitId === commsId);
    const canApproveContent =
      isUnitCoordinator(req.user!.id, commsId, req.authz!.snapshot) ||
      (isExecutive(req.user!) && !hasActiveCommsCoord);

    res.json({
      items: items.map((c) => ({
        ...c,
        id: Number(c.id),
        projectId: c.projectId !== null && c.projectId !== undefined ? Number(c.projectId) : null,
        eventId: c.eventId !== null && c.eventId !== undefined ? Number(c.eventId) : null,
        requestId: c.requestId !== null && c.requestId !== undefined ? Number(c.requestId) : null,
        ownerId: c.ownerId !== null && c.ownerId !== undefined ? Number(c.ownerId) : null,
      })),
      canApproveContent,
    });
  });

  router.post('/unit-modules/comms/content', requireAuth, async (req: AuthedRequest, res) => {
    const commsId = await getUnitIdBySlugAsync('kurumsal-iletisim');
    if (!commsId || !canAccessUnitWorkspace(req.authz!, commsId)) {
      return res.status(403).json({ error: 'İçerik oluşturma yetkiniz bulunmamaktadır.' });
    }
    const { title, channel, stage, scheduledFor, campaignName, copyText, ownerId, projectId, eventId } = req.body ?? {};
    if (!title) return res.status(400).json({ error: 'İçerik başlığı zorunludur.' });

    const validStages = ['idea', 'draft', 'review', 'approved', 'scheduled', 'published'];
    const safeStage = stage === 'requested' || stage === 'drafting' ? (stage === 'drafting' ? 'draft' : 'idea') : validStages.includes(stage) ? stage : 'idea';
    const resolvedOwnerId = ownerId ? Number(ownerId) : req.user!.id;
    const resolvedProjectId = projectId ? Number(projectId) : null;
    const resolvedEventId = eventId ? Number(eventId) : null;

    const ins = await dbClient.run(
      `INSERT INTO comm_content_items (
         unit_id, title, channel, stage, scheduled_for, campaign_name, copy_text,
         owner_id, project_id, event_id, approval_status, created_by
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [
        commsId,
        String(title).trim(),
        channel || 'instagram',
        safeStage,
        scheduledFor || null,
        String(campaignName || '').trim(),
        String(copyText || '').trim(),
        resolvedOwnerId,
        resolvedProjectId,
        resolvedEventId,
        req.user!.id,
      ],
    );
    const contentId = Number(ins.lastInsertRowid);

    if (resolvedOwnerId !== req.user!.id) {
      await createDedupedNotificationAsync({
        userId: resolvedOwnerId,
        category: 'comms',
        title: `İçerik görevi atandı: ${String(title).trim()}`,
        message: scheduledFor ? `Planlanan yayın tarihi: ${String(scheduledFor).slice(0, 10)}` : 'Kurumsal İletişim İçerik Stüdyosu',
        linkPath: '/units/kurumsal-iletisim',
        dedupeKey: `comms:owner:${contentId}:u${resolvedOwnerId}`,
      });
    }

    res.status(201).json({ id: contentId, projectId: resolvedProjectId, eventId: resolvedEventId });
  });

  router.patch('/unit-modules/comms/content/:id', requireAuth, async (req: AuthedRequest, res) => {
    const commsId = await getUnitIdBySlugAsync('kurumsal-iletisim');
    if (!commsId || !canAccessUnitWorkspace(req.authz!, commsId)) {
      return res.status(403).json({ error: 'İçerik güncelleme yetkiniz bulunmamaktadır.' });
    }
    const contentId = Number(req.params.id);
    const existing = await dbClient.get<any>(
      'SELECT id, title, owner_id AS ownerId, approval_status AS approvalStatus FROM comm_content_items WHERE id = ? AND unit_id = ?',
      [contentId, commsId],
    );
    if (!existing) return res.status(404).json({ error: 'İçerik kaydı bulunamadı.' });

    const { stage, scheduledFor, copyText, ownerId, projectId, eventId, channel } = req.body ?? {};
    const validStages = ['idea', 'draft', 'review', 'approved', 'scheduled', 'published'];
    const normalizedStage =
      stage === 'drafting'
        ? 'draft'
        : stage === 'requested'
          ? 'idea'
          : stage && validStages.includes(stage)
            ? stage
            : null;

    await dbClient.run(
      `UPDATE comm_content_items
       SET stage = COALESCE(?, stage),
           channel = COALESCE(?, channel),
           scheduled_for = CASE WHEN ? = 1 THEN ? ELSE scheduled_for END,
           copy_text = COALESCE(?, copy_text),
           owner_id = CASE WHEN ? = 1 THEN ? ELSE owner_id END,
           project_id = CASE WHEN ? = 1 THEN ? ELSE project_id END,
           event_id = CASE WHEN ? = 1 THEN ? ELSE event_id END
       WHERE id = ? AND unit_id = ?`,
      [
        normalizedStage,
        channel || null,
        scheduledFor !== undefined ? 1 : 0,
        scheduledFor || null,
        copyText !== undefined ? String(copyText) : null,
        ownerId !== undefined ? 1 : 0,
        ownerId ? Number(ownerId) : null,
        projectId !== undefined ? 1 : 0,
        projectId ? Number(projectId) : null,
        eventId !== undefined ? 1 : 0,
        eventId ? Number(eventId) : null,
        contentId,
        commsId,
      ],
    );

    const nextOwnerId = ownerId ? Number(ownerId) : null;
    if (nextOwnerId && nextOwnerId !== Number(existing.ownerId) && nextOwnerId !== req.user!.id) {
      await createDedupedNotificationAsync({
        userId: nextOwnerId,
        category: 'comms',
        title: `İçerik sorumluluğu size atandı: ${existing.title}`,
        message: 'Kurumsal İletişim İçerik Stüdyosu üzerinden ilerleyebilirsiniz.',
        linkPath: '/units/kurumsal-iletisim',
        dedupeKey: `comms:reassign:${contentId}:u${nextOwnerId}`,
      });
    }

    res.json({ ok: true });
  });

  // Institutional Content Approval: Comms Coordinator (NOT defaulting to GAD when a Comms Coordinator is active)
  router.post('/unit-modules/comms/content/:id/approve', requireAuth, async (req: AuthedRequest, res) => {
    const commsId = await getUnitIdBySlugAsync('kurumsal-iletisim');
    if (!commsId) return res.status(404).json({ error: 'Kurumsal İletişim birimi bulunamadı.' });
    const hasActiveCommsCoord = req.authz!.snapshot.activeCoordinators.some((c) => c.unitId === commsId);
    const canApprove =
      isUnitCoordinator(req.user!.id, commsId, req.authz!.snapshot) ||
      (isExecutive(req.user!) && !hasActiveCommsCoord);
    if (!canApprove) {
      return res.status(403).json({
        error:
          'İçerik yayın onayı yalnızca Kurumsal İletişim Koordinatörü tarafından verilebilir (koordinatör atanmamışsa Yürütme onaylayabilir).',
      });
    }

    const contentId = Number(req.params.id);
    const existing = await dbClient.get<any>(
      'SELECT id, title, owner_id AS ownerId, scheduled_for AS scheduledFor FROM comm_content_items WHERE id = ? AND unit_id = ?',
      [contentId, commsId],
    );
    if (!existing) return res.status(404).json({ error: 'İçerik kaydı bulunamadı.' });

    const nextStage = existing.scheduledFor ? 'scheduled' : 'approved';
    await dbClient.run(
      `UPDATE comm_content_items
       SET approval_status = 'approved',
           stage = ?,
           approver_id = ?,
           approved_at = ?
       WHERE id = ? AND unit_id = ?`,
      [nextStage, req.user!.id, utcNowSql(), contentId, commsId],
    );

    if (existing.ownerId && Number(existing.ownerId) !== req.user!.id) {
      await createDedupedNotificationAsync({
        userId: Number(existing.ownerId),
        category: 'comms',
        title: `İçerik onaylandı: ${existing.title}`,
        message: `${req.user!.fullName} tarafından onaylandı (${nextStage === 'scheduled' ? 'Yayına Planlandı' : 'Onaylandı'}).`,
        linkPath: '/units/kurumsal-iletisim',
        dedupeKey: `comms:approved:${contentId}`,
      });
    }

    await writeAuditLogAsync(req.user!, 'comms_content_approved', 'comm_content', contentId, { nextStage });
    res.json({ ok: true, approvalStatus: 'approved', stage: nextStage });
  });

  // 2. İnsan Kaynakları — Strictly Confidential Volunteer Applications & Onboarding
  router.get('/unit-modules/hr/applications', requireAuth, async (req: AuthedRequest, res) => {
    if (!canAccessHrRecords(req.authz!)) {
      return res.status(403).json({
        error: 'Gönüllü başvuru kayıtları KVKK gereği yalnızca İnsan Kaynakları Koordinatörlüğü ve Yürütme tarafından görüntülenebilir.',
      });
    }
    const rows = await dbClient.query<any>(
      `SELECT h.id, h.unit_id AS unitId, h.applicant_name AS applicantName, h.applicant_email AS applicantEmail,
              h.target_unit_slug AS targetUnitSlug, h.role_interest AS roleInterest, h.stage,
              h.skills_json AS skillsJson, h.kvkk_consent AS kvkkConsent,
              h.onboarding_checklist_json AS checklistJson, h.notes,
              h.assigned_to AS assignedTo, u.full_name AS assignedName,
              h.onboarded_user_id AS onboardedUserId, h.onboarded_at AS onboardedAt,
              h.decision_notes AS decisionNotes, h.created_at AS createdAt
       FROM hr_applications h
       LEFT JOIN users u ON u.id = h.assigned_to
       ORDER BY h.created_at DESC`,
    );

    res.json({
      applications: rows.map((r) => ({
        ...r,
        id: Number(r.id),
        assignedTo: r.assignedTo !== null && r.assignedTo !== undefined ? Number(r.assignedTo) : null,
        assignedName: r.assignedName || null,
        onboardedUserId: r.onboardedUserId !== null && r.onboardedUserId !== undefined ? Number(r.onboardedUserId) : null,
        onboardedAt: r.onboardedAt || null,
        decisionNotes: r.decisionNotes || '',
        skills: safeJsonParse<string[]>(r.skillsJson, []),
        kvkkConsent: Boolean(r.kvkkConsent),
        onboardingChecklist: safeJsonParse<{ label: string; done: boolean }[]>(r.checklistJson, []),
      })),
    });
  });

  router.post('/unit-modules/hr/applications', requireAuth, async (req: AuthedRequest, res) => {
    if (!canAccessHrRecords(req.authz!)) {
      return res.status(403).json({ error: 'İK başvuru kaydı ekleme yetkiniz bulunmamaktadır.' });
    }
    const hrId = await getUnitIdBySlugAsync('insan-kaynaklari');
    if (!hrId) return res.status(404).json({ error: 'İK birimi bulunamadı.' });

    const { applicantName, applicantEmail, targetUnitSlug, roleInterest, skills, notes } = req.body ?? {};
    if (!applicantName) return res.status(400).json({ error: 'Başvuran adı zorunludur.' });

    const defaultChecklist = [
      { label: 'KVKK aydınlatma onayı alındı', done: true },
      { label: 'İlk değerlendirme görüşmesi yapıldı', done: false },
      { label: 'Birim koordinatörü onayı ve ÇMP Core daveti', done: false },
    ];

    const ins = await dbClient.run(
      `INSERT INTO hr_applications (unit_id, applicant_name, applicant_email, target_unit_slug, role_interest, stage, skills_json, kvkk_consent, onboarding_checklist_json, notes, created_by)
       VALUES (?, ?, ?, ?, ?, 'received', ?, 1, ?, ?, ?)`,
      [
        hrId,
        String(applicantName).trim(),
        String(applicantEmail || '').trim(),
        String(targetUnitSlug || '').trim(),
        String(roleInterest || '').trim(),
        JSON.stringify(Array.isArray(skills) ? skills : []),
        JSON.stringify(defaultChecklist),
        String(notes || '').trim(),
        req.user!.id,
      ],
    );
    const appId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'hr_application_created', 'hr_application', appId, { targetUnitSlug });
    res.status(201).json({ id: appId });
  });

  router.patch('/unit-modules/hr/applications/:id', requireAuth, async (req: AuthedRequest, res) => {
    if (!canAccessHrRecords(req.authz!)) {
      return res.status(403).json({ error: 'İK başvuru kaydı güncelleme yetkiniz bulunmamaktadır.' });
    }
    const appId = Number(req.params.id);
    const { stage, onboardingChecklist, notes, assignedTo, decisionNotes } = req.body ?? {};
    await dbClient.run(
      `UPDATE hr_applications
       SET stage = COALESCE(?, stage),
           onboarding_checklist_json = COALESCE(?, onboarding_checklist_json),
           notes = COALESCE(?, notes),
           assigned_to = CASE WHEN ? = 1 THEN ? ELSE assigned_to END,
           decision_notes = COALESCE(?, decision_notes)
       WHERE id = ?`,
      [
        stage || null,
        Array.isArray(onboardingChecklist) ? JSON.stringify(onboardingChecklist) : null,
        notes !== undefined ? String(notes) : null,
        assignedTo !== undefined ? 1 : 0,
        assignedTo ? Number(assignedTo) : null,
        decisionNotes !== undefined ? String(decisionNotes) : null,
        appId,
      ],
    );
    await writeAuditLogAsync(req.user!, 'hr_application_updated', 'hr_application', appId, {
      stage: stage || undefined,
      assignedTo: assignedTo !== undefined ? (assignedTo ? Number(assignedTo) : null) : undefined,
    });
    res.json({ ok: true });
  });

  // Stage 2D: 1-Click Volunteer Acceptance -> Unit Assignment -> Onboarding Tasks (Zero HR PII Leakage)
  router.post('/unit-modules/hr/applications/:id/onboard', requireAuth, async (req: AuthedRequest, res) => {
    if (!canAccessHrRecords(req.authz!)) {
      return res.status(403).json({ error: 'Gönüllü kabul ve oryantasyon işlemi yalnızca yetkili İK ekibine aittir.' });
    }
    const appId = Number(req.params.id);
    const appRow = await dbClient.get<any>('SELECT * FROM hr_applications WHERE id = ?', [appId]);
    if (!appRow) return res.status(404).json({ error: 'Başvuru kaydı bulunamadı.' });
    if (appRow.onboarded_user_id) {
      return res.status(200).json({
        ok: true,
        alreadyOnboarded: true,
        userId: Number(appRow.onboarded_user_id),
        accountCreated: false,
        unitSlug: appRow.target_unit_slug || null,
        createdTasks: [],
      });
    }

    const { targetUnitId, targetUnitSlug, createOnboardingTasks = true } = req.body ?? {};
    let unitRow: { id: number; name: string; slug: string } | undefined;
    if (targetUnitId) {
      unitRow = await dbClient.get<{ id: number; name: string; slug: string }>(
        'SELECT id, name, slug FROM units WHERE id = ?',
        [Number(targetUnitId)],
      );
    } else {
      const slug = String(targetUnitSlug || appRow.target_unit_slug || '').trim();
      if (slug) {
        unitRow = await dbClient.get<{ id: number; name: string; slug: string }>(
          'SELECT id, name, slug FROM units WHERE slug = ?',
          [slug],
        );
      }
    }
    if (!unitRow) {
      return res.status(400).json({ error: 'Oryantasyon için geçerli bir hedef birim seçilmelidir.' });
    }

    const email = String(appRow.applicant_email || '').trim().toLowerCase();
    if (!email || !isValidEmail(email)) {
      return res.status(400).json({ error: 'Hesap ve birim ataması için geçerli bir başvuru e-posta adresi gereklidir.' });
    }

    let userId: number;
    let accountCreated = false;
    const existingUser = await dbClient.get<{ id: number }>('SELECT id FROM users WHERE LOWER(email) = ?', [email]);
    if (existingUser) {
      userId = Number(existingUser.id);
    } else {
      const tempPass = `Cmp!${generateOpaqueToken(12)}`;
      const insUser = await dbClient.run(
        `INSERT INTO users (email, full_name, password_hash, global_role, title, is_active, account_status, must_reset_password)
         VALUES (?, ?, ?, 'member', ?, 1, 'active', 1)`,
        [
          email,
          String(appRow.applicant_name).trim(),
          hashPassword(tempPass),
          String(appRow.role_interest || 'Gönüllü Ekip Üyesi').trim(),
        ],
      );
      userId = Number(insUser.lastInsertRowid);
      accountCreated = true;
    }

    // Assign to target unit idempotently
    const existingMem = await dbClient.get<{ id: number }>(
      'SELECT id FROM unit_memberships WHERE unit_id = ? AND user_id = ?',
      [Number(unitRow.id), userId],
    );
    if (!existingMem) {
      await dbClient.run(
        'INSERT INTO unit_memberships (unit_id, user_id, is_active) VALUES (?, ?, 1)',
        [Number(unitRow.id), userId],
      );
    } else {
      await dbClient.run('UPDATE unit_memberships SET is_active = 1 WHERE id = ?', [Number(existingMem.id)]);
    }

    // Create 2 standard onboarding tasks with ZERO HR PII or confidential notes
    const createdTasks: { id: number; code: string; title: string }[] = [];
    if (createOnboardingTasks) {
      const due7 = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
      const due14 = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
      const specs = [
        {
          title: `${unitRow.name} — Oryantasyon ve CMP OS İlk Kurulumu`,
          desc: 'Yeni ekip üyesi başlangıç adımları: profil güncelleme, birim bilgi bankası ve takvim incelemesi.',
          dueDate: due7,
        },
        {
          title: `${unitRow.name} — İlk Birim Toplantısı ve Görev Tanışma`,
          desc: 'Birim koordinatörü ile ilk çalışma planı ve görev akışı değerlendirmesi.',
          dueDate: due14,
        },
      ];
      const maxRow = await dbClient.get<{ m: number }>('SELECT COALESCE(MAX(id), 0) AS m FROM tasks');
      let seq = Number(maxRow?.m || 0) + 1;
      for (const spec of specs) {
        const code = buildTaskCode(seq++);
        const insTask = await dbClient.run(
          `INSERT INTO tasks (code, title, description, status, priority, unit_id, creator_id, assignee_id, due_date, is_cross_unit)
           VALUES (?, ?, ?, 'planned', 'normal', ?, ?, ?, ?, 0)`,
          [code, spec.title, spec.desc, Number(unitRow.id), req.user!.id, userId, spec.dueDate],
        );
        createdTasks.push({ id: Number(insTask.lastInsertRowid), code, title: spec.title });
      }
    }

    const updatedChecklist = [
      { label: 'KVKK aydınlatma onayı alındı', done: true },
      { label: 'İlk değerlendirme görüşmesi yapıldı', done: true },
      { label: `${unitRow.name} birimine atandı ve oryantasyon görevleri oluşturuldu`, done: true },
    ];
    await dbClient.run(
      `UPDATE hr_applications
       SET stage = 'onboarding',
           target_unit_slug = ?,
           onboarded_user_id = ?,
           onboarded_at = ?,
           onboarding_checklist_json = ?
       WHERE id = ?`,
      [unitRow.slug, userId, utcNowSql(), JSON.stringify(updatedChecklist), appId],
    );

    await createDedupedNotificationAsync({
      userId,
      category: 'onboarding',
      title: `${unitRow.name} birimine hoş geldiniz`,
      message: 'Oryantasyon görevleriniz Görevler ekranınızda hazırlandı.',
      linkPath: '/tasks',
      dedupeKey: `hr:onboard:welcome:${appId}:u${userId}`,
    });

    await notifyUnitLeadersAsync({
      unitId: Number(unitRow.id),
      excludeUserId: req.user!.id,
      category: 'onboarding',
      title: `Yeni ekip üyesi biriminize atandı: ${String(appRow.applicant_name).trim()}`,
      message: `${unitRow.name} için oryantasyon süreci başlatıldı.`,
      linkPath: `/units/${unitRow.slug}`,
      dedupePrefix: `hr:onboard:unit:${appId}`,
    });

    await writeAuditLogAsync(req.user!, 'hr_applicant_onboarded', 'hr_application', appId, {
      onboardedUserId: userId,
      accountCreated,
      unitId: Number(unitRow.id),
      onboardingTaskCount: createdTasks.length,
    });

    res.status(200).json({
      ok: true,
      userId,
      accountCreated,
      unitId: Number(unitRow.id),
      unitSlug: unitRow.slug,
      createdTasks,
    });
  });

  // 3. Sanat Koordinatörlüğü — Repertoire Archive & Open Calls
  router.get('/unit-modules/artistic/repertoire', requireAuth, async (req: AuthedRequest, res) => {
    const sanatId = await getUnitIdBySlugAsync('sanat');
    if (!sanatId || !canAccessUnitWorkspace(req.authz!, sanatId)) {
      return res.status(403).json({ error: 'Repertuvar arşivine yalnızca Sanat Koordinatörlüğü, Sanat Kurulu ve Yürütme erişebilir.' });
    }
    const items = await dbClient.query(
      `SELECT id, unit_id AS unitId, work_title AS workTitle, composer_name AS composerName,
              year_composed AS yearComposed, duration_min AS durationMin, instrumentation,
              season_tag AS seasonTag, review_status AS reviewStatus, notes, created_at AS createdAt
       FROM artistic_repertoire
       WHERE unit_id = ?
       ORDER BY created_at DESC`,
      [sanatId],
    );
    res.json({ items });
  });

  router.post('/unit-modules/artistic/repertoire', requireAuth, async (req: AuthedRequest, res) => {
    const sanatId = await getUnitIdBySlugAsync('sanat');
    if (!sanatId || !canAccessUnitWorkspace(req.authz!, sanatId)) {
      return res.status(403).json({ error: 'Repertuvar kaydı ekleme yetkiniz bulunmamaktadır.' });
    }
    const { workTitle, composerName, yearComposed, durationMin, instrumentation, seasonTag, reviewStatus, notes } = req.body ?? {};
    if (!workTitle || !composerName) return res.status(400).json({ error: 'Eser ve besteci adı zorunludur.' });

    const ins = await dbClient.run(
      `INSERT INTO artistic_repertoire (unit_id, work_title, composer_name, year_composed, duration_min, instrumentation, season_tag, review_status, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sanatId,
        String(workTitle).trim(),
        String(composerName).trim(),
        String(yearComposed || '').trim(),
        Number(durationMin) || 8,
        String(instrumentation || '').trim(),
        String(seasonTag || '2026–2027').trim(),
        reviewStatus || 'proposed',
        String(notes || '').trim(),
        req.user!.id,
      ],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.patch('/unit-modules/artistic/repertoire/:id', requireAuth, async (req: AuthedRequest, res) => {
    const sanatId = await getUnitIdBySlugAsync('sanat');
    if (!sanatId || !canAccessUnitWorkspace(req.authz!, sanatId)) {
      return res.status(403).json({ error: 'Repertuvar güncelleme yetkiniz bulunmamaktadır.' });
    }
    const { reviewStatus, notes } = req.body ?? {};
    await dbClient.run(
      'UPDATE artistic_repertoire SET review_status = COALESCE(?, review_status), notes = COALESCE(?, notes) WHERE id = ? AND unit_id = ?',
      [reviewStatus || null, notes !== undefined ? String(notes) : null, Number(req.params.id), sanatId],
    );
    res.json({ ok: true });
  });

  router.get('/unit-modules/artistic/open-calls', requireAuth, async (req: AuthedRequest, res) => {
    const sanatId = await getUnitIdBySlugAsync('sanat');
    if (!sanatId || !canAccessUnitWorkspace(req.authz!, sanatId)) {
      return res.status(403).json({ error: 'Açık çağrı yönetimine erişim yetkiniz bulunmamaktadır.' });
    }
    const calls = await dbClient.query(
      `SELECT id, unit_id AS unitId, title, category, deadline, status,
              submission_count AS submissionCount, summary, created_at AS createdAt
       FROM artistic_open_calls
       WHERE unit_id = ?
       ORDER BY created_at DESC`,
      [sanatId],
    );
    res.json({ calls });
  });

  router.post('/unit-modules/artistic/open-calls', requireAuth, async (req: AuthedRequest, res) => {
    const sanatId = await getUnitIdBySlugAsync('sanat');
    if (!sanatId || !canAccessUnitWorkspace(req.authz!, sanatId)) {
      return res.status(403).json({ error: 'Açık çağrı oluşturma yetkiniz bulunmamaktadır.' });
    }
    const { title, category, deadline, status, summary } = req.body ?? {};
    if (!title) return res.status(400).json({ error: 'Çağrı başlığı zorunludur.' });
    const ins = await dbClient.run(
      `INSERT INTO artistic_open_calls (unit_id, title, category, deadline, status, summary, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [sanatId, String(title).trim(), category || 'composer_call', String(deadline || ''), status || 'open', String(summary || '').trim(), req.user!.id],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  // ============================================================================
  // MAIL CENTER (Unit-scoped mailboxes + Hostinger IMAP/SMTP + approval gate)
  // ============================================================================
  router.get('/mail/messages', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user!.globalRole === 'advisory_board') {
      return res.status(403).json({ error: 'Bağımsız Danışma Kurulu üyeleri kurumsal birim e-postalarına erişemez.' });
    }
    const authz = req.authz!;
    const unitFilter = req.query.unitId ? Number(req.query.unitId) : null;
    const folderFilter = req.query.folder ? String(req.query.folder) : null;
    const searchQ = req.query.q ? String(req.query.q).trim().toLowerCase() : '';

    if (unitFilter && !canAccessUnitMailbox(authz, unitFilter)) {
      return res.status(403).json({ error: 'Bu koordinatörlüğün kurumsal e-posta kutusuna erişim yetkiniz bulunmamaktadır.' });
    }

    const rows = await dbClient.query<any>(
      `SELECT m.id, m.mailbox_email AS mailboxEmail, m.unit_id AS unitId,
              m.direction, m.folder, m.from_address AS fromAddress, m.to_address AS toAddress,
              m.subject, m.body_text AS bodyText, m.labels_json AS labelsJson,
              m.assigned_to AS assignedTo, au.full_name AS assignedName,
              m.internal_notes AS internalNotes, m.linked_task_id AS linkedTaskId,
              m.approval_status AS approvalStatus, apu.full_name AS approvedByName,
              m.imap_uid AS imapUid, m.message_id AS messageId, m.in_reply_to AS inReplyTo,
              m.attachments_json AS attachmentsJson,
              m.created_at AS createdAt
       FROM mail_messages m
       LEFT JOIN users au ON au.id = m.assigned_to
       LEFT JOIN users apu ON apu.id = m.approved_by
       ORDER BY m.created_at DESC, m.id DESC`,
    );

    const visible = rows
      .filter((m) => canAccessUnitMailbox(authz, m.unitId !== null ? Number(m.unitId) : null))
      .filter((m) => (unitFilter ? Number(m.unitId) === unitFilter : true))
      .filter((m) => (folderFilter && folderFilter !== 'all' ? m.folder === folderFilter : true))
      .filter((m) => {
        if (!searchQ) return true;
        return (
          String(m.subject || '').toLowerCase().includes(searchQ) ||
          String(m.fromAddress || '').toLowerCase().includes(searchQ) ||
          String(m.toAddress || '').toLowerCase().includes(searchQ) ||
          String(m.bodyText || '').toLowerCase().includes(searchQ)
        );
      })
      .map((m) => ({
        ...m,
        id: Number(m.id),
        labels: safeJsonParse<string[]>(m.labelsJson, []),
        attachments: safeJsonParse<any[]>(m.attachmentsJson, []),
      }));

    const unitMailbox = unitFilter
      ? await dbClient.get<{ id: number; name: string; officialEmail: string; mailboxModel: string }>(
          'SELECT id, name, official_email AS officialEmail, mailbox_model AS mailboxModel FROM units WHERE id = ?',
          [unitFilter],
        )
      : null;

    const mailConfig = getHostingerMailConfigStatus();
    const hostingerConnected = mailConfig.imapConfigured || mailConfig.smtpConfigured || mailConfig.apiTokenPresent;

    res.json({
      hostingerConnected,
      mailConfig,
      unitMailbox,
      messages: visible,
    });
  });

  router.post('/mail/sync', requireAuth, async (req: AuthedRequest, res) => {
    const requestedUnitId = req.body?.unitId ? Number(req.body.unitId) : null;
    if (requestedUnitId && !canAccessUnitMailbox(req.authz!, requestedUnitId)) {
      return res.status(403).json({ error: 'Bu posta kutusunu eşitleme yetkiniz bulunmamaktadır.' });
    }
    let mailboxEmail = String(req.body?.mailboxEmail || '').trim();
    if (!mailboxEmail && requestedUnitId) {
      const unitRow = await dbClient.get<{ official_email: string }>('SELECT official_email FROM units WHERE id = ?', [
        requestedUnitId,
      ]);
      mailboxEmail = unitRow?.official_email || '';
    }
    const result = await syncHostingerInbox({
      actor: req.user!,
      unitId: requestedUnitId,
      mailboxEmail: mailboxEmail || 'sekreterya@cagdasmuzik.com',
      limit: Number(req.body?.limit || 25),
    });
    if (!result.ok) {
      return res.status(result.unconfigured ? 200 : 502).json(result);
    }
    return res.json(result);
  });

  router.get('/mail/messages/:id/attachments/:idx', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const idx = Number(req.params.idx);
    const mail = await dbClient.get<any>('SELECT * FROM mail_messages WHERE id = ?', [id]);
    if (!mail) return res.status(404).json({ error: 'E-posta kaydı bulunamadı.' });
    if (!canAccessUnitMailbox(req.authz!, mail.unit_id !== null ? Number(mail.unit_id) : null)) {
      return res.status(403).json({ error: 'Bu e-posta ekine erişim yetkiniz yok.' });
    }
    const attachments = safeJsonParse<any[]>(mail.attachments_json, []);
    const target = attachments[idx];
    if (!target || !mail.imap_uid) {
      return res.status(404).json({ error: 'Ek dosya bulunamadı veya IMAP UID eksik.' });
    }
    const dl = await fetchHostingerAttachment({
      mailboxEmail: mail.mailbox_email,
      imapUid: String(mail.imap_uid),
      partId: String(target.partId || idx + 1),
    });
    if (!dl.ok || !dl.buffer) {
      return res.status(dl.unconfigured ? 400 : 502).json({ error: dl.error || 'Ek indirilemedi.' });
    }
    res.setHeader('Content-Type', dl.contentType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(dl.filename || target.filename || 'ek')}"`);
    return res.send(dl.buffer);
  });

  router.post('/mail/messages', requireAuth, async (req: AuthedRequest, res) => {
    const { mailboxEmail, unitId, direction, toAddress, fromAddress, subject, bodyText, labels, internalNotes, inReplyTo } = req.body ?? {};
    if (!subject || !toAddress) return res.status(400).json({ error: 'Alıcı ve konu zorunludur.' });

    const numericUnitId = unitId ? Number(unitId) : null;
    if (!canAccessUnitMailbox(req.authz!, numericUnitId)) {
      return res.status(403).json({ error: 'Bu kurumsal posta kutusunda işlem yapma yetkiniz bulunmamaktadır.' });
    }

    const dir = direction === 'inbound' ? 'inbound' : 'draft';
    const folder = dir === 'inbound' ? 'inbox' : 'drafts';
    const approvalStatus = dir === 'draft' ? 'pending_approval' : 'not_required';

    const ins = await dbClient.run(
      `INSERT INTO mail_messages (mailbox_email, unit_id, direction, folder, from_address, to_address, subject, body_text, labels_json, assigned_to, internal_notes, approval_status, in_reply_to, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(mailboxEmail || 'sekreterya@cagdasmuzik.com').trim(),
        numericUnitId,
        dir,
        folder,
        String(fromAddress || mailboxEmail || 'sekreterya@cagdasmuzik.com').trim(),
        String(toAddress).trim(),
        String(subject).trim(),
        String(bodyText || '').trim(),
        JSON.stringify(Array.isArray(labels) ? labels : []),
        req.user!.id,
        String(internalNotes || '').trim(),
        approvalStatus,
        String(inReplyTo || '').trim(),
        req.user!.id,
      ],
    );

    const mailId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'mail_message_saved', 'mail_message', mailId, { direction: dir, subject });
    res.status(201).json({ id: mailId });
  });

  router.patch('/mail/messages/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>(
      `SELECT id, mailbox_email AS mailboxEmail, from_address AS fromAddress, to_address AS toAddress,
              subject, body_text AS bodyText, in_reply_to AS inReplyTo,
              unit_id AS unitId, approval_status AS approvalStatus
       FROM mail_messages WHERE id = ?`,
      [id],
    );
    if (!existing) return res.status(404).json({ error: 'E-posta kaydı bulunamadı.' });
    if (!canAccessUnitMailbox(req.authz!, existing.unitId !== null ? Number(existing.unitId) : null)) {
      return res.status(403).json({ error: 'Bu e-postayı yönetme yetkiniz bulunmamaktadır.' });
    }

    const { internalNotes, assignedTo, folder, bodyText, action } = req.body ?? {};

    if (action === 'approve') {
      const canApprove =
        isExecutive(req.user!) ||
        (existing.unitId !== null && isUnitCoordinator(req.user!.id, Number(existing.unitId), req.authz!.snapshot));
      if (!canApprove) {
        return res.status(403).json({ error: 'Dış e-posta gönderim onayı yalnızca Yürütme veya ilgili Birim Koordinatörü tarafından verilebilir.' });
      }
      await dbClient.run("UPDATE mail_messages SET approval_status = 'approved', approved_by = ? WHERE id = ?", [
        req.user!.id,
        id,
      ]);
      await writeAuditLogAsync(req.user!, 'mail_approved', 'mail_message', id);
      return res.json({ ok: true, approvalStatus: 'approved' });
    }

    if (action === 'send') {
      if (existing.approvalStatus !== 'approved') {
        return res.status(400).json({ error: 'İnsan onayı tamamlanmadan e-posta gönderilemez.' });
      }
      const smtpResult = await sendHostingerMail({
        mailboxEmail: existing.mailboxEmail,
        fromAddress: existing.fromAddress,
        toAddress: existing.toAddress,
        subject: existing.subject,
        bodyText: existing.bodyText,
        inReplyTo: existing.inReplyTo || undefined,
      });

      if (!smtpResult.ok && !smtpResult.unconfigured) {
        return res.status(502).json({ error: smtpResult.error || 'SMTP gönderimi başarısız oldu.' });
      }

      const deliveryMode = smtpResult.ok ? 'smtp_delivered' : 'recorded_without_smtp';
      await dbClient.run(
        "UPDATE mail_messages SET approval_status = 'sent', direction = 'outbound', folder = 'sent', message_id = COALESCE(NULLIF(?, ''), message_id) WHERE id = ?",
        [smtpResult.messageId || '', id],
      );
      await writeAuditLogAsync(req.user!, 'mail_marked_sent', 'mail_message', id, {
        deliveryMode,
        messageId: smtpResult.messageId || undefined,
      });
      return res.json({
        ok: true,
        approvalStatus: 'sent',
        deliveryMode,
        messageId: smtpResult.messageId || null,
      });
    }

    await dbClient.run(
      `UPDATE mail_messages
       SET internal_notes = COALESCE(?, internal_notes),
           assigned_to = COALESCE(?, assigned_to),
           folder = COALESCE(?, folder),
           body_text = COALESCE(?, body_text)
       WHERE id = ?`,
      [
        internalNotes !== undefined ? String(internalNotes) : null,
        assignedTo ? Number(assignedTo) : null,
        folder || null,
        bodyText !== undefined ? String(bodyText) : null,
        id,
      ],
    );
    res.json({ ok: true });
  });

  router.post('/mail/messages/:id/to-task', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const mail = await dbClient.get<{
      id: number;
      unitId: number | null;
      subject: string;
      bodyText: string;
      fromAddress: string;
    }>(
      'SELECT id, unit_id AS unitId, subject, body_text AS bodyText, from_address AS fromAddress FROM mail_messages WHERE id = ?',
      [id],
    );
    if (!mail) return res.status(404).json({ error: 'E-posta bulunamadı.' });
    const mailUnitId = mail.unitId !== null ? Number(mail.unitId) : null;
    if (!canAccessUnitMailbox(req.authz!, mailUnitId)) {
      return res.status(403).json({ error: 'Erişim reddedildi.' });
    }
    const createCheck = canCreateTaskInUnit(req.authz!, mailUnitId);
    if (!createCheck.allowed) return res.status(403).json({ error: createCheck.reason });

    const { taskId, code } = await dbClient.transaction(async (tx) => {
      const maxRow = await tx.get<{ m: number }>('SELECT COALESCE(MAX(id), 0) AS m FROM tasks');
      const generatedCode = buildTaskCode(Number(maxRow?.m || 0) + 1);
      const ins = await tx.run(
        `INSERT INTO tasks (code, title, description, status, priority, unit_id, creator_id, assignee_id)
         VALUES (?, ?, ?, 'planned', 'normal', ?, ?, ?)`,
        [
          generatedCode,
          mail.subject,
          `E-postadan dönüştürüldü (${mail.fromAddress}):\n\n${mail.bodyText}`,
          mailUnitId,
          req.user!.id,
          req.user!.id,
        ],
      );
      const createdTaskId = Number(ins.lastInsertRowid);
      await tx.run('UPDATE mail_messages SET linked_task_id = ? WHERE id = ?', [createdTaskId, id]);
      return { taskId: createdTaskId, code: generatedCode };
    });

    await writeAuditLogAsync(req.user!, 'mail_to_task', 'task', taskId, { mailId: id, code });
    res.status(201).json({ taskId, code });
  });

  return router;
}
