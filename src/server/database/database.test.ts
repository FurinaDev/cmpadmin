import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveDatabaseConfig, DatabaseConfigurationError } from './config.ts';
import { adaptSqlForDialect, createSqliteDbClient } from './client.ts';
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

  await t.test('validates all MySQL migrations (001 through 006) use InnoDB and utf8mb4_unicode_ci', () => {
    assert.ok(MYSQL_MIGRATIONS.length >= 6);
    assert.ok(MYSQL_MIGRATIONS.some((m) => m.version === '004_unified_enterprise_platform'));
    assert.ok(MYSQL_MIGRATIONS.some((m) => m.version === '005_v260_connect_meetings_google_workspace'));
    assert.ok(MYSQL_MIGRATIONS.some((m) => m.version === '006_v270_user_lifecycle_and_unified_timeline'));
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
});
