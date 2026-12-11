# Hostinger Üretim Dağıtımı & MySQL Canlıya Geçiş Rehberi (`v2.5.0`)

Bu rehber, **ÇMP Core** (`https://app.cagdasmuzik.com`) uygulamasının **100% asenkron `mysql2/promise` (`dbClient`)** mimarisiyle Hostinger üzerinde güvenli şekilde yayına alınması için hazırlanmıştır.

---

## 1. Kritik Barındırma Mimarisi Notu (`PHP 8.2.36` vs Node.js Çalışma Ortamı)

Alan adınız (`app.cagdasmuzik.com`) şu anda `X-Powered-By: PHP/8.2.36` yanıtı veriyorsa, alt alan adı şu an **standart PHP web barındırma (LiteSpeed/Apache PHP)** profiline bağlıdır. **ÇMP Core bir Express + Node.js + Vite full-stack uygulamasıdır**; doğrudan PHP-only bir `public_html` dizininde çalıştırılamaz.

Hostinger üzerinde doğru çalıştırma seçenekleri:
1. **Hostinger Node.js Web App (Önerilen — hPanel):** hPanel → **Websites → Add Website / Node.js Web App** akışından GitHub deposunu (`https://github.com/FurinaDev/cmpcore`) bağlayın ve `app.cagdasmuzik.com` alt alan adını bu Node.js uygulamasına yönlendirin (Node.js **20 LTS** veya **22 LTS** seçin).
   - **Build komutu:** `npm ci && npm run build`
   - **Start komutu:** `npm run start` (`node --import tsx server.ts`, `0.0.0.0:${PORT}` dinler)
2. **Hostinger VPS / Cloud Reverse Proxy:** Node.js 22 LTS + `systemd` veya `pm2` ile `PORT=3000` üzerinde `npm run start` çalıştırıp Nginx/OpenLiteSpeed reverse proxy ile `https://app.cagdasmuzik.com` HTTPS trafiğini `127.0.0.1:3000` adresine yönlendirin.

---

## 2. Hostinger MySQL Yapılandırması & Güvenlik

1. **Veritabanı Sunucu Adresi (`DB_HOST`):**
   - Uygulama **aynı Hostinger sunucusunda** çalışıyorsa `DB_HOST=127.0.0.1` (veya `localhost`) kullanın.
   - Uygulama **farklı bir sunucudan / VPS'ten** bağlanıyorsa hPanel → **Databases → Remote MySQL** bölümünden sunucu IP adresinizi izinli listeye ekleyin ve hPanel'de gösterilen harici ana bilgisayar adını (`srvXXXX.hstgr.io`) kullanın; gerekirse `DB_SSL=true` açın.
2. **Parola & Gizli Anahtar Güvenliği:**
   - Gerçek `DB_PASSWORD`, `ENCRYPTION_KEY`, `SESSION_SECRET` ve `CRON_SECRET` değerlerini **yalnızca Hostinger ortam değişkenleri paneline** veya sunucudaki `.env` dosyasına girin; **asla GitHub reposuna commit etmeyin**.
   - Eğer bir veritabanı parolası sohbet/e-posta veya geçici bir ortamda paylaşıldıysa **canlıya geçmeden önce hPanel → Databases → Change Password ekranından parolayı derhal yenileyin**.
   - `ENCRYPTION_KEY` ve `SESSION_SECRET` için her biri en az 64 hex karakterlik kriptografik anahtar üretin:
     ```bash
     openssl rand -hex 32
     ```

### Örnek Üretim `.env` Şablonu (Gerçek Değerleri Hostinger Panelinden Girin)
```env
NODE_ENV=production
PORT=3000
APP_URL=https://app.cagdasmuzik.com

DB_DIALECT=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=u000000000_cmpcore
DB_USER=u000000000_cmpuser
DB_PASSWORD=<HOSTINGER_HPANEL_YENI_GUCLU_PAROLA>
DB_SSL=false
DB_CONNECTION_LIMIT=5

ENCRYPTION_KEY=<64_HEX_KARAKTER_AES_ANAHTARI>
SESSION_SECRET=<64_HEX_KARAKTER_OTURUM_ANAHTARI>
CRON_SECRET=<RASTGELE_UZUN_CRON_ANAHTARI>
CMP_UPLOAD_DIR=/home/u000000000/cmpcore_uploads

# İsteğe bağlı harici servisler (boş bırakıldığında güvenli/dürüst şekilde devre dışı kalır)
GEMINI_API_KEY=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_CALLBACK_URL=https://app.cagdasmuzik.com/api/auth/google/callback
MAIL_IMAP_HOST=
MAIL_IMAP_PORT=993
MAIL_SMTP_HOST=
MAIL_SMTP_PORT=465
MAIL_USER=
MAIL_PASS=
```

