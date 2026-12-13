# CMP OS (ÇMP Core) — Kurumsal ve Girişim Yönetim İşletim Sistemi

**Sürüm:** `v4.0.0` · **Hedef Üretim URL:** `https://app.cagdasmuzik.com` · **Kurum:** Çağdaş Müzik Platformu (ÇMP) · **Birincil Dil:** Türkçe (`lang="tr"`)

**CMP OS**, Çağdaş Müzik Platformu'nun (CMP) tüm kurumsal, idari, sanatsal ve operasyonel süreçlerini; kuruluş aşamasındaki bağımsız **Parantez Derneği**, **Sosyal İnovasyon & Ticari Girişimler (SanatSahnede, OyuneKipman.com ve yeni girişimler)** ve **kapsam izole Hukuki Danışmanlık** çalışma alanlarıyla birlikte tek kimlik altında yöneten kurumsal işletim sistemidir. Temel ürün ilkesi: **Herkes aynı sisteme tek kimlikle girer, ancak her kullanıcı yalnızca kendi rol ve yapı yetkisine uygun sade ekranları görür.**

---

## Temel Yetkinlikler (`v4.0.0`)

- **Çoklu Yapı (Multi-Entity) & Sınır İzolasyonu (`/parantez`, `/ventures`, `/legal`):**
  - **Parantez Derneği (`pre_incorporation`):** Kuruluş kontrol listesi, ayrı dernek üyeliği, ayrı organlar/toplantılar, sürümlü tüzük, CMP’den izole dernek mali kayıtları, kurumlar arası izlenebilir kayıtlar (`inter_entity_records`) ve açık hukuki sorumluluk notu.
  - **Sosyal İnovasyon & Ticari Girişimler Merkezi:** **SanatSahnede**, **OyuneKipman.com** ve dinamik **Yeni Girişim Oluştur**; her girişim için etkileşimli 9 bloklu **Görsel İş Modeli Kanvası**, yol haritası/kilometre taşları, yatırımcı hattı ve CMP’den tamamen izole girişim finansı.
  - **Ayrıştırılmış Hukuki Danışmanlık:** **Parantez Hukuk** ve **CMP Hukuk** çalışma alanları sunucuda kesin çapraz izolasyon (`403`) ve tam denetim günlüğü (`audit_logs`) ile ayrılır.
- **Doğal Dille Hızlı Yakalama & Genel Sekreterlik Operasyon Masası (`/`, `/sg-desk`):** Tek satırlık doğal dil yakalama çubuğu (`QuickCaptureBar`) Gemini `gemini-4-hydrogen` + deterministik Türkçe ayrıştırıcı ile görev/not/fikir/direktif ayrıştırır ve kullanıcı onayı olmadan kayıt oluşturmaz. Kurucu talimatları doğrudan **Genel Sekreterlik Operasyon Masası**na yönlenir; tek tıkla göreve dönüştürülür veya üst karar gerektiriyorsa Kurucuya eskale edilir.
- **Gerçek Birim Kapasitesi & Bağımsız Operasyonel Risk Motoru (`src/domain/capacityRisk.ts`):** Çoklu birim üyelerinin haftalık saat kapasitesi orantılı bölünür (asla çift sayılmaz), atanmamış görevler birim talebine eklenir, kapasite verisi yokken sahte `%0` yerine `null` (**"Veri yetersiz"**) gösterilir, `%100+` aşırı yük gerçekçi sunulur ve Yeşil/Sarı/Turuncu/Kırmızı **Operasyonel Risk** puanı anlaşılır Türkçe gerekçelerle ayrı hesaplanır. Gönüllü sıralaması/puanlaması yapılmaz.
- **İlerlemeli İletişim Prodüksiyonu, Teknik Rider & Delege Edilebilir 7 Resmi Posta Kutusu (`/mail`):** İletişim içerik kartlarında çekim tarihi girildiğinde takvim ve hazırlık görevi idempotent eşitlenir; etkinliklerde JSON Teknik Rider ve salt okunur paylaşım bağlantısı (`/api/public/rider/:token`) üretilir. 7 resmi posta kutusu (`efe.ozkan@`, `pinar.azizoglu@`, `etkinlik@`, `ik@`, `iletisim@`, `sanat@`, `proje@cagdasmuzik.com`), Kurucu onaylı yetki devri (`mailbox_delegations`), AES-256-GCM şifreli kimlik bilgisi saklama ve dürüst IMAP/SMTP bağlantı testi desteklenir.
- **İnteraktif Görsel Organizasyon Haritası (`/governance`), Rol Tabanlı Çalışma Alanları & CMP Intelligence (`/ai`):** Tüm mevcut `v3.4.0` modülleri (Evrensel Arama `⌘K`, Yürütme Kurulu oylama/karar→görev, Birleşik Onay Merkezi, 10 Otomasyon Kuralı, Kurumsal Bellek, Bütçe/Hibe/Sponsorluk, Sanatsal Üretim Zinciri, Etki Raporları ve draft-only CMP Intelligence) eksiksiz korunur.

