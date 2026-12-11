import type { Router } from 'express';
import { buildTaskCode } from '../../domain/tasks.ts';
import {
  canAccessTask,
  canCreateTaskInUnit,
  canMutateTask,
  hasUnitPermission,
  isExecutive,
} from '../../domain/authorization.ts';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { safeJsonParse } from '../security.ts';
import { requireAuth, requireInternalUser, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';

export function createTasksRouter(): Router {
  const router = createAsyncRouter();
  router.use('/tasks', requireAuth, requireInternalUser);

  router.get('/tasks', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const { unitId, status, priority, assigneeId, q } = req.query;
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
    if (q && String(q).trim()) {
      clauses.push('(t.title LIKE ? OR t.code LIKE ? OR t.project_name LIKE ? OR t.event_name LIKE ?)');
      const like = `%${String(q).trim()}%`;
      params.push(like, like, like, like);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = await dbClient.query<any>(
      `SELECT t.id, t.code, t.title, t.description, t.status, t.priority,
              t.unit_id AS unitId, u.name AS unitName, u.slug AS unitSlug,
              t.project_name AS projectName, t.event_name AS eventName,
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
       JOIN users cu ON cu.id = t.creator_id
       LEFT JOIN users au ON au.id = t.assignee_id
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
        checklistCount: Number(r.checklistCount || 0),
        checklistDoneCount: Number(r.checklistDoneCount || 0),
        commentCount: Number(r.commentCount || 0),
        labels: safeJsonParse<string[]>(r.labelsJson, []),
        isCrossUnit: Boolean(r.isCrossUnit),
      }));

    res.json({ tasks: authorized });
  });

  router.get('/tasks/:id', requireAuth, async (req: AuthedRequest, res) => {
    const taskId = Number(req.params.id);
    const task = await dbClient.get<any>(
      `SELECT t.id, t.code, t.title, t.description, t.status, t.priority,
              t.unit_id AS unitId, u.name AS unitName, u.slug AS unitSlug,
              t.project_name AS projectName, t.event_name AS eventName,
              t.creator_id AS creatorId, cu.full_name AS creatorName,
              t.assignee_id AS assigneeId, au.full_name AS assigneeName,
              t.start_date AS startDate, t.due_date AS dueDate, t.completed_at AS completedAt,
              t.labels_json AS labelsJson, t.is_cross_unit AS isCrossUnit,
              t.created_at AS createdAt, t.updated_at AS updatedAt
       FROM tasks t
       LEFT JOIN units u ON u.id = t.unit_id
       JOIN users cu ON cu.id = t.creator_id
       LEFT JOIN users au ON au.id = t.assignee_id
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
      projectName,
      eventName,
      assigneeId,
      startDate,
      dueDate,
      labels,
      isCrossUnit,
      checklists,
    } = req.body ?? {};

    if (!title || String(title).trim().length < 2) {
      return res.status(400).json({ error: 'Görev başlığı zorunludur.' });
    }

    const numericUnitId = unitId ? Number(unitId) : null;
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

      const ins = await tx.run(
        `INSERT INTO tasks (code, title, description, status, priority, unit_id, project_name, event_name, creator_id, assignee_id, start_date, due_date, labels_json, is_cross_unit)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          generatedCode,
          String(title).trim(),
          String(description || '').trim(),
          status || 'planned',
          priority || 'normal',
          numericUnitId,
          String(projectName || '').trim(),
          String(eventName || '').trim(),
          req.user!.id,
          finalAssigneeId,
          startDate || null,
          dueDate || null,
          JSON.stringify(Array.isArray(labels) ? labels : []),
          isCrossUnit ? 1 : 0,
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

      if (finalAssigneeId && finalAssigneeId !== req.user!.id) {
        await tx.run(
          'INSERT INTO notifications (user_id, category, title, message, link_path) VALUES (?, ?, ?, ?, ?)',
          [finalAssigneeId, 'task', `Yeni görev atandı: ${generatedCode}`, String(title).trim(), '/tasks'],
        );
      }

      return { taskId: createdTaskId, code: generatedCode };
    });

    await writeAuditLogAsync(req.user!, 'task_created', 'task', taskId, { code, title, unitId: numericUnitId });
    res.status(201).json({ id: taskId, code });
  });

  router.patch('/tasks/:id', requireAuth, async (req: AuthedRequest, res) => {
    const taskId = Number(req.params.id);
    const existing = await dbClient.get<{
      id: number;
      code: string;
      status: string;
      unitId: number | null;
      creatorId: number;
      assigneeId: number | null;
    }>(
      'SELECT id, code, status, unit_id AS unitId, creator_id AS creatorId, assignee_id AS assigneeId FROM tasks WHERE id = ?',
      [taskId],
    );
    if (!existing) return res.status(404).json({ error: 'Görev bulunamadı.' });

    const { title, description, status, priority, unitId, projectName, eventName, assigneeId, startDate, dueDate, labels, isCrossUnit } =
      req.body ?? {};

    const isStatusOnly =
      status !== undefined &&
      title === undefined &&
      description === undefined &&
      priority === undefined &&
      unitId === undefined &&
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

    const nowSql = utcNowSql();
    const completedAt =
      status === 'completed'
        ? nowSql
        : status && status !== 'completed'
          ? null
          : undefined;

    await dbClient.run(
      `UPDATE tasks
       SET title = COALESCE(?, title),
           description = COALESCE(?, description),
           status = COALESCE(?, status),
           priority = COALESCE(?, priority),
           unit_id = CASE WHEN ? IS NOT NULL THEN ? ELSE unit_id END,
           project_name = COALESCE(?, project_name),
           event_name = COALESCE(?, event_name),
           assignee_id = CASE WHEN ? = 1 THEN ? ELSE assignee_id END,
           start_date = CASE WHEN ? = 1 THEN ? ELSE start_date END,
           due_date = CASE WHEN ? = 1 THEN ? ELSE due_date END,
           labels_json = COALESCE(?, labels_json),
           is_cross_unit = COALESCE(?, is_cross_unit),
           completed_at = CASE WHEN ? = 1 THEN ? ELSE completed_at END,
           updated_at = ?
       WHERE id = ?`,
      [
        title !== undefined ? String(title).trim() : null,
        description !== undefined ? String(description).trim() : null,
        status || null,
        priority || null,
        unitId !== undefined ? 1 : null,
        unitId ? Number(unitId) : null,
        projectName !== undefined ? String(projectName).trim() : null,
        eventName !== undefined ? String(eventName).trim() : null,
        assigneeId !== undefined ? 1 : 0,
        assigneeId ? Number(assigneeId) : null,
        startDate !== undefined ? 1 : 0,
        startDate || null,
        dueDate !== undefined ? 1 : 0,
        dueDate || null,
        Array.isArray(labels) ? JSON.stringify(labels) : null,
        isCrossUnit !== undefined ? (isCrossUnit ? 1 : 0) : null,
        completedAt !== undefined ? 1 : 0,
        completedAt ?? null,
        nowSql,
        taskId,
      ],
    );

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

    if (assigneeId !== undefined) {
      const nextAssignee = assigneeId ? Number(assigneeId) : null;
      if (nextAssignee && nextAssignee !== existing.assigneeId && nextAssignee !== req.user!.id) {
        await dbClient.run(
          'INSERT INTO notifications (user_id, category, title, message, link_path) VALUES (?, ?, ?, ?, ?)',
          [nextAssignee, 'task', `Görev atandı: ${existing.code}`, String(title || existing.code), '/tasks'],
        );
      }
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
    }>(
      'SELECT id, code, unit_id AS unitId, creator_id AS creatorId, assignee_id AS assigneeId FROM tasks WHERE id = ?',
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

  return router;
}
