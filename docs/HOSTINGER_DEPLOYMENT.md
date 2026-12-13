# Hostinger Üretim Dağıtımı, Cron, Yedekleme & MySQL Canlıya Geçiş Rehberi (`v3.4.0`)

Bu rehber, **CMP OS / ÇMP Core (`v3.4.0`)** (`https://app.cagdasmuzik.com`) uygulamasının **%100 asenkron `mysql2/promise` (`dbClient`)** mimarisiyle Hostinger üretim ortamında güvenli şekilde yayına alınması, yedeklenmesi ve zamanlanmış görevlerinin (Cron) çalıştırılması için hazırlanmıştır.

---

## 1. Barındırma Mimarisi (Hostinger Node.js Web App / VPS)

**CMP OS**, Express 4 + Node.js + Vite full-stack uygulamasıdır; standart PHP-only `public_html` dizininde çalıştırılamaz.

1. **Hostinger Node.js Web App (hPanel):**
   - Node.js **20 LTS** veya **22 LTS** seçin.
   - **Build komutu:** `npm ci && npm run build`
   - **Start komutu:** `npm run start` (`node --import tsx server.ts`, `0.0.0.0:${PORT}` dinler)
2. **Hostinger VPS / Cloud Reverse Proxy:**
   - `systemd` veya `pm2` ile `PORT=3000` üzerinde `npm run start` çalıştırın; HTTPS (`https://app.cagdasmuzik.com`) trafiğini Nginx/OpenLiteSpeed üzerinden `127.0.0.1:3000` adresine yönlendirin.

---

## 2. Üretim Ortam Değişkenleri Denetimi (`src/server/config/envAudit.ts`)

Tüm gizli değerler **yalnızca Hostinger ortam değişkenleri panelinden veya sunucudaki `.env` dosyasından** girilmelidir; asla GitHub deposuna eklenmez ve API yanıtlarında düz metin olarak döndürülmez (`GET /api/settings/overview` yalnızca `configured: boolean` bilgisini döner).

### Zorunlu Üretim Değişkenleri
```env
NODE_ENV=production
PORT=3000
APP_URL=https://app.cagdasmuzik.com

DB_DIALECT=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=u000000000_cmpcore
DB_USER=u000000000_cmpuser
DB_PASSWORD=<HOSTINGER_HPANEL_GUCLU_PAROLA>
DB_SSL=false
DB_CONNECTION_LIMIT=5

ENCRYPTION_KEY=<64_HEX_KARAKTER_openssl_rand_hex_32>
SESSION_SECRET=<64_HEX_KARAKTER_openssl_rand_hex_32>
CRON_SECRET=<RASTGELE_UZUN_CRON_ANAHTARI>
CMP_UPLOAD_DIR=/home/u000000000/cmpcore_uploads
```

### İsteğe Bağlı Harici Servisler (Yokken Dürüst & Güvenli Devre Dışı)
```env
# Google OAuth (Sign-In ve Workspace bağlantısı ayrıştırılmıştır)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_CALLBACK_URL=https://app.cagdasmuzik.com/api/auth/google/callback
GOOGLE_WORKSPACE_CALLBACK_URL=https://app.cagdasmuzik.com/api/google-workspace/callback

# Hostinger Mail (Birincil Kurumsal E-posta Altyapısı — SMTP / IMAP)
MAIL_IMAP_HOST=imap.hostinger.com
MAIL_IMAP_PORT=993
MAIL_SMTP_HOST=smtp.hostinger.com
MAIL_SMTP_PORT=465
MAIL_USER=
MAIL_PASS=

# CMP Intelligence (Sunucu taraflı Gemini 4)
GEMINI_API_KEY=
```

### Google Cloud Console Üretim Yetkili Yönlendirme Adresleri (Redirect URIs)
Google OAuth etkinleştirileceğinde Google Cloud Console → **Credentials → OAuth 2.0 Client** altında yalnızca şu iki üretim callback URL'si tanımlanmalıdır:
- **Oturum Açma (Sign-In):** `https://app.cagdasmuzik.com/api/auth/google/callback`
- **Google Workspace (Takvim/Drive/Docs/Meet):** `https://app.cagdasmuzik.com/api/google-workspace/callback`

