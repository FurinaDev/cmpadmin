import crypto from 'node:crypto';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { decryptField, encryptField } from '../crypto/fieldEncryption.ts';
import { safeJsonParse } from '../security.ts';
import { getGoogleWorkspaceOAuthConfig, refreshGoogleAccessToken } from './googleOAuth.ts';

export interface GoogleWorkspaceEnvStatus {
  oauthConfigured: boolean;
  clientIdPresent: boolean;
  redirectUri: string;
  supportedServices: ('calendar' | 'meet' | 'drive' | 'docs' | 'gmail')[];
  hostingerMailConfigured: boolean;
}

export function getGoogleWorkspaceEnvStatus(): GoogleWorkspaceEnvStatus {
  const cfg = getGoogleWorkspaceOAuthConfig();
  const hostingerMailConfigured = Boolean(
    process.env.HOSTINGER_MAIL_API_TOKEN || (process.env.MAIL_IMAP_HOST && process.env.MAIL_SMTP_HOST),
  );
  return {
    oauthConfigured: cfg.configured,
    clientIdPresent: cfg.clientId.length > 0,
    redirectUri: cfg.redirectUri || 'https://app.cagdasmuzik.com/api/google-workspace/callback',
    supportedServices: ['calendar', 'meet', 'drive', 'docs', 'gmail'],
    hostingerMailConfigured,
  };
}

export interface GoogleWorkspacePreferences {
  calendarSync: boolean;
  meetLinks: boolean;
  drivePicker: boolean;
  docsMinutes: boolean;
  gmailOptional: boolean;
}

export const DEFAULT_GOOGLE_PREFERENCES: GoogleWorkspacePreferences = {
  calendarSync: true,
  meetLinks: true,
  drivePicker: true,
  docsMinutes: true,
  gmailOptional: false,
};

export async function getUserGoogleConnection(userId: number) {
  const row = await dbClient.get<any>(
    `SELECT * FROM google_workspace_connections WHERE user_id = ? AND scope_type = 'user' ORDER BY id DESC LIMIT 1`,
    [userId],
  );
  if (!row) return null;
  const parsedPrefs = safeJsonParse<Partial<GoogleWorkspacePreferences>>(row.preferences_json, {});
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    googleEmail: row.google_email || '',
    calendarId: row.calendar_id || 'primary',
    driveFolderId: row.drive_folder_id || '',
    hasAccessToken: Boolean(row.encrypted_access_token),
    hasRefreshToken: Boolean(row.encrypted_refresh_token),
    tokenExpiresAt: row.token_expires_at || null,
    scopes: safeJsonParse<string[]>(row.scopes_json, []),
    preferences: { ...DEFAULT_GOOGLE_PREFERENCES, ...parsedPrefs },
    isConnected: Boolean(row.is_connected && row.encrypted_access_token),
    updatedAt: row.updated_at,
  };
}

