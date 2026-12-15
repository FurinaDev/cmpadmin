# CHANGELOG — CMP OS (ÇMP Core)

## [4.1.0] — Kapsamlı Arayüz, Kullanıcı Deneyimi ve Operasyon Yönetimi Yeniden Tasarımı

### Yetkilendirme, Yönlendirme & Veritabanı (`015_v410_ux_operations_redesign`)
- **Migration `015_v410_ux_operations_redesign` (`migrations.ts`, `mysqlMigrations.ts`):** `OyunEkipman.com` isim düzeltmesi, birimlerin manuel operasyonel durumu (`operational_status*`), görev iş akışı ve geri bildirim zinciri sütunları (`workflow_stage`, `feedback_*`, `entity_slug`, `visibility_scope`), `unit_opportunities`, `opportunity_interests`, `operational_reports`, Hızlı Yakalama `idempotency_key`/`ai_status`/`ai_suggestions_json`/`attachment_url` alanları ve Genel Sekreterin `SanatSahnede` ile `OyunEkipman.com` için açık geri alınabilir üyelikleri 1:1 SQLite↔MySQL paritesiyle eklendi.
- **Hukuk Danışmanı Yönlendirme Düzeltmesi (`authorization.ts`, `authRoutes.ts`, `App.tsx`):** `resolveUserLandingExperience` ile Parantez ve CMP Hukuk danışmanları girişte doğrudan `/legal` alanına yönlenir, asla Dış Sanatçı Portalına düşmez ve harici `403` konsol isteği oluşturmaz.
- **Eylem Bazlı Birim RBAC & Girişim Koruma Kalkanı (`authorization.ts`, `unitModulesRoutes.ts`, `v4EcosystemRoutes.ts`):** `canPerformUnitAction` standart üyelerin proje, etkinlik, birim durumu ve görev atama mutasyonlarını `403` ile sınırlar; `canAssignVentureRole` Kurucu dışındaki kullanıcıların `'founder'` rolü atamasını engeller; Genel Sekreter yeni oluşturulan girişimlere otomatik erişemez.

### Arayüz, Operasyon Akışları & "CMP'de Şu An"
- **Yeni 7 Öğeli Navigasyon, Global `+ Oluştur` & `CMP OS Yol Haritası` Kaldırımı (`App.tsx`, `router.ts`, `GlobalCreateModal.tsx`, `CommandPalette.tsx`):** `Ana Sayfa`, `Görevler`, `Projeler`, `Etkinlikler`, `Ekip`, `Takvim`, `CMP Connect` + Yapı Seçici + daraltılabilir `Diğer Alanlar` & `Birim Alanları`; `/projects` ve `/events` ayrı ana sayfalara taşındı; `CMP OS Yol Haritası` tüm arayüz, menü, arama ve rotalardan kaldırıldı.
- **Rol Odaklı Ana Sayfalar, Anında Hızlı Komut Çubuğu & "CMP'de Şu An" (`OverviewDashboard.tsx`, `InstantQuickCommandBar.tsx`, `CmpPulsePanel.tsx`, `v41OperationsRoutes.ts`):** Anında (`<200ms`) kaydedilen ve `idempotencyKey` ile çift kaydı engelleyen hızlı komut çubuğu + arka planda `gemini-4-hydrogen` önerileri; 5 aktif birimin manuel operasyonel durumu, gerçek açık iş sayıları ve koordinatör onaylı `"Görev Almak İstiyorum"` akışı eklendi.
- **Görev & Geri Bildirim Zinciri, GS Operasyon Raporları & Girişim Ekip/Görev Yönetimi (`TasksWorkspace.tsx`, `SgCommandDeskWorkspace.tsx`, `VenturesWorkspace.tsx`):** 7 görev sekmesi ve `Geri Bildirim İste` / `Geri Bildirim Gönder` akışı; günlük/haftalık/aylık GS Operasyon Raporları (`Kurucuya Gönder`); Girişim profili düzenleme, girişim görevleri ve özel unvanlı `Ekip & Roller` yönetimi eklendi.
- **Doğrulama:** `npm test` **112 geçen, 0 başarısız, 1 atlanan** (`TEST_MYSQL_URL` yok); `npm run build` ve `npm run lint` 0 hata; Headless Chromium (`1440×900` & `390×844`) 0 konsol/sayfa hatası ve 0 yatay taşma.

## [4.0.0] — Kurumsal ve Girişim Yönetim İşletim Sistemi (Multi-Entity, Parantez Derneği, Girişimler & BMC, Ayrıştırılmış Hukuk, GS Operasyon Masası, Gerçek Kapasite/Risk & Delege Posta Kutuları)

### Mimari & Veritabanı (`014_v400_institutional_venture_os`)
- **Mimari Denetim (`docs/ARCHITECTURE_V4_AUDIT.md`):** Mevcut tüm modüller `KEEP / IMPROVE / MERGE / REMOVE` kararlarıyla analiz edildi; çalışan hiçbir özellik silinmeden çoklu yapı mimarisine geçirildi.
- **Migration `014_v400_institutional_venture_os` (`migrations.ts`, `mysqlMigrations.ts`):** 17 yeni tablo (`entities`, `entity_memberships`, `inter_entity_records`, `parantez_*`, `venture_*`, `legal_cases`, `executive_directives`, `quick_capture_items`, `mailbox_accounts`, `mailbox_delegations`) ile `tasks`, `comm_content_items` ve `events` ek sütunları 1:1 SQLite↔MySQL (`InnoDB`, `utf8mb4_unicode_ci`) paritesiyle eklendi.

