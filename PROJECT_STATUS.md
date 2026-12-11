# PROJECT_STATUS.md — ÇMP Core Gerçek Durum Raporu (`v2.7.0`)

| Alan | Durum | Doğrulama Notu |
|---|---|---|
| **Giriş Portalı (`LoginView.tsx`) & Şeffaf Kurumsal Logo** | Tamamlandı | Gerçek transparan **Çağdaş Müzik Platformu** marka logosu (`CmpBrandLogo.tsx`) ve konser görseli Vite asset hattıyla entegre edildi; TR/EN dil geçişinde kaydırma/sıçrama olmadan `1440×900` ve `1280×800` ekranlarda altbilgi dahil ilk ekrana sığar. |
| **Sakin Editoryal Tasarım Sistemi & Rol Odaklı Navigasyon** | Tamamlandı | Tüm platform `#F7F5F0` sıcak kırık beyaz / `#FFFFFF` / `#E5E1D8` / `#004AC6` editoryal tasarım sistemine hizalandı; rol bazlı sadeleştirilmiş sol kenar çubuğu (5–6 ana giriş + "Diğer Araçlar" alt çekmecesi), `⌘K` Hızlı Erişim (`CommandPalette.tsx`) ve tüm mevcut ~40 rota çalışır durumda korundu. |
| **Kurumsal İlerleme Çizelgesi (`TimelineWorkspace.tsx`)** | Tamamlandı | `GET /api/timeline` 5 kanonik aşamada (`Hazırlık`, `Başvuru & Çağrı`, `Değerlendirme`, `Yürütme`, `Raporlama`) projeleri, görevleri, etkinlikleri ve açık çağrıları yetki filtreli birleştirir; `external_collaborator` için `403`, İK başvuruları için sıfır kişisel veri sızıntısı doğrulanır. |
| **Kullanıcı Yaşam Döngüsü & Profil/Birim Editörü (`GovernanceWorkspace.tsx`)** | Tamamlandı | `PATCH /api/users/:id`, `PATCH /api/users/:id/status` (`freeze`/`reactivate`/`archive`/`restore`), `POST /api/users/:id/force-password-reset`, `POST /api/users/:id/revoke-sessions` ve satır içi profil/birim üyelik düzenleyicisi eklendi; tüm işlemler `audit_logs`'a işlenir. |
| **Görevler ↔ Takvim Çapraz Bağlantısı & Başvuru Atama** | Tamamlandı | `TasksWorkspace` ve `CalendarWorkspace` arasında doğrudan geçiş düğmeleri, İK başvurularında (`UnitWorkspaceView`) dinamik hedef birim + sorumlu atama + karar notu ve Sanat Açık Çağrılarında (`EnterpriseModulesWorkspace`) değerlendirme atama düzeltmeleri tamamlandı. |
| **Veritabanı Katmanı (%100 Asenkron `dbClient` / MySQL)** | Kod Tabanı %100 MySQL Hazır / Canlı Hostinger MySQL Doğrulaması Bekliyor | Migration `001`–`006` (SQLite + `InnoDB/utf8mb4` MySQL) idempotent ve asenkron `dbClient` mimarisindedir. `NODE_ENV=production` ortamında SQLite geri dönüşü kapalıdır. |
| **Harici Kimlik/Posta/Gizli Anahtarlar** | Ortam Değişkeni Bekliyor | `DB_*`, `ENCRYPTION_KEY`, `SESSION_SECRET`, `CRON_SECRET` ve isteğe bağlı OAuth/SMTP/Gemini anahtarları üretim ortamında `.env` / Hostinger panelinden tanımlanmalıdır. |
| **Git Deposu** | Bu Konteynerde `.git` Yok | Çalışma alanında `.git` dizini bulunmadığı için dosyalar yerel ortama alınıp `https://github.com/FurinaDev/cmpadmin` deposuna commit & push edilmelidir. |

## Test Özeti (`v2.7.0`)
- `npm test`: Tüm domain (`domain.test.ts`), veritabanı/MySQL uyumluluk (`database.test.ts`, `mysql-compat.test.ts`) ve HTTP güvenlik/RBAC entegrasyon testleri (`security.test.ts`) geçer.
- `npm run build` & `npm run lint`: 0 hata.
- Headless Chromium doğrulaması (`1440×900`, `390×844`): 0 konsol/sayfa hatası, 0 yatay taşma ve Giriş/Dashboard/İlerleme Çizelgesi/Yönetişim akışları doğrulandı.

