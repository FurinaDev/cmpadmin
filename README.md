# CMP OS (ÇMP Core) — Kurumsal ve Girişim Yönetim İşletim Sistemi

**Sürüm:** `v4.1.0` · **Hedef Üretim URL:** `https://app.cagdasmuzik.com` · **Kurum:** Çağdaş Müzik Platformu (ÇMP) · **Birincil Dil:** Türkçe (`lang="tr"`)

**CMP OS**, Çağdaş Müzik Platformu'nun (CMP) tüm kurumsal, idari, sanatsal ve operasyonel süreçlerini; kuruluş aşamasındaki bağımsız **Parantez Derneği**, **Sosyal İnovasyon & Ticari Girişimler (SanatSahnede, OyunEkipman.com ve yeni girişimler)** ve **kapsam izole Hukuki Danışmanlık** çalışma alanlarıyla birlikte tek kimlik altında yöneten kurumsal işletim sistemidir. Temel ürün ilkesi: **Herkes aynı sisteme tek kimlikle girer, ne olup bittiğini birkaç dakikada anlar ve yalnızca kendi rol ve yapı yetkisine uygun sade ekranlarda en sık yaptığı işleri birkaç tıkla tamamlar.**

---

## Temel Yetkinlikler (`v4.1.0`)

- **Sadeleştirilmiş Navigasyon, Global `+ Oluştur` & Rol Odaklı Ana Sayfalar (`/`, `/tasks`, `/projects`, `/events`, `/governance`, `/calendar`, `/connect`):** 7 ana menü öğesi, Kurum/Yapı seçici, daraltılabilir `Diğer Alanlar` & `Birim Alanları`, her rol için sadeleştirilmiş ana sayfa (Kurucu, Genel Sekreter, Koordinatör, Sorumlu, Üye, Yürütme Kurulu, Danışma Kurulu, Ensemble, Hukuk Danışmanı, Girişimler, Dış Sanatçı). Kullanıcı yüzlü tüm menülerden ve rotalardan `CMP OS Yol Haritası` kaldırılmıştır.
- **Anında Hızlı Komut Çubuğu & Genel Sekreterlik Operasyon Masası (`/`, `/sg-desk`):** Tek satırlık anında yakalama çubuğu (`InstantQuickCommandBar`) `<200ms` veritabanına kaydeder (`idempotencyKey` ile çift kayıt engeli), ardından arka planda `gemini-4-hydrogen` zenginleştirme önerilerini kullanıcı onayına sunar. Genel Sekreterlik masasında günlük/haftalık/aylık **Operasyon Raporları** üretilir ve tek tıkla Kurucuya gönderilir.
- **"CMP'de Şu An" Platform Nabzı & Kontrollü "Görev Almak İstiyorum" Akışı (`CmpPulsePanel`):** 5 aktif birimin koordinatör tarafından güncellenen manuel operasyonel durumu (`Aktif üretim`, `Planlama`, `Atama bekliyor`, `Desteğe ihtiyaç var`, `Sakin dönem`), gerçek açık iş sayıları (sahte yüzde yok), aktif projeler, yaklaşan etkinlikler, duyurular, açık çağrılar ve koordinatör onaylı görev alma akışı.
- **Görev & Geri Bildirim Zinciri (`/tasks`) + Eylem Bazlı Birim Yetkilendirmesi (`canPerformUnitAction`):** 7 filtre sekmesi (`Birim Görevleri`, `Bana Atananlar`, `Oluşturduklarım`, `Atama Bekleyen`, `Geri Bildirim`, `Gecikenler`, `Tamamlananlar`), `Geri Bildirim İste` / `Geri Bildirim Gönder` zinciri ve standart üye için sunucu taraflı kesin mutasyon koruması (`403`).
- **Çoklu Yapı (Multi-Entity), Açık Girişim Yetkileri & Hukuk İzolasyonu (`/parantez`, `/ventures`, `/legal`):**
  - **Parantez Derneği (`pre_incorporation`):** Kuruluş kontrol listesi, ayrı dernek üyeliği, organlar/toplantılar, sürümlü tüzük ve izole finans.
  - **Girişimler Merkezi:** **SanatSahnede**, **OyunEkipman.com** ve dinamik **Yeni Girişim Oluştur**; profil düzenleme, 9 bloklu **İş Modeli Kanvası**, **Görevler**, **Ekip & Roller** (özel unvan + `founder` rol koruma kalkanı), yol haritası, yatırımcılar ve izole finans. Genel Sekreter yalnızca açık ve geri alınabilir üyelik verilen girişimlere erişir.
  - **Hukuki Danışmanlık (`/legal`):** Parantez Hukuk ve CMP Hukuk danışmanları girişte doğrudan `/legal` alanına yönlenir (asla Dış Sanatçı Portalına düşmez), kesin çapraz izolasyon (`403`) ve tam denetim günlüğü (`audit_logs`) uygulanır.
