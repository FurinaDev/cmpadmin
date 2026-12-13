# CMP OS v4.0.0 — Kod Tabanı Denetimi & Hedef Mimari Raporu (Aşama 1)

**Tarih:** 2026  
**Kapsam:** Mevcut CMP OS v3.4.0 modüler monolitinin (`React 19 + Vite 8 + TypeScript + Tailwind CSS v4 + Express 4 + mysql2/promise + better-sqlite3 + @google/genai`) **CMP OS — Kurumsal ve Girişim Yönetim Sistemi (v4.0.0)** hedefine evrilmesi.

---

## 1. Mevcut Kod Tabanı Envanteri (`KEEP / IMPROVE / MERGE / REMOVE`)

| Alan / Modül | Mevcut Dosyalar | Karar | Gerekçe & v4.0.0 Aksiyonu |
|---|---|---|---|
| **Kimlik Doğrulama, CSRF, Oturum & Alan Şifreleme** | `src/server/middleware/auth.ts`, `src/server/security.ts`, `src/server/crypto/fieldEncryption.ts` | **KEEP** | HttpOnly/SameSite çerezler, CSRF doğrulaması, scrypt hash, AES-256-GCM şifreleme sağlam ve test edilmiş. |
| **Çift Veritabanı Katmanı (`mysql2/promise` + `better-sqlite3`)** | `src/server/database/config.ts`, `client.ts`, `migrations.ts`, `mysqlMigrations.ts` | **IMPROVE** | Production'da katı MySQL sözleşmesi korunur; **Migration 014** ile çoklu varlık (entity), Parantez Derneği, Girişimler, Hukuki Alanlar, GS Yönetim Masası, kapasite tahmini, teknik rider ve delege posta kutuları 1:1 SQLite/MySQL uyumuyla eklenir. |
| **Yetkilendirme Çekirdeği (RBAC/ABAC)** | `src/domain/authorization.ts`, `src/domain/governance.ts`, `src/domain/boardVoting.ts` | **IMPROVE** | Mevcut Danışma Kurulu izolasyonu, GSY görünürlük≠onay ayrımı ve YK oylama politikası korunur; üzerine **varlık bazlı (`entity_memberships`)** erişim, **Hukuk Danışmanı çapraz izolasyonu** (`parantez_legal` ↔ `cmp_legal`) ve **delege posta kutusu yetkisi** eklenir. |
| **Genel Durum Paneli (Overview Dashboard)** | `src/components/OverviewDashboard.tsx` | **IMPROVE** | Tek satırlık doğal dil **Hızlı Yakalama & Direktif Çubuğu**, **Gerçek Birim Kapasite & Operasyonel Risk** paneli ve sadeleştirilmiş sıfır-hap (zero-pill) editoryal hiyerarşi ile güncellenir. |
| **Genel Sekreterlik & Yürütme Kurulu** | `src/components/SecretariatWorkspace.tsx`, `src/server/routes/secretariatRoutes.ts`, `boardVotingRoutes.ts` | **IMPROVE** | Mevcut YK toplantı/tutanak/oylama yapısı korunur; ek olarak **Genel Sekreterlik Operasyonel Yönetim Masası (`SgCommandDeskWorkspace`)** ve **Kurucu Özet / Eskalasyon Kuyruğu** eklenir. |
| **Birim Çalışma Alanları & İletişim Stüdyosu** | `src/components/UnitWorkspaceView.tsx`, `src/server/routes/unitModulesRoutes.ts` | **IMPROVE** | 5 aktif koordinatörlük korunur (pasif/gelecek birimler görünmez). Kurumsal İletişim içerik kartı **Aşamalı Açılım (Progressive Disclosure)** 28 alanlı prodüksiyon akışına yükseltilir; çekim tarihi eklendiğinde takvim + hazırlık görevi otomatik bağlanır. |
| **Projeler & Etkinlikler** | `src/components/ProjectsEventsSurveysWorkspace.tsx`, `src/components/TasksWorkspace.tsx` | **IMPROVE** | Etkinlik tek kayıt mimarisi güçlendirilir; düzenlenebilir **Teknik Rider** (enstrüman, mikrofon, sehpa, sandalye, ses/ışık), yazdırılabilir/PDF çıktı ve salt okunur paylaşım bağlantısı (`/api/public/rider/:token`) eklenir. |
| **E-posta Merkezi (Hostinger IMAP/SMTP)** | `src/components/MailCenterWorkspace.tsx`, `src/server/integrations/hostingerMail.ts` | **IMPROVE** | 7 resmi kurumsal posta kutusu (`efe.ozkan@`, `pinar.azizoglu@`, `etkinlik@`, `ik@`, `iletisim@`, `sanat@`, `proje@cagdasmuzik.com`), Kurucu tarafından açıkça yetki devredilebilen **delege posta kutusu erişimi** (`mailbox_delegations`), denetim logu ve dürüst bağlantı testi eklenir. |
| **Ekip & Organizasyon Şeması** | `src/components/GovernanceWorkspace.tsx`, `src/components/DiagramsWorkspace.tsx` | **MERGE / IMPROVE** | Çoklu varlık destekli interaktif **Görsel Organizasyon Haritası (`VisualOrgMap`)** eklenerek kişi kartları ve hiyerarşi tek merkezde görselleştirilir; mevcut yetki yönetimi bozulmadan korunur. |
| **Ensemble Consensus & Sanatçı Portalı** | `src/components/EnsembleWorkspace.tsx`, `src/components/ArtistPortalWorkspace.tsx` | **KEEP** | Parti izolasyonu, Braille takibi ve dış sanatçı izolasyonu eksiksiz çalışmaktadır. |
| **CMP Connect, Takvim, Otomasyon, Bilgi Bankası** | `src/components/ConnectWorkspace.tsx`, `CalendarWorkspace.tsx`, `AutomationCenterWorkspace.tsx` | **KEEP** | Mevcut kurallar, sessiz saatler ve Google Workspace senkronizasyon altyapısı korunur. |
| **Parantez Derneği Çalışma Alanı** | *(Yeni — `ParantezWorkspace.tsx`)* | **ADD** | Bağımsız gençlik derneği olarak kuruluş süreci, ayrı üyelik, dernek organları (YK/DK/GK/Komisyonlar), tüzük sürümleri, **CMP'den tamamen izole dernek mali kayıtları** ve izlenebilir CMP↔Parantez destek kayıtları. |
| **Sosyal İnovasyon & Girişimler Merkezi** | *(Yeni — `VenturesWorkspace.tsx`)* | **ADD** | **SanatSahnede**, **OyuneKipman.com** ve dinamik **Yeni Girişim Oluştur** modülü; interaktif 9 bloklu **Görsel İş Modeli Kanvası**, yol haritası, yatırımcı hattı ve ayrı girişim finansı. |
| **Hukuki Danışmanlık Alanları** | *(Yeni — `LegalCounselWorkspace.tsx`)* | **ADD** | **Parantez Hukuk Alanı** ve **CMP Hukuk Alanı** — çapraz avukat erişimi API seviyesinde `403` ile kapatılmış, her görüntüleme/işlem denetim loglu. |
| **Sahte KPI / Sabit Kapasite / Gönüllü Sıralaması** | *(Hiç eklenmeyecek / mevcut yerlerde sıfırlanacak)* | **REMOVE** | Hiçbir uydurma yüzde, gönüllü liderlik tablosu veya doğrulanmamış "bağlı" entegrasyon rozeti bulundurulmaz. |

