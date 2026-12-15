import type { Router } from 'express';
import { buildTaskCode } from '../../domain/tasks.ts';
import {
  canAccessMeeting,
  canAccessTask,
  canAccessUnitWorkspace,
  canCreateTaskInUnit,
  canMutateTask,
  hasUnitPermission,
  isExecutive,
} from '../../domain/authorization.ts';
import { matchLegacyTaskProject } from '../../domain/relations.ts';
import { createDedupedNotificationAsync, dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { safeJsonParse } from '../security.ts';
import { requireAuth, requireInternalUser, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import { syncResolutionExecutionStatusAsync } from './boardVotingRoutes.ts';

export function createTasksRouter(): Router {
  const router = createAsyncRouter();
  router.use('/tasks', requireAuth, requireInternalUser);

  router.get('/tasks', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const { unitId, status, priority, assigneeId, projectId, meetingId, eventId, q } = req.query;
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (unitId && unitId !== 'all') {
      clauses.push('t.unit_id = ?');
      params.push(Number(unitId));
    }
    if (status && status !== 'all') {
      clauses.push('t.status = ?');
      params.push(String(status));
    }
    if (priority && priority !== 'all') {
      clauses.push('t.priority = ?');
      params.push(String(priority));
    }
    if (assigneeId && assigneeId !== 'all') {
      clauses.push('t.assignee_id = ?');
      params.push(Number(assigneeId));
    }
    if (projectId && projectId !== 'all') {
      clauses.push('t.project_id = ?');
      params.push(Number(projectId));
    }
    if (meetingId && meetingId !== 'all') {
      clauses.push('t.meeting_id = ?');
      params.push(Number(meetingId));
    }
    if (eventId && eventId !== 'all') {
      clauses.push('t.event_id = ?');
      params.push(Number(eventId));
    }
    if (q && String(q).trim()) {
      clauses.push(
        '(t.title LIKE ? OR t.code LIKE ? OR t.project_name LIKE ? OR COALESCE(p.title, \'\') LIKE ? OR COALESCE(p.code, \'\') LIKE ? OR t.event_name LIKE ? OR COALESCE(ev.title, \'\') LIKE ?)',
      );
      const like = `%${String(q).trim()}%`;
      params.push(like, like, like, like, like, like, like);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = await dbClient.query<any>(
      `SELECT t.id, t.code, t.title, t.description, t.status, t.priority,
              COALESCE(t.workflow_stage, 'new') AS workflowStage,
              t.source_role AS sourceRole,
              t.delegated_by AS delegatedBy, du.full_name AS delegatedByName,
              t.feedback_requested_at AS feedbackRequestedAt,
              t.feedback_request_note AS feedbackRequestNote,
              t.feedback_submitted_at AS feedbackSubmittedAt,
              t.feedback_response AS feedbackResponse,
              COALESCE(t.entity_slug, 'cmp') AS entitySlug,
              COALESCE(t.visibility_scope, 'unit') AS visibilityScope,
              t.unit_id AS unitId, u.name AS unitName, u.slug AS unitSlug,
              t.project_id AS projectId, p.code AS projectCode, p.title AS projectTitle,
              t.project_name AS projectName,
              t.meeting_id AS meetingId, bm.title AS meetingTitle, bm.scheduled_at AS meetingScheduledAt,
              t.event_id AS eventId, ev.title AS eventTitle, t.event_name AS eventName,
              t.resolution_id AS resolutionId, br.ref_code AS resolutionRefCode,
              COALESCE(t.due_date_locked, 0) AS dueDateLocked,
              t.creator_id AS creatorId, cu.full_name AS creatorName,
              t.assignee_id AS assigneeId, au.full_name AS assigneeName,
              t.start_date AS startDate, t.due_date AS dueDate, t.completed_at AS completedAt,
              t.labels_json AS labelsJson, t.is_cross_unit AS isCrossUnit,
              COALESCE(t.sort_order, 0) AS sortOrder,
              t.created_at AS createdAt, t.updated_at AS updatedAt,
              (SELECT COUNT(*) FROM task_checklists tc WHERE tc.task_id = t.id) AS checklistCount,
              (SELECT COUNT(*) FROM task_checklists tc WHERE tc.task_id = t.id AND tc.is_done = 1) AS checklistDoneCount,
              (SELECT COUNT(*) FROM task_comments cm WHERE cm.task_id = t.id) AS commentCount
       FROM tasks t
       LEFT JOIN units u ON u.id = t.unit_id
       LEFT JOIN projects p ON p.id = t.project_id
       LEFT JOIN board_meetings bm ON bm.id = t.meeting_id
       LEFT JOIN events ev ON ev.id = t.event_id
       LEFT JOIN board_resolutions br ON br.id = t.resolution_id
       JOIN users cu ON cu.id = t.creator_id
       LEFT JOIN users au ON au.id = t.assignee_id
       LEFT JOIN users du ON du.id = t.delegated_by
       ${where}
       ORDER BY COALESCE(t.sort_order, 0) ASC,
                CASE t.priority WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END,
                t.due_date ASC, t.id DESC`,
      params,
    );

    const authorized = rows
      .filter((r) =>
        canAccessTask(authz, {
          unitId: r.unitId !== null ? Number(r.unitId) : null,
          creatorId: Number(r.creatorId),
          assigneeId: r.assigneeId !== null ? Number(r.assigneeId) : null,
          isCrossUnit: Boolean(r.isCrossUnit),
        }),
      )
      .map((r) => ({
        ...r,
        id: Number(r.id),
        delegatedBy: r.delegatedBy !== null && r.delegatedBy !== undefined ? Number(r.delegatedBy) : null,
        projectId: r.projectId !== null && r.projectId !== undefined ? Number(r.projectId) : null,
        projectCode: r.projectCode || null,
        projectTitle: r.projectTitle || null,
        projectName: r.projectTitle || r.projectName || '',
        meetingId: r.meetingId !== null && r.meetingId !== undefined ? Number(r.meetingId) : null,
        meetingTitle: r.meetingTitle || null,
        meetingScheduledAt: r.meetingScheduledAt || null,
        eventId: r.eventId !== null && r.eventId !== undefined ? Number(r.eventId) : null,
        eventTitle: r.eventTitle || null,
        eventName: r.eventTitle || r.eventName || '',
        resolutionId: r.resolutionId !== null && r.resolutionId !== undefined ? Number(r.resolutionId) : null,
        resolutionRefCode: r.resolutionRefCode || null,
        dueDateLocked: Boolean(r.dueDateLocked),
        checklistCount: Number(r.checklistCount || 0),
        checklistDoneCount: Number(r.checklistDoneCount || 0),
        commentCount: Number(r.commentCount || 0),
        labels: safeJsonParse<string[]>(r.labelsJson, []),
        isCrossUnit: Boolean(r.isCrossUnit),
      }));

    res.json({ tasks: authorized });
  });

  // Honest audit report of legacy text project_name records that were NOT auto-linked (ambiguous or unmatched)
  router.get('/tasks/legacy-link-report', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const isCoord = authz.snapshot.activeCoordinators.some((c) => c.userId === req.user!.id);
    if (!isExecutive(req.user!) && !isCoord) {
      return res.status(403).json({ error: 'Eski kayıt eşleştirme raporu yalnızca yönetim ve koordinatörlere açıktır.' });
    }
    const [unlinkedTasks, projects] = await Promise.all([
      dbClient.query<{ id: number; code: string; title: string; projectName: string; unitId: number | null }>(
        `SELECT id, code, title, project_name AS projectName, unit_id AS unitId
         FROM tasks
         WHERE project_id IS NULL AND TRIM(COALESCE(project_name, '')) <> ''
         ORDER BY id DESC`,
      ),
      dbClient.query<{ id: number; code: string; title: string }>('SELECT id, code, title FROM projects'),
    ]);
    const candidates = projects.map((p) => ({ id: Number(p.id), code: p.code, title: p.title }));
    const report = unlinkedTasks.map((t) => ({
      taskId: Number(t.id),
      code: t.code,
      title: t.title,
      legacyProjectName: t.projectName,
      unitId: t.unitId !== null ? Number(t.unitId) : null,
      match: matchLegacyTaskProject(t.projectName, candidates),
    }));
    res.json({
      unlinkedCount: report.length,
      ambiguousCount: report.filter((r) => r.match.status === 'ambiguous').length,
      unmatchedCount: report.filter((r) => r.match.status === 'unmatched').length,
      records: report,
    });
  });

  router.get('/tasks/:id', requireAuth, async (req: AuthedRequest, res) => {
    const taskId = Number(req.params.id);
    const task = await dbClient.get<any>(
      `SELECT t.id, t.code, t.title, t.description, t.status, t.priority,
              COALESCE(t.workflow_stage, 'new') AS workflowStage,
              t.source_role AS sourceRole,
              t.delegated_by AS delegatedBy, du.full_name AS delegatedByName,
              t.feedback_requested_at AS feedbackRequestedAt,
              t.feedback_request_note AS feedbackRequestNote,
              t.feedback_submitted_at AS feedbackSubmittedAt,
              t.feedback_response AS feedbackResponse,
              COALESCE(t.entity_slug, 'cmp') AS entitySlug,
              COALESCE(t.visibility_scope, 'unit') AS visibilityScope,
              t.unit_id AS unitId, u.name AS unitName, u.slug AS unitSlug,
              t.project_id AS projectId, p.code AS projectCode, p.title AS projectTitle,
              t.project_name AS projectName,
              t.meeting_id AS meetingId, bm.title AS meetingTitle, bm.scheduled_at AS meetingScheduledAt,
              t.event_id AS eventId, ev.title AS eventTitle, t.event_name AS eventName,
              t.resolution_id AS resolutionId, br.ref_code AS resolutionRefCode,
              COALESCE(t.due_date_locked, 0) AS dueDateLocked,
              t.creator_id AS creatorId, cu.full_name AS creatorName,
              t.assignee_id AS assigneeId, au.full_name AS assigneeName,
              t.start_date AS startDate, t.due_date AS dueDate, t.completed_at AS completedAt,
              t.labels_json AS labelsJson, t.is_cross_unit AS isCrossUnit,
              t.created_at AS createdAt, t.updated_at AS updatedAt
       FROM tasks t
       LEFT JOIN units u ON u.id = t.unit_id
       LEFT JOIN projects p ON p.id = t.project_id
       LEFT JOIN board_meetings bm ON bm.id = t.meeting_id
       LEFT JOIN events ev ON ev.id = t.event_id
       LEFT JOIN board_resolutions br ON br.id = t.resolution_id
       JOIN users cu ON cu.id = t.creator_id
       LEFT JOIN users au ON au.id = t.assignee_id
       LEFT JOIN users du ON du.id = t.delegated_by
       WHERE t.id = ?`,
      [taskId],
    );

    if (!task) return res.status(404).json({ error: 'Görev bulunamadı.' });

    if (
      !canAccessTask(req.authz!, {
        unitId: task.unitId !== null ? Number(task.unitId) : null,
        creatorId: Number(task.creatorId),
        assigneeId: task.assigneeId !== null ? Number(task.assigneeId) : null,
        isCrossUnit: Boolean(task.isCrossUnit),
      })
    ) {
      return res.status(403).json({ error: 'Bu görevi görüntüleme yetkiniz bulunmamaktadır.' });
    }

    const [checklists, comments] = await Promise.all([
      dbClient.query<{ id: number; taskId: number; title: string; isDone: number; sortOrder: number }>(
        'SELECT id, task_id AS taskId, title, is_done AS isDone, sort_order AS sortOrder FROM task_checklists WHERE task_id = ? ORDER BY sort_order ASC, id ASC',
        [taskId],
      ),
      dbClient.query(
        `SELECT c.id, c.task_id AS taskId, c.author_id AS authorId, u.full_name AS authorName,
                c.content, c.created_at AS createdAt
         FROM task_comments c
         JOIN users u ON u.id = c.author_id
         WHERE c.task_id = ?
         ORDER BY c.created_at ASC`,
        [taskId],
      ),
    ]);

    res.json({
      task: {
        ...task,
        id: Number(task.id),
        projectId: task.projectId !== null && task.projectId !== undefined ? Number(task.projectId) : null,
        projectCode: task.projectCode || null,
        projectTitle: task.projectTitle || null,
        projectName: task.projectTitle || task.projectName || '',
        meetingId: task.meetingId !== null && task.meetingId !== undefined ? Number(task.meetingId) : null,
        meetingTitle: task.meetingTitle || null,
        meetingScheduledAt: task.meetingScheduledAt || null,
        eventId: task.eventId !== null && task.eventId !== undefined ? Number(task.eventId) : null,
        eventTitle: task.eventTitle || null,
        eventName: task.eventTitle || task.eventName || '',
        resolutionId: task.resolutionId !== null && task.resolutionId !== undefined ? Number(task.resolutionId) : null,
        resolutionRefCode: task.resolutionRefCode || null,
        dueDateLocked: Boolean(task.dueDateLocked),
        labels: safeJsonParse<string[]>(task.labelsJson, []),
        isCrossUnit: Boolean(task.isCrossUnit),
        checklists: checklists.map((c) => ({ ...c, isDone: Boolean(c.isDone) })),
        comments,
      },
    });
  });

  router.post('/tasks', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const {
      title,
      description,
      status,
      priority,
      unitId,
      projectId,
      projectName,
      meetingId,
      eventId,
      eventName,
      assigneeId,
      startDate,
      dueDate,
      dueDateLocked,
      labels,
      isCrossUnit,
      checklists,
    } = req.body ?? {};

    if (!title || String(title).trim().length < 2) {
      return res.status(400).json({ error: 'Görev başlığı zorunludur.' });
    }

    let numericUnitId = unitId ? Number(unitId) : null;
    let resolvedProjectId: number | null = null;
    let resolvedProjectName = String(projectName || '').trim();
    if (projectId !== undefined && projectId !== null && projectId !== '') {
      const pid = Number(projectId);
      const proj = await dbClient.get<{ id: number; title: string; unitId: number | null }>(
        'SELECT id, title, unit_id AS unitId FROM projects WHERE id = ?',
        [pid],
      );
      if (!proj) return res.status(404).json({ error: 'Bağlanmak istenen proje bulunamadı.' });
      if (
        !isExecutive(req.user!) &&
        proj.unitId !== null &&
        !canAccessUnitWorkspace(authz, Number(proj.unitId))
      ) {
        return res.status(403).json({ error: 'Bu projeye görev bağlama yetkiniz bulunmamaktadır.' });
      }
      resolvedProjectId = Number(proj.id);
      resolvedProjectName = proj.title;
      if (numericUnitId === null && proj.unitId !== null) {
        numericUnitId = Number(proj.unitId);
      }
    }

    let resolvedEventId: number | null = null;
    let resolvedEventName = String(eventName || '').trim();
    if (eventId !== undefined && eventId !== null && eventId !== '') {
      const eid = Number(eventId);
      const ev = await dbClient.get<{ id: number; title: string; unitId: number | null; projectId: number | null }>(
        'SELECT id, title, unit_id AS unitId, project_id AS projectId FROM events WHERE id = ?',
        [eid],
      );
      if (!ev) return res.status(404).json({ error: 'Bağlanmak istenen etkinlik bulunamadı.' });
      if (
        !isExecutive(req.user!) &&
        ev.unitId !== null &&
        !canAccessUnitWorkspace(authz, Number(ev.unitId))
      ) {
        return res.status(403).json({ error: 'Bu etkinliğe görev bağlama yetkiniz bulunmamaktadır.' });
      }
      resolvedEventId = Number(ev.id);
      resolvedEventName = ev.title;
      if (resolvedProjectId === null && ev.projectId !== null) {
        resolvedProjectId = Number(ev.projectId);
      }
      if (numericUnitId === null && ev.unitId !== null) {
        numericUnitId = Number(ev.unitId);
      }
    }

    let resolvedMeetingId: number | null = null;
    if (meetingId !== undefined && meetingId !== null && meetingId !== '') {
      const mid = Number(meetingId);
      const meeting = await dbClient.get<{
        id: number;
        meetingType: string;
        unitId: number | null;
        createdBy: number;
      }>(
        'SELECT id, meeting_type AS meetingType, unit_id AS unitId, created_by AS createdBy FROM board_meetings WHERE id = ?',
        [mid],
      );
      if (!meeting) return res.status(404).json({ error: 'Bağlanmak istenen toplantı bulunamadı.' });
      if (
        !canAccessMeeting(authz, {
          meetingType: meeting.meetingType,
          unitId: meeting.unitId !== null ? Number(meeting.unitId) : null,
          createdBy: Number(meeting.createdBy),
        })
      ) {
        return res.status(403).json({ error: 'Bu toplantıya görev bağlama yetkiniz bulunmamaktadır.' });
      }
      resolvedMeetingId = Number(meeting.id);
      if (numericUnitId === null && meeting.unitId !== null) {
        numericUnitId = Number(meeting.unitId);
      }
    }

    const createCheck = canCreateTaskInUnit(authz, numericUnitId);
    if (!createCheck.allowed) {
      return res.status(403).json({ error: createCheck.reason });
    }

    const finalAssigneeId: number | null = assigneeId ? Number(assigneeId) : null;
    if (
      finalAssigneeId &&
      finalAssigneeId !== req.user!.id &&
      !isExecutive(req.user!) &&
      !hasUnitPermission(authz, numericUnitId, 'assign_tasks')
    ) {
      const targetAssignee = await dbClient.get<{ globalRole: string }>(
        'SELECT global_role AS globalRole FROM users WHERE id = ? AND is_active = 1',
        [finalAssigneeId],
      );
      const isTargetExecutive =
        targetAssignee?.globalRole === 'general_artistic_director' ||
        targetAssignee?.globalRole === 'secretary_general';
      if (!isTargetExecutive) {
        return res.status(403).json({ error: 'Bu birimde başka üyelere görev atama yetkiniz bulunmamaktadır.' });
      }
    }

    const { taskId, code } = await dbClient.transaction(async (tx) => {
      const maxRow = await tx.get<{ m: number }>('SELECT COALESCE(MAX(id), 0) AS m FROM tasks');
      const generatedCode = buildTaskCode(Number(maxRow?.m || 0) + 1);

      const derivedWorkflowStage =
        req.body?.workflowStage ||
        (status === 'completed'
          ? 'completed'
          : status === 'in_progress'
            ? 'in_progress'
            : status === 'under_review'
              ? 'pending_approval'
              : finalAssigneeId
                ? 'assigned'
                : 'new');

      const ins = await tx.run(
        `INSERT INTO tasks (code, title, description, status, workflow_stage, source_role, delegated_by, priority, unit_id, project_id, project_name, meeting_id, event_id, event_name, creator_id, assignee_id, start_date, due_date, due_date_locked, labels_json, is_cross_unit, entity_slug, visibility_scope)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          generatedCode,
          String(title).trim(),
          String(description || '').trim(),
          status || 'planned',
          derivedWorkflowStage,
          String(req.body?.sourceRole || req.user!.globalRole),
          req.body?.delegatedBy ? Number(req.body.delegatedBy) : req.user!.id,
          priority || 'normal',
          numericUnitId,
          resolvedProjectId,
          resolvedProjectName,
          resolvedMeetingId,
          resolvedEventId,
          resolvedEventName,
          req.user!.id,
          finalAssigneeId,
          startDate || null,
          dueDate || null,
          dueDateLocked ? 1 : 0,
          JSON.stringify(Array.isArray(labels) ? labels : []),
          isCrossUnit ? 1 : 0,
          String(req.body?.entitySlug || 'cmp').trim(),
          ['private', 'unit', 'organization', 'entity'].includes(String(req.body?.visibilityScope))
            ? String(req.body.visibilityScope)
            : 'unit',
        ],
      );

      const createdTaskId = Number(ins.lastInsertRowid);
      if (Array.isArray(checklists)) {
        for (let idx = 0; idx < checklists.length; idx++) {
          const item = String(checklists[idx] || '').trim();
          if (item) {
            await tx.run(
              'INSERT INTO task_checklists (task_id, title, is_done, sort_order) VALUES (?, ?, 0, ?)',
              [createdTaskId, item, idx + 1],
            );
          }
        }
      }

      return { taskId: createdTaskId, code: generatedCode };
    });

    if (finalAssigneeId && finalAssigneeId !== req.user!.id) {
      await createDedupedNotificationAsync({
        userId: finalAssigneeId,
        category: 'task',
        title: `Yeni görev atandı: ${code}`,
        message: String(title).trim(),
        linkPath: '/tasks',
        dedupeKey: `task:assign:${taskId}:u${finalAssigneeId}`,
      });
    }

    await writeAuditLogAsync(req.user!, 'task_created', 'task', taskId, {
      code,
      title,
      unitId: numericUnitId,
      projectId: resolvedProjectId,
      meetingId: resolvedMeetingId,
      eventId: resolvedEventId,
    });
    res.status(201).json({
      id: taskId,
      code,
      projectId: resolvedProjectId,
      meetingId: resolvedMeetingId,
      eventId: resolvedEventId,
    });
  });

  router.patch('/tasks/:id', requireAuth, async (req: AuthedRequest, res) => {
    const taskId = Number(req.params.id);
    const existing = await dbClient.get<{
      id: number;
      code: string;
      title: string;
      status: string;
      unitId: number | null;
      creatorId: number;
      assigneeId: number | null;
      dueDate: string | null;
      resolutionId: number | null;
    }>(
      'SELECT id, code, title, status, unit_id AS unitId, creator_id AS creatorId, assignee_id AS assigneeId, due_date AS dueDate, resolution_id AS resolutionId FROM tasks WHERE id = ?',
      [taskId],
    );
    if (!existing) return res.status(404).json({ error: 'Görev bulunamadı.' });

    const {
      title,
      description,
      status,
      priority,
      unitId,
      projectId,
      projectName,
      meetingId,
      eventId,
      eventName,
      assigneeId,
      startDate,
      dueDate,
      dueDateLocked,
      labels,
      isCrossUnit,
    } = req.body ?? {};

    const isStatusOnly =
      status !== undefined &&
      title === undefined &&
      description === undefined &&
      priority === undefined &&
      unitId === undefined &&
      projectId === undefined &&
      meetingId === undefined &&
      eventId === undefined &&
      assigneeId === undefined;

    const check = canMutateTask(
      req.authz!,
      {
        unitId: existing.unitId !== null ? Number(existing.unitId) : null,
        creatorId: Number(existing.creatorId),
        assigneeId: existing.assigneeId !== null ? Number(existing.assigneeId) : null,
      },
      isStatusOnly ? 'status_update' : 'full_edit',
    );
    if (!check.allowed) {
      return res.status(403).json({ error: check.reason });
    }

    let nextProjectId: number | null = null;
    let syncedProjectName: string | null = projectName !== undefined ? String(projectName).trim() : null;
    if (projectId !== undefined) {
      if (projectId === null || projectId === '') {
        nextProjectId = null;
        if (projectName === undefined) syncedProjectName = '';
      } else {
        const pid = Number(projectId);
        const proj = await dbClient.get<{ id: number; title: string; unitId: number | null }>(
          'SELECT id, title, unit_id AS unitId FROM projects WHERE id = ?',
          [pid],
        );
        if (!proj) return res.status(404).json({ error: 'Bağlanmak istenen proje bulunamadı.' });
        if (
          !isExecutive(req.user!) &&
          proj.unitId !== null &&
          !canAccessUnitWorkspace(req.authz!, Number(proj.unitId))
        ) {
          return res.status(403).json({ error: 'Bu projeye görev bağlama yetkiniz bulunmamaktadır.' });
        }
        nextProjectId = Number(proj.id);
        syncedProjectName = proj.title;
      }
    }

    let nextEventId: number | null = null;
    let syncedEventName: string | null = eventName !== undefined ? String(eventName).trim() : null;
    if (eventId !== undefined) {
      if (eventId === null || eventId === '') {
        nextEventId = null;
        if (eventName === undefined) syncedEventName = '';
      } else {
        const eid = Number(eventId);
        const ev = await dbClient.get<{ id: number; title: string; unitId: number | null }>(
          'SELECT id, title, unit_id AS unitId FROM events WHERE id = ?',
          [eid],
        );
        if (!ev) return res.status(404).json({ error: 'Bağlanmak istenen etkinlik bulunamadı.' });
        if (
          !isExecutive(req.user!) &&
          ev.unitId !== null &&
          !canAccessUnitWorkspace(req.authz!, Number(ev.unitId))
        ) {
          return res.status(403).json({ error: 'Bu etkinliğe görev bağlama yetkiniz bulunmamaktadır.' });
        }
        nextEventId = Number(ev.id);
        syncedEventName = ev.title;
      }
    }

    let nextMeetingId: number | null = null;
    if (meetingId !== undefined) {
      if (meetingId === null || meetingId === '') {
        nextMeetingId = null;
      } else {
        const mid = Number(meetingId);
        const meeting = await dbClient.get<{
          id: number;
          meetingType: string;
          unitId: number | null;
          createdBy: number;
        }>(
          'SELECT id, meeting_type AS meetingType, unit_id AS unitId, created_by AS createdBy FROM board_meetings WHERE id = ?',
          [mid],
        );
        if (!meeting) return res.status(404).json({ error: 'Bağlanmak istenen toplantı bulunamadı.' });
        if (
          !canAccessMeeting(req.authz!, {
            meetingType: meeting.meetingType,
            unitId: meeting.unitId !== null ? Number(meeting.unitId) : null,
            createdBy: Number(meeting.createdBy),
          })
        ) {
          return res.status(403).json({ error: 'Bu toplantıya görev bağlama yetkiniz bulunmamaktadır.' });
        }
        nextMeetingId = Number(meeting.id);
      }
    }

    // Stage 2D: When a user explicitly modifies a task's dueDate, lock it (`due_date_locked = 1`)
    // so moving a linked event date never silently overwrites the custom deadline.
    const shouldUpdateDueLock =
      dueDateLocked !== undefined || (dueDate !== undefined && String(dueDate || '') !== String(existing.dueDate || ''));
    const nextDueLockedVal = dueDateLocked !== undefined ? (dueDateLocked ? 1 : 0) : 1;

    const nowSql = utcNowSql();
    const completedAt =
      status === 'completed'
        ? nowSql
        : status && status !== 'completed'
          ? null
          : undefined;

    const nextWorkflowStage =
      req.body?.workflowStage ||
      (status === 'completed'
        ? 'completed'
        : status === 'in_progress'
          ? 'in_progress'
          : status === 'under_review'
            ? 'pending_approval'
            : status === 'cancelled'
              ? 'archived'
              : assigneeId && Number(assigneeId) !== existing.assigneeId
                ? 'assigned'
                : null);

    await dbClient.run(
      `UPDATE tasks
       SET title = COALESCE(?, title),
           description = COALESCE(?, description),
           status = COALESCE(?, status),
           workflow_stage = COALESCE(?, workflow_stage),
           delegated_by = CASE WHEN ? = 1 THEN ? ELSE delegated_by END,
           priority = COALESCE(?, priority),
           unit_id = CASE WHEN ? IS NOT NULL THEN ? ELSE unit_id END,
           project_id = CASE WHEN ? = 1 THEN ? ELSE project_id END,
           project_name = COALESCE(?, project_name),
           meeting_id = CASE WHEN ? = 1 THEN ? ELSE meeting_id END,
           event_id = CASE WHEN ? = 1 THEN ? ELSE event_id END,
           event_name = COALESCE(?, event_name),
           assignee_id = CASE WHEN ? = 1 THEN ? ELSE assignee_id END,
           start_date = CASE WHEN ? = 1 THEN ? ELSE start_date END,
           due_date = CASE WHEN ? = 1 THEN ? ELSE due_date END,
           due_date_locked = CASE WHEN ? = 1 THEN ? ELSE due_date_locked END,
           labels_json = COALESCE(?, labels_json),
           is_cross_unit = COALESCE(?, is_cross_unit),
           completed_at = CASE WHEN ? = 1 THEN ? ELSE completed_at END,
           updated_at = ?
       WHERE id = ?`,
      [
        title !== undefined ? String(title).trim() : null,
        description !== undefined ? String(description).trim() : null,
        status || null,
        nextWorkflowStage,
        assigneeId !== undefined && Number(assigneeId) !== existing.assigneeId ? 1 : 0,
        req.user!.id,
        priority || null,
        unitId !== undefined ? 1 : null,
        unitId ? Number(unitId) : null,
        projectId !== undefined ? 1 : 0,
        nextProjectId,
        syncedProjectName,
        meetingId !== undefined ? 1 : 0,
        nextMeetingId,
        eventId !== undefined ? 1 : 0,
        nextEventId,
        syncedEventName,
        assigneeId !== undefined ? 1 : 0,
        assigneeId ? Number(assigneeId) : null,
        startDate !== undefined ? 1 : 0,
        startDate || null,
        dueDate !== undefined ? 1 : 0,
        dueDate || null,
        shouldUpdateDueLock ? 1 : 0,
        nextDueLockedVal,
        Array.isArray(labels) ? JSON.stringify(labels) : null,
        isCrossUnit !== undefined ? (isCrossUnit ? 1 : 0) : null,
        completedAt !== undefined ? 1 : 0,
        completedAt ?? null,
        nowSql,
        taskId,
      ],
    );

    const nextAssigneeNum = assigneeId !== undefined ? (assigneeId ? Number(assigneeId) : null) : existing.assigneeId;
    if (
      assigneeId !== undefined &&
      nextAssigneeNum &&
      nextAssigneeNum !== existing.assigneeId &&
      nextAssigneeNum !== req.user!.id
    ) {
      await createDedupedNotificationAsync({
        userId: nextAssigneeNum,
        category: 'task',
        title: `Görev size atandı: ${existing.code}`,
        message: title ? String(title).trim() : existing.title,
        linkPath: '/tasks',
        dedupeKey: `task:reassign:${taskId}:u${nextAssigneeNum}`,
      });
    }

    if (status === 'completed' && existing.status !== 'completed') {
      const badge = await dbClient.get<{ id: number }>("SELECT id FROM badges WHERE slug = 'ilk-gorev'");
      if (badge) {
        const badgeId = Number(badge.id);
        const hasIt = await dbClient.get('SELECT id FROM user_badges WHERE user_id = ? AND badge_id = ?', [
          req.user!.id,
          badgeId,
        ]);
        if (!hasIt) {
          await dbClient.run('INSERT INTO user_badges (user_id, badge_id, reason) VALUES (?, ?, ?)', [
            req.user!.id,
            badgeId,
            `${existing.code} görevi başarıyla tamamlandı.`,
          ]);
        }
      }
    }

    // Stage 4C: Keep board resolution execution_status synchronized WITHOUT altering historical decision status
    if (existing.resolutionId && status !== undefined && status !== existing.status) {
      await syncResolutionExecutionStatusAsync(Number(existing.resolutionId));
    }

    await writeAuditLogAsync(req.user!, 'task_updated', 'task', taskId, { code: existing.code, status });
    res.json({ ok: true });
  });

  router.delete('/tasks/:id', requireAuth, async (req: AuthedRequest, res) => {
    const taskId = Number(req.params.id);
    const existing = await dbClient.get<{
      id: number;
      code: string;
      unitId: number | null;
      creatorId: number;
      assigneeId: number | null;
      resolutionId: number | null;
    }>(
      'SELECT id, code, unit_id AS unitId, creator_id AS creatorId, assignee_id AS assigneeId, resolution_id AS resolutionId FROM tasks WHERE id = ?',
      [taskId],
    );
    if (!existing) return res.status(404).json({ error: 'Görev bulunamadı.' });

    const check = canMutateTask(
      req.authz!,
      {
        unitId: existing.unitId !== null ? Number(existing.unitId) : null,
        creatorId: Number(existing.creatorId),
        assigneeId: existing.assigneeId !== null ? Number(existing.assigneeId) : null,
      },
      'delete',
    );
    if (!check.allowed) return res.status(403).json({ error: check.reason });

    await dbClient.run('DELETE FROM tasks WHERE id = ?', [taskId]);
    if (existing.resolutionId) {
      await syncResolutionExecutionStatusAsync(Number(existing.resolutionId));
    }
    await writeAuditLogAsync(req.user!, 'task_deleted', 'task', taskId, { code: existing.code });
    res.json({ ok: true });
  });

  router.post('/tasks/:id/checklists', requireAuth, async (req: AuthedRequest, res) => {
    const taskId = Number(req.params.id);
    const existing = await dbClient.get<{
      id: number;
      unitId: number | null;
      creatorId: number;
      assigneeId: number | null;
    }>(
      'SELECT id, unit_id AS unitId, creator_id AS creatorId, assignee_id AS assigneeId FROM tasks WHERE id = ?',
      [taskId],
    );
    if (!existing) return res.status(404).json({ error: 'Görev bulunamadı.' });

    const check = canMutateTask(
      req.authz!,
      {
        unitId: existing.unitId !== null ? Number(existing.unitId) : null,
        creatorId: Number(existing.creatorId),
        assigneeId: existing.assigneeId !== null ? Number(existing.assigneeId) : null,
      },
      'status_update',
    );
    if (!check.allowed) return res.status(403).json({ error: check.reason });

    const title = String(req.body?.title || '').trim();
    if (!title) return res.status(400).json({ error: 'Madde metni zorunludur.' });

    const ins = await dbClient.run(
      'INSERT INTO task_checklists (task_id, title, is_done, sort_order) VALUES (?, ?, 0, 99)',
      [taskId, title],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid), taskId, title, isDone: false });
  });

  router.patch('/tasks/:id/checklists/:itemId', requireAuth, async (req: AuthedRequest, res) => {
    const taskId = Number(req.params.id);
    const itemId = Number(req.params.itemId);
    const existing = await dbClient.get<{
      id: number;
      unitId: number | null;
      creatorId: number;
      assigneeId: number | null;
    }>(
      'SELECT id, unit_id AS unitId, creator_id AS creatorId, assignee_id AS assigneeId FROM tasks WHERE id = ?',
      [taskId],
    );
    if (!existing) return res.status(404).json({ error: 'Görev bulunamadı.' });

    const check = canMutateTask(
      req.authz!,
      {
        unitId: existing.unitId !== null ? Number(existing.unitId) : null,
        creatorId: Number(existing.creatorId),
        assigneeId: existing.assigneeId !== null ? Number(existing.assigneeId) : null,
      },
      'status_update',
    );
    if (!check.allowed) return res.status(403).json({ error: check.reason });

    if (req.body?.title !== undefined) {
      const nextTitle = String(req.body.title).trim();
      if (!nextTitle) return res.status(400).json({ error: 'Madde metni boş olamaz.' });
      await dbClient.run('UPDATE task_checklists SET title = ? WHERE id = ? AND task_id = ?', [
        nextTitle,
        itemId,
        taskId,
      ]);
    }
    if (req.body?.isDone !== undefined) {
      await dbClient.run('UPDATE task_checklists SET is_done = ? WHERE id = ? AND task_id = ?', [
        req.body.isDone ? 1 : 0,
        itemId,
        taskId,
      ]);
    }
    res.json({ ok: true });
  });

  router.delete('/tasks/:id/checklists/:itemId', requireAuth, async (req: AuthedRequest, res) => {
    const taskId = Number(req.params.id);
    const itemId = Number(req.params.itemId);
    const existing = await dbClient.get<{
      id: number;
      unitId: number | null;
      creatorId: number;
      assigneeId: number | null;
    }>(
      'SELECT id, unit_id AS unitId, creator_id AS creatorId, assignee_id AS assigneeId FROM tasks WHERE id = ?',
      [taskId],
    );
    if (!existing) return res.status(404).json({ error: 'Görev bulunamadı.' });

    const check = canMutateTask(
      req.authz!,
      {
        unitId: existing.unitId !== null ? Number(existing.unitId) : null,
        creatorId: Number(existing.creatorId),
        assigneeId: existing.assigneeId !== null ? Number(existing.assigneeId) : null,
      },
      'status_update',
    );
    if (!check.allowed) return res.status(403).json({ error: check.reason });

    await dbClient.run('DELETE FROM task_checklists WHERE id = ? AND task_id = ?', [itemId, taskId]);
    res.json({ ok: true });
  });

  router.post('/tasks/:id/comments', requireAuth, async (req: AuthedRequest, res) => {
    const taskId = Number(req.params.id);
    const existing = await dbClient.get<{
      id: number;
      unitId: number | null;
      creatorId: number;
      assigneeId: number | null;
      isCrossUnit: number;
    }>(
      'SELECT id, unit_id AS unitId, creator_id AS creatorId, assignee_id AS assigneeId, is_cross_unit AS isCrossUnit FROM tasks WHERE id = ?',
      [taskId],
    );
    if (!existing) return res.status(404).json({ error: 'Görev bulunamadı.' });

    if (
      !canAccessTask(req.authz!, {
        unitId: existing.unitId !== null ? Number(existing.unitId) : null,
        creatorId: Number(existing.creatorId),
        assigneeId: existing.assigneeId !== null ? Number(existing.assigneeId) : null,
        isCrossUnit: Boolean(existing.isCrossUnit),
      })
    ) {
      return res.status(403).json({ error: 'Bu göreve yorum ekleme yetkiniz bulunmamaktadır.' });
    }

    const content = String(req.body?.content || '').trim();
    if (!content) return res.status(400).json({ error: 'Yorum boş olamaz.' });

    const ins = await dbClient.run(
      'INSERT INTO task_comments (task_id, author_id, content) VALUES (?, ?, ?)',
      [taskId, req.user!.id, content],
    );
    res.status(201).json({
      id: Number(ins.lastInsertRowid),
      taskId,
      authorId: req.user!.id,
      authorName: req.user!.fullName,
      content,
      createdAt: utcNowSql(),
    });
  });

  // v4.1: Request feedback from task assignee (Coordinator / Responsible / SG / Founder)
  router.post('/tasks/:id/request-feedback', requireAuth, async (req: AuthedRequest, res) => {
    const taskId = Number(req.params.id);
    const existing = await dbClient.get<any>(
      'SELECT id, code, title, unit_id AS unitId, creator_id AS creatorId, assignee_id AS assigneeId FROM tasks WHERE id = ?',
      [taskId],
    );
    if (!existing) return res.status(404).json({ error: 'Görev bulunamadı.' });
    const check = canMutateTask(
      req.authz!,
      {
        unitId: existing.unitId !== null ? Number(existing.unitId) : null,
        creatorId: Number(existing.creatorId),
        assigneeId: existing.assigneeId !== null ? Number(existing.assigneeId) : null,
      },
      'full_edit',
    );
    if (!check.allowed) {
      return res.status(403).json({ error: 'Geri bildirim isteme yetkiniz bulunmamaktadır.' });
    }

    const note = String(req.body?.note || 'Lütfen mevcut ilerleme ve tamamlanma durumu hakkında kısa geri bildirim paylaşın.').trim();
    const nowSql = utcNowSql();
    await dbClient.run(
      `UPDATE tasks
       SET workflow_stage = 'feedback_requested',
           status = 'waiting',
           feedback_requested_at = ?,
           feedback_request_note = ?,
           updated_at = ?
       WHERE id = ?`,
      [nowSql, note, nowSql, taskId],
    );
    await dbClient.run(
      'INSERT INTO task_comments (task_id, author_id, content) VALUES (?, ?, ?)',
      [taskId, req.user!.id, `[Geri Bildirim Talebi] ${note}`],
    );

    if (existing.assigneeId && Number(existing.assigneeId) !== req.user!.id) {
      await createDedupedNotificationAsync({
        userId: Number(existing.assigneeId),
        category: 'task',
        title: `Geri bildirim bekleniyor: ${existing.code}`,
        message: `${existing.title} — ${note}`,
        linkPath: '/tasks',
        dedupeKey: `task:fb-req:${taskId}:${nowSql}`,
      });
    }
    await writeAuditLogAsync(req.user!, 'task_feedback_requested', 'task', taskId, { code: existing.code });
    res.json({ ok: true, workflowStage: 'feedback_requested', feedbackRequestedAt: nowSql });
  });

  // v4.1: Submit feedback on task (Assignee or authorized reviewer -> notifies delegator / creator / coordinator)
  router.post('/tasks/:id/submit-feedback', requireAuth, async (req: AuthedRequest, res) => {
    const taskId = Number(req.params.id);
    const existing = await dbClient.get<any>(
      'SELECT id, code, title, unit_id AS unitId, creator_id AS creatorId, delegated_by AS delegatedBy, assignee_id AS assigneeId FROM tasks WHERE id = ?',
      [taskId],
    );
    if (!existing) return res.status(404).json({ error: 'Görev bulunamadı.' });
    const check = canMutateTask(
      req.authz!,
      {
        unitId: existing.unitId !== null ? Number(existing.unitId) : null,
        creatorId: Number(existing.creatorId),
        assigneeId: existing.assigneeId !== null ? Number(existing.assigneeId) : null,
      },
      'status_update',
    );
    if (!check.allowed) {
      return res.status(403).json({ error: 'Bu görev için geri bildirim gönderme yetkiniz bulunmamaktadır.' });
    }

    const responseText = String(req.body?.response || req.body?.content || '').trim();
    if (responseText.length < 3) {
      return res.status(400).json({ error: 'Lütfen geri bildirim metnini yazın.' });
    }
    const nextStage = req.body?.markCompleted ? 'completed' : 'pending_approval';
    const nextStatus = req.body?.markCompleted ? 'completed' : 'under_review';
    const nowSql = utcNowSql();

    await dbClient.run(
      `UPDATE tasks
       SET workflow_stage = ?,
           status = ?,
           feedback_submitted_at = ?,
           feedback_response = ?,
           completed_at = CASE WHEN ? = 'completed' THEN ? ELSE completed_at END,
           updated_at = ?
       WHERE id = ?`,
      [nextStage, nextStatus, nowSql, responseText, nextStatus, nowSql, nowSql, taskId],
    );
    await dbClient.run(
      'INSERT INTO task_comments (task_id, author_id, content) VALUES (?, ?, ?)',
      [taskId, req.user!.id, `[Geri Bildirim Yanıtı] ${responseText}`],
    );

    const recipients = new Set<number>();
    if (existing.creatorId && Number(existing.creatorId) !== req.user!.id) recipients.add(Number(existing.creatorId));
    if (existing.delegatedBy && Number(existing.delegatedBy) !== req.user!.id) recipients.add(Number(existing.delegatedBy));
    if (existing.unitId) {
      const coord = req.authz!.snapshot.activeCoordinators.find((c) => c.unitId === Number(existing.unitId));
      if (coord && coord.userId !== req.user!.id) recipients.add(coord.userId);
    }
    for (const rid of recipients) {
      await createDedupedNotificationAsync({
        userId: rid,
        category: 'task',
        title: `Geri bildirim gönderildi: ${existing.code}`,
        message: `${req.user!.fullName}: ${responseText.slice(0, 140)}`,
        linkPath: '/tasks',
        dedupeKey: `task:fb-sub:${taskId}:u${rid}:${nowSql}`,
      });
    }

    await writeAuditLogAsync(req.user!, 'task_feedback_submitted', 'task', taskId, { code: existing.code });
    res.json({ ok: true, workflowStage: nextStage, status: nextStatus, feedbackSubmittedAt: nowSql });
  });

  return router;
}