### Çoklu Yapı, Hukuk & Girişim Ekosistemi
- **Parantez Derneği (`/parantez`, `ParantezWorkspace.tsx`):** Kuruluş öncesi (`pre_incorporation`) bağımsız dernek alanı, kuruluş kontrol listesi, ayrı dernek üyeliği, ayrı organlar/toplantılar, sürümlü tüzük, CMP’den izole mali kayıtlar ve hukuki sorumluluk notu eklendi.
- **Sosyal İnovasyon & Ticari Girişimler Merkezi (`/ventures`, `VenturesWorkspace.tsx`):** **SanatSahnede**, **OyunEkipman.com** ve dinamik **Yeni Girişim Oluştur**; etkileşimli 9 bloklu **Görsel İş Modeli Kanvası**, yol haritası, yatırımcı hattı ve izole girişim finansı eklendi.
- **Kapsam İzole Hukuki Danışmanlık (`/legal`, `LegalCounselWorkspace.tsx`):** **Parantez Hukuk (`parantez_legal`)** ve **CMP Hukuk (`cmp_legal`)** çalışma alanları kesin çapraz izolasyon (`403`) ve denetim kayıtlarıyla ayrıldı.

### Hızlı Yakalama, Genel Sekreterlik Masası, Kapasite/Risk & Operasyonel Modüller
- **Doğal Dille Hızlı Yakalama & GS Operasyon Masası (`QuickCaptureBar.tsx`, `SgCommandDeskWorkspace.tsx`, `src/domain/quickCapture.ts`):** Ana sayfada tek satırlık onaylı doğal dil yakalama çubuğu (`gemini-4-hydrogen` + deterministik Türkçe ayrıştırıcı); Kurucu talimatlarının Genel Sekreterlik Operasyon Masasına yönlenmesi, göreve dönüştürülmesi ve Kurucuya eskalasyon akışı eklendi; yinelenen eski hızlı görev formu kaldırıldı.
- **Gerçek Birim Kapasitesi & Operasyonel Risk Motoru (`src/domain/capacityRisk.ts`, `UnitCapacityRiskPanel.tsx`):** Çoklu birim orantılı saat kapasitesi, atanmamış görev talebi, `0` kapasitede dürüst `"Veri yetersiz"` (`null`), `%100+` aşırı yük gösterimi ve Yeşil/Sarı/Turuncu/Kırmızı ayrı risk puanı eklendi (gönüllü sıralaması yoktur).
- **İlerlemeli İletişim, Teknik Rider, 7 Resmi Posta Kutusu & Görsel Org Haritası (`DelegatedMailboxPanel.tsx`, `VisualOrgMap.tsx`, `v4EcosystemRoutes.ts`):** Çekim tarihi takvim/hazırlık görevi eşitlemesi, etkinlik Teknik Rider + salt okunur paylaşım bağlantısı (`/api/public/rider/:token`), 7 resmi posta kutusu + Kurucu yetki devri (`AES-256-GCM`), İnteraktif Görsel Organizasyon Haritası ve dürüst Dış Entegrasyonlar Kaydı tamamlandı.
- **Doğrulama:** `npm test` **103 geçen, 0 başarısız, 1 atlanan** (`TEST_MYSQL_URL` yok); `npm run build` ve `npm run lint` 0 hata; Headless Chromium (`1440×900` ve `390×844`) 0 konsol/sayfa hatası ve 0 yatay taşma.

## [3.4.0] — Üretim Hazırlığı, Kurumsal İşlev Genişlemesi, Akıllı Asistan ve Mobil/UX İyileştirmeleri (Aşamalar 9–12)

### Aşama 9 — Üretim Ortamı, Ortam Denetimi, Cron Sağlığı & Uçtan Uca Doğrulama
- **Migrasyon `013_v340_stage10_institutional_expansion` & Yedekleme Tatbikatı (`migrations.ts`, `mysqlMigrations.ts`, `scripts/db-backup.ts`, `scripts/verify-mysql-prod.ts`):** 1:1 SQLite/MySQL paritesi `001`–`013` olarak genişletildi; `npm run db:backup` SHA-256 doğrulamalı SQLite yedeği ve geri yükleme tatbikatı ile MySQL `mysqldump`/restore planı eklendi. (`TEST_MYSQL_URL` konteynerde bulunmadığından canlı MySQL doğrulaması dürüst biçimde üretim önkoşulu olarak takip edilir.)
- **Üretim Ortam Denetimi & Cron Sağlığı (`src/server/config/envAudit.ts`, `automationIntegrationsRoutes.ts`, `AutomationCenterWorkspace.tsx`, `SettingsControlWorkspace.tsx`):** `DB_*`, `SESSION_SECRET`, `ENCRYPTION_KEY`, `CRON_SECRET`, `APP_URL`, Hostinger Mail, Google OAuth üretim callback URI'leri ve `GEMINI_API_KEY` varlığı gizli değer sızdırmadan denetlenir; `GET /api/automation/health` 15 dakikalık Hostinger Cron sağlık özetini canlı sunar.
- **10 Gerçek Uçtan Uca İş Akışı (`src/server/e2e-workflows.test.ts`):** Gönüllü başvurusu/aktivasyon, birim görevi, proje/kilometre taşı, etkinlik ve iletişim içeriği, YK toplantısı + yapılandırılabilir oylama politikası + karar kabulü + karardan görev üretimi, takvim/Google durum kontrolü, birleşik onaylar, otomasyon ve Cron sağlığı uçtan uca otomatik test edildi.

