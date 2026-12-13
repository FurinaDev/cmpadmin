import type Database from 'better-sqlite3';
import type { DelegatedPermissionKey, GovernanceSnapshot } from '../domain/types.ts';
import {
  parseNotificationPreferences,
  shouldDeliverNotification,
} from '../domain/notificationPolicy.ts';
import { safeJsonParse } from './security.ts';
import { createDbClientFromEnv, utcNowSql, type DbClient } from './database/client.ts';
import { runMigrations } from './database/migrations.ts';
import { runMysqlMigrations } from './database/mysqlMigrations.ts';

export const dbClient: DbClient = createDbClientFromEnv(process.env);
export const dbPath =
  dbClient.config.dialect === 'sqlite'
    ? dbClient.config.filePath
    : `${dbClient.config.host}:${dbClient.config.port}/${dbClient.config.database}`;

/**
 * Legacy SQLite handle exposed ONLY when running local SQLite development/test mode.
 * Production (DB_DIALECT=mysql) uses async `dbClient` (mysql2/promise pool) exclusively.
 */
export const db: Database.Database = dbClient.rawSqlite as Database.Database;

function ensureSqliteBaseTables(sqlite: Database.Database) {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      global_role TEXT NOT NULL DEFAULT 'member'
        CHECK (global_role IN ('general_artistic_director', 'secretary_general', 'member', 'ensemble_only', 'advisory_board', 'external_collaborator')),
      title TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      skills_json TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_invitations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL COLLATE NOCASE,
      full_name TEXT NOT NULL DEFAULT '',
      global_role TEXT NOT NULL DEFAULT 'member'
        CHECK (global_role IN ('secretary_general', 'member', 'ensemble_only', 'advisory_board', 'external_collaborator')),
      unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
      token_hash TEXT NOT NULL UNIQUE,
      invited_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      expires_at TEXT NOT NULL,
      accepted_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      official_email TEXT NOT NULL DEFAULT '',
      mailbox_model TEXT NOT NULL DEFAULT 'independent'
        CHECK (mailbox_model IN ('independent', 'alias', 'forwarder')),
      is_active INTEGER NOT NULL DEFAULT 1,
      is_future_template INTEGER NOT NULL DEFAULT 0,
      enabled_modules_json TEXT NOT NULL DEFAULT '[]',
      sort_order INTEGER NOT NULL DEFAULT 10,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS unit_memberships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      is_active INTEGER NOT NULL DEFAULT 1,
      UNIQUE(unit_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS active_unit_coordinators (
      unit_id INTEGER PRIMARY KEY REFERENCES units(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      assigned_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      assigned_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_auc_user ON active_unit_coordinators(user_id);

    CREATE TABLE IF NOT EXISTS active_unit_responsibles (
      unit_id INTEGER PRIMARY KEY REFERENCES units(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      assigned_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
      delegated_permissions_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS unit_office_assignment_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      office_type TEXT NOT NULL CHECK (office_type IN ('coordinator', 'responsible')),
      action TEXT NOT NULL CHECK (action IN ('appointed', 'replaced', 'removed', 'permissions_updated')),
      performed_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'planned'
        CHECK (status IN ('backlog', 'planned', 'in_progress', 'under_review', 'waiting', 'blocked', 'completed', 'cancelled')),
      priority TEXT NOT NULL DEFAULT 'normal'
        CHECK (priority IN ('low', 'normal', 'high', 'critical')),
      unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
      project_name TEXT NOT NULL DEFAULT '',
      event_name TEXT NOT NULL DEFAULT '',
      creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      start_date TEXT,
      due_date TEXT,
      completed_at TEXT,
      labels_json TEXT NOT NULL DEFAULT '[]',
      is_cross_unit INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS task_checklists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      is_done INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS task_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS board_meetings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      meeting_type TEXT NOT NULL DEFAULT 'executive_board',
      unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
      chairperson_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      scheduled_at TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT 'Çevrimiçi / İstanbul',
      status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'in_progress', 'completed', 'cancelled')),
      agenda_json TEXT NOT NULL DEFAULT '[]',
      minutes_text TEXT NOT NULL DEFAULT '',
      transcript_notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS board_resolutions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ref_code TEXT NOT NULL UNIQUE,
      meeting_id INTEGER REFERENCES board_meetings(id) ON DELETE SET NULL,
      decision_date TEXT NOT NULL,
      decision_text TEXT NOT NULL,
      responsible_unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
      responsible_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      deadline TEXT,
      status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'under_review', 'adopted', 'in_progress', 'completed', 'deferred', 'cancelled')),
      revision_history_json TEXT NOT NULL DEFAULT '[]',
      approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS executive_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'critical')),
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting', 'completed')),
      requested_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
      due_date TEXT,
      resolution_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS approvals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
      requested_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      status TEXT NOT NULL DEFAULT 'submitted'
        CHECK (status IN ('draft', 'submitted', 'under_review', 'revision_requested', 'approved', 'rejected', 'cancelled')),
      reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      review_note TEXT NOT NULL DEFAULT '',
      decided_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      audience_type TEXT NOT NULL DEFAULT 'organization'
        CHECK (audience_type IN ('organization', 'executive_board', 'unit', 'ensemble')),
      unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      requires_acknowledgement INTEGER NOT NULL DEFAULT 0,
      author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      published_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS announcement_reads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      announcement_id INTEGER NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      read_at TEXT NOT NULL DEFAULT (datetime('now')),
      acknowledged_at TEXT,
      UNIQUE(announcement_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS calendar_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      scope TEXT NOT NULL DEFAULT 'organization'
        CHECK (scope IN ('organization', 'unit', 'project', 'ensemble', 'personal', 'executive')),
      unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
      start_at TEXT NOT NULL,
      end_at TEXT,
      location TEXT NOT NULL DEFAULT '',
      event_type TEXT NOT NULL DEFAULT 'meeting',
      creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ensemble_productions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      concert_date TEXT NOT NULL,
      venue TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'preparing',
      description TEXT NOT NULL DEFAULT '',
      timeline_json TEXT NOT NULL DEFAULT '[]',
      accessibility_status TEXT NOT NULL DEFAULT 'preparing',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ensemble_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      production_id INTEGER NOT NULL REFERENCES ensemble_productions(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ensemble_role TEXT NOT NULL CHECK (ensemble_role IN ('performer', 'composer', 'conductor', 'librarian', 'coordinator')),
      instrument TEXT NOT NULL DEFAULT '',
      UNIQUE(production_id, user_id, instrument)
    );

    CREATE TABLE IF NOT EXISTS ensemble_scores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      production_id INTEGER NOT NULL REFERENCES ensemble_productions(id) ON DELETE CASCADE,
      work_title TEXT NOT NULL,
      composer_name TEXT NOT NULL,
      duration_min INTEGER NOT NULL DEFAULT 8,
      instrumentation TEXT NOT NULL DEFAULT '',
      version TEXT NOT NULL DEFAULT 'v1.0',
      part_name TEXT NOT NULL DEFAULT 'Tam Partitür',
      access_scope TEXT NOT NULL DEFAULT 'full_score' CHECK (access_scope IN ('full_score', 'part', 'audio_ref', 'program_note')),
      approval_status TEXT NOT NULL DEFAULT 'submitted'
        CHECK (approval_status IN ('draft', 'submitted', 'under_review', 'revision_requested', 'approved', 'distributed', 'superseded', 'archived')),
      braille_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (braille_status IN ('not_required', 'pending', 'preparing', 'review', 'printed', 'distributed')),
      revision_notes TEXT NOT NULL DEFAULT '',
      uploaded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ensemble_rehearsals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      production_id INTEGER NOT NULL REFERENCES ensemble_productions(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      rehearsal_type TEXT NOT NULL DEFAULT 'group',
      scheduled_at TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      works_note TEXT NOT NULL DEFAULT '',
      preparation_notes TEXT NOT NULL DEFAULT '',
      availability_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Genel Sekreterlik',
      unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
      access_level TEXT NOT NULL DEFAULT 'organization' CHECK (access_level IN ('organization', 'unit', 'executive', 'ensemble')),
      file_format TEXT NOT NULL DEFAULT 'PDF',
      version TEXT NOT NULL DEFAULT 'v1.0',
      summary TEXT NOT NULL DEFAULT '',
      external_ref TEXT NOT NULL DEFAULT '',
      uploaded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL DEFAULT 'system',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      link_path TEXT NOT NULL DEFAULT '/dashboard',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS badges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      criteria TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_badges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      badge_id INTEGER NOT NULL REFERENCES badges(id) ON DELETE CASCADE,
      awarded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reason TEXT NOT NULL DEFAULT '',
      awarded_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL DEFAULT '',
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_unit_status ON tasks(unit_id, status);
    CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee_id);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
  `);
}

const CANONICAL_UNITS = [
  [
    'kurumsal-iletisim',
    'Kurumsal İletişim Koordinatörlüğü',
    'İçerik stüdyosu, sosyal medya takvimi, basın bültenleri, kurumsal duyurular ve marka varlık yönetimi.',
    'iletisim@cagdasmuzik.com',
    'independent',
    1,
    0,
    JSON.stringify(['Görevler', 'İçerik Stüdyosu', 'Basın & Medya', 'Marka Kütüphanesi']),
    1,
  ],
  [
    'insan-kaynaklari',
    'İnsan Kaynakları Koordinatörlüğü',
    'Gönüllü başvuruları, oryantasyon, üye yetkinlik envanteri, katılım kayıtları ve gönüllü sertifikaları.',
    'ik@cagdasmuzik.com',
    'independent',
    1,
    0,
    JSON.stringify(['Görevler', 'Gönüllü Başvuruları', 'Oryantasyon', 'Sertifikalar']),
    2,
  ],
  [
    'sanat',
    'Sanat Koordinatörlüğü',
    'Sezon programlaması, çağdaş repertuvar arşivi, açık çağrılar, besteci dizini ve Sanat Kurulu koordinasyonu.',
    'sanat@cagdasmuzik.com',
    'independent',
    1,
    0,
    JSON.stringify(['Görevler', 'Repertuvar Arşivi', 'Açık Çağrılar', 'Sanat Kurulu']),
    3,
  ],
  [
    'etkinlik-yonetimi',
    'Etkinlik Yönetimi Koordinatörlüğü',
    'Konser ve festival prodüksiyonu, dakika dakika akış (Run of Show), teknik rider, QR check-in ve erişilebilirlik operasyonları.',
    'etkinlik@cagdasmuzik.com',
    'independent',
    1,
    0,
    JSON.stringify(['Görevler', 'Run of Show', 'Teknik Rider', 'Erişilebilirlik & QR Check-in']),
    4,
  ],
  [
    'proje-yonetimi',
    'Proje Yönetimi Koordinatörlüğü',
    'Hibe ve fon çağrıları, proje başvuru dosyaları, bütçe takibi, kanıt arşivi ve sosyal etki göstergeleri.',
    'proje@cagdasmuzik.com',
    'independent',
    1,
    0,
    JSON.stringify(['Görevler', 'Hibe & Fon Takibi', 'Bütçe Yönetimi', 'Kanıt Arşivi']),
    5,
  ],
  [
    'is-gelistirme',
    'İş Geliştirme ve Stratejik İlişkiler',
    'Kurumsal iş birlikleri, mekân ve kültür kurumu ilişkileri ile fon ortaklıkları (Genel Sanat Yönetmeni onayıyla aktifleştirilir).',
    '',
    'independent',
    0,
    1,
    JSON.stringify(['Kurumsal İlişkiler', 'Ortaklık Takibi', 'Sponsorluk Dosyaları']),
    6,
  ],
  [
    'bt-yazilim',
    'Bilgi Teknolojileri ve Yazılım',
    'Sistem yapılandırması, entegrasyon sağlığı, otomasyon ve erişilebilirlik denetimleri (Genel Sanat Yönetmeni onayıyla aktifleştirilir).',
    '',
    'independent',
    0,
    1,
    JSON.stringify(['Entegrasyon Sağlığı', 'Otomasyon', 'Erişilebilirlik Denetimi']),
    7,
  ],
] as const;

const CANONICAL_BADGES = [
  ['ilk-adim', 'İlk Adım', 'ÇMP Core kurumsal çalışma alanına katılım ve oryantasyon başlangıcı.', 'Katılım', 'Hesap aktivasyonu ve profil tamamlama'],
  ['ilk-gorev', 'İlk Görev', 'Kurumsal görev yönetiminde ilk görevin başarıyla tamamlanması.', 'Görev', 'En az 1 görevin tamamlanması'],
  ['takim-oyuncusu', 'Takım Oyuncusu', 'Birimler arası iş birliği ve ortak proje süreçlerine aktif destek.', 'İş Birliği', 'Çoklu birim görevine katkı'],
  ['zamaninda-teslim', 'Zamanında Teslim', 'Görev ve deliverables süreçlerinin planlanan takvime tam uyumu.', 'Disiplin', 'Gecikmesiz tamamlanan 5 görev'],
  ['etkinlik-katkisi', 'Etkinlik Katkısı', 'Konser, atölye veya panel prodüksiyonunda aktif saha veya planlama desteği.', 'Prodüksiyon', 'Etkinlik akışında görev alma'],
  ['yeni-fikir', 'Yeni Fikir', 'Kurumsal süreçleri veya sanatsal projeleri geliştiren uygulanabilir öneri.', 'Yenilik', 'Yürütme veya birim tarafından kabul edilen öneri'],
  ['yaratici-cozum', 'Yaratıcı Çözüm', 'Operasyonel darboğaz veya teknik krizlerde etkili çözüm üretimi.', 'Çözüm', 'Birim koordinatörü takdiri'],
  ['erisilebilirlik-katkisi', 'Erişilebilirlik Katkısı', 'Braille nota, büyük punto veya erişilebilir konser deneyimine somut katkı.', 'Erişilebilirlik', 'Erişilebilirlik kontrol maddesi tamamlama'],
  ['sanatsal-uretim', 'Sanatsal Üretim', 'Yeni eser üretimi, repertuvar geliştirme veya Ensemble Consensus icrası.', 'Sanat', 'Prodüksiyon veya repertuvar katkısı'],
  ['proje-destegi', 'Proje Desteği', 'Hibe başvuruları, kanıt arşivi veya raporlama süreçlerine sürekli destek.', 'Proje', 'Proje teslimatı tamamlama'],
  ['gonullu-elci', 'Gönüllü Elçi', 'Yeni gönüllülerin oryantasyonuna ve kurum kültürüne rehberlik.', 'Topluluk', 'İK koordinatörlüğü takdiri'],
  ['surekli-katilim', 'Sürekli Katılım', 'Sezon boyunca toplantı ve birim çalışmalarına istikrarlı katılım.', 'Süreklilik', 'Dönem boyu düzenli katkı'],
] as const;

const CANONICAL_AUTOMATION_RULES = [
  {
    slug: 'daily-institutional-digest',
    name: 'Günlük Kurum Özeti',
    description: 'Her gün 09:00 (Europe/Istanbul) itibarıyla açık görevler, gecikmeler, yaklaşan toplantılar, etkinlikler ve bekleyen onaylardan yetkili yöneticiler için günlük özet bildirimi üretir.',
    triggerType: 'schedule_daily',
    triggerConfig: { hourIstanbul: 9, minuteIstanbul: 0 },
    conditionConfig: { roles: ['general_artistic_director', 'secretary_general', 'unit_coordinator'] },
    actionType: 'generate_daily_digest',
    actionConfig: { deliverAsNotification: true },
    scheduleCron: '0 9 * * *',
  },
  {
    slug: 'task-deadline-reminder',
    name: 'Görev Hatırlatma ve Gecikme Uyarısı',
    description: 'Teslim tarihine 24 saat kalan veya gecikmiş görevlerin sorumlularına ve ilgili birim koordinatörüne hatırlatma bildirimi gönderir.',
    triggerType: 'schedule_hourly',
    triggerConfig: { lookaheadHours: 24 },
    conditionConfig: { excludeStatuses: ['completed', 'cancelled'] },
    actionType: 'send_task_reminders',
    actionConfig: { escalateOverdueToCoordinator: true },
    scheduleCron: '0 * * * *',
  },
  {
    slug: 'post-meeting-action-sync',
    name: 'Toplantı Sonrası Karar Aksiyon Eşleştirme',
    description: 'Kabul edilmiş (adopted) ancak henüz göreve dönüştürülmemiş Yürütme Kurulu kararlarını tarar ve Genel Sekreterlik için aksiyon önerisi bildirimi oluşturur.',
    triggerType: 'event_resolution_adopted',
    triggerConfig: { status: 'adopted' },
    conditionConfig: { requireDeadlineOrOwner: true },
    actionType: 'check_resolution_actions',
    actionConfig: { notifySecretaryGeneral: true },
    scheduleCron: '0 10 * * 1-5',
  },
  {
    slug: 'new-member-onboarding-checklist',
    name: 'Yeni Üye Oryantasyon Kontrol Listesi',
    description: 'Sisteme yeni katılan üyelerin Member Hub profilinde oryantasyon kontrol listesi eksikse otomatik olarak ilk hafta / 14 gün / ilk ay adımlarını hazırlar.',
    triggerType: 'event_member_activated',
    triggerConfig: {},
    conditionConfig: { onlyMissingChecklist: true },
    actionType: 'initialize_member_onboarding',
    actionConfig: { sendWelcomeNotification: true },
    scheduleCron: '30 9 * * *',
  },
  {
    slug: 'event-readiness-checklist',
    name: 'Etkinlik Hazırlık ve Erişilebilirlik Kontrolü',
    description: 'Planlanan veya yaklaşan etkinliklerde Run of Show veya erişilebilirlik maddesi eksikse operasyon kontrol uyarısı üretir.',
    triggerType: 'event_created_or_upcoming',
    triggerConfig: { daysBefore: 14 },
    conditionConfig: { requireAccessibilityCheck: true },
    actionType: 'verify_event_readiness',
    actionConfig: { notifyEventUnit: true },
    scheduleCron: '0 11 * * *',
  },
  {
    slug: 'mandatory-announcement-ack-tracker',
    name: 'Zorunlu Duyuru Okunma Takibi',
    description: 'Okundu onayı zorunlu duyuruları henüz onaylamamış yetkili kullanıcılara hatırlatma bildirimi iletir.',
    triggerType: 'schedule_daily',
    triggerConfig: { hourIstanbul: 14, minuteIstanbul: 0 },
    conditionConfig: { requiresAcknowledgement: true },
    actionType: 'remind_unacknowledged_announcements',
    actionConfig: { maxBatch: 50 },
    scheduleCron: '0 14 * * *',
  },
  {
    slug: 'external-integration-sync-audit',
    name: 'Dış Entegrasyon Veri Eşitleme Denetimi',
    description: 'Dış otomasyon uygulamalarından gelen API eşitleme kayıtlarını ve başarısız webhook denemelerini kontrol ederek yönetime özetler.',
    triggerType: 'schedule_daily',
    triggerConfig: { hourIstanbul: 18, minuteIstanbul: 0 },
    conditionConfig: { inspectFailedSyncs: true },
    actionType: 'audit_integration_syncs',
    actionConfig: { notifyExecutivesOnFailure: true },
    scheduleCron: '0 18 * * *',
  },
  {
    slug: 'project-milestone-reminders',
    name: 'Proje Kilometre Taşı ve Termin Hatırlatıcısı',
    description: 'Teslim tarihine 5 gün veya daha az kalan proje kilometre taşları ve proje bitiş tarihleri için proje sorumlusu ile birim koordinatörüne tekilleştirilmiş hatırlatma gönderir.',
    triggerType: 'schedule_daily',
    triggerConfig: { lookaheadDays: 5, hourIstanbul: 9, minuteIstanbul: 15 },
    conditionConfig: { excludeStatuses: ['completed', 'archived'] },
    actionType: 'remind_project_milestones',
    actionConfig: { notifyUnitCoordinator: true },
    scheduleCron: '15 9 * * *',
  },
  {
    slug: 'meeting-action-followup',
    name: 'Toplantı Sonrası Aksiyon Takibi',
    description: 'Toplantılardan türetilmiş açık görevlerin teslim tarihini izler; yaklaşan veya geciken aksiyonlarda görevli ve toplantı sorumlusuna takip hatırlatması iletir.',
    triggerType: 'schedule_daily',
    triggerConfig: { lookaheadDays: 2, hourIstanbul: 10, minuteIstanbul: 30 },
    conditionConfig: { requireMeetingLink: true },
    actionType: 'followup_meeting_actions',
    actionConfig: { notifyMeetingCreator: true },
    scheduleCron: '30 10 * * 1-5',
  },
  {
    slug: 'post-event-review-generator',
    name: 'Etkinlik Sonrası Değerlendirme ve Raporlama Görevi',
    description: 'Tamamlanmış veya tarihi geçmiş etkinlikler için henüz değerlendirme/raporlama görevi yoksa idempotent biçimde standart değerlendirme görevi oluşturur.',
    triggerType: 'schedule_daily',
    triggerConfig: { hourIstanbul: 11, minuteIstanbul: 30 },
    conditionConfig: { excludeCancelled: true },
    actionType: 'generate_post_event_review_tasks',
    actionConfig: { dueOffsetDays: 5 },
    scheduleCron: '30 11 * * *',
  },
];

export async function seedCanonicalStructureAsync(client: DbClient = dbClient): Promise<void> {
  const unitRow = await client.get<{ c: number }>('SELECT COUNT(*) AS c FROM units');
  if (Number(unitRow?.c || 0) === 0) {
    for (const u of CANONICAL_UNITS) {
      await client.run(
        `INSERT OR IGNORE INTO units (slug, name, description, official_email, mailbox_model, is_active, is_future_template, enabled_modules_json, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [...u],
      );
    }
  }

  const badgeRow = await client.get<{ c: number }>('SELECT COUNT(*) AS c FROM badges');
  if (Number(badgeRow?.c || 0) === 0) {
    for (const b of CANONICAL_BADGES) {
      await client.run(
        `INSERT OR IGNORE INTO badges (slug, name, description, category, criteria) VALUES (?, ?, ?, ?, ?)`,
        [...b],
      );
    }
  }

  const chanRow = await client.get<{ c: number }>('SELECT COUNT(*) AS c FROM chat_channels');
  if (Number(chanRow?.c || 0) === 0) {
    const activeUnits = await client.query<{ id: number; slug: string; name: string }>(
      'SELECT id, slug, name FROM units WHERE is_active = 1 ORDER BY sort_order ASC',
    );
    const baseChannels: [string, string, string, string, number | null, number][] = [
      ['genel-ekip', '#genel-ekip', 'Çağdaş Müzik Platformu genel ekip iletişimi ve günlük koordinasyon.', 'organization', null, 0],
      ['duyurular', '#duyurular', 'Resmi kurum duyuruları ve bildirim akışı (yalnızca yetkililer yayınlar).', 'announcements', null, 1],
      ['organizasyon', '#organizasyon', 'Birimler arası operasyonel eşgüdüm ve ortak süreçler.', 'organization', null, 0],
      ['fikirler', '#fikirler', 'Yeni proje, repertuvar, etkinlik ve kurumsal geliştirme önerileri.', 'organization', null, 0],
      ['etkinlikler', '#etkinlikler', 'Konser, atölye, panel ve festival hazırlık iletişimi.', 'organization', null, 0],
      ['yardim', '#yardim', 'ÇMP Core kullanımı, belge erişimi ve süreç destek kanalı.', 'organization', null, 0],
      ['yurutme-kurulu', '#yurutme-kurulu', 'Genel Sanat Yönetmeni, Genel Sekreter ve aktif Birim Koordinatörleri çalışma kanalı.', 'executive', null, 0],
      ['ensemble-consensus', '#ensemble-consensus', 'Ensemble Consensus prodüksiyon, prova ve partitür güncelleme kanalı.', 'ensemble', null, 0],
    ];
    for (const c of baseChannels) {
      await client.run(
        `INSERT OR IGNORE INTO chat_channels (slug, name, description, channel_type, unit_id, is_read_only_for_members)
         VALUES (?, ?, ?, ?, ?, ?)`,
        c,
      );
    }
    for (const u of activeUnits) {
      await client.run(
        `INSERT OR IGNORE INTO chat_channels (slug, name, description, channel_type, unit_id, is_read_only_for_members)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [`birim-${u.slug}`, `#${u.slug}`, `${u.name} özel ekip çalışma ve koordinasyon kanalı.`, 'unit', u.id, 0],
      );
    }
  }

  // Always ensure canonical automation rules exist by slug (idempotent on upgrades)
  const nextRun = utcNowSql();
  for (const rule of CANONICAL_AUTOMATION_RULES) {
    await client.run(
      `INSERT OR IGNORE INTO automation_rules
       (slug, name, description, trigger_type, trigger_config_json, condition_config_json, action_type, action_config_json, schedule_cron, timezone, is_enabled, max_retries, next_run_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Europe/Istanbul', 1, 2, ?)`,
      [
        rule.slug,
        rule.name,
        rule.description,
        rule.triggerType,
        JSON.stringify(rule.triggerConfig),
        JSON.stringify(rule.conditionConfig),
        rule.actionType,
        JSON.stringify(rule.actionConfig),
        rule.scheduleCron,
        nextRun,
      ],
    );
  }
}

