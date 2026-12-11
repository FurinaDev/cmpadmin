# Harici Entegrasyonlar & Dış CMP API (`v2.4.0`)

## 1. Harici Eşitleme API'si (`POST /api/external/v1/sync`)
Harici servislerin (web sitesi, otomasyon araçları) ÇMP Core ile güvenli veri eşitlemesi için tasarlanmıştır:
- **Kimlik Doğrulama:** `Authorization: Bearer <token>` (`/settings` üzerinden Yürütme yetkisiyle üretilir; veritabanında yalnızca SHA-256 özeti saklanır).
- **İmza Doğrulama:** `X-CMP-Signature: sha256=<hmac>` — gövdenin HMAC-SHA256 imzası `crypto.timingSafeEqual` ile doğrulanır.
- **İdempotency:** `Idempotency-Key` başlığı tekrar gönderimleri `integration_sync_logs` üzerinden yakalar ve mükerrer kayıt oluşturmaz.

## 2. Giden HTTPS Webhook'lar (`/api/integrations/webhooks`)
- Yalnızca `https://` şemasına izin verilir.
- SSRF koruması `localhost`, `127.0.0.1`, `::1`, `169.254.x.x`, `10.x.x.x`, `172.16-31.x.x`, `192.168.x.x` ve yerel alan adlarını kesin olarak reddeder.

## 3. Dürüst Harici Servis Durumu Matrisi
`/settings` ekranı ve `/api/auth/status` ucu, yalnızca ortam değişkenleri gerçekten tanımlı servisleri aktif gösterir:
- **CMP Intelligence (Gemini API):** `GEMINI_API_KEY` sunucu ortamında varsa aktiftir; yoksa taslak üretim uçları dürüst uyarı verir.
- **Google OAuth & Workspace:** `GOOGLE_CLIENT_ID` ve `GOOGLE_CLIENT_SECRET` sağlanana kadar devre dışı/yapılandırılmamış durumdadır.
- **Apple OAuth:** Yapılandırılmamış olarak gösterilir; sahte oturum açmaz.
- **Hostinger E-posta (SMTP/IMAP):** `MAIL_IMAP_HOST`, `MAIL_SMTP_HOST`, `MAIL_USER`, `MAIL_PASS` sağlanana kadar E-posta Merkezi dürüst iç taslak/onay modunda çalışır.
- **HTTP Cron:** `CRON_SECRET` sağlanana kadar `/api/automation/cron/tick` reddeder.