### Aşama 10 — Veri Çoğaltmasız Kurumsal İşlev Genişlemesi (10A–10F)
- **10A Evrensel Kurumsal Arama (`sharedRoutes.ts`, `CommandPalette.tsx`):** 13 kurumsal varlık türünde kategori filtreli, tam sunucu taraflı RBAC izolasyonlu `⌘K` araması.
- **10B Kurumsal Bellek & Bilgi Bankası Dizini (`institutionalSystemsRoutes.ts`, `Stage10Panels.tsx`):** Bilgi Bankası maddelerine proje, etkinlik, karar, toplantı, belge ve Google Drive URL bağlantıları ile `GET /api/knowledge/memory-index`.
- **10C Finans, Bütçe, Hibe & Sponsorluk (`stage10ExpansionRoutes.ts`, `graphEnterpriseRoutes.ts`, `Stage10Panels.tsx`, `App.tsx`):** Proje/etkinlik bazlı tahmini/gerçekleşen bütçe, fon takvimi ve `sponsorship_records`; resmi muhasebe uyarısı ve standart gönüllü/Danışma Kurulu/Dış Sanatçı `403` izolasyonu.
- **10D Gönüllü Kapasite & Sürdürülebilir İK İş Yükü (`stage10ExpansionRoutes.ts`, `Stage10Panels.tsx`):** Öz-servis haftalık kapasite/müsaitlik (`PUT /api/members/me/capacity`) ve birim iş yükü dengesi (`GET /api/hr/capacity`) — puanlama/sıralama yapılmaz, kişisel e-posta/telefon asla sızdırılmaz.
- **10E Etkinlik & Proje Etki Raporlaması (`stage10ExpansionRoutes.ts`, `Stage10Panels.tsx`):** Gerçek katılımcı, erişilebilirlik, geri bildirim ve sosyal erişim kayıtları (`impact_reports`); veri yokken `null` (`Veri yok`) döner, asla sahte metrik üretmez.
- **10F Bütünleşik Sanatsal Üretim Zinciri (`stage10ExpansionRoutes.ts`, `Stage10Panels.tsx`, `EnsembleWorkspace.tsx`):** Açık Çağrı → Kör Jüri → Repertuvar → Prodüksiyon → Topluluk/Provalar → Etkinlik/Proje → Arşiv hattı.

### Aşama 11 — CMP Intelligence (`orchestrator.ts`, `sharedRoutes.ts`, `SharedModulesWorkspace.tsx`)
- Yetki filtreli canlı kurumsal brifing (`GET /api/ai/quick-brief`), tıklanabilir kaynak bağlantıları (`[KB-id]`, geciken görevler, bütçesiz projeler, yaklaşan etkinlikler, uygulanmayan YK kararları), halüsinasyon karşıtı ve **yalnızca taslak (draft-only)** `gemini-4-hydrogen` orkestrasyonu; her kullanım `audit_logs` tablosuna kaydedilir.

### Aşama 12 — Rol Rehberleri, Mobil Hızlı Gezinme, Yük Testi & Dokümantasyon
- Rol bazlı ilk giriş rehberleri (`roleGuides.ts`, `RoleOnboardingBanner.tsx`), `lg:hidden` Mobil Alt Hızlı Gezinme Çubuğu (`≥44px` dokunma hedefleri), 40 eşzamanlı istek yük testi (`%100` 200 OK, `p95 < 500ms`) ve `v3.4.0` üretim/yedekleme dokümantasyonu tamamlandı.
- **Doğrulama:** `npm test` **96 geçen, 0 başarısız, 1 atlanan** (`TEST_MYSQL_URL` yok); `npm run build` ve `npm run lint` 0 hata; Headless Chromium (`1440×900` ve `390×844`) 0 konsol/sayfa hatası ve 0 yatay taşma.

## [3.3.0] — CMP OS Tamamlanma Sürümü: Yürütme Kurulu Karar Sistemi, Birleşik Onay Merkezi, Google OAuth/Workspace Çift Yönlü Eşitleme ve İdempotent Otomasyonlar (Aşamalar 4–8)

### Veritabanı & Migrasyon Paritesi (`009`–`012`)
- **Migration `012_board_voting_resolution_tasks_and_sync`:** SQLite (`migrations.ts`) ve MySQL (`mysqlMigrations.ts`, `InnoDB`, `utf8mb4_unicode_ci`) birebir eşitlendi: `tasks.resolution_id` + `tasks.resolution_item_key` (idempotent karar → görev ilişkisi), `executive_resolutions.execution_status` + `voting_summary_json`, `calendar_events` çift yönlü Google eşitleme sütunları (`google_etag`, `google_updated_at`, `sync_conflict_note`, `sync_retry_count`), `google_workspace_links.calendar_sync_token` ve `approval_routing_policies`.
- Tüm `001`–`012` migrasyonları tekrar çalıştırılabilir (idempotent) ve mevcut verileri koruyacak şekilde doğrulandı. Canlı MySQL doğrulaması `TEST_MYSQL_URL` tanımlı olmadığı için ayrı üretim teslim kapısı olarak takip edildi.

