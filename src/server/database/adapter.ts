import type { DbClient } from './client.ts';

export type DatabaseDialect = 'sqlite' | 'mysql';

export interface DatabaseStatus {
  dialect: DatabaseDialect;
  ready: boolean;
  targetProductionDialect: 'mysql';
  location: string;
  migrationVersion: string;
  serverVersion: string;
  latencyMs: number;
  connectionLimit?: number;
  notes: string;
}

export async function getDatabaseStatus(client: DbClient): Promise<DatabaseStatus> {
  const health = await client.healthCheck();
  const latest = await client
    .get<{ version: string }>('SELECT version FROM schema_migrations ORDER BY id DESC LIMIT 1')
    .catch(() => undefined);

  return {
    dialect: client.dialect,
    ready: health.ok,
    targetProductionDialect: 'mysql',
    location: health.location,
    migrationVersion: latest?.version || '000_base',
    serverVersion: health.serverVersion,
    latencyMs: health.latencyMs,
    connectionLimit: health.connectionLimit,
    notes:
      client.dialect === 'mysql'
        ? 'Hostinger MySQL (mysql2/promise connection pool, InnoDB, utf8mb4) aktif.'
        : 'Yerel geliştirme SQLite (WAL) aktif; production ortamında DB_DIALECT=mysql zorunludur ve SQLite’a otomatik geçiş engellenmiştir.',
  };
}
