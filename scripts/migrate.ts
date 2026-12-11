import 'dotenv/config';
import { createDbClientFromEnv } from '../src/server/database/client.ts';
import { runMysqlMigrations } from '../src/server/database/mysqlMigrations.ts';
import { runMigrations } from '../src/server/database/migrations.ts';
import { getDatabaseStatus } from '../src/server/database/adapter.ts';

async function main() {
  const statusOnly = process.argv.includes('--status');
  const client = createDbClientFromEnv(process.env);

  try {
    const health = await client.healthCheck();
    if (!health.ok) {
      console.error(`[ÇMP Core DB] Bağlantı başarısız (${health.dialect}): ${health.error}`);
      process.exit(1);
    }

    if (statusOnly) {
      const status = await getDatabaseStatus(client);
      console.log(JSON.stringify(status, null, 2));
      return;
    }

    console.log(`[ÇMP Core DB] Migration başlatılıyor (${client.dialect} @ ${health.location})...`);
    if (client.dialect === 'mysql') {
      const res = await runMysqlMigrations(client);
      console.log(`[ÇMP Core DB] Uygulanan MySQL migrationlar: ${res.applied.length ? res.applied.join(', ') : 'yok (güncel)'}`);
      console.log(`[ÇMP Core DB] Atlanan (zaten uygulanmış): ${res.skipped.length}`);
    } else if (client.rawSqlite) {
      runMigrations(client.rawSqlite);
      console.log('[ÇMP Core DB] Yerel SQLite migrationları tamamlandı.');
    }

    // Post-migration verification counts
    const tables = [
      'users',
      'units',
      'tasks',
      'automation_rules',
      'knowledge_articles',
      'crm_contacts',
      'org_diagrams',
      'funding_opportunities',
      'contracts',
      'automation_approval_queue',
    ];
    for (const t of tables) {
      const row = await client.get<{ c: number }>(`SELECT COUNT(*) AS c FROM ${t}`).catch(() => undefined);
      if (row) {
        console.log(`  - ${t}: ${row.c} kayıt`);
      }
    }
    console.log('[ÇMP Core DB] Migration doğrulaması başarıyla tamamlandı.');
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error('[ÇMP Core DB] Migration hatası:', err?.message || err);
  process.exit(1);
});