### Aşama 4 — Yürütme Kurulu, Yapılandırılabilir Oylama ve Karardan Görev Üretimi
- **Atanmış YK Üyeleri Erişimi (`authorization.ts`, `secretariatRoutes.ts`, `App.tsx`):** Koordinatör olmayan atanmış Yürütme Kurulu üyeleri artık tüm yetkili Yürütme Kurulu alanlarına (gündem, toplantı, tutanak, karar, oylama, görev takibi) tam erişebilir.
- **Yapılandırılabilir Oylama Politikası (`boardVoting.ts`, `boardVotingRoutes.ts`, `SecretariatWorkspace.tsx`):** Nisap, çoğunluk, oy ağırlığı ve eşitlik (tie-break) kuralları `executive_board_settings.voting_policy_json` üzerinden kurumsal olarak yapılandırılır; yapılandırılmamışken kararın kabul olarak kesinleştirilmesi `409` ile engellenir ve GSY için otomatik veto yoktur.
- **Karar → Görev Bütünlüğü (`tasks.resolution_id`, `tasksRoutes.ts`, `boardVotingRoutes.ts`):** Kabul edilen kararlar tek veya çoklu görevleri yinelenmeden (`resolution_item_key`) oluşturur; bağlı görevlerin durumu değiştikçe kararın `execution_status` alanı tarihsel karar statüsünü (`status`) bozmadan otomatik güncellenir.

### Aşama 5 — Birleşik Onay Merkezi (`/approvals`)
- **Veri Çoğaltmasız Merkezi Onay Katmanı (`unifiedApprovalsRoutes.ts`, `UnifiedApprovalsWorkspace.tsx`):** Mevcut 5 kaynak tablosu (`approvals`, `workflow_approvals`, `comm_content_items`, `mail_messages`, `automation_approval_queue`) canlı okunur ve kararlar doğrudan kaynak tablolara yazılır.
- **Yetki & Yönlendirme Politikaları:** Kaynak bazlı RBAC, `approval_routing_policies` yönetimi, GSY'nin birim/iletişim onaylarını geçersiz kılmasının engellenmesi (`403`) ve Bağımsız Danışma Kurulunun tamamen engellenmesi (`403`) doğrulandı.

### Aşama 6 — Google OAuth ve Çift Yönlü Google Workspace Eşitlemesi
- **Ayrıştırılmış OAuth Akışları (`googleOAuth.ts`, `authRoutes.ts`, `googleWorkspaceRoutes.ts`, `server.ts`):** Google ile Oturum Açma (`/api/auth/google` ve `/auth/google`) ile Google Workspace bağlantısı (`/api/google-workspace/oauth/url`) birbirinden ayrıldı; CSRF `state` + tarayıcıya bağlı `HttpOnly` nonce çerezi ve minimal kapsamlar uygulandı; ortam değişkenleri yoksa dürüst `501` döner.
- **Çift Yönlü Google Takvim Eşitleme (`googleWorkspace.ts`, `SettingsControlWorkspace.tsx`):** `push`/`pull`/`bidirectional` yönleri, `calendar_sync_token` artımlı çekme, otomatik refresh token yenileme, `google_event_id` tekilleştirme, uzak silme işleme, etag/zaman damgası çakışma tespiti, çakışma çözüm ucu, yeniden deneme sayacı ve eşitleme günlüğü eklendi. Hostinger Mail (SMTP/IMAP) birincil e-posta altyapısı olarak korundu.

### Aşama 7 — İdempotent Otomasyonlar, Bildirim Tercihleri ve Sessiz Saatler
- **Bildirim Politikası (`notificationPolicy.ts`, `db.ts`, `automationIntegrationsRoutes.ts`):** `createDedupedNotificationAsync` tekilleştirme anahtarlarına ek olarak kullanıcı bazlı kategori tercihlerini ve `Europe/Istanbul` saat dilimindeki sessiz saatleri (`quietHoursEnabled`, `quietHoursStart`, `quietHoursEnd`) otomatik hatırlatmalar için uygular.
- **10 Kanonik Otomasyon Kuralı (`automation/engine.ts`):** Geciken görevlerde hem atanan kişiye hem aktif birim koordinatörüne bildirim, etkinlik hazırlık görevleri (`EV-{id}-PREP`), yaklaşan proje kilometre taşı hatırlatmaları (`project-milestone-reminders`), toplantı sonrası aksiyon takibi (`meeting-action-followup`), etkinlik sonrası değerlendirme görevleri (`post-event-review-generator`, `EV-{id}-REV`), gerçek `tasks.resolution_id` ile YK karar takibi ve insan onay kuyruğu tamamlandı.

### Aşama 8 — Doğrulama, Güvenlik & Çoklu Rol Tarayıcı Testleri
- `npm test`: **87 geçen, 0 başarısız, 1 atlanan** (isteğe bağlı canlı MySQL testi — `TEST_MYSQL_URL` tanımlı değil).
- `npm run build` ve `npm run lint` (`tsc --noEmit`): 0 hata.
- Headless Chromium ile 7 rolün tamamında Masaüstü (`1440×900`) ve Mobil (`390×844`) görünümlerde 16/16 ekran 0 hata ve 0 yatay taşma ile doğrulandı.

## [2.7.0] — Kurumsal Yönetim Üssü UX/UI, Rol Odaklı Arayüz, İlerleme Çizelgesi ve Tam Kullanıcı Yaşam Döngüsü

