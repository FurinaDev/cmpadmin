import type { Router } from 'express';
import {
  canAccessCalendarEvent,
  canAccessTask,
  canAccessUnitWorkspace,
  canMutateTask,
  isExecutive,
} from '../../domain/authorization.ts';
import { buildGoogleDrivePreviewUrl, parseGoogleDriveFileId } from '../../domain/tasks.ts';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { safeJsonParse } from '../security.ts';
import { requireAuth, requireInternalUser, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import {
  DEFAULT_GOOGLE_PREFERENCES,
  createGoogleCalendarEventWithMeet,
  createGoogleDocRecord,
  disconnectUserGoogleWorkspace,
  getGoogleWorkspaceEnvStatus,
  getUserGoogleConnection,
  listGoogleDriveFiles,
  logGoogleSync,
  pullGoogleCalendarEvents,
  saveGoogleConnectionTokens,
  type GoogleWorkspacePreferences,
} from '../integrations/googleWorkspace.ts';
import {
  consumeAndVerifyOAuthState,
  exchangeGoogleAuthCode,
  fetchGoogleUserInfo,
  getGoogleWorkspaceOAuthConfig,
  issueOAuthState,
  renderOAuthCallbackHtml,
} from '../integrations/googleOAuth.ts';

function isSafeHttpsUrl(raw: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const ALLOWED_DRIVE_ENTITY_TYPES = new Set([
  'task',
  'project',
  'event',
  'production',
  'funding_opportunity',
  'open_call',
  'production_lifecycle',
]);

async function checkDriveEntityAccess(
  req: AuthedRequest,
  entityType: string,
  entityId: number,
  requireWrite: boolean,
): Promise<{ ok: boolean; status?: number; error?: string }> {
  const authz = req.authz!;
  if (entityType === 'task') {
    const task = await dbClient.get<any>(
      'SELECT id, unit_id AS unitId, creator_id AS creatorId, assignee_id AS assigneeId, is_cross_unit AS isCrossUnit FROM tasks WHERE id = ?',
      [entityId],
    );
    if (!task) return { ok: false, status: 404, error: 'Görev bulunamadı.' };
    if (requireWrite) {
      const check = canMutateTask(
        authz,
        {
          unitId: task.unitId !== null ? Number(task.unitId) : null,
          creatorId: Number(task.creatorId),
          assigneeId: task.assigneeId !== null ? Number(task.assigneeId) : null,
        },
        'status_update',
      );
      if (!check.allowed) return { ok: false, status: 403, error: check.reason };
    } else if (
      !canAccessTask(authz, {
        unitId: task.unitId !== null ? Number(task.unitId) : null,
        creatorId: Number(task.creatorId),
        assigneeId: task.assigneeId !== null ? Number(task.assigneeId) : null,
        isCrossUnit: Boolean(task.isCrossUnit),
      })
    ) {
      return { ok: false, status: 403, error: 'Bu görevin eklerine erişim yetkiniz yok.' };
    }
    return { ok: true };
  }

  if (entityType === 'project') {
    const proj = await dbClient.get<any>('SELECT id, unit_id AS unitId FROM projects WHERE id = ?', [entityId]);
    if (!proj) return { ok: false, status: 404, error: 'Proje bulunamadı.' };
    if (
      requireWrite &&
      !isExecutive(authz.actor) &&
      (!proj.unitId || !canAccessUnitWorkspace(authz, Number(proj.unitId)))
    ) {
      return { ok: false, status: 403, error: 'Bu projeye bağlantı ekleme yetkiniz yok.' };
    }
    return { ok: true };
  }

  if (entityType === 'event') {
    const ev = await dbClient.get<any>('SELECT id, unit_id AS unitId FROM events WHERE id = ?', [entityId]);
    if (!ev) return { ok: false, status: 404, error: 'Etkinlik bulunamadı.' };
    if (
      requireWrite &&
      !isExecutive(authz.actor) &&
      ev.unitId &&
      !canAccessUnitWorkspace(authz, Number(ev.unitId))
    ) {
      return { ok: false, status: 403, error: 'Bu etkinliğe bağlantı ekleme yetkiniz yok.' };
    }
    return { ok: true };
  }

  return { ok: true };
}

export function createGoogleWorkspaceRouter(): Router {
  const router = createAsyncRouter();

  // Stage 6A — Google Workspace OAuth Callback (separate from Login; verified via browser-bound CSRF nonce + server state)
  const handleWorkspaceCallback = async (req: any, res: any) => {
    const cfg = getGoogleWorkspaceOAuthConfig();
    if (!cfg.configured) {
      return res.status(501).json({
        error: 'Google Workspace OAuth sunucuda yapılandırılmamış (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET eksik).',
      });
    }
    if (req.query.error) {
      return res.status(400).send(
        renderOAuthCallbackHtml({
          eventType: 'GOOGLE_WORKSPACE_ERROR',
          ok: false,
          message: 'Google Workspace bağlantı izni iptal edildi.',
          redirectPath: '/settings',
        }),
      );
    }

    const stateCheck = consumeAndVerifyOAuthState(req, res, 'workspace');
    if (!stateCheck.ok || !stateCheck.entry.userId) {
      return res.status(400).send(
        renderOAuthCallbackHtml({
          eventType: 'GOOGLE_WORKSPACE_ERROR',
          ok: false,
          message: stateCheck.ok ? 'Bağlantı kullanıcı kimliği eksik.' : stateCheck.error,
          redirectPath: '/settings',
        }),
      );
    }

    const code = String(req.query.code || '').trim();
    if (!code) {
      return res.status(400).send(
        renderOAuthCallbackHtml({
          eventType: 'GOOGLE_WORKSPACE_ERROR',
          ok: false,
          message: 'Google yetkilendirme kodu eksik.',
          redirectPath: '/settings',
        }),
      );
    }

    const tokenRes = await exchangeGoogleAuthCode({
      code,
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
      redirectUri: cfg.redirectUri,
    });
    if (!tokenRes.ok || !tokenRes.accessToken) {
      return res.status(400).send(
        renderOAuthCallbackHtml({
          eventType: 'GOOGLE_WORKSPACE_ERROR',
          ok: false,
          message: tokenRes.error || 'Google Workspace erişim belirteci alınamadı.',
          redirectPath: '/settings',
        }),
      );
    }

    const info = await fetchGoogleUserInfo(tokenRes.accessToken);
    const scopes = (tokenRes.scope || '').split(/\s+/).filter(Boolean);
    await saveGoogleConnectionTokens({
      userId: stateCheck.entry.userId,
      googleEmail: info.email || '',
      accessToken: tokenRes.accessToken,
      refreshToken: tokenRes.refreshToken,
      expiresInSeconds: tokenRes.expiresIn,
      scopes,
    });
    await logGoogleSync({
      userId: stateCheck.entry.userId,
      serviceName: 'calendar',
      actionType: 'oauth_connected',
      status: 'success',
      message: `Google Workspace hesabı (${info.email || 'Google'}) güvenli biçimde bağlandı.`,
    });

    return res.status(200).send(
      renderOAuthCallbackHtml({
        eventType: 'GOOGLE_WORKSPACE_CONNECTED',
        ok: true,
        message: 'Google Workspace bağlantısı tamamlandı.',
        redirectPath: '/settings',
      }),
    );
  };

  router.get('/google-workspace/callback', handleWorkspaceCallback);
  router.get('/google-workspace/callback/', handleWorkspaceCallback);

  router.use('/google-workspace', requireAuth, requireInternalUser);
  router.use('/drive-links', requireAuth);

  // Stage 6A — Initiate Google Workspace Connect OAuth flow with minimal scopes
  router.get('/google-workspace/oauth/url', async (req: AuthedRequest, res) => {
    const cfg = getGoogleWorkspaceOAuthConfig();
    if (!cfg.configured) {
      return res.status(501).json({
        error:
          'Google Workspace OAuth sunucuda yapılandırılmamıştır. GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET ve GOOGLE_WORKSPACE_REDIRECT_URI/APP_URL tanımlanmalıdır.',
        configured: false,
      });
    }
    const state = issueOAuthState(req, res, {
      purpose: 'workspace',
      userId: req.user!.id,
      mode: 'popup',
    });
    // Minimal scopes strictly required for Calendar events, Drive file linking, and Docs minutes (no broad Gmail/Drive full access)
    const scopes = [
      'openid',
      'email',
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/drive.file',
      'https://www.googleapis.com/auth/documents',
    ];
    const params = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: cfg.redirectUri,
      response_type: 'code',
      scope: scopes.join(' '),
      access_type: 'offline',
      prompt: 'consent select_account',
      include_granted_scopes: 'true',
      state,
    });
    return res.json({
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      redirectUri: cfg.redirectUri,
      scopes,
    });
  });

  router.get('/google-workspace/sync-logs', async (req: AuthedRequest, res) => {
    const logs = await dbClient.query<any>(
      `SELECT l.id, l.service_name AS serviceName, l.action_type AS actionType,
              l.entity_type AS entityType, l.entity_id AS entityId,
              l.external_id AS externalId, l.status, l.message, l.created_at AS createdAt,
              u.full_name AS actorName
       FROM google_sync_logs l
       LEFT JOIN users u ON u.id = l.user_id
       WHERE ? = 1 OR l.user_id = ?
       ORDER BY l.id DESC LIMIT 50`,
      [isExecutive(req.authz!.actor) ? 1 : 0, req.user!.id],
    );
    const conflicts = await dbClient.query<any>(
      `SELECT id, title, start_at AS startAt, sync_status AS syncStatus,
              sync_conflict_note AS syncConflictNote, sync_retry_count AS syncRetryCount,
              last_synced_at AS lastSyncedAt
       FROM calendar_events
       WHERE sync_status IN ('conflict', 'failed', 'deleted_remote')
       ORDER BY id DESC LIMIT 20`,
    );
    return res.json({ logs, conflicts });
  });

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
    const driveLinksRow = await dbClient.get<{ c: number }>(
      'SELECT COUNT(*) AS c FROM entity_drive_links',
    );

    const preferences = connection?.preferences || { ...DEFAULT_GOOGLE_PREFERENCES };

    return res.json({
      configured: env.oauthConfigured,
      oauthConfigured: env.oauthConfigured,
      connected: Boolean(connection?.isConnected),
      accountEmail: connection?.googleEmail || '',
      preferences,
      env,
      connection: connection || {
        googleEmail: '',
        calendarId: 'primary',
        driveFolderId: '',
        isConnected: false,
        scopes: [],
        preferences,
      },
      stats: {
        syncedCalendarEvents: Number(syncedEventsRow?.c || 0),
        meetingsWithMeetLink: Number(meetMeetingsRow?.c || 0),
        linkedDriveDocs: Number(linkedDocsRow?.c || 0) + Number(driveLinksRow?.c || 0),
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
    const body = req.body || {};
    const existing = await dbClient.get<{
      id: number;
      google_email: string;
      calendar_id: string;
      drive_folder_id: string;
      preferences_json: string | null;
    }>(
      `SELECT id, google_email, calendar_id, drive_folder_id, preferences_json FROM google_workspace_connections WHERE user_id = ? AND scope_type = 'user' LIMIT 1`,
      [req.user!.id],
    );

    const prevPrefs = safeJsonParse<Partial<GoogleWorkspacePreferences>>(existing?.preferences_json, {});
    const nextPrefs: GoogleWorkspacePreferences = {
      ...DEFAULT_GOOGLE_PREFERENCES,
      ...prevPrefs,
      ...(body.calendarSync !== undefined ? { calendarSync: Boolean(body.calendarSync) } : {}),
      ...(body.meetLinks !== undefined ? { meetLinks: Boolean(body.meetLinks) } : {}),
      ...(body.drivePicker !== undefined ? { drivePicker: Boolean(body.drivePicker) } : {}),
      ...(body.docsMinutes !== undefined ? { docsMinutes: Boolean(body.docsMinutes) } : {}),
      ...(body.gmailOptional !== undefined ? { gmailOptional: Boolean(body.gmailOptional) } : {}),
    };

    const nextEmail = body.googleEmail !== undefined ? String(body.googleEmail).trim() : existing?.google_email || '';
    const nextCalendarId = body.calendarId !== undefined ? String(body.calendarId || 'primary').trim() : existing?.calendar_id || 'primary';
    const nextDriveFolderId = body.driveFolderId !== undefined ? String(body.driveFolderId).trim() : existing?.drive_folder_id || '';

    if (existing) {
      await dbClient.run(
        `UPDATE google_workspace_connections
         SET google_email = ?, calendar_id = ?, drive_folder_id = ?, preferences_json = ?, updated_at = ?
         WHERE id = ?`,
        [nextEmail, nextCalendarId, nextDriveFolderId, JSON.stringify(nextPrefs), utcNowSql(), existing.id],
      );
    } else {
      await dbClient.run(
        `INSERT INTO google_workspace_connections (user_id, scope_type, google_email, calendar_id, drive_folder_id, preferences_json, is_connected)
         VALUES (?, 'user', ?, ?, ?, ?, 0)`,
        [req.user!.id, nextEmail, nextCalendarId, nextDriveFolderId, JSON.stringify(nextPrefs)],
      );
    }
    await writeAuditLogAsync(req.user!, 'google_workspace.preferences.updated', 'google_workspace', req.user!.id, {
      calendarId: nextCalendarId,
      preferences: nextPrefs,
    });
    return res.json({ ok: true, preferences: nextPrefs });
  });

  router.post('/google-workspace/disconnect', async (req: AuthedRequest, res) => {
    await disconnectUserGoogleWorkspace(req.user!);
    return res.json({ ok: true });
  });

  // Stage 6B — Idempotent Bidirectional Calendar Sync (push, pull, or bidirectional; updates by google_event_id with conflict detection & retry counts)
  router.post('/google-workspace/calendar/sync', async (req: AuthedRequest, res) => {
    const { calendarEventId, createMeet = false, direction = 'push' } = req.body || {};

    if (!calendarEventId && (direction === 'pull' || direction === 'bidirectional')) {
      const pullRes = await pullGoogleCalendarEvents(req.user!.id);
      if (!pullRes.ok && direction === 'pull') {
        return res.status(pullRes.unconfigured ? 400 : 502).json({
          ok: false,
          unconfigured: Boolean(pullRes.unconfigured),
          error: pullRes.error,
        });
      }
      if (direction === 'pull') {
        return res.json({ ...pullRes, ok: true, direction: 'pull' });
      }
      if (!pullRes.ok && pullRes.unconfigured) {
        return res.status(400).json({ ok: false, unconfigured: true, error: pullRes.error });
      }
    }

    if (!calendarEventId) {
      const candidateEvents = await dbClient.query<any>(
        `SELECT * FROM calendar_events WHERE (google_event_id = '' OR sync_status IN ('pending', 'failed')) AND sync_status != 'conflict' ORDER BY start_at ASC LIMIT 15`,
      );
      const accessible = candidateEvents.filter((ev) =>
        canAccessCalendarEvent(req.authz!, {
          scope: ev.scope,
          unitId: ev.unit_id ? Number(ev.unit_id) : null,
          creatorId: Number(ev.creator_id),
        }),
      );
      if (accessible.length === 0) {
        return res.json({
          ok: true,
          direction,
          syncedCount: 0,
          message: 'Eşitlenecek bekleyen takvim kaydı bulunmuyor.',
        });
      }
      let syncedCount = 0;
      for (const ev of accessible) {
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
          location: ev.location || '',
          startIso,
          endIso,
          recurrenceRule: ev.recurrence_rule || '',
          createMeet: Boolean(createMeet),
          existingGoogleEventId: ev.google_event_id || undefined,
        });
        if (!result.ok) {
          if (!result.unconfigured) {
            await dbClient.run(
              `UPDATE calendar_events
               SET sync_status = 'failed', sync_retry_count = COALESCE(sync_retry_count, 0) + 1
               WHERE id = ?`,
              [ev.id],
            );
          }
          return res.status(result.unconfigured ? 400 : 502).json({
            ok: false,
            unconfigured: Boolean(result.unconfigured),
            error: result.error,
          });
        }
        await dbClient.run(
          `UPDATE calendar_events
           SET google_event_id = ?, google_meet_url = COALESCE(NULLIF(?, ''), google_meet_url),
               last_synced_at = ?, sync_status = 'synced', sync_retry_count = 0, sync_conflict_note = ''
           WHERE id = ?`,
          [result.googleEventId || '', result.googleMeetUrl || '', utcNowSql(), ev.id],
        );
        syncedCount++;
      }
      return res.json({ ok: true, direction, syncedCount });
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
      location: ev.location || '',
      startIso,
      endIso,
      recurrenceRule: ev.recurrence_rule || '',
      createMeet: Boolean(createMeet),
      existingGoogleEventId: ev.google_event_id || undefined,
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

  // Resolve a Google Calendar sync conflict cleanly
  router.post('/google-workspace/calendar/resolve-conflict/:id', async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const ev = await dbClient.get<any>('SELECT * FROM calendar_events WHERE id = ?', [id]);
    if (!ev) return res.status(404).json({ error: 'Takvim kaydı bulunamadı.' });
    if (ev.unit_id && !isExecutive(req.authz!.actor) && !canAccessUnitWorkspace(req.authz!, Number(ev.unit_id))) {
      return res.status(403).json({ error: 'Bu takvim kaydının çakışmasını çözme yetkiniz yok.' });
    }
    const resolution = String(req.body?.resolution || 'keep_local');
    if (!['keep_local', 'dismiss'].includes(resolution)) {
      return res.status(400).json({ error: 'Geçersiz çakışma çözüm seçeneği.' });
    }
    await dbClient.run(
      `UPDATE calendar_events
       SET sync_status = ?, sync_conflict_note = '', last_synced_at = ?
       WHERE id = ?`,
      [resolution === 'keep_local' ? 'pending' : 'synced', utcNowSql(), id],
    );
    await writeAuditLogAsync(req.user!, 'google_calendar.conflict_resolved', 'calendar_event', id, { resolution });
    return res.json({ ok: true, resolution });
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

    const startDate = String(meeting.scheduled_at || new Date().toISOString().slice(0, 10));
    const startIso = startDate.includes('T') ? startDate : `${startDate}T20:00:00+03:00`;
    const durationMin = Math.min(180, Math.max(15, Number(meeting.duration_minutes || 60)));
    const endIso = new Date(new Date(startIso).getTime() + durationMin * 60_000).toISOString();

    const result = await createGoogleCalendarEventWithMeet({
      userId: req.user!.id,
      title: meeting.title,
      description: meeting.decisions_summary || meeting.minutes_text || '',
      location: meeting.location || '',
      startIso,
      endIso,
      recurrenceRule: meeting.recurrence_rule || '',
      createMeet: true,
      existingGoogleEventId: meeting.google_event_id || undefined,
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

  // Live Google Drive file picker query (if OAuth connected)
  router.get('/google-workspace/drive/files', async (req: AuthedRequest, res) => {
    const q = req.query.q ? String(req.query.q) : '';
    const result = await listGoogleDriveFiles({ userId: req.user!.id, q });
    if (!result.ok) {
      return res.status(result.unconfigured ? 200 : 502).json({
        ok: false,
        unconfigured: Boolean(result.unconfigured),
        error: result.error,
        files: [],
      });
    }
    return res.json({ ok: true, files: result.files });
  });

  // ============================================================================
  // UNIVERSAL GOOGLE DRIVE / WORKSPACE ATTACHMENTS ON TASKS & WORKS
  // ============================================================================
  router.get('/drive-links', async (req: AuthedRequest, res) => {
    const entityType = String(req.query.entityType || '').trim();
    const entityId = Number(req.query.entityId);
    if (!ALLOWED_DRIVE_ENTITY_TYPES.has(entityType) || !Number.isInteger(entityId) || entityId <= 0) {
      return res.status(400).json({ error: 'Geçersiz kayıt türü veya kimliği.' });
    }
    const access = await checkDriveEntityAccess(req, entityType, entityId, false);
    if (!access.ok) return res.status(access.status || 403).json({ error: access.error });

    const rows = await dbClient.query<any>(
      `SELECT l.id, l.entity_type AS entityType, l.entity_id AS entityId, l.title,
              l.mime_type AS mimeType, l.drive_file_id AS driveFileId, l.drive_url AS driveUrl,
              l.added_by AS addedBy, u.full_name AS addedByName, l.created_at AS createdAt
       FROM entity_drive_links l
       LEFT JOIN users u ON u.id = l.added_by
       WHERE l.entity_type = ? AND l.entity_id = ?
       ORDER BY l.id DESC`,
      [entityType, entityId],
    );
    return res.json({
      links: rows.map((r) => ({
        ...r,
        id: Number(r.id),
        entityId: Number(r.entityId),
        previewUrl: buildGoogleDrivePreviewUrl(r.driveUrl, r.driveFileId),
      })),
    });
  });

  router.post('/drive-links', async (req: AuthedRequest, res) => {
    const { entityType, entityId, title, driveUrl, mimeType } = req.body || {};
    const cleanType = String(entityType || '').trim();
    const numId = Number(entityId);
    const cleanTitle = String(title || '').trim();
    const cleanUrl = String(driveUrl || '').trim();

    if (!ALLOWED_DRIVE_ENTITY_TYPES.has(cleanType) || !Number.isInteger(numId) || numId <= 0) {
      return res.status(400).json({ error: 'Geçersiz kayıt türü veya kimliği.' });
    }
    if (!cleanTitle || cleanTitle.length < 2) {
      return res.status(400).json({ error: 'Dosya/bağlantı başlığı zorunludur.' });
    }
    if (!isSafeHttpsUrl(cleanUrl)) {
      return res.status(400).json({ error: 'Yalnızca geçerli HTTPS Google Drive/Docs bağlantıları eklenebilir.' });
    }

    const access = await checkDriveEntityAccess(req, cleanType, numId, true);
    if (!access.ok) return res.status(access.status || 403).json({ error: access.error });

    const driveFileId = parseGoogleDriveFileId(cleanUrl);
    const inferredMime =
      mimeType ||
      (cleanUrl.includes('spreadsheets')
        ? 'application/vnd.google-apps.spreadsheet'
        : cleanUrl.includes('presentation')
          ? 'application/vnd.google-apps.presentation'
          : cleanUrl.includes('docs.google.com/document')
            ? 'application/vnd.google-apps.document'
            : cleanUrl.includes('forms')
              ? 'application/vnd.google-apps.form'
              : 'application/vnd.google-apps.file');

    const ins = await dbClient.run(
      `INSERT INTO entity_drive_links (entity_type, entity_id, title, mime_type, drive_file_id, drive_url, added_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [cleanType, numId, cleanTitle, String(inferredMime), driveFileId, cleanUrl, req.user!.id],
    );
    const createdId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'drive_link.added', cleanType, numId, {
      linkId: createdId,
      title: cleanTitle,
      driveFileId,
    });

    return res.status(201).json({
      id: createdId,
      entityType: cleanType,
      entityId: numId,
      title: cleanTitle,
      mimeType: String(inferredMime),
      driveFileId,
      driveUrl: cleanUrl,
      previewUrl: buildGoogleDrivePreviewUrl(cleanUrl, driveFileId),
      addedBy: req.user!.id,
      addedByName: req.user!.fullName,
    });
  });

  router.delete('/drive-links/:id', async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const link = await dbClient.get<any>('SELECT * FROM entity_drive_links WHERE id = ?', [id]);
    if (!link) return res.status(404).json({ error: 'Drive bağlantısı bulunamadı.' });
    const access = await checkDriveEntityAccess(req, link.entity_type, Number(link.entity_id), true);
    if (!access.ok && Number(link.added_by) !== req.user!.id) {
      return res.status(access.status || 403).json({ error: access.error });
    }
    await dbClient.run('DELETE FROM entity_drive_links WHERE id = ?', [id]);
    await writeAuditLogAsync(req.user!, 'drive_link.removed', link.entity_type, link.entity_id, { linkId: id });
    return res.json({ ok: true });
  });

  return router;
}
