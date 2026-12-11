/**
 * Hostinger Web Business Cron Runner for ÇMP Core Automation Center.
 *
 * Hostinger Cron does NOT inherit web app environment variables automatically.
 * This script loads `.env` from the application root, acquires a MySQL/DB lock,
 * executes due automation rules in a bounded batch with retry support, logs results,
 * closes the connection pool cleanly, and exits.
 *
 * Example Hostinger hPanel Cron command (runs every 15 minutes in UTC; schedule calculations use Europe/Istanbul):
 *   /usr/bin/node --import tsx /home/<HOSTINGER_USER>/domains/app.cagdasmuzik.com/nodejs/scripts/cron-runner.ts
 */
import 'dotenv/config';
import { initDatabase, dbClient } from '../src/server/db.ts';
import { runDueAutomationsBatch } from '../src/server/automation/engine.ts';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  await initDatabase();

  try {
    const res = await runDueAutomationsBatch(dbClient, {
      maxBatch: 10,
      isDryRun: dryRun,
    });

    if (!res.locked) {
      console.log('[ÇMP Cron] Başka bir çalıştırıcı aktif kilit tutuyor; bu tur atlandı.');
      return;
    }

    console.log(`[ÇMP Cron] Çalıştırılan otomasyon sayısı: ${res.executed.length} (dryRun=${dryRun})`);
    for (const item of res.executed) {
      console.log(`  - [${item.status}] ${item.slug}: ${item.summary}`);
    }
  } finally {
    await dbClient.close();
  }
}

main().catch((err) => {
  console.error('[ÇMP Cron] Kritik hata:', err?.message || err);
  process.exit(1);
});