### Tasarım Sistemi, Marka Varlıkları & Rol Odaklı Kullanım Kolaylığı
- **Sakin Editoryal Tasarım Dili (`index.css`, `CmpUi.tsx`):** Yüzey paleti sıcak kırık beyaz (`#F7F5F0`), saf beyaz (`#FFFFFF`) ve keskin `#E5E1D8` hatlara geçirildi; gereksiz kart sıçrama efektleri sadeleştirilip 15 yaşındaki gönüllüden 55 yaşındaki koordinatöre kadar her yaştan kullanıcının rahatlıkla tarayabileceği yüksek okunabilirlik sağlandı.
- **Gerçek Marka Logosu & Kararlı Giriş Portalı (`CmpBrandLogo.tsx`, `LoginView.tsx`):** Transparan beyaz ÇMP marka logosu ve konser görseli doğrudan Vite asset hattına alındı; TR/EN dil geçişinde metin satırı kırılmasından doğan kayma sabitlendi ve masaüstü görünüm ilk ekrana kaydırmasız sığdırıldı.
- **Rol & UID Odaklı Kenar Çubuğu + `⌘K` Hızlı Erişim (`App.tsx`, `OverviewDashboard.tsx`, `CommandPalette.tsx`):** Sol menü rol bazlı 5–6 odak girişine indirildi; kalan tüm kurumsal modüller `"Diğer Araçlar"` alt çekmecesinde ve `⌘K` komut paletinde erişilebilir kılındı. `OverviewDashboard` rolüne özel ("Bugün Neye Odaklanmalıyım?") hızlı özet ve aksiyon kartları eklendi.

### Yeni Özellikler, Çapraz Bağlantılar & Kullanıcı Yaşam Döngüsü
- **Birleşik Kurumsal İlerleme Çizelgesi (`/timeline`, `timelineRoutes.ts`, `TimelineWorkspace.tsx`):** Projeleri, görevleri, etkinlikleri ve sanat açık çağrılarını `Hazırlık → Başvuru & Çağrı → Değerlendirme → Yürütme → Raporlama` aşamalarında toplayan merkezi takip ekranı. `external_collaborator` için `403`, İK başvuruları için sıfır aday kişisel verisi sızıntısı sağlar.
- **Görevler ↔ Takvim Çapraz Bağlantısı (`TasksWorkspace.tsx`, `CalendarWorkspace.tsx`):** Görev detayından ve üst başlıktan Takvim görünümüne, Takvim etkinlik detayından ilgili Görev Panosuna ve İlerleme Çizelgesine doğrudan geçiş eklendi.
- **Tam Kullanıcı Yaşam Döngüsü & Profil/Birim Editörü (`GovernanceWorkspace.tsx`, `organizationRoutes.ts`, Migration `006`):** `PATCH /api/users/:id` (ad, e-posta, telefon, ünvan, global rol, e-posta doğrulama ve birim üyelikleri senkronizasyonu), `PATCH /api/users/:id/status` (`freeze` / `reactivate` / `archive` / `restore` + otomatik oturum/makam/kanal temizliği), `POST /api/users/:id/force-password-reset` ve `POST /api/users/:id/revoke-sessions` eklendi. `POST /api/auth/change-password` zorunlu parola yenileme bayrağını (`mustResetPassword`) otomatik sıfırlar.
- **İK & Açık Çağrı Atama / Karar Notları (`UnitWorkspaceView.tsx`, `EnterpriseModulesWorkspace.tsx`):** İK başvurularında dinamik birim seçimi, değerlendirmeye sorumlu atama ve karar notu kaydı; Sanat açık çağrılarında doğru başvuru/çağrı ayrımı ve kör jüri atama/karar notu desteği tamamlandı.

## [2.6.0] — Kurumsal Marka Logosu, Birleşik Tasarım Tamamlanması, Denetimli Kullanıcı Yaşam Döngüsü, Ayarlar Kontrol Merkezi ve Performans/Animasyon İyileştirmeleri

### Kurumsal Kimlik, Giriş Portalı & Birleşik Tasarım Sistemi
- **Resmi Çağdaş Müzik Platformu Vektör Logosu (`CmpBrandLogo.tsx`):** Yüklenen resmi marka kılavuzuna uygun geometrik `çağdaş / müzik / platformu` logosu ve iç içe geçen dikdörtgenler amblemi; Giriş ekranı, açılır/daraltılmış (`72px`) kenar çubuğu, Sanatçı Portalı, açılış yükleyicisi ve `index.html` favicon'una entegre edildi.
- **Giriş Ekranı Tam Ekran Sığdırma (`LoginView.tsx`):** Masaüstü görünüm (`1440×900`, `1280×800`, `1920×1080`) `lg:h-[100dvh]` içine optimize edildi; altbilgi dahil tamamı kaydırma gerektirmeden ilk ekranda görünür.
- **Modernize Edilen 3 Çalışma Alanı:** `Birimler & Yetkiler` (`GovernanceWorkspace.tsx`), `CMP Intelligence` ve `Denetim Kayıtları` (`SharedModulesWorkspace.tsx`) tamamen birleşik `Genel Durum` tasarım sistemine, KPI kartlarına, Koyu Mod uyumuna ve akıcı geçiş animasyonlarına geçirildi.
- **Yeniden Kurgulanan Ayarlar & Sistem Kontrol Merkezi (`SettingsControlWorkspace.tsx`):** 5 sekmeli modern kontrol merkezi (Görünüm & Erişilebilirlik, Bildirim & Oturumlar, Hesap & Yetki Kapsamı, Entegrasyonlar & API, Sistem Sağlığı & Altyapı); kalıcı Koyu Mod (`cmp_theme`) ve Azaltılmış Hareket (`cmp_reduced_motion`) erişilebilirlik anahtarları eklendi.
- **Akıcı Animasyonlar & Hız:** `src/index.css` içine GPU hızlandırmalı `cmp-page-enter`, `cmp-card-lift`, `cmp-stagger`, `cmp-modal-enter` geçişleri ve `html.cmp-reduced-motion` desteği eklendi; ikincil çalışma alanları `React.lazy()` ile tembel yükleniyor.
- **Görev Kontrol Listesi İyileştirmesi (`TasksWorkspace.tsx`):** Dairesel onay kutuları, üstü çizili tamamlanma görünümü ve tüm maddeler tamamlandığında zümrüt vurgu bandı eklendi.

