import path from 'node:path';

export type ResolvedDialect = 'mysql' | 'sqlite';

export interface MysqlConnectionConfig {
  dialect: 'mysql';
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  connectionLimit: number;
  ssl: boolean;
  source: 'database_url' | 'discrete_env';
}

export interface SqliteConnectionConfig {
  dialect: 'sqlite';
  filePath: string;
  source: 'local_dev_sqlite';
}

export type ResolvedDatabaseConfig = MysqlConnectionConfig | SqliteConnectionConfig;

export class DatabaseConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseConfigurationError';
  }
}

function parseMysqlUrl(rawUrl: string): {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new DatabaseConfigurationError(
      'DATABASE_URL geçerli bir MySQL bağlantı adresi değil. Örnek biçim: mysql://kullanici:parola@127.0.0.1:3306/veritabani',
    );
  }

  if (parsed.protocol !== 'mysql:' && parsed.protocol !== 'mariadb:') {
    throw new DatabaseConfigurationError(
      `DATABASE_URL protokolü desteklenmiyor (${parsed.protocol}). Production için mysql:// veya mariadb:// kullanılmalıdır.`,
    );
  }

  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  const user = decodeURIComponent(parsed.username || '');
  const password = decodeURIComponent(parsed.password || '');
  const host = parsed.hostname || '127.0.0.1';
  const port = parsed.port ? Number(parsed.port) : 3306;

  if (!database || !user) {
    throw new DatabaseConfigurationError(
      'DATABASE_URL içinde veritabanı adı ve kullanıcı adı zorunludur.',
    );
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new DatabaseConfigurationError(`Geçersiz MySQL port numarası: ${parsed.port}`);
  }

  return { host, port, database, user, password };
}

/**
 * Resolves database configuration centrally from environment variables.
 *
 * Security & operational guarantees:
 * 1. Never silently falls back to SQLite in production or when DB_DIALECT=mysql/mariadb.
 * 2. Detects and rejects conflicting DATABASE_URL vs discrete DB_* settings.
 * 3. Defaults MySQL host to 127.0.0.1 (Hostinger local socket/TCP loopback) and caps pool size.
 */
export function resolveDatabaseConfig(
  env: Record<string, string | undefined> = process.env,
  cwd: string = process.cwd(),
): ResolvedDatabaseConfig {
  const nodeEnv = (env.NODE_ENV || 'development').toLowerCase();
  const isProduction = nodeEnv === 'production';

  const rawDialect = (env.DB_DIALECT || '').trim().toLowerCase();
  const hasDatabaseUrl = Boolean((env.DATABASE_URL || '').trim());
  const hasDiscreteMysql = Boolean(
    (env.DB_NAME || '').trim() || (env.DB_USER || '').trim() || (env.DB_PASSWORD || '').trim(),
  );

  // Determine target dialect strictly
  let dialect: ResolvedDialect;
  if (rawDialect === 'mysql' || rawDialect === 'mariadb') {
    dialect = 'mysql';
  } else if (rawDialect === 'sqlite') {
    if (isProduction) {
      throw new DatabaseConfigurationError(
        'Production ortamında (NODE_ENV=production) SQLite veritabanı kullanılamaz. Hostinger MySQL için DB_DIALECT=mysql ve bağlantı bilgilerini yapılandırın.',
      );
    }
    dialect = 'sqlite';
  } else if (rawDialect !== '') {
    throw new DatabaseConfigurationError(
      `Desteklenmeyen DB_DIALECT değeri: "${rawDialect}". İzin verilen değerler: mysql, mariadb (veya yalnızca yerel geliştirmede sqlite).`,
    );
  } else if (isProduction || hasDatabaseUrl || hasDiscreteMysql) {
    dialect = 'mysql';
  } else {
    dialect = 'sqlite';
  }

  if (dialect === 'sqlite') {
    const filePath = env.CMP_DB_PATH
      ? path.resolve(env.CMP_DB_PATH)
      : path.join(path.resolve(cwd, 'data'), 'cmp_core.sqlite');
    return {
      dialect: 'sqlite',
      filePath,
      source: 'local_dev_sqlite',
    };
  }

  // MySQL resolution with explicit conflict detection
  const rawLimit = Number(env.DB_CONNECTION_LIMIT || '5');
  const connectionLimit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(20, Math.floor(rawLimit)))
    : 5;

  const ssl = ['1', 'true', 'yes', 'require'].includes((env.DB_SSL || '').trim().toLowerCase());

  if (hasDatabaseUrl) {
    const fromUrl = parseMysqlUrl(env.DATABASE_URL!.trim());
    // Reject silent conflicts if discrete vars are also explicitly populated with different values
    const envHost = (env.DB_HOST || '').trim();
    const envName = (env.DB_NAME || '').trim();
    const envUser = (env.DB_USER || '').trim();
    const envPort = (env.DB_PORT || '').trim();

    if (
      (envHost && envHost !== fromUrl.host) ||
      (envName && envName !== fromUrl.database) ||
      (envUser && envUser !== fromUrl.user) ||
      (envPort && Number(envPort) !== fromUrl.port)
    ) {
      throw new DatabaseConfigurationError(
        'Çakışan MySQL yapılandırması tespit edildi: DATABASE_URL ile DB_HOST/DB_PORT/DB_NAME/DB_USER değerleri uyuşmuyor. Yalnızca bir yapılandırma yöntemini kullanın.',
      );
    }

    return {
      dialect: 'mysql',
      ...fromUrl,
      connectionLimit,
      ssl,
      source: 'database_url',
    };
  }

  // Discrete DB_* resolution
  const host = (env.DB_HOST || '127.0.0.1').trim();
  const port = env.DB_PORT ? Number(env.DB_PORT) : 3306;
  const database = (env.DB_NAME || '').trim();
  const user = (env.DB_USER || '').trim();
  const password = env.DB_PASSWORD ?? '';

  if (!database || !user) {
    throw new DatabaseConfigurationError(
      'MySQL yapılandırması eksik: DB_NAME ve DB_USER (veya DATABASE_URL) ortam değişkenleri tanımlanmalıdır. Uygulama güvenli biçimde durduruldu ve SQLite’a geçiş engellendi.',
    );
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new DatabaseConfigurationError(`Geçersiz DB_PORT değeri: ${env.DB_PORT}`);
  }

  return {
    dialect: 'mysql',
    host,
    port,
    database,
    user,
    password,
    connectionLimit,
    ssl,
    source: 'discrete_env',
  };
}
