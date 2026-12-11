# Tasarım Sistemi & Giriş Portalı Referansı (`v2.4.0`)

## 1. Giriş Portalı Referansı
- Orijinal referans HTML dosyası bozulmadan `/docs/design-references/login-portal-reference.html` konumunda saklanır.
- `src/components/LoginView.tsx`, referans düzeni birebir uygular:
  - **Sol Panel (`#0c1527`):** `.score-lines` dizek arka planı, ÇMP logosu, konser fotoğrafı kartı ve Türkçe kurumsal alıntı.
  - **Sağ Panel (`#F9FAFB`):** Boş başlangıç girdileri (ön doldurma veya demo kullanıcı bilgisi yok), `Yetkili Girişi` / `Müzisyen Girişi` sekmeleri, `TR/EN` dil seçici, `#2563EB` ana giriş butonu, ortalanmış `veya` ayırıcısı, dürüst yapılandırma durumlu Google/Apple butonları, davet aktivasyonu, şifre sıfırlama ve ilk kurulum (GSY) akışı.
  - **Altbilgi (`#080d19`):** Tam genişlikte koyu kurumsal altbilgi.

## 2. Panel UI/UX Sistemi
- **Tipografi:** `DM Sans` (arayüz), `Poppins` (başlıklar), `Material Symbols Outlined` + `Lucide React` ikonografi.
- **Yerleşim:** Masaüstünde `100dvh` kilitli iskelet, daraltılabilir sol kenar çubuğu (`256px` / `72px`), `64px` sabit üst çubuk (ekmek kırıntısı, `⌘K` komut paleti, hızlı görev, bildirimler, tema geçişi) ve bağımsız kaydırılabilir ana içerik alanı.
- **Özet Panel (`OverviewDashboard.tsx`):** Karşılama kartı, gerçek veritabanı KPI kartları, `#2F3131` koyu öncelik kartı ve sahte veri içermeyen sıfır-durum rehberliği.
- **Dürüst Altbilgi (`InstitutionalFooter.tsx`):** Gerçek sürüm (`v2.4.0`) ve kurumsal bilgi; doğrulanmamış ISO 27001 / sertifika rozetleri içermez.
- **Duyarlılık:** `1440×900`, `1280×800`, `768×1024`, `390×844` ve `360×800` ekran boyutlarında 0 yatay taşma ile doğrulanmıştır.
