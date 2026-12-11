# ÇMP Otomasyon Merkezi Rehberi (`v2.4.0`)

**Rota:** `/automation` · **Motor:** `src/server/automation/engine.ts` · **Cron CLI:** `scripts/cron-runner.ts`

## 1. Mimari
Otomasyon Merkezi, her kuralı **Tetikleyici (Trigger) → Koşul (Condition) → Eylem (Action)** yapısında modeller.
- **Dry-Run Simülasyonu:** Gerçek bildirim veya veritabanı yazımı yapmadan taranacak kayıt sayısını ve planlanan eylemleri önizler.
- **İdempotency:** Canlı çalıştırmalarda `automation_runs.idempotency_key` ile mükerrer işlem önlenir.
- **DB Kilitleme (`automation_job_locks`):** Hostinger Cron görevlerinin eşzamanlı çakışmasını TTL tabanlı veritabanı kilidiyle engeller.
- **Yeniden Deneme (Retry):** Başarısız çalıştırmalar sınırlı yeniden deneme (`max_retries`) ve arayüzden "Yeniden Dene" eylemiyle yönetilir.

## 2. Çekirdek 7 Kurumsal Otomasyon Kuralı
1. **Günlük Kurum Özeti (`daily-institutional-digest`)** — `0 9 * * *` (`Europe/Istanbul`)
2. **Görev Hatırlatma ve Gecikme Uyarısı (`task-deadline-reminder`)** — `0 * * * *`
3. **Toplantı Sonrası Karar Aksiyon Eşleştirme (`post-meeting-action-sync`)** — `0 10 * * 1-5`
4. **Yeni Üye Oryantasyon Kontrol Listesi (`new-member-onboarding-checklist`)** — `30 9 * * *`
5. **Etkinlik Hazırlık ve Erişilebilirlik Kontrolü (`event-readiness-checklist`)** — `0 11 * * *`
6. **Zorunlu Duyuru Okunma Takibi (`mandatory-announcement-ack-tracker`)** — `0 14 * * *`
7. **Dış Entegrasyon Veri Eşitleme Denetimi (`external-integration-sync-audit`)** — `0 18 * * *`

## 3. Çalıştırma Yöntemleri
- **Arayüzden:** `/automation` ekranında **Dry-Run Test**, **Şimdi Çalıştır** veya yeni görsel akış oluşturma.
- **Hostinger Cron CLI:** `npm run cron:run` (`tsx scripts/cron-runner.ts`).
- **Korumalı HTTP Ucu:** `POST /api/automation/cron/tick` (`X-Cron-Secret: <CRON_SECRET>` başlığı zorunludur).
