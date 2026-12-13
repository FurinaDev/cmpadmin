# Veritabanı Mimarisi, Migrasyonlar (`001`–`013`) & MySQL Geçiş Rehberi (`v3.4.0`)

CMP OS `v3.4.0`, tüm üretim rotaları, kimlik doğrulama katmanı, yapay zekâ orkestratörü ve otomasyon motoru dahil olmak üzere **%100 asenkron merkezi `dbClient`** (`src/server/database/client.ts`) üzerinden çalışır.

## 1. Tek ve Merkezi Veritabanı Mimarisi
- **Üretim (`NODE_ENV=production`):** Yalnızca `DB_DIALECT=mysql` (`mysql2/promise` connection pool, `InnoDB`, `utf8mb4_unicode_ci`, `timezone: 'Z'`, `dateStrings: true`, `decimalNumbers: true`, `multipleStatements: false`, isteğe bağlı `DB_SSL=true`). Üretim modunda `better-sqlite3` yerel modülü kesinlikle yüklenmez ve sessiz SQLite geri dönüşü yasaktır (`src/server/database/config.ts`).
- **Yerel Geliştirme / Test:** `DB_DIALECT=sqlite` seçildiğinde `better-sqlite3` tembel (`lazy`) olarak yüklenir ve aynı asenkron `DbClient` arayüzü ile çalışır.
- **Taşınabilir SQL & MySQL 8 / MariaDB Strict-Mode Uyumu:**
  - Tüm üretim rotaları, `auth.ts`, `ai/orchestrator.ts` ve `automation/engine.ts` senkron SQLite çağrılarından arındırılmıştır.
  - `TEXT`, `LONGTEXT` ve `JSON` sütunları MySQL 8.0 / MariaDB strict-mode (`ER_NO_DEFAULT_FOR_FIELD`) uyumu için `NULL` desteklidir; `safeJsonParse` hem JSON dizgelerini hem MySQL 8 native JSON nesnelerini/dizilerini hem MariaDB `Buffer` değerlerini güvenli işler.

## 2. Sürümlü Migrasyon Zinciri (`001`–`013`, 1:1 SQLite/MySQL Paritesi)
| Sürüm | Kapsam |
|---|---|
| `001`–`004` | Çekirdek yönetişim, birimler, görevler, toplantılar, kararlar, onaylar, ÇMP Connect, projeler, etkinlikler, erişilebilirlik, birim modülleri, Mail, üye profilleri, Bilgi Bankası, CRM, otomasyon, şemalar, fonlar, sanatçı portalı, bilgi grafiği, 10 kurumsal modül |
| `005`–`008` | Connect 2.0, haftalık birim toplantıları, Google Workspace bağlantıları, kullanıcı yaşam döngüsü, birleşik ilerleme çizelgesi, eser birleştirme, Drive bağlantıları, LinkedIn doğrulama, proje kilometre taşları |
| `009` | Yürütme Kurulu dinamik üyelik ve atanabilir başkan (`executive_board_members`, `executive_board_settings`), Bağımsız Danışma Kurulu izolasyonu |
| `010` | Gerçek `tasks.project_id` ve `tasks.meeting_id` ilişkileri, CMP Yolculuğu (`cmp_journey_events`), CMP OS Yol Haritası (`platform_roadmap_items`), ortak & birim takvimleri |
| `011` | Birimler arası süreç entegrasyonu (`cross_unit_requests`, `unit_handoffs`, güvenli etkinlik tarih kaydırma, `notifications.dedupe_key`) |
| `012` | Yapılandırılabilir YK oylama politikası (`voting_policy_json`), `tasks.resolution_id` + `resolution_item_key`, `board_resolutions.execution_status`, çift yönlü Google Takvim eşitleme (`calendar_sync_token`, `google_etag`), `approval_routing_policies` |
| `013_v340_stage10_institutional_expansion` | Kurumsal Bellek bağlantıları (`knowledge_articles`: `project_id`, `event_id`, `resolution_id`, `meeting_id`, `linked_document_id`, `google_drive_url`), Finans/Bütçe & Sponsorluk (`budget_entries` bağlantıları, `sponsorship_records`), Gönüllü Kapasite (`user_profiles`: `weekly_hours_capacity`, `availability_status`, `volunteer_preferences_json`, `training_records_json`), Etki Raporlaması (`impact_reports`) ve Bütünleşik Sanatsal Üretim Zinciri (`production_lifecycle_items`: `open_call_id`, `repertoire_id`, `ensemble_production_id`, `event_id`, `project_id`, `archive_summary`) |

## 3. Komutlar, Yedekleme Tatbikatı & Kontrollü SQLite → MySQL Aktarımı
```bash
# Aktif veritabanına 001..013 migrasyonlarını uygula (tekrar çalıştırılabilir / idempotent)
npm run db:migrate

# Veritabanı sağlık ve uygulanan migrasyon durumunu görüntüle
npm run db:status

# Canlı MySQL üzerinde 001-013 şema, InnoDB/utf8mb4, indeksler, foreign key ve Türkçe karakter rollback doğrulaması
npm run db:verify-mysql

# Yerel SQLite SHA-256 doğrulamalı yedek alma veya üretim MySQL yedek/geri yükleme planı
npm run db:backup
npm run db:backup -- --mysql-plan

# Yerel SQLite kayıtlarını boş hedef MySQL'e transaction içinde aktar
npx tsx scripts/sqlite-to-mysql.ts --source=./data/cmp_core.sqlite --confirm-transfer
```

> **Dürüst Doğrulama Notu:** Bu geliştirme konteynerinde canlı bir MySQL sunucusu (`mysqld` / `TEST_MYSQL_URL`) bulunmamaktadır. `001`–`013` SQLite↔MySQL migrasyon paritesi, idempotency, veri koruma, MySQL strict-mode DDL doğrulaması ve gerçek SQLite yedekleme/SHA-256/geri yükleme tatbikatı otomatik testlerle (`database.test.ts` + `mysql-compat.test.ts`) doğrulanmıştır. Canlı MySQL sunucu doğrulaması üretim/staging ortamında `TEST_MYSQL_URL` ve `npm run db:verify-mysql` ile ayrıca çalıştırılmalıdır.
