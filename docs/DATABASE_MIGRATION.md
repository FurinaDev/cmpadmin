# Veritabanı Mimarisi & MySQL Geçiş Rehberi (`v2.5.0`)

ÇMP Core `v2.5.0`, tüm üretim rotaları, kimlik doğrulama katmanı, yapay zekâ orkestratörü ve otomasyon motoru dahil olmak üzere **%100 asenkron merkezi `dbClient`** (`src/server/database/client.ts`) üzerinden çalışır.

## 1. Tek ve Merkezi Veritabanı Mimarisi
- **Üretim (`NODE_ENV=production`):** Yalnızca `DB_DIALECT=mysql` (`mysql2/promise` connection pool, `InnoDB`, `utf8mb4_unicode_ci`, `timezone: 'Z'`, `dateStrings: true`, `decimalNumbers: true`, `multipleStatements: false`, isteğe bağlı `DB_SSL=true`). Üretim modunda `better-sqlite3` yerel modülü kesinlikle yüklenmez ve sessiz SQLite geri dönüşü yasaktır (`src/server/database/config.ts`).
- **Yerel Geliştirme / Test:** `DB_DIALECT=sqlite` seçildiğinde `better-sqlite3` tembel (`lazy`) olarak yüklenir ve aynı asenkron `DbClient` arayüzü ile çalışır.
- **Taşınabilir SQL & MySQL 8 / MariaDB Strict-Mode Uyumu:**
  - Tüm üretim rotaları (`13/13`), `auth.ts`, `ai/orchestrator.ts` ve `automation/engine.ts` senkron SQLite çağrılarından (`db.prepare`, `db.transaction`, `db.exec`) ve SQLite-özel sözdiziminden (`ON CONFLICT`, `INSERT OR REPLACE`, `datetime('now', ...)`, `sqlite_master`) tamamen arındırılmıştır.
  - Tüm `TEXT`, `LONGTEXT` ve `JSON` sütunları MySQL 8.0 / MariaDB strict-mode (`STRICT_TRANS_TABLES`) `ER_NO_DEFAULT_FOR_FIELD (1364)` hatasını önlemek için `NULL` destekli tanımlanmıştır; `safeJsonParse` hem JSON dizgelerini hem MySQL 8 native JSON nesnelerini/dizilerini hem MariaDB `Buffer` değerlerini güvenli şekilde işler.
  - Tüm Express 4 asenkron rota hataları `createAsyncRouter()` (`src/server/middleware/asyncRouter.ts`) ve merkezi JSON hata yakalayıcı ile güvenli şekilde yönetilir.

## 2. Sürümlü Migrasyon Zinciri (`001`–`004`, 97 Uygulama Tablosu + `schema_migrations`)
| Sürüm | Kapsam |
|---|---|
| `001_cmp_core_base` | Yönetişim, kullanıcılar, oturumlar, davetler, birimler, görevler, toplantılar, kararlar, onaylar, duyurular, takvim, Ensemble Consensus, belgeler, bildirimler, rozetler, denetim günlüğü |
| `002_cmp_core_evolution_tables` | ÇMP Connect kanalları/DM/mesaj/tepkiler/dosyalar, projeler, etkinlikler, erişilebilirlik kontrol listeleri, anketler, birim modülleri (İletişim/İK/Sanat), E-posta Merkezi |
| `003_institutional_systems_automation_integrations` | Üye profilleri, Bilgi Bankası, İlişkiler CRM, Medya Varlıkları, Kaynak Rezervasyonu, Otomasyon Kuralları/Çalışmaları/Kilitleri, API Anahtarları, Webhook'lar, Dış Eşitleme Günlükleri |
| `004_unified_enterprise_platform` | İdempotent (`INFORMATION_SCHEMA.COLUMNS` kontrollü) `ALTER TABLE` genişletmeleri (`calendar_events`, `user_profiles`, `tasks.sort_order`, `documents.sort_order`), Organizasyon/Teşkilat Şemaları Whiteboard, Fon Takibi, Sanatçı Portalı, Erişilebilirlik Merkezi, Kurumsal Bilgi Grafiği, 10 Kurumsal Modül ve Otomasyon İnsan Onay Kuyruğu |

## 3. Komutlar & Kontrollü SQLite → MySQL Aktarımı
```bash
# Aktif veritabanına 001..004 migrasyonlarını uygula
npm run db:migrate

# Veritabanı sağlık ve migrasyon durumunu görüntüle
npm run db:status

# Canlı MySQL üzerinde 97+1 tablo, InnoDB/utf8mb4, idempotency ve Türkçe karakter rollback doğrulaması
npm run db:verify-mysql

# Yerel SQLite veritabanındaki tüm (001..004) kayıtları boş hedef MySQL'e transaction içinde aktar
npx tsx scripts/sqlite-to-mysql.ts --source=./data/cmp_core.sqlite --confirm-transfer
```

> **Dürüst Doğrulama Notu:** Bu geliştirme konteynerinde yerel bir MySQL sunucusu (`mysqld`) kurulu değildir. Tüm kod tabanı statik denetimi, 97+1 tablo SQLite↔MySQL sütun eşitliği, MySQL strict-mode DDL doğrulaması ve `safeJsonParse`/SQL adaptör testleri `src/server/database/mysql-compat.test.ts` içinde otomatik olarak doğrulanır; canlı MySQL sunucusu testi `TEST_MYSQL_URL` tanımlandığında (Hostinger veya MySQL kurulu ortamda) otomatik çalışır.
