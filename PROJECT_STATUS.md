# PROJECT_STATUS.md — ÇMP Core Gerçek Durum Raporu (`v2.6.0`)

| Alan | Durum | Doğrulama Notu |
|---|---|---|
| **Giriş Portalı (`LoginView.tsx`) & Resmi Kurumsal Logo** | Tamamlandı | Resmi **Çağdaş Müzik Platformu** geometrik vektör logosu (`CmpBrandLogo.tsx`) ve favicon entegre edildi; `1440×900` ve `1280×800` masaüstü ekranlarda altbilgi dahil 0px dış kaydırma ile tam ekran sığar. |
| **Birleşik Tasarım Sistemi (Tüm Modüller + Dark Mode)** | Tamamlandı | `Birimler & Yetkiler`, `CMP Intelligence`, `Denetim Kayıtları`, `Ayarlar & Sistem`, `Görevler`, `ÇMP Connect 2.0` ve tüm kurumsal çalışma alanları `#F9F9F9`/`#FFFFFF`/`#004AC6` tasarım sistemine, akıcı geçiş animasyonlarına ve kalıcı Koyu Mod + Azaltılmış Hareket desteğine kavuştu. |
| **Denetimli Kullanıcı Oluşturma & Silme RBAC** | Tamamlandı | Genel Sanat Yönetmeni, Genel Sekreter, İK Birim Koordinatörü ve İK Birim Sorumlusu için doğrudan hesap açma (`POST /api/users`) ve kaldırma (`DELETE /api/users/:id`) yetkisi; yetki yükseltme engeli, anında oturum iptali ve zorunlu `user_created` / `user_deleted` denetim kayıtları aktif. |
| **Ayarlar & Sistem Kontrol Merkezi (`SettingsControlWorkspace.tsx`)** | Tamamlandı | 5 sekmeli modern kontrol merkezi: Görünüm & Erişilebilirlik, Bildirim & Oturumlar, Hesap & Yetki Kapsamı, Entegrasyonlar & API (Google Workspace + HMAC `/api/external/v1/sync` + HTTPS Webhook) ve Sistem Sağlığı & Altyapı. |
| **Sürükle-Bırak & İnteraktif Whiteboard** | Tamamlandı | Çoklu Takvim, Organizasyon/Teşkilat Şemaları Whiteboard (`409` eşzamanlılık + sürüm geçmişi), Görev/Aşama/Belge/Widget sıralamaları veritabanına kalıcı kaydedilir. |
| **ÇMP Connect 2.0 & AES-256-GCM Şifreleme** | Tamamlandı | Kanal ve DM mesajları `enc:v1:` AES-256-GCM ile şifrelenerek saklanır; yetkili katılımcılara çözülerek iletilir. |
| **İzole Sanatçı Portalı & Erişilebilirlik & Fon Takibi** | Tamamlandı | `external_collaborator` yalnızca Sanatçı Portalını görür (`/api/tasks`, `/api/units`, `/api/connect/bootstrap` → `403`); Erişilebilirlik 5 aşamalı Braille hattı. |
| **Veritabanı Katmanı (%100 Asenkron `dbClient` / MySQL)** | Kod Tabanı %100 MySQL Hazır / Canlı Hostinger MySQL Doğrulaması Bekliyor | Tüm 14 rota dosyası tamamen asenkron `dbClient` ve taşınabilir SQL kullanır. `NODE_ENV=production` ortamında SQLite geri dönüşü kapalıdır. Canlı doğrulama Hostinger üzerinde `npm run db:verify-mysql` ile yapılmalıdır. |
| **Rol Test Hesapları (`scripts/seed-role-test-accounts.ts`)** | Tamamlandı (Sadece Geliştirme/QA) | Üretim ortamında otomatik çalışmaz; yerel test DB için tüm 20 rol ve birim yetki seviyesinden hesap üretir, gerçek kurucu hesaba (`efe@cagdasmuzik.com`) dokunmaz. |
| **Harici Kimlik/Posta/Gizli Anahtarlar** | Ortam Değişkeni Bekliyor | `DB_*`, `ENCRYPTION_KEY`, `SESSION_SECRET`, `CRON_SECRET` ve isteğe bağlı OAuth/SMTP/Gemini anahtarları üretim ortamında `.env` / Hostinger panelinden tanımlanmalıdır. |
| **Git Deposu** | Bu Konteynerde `.git` Yok | Çalışma alanında `.git` dizini bulunmadığı için dosyalar yerel ortama alınıp `https://github.com/FurinaDev/cmpcore` deposuna commit & push edilmelidir. |

## Test Özeti (`v2.6.0`)
- `npm test`: Tüm domain, database, MySQL uyumluluk ve HTTP güvenlik/RBAC entegrasyon testleri geçer.
- `npm run build` & `npm run lint`: 0 hata.
- Headless Chromium doğrulaması (`1440×900`, `1280×800`, `390×844`): 0 konsol/sayfa hatası, 0 yatay taşma, Giriş ekranında 0px dış dikey kaydırma.
