import crypto from 'node:crypto';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { decryptField, encryptField } from '../crypto/fieldEncryption.ts';
import { safeJsonParse } from '../security.ts';

export interface GoogleWorkspaceEnvStatus {
  oauthConfigured: boolean;
  clientIdPresent: boolean;
  redirectUri: string;
  supportedServices: ('calendar' | 'meet' | 'drive' | 'docs' | 'gmail')[];
  hostingerMailConfigured: boolean;
}

export function getGoogleWorkspaceEnvStatus(): GoogleWorkspaceEnvStatus {
  const clientId = (process.env.GOOGLE_WORKSPACE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || '').trim();
  const redirectUri = (
    process.env.GOOGLE_WORKSPACE_REDIRECT_URI ||
    process.env.APP_URL ||
    'https://app.cagdasmuzik.com/api/google-workspace/callback'
  ).trim();
  const hostingerMailConfigured = Boolean(
    process.env.HOSTINGER_MAIL_API_TOKEN || (process.env.MAIL_IMAP_HOST && process.env.MAIL_SMTP_HOST),
  );
  return {
    oauthConfigured: clientId.length > 0,
    clientIdPresent: clientId.length > 0,
    redirectUri,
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

async function getValidAccessToken(userId: number): Promise<{ token: string; calendarId: string; driveFolderId: string } | null> {
  const row = await dbClient.get<any>(
    `SELECT * FROM google_workspace_connections WHERE user_id = ? AND scope_type = 'user' AND is_connected = 1 ORDER BY id DESC LIMIT 1`,
    [userId],
  );
  if (!row || !row.encrypted_access_token) return null;
  const accessToken = decryptField(row.encrypted_access_token);
  if (!accessToken || accessToken.startsWith('[')) return null;
  return {
    token: accessToken,
    calendarId: row.calendar_id || 'primary',
    driveFolderId: row.drive_folder_id || '',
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