export async function logGoogleSync(params: {
  userId: number | null;
  serviceName: 'calendar' | 'meet' | 'drive' | 'docs' | 'gmail';
  actionType: string;
  entityType?: string;
  entityId?: string | number;
  externalId?: string;
  status: 'success' | 'failed' | 'skipped' | 'unconfigured';
  message: string;
}) {
  await dbClient.run(
    `INSERT INTO google_sync_logs (user_id, service_name, action_type, entity_type, entity_id, external_id, status, message)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      params.userId,
      params.serviceName,
      params.actionType,
      params.entityType || '',
      params.entityId !== undefined ? String(params.entityId) : '',
      params.externalId || '',
      params.status,
      params.message,
    ],
  );
}

async function getValidAccessToken(
  userId: number,
): Promise<{ token: string; calendarId: string; driveFolderId: string; calendarSyncToken: string } | null> {
  const row = await dbClient.get<any>(
    `SELECT * FROM google_workspace_connections WHERE user_id = ? AND scope_type = 'user' AND is_connected = 1 ORDER BY id DESC LIMIT 1`,
    [userId],
  );
  if (!row || !row.encrypted_access_token) return null;
  let accessToken = decryptField(row.encrypted_access_token);
  if (!accessToken || accessToken.startsWith('[')) return null;

  // Automatic token refresh if expired or within 2 minutes of expiry and refresh_token is stored
  const expiresMs = row.token_expires_at ? Date.parse(String(row.token_expires_at).replace(' ', 'T') + 'Z') : NaN;
  if (Number.isFinite(expiresMs) && expiresMs - Date.now() < 120_000 && row.encrypted_refresh_token) {
    const refreshToken = decryptField(row.encrypted_refresh_token);
    const cfg = getGoogleWorkspaceOAuthConfig();
    if (refreshToken && !refreshToken.startsWith('[') && cfg.clientId && cfg.clientSecret) {
      const refreshed = await refreshGoogleAccessToken({
        refreshToken,
        clientId: cfg.clientId,
        clientSecret: cfg.clientSecret,
      });
      if (refreshed.ok && refreshed.accessToken) {
        accessToken = refreshed.accessToken;
        const newExpiresAt = new Date(Date.now() + (refreshed.expiresIn || 3600) * 1000)
          .toISOString()
          .slice(0, 19)
          .replace('T', ' ');
        await dbClient.run(
          'UPDATE google_workspace_connections SET encrypted_access_token = ?, token_expires_at = ?, updated_at = ? WHERE id = ?',
          [encryptField(accessToken), newExpiresAt, utcNowSql(), Number(row.id)],
        );
      }
    }
  }

  return {
    token: accessToken,
    calendarId: row.calendar_id || 'primary',
    driveFolderId: row.drive_folder_id || '',
    calendarSyncToken: row.calendar_sync_token || '',
  };
}

export async function saveGoogleConnectionTokens(params: {
  userId: number;
  googleEmail: string;
  accessToken: string;
  refreshToken?: string;
  expiresInSeconds?: number;
  scopes: string[];
  calendarId?: string;
  driveFolderId?: string;
}) {
  const existing = await dbClient.get<{ id: number }>(
    `SELECT id FROM google_workspace_connections WHERE user_id = ? AND scope_type = 'user' LIMIT 1`,
    [params.userId],
  );
  const encAccess = encryptField(params.accessToken);
  const encRefresh = params.refreshToken ? encryptField(params.refreshToken) : '';
  const expiresAt = params.expiresInSeconds
    ? new Date(Date.now() + params.expiresInSeconds * 1000).toISOString().slice(0, 19).replace('T', ' ')
    : null;

  if (existing) {
    await dbClient.run(
      `UPDATE google_workspace_connections
       SET google_email = ?, calendar_id = COALESCE(NULLIF(?, ''), calendar_id),
           drive_folder_id = COALESCE(NULLIF(?, ''), drive_folder_id),
           encrypted_access_token = ?, encrypted_refresh_token = COALESCE(NULLIF(?, ''), encrypted_refresh_token),
           token_expires_at = ?, scopes_json = ?, is_connected = 1, updated_at = ?
       WHERE id = ?`,
      [
        params.googleEmail,
        params.calendarId || '',
        params.driveFolderId || '',
        encAccess,
        encRefresh,
        expiresAt,
        JSON.stringify(params.scopes),
        utcNowSql(),
        existing.id,
      ],
    );
  } else {
    await dbClient.run(
      `INSERT INTO google_workspace_connections
       (user_id, scope_type, google_email, calendar_id, drive_folder_id, encrypted_access_token, encrypted_refresh_token, token_expires_at, scopes_json, is_connected)
       VALUES (?, 'user', ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        params.userId,
        params.googleEmail,
        params.calendarId || 'primary',
        params.driveFolderId || '',
        encAccess,
        encRefresh,
        expiresAt,
        JSON.stringify(params.scopes),
      ],
    );
  }
}

