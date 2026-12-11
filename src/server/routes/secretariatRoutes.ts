import type { Router } from 'express';
import { canAccessExecutiveBoard } from '../../domain/governance.ts';
import { buildResolutionRefCode } from '../../domain/tasks.ts';
import {
  canAccessApproval,
  canAccessMeeting,
  canAccessResolution,
  canCreateMeeting,
  hasUnitPermission,
  isExecutive,
} from '../../domain/authorization.ts';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { safeJsonParse } from '../security.ts';
import { requireAuth, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';

import { buildTaskCode } from '../../domain/tasks.ts';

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

  // Dynamic Executive Board Members (Chair = active Secretary General + all active Unit Coordinators)
  router.get('/secretariat/board-members', requireAuth, async (_req: AuthedRequest, res) => {
    const [chair, gad, coordinators] = await Promise.all([
      dbClient.get<{ id: number; fullName: string; title: string; globalRole: string }>(
        `SELECT id, full_name AS fullName, title, global_role AS globalRole
         FROM users WHERE global_role = 'secretary_general' AND is_active = 1 ORDER BY id ASC LIMIT 1`,
      ),
      dbClient.get<{ id: number; fullName: string; title: string; globalRole: string }>(
        `SELECT id, full_name AS fullName, title, global_role AS globalRole
         FROM users WHERE global_role = 'general_artistic_director' AND is_active = 1 ORDER BY id ASC LIMIT 1`,
      ),
      dbClient.query<{
        userId: number;
        fullName: string;
        title: string;
        globalRole: string;
        unitId: number;
        unitName: string;
        unitSlug: string;
        assignedAt: string;
      }>(
        `SELECT u.id AS userId, u.full_name AS fullName, u.title, u.global_role AS globalRole,
                un.id AS unitId, un.name AS unitName, un.slug AS unitSlug, c.assigned_at AS assignedAt
         FROM active_unit_coordinators c
         JOIN users u ON u.id = c.user_id AND u.is_active = 1
         JOIN units un ON un.id = c.unit_id AND un.is_active = 1
         ORDER BY un.sort_order ASC, un.id ASC`,
      ),
    ]);

    const members: Array<{
      userId: number;
      fullName: string;
      title: string;
      globalRole: string;
      unitId: number | null;
      unitName: string | null;
      boardRole: string;
    }> = [];
    if (chair) {
      members.push({
        userId: Number(chair.id),
        fullName: chair.fullName,
        title: chair.title,
        globalRole: chair.globalRole,
        unitId: null,
        unitName: null,
        boardRole: 'Yürütme Kurulu Başkanı (Genel Sekreter)',
      });
    }
    if (gad && (!chair || Number(gad.id) !== Number(chair.id))) {
      members.push({
        userId: Number(gad.id),
        fullName: gad.fullName,
        title: gad.title,
        globalRole: gad.globalRole,
        unitId: null,
        unitName: null,
        boardRole: 'Genel Sanat Yönetmeni (Doğal Üye)',
      });
    }
    for (const c of coordinators) {
      members.push({
        userId: Number(c.userId),
        fullName: c.fullName,
        title: c.title,
        globalRole: c.globalRole,
        unitId: Number(c.unitId),
        unitName: c.unitName,
        boardRole: `${c.unitName} Koordinatörü`,
      });
    }

    return res.json({
      chair: chair || null,
      generalArtisticDirector: gad || null,
      coordinators,
      members,
      governanceRule:
        'Yürütme Kurulu, Genel Sekreter başkanlığında tüm aktif Birim Koordinatörlerinden oluşur (atanan koordinatörler otomatik senkronize edilir).',
      recurrencePolicy: {
        cadence: 'Ayda 2 kez (Her ayın 2. ve 4. Pazartesi akşamı)',
        defaultDurationMinutes: 60,
        rrule: 'FREQ=MONTHLY;BYDAY=2MO,4MO',
        timeConfigurableNote: 'Başlangıç saati Genel Sekreter tarafından belirlenir.',
      },
    });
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
        durationMinutes: Number(m.durationMinutes || 60),
        agenda: safeJsonParse<string[]>(m.agendaJson, []),
        attendees: safeJsonParse<{ userId?: number; name: string; status?: string }[]>(m.attendeesJson, []),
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

    const check = canCreateMeeting(req.authz!, finalType, numericUnitId);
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

    const canEdit =
      isExecutive(req.user!) ||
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
    await dbClient.run('DELETE FROM board_meetings WHERE id = ?', [id]);
    await writeAuditLogAsync(req.user!, 'meeting_deleted', 'board_meeting', id, {});
    return res.json({ ok: true });
  });

  // Convert a meeting action item into a real persisted task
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

    const { actionTitle, title, assigneeId = null, dueDate = null, priority = 'normal' } = req.body ?? {};
    const finalTitle = String(actionTitle ?? title ?? '').trim();
    if (finalTitle.length < 2) {
      return res.status(400).json({ error: 'Aksiyon görevi başlığı zorunludur.' });
    }

    const maxRow = await dbClient.get<{ m: number }>('SELECT COALESCE(MAX(id), 0) AS m FROM tasks');
    const code = buildTaskCode(Number(maxRow?.m || 0) + 1);
    const ins = await dbClient.run(
      `INSERT INTO tasks (code, title, description, status, priority, unit_id, creator_id, assignee_id, due_date)
       VALUES (?, ?, ?, 'planned', ?, ?, ?, ?, ?)`,
      [
        code,
        finalTitle,
        `Toplantı aksiyonu (${meeting.title})`,
        ['low', 'normal', 'high', 'critical'].includes(priority) ? priority : 'normal',
        meeting.unitId !== null ? Number(meeting.unitId) : null,
        req.user!.id,
        assigneeId ? Number(assigneeId) : req.user!.id,
        dueDate || null,
      ],
    );
    const taskId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'meeting_action_to_task', 'task', taskId, { meetingId, code });
    return res.status(201).json({ id: taskId, code });
  });

  // Resolutions (Executive Board & Coordinators & explicit assignee only)
  router.get('/resolutions', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const canSeeAny =
      canAccessExecutiveBoard(req.user!) ||
      authz.snapshot.activeCoordinators.some((c) => c.userId === req.user!.id);

    const rows = await dbClient.query<any>(
      `SELECT r.id, r.ref_code AS refCode, r.meeting_id AS meetingId, r.decision_date AS decisionDate,
              r.decision_text AS decisionText, r.responsible_unit_id AS responsibleUnitId,
              u.name AS responsibleUnitName, r.responsible_user_id AS responsibleUserId,
              ru.full_name AS responsibleUserName, r.deadline, r.status,
              r.revision_history_json AS revisionHistoryJson, r.created_at AS createdAt
       FROM board_resolutions r
       LEFT JOIN units u ON u.id = r.responsible_unit_id
       LEFT JOIN users ru ON ru.id = r.responsible_user_id
       ORDER BY r.decision_date DESC, r.id DESC`,
    );

    const allowed = rows.filter((r) =>
      canAccessResolution(authz, {
        responsibleUnitId: r.responsibleUnitId !== null ? Number(r.responsibleUnitId) : null,
        responsibleUserId: r.responsibleUserId !== null ? Number(r.responsibleUserId) : null,
      }),
    );

    if (!canSeeAny && allowed.length === 0) {
      return res.status(403).json({ error: 'Yürütme Kurulu karar kayıtlarına erişim yetkiniz bulunmamaktadır.' });
    }

    res.json({
      resolutions: allowed.map((r) => ({
        ...r,
        revisionHistory: safeJsonParse<{ date: string; note: string }[]>(r.revisionHistoryJson, []),
      })),
    });
  });

  router.post('/resolutions', requireAuth, async (req: AuthedRequest, res) => {
    if (!canAccessExecutiveBoard(req.user!)) {
      return res.status(403).json({ error: 'Karar kaydı yalnızca Genel Sanat Yönetmeni ve Genel Sekreter tarafından oluşturulabilir.' });
    }
    const { meetingId, decisionDate, decisionText, responsibleUnitId, responsibleUserId, deadline, status } = req.body ?? {};
    if (!decisionText || String(decisionText).trim().length < 5) {
      return res.status(400).json({ error: 'Karar metni zorunludur.' });
    }
    const year = new Date(decisionDate || Date.now()).getFullYear();
    const countRow = await dbClient.get<{ c: number }>(
      'SELECT COUNT(*) AS c FROM board_resolutions WHERE ref_code LIKE ?',
      [`YK-${year}-%`],
    );
    const refCode = buildResolutionRefCode(year, Number(countRow?.c || 0) + 1);
    const finalStatus =
      req.user!.globalRole === 'general_artistic_director' ? status || 'adopted' : 'under_review';

    const ins = await dbClient.run(
      `INSERT INTO board_resolutions (ref_code, meeting_id, decision_date, decision_text, responsible_unit_id, responsible_user_id, deadline, status, revision_history_json, approved_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        refCode,
        meetingId ? Number(meetingId) : null,
        decisionDate || new Date().toISOString().slice(0, 10),
        String(decisionText).trim(),
        responsibleUnitId ? Number(responsibleUnitId) : null,
        responsibleUserId ? Number(responsibleUserId) : null,
        deadline || null,
        finalStatus,
        JSON.stringify([{ date: new Date().toISOString().slice(0, 10), note: `${req.user!.fullName} tarafından kaydedildi.` }]),
        req.user!.globalRole === 'general_artistic_director' ? req.user!.id : null,
      ],
    );

    const resolutionId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'resolution_created', 'board_resolution', resolutionId, {
      refCode,
      status: finalStatus,
    });
    res.status(201).json({ id: resolutionId, refCode });
  });

  router.patch('/resolutions/:id', requireAuth, async (req: AuthedRequest, res) => {
    if (!canAccessExecutiveBoard(req.user!)) {
      return res.status(403).json({ error: 'Karar kaydı güncelleme yetkiniz bulunmamaktadır.' });
    }
    const id = Number(req.params.id);
    const existing = await dbClient.get<{ rev: string }>(
      'SELECT revision_history_json AS rev FROM board_resolutions WHERE id = ?',
      [id],
    );
    if (!existing) return res.status(404).json({ error: 'Karar bulunamadı.' });

    const { status, note } = req.body ?? {};
    const rev = safeJsonParse<{ date: string; note: string }[]>(existing.rev, []);
    rev.push({
      date: new Date().toISOString().slice(0, 10),
      note: note ? `${req.user!.fullName}: ${String(note)}` : `${req.user!.fullName} durum güncelledi (${status}).`,
    });

    await dbClient.run('UPDATE board_resolutions SET status = COALESCE(?, status), revision_history_json = ? WHERE id = ?', [
      status || null,
      JSON.stringify(rev),
      id,
    ]);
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
    if (req.user!.globalRole !== 'general_artistic_director') {
      return res.status(403).json({ error: 'Nihai onay kararı yalnızca Genel Sanat Yönetmeni tarafından verilebilir.' });
    }
    const id = Number(req.params.id);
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

    await writeAuditLogAsync(req.user!, 'approval_decided', 'approval', id, { status });
    res.json({ ok: true });
  });

  return router;
}
