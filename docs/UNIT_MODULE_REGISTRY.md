# ÇMP Core — Dynamic Unit Module Registry

Each coordination unit in ÇMP Core operates as an independent workspace powered by `src/domain/moduleRegistry.ts`. An enabled module is only displayed and accessible if the user ALSO satisfies its permission policy (Global Role, Unit Coordinator, Delegated Unit Responsible permission, or Unit Membership).

---

## 1. Coordination Unit Packages

### 1.1. Kurumsal İletişim Koordinatörlüğü (`kurumsal-iletisim`)
- **Dedicated Sidebar Modules**: Genel Bakış, İçerik Takvimi & Yayın Yönetimi (`Idea → Draft → Design → Review → Approval → Scheduled → Published → Archived`), Sosyal Medya & Kampanyalar, Basın ve Medya, Kurumsal Tasarım Arşivi, Birim Görevleri, Toplantılar, Birim Takvimi, Belgeler, Ekip Sohbeti (`#kurumsal-iletisim`), Raporlar.
- **Dashboard Widgets**: Yaklaşan yayınlar, taslak/inceleme kuyruğu, kampanya durumu, basın takibi, birim görev yükü.

### 1.2. İnsan Kaynakları Koordinatörlüğü (`insan-kaynaklari`)
- **Dedicated Sidebar Modules**: Genel Bakış, Ekip Üyeleri, Başvurular (gizli), Oryantasyon, Rozet ve Katkı, Sertifikalar, Birim Görevleri, Takvim, Toplantılar, Ekip Sohbeti (`#insan-kaynaklari`), Raporlar.
- **Dashboard Widgets**: Aktif üye dağılımı, yeni gönüllü başvuruları, mülakat/oryantasyon ilerlemesi, birim doluluğu.
- **Confidentiality Boundary**: Başvuru kayıtları ve kişisel değerlendirmeler yalnızca GSY, Genel Sekreter ve yetkili İK birimi üyelerine açıktır.

### 1.3. Sanat Koordinatörlüğü (`sanat`)
- **Dedicated Sidebar Modules**: Genel Bakış, Eser Arşivi & Repertuvar, Açık Çağrılar, Besteci & İcracı Dizini, Sanat Kurulu, Ensemble Consensus, Partisyon Yönetimi, Birim Görevleri, Sanatsal Takvim, Toplantılar, Ekip Sohbeti (`#sanat`), Raporlar.
- **Dashboard Widgets**: Yaklaşan konserler, repertuvar seçkisi, değerlendirme kuyruğu, açık çağrılar, Ensemble prodüksiyon durumu.

### 1.4. Etkinlik Yönetimi Koordinatörlüğü (`etkinlik-yonetimi`)
- **Dedicated Sidebar Modules**: Genel Bakış, Etkinlikler, Run of Show (dakika dakika akış), Mekân & Teknik Rider, Erişilebilirlik Kontrolü, Birim Görevleri, Etkinlik Takvimi, Toplantılar, Ekip Sohbeti (`#etkinlik-yonetimi`), Raporlar.
- **Dashboard Widgets**: Yaklaşan etkinlikler, prodüksiyon hazırlık oranı, teknik rider kalemleri, erişilebilirlik kontrol durumu, kayıt istatistikleri.

### 1.5. Proje Yönetimi Koordinatörlüğü (`proje-yonetimi`)
- **Dedicated Sidebar Modules**: Genel Bakış, Proje Portföyü, Timeline & Gantt, Fon ve Hibe Takibi, Bütçe (yetki kısıtlı), Kanıt Arşivi, Birim Görevleri, Toplantılar, Ekip Sohbeti (`#proje-yonetimi`), Raporlar.
- **Dashboard Widgets**: Aktif projeler, yaklaşan hibe son tarihleri, bütçe özeti, riskli teslimatlar, birimler arası görevler.

### 1.6. Gelecek / Dinamik Birimler
- *İş Geliştirme ve Stratejik Ortaklıklar* (`is-gelistirme`) ve *BT ve Yazılım* (`bt-yazilim`) pasif şablon olarak kayıtlıdır; Genel Sanat Yönetmeni tarafından etkinleştirildiğinde veya yeni bir birim oluşturulduğunda otomatik olarak modül kayıt defterinden kendi çalışma alanına, ekibine ve özel sohbet kanalına kavuşur.