export async function createGoogleCalendarEventWithMeet(params: {
  userId: number;
  title: string;
  description?: string;
  location?: string;
  startIso: string;
  endIso: string;
  recurrenceRule?: string;
  attendeeEmails?: string[];
  createMeet?: boolean;
  existingGoogleEventId?: string;
}): Promise<{ ok: boolean; googleEventId?: string; googleMeetUrl?: string; htmlLink?: string; error?: string; unconfigured?: boolean }> {
  const creds = await getValidAccessToken(params.userId);
  const isUpdate = Boolean(params.existingGoogleEventId);
  if (!creds) {
    await logGoogleSync({
      userId: params.userId,
      serviceName: params.createMeet ? 'meet' : 'calendar',
      actionType: isUpdate ? 'update_event' : 'create_event',
      status: 'unconfigured',
      message: 'Google Workspace OAuth bağlantısı henüz etkinleştirilmediği için etkinlik yalnızca ÇMP Core üzerinde saklandı.',
    });
    return {
      ok: false,
      unconfigured: true,
      error: 'Google Workspace hesabınız henüz bağlı değil. Ayarlar > Entegrasyonlar bölümünden OAuth yapılandırması gerekir.',
    };
  }

  const body: Record<string, any> = {
    summary: params.title,
    description: params.description || '',
    location: params.location || '',
    start: { dateTime: params.startIso, timeZone: 'Europe/Istanbul' },
    end: { dateTime: params.endIso, timeZone: 'Europe/Istanbul' },
  };
  if (params.recurrenceRule) {
    body.recurrence = [params.recurrenceRule.startsWith('RRULE:') ? params.recurrenceRule : `RRULE:${params.recurrenceRule}`];
  }
  if (params.attendeeEmails && params.attendeeEmails.length > 0) {
    body.attendees = params.attendeeEmails.filter(Boolean).map((email) => ({ email }));
  }
  if (params.createMeet && !isUpdate) {
    body.conferenceData = {
      createRequest: {
        requestId: `cmp-${crypto.randomBytes(6).toString('hex')}`,
        conferenceSolutionKey: { type: 'hangoutsMeet' },
      },
    };
  }

  try {
    const calId = encodeURIComponent(creds.calendarId || 'primary');
    const eventPath = isUpdate
      ? `/${encodeURIComponent(params.existingGoogleEventId!)}`
      : '';
    const querySuffix = params.createMeet && !isUpdate ? '?conferenceDataVersion=1' : '';
    const url = `https://www.googleapis.com/calendar/v3/calendars/${calId}/events${eventPath}${querySuffix}`;
    const resp = await fetch(url, {
      method: isUpdate ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${creds.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const msg = data?.error?.message || `Google Calendar API hatası (HTTP ${resp.status})`;
      await logGoogleSync({
        userId: params.userId,
        serviceName: params.createMeet ? 'meet' : 'calendar',
        actionType: isUpdate ? 'update_event' : 'create_event',
        status: 'failed',
        message: msg,
      });
      return { ok: false, error: msg };
    }
    const meetUrl =
      data.hangoutLink ||
      data.conferenceData?.entryPoints?.find((e: any) => e.entryPointType === 'video')?.uri ||
      '';
    await logGoogleSync({
      userId: params.userId,
      serviceName: params.createMeet ? 'meet' : 'calendar',
      actionType: isUpdate ? 'update_event' : 'create_event',
      externalId: data.id || params.existingGoogleEventId || '',
      status: 'success',
      message: `"${params.title}" Google Takvim ile senkronize edildi.`,
    });
    return {
      ok: true,
      googleEventId: data.id || params.existingGoogleEventId || '',
      googleMeetUrl: meetUrl,
      htmlLink: data.htmlLink || '',
    };
  } catch (err: any) {
    const msg = err?.message || 'Google Calendar ağ bağlantısı kurulamadı.';
    await logGoogleSync({
      userId: params.userId,
      serviceName: 'calendar',
      actionType: isUpdate ? 'update_event' : 'create_event',
      status: 'failed',
      message: msg,
    });
    return { ok: false, error: msg };
  }
}

export async function deleteGoogleCalendarEvent(params: {
  userId: number;
  googleEventId: string;
}): Promise<{ ok: boolean; unconfigured?: boolean; error?: string }> {
  const creds = await getValidAccessToken(params.userId);
  if (!creds) {
    return { ok: false, unconfigured: true, error: 'Google Workspace bağlı değil.' };
  }
  try {
    const calId = encodeURIComponent(creds.calendarId || 'primary');
    const resp = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${calId}/events/${encodeURIComponent(params.googleEventId)}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${creds.token}` } },
    );
    if (!resp.ok && resp.status !== 404 && resp.status !== 410) {
      const msg = `Google Takvim silme hatası (HTTP ${resp.status})`;
      await logGoogleSync({
        userId: params.userId,
        serviceName: 'calendar',
        actionType: 'delete_event',
        externalId: params.googleEventId,
        status: 'failed',
        message: msg,
      });
      return { ok: false, error: msg };
    }
    await logGoogleSync({
      userId: params.userId,
      serviceName: 'calendar',
      actionType: 'delete_event',
      externalId: params.googleEventId,
      status: 'success',
      message: 'Silinen etkinlik Google Takvim ile eşitlendi.',
    });
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Google Takvim silme bağlantısı başarısız.' };
  }
}

/**
 * Stage 6B — Incremental Google Calendar Pull (bidirectional sync).
 * Uses `calendar_sync_token` when present, matches existing records by `google_event_id` (zero duplicates),
 * flags concurrent edits as `sync_status = 'conflict'` without silently overwriting local institutional records,
 * and handles remote deletions (`status === 'cancelled'`).
 */
export async function pullGoogleCalendarEvents(userId: number): Promise<{
  ok: boolean;
  unconfigured?: boolean;
  created: number;
  updated: number;
  deleted: number;
  conflicts: number;
  error?: string;
}> {
  const creds = await getValidAccessToken(userId);
  if (!creds) {
    await logGoogleSync({
      userId,
      serviceName: 'calendar',
      actionType: 'pull_events',
      status: 'unconfigured',
      message: 'Google Workspace bağlantısı etkin olmadığı için içe aktarım (pull) atlandı.',
    });
    return {
      ok: false,
      unconfigured: true,
      created: 0,
      updated: 0,
      deleted: 0,
      conflicts: 0,
      error: 'Google Workspace hesabınız bağlı değil. Önce Ayarlar > Entegrasyonlar ekranından bağlayın.',
    };
  }

  const calId = encodeURIComponent(creds.calendarId || 'primary');
  const buildUrl = (syncToken?: string) => {
    const qs = new URLSearchParams({ maxResults: '50', showDeleted: 'true' });
    if (syncToken) {
      qs.set('syncToken', syncToken);
    } else {
      const lookback = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      qs.set('timeMin', lookback);
      qs.set('singleEvents', 'true');
    }
    return `https://www.googleapis.com/calendar/v3/calendars/${calId}/events?${qs.toString()}`;
  };

  try {
    let resp = await fetch(buildUrl(creds.calendarSyncToken || undefined), {
      headers: { Authorization: `Bearer ${creds.token}` },
    });
    // Sync token expired (HTTP 410 Gone) -> perform clean full sync window
    if (resp.status === 410 && creds.calendarSyncToken) {
      resp = await fetch(buildUrl(undefined), {
        headers: { Authorization: `Bearer ${creds.token}` },
      });
    }
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const msg = data?.error?.message || `Google Takvim okuma hatası (HTTP ${resp.status})`;
      await logGoogleSync({
        userId,
        serviceName: 'calendar',
        actionType: 'pull_events',
        status: 'failed',
        message: msg,
      });
      return { ok: false, created: 0, updated: 0, deleted: 0, conflicts: 0, error: msg };
    }

    const items: any[] = Array.isArray(data.items) ? data.items : [];
    let created = 0;
    let updated = 0;
    let deleted = 0;
    let conflicts = 0;
    const nowSql = utcNowSql();

    for (const remote of items) {
      const googleEventId = String(remote.id || '').trim();
      if (!googleEventId) continue;

      const local = await dbClient.get<any>(
        'SELECT * FROM calendar_events WHERE google_event_id = ? LIMIT 1',
        [googleEventId],
      );

      if (remote.status === 'cancelled') {
        if (local) {
          await dbClient.run(
            `UPDATE calendar_events
             SET sync_status = 'deleted_remote', sync_conflict_note = 'Etkinlik Google Takvim tarafında iptal edildi.', last_synced_at = ?
             WHERE id = ?`,
            [nowSql, Number(local.id)],
          );
          deleted++;
        }
        continue;
      }

      const startAt = String(remote.start?.dateTime || remote.start?.date || '').trim();
      const endAt = String(remote.end?.dateTime || remote.end?.date || '').trim() || null;
      if (!startAt) continue;
      const title = String(remote.summary || '(Başlıksız Google Etkinliği)').trim();
      const description = String(remote.description || '').trim();
      const location = String(remote.location || '').trim();
      const etag = String(remote.etag || '').trim();
      const remoteUpdated = String(remote.updated || '').trim();
      const meetUrl =
        remote.hangoutLink ||
        remote.conferenceData?.entryPoints?.find((e: any) => e.entryPointType === 'video')?.uri ||
        '';

      if (local) {
        const localChangedSinceSync =
          local.last_synced_at &&
          local.updated_at &&
          String(local.updated_at) > String(local.last_synced_at);
        const remoteEtagChanged = etag && local.google_etag && local.google_etag !== etag;

        if (localChangedSinceSync && remoteEtagChanged) {
          await dbClient.run(
            `UPDATE calendar_events
             SET sync_status = 'conflict',
                 sync_conflict_note = ?,
                 google_updated_at = ?
             WHERE id = ?`,
            [
              `Çakışma tespit edildi: Yerel kayıt ve Google Takvim (${title}) eşzamanlı değiştirildi.`,
              remoteUpdated,
              Number(local.id),
            ],
          );
          conflicts++;
          continue;
        }

        await dbClient.run(
          `UPDATE calendar_events
           SET title = ?, description = ?, location = ?, start_at = ?, end_at = ?,
               google_meet_url = COALESCE(NULLIF(?, ''), google_meet_url),
               google_etag = ?, google_updated_at = ?, last_synced_at = ?, sync_status = 'synced',
               sync_conflict_note = '', sync_retry_count = 0
           WHERE id = ?`,
          [title, description, location, startAt, endAt, meetUrl, etag, remoteUpdated, nowSql, Number(local.id)],
        );
        updated++;
      } else {
        await dbClient.run(
          `INSERT INTO calendar_events
           (title, description, event_type, scope, unit_id, start_at, end_at, all_day, location,
            google_event_id, google_meet_url, google_etag, google_updated_at, last_synced_at, sync_status, creator_id)
           VALUES (?, ?, 'meeting', 'personal', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced', ?)`,
          [
            title,
            description,
            startAt,
            endAt,
            remote.start?.date && !remote.start?.dateTime ? 1 : 0,
            location,
            googleEventId,
            meetUrl,
            etag,
            remoteUpdated,
            nowSql,
            userId,
          ],
        );
        created++;
      }
    }

    if (data.nextSyncToken) {
      await dbClient.run(
        `UPDATE google_workspace_connections
         SET calendar_sync_token = ?, last_calendar_pull_at = ?, updated_at = ?
         WHERE user_id = ? AND scope_type = 'user'`,
        [String(data.nextSyncToken), nowSql, nowSql, userId],
      );
    }

    await logGoogleSync({
      userId,
      serviceName: 'calendar',
      actionType: 'pull_events',
      status: 'success',
      message: `Google Takvim içe aktarım tamamlandı (yeni: ${created}, güncellenen: ${updated}, iptal: ${deleted}, çakışma: ${conflicts}).`,
    });

    return { ok: true, created, updated, deleted, conflicts };
  } catch (err: any) {
    const msg = err?.message || 'Google Takvim içe aktarım bağlantısı başarısız.';
    await logGoogleSync({
      userId,
      serviceName: 'calendar',
      actionType: 'pull_events',
      status: 'failed',
      message: msg,
    });
    return { ok: false, created: 0, updated: 0, deleted: 0, conflicts: 0, error: msg };
  }
}

export async function listGoogleDriveFiles(params: {
  userId: number;
  q?: string;
}): Promise<{
  ok: boolean;
  unconfigured?: boolean;
  error?: string;
  files: { id: string; name: string; mimeType: string; webViewLink: string; modifiedTime?: string }[];
}> {
  const creds = await getValidAccessToken(params.userId);
  if (!creds) {
    return {
      ok: false,
      unconfigured: true,
      error: 'Google Drive listesi için Google Workspace OAuth bağlantısı gereklidir.',
      files: [],
    };
  }

  try {
    const qParts = ['trashed = false'];
    if (creds.driveFolderId) {
      qParts.push(`'${creds.driveFolderId.replace(/'/g, '')}' in parents`);
    }
    if (params.q && params.q.trim()) {
      qParts.push(`name contains '${params.q.trim().replace(/'/g, '')}'`);
    }
    const qs = new URLSearchParams({
      q: qParts.join(' and '),
      pageSize: '25',
      fields: 'files(id,name,mimeType,webViewLink,modifiedTime)',
      orderBy: 'modifiedTime desc',
    });
    const resp = await fetch(`https://www.googleapis.com/drive/v3/files?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${creds.token}` },
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        ok: false,
        error: data?.error?.message || `Google Drive API hatası (HTTP ${resp.status})`,
        files: [],
      };
    }
    return {
      ok: true,
      files: Array.isArray(data.files) ? data.files : [],
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Google Drive bağlantısı kurulamadı.', files: [] };
  }
}

