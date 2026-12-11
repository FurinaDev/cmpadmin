import mysql from 'mysql2/promise';
import type Database from 'better-sqlite3';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveDatabaseConfig,
  type MysqlConnectionConfig,
  type ResolvedDatabaseConfig,
  type ResolvedDialect,
} from './config.ts';

const require = createRequire(import.meta.url);

export interface RunResult {
  lastInsertRowid: number;
  changes: number;
}

export interface DbExecutor {
  readonly dialect: ResolvedDialect;
  query<T = Record<string, any>>(sql: string, params?: any[]): Promise<T[]>;
  get<T = Record<string, any>>(sql: string, params?: any[]): Promise<T | undefined>;
  run(sql: string, params?: any[]): Promise<RunResult>;
  exec(sql: string): Promise<void>;
}

export interface DbHealthResult {
  ok: boolean;
  dialect: ResolvedDialect;
  latencyMs: number;
  serverVersion: string;
  location: string;
  connectionLimit?: number;
  error?: string;
}

export interface DbClient extends DbExecutor {
  readonly config: ResolvedDatabaseConfig;
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  healthCheck(): Promise<DbHealthResult>;
  close(): Promise<void>;
  /** Exposed only when running local SQLite dev/test mode */
  rawSqlite?: Database.Database;
  /** Exposed when running MySQL production/test mode */
  rawMysqlPool?: mysql.Pool;
}

/**
 * Returns current UTC timestamp formatted as YYYY-MM-DD HH:MM:SS (compatible with both MySQL DATETIME and SQLite TEXT comparisons).
 */
