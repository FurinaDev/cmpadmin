import { resolveDatabaseConfig } from '../database/config.ts';

export type EnvCategory = 'required_prod' | 'recommended' | 'optional_integration';
export type EnvCheckStatus = 'ok' | 'missing' | 'warning';

export interface EnvAuditItem {
  key: string;
  label: string;
  category: EnvCategory;
  defined: boolean;
  status: EnvCheckStatus;
  detail: string;
}

export interface ProductionEnvAuditReport {
  nodeEnv: string;
  isProduction: boolean;
  readyForProduction: boolean;
  databaseConfigValid: boolean;
  databaseDialect: 'mysql' | 'sqlite' | 'invalid';
  databaseError: string | null;
  requiredMissingCount: number;
  optionalConfiguredCount: number;
  optionalTotalCount: number;
  items: EnvAuditItem[];
  googleRedirectUris: {
    productionSignIn: string;
    productionWorkspace: string;
    activeSignIn: string;
    activeWorkspace: string;
  };
}

function isDefinedNonPlaceholder(val: string | undefined, placeholders: string[] = []): boolean {
  const clean = (val || '').trim();
  if (!clean) return false;
  if (placeholders.includes(clean)) return false;
  if (clean.startsWith('<') && clean.endsWith('>')) return false;
  return true;
}

/**
 * Audits Hostinger production & integration environment variables safely.
 * SECURITY GUARANTEE: Never returns or logs raw secret values — only boolean defined/status metadata.
 */
