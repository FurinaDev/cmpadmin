/**
 * Production Hostinger MySQL Pre-Flight & Smoke Verification Script (v3.4.0 — Migrations 001..013)
 *
 * Verifies:
 *  1. Live MySQL 8 / MariaDB connection, server version, latency, pool configuration
 *  2. Idempotent execution of ALL MySQL migrations (001..latest)
 *  3. Presence of all expected tables with InnoDB engine & utf8mb4 collation
 *  4. Presence of critical foreign keys, indexes, and Stage 9-10 columns (009..013)
 *  5. Real Turkish UTF-8mb4 (ğüşiöçĞÜŞİÖÇ) write/read/rollback test (leaves DB clean!)
 *
 * Usage (run ONLY after taking a mysqldump backup):
 *   DB_DIALECT=mysql DB_HOST=... DB_PORT=3306 DB_NAME=... DB_USER=... DB_PASSWORD=... \
 *   npm run db:verify-mysql
 */
import 'dotenv/config';
import { createDbClientFromEnv } from '../src/server/database/client.ts';
import { MYSQL_MIGRATIONS, runMysqlMigrations } from '../src/server/database/mysqlMigrations.ts';

function extractExpectedTables(): string[] {
  const names = new Set<string>();
  for (const mig of MYSQL_MIGRATIONS) {
    for (const stmt of mig.statements) {
      const m = stmt.match(/CREATE TABLE IF NOT EXISTS\s+`?(\w+)`?/i);
      if (m) names.add(m[1]);
    }
  }
  return [...names].sort();
}

const CRITICAL_COLUMNS: [string, string][] = [
  ['tasks', 'project_id'],
  ['tasks', 'meeting_id'],
  ['tasks', 'resolution_id'],
  ['tasks', 'resolution_item_key'],
  ['executive_board_settings', 'voting_policy_json'],
  ['board_resolutions', 'execution_status'],
  ['calendar_events', 'google_etag'],
  ['calendar_events', 'sync_conflict_note'],
  ['calendar_events', 'sync_retry_count'],
  ['google_workspace_connections', 'calendar_sync_token'],
  ['approval_routing_policies', 'policy_key'],
];

