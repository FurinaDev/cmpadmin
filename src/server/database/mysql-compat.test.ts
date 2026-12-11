import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { resolveDatabaseConfig } from './config.ts';
import { adaptSqlForDialect, createDbClientFromEnv, utcNowSql, utcOffsetSql } from './client.ts';
import { MYSQL_MIGRATIONS, runMysqlMigrations } from './mysqlMigrations.ts';
import { runMigrations } from './migrations.ts';
import { safeJsonParse } from '../security.ts';

function listTsFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listTsFiles(full));
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      results.push(full);
    }
  }
  return results;
}

test('ÇMP Core Production MySQL Compatibility & SQLite Decoupling Audit', async (t) => {
  await t.test('all production routes, middleware, AI orchestrator, and automation engine are 100% free of sync SQLite & SQLite-only SQL', () => {
    const prodDirs = [
      path.resolve('src/server/routes'),
      path.resolve('src/server/middleware'),
      path.resolve('src/server/ai'),
      path.resolve('src/server/automation'),
    ];
    const prodFiles = prodDirs.flatMap((d) => listTsFiles(d));
    assert.ok(prodFiles.length >= 15, `Expected >=15 production server files, found ${prodFiles.length}`);

    const forbiddenPatterns: { label: string; regex: RegExp }[] = [
      { label: 'better-sqlite3 import', regex: /from\s+['"]better-sqlite3['"]/ },
      { label: 'sync db.prepare()', regex: /\bdb\.prepare\s*\(/ },
      { label: 'sync db.transaction()', regex: /\bdb\.transaction\s*\(/ },
      { label: 'sync db.exec()', regex: /\bdb\.exec\s*\(/ },
      { label: 'deprecated sync writeAuditLog()', regex: /\bwriteAuditLog\s*\(/ },
      { label: 'deprecated sync getGovernanceSnapshot()', regex: /\bgetGovernanceSnapshot\s*\(/ },
      { label: 'SQLite ON CONFLICT syntax', regex: /\bON\s+CONFLICT\b/i },
      { label: 'SQLite INSERT OR REPLACE syntax', regex: /\bINSERT\s+OR\s+REPLACE\b/i },
      { label: "SQLite datetime('now', ...) offset syntax", regex: /datetime\s*\(\s*'now'\s*,/i },
      { label: 'SQLite sqlite_master introspection', regex: /\bsqlite_master\b/i },
    ];

    const violations: string[] = [];
    for (const file of prodFiles) {
      const src = fs.readFileSync(file, 'utf8');
      const rel = path.relative(process.cwd(), file);
      for (const { label, regex } of forbiddenPatterns) {
        if (regex.test(src)) {
          violations.push(`${rel}: ${label}`);
        }
      }
    }

    assert.deepEqual(violations, [], `Production MySQL incompatibilities detected:\n${violations.join('\n')}`);
  });

  await t.test('MySQL migrations 001..005 have 100% table & column parity with SQLite and zero strict-mode TEXT/JSON NOT NULL traps', () => {
    const dbSrc = fs.readFileSync(path.resolve('src/server/db.ts'), 'utf8');
    const baseSql = dbSrc.match(/function ensureSqliteBaseTables[\s\S]*?sqlite\.exec\(`([\s\S]*?)`\);/)?.[1] || '';
    assert.ok(baseSql.length > 500, 'Could not extract SQLite base schema from src/server/db.ts');

    const sq = new Database(':memory:');
    try {
      sq.exec(baseSql);
      runMigrations(sq);

      const sqTables = sq
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
        .all() as { name: string }[];

      const myCols = new Map<string, Set<string>>();
      const strictTraps: string[] = [];

      for (const mig of MYSQL_MIGRATIONS) {
        for (const stmt of mig.statements) {
          if (/\b(LONGTEXT|TEXT|JSON)\s+NOT\s+NULL\b/i.test(stmt)) {
            strictTraps.push(`${mig.version}: ${stmt.slice(0, 80)}`);
          }
          const ct = stmt.match(/CREATE TABLE IF NOT EXISTS\s+`?(\w+)`?\s*\(([\s\S]*?)\)\s*ENGINE=InnoDB/i);
          if (ct) {
            const cols = new Set<string>();
            for (const line of ct[2].split('\n')) {
              const trimmed = line.trim();
              if (!trimmed || /^(PRIMARY|UNIQUE|KEY|CONSTRAINT|INDEX|FOREIGN)\b/i.test(trimmed)) continue;
              const cm = trimmed.match(/^`?(\w+)`?\s+/);
              if (cm) cols.add(cm[1]);
            }
            myCols.set(ct[1], cols);
          }
          const alt = stmt.match(/ALTER TABLE\s+`?(\w+)`?\s+ADD COLUMN\s+`?(\w+)`?/i);
          if (alt) {
            const set = myCols.get(alt[1]) || new Set<string>();
            set.add(alt[2]);
            myCols.set(alt[1], set);
          }
        }
      }

      assert.deepEqual(strictTraps, [], `Strict-mode TEXT/JSON NOT NULL traps found:\n${strictTraps.join('\n')}`);
      assert.ok(myCols.size >= 97, `Expected >=97 MySQL application tables (+ schema_migrations = 98), found ${myCols.size}`);

      const diffs: string[] = [];
      for (const { name } of sqTables) {
        if (name === 'schema_migrations') continue;
        const cols = (sq.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]).map((c) => c.name);
        const mSet = myCols.get(name);
        if (!mSet) {
          diffs.push(`Missing table in MySQL: ${name}`);
          continue;
        }
        const missingInMy = cols.filter((c) => !mSet.has(c));
        const extraInMy = [...mSet].filter((c) => !cols.includes(c));
        if (missingInMy.length || extraInMy.length) {
          diffs.push(`${name}: missingInMy=${JSON.stringify(missingInMy)} extraInMy=${JSON.stringify(extraInMy)}`);
        }
      }
      assert.deepEqual(diffs, [], `SQLite vs MySQL schema drift detected:\n${diffs.join('\n')}`);
    } finally {
      sq.close();
    }
  });

  await t.test('safeJsonParse handles SQLite strings, MySQL 8 native JSON objects/arrays, MariaDB Buffers, and null', () => {
    assert.deepEqual(safeJsonParse<string[]>('["a","b"]', []), ['a', 'b']);
    assert.deepEqual(safeJsonParse<string[]>(['a', 'b'], []), ['a', 'b']);
    assert.deepEqual(safeJsonParse<{ ok: boolean }>({ ok: true }, { ok: false }), { ok: true });
    assert.deepEqual(safeJsonParse<string[]>(Buffer.from('["tr","ğüşiöç"]', 'utf8'), []), ['tr', 'ğüşiöç']);
    assert.deepEqual(safeJsonParse<string[]>(null, ['fallback']), ['fallback']);
    assert.deepEqual(safeJsonParse<string[]>('', ['fallback']), ['fallback']);
  });

  await t.test('UTC SQL timestamp helpers, dialect SQL adapter, and DB_SSL resolution work cleanly', () => {
    const now = utcNowSql();
    const future = utcOffsetSql(3600_000);
    assert.match(now, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    assert.match(future, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    assert.ok(future > now);

    const adapted = adaptSqlForDialect(
      "INSERT OR IGNORE INTO tasks (title, due_date, created_at) VALUES (? COLLATE NOCASE, date('now'), datetime('now'))",
      'mysql',
    );
    assert.match(adapted, /INSERT IGNORE INTO/i);
    assert.match(adapted, /UTC_DATE\(\)/i);
    assert.match(adapted, /UTC_TIMESTAMP\(\)/i);
    assert.doesNotMatch(adapted, /COLLATE NOCASE/i);

    const sslCfg = resolveDatabaseConfig({
      NODE_ENV: 'production',
      DB_DIALECT: 'mysql',
      DB_HOST: 'srv.example.internal',
      DB_PORT: '3306',
      DB_NAME: 'cmp_prod',
      DB_USER: 'cmp_user',
      DB_PASSWORD: 'placeholder-password',
      DB_SSL: 'true',
    });
    assert.equal(sslCfg.dialect, 'mysql');
    if (sslCfg.dialect === 'mysql') {
      assert.equal(sslCfg.ssl, true);
    }
  });

  await t.test('live MySQL connection, idempotent migrations 001..004, and Turkish UTF-8mb4 transaction rollback', async (liveT) => {
    const mysqlUrl = (process.env.TEST_MYSQL_URL || '').trim();
    if (!mysqlUrl) {
      liveT.skip('Canlı MySQL sunucusu tanımlı değil (TEST_MYSQL_URL boş); Hostinger veya MySQL ortamında TEST_MYSQL_URL ile çalıştırın.');
      return;
    }

    const client = createDbClientFromEnv({ DB_DIALECT: 'mysql', DATABASE_URL: mysqlUrl });
    try {
      const health = await client.healthCheck();
      assert.equal(health.ok, true, health.error || 'MySQL healthCheck failed');

      await runMysqlMigrations(client);
      const secondRun = await runMysqlMigrations(client);
      assert.equal(secondRun.applied.length, 0);

      const sampleTr = 'Çağdaş Müzik Platformu — ğüşiöçĞÜŞİÖÇ';
      const SENTINEL = '__TEST_ROLLBACK__';
      let matched = false;
      try {
        await client.transaction(async (tx) => {
          const ins = await tx.run(
            `INSERT INTO audit_logs (actor_id, actor_name, action, target_type, target_id, details_json)
             VALUES (NULL, ?, 'test_utf8mb4', 'system', '0', ?)`,
            [sampleTr, JSON.stringify({ sampleTr })],
          );
          const row = await tx.get<{ actor_name: string }>('SELECT actor_name FROM audit_logs WHERE id = ?', [
            ins.lastInsertRowid,
          ]);
          matched = row?.actor_name === sampleTr;
          throw new Error(SENTINEL);
        });
      } catch (err: any) {
        if (err?.message !== SENTINEL) throw err;
      }
      assert.equal(matched, true);
    } finally {
      await client.close();
    }
  });
});
