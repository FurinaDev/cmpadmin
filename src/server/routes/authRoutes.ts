import type { Router } from 'express';
import type { AccountStatus, DashboardPersona, GlobalRole } from '../../domain/types.ts';
import { canManageInvitations, isExecutiveBoardMember, resolveBoardChairpersonUserId } from '../../domain/governance.ts';
import {
  canManageArtistPortal,
  canManageOrgDiagrams,
  canManageUsers,
  getUserUnitIds,
  isExecutive,
  resolveUserLandingExperience,
  type EntityMembershipLite,
} from '../../domain/authorization.ts';
import { dbClient, seedInitialWorkspaceTemplatesAsync, writeAuditLogAsync } from '../db.ts';
import { utcNowSql, utcOffsetSql } from '../database/client.ts';
import { getDatabaseStatus } from '../database/adapter.ts';
import { getAiProviderStatus } from '../ai/orchestrator.ts';
import {
  authRateLimit,
  generateOpaqueToken,
  hashPassword,
  hashToken,
  isValidEmail,
  safeJsonParse,
  verifyPassword,
} from '../security.ts';
import {
  clearSessionCookie,
  extractToken,
  findUserByToken,
  requireAuth,
  setSessionCookie,
  type AuthedRequest,
} from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import {
  consumeAndVerifyOAuthState,
  exchangeGoogleAuthCode,
  fetchGoogleUserInfo,
  getGoogleLoginOAuthConfig,
  issueOAuthState,
  renderOAuthCallbackHtml,
} from '../integrations/googleOAuth.ts';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function computeDashboardPersona(
  globalRole: GlobalRole,
  isCoord: boolean,
  isResp: boolean,
): DashboardPersona {
  if (globalRole === 'general_artistic_director') return 'general_artistic_director';
  if (globalRole === 'secretary_general') return 'secretary_general';
  if (globalRole === 'ensemble_only') return 'ensemble_member';
  if (globalRole === 'advisory_board') return 'advisory_board';
  if (isCoord) return 'unit_coordinator';
  if (isResp) return 'unit_responsible';
  return 'unit_member';
}

function isTimestampExpired(expiresAt: string): boolean {
  const normalized = String(expiresAt || '').trim();
  if (!normalized) return true;
  const iso = normalized.includes('T') ? normalized : `${normalized.replace(' ', 'T')}Z`;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) {
    return normalized <= utcNowSql();
  }
  return ts <= Date.now();
}

