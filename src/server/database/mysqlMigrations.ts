import type { DbClient } from './client.ts';

export interface MysqlMigration {
  version: string;
  description: string;
  statements: string[];
}

export const MYSQL_MIGRATIONS: MysqlMigration[] = [
  {
    version: '001_core_institutional_schema',
    description: 'Core ÇMP Core institutional tables (users, governance, units, tasks, secretariat, announcements, calendar, ensemble, documents, badges, audit)',
    statements: [
      `CREATE TABLE IF NOT EXISTS users (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        email VARCHAR(255) NOT NULL,
        full_name VARCHAR(255) NOT NULL,
        password_hash VARCHAR(512) NOT NULL,
        global_role ENUM('general_artistic_director','secretary_general','member','ensemble_only','advisory_board','external_collaborator') NOT NULL DEFAULT 'member',
        title VARCHAR(255) NOT NULL DEFAULT '',
        phone VARCHAR(64) NOT NULL DEFAULT '',
        skills_json JSON NULL,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_users_email (email)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS user_sessions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        token_hash VARCHAR(128) NOT NULL,
        expires_at DATETIME NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_sessions_token (token_hash),
        KEY idx_sessions_user (user_id),
        CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        token_hash VARCHAR(128) NOT NULL,
        expires_at DATETIME NOT NULL,
        used_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_reset_token (token_hash),
        CONSTRAINT fk_reset_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS units (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        slug VARCHAR(120) NOT NULL,
        name VARCHAR(255) NOT NULL,
        description TEXT NULL,
        official_email VARCHAR(255) NOT NULL DEFAULT '',
        mailbox_model ENUM('independent','alias','forwarder') NOT NULL DEFAULT 'independent',
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        is_future_template TINYINT(1) NOT NULL DEFAULT 0,
        enabled_modules_json JSON NULL,
        sort_order INT NOT NULL DEFAULT 10,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_units_slug (slug)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS user_invitations (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        email VARCHAR(255) NOT NULL,
        full_name VARCHAR(255) NOT NULL DEFAULT '',
        global_role ENUM('secretary_general','member','ensemble_only','advisory_board','external_collaborator') NOT NULL DEFAULT 'member',
        unit_id BIGINT UNSIGNED NULL,
        token_hash VARCHAR(128) NOT NULL,
        invited_by BIGINT UNSIGNED NOT NULL,
        expires_at DATETIME NOT NULL,
        accepted_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_invitations_token (token_hash),
        CONSTRAINT fk_inv_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_inv_by FOREIGN KEY (invited_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS unit_memberships (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        unit_id BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        joined_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        UNIQUE KEY uq_unit_member (unit_id, user_id),
        CONSTRAINT fk_um_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE,
        CONSTRAINT fk_um_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS active_unit_coordinators (
        unit_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        assigned_by BIGINT UNSIGNED NOT NULL,
        assigned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_one_unit_per_coordinator (user_id),
        CONSTRAINT fk_auc_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE,
        CONSTRAINT fk_auc_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
        CONSTRAINT fk_auc_by FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS active_unit_responsibles (
        unit_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        assigned_by BIGINT UNSIGNED NOT NULL,
        assigned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        delegated_permissions_json JSON NULL,
        KEY idx_aur_user (user_id),
        CONSTRAINT fk_aur_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE,
        CONSTRAINT fk_aur_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
        CONSTRAINT fk_aur_by FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS unit_office_assignment_history (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        unit_id BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        office_type ENUM('coordinator','responsible') NOT NULL,
        action ENUM('appointed','replaced','removed','permissions_updated') NOT NULL,
        performed_by BIGINT UNSIGNED NOT NULL,
        notes TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_uoah_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE,
        CONSTRAINT fk_uoah_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
        CONSTRAINT fk_uoah_by FOREIGN KEY (performed_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS tasks (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        code VARCHAR(40) NOT NULL,
        title VARCHAR(320) NOT NULL,
        description TEXT NULL,
        status ENUM('backlog','planned','in_progress','under_review','waiting','blocked','completed','cancelled') NOT NULL DEFAULT 'planned',
        priority ENUM('low','normal','high','critical') NOT NULL DEFAULT 'normal',
        unit_id BIGINT UNSIGNED NULL,
        project_name VARCHAR(255) NOT NULL DEFAULT '',
        event_name VARCHAR(255) NOT NULL DEFAULT '',
        creator_id BIGINT UNSIGNED NOT NULL,
        assignee_id BIGINT UNSIGNED NULL,
        start_date VARCHAR(32) NULL,
        due_date VARCHAR(32) NULL,
        completed_at VARCHAR(32) NULL,
        labels_json JSON NULL,
        is_cross_unit TINYINT(1) NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_tasks_code (code),
        KEY idx_tasks_unit_status (unit_id, status),
        KEY idx_tasks_assignee (assignee_id),
        CONSTRAINT fk_tasks_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_tasks_creator FOREIGN KEY (creator_id) REFERENCES users(id) ON DELETE RESTRICT,
        CONSTRAINT fk_tasks_assignee FOREIGN KEY (assignee_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS task_checklists (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        task_id BIGINT UNSIGNED NOT NULL,
        title VARCHAR(320) NOT NULL,
        is_done TINYINT(1) NOT NULL DEFAULT 0,
        sort_order INT NOT NULL DEFAULT 0,
        CONSTRAINT fk_tc_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS task_comments (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        task_id BIGINT UNSIGNED NOT NULL,
        author_id BIGINT UNSIGNED NOT NULL,
        content TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_tcm_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
        CONSTRAINT fk_tcm_author FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS board_meetings (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(320) NOT NULL,
        meeting_type VARCHAR(64) NOT NULL DEFAULT 'executive_board',
        unit_id BIGINT UNSIGNED NULL,
        chairperson_id BIGINT UNSIGNED NULL,
        scheduled_at VARCHAR(64) NOT NULL,
        location VARCHAR(255) NOT NULL DEFAULT 'Çevrimiçi / İstanbul',
        status ENUM('planned','in_progress','completed','cancelled') NOT NULL DEFAULT 'planned',
        agenda_json JSON NULL,
        minutes_text TEXT NULL,
        transcript_notes TEXT NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_bm_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_bm_chair FOREIGN KEY (chairperson_id) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_bm_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS board_resolutions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        ref_code VARCHAR(64) NOT NULL,
        meeting_id BIGINT UNSIGNED NULL,
        decision_date VARCHAR(32) NOT NULL,
        decision_text TEXT NULL,
        responsible_unit_id BIGINT UNSIGNED NULL,
        responsible_user_id BIGINT UNSIGNED NULL,
        deadline VARCHAR(32) NULL,
        status ENUM('draft','under_review','adopted','in_progress','completed','deferred','cancelled') NOT NULL DEFAULT 'draft',
        revision_history_json JSON NULL,
        approved_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_br_ref (ref_code),
        CONSTRAINT fk_br_meeting FOREIGN KEY (meeting_id) REFERENCES board_meetings(id) ON DELETE SET NULL,
        CONSTRAINT fk_br_unit FOREIGN KEY (responsible_unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_br_user FOREIGN KEY (responsible_user_id) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_br_appr FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS executive_requests (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(320) NOT NULL,
        description TEXT NULL,
        priority ENUM('low','normal','high','critical') NOT NULL DEFAULT 'normal',
        status ENUM('open','in_progress','waiting','completed') NOT NULL DEFAULT 'open',
        requested_by BIGINT UNSIGNED NOT NULL,
        assigned_to BIGINT UNSIGNED NULL,
        due_date VARCHAR(32) NULL,
        resolution_note TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_er_req FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE RESTRICT,
        CONSTRAINT fk_er_asg FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS approvals (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(320) NOT NULL,
        category VARCHAR(120) NOT NULL,
        summary TEXT NULL,
        unit_id BIGINT UNSIGNED NULL,
        requested_by BIGINT UNSIGNED NOT NULL,
        status ENUM('draft','submitted','under_review','revision_requested','approved','rejected','cancelled') NOT NULL DEFAULT 'submitted',
        reviewer_id BIGINT UNSIGNED NULL,
        review_note TEXT NULL,
        decided_at VARCHAR(64) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_ap_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_ap_req FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE RESTRICT,
        CONSTRAINT fk_ap_rev FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS ensemble_productions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(320) NOT NULL,
        concert_date VARCHAR(32) NOT NULL,
        venue VARCHAR(255) NOT NULL DEFAULT '',
        status VARCHAR(64) NOT NULL DEFAULT 'preparing',
        description TEXT NULL,
        timeline_json JSON NULL,
        accessibility_status VARCHAR(64) NOT NULL DEFAULT 'preparing',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS ensemble_assignments (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        production_id BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        ensemble_role ENUM('performer','composer','conductor','librarian','coordinator') NOT NULL,
        instrument VARCHAR(120) NOT NULL DEFAULT '',
        UNIQUE KEY uq_ens_asg (production_id, user_id, instrument),
        CONSTRAINT fk_ea_prod FOREIGN KEY (production_id) REFERENCES ensemble_productions(id) ON DELETE CASCADE,
        CONSTRAINT fk_ea_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS ensemble_scores (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        production_id BIGINT UNSIGNED NOT NULL,
        work_title VARCHAR(320) NOT NULL,
        composer_name VARCHAR(255) NOT NULL,
        duration_min INT NOT NULL DEFAULT 8,
        instrumentation VARCHAR(320) NOT NULL DEFAULT '',
        version VARCHAR(32) NOT NULL DEFAULT 'v1.0',
        part_name VARCHAR(120) NOT NULL DEFAULT 'Tam Partitür',
        access_scope ENUM('full_score','part','audio_ref','program_note') NOT NULL DEFAULT 'full_score',
        approval_status ENUM('draft','submitted','under_review','revision_requested','approved','distributed','superseded','archived') NOT NULL DEFAULT 'submitted',
        braille_status ENUM('not_required','pending','preparing','review','printed','distributed') NOT NULL DEFAULT 'pending',
        revision_notes TEXT NULL,
        file_name VARCHAR(255) NOT NULL DEFAULT '',
        mime_type VARCHAR(128) NOT NULL DEFAULT '',
        file_size INT NOT NULL DEFAULT 0,
        storage_key VARCHAR(255) NOT NULL DEFAULT '',
        uploaded_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_es_prod FOREIGN KEY (production_id) REFERENCES ensemble_productions(id) ON DELETE CASCADE,
        CONSTRAINT fk_es_by FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS ensemble_score_annotations (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        score_id BIGINT UNSIGNED NOT NULL,
        author_id BIGINT UNSIGNED NOT NULL,
        measure_ref VARCHAR(64) NOT NULL DEFAULT '',
        note TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_esa_score (score_id),
        CONSTRAINT fk_esa_score FOREIGN KEY (score_id) REFERENCES ensemble_scores(id) ON DELETE CASCADE,
        CONSTRAINT fk_esa_author FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS ensemble_rehearsals (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        production_id BIGINT UNSIGNED NOT NULL,
        title VARCHAR(320) NOT NULL,
        rehearsal_type VARCHAR(64) NOT NULL DEFAULT 'group',
        scheduled_at VARCHAR(64) NOT NULL,
        location VARCHAR(255) NOT NULL DEFAULT '',
        works_note TEXT NULL,
        preparation_notes TEXT NULL,
        availability_json JSON NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_erh_prod FOREIGN KEY (production_id) REFERENCES ensemble_productions(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS documents (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(320) NOT NULL,
        category VARCHAR(120) NOT NULL DEFAULT 'Genel Sekreterlik',
        unit_id BIGINT UNSIGNED NULL,
        access_level ENUM('organization','unit','executive','ensemble') NOT NULL DEFAULT 'organization',
        file_format VARCHAR(32) NOT NULL DEFAULT 'PDF',
        version VARCHAR(32) NOT NULL DEFAULT 'v1.0',
        summary TEXT NULL,
        external_ref VARCHAR(512) NOT NULL DEFAULT '',
        file_name VARCHAR(255) NOT NULL DEFAULT '',
        mime_type VARCHAR(128) NOT NULL DEFAULT '',
        file_size INT NOT NULL DEFAULT 0,
        storage_key VARCHAR(255) NOT NULL DEFAULT '',
        uploaded_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_doc_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_doc_by FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS calendar_events (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(320) NOT NULL,
        description TEXT NULL,
        scope ENUM('organization','unit','project','ensemble','personal','executive') NOT NULL DEFAULT 'organization',
        unit_id BIGINT UNSIGNED NULL,
        start_at VARCHAR(64) NOT NULL,
        end_at VARCHAR(64) NULL,
        location VARCHAR(255) NOT NULL DEFAULT '',
        event_type VARCHAR(64) NOT NULL DEFAULT 'meeting',
        creator_id BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_cal_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_cal_by FOREIGN KEY (creator_id) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS notifications (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        category VARCHAR(64) NOT NULL DEFAULT 'system',
        title VARCHAR(320) NOT NULL,
        message TEXT NULL,
        link_path VARCHAR(255) NOT NULL DEFAULT '/dashboard',
        is_read TINYINT(1) NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_notif_user_read (user_id, is_read),
        CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS badges (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        slug VARCHAR(120) NOT NULL,
        name VARCHAR(255) NOT NULL,
        description TEXT NULL,
        category VARCHAR(120) NOT NULL,
        criteria TEXT NULL,
        UNIQUE KEY uq_badges_slug (slug)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS user_badges (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        badge_id BIGINT UNSIGNED NOT NULL,
        awarded_by BIGINT UNSIGNED NULL,
        reason TEXT NULL,
        awarded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_ub_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_ub_badge FOREIGN KEY (badge_id) REFERENCES badges(id) ON DELETE CASCADE,
        CONSTRAINT fk_ub_by FOREIGN KEY (awarded_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS audit_logs (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        actor_id BIGINT UNSIGNED NULL,
        actor_name VARCHAR(255) NOT NULL,
        action VARCHAR(120) NOT NULL,
        target_type VARCHAR(120) NOT NULL,
        target_id VARCHAR(120) NOT NULL DEFAULT '',
        details_json JSON NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_audit_created (created_at),
        CONSTRAINT fk_audit_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    version: '002_connect_projects_events_surveys_mail_units',
    description: 'CMP Connect, Announcements, Projects, Events (with QR check-in attendees), Surveys, Unit modules, and Mail Center',
    statements: [
      `CREATE TABLE IF NOT EXISTS chat_channels (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        slug VARCHAR(120) NOT NULL,
        name VARCHAR(255) NOT NULL,
        description TEXT NULL,
        channel_type ENUM('organization','announcements','unit','project','event','ensemble','executive') NOT NULL DEFAULT 'organization',
        unit_id BIGINT UNSIGNED NULL,
        project_id BIGINT UNSIGNED NULL,
        event_id BIGINT UNSIGNED NULL,
        production_id BIGINT UNSIGNED NULL,
        is_read_only_for_members TINYINT(1) NOT NULL DEFAULT 0,
        is_archived TINYINT(1) NOT NULL DEFAULT 0,
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_cc_slug (slug),
        CONSTRAINT fk_cc_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_cc_prod FOREIGN KEY (production_id) REFERENCES ensemble_productions(id) ON DELETE SET NULL,
        CONSTRAINT fk_cc_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS announcements (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(320) NOT NULL,
        body TEXT NULL,
        audience_type ENUM('organization','executive_board','unit','ensemble') NOT NULL DEFAULT 'organization',
        unit_id BIGINT UNSIGNED NULL,
        linked_channel_id BIGINT UNSIGNED NULL,
        is_pinned TINYINT(1) NOT NULL DEFAULT 0,
        requires_acknowledgement TINYINT(1) NOT NULL DEFAULT 0,
        author_id BIGINT UNSIGNED NOT NULL,
        published_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        expires_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_ann_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_ann_chan FOREIGN KEY (linked_channel_id) REFERENCES chat_channels(id) ON DELETE SET NULL,
        CONSTRAINT fk_ann_author FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS announcement_reads (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        announcement_id BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        read_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        acknowledged_at DATETIME NULL,
        UNIQUE KEY uq_ar_ann_user (announcement_id, user_id),
        CONSTRAINT fk_ar_ann FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE,
        CONSTRAINT fk_ar_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS chat_channel_members (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        channel_id BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        role VARCHAR(32) NOT NULL DEFAULT 'member',
        joined_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_ccm (channel_id, user_id),
        CONSTRAINT fk_ccm_chan FOREIGN KEY (channel_id) REFERENCES chat_channels(id) ON DELETE CASCADE,
        CONSTRAINT fk_ccm_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS conversations (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(255) NOT NULL DEFAULT '',
        is_group TINYINT(1) NOT NULL DEFAULT 0,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_conv_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS conversation_participants (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        conversation_id BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        joined_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_cp (conversation_id, user_id),
        CONSTRAINT fk_cp_conv FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
        CONSTRAINT fk_cp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS messages (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        channel_id BIGINT UNSIGNED NULL,
        conversation_id BIGINT UNSIGNED NULL,
        parent_message_id BIGINT UNSIGNED NULL,
        author_id BIGINT UNSIGNED NOT NULL,
        content TEXT NULL,
        mentions_json JSON NULL,
        is_edited TINYINT(1) NOT NULL DEFAULT 0,
        is_deleted TINYINT(1) NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_msg_chan (channel_id, id),
        KEY idx_msg_conv (conversation_id, id),
        KEY idx_msg_parent (parent_message_id),
        CONSTRAINT fk_msg_chan FOREIGN KEY (channel_id) REFERENCES chat_channels(id) ON DELETE CASCADE,
        CONSTRAINT fk_msg_conv FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
        CONSTRAINT fk_msg_parent FOREIGN KEY (parent_message_id) REFERENCES messages(id) ON DELETE CASCADE,
        CONSTRAINT fk_msg_author FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS message_reactions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        message_id BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        emoji VARCHAR(32) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_mr (message_id, user_id, emoji),
        CONSTRAINT fk_mr_msg FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
        CONSTRAINT fk_mr_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS message_attachments (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        message_id BIGINT UNSIGNED NOT NULL,
        file_name VARCHAR(255) NOT NULL,
        mime_type VARCHAR(128) NOT NULL,
        file_size INT NOT NULL DEFAULT 0,
        storage_key VARCHAR(255) NOT NULL,
        uploaded_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_ma_msg FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
        CONSTRAINT fk_ma_by FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS message_pins (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        channel_id BIGINT UNSIGNED NOT NULL,
        message_id BIGINT UNSIGNED NOT NULL,
        pinned_by BIGINT UNSIGNED NOT NULL,
        pinned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_mp (channel_id, message_id),
        CONSTRAINT fk_mp_chan FOREIGN KEY (channel_id) REFERENCES chat_channels(id) ON DELETE CASCADE,
        CONSTRAINT fk_mp_msg FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
        CONSTRAINT fk_mp_by FOREIGN KEY (pinned_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS message_reads (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        channel_id BIGINT UNSIGNED NULL,
        conversation_id BIGINT UNSIGNED NULL,
        last_read_message_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_mrd_chan (user_id, channel_id),
        UNIQUE KEY uq_mrd_conv (user_id, conversation_id),
        CONSTRAINT fk_mrd_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_mrd_chan FOREIGN KEY (channel_id) REFERENCES chat_channels(id) ON DELETE CASCADE,
        CONSTRAINT fk_mrd_conv FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS projects (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        code VARCHAR(64) NOT NULL,
        title VARCHAR(320) NOT NULL,
        summary TEXT NULL,
        unit_id BIGINT UNSIGNED NULL,
        status ENUM('planning','active','grant_submitted','reporting','completed','archived') NOT NULL DEFAULT 'planning',
        funder_name VARCHAR(255) NOT NULL DEFAULT '',
        grant_program VARCHAR(255) NOT NULL DEFAULT '',
        budget_total DECIMAL(14,2) NOT NULL DEFAULT 0,
        budget_spent DECIMAL(14,2) NOT NULL DEFAULT 0,
        currency VARCHAR(16) NOT NULL DEFAULT 'TRY',
        start_date VARCHAR(32) NOT NULL DEFAULT '',
        end_date VARCHAR(32) NOT NULL DEFAULT '',
        impact_notes TEXT NULL,
        evidence_summary TEXT NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_proj_code (code),
        KEY idx_proj_unit (unit_id),
        CONSTRAINT fk_proj_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_proj_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS project_milestones (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        project_id BIGINT UNSIGNED NOT NULL,
        title VARCHAR(320) NOT NULL,
        owner_name VARCHAR(255) NOT NULL DEFAULT '',
        start_date VARCHAR(32) NOT NULL DEFAULT '',
        due_date VARCHAR(32) NOT NULL DEFAULT '',
        progress INT NOT NULL DEFAULT 0,
        status ENUM('planned','in_progress','completed','delayed') NOT NULL DEFAULT 'planned',
        sort_order INT NOT NULL DEFAULT 0,
        CONSTRAINT fk_pm_proj FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS events (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(320) NOT NULL,
        event_type ENUM('concert','workshop','panel','festival','rehearsal','internal') NOT NULL DEFAULT 'concert',
        status ENUM('draft','planning','confirmed','rehearsal','live','completed','cancelled') NOT NULL DEFAULT 'planning',
        unit_id BIGINT UNSIGNED NULL,
        event_date VARCHAR(64) NOT NULL,
        venue VARCHAR(255) NOT NULL DEFAULT '',
        capacity INT NOT NULL DEFAULT 150,
        registered_count INT NOT NULL DEFAULT 0,
        technical_rider TEXT NULL,
        accessibility_summary TEXT NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_ev_date (event_date),
        CONSTRAINT fk_ev_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_ev_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS event_run_of_show (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        event_id BIGINT UNSIGNED NOT NULL,
        time_slot VARCHAR(32) NOT NULL,
        duration_min INT NOT NULL DEFAULT 15,
        title VARCHAR(320) NOT NULL,
        responsible_name VARCHAR(255) NOT NULL DEFAULT '',
        technical_cue TEXT NULL,
        status ENUM('pending','ready','done') NOT NULL DEFAULT 'pending',
        sort_order INT NOT NULL DEFAULT 0,
        CONSTRAINT fk_eros_ev FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS event_accessibility_items (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        event_id BIGINT UNSIGNED NOT NULL,
        category VARCHAR(120) NOT NULL DEFAULT 'Mekân Erişimi',
        requirement TEXT NULL,
        is_completed TINYINT(1) NOT NULL DEFAULT 0,
        notes TEXT NULL,
        CONSTRAINT fk_eai_ev FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS event_attendees (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        event_id BIGINT UNSIGNED NOT NULL,
        full_name VARCHAR(255) NOT NULL,
        email VARCHAR(255) NOT NULL DEFAULT '',
        accessibility_need VARCHAR(255) NOT NULL DEFAULT '',
        checkin_code VARCHAR(64) NOT NULL,
        checked_in_at DATETIME NULL,
        checked_in_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_ev_checkin_code (checkin_code),
        KEY idx_ev_att (event_id),
        CONSTRAINT fk_evatt_ev FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
        CONSTRAINT fk_evatt_by FOREIGN KEY (checked_in_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS surveys (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(320) NOT NULL,
        description TEXT NULL,
        audience_type ENUM('organization','unit','ensemble','executive_board') NOT NULL DEFAULT 'organization',
        unit_id BIGINT UNSIGNED NULL,
        is_anonymous TINYINT(1) NOT NULL DEFAULT 0,
        status ENUM('draft','active','closed') NOT NULL DEFAULT 'active',
        closes_at VARCHAR(64) NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_sv_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_sv_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS survey_questions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        survey_id BIGINT UNSIGNED NOT NULL,
        prompt TEXT NULL,
        question_type ENUM('single_choice','multiple_choice','text','rating','availability') NOT NULL DEFAULT 'single_choice',
        options_json JSON NULL,
        required TINYINT(1) NOT NULL DEFAULT 1,
        sort_order INT NOT NULL DEFAULT 0,
        CONSTRAINT fk_sq_sv FOREIGN KEY (survey_id) REFERENCES surveys(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS survey_responses (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        survey_id BIGINT UNSIGNED NOT NULL,
        respondent_id BIGINT UNSIGNED NULL,
        respondent_hash VARCHAR(128) NOT NULL DEFAULT '',
        answers_json JSON NULL,
        submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_sr_sv FOREIGN KEY (survey_id) REFERENCES surveys(id) ON DELETE CASCADE,
        CONSTRAINT fk_sr_user FOREIGN KEY (respondent_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS comm_content_items (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        unit_id BIGINT UNSIGNED NOT NULL,
        title VARCHAR(320) NOT NULL,
        channel ENUM('instagram','linkedin','press_release','website','newsletter','youtube') NOT NULL DEFAULT 'instagram',
        stage ENUM('idea','draft','review','approved','scheduled','published') NOT NULL DEFAULT 'idea',
        scheduled_for VARCHAR(64) NULL,
        campaign_name VARCHAR(255) NOT NULL DEFAULT '',
        copy_text TEXT NULL,
        owner_id BIGINT UNSIGNED NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_cci_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE,
        CONSTRAINT fk_cci_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_cci_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS hr_applications (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        unit_id BIGINT UNSIGNED NOT NULL,
        applicant_name VARCHAR(255) NOT NULL,
        applicant_email VARCHAR(255) NOT NULL DEFAULT '',
        target_unit_slug VARCHAR(120) NOT NULL DEFAULT '',
        role_interest VARCHAR(255) NOT NULL DEFAULT '',
        stage ENUM('received','screening','interview','onboarding','accepted','archived') NOT NULL DEFAULT 'received',
        skills_json JSON NULL,
        kvkk_consent TINYINT(1) NOT NULL DEFAULT 1,
        onboarding_checklist_json JSON NULL,
        notes TEXT NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_hra_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE,
        CONSTRAINT fk_hra_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS artistic_repertoire (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        unit_id BIGINT UNSIGNED NOT NULL,
        work_title VARCHAR(320) NOT NULL,
        composer_name VARCHAR(255) NOT NULL,
        year_composed VARCHAR(32) NOT NULL DEFAULT '',
        duration_min INT NOT NULL DEFAULT 8,
        instrumentation VARCHAR(320) NOT NULL DEFAULT '',
        season_tag VARCHAR(64) NOT NULL DEFAULT '2026–2027',
        review_status ENUM('proposed','artistic_board_review','selected','performed','archived') NOT NULL DEFAULT 'proposed',
        notes TEXT NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_arep_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE,
        CONSTRAINT fk_arep_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS artistic_open_calls (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        unit_id BIGINT UNSIGNED NOT NULL,
        title VARCHAR(320) NOT NULL,
        category ENUM('composer_call','performer_call','residency','collaboration') NOT NULL DEFAULT 'composer_call',
        deadline VARCHAR(64) NOT NULL DEFAULT '',
        status ENUM('draft','open','jury_review','closed') NOT NULL DEFAULT 'open',
        submission_count INT NOT NULL DEFAULT 0,
        summary TEXT NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_aoc_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE,
        CONSTRAINT fk_aoc_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS mail_messages (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        mailbox_email VARCHAR(255) NOT NULL,
        unit_id BIGINT UNSIGNED NULL,
        direction ENUM('inbound','outbound','draft') NOT NULL DEFAULT 'inbound',
        folder ENUM('inbox','sent','drafts','archived') NOT NULL DEFAULT 'inbox',
        from_address VARCHAR(255) NOT NULL,
        to_address VARCHAR(255) NOT NULL,
        subject VARCHAR(320) NOT NULL,
        body_text TEXT NULL,
        labels_json JSON NULL,
        assigned_to BIGINT UNSIGNED NULL,
        internal_notes TEXT NULL,
        linked_task_id BIGINT UNSIGNED NULL,
        approval_status ENUM('not_required','pending_approval','approved','sent') NOT NULL DEFAULT 'not_required',
        approved_by BIGINT UNSIGNED NULL,
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_mail_unit (unit_id, folder),
        CONSTRAINT fk_mail_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_mail_asg FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_mail_task FOREIGN KEY (linked_task_id) REFERENCES tasks(id) ON DELETE SET NULL,
        CONSTRAINT fk_mail_appr FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_mail_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    version: '003_institutional_systems_automation_integrations',
    description: 'Member Hub profiles, Knowledge Base, CMP Relations CRM, Asset & Rights, Resource Manager, Automation Center, External API & Webhooks',
    statements: [
      `CREATE TABLE IF NOT EXISTS user_profiles (
        user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        bio TEXT NULL,
        artistic_specialties_json JSON NULL,
        instruments_json JSON NULL,
        work_areas_json JSON NULL,
        availability_note VARCHAR(255) NOT NULL DEFAULT '',
        certificates_json JSON NULL,
        orientation_steps_json JSON NULL,
        phone_visibility ENUM('private','officers','organization') NOT NULL DEFAULT 'officers',
        notification_prefs_json JSON NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_up_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS knowledge_articles (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        slug VARCHAR(160) NOT NULL,
        title VARCHAR(320) NOT NULL,
        category VARCHAR(120) NOT NULL DEFAULT 'Kurum Yönergesi',
        scope ENUM('organization','executive','unit','ensemble') NOT NULL DEFAULT 'organization',
        unit_id BIGINT UNSIGNED NULL,
        content_md LONGTEXT NULL,
        version INT NOT NULL DEFAULT 1,
        tags_json JSON NULL,
        is_accessibility_guide TINYINT(1) NOT NULL DEFAULT 0,
        author_id BIGINT UNSIGNED NOT NULL,
        updated_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_kb_slug (slug),
        KEY idx_kb_scope (scope, unit_id),
        CONSTRAINT fk_kb_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_kb_author FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE RESTRICT,
        CONSTRAINT fk_kb_upd FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS knowledge_revisions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        article_id BIGINT UNSIGNED NOT NULL,
        version INT NOT NULL,
        content_md LONGTEXT NULL,
        change_note VARCHAR(320) NOT NULL DEFAULT '',
        edited_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_kbr_art (article_id, version),
        CONSTRAINT fk_kbr_art FOREIGN KEY (article_id) REFERENCES knowledge_articles(id) ON DELETE CASCADE,
        CONSTRAINT fk_kbr_by FOREIGN KEY (edited_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS crm_contacts (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        category ENUM('artist','composer','performer','venue','university','cultural_org','funder','supporter','media','technical_vendor','other') NOT NULL DEFAULT 'cultural_org',
        organization_name VARCHAR(255) NOT NULL,
        contact_person VARCHAR(255) NOT NULL DEFAULT '',
        email VARCHAR(255) NOT NULL DEFAULT '',
        phone VARCHAR(64) NOT NULL DEFAULT '',
        city VARCHAR(120) NOT NULL DEFAULT '',
        unit_id BIGINT UNSIGNED NULL,
        linked_project_code VARCHAR(64) NOT NULL DEFAULT '',
        status ENUM('active','prospective','partner','archived') NOT NULL DEFAULT 'active',
        last_contact_at VARCHAR(32) NULL,
        next_followup_at VARCHAR(32) NULL,
        notes TEXT NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_crm_cat (category, status),
        CONSTRAINT fk_crm_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_crm_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS crm_interactions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        contact_id BIGINT UNSIGNED NOT NULL,
        interaction_type ENUM('meeting','email','call','proposal','event','note') NOT NULL DEFAULT 'note',
        summary TEXT NULL,
        interaction_date VARCHAR(32) NOT NULL,
        logged_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_crmi_contact FOREIGN KEY (contact_id) REFERENCES crm_contacts(id) ON DELETE CASCADE,
        CONSTRAINT fk_crmi_by FOREIGN KEY (logged_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS media_assets (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(320) NOT NULL,
        asset_type ENUM('score','audio','video','photo','graphic','logo','design','document') NOT NULL DEFAULT 'document',
        copyright_holder VARCHAR(255) NOT NULL DEFAULT '',
        license_type VARCHAR(160) NOT NULL DEFAULT 'Kurumsal Kullanım İzni',
        usage_scope VARCHAR(255) NOT NULL DEFAULT 'ÇMP Arşiv & Dijital Yayın',
        expires_at VARCHAR(32) NULL,
        version VARCHAR(32) NOT NULL DEFAULT 'v1.0',
        scope ENUM('organization','unit','ensemble','executive') NOT NULL DEFAULT 'organization',
        unit_id BIGINT UNSIGNED NULL,
        related_entity VARCHAR(255) NOT NULL DEFAULT '',
        file_name VARCHAR(255) NOT NULL DEFAULT '',
        mime_type VARCHAR(128) NOT NULL DEFAULT '',
        file_size INT NOT NULL DEFAULT 0,
        storage_key VARCHAR(255) NOT NULL DEFAULT '',
        uploaded_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_asset_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_asset_by FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS resources (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        code VARCHAR(64) NOT NULL,
        name VARCHAR(255) NOT NULL,
        category ENUM('equipment','instrument','music_stand','technical','recorder','hall','rehearsal_room') NOT NULL DEFAULT 'equipment',
        location VARCHAR(255) NOT NULL DEFAULT '',
        condition_status ENUM('available','reserved','checked_out','maintenance','damaged') NOT NULL DEFAULT 'available',
        custodian_id BIGINT UNSIGNED NULL,
        notes TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_res_code (code),
        CONSTRAINT fk_res_cust FOREIGN KEY (custodian_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS resource_reservations (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        resource_id BIGINT UNSIGNED NOT NULL,
        reserved_by BIGINT UNSIGNED NOT NULL,
        purpose VARCHAR(320) NOT NULL,
        start_at VARCHAR(64) NOT NULL,
        end_at VARCHAR(64) NOT NULL,
        status ENUM('reserved','checked_out','returned','cancelled') NOT NULL DEFAULT 'reserved',
        return_note TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_rr_res FOREIGN KEY (resource_id) REFERENCES resources(id) ON DELETE CASCADE,
        CONSTRAINT fk_rr_user FOREIGN KEY (reserved_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS automation_rules (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        slug VARCHAR(120) NOT NULL,
        name VARCHAR(255) NOT NULL,
        description TEXT NULL,
        trigger_type VARCHAR(64) NOT NULL,
        trigger_config_json JSON NULL,
        condition_config_json JSON NULL,
        action_type VARCHAR(64) NOT NULL,
        action_config_json JSON NULL,
        unit_id BIGINT UNSIGNED NULL,
        schedule_cron VARCHAR(64) NOT NULL DEFAULT '',
        timezone VARCHAR(64) NOT NULL DEFAULT 'Europe/Istanbul',
        is_enabled TINYINT(1) NOT NULL DEFAULT 1,
        max_retries INT NOT NULL DEFAULT 2,
        next_run_at DATETIME NULL,
        last_run_at DATETIME NULL,
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_auto_slug (slug),
        KEY idx_auto_next_run (is_enabled, next_run_at),
        CONSTRAINT fk_auto_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_auto_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS automation_runs (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        rule_id BIGINT UNSIGNED NOT NULL,
        idempotency_key VARCHAR(160) NOT NULL,
        trigger_source VARCHAR(64) NOT NULL DEFAULT 'manual',
        is_dry_run TINYINT(1) NOT NULL DEFAULT 0,
        status ENUM('running','success','partial_success','failed','skipped') NOT NULL DEFAULT 'running',
        records_scanned INT NOT NULL DEFAULT 0,
        records_affected INT NOT NULL DEFAULT 0,
        summary TEXT NULL,
        error_text TEXT NULL,
        attempt INT NOT NULL DEFAULT 1,
        started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        finished_at DATETIME NULL,
        KEY idx_arun_rule (rule_id, id),
        UNIQUE KEY uq_arun_idem (idempotency_key),
        CONSTRAINT fk_arun_rule FOREIGN KEY (rule_id) REFERENCES automation_rules(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS automation_job_locks (
        lock_name VARCHAR(120) NOT NULL PRIMARY KEY,
        locked_by VARCHAR(120) NOT NULL,
        expires_at DATETIME NOT NULL,
        acquired_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS api_tokens (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        service_account VARCHAR(160) NOT NULL,
        token_prefix VARCHAR(24) NOT NULL,
        token_hash VARCHAR(128) NOT NULL,
        scopes_json JSON NULL,
        rate_limit_per_min INT NOT NULL DEFAULT 60,
        is_revoked TINYINT(1) NOT NULL DEFAULT 0,
        last_used_at DATETIME NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_apitok_hash (token_hash),
        CONSTRAINT fk_apitok_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS webhook_endpoints (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        target_url VARCHAR(512) NOT NULL,
        secret_hash VARCHAR(128) NOT NULL,
        events_json JSON NULL,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_wh_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS integration_sync_logs (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        source_service VARCHAR(160) NOT NULL,
        idempotency_key VARCHAR(160) NOT NULL,
        entity_type VARCHAR(120) NOT NULL,
        entity_id VARCHAR(120) NOT NULL DEFAULT '',
        status ENUM('success','failed','skipped') NOT NULL DEFAULT 'success',
        before_json JSON NULL,
        after_json JSON NULL,
        error_message TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_sync_idem (idempotency_key)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    version: '004_unified_enterprise_platform',
    description: 'Multi-view calendar metadata, rich member profiles, org/personnel diagrams, funding tracker, artist portal, accessibility center, knowledge graph, common infra, extended modules, and automation approval queue',
    statements: [
      `ALTER TABLE calendar_events ADD COLUMN category VARCHAR(64) NOT NULL DEFAULT 'meeting'`,
      `ALTER TABLE calendar_events ADD COLUMN color_hex VARCHAR(16) NOT NULL DEFAULT '#004AC6'`,
      `ALTER TABLE calendar_events ADD COLUMN shared_to_master TINYINT(1) NOT NULL DEFAULT 0`,
      `ALTER TABLE calendar_events ADD COLUMN project_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE calendar_events ADD COLUMN event_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE calendar_events ADD COLUMN production_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE calendar_events ADD COLUMN visibility_note VARCHAR(255) NOT NULL DEFAULT ''`,
      `ALTER TABLE calendar_events ADD COLUMN version INT NOT NULL DEFAULT 1`,

      `ALTER TABLE user_profiles ADD COLUMN about_me TEXT NULL`,
      `ALTER TABLE user_profiles ADD COLUMN education TEXT NULL`,
      `ALTER TABLE user_profiles ADD COLUMN hobbies TEXT NULL`,
      `ALTER TABLE user_profiles ADD COLUMN avatar_url VARCHAR(512) NOT NULL DEFAULT ''`,
      `ALTER TABLE user_profiles ADD COLUMN portfolio_links_json JSON NULL`,
      `ALTER TABLE user_profiles ADD COLUMN dashboard_layout_json JSON NULL`,

      `ALTER TABLE tasks ADD COLUMN sort_order INT NOT NULL DEFAULT 0`,
      `ALTER TABLE documents ADD COLUMN sort_order INT NOT NULL DEFAULT 0`,

      `CREATE TABLE IF NOT EXISTS org_diagrams (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        diagram_type ENUM('organization','personnel') NOT NULL,
        title VARCHAR(255) NOT NULL,
        nodes_json JSON NULL,
        edges_json JSON NULL,
        viewport_json JSON NULL,
        version INT NOT NULL DEFAULT 1,
        updated_by BIGINT UNSIGNED NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_org_diag_type (diagram_type),
        CONSTRAINT fk_od_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS org_diagram_revisions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        diagram_id BIGINT UNSIGNED NOT NULL,
        version INT NOT NULL,
        nodes_json JSON NULL,
        edges_json JSON NULL,
        change_note VARCHAR(320) NOT NULL DEFAULT '',
        saved_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_odr_diag FOREIGN KEY (diagram_id) REFERENCES org_diagrams(id) ON DELETE CASCADE,
        CONSTRAINT fk_odr_by FOREIGN KEY (saved_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS funding_sources (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        institution_type VARCHAR(120) NOT NULL DEFAULT 'uluslararasi_fon',
        official_url VARCHAR(512) NOT NULL,
        rss_or_api_url VARCHAR(512) NOT NULL DEFAULT '',
        country_region VARCHAR(120) NOT NULL DEFAULT 'Uluslararası / AB',
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        last_checked_at DATETIME NULL,
        notes TEXT NULL,
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_fs_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS funding_opportunities (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        source_id BIGINT UNSIGNED NULL,
        title VARCHAR(320) NOT NULL,
        funder_name VARCHAR(255) NOT NULL,
        program_category VARCHAR(160) NOT NULL DEFAULT 'Kültür & Çağdaş Müzik',
        official_url VARCHAR(512) NOT NULL,
        verified_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        deadline_date VARCHAR(32) NULL,
        budget_min DECIMAL(14,2) NOT NULL DEFAULT 0,
        budget_max DECIMAL(14,2) NOT NULL DEFAULT 0,
        currency VARCHAR(16) NOT NULL DEFAULT 'EUR',
        eligibility_status ENUM('derneklesme_oncesi_uygun','derneklesme_sonrasi_uygun','ortak_kurum_gerekli','inceleniyor','uygun_degil','suresi_doldu') NOT NULL DEFAULT 'inceleniyor',
        application_status ENUM('takipte','hazirlikta','basvuruldu','kabul_edildi','reddedildi','arsivlendi') NOT NULL DEFAULT 'takipte',
        official_summary TEXT NULL,
        ai_commentary TEXT NULL,
        owner_unit_id BIGINT UNSIGNED NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_fo_status (eligibility_status, application_status),
        CONSTRAINT fk_fo_src FOREIGN KEY (source_id) REFERENCES funding_sources(id) ON DELETE SET NULL,
        CONSTRAINT fk_fo_unit FOREIGN KEY (owner_unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_fo_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS funding_scan_logs (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        source_id BIGINT UNSIGNED NULL,
        source_name VARCHAR(255) NOT NULL,
        target_url VARCHAR(512) NOT NULL,
        status ENUM('success','unreachable','blocked','error') NOT NULL DEFAULT 'success',
        http_status INT NOT NULL DEFAULT 0,
        message TEXT NULL,
        triggered_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_fsl_src FOREIGN KEY (source_id) REFERENCES funding_sources(id) ON DELETE SET NULL,
        CONSTRAINT fk_fsl_by FOREIGN KEY (triggered_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS artist_profiles (
        user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        artist_discipline VARCHAR(160) NOT NULL DEFAULT 'Besteci / İcracı',
        biography TEXT NULL,
        website_url VARCHAR(512) NOT NULL DEFAULT '',
        portfolio_links_json JSON NULL,
        instruments_json JSON NULL,
        city_country VARCHAR(160) NOT NULL DEFAULT '',
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_artp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS artist_works (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        artist_user_id BIGINT UNSIGNED NOT NULL,
        title VARCHAR(320) NOT NULL,
        work_type ENUM('solo','chamber','ensemble','electroacoustic','multimedia','other') NOT NULL DEFAULT 'chamber',
        year_composed VARCHAR(32) NOT NULL DEFAULT '',
        duration_min INT NOT NULL DEFAULT 8,
        instrumentation VARCHAR(320) NOT NULL DEFAULT '',
        program_note TEXT NULL,
        score_file_name VARCHAR(255) NOT NULL DEFAULT '',
        score_storage_key VARCHAR(255) NOT NULL DEFAULT '',
        score_mime_type VARCHAR(128) NOT NULL DEFAULT '',
        audio_ref_url VARCHAR(512) NOT NULL DEFAULT '',
        review_status ENUM('submitted','under_review','shortlisted','selected','archived') NOT NULL DEFAULT 'submitted',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_aw_user FOREIGN KEY (artist_user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS artist_invitations (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        artist_user_id BIGINT UNSIGNED NOT NULL,
        production_id BIGINT UNSIGNED NULL,
        title VARCHAR(320) NOT NULL,
        role_description TEXT NULL,
        event_date VARCHAR(64) NOT NULL DEFAULT '',
        venue VARCHAR(255) NOT NULL DEFAULT '',
        fee_note VARCHAR(255) NOT NULL DEFAULT '',
        status ENUM('pending','accepted','declined','completed') NOT NULL DEFAULT 'pending',
        artist_response_note TEXT NULL,
        responded_at DATETIME NULL,
        invited_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_ai_artist FOREIGN KEY (artist_user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_ai_prod FOREIGN KEY (production_id) REFERENCES ensemble_productions(id) ON DELETE SET NULL,
        CONSTRAINT fk_ai_by FOREIGN KEY (invited_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS open_call_submissions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        open_call_id BIGINT UNSIGNED NOT NULL,
        applicant_user_id BIGINT UNSIGNED NULL,
        applicant_name VARCHAR(255) NOT NULL,
        applicant_email VARCHAR(255) NOT NULL DEFAULT '',
        blind_code VARCHAR(64) NOT NULL,
        work_title VARCHAR(320) NOT NULL,
        instrumentation VARCHAR(320) NOT NULL DEFAULT '',
        statement TEXT NULL,
        file_name VARCHAR(255) NOT NULL DEFAULT '',
        storage_key VARCHAR(255) NOT NULL DEFAULT '',
        status ENUM('submitted','blind_review','shortlisted','selected','not_selected') NOT NULL DEFAULT 'submitted',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_ocs_blind (blind_code),
        CONSTRAINT fk_ocs_call FOREIGN KEY (open_call_id) REFERENCES artistic_open_calls(id) ON DELETE CASCADE,
        CONSTRAINT fk_ocs_user FOREIGN KEY (applicant_user_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS jury_evaluations (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        submission_id BIGINT UNSIGNED NOT NULL,
        juror_id BIGINT UNSIGNED NOT NULL,
        artistic_score INT NOT NULL DEFAULT 3,
        feasibility_score INT NOT NULL DEFAULT 3,
        accessibility_score INT NOT NULL DEFAULT 3,
        comment TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_je_sub_juror (submission_id, juror_id),
        CONSTRAINT fk_je_sub FOREIGN KEY (submission_id) REFERENCES open_call_submissions(id) ON DELETE CASCADE,
        CONSTRAINT fk_je_juror FOREIGN KEY (juror_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS accessibility_braille_jobs (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        work_title VARCHAR(320) NOT NULL,
        composer_name VARCHAR(255) NOT NULL DEFAULT '',
        part_name VARCHAR(120) NOT NULL DEFAULT 'Tam Partitür',
        production_id BIGINT UNSIGNED NULL,
        stage ENUM('requested','format_check','transcription','proofing','delivered') NOT NULL DEFAULT 'requested',
        source_format VARCHAR(120) NOT NULL DEFAULT 'MusicXML / PDF',
        assigned_to BIGINT UNSIGNED NULL,
        due_date VARCHAR(32) NULL,
        notes TEXT NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_abj_prod FOREIGN KEY (production_id) REFERENCES ensemble_productions(id) ON DELETE SET NULL,
        CONSTRAINT fk_abj_asg FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_abj_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS venue_accessibility_profiles (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        venue_name VARCHAR(255) NOT NULL,
        city VARCHAR(120) NOT NULL DEFAULT 'İstanbul',
        address VARCHAR(320) NOT NULL DEFAULT '',
        step_free_entry TINYINT(1) NOT NULL DEFAULT 0,
        accessible_restroom TINYINT(1) NOT NULL DEFAULT 0,
        hearing_loop TINYINT(1) NOT NULL DEFAULT 0,
        tactile_guidance TINYINT(1) NOT NULL DEFAULT 0,
        wheelchair_seats INT NOT NULL DEFAULT 0,
        verified_at VARCHAR(32) NULL,
        is_verified TINYINT(1) NOT NULL DEFAULT 0,
        notes TEXT NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_vap_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS accessible_document_checks (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        document_title VARCHAR(320) NOT NULL,
        format_type VARCHAR(120) NOT NULL DEFAULT 'PDF / Web',
        alt_text_checked TINYINT(1) NOT NULL DEFAULT 0,
        contrast_checked TINYINT(1) NOT NULL DEFAULT 0,
        screen_reader_checked TINYINT(1) NOT NULL DEFAULT 0,
        braille_ready TINYINT(1) NOT NULL DEFAULT 0,
        status ENUM('in_review','compliant','needs_fix') NOT NULL DEFAULT 'in_review',
        notes TEXT NULL,
        checked_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_adc_by FOREIGN KEY (checked_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS accessibility_requests (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        requester_name VARCHAR(255) NOT NULL,
        category VARCHAR(120) NOT NULL DEFAULT 'Etkinlik Erişimi',
        related_event_id BIGINT UNSIGNED NULL,
        description TEXT NULL,
        status ENUM('open','in_progress','resolved') NOT NULL DEFAULT 'open',
        resolution_note TEXT NULL,
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_areq_ev FOREIGN KEY (related_event_id) REFERENCES events(id) ON DELETE SET NULL,
        CONSTRAINT fk_areq_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS entity_links (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        source_type VARCHAR(64) NOT NULL,
        source_id BIGINT UNSIGNED NOT NULL,
        target_type VARCHAR(64) NOT NULL,
        target_id BIGINT UNSIGNED NOT NULL,
        relation_type VARCHAR(64) NOT NULL DEFAULT 'related_to',
        notes TEXT NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_el_edge (source_type, source_id, target_type, target_id, relation_type),
        KEY idx_el_src (source_type, source_id),
        KEY idx_el_tgt (target_type, target_id),
        CONSTRAINT fk_el_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS entity_comments (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        entity_type VARCHAR(64) NOT NULL,
        entity_id BIGINT UNSIGNED NOT NULL,
        author_id BIGINT UNSIGNED NOT NULL,
        content TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_ec_target (entity_type, entity_id),
        CONSTRAINT fk_ec_author FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS workflow_approvals (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        entity_type VARCHAR(64) NOT NULL,
        entity_id BIGINT UNSIGNED NOT NULL,
        title VARCHAR(320) NOT NULL,
        step_name VARCHAR(120) NOT NULL DEFAULT 'Yönetim Onayı',
        status ENUM('pending','approved','rejected','revision_requested') NOT NULL DEFAULT 'pending',
        requested_by BIGINT UNSIGNED NOT NULL,
        decided_by BIGINT UNSIGNED NULL,
        decision_note TEXT NULL,
        decided_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_wa_req FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE RESTRICT,
        CONSTRAINT fk_wa_dec FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS record_revisions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        entity_type VARCHAR(64) NOT NULL,
        entity_id BIGINT UNSIGNED NOT NULL,
        changed_by BIGINT UNSIGNED NOT NULL,
        change_summary VARCHAR(320) NOT NULL,
        diff_json JSON NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_rr_by FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS custom_fields (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        entity_type VARCHAR(64) NOT NULL,
        field_key VARCHAR(80) NOT NULL,
        field_label VARCHAR(160) NOT NULL,
        field_type ENUM('text','number','date','select','boolean') NOT NULL DEFAULT 'text',
        options_json JSON NULL,
        is_required TINYINT(1) NOT NULL DEFAULT 0,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_cf_ent_key (entity_type, field_key),
        CONSTRAINT fk_cf_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS custom_field_values (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        field_id BIGINT UNSIGNED NOT NULL,
        entity_id BIGINT UNSIGNED NOT NULL,
        value_text TEXT NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_cfv (field_id, entity_id),
        CONSTRAINT fk_cfv_field FOREIGN KEY (field_id) REFERENCES custom_fields(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS saved_views (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        module_key VARCHAR(80) NOT NULL,
        name VARCHAR(160) NOT NULL,
        filter_json JSON NULL,
        is_shared TINYINT(1) NOT NULL DEFAULT 0,
        owner_id BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_svw_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS institutional_templates (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        category VARCHAR(120) NOT NULL DEFAULT 'Süreç Şablonu',
        title VARCHAR(255) NOT NULL,
        description TEXT NULL,
        payload_json JSON NULL,
        unit_id BIGINT UNSIGNED NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_it_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_it_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS contracts (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        code VARCHAR(64) NOT NULL,
        title VARCHAR(320) NOT NULL,
        contract_type VARCHAR(120) NOT NULL DEFAULT 'Sanatçı / Eser İzni',
        counterparty_name VARCHAR(255) NOT NULL,
        artist_user_id BIGINT UNSIGNED NULL,
        unit_id BIGINT UNSIGNED NULL,
        start_date VARCHAR(32) NOT NULL DEFAULT '',
        end_date VARCHAR(32) NOT NULL DEFAULT '',
        status ENUM('draft','under_review','active','expiring_soon','expired','terminated') NOT NULL DEFAULT 'draft',
        rights_scope TEXT NULL,
        notes TEXT NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_con_code (code),
        KEY idx_con_artist (artist_user_id, status),
        CONSTRAINT fk_con_artist FOREIGN KEY (artist_user_id) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_con_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_con_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS budget_entries (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        fiscal_year INT NOT NULL DEFAULT 2026,
        unit_id BIGINT UNSIGNED NULL,
        project_id BIGINT UNSIGNED NULL,
        category VARCHAR(120) NOT NULL DEFAULT 'Prodüksiyon',
        title VARCHAR(320) NOT NULL,
        entry_type ENUM('income','expense','grant_allocation') NOT NULL DEFAULT 'expense',
        planned_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
        actual_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
        currency VARCHAR(16) NOT NULL DEFAULT 'TRY',
        status ENUM('planned','approved','committed','paid') NOT NULL DEFAULT 'planned',
        entry_date VARCHAR(32) NOT NULL DEFAULT '',
        notes TEXT NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_be_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_be_proj FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
        CONSTRAINT fk_be_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS production_lifecycle_items (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(320) NOT NULL,
        season_tag VARCHAR(64) NOT NULL DEFAULT '2026–2027',
        stage_index INT NOT NULL DEFAULT 1,
        stage_key VARCHAR(64) NOT NULL DEFAULT 'proposal',
        lead_unit_id BIGINT UNSIGNED NULL,
        target_concert_date VARCHAR(32) NOT NULL DEFAULT '',
        accessibility_verified TINYINT(1) NOT NULL DEFAULT 0,
        notes TEXT NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_pli_unit FOREIGN KEY (lead_unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_pli_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS media_archive_items (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(320) NOT NULL,
        media_type ENUM('audio','video','photo','program_booklet','press_clip') NOT NULL DEFAULT 'audio',
        recorded_date VARCHAR(32) NOT NULL DEFAULT '',
        concert_or_project VARCHAR(255) NOT NULL DEFAULT '',
        credits TEXT NULL,
        rights_clearance VARCHAR(160) NOT NULL DEFAULT 'Kurumsal Arşiv',
        external_url VARCHAR(512) NOT NULL DEFAULT '',
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_mai_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS volunteer_shifts (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        volunteer_name VARCHAR(255) NOT NULL,
        volunteer_email VARCHAR(255) NOT NULL DEFAULT '',
        event_title VARCHAR(255) NOT NULL,
        role_label VARCHAR(160) NOT NULL DEFAULT 'Karşılama & Erişim Destek',
        shift_date VARCHAR(32) NOT NULL,
        hours_logged DECIMAL(6,2) NOT NULL DEFAULT 0,
        status ENUM('assigned','confirmed','completed','cancelled') NOT NULL DEFAULT 'assigned',
        notes TEXT NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_vs_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS strategic_goals (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        period_label VARCHAR(120) NOT NULL DEFAULT '2026–2027 Sezonu',
        pillar VARCHAR(160) NOT NULL DEFAULT 'Sanatsal Üretim',
        objective VARCHAR(320) NOT NULL,
        key_result VARCHAR(320) NOT NULL,
        unit_id BIGINT UNSIGNED NULL,
        progress_pct INT NOT NULL DEFAULT 0,
        status ENUM('on_track','at_risk','delayed','achieved') NOT NULL DEFAULT 'on_track',
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_sg_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_sg_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS risk_register (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(320) NOT NULL,
        category VARCHAR(120) NOT NULL DEFAULT 'Operasyonel',
        likelihood INT NOT NULL DEFAULT 2,
        impact INT NOT NULL DEFAULT 3,
        mitigation_plan TEXT NULL,
        owner_unit_id BIGINT UNSIGNED NULL,
        status ENUM('open','mitigating','closed') NOT NULL DEFAULT 'open',
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_rrg_unit FOREIGN KEY (owner_unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_rrg_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS helpdesk_tickets (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        code VARCHAR(64) NOT NULL,
        subject VARCHAR(320) NOT NULL,
        category VARCHAR(120) NOT NULL DEFAULT 'Teknik & Hesap',
        priority ENUM('low','normal','high','critical') NOT NULL DEFAULT 'normal',
        status ENUM('open','in_progress','waiting_user','resolved','closed') NOT NULL DEFAULT 'open',
        description TEXT NULL,
        resolution_note TEXT NULL,
        requester_id BIGINT UNSIGNED NOT NULL,
        assigned_to BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_hd_code (code),
        CONSTRAINT fk_hd_req FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE RESTRICT,
        CONSTRAINT fk_hd_asg FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS automation_approval_queue (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        rule_id BIGINT UNSIGNED NULL,
        scenario_key VARCHAR(120) NOT NULL,
        title VARCHAR(320) NOT NULL,
        impact_summary TEXT NULL,
        proposed_actions_json JSON NULL,
        status ENUM('pending_approval','approved','rejected','executed') NOT NULL DEFAULT 'pending_approval',
        requested_by BIGINT UNSIGNED NULL,
        decided_by BIGINT UNSIGNED NULL,
        decision_note TEXT NULL,
        decided_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_aaq_status (status, id),
        CONSTRAINT fk_aaq_rule FOREIGN KEY (rule_id) REFERENCES automation_rules(id) ON DELETE SET NULL,
        CONSTRAINT fk_aaq_req FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_aaq_dec FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    version: '005_v260_connect_meetings_google_workspace',
    description:
      'Connect 2.0 policies/mentions/polls/previews, Executive Board & Weekly Unit meetings, custom badge visuals, announcement revisions, user favorites, KB view tracking, and Google Workspace integration',
    statements: [
      `ALTER TABLE chat_channels ADD COLUMN post_policy VARCHAR(32) NOT NULL DEFAULT 'all_members'`,
      `ALTER TABLE chat_channels ADD COLUMN allowed_writer_ids_json JSON NULL`,
      `ALTER TABLE chat_channels ADD COLUMN admin_user_ids_json JSON NULL`,

      `ALTER TABLE messages ADD COLUMN is_all_mention TINYINT(1) NOT NULL DEFAULT 0`,
      `ALTER TABLE messages ADD COLUMN linked_survey_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE messages ADD COLUMN link_preview_json TEXT NULL`,

      `ALTER TABLE board_meetings ADD COLUMN recurrence_rule VARCHAR(64) NOT NULL DEFAULT ''`,
      `ALTER TABLE board_meetings ADD COLUMN duration_minutes INT NOT NULL DEFAULT 60`,
      `ALTER TABLE board_meetings ADD COLUMN google_event_id VARCHAR(255) NOT NULL DEFAULT ''`,
      `ALTER TABLE board_meetings ADD COLUMN google_meet_url VARCHAR(512) NOT NULL DEFAULT ''`,
      `ALTER TABLE board_meetings ADD COLUMN google_doc_id VARCHAR(255) NOT NULL DEFAULT ''`,
      `ALTER TABLE board_meetings ADD COLUMN google_doc_url VARCHAR(512) NOT NULL DEFAULT ''`,
      `ALTER TABLE board_meetings ADD COLUMN attendees_json JSON NULL`,
      `ALTER TABLE board_meetings ADD COLUMN decisions_summary TEXT NULL`,
      `ALTER TABLE board_meetings ADD COLUMN template_key VARCHAR(80) NOT NULL DEFAULT ''`,

      `ALTER TABLE calendar_events ADD COLUMN google_event_id VARCHAR(255) NOT NULL DEFAULT ''`,
      `ALTER TABLE calendar_events ADD COLUMN google_calendar_id VARCHAR(255) NOT NULL DEFAULT ''`,
      `ALTER TABLE calendar_events ADD COLUMN google_meet_url VARCHAR(512) NOT NULL DEFAULT ''`,
      `ALTER TABLE calendar_events ADD COLUMN recurrence_rule VARCHAR(120) NOT NULL DEFAULT ''`,
      `ALTER TABLE calendar_events ADD COLUMN last_synced_at DATETIME NULL`,
      `ALTER TABLE calendar_events ADD COLUMN sync_status VARCHAR(32) NOT NULL DEFAULT 'local'`,

      `ALTER TABLE documents ADD COLUMN google_drive_file_id VARCHAR(255) NOT NULL DEFAULT ''`,
      `ALTER TABLE documents ADD COLUMN google_drive_url VARCHAR(512) NOT NULL DEFAULT ''`,
      `ALTER TABLE documents ADD COLUMN google_doc_id VARCHAR(255) NOT NULL DEFAULT ''`,

      `ALTER TABLE badges ADD COLUMN icon_name VARCHAR(64) NOT NULL DEFAULT 'award'`,
      `ALTER TABLE badges ADD COLUMN color_hex VARCHAR(16) NOT NULL DEFAULT '#004AC6'`,
      `ALTER TABLE badges ADD COLUMN tier_style VARCHAR(32) NOT NULL DEFAULT 'classic'`,

      `CREATE TABLE IF NOT EXISTS push_dispatches (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        body TEXT NULL,
        target_scope VARCHAR(64) NOT NULL DEFAULT 'organization',
        target_unit_id BIGINT UNSIGNED NULL,
        target_user_ids_json JSON NULL,
        recipient_count INT NOT NULL DEFAULT 0,
        link_url VARCHAR(512) NOT NULL DEFAULT '/connect',
        sent_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_pd_created (created_at),
        CONSTRAINT fk_pd_unit FOREIGN KEY (target_unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_pd_by FOREIGN KEY (sent_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS announcement_revisions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        announcement_id BIGINT UNSIGNED NOT NULL,
        title VARCHAR(320) NOT NULL,
        body TEXT NULL,
        edited_by BIGINT UNSIGNED NOT NULL,
        change_note VARCHAR(320) NOT NULL DEFAULT '',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_ar_ann (announcement_id, id),
        CONSTRAINT fk_ar_ann FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE,
        CONSTRAINT fk_ar_by FOREIGN KEY (edited_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS user_favorites (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        item_type VARCHAR(64) NOT NULL DEFAULT 'route',
        item_key VARCHAR(160) NOT NULL,
        label VARCHAR(255) NOT NULL,
        path VARCHAR(512) NOT NULL DEFAULT '/',
        icon_name VARCHAR(64) NOT NULL DEFAULT 'star',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_uf_user_item (user_id, item_type, item_key),
        KEY idx_uf_user (user_id, item_type),
        CONSTRAINT fk_uf_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS knowledge_views (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        article_id BIGINT UNSIGNED NOT NULL,
        viewed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_kv_user_art (user_id, article_id),
        KEY idx_kv_user (user_id, viewed_at),
        CONSTRAINT fk_kv_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_kv_art FOREIGN KEY (article_id) REFERENCES knowledge_articles(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS google_workspace_connections (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        scope_type VARCHAR(32) NOT NULL DEFAULT 'user',
        unit_id BIGINT UNSIGNED NULL,
        google_email VARCHAR(255) NOT NULL DEFAULT '',
        calendar_id VARCHAR(255) NOT NULL DEFAULT 'primary',
        drive_folder_id VARCHAR(255) NOT NULL DEFAULT '',
        encrypted_access_token TEXT NULL,
        encrypted_refresh_token TEXT NULL,
        token_expires_at DATETIME NULL,
        scopes_json JSON NULL,
        is_connected TINYINT(1) NOT NULL DEFAULT 0,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_gwc_user (user_id, scope_type),
        CONSTRAINT fk_gwc_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_gwc_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS google_sync_logs (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NULL,
        service_name VARCHAR(64) NOT NULL DEFAULT 'calendar',
        action_type VARCHAR(64) NOT NULL DEFAULT 'sync',
        entity_type VARCHAR(64) NOT NULL DEFAULT '',
        entity_id VARCHAR(64) NOT NULL DEFAULT '',
        external_id VARCHAR(255) NOT NULL DEFAULT '',
        status ENUM('success','failed','skipped','unconfigured') NOT NULL DEFAULT 'success',
        message TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_gsl_created (created_at),
        CONSTRAINT fk_gsl_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    version: '006_v270_user_lifecycle_and_unified_timeline',
    description: 'User account lifecycle statuses, password reset flags, and structured HR/open-call intake review fields',
    statements: [
      `ALTER TABLE users ADD COLUMN account_status VARCHAR(24) NOT NULL DEFAULT 'active'`,
      `ALTER TABLE users ADD COLUMN email_verified TINYINT(1) NOT NULL DEFAULT 1`,
      `ALTER TABLE users ADD COLUMN must_reset_password TINYINT(1) NOT NULL DEFAULT 0`,
      `ALTER TABLE users ADD COLUMN frozen_at DATETIME NULL`,
      `ALTER TABLE users ADD COLUMN archived_at DATETIME NULL`,
      `ALTER TABLE users ADD COLUMN archived_email VARCHAR(255) NOT NULL DEFAULT ''`,
      `ALTER TABLE hr_applications ADD COLUMN assigned_to BIGINT UNSIGNED NULL`,
      `ALTER TABLE hr_applications ADD COLUMN decision_notes TEXT NULL`,
      `ALTER TABLE open_call_submissions ADD COLUMN assigned_to BIGINT UNSIGNED NULL`,
      `ALTER TABLE open_call_submissions ADD COLUMN decision_notes TEXT NULL`,
    ],
  },
  {
    version: '007_v280_works_drive_mail_sync',
    description: 'Add entity_drive_links, Hostinger IMAP/SMTP mail fields, event venue link, and Google Workspace preferences',
    statements: [
      `CREATE TABLE IF NOT EXISTS entity_drive_links (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        entity_type VARCHAR(64) NOT NULL,
        entity_id BIGINT UNSIGNED NOT NULL,
        title VARCHAR(320) NOT NULL,
        mime_type VARCHAR(128) NOT NULL DEFAULT 'application/vnd.google-apps.document',
        drive_file_id VARCHAR(255) NOT NULL DEFAULT '',
        drive_url VARCHAR(512) NOT NULL,
        added_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_edl_entity (entity_type, entity_id),
        CONSTRAINT fk_edl_user FOREIGN KEY (added_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `ALTER TABLE mail_messages ADD COLUMN imap_uid VARCHAR(128) NOT NULL DEFAULT ''`,
      `ALTER TABLE mail_messages ADD COLUMN message_id VARCHAR(255) NOT NULL DEFAULT ''`,
      `ALTER TABLE mail_messages ADD COLUMN in_reply_to VARCHAR(255) NOT NULL DEFAULT ''`,
      `ALTER TABLE mail_messages ADD COLUMN attachments_json JSON NULL`,
      `ALTER TABLE resource_reservations ADD COLUMN event_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE google_workspace_connections ADD COLUMN preferences_json JSON NULL`,
    ],
  },
  {
    version: '008_v290_linkedin_and_project_updates',
    description: 'Add users.linkedin_url and project_updates timeline table for dated project progress and decisions',
    statements: [
      `ALTER TABLE users ADD COLUMN linkedin_url VARCHAR(512) NOT NULL DEFAULT ''`,
      `CREATE TABLE IF NOT EXISTS project_updates (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        project_id BIGINT UNSIGNED NOT NULL,
        entry_type ENUM('progress','decision','addition','risk') NOT NULL DEFAULT 'progress',
        content TEXT NULL,
        entry_date VARCHAR(32) NOT NULL DEFAULT '',
        author_id BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_pu_proj (project_id, entry_date),
        CONSTRAINT fk_pu_proj FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        CONSTRAINT fk_pu_author FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    version: '009_v300_org_membership_and_board_model',
    description:
      'Stage 1A: Allow multi-unit coordinators (add non-unique FK index then drop uq_one_unit_per_coordinator without data loss), add executive_board_members, executive_board_settings, and executive_board_membership_history',
    statements: [
      `ALTER TABLE active_unit_coordinators ADD INDEX idx_auc_user (user_id)`,
      `ALTER TABLE active_unit_coordinators DROP INDEX uq_one_unit_per_coordinator`,
      `CREATE TABLE IF NOT EXISTS executive_board_members (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        membership_type ENUM('appointed','ex_officio') NOT NULL DEFAULT 'appointed',
        seat_title VARCHAR(160) NOT NULL DEFAULT 'Yürütme Kurulu Üyesi',
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        appointed_by BIGINT UNSIGNED NULL,
        appointed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        removed_by BIGINT UNSIGNED NULL,
        removed_at DATETIME NULL,
        notes TEXT NULL,
        UNIQUE KEY uq_ebm_user (user_id),
        KEY idx_ebm_active (is_active, user_id),
        CONSTRAINT fk_ebm_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_ebm_by FOREIGN KEY (appointed_by) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_ebm_rem FOREIGN KEY (removed_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS executive_board_settings (
        id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
        chairperson_user_id BIGINT UNSIGNED NULL,
        chairperson_source ENUM('secretary_general_default','assigned') NOT NULL DEFAULT 'secretary_general_default',
        chairperson_assigned_by BIGINT UNSIGNED NULL,
        chairperson_assigned_at DATETIME NULL,
        voting_policy_json JSON NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_ebs_chair FOREIGN KEY (chairperson_user_id) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_ebs_by FOREIGN KEY (chairperson_assigned_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `INSERT IGNORE INTO executive_board_settings (id, chairperson_source) VALUES (1, 'secretary_general_default')`,
      `CREATE TABLE IF NOT EXISTS executive_board_membership_history (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        action ENUM('appointed','removed','chair_assigned','chair_reset_default') NOT NULL,
        performed_by BIGINT UNSIGNED NOT NULL,
        notes TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_ebmh_user (user_id, created_at),
        CONSTRAINT fk_ebmh_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_ebmh_by FOREIGN KEY (performed_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    version: '010_v310_task_relations_journey_roadmap',
    description:
      'Stage 2B & Stage 3: Add tasks.project_id and tasks.meeting_id FKs with safe exact-match backfill, plus separate cmp_journey_events (3A) and cmp_os_roadmap_items (3B) tables',
    statements: [
      `ALTER TABLE tasks ADD COLUMN project_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE tasks ADD COLUMN meeting_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE tasks ADD INDEX idx_tasks_project_id (project_id)`,
      `ALTER TABLE tasks ADD INDEX idx_tasks_meeting_id (meeting_id)`,
      `ALTER TABLE tasks ADD CONSTRAINT fk_tasks_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL`,
      `ALTER TABLE tasks ADD CONSTRAINT fk_tasks_meeting FOREIGN KEY (meeting_id) REFERENCES board_meetings(id) ON DELETE SET NULL`,
      `UPDATE tasks t
       JOIN (
         SELECT LOWER(TRIM(code)) AS match_key, MIN(id) AS project_id
         FROM projects
         WHERE TRIM(COALESCE(code, '')) <> ''
         GROUP BY LOWER(TRIM(code))
         HAVING COUNT(*) = 1
       ) pm ON pm.match_key = LOWER(TRIM(t.project_name))
       SET t.project_id = pm.project_id
       WHERE t.project_id IS NULL AND TRIM(COALESCE(t.project_name, '')) <> ''`,
      `UPDATE tasks t
       JOIN (
         SELECT LOWER(TRIM(title)) AS match_key, MIN(id) AS project_id
         FROM projects
         WHERE TRIM(COALESCE(title, '')) <> ''
         GROUP BY LOWER(TRIM(title))
         HAVING COUNT(*) = 1
       ) pm ON pm.match_key = LOWER(TRIM(t.project_name))
       SET t.project_id = pm.project_id
       WHERE t.project_id IS NULL AND TRIM(COALESCE(t.project_name, '')) <> ''`,
      `CREATE TABLE IF NOT EXISTS cmp_journey_events (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        event_date DATE NOT NULL,
        date_precision ENUM('day','month','year') NOT NULL DEFAULT 'day',
        title VARCHAR(255) NOT NULL,
        category ENUM('founding','event_concert','project','artistic_production','new_unit','meeting_decision','collaboration','milestone') NOT NULL DEFAULT 'milestone',
        short_summary TEXT NULL,
        detailed_description LONGTEXT NULL,
        related_project_id BIGINT UNSIGNED NULL,
        related_event_id BIGINT UNSIGNED NULL,
        related_unit_id BIGINT UNSIGNED NULL,
        document_url VARCHAR(512) NOT NULL DEFAULT '',
        document_label VARCHAR(200) NOT NULL DEFAULT '',
        visibility ENUM('public_all','internal_all','board_and_coordinators','executives_only') NOT NULL DEFAULT 'internal_all',
        is_future_plan TINYINT(1) NOT NULL DEFAULT 0,
        is_archived TINYINT(1) NOT NULL DEFAULT 0,
        created_by BIGINT UNSIGNED NULL,
        updated_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_journey_date (is_archived, event_date, id),
        KEY idx_journey_cat (category, visibility),
        CONSTRAINT fk_je_proj FOREIGN KEY (related_project_id) REFERENCES projects(id) ON DELETE SET NULL,
        CONSTRAINT fk_je_event FOREIGN KEY (related_event_id) REFERENCES events(id) ON DELETE SET NULL,
        CONSTRAINT fk_je_unit FOREIGN KEY (related_unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_je_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_je_updated FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS cmp_os_roadmap_items (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        phase_code VARCHAR(40) NOT NULL,
        phase_order INT NOT NULL DEFAULT 10,
        milestone_label VARCHAR(160) NOT NULL DEFAULT '',
        title VARCHAR(255) NOT NULL,
        short_description TEXT NULL,
        technical_details LONGTEXT NULL,
        planned_date VARCHAR(32) NULL,
        completed_date VARCHAR(32) NULL,
        status ENUM('planned','in_progress','completed','deferred','blocked') NOT NULL DEFAULT 'planned',
        owner_label VARCHAR(160) NOT NULL DEFAULT '',
        progress_note VARCHAR(255) NOT NULL DEFAULT '',
        progress_pct TINYINT UNSIGNED NULL,
        is_archived TINYINT(1) NOT NULL DEFAULT 0,
        created_by BIGINT UNSIGNED NULL,
        updated_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_roadmap_order (is_archived, phase_order, id),
        CONSTRAINT fk_rm_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_rm_updated FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    version: '011_v320_cross_unit_process_integration',
    description:
      'Stage 2D: Connect events->projects/owner/post-notes, tasks->events/due_date_locked, comms->projects/events/approval, hr_applications->onboarded_user, notifications.dedupe_key, and cross_unit_requests',
    statements: [
      `ALTER TABLE events ADD COLUMN project_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE events ADD COLUMN owner_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE events ADD COLUMN post_event_notes TEXT NULL`,
      `ALTER TABLE events ADD INDEX idx_events_project_id (project_id)`,
      `ALTER TABLE events ADD CONSTRAINT fk_events_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL`,
      `ALTER TABLE events ADD CONSTRAINT fk_events_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL`,

      `ALTER TABLE tasks ADD COLUMN event_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE tasks ADD COLUMN due_date_locked TINYINT(1) NOT NULL DEFAULT 0`,
      `ALTER TABLE tasks ADD INDEX idx_tasks_event_id (event_id)`,
      `ALTER TABLE tasks ADD CONSTRAINT fk_tasks_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE SET NULL`,

      `ALTER TABLE comm_content_items ADD COLUMN project_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE comm_content_items ADD COLUMN event_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE comm_content_items ADD COLUMN request_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE comm_content_items ADD COLUMN approval_status VARCHAR(32) NOT NULL DEFAULT 'not_required'`,
      `ALTER TABLE comm_content_items ADD COLUMN approver_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE comm_content_items ADD COLUMN approved_at DATETIME NULL`,
      `ALTER TABLE comm_content_items ADD INDEX idx_cci_project_event (project_id, event_id)`,
      `ALTER TABLE comm_content_items ADD CONSTRAINT fk_cci_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL`,
      `ALTER TABLE comm_content_items ADD CONSTRAINT fk_cci_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE SET NULL`,
      `ALTER TABLE comm_content_items ADD CONSTRAINT fk_cci_approver FOREIGN KEY (approver_id) REFERENCES users(id) ON DELETE SET NULL`,

      `ALTER TABLE hr_applications ADD COLUMN onboarded_user_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE hr_applications ADD COLUMN onboarded_at DATETIME NULL`,
      `ALTER TABLE hr_applications ADD CONSTRAINT fk_hra_onboarded FOREIGN KEY (onboarded_user_id) REFERENCES users(id) ON DELETE SET NULL`,

      `ALTER TABLE notifications ADD COLUMN dedupe_key VARCHAR(160) NULL`,
      `ALTER TABLE notifications ADD INDEX idx_notifications_user_dedupe (user_id, dedupe_key)`,

      `CREATE TABLE IF NOT EXISTS cross_unit_requests (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        code VARCHAR(32) NOT NULL,
        requester_unit_id BIGINT UNSIGNED NULL,
        target_unit_id BIGINT UNSIGNED NOT NULL,
        project_id BIGINT UNSIGNED NULL,
        event_id BIGINT UNSIGNED NULL,
        title VARCHAR(255) NOT NULL,
        description TEXT NULL,
        request_type ENUM('general','comms_content','hr_volunteer','event_info','logistics') NOT NULL DEFAULT 'general',
        status ENUM('open','in_progress','completed','declined') NOT NULL DEFAULT 'open',
        priority ENUM('low','normal','high','critical') NOT NULL DEFAULT 'normal',
        requester_id BIGINT UNSIGNED NOT NULL,
        assignee_id BIGINT UNSIGNED NULL,
        due_date VARCHAR(32) NULL,
        response_note TEXT NULL,
        linked_task_id BIGINT UNSIGNED NULL,
        linked_content_id BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_cur_code (code),
        KEY idx_cur_target_status (target_unit_id, status, id),
        KEY idx_cur_project_event (project_id, event_id),
        CONSTRAINT fk_cur_req_unit FOREIGN KEY (requester_unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_cur_tgt_unit FOREIGN KEY (target_unit_id) REFERENCES units(id) ON DELETE CASCADE,
        CONSTRAINT fk_cur_proj FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
        CONSTRAINT fk_cur_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE SET NULL,
        CONSTRAINT fk_cur_requester FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE RESTRICT,
        CONSTRAINT fk_cur_assignee FOREIGN KEY (assignee_id) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_cur_task FOREIGN KEY (linked_task_id) REFERENCES tasks(id) ON DELETE SET NULL,
        CONSTRAINT fk_cur_content FOREIGN KEY (linked_content_id) REFERENCES comm_content_items(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    version: '012_v330_board_voting_approvals_workspace',
    description:
      'Stages 4, 5 & 6B: Add board_agenda_proposals, board_resolution_votes, resolution voting/execution fields, tasks.resolution_id FK + dedupe key, approval_routing_policies, and bidirectional Google Calendar sync metadata',
    statements: [
      `CREATE TABLE IF NOT EXISTS board_agenda_proposals (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        meeting_id BIGINT UNSIGNED NULL,
        title VARCHAR(255) NOT NULL,
        description TEXT NULL,
        proposed_by BIGINT UNSIGNED NOT NULL,
        status ENUM('proposed','accepted','deferred','rejected') NOT NULL DEFAULT 'proposed',
        review_note TEXT NULL,
        reviewed_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_bap_meeting_status (meeting_id, status, id),
        CONSTRAINT fk_bap_meeting FOREIGN KEY (meeting_id) REFERENCES board_meetings(id) ON DELETE SET NULL,
        CONSTRAINT fk_bap_proposer FOREIGN KEY (proposed_by) REFERENCES users(id) ON DELETE RESTRICT,
        CONSTRAINT fk_bap_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `ALTER TABLE board_resolutions ADD COLUMN proposal_title VARCHAR(255) NOT NULL DEFAULT ''`,
      `ALTER TABLE board_resolutions ADD COLUMN voting_status VARCHAR(32) NOT NULL DEFAULT 'not_opened'`,
      `ALTER TABLE board_resolutions ADD COLUMN voting_opened_at DATETIME NULL`,
      `ALTER TABLE board_resolutions ADD COLUMN voting_closes_at DATETIME NULL`,
      `ALTER TABLE board_resolutions ADD COLUMN voting_closed_at DATETIME NULL`,
      `ALTER TABLE board_resolutions ADD COLUMN voting_result_summary_json JSON NULL`,
      `ALTER TABLE board_resolutions ADD COLUMN execution_status VARCHAR(32) NOT NULL DEFAULT 'not_started'`,

      `CREATE TABLE IF NOT EXISTS board_resolution_votes (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        resolution_id BIGINT UNSIGNED NOT NULL,
        voter_id BIGINT UNSIGNED NOT NULL,
        vote ENUM('approve','reject','abstain') NOT NULL,
        vote_weight DECIMAL(6,2) NOT NULL DEFAULT 1.00,
        rationale TEXT NULL,
        voted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_brv_res_voter (resolution_id, voter_id),
        KEY idx_brv_resolution (resolution_id, vote),
        CONSTRAINT fk_brv_resolution FOREIGN KEY (resolution_id) REFERENCES board_resolutions(id) ON DELETE CASCADE,
        CONSTRAINT fk_brv_voter FOREIGN KEY (voter_id) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `ALTER TABLE tasks ADD COLUMN resolution_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE tasks ADD COLUMN resolution_item_key VARCHAR(120) NULL`,
      `ALTER TABLE tasks ADD INDEX idx_tasks_resolution_id (resolution_id)`,
      `ALTER TABLE tasks ADD INDEX idx_tasks_resolution_item (resolution_id, resolution_item_key)`,
      `ALTER TABLE tasks ADD CONSTRAINT fk_tasks_resolution FOREIGN KEY (resolution_id) REFERENCES board_resolutions(id) ON DELETE SET NULL`,

      `ALTER TABLE approvals ADD COLUMN due_date VARCHAR(32) NULL`,
      `ALTER TABLE approvals ADD COLUMN project_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE approvals ADD COLUMN event_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE approvals ADD CONSTRAINT fk_approvals_proj FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL`,
      `ALTER TABLE approvals ADD CONSTRAINT fk_approvals_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE SET NULL`,

      `CREATE TABLE IF NOT EXISTS approval_routing_policies (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        policy_key VARCHAR(80) NOT NULL,
        label VARCHAR(200) NOT NULL,
        approver_scope ENUM('unit_coordinator','comms_coordinator','secretary_general','general_artistic_director','executive_board','executives') NOT NULL DEFAULT 'unit_coordinator',
        require_revision_note TINYINT(1) NOT NULL DEFAULT 1,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        updated_by BIGINT UNSIGNED NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_arp_key (policy_key),
        CONSTRAINT fk_arp_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `INSERT IGNORE INTO approval_routing_policies (policy_key, label, approver_scope) VALUES
        ('unit_operational', 'Birim İçi Operasyonel Talepler', 'unit_coordinator'),
        ('comms_content', 'Kurumsal İletişim Yayın Onayı', 'comms_coordinator'),
        ('secretariat_admin', 'Genel Sekreterlik İdari & Koordinasyon Onayları', 'secretary_general'),
        ('artistic_strategic', 'Sanatsal & Stratejik Onaylar', 'general_artistic_director'),
        ('outbound_mail', 'Kurumsal Dış E-posta Gönderim Onayı', 'unit_coordinator'),
        ('automation_critical', 'Kritik Otomasyon İnsan Onayı', 'executives')`,

      `ALTER TABLE calendar_events ADD COLUMN google_etag VARCHAR(160) NOT NULL DEFAULT ''`,
      `ALTER TABLE calendar_events ADD COLUMN google_updated_at VARCHAR(64) NULL`,
      `ALTER TABLE calendar_events ADD COLUMN sync_conflict_note TEXT NULL`,
      `ALTER TABLE calendar_events ADD COLUMN sync_retry_count INT NOT NULL DEFAULT 0`,

      `ALTER TABLE google_workspace_connections ADD COLUMN calendar_sync_token VARCHAR(255) NOT NULL DEFAULT ''`,
      `ALTER TABLE google_workspace_connections ADD COLUMN last_calendar_pull_at DATETIME NULL`,
    ],
  },
  {
    version: '013_v340_stage10_institutional_expansion',
    description:
      'Stage 10B-10F: Knowledge memory links, project/event budgets & sponsorships, sustainable volunteer capacity/training, event/project impact reports, and unified artistic production chain links',
    statements: [
      `ALTER TABLE knowledge_articles ADD COLUMN project_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE knowledge_articles ADD COLUMN event_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE knowledge_articles ADD COLUMN resolution_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE knowledge_articles ADD COLUMN meeting_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE knowledge_articles ADD COLUMN linked_document_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE knowledge_articles ADD COLUMN google_drive_url VARCHAR(512) NOT NULL DEFAULT ''`,
      `ALTER TABLE knowledge_articles ADD CONSTRAINT fk_ka_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL`,
      `ALTER TABLE knowledge_articles ADD CONSTRAINT fk_ka_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE SET NULL`,
      `ALTER TABLE knowledge_articles ADD CONSTRAINT fk_ka_resolution FOREIGN KEY (resolution_id) REFERENCES board_resolutions(id) ON DELETE SET NULL`,
      `ALTER TABLE knowledge_articles ADD CONSTRAINT fk_ka_meeting FOREIGN KEY (meeting_id) REFERENCES board_meetings(id) ON DELETE SET NULL`,
      `ALTER TABLE knowledge_articles ADD CONSTRAINT fk_ka_document FOREIGN KEY (linked_document_id) REFERENCES documents(id) ON DELETE SET NULL`,

      `ALTER TABLE budget_entries ADD COLUMN project_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE budget_entries ADD COLUMN event_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE budget_entries ADD COLUMN funding_opportunity_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE budget_entries ADD COLUMN source_name VARCHAR(200) NOT NULL DEFAULT ''`,
      `ALTER TABLE budget_entries ADD INDEX idx_budget_project (project_id)`,
      `ALTER TABLE budget_entries ADD INDEX idx_budget_event (event_id)`,
      `ALTER TABLE budget_entries ADD CONSTRAINT fk_be_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL`,
      `ALTER TABLE budget_entries ADD CONSTRAINT fk_be_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE SET NULL`,
      `ALTER TABLE budget_entries ADD CONSTRAINT fk_be_funding FOREIGN KEY (funding_opportunity_id) REFERENCES funding_opportunities(id) ON DELETE SET NULL`,

      `CREATE TABLE IF NOT EXISTS sponsorship_records (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        sponsor_name VARCHAR(200) NOT NULL,
        support_type ENUM('grant','sponsorship','in_kind','institutional_support') NOT NULL DEFAULT 'sponsorship',
        stage ENUM('prospect','proposal_sent','negotiation','confirmed','received','declined') NOT NULL DEFAULT 'prospect',
        estimated_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        confirmed_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        currency VARCHAR(12) NOT NULL DEFAULT 'TRY',
        project_id BIGINT UNSIGNED NULL,
        event_id BIGINT UNSIGNED NULL,
        unit_id BIGINT UNSIGNED NULL,
        deadline VARCHAR(32) NOT NULL DEFAULT '',
        contact_name VARCHAR(200) NOT NULL DEFAULT '',
        notes TEXT NULL,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_sponsorship_stage (stage, deadline),
        CONSTRAINT fk_sr_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
        CONSTRAINT fk_sr_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE SET NULL,
        CONSTRAINT fk_sr_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_sr_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `ALTER TABLE user_profiles ADD COLUMN weekly_hours_capacity INT NOT NULL DEFAULT 0`,
      `ALTER TABLE user_profiles ADD COLUMN availability_status VARCHAR(32) NOT NULL DEFAULT 'available'`,
      `ALTER TABLE user_profiles ADD COLUMN volunteer_preferences_json JSON NULL`,
      `ALTER TABLE user_profiles ADD COLUMN training_records_json JSON NULL`,

      `CREATE TABLE IF NOT EXISTS impact_reports (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        entity_type ENUM('event','project') NOT NULL,
        entity_id BIGINT UNSIGNED NOT NULL,
        unit_id BIGINT UNSIGNED NULL,
        attendee_count INT NULL,
        accessibility_practices_json JSON NULL,
        accessibility_notes TEXT NULL,
        artist_feedback TEXT NULL,
        participant_feedback TEXT NULL,
        social_reach INT NULL,
        social_engagement INT NULL,
        planned_outputs_json JSON NULL,
        actual_outputs_json JSON NULL,
        evaluation_summary TEXT NULL,
        recorded_by BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_impact_entity (entity_type, entity_id),
        KEY idx_impact_unit_entity (unit_id, entity_type),
        CONSTRAINT fk_ir_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_ir_recorded FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `ALTER TABLE production_lifecycle_items ADD COLUMN open_call_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE production_lifecycle_items ADD COLUMN repertoire_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE production_lifecycle_items ADD COLUMN ensemble_production_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE production_lifecycle_items ADD COLUMN project_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE production_lifecycle_items ADD COLUMN event_id BIGINT UNSIGNED NULL`,
      `ALTER TABLE production_lifecycle_items ADD COLUMN archive_summary TEXT NULL`,
      `ALTER TABLE production_lifecycle_items ADD CONSTRAINT fk_pli_open_call FOREIGN KEY (open_call_id) REFERENCES artistic_open_calls(id) ON DELETE SET NULL`,
      `ALTER TABLE production_lifecycle_items ADD CONSTRAINT fk_pli_repertoire FOREIGN KEY (repertoire_id) REFERENCES artistic_repertoire(id) ON DELETE SET NULL`,
      `ALTER TABLE production_lifecycle_items ADD CONSTRAINT fk_pli_ensemble FOREIGN KEY (ensemble_production_id) REFERENCES ensemble_productions(id) ON DELETE SET NULL`,
      `ALTER TABLE production_lifecycle_items ADD CONSTRAINT fk_pli_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL`,
      `ALTER TABLE production_lifecycle_items ADD CONSTRAINT fk_pli_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE SET NULL`,
    ],
  },
  {
    version: '014_v400_institutional_venture_os',
    description:
      'CMP OS v4.0.0: Multi-entity architecture (CMP, Parantez Derneği, Ventures + Business Model Canvas, Scoped Legal Counsel), Founder Quick Capture & SG Command Desk, real workload hours, progressive Comms production fields, Event Technical Rider, and Delegated Mailboxes',
    statements: [
      `CREATE TABLE IF NOT EXISTS entities (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        slug VARCHAR(64) NOT NULL,
        name VARCHAR(200) NOT NULL,
        entity_type ENUM('platform','association','venture') NOT NULL DEFAULT 'platform',
        legal_status ENUM('active','pre_incorporation','incorporating','incorporated') NOT NULL DEFAULT 'active',
        description TEXT NULL,
        vision TEXT NULL,
        problem_statement TEXT NULL,
        solution_statement TEXT NULL,
        stage VARCHAR(64) NOT NULL DEFAULT 'active',
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        metadata_json JSON NULL,
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_entities_slug (slug),
        CONSTRAINT fk_ent_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `INSERT IGNORE INTO entities (slug, name, entity_type, legal_status, description, vision, stage, is_active) VALUES
        ('cmp', 'Çağdaş Müzik Platformu (CMP)', 'platform', 'active', 'Çağdaş müzik üretimi, sanat yönetimi, gençlik katılımı ve kurumsal operasyon platformu.', 'Türkiye ve uluslararası çağdaş müzik ekosisteminde erişilebilir, sürdürülebilir ve yenilikçi bir kurumsal platform.', 'active', 1),
        ('parantez', 'Parantez Derneği', 'association', 'pre_incorporation', 'Gençlik odaklı kültür, sanat ve sivil toplum çalışmalarını yürütmek üzere kuruluş aşamasındaki bağımsız dernek.', 'Bağımsız tüzel kişilik ile gençlerin kültür-sanat ve sivil toplum projelerini güçlendirmek.', 'kurulus_hazirligi', 1),
        ('sanatsahnede', 'SanatSahnede', 'venture', 'pre_incorporation', 'Sanatçılar, mekanlar ve etkinlik organizatörleri için dijital ekosistem ve etkileşim platformu.', 'Sanat üreticileri ile sahne ve izleyici arasındaki erişim engellerini azaltan sürdürülebilir dijital altyapı.', 'dogrulama', 1),
        ('oyunekipman', 'OyunEkipman.com', 'venture', 'pre_incorporation', 'Oyuncu ekipmanları, inceleme ve topluluk odaklı B2C/C2C ticari girişim ve espor ekosistemi.', 'Güvenilir ekipman keşfi, topluluk rehberliği ve ticaret deneyimi sunan dijital platform.', 'dogrulama', 1)`,
      `CREATE TABLE IF NOT EXISTS entity_memberships (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        entity_id BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        role_key VARCHAR(64) NOT NULL,
        title VARCHAR(160) NOT NULL DEFAULT '',
        organ_key VARCHAR(64) NOT NULL DEFAULT '',
        status ENUM('active','inactive','resigned') NOT NULL DEFAULT 'active',
        joined_at VARCHAR(32) NOT NULL DEFAULT '',
        ended_at VARCHAR(32) NOT NULL DEFAULT '',
        permissions_json JSON NULL,
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_em_entity_user_role (entity_id, user_id, role_key),
        KEY idx_em_user_status (user_id, status),
        KEY idx_em_entity_role (entity_id, role_key),
        CONSTRAINT fk_em_entity FOREIGN KEY (entity_id) REFERENCES entities(id) ON DELETE CASCADE,
        CONSTRAINT fk_em_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_em_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS inter_entity_records (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        source_entity_id BIGINT UNSIGNED NOT NULL,
        target_entity_id BIGINT UNSIGNED NOT NULL,
        record_type ENUM('founding_support','donation','in_kind','service_agreement','joint_project','resource_sharing') NOT NULL DEFAULT 'founding_support',
        title VARCHAR(255) NOT NULL,
        description TEXT NULL,
        amount DOUBLE NOT NULL DEFAULT 0,
        currency VARCHAR(16) NOT NULL DEFAULT 'TRY',
        record_date VARCHAR(32) NOT NULL DEFAULT '',
        status ENUM('planned','approved','completed','cancelled') NOT NULL DEFAULT 'planned',
        reference_no VARCHAR(80) NOT NULL DEFAULT '',
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_ier_src FOREIGN KEY (source_entity_id) REFERENCES entities(id) ON DELETE CASCADE,
        CONSTRAINT fk_ier_tgt FOREIGN KEY (target_entity_id) REFERENCES entities(id) ON DELETE CASCADE,
        CONSTRAINT fk_ier_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS parantez_founding_items (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        category ENUM('document','legal_review','official_filing','founder_prep','governance') NOT NULL DEFAULT 'document',
        title VARCHAR(255) NOT NULL,
        description TEXT NULL,
        status ENUM('pending','in_progress','review','completed','blocked') NOT NULL DEFAULT 'pending',
        owner_name VARCHAR(160) NOT NULL DEFAULT '',
        due_date VARCHAR(32) NOT NULL DEFAULT '',
        document_url VARCHAR(512) NOT NULL DEFAULT '',
        legal_note TEXT NULL,
        sort_order INT NOT NULL DEFAULT 10,
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_pfi_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS parantez_members (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NULL,
        full_name VARCHAR(160) NOT NULL,
        email VARCHAR(190) NOT NULL DEFAULT '',
        phone VARCHAR(40) NOT NULL DEFAULT '',
        member_type ENUM('candidate','founding','active','resigned') NOT NULL DEFAULT 'candidate',
        organ_role VARCHAR(120) NOT NULL DEFAULT '',
        application_date VARCHAR(32) NOT NULL DEFAULT '',
        decision_date VARCHAR(32) NOT NULL DEFAULT '',
        decision_no VARCHAR(64) NOT NULL DEFAULT '',
        notes TEXT NULL,
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_pm_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_pm_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS parantez_organs_meetings (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        organ_type ENUM('genel_kurul','yonetim_kurulu','denetim_kurulu','komisyon') NOT NULL DEFAULT 'yonetim_kurulu',
        title VARCHAR(255) NOT NULL,
        meeting_date VARCHAR(32) NOT NULL DEFAULT '',
        status ENUM('planned','completed','cancelled') NOT NULL DEFAULT 'planned',
        agenda_text TEXT NULL,
        minutes_text TEXT NULL,
        decisions_json JSON NULL,
        attendees_json JSON NULL,
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_pom_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS parantez_bylaw_versions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        version_label VARCHAR(64) NOT NULL,
        status ENUM('draft','legal_review','approved','filed') NOT NULL DEFAULT 'draft',
        summary TEXT NULL,
        content_text LONGTEXT NULL,
        legal_review_notes TEXT NULL,
        document_url VARCHAR(512) NOT NULL DEFAULT '',
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_pbv_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS parantez_finances (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        entry_type ENUM('income','expense','dues','donation','in_kind','founding_support') NOT NULL DEFAULT 'income',
        category VARCHAR(120) NOT NULL DEFAULT '',
        title VARCHAR(255) NOT NULL,
        amount DOUBLE NOT NULL DEFAULT 0,
        currency VARCHAR(16) NOT NULL DEFAULT 'TRY',
        entry_date VARCHAR(32) NOT NULL DEFAULT '',
        counterparty VARCHAR(190) NOT NULL DEFAULT '',
        inter_entity_record_id BIGINT UNSIGNED NULL,
        receipt_ref VARCHAR(120) NOT NULL DEFAULT '',
        notes TEXT NULL,
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_pf_ier FOREIGN KEY (inter_entity_record_id) REFERENCES inter_entity_records(id) ON DELETE SET NULL,
        CONSTRAINT fk_pf_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS venture_canvas_blocks (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        entity_id BIGINT UNSIGNED NOT NULL,
        block_key ENUM('key_partners','key_activities','key_resources','value_propositions','customer_relationships','channels','customer_segments','cost_structure','revenue_streams') NOT NULL,
        cards_json JSON NULL,
        updated_by BIGINT UNSIGNED NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_vcb_entity_block (entity_id, block_key),
        CONSTRAINT fk_vcb_entity FOREIGN KEY (entity_id) REFERENCES entities(id) ON DELETE CASCADE,
        CONSTRAINT fk_vcb_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS venture_milestones (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        entity_id BIGINT UNSIGNED NOT NULL,
        title VARCHAR(255) NOT NULL,
        milestone_type ENUM('roadmap','partnership','meeting','risk','decision') NOT NULL DEFAULT 'roadmap',
        status ENUM('planned','in_progress','completed','blocked') NOT NULL DEFAULT 'planned',
        owner_name VARCHAR(160) NOT NULL DEFAULT '',
        target_date VARCHAR(32) NOT NULL DEFAULT '',
        details TEXT NULL,
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_vm_entity FOREIGN KEY (entity_id) REFERENCES entities(id) ON DELETE CASCADE,
        CONSTRAINT fk_vm_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS venture_investors (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        entity_id BIGINT UNSIGNED NOT NULL,
        name VARCHAR(200) NOT NULL,
        investor_type ENUM('angel','vc','grant','corporate','strategic') NOT NULL DEFAULT 'angel',
        stage ENUM('research','contacted','meeting','due_diligence','committed','passed') NOT NULL DEFAULT 'research',
        contact_info VARCHAR(255) NOT NULL DEFAULT '',
        deck_url VARCHAR(512) NOT NULL DEFAULT '',
        ticket_estimate VARCHAR(80) NOT NULL DEFAULT '',
        notes TEXT NULL,
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_vi_entity FOREIGN KEY (entity_id) REFERENCES entities(id) ON DELETE CASCADE,
        CONSTRAINT fk_vi_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS venture_finances (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        entity_id BIGINT UNSIGNED NOT NULL,
        entry_type ENUM('revenue','expense','grant','investment','inter_entity') NOT NULL DEFAULT 'expense',
        category VARCHAR(120) NOT NULL DEFAULT '',
        title VARCHAR(255) NOT NULL,
        amount DOUBLE NOT NULL DEFAULT 0,
        currency VARCHAR(16) NOT NULL DEFAULT 'TRY',
        entry_date VARCHAR(32) NOT NULL DEFAULT '',
        notes TEXT NULL,
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_vf_entity FOREIGN KEY (entity_id) REFERENCES entities(id) ON DELETE CASCADE,
        CONSTRAINT fk_vf_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS legal_cases (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        legal_scope ENUM('parantez_legal','cmp_legal') NOT NULL,
        entity_id BIGINT UNSIGNED NULL,
        category ENUM('founding','bylaws','contract','partnership','artist_agreement','event_permit','ip_rights','compliance','general') NOT NULL DEFAULT 'general',
        title VARCHAR(255) NOT NULL,
        status ENUM('open','in_review','awaiting_info','approved','closed') NOT NULL DEFAULT 'open',
        priority ENUM('low','normal','high','critical') NOT NULL DEFAULT 'normal',
        counsel_notes TEXT NULL,
        client_notes TEXT NULL,
        document_url VARCHAR(512) NOT NULL DEFAULT '',
        due_date VARCHAR(32) NOT NULL DEFAULT '',
        assigned_user_id BIGINT UNSIGNED NULL,
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_legal_scope_status (legal_scope, status),
        CONSTRAINT fk_lc_entity FOREIGN KEY (entity_id) REFERENCES entities(id) ON DELETE SET NULL,
        CONSTRAINT fk_lc_assigned FOREIGN KEY (assigned_user_id) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_lc_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS executive_directives (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        raw_text TEXT NULL,
        detected_kind ENUM('directive','task','note','idea','reminder','event','meeting','decision_proposal') NOT NULL DEFAULT 'directive',
        title VARCHAR(255) NOT NULL,
        entity_slug VARCHAR(64) NOT NULL DEFAULT 'cmp',
        unit_id BIGINT UNSIGNED NULL,
        target_user_id BIGINT UNSIGNED NULL,
        related_person_name VARCHAR(160) NOT NULL DEFAULT '',
        expected_output TEXT NULL,
        priority ENUM('low','normal','high','critical') NOT NULL DEFAULT 'normal',
        status ENUM('new','triaged','in_progress','delegated','escalated_to_founder','resolved') NOT NULL DEFAULT 'new',
        sg_notes TEXT NULL,
        founder_escalation_note TEXT NULL,
        linked_task_id BIGINT UNSIGNED NULL,
        follow_up_date VARCHAR(32) NOT NULL DEFAULT '',
        ai_source VARCHAR(40) NOT NULL DEFAULT 'deterministic',
        ai_confidence DOUBLE NOT NULL DEFAULT 0,
        created_by BIGINT UNSIGNED NULL,
        updated_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_exec_dir_status (status, priority),
        CONSTRAINT fk_ed_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_ed_target FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_ed_task FOREIGN KEY (linked_task_id) REFERENCES tasks(id) ON DELETE SET NULL,
        CONSTRAINT fk_ed_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_ed_updated FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS quick_capture_items (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        item_kind ENUM('note','idea','reminder','decision_proposal') NOT NULL DEFAULT 'note',
        title VARCHAR(255) NOT NULL,
        body_text TEXT NULL,
        entity_slug VARCHAR(64) NOT NULL DEFAULT 'cmp',
        unit_id BIGINT UNSIGNED NULL,
        due_date VARCHAR(32) NOT NULL DEFAULT '',
        status ENUM('open','done','archived') NOT NULL DEFAULT 'open',
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_qci_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_qci_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS mailbox_accounts (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        mailbox_email VARCHAR(190) NOT NULL,
        display_name VARCHAR(160) NOT NULL DEFAULT '',
        unit_id BIGINT UNSIGNED NULL,
        owner_user_id BIGINT UNSIGNED NULL,
        imap_host VARCHAR(190) NOT NULL DEFAULT '',
        imap_port INT NOT NULL DEFAULT 993,
        smtp_host VARCHAR(190) NOT NULL DEFAULT '',
        smtp_port INT NOT NULL DEFAULT 465,
        username VARCHAR(190) NOT NULL DEFAULT '',
        password_encrypted TEXT NULL,
        connection_status ENUM('unconfigured','configured','verified','error') NOT NULL DEFAULT 'unconfigured',
        last_tested_at VARCHAR(40) NOT NULL DEFAULT '',
        last_test_error TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_ma_email (mailbox_email),
        CONSTRAINT fk_ma_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_ma_owner FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS mailbox_delegations (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        mailbox_email VARCHAR(190) NOT NULL,
        delegate_user_id BIGINT UNSIGNED NOT NULL,
        can_read TINYINT(1) NOT NULL DEFAULT 1,
        can_draft TINYINT(1) NOT NULL DEFAULT 1,
        can_send TINYINT(1) NOT NULL DEFAULT 0,
        granted_by BIGINT UNSIGNED NULL,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_md_email_user (mailbox_email, delegate_user_id),
        CONSTRAINT fk_md_delegate FOREIGN KEY (delegate_user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_md_granted FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `ALTER TABLE tasks ADD COLUMN estimated_hours DOUBLE NOT NULL DEFAULT 2`,
      `ALTER TABLE comm_content_items ADD COLUMN target_audience VARCHAR(200) NOT NULL DEFAULT ''`,
      `ALTER TABLE comm_content_items ADD COLUMN content_format VARCHAR(80) NOT NULL DEFAULT ''`,
      `ALTER TABLE comm_content_items ADD COLUMN crew_json JSON NULL`,
      `ALTER TABLE comm_content_items ADD COLUMN shoot_date VARCHAR(32) NOT NULL DEFAULT ''`,
      `ALTER TABLE comm_content_items ADD COLUMN shoot_time VARCHAR(32) NOT NULL DEFAULT ''`,
      `ALTER TABLE comm_content_items ADD COLUMN shoot_location VARCHAR(255) NOT NULL DEFAULT ''`,
      `ALTER TABLE comm_content_items ADD COLUMN equipment_json JSON NULL`,
      `ALTER TABLE comm_content_items ADD COLUMN script_text TEXT NULL`,
      `ALTER TABLE comm_content_items ADD COLUMN drive_folder_url VARCHAR(512) NOT NULL DEFAULT ''`,
      `ALTER TABLE comm_content_items ADD COLUMN versions_json JSON NULL`,
      `ALTER TABLE comm_content_items ADD COLUMN publish_url VARCHAR(512) NOT NULL DEFAULT ''`,
      `ALTER TABLE comm_content_items ADD COLUMN metrics_json JSON NULL`,
      `ALTER TABLE events ADD COLUMN technical_rider_json JSON NULL`,
      `ALTER TABLE events ADD COLUMN rider_share_token VARCHAR(96) NOT NULL DEFAULT ''`,
    ],
  },
  {
    version: '015_v410_ux_operations_redesign',
    description:
      'CMP OS v4.1.0: OyunEkipman.com naming fix, unit operational status for CMP Pulse, extended task workflow & feedback chain, unit opportunities & controlled interest requests, SG operational reports, and non-blocking Quick Capture idempotency/AI enrichment fields',
    statements: [
      `UPDATE entities SET name = 'OyunEkipman.com' WHERE slug = 'oyunekipman'`,
      `ALTER TABLE units ADD COLUMN operational_status VARCHAR(40) NOT NULL DEFAULT 'planning'`,
      `ALTER TABLE units ADD COLUMN operational_status_note VARCHAR(280) NOT NULL DEFAULT ''`,
      `ALTER TABLE units ADD COLUMN operational_status_updated_by BIGINT UNSIGNED NULL`,
      `ALTER TABLE units ADD COLUMN operational_status_updated_at VARCHAR(40) NOT NULL DEFAULT ''`,
      `ALTER TABLE units ADD CONSTRAINT fk_units_op_status_by FOREIGN KEY (operational_status_updated_by) REFERENCES users(id) ON DELETE SET NULL`,
      `ALTER TABLE tasks ADD COLUMN workflow_stage VARCHAR(40) NOT NULL DEFAULT 'assigned'`,
      `ALTER TABLE tasks ADD COLUMN source_role VARCHAR(40) NOT NULL DEFAULT ''`,
      `ALTER TABLE tasks ADD COLUMN delegated_by BIGINT UNSIGNED NULL`,
      `ALTER TABLE tasks ADD COLUMN feedback_requested_at VARCHAR(40) NOT NULL DEFAULT ''`,
      `ALTER TABLE tasks ADD COLUMN feedback_request_note TEXT NULL`,
      `ALTER TABLE tasks ADD COLUMN feedback_submitted_at VARCHAR(40) NOT NULL DEFAULT ''`,
      `ALTER TABLE tasks ADD COLUMN feedback_response TEXT NULL`,
      `ALTER TABLE tasks ADD COLUMN entity_slug VARCHAR(64) NOT NULL DEFAULT 'cmp'`,
      `ALTER TABLE tasks ADD COLUMN visibility_scope VARCHAR(32) NOT NULL DEFAULT 'team'`,
      `ALTER TABLE tasks ADD CONSTRAINT fk_tasks_delegated_by FOREIGN KEY (delegated_by) REFERENCES users(id) ON DELETE SET NULL`,
      `ALTER TABLE executive_directives ADD COLUMN idempotency_key VARCHAR(96) NULL`,
      `ALTER TABLE executive_directives ADD COLUMN ai_status VARCHAR(32) NOT NULL DEFAULT 'skipped'`,
      `ALTER TABLE executive_directives ADD COLUMN ai_suggestions_json JSON NULL`,
      `ALTER TABLE executive_directives ADD COLUMN attachment_url VARCHAR(512) NOT NULL DEFAULT ''`,
      `ALTER TABLE executive_directives ADD INDEX idx_exec_dir_idem (idempotency_key)`,
      `ALTER TABLE quick_capture_items ADD COLUMN idempotency_key VARCHAR(96) NULL`,
      `ALTER TABLE quick_capture_items ADD COLUMN ai_status VARCHAR(32) NOT NULL DEFAULT 'skipped'`,
      `ALTER TABLE quick_capture_items ADD COLUMN ai_suggestions_json JSON NULL`,
      `ALTER TABLE quick_capture_items ADD COLUMN attachment_url VARCHAR(512) NOT NULL DEFAULT ''`,
      `ALTER TABLE quick_capture_items ADD INDEX idx_qci_idem (idempotency_key)`,
      `CREATE TABLE IF NOT EXISTS unit_opportunities (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        unit_id BIGINT UNSIGNED NULL,
        entity_slug VARCHAR(64) NOT NULL DEFAULT 'cmp',
        title VARCHAR(255) NOT NULL,
        description TEXT NULL,
        slots_needed INT NOT NULL DEFAULT 1,
        status ENUM('open','filled','closed') NOT NULL DEFAULT 'open',
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_uo_status (status, unit_id),
        CONSTRAINT fk_uo_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
        CONSTRAINT fk_uo_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS opportunity_interests (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        opportunity_id BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        note TEXT NULL,
        status ENUM('pending','accepted','declined') NOT NULL DEFAULT 'pending',
        reviewed_by BIGINT UNSIGNED NULL,
        reviewed_at VARCHAR(40) NOT NULL DEFAULT '',
        linked_task_id BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_oi_opp_user (opportunity_id, user_id),
        CONSTRAINT fk_oi_opp FOREIGN KEY (opportunity_id) REFERENCES unit_opportunities(id) ON DELETE CASCADE,
        CONSTRAINT fk_oi_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_oi_reviewed FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_oi_task FOREIGN KEY (linked_task_id) REFERENCES tasks(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS operational_reports (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        period_type ENUM('daily','weekly','monthly') NOT NULL DEFAULT 'weekly',
        title VARCHAR(255) NOT NULL,
        summary_text TEXT NULL,
        metrics_json JSON NULL,
        ai_summary TEXT NULL,
        sent_to_founder TINYINT(1) NOT NULL DEFAULT 0,
        sent_at VARCHAR(40) NOT NULL DEFAULT '',
        created_by BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_or_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `INSERT IGNORE INTO entity_memberships (entity_id, user_id, role_key, title, status, joined_at)
       SELECT e.id, u.id, 'operations', 'Girişim Koordinasyonu', 'active', DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%d')
       FROM entities e
       JOIN users u ON u.global_role = 'secretary_general' AND u.is_active = 1
       WHERE e.slug IN ('sanatsahnede', 'oyunekipman')`,
    ],
  },
];

async function mysqlColumnExists(client: DbClient, tableName: string, columnName: string): Promise<boolean> {
  const row = await client.get<{ c: number }>(
    `SELECT COUNT(*) AS c
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tableName, columnName],
  );
  return Number(row?.c || 0) > 0;
}

async function mysqlIndexExists(client: DbClient, tableName: string, indexName: string): Promise<boolean> {
  const row = await client.get<{ c: number }>(
    `SELECT COUNT(*) AS c
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [tableName, indexName],
  );
  return Number(row?.c || 0) > 0;
}

async function mysqlConstraintExists(client: DbClient, tableName: string, constraintName: string): Promise<boolean> {
  const row = await client.get<{ c: number }>(
    `SELECT COUNT(*) AS c
     FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?`,
    [tableName, constraintName],
  );
  return Number(row?.c || 0) > 0;
}

export async function runMysqlMigrations(client: DbClient): Promise<{ applied: string[]; skipped: string[] }> {
  await client.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      version VARCHAR(160) NOT NULL,
      description VARCHAR(512) NOT NULL DEFAULT '',
      applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_sm_version (version)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  const rows = await client.query<{ version: string }>('SELECT version FROM schema_migrations');
  const alreadyApplied = new Set(rows.map((r) => r.version));

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const mig of MYSQL_MIGRATIONS) {
    if (alreadyApplied.has(mig.version)) {
      skipped.push(mig.version);
      continue;
    }
    for (const stmt of mig.statements) {
      const addColMatch = stmt.match(/^\s*ALTER\s+TABLE\s+`?(\w+)`?\s+ADD\s+COLUMN\s+`?(\w+)`?/i);
      if (addColMatch) {
        const [, tableName, columnName] = addColMatch;
        if (await mysqlColumnExists(client, tableName, columnName)) {
          continue;
        }
      }
      const addIdxMatch = stmt.match(/^\s*ALTER\s+TABLE\s+`?(\w+)`?\s+ADD\s+(?:INDEX|KEY)\s+`?(\w+)`?/i);
      if (addIdxMatch) {
        const [, tableName, indexName] = addIdxMatch;
        if (await mysqlIndexExists(client, tableName, indexName)) {
          continue;
        }
      }
      const dropIdxMatch = stmt.match(/^\s*ALTER\s+TABLE\s+`?(\w+)`?\s+DROP\s+(?:INDEX|KEY)\s+`?(\w+)`?/i);
      if (dropIdxMatch) {
        const [, tableName, indexName] = dropIdxMatch;
        if (!(await mysqlIndexExists(client, tableName, indexName))) {
          continue;
        }
      }
      const addFkMatch = stmt.match(/^\s*ALTER\s+TABLE\s+`?(\w+)`?\s+ADD\s+CONSTRAINT\s+`?(\w+)`?/i);
      if (addFkMatch) {
        const [, tableName, constraintName] = addFkMatch;
        if (await mysqlConstraintExists(client, tableName, constraintName)) {
          continue;
        }
      }
      await client.exec(stmt);
    }
    await client.run(
      'INSERT IGNORE INTO schema_migrations (version, description) VALUES (?, ?)',
      [mig.version, mig.description],
    );
    applied.push(mig.version);
  }

  return { applied, skipped };
}