---

## Mimari & Teknoloji Yığını

- **Ön Yüz:** React 19, Vite 8, TypeScript, Tailwind CSS v4 (`DM Sans` / `Poppins` + `Material Symbols Outlined`), Lucide React, Recharts, Motion.
- **Arka Yüz:** Express 4, TypeScript (`tsx server.ts`), `0.0.0.0:${PORT}`, `HttpOnly` oturum çerezleri, CSRF koruması (`X-Requested-With` / `Origin`), AES-256-GCM şifreleme (`fieldEncryption.ts`), denetim günlüğü (`audit_logs`), güvenli dosya deposu (`fileStore.ts`).
- **Veritabanı Katmanı:**
  - **Production (Hostinger Web Business / VPS):** `mysql2/promise` asenkron bağlantı havuzu (`InnoDB`, `utf8mb4_unicode_ci`, `001`–`014` sürümlü idempotent migrasyonlar). `NODE_ENV=production` ortamında `DB_DIALECT=mysql` zorunludur; sessiz SQLite geri dönüşü kapalıdır.
  - **Yerel Geliştirme / Test:** `better-sqlite3` (WAL) + aynı `001`–`014` migrasyon zinciri, `scripts/db-backup.ts` ve `scripts/sqlite-to-mysql.ts`.
- **Yapay Zekâ (CMP Intelligence & Quick Capture):** Sunucu taraflı `@google/genai` (`gemini-4-hydrogen`), yetki filtreli bağlam ve **yalnızca taslak / onaylı kayıt** güvenlik kuralı.

## Komutlar

| Komut | Açıklama |
|---|---|
| `npm run dev` | Geliştirme sunucusunu başlatır (`tsx server.ts`, port 3000) |
| `npm run build` | Vite production istemci paketini üretir (`dist/`) |
| `npm run start` | Production sunucusunu başlatır (`node --import tsx server.ts`) |
| `npm run lint` | TypeScript tip denetimi (`tsc --noEmit`) |
| `npm test` | Domain (`v3`+`v4`), Veritabanı/MySQL `001`–`014` Uyumluluğu, Güvenlik/RBAC, Uçtan Uca İş Akışları ve `v4.0.0` Ekosistem testlerini çalıştırır (`103` geçen + `1` isteğe bağlı canlı MySQL testi) |
| `npm run db:migrate` | Aktif veritabanına (`mysql` veya `sqlite`) `001`–`014` migrasyonlarını uygular |
| `npm run db:status` | Veritabanı sağlığı, gecikme ve uygulanan migrasyonları raporlar |
| `npm run db:backup` | SHA-256 doğrulamalı SQLite yedeği veya `--mysql-plan` ile MySQL yedekleme planı üretir |
| `npm run db:verify-mysql` | Canlı MySQL üzerinde `001`–`014` şema, InnoDB/utf8mb4, idempotency ve rollback doğrulaması yapar |
| `npm run cron:run` | Hostinger Cron (`*/15 * * * *`) uyumlu otomasyon çalıştırıcısını çalıştırır |

## Dokümantasyon Dizini

- [`docs/ARCHITECTURE_V4_AUDIT.md`](docs/ARCHITECTURE_V4_AUDIT.md) — `v4.0.0` Mimari Denetim (`KEEP / IMPROVE / MERGE / REMOVE`)
- [`PROJECT_STATUS.md`](PROJECT_STATUS.md) — Gerçek, doğrulanmış proje durum raporu (`v4.0.0`)
- [`CHANGELOG.md`](CHANGELOG.md) — Sürüm geçmişi (`v2.4.0`–`v4.0.0`)
- [`AGENTS.md`](AGENTS.md) · [`GEMINI.md`](GEMINI.md) — Mühendislik anayasası ve ajan yönergeleri
- [`docs/HOSTINGER_DEPLOYMENT.md`](docs/HOSTINGER_DEPLOYMENT.md) — Hostinger, MySQL, `.env`, 15 dk Cron ve canlıya geçiş rehberi
- [`docs/DATABASE_MIGRATION.md`](docs/DATABASE_MIGRATION.md) — MySQL / SQLite `001`–`014` migrasyon zinciri
- [`docs/AUTOMATION_CENTER.md`](docs/AUTOMATION_CENTER.md) · [`docs/INTEGRATIONS.md`](docs/INTEGRATIONS.md) — Otomasyon ve entegrasyon mimarisi