### Denetimli Kullanıcı Oluşturma / Silme RBAC & Rol Test Hesapları
- **4 Yetkili Rol İçin Kullanıcı Yaşam Döngüsü:** `src/domain/authorization.ts` (`canManageUsers`, `canCreateUserWithRole`, `canDeleteTargetUser`), `POST /api/users` ve `DELETE /api/users/:id` uçları eklendi. Genel Sanat Yönetmeni, Genel Sekreter, aktif İK Birim Koordinatörü ve aktif İK Birim Sorumlusu yeni hesap açabilir, davet üretebilir ve kullanıcı kaldırabilir.
- **Güvenlik & Zorunlu Denetim Kaydı:** Kendi hesabını silme ve GSY dışındaki rollerin GSY/GS oluşturma veya silme girişimleri sunucuda `403` ile engellenir; kaldırılan kullanıcının oturumları anında kapatılır (`401`), makamları temizlenir ve tüm işlemler gerekçesiyle birlikte `audit_logs` (`user_created`, `user_deleted`) tablosuna yazılır.
- **Rol & Yetki İnceleme Hesapları (`scripts/seed-role-test-accounts.ts`):** Geliştirme/QA veritabanı için tüm 20 rol ve birim yetki seviyesinden (GSY, Genel Sekreter, 5 Birim Koordinatörü, 5 Birim Sorumlusu, 5 Birim Üyesi, Ensemble Müzisyen, Danışma Kurulu, Dış Sanatçı) idempotent test hesabı oluşturucu eklendi (üretimde otomatik çalışmaz, gerçek hesaplara dokunmaz).

## [2.5.0] — Birleşik Tasarım Sistemi, Sürükle-Bırak & Whiteboard, AES-256-GCM Şifreleme, Kurumsal Modüller ve %100 Asenkron MySQL Üretim Hazırlığı

### Üretim Öncesi MySQL Geçişi & Dağıtım Hazırlığı
- **%100 Asenkron `dbClient` Geçişi:** Eski 8 rota grubunun tamamı (`authRoutes`, `connectRoutes`, `tasksRoutes`, `sharedRoutes`, `unitModulesRoutes`, `ensembleRoutes`, `secretariatRoutes`, `organizationRoutes`), `middleware/auth.ts`, `ai/orchestrator.ts` ve `db.ts` (`seedInitialWorkspaceTemplatesAsync`, tekilleştirilmiş `initPromise`) tamamen asenkron merkezi `dbClient` mimarisine geçirildi; eski senkron `writeAuditLog` ve `getGovernanceSnapshot` dışa aktarımları kaldırıldı.
- **SQLite Bağımsızlığı & Taşınabilir SQL:** `better-sqlite3` yalnızca yerel SQLite modunda tembel (`lazy`) yüklenecek şekilde izole edildi; tüm üretim kodundaki `ON CONFLICT`, `INSERT OR REPLACE`, `datetime('now', ...)` ve `MAX(a, b)` ifadeleri MySQL 8 / MariaDB / SQLite taşınabilir SQL ve `utcNowSql()` / `utcOffsetSql()` yardımcılarıyla değiştirildi.
- **Express 4 Asenkron Hata Koruması:** Tüm 13 rota dosyası `createAsyncRouter()` (`src/server/middleware/asyncRouter.ts`) ve merkezi JSON hata yakalayıcı ile güvenceye alındı.
- **MySQL Strict-Mode & İdempotent Migrasyonlar (`001`–`004`):** `mysqlMigrations.ts` içindeki tüm 129 `TEXT/LONGTEXT/JSON NOT NULL` sütunu MySQL 8.0 / MariaDB strict-mode (`ER_NO_DEFAULT_FOR_FIELD`) uyumu için `NULL` destekli hâle getirildi; Migration `004` `ALTER TABLE` ifadeleri `INFORMATION_SCHEMA.COLUMNS` kontrolüyle idempotent yapıldı; `safeJsonParse` MySQL 8 native JSON ve MariaDB `Buffer` değerlerini destekleyecek şekilde güçlendirildi; `mysql2` havuzuna `DB_SSL` ve `decimalNumbers: true` eklendi.
- **Doğrulama & Aktarım Araçları:** `scripts/verify-mysql-prod.ts` (`npm run db:verify-mysql`) ve `src/server/database/mysql-compat.test.ts` eklendi; `scripts/sqlite-to-mysql.ts` tüm Migration `004` tablolarını kapsayacak şekilde güncellendi.

