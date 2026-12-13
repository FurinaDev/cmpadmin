import crypto from 'node:crypto';
import type { DbClient } from '../database/client.ts';
import { utcNowSql } from '../database/client.ts';
import { createDedupedNotificationAsync } from '../db.ts';
import { safeJsonParse } from '../security.ts';

export interface AutomationRuleRow {
  id: number;
  slug: string;
  name: string;
  description: string;
  triggerType: string;
  triggerConfig: Record<string, any>;
  conditionConfig: Record<string, any>;
  actionType: string;
  actionConfig: Record<string, any>;
  unitId: number | null;
  scheduleCron: string;
  timezone: string;
  isEnabled: boolean;
  maxRetries: number;
  nextRunAt: string | null;
  lastRunAt: string | null;
  createdAt: string;
}

export interface AutomationRunResult {
  runId: number | null;
  ruleId: number;
  slug: string;
  status: 'success' | 'partial_success' | 'failed' | 'skipped';
  isDryRun: boolean;
  recordsScanned: number;
  recordsAffected: number;
  summary: string;
  plannedActions: string[];
  errorText?: string;
}

/**
 * Computes the next UTC SQL timestamp for a simple 5-field cron expression interpreted in Europe/Istanbul (UTC+3).
 * Supports hourly (`0 * * * *`), daily (`M H * * *`), and weekday (`M H * * 1-5`) schedules cleanly.
 */
export function computeNextRunUtcSql(scheduleCron: string, fromDate: Date = new Date()): string {
  const parts = (scheduleCron || '').trim().split(/\s+/);
  const istanbulOffsetMs = 3 * 60 * 60 * 1000; // Turkey observes permanent UTC+3
  const nowIst = new Date(fromDate.getTime() + istanbulOffsetMs);

  let nextIst = new Date(nowIst.getTime() + 60 * 60 * 1000); // fallback +1h
  nextIst.setUTCSeconds(0, 0);

  if (parts.length === 5) {
    const [minStr, hourStr, , , dowStr] = parts;
    const targetMin = minStr === '*' ? 0 : Math.max(0, Math.min(59, Number(minStr) || 0));

    if (hourStr === '*') {
      // Every hour at targetMin
      nextIst = new Date(nowIst.getTime());
      nextIst.setUTCMinutes(targetMin, 0, 0);
      if (nextIst.getTime() <= nowIst.getTime()) {
        nextIst.setUTCHours(nextIst.getUTCHours() + 1);
      }
    } else {
      const targetHour = Math.max(0, Math.min(23, Number(hourStr) || 9));
      nextIst = new Date(nowIst.getTime());
      nextIst.setUTCHours(targetHour, targetMin, 0, 0);
      if (nextIst.getTime() <= nowIst.getTime()) {
        nextIst.setUTCDate(nextIst.getUTCDate() + 1);
      }
      if (dowStr === '1-5') {
        while (nextIst.getUTCDay() === 0 || nextIst.getUTCDay() === 6) {
          nextIst.setUTCDate(nextIst.getUTCDate() + 1);
        }
      }
    }
  }

  const nextUtc = new Date(nextIst.getTime() - istanbulOffsetMs);
  return nextUtc.toISOString().replace('T', ' ').slice(0, 19);
}

/**
 * Acquires a time-bounded DB lock so Hostinger Cron executions cannot overlap concurrently.
 */
export async function acquireAutomationLock(
  client: DbClient,
  lockName: string,
  ownerId: string,
  ttlSeconds = 120,
): Promise<boolean> {
  const nowSql = utcNowSql();
  const expiresSql = new Date(Date.now() + ttlSeconds * 1000).toISOString().replace('T', ' ').slice(0, 19);

  return client.transaction(async (tx) => {
    await tx.run('DELETE FROM automation_job_locks WHERE lock_name = ? AND expires_at <= ?', [lockName, nowSql]);
    const existing = await tx.get<{ lock_name: string }>(
      'SELECT lock_name FROM automation_job_locks WHERE lock_name = ?',
      [lockName],
    );
    if (existing) return false;
    await tx.run(
      'INSERT INTO automation_job_locks (lock_name, locked_by, expires_at, acquired_at) VALUES (?, ?, ?, ?)',
      [lockName, ownerId, expiresSql, nowSql],
    );
    return true;
  });
}

export async function releaseAutomationLock(client: DbClient, lockName: string, ownerId: string): Promise<void> {
  await client.run('DELETE FROM automation_job_locks WHERE lock_name = ? AND locked_by = ?', [lockName, ownerId]);
}

