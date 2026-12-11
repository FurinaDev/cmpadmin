# Test & Doğrulama Raporu (`v2.5.0` — Üretim MySQL Hazırlığı)

## 1. Otomatik Test Paketi (`npm test` — 49 Geçti, 0 Hata, 1 Canlı MySQL Opt-In Atlandı)
1. **Domain & Yönetişim Birim Testleri (`src/domain/domain.test.ts` — 18 test):**
   - 4 kademeli rol hiyerarşisi, aktif koordinatör tekilliği, tek birim koordinatörlük kısıtı, yetki devri, DM/kanal/partisyon ve Bilgi Bankası erişim kuralları.
   - `canManageOrgDiagrams` (yalnızca Genel Sanat Yönetmeni ve aktif İK Koordinatörü; Genel Sekreter, diğer koordinatörler ve üyeler reddedilir) ve `isExternalArtistOnly` izolasyon testleri.
2. **Veritabanı, Şifreleme & Hostinger MySQL Konfigürasyon Testleri (`src/server/database/database.test.ts` — 9 test):**
   - `NODE_ENV=production` durumunda SQLite geri dönüş engeli, `DATABASE_URL` vs `DB_*` çakışma tespiti, eksik MySQL alanı doğrulaması, `001`–`004` MySQL DDL (`InnoDB`, `utf8mb4_unicode_ci`) bütünlüğü ve asenkron işlem geri alma (rollback).
   - AES-256-GCM alan şifreleme döngüsü (`encryptField`/`decryptField`), kurcalama koruması ve eski düz metin kayıtlarla geriye dönük uyumluluk.
3. **Üretim MySQL Uyumluluk & SQLite Bağımsızlık Denetimi (`src/server/database/mysql-compat.test.ts` — 4 geçti + 1 opt-in canlı MySQL):**
   - Tüm üretim rota, middleware, AI ve otomasyon dosyalarında 0 adet senkron SQLite çağrısı (`db.prepare`, `db.transaction`, `db.exec`, `better-sqlite3` import) ve 0 adet SQLite-özel SQL (`ON CONFLICT`, `INSERT OR REPLACE`, `datetime('now', ...)`, `sqlite_master`) bulunduğunu statik olarak doğrular.
   - Tüm 97 uygulama tablosu (+ `schema_migrations` = 98) için SQLite ↔ MySQL 0 sütun farkını ve MySQL 8 / MariaDB strict-mode `TEXT/LONGTEXT/JSON NOT NULL` tuzaklarının sıfırlandığını doğrular.
   - `safeJsonParse` işlevinin SQLite dizgeleri, MySQL 8 native JSON nesne/dizileri, MariaDB `Buffer` ve `null` değerleriyle hatasız çalıştığını doğrular.
   - `utcNowSql`, `utcOffsetSql`, `adaptSqlForDialect` ve `DB_SSL` çözümlemesini doğrular.
   - **Canlı MySQL Entegrasyon Testi (Opt-In):** `TEST_MYSQL_URL` ortam değişkeni verildiğinde gerçek MySQL sunucusunda `runMysqlMigrations` idempotency + Türkçe UTF-8mb4 (`ğüşiöçĞÜŞİÖÇ`) yazma/okuma/rollback testi çalıştırır; konteynerde `mysqld` bulunmadığı için ortam değişkeni yoksa dürüstçe `SKIP` olarak raporlar.
4. **Gerçek HTTP Güvenlik, İzolasyon & Kalıcılık Testleri (`src/server/security.test.ts` — 17 test):**
   - Tüm 13 asenkron `dbClient` rota grubu üzerinden oturum/CSRF koruması, gizli İK ve birim izolasyonu, tek koordinatör kuralı, Ensemble partisyon izolasyonu, DM gizliliği ve AES-256-GCM şifreleme, E-posta onay kapısı, `/api/health`, Bilgi Bankası `executive` kapsam izolasyonu, gerçek `qrcode` QR Check-In, Kaynak `409 Conflict`, Otomasyon Dry-Run/Live Run, Harici API v1 Bearer + HMAC-SHA256 + Idempotency + SSRF Webhook reddi, Şemalar Whiteboard RBAC + `409` eşzamanlılık, Takvim/Görev/Widget kalıcılığı, Fon Takibi HTTPS URL doğrulaması, İzole Sanatçı Portalı, Bilgi Grafiği ve Otomasyon Onay Kuyruğu uçtan uca doğrulanır.

## 2. Derleme & Statik Analiz
- `npm run build` (Vite 8) — 0 hata.
- `npm run lint` (`tsc --noEmit`) — 0 hata.

## 3. Canlı Headless Chromium Doğrulaması
`http://localhost:3000` üzerinde gerçek Express + Vite sunucusuyla doğrulandı:
- **Ekran Boyutları:** Masaüstü (`1440×900`) ve Mobil (`390×844`).
- **Sonuç:** Giriş/İlk Kurulum ekranı ve `/api/health` uçtan uca doğrulandı; 0 konsol/sayfa hatası, 0 yatay taşma.

## 4. Canlı Hostinger MySQL Doğrulama Komutu
Hostinger ortamında `.env` yapılandırıldıktan sonra:
```bash
npm run db:verify-mysql
```
