# ÇMP Core — Çağdaş Müzik Platformu Kurumsal Yönetim, İş Birliği ve Sanatsal Üretim Sistemi

**Sürüm:** `v2.5.0` · **Hedef Üretim URL:** `https://app.cagdasmuzik.com` · **Kurum:** Çağdaş Müzik Platformu (ÇMP) · **Birincil Dil:** Türkçe (`lang="tr"`)

ÇMP Core; Çağdaş Müzik Platformu'nun 4 kademeli yönetişim yapısını, 5 aktif koordinatörlük çalışma alanını, **Sürükle-Bırak Çoklu Takvim** ve **İnteraktif Whiteboard Şemaları**nı, **Ensemble Consensus** sanatsal üretim alanını, **AES-256-GCM şifreli ÇMP Connect** iç iletişimini, **İzole Sanatçı Portalı**nı, **Erişilebilirlik Merkezi**ni, **Kaynak Geliştirme & Fon Takibi**ni, **Kurumsal Bilgi Grafiği**ni, **10 Kurumsal Operasyon Modülü**nü, **Otomasyon Merkezi**ni (İnsan Onay Kuyruğu dahil) ve **Ayarlar & Dış Entegrasyon Kontrol Merkezi**ni tek bir davetli web platformunda birleştirir.

---

## Temel Mimari & Teknoloji Yığını

- **Ön Yüz:** React 19, Vite 8, TypeScript, Tailwind CSS v4 (`DM Sans` / `Poppins` + `Material Symbols Outlined`), Lucide React, Recharts, Motion.
- **Arka Yüz:** Express 4, TypeScript (`tsx server.ts`), `0.0.0.0:${PORT}` dinleme, oturum çerezleri (`HttpOnly`, `SameSite=Lax`), CSRF koruması (`X-CSRF-Token`), AES-256-GCM mesaj/alan şifreleme (`fieldEncryption.ts`), kurumsal denetim günlüğü (`audit_logs`), güvenli dosya yükleme dizini (`fileStore.ts`).
- **Veritabanı Katmanı:**
  - **Production (Hostinger Web Business):** `mysql2/promise` asenkron bağlantı havuzu (`InnoDB`, `utf8mb4_unicode_ci`, `001`–`004` sürümlü migrasyonlar). Production ortamında `DB_DIALECT=mysql` zorunludur; sessiz SQLite geri dönüşü engellenmiştir.
  - **Yerel Geliştirme / Test:** `better-sqlite3` (WAL) + aynı sürümlü migrasyon zinciri (`001`–`004`) ve `scripts/sqlite-to-mysql.ts` aktarım aracı.
- **Yapay Zekâ (CMP Intelligence):** Sunucu taraflı `@google/genai` (`gemini-4-hydrogen`), kullanıcı rolüne göre filtrelenmiş bağlam (Görevler, Kararlar, Duyurular, Bilgi Bankası `[KB-id]` kaynak atıflı) ve **yalnızca taslak (draft-only)** güvenlik politikası.

## Hızlı Başlangıç (Yerel Geliştirme)

```bash
npm install
npm run dev          # Express + Vite middleware (http://localhost:3000)
```

İlk çalıştırmada sahte personel veya operasyonel veri üretilmez; ilk açılışta yalnızca **Genel Sanat Yönetmeni** ilk kurulum formu açılır. Ardından Yönetişim & Yetkiler ekranından davet bağlantıları oluşturarak Genel Sekreter, 5 Koordinatör, Birim Sorumluları, Üyeler, Danışma Kurulu, Dış Sanatçılar ve Ensemble Consensus sanatçıları eklenir.

## Komutlar

| Komut | Açıklama |
|---|---|
| `npm run dev` | Geliştirme sunucusunu başlatır (`tsx server.ts`, port 3000) |
| `npm run build` | Vite production istemci paketini üretir (`dist/`) |
| `npm run start` | Production sunucusunu `NODE_ENV=production` ile başlatır |
| `npm run lint` | TypeScript tip denetimi (`tsc --noEmit`) |
| `npm test` | Domain, Veritabanı, MySQL Uyumluluk Denetimi ve gerçek HTTP Güvenlik testlerini çalıştırır |
| `npm run db:migrate` | Aktif veritabanına (`mysql` veya `sqlite`) `001`–`004` migrasyonlarını uygular |
| `npm run db:status` | Veritabanı sağlığı, gecikme ve uygulanan migrasyonları raporlar |
| `npm run db:verify-mysql` | Canlı MySQL üzerinde 97+1 tablo, InnoDB/utf8mb4, idempotency ve Türkçe karakter rollback doğrulaması yapar |
| `npm run cron:run` | Hostinger Cron uyumlu otomasyon toplu çalıştırıcısını çalıştırır |

## Dokümantasyon Dizini

- [`docs/HOSTINGER_DEPLOYMENT.md`](docs/HOSTINGER_DEPLOYMENT.md) — Hostinger Web Business, MySQL, `.env`, Cron ve canlıya geçiş rehberi
- [`docs/DATABASE_MIGRATION.md`](docs/DATABASE_MIGRATION.md) — MySQL / SQLite migrasyon zinciri (`001`–`004`) ve `sqlite-to-mysql` geçiş rehberi
- [`docs/AUTOMATION_CENTER.md`](docs/AUTOMATION_CENTER.md) — Otomasyon Merkezi, 7 çekirdek akış, Onay Kuyruğu, Dry-Run ve Cron kilitleme mekanizması
- [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md) — Giriş portalı referansı (`docs/design-references/login-portal-reference.html`), CMP Connect referansı ve Birleşik Tasarım Sistemi
- [`docs/INTEGRATIONS.md`](docs/INTEGRATIONS.md) — `/api/external/v1/sync`, HMAC-SHA256, Idempotency, SSRF-korumalı Webhook, AES-256-GCM ve harici servis durumları
- [`docs/TESTING.md`](docs/TESTING.md) — 44 otomatik test + canlı Headless Chromium doğrulama kapsamı
- [`PROJECT_STATUS.md`](PROJECT_STATUS.md) · [`CHANGELOG.md`](CHANGELOG.md) · [`AGENTS.md`](AGENTS.md)
