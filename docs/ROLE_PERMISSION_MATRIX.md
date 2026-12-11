# ÇMP Core — Role & Permission Matrix

ÇMP Core separates authorization into independent, composable dimensions:
1. **Global Institutional Role**: `general_artistic_director`, `secretary_general`, `advisory_board`, `member`, `ensemble_only`, `external_collaborator`
2. **Unit Offices**: `Birim Koordinatörü` (max 1/unit, max 1/user globally), `Birim Sorumlusu` (max 1/unit, multi-unit allowed, configurable 13 delegated permissions)
3. **Unit Memberships**: Multi-unit allowed (`unit_memberships`)
4. **Project / Event / Ensemble Assignments**: Scoped per entity (`project_members`, `ensemble_assignments`)

| Capability | Genel Sanat Yönetmeni | Genel Sekreter | Birim Koordinatörü (Kendi Birimi) | Birim Sorumlusu (Devredilen Yetkiye Bağlı) | Birim Üyesi | Ensemble Üyesi | Danışma Kurulu |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Birim Koordinatörü atama / değiştirme | Evet | Hayır | Hayır | Hayır | Hayır | Hayır | Hayır |
| Birim Sorumlusu atama & 13 yetki yapılandırma | Evet | Hayır | Kendi birimi | Hayır | Hayır | Hayır | Hayır |
| Yeni Koordinatörlük oluşturma / aktifleştirme | Evet | Hayır | Hayır | Hayır | Hayır | Hayır | Hayır |
| Üst düzey onay kararları (bütçe/program) | Evet | İnceleme | Talep açar | Hayır | Hayır | Hayır | Hayır |
| Yürütme Kurulu kararları & toplantıları | Tam | Tam (Başkan) | Kendi birimine atanan kararlar | Hayır | Hayır | Hayır | Yetkili kararlar (okuma) |
| İK gizli başvuru & değerlendirme kayıtları | Evet | Evet | Yalnız İK Birimi | Yalnız İK + yetki | Yalnız İK | Hayır | Hayır |
| Kurum geneli duyuru yayınlama | Evet | Evet | Kendi birimi | `publish_announcements` ile | Hayır | Hayır | Hayır |
| CMP Connect Kurum Kanalları (`#genel-ekip`) | Evet | Evet | Evet | Evet | Evet | Yalnız Ensemble | Hayır |
| CMP Connect Birim Kanalları | Denetim | Denetim | Kendi birimi | Kendi birimi | Kendi birimi | Hayır | Hayır |
| Direkt & Grup Mesajları | Yalnız katılımcı | Yalnız katılımcı | Yalnız katılımcı | Yalnız katılımcı | Yalnız katılımcı | Yalnız katılımcı | Yalnız katılımcı |
| Ensemble Tam Partitür & Tüm Partiler | Evet | Özet | Sanat Koord: Evet | Hayır | Hayır | Şef/Kütüphaneci: Evet, İcracı: **Yalnız kendi partisi** | Hayır |
| Kurumsal İlerleme Çizelgesi (`/timeline`) | Evet | Evet | Kendi birimi + çapraz görevler | Kendi birimi + çapraz görevler | Kendi birimi + atanan görevler | Atanan görev/etkinlikler | Okuma (proje & açık çağrılar) |
| Kullanıcı Profili, Birim Atama & Yaşam Döngüsü (`freeze`/`archive`/`reset`) | Evet (Tüm hesaplar) | Evet (GSY/GS hariç) | Yalnız İK Koord (GSY/GS hariç) | Yalnız İK Sorumlusu (GSY/GS hariç) | Hayır | Hayır | Hayır |
| Denetim Kayıtları (`/api/audit`) | Evet | Evet | Hayır | Hayır | Hayır | Hayır | Hayır |