> **Katı Üretim Koruması (`src/server/database/config.ts`):** `NODE_ENV=production` durumunda `DB_DIALECT=mysql` olmadan veya eksik MySQL bilgisiyle başlatma bilinçli olarak durdurulur; sessiz SQLite geri dönüşü kesinlikle yapılmaz ve üretim modunda `better-sqlite3` yerel ikilisi hiç yüklenmez.

---

## 3. Adım Adım Canlıya Geçiş & Migrasyon Prosedürü

```bash
# 1. Bağımlılıkları kurun
npm ci

# 2. (Mevcut veritabanında veri varsa) Migrasyon öncesi yedek alın:
mysqldump -h "$DB_HOST" -P "${DB_PORT:-3306}" -u "$DB_USER" -p "$DB_NAME" > backup_pre_v250_$(date +%Y%m%d_%H%M%S).sql

# 3. 001..004 MySQL migrasyonlarını uygulayın ve doğrulayın
npm run db:migrate
npm run db:verify-mysql   # Tüm 97 uygulama tablosu + schema_migrations, InnoDB/utf8mb4 ve Türkçe karakter rollback testi

# 4. (İsteğe bağlı) Canlı MySQL entegrasyon testini çalıştırın
TEST_MYSQL_URL="mysql://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT:-3306}/${DB_NAME}" npm test

# 5. Ön yüz üretim paketini derleyin ve sunucuyu başlatın
npm run build
npm run start
```

### Canlı Sağlık Kontrolü
- `GET https://app.cagdasmuzik.com/api/health` → `{ "ok": true, "database": { "dialect": "mysql", "ready": true, ... } }` döndürmelidir.
- İlk açılışta Genel Sanat Yönetmeni hesabını **İlk Kurulum** akışı üzerinden oluşturun.

---

## 4. Yedekleme & Geri Dönüş (Rollback) Planı

- MySQL'de DDL (`CREATE TABLE` / `ALTER TABLE`) ifadeleri örtük commit yaptığı için **her canlı migrasyon öncesi `mysqldump` veya Hostinger hPanel → Databases → Backups yedeği zorunludur**.
- `runMysqlMigrations` (`001`–`004`), `CREATE TABLE IF NOT EXISTS` ve `INFORMATION_SCHEMA.COLUMNS` kolon varlık kontrolü ile **%100 idempotent** tasarlanmıştır; yarıda kesilen bir migrasyon güvenle yeniden çalıştırılabilir.
- Bir sürüm geri dönüşü gerekirse:
  1. Node.js uygulamasını durdurun.
  2. Migrasyon öncesi alınan `.sql` yedeğini geri yükleyin: `mysql -h "$DB_HOST" -u "$DB_USER" -p "$DB_NAME" < backup_pre_v250_....sql`.
  3. Önceki Git etiketine/commit'ine dönüp `npm ci && npm run build && npm run start` çalıştırın.

---

## 5. Hostinger Cron Jobs (Otomasyon Merkezi)

Hostinger hPanel → **Advanced → Cron Jobs** ekranında her 5 dakikada bir çalışacak şekilde:
```bash
cd /home/u000000000/domains/app.cagdasmuzik.com/cmpcore && npm run cron:run
```
Alternatif olarak dış zamanlayıcı ile `POST https://app.cagdasmuzik.com/api/automation/cron/tick` ucuna `X-Cron-Secret: <CRON_SECRET>` başlığı gönderilebilir. `automation_job_locks` tablosu eşzamanlı çakışmaları engeller.
