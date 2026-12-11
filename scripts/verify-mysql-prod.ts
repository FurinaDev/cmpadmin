/**
 * Production Hostinger MySQL Pre-Flight & Smoke Verification Script
 *
 * Verifies:
 *  1. Live MySQL connection, server version, latency, pool configuration
 *  2. Idempotent execution of MySQL migrations 001..004
 *  3. Presence of all expected tables with InnoDB engine & utf8mb4 collation
 *  4. Real Turkish UTF-8mb4 (ğüşiöçĞÜŞİÖÇ) write/read/rollback test (leaves DB clean!)
 *
 * Usage:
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

async function main() {
  const client = createDbClientFromEnv({ ...process.env, DB_DIALECT: 'mysql' });

  try {
    console.log('[ÇMP Core MySQL Doğrulama] Bağlantı test ediliyor...');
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
      console.warn(`[UYARI] InnoDB olmayan tablolar: ${wrongEngine.join(', ')}`);
    }
    if (wrongCollation.length > 0) {
      console.warn(`[UYARI] utf8mb4 olmayan tablolar: ${wrongCollation.join(', ')}`);
    }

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

    const userCount = await client.get<{ c: number }>('SELECT COUNT(*) AS c FROM users');
    const unitCount = await client.get<{ c: number }>('SELECT COUNT(*) AS c FROM units');
    console.log(
      `[ÖZET] Üretim MySQL doğrulaması BAŞARILI. Mevcut kayıtlar: users=${Number(userCount?.c || 0)}, units=${Number(unitCount?.c || 0)}.`,
    );
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error('[ÇMP Core MySQL Doğrulama HATASI]', err?.message || err);
  process.exit(1);
});
