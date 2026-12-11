import type { Router } from 'express';
import { canAccessUnitWorkspace, isExecutive } from '../../domain/authorization.ts';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { requireAuth, requireInternalUser, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import {
  createGoogleCalendarEventWithMeet,
  createGoogleDocRecord,
  disconnectUserGoogleWorkspace,
  getGoogleWorkspaceEnvStatus,
  getUserGoogleConnection,
  logGoogleSync,
} from '../integrations/googleWorkspace.ts';

function isSafeHttpsUrl(raw: string): boolean {
  if (!raw) return true;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function createGoogleWorkspaceRouter(): Router {
  const router = createAsyncRouter();
  router.use('/google-workspace', requireAuth, requireInternalUser);

  router.get('/google-workspace/status', async (req: AuthedRequest, res) => {
    const env = getGoogleWorkspaceEnvStatus();
    const connection = await getUserGoogleConnection(req.user!.id);
    const logs = await dbClient.query<any>(
      `SELECT l.id, l.service_name AS serviceName, l.action_type AS actionType,
              l.entity_type AS entityType, l.entity_id AS entityId,
              l.external_id AS externalId, l.status, l.message, l.created_at AS createdAt,
              u.full_name AS actorName
       FROM google_sync_logs l
       LEFT JOIN users u ON u.id = l.user_id
       WHERE ? = 1 OR l.user_id = ?
       ORDER BY l.id DESC LIMIT 30`,
      [isExecutive(req.authz!.actor) ? 1 : 0, req.user!.id],
    );

    const syncedEventsRow = await dbClient.get<{ c: number }>(
      "SELECT COUNT(*) AS c FROM calendar_events WHERE google_event_id != ''",
    );
    const meetMeetingsRow = await dbClient.get<{ c: number }>(
      "SELECT COUNT(*) AS c FROM board_meetings WHERE google_meet_url != ''",
    );
    const linkedDocsRow = await dbClient.get<{ c: number }>(
      "SELECT COUNT(*) AS c FROM documents WHERE google_drive_url != '' OR google_doc_id != ''",
    );

    return res.json({
      configured: env.oauthConfigured,
      connected: Boolean(connection?.isConnected),
      env,
      connection: connection || {
        googleEmail: '',
        calendarId: 'primary',
        driveFolderId: '',
        isConnected: false,
        scopes: [],
      },
      stats: {
        syncedCalendarEvents: Number(syncedEventsRow?.c || 0),
        meetingsWithMeetLink: Number(meetMeetingsRow?.c || 0),
        linkedDriveDocs: Number(linkedDocsRow?.c || 0),
      },
      mailArchitecture: {
        primaryInstitutionalMail: 'Hostinger Kurumsal E-posta (SMTP / IMAP)',
        hostingerConfigured: env.hostingerMailConfigured,
        gmailStatus: connection?.isConnected ? 'İsteğe Bağlı Kişisel Bağlantı Hazır' : 'Bağlı Değil (Hostinger E-posta Ayrıdır)',
      },
      logs,
    });
  });

  router.put('/google-workspace/preferences', async (req: AuthedRequest, res) => {
    const { googleEmail = '', calendarId = 'primary', driveFolderId = '' } = req.body || {};
    const existing = await dbClient.get<{ id: number }>(
      `SELECT id FROM google_workspace_connections WHERE user_id = ? AND scope_type = 'user' LIMIT 1`,
      [req.user!.id],
    );
    if (existing) {
      await dbClient.run(
        `UPDATE google_workspace_connections
         SET google_email = ?, calendar_id = ?, drive_folder_id = ?, updated_at = ?
         WHERE id = ?`,
        [
          String(googleEmail).trim(),
          String(calendarId || 'primary').trim(),
          String(driveFolderId).trim(),
          utcNowSql(),
          existing.id,
        ],
      );
    } else {
      await dbClient.run(
        `INSERT INTO google_workspace_connections (user_id, scope_type, google_email, calendar_id, drive_folder_id, is_connected)
         VALUES (?, 'user', ?, ?, ?, 0)`,
        [req.user!.id, String(googleEmail).trim(), String(calendarId || 'primary').trim(), String(driveFolderId).trim()],
      );
    }
    await writeAuditLogAsync(req.user!, 'google_workspace.preferences.updated', 'google_workspace', req.user!.id, {
      calendarId,
    });
    return res.json({ ok: true });
  });

  router.post('/google-workspace/disconnect', async (req: AuthedRequest, res) => {
    await disconnectUserGoogleWorkspace(req.user!);
    return res.json({ ok: true });
  });

  // Sync a calendar event or create Google Meet link
  router.post('/google-workspace/calendar/sync', async (req: AuthedRequest, res) => {
    const { calendarEventId, createMeet = false } = req.body || {};
    if (!calendarEventId) {
      return res.status(400).json({ error: 'Senkronize edilecek takvim kaydı seçilmelidir.' });
    }
    const ev = await dbClient.get<any>('SELECT * FROM calendar_events WHERE id = ?', [Number(calendarEventId)]);
    if (!ev) return res.status(404).json({ error: 'Takvim kaydı bulunamadı.' });

    if (ev.unit_id && !isExecutive(req.authz!.actor) && !canAccessUnitWorkspace(req.authz!, Number(ev.unit_id))) {
      return res.status(403).json({ error: 'Bu takvim kaydını senkronize etme yetkiniz yok.' });
    }

    const startIso = String(ev.start_at).includes('T') ? String(ev.start_at) : `${ev.start_at}T19:00:00+03:00`;
    const endIso = ev.end_at
      ? String(ev.end_at).includes('T')
        ? String(ev.end_at)
        : `${ev.end_at}T20:00:00+03:00`
      : startIso;

    const result = await createGoogleCalendarEventWithMeet({
      userId: req.user!.id,
      title: ev.title,
      description: ev.description || '',
      startIso,
      endIso,
      recurrenceRule: ev.recurrence_rule || '',
      createMeet: Boolean(createMeet),
    });

    if (!result.ok) {
      return res.status(result.unconfigured ? 400 : 502).json({
        ok: false,
        unconfigured: Boolean(result.unconfigured),
        error: result.error,
      });
    }

    await dbClient.run(
      `UPDATE calendar_events
       SET google_event_id = ?, google_meet_url = COALESCE(NULLIF(?, ''), google_meet_url),
           last_synced_at = ?, sync_status = 'synced'
       WHERE id = ?`,
      [result.googleEventId || '', result.googleMeetUrl || '', utcNowSql(), ev.id],
    );
    await writeAuditLogAsync(req.user!, 'google_calendar.event.synced', 'calendar_event', ev.id, {
      googleEventId: result.googleEventId,
    });
    return res.json({
      ok: true,
      googleEventId: result.googleEventId,
      googleMeetUrl: result.googleMeetUrl,
      htmlLink: result.htmlLink,
    });
  });

  // Create Google Meet for a Board or Unit Meeting (or attach a validated manual https://meet.google.com link)
  router.post('/google-workspace/meetings/:id/meet', async (req: AuthedRequest, res) => {
    const meetingId = Number(req.params.id);
    const meeting = await dbClient.get<any>('SELECT * FROM board_meetings WHERE id = ?', [meetingId]);
    if (!meeting) return res.status(404).json({ error: 'Toplantı kaydı bulunamadı.' });

    if (meeting.unit_id && !isExecutive(req.authz!.actor) && !canAccessUnitWorkspace(req.authz!, Number(meeting.unit_id))) {
      return res.status(403).json({ error: 'Bu toplantı üzerinde Google Meet işlemi yapma yetkiniz yok.' });
    }
    if (!meeting.unit_id && !isExecutive(req.authz!.actor)) {
      return res.status(403).json({ error: 'Yürütme Kurulu toplantısı için yetkiniz yok.' });
    }

    const manualMeetUrl = String(req.body?.manualMeetUrl || '').trim();
    if (manualMeetUrl) {
      if (!isSafeHttpsUrl(manualMeetUrl)) {
        return res.status(400).json({ error: 'Toplantı bağlantısı geçerli bir HTTPS adresi olmalıdır.' });
      }
      await dbClient.run('UPDATE board_meetings SET google_meet_url = ? WHERE id = ?', [manualMeetUrl, meetingId]);
      await logGoogleSync({
        userId: req.user!.id,
        serviceName: 'meet',
        actionType: 'attach_manual_link',
        entityType: 'board_meeting',
        entityId: meetingId,
        status: 'success',
        message: 'Toplantıya Google Meet bağlantısı eklendi.',
      });
      return res.json({ ok: true, googleMeetUrl: manualMeetUrl, mode: 'manual' });
    }

    const startDate = String(meeting.meeting_date || new Date().toISOString().slice(0, 10));
    const startIso = startDate.includes('T') ? startDate : `${startDate}T20:00:00+03:00`;
    const durationMin = Math.min(180, Math.max(15, Number(meeting.duration_minutes || 60)));
    const endIso = new Date(new Date(startIso).getTime() + durationMin * 60_000).toISOString();

    const result = await createGoogleCalendarEventWithMeet({
      userId: req.user!.id,
      title: meeting.title,
      description: meeting.agenda || '',
      startIso,
      endIso,
      recurrenceRule: meeting.recurrence_rule || '',
      createMeet: true,
    });

    if (!result.ok) {
      return res.status(result.unconfigured ? 400 : 502).json({
        ok: false,
        unconfigured: Boolean(result.unconfigured),
        error: result.error,
      });
    }

    await dbClient.run(
      'UPDATE board_meetings SET google_event_id = ?, google_meet_url = ? WHERE id = ?',
      [result.googleEventId || '', result.googleMeetUrl || '', meetingId],
    );
    return res.json({
      ok: true,
      googleEventId: result.googleEventId,
      googleMeetUrl: result.googleMeetUrl,
      mode: 'google_api',
    });
  });

  // Create or link a Google Doc for a meeting or document
  router.post('/google-workspace/docs/create', async (req: AuthedRequest, res) => {
    const { title, meetingId = null, manualDocUrl = '' } = req.body || {};
    if (!title || String(title).trim().length < 2) {
      return res.status(400).json({ error: 'Doküman başlığı zorunludur.' });
    }

    if (manualDocUrl) {
      const cleanUrl = String(manualDocUrl).trim();
      if (!isSafeHttpsUrl(cleanUrl)) {
        return res.status(400).json({ error: 'Google Doküman/Drive bağlantısı geçerli bir HTTPS adresi olmalıdır.' });
      }
      if (meetingId) {
        await dbClient.run('UPDATE board_meetings SET google_doc_url = ? WHERE id = ?', [cleanUrl, Number(meetingId)]);
      }
      await logGoogleSync({
        userId: req.user!.id,
        serviceName: 'docs',
        actionType: 'attach_manual_doc',
        entityType: meetingId ? 'board_meeting' : 'document',
        entityId: meetingId || '',
        status: 'success',
        message: `"${String(title).trim()}" doküman bağlantısı kaydedildi.`,
      });
      return res.json({ ok: true, documentUrl: cleanUrl, mode: 'manual' });
    }

    const result = await createGoogleDocRecord({ userId: req.user!.id, title: String(title).trim() });
    if (!result.ok) {
      return res.status(result.unconfigured ? 400 : 502).json({
        ok: false,
        unconfigured: Boolean(result.unconfigured),
        error: result.error,
      });
    }

    if (meetingId) {
      await dbClient.run('UPDATE board_meetings SET google_doc_id = ?, google_doc_url = ? WHERE id = ?', [
        result.documentId || '',
        result.documentUrl || '',
        Number(meetingId),
      ]);
    }

    return res.status(201).json({
      ok: true,
      documentId: result.documentId,
      documentUrl: result.documentUrl,
      mode: 'google_api',
    });
  });

  return router;
}