export function createAuthRouter(): Router {
  const router = createAsyncRouter();

  router.get('/auth/status', async (req, res) => {
    const countRow = await dbClient.get<{ c: number }>('SELECT COUNT(*) AS c FROM users');
    const userCount = Number(countRow?.c || 0);
    const { token } = extractToken(req);
    const activeUser = await findUserByToken(token);
    const googleOAuthConfigured = Boolean(
      process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_CALLBACK_URL,
    );
    const appleOAuthConfigured = Boolean(process.env.APPLE_CLIENT_ID && process.env.APPLE_TEAM_ID);
    const mailConfigured = Boolean(
      process.env.HOSTINGER_MAIL_API_TOKEN || (process.env.MAIL_IMAP_HOST && process.env.MAIL_SMTP_HOST),
    );
    const database = await getDatabaseStatus(dbClient);

    res.json({
      initialized: userCount > 0,
      authenticated: Boolean(activeUser),
      appName: 'ÇMP Core',
      version: '4.1.0',
      organization: 'Çağdaş Müzik Platformu',
      timezone: 'Europe/Istanbul',
      googleOAuthConfigured,
      appleOAuthConfigured,
      mailConfigured,
      ai: getAiProviderStatus(),
      database,
    });
  });

  // First-run bootstrap: creates General Artistic Director ONLY when zero users exist
  router.post('/auth/bootstrap', authRateLimit(15, 60_000), async (req, res) => {
    const countRow = await dbClient.get<{ c: number }>('SELECT COUNT(*) AS c FROM users');
    if (Number(countRow?.c || 0) > 0) {
      return res.status(409).json({
        error: 'Kurumsal çalışma alanı zaten kurulmuş. Lütfen davetli hesabınızla giriş yapın.',
      });
    }

    const { fullName, email, password, title } = req.body ?? {};
    if (!fullName || String(fullName).trim().length < 2) {
      return res.status(400).json({ error: 'Lütfen geçerli bir ad soyad girin.' });
    }
    if (!email || !isValidEmail(String(email))) {
      return res.status(400).json({ error: 'Lütfen geçerli bir e-posta adresi girin.' });
    }
    if (!password || String(password).length < 8) {
      return res.status(400).json({ error: 'Parola en az 8 karakter olmalıdır.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanName = String(fullName).trim();
    const cleanTitle = String(title || 'Genel Sanat Yönetmeni').trim();
    const passwordHash = hashPassword(String(password));

    const result = await dbClient.run(
      `INSERT INTO users (email, full_name, password_hash, global_role, title, skills_json)
       VALUES (?, ?, ?, 'general_artistic_director', ?, ?)`,
      [cleanEmail, cleanName, passwordHash, cleanTitle, JSON.stringify(['Sanat Yönetimi', 'Yürütme Kurulu', 'Çağdaş Müzik'])],
    );

    const userId = Number(result.lastInsertRowid);
    await seedInitialWorkspaceTemplatesAsync(userId);

    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = utcOffsetSql(14 * DAY_MS);
    await dbClient.run(
      `INSERT INTO user_sessions (user_id, token_hash, expires_at)
       VALUES (?, ?, ?)`,
      [userId, tokenHash, expiresAt],
    );

    await writeAuditLogAsync({ id: userId, fullName: cleanName }, 'workspace_bootstrap', 'user', userId, {
      email: cleanEmail,
      globalRole: 'general_artistic_director',
    });

    setSessionCookie(req, res, rawToken, true);

    return res.status(201).json({
      token: rawToken,
      user: {
        id: userId,
        email: cleanEmail,
        fullName: cleanName,
        globalRole: 'general_artistic_director',
        title: cleanTitle,
      },
    });
  });

  router.post('/auth/login', authRateLimit(25, 60_000), async (req, res) => {
    const { email, password, rememberMe } = req.body ?? {};
    if (!email || !password) {
      return res.status(400).json({ error: 'E-posta ve parola zorunludur.' });
    }

    const row = await dbClient.get<{
      id: number;
      email: string;
      fullName: string;
      passwordHash: string;
      globalRole: GlobalRole;
      title: string;
      isActive: number;
      accountStatus?: AccountStatus;
      emailVerified?: number;
      mustResetPassword?: number;
    }>(
      `SELECT id, email, full_name AS fullName, password_hash AS passwordHash,
              global_role AS globalRole, title, is_active AS isActive,
              account_status AS accountStatus, email_verified AS emailVerified,
              must_reset_password AS mustResetPassword
       FROM users WHERE email = ?`,
      [String(email).trim().toLowerCase()],
    );

    if (!row || !verifyPassword(String(password), row.passwordHash)) {
      return res.status(401).json({ error: 'E-posta veya parola hatalı.' });
    }

    const accountStatus: AccountStatus = (row.accountStatus || (row.isActive ? 'active' : 'archived')) as AccountStatus;
    if (accountStatus === 'frozen') {
      return res.status(403).json({
        error: 'Hesabınız geçici olarak dondurulmuştur. Yönetici veya İnsan Kaynakları Koordinatörlüğü ile iletişime geçin.',
      });
    }
    if (!row.isActive || accountStatus !== 'active') {
      return res.status(401).json({ error: 'E-posta veya parola hatalı.' });
    }

    const userId = Number(row.id);
    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = utcOffsetSql(rememberMe ? 30 * DAY_MS : DAY_MS);

    await dbClient.run(
      `INSERT INTO user_sessions (user_id, token_hash, expires_at)
       VALUES (?, ?, ?)`,
      [userId, tokenHash, expiresAt],
    );

    await writeAuditLogAsync({ id: userId, fullName: row.fullName }, 'auth_login', 'user', userId, {
      rememberMe: Boolean(rememberMe),
    });

    setSessionCookie(req, res, rawToken, Boolean(rememberMe));

    return res.json({
      token: rawToken,
      user: {
        id: userId,
        email: row.email,
        fullName: row.fullName,
        globalRole: row.globalRole,
        title: row.title,
        accountStatus,
        emailVerified: row.emailVerified !== undefined ? Boolean(row.emailVerified) : true,
        mustResetPassword: Boolean(row.mustResetPassword),
      },
    });
  });

  router.post('/auth/logout', async (req, res) => {
    const { token } = extractToken(req);
    if (token) {
      await dbClient.run('DELETE FROM user_sessions WHERE token_hash = ?', [hashToken(token)]);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Forgot password & reset flow (privacy-preserving: does not leak user existence in production)
  router.post('/auth/forgot-password', authRateLimit(10, 60_000), async (req, res) => {
    const { email } = req.body ?? {};
    if (!email || !isValidEmail(String(email))) {
      return res.status(400).json({ error: 'Geçerli bir kurumsal e-posta adresi girin.' });
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const user = await dbClient.get<{ id: number; fullName: string }>(
      'SELECT id, full_name AS fullName FROM users WHERE email = ? AND is_active = 1',
      [cleanEmail],
    );

    let devResetToken: string | undefined;
    if (user) {
      const userId = Number(user.id);
      const rawToken = generateOpaqueToken(24);
      await dbClient.run(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES (?, ?, ?)`,
        [userId, hashToken(rawToken), utcOffsetSql(HOUR_MS)],
      );

      await writeAuditLogAsync({ id: userId, fullName: user.fullName }, 'password_reset_requested', 'user', userId);

      // Only expose direct reset token when external SMTP is not configured AND running in non-production preview
      if (!process.env.MAIL_SMTP_HOST && process.env.NODE_ENV !== 'production') {
        devResetToken = rawToken;
      }
    }

    return res.json({
      ok: true,
      message:
        'Eğer e-posta adresi kayıtlıysa parola sıfırlama kodu oluşturuldu. Kurumsal SMTP yapılandırılmamışsa Genel Sekreterlik veya Yönetici üzerinden sıfırlama kodunu alabilirsiniz.',
      previewResetToken: devResetToken,
    });
  });

  router.post('/auth/reset-password', authRateLimit(15, 60_000), async (req, res) => {
    const { token, newPassword } = req.body ?? {};
    if (!token || !newPassword || String(newPassword).length < 8) {
      return res.status(400).json({ error: 'Geçerli sıfırlama kodu ve en az 8 karakterli yeni parola gereklidir.' });
    }

    const nowSql = utcNowSql();
    const row = await dbClient.get<{ id: number; userId: number; fullName: string }>(
      `SELECT r.id, r.user_id AS userId, u.full_name AS fullName
       FROM password_reset_tokens r
       JOIN users u ON u.id = r.user_id
       WHERE r.token_hash = ? AND r.used_at IS NULL AND r.expires_at > ?`,
      [hashToken(String(token).trim()), nowSql],
    );

    if (!row) {
      return res.status(400).json({ error: 'Sıfırlama kodu geçersiz veya süresi dolmuş.' });
    }

    const userId = Number(row.userId);
    const tokenId = Number(row.id);

    await dbClient.transaction(async (tx) => {
      await tx.run('UPDATE users SET password_hash = ?, must_reset_password = 0 WHERE id = ?', [
        hashPassword(String(newPassword)),
        userId,
      ]);
      await tx.run('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?', [utcNowSql(), tokenId]);
      await tx.run('DELETE FROM user_sessions WHERE user_id = ?', [userId]);
    });

    await writeAuditLogAsync({ id: userId, fullName: row.fullName }, 'password_reset_completed', 'user', userId);
    return res.json({ ok: true, message: 'Parolanız güncellendi. Yeni parolanızla giriş yapabilirsiniz.' });
  });

  // Authenticated self password update (also clears forced must_reset_password flag)
  router.post('/auth/change-password', requireAuth, authRateLimit(15, 60_000), async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { currentPassword, newPassword } = req.body ?? {};
    if (!currentPassword || !newPassword || String(newPassword).length < 8) {
      return res.status(400).json({ error: 'Mevcut parola ve en az 8 karakterli yeni parola zorunludur.' });
    }

    const row = await dbClient.get<{ passwordHash: string }>('SELECT password_hash AS passwordHash FROM users WHERE id = ?', [
      user.id,
    ]);
    if (!row || !verifyPassword(String(currentPassword), row.passwordHash)) {
      return res.status(400).json({ error: 'Mevcut parolanız hatalı.' });
    }

    await dbClient.run('UPDATE users SET password_hash = ?, must_reset_password = 0 WHERE id = ?', [
      hashPassword(String(newPassword)),
      user.id,
    ]);

    await writeAuditLogAsync(user, 'password_changed', 'user', user.id);
    return res.json({ ok: true, message: 'Parolanız güvenli biçimde güncellendi.' });
  });

  // Stage 6A — Honest Google Sign-In OAuth (strictly separated from Google Workspace Connect)
  router.get('/auth/google', (req, res) => {
    const cfg = getGoogleLoginOAuthConfig();
    if (!cfg.configured) {
      return res.status(501).json({
        configured: false,
        error:
          'Google ile Giriş henüz sunucu ortamında yapılandırılmamış (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET ve GOOGLE_CALLBACK_URL/APP_URL gereklidir).',
      });
    }
    const mode = String(req.query.mode || '') === 'popup' ? 'popup' : 'redirect';
    const state = issueOAuthState(req, res, { purpose: 'login', mode });
    const params = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: cfg.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'online',
      prompt: 'select_account',
      state,
    });
    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    if (String(req.query.format || '') === 'json') {
      return res.json({ url: authUrl });
    }
    return res.redirect(authUrl);
  });

  const handleGoogleLoginCallback = async (req: any, res: any) => {
    const cfg = getGoogleLoginOAuthConfig();
    if (!cfg.configured) {
      return res.status(501).json({ error: 'Google ile Giriş sunucuda yapılandırılmamış.' });
    }

    if (req.query.error) {
      return res.status(400).send(
        renderOAuthCallbackHtml({
          eventType: 'OAUTH_AUTH_ERROR',
          ok: false,
          message: 'Google girişi kullanıcı tarafından iptal edildi veya reddedildi.',
          redirectPath: '/?oauthError=cancelled',
        }),
      );
    }

    const stateCheck = consumeAndVerifyOAuthState(req, res, 'login');
    if (!stateCheck.ok) {
      return res.status(400).send(
        renderOAuthCallbackHtml({
          eventType: 'OAUTH_AUTH_ERROR',
          ok: false,
          message: stateCheck.error,
          redirectPath: '/?oauthError=invalid_state',
        }),
      );
    }

    const code = String(req.query.code || '').trim();
    if (!code) {
      return res.status(400).send(
        renderOAuthCallbackHtml({
          eventType: 'OAUTH_AUTH_ERROR',
          ok: false,
          message: 'Google doğrulama kodu eksik.',
          redirectPath: '/?oauthError=missing_code',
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
          eventType: 'OAUTH_AUTH_ERROR',
          ok: false,
          message: tokenRes.error || 'Google oturumu doğrulanamadı.',
          redirectPath: '/?oauthError=token_exchange',
        }),
      );
    }

    const info = await fetchGoogleUserInfo(tokenRes.accessToken);
    if (!info.ok || !info.email || !info.emailVerified) {
      return res.status(401).send(
        renderOAuthCallbackHtml({
          eventType: 'OAUTH_AUTH_ERROR',
          ok: false,
          message: 'Doğrulanmış bir Google e-posta adresi alınamadı.',
          redirectPath: '/?oauthError=unverified_email',
        }),
      );
    }

    const userRow = await dbClient.get<{
      id: number;
      email: string;
      fullName: string;
      isActive: number;
      accountStatus?: string;
    }>(
      'SELECT id, email, full_name AS fullName, is_active AS isActive, account_status AS accountStatus FROM users WHERE email = ?',
      [info.email],
    );

    if (!userRow || !userRow.isActive || (userRow.accountStatus && userRow.accountStatus !== 'active')) {
      return res.status(403).send(
        renderOAuthCallbackHtml({
          eventType: 'OAUTH_AUTH_ERROR',
          ok: false,
          message:
            'Bu e-posta adresine tanımlı aktif bir ÇMP hesabı bulunmamaktadır. Kurum yalnızca davet ile üye kabul etmektedir.',
          redirectPath: '/?oauthError=account_not_found',
        }),
      );
    }

    const userId = Number(userRow.id);
    const rawToken = generateOpaqueToken(32);
    await dbClient.run('INSERT INTO user_sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)', [
      userId,
      hashToken(rawToken),
      utcOffsetSql(DAY_MS),
    ]);
    await writeAuditLogAsync({ id: userId, fullName: userRow.fullName }, 'auth_login_google', 'user', userId, {
      provider: 'google',
    });
    setSessionCookie(req, res, rawToken, false);

    return res.status(200).send(
      renderOAuthCallbackHtml({
        eventType: 'OAUTH_AUTH_SUCCESS',
        ok: true,
        message: 'Google ile giriş başarılı. ÇMP Core açılıyor...',
        redirectPath: '/dashboard',
      }),
    );
  };

  router.get('/auth/google/callback', handleGoogleLoginCallback);
  router.get('/auth/google/callback/', handleGoogleLoginCallback);

  router.get('/auth/me', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const authz = req.authz!;
    const snapshot = authz.snapshot;

    const coordinatorUnits = snapshot.activeCoordinators
      .filter((c) => c.userId === user.id)
      .map((c) => c.unitId);

    const responsibleOffices = snapshot.activeResponsibles
      .filter((r) => r.userId === user.id)
      .map((r) => ({ unitId: r.unitId, delegatedPermissions: r.delegatedPermissions }));

    const memberUnits = Array.from(getUserUnitIds(user.id, snapshot));

    const [unreadRow, userRow, sgRow, entityMemberships, ventureRows] = await Promise.all([
      dbClient.get<{ c: number }>('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0', [user.id]),
      dbClient.get<{ skillsJson: string; phone: string }>('SELECT skills_json AS skillsJson, phone FROM users WHERE id = ?', [user.id]),
      dbClient.get<{ id: number }>("SELECT id FROM users WHERE global_role = 'secretary_general' AND is_active = 1 ORDER BY id ASC LIMIT 1"),
      dbClient.query<EntityMembershipLite & { title: string; entityName: string; entityType: string }>(
        `SELECT e.slug AS entitySlug, e.name AS entityName, e.entity_type AS entityType,
                em.role_key AS roleKey, em.title, em.status
         FROM entity_memberships em
         JOIN entities e ON e.id = em.entity_id
         WHERE em.user_id = ? AND em.status = 'active'`,
        [user.id],
      ),
      dbClient.query<{ slug: string }>("SELECT slug FROM entities WHERE entity_type = 'venture' AND is_active = 1"),
    ]);

    const landing = resolveUserLandingExperience(
      authz,
      entityMemberships,
      ventureRows.map((v) => v.slug),
    );
    const dashboardPersona: DashboardPersona = landing.dashboardPersona;

    const appointedBoardEntry = snapshot.executiveBoardMembers?.find((m) => m.userId === user.id) || null;
    const isBoardMember = isExecutiveBoardMember(user, snapshot);
    const chairResolution = resolveBoardChairpersonUserId(snapshot, sgRow ? Number(sgRow.id) : null);
    const isBoardChair = isBoardMember && chairResolution.userId === user.id;

    res.json({
      user: {
        ...user,
        phone: userRow?.phone || '',
        skills: safeJsonParse<string[]>(userRow?.skillsJson, []),
      },
      dashboardPersona,
      defaultRoute: landing.defaultRoute,
      legalScopes: landing.legalScopes,
      accessibleVentureSlugs: landing.accessibleVentureSlugs,
      entityMemberships,
      isExecutive: isExecutive(user),
      isExecutiveBoardMember: isBoardMember,
      isBoardChair,
      appointedBoardMember: appointedBoardEntry
        ? { seatTitle: appointedBoardEntry.seatTitle, membershipType: appointedBoardEntry.membershipType }
        : null,
      canManageUsers: canManageUsers(authz),
      canManageOrgDiagrams: canManageOrgDiagrams(authz),
      isExternalArtist: landing.isExternalArtist,
      canManageArtistPortal: canManageArtistPortal(authz),
      coordinatorUnits,
      responsibleOffices,
      memberUnits,
      ensembleAssignments: authz.ensembleAssignments,
      unreadNotifications: Number(unreadRow?.c || 0),
    });
  });

  // Public invitation token lookup (for LoginView invite verification)
  router.get('/auth/invitations/:token', authRateLimit(20, 60_000), async (req, res) => {
    const rawToken = String(req.params.token || '').trim();
    const invite = await dbClient.get(
      `SELECT i.email, i.full_name AS fullName, i.global_role AS globalRole, u.name AS unitName
       FROM user_invitations i
       LEFT JOIN units u ON u.id = i.unit_id
       WHERE i.token_hash = ? AND i.accepted_at IS NULL AND i.expires_at > ?`,
      [hashToken(rawToken), utcNowSql()],
    );
    if (!invite) {
      return res.status(404).json({ error: 'Davet kodu geçersiz veya süresi dolmuş.' });
    }
    res.json(invite);
  });

  // Invitations (Invitation-only institutional model)
  const listInvitationsHandler = async (req: AuthedRequest, res: any) => {
    if (!canManageInvitations(req.user!) && !canManageUsers(req.authz!)) {
      return res.status(403).json({
        error: 'Davet kayıtlarını yalnızca Genel Sanat Yönetmeni, Genel Sekreter ve İnsan Kaynakları yetkilileri görüntüleyebilir.',
      });
    }
    const rows = await dbClient.query(
      `SELECT i.id, i.email, i.full_name AS fullName, i.global_role AS globalRole,
              i.unit_id AS unitId, u.name AS unitName, i.expires_at AS expiresAt,
              i.accepted_at AS acceptedAt, i.created_at AS createdAt, inv.full_name AS invitedByName
       FROM user_invitations i
       LEFT JOIN units u ON u.id = i.unit_id
       JOIN users inv ON inv.id = i.invited_by
       ORDER BY i.created_at DESC
       LIMIT 50`,
    );
    res.json({ invitations: rows });
  };
  router.get('/auth/invitations', requireAuth, listInvitationsHandler);
  router.get('/invitations', requireAuth, listInvitationsHandler);

  const createInvitationHandler = async (req: AuthedRequest, res: any) => {
    const actor = req.user!;
    if (!canManageInvitations(actor) && !canManageUsers(req.authz!)) {
      return res.status(403).json({
        error: 'Davet oluşturma yetkisi yalnızca Genel Sanat Yönetmeni, Genel Sekreter ve İnsan Kaynakları yetkililerine aittir.',
      });
    }

    const { email, fullName, globalRole, unitId } = req.body ?? {};
    if (!email || !isValidEmail(String(email))) {
      return res.status(400).json({ error: 'Geçerli bir e-posta adresi girin.' });
    }

    const allowedRoles = ['secretary_general', 'member', 'ensemble_only', 'advisory_board', 'external_collaborator'];
    const role = allowedRoles.includes(globalRole) ? globalRole : 'member';
    if (role === 'secretary_general' && actor.globalRole !== 'general_artistic_director') {
      return res.status(403).json({ error: 'Genel Sekreter daveti yalnızca Genel Sanat Yönetmeni tarafından oluşturulabilir.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const existing = await dbClient.get('SELECT id FROM users WHERE email = ?', [cleanEmail]);
    if (existing) {
      return res.status(409).json({ error: 'Bu e-posta adresine kayıtlı bir kullanıcı zaten mevcut.' });
    }

    const rawInviteToken = generateOpaqueToken(24);
    const tokenHash = hashToken(rawInviteToken);
    const expiresAt = utcOffsetSql(7 * DAY_MS);

    const ins = await dbClient.run(
      `INSERT INTO user_invitations (email, full_name, global_role, unit_id, token_hash, invited_by, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [cleanEmail, String(fullName || '').trim(), role, unitId ? Number(unitId) : null, tokenHash, actor.id, expiresAt],
    );

    const inviteId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(actor, 'invitation_created', 'user_invitation', inviteId, {
      email: cleanEmail,
      globalRole: role,
      unitId: unitId || null,
    });

    const appUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const inviteUrl = `${appUrl}/?invite=${rawInviteToken}`;

    return res.status(201).json({
      id: inviteId,
      inviteToken: rawInviteToken,
      inviteUrl,
      email: cleanEmail,
      globalRole: role,
    });
  };
  router.post('/auth/invitations', requireAuth, createInvitationHandler);
  router.post('/invitations', requireAuth, createInvitationHandler);

  router.post('/auth/accept-invite', authRateLimit(20, 60_000), async (req, res) => {
    const { token, fullName, password, title } = req.body ?? {};
    if (!token || !password || String(password).length < 8) {
      return res.status(400).json({ error: 'Geçerli davet kodu ve en az 8 karakterli parola gereklidir.' });
    }

    const invite = await dbClient.get<{
      id: number;
      email: string;
      fullName: string;
      globalRole: GlobalRole;
      unitId: number | null;
      expiresAt: string;
      acceptedAt: string | null;
    }>(
      `SELECT id, email, full_name AS fullName, global_role AS globalRole, unit_id AS unitId,
              expires_at AS expiresAt, accepted_at AS acceptedAt
       FROM user_invitations
       WHERE token_hash = ?`,
      [hashToken(String(token).trim())],
    );

    if (!invite || invite.acceptedAt) {
      return res.status(400).json({ error: 'Davet bağlantısı geçersiz veya daha önce kullanılmış.' });
    }

    if (isTimestampExpired(invite.expiresAt)) {
      return res.status(400).json({ error: 'Bu davet bağlantısının süresi dolmuştur.' });
    }

    const existing = await dbClient.get('SELECT id FROM users WHERE email = ?', [invite.email]);
    if (existing) {
      return res.status(409).json({ error: 'Bu e-posta ile zaten bir hesap bulunmaktadır.' });
    }

    const finalName = String(fullName || invite.fullName || '').trim();
    if (finalName.length < 2) {
      return res.status(400).json({ error: 'Lütfen ad soyad bilgisini girin.' });
    }

    const passwordHash = hashPassword(String(password));
    const { newUserId, sessionToken } = await dbClient.transaction(async (tx) => {
      const userRes = await tx.run(
        `INSERT INTO users (email, full_name, password_hash, global_role, title)
         VALUES (?, ?, ?, ?, ?)`,
        [invite.email, finalName, passwordHash, invite.globalRole, String(title || '').trim()],
      );
      const createdId = Number(userRes.lastInsertRowid);

      await tx.run('UPDATE user_invitations SET accepted_at = ? WHERE id = ?', [utcNowSql(), Number(invite.id)]);

      if (invite.unitId) {
        await tx.run('INSERT OR IGNORE INTO unit_memberships (unit_id, user_id) VALUES (?, ?)', [
          Number(invite.unitId),
          createdId,
        ]);
      }

      const firstBadge = await tx.get<{ id: number }>("SELECT id FROM badges WHERE slug = 'ilk-adim'");
      if (firstBadge) {
        await tx.run('INSERT OR IGNORE INTO user_badges (user_id, badge_id, reason) VALUES (?, ?, ?)', [
          createdId,
          Number(firstBadge.id),
          'Davetli hesap aktivasyonu tamamlandı.',
        ]);
      }

      const rawSession = generateOpaqueToken(32);
      await tx.run(
        `INSERT INTO user_sessions (user_id, token_hash, expires_at)
         VALUES (?, ?, ?)`,
        [createdId, hashToken(rawSession), utcOffsetSql(14 * DAY_MS)],
      );

      return { newUserId: createdId, sessionToken: rawSession };
    });

    await writeAuditLogAsync({ id: newUserId, fullName: finalName }, 'invitation_accepted', 'user', newUserId, {
      email: invite.email,
      globalRole: invite.globalRole,
    });

    setSessionCookie(req, res, sessionToken, true);

    return res.status(201).json({
      token: sessionToken,
      user: {
        id: newUserId,
        email: invite.email,
        fullName: finalName,
        globalRole: invite.globalRole,
        title: String(title || '').trim(),
      },
    });
  });

  return router;
}
