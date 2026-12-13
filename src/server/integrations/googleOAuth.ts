import crypto from 'node:crypto';
import type { Request, Response } from 'express';

export type GoogleOAuthPurpose = 'login' | 'workspace';

interface PendingOAuthState {
  purpose: GoogleOAuthPurpose;
  nonce: string;
  userId?: number;
  mode: 'popup' | 'redirect';
  createdAt: number;
}

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_STATE_ENTRIES = 500;
export const OAUTH_NONCE_COOKIE = 'cmp_oauth_nonce';

const globalStore = globalThis as unknown as {
  __cmpOAuthStates?: Map<string, PendingOAuthState>;
};
const pendingStates: Map<string, PendingOAuthState> =
  globalStore.__cmpOAuthStates ?? (globalStore.__cmpOAuthStates = new Map());

function pruneExpiredStates() {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (now - entry.createdAt > STATE_TTL_MS) {
      pendingStates.delete(key);
    }
  }
  while (pendingStates.size >= MAX_STATE_ENTRIES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
}

export function isSecureRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || '').toLowerCase();
  return req.secure || proto.includes('https') || process.env.NODE_ENV === 'production';
}

export function getGoogleLoginOAuthConfig() {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const redirectUri = (
    process.env.GOOGLE_CALLBACK_URL ||
    (appUrl ? `${appUrl}/api/auth/google/callback` : '')
  ).trim();
  return {
    configured: Boolean(clientId && clientSecret && redirectUri),
    clientId,
    clientSecret,
    redirectUri,
  };
}

export function getGoogleWorkspaceOAuthConfig() {
  const clientId = (process.env.GOOGLE_WORKSPACE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_WORKSPACE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const redirectUri = (
    process.env.GOOGLE_WORKSPACE_REDIRECT_URI ||
    (appUrl ? `${appUrl}/api/google-workspace/callback` : '')
  ).trim();
  return {
    configured: Boolean(clientId && clientSecret && redirectUri),
    clientId,
    clientSecret,
    redirectUri,
  };
}

export function issueOAuthState(
  req: Request,
  res: Response,
  params: { purpose: GoogleOAuthPurpose; userId?: number; mode?: 'popup' | 'redirect' },
): string {
  pruneExpiredStates();
  const state = crypto.randomBytes(24).toString('base64url');
  const nonce = crypto.randomBytes(24).toString('base64url');
  pendingStates.set(state, {
    purpose: params.purpose,
    nonce,
    userId: params.userId,
    mode: params.mode || 'redirect',
    createdAt: Date.now(),
  });

  const secure = isSecureRequest(req);
  res.cookie(OAUTH_NONCE_COOKIE, nonce, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/',
    maxAge: STATE_TTL_MS,
  });
  return state;
}

export function consumeAndVerifyOAuthState(
  req: Request,
  res: Response,
  expectedPurpose: GoogleOAuthPurpose,
): { ok: true; entry: PendingOAuthState } | { ok: false; error: string } {
  pruneExpiredStates();
  const rawState = String(req.query.state || '').trim();
  const cookieNonce = String(req.cookies?.[OAUTH_NONCE_COOKIE] || '').trim();

  const secure = isSecureRequest(req);
  res.clearCookie(OAUTH_NONCE_COOKIE, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/',
  });

  if (!rawState) {
    return { ok: false, error: 'OAuth güvenlik durumu (state) eksik. Lütfen giriş akışını baştan başlatın.' };
  }
  const entry = pendingStates.get(rawState);
  pendingStates.delete(rawState); // Atomic single-use deletion
  if (!entry) {
    return { ok: false, error: 'OAuth oturum doğrulaması geçersiz veya süresi dolmuş. Lütfen tekrar deneyin.' };
  }
  if (entry.purpose !== expectedPurpose) {
    return { ok: false, error: 'OAuth akış amacı uyuşmuyor.' };
  }
  if (!cookieNonce || cookieNonce.length !== entry.nonce.length) {
    return { ok: false, error: 'Tarayıcı güvenlik doğrulaması (CSRF nonce) eşleşmedi.' };
  }
  const match = crypto.timingSafeEqual(Buffer.from(cookieNonce), Buffer.from(entry.nonce));
  if (!match) {
    return { ok: false, error: 'Tarayıcı güvenlik doğrulaması (CSRF nonce) geçersiz.' };
  }
  return { ok: true, entry };
}

export async function exchangeGoogleAuthCode(params: {
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}): Promise<{
  ok: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  scope?: string;
  idToken?: string;
  error?: string;
}> {
  try {
    const resp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: params.code,
        client_id: params.clientId,
        client_secret: params.clientSecret,
        redirect_uri: params.redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.access_token) {
      return {
        ok: false,
        error: data.error_description || data.error || 'Google erişim belirteci alınamadı.',
      };
    }
    return {
      ok: true,
      accessToken: String(data.access_token),
      refreshToken: data.refresh_token ? String(data.refresh_token) : undefined,
      expiresIn: data.expires_in ? Number(data.expires_in) : undefined,
      scope: data.scope ? String(data.scope) : '',
      idToken: data.id_token ? String(data.id_token) : undefined,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Google token servisine ulaşılamadı.' };
  }
}

export async function refreshGoogleAccessToken(params: {
  refreshToken: string;
  clientId: string;
  clientSecret: string;
}): Promise<{ ok: boolean; accessToken?: string; expiresIn?: number; error?: string }> {
  try {
    const resp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        refresh_token: params.refreshToken,
        client_id: params.clientId,
        client_secret: params.clientSecret,
        grant_type: 'refresh_token',
      }).toString(),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.access_token) {
      return { ok: false, error: data.error_description || data.error || 'Google oturumu yenilenemedi.' };
    }
    return {
      ok: true,
      accessToken: String(data.access_token),
      expiresIn: data.expires_in ? Number(data.expires_in) : 3600,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Google token yenileme bağlantısı başarısız.' };
  }
}

export async function fetchGoogleUserInfo(accessToken: string): Promise<{
  ok: boolean;
  email?: string;
  emailVerified?: boolean;
  name?: string;
  error?: string;
}> {
  try {
    const resp = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.email) {
      return { ok: false, error: 'Google hesap profili okunamadı.' };
    }
    return {
      ok: true,
      email: String(data.email).trim().toLowerCase(),
      emailVerified: Boolean(data.email_verified),
      name: data.name ? String(data.name) : '',
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Google kullanıcı bilgisine erişilemedi.' };
  }
}

export function renderOAuthCallbackHtml(params: {
  eventType: string;
  ok: boolean;
  message: string;
  redirectPath: string;
}): string {
  const safePayload = JSON.stringify({
    type: params.eventType,
    ok: params.ok,
    message: params.message,
  }).replace(/</g, '\\u003c');
  const safeRedirect = JSON.stringify(params.redirectPath).replace(/</g, '\\u003c');
  const safeText = params.message.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!DOCTYPE html>
<html lang="tr">
<head><meta charset="utf-8"><title>ÇMP Core · Google Doğrulama</title></head>
<body style="font-family:system-ui,-apple-system,sans-serif;padding:32px;text-align:center;color:#1A1C1C;">
  <p style="font-size:14px;font-weight:600;">${safeText}</p>
  <p style="font-size:12px;color:#434655;">Bu pencere otomatik olarak kapanacaktır.</p>
  <script>
    (function () {
      var payload = ${safePayload};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, window.location.origin);
          window.close();
          return;
        }
      } catch (e) {}
      window.location.replace(${safeRedirect});
    })();
  </script>
</body>
</html>`;
}
