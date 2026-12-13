import type { Router } from 'express';
import { canAccessExecutiveBoard, isExecutiveBoardMember } from '../../domain/governance.ts';
import { buildResolutionRefCode, buildTaskCode } from '../../domain/tasks.ts';
import {
  computeResolutionExecutionSummary,
  evaluateBoardVoting,
  type BoardVoteChoice,
} from '../../domain/boardVoting.ts';
import {
  canAccessApproval,
  canAccessMeeting,
  canAccessResolution,
  canAccessTask,
  canAccessUnitWorkspace,
  canCreateMeeting,
  canCreateTaskInUnit,
  canDecideApproval,
  canViewFullUserDirectory,
  hasUnitPermission,
  isExecutive,
} from '../../domain/authorization.ts';
import { createDedupedNotificationAsync, dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { safeJsonParse } from '../security.ts';
import { requireAuth, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import { buildExecutiveBoardRosterAsync } from './organizationRoutes.ts';
import {
  getBoardVotingPolicyAsync,
  getEligibleBoardRosterAsync,
  isBoardChairOrExecAsync,
} from './boardVotingRoutes.ts';

function isSafeMeetingUrl(raw: string): boolean {
  if (!raw) return true;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function createSecretariatRouter(): Router {
  const router = createAsyncRouter();

  // Dynamic Executive Board Members (assignable Chair + GAD + SG + multi-unit Coordinators + independent appointed members)
  router.get('/secretariat/board-members', requireAuth, async (req: AuthedRequest, res) => {
    const roster = await buildExecutiveBoardRosterAsync(canViewFullUserDirectory(req.authz!));
    return res.json(roster);
  });

  // Meetings (strict filtering by meetingType & unit membership)
  router.get('/meetings', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const unitFilter = req.query.unitId ? Number(req.query.unitId) : null;
    const typeFilter = req.query.meetingType ? String(req.query.meetingType) : null;

    const rows = await dbClient.query<any>(
      `SELECT m.id, m.title, m.meeting_type AS meetingType, m.unit_id AS unitId, u.name AS unitName,
              m.chairperson_id AS chairpersonId, cu.full_name AS chairpersonName,
              m.scheduled_at AS scheduledAt, m.location, m.status,
              m.agenda_json AS agendaJson, m.minutes_text AS minutesText,
              m.transcript_notes AS transcriptNotes,
              COALESCE(m.recurrence_rule, '') AS recurrenceRule,
              COALESCE(m.duration_minutes, 60) AS durationMinutes,
              COALESCE(m.google_event_id, '') AS googleEventId,
              COALESCE(m.google_meet_url, '') AS googleMeetUrl,
              COALESCE(m.google_doc_id, '') AS googleDocId,
              COALESCE(m.google_doc_url, '') AS googleDocUrl,
              m.attendees_json AS attendeesJson,
              COALESCE(m.decisions_summary, '') AS decisionsSummary,
              COALESCE(m.template_key, '') AS templateKey,
              m.created_by AS createdBy, m.created_at AS createdAt
       FROM board_meetings m
       LEFT JOIN units u ON u.id = m.unit_id
       LEFT JOIN users cu ON cu.id = m.chairperson_id
       ORDER BY m.scheduled_at DESC`,
    );

    const meetingTasksRows = await dbClient.query<any>(
      `SELECT t.id, t.code, t.title, t.status, t.priority, t.meeting_id AS meetingId,
              t.project_id AS projectId, t.unit_id AS unitId,
              t.creator_id AS creatorId, t.assignee_id AS assigneeId,
              au.full_name AS assigneeName, t.due_date AS dueDate, t.is_cross_unit AS isCrossUnit
       FROM tasks t
       LEFT JOIN users au ON au.id = t.assignee_id
       WHERE t.meeting_id IS NOT NULL
       ORDER BY CASE t.status WHEN 'completed' THEN 2 WHEN 'cancelled' THEN 3 ELSE 1 END,
                t.due_date ASC, t.id DESC`,
    );

    const tasksByMeeting = new Map<number, any[]>();
    for (const t of meetingTasksRows) {
      if (
        !canAccessTask(authz, {
          unitId: t.unitId !== null ? Number(t.unitId) : null,
          creatorId: Number(t.creatorId),
          assigneeId: t.assigneeId !== null ? Number(t.assigneeId) : null,
          isCrossUnit: Boolean(t.isCrossUnit),
        })
      ) {
        continue;
      }
      const mid = Number(t.meetingId);
      const list = tasksByMeeting.get(mid) || [];
      list.push({
        id: Number(t.id),
        code: t.code,
        title: t.title,
        status: t.status,
        priority: t.priority,
        meetingId: mid,
        projectId: t.projectId !== null && t.projectId !== undefined ? Number(t.projectId) : null,
        assigneeId: t.assigneeId !== null ? Number(t.assigneeId) : null,
        assigneeName: t.assigneeName || null,
        dueDate: t.dueDate || null,
      });
      tasksByMeeting.set(mid, list);
    }

    const allowed = rows
      .filter((m) =>
        canAccessMeeting(authz, {
          meetingType: m.meetingType,
          unitId: m.unitId !== null ? Number(m.unitId) : null,
          createdBy: Number(m.createdBy),
        }),
      )
      .filter((m) => (unitFilter ? Number(m.unitId) === unitFilter : true))
      .filter((m) => (typeFilter ? m.meetingType === typeFilter : true))
      .map((m) => ({
        ...m,
        id: Number(m.id),
        durationMinutes: Number(m.durationMinutes || 60),
        agenda: safeJsonParse<string[]>(m.agendaJson, []),
        attendees: safeJsonParse<{ userId?: number; name: string; status?: string }[]>(m.attendeesJson, []),
        linkedTasks: tasksByMeeting.get(Number(m.id)) || [],
      }));

    res.json({ meetings: allowed });
  });

  router.post('/meetings', requireAuth, async (req: AuthedRequest, res) => {
    const {
      title,
      meetingType,
      unitId,
      scheduledAt,
      location,
      agenda,
      minutesText,
      recurrenceRule = '',
      durationMinutes = 60,
      googleMeetUrl = '',
      googleDocUrl = '',
      attendees = [],
      decisionsSummary = '',
      templateKey = '',
    } = req.body ?? {};
    if (!title || !scheduledAt) {
      return res.status(400).json({ error: 'Toplantı başlığı ve tarihi zorunludur.' });
    }
    const finalType = meetingType || 'unit';
    const numericUnitId = unitId ? Number(unitId) : null;

    if (!isSafeMeetingUrl(String(googleMeetUrl || '').trim()) || !isSafeMeetingUrl(String(googleDocUrl || '').trim())) {
      return res.status(400).json({ error: 'Google Meet ve Google Docs bağlantıları geçerli HTTPS adresleri olmalıdır.' });
    }

    const isChairOrExec = await isBoardChairOrExecAsync(req);
    const check =
      finalType === 'executive_board' && isChairOrExec
        ? { allowed: true }
        : canCreateMeeting(req.authz!, finalType, numericUnitId);
    if (!check.allowed) {
      return res.status(403).json({ error: check.reason });
    }

    const clampedDuration =
      finalType === 'unit'
        ? Math.min(60, Math.max(15, Number(durationMinutes) || 60))
        : Math.min(180, Math.max(15, Number(durationMinutes) || 60));

    const ins = await dbClient.run(
      `INSERT INTO board_meetings
       (title, meeting_type, unit_id, chairperson_id, scheduled_at, location, agenda_json, minutes_text,
        recurrence_rule, duration_minutes, google_meet_url, google_doc_url, attendees_json, decisions_summary, template_key, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(title).trim(),
        finalType,
        numericUnitId,
        req.user!.id,
        String(scheduledAt),
        String(location || 'Google Meet / Çevrimiçi').trim(),
        JSON.stringify(Array.isArray(agenda) ? agenda : []),
        String(minutesText || ''),
        String(recurrenceRule || '').trim(),
        clampedDuration,
        String(googleMeetUrl || '').trim(),
        String(googleDocUrl || '').trim(),
        JSON.stringify(Array.isArray(attendees) ? attendees : []),
        String(decisionsSummary || '').trim(),
        String(templateKey || '').trim(),
        req.user!.id,
      ],
    );

    const meetingId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'meeting_created', 'board_meeting', meetingId, {
      title,
      meetingType: finalType,
      durationMinutes: clampedDuration,
    });
    res.status(201).json({ id: meetingId });
  });

  router.patch('/meetings/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<{ id: number; meetingType: string; unitId: number | null; createdBy: number }>(
      'SELECT id, meeting_type AS meetingType, unit_id AS unitId, created_by AS createdBy FROM board_meetings WHERE id = ?',
      [id],
    );
    if (!existing) return res.status(404).json({ error: 'Toplantı kaydı bulunamadı.' });

    const isChairOrExec = await isBoardChairOrExecAsync(req);
    const canEdit =
      isExecutive(req.user!) ||
      (existing.meetingType === 'executive_board' && isChairOrExec) ||
      Number(existing.createdBy) === req.user!.id ||
      (existing.unitId !== null && hasUnitPermission(req.authz!, Number(existing.unitId), 'edit_minutes'));

    if (!canEdit) {
      return res.status(403).json({ error: 'Bu toplantının tutanağını düzenleme yetkiniz bulunmamaktadır.' });
    }

    const {
      title,
      scheduledAt,
      location,
      status,
      agenda,
      minutesText,
      transcriptNotes,
      recurrenceRule,
      durationMinutes,
      googleMeetUrl,
      googleDocUrl,
      attendees,
      decisionsSummary,
    } = req.body ?? {};

    if (
      (googleMeetUrl !== undefined && !isSafeMeetingUrl(String(googleMeetUrl).trim())) ||
      (googleDocUrl !== undefined && !isSafeMeetingUrl(String(googleDocUrl).trim()))
    ) {
      return res.status(400).json({ error: 'Google Meet ve Doküman bağlantıları geçerli HTTPS adresleri olmalıdır.' });
    }

    await dbClient.run(
      `UPDATE board_meetings
       SET title = COALESCE(?, title),
           scheduled_at = COALESCE(?, scheduled_at),
           location = COALESCE(?, location),
           status = COALESCE(?, status),
           agenda_json = COALESCE(?, agenda_json),
           minutes_text = COALESCE(?, minutes_text),
           transcript_notes = COALESCE(?, transcript_notes),
           recurrence_rule = COALESCE(?, recurrence_rule),
           duration_minutes = COALESCE(?, duration_minutes),
           google_meet_url = COALESCE(?, google_meet_url),
           google_doc_url = COALESCE(?, google_doc_url),
           attendees_json = COALESCE(?, attendees_json),
           decisions_summary = COALESCE(?, decisions_summary)
       WHERE id = ?`,
      [
        title !== undefined ? String(title).trim() : null,
        scheduledAt !== undefined ? String(scheduledAt) : null,
        location !== undefined ? String(location).trim() : null,
        status || null,
        Array.isArray(agenda) ? JSON.stringify(agenda) : null,
        minutesText !== undefined ? String(minutesText) : null,
        transcriptNotes !== undefined ? String(transcriptNotes) : null,
        recurrenceRule !== undefined ? String(recurrenceRule).trim() : null,
        durationMinutes !== undefined ? Math.max(15, Math.min(180, Number(durationMinutes) || 60)) : null,
        googleMeetUrl !== undefined ? String(googleMeetUrl).trim() : null,
        googleDocUrl !== undefined ? String(googleDocUrl).trim() : null,
        Array.isArray(attendees) ? JSON.stringify(attendees) : null,
        decisionsSummary !== undefined ? String(decisionsSummary).trim() : null,
        id,
      ],
    );

    await writeAuditLogAsync(req.user!, 'meeting_updated', 'board_meeting', id, { status });
    res.json({ ok: true });
  });

  router.delete('/meetings/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<{ id: number; unitId: number | null; createdBy: number }>(
      'SELECT id, unit_id AS unitId, created_by AS createdBy FROM board_meetings WHERE id = ?',
      [id],
    );
    if (!existing) return res.status(404).json({ error: 'Toplantı kaydı bulunamadı.' });
    const canDelete = isExecutive(req.user!) || Number(existing.createdBy) === req.user!.id;
    if (!canDelete) return res.status(403).json({ error: 'Bu toplantıyı silme yetkiniz yok.' });
    // Preserve tasks created from this meeting (ON DELETE SET NULL behavior across SQLite & MySQL)
    await dbClient.run('UPDATE tasks SET meeting_id = NULL WHERE meeting_id = ?', [id]);
    await dbClient.run('DELETE FROM board_meetings WHERE id = ?', [id]);
    await writeAuditLogAsync(req.user!, 'meeting_deleted', 'board_meeting', id, {});
    return res.json({ ok: true });
  });

  router.get('/meetings/:id/tasks', requireAuth, async (req: AuthedRequest, res) => {
    const meetingId = Number(req.params.id);
    const meeting = await dbClient.get<{ id: number; unitId: number | null; meetingType: string; createdBy: number }>(
      'SELECT id, unit_id AS unitId, meeting_type AS meetingType, created_by AS createdBy FROM board_meetings WHERE id = ?',
      [meetingId],
    );
    if (!meeting) return res.status(404).json({ error: 'Toplantı bulunamadı.' });
    if (
      !canAccessMeeting(req.authz!, {
        meetingType: meeting.meetingType,
        unitId: meeting.unitId !== null ? Number(meeting.unitId) : null,
        createdBy: Number(meeting.createdBy),
      })
    ) {
      return res.status(403).json({ error: 'Bu toplantının görevlerini görüntüleme yetkiniz yok.' });
    }
    const rows = await dbClient.query<any>(
      `SELECT t.id, t.code, t.title, t.status, t.priority, t.meeting_id AS meetingId,
              t.project_id AS projectId, t.unit_id AS unitId,
              t.creator_id AS creatorId, t.assignee_id AS assigneeId,
              au.full_name AS assigneeName, t.due_date AS dueDate, t.is_cross_unit AS isCrossUnit
       FROM tasks t
       LEFT JOIN users au ON au.id = t.assignee_id
       WHERE t.meeting_id = ?
       ORDER BY CASE t.status WHEN 'completed' THEN 2 WHEN 'cancelled' THEN 3 ELSE 1 END,
                t.due_date ASC, t.id DESC`,
      [meetingId],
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
        meetingId: Number(t.meetingId),
        projectId: t.projectId !== null && t.projectId !== undefined ? Number(t.projectId) : null,
        assigneeId: t.assigneeId !== null ? Number(t.assigneeId) : null,
        assigneeName: t.assigneeName || null,
        dueDate: t.dueDate || null,
      }));
    return res.json({ tasks });
  });

  // Convert a meeting action item into a real persisted task linked via tasks.meeting_id FK
  router.post('/meetings/:id/action-to-task', requireAuth, async (req: AuthedRequest, res) => {
    const meetingId = Number(req.params.id);
    const meeting = await dbClient.get<{ id: number; title: string; unitId: number | null; meetingType: string; createdBy: number }>(
      'SELECT id, title, unit_id AS unitId, meeting_type AS meetingType, created_by AS createdBy FROM board_meetings WHERE id = ?',
      [meetingId],
    );
    if (!meeting) return res.status(404).json({ error: 'Toplantı bulunamadı.' });
    if (
      !canAccessMeeting(req.authz!, {
        meetingType: meeting.meetingType,
        unitId: meeting.unitId !== null ? Number(meeting.unitId) : null,
        createdBy: Number(meeting.createdBy),
      })
    ) {
      return res.status(403).json({ error: 'Bu toplantıdan görev oluşturma yetkiniz yok.' });
    }

    const {
      actionTitle,
      title,
      assigneeId = null,
      dueDate = null,
      priority = 'normal',
      projectId = null,
      eventId = null,
      unitId = null,
    } = req.body ?? {};
    const finalTitle = String(actionTitle ?? title ?? '').trim();
    if (finalTitle.length < 2) {
      return res.status(400).json({ error: 'Aksiyon görevi başlığı zorunludur.' });
    }

    const targetUnitId = unitId ? Number(unitId) : meeting.unitId !== null ? Number(meeting.unitId) : null;
    const createCheck = canCreateTaskInUnit(req.authz!, targetUnitId);
    if (!createCheck.allowed) {
      return res.status(403).json({ error: createCheck.reason });
    }

    let resolvedProjectId: number | null = null;
    let resolvedProjectName = '';
    if (projectId !== undefined && projectId !== null && projectId !== '') {
      const proj = await dbClient.get<{ id: number; title: string; unitId: number | null }>(
        'SELECT id, title, unit_id AS unitId FROM projects WHERE id = ?',
        [Number(projectId)],
      );
      if (!proj) return res.status(404).json({ error: 'Bağlanmak istenen proje bulunamadı.' });
      if (
        !isExecutive(req.user!) &&
        proj.unitId !== null &&
        !canAccessUnitWorkspace(req.authz!, Number(proj.unitId))
      ) {
        return res.status(403).json({ error: 'Bu projeye görev bağlama yetkiniz yok.' });
      }
      resolvedProjectId = Number(proj.id);
      resolvedProjectName = proj.title;
    }

    let resolvedEventId: number | null = null;
    let resolvedEventName = '';
    if (eventId !== undefined && eventId !== null && eventId !== '') {
      const ev = await dbClient.get<{ id: number; title: string; unitId: number | null }>(
        'SELECT id, title, unit_id AS unitId FROM events WHERE id = ?',
        [Number(eventId)],
      );
      if (!ev) return res.status(404).json({ error: 'Bağlanmak istenen etkinlik bulunamadı.' });
      if (
        !isExecutive(req.user!) &&
        ev.unitId !== null &&
        !canAccessUnitWorkspace(req.authz!, Number(ev.unitId))
      ) {
        return res.status(403).json({ error: 'Bu etkinliğe görev bağlama yetkiniz yok.' });
      }
      resolvedEventId = Number(ev.id);
      resolvedEventName = ev.title;
    }

    const finalAssigneeId = assigneeId ? Number(assigneeId) : req.user!.id;
    const maxRow = await dbClient.get<{ m: number }>('SELECT COALESCE(MAX(id), 0) AS m FROM tasks');
    const code = buildTaskCode(Number(maxRow?.m || 0) + 1);
    const ins = await dbClient.run(
      `INSERT INTO tasks (code, title, description, status, priority, unit_id, project_id, project_name, meeting_id, event_id, event_name, creator_id, assignee_id, due_date)
       VALUES (?, ?, ?, 'planned', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        code,
        finalTitle,
        `Toplantı aksiyonu (${meeting.title})`,
        ['low', 'normal', 'high', 'critical'].includes(priority) ? priority : 'normal',
        targetUnitId,
        resolvedProjectId,
        resolvedProjectName,
        meetingId,
        resolvedEventId,
        resolvedEventName,
        req.user!.id,
        finalAssigneeId,
        dueDate || null,
      ],
    );
    const taskId = Number(ins.lastInsertRowid);

    if (finalAssigneeId !== req.user!.id) {
      await createDedupedNotificationAsync({
        userId: finalAssigneeId,
        category: 'task',
        title: `Toplantı aksiyonu size atandı: ${code}`,
        message: `${meeting.title} — ${finalTitle}`,
        linkPath: '/tasks',
        dedupeKey: `task:meeting-action:${taskId}:u${finalAssigneeId}`,
      });
    }

    await writeAuditLogAsync(req.user!, 'meeting_action_to_task', 'task', taskId, {
      meetingId,
      projectId: resolvedProjectId,
      eventId: resolvedEventId,
      assigneeId: finalAssigneeId,
      code,
    });
    return res.status(201).json({
      id: taskId,
      code,
      meetingId,
      projectId: resolvedProjectId,
      eventId: resolvedEventId,
      assigneeId: finalAssigneeId,
    });
  });

  // Resolutions (ALL active Executive Board members — including non-coordinator appointed members — & explicit assignee)
  router.get('/resolutions', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const isBoardMember = isExecutiveBoardMember(req.user!, authz.snapshot);
    const canSeeAny =
      isBoardMember ||
      canAccessExecutiveBoard(req.user!) ||
      authz.snapshot.activeCoordinators.some((c) => c.userId === req.user!.id);

    const [rows, votesRows, linkedTasksRows, policy, rosterInfo, canManageBoard] = await Promise.all([
      dbClient.query<any>(
        `SELECT r.id, r.ref_code AS refCode, r.meeting_id AS meetingId, r.decision_date AS decisionDate,
                COALESCE(r.proposal_title, '') AS proposalTitle,
                r.decision_text AS decisionText, r.responsible_unit_id AS responsibleUnitId,
                u.name AS responsibleUnitName, r.responsible_user_id AS responsibleUserId,
                ru.full_name AS responsibleUserName, r.deadline, r.status,
                COALESCE(r.voting_status, 'not_started') AS votingStatus,
                r.voting_opened_at AS votingOpenedAt,
                r.voting_closes_at AS votingClosesAt,
                r.voting_closed_at AS votingClosedAt,
                r.voting_result_summary_json AS votingResultSummaryJson,
                COALESCE(r.execution_status, 'not_started') AS executionStatus,
                r.revision_history_json AS revisionHistoryJson, r.created_at AS createdAt
         FROM board_resolutions r
         LEFT JOIN units u ON u.id = r.responsible_unit_id
         LEFT JOIN users ru ON ru.id = r.responsible_user_id
         ORDER BY r.decision_date DESC, r.id DESC`,
      ),
      dbClient.query<any>(
        `SELECT v.id, v.resolution_id AS resolutionId, v.voter_id AS voterId,
                u.full_name AS voterName, v.vote, COALESCE(v.vote_weight, 1) AS weight,
                COALESCE(v.rationale, '') AS rationale, v.voted_at AS castAt
         FROM board_resolution_votes v
         JOIN users u ON u.id = v.voter_id
         ORDER BY v.voted_at ASC`,
      ),
      dbClient.query<any>(
        `SELECT t.id, t.code, t.title, t.status, t.priority, t.resolution_id AS resolutionId,
                t.resolution_item_key AS resolutionItemKey, t.unit_id AS unitId, u.name AS unitName,
                t.assignee_id AS assigneeId, au.full_name AS assigneeName, t.due_date AS dueDate
         FROM tasks t
         LEFT JOIN units u ON u.id = t.unit_id
         LEFT JOIN users au ON au.id = t.assignee_id
         WHERE t.resolution_id IS NOT NULL
         ORDER BY t.id ASC`,
      ),
      getBoardVotingPolicyAsync(),
      getEligibleBoardRosterAsync(),
      isBoardChairOrExecAsync(req),
    ]);

    const allowed = rows.filter((r) =>
      canAccessResolution(authz, {
        responsibleUnitId: r.responsibleUnitId !== null ? Number(r.responsibleUnitId) : null,
        responsibleUserId: r.responsibleUserId !== null ? Number(r.responsibleUserId) : null,
      }),
    );

    if (!canSeeAny && allowed.length === 0) {
      return res.status(403).json({ error: 'Yürütme Kurulu karar kayıtlarına erişim yetkiniz bulunmamaktadır.' });
    }

    const votesByRes = new Map<number, any[]>();
    for (const v of votesRows) {
      const rid = Number(v.resolutionId);
      const list = votesByRes.get(rid) || [];
      list.push({
        id: Number(v.id),
        voterId: Number(v.voterId),
        voterName: v.voterName,
        vote: v.vote as BoardVoteChoice,
        weight: Number(v.weight || 1),
        rationale: v.rationale || '',
        castAt: v.castAt,
      });
      votesByRes.set(rid, list);
    }

    const tasksByRes = new Map<number, any[]>();
    for (const t of linkedTasksRows) {
      const rid = Number(t.resolutionId);
      const list = tasksByRes.get(rid) || [];
      list.push({
        id: Number(t.id),
        code: t.code,
        title: t.title,
        status: t.status,
        priority: t.priority,
        resolutionItemKey: t.resolutionItemKey || null,
        unitId: t.unitId !== null ? Number(t.unitId) : null,
        unitName: t.unitName || null,
        assigneeId: t.assigneeId !== null ? Number(t.assigneeId) : null,
        assigneeName: t.assigneeName || null,
        dueDate: t.dueDate || null,
      });
      tasksByRes.set(rid, list);
    }

    res.json({
      votingPolicy: policy,
      eligibleMemberCount: rosterInfo.eligibleUserIds.length,
      canManageBoard,
      isBoardMember,
      resolutions: allowed.map((r) => {
        const rid = Number(r.id);
        const votes = votesByRes.get(rid) || [];
        const linkedTasks = tasksByRes.get(rid) || [];
        const storedEval = safeJsonParse<any>(r.votingResultSummaryJson, null);
        const liveEval = evaluateBoardVoting({
          policy,
          eligibleMemberCount: rosterInfo.eligibleUserIds.length,
          ballots: votes.map((v) => ({ voterId: v.voterId, vote: v.vote, weight: v.weight })),
          chairpersonUserId: rosterInfo.chairpersonUserId,
        });
        const executionSummary = computeResolutionExecutionSummary(linkedTasks);
        return {
          ...r,
          id: rid,
          votes,
          myVote: votes.find((v) => v.voterId === req.user!.id)?.vote || null,
          votingEvaluation: r.votingStatus === 'closed' && storedEval ? storedEval : liveEval,
          linkedTasks,
          executionSummary,
          revisionHistory: safeJsonParse<{ date: string; note: string }[]>(r.revisionHistoryJson, []),
        };
      }),
    });
  });

  router.post('/resolutions', requireAuth, async (req: AuthedRequest, res) => {
    const isBoardMember = isExecutiveBoardMember(req.user!, req.authz!.snapshot);
    const isChairOrExec = await isBoardChairOrExecAsync(req);
    if (!isBoardMember) {
      return res.status(403).json({
        error: 'Karar önerisi yalnızca aktif Yürütme Kurulu üyeleri tarafından oluşturulabilir.',
      });
    }
    const {
      meetingId,
      decisionDate,
      proposalTitle = '',
      decisionText,
      responsibleUnitId,
      responsibleUserId,
      deadline,
      status,
    } = req.body ?? {};
    if (!decisionText || String(decisionText).trim().length < 5) {
      return res.status(400).json({ error: 'Karar metni zorunludur.' });
    }

    const allowedResolutionStatuses = new Set(['draft', 'under_review', 'adopted', 'in_progress', 'completed', 'cancelled']);
    let finalStatus = status && allowedResolutionStatuses.has(String(status)) ? String(status) : 'draft';

    // Non-chair/non-exec EB members may submit proposals (`draft` / `under_review`), never directly adopt
    if (!isChairOrExec && !['draft', 'under_review'].includes(finalStatus)) {
      return res.status(403).json({
        error: 'Kurul üyeleri karar önerisini taslak veya inceleme durumunda açabilir; kesinleştirme oylama ile yapılır.',
      });
    }

    // CRITICAL GOVERNANCE GUARD: Cannot mark a proposal as `adopted` until voting policy is explicitly configured
    if (finalStatus === 'adopted') {
      const policy = await getBoardVotingPolicyAsync();
      if (!policy.configured) {
        return res.status(409).json({
          error:
            'Kurul yeter sayı ve karar çoğunluğu kuralları henüz yapılandırılmadığı için öneri doğrudan kesinleşmiş karar olarak kaydedilemez. Önce oylama kurallarını yapılandırın veya taslak olarak kaydedin.',
          code: 'VOTING_POLICY_UNCONFIGURED',
        });
      }
    }

    const year = new Date(decisionDate || Date.now()).getFullYear();
    const countRow = await dbClient.get<{ c: number }>(
      'SELECT COUNT(*) AS c FROM board_resolutions WHERE ref_code LIKE ?',
      [`YK-${year}-%`],
    );
    const refCode = buildResolutionRefCode(year, Number(countRow?.c || 0) + 1);

    const ins = await dbClient.run(
      `INSERT INTO board_resolutions
       (ref_code, meeting_id, decision_date, proposal_title, decision_text, responsible_unit_id, responsible_user_id,
        deadline, status, voting_status, execution_status, revision_history_json, approved_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'not_started', 'not_started', ?, ?)`,
      [
        refCode,
        meetingId ? Number(meetingId) : null,
        decisionDate || new Date().toISOString().slice(0, 10),
        String(proposalTitle || '').trim(),
        String(decisionText).trim(),
        responsibleUnitId ? Number(responsibleUnitId) : null,
        responsibleUserId ? Number(responsibleUserId) : null,
        deadline || null,
        finalStatus,
        JSON.stringify([{ date: new Date().toISOString().slice(0, 10), note: `${req.user!.fullName} tarafından kaydedildi.` }]),
        finalStatus === 'adopted' ? req.user!.id : null,
      ],
    );

    const resolutionId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'resolution_created', 'board_resolution', resolutionId, {
      refCode,
      status: finalStatus,
    });
    res.status(201).json({ id: resolutionId, refCode, status: finalStatus });
  });

  router.patch('/resolutions/:id', requireAuth, async (req: AuthedRequest, res) => {
    const isChairOrExec = await isBoardChairOrExecAsync(req);
    if (!isChairOrExec) {
      return res.status(403).json({ error: 'Karar kaydı güncelleme yetkisi Kurul Başkanı ve yürütmeye aittir.' });
    }
    const id = Number(req.params.id);
    const existing = await dbClient.get<{ rev: string; status: string }>(
      'SELECT revision_history_json AS rev, status FROM board_resolutions WHERE id = ?',
      [id],
    );
    if (!existing) return res.status(404).json({ error: 'Karar bulunamadı.' });

    const { status, note, proposalTitle, responsibleUnitId, responsibleUserId, deadline } = req.body ?? {};
    if (status === 'adopted' && existing.status !== 'adopted') {
      const policy = await getBoardVotingPolicyAsync();
      if (!policy.configured) {
        return res.status(409).json({
          error:
            'Kurul yeter sayı ve karar çoğunluğu kuralları henüz yapılandırılmamıştır. Öneri kesinleşmiş karar olarak onaylanamaz.',
          code: 'VOTING_POLICY_UNCONFIGURED',
        });
      }
    }

    const rev = safeJsonParse<{ date: string; note: string }[]>(existing.rev, []);
    rev.push({
      date: new Date().toISOString().slice(0, 10),
      note: note ? `${req.user!.fullName}: ${String(note)}` : `${req.user!.fullName} durum güncelledi (${status || existing.status}).`,
    });

    await dbClient.run(
      `UPDATE board_resolutions
       SET status = COALESCE(?, status),
           proposal_title = COALESCE(?, proposal_title),
           responsible_unit_id = CASE WHEN ? = 1 THEN ? ELSE responsible_unit_id END,
           responsible_user_id = CASE WHEN ? = 1 THEN ? ELSE responsible_user_id END,
           deadline = CASE WHEN ? = 1 THEN ? ELSE deadline END,
           revision_history_json = ?
       WHERE id = ?`,
      [
        status || null,
        proposalTitle !== undefined ? String(proposalTitle).trim() : null,
        responsibleUnitId !== undefined ? 1 : 0,
        responsibleUnitId ? Number(responsibleUnitId) : null,
        responsibleUserId !== undefined ? 1 : 0,
        responsibleUserId ? Number(responsibleUserId) : null,
        deadline !== undefined ? 1 : 0,
        deadline || null,
        JSON.stringify(rev),
        id,
      ],
    );
    await writeAuditLogAsync(req.user!, 'resolution_updated', 'board_resolution', id, { status });
    res.json({ ok: true });
  });

  // Executive Requests (GAD <-> SG)
  router.get('/executive-requests', requireAuth, async (req: AuthedRequest, res) => {
    if (!canAccessExecutiveBoard(req.user!)) {
      return res.status(403).json({ error: 'Yürütme taleplerine erişim yetkiniz bulunmamaktadır.' });
    }
    const rows = await dbClient.query(
      `SELECT r.id, r.title, r.description, r.priority, r.status, r.due_date AS dueDate,
              r.resolution_note AS resolutionNote, r.created_at AS createdAt,
              reqU.full_name AS requestedByName, asgU.full_name AS assignedToName
       FROM executive_requests r
       JOIN users reqU ON reqU.id = r.requested_by
       LEFT JOIN users asgU ON asgU.id = r.assigned_to
       ORDER BY r.created_at DESC`,
    );
    res.json({ requests: rows });
  });

  router.post('/executive-requests', requireAuth, async (req: AuthedRequest, res) => {
    if (!canAccessExecutiveBoard(req.user!)) {
      return res.status(403).json({ error: 'Yürütme talebi oluşturma yetkiniz bulunmamaktadır.' });
    }
    const { title, description, priority, assignedTo, dueDate } = req.body ?? {};
    if (!title) return res.status(400).json({ error: 'Talep başlığı zorunludur.' });

    const ins = await dbClient.run(
      `INSERT INTO executive_requests (title, description, priority, requested_by, assigned_to, due_date)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        String(title).trim(),
        String(description || '').trim(),
        priority || 'normal',
        req.user!.id,
        assignedTo ? Number(assignedTo) : req.user!.id,
        dueDate || null,
      ],
    );
    const reqId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'executive_request_created', 'executive_request', reqId, { title });
    res.status(201).json({ id: reqId });
  });

  router.patch('/executive-requests/:id', requireAuth, async (req: AuthedRequest, res) => {
    if (!canAccessExecutiveBoard(req.user!)) {
      return res.status(403).json({ error: 'Bu talebi güncelleme yetkiniz bulunmamaktadır.' });
    }
    const id = Number(req.params.id);
    const { status, resolutionNote } = req.body ?? {};
    await dbClient.run(
      `UPDATE executive_requests
       SET status = COALESCE(?, status),
           resolution_note = COALESCE(?, resolution_note),
           updated_at = ?
       WHERE id = ?`,
      [status || null, resolutionNote !== undefined ? String(resolutionNote) : null, utcNowSql(), id],
    );
    res.json({ ok: true });
  });

  // Approvals (filtered by executive, requester, or owning unit coordinator)
  router.get('/approvals', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const rows = await dbClient.query<any>(
      `SELECT a.id, a.title, a.category, a.summary, a.unit_id AS unitId, u.name AS unitName,
              a.requested_by AS requestedBy, reqU.full_name AS requestedByName,
              a.status, a.review_note AS reviewNote, a.decided_at AS decidedAt,
              revU.full_name AS reviewerName, a.created_at AS createdAt
       FROM approvals a
       LEFT JOIN units u ON u.id = a.unit_id
       JOIN users reqU ON reqU.id = a.requested_by
       LEFT JOIN users revU ON revU.id = a.reviewer_id
       ORDER BY a.created_at DESC`,
    );

    const allowed = rows.filter((a) =>
      canAccessApproval(authz, {
        unitId: a.unitId !== null ? Number(a.unitId) : null,
        requestedBy: Number(a.requestedBy),
      }),
    );
    res.json({ approvals: allowed });
  });

  router.post('/approvals', requireAuth, async (req: AuthedRequest, res) => {
    const { title, category, summary, unitId } = req.body ?? {};
    if (!title || !category) return res.status(400).json({ error: 'Onay başlığı ve kategorisi zorunludur.' });

    const numericUnitId = unitId ? Number(unitId) : null;
    const isAllowed =
      isExecutive(req.user!) ||
      req.authz!.snapshot.activeCoordinators.some((c) => c.userId === req.user!.id) ||
      req.authz!.snapshot.activeResponsibles.some((r) => r.userId === req.user!.id);
    if (!isAllowed) {
      return res.status(403).json({ error: 'Onay talebi oluşturma yetkisi Yürütme ve birim yetkililerine aittir.' });
    }

    const ins = await dbClient.run(
      `INSERT INTO approvals (title, category, summary, unit_id, requested_by, status)
       VALUES (?, ?, ?, ?, ?, 'submitted')`,
      [String(title).trim(), String(category).trim(), String(summary || '').trim(), numericUnitId, req.user!.id],
    );

    const approvalId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'approval_submitted', 'approval', approvalId, { title, category });
    res.status(201).json({ id: approvalId });
  });

  router.patch('/approvals/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<{
      id: number;
      category: string;
      unitId: number | null;
      requestedBy: number;
    }>(
      'SELECT id, category, unit_id AS unitId, requested_by AS requestedBy FROM approvals WHERE id = ?',
      [id],
    );
    if (!existing) {
      return res.status(404).json({ error: 'Onay kaydı bulunamadı.' });
    }

    const decisionAuth = canDecideApproval(req.authz!, {
      category: existing.category,
      unitId: existing.unitId !== null ? Number(existing.unitId) : null,
      requestedBy: Number(existing.requestedBy),
    });
    if (!decisionAuth.allowed) {
      return res.status(403).json({ error: decisionAuth.reason });
    }

    const { status, reviewNote } = req.body ?? {};
    await dbClient.run(
      `UPDATE approvals
       SET status = COALESCE(?, status),
           review_note = COALESCE(?, review_note),
           reviewer_id = ?,
           decided_at = ?
       WHERE id = ?`,
      [status || null, reviewNote !== undefined ? String(reviewNote) : null, req.user!.id, utcNowSql(), id],
    );

    await writeAuditLogAsync(req.user!, 'approval_decided', 'approval', id, {
      status,
      category: existing.category,
      unitId: existing.unitId,
    });
    res.json({ ok: true });
  });

  return router;
}