### Tasarım Bütünlüğü, Kenar Çubuğu & Navigasyon
- Tüm çalışma alanlarında tek tip tasarım sistemi (`#F9F9F9` arka plan, `#FFFFFF` yüzey, `#F3F3F3` ikincil yüzey, `#E8E8E8` kenarlık, `#1A1C1C` metin, `#434655` ikincil metin, `#004AC6` / `#2563EB` kurumsal mavi; `DM Sans` + `Poppins` + `Material Symbols Outlined`) uygulandı; eski krem/bej tonlar ve `font-serif` sınıfları çalışma alanlarından tamamen temizlendi.
- Daraltılmış kenar çubuğunda (`72px`) logo ile daraltma düğmesinin çakışması dikey yerleşimle giderildi; 8 gruplu temiz navigasyon hiyerarşisi (`01 · Çalışma Alanı` – `08 · Sistem Yönetimi`) eklendi.
- Koordinatörlük çalışma alanlarında masaüstü çift sekme çubuğu kaldırıldı (`lg:hidden`) ve birim modülleri (Görevler, Takvim, Connect, E-posta, Anketler, Etkinlikler, Projeler, Ensemble) birim içinden çıkmadan satır içi (`inline`) çalışacak şekilde bağlandı.
- Görevler, ÇMP Connect ve Üye Profillerinde gereksiz sabit popup/modal katmanları yerine sayfa içi (`inline`) panel ve ayrıntı görünümlerine geçildi.