---

## 2. Çoklu Varlık (Multi-Entity) & Yetki İzolasyonu Sözleşmesi

Tek kullanıcı kimliği (`users.id`) birden fazla yapıda bağımsız roller taşıyabilir (`entity_memberships`), ancak **bir yapıdaki üyelik başka bir yapıya otomatik erişim vermez**:

1. **Çağdaş Müzik Platformu (CMP)** — `entity_type: 'platform'`
   - 5 aktif koordinatörlük + Ensemble Consensus + Yürütme Kurulu + Bağımsız Danışma Kurulu (izole).
2. **Parantez Derneği** — `entity_type: 'association'`, `legal_status: 'pre_incorporation'`
   - Kuruluş tamamlanmadan tüzel kişilik kazanmış gibi davranmaz.
   - Dernek üyeleri CMP gönüllülerinden ayrı tabloda (`parantez_members`) tutulur.
   - Dernek finansı CMP `budget_entries` tablosundan ayrı `parantez_finances` tablosunda tutulur; CMP→Parantez destekleri `inter_entity_records` ile izlenir.
3. **Girişimler (`SanatSahnede`, `OyuneKipman.com`, dinamik girişimler)** — `entity_type: 'venture'`
   - Her girişimin kendi kanvası, yol haritası, yatırımcı hattı, ekibi ve izole finansı bulunur.
4. **Hukuki Danışmanlık Alanları (`parantez_legal`, `cmp_legal`)**
   - `legal_counsel_parantez` rolü yalnızca `parantez_legal` kayıtlarını görür; `cmp_legal` ve CMP iç operasyonlarına erişim `403`.
   - `legal_counsel_cmp` rolü yalnızca `cmp_legal` kayıtlarını görür; `parantez_legal` ve Parantez iç kayıtlarına erişim `403`.
   - Hukuki danışmanlık modülü sistemin yasal avukatlık hizmeti yerine geçmediğini açıkça belirtir.

---

## 3. Gerçek Kapasite & Operasyonel Risk Hesaplama Modeli (`src/domain/capacityRisk.ts`)

- **Varsayılan Pencere:** Önümüzdeki **14 gün** (`7 / 14 / 30` gün seçilebilir).
- **Net Kullanılabilir Kapasite:** Birimdeki aktif üyelerin `weekly_hours_capacity` değerleri müsaitlik durumuna göre ayarlanır ve bir kişi $N$ birimde aktifse haftalık kapasitesi $1/N$ oranında paylaştırılır (**asla çift sayılmaz**).
- **Tahmini İş Yükü:** Pencere içindeki aktif görevlerin `estimated_hours` toplamı + atanmamış birim görevleri (birim talebine dahil edilir, gönüllülere uydurma biçimde dağıtılmaz).
- **Dürüst Gösterim:** Net kapasite $0$ ise yüzde `null` döner ve arayüzde `"Veri yetersiz"` gösterilir. Kapasite $> \%100$ ise gerçek aşırı yük oranı gösterilir.
- **Bağımsız Operasyonel Risk:** Kapasite yüzdesinden ayrı olarak gecikmiş görevler, yaklaşan kritik teslimler, blokeli işler ve atanmamış görev sayısına göre `normal` (Yeşil), `attention` (Sarı), `high` (Turuncu) veya `critical` (Kırmızı) düzeyi ve açık Türkçe gerekçeleri hesaplanır.
