import type { Router } from 'express';
import {
  canAccessUnitWorkspace,
  canCreateTaskInUnit,
  isAdvisoryBoard,
  isExecutive,
  isUnitCoordinator,
} from '../../domain/authorization.ts';
import { buildTaskCode } from '../../domain/tasks.ts';
import {
  createDedupedNotificationAsync,
  dbClient,
  notifyUnitLeadersAsync,
  writeAuditLogAsync,
} from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { requireAuth, requireInternalUser, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';

const VALID_REQUEST_TYPES = new Set(['general', 'comms_content', 'hr_volunteer', 'event_info', 'logistics']);
const VALID_STATUSES = new Set(['open', 'in_progress', 'completed', 'declined']);
const VALID_PRIORITIES = new Set(['low', 'normal', 'high', 'critical']);

export function createCrossUnitRequestsRouter(): Router {
  const router = createAsyncRouter();

  router.get('/cross-unit-requests', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    if (isAdvisoryBoard(req.user!)) {
      return res.status(403).json({ error: 'Bağımsız Danışma Kurulu hesapları birimler arası operasyon taleplerine erişemez.' });
    }
    const authz = req.authz!;
    const unitIdFilter = req.query.unitId ? Number(req.query.unitId) : null;
    const projectIdFilter = req.query.projectId ? Number(req.query.projectId) : null;
    const eventIdFilter = req.query.eventId ? Number(req.query.eventId) : null;
    const statusFilter = req.query.status ? String(req.query.status) : null;
    const direction = String(req.query.direction || 'all');

    if (unitIdFilter && !isExecutive(req.user!) && !canAccessUnitWorkspace(authz, unitIdFilter)) {
      return res.status(403).json({ error: 'Bu birimin taleplerini görüntüleme yetkiniz bulunmamaktadır.' });
    }

    const rows = await dbClient.query<any>(
      `SELECT r.id, r.code, r.requester_unit_id AS requesterUnitId, ru.name AS requesterUnitName,
              r.target_unit_id AS targetUnitId, tu.name AS targetUnitName, tu.slug AS targetUnitSlug,
              r.project_id AS projectId, p.title AS projectTitle,
              r.event_id AS eventId, e.title AS eventTitle,
              r.title, r.description, r.request_type AS requestType, r.status, r.priority,
              r.requester_id AS requesterId, reqU.full_name AS requesterName,
              r.assignee_id AS assigneeId, asgU.full_name AS assigneeName,
              r.due_date AS dueDate, r.response_note AS responseNote,
              r.linked_task_id AS linkedTaskId, r.linked_content_id AS linkedContentId,
              r.created_at AS createdAt, r.updated_at AS updatedAt
       FROM cross_unit_requests r
       LEFT JOIN units ru ON ru.id = r.requester_unit_id
       JOIN units tu ON tu.id = r.target_unit_id
       LEFT JOIN projects p ON p.id = r.project_id
       LEFT JOIN events e ON e.id = r.event_id
       JOIN users reqU ON reqU.id = r.requester_id
       LEFT JOIN users asgU ON asgU.id = r.assignee_id
       ORDER BY CASE r.status WHEN 'open' THEN 1 WHEN 'in_progress' THEN 2 ELSE 3 END, r.id DESC`,
    );

    const visible = rows
      .filter((r) => {
        const reqUnitId = r.requesterUnitId !== null ? Number(r.requesterUnitId) : null;
        const tgtUnitId = Number(r.targetUnitId);
        const canSee =
          isExecutive(req.user!) ||
          Number(r.requesterId) === req.user!.id ||
          (r.assigneeId !== null && Number(r.assigneeId) === req.user!.id) ||
          canAccessUnitWorkspace(authz, tgtUnitId) ||
          (reqUnitId !== null && canAccessUnitWorkspace(authz, reqUnitId));
        if (!canSee) return false;

        if (unitIdFilter) {
          if (direction === 'incoming' && tgtUnitId !== unitIdFilter) return false;
          if (direction === 'outgoing' && reqUnitId !== unitIdFilter) return false;
          if (direction === 'all' && tgtUnitId !== unitIdFilter && reqUnitId !== unitIdFilter) return false;
        }
        if (projectIdFilter && Number(r.projectId) !== projectIdFilter) return false;
        if (eventIdFilter && Number(r.eventId) !== eventIdFilter) return false;
        if (statusFilter && statusFilter !== 'all' && r.status !== statusFilter) return false;
        return true;
      })
      .map((r) => ({
        ...r,
        id: Number(r.id),
        requesterUnitId: r.requesterUnitId !== null ? Number(r.requesterUnitId) : null,
        targetUnitId: Number(r.targetUnitId),
        projectId: r.projectId !== null ? Number(r.projectId) : null,
        eventId: r.eventId !== null ? Number(r.eventId) : null,
        requesterId: Number(r.requesterId),
        assigneeId: r.assigneeId !== null ? Number(r.assigneeId) : null,
        linkedTaskId: r.linkedTaskId !== null ? Number(r.linkedTaskId) : null,
        linkedContentId: r.linkedContentId !== null ? Number(r.linkedContentId) : null,
      }));

    res.json({ requests: visible });
  });

  router.post('/cross-unit-requests', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    if (isAdvisoryBoard(req.user!)) {
      return res.status(403).json({ error: 'Bağımsız Danışma Kurulu hesapları operasyon talebi oluşturamaz.' });
    }
    const {
      requesterUnitId,
      targetUnitId,
      targetUnitSlug,
      projectId,
      eventId,
      title,
      description,
      requestType,
      priority,
      assigneeId,
      dueDate,
    } = req.body ?? {};

    const cleanTitle = String(title || '').trim();
    if (cleanTitle.length < 2) {
      return res.status(400).json({ error: 'Talep başlığı en az 2 karakter olmalıdır.' });
    }

    let resolvedTargetUnitId = targetUnitId ? Number(targetUnitId) : 0;
    if (!resolvedTargetUnitId && targetUnitSlug) {
      const u = await dbClient.get<{ id: number }>('SELECT id FROM units WHERE slug = ?', [String(targetUnitSlug).trim()]);
      if (u) resolvedTargetUnitId = Number(u.id);
    }
    if (!resolvedTargetUnitId) {
      return res.status(400).json({ error: 'Hedef birim seçilmelidir.' });
    }

    const targetUnit = await dbClient.get<{ id: number; name: string; slug: string }>(
      'SELECT id, name, slug FROM units WHERE id = ?',
      [resolvedTargetUnitId],
    );
    if (!targetUnit) return res.status(404).json({ error: 'Hedef birim bulunamadı.' });

    let resolvedRequesterUnitId: number | null = requesterUnitId ? Number(requesterUnitId) : null;
    if (resolvedRequesterUnitId && !isExecutive(req.user!) && !canAccessUnitWorkspace(req.authz!, resolvedRequesterUnitId)) {
      return res.status(403).json({ error: 'Yetkili olmadığınız bir birim adına talep oluşturamazsınız.' });
    }
    if (!resolvedRequesterUnitId && !isExecutive(req.user!)) {
      const firstMemberUnit =
        req.authz!.snapshot.activeCoordinators.find((c) => c.userId === req.user!.id)?.unitId ??
        req.authz!.snapshot.activeResponsibles.find((r) => r.userId === req.user!.id)?.unitId ??
        req.authz!.snapshot.memberships.find((m) => m.userId === req.user!.id)?.unitId ??
        null;
      resolvedRequesterUnitId = firstMemberUnit;
    }

    const safeType = VALID_REQUEST_TYPES.has(String(requestType)) ? String(requestType) : 'general';
    const safePriority = VALID_PRIORITIES.has(String(priority)) ? String(priority) : 'normal';
    const resolvedProjectId = projectId ? Number(projectId) : null;
    const resolvedEventId = eventId ? Number(eventId) : null;
    const resolvedAssigneeId = assigneeId ? Number(assigneeId) : null;

    const maxRow = await dbClient.get<{ m: number }>('SELECT COALESCE(MAX(id), 0) AS m FROM cross_unit_requests');
    const code = `TLP-${String(Number(maxRow?.m || 0) + 1).padStart(3, '0')}`;

    const ins = await dbClient.run(
      `INSERT INTO cross_unit_requests (
         code, requester_unit_id, target_unit_id, project_id, event_id,
         title, description, request_type, status, priority,
         requester_id, assignee_id, due_date
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`,
      [
        code,
        resolvedRequesterUnitId,
        resolvedTargetUnitId,
        resolvedProjectId,
        resolvedEventId,
        cleanTitle,
        String(description || '').trim(),
        safeType,
        safePriority,
        req.user!.id,
        resolvedAssigneeId,
        dueDate ? String(dueDate).slice(0, 10) : null,
      ],
    );
    const requestId = Number(ins.lastInsertRowid);

    // Route directly to target unit coordinator/responsible (and explicit assignee if set) — deduplicated!
    await notifyUnitLeadersAsync({
      unitId: resolvedTargetUnitId,
      excludeUserId: req.user!.id,
      category: 'request',
      title: `Yeni birim talebi (${code}): ${cleanTitle}`,
      message: `${req.user!.fullName} tarafından ${targetUnit.name} birimine iletildi.`,
      linkPath: `/units/${targetUnit.slug}`,
      dedupePrefix: `cur:new:${requestId}`,
    });

    if (resolvedAssigneeId && resolvedAssigneeId !== req.user!.id) {
      await createDedupedNotificationAsync({
        userId: resolvedAssigneeId,
        category: 'request',
        title: `Size birim talebi atandı (${code})`,
        message: cleanTitle,
        linkPath: `/units/${targetUnit.slug}`,
        dedupeKey: `cur:assign:${requestId}:u${resolvedAssigneeId}`,
      });
    }

    await writeAuditLogAsync(req.user!, 'cross_unit_request_created', 'cross_unit_request', requestId, {
      code,
      targetUnitId: resolvedTargetUnitId,
      requestType: safeType,
      projectId: resolvedProjectId,
      eventId: resolvedEventId,
    });

    res.status(201).json({ id: requestId, code });
  });

  router.patch('/cross-unit-requests/:id', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    if (isAdvisoryBoard(req.user!)) {
      return res.status(403).json({ error: 'Bağımsız Danışma Kurulu hesapları operasyon taleplerini güncelleyemez.' });
    }
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>(
      `SELECT r.*, tu.slug AS targetUnitSlug, tu.name AS targetUnitName
       FROM cross_unit_requests r
       JOIN units tu ON tu.id = r.target_unit_id
       WHERE r.id = ?`,
      [id],
    );
    if (!existing) return res.status(404).json({ error: 'Birim talebi bulunamadı.' });

    const targetUnitId = Number(existing.target_unit_id);
    const isTargetAuthorized = isExecutive(req.user!) || canAccessUnitWorkspace(req.authz!, targetUnitId);
    const isRequester = Number(existing.requester_id) === req.user!.id;
    const isAssignee = existing.assignee_id !== null && Number(existing.assignee_id) === req.user!.id;

    if (!isTargetAuthorized && !isRequester && !isAssignee) {
      return res.status(403).json({ error: 'Bu birimler arası talebi güncelleme yetkiniz bulunmamaktadır.' });
    }

    const { status, assigneeId, dueDate, responseNote, convertTo, channel, scheduledFor } = req.body ?? {};
    const nextStatus = status && VALID_STATUSES.has(String(status)) ? String(status) : existing.status;

    let linkedTaskId: number | null = existing.linked_task_id ? Number(existing.linked_task_id) : null;
    let linkedContentId: number | null = existing.linked_content_id ? Number(existing.linked_content_id) : null;
    let effectiveStatus = nextStatus;

    // Optional 1-click conversion into a target unit Task
    if (convertTo === 'task' && !linkedTaskId) {
      if (!isTargetAuthorized) {
        return res.status(403).json({ error: 'Talebi göreve dönüştürme yetkisi hedef birime aittir.' });
      }
      const createCheck = canCreateTaskInUnit(req.authz!, targetUnitId);
      if (!createCheck.allowed && !isExecutive(req.user!)) {
        return res.status(403).json({ error: createCheck.reason });
      }
      const maxRow = await dbClient.get<{ m: number }>('SELECT COALESCE(MAX(id), 0) AS m FROM tasks');
      const taskCode = buildTaskCode(Number(maxRow?.m || 0) + 1);
      const finalAssignee = assigneeId ? Number(assigneeId) : existing.assignee_id ? Number(existing.assignee_id) : req.user!.id;
      const insTask = await dbClient.run(
        `INSERT INTO tasks (code, title, description, status, priority, unit_id, project_id, event_id, creator_id, assignee_id, due_date, is_cross_unit)
         VALUES (?, ?, ?, 'planned', ?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          taskCode,
          existing.title,
          `Birimler arası talep (${existing.code}): ${existing.description || ''}`.trim(),
          existing.priority || 'normal',
          targetUnitId,
          existing.project_id ? Number(existing.project_id) : null,
          existing.event_id ? Number(existing.event_id) : null,
          req.user!.id,
          finalAssignee,
          dueDate || existing.due_date || null,
        ],
      );
      linkedTaskId = Number(insTask.lastInsertRowid);
      if (effectiveStatus === 'open') effectiveStatus = 'in_progress';

      if (finalAssignee !== req.user!.id) {
        await createDedupedNotificationAsync({
          userId: finalAssignee,
          category: 'task',
          title: `Talep göreve dönüştürüldü: ${taskCode}`,
          message: existing.title,
          linkPath: '/tasks',
          dedupeKey: `task:assign:${linkedTaskId}:u${finalAssignee}`,
        });
      }
    }

    // Optional 1-click conversion into a Kurumsal İletişim Content Studio item
    if (convertTo === 'comms_content' && !linkedContentId) {
      const commsUnit = await dbClient.get<{ id: number }>("SELECT id FROM units WHERE slug = 'kurumsal-iletisim'");
      if (!commsUnit || (!isExecutive(req.user!) && !canAccessUnitWorkspace(req.authz!, Number(commsUnit.id)))) {
        return res.status(403).json({ error: 'İçerik Stüdyosu kaydı yalnızca Kurumsal İletişim birimi veya Yürütme tarafından açılabilir.' });
      }
      const ownerId = assigneeId ? Number(assigneeId) : existing.assignee_id ? Number(existing.assignee_id) : req.user!.id;
      const safeChannel = ['instagram', 'linkedin', 'press_release', 'website', 'newsletter', 'youtube'].includes(
        String(channel),
      )
        ? String(channel)
        : 'instagram';
      const insContent = await dbClient.run(
        `INSERT INTO comm_content_items (
           unit_id, title, channel, stage, scheduled_for, campaign_name, copy_text,
           owner_id, project_id, event_id, request_id, approval_status, created_by
         ) VALUES (?, ?, ?, 'idea', ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        [
          Number(commsUnit.id),
          existing.title,
          safeChannel,
          scheduledFor || dueDate || existing.due_date || null,
          existing.code,
          existing.description || '',
          ownerId,
          existing.project_id ? Number(existing.project_id) : null,
          existing.event_id ? Number(existing.event_id) : null,
          id,
          req.user!.id,
        ],
      );
      linkedContentId = Number(insContent.lastInsertRowid);
      if (effectiveStatus === 'open') effectiveStatus = 'in_progress';

      if (ownerId !== req.user!.id) {
        await createDedupedNotificationAsync({
          userId: ownerId,
          category: 'comms',
          title: `Yeni içerik çalışması atandı (${existing.code})`,
          message: existing.title,
          linkPath: '/units/kurumsal-iletisim',
          dedupeKey: `comms:owner:${linkedContentId}:u${ownerId}`,
        });
      }
    }

    const nextAssigneeId =
      assigneeId !== undefined ? (assigneeId ? Number(assigneeId) : null) : existing.assignee_id ? Number(existing.assignee_id) : null;

    await dbClient.run(
      `UPDATE cross_unit_requests
       SET status = ?,
           assignee_id = ?,
           due_date = COALESCE(?, due_date),
           response_note = COALESCE(?, response_note),
           linked_task_id = ?,
           linked_content_id = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        effectiveStatus,
        nextAssigneeId,
        dueDate !== undefined ? (dueDate ? String(dueDate).slice(0, 10) : null) : null,
        responseNote !== undefined ? String(responseNote).trim() : null,
        linkedTaskId,
        linkedContentId,
        utcNowSql(),
        id,
      ],
    );

    // Notify requester on status change or response note (deduplicated per status transition)
    if ((effectiveStatus !== existing.status || responseNote) && Number(existing.requester_id) !== req.user!.id) {
      const statusTr: Record<string, string> = {
        open: 'Açık',
        in_progress: 'İşleme Alındı',
        completed: 'Tamamlandı',
        declined: 'Reddedildi',
      };
      await createDedupedNotificationAsync({
        userId: Number(existing.requester_id),
        category: 'request',
        title: `Talebiniz güncellendi (${existing.code}): ${statusTr[effectiveStatus] || effectiveStatus}`,
        message: responseNote ? String(responseNote).trim() : `${existing.targetUnitName} talebinize yanıt verdi.`,
        linkPath: existing.project_id ? '/projects' : `/units/${existing.targetUnitSlug}`,
        dedupeKey: `cur:status:${id}:${effectiveStatus}:${isUnitCoordinator(req.user!.id, targetUnitId, req.authz!.snapshot) ? 'c' : 'm'}`,
      });
    }

    await writeAuditLogAsync(req.user!, 'cross_unit_request_updated', 'cross_unit_request', id, {
      code: existing.code,
      status: effectiveStatus,
      linkedTaskId,
      linkedContentId,
    });

    res.json({
      ok: true,
      status: effectiveStatus,
      linkedTaskId,
      linkedContentId,
    });
  });

  return router;
}