### Gerçek Sürükle-Bırak (Drag & Drop) ve İnteraktif Whiteboard Sistemi
- **Kurumsal Çoklu Takvim (`/calendar`):** Ay, Hafta (Saatlik `09:00–21:00`), Gün ve Ajanda görünümleri; sürükle-bırak ile tarih/saat taşıma, çakışma tespiti, etki analizi ve onay önerisi, Geri Al (Undo), sürüm çakışma koruması (`409 Conflict`) ve mobil/klavye erişilebilir taşıma kontrolleri.
- **Organizasyon & Teşkilat Şemaları (`/diagrams`):** Yalnızca **Genel Sanat Yönetmeni** ve aktif **İnsan Kaynakları Koordinatörü** erişimine açık (diğer tüm rollerde menüden gizli ve API'de `403`), serbest kutu sürükleme/boyutlandırma, `Shift+Tık` çoklu seçim, yatay/dikey hizalama, SVG bezier bağlantı çizgileri, yakınlaştırma/kaydırma, ızgaraya hizalama, otomatik yerleşim, geri al/yinele, `409` eşzamanlılık kilidi ve sürüm geçmişi.
- **Kalıcı Sıralama & Sürükle-Bırak Yükleme:** Görevler Kanban+Tablo sıralaması (`PATCH /api/tasks/reorder`), Proje aşamaları (`PATCH /api/projects/:id/milestones/reorder`), Belge sıralaması ve sürükle-bırak dosya yükleme (`PATCH /api/documents/reorder`), Ensemble ve Sanatçı Portalı sürükle-bırak nota yükleme, kullanıcı bazlı Panel widget sıralaması (`GET/PUT /api/settings/dashboard-layout`).

### ÇMP Connect, Güvenlik & Yeni Kurumsal Modüller
- **ÇMP Connect (`/connect`):** Referans arayüze birebir hizalandı; tüm kanal ve DM mesajları sunucuda gerçek **AES-256-GCM** (`enc:v1:...`) ile şifrelenerek saklanır, yetkili katılımcılara çözülerek iletilir. Ayarlar ekranında canlı şifreleme durumu gösterilir.
- **Zengin Üye Profilleri (`/members/:id`):** Hakkımda, eğitim, hobiler, uzmanlıklar, çalgılar, görev istatistikleri ve ilişkili kayıtlar doğrudan sayfa içi profil görünümünde sunulur.
- **Yeni Kurumsal Modüller (`004_unified_enterprise_platform` SQLite + MySQL DDL):** Kaynak Geliştirme & Fon Takibi (`/funding`, resmi `https://` URL doğrulama ve dernekleşme uygunluk statüleri), İzole Sanatçı & Besteci Portalı (`/artist-portal`, `external_collaborator` için iç API'lere `403` bariyeri), Erişilebilirlik Merkezi (`/accessibility`, 5 aşamalı Braille hattı, mekan profilleri, dijital QA), Kurumsal Bilgi Grafiği (`/knowledge-graph`, yeniden kullanılabilir `<RelatedRecordsPanel />` ve `<UniversalCommentsPanel />`), 10 Kurumsal Operasyon Modülü (`Sözleşmeler`, `Bütçe`, `Açık Çağrılar`, `13 Aşamalı Prodüksiyon Yaşam Döngüsü`, `Medya Arşivi`, `Gönüllüler`, `Stratejik Plan`, `Risk & Uyum`, `İç Destek`, `Şablonlar / Özel Alanlar / Kayıtlı Görünümler / Denetimli CSV-JSON Dışa Aktarım`) ve Otomasyon İnsan Onay Kuyruğu.

### Doğrulama
- **44/44 otomatik test** (`domain.test.ts`: 18 + `database.test.ts`: 9 + `security.test.ts`: 17) başarıyla geçti.
- `npm run build` ve `npm run lint` (`tsc --noEmit`) 0 hata.
- Headless Chromium (`1440×900` Masaüstü ve `390×844` Mobil) üzerinde 0 konsol/sayfa hatası, 0 yatay taşma ve daraltılmış kenar çubuğunda 0 çakışma doğrulandı.

## [2.4.0] — Unified Institutional Operating System, Hostinger MySQL, Automation & UI/UX Redesign

### Veritabanı & Hostinger MySQL Production Altyapısı
- Gerçek `mysql2/promise` bağlantı havuzu (`src/server/database/client.ts`) ve merkezi konfigürasyon doğrulayıcı (`src/server/database/config.ts`) eklendi; `DATABASE_URL` ile `DB_*` çakışmaları ve production ortamında sessiz SQLite geri dönüşü engellendi.
- `InnoDB` / `utf8mb4_unicode_ci` uyumlu MySQL migrasyonları (`001_cmp_core_base`, `002_cmp_core_evolution_tables`, `003_institutional_systems_automation_integrations`) ve SQLite `003` migrasyonu eklendi.
- `scripts/migrate.ts`, `scripts/sqlite-to-mysql.ts` ve `GET /api/health` gerçek veritabanı sağlık kontrolü eklendi.
- `server.ts`, Hostinger uyumlu `0.0.0.0:${PORT}` dinleme ve başlangıçta `await initDatabase()` doğrulaması ile güncellendi.

### Giriş Portalı & Panel UI/UX Yeniden Tasarımı
- Referans giriş tasarımı `/docs/design-references/login-portal-reference.html` konumuna bozulmadan arşivlendi.
- `LoginView.tsx`, referans HTML ile görsel olarak birebir hizalandı (`#0c1527` koyu lacivert sol panel + `.score-lines`, konser görsel kartı, `#F9FAFB` sağ panel, Yetkili/Müzisyen sekmeleri, TR/EN seçici, boş girdiler, dürüst yapılandırılmamış Google/Apple butonları, `#080d19` tam genişlik altbilgi).
- Panel genelinde `DM Sans` / `Poppins` + `Material Symbols Outlined` tasarım sistemi, daraltılabilir 256px/72px kenar çubuğu, 64px sabit üst bar, bağımsız kaydırılabilir ana içerik ve `OverviewDashboard.tsx` (karşılama kartı, gerçek veritabanı KPI'ları, `#2F3131` öncelik kartı, sıfır-veri boş durumları) hayata geçirildi.
- `InstitutionalFooter.tsx` sahte ISO rozetleri olmaksızın dürüst `v2.4.0` kurumsal altbilgi olarak güncellendi.

### Yeni Kurumsal Sistemler (Arka Yüz + Ön Yüz + Yetkilendirme)
- **Üye Merkezi (`/members`):** Üye dizini, sanatsal uzmanlık/çalgı/çalışma alanı profili, gizlilik kontrollü telefon görünürlüğü, oryantasyon kontrol listesi ve rozet takdiri.
- **Bilgi Bankası (`/knowledge`):** Kurum, birim, yürütme ve ensemble kapsamlı kılavuzlar; erişilebilirlik rehberi filtresi; CMP Intelligence aramasına `[KB-id]` atıflı ve yetki filtreli entegrasyon.
- **İlişkiler CRM (`/relations`):** Kurum/kişi dizini ve etkileşim günlüğü (sadece yetkili koordinatörlük ve yönetim erişimi).
- **Etki & Analitik (`/analytics`):** Gerçek SQL sorgularıyla hesaplanan görev, etkinlik, birim ve proje metrikleri (Recharts + boş durumlar).
- **Varlık & Telif Yönetimi (`/assets`):** Enstrüman, nota, dijital lisans ve telif envanteri.
- **Kaynak & Rezervasyon Yönetimi (`/resources`):** Çakışma kontrollü (`409 Conflict`) stüdyo, prova salonu ve ekipman rezervasyonu.
- **Gerçek Etkinlik QR Check-In (`/events`):** `qrcode` kütüphanesiyle etkinlik bazlı gerçek QR PNG üretimi, katılımcı QR check-in ve doğrulama.

### Otomasyon Merkezi & Harici Entegrasyonlar
- **Otomasyon Merkezi (`/automation`):** 7 çekirdek kurumsal otomasyon kuralı, görsel `Tetikleyici → Koşul → Eylem` oluşturucu, Dry-Run simülasyonu, canlı çalıştırma, idempotency, DB kilitlemeli Hostinger Cron CLI (`scripts/cron-runner.ts`) ve çalışma geçmişi.
- **Ayarlar & Dış Entegrasyon Kontrol Merkezi (`/settings`):** Bildirim tercihleri, aktif oturumlar, canlı veritabanı ve migrasyon durumu, dürüst harici entegrasyon matrisi, Bearer + HMAC-SHA256 (`X-CMP-Signature`) + `Idempotency-Key` korumalı `/api/external/v1/sync`, API anahtarı üretimi/iptali ve SSRF korumalı HTTPS webhook kaydı.

### Doğrulama & Temizlik
- 38/38 otomatik test (`domain.test.ts` 17 + `database.test.ts` 8 + `security.test.ts` 13) başarıyla geçti.
- Headless Chromium ile 5 ekran boyutunda (`1440×900`, `1280×800`, `768×1024`, `390×844`, `360×800`) 0 konsol/sayfa hatası ve 0 yatay taşma ile görsel doğrulama tamamlandı.