export async function createGoogleDocRecord(params: {
  userId: number;
  title: string;
}): Promise<{ ok: boolean; documentId?: string; documentUrl?: string; error?: string; unconfigured?: boolean }> {
  const creds = await getValidAccessToken(params.userId);
  if (!creds) {
    await logGoogleSync({
      userId: params.userId,
      serviceName: 'docs',
      actionType: 'create_doc',
      status: 'unconfigured',
      message: 'Google Workspace bağlı olmadığı için Google Doküman oluşturulamadı.',
    });
    return {
      ok: false,
      unconfigured: true,
      error: 'Google Docs oluşturmak için önce Google Workspace hesabınızı bağlamanız gerekir.',
    };
  }

  try {
    const resp = await fetch('https://docs.googleapis.com/v1/documents', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: params.title }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.documentId) {
      const msg = data?.error?.message || `Google Docs API hatası (HTTP ${resp.status})`;
      await logGoogleSync({
        userId: params.userId,
        serviceName: 'docs',
        actionType: 'create_doc',
        status: 'failed',
        message: msg,
      });
      return { ok: false, error: msg };
    }
    const documentUrl = `https://docs.google.com/document/d/${data.documentId}/edit`;
    await logGoogleSync({
      userId: params.userId,
      serviceName: 'docs',
      actionType: 'create_doc',
      externalId: data.documentId,
      status: 'success',
      message: `"${params.title}" Google Dokümanı oluşturuldu.`,
    });
    return { ok: true, documentId: data.documentId, documentUrl };
  } catch (err: any) {
    const msg = err?.message || 'Google Docs API bağlantısı başarısız.';
    await logGoogleSync({
      userId: params.userId,
      serviceName: 'docs',
      actionType: 'create_doc',
      status: 'failed',
      message: msg,
    });
    return { ok: false, error: msg };
  }
}

export async function disconnectUserGoogleWorkspace(user: { id: number; email: string; fullName: string }) {
  await dbClient.run(
    `UPDATE google_workspace_connections
     SET encrypted_access_token = '', encrypted_refresh_token = '', is_connected = 0, updated_at = ?
     WHERE user_id = ?`,
    [utcNowSql(), user.id],
  );
  await writeAuditLogAsync(user as any, 'google_workspace.disconnected', 'google_workspace', user.id, {});
}
