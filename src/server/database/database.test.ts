import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { resolveDatabaseConfig, DatabaseConfigurationError } from './config.ts';
import { adaptSqlForDialect, createSqliteDbClient } from './client.ts';
import { MIGRATIONS, runMigrations } from './migrations.ts';
import { MYSQL_MIGRATIONS } from './mysqlMigrations.ts';

test('Database Configuration & MySQL Safety Guarantees', async (t) => {
  await t.test('rejects SQLite explicitly in production (NODE_ENV=production)', () => {
    assert.throws(
      () => resolveDatabaseConfig({ NODE_ENV: 'production', DB_DIALECT: 'sqlite' }),
      DatabaseConfigurationError,
    );
  });

  await t.test('fails fast in production when MySQL credentials are missing (never silently falls back to SQLite)', () => {
    assert.throws(
      () => resolveDatabaseConfig({ NODE_ENV: 'production' }),
      DatabaseConfigurationError,
    );
  });

  await t.test('rejects conflicting DATABASE_URL and discrete DB_* configuration', () => {
    assert.throws(
      () =>
        resolveDatabaseConfig({
          DB_DIALECT: 'mysql',
          DATABASE_URL: 'mysql://cmp_user:secret@127.0.0.1:3306/cmp_prod',
          DB_NAME: 'different_db',
        }),
      DatabaseConfigurationError,
    );
  });

  await t.test('resolves Hostinger discrete MySQL config with 127.0.0.1 default and bounded pool limit', () => {
    const cfg = resolveDatabaseConfig({
      NODE_ENV: 'production',
      DB_DIALECT: 'mysql',
      DB_NAME: 'u12345_cmpcore',
      DB_USER: 'u12345_cmp',
      DB_PASSWORD: 'strong_password',
      DB_CONNECTION_LIMIT: '50',
    });
    assert.equal(cfg.dialect, 'mysql');
    if (cfg.dialect === 'mysql') {
      assert.equal(cfg.host, '127.0.0.1');
      assert.equal(cfg.port, 3306);
      assert.equal(cfg.database, 'u12345_cmpcore');
      assert.equal(cfg.connectionLimit, 20); // Clamped safely for shared Hostinger pool
    }
  });

  await t.test('resolves DATABASE_URL cleanly when consistent', () => {
    const cfg = resolveDatabaseConfig({
      NODE_ENV: 'production',
      DATABASE_URL: 'mysql://u99_cmp:pass%231@127.0.0.1:3306/u99_core',
    });
    assert.equal(cfg.dialect, 'mysql');
    if (cfg.dialect === 'mysql') {
      assert.equal(cfg.user, 'u99_cmp');
      assert.equal(cfg.password, 'pass#1');
      assert.equal(cfg.database, 'u99_core');
      assert.equal(cfg.source, 'database_url');
    }
  });

  await t.test('adapts shared SQL syntax cleanly for MySQL dialect', () => {
    const adapted = adaptSqlForDialect(
      "INSERT OR IGNORE INTO users (email, created_at) VALUES (?, datetime('now'))",
      'mysql',
    );
    assert.match(adapted, /INSERT IGNORE INTO/i);
    assert.match(adapted, /UTC_TIMESTAMP\(\)/i);
  });

  await t.test('validates all MySQL migrations (001 through 009) use InnoDB, utf8mb4_unicode_ci, and safe FK index order', () => {
    assert.ok(MYSQL_MIGRATIONS.length >= 9);
    assert.ok(MYSQL_MIGRATIONS.some((m) => m.version === '004_unified_enterprise_platform'));
    assert.ok(MYSQL_MIGRATIONS.some((m) => m.version === '005_v260_connect_meetings_google_workspace'));
    assert.ok(MYSQL_MIGRATIONS.some((m) => m.version === '006_v270_user_lifecycle_and_unified_timeline'));
    const mig009 = MYSQL_MIGRATIONS.find((m) => m.version === '009_v300_org_membership_and_board_model');
    assert.ok(mig009, 'Missing Stage 1A MySQL migration 009');
    const addIdxPos = mig009.statements.findIndex((s) => /ADD INDEX idx_auc_user/i.test(s));
    const dropUqPos = mig009.statements.findIndex((s) => /DROP INDEX uq_one_unit_per_coordinator/i.test(s));
    assert.ok(addIdxPos >= 0 && dropUqPos > addIdxPos, '009 must add non-unique FK index before dropping unique coordinator index');
    assert.ok(mig009.statements.some((s) => /CREATE TABLE IF NOT EXISTS executive_board_members/i.test(s)));
    assert.ok(mig009.statements.some((s) => /CREATE TABLE IF NOT EXISTS executive_board_settings/i.test(s)));
    assert.ok(mig009.statements.some((s) => /CREATE TABLE IF NOT EXISTS executive_board_membership_history/i.test(s)));

    const mig010 = MYSQL_MIGRATIONS.find((m) => m.version === '010_v310_task_relations_journey_roadmap');
    assert.ok(mig010, 'Missing Stage 2B/3 MySQL migration 010');
    assert.ok(mig010.statements.some((s) => /ADD COLUMN project_id/i.test(s)));
    assert.ok(mig010.statements.some((s) => /ADD COLUMN meeting_id/i.test(s)));
    assert.ok(mig010.statements.some((s) => /CREATE TABLE IF NOT EXISTS cmp_journey_events/i.test(s)));
    assert.ok(mig010.statements.some((s) => /CREATE TABLE IF NOT EXISTS cmp_os_roadmap_items/i.test(s)));

    const mig011 = MYSQL_MIGRATIONS.find((m) => m.version === '011_v320_cross_unit_process_integration');
    assert.ok(mig011, 'Missing Stage 2D MySQL migration 011');
    assert.ok(mig011.statements.some((s) => /CREATE TABLE IF NOT EXISTS cross_unit_requests/i.test(s)));
    assert.ok(mig011.statements.some((s) => /ALTER TABLE events ADD COLUMN project_id/i.test(s)));
    assert.ok(mig011.statements.some((s) => /ALTER TABLE tasks ADD COLUMN event_id/i.test(s)));
    assert.ok(mig011.statements.some((s) => /ALTER TABLE tasks ADD COLUMN due_date_locked/i.test(s)));
    assert.ok(mig011.statements.some((s) => /ALTER TABLE comm_content_items ADD COLUMN project_id/i.test(s)));
    assert.ok(mig011.statements.some((s) => /ALTER TABLE hr_applications ADD COLUMN onboarded_user_id/i.test(s)));
    assert.ok(mig011.statements.some((s) => /ALTER TABLE notifications ADD COLUMN dedupe_key/i.test(s)));

    const mig012 = MYSQL_MIGRATIONS.find((m) => m.version === '012_v330_board_voting_approvals_workspace');
    assert.ok(mig012, 'Missing Stage 4-6 MySQL migration 012');
    assert.ok(mig012.statements.some((s) => /CREATE TABLE IF NOT EXISTS board_agenda_proposals/i.test(s)));
    assert.ok(mig012.statements.some((s) => /CREATE TABLE IF NOT EXISTS board_resolution_votes/i.test(s)));
    assert.ok(mig012.statements.some((s) => /CREATE TABLE IF NOT EXISTS approval_routing_policies/i.test(s)));
    assert.ok(mig012.statements.some((s) => /ALTER TABLE tasks ADD COLUMN resolution_id/i.test(s)));
    assert.ok(mig012.statements.some((s) => /ALTER TABLE calendar_events ADD COLUMN google_etag/i.test(s)));
    assert.ok(mig012.statements.some((s) => /ALTER TABLE google_workspace_connections ADD COLUMN calendar_sync_token/i.test(s)));

    // Strict 1:1 SQLite <-> MySQL migration version parity from 003 through 012
    const sqliteVersions = MIGRATIONS.map((m) => m.version).filter((v) => !v.startsWith('001_') && !v.startsWith('002_'));
    const mysqlVersions = MYSQL_MIGRATIONS.map((m) => m.version).filter((v) => !v.startsWith('001_') && !v.startsWith('002_'));
    assert.deepEqual(mysqlVersions, sqliteVersions, 'MySQL and SQLite migration versions (003-012) must match 1:1');

    for (const mig of MYSQL_MIGRATIONS) {
      assert.ok(mig.statements.length > 0);
      for (const stmt of mig.statements) {
        if (stmt.toUpperCase().includes('CREATE TABLE')) {
          assert.match(stmt, /ENGINE=InnoDB/i, `${mig.version} missing InnoDB`);
          assert.match(stmt, /CHARSET=utf8mb4/i, `${mig.version} missing utf8mb4`);
        }
      }
    }
  });

  await t.test('upgrades legacy SQLite active_unit_coordinators via migration 009 without data loss and unlocks multi-unit coordinators', () => {
    const tmpFile = path.join(os.tmpdir(), `cmp-mig009-test-${Date.now()}.sqlite`);
    const sqlite = new Database(tmpFile);
    try {
      sqlite.pragma('foreign_keys = ON');
      sqlite.exec(`
        CREATE TABLE schema_migrations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          version TEXT NOT NULL UNIQUE,
          description TEXT NOT NULL DEFAULT '',
          applied_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          email TEXT NOT NULL UNIQUE,
          full_name TEXT NOT NULL
        );
        CREATE TABLE units (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          slug TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL
        );
        CREATE TABLE active_unit_coordinators (
          unit_id INTEGER PRIMARY KEY REFERENCES units(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
          assigned_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          assigned_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `);

      // Mark pre-009 migrations as already applied
      const priorVersions = [
        '001_cmp_core_evolution_tables',
        '002_advisory_board_role_support',
        '003_institutional_systems_automation_integrations',
        '004_unified_enterprise_platform',
        '005_v260_connect_meetings_google_workspace',
        '006_v270_user_lifecycle_and_unified_timeline',
        '007_v280_works_drive_mail_sync',
        '008_v290_linkedin_and_project_updates',
      ];
      for (const v of priorVersions) {
        sqlite.prepare('INSERT INTO schema_migrations (version, description) VALUES (?, ?)').run(v, 'pre-existing');
      }

      sqlite.prepare('INSERT INTO users (id, email, full_name) VALUES (1, ?, ?)').run('gad@cagdasmuzik.com', 'GSY');
      sqlite.prepare('INSERT INTO users (id, email, full_name) VALUES (2, ?, ?)').run('coord@cagdasmuzik.com', 'Çoklu Koordinatör');
      sqlite.prepare('INSERT INTO units (id, slug, name) VALUES (10, ?, ?)').run('sanat', 'Sanat Koordinatörlüğü');
      sqlite.prepare('INSERT INTO units (id, slug, name) VALUES (11, ?, ?)').run('kurumsal-iletisim', 'Kurumsal İletişim Koordinatörlüğü');
      sqlite
        .prepare('INSERT INTO active_unit_coordinators (unit_id, user_id, assigned_by) VALUES (10, 2, 1)')
        .run();

      // Legacy schema MUST reject a second unit for the same coordinator BEFORE migration 009
      assert.throws(() => {
        sqlite
          .prepare('INSERT INTO active_unit_coordinators (unit_id, user_id, assigned_by) VALUES (11, 2, 1)')
          .run();
      });

      // Run forward-only migration 009
      runMigrations(sqlite);

      // Verify existing row preserved 100%
      const existing = sqlite
        .prepare('SELECT unit_id, user_id, assigned_by FROM active_unit_coordinators WHERE unit_id = 10')
        .get() as { unit_id: number; user_id: number; assigned_by: number } | undefined;
      assert.deepEqual(existing, { unit_id: 10, user_id: 2, assigned_by: 1 });

      // Verify same user can now coordinate a second unit
      sqlite
        .prepare('INSERT INTO active_unit_coordinators (unit_id, user_id, assigned_by) VALUES (11, 2, 1)')
        .run();
      const rows = sqlite
        .prepare('SELECT unit_id FROM active_unit_coordinators WHERE user_id = 2 ORDER BY unit_id ASC')
        .all() as { unit_id: number }[];
      assert.deepEqual(
        rows.map((r) => r.unit_id),
        [10, 11],
      );

      // Verify executive_board_settings seeded cleanly
      const settings = sqlite
        .prepare('SELECT id, chairperson_user_id, chairperson_source FROM executive_board_settings WHERE id = 1')
        .get() as { id: number; chairperson_user_id: number | null; chairperson_source: string } | undefined;
      assert.deepEqual(settings, {
        id: 1,
        chairperson_user_id: null,
        chairperson_source: 'secretary_general_default',
      });

      // Verify idempotency (running runMigrations again is a safe no-op)
      runMigrations(sqlite);
    } finally {
      sqlite.close();
      fs.rmSync(tmpFile, { force: true });
    }
  });

  await t.test('verifies AES-256-GCM field encryption round-trip, tamper protection, and legacy plaintext fallback', async () => {
    const { encryptField, decryptField, isEncryptedValue, getEncryptionStatus } = await import('../crypto/fieldEncryption.ts');
    const plain = 'Çağdaş Müzik Platformu gizli mesajı · 2026';
    const cipher = encryptField(plain);
    assert.equal(isEncryptedValue(cipher), true);
    assert.notEqual(cipher, plain);
    assert.equal(decryptField(cipher), plain);
    // Legacy plaintext passes through safely
    assert.equal(decryptField('legacy-plaintext'), 'legacy-plaintext');
    // Tampered ciphertext never leaks plaintext
    const tampered = `${cipher.slice(0, -4)}AAAA`;
    assert.notEqual(decryptField(tampered), plain);
    const status = getEncryptionStatus();
    assert.equal(status.algorithm, 'AES-256-GCM');
  });

  await t.test('executes async DbClient transactions with full rollback on error', async () => {
    const tmpFile = path.join(os.tmpdir(), `cmp-db-test-${Date.now()}.sqlite`);
    const client = createSqliteDbClient(tmpFile);
    try {
      await client.exec('CREATE TABLE t_items (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL)');
      await client.run('INSERT INTO t_items (code) VALUES (?)', ['A-1']);

      await assert.rejects(async () => {
        await client.transaction(async (tx) => {
          await tx.run('INSERT INTO t_items (code) VALUES (?)', ['A-2']);
          // Duplicate unique key forces rollback
          await tx.run('INSERT INTO t_items (code) VALUES (?)', ['A-1']);
        });
      });

      const rows = await client.query<{ code: string }>('SELECT code FROM t_items');
      assert.equal(rows.length, 1);
      assert.equal(rows[0].code, 'A-1');
    } finally {
      await client.close();
      fs.rmSync(tmpFile, { force: true });
    }
  });

  await t.test('applies SQLite Migration 010 cleanly: backfills unique exact legacy project matches without guessing ambiguous rows and creates journey/roadmap tables', () => {
    const tmpFile = path.join(os.tmpdir(), `cmp-mig010-test-${Date.now()}.sqlite`);
    const sqlite = new Database(tmpFile);
    try {
      sqlite.pragma('foreign_keys = ON');
      sqlite.exec(`
        CREATE TABLE schema_migrations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          version TEXT NOT NULL UNIQUE,
          description TEXT NOT NULL DEFAULT '',
          applied_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, full_name TEXT NOT NULL);
        CREATE TABLE units (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
        CREATE TABLE projects (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, title TEXT NOT NULL);
        CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
        CREATE TABLE board_meetings (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
        CREATE TABLE tasks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          project_name TEXT NOT NULL DEFAULT ''
        );
      `);
      const priorVersions = [
        '001_cmp_core_evolution_tables',
        '002_advisory_board_role_support',
        '003_institutional_systems_automation_integrations',
        '004_unified_enterprise_platform',
        '005_v260_connect_meetings_google_workspace',
        '006_v270_user_lifecycle_and_unified_timeline',
        '007_v280_works_drive_mail_sync',
        '008_v290_linkedin_and_project_updates',
        '009_v300_org_membership_and_board_model',
      ];
      for (const v of priorVersions) {
        sqlite.prepare('INSERT INTO schema_migrations (version, description) VALUES (?, ?)').run(v, 'pre-010');
      }

      sqlite.prepare('INSERT INTO projects (id, code, title) VALUES (1, ?, ?)').run('PRJ-001', 'Benzersiz Proje');
      sqlite.prepare('INSERT INTO projects (id, code, title) VALUES (2, ?, ?)').run('PRJ-002', 'Çift Başlık');
      sqlite.prepare('INSERT INTO projects (id, code, title) VALUES (3, ?, ?)').run('PRJ-003', 'Çift Başlık');

      sqlite.prepare('INSERT INTO tasks (code, title, project_name) VALUES (?, ?, ?)').run('CMP-001', 'Kod Eşleşen', 'PRJ-001');
      sqlite.prepare('INSERT INTO tasks (code, title, project_name) VALUES (?, ?, ?)').run('CMP-002', 'Başlık Eşleşen', 'Benzersiz Proje');
      sqlite.prepare('INSERT INTO tasks (code, title, project_name) VALUES (?, ?, ?)').run('CMP-003', 'Belirsiz Çift Başlık', 'Çift Başlık');
      sqlite.prepare('INSERT INTO tasks (code, title, project_name) VALUES (?, ?, ?)').run('CMP-004', 'Kısmi Metin', 'Benzersiz');

      runMigrations(sqlite);

      const tasks = sqlite
        .prepare('SELECT code, project_id, meeting_id FROM tasks ORDER BY code ASC')
        .all() as { code: string; project_id: number | null; meeting_id: number | null }[];
      assert.deepEqual(tasks, [
        { code: 'CMP-001', project_id: 1, meeting_id: null },
        { code: 'CMP-002', project_id: 1, meeting_id: null },
        { code: 'CMP-003', project_id: null, meeting_id: null },
        { code: 'CMP-004', project_id: null, meeting_id: null },
      ]);

      // Verify cmp_journey_events & cmp_os_roadmap_items tables exist
      const tables = sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('cmp_journey_events', 'cmp_os_roadmap_items')")
        .all() as { name: string }[];
      assert.equal(tables.length, 2);

      // Idempotent second run
      runMigrations(sqlite);
    } finally {
      sqlite.close();
      fs.rmSync(tmpFile, { force: true });
    }
  });

  await t.test('applies SQLite Migration 011 cleanly: adds Stage 2D process integration columns, cross_unit_requests table, and stays idempotent', () => {
    const tmpFile = path.join(os.tmpdir(), `cmp-mig011-test-${Date.now()}.sqlite`);
    const sqlite = new Database(tmpFile);
    try {
      sqlite.pragma('foreign_keys = ON');
      sqlite.exec(`
        CREATE TABLE schema_migrations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          version TEXT NOT NULL UNIQUE,
          description TEXT NOT NULL DEFAULT '',
          applied_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, full_name TEXT NOT NULL);
        CREATE TABLE units (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
        CREATE TABLE projects (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, title TEXT NOT NULL);
        CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
        CREATE TABLE tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, title TEXT NOT NULL);
        CREATE TABLE comm_content_items (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
        CREATE TABLE hr_applications (id INTEGER PRIMARY KEY AUTOINCREMENT, applicant_name TEXT NOT NULL);
        CREATE TABLE notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, title TEXT NOT NULL);
      `);
      const priorVersions = [
        '001_cmp_core_evolution_tables',
        '002_advisory_board_role_support',
        '003_institutional_systems_automation_integrations',
        '004_unified_enterprise_platform',
        '005_v260_connect_meetings_google_workspace',
        '006_v270_user_lifecycle_and_unified_timeline',
        '007_v280_works_drive_mail_sync',
        '008_v290_linkedin_and_project_updates',
        '009_v300_org_membership_and_board_model',
        '010_v310_task_relations_journey_roadmap',
      ];
      for (const v of priorVersions) {
        sqlite.prepare('INSERT INTO schema_migrations (version, description) VALUES (?, ?)').run(v, 'pre-011');
      }

      runMigrations(sqlite);

      const getCols = (table: string) =>
        (sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((r) => r.name);

      assert.ok(getCols('events').includes('project_id'));
      assert.ok(getCols('events').includes('owner_id'));
      assert.ok(getCols('events').includes('post_event_notes'));
      assert.ok(getCols('tasks').includes('event_id'));
      assert.ok(getCols('tasks').includes('due_date_locked'));
      assert.ok(getCols('comm_content_items').includes('project_id'));
      assert.ok(getCols('comm_content_items').includes('event_id'));
      assert.ok(getCols('comm_content_items').includes('approval_status'));
      assert.ok(getCols('hr_applications').includes('onboarded_user_id'));
      assert.ok(getCols('notifications').includes('dedupe_key'));

      const curTable = sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = 'cross_unit_requests'")
        .get() as { name: string } | undefined;
      assert.equal(curTable?.name, 'cross_unit_requests');

      // Idempotent re-run must not throw
      runMigrations(sqlite);
    } finally {
      sqlite.close();
      fs.rmSync(tmpFile, { force: true });
    }
  });

  await t.test('applies SQLite Migration 012 cleanly: preserves existing records, seeds approval_routing_policies, and stays idempotent', () => {
    const tmpFile = path.join(os.tmpdir(), `cmp-mig012-test-${Date.now()}.sqlite`);
    const sqlite = new Database(tmpFile);
    try {
      sqlite.pragma('foreign_keys = ON');
      sqlite.exec(`
        CREATE TABLE schema_migrations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          version TEXT NOT NULL UNIQUE,
          description TEXT NOT NULL DEFAULT '',
          applied_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, full_name TEXT NOT NULL);
        CREATE TABLE units (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
        CREATE TABLE projects (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, title TEXT NOT NULL);
        CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
        CREATE TABLE board_meetings (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
        CREATE TABLE board_resolutions (id INTEGER PRIMARY KEY AUTOINCREMENT, ref_code TEXT NOT NULL UNIQUE, decision_text TEXT NOT NULL);
        CREATE TABLE executive_board_settings (id INTEGER PRIMARY KEY CHECK (id = 1), chairperson_user_id INTEGER, chairperson_source TEXT NOT NULL DEFAULT 'secretary_general_default', voting_policy_json TEXT);
        CREATE TABLE tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, title TEXT NOT NULL);
        CREATE TABLE approvals (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
        CREATE TABLE calendar_events (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
        CREATE TABLE google_workspace_connections (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL UNIQUE);
      `);
      const priorVersions = [
        '001_cmp_core_evolution_tables',
        '002_advisory_board_role_support',
        '003_institutional_systems_automation_integrations',
        '004_unified_enterprise_platform',
        '005_v260_connect_meetings_google_workspace',
        '006_v270_user_lifecycle_and_unified_timeline',
        '007_v280_works_drive_mail_sync',
        '008_v290_linkedin_and_project_updates',
        '009_v300_org_membership_and_board_model',
        '010_v310_task_relations_journey_roadmap',
        '011_v320_cross_unit_process_integration',
      ];
      for (const v of priorVersions) {
        sqlite.prepare('INSERT INTO schema_migrations (version, description) VALUES (?, ?)').run(v, 'pre-012');
      }

      sqlite.prepare('INSERT INTO board_resolutions (ref_code, decision_text) VALUES (?, ?)').run('YK-2026-001', 'Mevcut karar korunmalı');
      sqlite.prepare('INSERT INTO tasks (code, title) VALUES (?, ?)').run('CMP-099', 'Mevcut görev korunmalı');

      runMigrations(sqlite);

      const getCols = (table: string) =>
        (sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((r) => r.name);

      assert.ok(getCols('board_resolutions').includes('voting_status'));
      assert.ok(getCols('board_resolutions').includes('execution_status'));
      assert.ok(getCols('executive_board_settings').includes('voting_policy_json'));
      assert.ok(getCols('tasks').includes('resolution_id'));
      assert.ok(getCols('tasks').includes('resolution_item_key'));
      assert.ok(getCols('approvals').includes('due_date'));
      assert.ok(getCols('calendar_events').includes('google_etag'));
      assert.ok(getCols('google_workspace_connections').includes('calendar_sync_token'));

      // Existing data preserved
      const preservedRes = sqlite.prepare('SELECT ref_code, decision_text FROM board_resolutions').get() as any;
      assert.equal(preservedRes.ref_code, 'YK-2026-001');
      const policiesCount = (sqlite.prepare('SELECT COUNT(*) AS c FROM approval_routing_policies').get() as { c: number }).c;
      assert.ok(policiesCount >= 6, 'Migration 012 must seed default approval_routing_policies');

      // Idempotent re-run
      runMigrations(sqlite);
    } finally {
      sqlite.close();
      fs.rmSync(tmpFile, { force: true });
    }
  });

  await t.test('applies Migrations 013 & 014 cleanly with 1:1 SQLite/MySQL parity and executes safe SQLite backup & restore drill', async () => {
    const { backupSqliteFile, restoreSqliteFile, buildMysqlBackupRestorePlan } = await import('../../../scripts/db-backup.ts');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmp-mig014-backup-'));
    const dbPath = path.join(tmpDir, 'source.sqlite');
    const backupDir = path.join(tmpDir, 'backups');
    const restoredPath = path.join(tmpDir, 'restored.sqlite');

    const sqlite = new Database(dbPath);
    try {
      sqlite.pragma('foreign_keys = ON');
      // Build full schema from core + all migrations 001-014
      sqlite.exec(`
        CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, full_name TEXT NOT NULL);
        CREATE TABLE units (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
        CREATE TABLE projects (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, title TEXT NOT NULL);
        CREATE TABLE tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, title TEXT NOT NULL);
        CREATE TABLE comm_content_items (id INTEGER PRIMARY KEY AUTOINCREMENT, unit_id INTEGER NOT NULL, title TEXT NOT NULL);
        CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
        CREATE TABLE board_meetings (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
        CREATE TABLE board_resolutions (id INTEGER PRIMARY KEY AUTOINCREMENT, ref_code TEXT NOT NULL UNIQUE, decision_text TEXT NOT NULL);
        CREATE TABLE documents (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
        CREATE TABLE funding_opportunities (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
        CREATE TABLE artistic_open_calls (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
        CREATE TABLE artistic_repertoire (id INTEGER PRIMARY KEY AUTOINCREMENT, work_title TEXT NOT NULL);
        CREATE TABLE ensemble_productions (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
        CREATE TABLE knowledge_articles (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
        CREATE TABLE budget_entries (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
        CREATE TABLE user_profiles (user_id INTEGER PRIMARY KEY REFERENCES users(id));
        CREATE TABLE production_lifecycle_items (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
        CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, version TEXT NOT NULL UNIQUE, description TEXT NOT NULL DEFAULT '', applied_at TEXT NOT NULL DEFAULT (datetime('now')));
      `);
      for (const m of MIGRATIONS.slice(0, 12)) {
        sqlite.prepare('INSERT INTO schema_migrations (version, description) VALUES (?, ?)').run(m.version, 'prior');
      }
      sqlite.prepare('INSERT INTO users (id, email, full_name) VALUES (1, ?, ?)').run('admin@cagdasmuzik.com', 'Yönetici');
      sqlite.prepare('INSERT INTO knowledge_articles (id, title) VALUES (1, ?)').run('Kurumsal Rehber');

      // Apply Migrations 013 & 014 + verify idempotent re-run
      runMigrations(sqlite);
      runMigrations(sqlite);

      const getCols = (table: string) =>
        (sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((r) => r.name);
      assert.ok(getCols('knowledge_articles').includes('google_drive_url'));
      assert.ok(getCols('budget_entries').includes('project_id'));
      assert.ok(getCols('user_profiles').includes('weekly_hours_capacity'));
      assert.ok(getCols('production_lifecycle_items').includes('ensemble_production_id'));
      assert.ok(getCols('sponsorship_records').includes('confirmed_amount'));
      assert.ok(getCols('impact_reports').includes('attendee_count'));
      // Migration 014 & 015 v4.1.0 verification
      assert.ok(getCols('entities').includes('legal_status'));
      assert.ok(getCols('entity_memberships').includes('role_key'));
      assert.ok(getCols('executive_directives').includes('linked_task_id'));
      assert.ok(getCols('executive_directives').includes('idempotency_key'));
      assert.ok(getCols('venture_canvas_blocks').includes('block_key'));
      assert.ok(getCols('legal_cases').includes('legal_scope'));
      assert.ok(getCols('mailbox_delegations').includes('mailbox_email'));
      assert.ok(getCols('tasks').includes('estimated_hours'));
      assert.ok(getCols('tasks').includes('workflow_stage'));
      assert.ok(getCols('tasks').includes('feedback_response'));
      assert.ok(getCols('units').includes('operational_status'));
      assert.ok(getCols('unit_opportunities').includes('slots_needed'));
      assert.ok(getCols('opportunity_interests').includes('linked_task_id'));
      assert.ok(getCols('operational_reports').includes('sent_to_founder'));
      assert.ok(getCols('comm_content_items').includes('shoot_date'));
      assert.ok(getCols('events').includes('technical_rider_json'));

      const oyunRow = sqlite.prepare("SELECT name FROM entities WHERE slug = 'oyunekipman'").get() as { name: string };
      assert.equal(oyunRow?.name, 'OyunEkipman.com');

      // Verify 1:1 SQLite & MySQL migration count (001-015) and shared version parity (003-015)
      assert.equal(MIGRATIONS.length, MYSQL_MIGRATIONS.length);
      assert.equal(MIGRATIONS.length, 15);
      assert.deepEqual(
        MIGRATIONS.slice(2).map((m) => m.version),
        MYSQL_MIGRATIONS.slice(2).map((m) => m.version),
      );
      assert.ok(MIGRATIONS.some((m) => m.version === '013_v340_stage10_institutional_expansion'));
      assert.ok(MYSQL_MIGRATIONS.some((m) => m.version === '013_v340_stage10_institutional_expansion'));
      assert.ok(MIGRATIONS.some((m) => m.version === '014_v400_institutional_venture_os'));
      assert.ok(MYSQL_MIGRATIONS.some((m) => m.version === '014_v400_institutional_venture_os'));
      assert.ok(MIGRATIONS.some((m) => m.version === '015_v410_ux_operations_redesign'));
      assert.ok(MYSQL_MIGRATIONS.some((m) => m.version === '015_v410_ux_operations_redesign'));
    } finally {
      sqlite.close();
    }

    // Execute real SQLite backup + SHA-256 + restore drill
    fs.mkdirSync(backupDir, { recursive: true });
    const backupTargetFile = path.join(backupDir, 'cmp-backup.sqlite');
    const backup = await backupSqliteFile(dbPath, backupTargetFile);
    assert.ok(backup.bytes > 0);
    assert.equal(backup.sha256.length, 64);

    restoreSqliteFile(backup.backupPath, restoredPath);
    const verifyDb = new Database(restoredPath, { readonly: true });
    try {
      const preserved = verifyDb.prepare('SELECT title FROM knowledge_articles WHERE id = 1').get() as { title: string };
      assert.equal(preserved.title, 'Kurumsal Rehber');
    } finally {
      verifyDb.close();
    }

    const plan = buildMysqlBackupRestorePlan('u123_cmp_prod', '127.0.0.1', 'u123_cmp');
    assert.match(plan.backupCommand, /mysqldump.*--single-transaction/);
    assert.match(plan.restoreCommand, /mysql /);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});