function addDaysIso(baseDate: Date, offsetDays: number): string {
  const istMs = baseDate.getTime() + 3 * 60 * 60 * 1000 + offsetDays * 24 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

async function getActiveUnitCoordinatorIds(client: DbClient, unitId: number | null): Promise<number[]> {
  if (!unitId) return [];
  const rows = await client.query<{ user_id: number }>(
    `SELECT c.user_id
     FROM active_unit_coordinators c
     JOIN users u ON u.id = c.user_id AND u.is_active = 1
     WHERE c.unit_id = ?`,
    [unitId],
  );
  return rows.map((r) => Number(r.user_id)).filter((id) => id > 0);
}

export async function executeAutomationRule(
  client: DbClient,
  ruleId: number,
  options: {
    triggerSource: 'manual' | 'cron' | 'event' | 'retry';
    isDryRun?: boolean;
    idempotencyKey?: string;
    attempt?: number;
    nowDate?: Date;
  },
): Promise<AutomationRunResult> {
  const raw = await client.get<any>('SELECT * FROM automation_rules WHERE id = ?', [ruleId]);
  if (!raw) {
    throw new Error('Otomasyon kuralı bulunamadı.');
  }

  const rule: AutomationRuleRow = {
    id: Number(raw.id),
    slug: raw.slug,
    name: raw.name,
    description: raw.description,
    triggerType: raw.trigger_type,
    triggerConfig: safeJsonParse(typeof raw.trigger_config_json === 'string' ? raw.trigger_config_json : JSON.stringify(raw.trigger_config_json), {}),
    conditionConfig: safeJsonParse(typeof raw.condition_config_json === 'string' ? raw.condition_config_json : JSON.stringify(raw.condition_config_json), {}),
    actionType: raw.action_type,
    actionConfig: safeJsonParse(typeof raw.action_config_json === 'string' ? raw.action_config_json : JSON.stringify(raw.action_config_json), {}),
    unitId: raw.unit_id ? Number(raw.unit_id) : null,
    scheduleCron: raw.schedule_cron || '',
    timezone: raw.timezone || 'Europe/Istanbul',
    isEnabled: Boolean(raw.is_enabled),
    maxRetries: Number(raw.max_retries || 2),
    nextRunAt: raw.next_run_at || null,
    lastRunAt: raw.last_run_at || null,
    createdAt: raw.created_at,
  };

  const isDryRun = Boolean(options.isDryRun);
  const nowDate = options.nowDate || new Date();
  const idemKey =
    options.idempotencyKey ||
    `${rule.slug}:${options.triggerSource}:${isDryRun ? 'dry' : 'live'}:${nowDate.toISOString().slice(0, 16)}:${crypto.randomBytes(3).toString('hex')}`;

  // Idempotency check for non-dry runs
  if (!isDryRun) {
    const dup = await client.get<{ id: number }>(
      'SELECT id FROM automation_runs WHERE idempotency_key = ?',
      [idemKey],
    );
    if (dup) {
      return {
        runId: dup.id,
        ruleId: rule.id,
        slug: rule.slug,
        status: 'skipped',
        isDryRun: false,
        recordsScanned: 0,
        recordsAffected: 0,
        summary: 'Bu idempotency anahtarı ile daha önce çalıştırıldığı için tekrar edilmedi.',
        plannedActions: [],
      };
    }
  }

  const nowSql = utcNowSql();
  const todayIso = addDaysIso(nowDate, 0);
  const tomorrowIso = addDaysIso(nowDate, 1);
  const plusTwoDaysIso = addDaysIso(nowDate, 2);
  const plusFiveDaysIso = addDaysIso(nowDate, 5);

  const sendAutoNotification = async (params: {
    userId: number;
    title: string;
    message: string;
    linkPath: string;
    dedupeKey: string;
    isUrgent?: boolean;
  }): Promise<boolean> => {
    const res = await createDedupedNotificationAsync({
      userId: params.userId,
      category: 'automation',
      title: params.title,
      message: params.message,
      linkPath: params.linkPath,
      dedupeKey: params.dedupeKey,
      isAutomated: true,
      isUrgent: Boolean(params.isUrgent),
      nowDate,
      client,
    });
    return res.created;
  };

  let runId: number | null = null;
  const insertRes = await client.run(
    `INSERT INTO automation_runs (rule_id, idempotency_key, trigger_source, is_dry_run, status, attempt, started_at)
     VALUES (?, ?, ?, ?, 'running', ?, ?)`,
    [rule.id, idemKey, options.triggerSource, isDryRun ? 1 : 0, options.attempt || 1, nowSql],
  );
  runId = insertRes.lastInsertRowid;

  let recordsScanned = 0;
  let recordsAffected = 0;
  const plannedActions: string[] = [];
  let summary = '';

  try {
    switch (rule.actionType) {
      case 'generate_daily_digest': {
        const openTasks = await client.get<{ c: number }>(
          "SELECT COUNT(*) AS c FROM tasks WHERE status NOT IN ('completed', 'cancelled')",
        );
        const overdueTasks = await client.get<{ c: number }>(
          "SELECT COUNT(*) AS c FROM tasks WHERE status NOT IN ('completed', 'cancelled') AND due_date IS NOT NULL AND due_date < ?",
          [todayIso],
        );
        const pendingApprovals = await client.get<{ c: number }>(
          "SELECT COUNT(*) AS c FROM approvals WHERE status IN ('submitted', 'under_review')",
        );
        const upcomingEvents = await client.get<{ c: number }>(
          'SELECT COUNT(*) AS c FROM events WHERE event_date >= ?',
          [todayIso],
        );
        const execUsers = await client.query<{ id: number; full_name: string }>(
          "SELECT id, full_name FROM users WHERE is_active = 1 AND global_role IN ('general_artistic_director', 'secretary_general')",
        );
        recordsScanned =
          Number(openTasks?.c || 0) +
          Number(pendingApprovals?.c || 0) +
          Number(upcomingEvents?.c || 0) +
          execUsers.length;

        const digestMsg = `Günlük Kurum Özeti (${todayIso}): ${openTasks?.c || 0} açık görev (${overdueTasks?.c || 0} gecikmiş), ${pendingApprovals?.c || 0} bekleyen onay, ${upcomingEvents?.c || 0} yaklaşan etkinlik.`;

        for (const u of execUsers) {
          plannedActions.push(`Bildirim -> ${u.full_name}: ${digestMsg}`);
          if (!isDryRun) {
            const sent = await sendAutoNotification({
              userId: Number(u.id),
              title: `Günlük Kurum Özeti (${todayIso})`,
              message: digestMsg,
              linkPath: '/dashboard',
              dedupeKey: `auto:daily-digest:${todayIso}:u${u.id}`,
            });
            if (sent) recordsAffected++;
          }
        }
        summary = isDryRun
          ? `[Dry-Run] ${execUsers.length} yönetici için günlük özet hesaplandı: ${digestMsg}`
          : `${recordsAffected} yöneticiye tekilleştirilmiş günlük kurum özeti bildirimi gönderildi.`;
        break;
      }

      case 'send_task_reminders': {
        const dueTasks = await client.query<{
          id: number;
          code: string;
          title: string;
          due_date: string;
          assignee_id: number | null;
          unit_id: number | null;
        }>(
          `SELECT id, code, title, due_date, assignee_id, unit_id
           FROM tasks
           WHERE status NOT IN ('completed', 'cancelled')
             AND due_date IS NOT NULL
             AND due_date != ''
             AND due_date <= ?
           LIMIT 50`,
          [tomorrowIso],
        );
        recordsScanned = dueTasks.length;

        for (const task of dueTasks) {
          const isOverdue = task.due_date < todayIso;
          if (task.assignee_id) {
            plannedActions.push(
              `${isOverdue ? 'Gecikme uyarısı' : 'Teslim hatırlatması'} -> ${task.code} (${task.title})`,
            );
            if (!isDryRun) {
              const sent = await sendAutoNotification({
                userId: Number(task.assignee_id),
                title: isOverdue ? `Gecikmiş Görev: ${task.code}` : `Yaklaşan Görev Teslimi: ${task.code}`,
                message: `"${task.title}" görevinin teslim tarihi: ${task.due_date}.`,
                linkPath: '/tasks',
                dedupeKey: `auto:${isOverdue ? 'task-overdue' : 'task-due'}:${task.id}:u${task.assignee_id}:${todayIso}`,
              });
              if (sent) recordsAffected++;
            }
          }

          // Stage 7: Overdue tasks ALSO notify active unit coordinator(s) cleanly without duplicating if assignee == coordinator
          if (isOverdue && task.unit_id) {
            const coordIds = await getActiveUnitCoordinatorIds(client, Number(task.unit_id));
            for (const coordId of coordIds) {
              if (coordId === Number(task.assignee_id)) continue;
              plannedActions.push(
                `Koordinatör gecikme bildirimi (u#${coordId}) -> ${task.code} (${task.title})`,
              );
              if (!isDryRun) {
                const sent = await sendAutoNotification({
                  userId: coordId,
                  title: `Biriminizde Gecikmiş Görev: ${task.code}`,
                  message: `"${task.title}" görevi ${task.due_date} teslim tarihini geçmiştir. Takip edilmesi önerilir.`,
                  linkPath: '/tasks',
                  dedupeKey: `auto:task-overdue-coord:${task.id}:u${coordId}:${todayIso}`,
                });
                if (sent) recordsAffected++;
              }
            }
          }
        }
        summary = isDryRun
          ? `[Dry-Run] ${recordsScanned} yaklaşan/gecikmiş görev tarandı, ${plannedActions.length} hatırlatma planlandı.`
          : `${recordsScanned} görev tarandı, ${recordsAffected} tekilleştirilmiş hatırlatma bildirimi gönderildi.`;
        break;
      }

      case 'check_resolution_actions': {
        const adopted = await client.query<{
          id: number;
          ref_code: string;
          decision_text: string;
          responsible_user_id: number | null;
          responsible_unit_id: number | null;
        }>(
          "SELECT id, ref_code, decision_text, responsible_user_id, responsible_unit_id FROM board_resolutions WHERE status = 'adopted' LIMIT 30",
        );
        recordsScanned = adopted.length;
        const secUsers = await client.query<{ id: number }>(
          "SELECT id FROM users WHERE is_active = 1 AND global_role IN ('secretary_general', 'general_artistic_director') ORDER BY CASE global_role WHEN 'secretary_general' THEN 0 ELSE 1 END",
        );
        for (const res of adopted) {
          const linkedStats = await client.get<{ total: number; overdue: number }>(
            `SELECT
               COUNT(*) AS total,
               SUM(CASE WHEN status NOT IN ('completed', 'cancelled') AND due_date IS NOT NULL AND due_date != '' AND due_date < ? THEN 1 ELSE 0 END) AS overdue
             FROM tasks
             WHERE resolution_id = ?`,
            [todayIso, res.id],
          );
          const totalLinked = Number(linkedStats?.total || 0);
          const overdueLinked = Number(linkedStats?.overdue || 0);
          if (totalLinked > 0 && overdueLinked === 0) continue;

          const reason =
            totalLinked === 0
              ? 'henüz göreve dönüştürülmedi'
              : `${overdueLinked} bağlı görevi gecikmede`;
          plannedActions.push(`Karar aksiyon kontrolü -> ${res.ref_code} (${reason})`);

          if (!isDryRun) {
            const targetUserId = Number(res.responsible_user_id || secUsers[0]?.id || 0);
            if (targetUserId > 0) {
              const sent = await sendAutoNotification({
                userId: targetUserId,
                title: `Karar Uygulama Kontrolü: ${res.ref_code}`,
                message: `${res.ref_code} numaralı kabul edilmiş karar ${reason}. Uygulama görevlerini Yürütme Kurulu ekranından kontrol edin.`,
                linkPath: '/secretariat',
                dedupeKey: `auto:resolution-action:${res.id}:u${targetUserId}:${todayIso}`,
              });
              if (sent) recordsAffected++;
            }
          }
        }
        summary = isDryRun
          ? `[Dry-Run] ${recordsScanned} kabul edilmiş Yürütme Kurulu kararı incelendi (${plannedActions.length} aksiyon uyarısı).`
          : `${recordsScanned} karar incelendi, ${recordsAffected} uygulama hatırlatması gönderildi.`;
        break;
      }

      case 'initialize_member_onboarding': {
        const usersWithoutProfile = await client.query<{ id: number; full_name: string }>(
          `SELECT u.id, u.full_name
           FROM users u
           LEFT JOIN user_profiles p ON p.user_id = u.id
           WHERE u.is_active = 1 AND p.user_id IS NULL
           LIMIT 50`,
        );
        recordsScanned = usersWithoutProfile.length;
        const defaultSteps = [
          { label: 'İlk karşılama ve kurumsal profil tamamlama', done: false },
          { label: 'Birim tanıtımı ve görev tanımı incelemesi (İlk 7 gün)', done: false },
          { label: 'İlk 14 gün çalışma planı ve ÇMP Connect katılımı', done: false },
          { label: 'İlk ay değerlendirmesi (İK Koordinatörlüğü)', done: false },
        ];
        for (const u of usersWithoutProfile) {
          plannedActions.push(`Oryantasyon kontrol listesi oluştur -> ${u.full_name}`);
          if (!isDryRun) {
            await client.run(
              `INSERT OR IGNORE INTO user_profiles (user_id, bio, artistic_specialties_json, instruments_json, work_areas_json, availability_note, certificates_json, orientation_steps_json, phone_visibility, notification_prefs_json)
               VALUES (?, '', '[]', '[]', '[]', '', '[]', ?, 'officers', ?)`,
              [
                u.id,
                JSON.stringify(defaultSteps),
                JSON.stringify({
                  tasks: true,
                  mentions: true,
                  announcements: true,
                  approvals: true,
                  automations: true,
                  quietHoursEnabled: false,
                  quietHoursStart: '22:00',
                  quietHoursEnd: '08:00',
                }),
              ],
            );
            await sendAutoNotification({
              userId: Number(u.id),
              title: 'Oryantasyon kontrol listeniz hazırlandı',
              message: 'Üye Merkezi (Member Hub) üzerinden ilk hafta ve ilk 14 gün oryantasyon adımlarınızı takip edebilirsiniz.',
              linkPath: '/members',
              dedupeKey: `auto:onboarding-init:u${u.id}`,
            });
            recordsAffected++;
          }
        }
        summary = isDryRun
          ? `[Dry-Run] Profil/oryantasyon kaydı eksik ${recordsScanned} aktif üye tespit edildi.`
          : `${recordsAffected} üye için oryantasyon kontrol listesi oluşturuldu.`;
        break;
      }

      case 'verify_event_readiness': {
        const events = await client.query<{
          id: number;
          title: string;
          event_date: string;
          unit_id: number | null;
          created_by: number;
        }>(
          "SELECT id, title, event_date, unit_id, created_by FROM events WHERE status IN ('planning', 'confirmed') AND event_date >= ? LIMIT 30",
          [todayIso],
        );
        recordsScanned = events.length;
        for (const ev of events) {
          const accCount = await client.get<{ c: number }>(
            'SELECT COUNT(*) AS c FROM event_accessibility_items WHERE event_id = ?',
            [ev.id],
          );
          if (Number(accCount?.c || 0) === 0) {
            plannedActions.push(`Erişilebilirlik kontrol maddeleri ekle -> ${ev.title}`);
            if (!isDryRun) {
              await client.run(
                'INSERT INTO event_accessibility_items (event_id, category, requirement, is_completed, notes) VALUES (?, ?, ?, 0, ?)',
                [ev.id, 'Fiziksel Erişim', 'Basamaksız giriş ve erişilebilir oturma düzeni kontrolü', 'Otomasyon tarafından oluşturuldu'],
              );
              await client.run(
                'INSERT INTO event_accessibility_items (event_id, category, requirement, is_completed, notes) VALUES (?, ?, ?, 0, ?)',
                [ev.id, 'Basılı & Dijital Materyal', 'Braille / büyük punto program bilgisi hazırlığı', 'Otomasyon tarafından oluşturuldu'],
              );
              recordsAffected++;
            }
          }

          // Stage 7: Idempotent template preparation tasks for events without prep tasks
          const existingPrep = await client.get<{ id: number }>(
            `SELECT id FROM tasks WHERE event_id = ? AND labels_json LIKE '%auto:event-prep%' LIMIT 1`,
            [ev.id],
          );
          if (!existingPrep) {
            plannedActions.push(`Hazırlık şablon görevi oluştur -> ${ev.title}`);
            if (!isDryRun) {
              const coords = await getActiveUnitCoordinatorIds(client, ev.unit_id ? Number(ev.unit_id) : null);
              const assigneeId = coords[0] || Number(ev.created_by);
              const prepCode = `EV-${ev.id}-PREP`;
              await client.run(
                `INSERT OR IGNORE INTO tasks
                 (code, title, description, status, priority, unit_id, event_name, event_id, creator_id, assignee_id, due_date, labels_json)
                 VALUES (?, ?, ?, 'planned', 'normal', ?, ?, ?, ?, ?, ?, ?)`,
                [
                  prepCode,
                  `Etkinlik Hazırlık & Akış Kontrolü: ${ev.title}`,
                  `${ev.title} (${ev.event_date}) için teknik rider, Run of Show ve erişilebilirlik kontrol listesi hazırlığı.`,
                  ev.unit_id,
                  ev.title,
                  ev.id,
                  ev.created_by,
                  assigneeId,
                  ev.event_date,
                  JSON.stringify(['auto:event-prep', 'etkinlik-hazirlik']),
                ],
              );
              await sendAutoNotification({
                userId: assigneeId,
                title: `Etkinlik Hazırlık Görevi Oluşturuldu: ${ev.title}`,
                message: `${ev.title} (${ev.event_date}) için standart hazırlık ve erişilebilirlik kontrol görevi (${prepCode}) oluşturuldu.`,
                linkPath: '/events',
                dedupeKey: `auto:event-prep:${ev.id}:u${assigneeId}`,
              });
              recordsAffected++;
            }
          }
        }
        summary = isDryRun
          ? `[Dry-Run] ${recordsScanned} yaklaşan etkinlik tarandı, ${plannedActions.length} hazırlık/erişilebilirlik aksiyonu önerildi.`
          : `${recordsScanned} etkinlik tarandı, ${recordsAffected} hazırlık/erişilebilirlik kaydı oluşturuldu.`;
        break;
      }

      case 'remind_project_milestones': {
        const milestones = await client.query<{
          id: number;
          project_id: number;
          title: string;
          due_date: string;
          project_title: string;
          project_code: string;
          unit_id: number | null;
          created_by: number;
        }>(
          `SELECT m.id, m.project_id, m.title, m.due_date, p.title AS project_title, p.code AS project_code, p.unit_id, p.created_by
           FROM project_milestones m
           JOIN projects p ON p.id = m.project_id
           WHERE p.status NOT IN ('completed', 'archived')
             AND m.status != 'completed'
             AND m.due_date != ''
             AND m.due_date <= ?
           LIMIT 40`,
          [plusFiveDaysIso],
        );
        recordsScanned = milestones.length;

        for (const ms of milestones) {
          const isDelayed = ms.due_date < todayIso;
          const coords = await getActiveUnitCoordinatorIds(client, ms.unit_id ? Number(ms.unit_id) : null);
          const recipientIds = Array.from(new Set([Number(ms.created_by), ...coords])).filter((id) => id > 0);
          for (const uid of recipientIds) {
            plannedActions.push(
              `Kilometre taşı uyarısı (u#${uid}) -> ${ms.project_code} / ${ms.title} (${ms.due_date})`,
            );
            if (!isDryRun) {
              const sent = await sendAutoNotification({
                userId: uid,
                title: isDelayed
                  ? `Gecikmiş Proje Kilometre Taşı: ${ms.project_code}`
                  : `Yaklaşan Proje Kilometre Taşı: ${ms.project_code}`,
                message: `"${ms.project_title}" projesindeki "${ms.title}" kilometre taşının tarihi: ${ms.due_date}.`,
                linkPath: '/projects',
                dedupeKey: `auto:milestone-due:${ms.id}:u${uid}:${todayIso}`,
              });
              if (sent) recordsAffected++;
            }
          }
        }
        summary = isDryRun
          ? `[Dry-Run] ${recordsScanned} yaklaşan/gecikmiş kilometre taşı tarandı, ${plannedActions.length} hatırlatma planlandı.`
          : `${recordsScanned} kilometre taşı tarandı, ${recordsAffected} tekilleştirilmiş hatırlatma gönderildi.`;
        break;
      }

      case 'followup_meeting_actions': {
        const meetingTasks = await client.query<{
          id: number;
          code: string;
          title: string;
          due_date: string | null;
          assignee_id: number | null;
          meeting_id: number;
          meeting_title: string;
          meeting_creator: number;
        }>(
          `SELECT t.id, t.code, t.title, t.due_date, t.assignee_id, t.meeting_id, m.title AS meeting_title, m.created_by AS meeting_creator
           FROM tasks t
           JOIN board_meetings m ON m.id = t.meeting_id
           WHERE t.status NOT IN ('completed', 'cancelled')
             AND t.due_date IS NOT NULL
             AND t.due_date != ''
             AND t.due_date <= ?
           LIMIT 40`,
          [plusTwoDaysIso],
        );
        recordsScanned = meetingTasks.length;

        for (const mt of meetingTasks) {
          const recipientIds = Array.from(
            new Set([Number(mt.assignee_id || 0), Number(mt.meeting_creator || 0)]),
          ).filter((id) => id > 0);
          for (const uid of recipientIds) {
            plannedActions.push(`Toplantı aksiyon takibi (u#${uid}) -> ${mt.code} (${mt.meeting_title})`);
            if (!isDryRun) {
              const sent = await sendAutoNotification({
                userId: uid,
                title: `Toplantı Aksiyon Takibi: ${mt.code}`,
                message: `"${mt.meeting_title}" toplantısından açılan "${mt.title}" görevinin teslim tarihi: ${mt.due_date}.`,
                linkPath: '/tasks',
                dedupeKey: `auto:meeting-followup:${mt.id}:u${uid}:${todayIso}`,
              });
              if (sent) recordsAffected++;
            }
          }
        }
        summary = isDryRun
          ? `[Dry-Run] ${recordsScanned} toplantı aksiyon görevi tarandı, ${plannedActions.length} takip hatırlatması planlandı.`
          : `${recordsScanned} toplantı aksiyon görevi tarandı, ${recordsAffected} takip bildirimi gönderildi.`;
        break;
      }

      case 'generate_post_event_review_tasks': {
        const pastEvents = await client.query<{
          id: number;
          title: string;
          event_date: string;
          unit_id: number | null;
          created_by: number;
        }>(
          `SELECT id, title, event_date, unit_id, created_by
           FROM events
           WHERE status NOT IN ('cancelled')
             AND event_date < ?
           ORDER BY event_date DESC
           LIMIT 30`,
          [todayIso],
        );
        recordsScanned = pastEvents.length;

        for (const ev of pastEvents) {
          const existingReview = await client.get<{ id: number }>(
            `SELECT id FROM tasks WHERE event_id = ? AND labels_json LIKE '%auto:post-event-review%' LIMIT 1`,
            [ev.id],
          );
          if (existingReview) continue;

          plannedActions.push(`Etkinlik sonrası değerlendirme görevi oluştur -> ${ev.title} (${ev.event_date})`);
          if (!isDryRun) {
            const coords = await getActiveUnitCoordinatorIds(client, ev.unit_id ? Number(ev.unit_id) : null);
            const assigneeId = coords[0] || Number(ev.created_by);
            const reviewCode = `EV-${ev.id}-REV`;
            const insertTask = await client.run(
              `INSERT OR IGNORE INTO tasks
               (code, title, description, status, priority, unit_id, event_name, event_id, creator_id, assignee_id, due_date, labels_json)
               VALUES (?, ?, ?, 'planned', 'normal', ?, ?, ?, ?, ?, ?, ?)`,
              [
                reviewCode,
                `Etkinlik Sonrası Değerlendirme ve Raporlama: ${ev.title}`,
                `${ev.title} (${ev.event_date}) etkinliği için katılım özeti, geri bildirim anketi ve erişilebilirlik değerlendirme raporu hazırlanması.`,
                ev.unit_id,
                ev.title,
                ev.id,
                ev.created_by,
                assigneeId,
                plusFiveDaysIso,
                JSON.stringify(['auto:post-event-review', 'etkinlik-degerlendirme']),
              ],
            );
            if (insertTask.changes > 0) {
              recordsAffected++;
              await sendAutoNotification({
                userId: assigneeId,
                title: `Etkinlik Değerlendirme Görevi Açıldı: ${ev.title}`,
                message: `${ev.title} etkinliği tamamlandığı için değerlendirme ve raporlama görevi (${reviewCode}, termin: ${plusFiveDaysIso}) oluşturuldu.`,
                linkPath: '/tasks',
                dedupeKey: `auto:post-event-review:${ev.id}:u${assigneeId}`,
              });
            }
          }
        }
        summary = isDryRun
          ? `[Dry-Run] ${recordsScanned} geçmiş etkinlik tarandı, ${plannedActions.length} değerlendirme görevi planlandı.`
          : `${recordsScanned} geçmiş etkinlik tarandı, ${recordsAffected} değerlendirme/raporlama görevi oluşturuldu.`;
        break;
      }

      case 'remind_unacknowledged_announcements': {
        const mandatory = await client.query<{ id: number; title: string }>(
          'SELECT id, title FROM announcements WHERE requires_acknowledgement = 1 ORDER BY id DESC LIMIT 10',
        );
        const activeUsers = await client.query<{ id: number; full_name: string }>(
          'SELECT id, full_name FROM users WHERE is_active = 1 LIMIT 50',
        );
        recordsScanned = mandatory.length * activeUsers.length;
        for (const ann of mandatory) {
          const acked = await client.query<{ user_id: number }>(
            'SELECT user_id FROM announcement_reads WHERE announcement_id = ? AND acknowledged_at IS NOT NULL',
            [ann.id],
          );
          const ackSet = new Set(acked.map((a) => Number(a.user_id)));
          for (const u of activeUsers) {
            if (!ackSet.has(Number(u.id))) {
              plannedActions.push(`Duyuru onay hatırlatması -> ${u.full_name} (${ann.title})`);
              if (!isDryRun) {
                const sent = await sendAutoNotification({
                  userId: Number(u.id),
                  title: 'Okundu Onayı Bekleyen Duyuru',
                  message: `"${ann.title}" duyurusu için okundu onayınız beklenmektedir.`,
                  linkPath: '/announcements',
                  dedupeKey: `auto:ann-ack:${ann.id}:u${u.id}:${todayIso}`,
                });
                if (sent) recordsAffected++;
              }
            }
          }
        }
        summary = isDryRun
          ? `[Dry-Run] ${mandatory.length} zorunlu duyuru tarandı, ${plannedActions.length} onay hatırlatması hesaplandı.`
          : `${mandatory.length} zorunlu duyuru için ${recordsAffected} tekilleştirilmiş hatırlatma gönderildi.`;
        break;
      }

      case 'audit_integration_syncs': {
        const failedSyncs = await client.query<{ id: number; source_service: string; entity_type: string }>(
          "SELECT id, source_service, entity_type FROM integration_sync_logs WHERE status = 'failed' ORDER BY id DESC LIMIT 20",
        );
        recordsScanned = failedSyncs.length;
        if (failedSyncs.length > 0) {
          plannedActions.push(`${failedSyncs.length} başarısız dış eşitleme kaydı için yönetici bildirimi`);
          if (!isDryRun) {
            const execs = await client.query<{ id: number }>(
              "SELECT id FROM users WHERE is_active = 1 AND global_role IN ('general_artistic_director', 'secretary_general')",
            );
            for (const ex of execs) {
              const sent = await sendAutoNotification({
                userId: Number(ex.id),
                title: 'Dış Entegrasyon Eşitleme Uyarısı',
                message: `${failedSyncs.length} adet başarısız veri eşitleme kaydı Ayarlar & Kontrol Merkezi üzerinden inceleme bekliyor.`,
                linkPath: '/settings',
                dedupeKey: `auto:sync-audit:${todayIso}:u${ex.id}`,
              });
              if (sent) recordsAffected++;
            }
          }
        }
        summary = isDryRun
          ? `[Dry-Run] ${recordsScanned} başarısız dış eşitleme kaydı tarandı.`
          : recordsScanned === 0
            ? 'Başarısız dış eşitleme kaydı bulunmadı.'
            : `${recordsScanned} hatalı eşitleme için ${recordsAffected} yönetici bildirimi gönderildi.`;
        break;
      }

      default: {
        // Custom user-created automation rule: create deduplicated targeted notification
        const targetUsers = rule.unitId
          ? await client.query<{ id: number; full_name: string }>(
              `SELECT DISTINCT u.id, u.full_name FROM users u
               LEFT JOIN unit_memberships m ON m.user_id = u.id AND m.unit_id = ? AND m.is_active = 1
               LEFT JOIN active_unit_coordinators c ON c.user_id = u.id AND c.unit_id = ?
               WHERE u.is_active = 1 AND (m.user_id IS NOT NULL OR c.user_id IS NOT NULL)
               LIMIT 30`,
              [rule.unitId, rule.unitId],
            )
          : await client.query<{ id: number; full_name: string }>(
              "SELECT id, full_name FROM users WHERE is_active = 1 AND global_role IN ('general_artistic_director', 'secretary_general') LIMIT 10",
            );
        recordsScanned = targetUsers.length;
        const messageText = String(rule.actionConfig.message || rule.description || `${rule.name} otomasyonu tetiklendi.`);
        for (const u of targetUsers) {
          plannedActions.push(`Özel aksiyon (${rule.actionType}) -> ${u.full_name}`);
          if (!isDryRun) {
            const sent = await sendAutoNotification({
              userId: Number(u.id),
              title: rule.name,
              message: messageText,
              linkPath: '/automation',
              dedupeKey: `auto:custom:${rule.id}:u${u.id}:${todayIso}`,
            });
            if (sent) recordsAffected++;
          }
        }
        summary = isDryRun
          ? `[Dry-Run] "${rule.name}" kuralı ${recordsScanned} hedef kullanıcı için simüle edildi.`
          : `"${rule.name}" kuralı çalıştırıldı (${recordsAffected} kayıt etkilendi).`;
        break;
      }
    }

    const finishedAt = utcNowSql();
    await client.run(
      `UPDATE automation_runs
       SET status = 'success', records_scanned = ?, records_affected = ?, summary = ?, finished_at = ?
       WHERE id = ?`,
      [recordsScanned, recordsAffected, summary, finishedAt, runId],
    );

    if (!isDryRun) {
      const nextRun = rule.scheduleCron ? computeNextRunUtcSql(rule.scheduleCron) : null;
      await client.run(
        'UPDATE automation_rules SET last_run_at = ?, next_run_at = ? WHERE id = ?',
        [finishedAt, nextRun, rule.id],
      );
    }

    return {
      runId,
      ruleId: rule.id,
      slug: rule.slug,
      status: 'success',
      isDryRun,
      recordsScanned,
      recordsAffected,
      summary,
      plannedActions,
    };
  } catch (err: any) {
    const errMsg = err?.message || 'Otomasyon çalıştırma hatası';
    await client.run(
      `UPDATE automation_runs SET status = 'failed', error_text = ?, finished_at = ? WHERE id = ?`,
      [errMsg, utcNowSql(), runId],
    );
    return {
      runId,
      ruleId: rule.id,
      slug: rule.slug,
      status: 'failed',
      isDryRun,
      recordsScanned,
      recordsAffected,
      summary: `Hata: ${errMsg}`,
      plannedActions,
      errorText: errMsg,
    };
  }
}

/**
 * Bounded batch runner invoked by Hostinger Cron (`scripts/cron-runner.ts`) or secured `/api/automation/cron/tick`.
 */
export async function runDueAutomationsBatch(
  client: DbClient,
  options: { maxBatch?: number; isDryRun?: boolean; ownerId?: string } = {},
): Promise<{ locked: boolean; executed: AutomationRunResult[] }> {
  const ownerId = options.ownerId || `cron-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
  const acquired = await acquireAutomationLock(client, 'cmp_cron_batch', ownerId, 120);
  if (!acquired) {
    return { locked: false, executed: [] };
  }

  try {
    const nowSql = utcNowSql();
    const limit = Math.max(1, Math.min(20, options.maxBatch || 10));
    const dueRules = await client.query<{ id: number; max_retries: number }>(
      `SELECT id, max_retries FROM automation_rules
       WHERE is_enabled = 1 AND (next_run_at IS NULL OR next_run_at <= ?)
       ORDER BY next_run_at ASC
       LIMIT ?`,
      [nowSql, limit],
    );

    const executed: AutomationRunResult[] = [];
    for (const r of dueRules) {
      let attempt = 1;
      const maxAttempts = Math.max(1, Math.min(3, Number(r.max_retries || 1)));
      let result: AutomationRunResult | null = null;
      while (attempt <= maxAttempts) {
        result = await executeAutomationRule(client, Number(r.id), {
          triggerSource: attempt === 1 ? 'cron' : 'retry',
          isDryRun: options.isDryRun,
          attempt,
        });
        if (result.status !== 'failed') break;
        attempt++;
      }
      if (result) executed.push(result);
    }
    return { locked: true, executed };
  } finally {
    await releaseAutomationLock(client, 'cmp_cron_batch', ownerId);
  }
}