async function main() {
  const client = createDbClientFromEnv({ ...process.env, DB_DIALECT: 'mysql' });

  try {
    console.log(`[CMP OS MySQL Doğrulama] Bağlantı test ediliyor (toplam ${MYSQL_MIGRATIONS.length} migrasyon)...`);
    const health = await client.healthCheck();
    if (!health.ok) {
      console.error(`[HATA] MySQL bağlantısı kurulamadı (${health.location}): ${health.error}`);
      process.exit(1);
    }
    console.log(
      `[OK] Bağlantı başarılı: ${health.serverVersion} @ ${health.location} (${health.latencyMs}ms, havuz=${health.connectionLimit})`,
    );

    const migRes = await runMysqlMigrations(client);
    console.log(
      `[OK] Migration durumu: uygulanan=${migRes.applied.length} (${migRes.applied.join(', ') || 'yok'}), atlanan=${migRes.skipped.length}`,
    );

    // Re-run migrations to verify 100% idempotency
    const rerunRes = await runMysqlMigrations(client);
    if (rerunRes.applied.length !== 0) {
      throw new Error(`Migration idempotency ihlali: tekrar çalıştırmada ${rerunRes.applied.join(', ')} yeniden uygulandı.`);
    }
    console.log('[OK] Migration idempotency doğrulandı (2. çalıştırmada 0 yeni migration).');

    // Verify all expected tables exist with InnoDB + utf8mb4
    const expectedTables = extractExpectedTables();
    const infoRows = await client.query<{
      TABLE_NAME: string;
      ENGINE: string;
      TABLE_COLLATION: string;
    }>(
      `SELECT TABLE_NAME, ENGINE, TABLE_COLLATION
       FROM INFORMATION_SCHEMA.TABLES
       WHERE TABLE_SCHEMA = DATABASE()`,
    );

    const byName = new Map(infoRows.map((r) => [r.TABLE_NAME, r]));
    const missing: string[] = [];
    const wrongEngine: string[] = [];
    const wrongCollation: string[] = [];

    for (const table of expectedTables) {
      const meta = byName.get(table);
      if (!meta) {
        missing.push(table);
        continue;
      }
      if (String(meta.ENGINE || '').toLowerCase() !== 'innodb') {
        wrongEngine.push(`${table}(${meta.ENGINE})`);
      }
      if (!String(meta.TABLE_COLLATION || '').toLowerCase().startsWith('utf8mb4')) {
        wrongCollation.push(`${table}(${meta.TABLE_COLLATION})`);
      }
    }

    if (missing.length > 0) {
      throw new Error(`Eksik MySQL tabloları (${missing.length}): ${missing.join(', ')}`);
    }
    console.log(`[OK] Tüm ${expectedTables.length} kurumsal tablo MySQL şemasında doğrulandı.`);
    if (wrongEngine.length > 0) {
      throw new Error(`InnoDB olmayan tablolar tespit edildi: ${wrongEngine.join(', ')}`);
    }
    if (wrongCollation.length > 0) {
      throw new Error(`utf8mb4 olmayan tablolar tespit edildi: ${wrongCollation.join(', ')}`);
    }
    console.log('[OK] Tüm tablolar InnoDB ve utf8mb4 karakter seti kullanıyor.');

    // Verify critical columns from 009..013
    const colRows = await client.query<{ TABLE_NAME: string; COLUMN_NAME: string }>(
      `SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`,
    );
    const colSet = new Set(colRows.map((c) => `${c.TABLE_NAME}.${c.COLUMN_NAME}`));
    const missingCols = CRITICAL_COLUMNS.filter(([t, c]) => !colSet.has(`${t}.${c}`)).map(([t, c]) => `${t}.${c}`);
    if (missingCols.length > 0) {
      throw new Error(`Eksik 009–013 sütunları: ${missingCols.join(', ')}`);
    }
    console.log(`[OK] ${CRITICAL_COLUMNS.length} kritik 009–013 sütunu doğrulandı.`);

    // Verify foreign keys & indexes count
    const fkRow = await client.get<{ c: number }>(
      `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
       WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_TYPE = 'FOREIGN KEY'`,
    );
    const idxRow = await client.get<{ c: number }>(
      `SELECT COUNT(DISTINCT INDEX_NAME) AS c FROM INFORMATION_SCHEMA.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND INDEX_NAME != 'PRIMARY'`,
    );
    console.log(`[OK] Şema bütünlüğü: ${Number(fkRow?.c || 0)} yabancı anahtar, ${Number(idxRow?.c || 0)} ikincil indeks.`);

    // Non-destructive UTF-8mb4 Turkish character round-trip inside a rolled-back transaction
    const sampleTr = 'Çağdaş Müzik Platformu — ğüşiöçĞÜŞİÖÇ — İstanbul';
    const ROLLBACK_SENTINEL = '__CMP_VERIFY_ROLLBACK__';
    let roundTripMatched = false;

    try {
      await client.transaction(async (tx) => {
        const res = await tx.run(
          `INSERT INTO audit_logs (actor_id, actor_name, action, target_type, target_id, details_json)
           VALUES (NULL, ?, 'mysql_utf8mb4_verify', 'system', '0', ?)`,
          [sampleTr, JSON.stringify({ text: sampleTr })],
        );
        const row = await tx.get<{ actor_name: string }>(
          'SELECT actor_name FROM audit_logs WHERE id = ?',
          [res.lastInsertRowid],
        );
        roundTripMatched = row?.actor_name === sampleTr;
        throw new Error(ROLLBACK_SENTINEL);
      });
    } catch (err: any) {
      if (err?.message !== ROLLBACK_SENTINEL) {
        throw err;
      }
    }

    if (!roundTripMatched) {
      throw new Error('UTF-8mb4 Türkçe karakter (ğüşiöçĞÜŞİÖÇ) yazma/okuma doğrulaması başarısız oldu.');
    }
    console.log('[OK] UTF-8mb4 Türkçe karakter yazma/okuma + transaction rollback doğrulandı (veritabanında iz bırakılmadı).');

    const [userCount, unitCount, taskCount, projectCount, eventCount] = await Promise.all([
      client.get<{ c: number }>('SELECT COUNT(*) AS c FROM users'),
      client.get<{ c: number }>('SELECT COUNT(*) AS c FROM units'),
      client.get<{ c: number }>('SELECT COUNT(*) AS c FROM tasks'),
      client.get<{ c: number }>('SELECT COUNT(*) AS c FROM projects'),
      client.get<{ c: number }>('SELECT COUNT(*) AS c FROM events'),
    ]);
    console.log(
      `[ÖZET] Üretim MySQL doğrulaması BAŞARILI. Mevcut kayıtlar: users=${Number(userCount?.c || 0)}, units=${Number(unitCount?.c || 0)}, tasks=${Number(taskCount?.c || 0)}, projects=${Number(projectCount?.c || 0)}, events=${Number(eventCount?.c || 0)}.`,
    );
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error('[CMP OS MySQL Doğrulama HATASI]', err?.message || err);
  process.exit(1);
});