- **Görsel `CMP'nin Yolculuğu` Zaman Çizelgesi (`/journey`), Görsel Org Haritası (`/governance`), Gerçek Kapasite/Risk, 7 Resmi Posta Kutusu & CMP Intelligence (`/ai`):** Tüm `v3.4.0` ve `v4.0.0` çekirdek yetenekleri korunmuştur.

---

## Mimari & Teknoloji Yığını

- **Ön Yüz:** React 19, Vite 8, TypeScript, Tailwind CSS v4 (`DM Sans` / `Poppins` + `Material Symbols Outlined`), Lucide React, Recharts, Motion.
- **Arka Yüz:** Express 4, TypeScript (`tsx server.ts`), `0.0.0.0:${PORT}`, `HttpOnly` oturum çerezleri, CSRF koruması (`X-Requested-With` / `Origin`), AES-256-GCM şifreleme (`fieldEncryption.ts`), denetim günlüğü (`audit_logs`), güvenli dosya deposu (`fileStore.ts`).
- **Veritabanı Katmanı:**
  - **Production (Hostinger Web Business / VPS):** `mysql2/promise` asenkron bağlantı havuzu (`InnoDB`, `utf8mb4_unicode_ci`, `001`–`015` sürümlü idempotent migrasyonlar). `NODE_ENV=production` ortamında `DB_DIALECT=mysql` zorunludur; sessiz SQLite geri dönüşü kapalıdır.
  - **Yerel Geliştirme / Test:** `better-sqlite3` (WAL) + aynı `001`–`015` migrasyon zinciri, `scripts/db-backup.ts` ve `scripts/sqlite-to-mysql.ts`.
- **Yapay Zekâ (CMP Intelligence, Instant Quick Capture & SG Rapor Özeti):** Sunucu taraflı `@google/genai` (`gemini-4-hydrogen`), yetki filtreli bağlam ve **yalnızca taslak / onaylı öneri** güvenlik kuralı.

## Komutlar

| Komut | Açıklama |
|---|---|
| `npm run dev` | Geliştirme sunucusunu başlatır (`tsx server.ts`, port 3000) |
| `npm run build` | Vite production istemci paketini üretir (`dist/`) |
| `npm run start` | Production sunucusunu başlatır (`node --import tsx server.ts`) |
| `npm run lint` | TypeScript tip denetimi (`tsc --noEmit`) |
| `npm test` | Domain (`v3`+`v4`+`v4.1`), Veritabanı/MySQL `001`–`015` Uyumluluğu, Güvenlik/RBAC, Uçtan Uca İş Akışları, `v4.0.0` Ekosistem ve `v4.1.0` UX/Operasyon testlerini çalıştırır (`112` geçen + `1` isteğe bağlı canlı MySQL testi) |
| `npm run db:migrate` | Aktif veritabanına (`mysql` veya `sqlite`) `001`–`015` migrasyonlarını uygular |
| `npm run db:status` | Veritabanı sağlığı, gecikme ve uygulanan migrasyonları raporlar |
| `npm run db:backup` | SHA-256 doğrulamalı SQLite yedeği veya `--mysql-plan` ile MySQL yedekleme planı üretir |
| `npm run db:verify-mysql` | Canlı MySQL üzerinde `001`–`015` şema, InnoDB/utf8mb4, idempotency ve rollback doğrulaması yapar |
| `npm run cron:run` | Hostinger Cron (`*/15 * * * *`) uyumlu otomasyon çalıştırıcısını çalıştırır |

## Dokümantasyon Dizini

- [`docs/ARCHITECTURE_V4_AUDIT.md`](docs/ARCHITECTURE_V4_AUDIT.md) — Mimari Denetim (`KEEP / IMPROVE / MERGE / REMOVE`)
- [`PROJECT_STATUS.md`](PROJECT_STATUS.md) — Gerçek, doğrulanmış proje durum raporu (`v4.1.0`)
- [`CHANGELOG.md`](CHANGELOG.md) — Sürüm geçmişi (`v2.4.0`–`v4.1.0`)
- [`AGENTS.md`](AGENTS.md) · [`GEMINI.md`](GEMINI.md) — Mühendislik anayasası ve ajan yönergeleri
- [`docs/HOSTINGER_DEPLOYMENT.md`](docs/HOSTINGER_DEPLOYMENT.md) — Hostinger, MySQL, `.env`, 15 dk Cron ve canlıya geçiş rehberi
- [`docs/DATABASE_MIGRATION.md`](docs/DATABASE_MIGRATION.md) — MySQL / SQLite `001`–`015` migrasyon zinciri
- [`docs/AUTOMATION_CENTER.md`](docs/AUTOMATION_CENTER.md) · [`docs/INTEGRATIONS.md`](docs/INTEGRATIONS.md) — Otomasyon ve entegrasyon mimarisi
