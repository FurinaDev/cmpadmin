import type { NextFunction, Request, Response } from 'express';
import type { AccountStatus, EnsembleRole, GlobalRole } from '../../domain/types.ts';
import type { AuthzContext } from '../../domain/authorization.ts';
import { dbClient, getGovernanceSnapshotAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { hashToken } from '../security.ts';

export interface AuthenticatedUser {
  id: number;
  email: string;
  fullName: string;
  globalRole: GlobalRole;
  title: string;
  isActive: boolean;
  accountStatus: AccountStatus;
  emailVerified: boolean;
  mustResetPassword: boolean;
}

export interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
  authz?: AuthzContext;
  authMethod?: 'cookie' | 'bearer';
}

const SESSION_COOKIE_NAME = 'cmp_session';

export function extractToken(req: Request): { token: string | null; method: 'cookie' | 'bearer' | null } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return { token, method: 'bearer' };
  }
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.length > 10) {
    return { token: cookieToken, method: 'cookie' };
  }
  return { token: null, method: null };
}

export function setSessionCookie(req: Request, res: Response, rawToken: string, rememberMe = false): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.NODE_ENV === 'production';

  const maxAgeMs = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;

  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    path: '/',
    maxAge: maxAgeMs,
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.NODE_ENV === 'production';

  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    path: '/',
  });
}

export async function findUserByToken(rawToken: string | null): Promise<AuthenticatedUser | null> {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const nowSql = utcNowSql();
  const row = await dbClient.get<{
    id: number;
    email: string;
    fullName: string;
    globalRole: GlobalRole;
    title: string;
    isActive: number;
    accountStatus?: AccountStatus;
    emailVerified?: number;
    mustResetPassword?: number;
  }>(
    `SELECT u.id, u.email, u.full_name AS fullName, u.global_role AS globalRole, u.title, u.is_active AS isActive,
            u.account_status AS accountStatus, u.email_verified AS emailVerified, u.must_reset_password AS mustResetPassword
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1
       AND (u.account_status IS NULL OR u.account_status = 'active')`,
    [tokenHash, nowSql],
  );

  if (!row) return null;
  return {
    id: Number(row.id),
    email: row.email,
    fullName: row.fullName,
    globalRole: row.globalRole,
    title: row.title,
    isActive: Boolean(row.isActive),
    accountStatus: (row.accountStatus || 'active') as AccountStatus,
    emailVerified: row.emailVerified !== undefined ? Boolean(row.emailVerified) : true,
    mustResetPassword: Boolean(row.mustResetPassword),
  };
}

export async function buildAuthzContext(user: AuthenticatedUser): Promise<AuthzContext> {
  const [snapshot, units, ensembleAssignments] = await Promise.all([
    getGovernanceSnapshotAsync(),
    dbClient.query<{ id: number; slug: string }>(
      "SELECT id, slug FROM units WHERE slug IN ('sanat', 'insan-kaynaklari')",
    ),
    dbClient.query<{ productionId: number; ensembleRole: EnsembleRole; instrument: string }>(
      'SELECT production_id AS productionId, ensemble_role AS ensembleRole, instrument FROM ensemble_assignments WHERE user_id = ?',
      [user.id],
    ),
  ]);

  const artisticUnit = units.find((u) => u.slug === 'sanat');
  const hrUnit = units.find((u) => u.slug === 'insan-kaynaklari');

  return {
    actor: { id: user.id, globalRole: user.globalRole },
    snapshot,
    artisticUnitId: artisticUnit ? Number(artisticUnit.id) : null,
    hrUnitId: hrUnit ? Number(hrUnit.id) : null,
    ensembleAssignments: ensembleAssignments.map((a) => ({
      productionId: Number(a.productionId),
      ensembleRole: a.ensembleRole,
      instrument: a.instrument,
    })),
  };
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const { token, method } = extractToken(req);
    const user = await findUserByToken(token);
    if (!user) {
      return res.status(401).json({ error: 'Oturum doğrulanamadı. Lütfen yeniden giriş yapın.' });
    }
    req.user = user;
    req.authMethod = method ?? 'cookie';
    req.authz = await buildAuthzContext(user);
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireInternalUser(req: AuthedRequest, res: Response, next: NextFunction) {
  if (req.user?.globalRole === 'external_collaborator') {
    return res.status(403).json({
      error: 'Harici sanatçı/besteci hesapları iç kurumsal çalışma alanlarına erişemez. Lütfen ÇMP Sanatçı & Besteci Portalını kullanın.',
    });
  }
  return next();
}

/**
 * CSRF defense-in-depth for cookie-authenticated state-changing requests.
 * Requires either custom header `X-Requested-With: XMLHttpRequest` (cannot be sent cross-site without CORS)
 * OR matching Origin/Host header. Bearer-token requests are inherently CSRF-immune.
 */
export function verifyCsrf(req: AuthedRequest, res: Response, next: NextFunction) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }

  // Exempt public pre-auth routes and server-to-server authenticated routes (API key / Cron secret)
  if (
    req.path.startsWith('/auth/login') ||
    req.path.startsWith('/auth/bootstrap') ||
    req.path.startsWith('/auth/accept-invite') ||
    req.path.startsWith('/auth/forgot-password') ||
    req.path.startsWith('/auth/reset-password') ||
    req.path.startsWith('/external/v1/') ||
    req.path.startsWith('/automation/cron/tick')
  ) {
    return next();
  }

  // Bearer header requests are exempt from cookie CSRF
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    return next();
  }

  // Check custom header
  const xrw = req.headers['x-requested-with'];
  if (typeof xrw === 'string' && xrw.toLowerCase() === 'xmlhttprequest') {
    return next();
  }

  // Fallback: verify Origin matches Host
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (typeof origin === 'string' && typeof host === 'string') {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        return next();
      }
    } catch {
      // Invalid origin URL
    }
  }

  return res.status(403).json({
    error: 'Güvenlik doğrulaması başarısız (CSRF koruması). İsteği uygulama arayüzü üzerinden yenileyin.',
  });
}