let dbInitialized = false;
let initPromise: Promise<void> | null = null;

export async function initDatabase(): Promise<void> {
  if (dbInitialized) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (dbClient.dialect === 'mysql') {
      const health = await dbClient.healthCheck();
      if (!health.ok) {
        throw new Error(
          `Hostinger MySQL bağlantısı kurulamadı (${health.location}): ${health.error}. Uygulama güvenli şekilde başlatılmadı.`,
        );
      }
      await runMysqlMigrations(dbClient);
    } else if (dbClient.rawSqlite) {
      ensureSqliteBaseTables(dbClient.rawSqlite);
      runMigrations(dbClient.rawSqlite);
    }
    await seedCanonicalStructureAsync(dbClient);
    dbInitialized = true;
  })();

  try {
    await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

/**
 * Clean first-run bootstrap setup for the initial General Artistic Director.
 * Strictly avoids fabricating fake staff, fake tasks, fake events, fake financial figures, or fake mail.
 * 100% async and compatible with both Hostinger MySQL (mysql2/promise) and local SQLite dev/test.
 */
export async function seedInitialWorkspaceTemplatesAsync(bootstrapUserId: number): Promise<void> {
  await dbClient.transaction(async (tx) => {
    const firstBadge = await tx.get<{ id: number }>("SELECT id FROM badges WHERE slug = 'ilk-adim'");
    if (firstBadge) {
      await tx.run(
        'INSERT OR IGNORE INTO user_badges (user_id, badge_id, awarded_by, reason) VALUES (?, ?, ?, ?)',
        [
          bootstrapUserId,
          Number(firstBadge.id),
          bootstrapUserId,
          'ÇMP Core kurumsal çalışma alanı ilk kurulum aktivasyonu.',
        ],
      );
    }

    await tx.run(
      `INSERT OR IGNORE INTO user_profiles (user_id, bio, artistic_specialties_json, instruments_json, work_areas_json, availability_note, certificates_json, orientation_steps_json, phone_visibility, notification_prefs_json)
       VALUES (?, ?, '[]', '[]', ?, '', '[]', ?, 'officers', ?)`,
      [
        bootstrapUserId,
        'Çağdaş Müzik Platformu Genel Sanat Yönetmeni.',
        JSON.stringify(['Kurumsal Yönetişim', 'Sanat Yönetimi']),
        JSON.stringify([
          { label: 'Genel Sanat Yönetmeni kurulumu tamamlandı', done: true },
          { label: 'Genel Sekreter ve 5 Birim Koordinatörü davet edildi', done: false },
          { label: 'İlk Yürütme Kurulu toplantısı planlandı', done: false },
        ]),
        JSON.stringify({ tasks: true, mentions: true, announcements: true, approvals: true, automations: true }),
      ],
    );

    await tx.run(
      'INSERT INTO notifications (user_id, category, title, message, link_path) VALUES (?, ?, ?, ?, ?)',
      [
        bootstrapUserId,
        'system',
        'ÇMP Core kurumsal çalışma alanı hazır',
        'Genel Sanat Yönetmeni hesabınız aktive edildi. Yönetişim & Yetkiler bölümünden davet bağlantısı oluşturarak Genel Sekreter, Koordinatörler, Birim Üyeleri ve Ensemble kadrosunu ekleyebilirsiniz.',
        '/governance',
      ],
    );

    // Seed 2 real institutional governance & accessibility handbooks in Knowledge Base (not fake operational data)
    await tx.run(
      `INSERT OR IGNORE INTO knowledge_articles (slug, title, category, scope, unit_id, content_md, version, tags_json, is_accessibility_guide, author_id, updated_by)
       VALUES (?, ?, ?, ?, NULL, ?, 1, ?, 0, ?, ?)`,
      [
        'cmp-yonetisim-ve-yetki-yonergesi',
        'ÇMP Kurumsal Yönetişim ve Yetki Yönergesi',
        'Kurum Yönergesi',
        'organization',
        `# Çağdaş Müzik Platformu Yönetişim Esasları\n\n- **Genel Sanat Yönetmeni** kurumun en üst yetkili makamıdır ve aktif birim koordinatörlerini atar.\n- **Genel Sekreter** Yürütme Kurulu, tutanak, karar takibi ve birimler arası idari koordinasyonu yürütür.\n- Her aktif koordinatörlükte aynı anda **en fazla bir aktif koordinatör** ve **en fazla bir aktif birim sorumlusu** bulunur.\n- Bir kişi aynı anda yalnızca **bir koordinatörlükte koordinatör** olabilir; birden fazla koordinatörlükte üye veya birim sorumlusu olarak görev alabilir.\n- **Ensemble Consensus** bağımsız bir sanatsal üretim alanıdır; icracılar yalnızca kendilerine atanmış çalgı partilerine erişebilir.`,
        JSON.stringify(['Yönetişim', 'Yetki Matrisi', 'Yürütme Kurulu']),
        bootstrapUserId,
        bootstrapUserId,
      ],
    );

    await tx.run(
      `INSERT OR IGNORE INTO knowledge_articles (slug, title, category, scope, unit_id, content_md, version, tags_json, is_accessibility_guide, author_id, updated_by)
       VALUES (?, ?, ?, ?, NULL, ?, 1, ?, 1, ?, ?)`,
      [
        'cmp-erisilebilirlik-ve-braille-standartlari',
        'Erişilebilir Konser, Belge ve Braille Nota Standartları',
        'Erişilebilirlik Yönergesi',
        'organization',
        `# ÇMP Erişilebilirlik Standartları (WCAG 2.2 AA & Saha)\n\n1. **Braille ve Büyük Punto**: Tüm konser program kitapçıkları ve gerekli partisyonlar için Braille baskı ve en az 18pt yüksek kontrastlı büyük punto hazırlığı prodüksiyon takvimine dahil edilir.\n2. **Fiziksel Erişim**: Konser ve atölye mekânlarında basamaksız giriş, asansör ve refakatçi oturma düzeni etkinlik öncesinde kontrol edilir.\n3. **Dijital Erişilebilirlik**: Tüm kurumsal duyuru ve belgeler ekran okuyucu uyumlu semantik başlıklarla yayımlanır.`,
        JSON.stringify(['Erişilebilirlik', 'Braille', 'WCAG 2.2']),
        bootstrapUserId,
        bootstrapUserId,
      ],
    );
  });
}

export async function getGovernanceSnapshotAsync(): Promise<GovernanceSnapshot> {
  const [activeCoordinators, respRows, memberships, boardMembers, boardSettings] = await Promise.all([
    dbClient.query<{ unitId: number; userId: number }>(
      'SELECT unit_id AS unitId, user_id AS userId FROM active_unit_coordinators',
    ),
    dbClient.query<{ unitId: number; userId: number; permJson: string }>(
      'SELECT unit_id AS unitId, user_id AS userId, delegated_permissions_json AS permJson FROM active_unit_responsibles',
    ),
    dbClient.query<{ unitId: number; userId: number }>(
      'SELECT unit_id AS unitId, user_id AS userId FROM unit_memberships WHERE is_active = 1',
    ),
    dbClient
      .query<{ userId: number; seatTitle: string; membershipType: 'appointed' | 'ex_officio' }>(
        `SELECT e.user_id AS userId, e.seat_title AS seatTitle, e.membership_type AS membershipType
         FROM executive_board_members e
         JOIN users u ON u.id = e.user_id AND u.is_active = 1
         WHERE e.is_active = 1`,
      )
      .catch(() => []),
    dbClient
      .get<{ chairpersonUserId: number | null }>(
        `SELECT u.id AS chairpersonUserId
         FROM executive_board_settings s
         JOIN users u ON u.id = s.chairperson_user_id AND u.is_active = 1
         WHERE s.id = 1`,
      )
      .catch(() => undefined),
  ]);

  const activeResponsibles = respRows.map((r) => ({
    unitId: Number(r.unitId),
    userId: Number(r.userId),
    delegatedPermissions: safeJsonParse<DelegatedPermissionKey[]>(
      typeof r.permJson === 'string' ? r.permJson : JSON.stringify(r.permJson),
      [],
    ),
  }));

  return {
    activeCoordinators: activeCoordinators.map((c) => ({ unitId: Number(c.unitId), userId: Number(c.userId) })),
    activeResponsibles,
    memberships: memberships.map((m) => ({ unitId: Number(m.unitId), userId: Number(m.userId) })),
    executiveBoardMembers: boardMembers.map((m) => ({
      userId: Number(m.userId),
      seatTitle: m.seatTitle || 'Yürütme Kurulu Üyesi',
      membershipType: m.membershipType === 'ex_officio' ? 'ex_officio' : 'appointed',
    })),
    boardChairpersonUserId: boardSettings?.chairpersonUserId ? Number(boardSettings.chairpersonUserId) : null,
  };
}

export async function writeAuditLogAsync(
  actor: { id: number | null; fullName: string },
  action: string,
  targetType: string,
  targetId: string | number,
  details: Record<string, unknown> = {},
): Promise<void> {
  await dbClient.run(
    `INSERT INTO audit_logs (actor_id, actor_name, action, target_type, target_id, details_json)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [actor.id, actor.fullName, action, targetType, String(targetId), JSON.stringify(details)],
  );
}

/**
 * Stage 2D & Stage 7 Deduplicated, Preference-Aware Notification Helper:
 * - Honors user notification preferences (category toggles) and Europe/Istanbul quiet hours for non-urgent automated reminders.
 * - Inserts a notification for `userId` only if no notification with the same `(user_id, dedupe_key)` already exists.
 */
export async function createDedupedNotificationAsync(params: {
  userId: number;
  category: string;
  title: string;
  message: string;
  linkPath?: string;
  dedupeKey?: string | null;
  isAutomated?: boolean;
  isUrgent?: boolean;
  nowDate?: Date;
  client?: DbClient;
}): Promise<{ created: boolean; suppressedReason?: 'duplicate' | 'category_muted' | 'quiet_hours' }> {
  const {
    userId,
    category,
    title,
    message,
    linkPath = '/',
    dedupeKey = null,
    isAutomated = false,
    isUrgent = false,
    nowDate = new Date(),
    client = dbClient,
  } = params;
  if (!userId || userId <= 0) return { created: false };

  const profile = await client
    .get<{ notification_prefs_json: string }>(
      'SELECT notification_prefs_json FROM user_profiles WHERE user_id = ? LIMIT 1',
      [userId],
    )
    .catch(() => undefined);

  const prefs = parseNotificationPreferences(profile?.notification_prefs_json);
  const decision = shouldDeliverNotification({
    prefs,
    category,
    isAutomated,
    isUrgent,
    nowDate,
  });
  if (!decision.allow) {
    return { created: false, suppressedReason: decision.suppressedReason };
  }

  if (dedupeKey) {
    const existing = await client.get<{ id: number }>(
      'SELECT id FROM notifications WHERE user_id = ? AND dedupe_key = ? LIMIT 1',
      [userId, dedupeKey],
    );
    if (existing) return { created: false, suppressedReason: 'duplicate' };
  }

  await client.run(
    `INSERT INTO notifications (user_id, category, title, message, link_path, dedupe_key)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [userId, category, title, message, linkPath, dedupeKey],
  );
  return { created: true };
}

/**
 * Routes an operational notification directly to the target unit's active Coordinator and Unit Responsible
 * (skipping the actor who initiated the event, and never escalating routine work to the Executive Board).
 */
export async function notifyUnitLeadersAsync(params: {
  unitId: number;
  excludeUserId?: number | null;
  category: string;
  title: string;
  message: string;
  linkPath: string;
  dedupePrefix: string;
}): Promise<number[]> {
  const [coords, resps] = await Promise.all([
    dbClient.query<{ userId: number }>(
      `SELECT c.user_id AS userId FROM active_unit_coordinators c
       JOIN users u ON u.id = c.user_id AND u.is_active = 1
       WHERE c.unit_id = ?`,
      [params.unitId],
    ),
    dbClient.query<{ userId: number }>(
      `SELECT r.user_id AS userId FROM active_unit_responsibles r
       JOIN users u ON u.id = r.user_id AND u.is_active = 1
       WHERE r.unit_id = ?`,
      [params.unitId],
    ),
  ]);

  const recipientIds = Array.from(
    new Set([...coords.map((r) => Number(r.userId)), ...resps.map((r) => Number(r.userId))]),
  ).filter((uid) => uid > 0 && uid !== params.excludeUserId);

  const notified: number[] = [];
  for (const uid of recipientIds) {
    const res = await createDedupedNotificationAsync({
      userId: uid,
      category: params.category,
      title: params.title,
      message: params.message,
      linkPath: params.linkPath,
      dedupeKey: `${params.dedupePrefix}:u${uid}`,
    });
    if (res.created) notified.push(uid);
  }
  return notified;
}

// Local SQLite dev/test immediate schema bootstrap (production MySQL awaits initDatabase() in server.ts)
if (dbClient.dialect === 'sqlite' && dbClient.rawSqlite) {
  ensureSqliteBaseTables(dbClient.rawSqlite);
  runMigrations(dbClient.rawSqlite);
  void initDatabase();
}