export function utcNowSql(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

/**
 * Returns a UTC timestamp offset by `offsetMs` milliseconds formatted as YYYY-MM-DD HH:MM:SS.
 * Replaces SQLite-only datetime('now', '+7 days') idioms with 100% MySQL/MariaDB/SQLite portable timestamps.
 */
export function utcOffsetSql(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString().replace('T', ' ').slice(0, 19);
}

/**
 * Normalizes minor SQLite/MySQL syntax differences for shared parameterized queries.
 * - datetime('now') -> UTC_TIMESTAMP() on MySQL
 * - date('now') -> UTC_DATE() on MySQL
 * - INSERT OR IGNORE -> INSERT IGNORE on MySQL
 * - COLLATE NOCASE -> stripped on MySQL (utf8mb4_unicode_ci is already case-insensitive)
 */
export function adaptSqlForDialect(sql: string, dialect: ResolvedDialect): string {
  if (dialect === 'sqlite') {
    return sql;
  }
  return sql
    .replace(/datetime\s*\(\s*'now'\s*\)/gi, 'UTC_TIMESTAMP()')
    .replace(/date\s*\(\s*'now'\s*\)/gi, 'UTC_DATE()')
    .replace(/INSERT\s+OR\s+IGNORE\s+INTO/gi, 'INSERT IGNORE INTO')
    .replace(/COLLATE\s+NOCASE/gi, '');
}

function normalizeParam(p: any): any {
  if (p === undefined) return null;
  if (typeof p === 'boolean') return p ? 1 : 0;
  return p;
}

export function createMysqlDbClient(config: MysqlConnectionConfig): DbClient {
  const pool = mysql.createPool({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.database,
    connectionLimit: config.connectionLimit,
    waitForConnections: true,
    queueLimit: 50,
    charset: 'utf8mb4',
    timezone: 'Z',
    dateStrings: true,
    decimalNumbers: true,
    multipleStatements: false,
    ...(config.ssl ? { ssl: { rejectUnauthorized: false } } : {}),
  });

  const makeExecutor = (conn: mysql.Pool | mysql.PoolConnection): DbExecutor => ({
    dialect: 'mysql',
    async query<T = Record<string, any>>(sql: string, params: any[] = []): Promise<T[]> {
      const [rows] = await conn.query(adaptSqlForDialect(sql, 'mysql'), params.map(normalizeParam));
      return rows as T[];
    },
    async get<T = Record<string, any>>(sql: string, params: any[] = []): Promise<T | undefined> {
      const [rows] = await conn.query(adaptSqlForDialect(sql, 'mysql'), params.map(normalizeParam));
      const arr = rows as T[];
      return arr[0];
    },
    async run(sql: string, params: any[] = []): Promise<RunResult> {
      const [result] = await conn.execute(adaptSqlForDialect(sql, 'mysql'), params.map(normalizeParam));
      const header = result as mysql.ResultSetHeader;
      return {
        lastInsertRowid: Number(header.insertId || 0),
        changes: Number(header.affectedRows || 0),
      };
    },
    async exec(sql: string): Promise<void> {
      const statements = sql
        .split(/;\s*(?:\r?\n|$)/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && !s.startsWith('--'));
      for (const stmt of statements) {
        await conn.query(stmt);
      }
    },
  });

  const rootExec = makeExecutor(pool);

  return {
    ...rootExec,
    config,
    rawMysqlPool: pool,
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const result = await fn(makeExecutor(conn));
        await conn.commit();
        return result;
      } catch (err) {
        await conn.rollback().catch(() => {});
        throw err;
      } finally {
        conn.release();
      }
    },
    async healthCheck(): Promise<DbHealthResult> {
      const start = Date.now();
      try {
        const row = await rootExec.get<{ version: string }>('SELECT VERSION() AS version');
        return {
          ok: true,
          dialect: 'mysql',
          latencyMs: Date.now() - start,
          serverVersion: row?.version || 'MySQL',
          location: `${config.host}:${config.port}/${config.database}`,
          connectionLimit: config.connectionLimit,
        };
      } catch (err: any) {
        return {
          ok: false,
          dialect: 'mysql',
          latencyMs: Date.now() - start,
          serverVersion: 'unknown',
          location: `${config.host}:${config.port}/${config.database}`,
          connectionLimit: config.connectionLimit,
          error: err?.message || 'MySQL bağlantısı başarısız.',
        };
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

export function createSqliteDbClient(filePath: string): DbClient {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  // Lazy-load better-sqlite3 ONLY when running local SQLite dev/test mode so MySQL production never touches native SQLite binaries
  const SqliteDatabase = require('better-sqlite3') as typeof Database;
  const sqlite = new SqliteDatabase(filePath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');

  const executor: DbExecutor = {
    dialect: 'sqlite',
    async query<T = Record<string, any>>(sql: string, params: any[] = []): Promise<T[]> {
      return sqlite.prepare(sql).all(...params.map(normalizeParam)) as T[];
    },
    async get<T = Record<string, any>>(sql: string, params: any[] = []): Promise<T | undefined> {
      return sqlite.prepare(sql).get(...params.map(normalizeParam)) as T | undefined;
    },
    async run(sql: string, params: any[] = []): Promise<RunResult> {
      const res = sqlite.prepare(sql).run(...params.map(normalizeParam));
      return {
        lastInsertRowid: Number(res.lastInsertRowid || 0),
        changes: Number(res.changes || 0),
      };
    },
    async exec(sql: string): Promise<void> {
      sqlite.exec(sql);
    },
  };

  return {
    ...executor,
    config: { dialect: 'sqlite', filePath, source: 'local_dev_sqlite' },
    rawSqlite: sqlite,
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(executor);
        sqlite.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          sqlite.exec('ROLLBACK');
        } catch {
          // Ignore rollback error if transaction wasn't open
        }
        throw err;
      }
    },
    async healthCheck(): Promise<DbHealthResult> {
      const start = Date.now();
      try {
        const row = sqlite.prepare('SELECT sqlite_version() AS version').get() as { version: string };
        return {
          ok: true,
          dialect: 'sqlite',
          latencyMs: Date.now() - start,
          serverVersion: `SQLite ${row.version}`,
          location: filePath,
        };
      } catch (err: any) {
        return {
          ok: false,
          dialect: 'sqlite',
          latencyMs: Date.now() - start,
          serverVersion: 'unknown',
          location: filePath,
          error: err?.message || 'SQLite sağlık kontrolü başarısız.',
        };
      }
    },
    async close(): Promise<void> {
      sqlite.close();
    },
  };
}

export function createDbClientFromEnv(
  env: Record<string, string | undefined> = process.env,
): DbClient {
  const cfg = resolveDatabaseConfig(env);
  if (cfg.dialect === 'mysql') {
    return createMysqlDbClient(cfg);
  }
  return createSqliteDbClient(cfg.filePath);
}
