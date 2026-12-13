/**
 * CMP OS Database Backup & Restore Utility (SQLite local dev + MySQL safe command plan)
 *
 * Usage:
 *   npx tsx scripts/db-backup.ts --out=./backups/cmp_backup.sqlite
 *   npx tsx scripts/db-backup.ts --print-mysql-plan
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { resolveDatabaseConfig } from '../src/server/database/config.ts';

export interface SqliteBackupResult {
  sourcePath: string;
  backupPath: string;
  bytes: number;
  sha256: string;
}

export async function backupSqliteFile(sourcePath: string, targetPath: string): Promise<SqliteBackupResult> {
  const absSource = path.resolve(sourcePath);
  const absTarget = path.resolve(targetPath);
  if (!fs.existsSync(absSource)) {
    throw new Error(`Kaynak SQLite dosyası bulunamadı: ${absSource}`);
  }
  fs.mkdirSync(path.dirname(absTarget), { recursive: true });
  const { default: Database } = await import('better-sqlite3');
  const db = new Database(absSource, { readonly: true });
  try {
    await db.backup(absTarget);
  } finally {
    db.close();
  }
  const buf = fs.readFileSync(absTarget);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return {
    sourcePath: absSource,
    backupPath: absTarget,
    bytes: buf.length,
    sha256,
  };
}

export function restoreSqliteFile(backupPath: string, targetPath: string): { restoredBytes: number; sha256: string } {
  const absBackup = path.resolve(backupPath);
  const absTarget = path.resolve(targetPath);
  if (!fs.existsSync(absBackup)) {
    throw new Error(`Yedek dosyası bulunamadı: ${absBackup}`);
  }
  fs.mkdirSync(path.dirname(absTarget), { recursive: true });
  // Remove stale WAL/SHM sidecars if present before restoring clean snapshot
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${absTarget}${suffix}`;
    if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
  }
  fs.copyFileSync(absBackup, absTarget);
  const buf = fs.readFileSync(absTarget);
  return {
    restoredBytes: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
  };
}

export function buildMysqlBackupRestorePlan(databaseName = '$DB_NAME', host = '$DB_HOST', port = '${DB_PORT:-3306}', user = '$DB_USER'): {
  backupCommand: string;
  verifyChecksumCommand: string;
  restoreCommand: string;
} {
  return {
    backupCommand: `mysqldump --single-transaction --routines --triggers --default-character-set=utf8mb4 -h "${host}" -P "${port}" -u "${user}" -p "${databaseName}" | gzip > backup_cmp_$(date +%Y%m%d_%H%M%S).sql.gz`,
    verifyChecksumCommand: 'sha256sum backup_cmp_*.sql.gz && gzip -t backup_cmp_*.sql.gz',
    restoreCommand: `gunzip -c backup_cmp_<TARIH>.sql.gz | mysql --default-character-set=utf8mb4 -h "${host}" -P "${port}" -u "${user}" -p "${databaseName}"`,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const printMysql = args.includes('--print-mysql-plan');
  const outArg = args.find((a) => a.startsWith('--out='))?.slice('--out='.length);

  const cfg = resolveDatabaseConfig(process.env);
  if (printMysql || cfg.dialect === 'mysql') {
    const plan = buildMysqlBackupRestorePlan(
      cfg.dialect === 'mysql' ? cfg.database : '$DB_NAME',
      cfg.dialect === 'mysql' ? cfg.host : '$DB_HOST',
      cfg.dialect === 'mysql' ? String(cfg.port) : '3306',
      cfg.dialect === 'mysql' ? cfg.user : '$DB_USER',
    );
    console.log('=== CMP OS Hostinger MySQL Yedekleme & Geri Yükleme Planı ===');
    console.log('1) Yedek Al (parola etkileşimli istenir, komut satırına yazılmaz):');
    console.log(`   ${plan.backupCommand}`);
    console.log('2) Bütünlük Doğrula:');
    console.log(`   ${plan.verifyChecksumCommand}`);
    console.log('3) Acil Geri Yükleme:');
    console.log(`   ${plan.restoreCommand}`);
    process.exit(0);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const target = outArg || path.join(process.cwd(), 'backups', `cmp_sqlite_${stamp}.sqlite`);
  backupSqliteFile(cfg.filePath, target)
    .then((res) => {
      console.log(`[CMP Backup OK] ${res.backupPath} (${res.bytes} byte, sha256=${res.sha256.slice(0, 16)}...)`);
    })
    .catch((err) => {
      console.error('[CMP Backup HATASI]', err?.message || err);
      process.exit(1);
    });
}
