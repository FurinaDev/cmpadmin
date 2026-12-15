import type Database from 'better-sqlite3';

interface Migration {
  version: string;
  description: string;
  up: (db: Database.Database) => void;
}

function hasColumn(db: Database.Database, table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return cols.some((c) => c.name === column);
}

export const MIGRATIONS: Migration[] = [
  {
    version: '001_cmp_core_evolution_tables',
    description: 'Add password resets, CMP Connect, Projects, Events, Surveys, Unit modules, Mail Center, Score files & annotations',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS password_reset_tokens (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,
          expires_at TEXT NOT NULL,
          used_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- ====================================================================
        -- CMP CONNECT (Channels, DMs, Messages, Threads, Reactions, Pins, Files)
        -- ====================================================================
        CREATE TABLE IF NOT EXISTS chat_channels (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          slug TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          channel_type TEXT NOT NULL DEFAULT 'organization'
            CHECK (channel_type IN ('organization', 'announcements', 'unit', 'project', 'event', 'ensemble', 'executive')),
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          project_id INTEGER,
          event_id INTEGER,
          production_id INTEGER REFERENCES ensemble_productions(id) ON DELETE SET NULL,
          is_read_only_for_members INTEGER NOT NULL DEFAULT 0,
          is_archived INTEGER NOT NULL DEFAULT 0,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS chat_channel_members (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          channel_id INTEGER NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role TEXT NOT NULL DEFAULT 'member',
          joined_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(channel_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS conversations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL DEFAULT '',
          is_group INTEGER NOT NULL DEFAULT 0,
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS conversation_participants (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          joined_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(conversation_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          channel_id INTEGER REFERENCES chat_channels(id) ON DELETE CASCADE,
          conversation_id INTEGER REFERENCES conversations(id) ON DELETE CASCADE,
          parent_message_id INTEGER REFERENCES messages(id) ON DELETE CASCADE,
          author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          content TEXT NOT NULL,
          mentions_json TEXT NOT NULL DEFAULT '[]',
          is_edited INTEGER NOT NULL DEFAULT 0,
          is_deleted INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          CHECK ((channel_id IS NOT NULL AND conversation_id IS NULL) OR (channel_id IS NULL AND conversation_id IS NOT NULL))
        );

        CREATE TABLE IF NOT EXISTS message_reactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          emoji TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(message_id, user_id, emoji)
        );

        CREATE TABLE IF NOT EXISTS message_attachments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
          file_name TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          file_size INTEGER NOT NULL DEFAULT 0,
          storage_key TEXT NOT NULL,
          uploaded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS message_pins (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          channel_id INTEGER NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
          message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
          pinned_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          pinned_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(channel_id, message_id)
        );

        CREATE TABLE IF NOT EXISTS message_reads (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          channel_id INTEGER REFERENCES chat_channels(id) ON DELETE CASCADE,
          conversation_id INTEGER REFERENCES conversations(id) ON DELETE CASCADE,
          last_read_message_id INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, channel_id),
          UNIQUE(user_id, conversation_id)
        );

        -- ====================================================================
        -- PROJECTS, EVENTS & SURVEYS
        -- ====================================================================
        CREATE TABLE IF NOT EXISTS projects (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          summary TEXT NOT NULL DEFAULT '',
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          status TEXT NOT NULL DEFAULT 'planning'
            CHECK (status IN ('planning', 'active', 'grant_submitted', 'reporting', 'completed', 'archived')),
          funder_name TEXT NOT NULL DEFAULT '',
          grant_program TEXT NOT NULL DEFAULT '',
          budget_total REAL NOT NULL DEFAULT 0,
          budget_spent REAL NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'TRY',
          start_date TEXT NOT NULL DEFAULT '',
          end_date TEXT NOT NULL DEFAULT '',
          impact_notes TEXT NOT NULL DEFAULT '',
          evidence_summary TEXT NOT NULL DEFAULT '',
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS project_milestones (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          owner_name TEXT NOT NULL DEFAULT '',
          start_date TEXT NOT NULL DEFAULT '',
          due_date TEXT NOT NULL DEFAULT '',
          progress INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'planned'
            CHECK (status IN ('planned', 'in_progress', 'completed', 'delayed')),
          sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          event_type TEXT NOT NULL DEFAULT 'concert'
            CHECK (event_type IN ('concert', 'workshop', 'panel', 'festival', 'rehearsal', 'internal')),
          status TEXT NOT NULL DEFAULT 'planning'
            CHECK (status IN ('draft', 'planning', 'confirmed', 'rehearsal', 'live', 'completed', 'cancelled')),
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          event_date TEXT NOT NULL,
          venue TEXT NOT NULL DEFAULT '',
          capacity INTEGER NOT NULL DEFAULT 150,
          registered_count INTEGER NOT NULL DEFAULT 0,
          technical_rider TEXT NOT NULL DEFAULT '',
          accessibility_summary TEXT NOT NULL DEFAULT '',
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS event_run_of_show (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
          time_slot TEXT NOT NULL,
          duration_min INTEGER NOT NULL DEFAULT 15,
          title TEXT NOT NULL,
          responsible_name TEXT NOT NULL DEFAULT '',
          technical_cue TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'done')),
          sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS event_accessibility_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
          category TEXT NOT NULL DEFAULT 'Mekân Erişimi',
          requirement TEXT NOT NULL,
          is_completed INTEGER NOT NULL DEFAULT 0,
          notes TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS surveys (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          audience_type TEXT NOT NULL DEFAULT 'organization'
            CHECK (audience_type IN ('organization', 'unit', 'ensemble', 'executive_board')),
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          is_anonymous INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'closed')),
          closes_at TEXT,
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS survey_questions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          survey_id INTEGER NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
          prompt TEXT NOT NULL,
          question_type TEXT NOT NULL DEFAULT 'single_choice'
            CHECK (question_type IN ('single_choice', 'multiple_choice', 'text', 'rating', 'availability')),
          options_json TEXT NOT NULL DEFAULT '[]',
          required INTEGER NOT NULL DEFAULT 1,
          sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS survey_responses (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          survey_id INTEGER NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
          respondent_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          respondent_hash TEXT NOT NULL DEFAULT '',
          answers_json TEXT NOT NULL DEFAULT '{}',
          submitted_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- ====================================================================
        -- UNIT-SPECIFIC MODULES (Comms, HR, Art)
        -- ====================================================================
        CREATE TABLE IF NOT EXISTS comm_content_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          channel TEXT NOT NULL DEFAULT 'instagram'
            CHECK (channel IN ('instagram', 'linkedin', 'press_release', 'website', 'newsletter', 'youtube')),
          stage TEXT NOT NULL DEFAULT 'idea'
            CHECK (stage IN ('idea', 'draft', 'review', 'approved', 'scheduled', 'published')),
          scheduled_for TEXT,
          campaign_name TEXT NOT NULL DEFAULT '',
          copy_text TEXT NOT NULL DEFAULT '',
          owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS hr_applications (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
          applicant_name TEXT NOT NULL,
          applicant_email TEXT NOT NULL DEFAULT '',
          target_unit_slug TEXT NOT NULL DEFAULT '',
          role_interest TEXT NOT NULL DEFAULT '',
          stage TEXT NOT NULL DEFAULT 'received'
            CHECK (stage IN ('received', 'screening', 'interview', 'onboarding', 'accepted', 'archived')),
          skills_json TEXT NOT NULL DEFAULT '[]',
          kvkk_consent INTEGER NOT NULL DEFAULT 1,
          onboarding_checklist_json TEXT NOT NULL DEFAULT '[]',
          notes TEXT NOT NULL DEFAULT '',
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS artistic_repertoire (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
          work_title TEXT NOT NULL,
          composer_name TEXT NOT NULL,
          year_composed TEXT NOT NULL DEFAULT '',
          duration_min INTEGER NOT NULL DEFAULT 8,
          instrumentation TEXT NOT NULL DEFAULT '',
          season_tag TEXT NOT NULL DEFAULT '2026–2027',
          review_status TEXT NOT NULL DEFAULT 'proposed'
            CHECK (review_status IN ('proposed', 'artistic_board_review', 'selected', 'performed', 'archived')),
          notes TEXT NOT NULL DEFAULT '',
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS artistic_open_calls (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'composer_call'
            CHECK (category IN ('composer_call', 'performer_call', 'residency', 'collaboration')),
          deadline TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'open'
            CHECK (status IN ('draft', 'open', 'jury_review', 'closed')),
          submission_count INTEGER NOT NULL DEFAULT 0,
          summary TEXT NOT NULL DEFAULT '',
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- ====================================================================
        -- MAIL CENTER & ENSEMBLE SCORE ANNOTATIONS
        -- ====================================================================
        CREATE TABLE IF NOT EXISTS mail_messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          mailbox_email TEXT NOT NULL,
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          direction TEXT NOT NULL DEFAULT 'inbound' CHECK (direction IN ('inbound', 'outbound', 'draft')),
          folder TEXT NOT NULL DEFAULT 'inbox' CHECK (folder IN ('inbox', 'sent', 'drafts', 'archived')),
          from_address TEXT NOT NULL,
          to_address TEXT NOT NULL,
          subject TEXT NOT NULL,
          body_text TEXT NOT NULL DEFAULT '',
          labels_json TEXT NOT NULL DEFAULT '[]',
          assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
          internal_notes TEXT NOT NULL DEFAULT '',
          linked_task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
          approval_status TEXT NOT NULL DEFAULT 'not_required'
            CHECK (approval_status IN ('not_required', 'pending_approval', 'approved', 'sent')),
          approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS ensemble_score_annotations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          score_id INTEGER NOT NULL REFERENCES ensemble_scores(id) ON DELETE CASCADE,
          author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          measure_ref TEXT NOT NULL DEFAULT '',
          note TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX IF NOT EXISTS idx_messages_channel ON messages(channel_id, id DESC);
        CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, id DESC);
        CREATE INDEX IF NOT EXISTS idx_messages_parent ON messages(parent_message_id);
        CREATE INDEX IF NOT EXISTS idx_projects_unit ON projects(unit_id);
        CREATE INDEX IF NOT EXISTS idx_events_date ON events(event_date);
        CREATE INDEX IF NOT EXISTS idx_mail_unit ON mail_messages(unit_id, folder);
        CREATE INDEX IF NOT EXISTS idx_score_annotations ON ensemble_score_annotations(score_id);
      `);

      // Add real file storage metadata columns to ensemble_scores & documents idempotently
      if (!hasColumn(db, 'ensemble_scores', 'file_name')) {
        db.exec(`ALTER TABLE ensemble_scores ADD COLUMN file_name TEXT NOT NULL DEFAULT ''`);
      }
      if (!hasColumn(db, 'ensemble_scores', 'mime_type')) {
        db.exec(`ALTER TABLE ensemble_scores ADD COLUMN mime_type TEXT NOT NULL DEFAULT ''`);
      }
      if (!hasColumn(db, 'ensemble_scores', 'file_size')) {
        db.exec(`ALTER TABLE ensemble_scores ADD COLUMN file_size INTEGER NOT NULL DEFAULT 0`);
      }
      if (!hasColumn(db, 'ensemble_scores', 'storage_key')) {
        db.exec(`ALTER TABLE ensemble_scores ADD COLUMN storage_key TEXT NOT NULL DEFAULT ''`);
      }

      if (!hasColumn(db, 'documents', 'file_name')) {
        db.exec(`ALTER TABLE documents ADD COLUMN file_name TEXT NOT NULL DEFAULT ''`);
      }
      if (!hasColumn(db, 'documents', 'mime_type')) {
        db.exec(`ALTER TABLE documents ADD COLUMN mime_type TEXT NOT NULL DEFAULT ''`);
      }
      if (!hasColumn(db, 'documents', 'file_size')) {
        db.exec(`ALTER TABLE documents ADD COLUMN file_size INTEGER NOT NULL DEFAULT 0`);
      }
      if (!hasColumn(db, 'documents', 'storage_key')) {
        db.exec(`ALTER TABLE documents ADD COLUMN storage_key TEXT NOT NULL DEFAULT ''`);
      }

      // Add optional announcement linked_channel_id
      if (!hasColumn(db, 'announcements', 'linked_channel_id')) {
        db.exec(`ALTER TABLE announcements ADD COLUMN linked_channel_id INTEGER REFERENCES chat_channels(id) ON DELETE SET NULL`);
      }
    },
  },
  {
    version: '002_advisory_board_role_support',
    description: 'Ensure users and user_invitations allow advisory_board global_role cleanly',
    up: (db) => {
      // Check if users table CHECK already supports advisory_board
      const userSqlRow = db
        .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'")
        .get() as { sql: string } | undefined;

      if (userSqlRow && !userSqlRow.sql.includes('advisory_board')) {
        db.pragma('foreign_keys = OFF');
        const tx = db.transaction(() => {
          db.exec(`
            CREATE TABLE users_new (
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
            INSERT INTO users_new SELECT * FROM users;
            DROP TABLE users;
            ALTER TABLE users_new RENAME TO users;

            CREATE TABLE user_invitations_new (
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
            INSERT INTO user_invitations_new SELECT * FROM user_invitations;
            DROP TABLE user_invitations;
            ALTER TABLE user_invitations_new RENAME TO user_invitations;
          `);
        });
        tx();
        db.pragma('foreign_keys = ON');
      }
    },
  },
  {
    version: '003_institutional_systems_automation_integrations',
    description: 'Add Event QR attendees, Member Hub profiles, Knowledge Base, CMP Relations CRM, Asset & Rights, Resource Manager, Automation Center, and External API/Webhooks',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS event_attendees (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
          full_name TEXT NOT NULL,
          email TEXT NOT NULL DEFAULT '',
          accessibility_need TEXT NOT NULL DEFAULT '',
          checkin_code TEXT NOT NULL UNIQUE,
          checked_in_at TEXT,
          checked_in_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS user_profiles (
          user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          bio TEXT NOT NULL DEFAULT '',
          artistic_specialties_json TEXT NOT NULL DEFAULT '[]',
          instruments_json TEXT NOT NULL DEFAULT '[]',
          work_areas_json TEXT NOT NULL DEFAULT '[]',
          availability_note TEXT NOT NULL DEFAULT '',
          certificates_json TEXT NOT NULL DEFAULT '[]',
          orientation_steps_json TEXT NOT NULL DEFAULT '[]',
          phone_visibility TEXT NOT NULL DEFAULT 'officers'
            CHECK (phone_visibility IN ('private', 'officers', 'organization')),
          notification_prefs_json TEXT NOT NULL DEFAULT '{}',
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS knowledge_articles (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          slug TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'Kurum Yönergesi',
          scope TEXT NOT NULL DEFAULT 'organization'
            CHECK (scope IN ('organization', 'executive', 'unit', 'ensemble')),
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          content_md TEXT NOT NULL DEFAULT '',
          version INTEGER NOT NULL DEFAULT 1,
          tags_json TEXT NOT NULL DEFAULT '[]',
          is_accessibility_guide INTEGER NOT NULL DEFAULT 0,
          author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          updated_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS knowledge_revisions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          article_id INTEGER NOT NULL REFERENCES knowledge_articles(id) ON DELETE CASCADE,
          version INTEGER NOT NULL,
          content_md TEXT NOT NULL,
          change_note TEXT NOT NULL DEFAULT '',
          edited_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS crm_contacts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          category TEXT NOT NULL DEFAULT 'cultural_org'
            CHECK (category IN ('artist', 'composer', 'performer', 'venue', 'university', 'cultural_org', 'funder', 'supporter', 'media', 'technical_vendor', 'other')),
          organization_name TEXT NOT NULL,
          contact_person TEXT NOT NULL DEFAULT '',
          email TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          city TEXT NOT NULL DEFAULT '',
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          linked_project_code TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active'
            CHECK (status IN ('active', 'prospective', 'partner', 'archived')),
          last_contact_at TEXT,
          next_followup_at TEXT,
          notes TEXT NOT NULL DEFAULT '',
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS crm_interactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          contact_id INTEGER NOT NULL REFERENCES crm_contacts(id) ON DELETE CASCADE,
          interaction_type TEXT NOT NULL DEFAULT 'note'
            CHECK (interaction_type IN ('meeting', 'email', 'call', 'proposal', 'event', 'note')),
          summary TEXT NOT NULL,
          interaction_date TEXT NOT NULL,
          logged_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS media_assets (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          asset_type TEXT NOT NULL DEFAULT 'document'
            CHECK (asset_type IN ('score', 'audio', 'video', 'photo', 'graphic', 'logo', 'design', 'document')),
          copyright_holder TEXT NOT NULL DEFAULT '',
          license_type TEXT NOT NULL DEFAULT 'Kurumsal Kullanım İzni',
          usage_scope TEXT NOT NULL DEFAULT 'ÇMP Arşiv & Dijital Yayın',
          expires_at TEXT,
          version TEXT NOT NULL DEFAULT 'v1.0',
          scope TEXT NOT NULL DEFAULT 'organization'
            CHECK (scope IN ('organization', 'unit', 'ensemble', 'executive')),
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          related_entity TEXT NOT NULL DEFAULT '',
          file_name TEXT NOT NULL DEFAULT '',
          mime_type TEXT NOT NULL DEFAULT '',
          file_size INTEGER NOT NULL DEFAULT 0,
          storage_key TEXT NOT NULL DEFAULT '',
          uploaded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS resources (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'equipment'
            CHECK (category IN ('equipment', 'instrument', 'music_stand', 'technical', 'recorder', 'hall', 'rehearsal_room')),
          location TEXT NOT NULL DEFAULT '',
          condition_status TEXT NOT NULL DEFAULT 'available'
            CHECK (condition_status IN ('available', 'reserved', 'checked_out', 'maintenance', 'damaged')),
          custodian_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS resource_reservations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
          reserved_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          purpose TEXT NOT NULL,
          start_at TEXT NOT NULL,
          end_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'reserved'
            CHECK (status IN ('reserved', 'checked_out', 'returned', 'cancelled')),
          return_note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS automation_rules (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          slug TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          trigger_type TEXT NOT NULL,
          trigger_config_json TEXT NOT NULL DEFAULT '{}',
          condition_config_json TEXT NOT NULL DEFAULT '{}',
          action_type TEXT NOT NULL,
          action_config_json TEXT NOT NULL DEFAULT '{}',
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          schedule_cron TEXT NOT NULL DEFAULT '',
          timezone TEXT NOT NULL DEFAULT 'Europe/Istanbul',
          is_enabled INTEGER NOT NULL DEFAULT 1,
          max_retries INTEGER NOT NULL DEFAULT 2,
          next_run_at TEXT,
          last_run_at TEXT,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS automation_runs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          rule_id INTEGER NOT NULL REFERENCES automation_rules(id) ON DELETE CASCADE,
          idempotency_key TEXT NOT NULL UNIQUE,
          trigger_source TEXT NOT NULL DEFAULT 'manual',
          is_dry_run INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'running'
            CHECK (status IN ('running', 'success', 'partial_success', 'failed', 'skipped')),
          records_scanned INTEGER NOT NULL DEFAULT 0,
          records_affected INTEGER NOT NULL DEFAULT 0,
          summary TEXT NOT NULL DEFAULT '',
          error_text TEXT NOT NULL DEFAULT '',
          attempt INTEGER NOT NULL DEFAULT 1,
          started_at TEXT NOT NULL DEFAULT (datetime('now')),
          finished_at TEXT
        );

        CREATE TABLE IF NOT EXISTS automation_job_locks (
          lock_name TEXT PRIMARY KEY,
          locked_by TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          acquired_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS api_tokens (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          service_account TEXT NOT NULL,
          token_prefix TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          scopes_json TEXT NOT NULL DEFAULT '[]',
          rate_limit_per_min INTEGER NOT NULL DEFAULT 60,
          is_revoked INTEGER NOT NULL DEFAULT 0,
          last_used_at TEXT,
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS webhook_endpoints (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          target_url TEXT NOT NULL,
          secret_hash TEXT NOT NULL,
          events_json TEXT NOT NULL DEFAULT '[]',
          is_active INTEGER NOT NULL DEFAULT 1,
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS integration_sync_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          source_service TEXT NOT NULL,
          idempotency_key TEXT NOT NULL UNIQUE,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'failed', 'skipped')),
          before_json TEXT NOT NULL DEFAULT '{}',
          after_json TEXT NOT NULL DEFAULT '{}',
          error_message TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX IF NOT EXISTS idx_ev_attendees ON event_attendees(event_id);
        CREATE INDEX IF NOT EXISTS idx_kb_scope ON knowledge_articles(scope, unit_id);
        CREATE INDEX IF NOT EXISTS idx_crm_category ON crm_contacts(category, status);
        CREATE INDEX IF NOT EXISTS idx_auto_rules_next ON automation_rules(is_enabled, next_run_at);
        CREATE INDEX IF NOT EXISTS idx_auto_runs_rule ON automation_runs(rule_id, id DESC);
      `);
    },
  },
  {
    version: '004_unified_enterprise_platform',
    description: 'Add multi-view calendar metadata, rich member profiles, org/personnel diagrams, funding tracker, artist portal, accessibility center, knowledge graph, common infra, extended modules, and automation approval queue',
    up: (db) => {
      // 1. Extended calendar_events columns
      if (!hasColumn(db, 'calendar_events', 'category')) {
        db.exec(`ALTER TABLE calendar_events ADD COLUMN category TEXT NOT NULL DEFAULT 'meeting'`);
      }
      if (!hasColumn(db, 'calendar_events', 'color_hex')) {
        db.exec(`ALTER TABLE calendar_events ADD COLUMN color_hex TEXT NOT NULL DEFAULT '#004AC6'`);
      }
      if (!hasColumn(db, 'calendar_events', 'shared_to_master')) {
        db.exec(`ALTER TABLE calendar_events ADD COLUMN shared_to_master INTEGER NOT NULL DEFAULT 0`);
      }
      if (!hasColumn(db, 'calendar_events', 'project_id')) {
        db.exec(`ALTER TABLE calendar_events ADD COLUMN project_id INTEGER`);
      }
      if (!hasColumn(db, 'calendar_events', 'event_id')) {
        db.exec(`ALTER TABLE calendar_events ADD COLUMN event_id INTEGER`);
      }
      if (!hasColumn(db, 'calendar_events', 'production_id')) {
        db.exec(`ALTER TABLE calendar_events ADD COLUMN production_id INTEGER`);
      }
      if (!hasColumn(db, 'calendar_events', 'visibility_note')) {
        db.exec(`ALTER TABLE calendar_events ADD COLUMN visibility_note TEXT NOT NULL DEFAULT ''`);
      }
      if (!hasColumn(db, 'calendar_events', 'version')) {
        db.exec(`ALTER TABLE calendar_events ADD COLUMN version INTEGER NOT NULL DEFAULT 1`);
      }

      // 2. Extended user_profiles, tasks & documents columns (rich profile + drag-drop order)
      if (!hasColumn(db, 'user_profiles', 'about_me')) {
        db.exec(`ALTER TABLE user_profiles ADD COLUMN about_me TEXT NOT NULL DEFAULT ''`);
      }
      if (!hasColumn(db, 'user_profiles', 'education')) {
        db.exec(`ALTER TABLE user_profiles ADD COLUMN education TEXT NOT NULL DEFAULT ''`);
      }
      if (!hasColumn(db, 'user_profiles', 'hobbies')) {
        db.exec(`ALTER TABLE user_profiles ADD COLUMN hobbies TEXT NOT NULL DEFAULT ''`);
      }
      if (!hasColumn(db, 'user_profiles', 'avatar_url')) {
        db.exec(`ALTER TABLE user_profiles ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''`);
      }
      if (!hasColumn(db, 'user_profiles', 'portfolio_links_json')) {
        db.exec(`ALTER TABLE user_profiles ADD COLUMN portfolio_links_json TEXT NOT NULL DEFAULT '[]'`);
      }
      if (!hasColumn(db, 'user_profiles', 'dashboard_layout_json')) {
        db.exec(`ALTER TABLE user_profiles ADD COLUMN dashboard_layout_json TEXT NOT NULL DEFAULT '[]'`);
      }
      if (!hasColumn(db, 'tasks', 'sort_order')) {
        db.exec(`ALTER TABLE tasks ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0`);
      }
      if (!hasColumn(db, 'documents', 'sort_order')) {
        db.exec(`ALTER TABLE documents ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0`);
      }

      db.exec(`
        -- 3. Şemalar: Organizasyon Şeması & Teşkilat Şeması
        CREATE TABLE IF NOT EXISTS org_diagrams (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          diagram_type TEXT NOT NULL UNIQUE CHECK (diagram_type IN ('organization', 'personnel')),
          title TEXT NOT NULL,
          nodes_json TEXT NOT NULL DEFAULT '[]',
          edges_json TEXT NOT NULL DEFAULT '[]',
          viewport_json TEXT NOT NULL DEFAULT '{"x":0,"y":0,"zoom":1}',
          version INTEGER NOT NULL DEFAULT 1,
          updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS org_diagram_revisions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          diagram_id INTEGER NOT NULL REFERENCES org_diagrams(id) ON DELETE CASCADE,
          version INTEGER NOT NULL,
          nodes_json TEXT NOT NULL DEFAULT '[]',
          edges_json TEXT NOT NULL DEFAULT '[]',
          change_note TEXT NOT NULL DEFAULT '',
          saved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 4. Kaynak Geliştirme & Fon Takip Merkezi
        CREATE TABLE IF NOT EXISTS funding_sources (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          institution_type TEXT NOT NULL DEFAULT 'uluslararasi_fon',
          official_url TEXT NOT NULL,
          rss_or_api_url TEXT NOT NULL DEFAULT '',
          country_region TEXT NOT NULL DEFAULT 'Uluslararası / AB',
          is_active INTEGER NOT NULL DEFAULT 1,
          last_checked_at TEXT,
          notes TEXT NOT NULL DEFAULT '',
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS funding_opportunities (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          source_id INTEGER REFERENCES funding_sources(id) ON DELETE SET NULL,
          title TEXT NOT NULL,
          funder_name TEXT NOT NULL,
          program_category TEXT NOT NULL DEFAULT 'Kültür & Çağdaş Müzik',
          official_url TEXT NOT NULL,
          verified_at TEXT NOT NULL DEFAULT (datetime('now')),
          deadline_date TEXT,
          budget_min REAL NOT NULL DEFAULT 0,
          budget_max REAL NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'EUR',
          eligibility_status TEXT NOT NULL DEFAULT 'inceleniyor'
            CHECK (eligibility_status IN ('derneklesme_oncesi_uygun', 'derneklesme_sonrasi_uygun', 'ortak_kurum_gerekli', 'inceleniyor', 'uygun_degil', 'suresi_doldu')),
          application_status TEXT NOT NULL DEFAULT 'takipte'
            CHECK (application_status IN ('takipte', 'hazirlikta', 'basvuruldu', 'kabul_edildi', 'reddedildi', 'arsivlendi')),
          official_summary TEXT NOT NULL DEFAULT '',
          ai_commentary TEXT NOT NULL DEFAULT '',
          owner_unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS funding_scan_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          source_id INTEGER REFERENCES funding_sources(id) ON DELETE SET NULL,
          source_name TEXT NOT NULL,
          target_url TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'unreachable', 'blocked', 'error')),
          http_status INTEGER NOT NULL DEFAULT 0,
          message TEXT NOT NULL DEFAULT '',
          triggered_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 5. CMP Artist & Composer Portal + Open Calls & Blind Jury
        CREATE TABLE IF NOT EXISTS artist_profiles (
          user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          artist_discipline TEXT NOT NULL DEFAULT 'Besteci / İcracı',
          biography TEXT NOT NULL DEFAULT '',
          website_url TEXT NOT NULL DEFAULT '',
          portfolio_links_json TEXT NOT NULL DEFAULT '[]',
          instruments_json TEXT NOT NULL DEFAULT '[]',
          city_country TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS artist_works (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          artist_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          work_type TEXT NOT NULL DEFAULT 'chamber' CHECK (work_type IN ('solo', 'chamber', 'ensemble', 'electroacoustic', 'multimedia', 'other')),
          year_composed TEXT NOT NULL DEFAULT '',
          duration_min INTEGER NOT NULL DEFAULT 8,
          instrumentation TEXT NOT NULL DEFAULT '',
          program_note TEXT NOT NULL DEFAULT '',
          score_file_name TEXT NOT NULL DEFAULT '',
          score_storage_key TEXT NOT NULL DEFAULT '',
          score_mime_type TEXT NOT NULL DEFAULT '',
          audio_ref_url TEXT NOT NULL DEFAULT '',
          review_status TEXT NOT NULL DEFAULT 'submitted' CHECK (review_status IN ('submitted', 'under_review', 'shortlisted', 'selected', 'archived')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS artist_invitations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          artist_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          production_id INTEGER REFERENCES ensemble_productions(id) ON DELETE SET NULL,
          title TEXT NOT NULL,
          role_description TEXT NOT NULL DEFAULT '',
          event_date TEXT NOT NULL DEFAULT '',
          venue TEXT NOT NULL DEFAULT '',
          fee_note TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'completed')),
          artist_response_note TEXT NOT NULL DEFAULT '',
          responded_at TEXT,
          invited_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS open_call_submissions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          open_call_id INTEGER NOT NULL REFERENCES artistic_open_calls(id) ON DELETE CASCADE,
          applicant_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          applicant_name TEXT NOT NULL,
          applicant_email TEXT NOT NULL DEFAULT '',
          blind_code TEXT NOT NULL UNIQUE,
          work_title TEXT NOT NULL,
          instrumentation TEXT NOT NULL DEFAULT '',
          statement TEXT NOT NULL DEFAULT '',
          file_name TEXT NOT NULL DEFAULT '',
          storage_key TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'blind_review', 'shortlisted', 'selected', 'not_selected')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS jury_evaluations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          submission_id INTEGER NOT NULL REFERENCES open_call_submissions(id) ON DELETE CASCADE,
          juror_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          artistic_score INTEGER NOT NULL DEFAULT 3,
          feasibility_score INTEGER NOT NULL DEFAULT 3,
          accessibility_score INTEGER NOT NULL DEFAULT 3,
          comment TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(submission_id, juror_id)
        );

        -- 6. CMP Accessibility Center
        CREATE TABLE IF NOT EXISTS accessibility_braille_jobs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          work_title TEXT NOT NULL,
          composer_name TEXT NOT NULL DEFAULT '',
          part_name TEXT NOT NULL DEFAULT 'Tam Partitür',
          production_id INTEGER REFERENCES ensemble_productions(id) ON DELETE SET NULL,
          stage TEXT NOT NULL DEFAULT 'requested'
            CHECK (stage IN ('requested', 'format_check', 'transcription', 'proofing', 'delivered')),
          source_format TEXT NOT NULL DEFAULT 'MusicXML / PDF',
          assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
          due_date TEXT,
          notes TEXT NOT NULL DEFAULT '',
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS venue_accessibility_profiles (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          venue_name TEXT NOT NULL,
          city TEXT NOT NULL DEFAULT 'İstanbul',
          address TEXT NOT NULL DEFAULT '',
          step_free_entry INTEGER NOT NULL DEFAULT 0,
          accessible_restroom INTEGER NOT NULL DEFAULT 0,
          hearing_loop INTEGER NOT NULL DEFAULT 0,
          tactile_guidance INTEGER NOT NULL DEFAULT 0,
          wheelchair_seats INTEGER NOT NULL DEFAULT 0,
          verified_at TEXT,
          is_verified INTEGER NOT NULL DEFAULT 0,
          notes TEXT NOT NULL DEFAULT '',
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS accessible_document_checks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          document_title TEXT NOT NULL,
          format_type TEXT NOT NULL DEFAULT 'PDF / Web',
          alt_text_checked INTEGER NOT NULL DEFAULT 0,
          contrast_checked INTEGER NOT NULL DEFAULT 0,
          screen_reader_checked INTEGER NOT NULL DEFAULT 0,
          braille_ready INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'in_review' CHECK (status IN ('in_review', 'compliant', 'needs_fix')),
          notes TEXT NOT NULL DEFAULT '',
          checked_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS accessibility_requests (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          requester_name TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'Etkinlik Erişimi',
          related_event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
          description TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved')),
          resolution_note TEXT NOT NULL DEFAULT '',
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 7. CMP Knowledge Graph (Universal Entity Relations)
        CREATE TABLE IF NOT EXISTS entity_links (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          source_type TEXT NOT NULL,
          source_id INTEGER NOT NULL,
          target_type TEXT NOT NULL,
          target_id INTEGER NOT NULL,
          relation_type TEXT NOT NULL DEFAULT 'related_to',
          notes TEXT NOT NULL DEFAULT '',
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(source_type, source_id, target_type, target_id, relation_type)
        );

        -- 8. Common Institutional Infrastructure
        CREATE TABLE IF NOT EXISTS entity_comments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_type TEXT NOT NULL,
          entity_id INTEGER NOT NULL,
          author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          content TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS workflow_approvals (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_type TEXT NOT NULL,
          entity_id INTEGER NOT NULL,
          title TEXT NOT NULL,
          step_name TEXT NOT NULL DEFAULT 'Yönetim Onayı',
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'revision_requested')),
          requested_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          decision_note TEXT NOT NULL DEFAULT '',
          decided_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS record_revisions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_type TEXT NOT NULL,
          entity_id INTEGER NOT NULL,
          changed_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          change_summary TEXT NOT NULL,
          diff_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS custom_fields (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_type TEXT NOT NULL,
          field_key TEXT NOT NULL,
          field_label TEXT NOT NULL,
          field_type TEXT NOT NULL DEFAULT 'text' CHECK (field_type IN ('text', 'number', 'date', 'select', 'boolean')),
          options_json TEXT NOT NULL DEFAULT '[]',
          is_required INTEGER NOT NULL DEFAULT 0,
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(entity_type, field_key)
        );

        CREATE TABLE IF NOT EXISTS custom_field_values (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          field_id INTEGER NOT NULL REFERENCES custom_fields(id) ON DELETE CASCADE,
          entity_id INTEGER NOT NULL,
          value_text TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(field_id, entity_id)
        );

        CREATE TABLE IF NOT EXISTS saved_views (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          module_key TEXT NOT NULL,
          name TEXT NOT NULL,
          filter_json TEXT NOT NULL DEFAULT '{}',
          is_shared INTEGER NOT NULL DEFAULT 0,
          owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS institutional_templates (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          category TEXT NOT NULL DEFAULT 'Süreç Şablonu',
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          payload_json TEXT NOT NULL DEFAULT '{}',
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 9. Extended Corporate Modules
        CREATE TABLE IF NOT EXISTS contracts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          contract_type TEXT NOT NULL DEFAULT 'Sanatçı / Eser İzni',
          counterparty_name TEXT NOT NULL,
          artist_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          start_date TEXT NOT NULL DEFAULT '',
          end_date TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'under_review', 'active', 'expiring_soon', 'expired', 'terminated')),
          rights_scope TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS budget_entries (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          fiscal_year INTEGER NOT NULL DEFAULT 2026,
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
          category TEXT NOT NULL DEFAULT 'Prodüksiyon',
          title TEXT NOT NULL,
          entry_type TEXT NOT NULL DEFAULT 'expense' CHECK (entry_type IN ('income', 'expense', 'grant_allocation')),
          planned_amount REAL NOT NULL DEFAULT 0,
          actual_amount REAL NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'TRY',
          status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'approved', 'committed', 'paid')),
          entry_date TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS production_lifecycle_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          season_tag TEXT NOT NULL DEFAULT '2026–2027',
          stage_index INTEGER NOT NULL DEFAULT 1,
          stage_key TEXT NOT NULL DEFAULT 'proposal',
          lead_unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          target_concert_date TEXT NOT NULL DEFAULT '',
          accessibility_verified INTEGER NOT NULL DEFAULT 0,
          notes TEXT NOT NULL DEFAULT '',
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS media_archive_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          media_type TEXT NOT NULL DEFAULT 'audio' CHECK (media_type IN ('audio', 'video', 'photo', 'program_booklet', 'press_clip')),
          recorded_date TEXT NOT NULL DEFAULT '',
          concert_or_project TEXT NOT NULL DEFAULT '',
          credits TEXT NOT NULL DEFAULT '',
          rights_clearance TEXT NOT NULL DEFAULT 'Kurumsal Arşiv',
          external_url TEXT NOT NULL DEFAULT '',
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS volunteer_shifts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          volunteer_name TEXT NOT NULL,
          volunteer_email TEXT NOT NULL DEFAULT '',
          event_title TEXT NOT NULL,
          role_label TEXT NOT NULL DEFAULT 'Karşılama & Erişim Destek',
          shift_date TEXT NOT NULL,
          hours_logged REAL NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned', 'confirmed', 'completed', 'cancelled')),
          notes TEXT NOT NULL DEFAULT '',
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS strategic_goals (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          period_label TEXT NOT NULL DEFAULT '2026–2027 Sezonu',
          pillar TEXT NOT NULL DEFAULT 'Sanatsal Üretim',
          objective TEXT NOT NULL,
          key_result TEXT NOT NULL,
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          progress_pct INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'on_track' CHECK (status IN ('on_track', 'at_risk', 'delayed', 'achieved')),
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS risk_register (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'Operasyonel',
          likelihood INTEGER NOT NULL DEFAULT 2,
          impact INTEGER NOT NULL DEFAULT 3,
          mitigation_plan TEXT NOT NULL DEFAULT '',
          owner_unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'mitigating', 'closed')),
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS helpdesk_tickets (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          subject TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'Teknik & Hesap',
          priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'critical')),
          status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting_user', 'resolved', 'closed')),
          description TEXT NOT NULL DEFAULT '',
          resolution_note TEXT NOT NULL DEFAULT '',
          requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 10. Process-Oriented Automation Mandatory Human Approval Queue
        CREATE TABLE IF NOT EXISTS automation_approval_queue (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          rule_id INTEGER REFERENCES automation_rules(id) ON DELETE SET NULL,
          scenario_key TEXT NOT NULL,
          title TEXT NOT NULL,
          impact_summary TEXT NOT NULL,
          proposed_actions_json TEXT NOT NULL DEFAULT '[]',
          status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('pending_approval', 'approved', 'rejected', 'executed')),
          requested_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          decision_note TEXT NOT NULL DEFAULT '',
          decided_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX IF NOT EXISTS idx_entity_links_src ON entity_links(source_type, source_id);
        CREATE INDEX IF NOT EXISTS idx_entity_links_tgt ON entity_links(target_type, target_id);
        CREATE INDEX IF NOT EXISTS idx_entity_comments_target ON entity_comments(entity_type, entity_id);
        CREATE INDEX IF NOT EXISTS idx_funding_opp_status ON funding_opportunities(eligibility_status, application_status);
        CREATE INDEX IF NOT EXISTS idx_contracts_artist ON contracts(artist_user_id, status);
        CREATE INDEX IF NOT EXISTS idx_auto_approval_status ON automation_approval_queue(status, id DESC);
      `);
    },
  },
  {
    version: '005_v260_connect_meetings_google_workspace',
    description:
      'Connect 2.0 policies/mentions/polls/previews, Executive Board & Weekly Unit meetings, custom badge visuals, announcement revisions, user favorites, KB view tracking, and Google Workspace integration',
    up: (db) => {
      const safeAlter = (sql: string) => {
        try {
          db.exec(sql);
        } catch (err: any) {
          if (!String(err?.message || '').includes('duplicate column')) throw err;
        }
      };

      // 1. Connect 2.0 channel permissions & message enhancements
      safeAlter(`ALTER TABLE chat_channels ADD COLUMN post_policy TEXT NOT NULL DEFAULT 'all_members'`);
      safeAlter(`ALTER TABLE chat_channels ADD COLUMN allowed_writer_ids_json TEXT NOT NULL DEFAULT '[]'`);
      safeAlter(`ALTER TABLE chat_channels ADD COLUMN admin_user_ids_json TEXT NOT NULL DEFAULT '[]'`);

      safeAlter(`ALTER TABLE messages ADD COLUMN is_all_mention INTEGER NOT NULL DEFAULT 0`);
      safeAlter(`ALTER TABLE messages ADD COLUMN linked_survey_id INTEGER REFERENCES surveys(id) ON DELETE SET NULL`);
      safeAlter(`ALTER TABLE messages ADD COLUMN link_preview_json TEXT NOT NULL DEFAULT ''`);

      // 2. Executive Board & Weekly Unit Meetings enhancements
      safeAlter(`ALTER TABLE board_meetings ADD COLUMN recurrence_rule TEXT NOT NULL DEFAULT ''`);
      safeAlter(`ALTER TABLE board_meetings ADD COLUMN duration_minutes INTEGER NOT NULL DEFAULT 60`);
      safeAlter(`ALTER TABLE board_meetings ADD COLUMN google_event_id TEXT NOT NULL DEFAULT ''`);
      safeAlter(`ALTER TABLE board_meetings ADD COLUMN google_meet_url TEXT NOT NULL DEFAULT ''`);
      safeAlter(`ALTER TABLE board_meetings ADD COLUMN google_doc_id TEXT NOT NULL DEFAULT ''`);
      safeAlter(`ALTER TABLE board_meetings ADD COLUMN google_doc_url TEXT NOT NULL DEFAULT ''`);
      safeAlter(`ALTER TABLE board_meetings ADD COLUMN attendees_json TEXT NOT NULL DEFAULT '[]'`);
      safeAlter(`ALTER TABLE board_meetings ADD COLUMN decisions_summary TEXT NOT NULL DEFAULT ''`);
      safeAlter(`ALTER TABLE board_meetings ADD COLUMN template_key TEXT NOT NULL DEFAULT ''`);

      // 3. Calendar & Documents Google Workspace sync fields
      safeAlter(`ALTER TABLE calendar_events ADD COLUMN google_event_id TEXT NOT NULL DEFAULT ''`);
      safeAlter(`ALTER TABLE calendar_events ADD COLUMN google_calendar_id TEXT NOT NULL DEFAULT ''`);
      safeAlter(`ALTER TABLE calendar_events ADD COLUMN google_meet_url TEXT NOT NULL DEFAULT ''`);
      safeAlter(`ALTER TABLE calendar_events ADD COLUMN recurrence_rule TEXT NOT NULL DEFAULT ''`);
      safeAlter(`ALTER TABLE calendar_events ADD COLUMN last_synced_at TEXT`);
      safeAlter(`ALTER TABLE calendar_events ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'local'`);

      safeAlter(`ALTER TABLE documents ADD COLUMN google_drive_file_id TEXT NOT NULL DEFAULT ''`);
      safeAlter(`ALTER TABLE documents ADD COLUMN google_drive_url TEXT NOT NULL DEFAULT ''`);
      safeAlter(`ALTER TABLE documents ADD COLUMN google_doc_id TEXT NOT NULL DEFAULT ''`);

      // 4. Custom Recognition Badge visual styling
      safeAlter(`ALTER TABLE badges ADD COLUMN icon_name TEXT NOT NULL DEFAULT 'award'`);
      safeAlter(`ALTER TABLE badges ADD COLUMN color_hex TEXT NOT NULL DEFAULT '#004AC6'`);
      safeAlter(`ALTER TABLE badges ADD COLUMN tier_style TEXT NOT NULL DEFAULT 'classic'`);

      // 5. New tables for Push Dispatches, Announcement Revisions, Favorites, KB Views, Google Workspace
      db.exec(`
        CREATE TABLE IF NOT EXISTS push_dispatches (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          target_scope TEXT NOT NULL DEFAULT 'organization',
          target_unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          target_user_ids_json TEXT NOT NULL DEFAULT '[]',
          recipient_count INTEGER NOT NULL DEFAULT 0,
          link_url TEXT NOT NULL DEFAULT '/connect',
          sent_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS announcement_revisions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          announcement_id INTEGER NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          edited_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          change_note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS user_favorites (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          item_type TEXT NOT NULL DEFAULT 'route',
          item_key TEXT NOT NULL,
          label TEXT NOT NULL,
          path TEXT NOT NULL DEFAULT '/',
          icon_name TEXT NOT NULL DEFAULT 'star',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, item_type, item_key)
        );

        CREATE TABLE IF NOT EXISTS knowledge_views (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          article_id INTEGER NOT NULL REFERENCES knowledge_articles(id) ON DELETE CASCADE,
          viewed_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, article_id)
        );

        CREATE TABLE IF NOT EXISTS google_workspace_connections (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          scope_type TEXT NOT NULL DEFAULT 'user',
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          google_email TEXT NOT NULL DEFAULT '',
          calendar_id TEXT NOT NULL DEFAULT 'primary',
          drive_folder_id TEXT NOT NULL DEFAULT '',
          encrypted_access_token TEXT NOT NULL DEFAULT '',
          encrypted_refresh_token TEXT NOT NULL DEFAULT '',
          token_expires_at TEXT,
          scopes_json TEXT NOT NULL DEFAULT '[]',
          is_connected INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS google_sync_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          service_name TEXT NOT NULL DEFAULT 'calendar',
          action_type TEXT NOT NULL DEFAULT 'sync',
          entity_type TEXT NOT NULL DEFAULT '',
          entity_id TEXT NOT NULL DEFAULT '',
          external_id TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'failed', 'skipped', 'unconfigured')),
          message TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX IF NOT EXISTS idx_push_dispatches_created ON push_dispatches(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_ann_revisions_ann ON announcement_revisions(announcement_id, id DESC);
        CREATE INDEX IF NOT EXISTS idx_user_favorites_user ON user_favorites(user_id, item_type);
        CREATE INDEX IF NOT EXISTS idx_knowledge_views_user ON knowledge_views(user_id, viewed_at DESC);
        CREATE INDEX IF NOT EXISTS idx_gws_conn_user ON google_workspace_connections(user_id, scope_type);
        CREATE INDEX IF NOT EXISTS idx_gws_logs_created ON google_sync_logs(created_at DESC);
      `);
    },
  },
  {
    version: '006_v270_user_lifecycle_and_unified_timeline',
    description: 'User account lifecycle statuses, password reset flags, and structured HR/open-call intake review fields',
    up: (db) => {
      const safeAlter = (sql: string) => {
        try {
          db.exec(sql);
        } catch (err: any) {
          if (!String(err?.message || '').toLowerCase().includes('duplicate column')) {
            throw err;
          }
        }
      };

      safeAlter(`ALTER TABLE users ADD COLUMN account_status TEXT NOT NULL DEFAULT 'active'`);
      safeAlter(`ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1`);
      safeAlter(`ALTER TABLE users ADD COLUMN must_reset_password INTEGER NOT NULL DEFAULT 0`);
      safeAlter(`ALTER TABLE users ADD COLUMN frozen_at TEXT`);
      safeAlter(`ALTER TABLE users ADD COLUMN archived_at TEXT`);
      safeAlter(`ALTER TABLE users ADD COLUMN archived_email TEXT NOT NULL DEFAULT ''`);

      safeAlter(`ALTER TABLE hr_applications ADD COLUMN assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL`);
      safeAlter(`ALTER TABLE hr_applications ADD COLUMN decision_notes TEXT NOT NULL DEFAULT ''`);

      safeAlter(`ALTER TABLE open_call_submissions ADD COLUMN assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL`);
      safeAlter(`ALTER TABLE open_call_submissions ADD COLUMN decision_notes TEXT NOT NULL DEFAULT ''`);
    },
  },
  {
    version: '007_v280_works_drive_mail_sync',
    description: 'Add entity_drive_links, Hostinger IMAP/SMTP mail fields, event venue link, and Google Workspace preferences',
    up: (db) => {
      const safeAlter = (sql: string) => {
        try {
          db.exec(sql);
        } catch (err: any) {
          if (!String(err?.message || '').toLowerCase().includes('duplicate column')) {
            throw err;
          }
        }
      };

      db.exec(`
        CREATE TABLE IF NOT EXISTS entity_drive_links (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_type TEXT NOT NULL,
          entity_id INTEGER NOT NULL,
          title TEXT NOT NULL,
          mime_type TEXT NOT NULL DEFAULT 'application/vnd.google-apps.document',
          drive_file_id TEXT NOT NULL DEFAULT '',
          drive_url TEXT NOT NULL,
          added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_drive_links_entity ON entity_drive_links(entity_type, entity_id);
      `);

      safeAlter(`ALTER TABLE mail_messages ADD COLUMN imap_uid TEXT NOT NULL DEFAULT ''`);
      safeAlter(`ALTER TABLE mail_messages ADD COLUMN message_id TEXT NOT NULL DEFAULT ''`);
      safeAlter(`ALTER TABLE mail_messages ADD COLUMN in_reply_to TEXT NOT NULL DEFAULT ''`);
      safeAlter(`ALTER TABLE mail_messages ADD COLUMN attachments_json TEXT`);

      safeAlter(`ALTER TABLE resource_reservations ADD COLUMN event_id INTEGER REFERENCES events(id) ON DELETE SET NULL`);
      safeAlter(`ALTER TABLE google_workspace_connections ADD COLUMN preferences_json TEXT`);
    },
  },
  {
    version: '008_v290_linkedin_and_project_updates',
    description: 'Add users.linkedin_url and project_updates timeline table for dated project progress and decisions',
    up: (db) => {
      const safeAlter = (sql: string) => {
        try {
          db.exec(sql);
        } catch (err: any) {
          if (!String(err?.message || '').toLowerCase().includes('duplicate column')) {
            throw err;
          }
        }
      };

      safeAlter(`ALTER TABLE users ADD COLUMN linkedin_url TEXT NOT NULL DEFAULT ''`);

      db.exec(`
        CREATE TABLE IF NOT EXISTS project_updates (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          entry_type TEXT NOT NULL DEFAULT 'progress'
            CHECK (entry_type IN ('progress', 'decision', 'addition', 'risk')),
          content TEXT NOT NULL,
          entry_date TEXT NOT NULL DEFAULT '',
          author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_project_updates_proj ON project_updates(project_id, entry_date DESC, id DESC);
      `);
    },
  },
  {
    version: '009_v300_org_membership_and_board_model',
    description:
      'Stage 1A: Allow multi-unit coordinators (safely drop UNIQUE on active_unit_coordinators.user_id while preserving all rows), add independent executive_board_members, executive_board_settings (assignable chairperson), and executive_board_membership_history',
    up: (db) => {
      // 1. Rebuild active_unit_coordinators WITHOUT UNIQUE(user_id) only if a unique constraint on user_id exists.
      // Preserves 100% of existing coordinator assignments atomically.
      const tableInfo = db
        .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'active_unit_coordinators'")
        .get() as { sql?: string } | undefined;
      const ddl = tableInfo?.sql || '';
      const hasUniqueOnUserId = /user_id\s+INTEGER\s+NOT\s+NULL\s+UNIQUE/i.test(ddl) || /UNIQUE\s*\(\s*user_id\s*\)/i.test(ddl);

      if (hasUniqueOnUserId) {
        const fkBefore = db.pragma('foreign_keys', { simple: true });
        db.pragma('foreign_keys = OFF');
        try {
          const rebuildTx = db.transaction(() => {
            db.exec(`
              CREATE TABLE active_unit_coordinators_v300 (
                unit_id INTEGER PRIMARY KEY REFERENCES units(id) ON DELETE CASCADE,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
                assigned_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
                assigned_at TEXT NOT NULL DEFAULT (datetime('now'))
              );
              INSERT INTO active_unit_coordinators_v300 (unit_id, user_id, assigned_by, assigned_at)
              SELECT unit_id, user_id, assigned_by, assigned_at FROM active_unit_coordinators;
              DROP TABLE active_unit_coordinators;
              ALTER TABLE active_unit_coordinators_v300 RENAME TO active_unit_coordinators;
            `);
          });
          rebuildTx();
        } finally {
          db.pragma(`foreign_keys = ${fkBefore ? 'ON' : 'OFF'}`);
        }
      }

      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_auc_user ON active_unit_coordinators(user_id);

        CREATE TABLE IF NOT EXISTS executive_board_members (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
          membership_type TEXT NOT NULL DEFAULT 'appointed'
            CHECK (membership_type IN ('appointed', 'ex_officio')),
          seat_title TEXT NOT NULL DEFAULT 'Yürütme Kurulu Üyesi',
          is_active INTEGER NOT NULL DEFAULT 1,
          appointed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          appointed_at TEXT NOT NULL DEFAULT (datetime('now')),
          removed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          removed_at TEXT,
          notes TEXT NOT NULL DEFAULT ''
        );
        CREATE INDEX IF NOT EXISTS idx_ebm_active ON executive_board_members(is_active, user_id);

        CREATE TABLE IF NOT EXISTS executive_board_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          chairperson_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          chairperson_source TEXT NOT NULL DEFAULT 'secretary_general_default'
            CHECK (chairperson_source IN ('secretary_general_default', 'assigned')),
          chairperson_assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          chairperson_assigned_at TEXT,
          voting_policy_json TEXT,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        INSERT OR IGNORE INTO executive_board_settings (id, chairperson_source)
        VALUES (1, 'secretary_general_default');

        CREATE TABLE IF NOT EXISTS executive_board_membership_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          action TEXT NOT NULL
            CHECK (action IN ('appointed', 'removed', 'chair_assigned', 'chair_reset_default')),
          performed_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_ebmh_created ON executive_board_membership_history(id DESC);
      `);
    },
  },
  {
    version: '010_v310_task_relations_journey_roadmap',
    description:
      'Stage 2B & Stage 3: Add real tasks.project_id and tasks.meeting_id foreign-key relations with safe exact-match legacy backfill, plus separate cmp_journey_events (3A) and cmp_os_roadmap_items (3B) tables',
    up: (db) => {
      const hasTable = (name: string) =>
        Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));

      if (hasTable('tasks')) {
        if (!hasColumn(db, 'tasks', 'project_id')) {
          db.exec(`ALTER TABLE tasks ADD COLUMN project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'tasks', 'meeting_id')) {
          db.exec(`ALTER TABLE tasks ADD COLUMN meeting_id INTEGER REFERENCES board_meetings(id) ON DELETE SET NULL`);
        }
        db.exec(`
          CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks(project_id);
          CREATE INDEX IF NOT EXISTS idx_tasks_meeting_id ON tasks(meeting_id);
        `);

        // Safe unambiguous legacy backfill: link ONLY when TRIM(LOWER(project_name)) uniquely matches
        // a single project's exact code or exact title. Never guesses ambiguous or partial matches.
        if (hasTable('projects')) {
          db.exec(`
            UPDATE tasks
            SET project_id = (
              SELECT p.id
              FROM projects p
              WHERE LOWER(TRIM(p.code)) = LOWER(TRIM(tasks.project_name))
              LIMIT 1
            )
            WHERE project_id IS NULL
              AND TRIM(COALESCE(project_name, '')) <> ''
              AND (
                SELECT COUNT(*) FROM projects p
                WHERE LOWER(TRIM(p.code)) = LOWER(TRIM(tasks.project_name))
              ) = 1;

            UPDATE tasks
            SET project_id = (
              SELECT p.id
              FROM projects p
              WHERE LOWER(TRIM(p.title)) = LOWER(TRIM(tasks.project_name))
              LIMIT 1
            )
            WHERE project_id IS NULL
              AND TRIM(COALESCE(project_name, '')) <> ''
              AND (
                SELECT COUNT(*) FROM projects p
                WHERE LOWER(TRIM(p.title)) = LOWER(TRIM(tasks.project_name))
              ) = 1;
          `);
        }
      }

      // Stage 3A: CMP'nin Yolculuğu (Institutional Historical & Future Timeline)
      db.exec(`
        CREATE TABLE IF NOT EXISTS cmp_journey_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          event_date TEXT NOT NULL,
          date_precision TEXT NOT NULL DEFAULT 'day'
            CHECK (date_precision IN ('day', 'month', 'year')),
          title TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'milestone'
            CHECK (category IN ('founding', 'event_concert', 'project', 'artistic_production', 'new_unit', 'meeting_decision', 'collaboration', 'milestone')),
          short_summary TEXT NOT NULL DEFAULT '',
          detailed_description TEXT NOT NULL DEFAULT '',
          related_project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
          related_event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
          related_unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          document_url TEXT NOT NULL DEFAULT '',
          document_label TEXT NOT NULL DEFAULT '',
          visibility TEXT NOT NULL DEFAULT 'internal_all'
            CHECK (visibility IN ('public_all', 'internal_all', 'board_and_coordinators', 'executives_only')),
          is_future_plan INTEGER NOT NULL DEFAULT 0,
          is_archived INTEGER NOT NULL DEFAULT 0,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_journey_date ON cmp_journey_events(is_archived, event_date ASC, id ASC);
        CREATE INDEX IF NOT EXISTS idx_journey_cat ON cmp_journey_events(category, visibility);

        -- Stage 3B: CMP OS Gelişim Yol Haritası (Software Development Roadmap — separate data model)
        CREATE TABLE IF NOT EXISTS cmp_os_roadmap_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          phase_code TEXT NOT NULL,
          phase_order INTEGER NOT NULL DEFAULT 10,
          milestone_label TEXT NOT NULL DEFAULT '',
          title TEXT NOT NULL,
          short_description TEXT NOT NULL DEFAULT '',
          technical_details TEXT NOT NULL DEFAULT '',
          planned_date TEXT,
          completed_date TEXT,
          status TEXT NOT NULL DEFAULT 'planned'
            CHECK (status IN ('planned', 'in_progress', 'completed', 'deferred', 'blocked')),
          owner_label TEXT NOT NULL DEFAULT '',
          progress_note TEXT NOT NULL DEFAULT '',
          progress_pct INTEGER,
          is_archived INTEGER NOT NULL DEFAULT 0,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_roadmap_order ON cmp_os_roadmap_items(is_archived, phase_order ASC, id ASC);
      `);
    },
  },
  {
    version: '011_v320_cross_unit_process_integration',
    description:
      'Stage 2D: Connect events->projects/owner/post-notes, tasks->events/due_date_locked, comms->projects/events/approval, hr_applications->onboarded_user, notifications.dedupe_key, and cross_unit_requests',
    up: (db) => {
      const hasTable = (name: string) =>
        Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));

      if (hasTable('events')) {
        if (!hasColumn(db, 'events', 'project_id')) {
          db.exec(`ALTER TABLE events ADD COLUMN project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'events', 'owner_id')) {
          db.exec(`ALTER TABLE events ADD COLUMN owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'events', 'post_event_notes')) {
          db.exec(`ALTER TABLE events ADD COLUMN post_event_notes TEXT NOT NULL DEFAULT ''`);
        }
        db.exec(`CREATE INDEX IF NOT EXISTS idx_events_project_id ON events(project_id)`);
      }

      if (hasTable('tasks')) {
        if (!hasColumn(db, 'tasks', 'event_id')) {
          db.exec(`ALTER TABLE tasks ADD COLUMN event_id INTEGER REFERENCES events(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'tasks', 'due_date_locked')) {
          db.exec(`ALTER TABLE tasks ADD COLUMN due_date_locked INTEGER NOT NULL DEFAULT 0`);
        }
        db.exec(`CREATE INDEX IF NOT EXISTS idx_tasks_event_id ON tasks(event_id)`);
      }

      if (hasTable('comm_content_items')) {
        if (!hasColumn(db, 'comm_content_items', 'project_id')) {
          db.exec(`ALTER TABLE comm_content_items ADD COLUMN project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'comm_content_items', 'event_id')) {
          db.exec(`ALTER TABLE comm_content_items ADD COLUMN event_id INTEGER REFERENCES events(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'comm_content_items', 'request_id')) {
          db.exec(`ALTER TABLE comm_content_items ADD COLUMN request_id INTEGER`);
        }
        if (!hasColumn(db, 'comm_content_items', 'approval_status')) {
          db.exec(`ALTER TABLE comm_content_items ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'not_required'`);
        }
        if (!hasColumn(db, 'comm_content_items', 'approver_id')) {
          db.exec(`ALTER TABLE comm_content_items ADD COLUMN approver_id INTEGER REFERENCES users(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'comm_content_items', 'approved_at')) {
          db.exec(`ALTER TABLE comm_content_items ADD COLUMN approved_at TEXT`);
        }
        db.exec(`CREATE INDEX IF NOT EXISTS idx_cci_project_event ON comm_content_items(project_id, event_id)`);
      }

      if (hasTable('hr_applications')) {
        if (!hasColumn(db, 'hr_applications', 'onboarded_user_id')) {
          db.exec(`ALTER TABLE hr_applications ADD COLUMN onboarded_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'hr_applications', 'onboarded_at')) {
          db.exec(`ALTER TABLE hr_applications ADD COLUMN onboarded_at TEXT`);
        }
      }

      if (hasTable('notifications')) {
        if (!hasColumn(db, 'notifications', 'dedupe_key')) {
          db.exec(`ALTER TABLE notifications ADD COLUMN dedupe_key TEXT`);
        }
        db.exec(`CREATE INDEX IF NOT EXISTS idx_notifications_user_dedupe ON notifications(user_id, dedupe_key)`);
      }

      db.exec(`
        CREATE TABLE IF NOT EXISTS cross_unit_requests (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          requester_unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          target_unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
          project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
          event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          request_type TEXT NOT NULL DEFAULT 'general'
            CHECK (request_type IN ('general', 'comms_content', 'hr_volunteer', 'event_info', 'logistics')),
          status TEXT NOT NULL DEFAULT 'open'
            CHECK (status IN ('open', 'in_progress', 'completed', 'declined')),
          priority TEXT NOT NULL DEFAULT 'normal'
            CHECK (priority IN ('low', 'normal', 'high', 'critical')),
          requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          due_date TEXT,
          response_note TEXT NOT NULL DEFAULT '',
          linked_task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
          linked_content_id INTEGER REFERENCES comm_content_items(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_cur_target_status ON cross_unit_requests(target_unit_id, status, id DESC);
        CREATE INDEX IF NOT EXISTS idx_cur_project_event ON cross_unit_requests(project_id, event_id);
      `);
    },
  },
  {
    version: '012_v330_board_voting_approvals_workspace',
    description:
      'Stages 4, 5 & 6B: Add board_agenda_proposals, board_resolution_votes, resolution voting/execution fields, tasks.resolution_id FK + dedupe key, approval_routing_policies, and bidirectional Google Calendar sync metadata',
    up: (db) => {
      const hasTable = (name: string) =>
        Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));

      // Stage 4A: Executive Board Agenda Proposals
      db.exec(`
        CREATE TABLE IF NOT EXISTS board_agenda_proposals (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          meeting_id INTEGER REFERENCES board_meetings(id) ON DELETE SET NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          proposed_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          status TEXT NOT NULL DEFAULT 'proposed'
            CHECK (status IN ('proposed', 'accepted', 'deferred', 'rejected')),
          review_note TEXT NOT NULL DEFAULT '',
          reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_bap_meeting_status ON board_agenda_proposals(meeting_id, status, id DESC);
      `);

      // Stage 4B: Configurable Voting Fields on board_resolutions + board_resolution_votes
      if (hasTable('board_resolutions')) {
        if (!hasColumn(db, 'board_resolutions', 'proposal_title')) {
          db.exec(`ALTER TABLE board_resolutions ADD COLUMN proposal_title TEXT NOT NULL DEFAULT ''`);
        }
        if (!hasColumn(db, 'board_resolutions', 'voting_status')) {
          db.exec(`ALTER TABLE board_resolutions ADD COLUMN voting_status TEXT NOT NULL DEFAULT 'not_opened'`);
        }
        if (!hasColumn(db, 'board_resolutions', 'voting_opened_at')) {
          db.exec(`ALTER TABLE board_resolutions ADD COLUMN voting_opened_at TEXT`);
        }
        if (!hasColumn(db, 'board_resolutions', 'voting_closes_at')) {
          db.exec(`ALTER TABLE board_resolutions ADD COLUMN voting_closes_at TEXT`);
        }
        if (!hasColumn(db, 'board_resolutions', 'voting_closed_at')) {
          db.exec(`ALTER TABLE board_resolutions ADD COLUMN voting_closed_at TEXT`);
        }
        if (!hasColumn(db, 'board_resolutions', 'voting_result_summary_json')) {
          db.exec(`ALTER TABLE board_resolutions ADD COLUMN voting_result_summary_json TEXT`);
        }
        if (!hasColumn(db, 'board_resolutions', 'execution_status')) {
          db.exec(`ALTER TABLE board_resolutions ADD COLUMN execution_status TEXT NOT NULL DEFAULT 'not_started'`);
        }
      }

      db.exec(`
        CREATE TABLE IF NOT EXISTS board_resolution_votes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          resolution_id INTEGER NOT NULL REFERENCES board_resolutions(id) ON DELETE CASCADE,
          voter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          vote TEXT NOT NULL CHECK (vote IN ('approve', 'reject', 'abstain')),
          vote_weight REAL NOT NULL DEFAULT 1,
          rationale TEXT NOT NULL DEFAULT '',
          voted_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(resolution_id, voter_id)
        );
        CREATE INDEX IF NOT EXISTS idx_brv_resolution ON board_resolution_votes(resolution_id, vote);
      `);

      // Stage 4C: Real tasks.resolution_id FK + deduplication key
      if (hasTable('tasks')) {
        if (!hasColumn(db, 'tasks', 'resolution_id')) {
          db.exec(`ALTER TABLE tasks ADD COLUMN resolution_id INTEGER REFERENCES board_resolutions(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'tasks', 'resolution_item_key')) {
          db.exec(`ALTER TABLE tasks ADD COLUMN resolution_item_key TEXT`);
        }
        db.exec(`
          CREATE INDEX IF NOT EXISTS idx_tasks_resolution_id ON tasks(resolution_id);
          CREATE INDEX IF NOT EXISTS idx_tasks_resolution_item ON tasks(resolution_id, resolution_item_key);
        `);
      }

      // Stage 5: Non-destructive Unified Approval Center metadata & configurable routing policies
      if (hasTable('approvals')) {
        if (!hasColumn(db, 'approvals', 'due_date')) {
          db.exec(`ALTER TABLE approvals ADD COLUMN due_date TEXT`);
        }
        if (!hasColumn(db, 'approvals', 'project_id')) {
          db.exec(`ALTER TABLE approvals ADD COLUMN project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'approvals', 'event_id')) {
          db.exec(`ALTER TABLE approvals ADD COLUMN event_id INTEGER REFERENCES events(id) ON DELETE SET NULL`);
        }
      }

      db.exec(`
        CREATE TABLE IF NOT EXISTS approval_routing_policies (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          policy_key TEXT NOT NULL UNIQUE,
          label TEXT NOT NULL,
          approver_scope TEXT NOT NULL DEFAULT 'unit_coordinator'
            CHECK (approver_scope IN ('unit_coordinator', 'comms_coordinator', 'secretary_general', 'general_artistic_director', 'executive_board', 'executives')),
          require_revision_note INTEGER NOT NULL DEFAULT 1,
          is_active INTEGER NOT NULL DEFAULT 1,
          updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        INSERT OR IGNORE INTO approval_routing_policies (policy_key, label, approver_scope) VALUES
          ('unit_operational', 'Birim İçi Operasyonel Talepler', 'unit_coordinator'),
          ('comms_content', 'Kurumsal İletişim Yayın Onayı', 'comms_coordinator'),
          ('secretariat_admin', 'Genel Sekreterlik İdari & Koordinasyon Onayları', 'secretary_general'),
          ('artistic_strategic', 'Sanatsal & Stratejik Onaylar', 'general_artistic_director'),
          ('outbound_mail', 'Kurumsal Dış E-posta Gönderim Onayı', 'unit_coordinator'),
          ('automation_critical', 'Kritik Otomasyon İnsan Onayı', 'executives');
      `);

      // Stage 6B: Bidirectional Google Calendar sync conflict/retry metadata
      if (hasTable('calendar_events')) {
        if (!hasColumn(db, 'calendar_events', 'google_etag')) {
          db.exec(`ALTER TABLE calendar_events ADD COLUMN google_etag TEXT NOT NULL DEFAULT ''`);
        }
        if (!hasColumn(db, 'calendar_events', 'google_updated_at')) {
          db.exec(`ALTER TABLE calendar_events ADD COLUMN google_updated_at TEXT`);
        }
        if (!hasColumn(db, 'calendar_events', 'sync_conflict_note')) {
          db.exec(`ALTER TABLE calendar_events ADD COLUMN sync_conflict_note TEXT NOT NULL DEFAULT ''`);
        }
        if (!hasColumn(db, 'calendar_events', 'sync_retry_count')) {
          db.exec(`ALTER TABLE calendar_events ADD COLUMN sync_retry_count INTEGER NOT NULL DEFAULT 0`);
        }
      }

      if (hasTable('google_workspace_connections')) {
        if (!hasColumn(db, 'google_workspace_connections', 'calendar_sync_token')) {
          db.exec(`ALTER TABLE google_workspace_connections ADD COLUMN calendar_sync_token TEXT NOT NULL DEFAULT ''`);
        }
        if (!hasColumn(db, 'google_workspace_connections', 'last_calendar_pull_at')) {
          db.exec(`ALTER TABLE google_workspace_connections ADD COLUMN last_calendar_pull_at TEXT`);
        }
      }
    },
  },
  {
    version: '013_v340_stage10_institutional_expansion',
    description:
      'Stage 10B-10F: Knowledge memory links, project/event budgets & sponsorships, sustainable volunteer capacity/training, event/project impact reports, and unified artistic production chain links',
    up: (db) => {
      const hasTable = (name: string) =>
        Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name));

      // 10B: Institutional Memory links on knowledge_articles (zero duplicate files)
      if (hasTable('knowledge_articles')) {
        if (!hasColumn(db, 'knowledge_articles', 'project_id')) {
          db.exec(`ALTER TABLE knowledge_articles ADD COLUMN project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'knowledge_articles', 'event_id')) {
          db.exec(`ALTER TABLE knowledge_articles ADD COLUMN event_id INTEGER REFERENCES events(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'knowledge_articles', 'resolution_id')) {
          db.exec(`ALTER TABLE knowledge_articles ADD COLUMN resolution_id INTEGER REFERENCES board_resolutions(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'knowledge_articles', 'meeting_id')) {
          db.exec(`ALTER TABLE knowledge_articles ADD COLUMN meeting_id INTEGER REFERENCES board_meetings(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'knowledge_articles', 'linked_document_id')) {
          db.exec(`ALTER TABLE knowledge_articles ADD COLUMN linked_document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'knowledge_articles', 'google_drive_url')) {
          db.exec(`ALTER TABLE knowledge_articles ADD COLUMN google_drive_url TEXT NOT NULL DEFAULT ''`);
        }
      }

      // 10C: Integrated project/event budgets & sponsorship/grant support pipeline
      if (hasTable('budget_entries')) {
        if (!hasColumn(db, 'budget_entries', 'project_id')) {
          db.exec(`ALTER TABLE budget_entries ADD COLUMN project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'budget_entries', 'event_id')) {
          db.exec(`ALTER TABLE budget_entries ADD COLUMN event_id INTEGER REFERENCES events(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'budget_entries', 'funding_opportunity_id')) {
          db.exec(`ALTER TABLE budget_entries ADD COLUMN funding_opportunity_id INTEGER REFERENCES funding_opportunities(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'budget_entries', 'source_name')) {
          db.exec(`ALTER TABLE budget_entries ADD COLUMN source_name TEXT NOT NULL DEFAULT ''`);
        }
        db.exec(`
          CREATE INDEX IF NOT EXISTS idx_budget_project ON budget_entries(project_id);
          CREATE INDEX IF NOT EXISTS idx_budget_event ON budget_entries(event_id);
        `);
      }

      db.exec(`
        CREATE TABLE IF NOT EXISTS sponsorship_records (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          sponsor_name TEXT NOT NULL,
          support_type TEXT NOT NULL DEFAULT 'sponsorship'
            CHECK (support_type IN ('grant', 'sponsorship', 'in_kind', 'institutional_support')),
          stage TEXT NOT NULL DEFAULT 'prospect'
            CHECK (stage IN ('prospect', 'proposal_sent', 'negotiation', 'confirmed', 'received', 'declined')),
          estimated_amount REAL NOT NULL DEFAULT 0,
          confirmed_amount REAL NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'TRY',
          project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
          event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          deadline TEXT NOT NULL DEFAULT '',
          contact_name TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_sponsorship_stage ON sponsorship_records(stage, deadline);
      `);

      // 10D: Sustainable Volunteer Capacity & Training on user_profiles
      if (hasTable('user_profiles')) {
        if (!hasColumn(db, 'user_profiles', 'weekly_hours_capacity')) {
          db.exec(`ALTER TABLE user_profiles ADD COLUMN weekly_hours_capacity INTEGER NOT NULL DEFAULT 0`);
        }
        if (!hasColumn(db, 'user_profiles', 'availability_status')) {
          db.exec(`ALTER TABLE user_profiles ADD COLUMN availability_status TEXT NOT NULL DEFAULT 'available'`);
        }
        if (!hasColumn(db, 'user_profiles', 'volunteer_preferences_json')) {
          db.exec(`ALTER TABLE user_profiles ADD COLUMN volunteer_preferences_json TEXT`);
        }
        if (!hasColumn(db, 'user_profiles', 'training_records_json')) {
          db.exec(`ALTER TABLE user_profiles ADD COLUMN training_records_json TEXT`);
        }
      }

      // 10E: Event & Project Impact Reports (real recorded data only, zero fabricated estimates)
      db.exec(`
        CREATE TABLE IF NOT EXISTS impact_reports (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_type TEXT NOT NULL CHECK (entity_type IN ('event', 'project')),
          entity_id INTEGER NOT NULL,
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          attendee_count INTEGER,
          accessibility_practices_json TEXT,
          accessibility_notes TEXT NOT NULL DEFAULT '',
          artist_feedback TEXT NOT NULL DEFAULT '',
          participant_feedback TEXT NOT NULL DEFAULT '',
          social_reach INTEGER,
          social_engagement INTEGER,
          planned_outputs_json TEXT,
          actual_outputs_json TEXT,
          evaluation_summary TEXT NOT NULL DEFAULT '',
          recorded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(entity_type, entity_id)
        );
        CREATE INDEX IF NOT EXISTS idx_impact_unit_entity ON impact_reports(unit_id, entity_type);
      `);

      // 10F: Unified Artistic Production Chain links on production_lifecycle_items
      if (hasTable('production_lifecycle_items')) {
        if (!hasColumn(db, 'production_lifecycle_items', 'open_call_id')) {
          db.exec(`ALTER TABLE production_lifecycle_items ADD COLUMN open_call_id INTEGER REFERENCES artistic_open_calls(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'production_lifecycle_items', 'repertoire_id')) {
          db.exec(`ALTER TABLE production_lifecycle_items ADD COLUMN repertoire_id INTEGER REFERENCES artistic_repertoire(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'production_lifecycle_items', 'ensemble_production_id')) {
          db.exec(`ALTER TABLE production_lifecycle_items ADD COLUMN ensemble_production_id INTEGER REFERENCES ensemble_productions(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'production_lifecycle_items', 'project_id')) {
          db.exec(`ALTER TABLE production_lifecycle_items ADD COLUMN project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'production_lifecycle_items', 'event_id')) {
          db.exec(`ALTER TABLE production_lifecycle_items ADD COLUMN event_id INTEGER REFERENCES events(id) ON DELETE SET NULL`);
        }
        if (!hasColumn(db, 'production_lifecycle_items', 'archive_summary')) {
          db.exec(`ALTER TABLE production_lifecycle_items ADD COLUMN archive_summary TEXT NOT NULL DEFAULT ''`);
        }
      }
    },
  },
  {
    version: '014_v400_institutional_venture_os',
    description:
      'CMP OS v4.0.0: Multi-entity architecture (CMP, Parantez Derneği, Ventures + Business Model Canvas, Scoped Legal Counsel), Founder Quick Capture & SG Command Desk, real workload hours, progressive Comms production fields, Event Technical Rider, and Delegated Mailboxes',
    up: (db) => {
      const hasTable = (table: string) =>
        Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));

      db.exec(`
        CREATE TABLE IF NOT EXISTS entities (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          slug TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          entity_type TEXT NOT NULL DEFAULT 'platform'
            CHECK (entity_type IN ('platform', 'association', 'venture')),
          legal_status TEXT NOT NULL DEFAULT 'active'
            CHECK (legal_status IN ('active', 'pre_incorporation', 'incorporating', 'incorporated')),
          description TEXT,
          vision TEXT,
          problem_statement TEXT,
          solution_statement TEXT,
          stage TEXT NOT NULL DEFAULT 'active',
          is_active INTEGER NOT NULL DEFAULT 1,
          metadata_json TEXT,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        INSERT OR IGNORE INTO entities (slug, name, entity_type, legal_status, description, vision, stage, is_active)
        VALUES
          ('cmp', 'Çağdaş Müzik Platformu (CMP)', 'platform', 'active',
           'Çağdaş müzik üretimi, sanat yönetimi, gençlik katılımı ve kurumsal operasyon platformu.',
           'Türkiye ve uluslararası çağdaş müzik ekosisteminde erişilebilir, sürdürülebilir ve yenilikçi bir kurumsal platform.',
           'active', 1),
          ('parantez', 'Parantez Derneği', 'association', 'pre_incorporation',
           'Gençlik odaklı kültür, sanat ve sivil toplum çalışmalarını yürütmek üzere kuruluş aşamasındaki bağımsız dernek.',
           'Bağımsız tüzel kişilik ile gençlerin kültür-sanat ve sivil toplum projelerini güçlendirmek.',
           'kurulus_hazirligi', 1),
          ('sanatsahnede', 'SanatSahnede', 'venture', 'pre_incorporation',
           'Sanatçılar, mekanlar ve etkinlik organizatörleri için dijital ekosistem ve etkileşim platformu.',
           'Sanat üreticileri ile sahne ve izleyici arasındaki erişim engellerini azaltan sürdürülebilir dijital altyapı.',
           'dogrulama', 1),
          ('oyunekipman', 'OyunEkipman.com', 'venture', 'pre_incorporation',
           'Oyuncu ekipmanları, inceleme ve topluluk odaklı B2C/C2C ticari girişim ve espor ekosistemi.',
           'Güvenilir ekipman keşfi, topluluk rehberliği ve ticaret deneyimi sunan dijital platform.',
           'dogrulama', 1);

        CREATE TABLE IF NOT EXISTS entity_memberships (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role_key TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          organ_key TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'resigned')),
          joined_at TEXT NOT NULL DEFAULT '',
          ended_at TEXT NOT NULL DEFAULT '',
          permissions_json TEXT,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(entity_id, user_id, role_key)
        );
        CREATE INDEX IF NOT EXISTS idx_em_user_status ON entity_memberships(user_id, status);
        CREATE INDEX IF NOT EXISTS idx_em_entity_role ON entity_memberships(entity_id, role_key);

        CREATE TABLE IF NOT EXISTS inter_entity_records (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          source_entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
          target_entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
          record_type TEXT NOT NULL DEFAULT 'founding_support'
            CHECK (record_type IN ('founding_support', 'donation', 'in_kind', 'service_agreement', 'joint_project', 'resource_sharing')),
          title TEXT NOT NULL,
          description TEXT,
          amount REAL NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'TRY',
          record_date TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'approved', 'completed', 'cancelled')),
          reference_no TEXT NOT NULL DEFAULT '',
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS parantez_founding_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          category TEXT NOT NULL DEFAULT 'document'
            CHECK (category IN ('document', 'legal_review', 'official_filing', 'founder_prep', 'governance')),
          title TEXT NOT NULL,
          description TEXT,
          status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'in_progress', 'review', 'completed', 'blocked')),
          owner_name TEXT NOT NULL DEFAULT '',
          due_date TEXT NOT NULL DEFAULT '',
          document_url TEXT NOT NULL DEFAULT '',
          legal_note TEXT,
          sort_order INTEGER NOT NULL DEFAULT 10,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS parantez_members (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          full_name TEXT NOT NULL,
          email TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          member_type TEXT NOT NULL DEFAULT 'candidate'
            CHECK (member_type IN ('candidate', 'founding', 'active', 'resigned')),
          organ_role TEXT NOT NULL DEFAULT '',
          application_date TEXT NOT NULL DEFAULT '',
          decision_date TEXT NOT NULL DEFAULT '',
          decision_no TEXT NOT NULL DEFAULT '',
          notes TEXT,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS parantez_organs_meetings (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          organ_type TEXT NOT NULL DEFAULT 'yonetim_kurulu'
            CHECK (organ_type IN ('genel_kurul', 'yonetim_kurulu', 'denetim_kurulu', 'komisyon')),
          title TEXT NOT NULL,
          meeting_date TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'completed', 'cancelled')),
          agenda_text TEXT,
          minutes_text TEXT,
          decisions_json TEXT,
          attendees_json TEXT,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS parantez_bylaw_versions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          version_label TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'legal_review', 'approved', 'filed')),
          summary TEXT,
          content_text TEXT,
          legal_review_notes TEXT,
          document_url TEXT NOT NULL DEFAULT '',
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS parantez_finances (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entry_type TEXT NOT NULL DEFAULT 'income'
            CHECK (entry_type IN ('income', 'expense', 'dues', 'donation', 'in_kind', 'founding_support')),
          category TEXT NOT NULL DEFAULT '',
          title TEXT NOT NULL,
          amount REAL NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'TRY',
          entry_date TEXT NOT NULL DEFAULT '',
          counterparty TEXT NOT NULL DEFAULT '',
          inter_entity_record_id INTEGER REFERENCES inter_entity_records(id) ON DELETE SET NULL,
          receipt_ref TEXT NOT NULL DEFAULT '',
          notes TEXT,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS venture_canvas_blocks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
          block_key TEXT NOT NULL CHECK (block_key IN (
            'key_partners', 'key_activities', 'key_resources', 'value_propositions',
            'customer_relationships', 'channels', 'customer_segments', 'cost_structure', 'revenue_streams'
          )),
          cards_json TEXT,
          updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(entity_id, block_key)
        );

        CREATE TABLE IF NOT EXISTS venture_milestones (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          milestone_type TEXT NOT NULL DEFAULT 'roadmap'
            CHECK (milestone_type IN ('roadmap', 'partnership', 'meeting', 'risk', 'decision')),
          status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'in_progress', 'completed', 'blocked')),
          owner_name TEXT NOT NULL DEFAULT '',
          target_date TEXT NOT NULL DEFAULT '',
          details TEXT,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS venture_investors (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          investor_type TEXT NOT NULL DEFAULT 'angel'
            CHECK (investor_type IN ('angel', 'vc', 'grant', 'corporate', 'strategic')),
          stage TEXT NOT NULL DEFAULT 'research'
            CHECK (stage IN ('research', 'contacted', 'meeting', 'due_diligence', 'committed', 'passed')),
          contact_info TEXT NOT NULL DEFAULT '',
          deck_url TEXT NOT NULL DEFAULT '',
          ticket_estimate TEXT NOT NULL DEFAULT '',
          notes TEXT,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS venture_finances (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
          entry_type TEXT NOT NULL DEFAULT 'expense'
            CHECK (entry_type IN ('revenue', 'expense', 'grant', 'investment', 'inter_entity')),
          category TEXT NOT NULL DEFAULT '',
          title TEXT NOT NULL,
          amount REAL NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'TRY',
          entry_date TEXT NOT NULL DEFAULT '',
          notes TEXT,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS legal_cases (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          legal_scope TEXT NOT NULL CHECK (legal_scope IN ('parantez_legal', 'cmp_legal')),
          entity_id INTEGER REFERENCES entities(id) ON DELETE SET NULL,
          category TEXT NOT NULL DEFAULT 'general'
            CHECK (category IN ('founding', 'bylaws', 'contract', 'partnership', 'artist_agreement', 'event_permit', 'ip_rights', 'compliance', 'general')),
          title TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'open'
            CHECK (status IN ('open', 'in_review', 'awaiting_info', 'approved', 'closed')),
          priority TEXT NOT NULL DEFAULT 'normal'
            CHECK (priority IN ('low', 'normal', 'high', 'critical')),
          counsel_notes TEXT,
          client_notes TEXT,
          document_url TEXT NOT NULL DEFAULT '',
          due_date TEXT NOT NULL DEFAULT '',
          assigned_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_legal_scope_status ON legal_cases(legal_scope, status);

        CREATE TABLE IF NOT EXISTS executive_directives (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          raw_text TEXT,
          detected_kind TEXT NOT NULL DEFAULT 'directive'
            CHECK (detected_kind IN ('directive', 'task', 'note', 'idea', 'reminder', 'event', 'meeting', 'decision_proposal')),
          title TEXT NOT NULL,
          entity_slug TEXT NOT NULL DEFAULT 'cmp',
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          related_person_name TEXT NOT NULL DEFAULT '',
          expected_output TEXT,
          priority TEXT NOT NULL DEFAULT 'normal'
            CHECK (priority IN ('low', 'normal', 'high', 'critical')),
          status TEXT NOT NULL DEFAULT 'new'
            CHECK (status IN ('new', 'triaged', 'in_progress', 'delegated', 'escalated_to_founder', 'resolved')),
          sg_notes TEXT,
          founder_escalation_note TEXT,
          linked_task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
          follow_up_date TEXT NOT NULL DEFAULT '',
          ai_source TEXT NOT NULL DEFAULT 'deterministic',
          ai_confidence REAL NOT NULL DEFAULT 0,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_exec_dir_status ON executive_directives(status, priority);

        CREATE TABLE IF NOT EXISTS quick_capture_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          item_kind TEXT NOT NULL DEFAULT 'note'
            CHECK (item_kind IN ('note', 'idea', 'reminder', 'decision_proposal')),
          title TEXT NOT NULL,
          body_text TEXT,
          entity_slug TEXT NOT NULL DEFAULT 'cmp',
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          due_date TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'archived')),
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS mailbox_accounts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          mailbox_email TEXT NOT NULL UNIQUE,
          display_name TEXT NOT NULL DEFAULT '',
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          imap_host TEXT NOT NULL DEFAULT '',
          imap_port INTEGER NOT NULL DEFAULT 993,
          smtp_host TEXT NOT NULL DEFAULT '',
          smtp_port INTEGER NOT NULL DEFAULT 465,
          username TEXT NOT NULL DEFAULT '',
          password_encrypted TEXT,
          connection_status TEXT NOT NULL DEFAULT 'unconfigured'
            CHECK (connection_status IN ('unconfigured', 'configured', 'verified', 'error')),
          last_tested_at TEXT NOT NULL DEFAULT '',
          last_test_error TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS mailbox_delegations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          mailbox_email TEXT NOT NULL,
          delegate_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          can_read INTEGER NOT NULL DEFAULT 1,
          can_draft INTEGER NOT NULL DEFAULT 1,
          can_send INTEGER NOT NULL DEFAULT 0,
          granted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(mailbox_email, delegate_user_id)
        );
      `);

      if (hasTable('tasks') && !hasColumn(db, 'tasks', 'estimated_hours')) {
        db.exec(`ALTER TABLE tasks ADD COLUMN estimated_hours REAL NOT NULL DEFAULT 2`);
      }

      if (hasTable('comm_content_items')) {
        const commCols: [string, string][] = [
          ['target_audience', "TEXT NOT NULL DEFAULT ''"],
          ['content_format', "TEXT NOT NULL DEFAULT ''"],
          ['crew_json', 'TEXT'],
          ['shoot_date', "TEXT NOT NULL DEFAULT ''"],
          ['shoot_time', "TEXT NOT NULL DEFAULT ''"],
          ['shoot_location', "TEXT NOT NULL DEFAULT ''"],
          ['equipment_json', 'TEXT'],
          ['script_text', 'TEXT'],
          ['drive_folder_url', "TEXT NOT NULL DEFAULT ''"],
          ['versions_json', 'TEXT'],
          ['publish_url', "TEXT NOT NULL DEFAULT ''"],
          ['metrics_json', 'TEXT'],
        ];
        for (const [col, def] of commCols) {
          if (!hasColumn(db, 'comm_content_items', col)) {
            db.exec(`ALTER TABLE comm_content_items ADD COLUMN ${col} ${def}`);
          }
        }
      }

      if (hasTable('events')) {
        if (!hasColumn(db, 'events', 'technical_rider_json')) {
          db.exec(`ALTER TABLE events ADD COLUMN technical_rider_json TEXT`);
        }
        if (!hasColumn(db, 'events', 'rider_share_token')) {
          db.exec(`ALTER TABLE events ADD COLUMN rider_share_token TEXT NOT NULL DEFAULT ''`);
        }
      }
    },
  },
  {
    version: '015_v410_ux_operations_redesign',
    description:
      'CMP OS v4.1.0: OyunEkipman.com naming fix, unit operational status for CMP Pulse, extended task workflow & feedback chain, unit opportunities & controlled interest requests, SG operational reports, and non-blocking Quick Capture idempotency/AI enrichment fields',
    up: (db) => {
      const hasTable = (table: string) =>
        Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));

      if (hasTable('entities')) {
        db.exec(`UPDATE entities SET name = 'OyunEkipman.com' WHERE slug = 'oyunekipman'`);
      }

      if (hasTable('units')) {
        const unitCols: [string, string][] = [
          ['operational_status', "TEXT NOT NULL DEFAULT 'planning'"],
          ['operational_status_note', "TEXT NOT NULL DEFAULT ''"],
          ['operational_status_updated_by', 'INTEGER REFERENCES users(id) ON DELETE SET NULL'],
          ['operational_status_updated_at', "TEXT NOT NULL DEFAULT ''"],
        ];
        for (const [col, def] of unitCols) {
          if (!hasColumn(db, 'units', col)) {
            db.exec(`ALTER TABLE units ADD COLUMN ${col} ${def}`);
          }
        }
      }

      if (hasTable('tasks')) {
        const taskCols: [string, string][] = [
          ['workflow_stage', "TEXT NOT NULL DEFAULT 'assigned'"],
          ['source_role', "TEXT NOT NULL DEFAULT ''"],
          ['delegated_by', 'INTEGER REFERENCES users(id) ON DELETE SET NULL'],
          ['feedback_requested_at', "TEXT NOT NULL DEFAULT ''"],
          ['feedback_request_note', 'TEXT'],
          ['feedback_submitted_at', "TEXT NOT NULL DEFAULT ''"],
          ['feedback_response', 'TEXT'],
          ['entity_slug', "TEXT NOT NULL DEFAULT 'cmp'"],
          ['visibility_scope', "TEXT NOT NULL DEFAULT 'team'"],
        ];
        for (const [col, def] of taskCols) {
          if (!hasColumn(db, 'tasks', col)) {
            db.exec(`ALTER TABLE tasks ADD COLUMN ${col} ${def}`);
          }
        }
      }

      if (hasTable('executive_directives')) {
        const dirCols: [string, string][] = [
          ['idempotency_key', 'TEXT'],
          ['ai_status', "TEXT NOT NULL DEFAULT 'skipped'"],
          ['ai_suggestions_json', 'TEXT'],
          ['attachment_url', "TEXT NOT NULL DEFAULT ''"],
        ];
        for (const [col, def] of dirCols) {
          if (!hasColumn(db, 'executive_directives', col)) {
            db.exec(`ALTER TABLE executive_directives ADD COLUMN ${col} ${def}`);
          }
        }
        db.exec(`CREATE INDEX IF NOT EXISTS idx_exec_dir_idem ON executive_directives(idempotency_key)`);
      }

      if (hasTable('quick_capture_items')) {
        const qcCols: [string, string][] = [
          ['idempotency_key', 'TEXT'],
          ['ai_status', "TEXT NOT NULL DEFAULT 'skipped'"],
          ['ai_suggestions_json', 'TEXT'],
          ['attachment_url', "TEXT NOT NULL DEFAULT ''"],
        ];
        for (const [col, def] of qcCols) {
          if (!hasColumn(db, 'quick_capture_items', col)) {
            db.exec(`ALTER TABLE quick_capture_items ADD COLUMN ${col} ${def}`);
          }
        }
        db.exec(`CREATE INDEX IF NOT EXISTS idx_qci_idem ON quick_capture_items(idempotency_key)`);
      }

      db.exec(`
        CREATE TABLE IF NOT EXISTS unit_opportunities (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
          entity_slug TEXT NOT NULL DEFAULT 'cmp',
          title TEXT NOT NULL,
          description TEXT,
          slots_needed INTEGER NOT NULL DEFAULT 1,
          status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'filled', 'closed')),
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_uo_status ON unit_opportunities(status, unit_id);

        CREATE TABLE IF NOT EXISTS opportunity_interests (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          opportunity_id INTEGER NOT NULL REFERENCES unit_opportunities(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          note TEXT,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
          reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          reviewed_at TEXT NOT NULL DEFAULT '',
          linked_task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(opportunity_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS operational_reports (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          period_type TEXT NOT NULL DEFAULT 'weekly' CHECK (period_type IN ('daily', 'weekly', 'monthly')),
          title TEXT NOT NULL,
          summary_text TEXT,
          metrics_json TEXT,
          ai_summary TEXT,
          sent_to_founder INTEGER NOT NULL DEFAULT 0,
          sent_at TEXT NOT NULL DEFAULT '',
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `);

      // Grant existing active Secretary General account(s) explicit revocable memberships on SanatSahnede & OyunEkipman.com ONLY
      if (hasTable('users') && hasTable('entities') && hasTable('entity_memberships')) {
        const sgCols = (db.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((c) => c.name);
        if (sgCols.includes('global_role') && sgCols.includes('is_active')) {
          const sgUsers = db
            .prepare("SELECT id FROM users WHERE global_role = 'secretary_general' AND is_active = 1")
            .all() as { id: number }[];
          const ventures = db
            .prepare("SELECT id FROM entities WHERE slug IN ('sanatsahnede', 'oyunekipman')")
            .all() as { id: number }[];
          const insStmt = db.prepare(
            `INSERT OR IGNORE INTO entity_memberships (entity_id, user_id, role_key, title, status, joined_at)
             VALUES (?, ?, 'operations', 'Girişim Koordinasyonu', 'active', date('now'))`,
          );
          for (const sg of sgUsers) {
            for (const v of ventures) {
              insStmt.run(v.id, sg.id);
            }
          }
        }
      }
    },
  },
];

export function runMigrations(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      version TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const applied = new Set(
    (db.prepare('SELECT version FROM schema_migrations').all() as { version: string }[]).map(
      (r) => r.version,
    ),
  );

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    migration.up(db);
    db.prepare('INSERT INTO schema_migrations (version, description) VALUES (?, ?)').run(
      migration.version,
      migration.description,
    );
  }
}
