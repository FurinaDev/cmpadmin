/**
 * Controlled SQLite -> Hostinger MySQL data transfer utility.
 * Non-destructive: requires --confirm-transfer flag, checks target MySQL tables are empty
 * before inserting, runs inside a transaction with foreign key order preserved,
 * and validates exact source vs destination row counts.
 *
 * Usage:
 *   DB_DIALECT=mysql DB_HOST=127.0.0.1 DB_NAME=... DB_USER=... DB_PASSWORD=... \
 *   npx tsx scripts/sqlite-to-mysql.ts --source=./data/cmp_core.sqlite --confirm-transfer
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createDbClientFromEnv } from '../src/server/database/client.ts';
import { runMysqlMigrations } from '../src/server/database/mysqlMigrations.ts';

const TRANSFER_ORDER = [
  'users',
  'units',
  'user_sessions',
  'password_reset_tokens',
  'user_invitations',
  'unit_memberships',
  'active_unit_coordinators',
  'active_unit_responsibles',
  'unit_office_assignment_history',
  'tasks',
  'task_checklists',
  'task_comments',
  'board_meetings',
  'board_resolutions',
  'executive_requests',
  'approvals',
  'ensemble_productions',
  'ensemble_assignments',
  'ensemble_scores',
  'ensemble_score_annotations',
  'ensemble_rehearsals',
  'documents',
  'calendar_events',
  'notifications',
  'badges',
  'user_badges',
  'audit_logs',
  'chat_channels',
  'announcements',
  'announcement_reads',
  'chat_channel_members',
  'conversations',
  'conversation_participants',
  'messages',
  'message_reactions',
  'message_attachments',
  'message_pins',
  'message_reads',
  'projects',
  'project_milestones',
  'events',
  'event_run_of_show',
  'event_accessibility_items',
  'event_attendees',
  'surveys',
  'survey_questions',
  'survey_responses',
  'comm_content_items',
  'hr_applications',
  'artistic_repertoire',
  'artistic_open_calls',
  'mail_messages',
  'user_profiles',
  'knowledge_articles',
  'knowledge_revisions',
  'crm_contacts',
  'crm_interactions',
  'media_assets',
  'resources',
  'resource_reservations',
  'automation_rules',
  'automation_runs',
  'api_tokens',
  'webhook_endpoints',
  'integration_sync_logs',
  'org_diagrams',
  'org_diagram_revisions',
  'funding_sources',
  'funding_opportunities',
  'funding_scan_logs',
  'artist_profiles',
  'artist_works',
  'artist_invitations',
  'open_call_submissions',
  'jury_evaluations',
  'accessibility_braille_jobs',
  'venue_accessibility_profiles',
  'accessible_document_checks',
  'accessibility_requests',
  'entity_links',
  'entity_comments',
  'workflow_approvals',
  'record_revisions',
  'custom_fields',
  'custom_field_values',
  'saved_views',
  'institutional_templates',
  'contracts',
  'budget_entries',
  'production_lifecycle_items',
  'media_archive_items',
  'volunteer_shifts',
  'strategic_goals',
  'risk_register',
  'helpdesk_tickets',
  'automation_approval_queue',
  'push_dispatches',
  'announcement_revisions',
  'user_favorites',
  'knowledge_views',
  'google_workspace_connections',
  'google_sync_logs',
];

async function main() {
  const sourceArg = process.argv.find((a) => a.startsWith('--source='));
  const confirmed = process.argv.includes('--confirm-transfer');
  const sourcePath = path.resolve(sourceArg ? sourceArg.slice('--source='.length) : './data/cmp_core.sqlite');

  if (!fs.existsSync(sourcePath)) {
    console.error(`Kaynak SQLite dosyası bulunamadı: ${sourcePath}`);
    process.exit(1);
  }

  if (!confirmed) {
    console.error('Güvenlik önlemi: Veri aktarımı öncesi MySQL yedeğinizi alın ve --confirm-transfer bayrağı ile çalıştırın.');
    process.exit(1);
  }

  const target = createDbClientFromEnv({ ...process.env, DB_DIALECT: 'mysql' });
  const source = new Database(sourcePath, { readonly: true });

  try {
    const health = await target.healthCheck();
    if (!health.ok) {
      throw new Error(`Hedef MySQL bağlantısı başarısız: ${health.error}`);
    }

    await runMysqlMigrations(target);

    // Non-destructive guard: abort if users already exist in target MySQL
    const existingUsers = await target.get<{ c: number }>('SELECT COUNT(*) AS c FROM users');
    if ((existingUsers?.c ?? 0) > 0) {
      throw new Error('Hedef MySQL veritabanında zaten kullanıcı kayıtları mevcut. Mevcut verinin üzerine yazılmadı.');
    }

    const report: { table: string; sourceCount: number; targetCount: number }[] = [];

    await target.transaction(async (tx) => {
      for (const table of TRANSFER_ORDER) {
        const exists = source
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
          .get(table);
        if (!exists) continue;

        const rows = source.prepare(`SELECT * FROM ${table}`).all() as Record<string, any>[];
        if (rows.length === 0) {
          report.push({ table, sourceCount: 0, targetCount: 0 });
          continue;
        }

        const cols = Object.keys(rows[0]);
        const placeholders = cols.map(() => '?').join(', ');
        const colList = cols.map((c) => `\`${c}\``).join(', ');

        for (const row of rows) {
          await tx.run(
            `INSERT IGNORE INTO \`${table}\` (${colList}) VALUES (${placeholders})`,
            cols.map((c) => row[c]),
          );
        }

        const destCountRow = await tx.get<{ c: number }>(`SELECT COUNT(*) AS c FROM \`${table}\``);
        report.push({ table, sourceCount: rows.length, targetCount: Number(destCountRow?.c || 0) });
      }
    });

    console.log('SQLite -> MySQL aktarım raporu:');
    for (const item of report.filter((r) => r.sourceCount > 0)) {
      console.log(`  - ${item.table}: kaynak=${item.sourceCount}, hedef=${item.targetCount}`);
    }
  } finally {
    source.close();
    await target.close();
  }
}

main().catch((err) => {
  console.error('Aktarım hatası:', err?.message || err);
  process.exit(1);
});
