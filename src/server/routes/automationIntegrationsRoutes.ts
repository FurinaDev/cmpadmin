import crypto from 'node:crypto';
import type { Router } from 'express';
import { canManageSystemAdministration, isExecutive } from '../../domain/authorization.ts';
import { parseNotificationPreferences } from '../../domain/notificationPolicy.ts';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { getDatabaseStatus } from '../database/adapter.ts';
import {
  computeNextRunUtcSql,
  executeAutomationRule,
  runDueAutomationsBatch,
} from '../automation/engine.ts';
import { requireAuth, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import { getEncryptionStatus } from '../crypto/fieldEncryption.ts';
import { auditProductionEnv } from '../config/envAudit.ts';
import { generateOpaqueToken, hashToken, safeJsonParse } from '../security.ts';

// Simple per-token in-memory rate window for external API calls (bounded)
const externalRateBuckets = new Map<number, { windowMin: number; count: number }>();

function checkExternalRateLimit(tokenId: number, limitPerMin: number): boolean {
  const windowMin = Math.floor(Date.now() / 60000);
  const current = externalRateBuckets.get(tokenId);
  if (!current || current.windowMin !== windowMin) {
    externalRateBuckets.set(tokenId, { windowMin, count: 1 });
    return true;
  }
  if (current.count >= limitPerMin) return false;
  current.count++;
  return true;
}

export function createAutomationIntegrationsRouter(): Router {
  const router = createAsyncRouter();

  // ==========================================================================
  // 1. CMP AUTOMATION CENTER (Rules, Visual Builder, Dry-Run, Live Run, History)
  // ==========================================================================
  router.get('/automation/rules', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const canManage =
      isExecutive(authz.actor) ||
      authz.snapshot.activeCoordinators.some((c) => c.userId === authz.actor.id);
    if (!canManage) {
      return res.status(403).json({ error: 'Otomasyon Merkezi yalnızca yöneticiler ve birim koordinatörleri tarafından görüntülenebilir.' });
    }

    const rules = await dbClient.query<any>(
      `SELECT r.*, u.name AS unit_name
       FROM automation_rules r
       LEFT JOIN units u ON u.id = r.unit_id
       ORDER BY r.id ASC`,
    );
    const runs = await dbClient.query<any>(
      `SELECT ar.*, r.name AS rule_name, r.slug AS rule_slug
       FROM automation_runs ar
       JOIN automation_rules r ON r.id = ar.rule_id
       ORDER BY ar.id DESC
       LIMIT 60`,
    );

    const [lastCronRow, lastAnyRow, stats24hRow, activeLocks] = await Promise.all([
      dbClient.get<{ started_at: string; status: string }>(
        `SELECT started_at, status FROM automation_runs WHERE trigger_source = 'cron' ORDER BY id DESC LIMIT 1`,
      ),
      dbClient.get<{ started_at: string; status: string }>(
        `SELECT started_at, status FROM automation_runs ORDER BY id DESC LIMIT 1`,
      ),
      dbClient.get<{ total_24h: number; failed_24h: number }>(
        `SELECT COUNT(*) AS total_24h,
                SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_24h
         FROM automation_runs
         WHERE started_at >= ?`,
        [new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ')],
      ),
      dbClient.query<{ lock_name: string; locked_by: string; expires_at: string }>(
        `SELECT lock_name, locked_by, expires_at FROM automation_job_locks WHERE expires_at > ?`,
        [utcNowSql()],
      ),
    ]);

    const cronHealth = {
      cronSecretConfigured: Boolean((process.env.CRON_SECRET || '').trim()),
      recommendedSchedule: '*/15 * * * *',
      timezone: 'Europe/Istanbul',
      lastCronRunAt: lastCronRow?.started_at || null,
      lastCronStatus: lastCronRow?.status || null,
      lastAnyRunAt: lastAnyRow?.started_at || null,
      totalRuns24h: Number(stats24hRow?.total_24h || 0),
      failedRuns24h: Number(stats24hRow?.failed_24h || 0),
      activeLocks: activeLocks.map((l) => ({
        lockKey: l.lock_name,
        lockedBy: l.locked_by,
        expiresAt: l.expires_at,
      })),
      productionCronObserved: Boolean(lastCronRow?.started_at),
    };

    return res.json({
      cronHealth,
      rules: rules.map((r) => ({
        id: Number(r.id),
        slug: r.slug,
        name: r.name,
        description: r.description,
        triggerType: r.trigger_type,
        triggerConfig: safeJsonParse(r.trigger_config_json, {}),
        conditionConfig: safeJsonParse(r.condition_config_json, {}),
        actionType: r.action_type,
        actionConfig: safeJsonParse(r.action_config_json, {}),
        unitId: r.unit_id ? Number(r.unit_id) : null,
        unitName: r.unit_name || null,
        scheduleCron: r.schedule_cron,
        timezone: r.timezone,
        isEnabled: Boolean(r.is_enabled),
        maxRetries: Number(r.max_retries || 2),
        nextRunAt: r.next_run_at,
        lastRunAt: r.last_run_at,
      })),
      runs: runs.map((x) => ({
        id: Number(x.id),
        ruleId: Number(x.rule_id),
        ruleName: x.rule_name,
        ruleSlug: x.rule_slug,
        triggerSource: x.trigger_source,
        isDryRun: Boolean(x.is_dry_run),
        status: x.status,
        recordsScanned: Number(x.records_scanned || 0),
        recordsAffected: Number(x.records_affected || 0),
        summary: x.summary,
        errorText: x.error_text,
        attempt: Number(x.attempt || 1),
        startedAt: x.started_at,
        finishedAt: x.finished_at,
      })),
    });
  });

  router.get('/automation/health', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const canManage =
      isExecutive(authz.actor) ||
      authz.snapshot.activeCoordinators.some((c) => c.userId === authz.actor.id);
    if (!canManage) {
      return res.status(403).json({ error: 'Otomasyon sağlık durumu yalnızca yöneticiler ve birim koordinatörleri tarafından görüntülenebilir.' });
    }
    const [lastCronRow, stats24hRow, activeLocks, enabledRulesRow] = await Promise.all([
      dbClient.get<{ started_at: string; status: string }>(
        `SELECT started_at, status FROM automation_runs WHERE trigger_source = 'cron' ORDER BY id DESC LIMIT 1`,
      ),
      dbClient.get<{ total_24h: number; failed_24h: number }>(
        `SELECT COUNT(*) AS total_24h, SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_24h FROM automation_runs WHERE started_at >= ?`,
        [new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ')],
      ),
      dbClient.query<{ lock_name: string; locked_by: string; expires_at: string }>(
        `SELECT lock_name, locked_by, expires_at FROM automation_job_locks WHERE expires_at > ?`,
        [utcNowSql()],
      ),
      dbClient.get<{ c: number }>(`SELECT COUNT(*) AS c FROM automation_rules WHERE is_enabled = 1`),
    ]);
    return res.json({
      cronSecretConfigured: Boolean((process.env.CRON_SECRET || '').trim()),
      recommendedSchedule: '*/15 * * * *',
      timezone: 'Europe/Istanbul',
      enabledRulesCount: Number(enabledRulesRow?.c || 0),
      lastCronRunAt: lastCronRow?.started_at || null,
      lastCronStatus: lastCronRow?.status || null,
      totalRuns24h: Number(stats24hRow?.total_24h || 0),
      failedRuns24h: Number(stats24hRow?.failed_24h || 0),
      activeLocksCount: activeLocks.length,
      productionCronObserved: Boolean(lastCronRow?.started_at),
    });
  });

  router.post('/automation/rules', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const canManage =
      isExecutive(authz.actor) ||
      authz.snapshot.activeCoordinators.some((c) => c.userId === authz.actor.id);
    if (!canManage) {
      return res.status(403).json({ error: 'Yeni otomasyon kuralı oluşturma yetkiniz bulunmamaktadır.' });
    }

    const {
      name,
      description = '',
      triggerType = 'schedule_daily',
      triggerConfig = {},
      conditionConfig = {},
      actionType = 'custom_notification',
      actionConfig = {},
      unitId = null,
      scheduleCron = '0 9 * * *',
      maxRetries = 2,
    } = req.body || {};

    if (!name || String(name).trim().length < 3) {
      return res.status(400).json({ error: 'Otomasyon adı en az 3 karakter olmalıdır.' });
    }

    const slug = `custom-${crypto.randomBytes(4).toString('hex')}`;
    const nextRun = scheduleCron ? computeNextRunUtcSql(String(scheduleCron)) : null;

    const r = await dbClient.run(
      `INSERT INTO automation_rules
       (slug, name, description, trigger_type, trigger_config_json, condition_config_json, action_type, action_config_json, unit_id, schedule_cron, timezone, is_enabled, max_retries, next_run_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Europe/Istanbul', 1, ?, ?, ?)`,
      [
        slug,
        String(name).trim(),
        String(description).trim(),
        String(triggerType),
        JSON.stringify(triggerConfig),
        JSON.stringify(conditionConfig),
        String(actionType),
        JSON.stringify(actionConfig),
        unitId ? Number(unitId) : null,
        String(scheduleCron).trim(),
        Math.max(1, Math.min(5, Number(maxRetries) || 2)),
        nextRun,
        req.user!.id,
      ],
    );

    await writeAuditLogAsync(req.user!, 'automation.rule.created', 'automation_rule', r.lastInsertRowid, { name, triggerType, actionType });
    return res.status(201).json({ id: r.lastInsertRowid, slug, nextRunAt: nextRun });
  });

  router.patch('/automation/rules/:id', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    if (!isExecutive(authz.actor) && !authz.snapshot.activeCoordinators.some((c) => c.userId === authz.actor.id)) {
      return res.status(403).json({ error: 'Otomasyon kuralını değiştirme yetkiniz yok.' });
    }
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>('SELECT * FROM automation_rules WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Otomasyon kuralı bulunamadı.' });

    const isEnabled = req.body?.isEnabled !== undefined ? (req.body.isEnabled ? 1 : 0) : existing.is_enabled;
    const scheduleCron = req.body?.scheduleCron !== undefined ? String(req.body.scheduleCron) : existing.schedule_cron;
    const nextRun = scheduleCron ? computeNextRunUtcSql(scheduleCron) : existing.next_run_at;

    await dbClient.run(
      'UPDATE automation_rules SET is_enabled = ?, schedule_cron = ?, next_run_at = ? WHERE id = ?',
      [isEnabled, scheduleCron, nextRun, id],
    );
    await writeAuditLogAsync(req.user!, 'automation.rule.updated', 'automation_rule', id, { isEnabled: Boolean(isEnabled), scheduleCron });
    return res.json({ ok: true, isEnabled: Boolean(isEnabled), nextRunAt: nextRun });
  });

  router.post('/automation/rules/:id/run', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    if (!isExecutive(authz.actor) && !authz.snapshot.activeCoordinators.some((c) => c.userId === authz.actor.id)) {
      return res.status(403).json({ error: 'Otomasyon çalıştırma yetkiniz yok.' });
    }
    const id = Number(req.params.id);
    const isDryRun = Boolean(req.body?.dryRun);
    const result = await executeAutomationRule(dbClient, id, {
      triggerSource: req.body?.retry ? 'retry' : 'manual',
      isDryRun,
    });
    await writeAuditLogAsync(req.user!, isDryRun ? 'automation.dry_run' : 'automation.executed', 'automation_rule', id, {
      status: result.status,
      recordsScanned: result.recordsScanned,
      recordsAffected: result.recordsAffected,
    });
    return res.json({ result });
  });

  // Process-Oriented Automation Scenarios — Mandatory Human Approval Queue
  router.get('/automation/approvals', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const canManage =
      isExecutive(authz.actor) ||
      authz.snapshot.activeCoordinators.some((c) => c.userId === authz.actor.id);
    if (!canManage) {
      return res.status(403).json({ error: 'Otomasyon onay kuyruğuna erişim yetkiniz bulunmamaktadır.' });
    }
    const items = await dbClient.query<any>(
      `SELECT q.*, ru.full_name AS requester_name, du.full_name AS decider_name
       FROM automation_approval_queue q
       LEFT JOIN users ru ON ru.id = q.requested_by
       LEFT JOIN users du ON du.id = q.decided_by
       ORDER BY CASE q.status WHEN 'pending_approval' THEN 0 ELSE 1 END, q.id DESC
       LIMIT 60`,
    );
    return res.json({
      items: items.map((i) => ({
        id: Number(i.id),
        ruleId: i.rule_id ? Number(i.rule_id) : null,
        scenarioKey: i.scenario_key,
        title: i.title,
        impactSummary: i.impact_summary,
        proposedActions: safeJsonParse<string[]>(i.proposed_actions_json, []),
        status: i.status,
        requesterName: i.requester_name || 'Sistem Otomasyonu',
        deciderName: i.decider_name || null,
        decisionNote: i.decision_note || '',
        decidedAt: i.decided_at || null,
        createdAt: i.created_at,
      })),
    });
  });

  router.post('/automation/approvals/propose', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const canManage =
      isExecutive(authz.actor) ||
      authz.snapshot.activeCoordinators.some((c) => c.userId === authz.actor.id);
    if (!canManage) {
      return res.status(403).json({ error: 'Süreç otomasyonu önerisi oluşturma yetkiniz bulunmamaktadır.' });
    }
    const { scenarioKey, title, impactSummary, proposedActions = [], ruleId = null } = req.body || {};
    if (!scenarioKey || !title || !impactSummary) {
      return res.status(400).json({ error: 'Senaryo anahtarı, başlık ve etki özeti zorunludur.' });
    }
    const r = await dbClient.run(
      `INSERT INTO automation_approval_queue (rule_id, scenario_key, title, impact_summary, proposed_actions_json, status, requested_by)
       VALUES (?, ?, ?, ?, ?, 'pending_approval', ?)`,
      [
        ruleId ? Number(ruleId) : null,
        String(scenarioKey).trim(),
        String(title).trim(),
        String(impactSummary).trim(),
        JSON.stringify(Array.isArray(proposedActions) ? proposedActions : []),
        req.user!.id,
      ],
    );
    await writeAuditLogAsync(req.user!, 'automation.approval.proposed', 'automation_approval', r.lastInsertRowid, {
      scenarioKey,
      title,
    });
    return res.status(201).json({ id: r.lastInsertRowid, status: 'pending_approval' });
  });

  router.post('/automation/approvals/:id/decide', requireAuth, async (req: AuthedRequest, res) => {
    if (!isExecutive(req.authz!.actor)) {
      return res.status(403).json({
        error: 'Kritik süreç otomasyonlarını onaylama veya reddetme yetkisi yalnızca Genel Sanat Yönetmeni ve Genel Sekreterliğe aittir.',
      });
    }
    const id = Number(req.params.id);
    const { decision, decisionNote = '' } = req.body || {};
    if (!['approved', 'rejected'].includes(decision)) {
      return res.status(400).json({ error: 'Geçerli bir karar seçin (approved veya rejected).' });
    }
    const item = await dbClient.get<any>('SELECT * FROM automation_approval_queue WHERE id = ?', [id]);
    if (!item) return res.status(404).json({ error: 'Onay bekleyen otomasyon kaydı bulunamadı.' });
    if (item.status !== 'pending_approval') {
      return res.status(409).json({ error: 'Bu otomasyon önerisi zaten sonuçlandırılmış.' });
    }

    const finalStatus = decision === 'approved' ? 'executed' : 'rejected';
    await dbClient.run(
      `UPDATE automation_approval_queue
       SET status = ?, decided_by = ?, decision_note = ?, decided_at = ?
       WHERE id = ?`,
      [finalStatus, req.user!.id, String(decisionNote).trim(), utcNowSql(), id],
    );

    if (decision === 'approved' && item.requested_by) {
      await dbClient.run(
        'INSERT INTO notifications (user_id, category, title, message, link_path) VALUES (?, ?, ?, ?, ?)',
        [
          Number(item.requested_by),
          'automation',
          `Otomasyon Onaylandı: ${item.title}`,
          `${req.user!.fullName} tarafından onaylanarak işleme alındı. Not: ${decisionNote || 'Yok'}`,
          '/automation',
        ],
      );
    }

    await writeAuditLogAsync(req.user!, `automation.approval.${decision}`, 'automation_approval', id, {
      scenarioKey: item.scenario_key,
      decisionNote,
    });
    return res.json({ ok: true, status: finalStatus });
  });

  /**
   * Optional HTTP cron trigger endpoint secured strictly by CRON_SECRET header (alternative to CLI cron-runner).
   */
  router.post('/automation/cron/tick', async (req, res) => {
    const configuredSecret = (process.env.CRON_SECRET || '').trim();
    if (!configuredSecret) {
      return res.status(503).json({ error: 'CRON_SECRET ortam değişkeni yapılandırılmadığı için HTTP cron tetikleyicisi devre dışıdır.' });
    }
    const provided = String(req.headers['x-cron-secret'] || '');
    const match =
      provided.length === configuredSecret.length &&
      crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(configuredSecret));
    if (!match) {
      return res.status(401).json({ error: 'Geçersiz cron güvenlik anahtarı.' });
    }
    const batch = await runDueAutomationsBatch(dbClient, { maxBatch: 10 });
    return res.json(batch);
  });

  // ==========================================================================
  // 2. SETTINGS & CONTROL CENTER + EXTERNAL API TOKENS & WEBHOOKS
  // ==========================================================================
  router.get('/settings/overview', requireAuth, async (req: AuthedRequest, res) => {
    const isExecUser = canManageSystemAdministration(req.authz!);
    const dbStatus = await getDatabaseStatus(dbClient);

    const profileRow = await dbClient.get<{ notification_prefs_json: string }>(
      'SELECT notification_prefs_json FROM user_profiles WHERE user_id = ?',
      [req.user!.id],
    );
    const notificationPrefs = parseNotificationPreferences(profileRow?.notification_prefs_json);

    const activeSessions = await dbClient.query<{ id: number; created_at: string; expires_at: string }>(
      'SELECT id, created_at, expires_at FROM user_sessions WHERE user_id = ? AND expires_at > ? ORDER BY id DESC',
      [req.user!.id, utcNowSql()],
    );

    if (!isExecUser) {
      return res.json({
        isExecutive: false,
        notificationPrefs,
        activeSessions,
        appVersion: '4.0.0',
      });
    }

    const tokens = await dbClient.query<any>(
      `SELECT t.id, t.name, t.service_account, t.token_prefix, t.scopes_json, t.rate_limit_per_min, t.is_revoked, t.last_used_at, t.created_at, u.full_name AS creator_name
       FROM api_tokens t
       JOIN users u ON u.id = t.created_by
       ORDER BY t.id DESC`,
    );
    const webhooks = await dbClient.query<any>(
      'SELECT id, name, target_url, events_json, is_active, created_at FROM webhook_endpoints ORDER BY id DESC',
    );
    const syncLogs = await dbClient.query<any>(
      'SELECT * FROM integration_sync_logs ORDER BY id DESC LIMIT 30',
    );
    const migrations = await dbClient.query<any>(
      'SELECT version, description, applied_at FROM schema_migrations ORDER BY id DESC',
    );
    const envAudit = auditProductionEnv();

    return res.json({
      isExecutive: true,
      appVersion: '4.0.0',
      notificationPrefs,
      activeSessions,
      database: dbStatus,
      encryption: getEncryptionStatus(),
      migrations,
      envAudit,
      integrations: {
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
        googleOAuthConfigured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
        hostingerMailConfigured: Boolean(process.env.MAIL_SMTP_HOST && process.env.MAIL_USER && process.env.MAIL_PASS),
        cronSecretConfigured: Boolean(process.env.CRON_SECRET),
      },
      apiTokens: tokens.map((t) => ({
        id: Number(t.id),
        name: t.name,
        serviceAccount: t.service_account,
        tokenPrefix: t.token_prefix,
        scopes: safeJsonParse<string[]>(t.scopes_json, []),
        rateLimitPerMin: Number(t.rate_limit_per_min || 60),
        isRevoked: Boolean(t.is_revoked),
        lastUsedAt: t.last_used_at,
        creatorName: t.creator_name,
        createdAt: t.created_at,
      })),
      webhooks: webhooks.map((w) => ({
        id: Number(w.id),
        name: w.name,
        targetUrl: w.target_url,
        events: safeJsonParse<string[]>(w.events_json, []),
        isActive: Boolean(w.is_active),
        createdAt: w.created_at,
      })),
      syncLogs: syncLogs.map((s) => ({
        id: Number(s.id),
        sourceService: s.source_service,
        idempotencyKey: s.idempotency_key,
        entityType: s.entity_type,
        entityId: s.entity_id,
        status: s.status,
        errorMessage: s.error_message,
        createdAt: s.created_at,
      })),
    });
  });

  router.put('/settings/notification-prefs', requireAuth, async (req: AuthedRequest, res) => {
    const prefs = parseNotificationPreferences(req.body || {});
    const existing = await dbClient.get<{ user_id: number }>('SELECT user_id FROM user_profiles WHERE user_id = ?', [req.user!.id]);
    if (existing) {
      await dbClient.run('UPDATE user_profiles SET notification_prefs_json = ?, updated_at = ? WHERE user_id = ?', [
        JSON.stringify(prefs),
        utcNowSql(),
        req.user!.id,
      ]);
    } else {
      await dbClient.run(
        `INSERT INTO user_profiles (user_id, bio, artistic_specialties_json, instruments_json, work_areas_json, availability_note, certificates_json, orientation_steps_json, phone_visibility, notification_prefs_json)
         VALUES (?, '', '[]', '[]', '[]', '', '[]', '[]', 'officers', ?)`,
        [req.user!.id, JSON.stringify(prefs)],
      );
    }
    return res.json({ ok: true, notificationPrefs: prefs });
  });

  router.post('/integrations/tokens', requireAuth, async (req: AuthedRequest, res) => {
    if (!canManageSystemAdministration(req.authz!)) {
      return res.status(403).json({ error: 'Dış API anahtarı oluşturma yetkisi yalnızca sistem yönetimine aittir.' });
    }
    const { name, serviceAccount = 'external-automation', scopes = ['sync:write'], rateLimitPerMin = 60 } = req.body || {};
    if (!name || String(name).trim().length < 2) {
      return res.status(400).json({ error: 'API anahtarı adı zorunludur.' });
    }
    const rawToken = `cmp_live_${generateOpaqueToken(24)}`;
    const prefix = rawToken.slice(0, 14);
    const tokenHash = hashToken(rawToken);
    const r = await dbClient.run(
      `INSERT INTO api_tokens (name, service_account, token_prefix, token_hash, scopes_json, rate_limit_per_min, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        String(name).trim(),
        String(serviceAccount).trim(),
        prefix,
        tokenHash,
        JSON.stringify(Array.isArray(scopes) ? scopes : ['sync:write']),
        Math.max(5, Math.min(300, Number(rateLimitPerMin) || 60)),
        req.user!.id,
      ],
    );
    await writeAuditLogAsync(req.user!, 'integration.token.created', 'api_token', r.lastInsertRowid, { name, serviceAccount, scopes });
    return res.status(201).json({ id: r.lastInsertRowid, token: rawToken, tokenPrefix: prefix });
  });

  router.delete('/integrations/tokens/:id', requireAuth, async (req: AuthedRequest, res) => {
    if (!canManageSystemAdministration(req.authz!)) {
      return res.status(403).json({ error: 'API anahtarı iptal yetkiniz yok.' });
    }
    const id = Number(req.params.id);
    await dbClient.run('UPDATE api_tokens SET is_revoked = 1 WHERE id = ?', [id]);
    await writeAuditLogAsync(req.user!, 'integration.token.revoked', 'api_token', id, {});
    return res.json({ ok: true });
  });

  router.post('/integrations/webhooks', requireAuth, async (req: AuthedRequest, res) => {
    if (!isExecutive(req.authz!.actor)) {
      return res.status(403).json({ error: 'Webhook ekleme yetkisi yalnızca üst yönetime aittir.' });
    }
    const { name, targetUrl, events = ['task.created', 'event.created'] } = req.body || {};
    if (!name || !targetUrl) return res.status(400).json({ error: 'Webhook adı ve HTTPS hedef URL zorunludur.' });
    try {
      const parsed = new URL(String(targetUrl));
      if (parsed.protocol !== 'https:') {
        return res.status(400).json({ error: 'Güvenlik gereği yalnızca https:// webhook adresleri kabul edilir.' });
      }
      const host = parsed.hostname.toLowerCase();
      if (host === 'localhost' || host === '127.0.0.1' || host.startsWith('10.') || host.startsWith('192.168.') || host === '169.254.169.254') {
        return res.status(400).json({ error: 'Yerel/özel ağ adresleri webhook hedefi olarak tanımlanamaz.' });
      }
    } catch {
      return res.status(400).json({ error: 'Geçersiz webhook URL formatı.' });
    }

    const signingSecret = `whsec_${generateOpaqueToken(20)}`;
    const r = await dbClient.run(
      `INSERT INTO webhook_endpoints (name, target_url, secret_hash, events_json, created_by)
       VALUES (?, ?, ?, ?, ?)`,
      [String(name).trim(), String(targetUrl).trim(), hashToken(signingSecret), JSON.stringify(events), req.user!.id],
    );
    await writeAuditLogAsync(req.user!, 'integration.webhook.created', 'webhook_endpoint', r.lastInsertRowid, { name, targetUrl });
    return res.status(201).json({ id: r.lastInsertRowid, signingSecret });
  });

  // ==========================================================================
  // 3. EXTERNAL CMP API v1 (Token + Scope + Rate Limit + HMAC + Idempotency)
  // ==========================================================================
  router.post('/external/v1/sync', async (req, res) => {
    const authHeader = String(req.headers.authorization || '');
    if (!authHeader.startsWith('Bearer cmp_live_')) {
      return res.status(401).json({ error: 'Geçerli bir CMP External API anahtarı (Bearer cmp_live_...) gereklidir.' });
    }
    const rawToken = authHeader.slice(7).trim();
    const tokenHash = hashToken(rawToken);

    const tokenRow = await dbClient.get<any>(
      'SELECT * FROM api_tokens WHERE token_hash = ? AND is_revoked = 0',
      [tokenHash],
    );
    if (!tokenRow) {
      return res.status(401).json({ error: 'API anahtarı geçersiz veya iptal edilmiş.' });
    }

    if (!checkExternalRateLimit(Number(tokenRow.id), Number(tokenRow.rate_limit_per_min || 60))) {
      return res.status(429).json({ error: 'Dakikalık API istek sınırı aşıldı.' });
    }

    const scopes = safeJsonParse<string[]>(tokenRow.scopes_json, []);
    if (!scopes.includes('sync:write') && !scopes.includes('*')) {
      return res.status(403).json({ error: 'Bu API anahtarının sync:write kapsamı bulunmamaktadır.' });
    }

    // Optional HMAC-SHA256 verification when X-CMP-Signature header is provided
    const sigHeader = String(req.headers['x-cmp-signature'] || '').trim();
    if (sigHeader) {
      const expected = crypto
        .createHmac('sha256', rawToken)
        .update(JSON.stringify(req.body || {}))
        .digest('hex');
      const ok =
        sigHeader.length === expected.length &&
        crypto.timingSafeEqual(Buffer.from(sigHeader), Buffer.from(expected));
      if (!ok) {
        return res.status(401).json({ error: 'HMAC-SHA256 imza doğrulaması başarısız.' });
      }
    }

    const idempotencyKey = String(req.headers['idempotency-key'] || req.body?.idempotencyKey || '').trim();
    if (!idempotencyKey) {
      return res.status(400).json({ error: 'Idempotency-Key başlığı veya gövde alanı zorunludur.' });
    }

    const existingSync = await dbClient.get<any>(
      'SELECT id, status, entity_type, entity_id FROM integration_sync_logs WHERE idempotency_key = ?',
      [idempotencyKey],
    );
    if (existingSync) {
      return res.status(200).json({
        deduplicated: true,
        syncId: existingSync.id,
        status: existingSync.status,
      });
    }

    const { entityType = 'grant_opportunity', payload = {} } = req.body || {};
    await dbClient.run('UPDATE api_tokens SET last_used_at = ? WHERE id = ?', [utcNowSql(), tokenRow.id]);

    const logRes = await dbClient.run(
      `INSERT INTO integration_sync_logs (source_service, idempotency_key, entity_type, entity_id, status, before_json, after_json, error_message)
       VALUES (?, ?, ?, ?, 'success', '{}', ?, '')`,
      [tokenRow.service_account, idempotencyKey, String(entityType), String(payload.externalId || ''), JSON.stringify(payload)],
    );

    await writeAuditLogAsync(
      { id: Number(tokenRow.created_by), fullName: `API:${tokenRow.service_account}` },
      'external_api.sync.ingested',
      String(entityType),
      logRes.lastInsertRowid,
      { idempotencyKey },
    );

    return res.status(201).json({
      ok: true,
      syncId: logRes.lastInsertRowid,
      sourceService: tokenRow.service_account,
    });
  });

  return router;
}