> **Katı Üretim Koruması (`src/server/database/config.ts`):** `NODE_ENV=production` ortamında `DB_DIALECT=mysql` olmadan veya eksik MySQL bilgisiyle başlatma bilinçli olarak durdurulur; sessiz SQLite geri dönüşü kesinlikle yapılmaz.

---

## 3. Adım Adım Canlıya Geçiş & Migrasyon (`001`–`013`)

```bash
# 1. Bağımlılıkları kurun
npm ci

# 2. (Mevcut veritabanında veri varsa) Migrasyon öncesi tutarlı yedek alın:
mysqldump --single-transaction --routines --triggers --default-character-set=utf8mb4 \
  -h "$DB_HOST" -P "${DB_PORT:-3306}" -u "$DB_USER" -p "$DB_NAME" \
  > "backup_pre_v340_$(date +%Y%m%d_%H%M%S).sql"

# 3. 001..013 MySQL migrasyonlarını uygulayın ve doğrulayın
npm run db:migrate
npm run db:verify-mysql   # 001-013 şema, InnoDB/utf8mb4, indeksler, foreign key ve Türkçe karakter rollback testi

# 4. Canlı MySQL entegrasyon testini çalıştırın
TEST_MYSQL_URL="mysql://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT:-3306}/${DB_NAME}" npm test

# 5. Ön yüz üretim paketini derleyin ve sunucuyu başlatın
npm run build
npm run start
```

### Canlı Sağlık Kontrolleri
- `GET https://app.cagdasmuzik.com/api/health` → `{ "ok": true, "version": "3.4.0", "database": { "dialect": "mysql", "ready": true } }`
- `GET https://app.cagdasmuzik.com/api/automation/health` (Yönetici oturumuyla) → Cron son çalışma zamanı, 24 saatlik başarı/hata istatistiği ve aktif kilit durumu.

---

## 4. Hostinger Cron Jobs (15 Dakikalık Otomasyon Zamanlayıcısı)

Hostinger hPanel → **Advanced → Cron Jobs** ekranında her 15 dakikada bir (`*/15 * * * *`, `Europe/Istanbul`) çalışacak şekilde:

```bash
*/15 * * * * cd /home/u000000000/domains/app.cagdasmuzik.com/cmpcore && /usr/bin/env npm run cron:run >> /home/u000000000/logs/cmp_cron.log 2>&1
```

Alternatif HTTP tetikleme (dış zamanlayıcı ile):
```bash
curl -fsS -X POST https://app.cagdasmuzik.com/api/automation/cron/tick \
  -H "X-Cron-Secret: $CRON_SECRET"
```

- `automation_job_locks` tablosu eşzamanlı üst üste çalışma (overlap) riskini önler.
- Tüm bildirimler `dedupe_key` ile tekilleştirilir ve `Europe/Istanbul` sessiz saat politikasına uyar.

---

## 5. Yedekleme, Geri Yükleme (Backup / Restore) & Felaket Kurtarma

- **Plan ve Yerel Yedekleme Aracı (`scripts/db-backup.ts`):**
  ```bash
  # Yerel SQLite yedeği (SHA-256 doğrulamalı)
  npm run db:backup

  # Üretim MySQL için güvenli mysqldump / geri yükleme planını yazdır (parola sızdırmaz)
  npm run db:backup -- --mysql-plan
  ```
- **Otomatik Günlük MySQL Yedeği (Önerilen Cron — her gece 03:30):**
  ```bash
  30 3 * * * mysqldump --single-transaction --routines --triggers --default-character-set=utf8mb4 -h "$DB_HOST" -u "$DB_USER" -p"$DB_PASSWORD" "$DB_NAME" | gzip > /home/u000000000/backups/cmp_$(date +\%Y\%m\%d).sql.gz
  ```
- **Geri Dönüş (Rollback) Prosedürü:**
  1. Node.js uygulamasını durdurun.
  2. İlgili yedeği geri yükleyin: `gunzip -c cmp_YYYYMMDD.sql.gz | mysql -h "$DB_HOST" -u "$DB_USER" -p "$DB_NAME"` (veya sıkıştırılmamış `.sql` için `mysql ... < backup.sql`).
  3. Uygulama sürümünü önceki Git etiketine çekip `npm ci && npm run build && npm run start` ile başlatın.
  4. `GET /api/health` ve `npm run db:status` ile doğrulayın.