export function auditProductionEnv(
  env: Record<string, string | undefined> = process.env,
): ProductionEnvAuditReport {
  const nodeEnv = (env.NODE_ENV || 'development').trim().toLowerCase();
  const isProduction = nodeEnv === 'production';

  let databaseConfigValid = true;
  let databaseDialect: 'mysql' | 'sqlite' | 'invalid' = 'sqlite';
  let databaseError: string | null = null;
  try {
    const resolved = resolveDatabaseConfig(env);
    databaseDialect = resolved.dialect;
  } catch (err: any) {
    databaseConfigValid = false;
    databaseDialect = 'invalid';
    databaseError = err?.message || 'Veritabanı yapılandırması geçersiz.';
  }

  const hasDbUrl = isDefinedNonPlaceholder(env.DATABASE_URL);
  const hasDiscreteDb =
    isDefinedNonPlaceholder(env.DB_NAME) &&
    isDefinedNonPlaceholder(env.DB_USER) &&
    isDefinedNonPlaceholder(env.DB_PASSWORD);
  const dbDefined = hasDbUrl || hasDiscreteDb;

  const sessionSecretOk = isDefinedNonPlaceholder(env.SESSION_SECRET) && String(env.SESSION_SECRET || '').trim().length >= 32;
  const encryptionKeyOk = isDefinedNonPlaceholder(env.ENCRYPTION_KEY) && String(env.ENCRYPTION_KEY || '').trim().length >= 32;
  const cronSecretOk = isDefinedNonPlaceholder(env.CRON_SECRET) && String(env.CRON_SECRET || '').trim().length >= 16;
  const appUrlRaw = (env.APP_URL || '').trim().replace(/\/+$/, '');
  const appUrlOk = /^https?:\/\/.+/.test(appUrlRaw);

  const mailSmtpOk =
    isDefinedNonPlaceholder(env.MAIL_SMTP_HOST) &&
    isDefinedNonPlaceholder(env.MAIL_USER) &&
    isDefinedNonPlaceholder(env.MAIL_PASS);
  const mailImapOk = isDefinedNonPlaceholder(env.MAIL_IMAP_HOST) && isDefinedNonPlaceholder(env.MAIL_USER);
  const googleClientIdOk = isDefinedNonPlaceholder(env.GOOGLE_CLIENT_ID);
  const googleClientSecretOk = isDefinedNonPlaceholder(env.GOOGLE_CLIENT_SECRET);
  const geminiKeyOk = isDefinedNonPlaceholder(env.GEMINI_API_KEY, ['MY_GEMINI_API_KEY']);

  const items: EnvAuditItem[] = [
    {
      key: 'DB_* / DATABASE_URL',
      label: 'Hostinger MySQL Veritabanı',
      category: 'required_prod',
      defined: dbDefined,
      status: !databaseConfigValid
        ? 'missing'
        : dbDefined
          ? 'ok'
          : isProduction
            ? 'missing'
            : 'warning',
      detail: !databaseConfigValid
        ? databaseError || 'MySQL yapılandırması hatalı.'
        : dbDefined
          ? `Yapılandırıldı (${databaseDialect}).`
          : 'Yerel geliştirme SQLite aktif; üretimde DB_DIALECT=mysql ve DB_* zorunludur.',
    },
    {
      key: 'SESSION_SECRET',
      label: 'Oturum İmza Anahtarı',
      category: 'required_prod',
      defined: isDefinedNonPlaceholder(env.SESSION_SECRET),
      status: sessionSecretOk ? 'ok' : isProduction ? 'missing' : 'warning',
      detail: sessionSecretOk
        ? 'Tanımlı (≥32 karakter).'
        : 'Üretimde en az 64 hex karakterlik SESSION_SECRET zorunludur.',
    },
    {
      key: 'ENCRYPTION_KEY',
      label: 'AES-256-GCM Alan Şifreleme Anahtarı',
      category: 'required_prod',
      defined: isDefinedNonPlaceholder(env.ENCRYPTION_KEY),
      status: encryptionKeyOk ? 'ok' : isProduction ? 'missing' : 'warning',
      detail: encryptionKeyOk
        ? 'Tanımlı (≥32 karakter).'
        : 'Üretimde sabit 64 hex karakterlik ENCRYPTION_KEY zorunludur; yoksa şifreli mesajlar sunucu yeniden başladığında çözülemez.',
    },
    {
      key: 'APP_URL',
      label: 'Uygulama Ana Adresi (APP_URL)',
      category: 'required_prod',
      defined: appUrlOk,
      status: appUrlOk ? 'ok' : isProduction ? 'missing' : 'warning',
      detail: appUrlOk
        ? 'Tanımlı (HTTPS/HTTP geçerli).'
        : 'Üretimde https://app.cagdasmuzik.com olarak tanımlanmalıdır.',
    },
    {
      key: 'CRON_SECRET',
      label: 'Hostinger Cron Güvenlik Anahtarı',
      category: 'recommended',
      defined: isDefinedNonPlaceholder(env.CRON_SECRET),
      status: cronSecretOk ? 'ok' : 'warning',
      detail: cronSecretOk
        ? 'Tanımlı; HTTP cron tetikleyicisi korumalı.'
        : 'Tanımlı değil; HTTP cron ucu (/api/automation/cron/tick) güvenlik gereği kapalı, yalnızca CLI cron-runner kullanılabilir.',
    },
    {
      key: 'MAIL_SMTP_* / MAIL_IMAP_*',
      label: 'Hostinger Kurumsal E-posta (SMTP / IMAP)',
      category: 'optional_integration',
      defined: mailSmtpOk,
      status: mailSmtpOk && mailImapOk ? 'ok' : mailSmtpOk ? 'warning' : 'warning',
      detail:
        mailSmtpOk && mailImapOk
          ? 'SMTP ve IMAP yapılandırıldı (birincil kurumsal posta).'
          : mailSmtpOk
            ? 'SMTP tanımlı, IMAP eksik (gelen kutusu eşitlemesi pasif).'
            : 'Tanımlı değil; e-posta gönderimi devre dışı, sistemin kalanı normal çalışır.',
    },
    {
      key: 'GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET',
      label: 'Google OAuth & Workspace Bağlantısı',
      category: 'optional_integration',
      defined: googleClientIdOk && googleClientSecretOk,
      status: googleClientIdOk && googleClientSecretOk ? 'ok' : 'warning',
      detail:
        googleClientIdOk && googleClientSecretOk
          ? 'Tanımlı; Oturum Açma ve Workspace eşitleme akışları etkin.'
          : 'Tanımlı değil; Google ile giriş ve Takvim eşitleme dürüstçe devre dışı (501), sistemin kalanı etkilenmez.',
    },
    {
      key: 'GEMINI_API_KEY',
      label: 'CMP Intelligence (Gemini API)',
      category: 'optional_integration',
      defined: geminiKeyOk,
      status: geminiKeyOk ? 'ok' : 'warning',
      detail: geminiKeyOk
        ? 'Tanımlı; sunucu taraflı CMP Intelligence etkin.'
        : 'Tanımlı değil; canlı yapay zekâ üretimi devre dışı, deterministik kurumsal özetler çalışmaya devam eder.',
    },
  ];

  const requiredItems = items.filter((i) => i.category === 'required_prod');
  const requiredMissingCount = requiredItems.filter((i) => !i.defined || i.status === 'missing').length;
  const optionalItems = items.filter((i) => i.category === 'optional_integration');
  const optionalConfiguredCount = optionalItems.filter((i) => i.defined).length;

  const activeBase = appUrlOk ? appUrlRaw : 'https://app.cagdasmuzik.com';

  return {
    nodeEnv,
    isProduction,
    readyForProduction: databaseConfigValid && databaseDialect === 'mysql' && requiredMissingCount === 0,
    databaseConfigValid,
    databaseDialect,
    databaseError,
    requiredMissingCount,
    optionalConfiguredCount,
    optionalTotalCount: optionalItems.length,
    items,
    googleRedirectUris: {
      productionSignIn: 'https://app.cagdasmuzik.com/api/auth/google/callback',
      productionWorkspace: 'https://app.cagdasmuzik.com/api/google-workspace/callback',
      activeSignIn: `${activeBase}/api/auth/google/callback`,
      activeWorkspace: `${activeBase}/api/google-workspace/callback`,
    },
  };
}
