import crypto from 'node:crypto';
import type { Router } from 'express';
import QRCode from 'qrcode';
import {
  canAccessDocument,
  canAccessHrRecords,
  canAccessMeeting,
  canAccessResolution,
  canAccessUnitWorkspace,
  isArtisticCoordinator,
  isExecutive,
} from '../../domain/authorization.ts';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { requireAuth, requireInternalUser, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import { resolveConfinedFilePath, saveBase64File } from '../storage/fileStore.ts';
import { safeJsonParse } from '../security.ts';

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function createInstitutionalSystemsRouter(): Router {
  const router = createAsyncRouter();

  // ==========================================================================
  // 1. CMP MEMBER HUB (Privacy-aware member profiles, orientation, skills)
  // ==========================================================================
  router.get('/members/hub', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const canSeeOfficerPhone = isExecutive(authz.actor) || canAccessHrRecords(authz);

    const users = await dbClient.query<any>(
      `SELECT u.id, u.email, u.full_name, u.global_role, u.title, u.phone, u.skills_json, u.is_active, u.created_at,
              p.bio, p.about_me, p.education, p.hobbies, p.avatar_url, p.portfolio_links_json,
              p.artistic_specialties_json, p.instruments_json, p.work_areas_json,
              p.availability_note, p.certificates_json, p.orientation_steps_json, p.phone_visibility
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE u.is_active = 1
       ORDER BY u.full_name ASC`,
    );

    const memberships = await dbClient.query<{ user_id: number; unit_id: number; unit_name: string; unit_slug: string }>(
      `SELECT m.user_id, u.id AS unit_id, u.name AS unit_name, u.slug AS unit_slug
       FROM unit_memberships m
       JOIN units u ON u.id = m.unit_id
       WHERE m.is_active = 1`,
    );
    const coordinators = await dbClient.query<{ user_id: number; unit_id: number; unit_name: string }>(
      `SELECT c.user_id, u.id AS unit_id, u.name AS unit_name
       FROM active_unit_coordinators c
       JOIN units u ON u.id = c.unit_id`,
    );
    const responsibles = await dbClient.query<{ user_id: number; unit_id: number; unit_name: string }>(
      `SELECT r.user_id, u.id AS unit_id, u.name AS unit_name
       FROM active_unit_responsibles r
       JOIN units u ON u.id = r.unit_id`,
    );
    const badges = await dbClient.query<{ user_id: number; name: string; category: string }>(
      `SELECT ub.user_id, b.name, b.category
       FROM user_badges ub
       JOIN badges b ON b.id = ub.badge_id`,
    );
    const taskCounts = await dbClient.query<{ assignee_id: number; completed_count: number; open_count: number }>(
      `SELECT assignee_id,
              SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_count,
              SUM(CASE WHEN status NOT IN ('completed','cancelled') THEN 1 ELSE 0 END) AS open_count
       FROM tasks
       WHERE assignee_id IS NOT NULL
       GROUP BY assignee_id`,
    );

    const taskMap = new Map(taskCounts.map((t) => [Number(t.assignee_id), t]));

    const members = users.map((u) => {
      const uid = Number(u.id);
      const isSelf = uid === req.user!.id;
      const phoneVis = u.phone_visibility || 'officers';
      const showPhone =
        isSelf || phoneVis === 'organization' || (phoneVis === 'officers' && canSeeOfficerPhone);
      const showEmail = isSelf || canSeeOfficerPhone;
      const tc = taskMap.get(uid);

      return {
        id: uid,
        fullName: u.full_name,
        email: showEmail ? u.email : '',
        phone: showPhone ? u.phone : '',
        phoneVisibility: phoneVis,
        globalRole: u.global_role,
        title: u.title,
        skills: safeJsonParse<string[]>(u.skills_json, []),
        bio: u.bio || '',
        aboutMe: u.about_me || '',
        education: u.education || '',
        hobbies: u.hobbies || '',
        avatarUrl: u.avatar_url || '',
        portfolioLinks: safeJsonParse<string[]>(u.portfolio_links_json, []),
        artisticSpecialties: safeJsonParse<string[]>(u.artistic_specialties_json, []),
        instruments: safeJsonParse<string[]>(u.instruments_json, []),
        workAreas: safeJsonParse<string[]>(u.work_areas_json, []),
        availabilityNote: u.availability_note || '',
        certificates: safeJsonParse<string[]>(u.certificates_json, []),
        orientationSteps: isSelf || canSeeOfficerPhone
          ? safeJsonParse<{ label: string; done: boolean }[]>(u.orientation_steps_json, [])
          : [],
        units: memberships.filter((m) => Number(m.user_id) === uid).map((m) => m.unit_name),
        coordinatorOf: coordinators.filter((c) => Number(c.user_id) === uid).map((c) => c.unit_name),
        responsibleOf: responsibles.filter((r) => Number(r.user_id) === uid).map((r) => r.unit_name),
        badges: badges.filter((b) => Number(b.user_id) === uid).map((b) => b.name),
        completedTasks: Number(tc?.completed_count || 0),
        openTasks: Number(tc?.open_count || 0),
        createdAt: u.created_at,
      };
    });

    return res.json({ members });
  });

  router.get('/members/:id/profile', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const targetId = Number(req.params.id);
    const authz = req.authz!;
    const canSeeOfficerPhone = isExecutive(authz.actor) || canAccessHrRecords(authz);

    const u = await dbClient.get<any>(
      `SELECT u.id, u.email, u.full_name, u.global_role, u.title, u.phone, u.skills_json, u.is_active, u.created_at,
              p.bio, p.about_me, p.education, p.hobbies, p.avatar_url, p.portfolio_links_json,
              p.artistic_specialties_json, p.instruments_json, p.work_areas_json,
              p.availability_note, p.certificates_json, p.orientation_steps_json, p.phone_visibility
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE u.id = ? AND u.is_active = 1`,
      [targetId],
    );
    if (!u) return res.status(404).json({ error: 'Üye profili bulunamadı.' });

    const uid = Number(u.id);
    const isSelf = uid === req.user!.id;
    const phoneVis = u.phone_visibility || 'officers';
    const showPhone = isSelf || phoneVis === 'organization' || (phoneVis === 'officers' && canSeeOfficerPhone);
    const showEmail = isSelf || canSeeOfficerPhone;

    const units = await dbClient.query<{ id: number; name: string; slug: string }>(
      `SELECT un.id, un.name, un.slug FROM unit_memberships m JOIN units un ON un.id = m.unit_id WHERE m.user_id = ? AND m.is_active = 1`,
      [uid],
    );
    const coordinatorOf = await dbClient.query<{ name: string }>(
      `SELECT un.name FROM active_unit_coordinators c JOIN units un ON un.id = c.unit_id WHERE c.user_id = ?`,
      [uid],
    );
    const responsibleOf = await dbClient.query<{ name: string }>(
      `SELECT un.name FROM active_unit_responsibles r JOIN units un ON un.id = r.unit_id WHERE r.user_id = ?`,
      [uid],
    );
    const badges = await dbClient.query<{
      id: number;
      name: string;
      category: string;
      description: string;
      icon_name: string;
      color_hex: string;
      tier_style: string;
      reason: string;
      awarded_at: string;
      awarded_by_name: string | null;
    }>(
      `SELECT b.id, b.name, b.category, b.description,
              COALESCE(b.icon_name, 'award') AS icon_name,
              COALESCE(b.color_hex, '#004AC6') AS color_hex,
              COALESCE(b.tier_style, 'classic') AS tier_style,
              ub.reason, ub.awarded_at, aw.full_name AS awarded_by_name
       FROM user_badges ub
       JOIN badges b ON b.id = ub.badge_id
       LEFT JOIN users aw ON aw.id = ub.awarded_by
       WHERE ub.user_id = ?
       ORDER BY ub.awarded_at DESC`,
      [uid],
    );
    const tc = await dbClient.get<{ completed_count: number; open_count: number }>(
      `SELECT SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_count,
              SUM(CASE WHEN status NOT IN ('completed','cancelled') THEN 1 ELSE 0 END) AS open_count
       FROM tasks WHERE assignee_id = ?`,
      [uid],
    );

    return res.json({
      member: {
        id: uid,
        fullName: u.full_name,
        email: showEmail ? u.email : '',
        phone: showPhone ? u.phone : '',
        phoneVisibility: phoneVis,
        globalRole: u.global_role,
        title: u.title,
        skills: safeJsonParse<string[]>(u.skills_json, []),
        bio: u.bio || '',
        aboutMe: u.about_me || '',
        education: u.education || '',
        hobbies: u.hobbies || '',
        avatarUrl: u.avatar_url || '',
        portfolioLinks: safeJsonParse<string[]>(u.portfolio_links_json, []),
        artisticSpecialties: safeJsonParse<string[]>(u.artistic_specialties_json, []),
        instruments: safeJsonParse<string[]>(u.instruments_json, []),
        workAreas: safeJsonParse<string[]>(u.work_areas_json, []),
        availabilityNote: u.availability_note || '',
        certificates: safeJsonParse<string[]>(u.certificates_json, []),
        orientationSteps:
          isSelf || canSeeOfficerPhone
            ? safeJsonParse<{ label: string; done: boolean }[]>(u.orientation_steps_json, [])
            : [],
        units: units.map((x) => x.name),
        unitDetails: units,
        coordinatorOf: coordinatorOf.map((x) => x.name),
        responsibleOf: responsibleOf.map((x) => x.name),
        badges: badges.map((x) => x.name),
        badgeDetails: badges.map((x) => ({
          id: Number(x.id),
          name: x.name,
          category: x.category,
          description: x.description || '',
          iconName: x.icon_name || 'award',
          colorHex: x.color_hex || '#004AC6',
          tierStyle: x.tier_style || 'classic',
          reason: x.reason || '',
          awardedAt: x.awarded_at,
          awardedByName: x.awarded_by_name || 'ÇMP Yönetimi',
        })),
        completedTasks: Number(tc?.completed_count || 0),
        openTasks: Number(tc?.open_count || 0),
        createdAt: u.created_at,
      },
    });
  });

  router.put('/members/profile', requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const {
      bio = '',
      aboutMe = '',
      education = '',
      hobbies = '',
      avatarUrl = '',
      portfolioLinks = [],
      phone = '',
      skills = [],
      artisticSpecialties = [],
      instruments = [],
      workAreas = [],
      availabilityNote = '',
      certificates = [],
      orientationSteps,
      phoneVisibility = 'officers',
    } = req.body || {};

    const validVis = ['private', 'officers', 'organization'].includes(phoneVisibility)
      ? phoneVisibility
      : 'officers';

    await dbClient.run('UPDATE users SET phone = ?, skills_json = ? WHERE id = ?', [
      String(phone).trim(),
      JSON.stringify(Array.isArray(skills) ? skills : []),
      uid,
    ]);

    const existing = await dbClient.get<{ orientation_steps_json: string; notification_prefs_json: string }>(
      'SELECT orientation_steps_json, notification_prefs_json FROM user_profiles WHERE user_id = ?',
      [uid],
    );

    const stepsJson = Array.isArray(orientationSteps)
      ? JSON.stringify(orientationSteps)
      : existing?.orientation_steps_json || '[]';
    const notifJson = existing?.notification_prefs_json || '{}';

    if (existing) {
      await dbClient.run(
        `UPDATE user_profiles
         SET bio = ?, about_me = ?, education = ?, hobbies = ?, avatar_url = ?, portfolio_links_json = ?,
             artistic_specialties_json = ?, instruments_json = ?, work_areas_json = ?,
             availability_note = ?, certificates_json = ?, orientation_steps_json = ?, phone_visibility = ?, updated_at = ?
         WHERE user_id = ?`,
        [
          String(bio).trim(),
          String(aboutMe).trim(),
          String(education).trim(),
          String(hobbies).trim(),
          String(avatarUrl).trim(),
          JSON.stringify(Array.isArray(portfolioLinks) ? portfolioLinks : []),
          JSON.stringify(Array.isArray(artisticSpecialties) ? artisticSpecialties : []),
          JSON.stringify(Array.isArray(instruments) ? instruments : []),
          JSON.stringify(Array.isArray(workAreas) ? workAreas : []),
          String(availabilityNote).trim(),
          JSON.stringify(Array.isArray(certificates) ? certificates : []),
          stepsJson,
          validVis,
          utcNowSql(),
          uid,
        ],
      );
    } else {
      await dbClient.run(
        `INSERT INTO user_profiles
         (user_id, bio, about_me, education, hobbies, avatar_url, portfolio_links_json, artistic_specialties_json, instruments_json, work_areas_json, availability_note, certificates_json, orientation_steps_json, phone_visibility, notification_prefs_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          uid,
          String(bio).trim(),
          String(aboutMe).trim(),
          String(education).trim(),
          String(hobbies).trim(),
          String(avatarUrl).trim(),
          JSON.stringify(Array.isArray(portfolioLinks) ? portfolioLinks : []),
          JSON.stringify(Array.isArray(artisticSpecialties) ? artisticSpecialties : []),
          JSON.stringify(Array.isArray(instruments) ? instruments : []),
          JSON.stringify(Array.isArray(workAreas) ? workAreas : []),
          String(availabilityNote).trim(),
          JSON.stringify(Array.isArray(certificates) ? certificates : []),
          stepsJson,
          validVis,
          notifJson,
        ],
      );
    }

    await writeAuditLogAsync(req.user!, 'member.profile.updated', 'user_profile', uid, { phoneVisibility: validVis });
    return res.json({ ok: true });
  });

  // ==========================================================================
  // 2. CMP KNOWLEDGE BASE (Scoped, versioned institutional handbooks & guides)
  // ==========================================================================
  router.get('/knowledge', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const q = String(req.query.q || '').trim().toLowerCase();

    const rows = await dbClient.query<any>(
      `SELECT k.*, u.full_name AS author_name, un.name AS unit_name
       FROM knowledge_articles k
       JOIN users u ON u.id = k.author_id
       LEFT JOIN units un ON un.id = k.unit_id
       ORDER BY k.is_accessibility_guide DESC, k.updated_at DESC`,
    );

    const visible = rows
      .filter((r) =>
        canAccessDocument(authz, {
          accessLevel: r.scope,
          unitId: r.unit_id ? Number(r.unit_id) : null,
          uploadedBy: Number(r.author_id),
        }),
      )
      .filter((r) => {
        if (!q) return true;
        return (
          String(r.title).toLowerCase().includes(q) ||
          String(r.category).toLowerCase().includes(q) ||
          String(r.content_md).toLowerCase().includes(q)
        );
      })
      .map((r) => ({
        id: Number(r.id),
        slug: r.slug,
        title: r.title,
        category: r.category,
        scope: r.scope,
        unitId: r.unit_id ? Number(r.unit_id) : null,
        unitName: r.unit_name || null,
        projectId: r.project_id ? Number(r.project_id) : null,
        eventId: r.event_id ? Number(r.event_id) : null,
        resolutionId: r.resolution_id ? Number(r.resolution_id) : null,
        meetingId: r.meeting_id ? Number(r.meeting_id) : null,
        linkedDocumentId: r.linked_document_id ? Number(r.linked_document_id) : null,
        googleDriveUrl: r.google_drive_url || '',
        contentMd: r.content_md,
        version: Number(r.version || 1),
        tags: safeJsonParse<string[]>(r.tags_json, []),
        isAccessibilityGuide: Boolean(r.is_accessibility_guide),
        authorName: r.author_name,
        updatedAt: r.updated_at,
      }));

    return res.json({ articles: visible });
  });

  // Stage 10B: Institutional Memory Index (links existing records without duplicating files)
  router.get('/knowledge/memory-index', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const isAdvisory = authz.actor.globalRole === 'advisory_board';
    const isExecUser = isExecutive(authz.actor);

    const [articles, docs, meetings, resolutions, projects, events] = await Promise.all([
      dbClient.query<any>(
        `SELECT k.id, k.title, k.category, k.scope, k.unit_id, k.author_id, k.project_id, k.event_id,
                k.resolution_id, k.meeting_id, k.linked_document_id, k.google_drive_url, k.updated_at,
                u.name AS unit_name
         FROM knowledge_articles k
         LEFT JOIN units u ON u.id = k.unit_id
         ORDER BY k.updated_at DESC LIMIT 80`,
      ),
      dbClient.query<any>(
        `SELECT d.id, d.title, d.category, d.access_level, d.unit_id, d.uploaded_by, d.google_drive_url, d.file_name, d.created_at
         FROM documents d ORDER BY d.created_at DESC LIMIT 60`,
      ),
      !isAdvisory
        ? dbClient.query<any>(
            `SELECT m.id, m.title, m.meeting_type, m.unit_id, m.scheduled_at, m.created_by, m.google_doc_url,
                    CASE WHEN TRIM(COALESCE(m.minutes_text, '')) <> '' THEN 1 ELSE 0 END AS has_minutes
             FROM board_meetings m ORDER BY m.scheduled_at DESC LIMIT 30`,
          )
        : Promise.resolve([]),
      !isAdvisory
        ? dbClient.query<any>(
            `SELECT r.id, r.ref_code, r.decision_text, r.status, r.execution_status, r.responsible_unit_id, r.responsible_user_id, r.created_at
             FROM board_resolutions r ORDER BY r.id DESC LIMIT 30`,
          )
        : Promise.resolve([]),
      !isAdvisory
        ? dbClient.query<any>(
            `SELECT p.id, p.code, p.title, p.status, p.unit_id, p.start_date, p.end_date, u.name AS unit_name
             FROM projects p LEFT JOIN units u ON u.id = p.unit_id ORDER BY p.id DESC LIMIT 30`,
          )
        : Promise.resolve([]),
      dbClient.query<any>(
        `SELECT e.id, e.title, e.event_type, e.status, e.event_date, e.venue, e.unit_id, u.name AS unit_name
         FROM events e LEFT JOIN units u ON u.id = e.unit_id ORDER BY e.event_date DESC LIMIT 30`,
      ),
    ]);

    const visibleArticles = articles.filter((a) =>
      canAccessDocument(authz, {
        accessLevel: a.scope,
        unitId: a.unit_id ? Number(a.unit_id) : null,
        uploadedBy: Number(a.author_id || 0),
      }),
    );

    const visibleDocs = docs.filter((d) =>
      canAccessDocument(authz, {
        accessLevel: d.access_level,
        unitId: d.unit_id ? Number(d.unit_id) : null,
        uploadedBy: Number(d.uploaded_by || 0),
      }),
    );

    const visibleMeetings = meetings.filter((m) =>
      canAccessMeeting(authz, {
        meetingType: m.meeting_type || 'unit',
        unitId: m.unit_id ? Number(m.unit_id) : null,
        createdBy: Number(m.created_by || 0),
      }),
    );

    const visibleResolutions = resolutions.filter((r) =>
      canAccessResolution(authz, {
        responsibleUnitId: r.responsible_unit_id ? Number(r.responsible_unit_id) : null,
        responsibleUserId: r.responsible_user_id ? Number(r.responsible_user_id) : null,
      }),
    );

    const visibleProjects = projects.filter(
      (p) => isExecUser || !p.unit_id || canAccessUnitWorkspace(authz, Number(p.unit_id)),
    );

    const visibleEvents = events.filter((e) => !isAdvisory || e.status !== 'draft');

    return res.json({
      counts: {
        articles: visibleArticles.length,
        documents: visibleDocs.length,
        meetings: visibleMeetings.length,
        resolutions: visibleResolutions.length,
        projects: visibleProjects.length,
        events: visibleEvents.length,
      },
      proceduresAndGuides: visibleArticles.map((a) => ({
        id: Number(a.id),
        title: a.title,
        category: a.category,
        scope: a.scope,
        unitName: a.unit_name || null,
        projectId: a.project_id ? Number(a.project_id) : null,
        eventId: a.event_id ? Number(a.event_id) : null,
        resolutionId: a.resolution_id ? Number(a.resolution_id) : null,
        meetingId: a.meeting_id ? Number(a.meeting_id) : null,
        linkedDocumentId: a.linked_document_id ? Number(a.linked_document_id) : null,
        googleDriveUrl: a.google_drive_url || '',
        updatedAt: a.updated_at,
      })),
      meetingMinutes: visibleMeetings.map((m) => ({
        id: Number(m.id),
        title: m.title,
        meetingType: m.meeting_type,
        scheduledAt: m.scheduled_at,
        hasMinutes: Boolean(m.has_minutes),
        googleDocUrl: m.google_doc_url || '',
        path: m.meeting_type === 'executive_board' ? '/secretariat' : '/calendar',
      })),
      keyResolutions: visibleResolutions.map((r) => ({
        id: Number(r.id),
        resolutionNo: r.ref_code,
        title: r.decision_text,
        status: r.status,
        executionStatus: r.execution_status,
        createdAt: r.created_at,
        path: '/secretariat',
      })),
      projectArchives: visibleProjects.map((p) => ({
        id: Number(p.id),
        code: p.code,
        title: p.title,
        status: p.status,
        unitName: p.unit_name || null,
        startDate: p.start_date,
        endDate: p.end_date,
        path: '/projects',
      })),
      eventHistories: visibleEvents.map((e) => ({
        id: Number(e.id),
        title: e.title,
        eventType: e.event_type,
        status: e.status,
        eventDate: e.event_date,
        venue: e.venue,
        unitName: e.unit_name || null,
        path: '/events',
      })),
      institutionalDocuments: visibleDocs.map((d) => ({
        id: Number(d.id),
        title: d.title,
        category: d.category,
        googleDriveUrl: d.google_drive_url || '',
        fileName: d.file_name || '',
        createdAt: d.created_at,
        path: '/documents',
      })),
    });
  });

  router.post('/knowledge', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const {
      title,
      category = 'Kurum Yönergesi',
      scope = 'organization',
      unitId = null,
      projectId = null,
      eventId = null,
      resolutionId = null,
      meetingId = null,
      linkedDocumentId = null,
      googleDriveUrl = '',
      contentMd = '',
      tags = [],
      isAccessibilityGuide = false,
    } = req.body || {};

    if (!title || String(title).trim().length < 3) {
      return res.status(400).json({ error: 'Bilgi tabanı başlığı en az 3 karakter olmalıdır.' });
    }

    const cleanDriveUrl = String(googleDriveUrl || '').trim();
    if (cleanDriveUrl && !/^https:\/\/.+/i.test(cleanDriveUrl)) {
      return res.status(400).json({ error: 'Google Drive bağlantısı geçerli bir HTTPS adresi olmalıdır.' });
    }

    const numericUnitId = unitId ? Number(unitId) : null;
    if (scope === 'executive' && !isExecutive(authz.actor)) {
      return res.status(403).json({ error: 'Yürütme Kurulu kapsamlı bilgi kaydı yalnızca üst yönetim tarafından oluşturulabilir.' });
    }
    if (scope === 'unit' && numericUnitId && !canAccessUnitWorkspace(authz, numericUnitId)) {
      return res.status(403).json({ error: 'Bu koordinatörlük için bilgi kaydı oluşturma yetkiniz yok.' });
    }

    const slug = `${slugify(String(title))}-${crypto.randomBytes(2).toString('hex')}`;
    const insert = await dbClient.run(
      `INSERT INTO knowledge_articles (slug, title, category, scope, unit_id, project_id, event_id, resolution_id, meeting_id, linked_document_id, google_drive_url, content_md, version, tags_json, is_accessibility_guide, author_id, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
      [
        slug,
        String(title).trim(),
        String(category).trim(),
        scope,
        numericUnitId,
        projectId ? Number(projectId) : null,
        eventId ? Number(eventId) : null,
        resolutionId ? Number(resolutionId) : null,
        meetingId ? Number(meetingId) : null,
        linkedDocumentId ? Number(linkedDocumentId) : null,
        cleanDriveUrl,
        String(contentMd),
        JSON.stringify(Array.isArray(tags) ? tags : []),
        isAccessibilityGuide ? 1 : 0,
        req.user!.id,
        req.user!.id,
      ],
    );

    await dbClient.run(
      `INSERT INTO knowledge_revisions (article_id, version, content_md, change_note, edited_by)
       VALUES (?, 1, ?, ?, ?)`,
      [insert.lastInsertRowid, String(contentMd), 'İlk sürüm oluşturuldu', req.user!.id],
    );

    await writeAuditLogAsync(req.user!, 'knowledge.created', 'knowledge_article', insert.lastInsertRowid, {
      title,
      scope,
      projectId: projectId ? Number(projectId) : null,
      eventId: eventId ? Number(eventId) : null,
      resolutionId: resolutionId ? Number(resolutionId) : null,
    });
    return res.status(201).json({ id: insert.lastInsertRowid, slug });
  });

  router.patch('/knowledge/:id', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>('SELECT * FROM knowledge_articles WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Bilgi kaydı bulunamadı.' });

    const canEdit =
      isExecutive(authz.actor) ||
      Number(existing.author_id) === req.user!.id ||
      (existing.unit_id && canAccessUnitWorkspace(authz, Number(existing.unit_id)));
    if (!canEdit) return res.status(403).json({ error: 'Bu bilgi kaydını düzenleme yetkiniz yok.' });

    const cleanDriveUrl =
      req.body?.googleDriveUrl !== undefined ? String(req.body.googleDriveUrl || '').trim() : existing.google_drive_url || '';
    if (cleanDriveUrl && !/^https:\/\/.+/i.test(cleanDriveUrl)) {
      return res.status(400).json({ error: 'Google Drive bağlantısı geçerli bir HTTPS adresi olmalıdır.' });
    }

    const nextVersion = Number(existing.version || 1) + 1;
    const nextTitle = req.body?.title ? String(req.body.title).trim() : existing.title;
    const nextContent = req.body?.contentMd !== undefined ? String(req.body.contentMd) : existing.content_md;
    const changeNote = String(req.body?.changeNote || `v${nextVersion} güncellendi`).trim();
    const nextProjectId = req.body?.projectId !== undefined ? (req.body.projectId ? Number(req.body.projectId) : null) : existing.project_id;
    const nextEventId = req.body?.eventId !== undefined ? (req.body.eventId ? Number(req.body.eventId) : null) : existing.event_id;
    const nextResolutionId = req.body?.resolutionId !== undefined ? (req.body.resolutionId ? Number(req.body.resolutionId) : null) : existing.resolution_id;
    const nextMeetingId = req.body?.meetingId !== undefined ? (req.body.meetingId ? Number(req.body.meetingId) : null) : existing.meeting_id;
    const nextLinkedDocId = req.body?.linkedDocumentId !== undefined ? (req.body.linkedDocumentId ? Number(req.body.linkedDocumentId) : null) : existing.linked_document_id;

    await dbClient.run(
      `UPDATE knowledge_articles
       SET title = ?, content_md = ?, version = ?, project_id = ?, event_id = ?, resolution_id = ?, meeting_id = ?, linked_document_id = ?, google_drive_url = ?, updated_by = ?, updated_at = ?
       WHERE id = ?`,
      [
        nextTitle,
        nextContent,
        nextVersion,
        nextProjectId,
        nextEventId,
        nextResolutionId,
        nextMeetingId,
        nextLinkedDocId,
        cleanDriveUrl,
        req.user!.id,
        utcNowSql(),
        id,
      ],
    );
    await dbClient.run(
      `INSERT INTO knowledge_revisions (article_id, version, content_md, change_note, edited_by) VALUES (?, ?, ?, ?, ?)`,
      [id, nextVersion, nextContent, changeNote, req.user!.id],
    );

    await writeAuditLogAsync(req.user!, 'knowledge.updated', 'knowledge_article', id, { version: nextVersion });
    return res.json({ ok: true, version: nextVersion });
  });

  router.get('/knowledge/meta', requireAuth, async (req: AuthedRequest, res) => {
    const categories = [
      'Kurum Yönergesi',
      'Yönetişim ve Yetki Rehberi',
      'Birim İşleyiş Rehberi',
      'Sanatsal Üretim ve Repertuvar',
      'Etkinlik ve Konser Operasyonu',
      'Erişilebilirlik ve Braille Standartları',
      'Proje, Fon ve Hibe Kılavuzu',
      'İletişim, Basın ve Marka Rehberi',
      'Gönüllü ve Üye Oryantasyonu',
      'Teknik, Güvenlik ve KVKK',
    ];
    const recentRows = await dbClient.query<any>(
      `SELECT kv.article_id AS articleId, kv.viewed_at AS viewedAt, ka.title, ka.category
       FROM knowledge_views kv
       JOIN knowledge_articles ka ON ka.id = kv.article_id
       WHERE kv.user_id = ?
       ORDER BY kv.viewed_at DESC LIMIT 8`,
      [req.user!.id],
    );
    const favRows = await dbClient.query<{ id: number; item_key: string }>(
      `SELECT id, item_key FROM user_favorites WHERE user_id = ? AND item_type = 'knowledge'`,
      [req.user!.id],
    );
    const recentlyViewed = recentRows.map((r: any) => ({
      id: Number(r.articleId),
      articleId: Number(r.articleId),
      title: r.title,
      category: r.category,
      viewedAt: r.viewedAt,
    }));
    const favorites = favRows
      .map((f) => ({ id: Number(f.id), entityId: Number(f.item_key) }))
      .filter((f) => Number.isFinite(f.entityId));
    return res.json({
      categories,
      recentViews: recentRows,
      recentlyViewed,
      favoriteArticleIds: favorites.map((f) => f.entityId),
      favorites,
    });
  });

  router.post('/knowledge/:id/view', requireAuth, async (req: AuthedRequest, res) => {
    const articleId = Number(req.params.id);
    const existing = await dbClient.get<{ id: number }>(
      'SELECT id FROM knowledge_views WHERE user_id = ? AND article_id = ?',
      [req.user!.id, articleId],
    );
    if (existing) {
      await dbClient.run('UPDATE knowledge_views SET viewed_at = ? WHERE id = ?', [utcNowSql(), existing.id]);
    } else {
      await dbClient.run('INSERT INTO knowledge_views (user_id, article_id, viewed_at) VALUES (?, ?, ?)', [
        req.user!.id,
        articleId,
        utcNowSql(),
      ]);
    }
    return res.json({ ok: true });
  });

  router.delete('/knowledge/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>('SELECT author_id FROM knowledge_articles WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Bilgi kaydı bulunamadı.' });
    if (!isExecutive(req.authz!.actor) && Number(existing.author_id) !== req.user!.id) {
      return res.status(403).json({ error: 'Bu bilgi kaydını silme yetkiniz yok.' });
    }
    await dbClient.run('DELETE FROM knowledge_articles WHERE id = ?', [id]);
    await writeAuditLogAsync(req.user!, 'knowledge.deleted', 'knowledge_article', id, {});
    return res.json({ ok: true });
  });

  router.get('/knowledge/:id/revisions', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>('SELECT * FROM knowledge_articles WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Bilgi kaydı bulunamadı.' });
    if (
      !canAccessDocument(req.authz!, {
        accessLevel: existing.scope,
        unitId: existing.unit_id ? Number(existing.unit_id) : null,
        uploadedBy: Number(existing.author_id),
      })
    ) {
      return res.status(403).json({ error: 'Bu kaydın sürüm geçmişini görüntüleme yetkiniz yok.' });
    }
    const revisions = await dbClient.query<any>(
      `SELECT r.id, r.version, r.change_note, r.created_at, u.full_name AS editor_name
       FROM knowledge_revisions r
       JOIN users u ON u.id = r.edited_by
       WHERE r.article_id = ?
       ORDER BY r.version DESC`,
      [id],
    );
    return res.json({ revisions });
  });

  // ==========================================================================
  // 3. CMP RELATIONS (Institutional CRM & Interaction Tracking)
  // ==========================================================================
  router.get('/relations', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    if (authz.actor.globalRole === 'ensemble_only' || authz.actor.globalRole === 'external_collaborator') {
      return res.status(403).json({ error: 'Kurumsal İlişkiler (CRM) modülüne erişim yetkiniz bulunmamaktadır.' });
    }

    const contacts = await dbClient.query<any>(
      `SELECT c.*, u.name AS unit_name
       FROM crm_contacts c
       LEFT JOIN units u ON u.id = c.unit_id
       ORDER BY c.next_followup_at IS NULL, c.next_followup_at ASC, c.id DESC`,
    );

    const visible = contacts.filter(
      (c) => isExecutive(authz.actor) || !c.unit_id || canAccessUnitWorkspace(authz, Number(c.unit_id)),
    );

    const interactions = await dbClient.query<any>(
      `SELECT i.*, u.full_name AS logger_name
       FROM crm_interactions i
       JOIN users u ON u.id = i.logged_by
       ORDER BY i.interaction_date DESC, i.id DESC`,
    );

    const byContact = new Map<number, any[]>();
    for (const inter of interactions) {
      const cid = Number(inter.contact_id);
      if (!byContact.has(cid)) byContact.set(cid, []);
      byContact.get(cid)!.push({
        id: Number(inter.id),
        interactionType: inter.interaction_type,
        summary: inter.summary,
        interactionDate: inter.interaction_date,
        loggerName: inter.logger_name,
      });
    }

    return res.json({
      contacts: visible.map((c) => ({
        id: Number(c.id),
        category: c.category,
        organizationName: c.organization_name,
        contactPerson: c.contact_person,
        email: c.email,
        phone: c.phone,
        city: c.city,
        unitId: c.unit_id ? Number(c.unit_id) : null,
        unitName: c.unit_name || null,
        linkedProjectCode: c.linked_project_code,
        status: c.status,
        lastContactAt: c.last_contact_at,
        nextFollowupAt: c.next_followup_at,
        notes: c.notes,
        interactions: byContact.get(Number(c.id)) || [],
      })),
    });
  });

  router.post('/relations', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    if (authz.actor.globalRole === 'ensemble_only' || authz.actor.globalRole === 'external_collaborator') {
      return res.status(403).json({ error: 'İlişki kaydı oluşturma yetkiniz bulunmamaktadır.' });
    }
    const {
      category = 'cultural_org',
      organizationName,
      contactPerson = '',
      email = '',
      phone = '',
      city = '',
      unitId = null,
      linkedProjectCode = '',
      status = 'active',
      nextFollowupAt = null,
      notes = '',
    } = req.body || {};

    if (!organizationName || String(organizationName).trim().length < 2) {
      return res.status(400).json({ error: 'Kurum veya kişi adı zorunludur.' });
    }

    const r = await dbClient.run(
      `INSERT INTO crm_contacts
       (category, organization_name, contact_person, email, phone, city, unit_id, linked_project_code, status, last_contact_at, next_followup_at, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        category,
        String(organizationName).trim(),
        String(contactPerson).trim(),
        String(email).trim(),
        String(phone).trim(),
        String(city).trim(),
        unitId ? Number(unitId) : null,
        String(linkedProjectCode).trim(),
        status,
        new Date().toISOString().slice(0, 10),
        nextFollowupAt || null,
        String(notes).trim(),
        req.user!.id,
      ],
    );
    await writeAuditLogAsync(req.user!, 'crm.contact.created', 'crm_contact', r.lastInsertRowid, { organizationName });
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.post('/relations/:id/interactions', requireAuth, async (req: AuthedRequest, res) => {
    const contactId = Number(req.params.id);
    const contact = await dbClient.get<any>('SELECT * FROM crm_contacts WHERE id = ?', [contactId]);
    if (!contact) return res.status(404).json({ error: 'İlişki kaydı bulunamadı.' });

    const { interactionType = 'note', summary, interactionDate, nextFollowupAt } = req.body || {};
    if (!summary || String(summary).trim().length < 2) {
      return res.status(400).json({ error: 'Görüşme özeti zorunludur.' });
    }
    const dateVal = interactionDate || new Date().toISOString().slice(0, 10);
    const r = await dbClient.run(
      `INSERT INTO crm_interactions (contact_id, interaction_type, summary, interaction_date, logged_by)
       VALUES (?, ?, ?, ?, ?)`,
      [contactId, interactionType, String(summary).trim(), dateVal, req.user!.id],
    );
    await dbClient.run(
      'UPDATE crm_contacts SET last_contact_at = ?, next_followup_at = COALESCE(?, next_followup_at) WHERE id = ?',
      [dateVal, nextFollowupAt || null, contactId],
    );
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  // ==========================================================================
  // 4. CMP IMPACT & ANALYTICS (100% Real DB Aggregations — Zero Fake Stats)
  // ==========================================================================
  router.get('/analytics/impact', requireAuth, async (req: AuthedRequest, res) => {
    const todayIso = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const activeUsers = await dbClient.get<{ c: number }>('SELECT COUNT(*) AS c FROM users WHERE is_active = 1');
    const tasksTotal = await dbClient.get<{ c: number }>('SELECT COUNT(*) AS c FROM tasks');
    const tasksCompleted = await dbClient.get<{ c: number }>("SELECT COUNT(*) AS c FROM tasks WHERE status = 'completed'");
    const tasksOverdue = await dbClient.get<{ c: number }>(
      "SELECT COUNT(*) AS c FROM tasks WHERE status NOT IN ('completed','cancelled') AND due_date IS NOT NULL AND due_date < ?",
      [todayIso],
    );
    const eventsRow = await dbClient.get<{ total_events: number; total_registered: number }>(
      'SELECT COUNT(*) AS total_events, COALESCE(SUM(registered_count), 0) AS total_registered FROM events',
    );
    const checkedInRow = await dbClient.get<{ c: number }>(
      'SELECT COUNT(*) AS c FROM event_attendees WHERE checked_in_at IS NOT NULL',
    );
    const projectsRow = await dbClient.get<{ total_projects: number; budget_total: number; budget_spent: number }>(
      'SELECT COUNT(*) AS total_projects, COALESCE(SUM(budget_total), 0) AS budget_total, COALESCE(SUM(budget_spent), 0) AS budget_spent FROM projects',
    );
    const accRow = await dbClient.get<{ total_items: number; done_items: number }>(
      'SELECT COUNT(*) AS total_items, COALESCE(SUM(CASE WHEN is_completed = 1 THEN 1 ELSE 0 END), 0) AS done_items FROM event_accessibility_items',
    );
    const openCallsRow = await dbClient.get<{ total_calls: number; total_subs: number }>(
      'SELECT COUNT(*) AS total_calls, COALESCE(SUM(submission_count), 0) AS total_subs FROM artistic_open_calls',
    );
    const publishedContent = await dbClient.get<{ c: number }>(
      "SELECT COUNT(*) AS c FROM comm_content_items WHERE stage = 'published'",
    );
    const kbGuides = await dbClient.get<{ c: number }>('SELECT COUNT(*) AS c FROM knowledge_articles');
    const unitBreakdown = await dbClient.query<any>(
      `SELECT u.id, u.slug, u.name,
              COUNT(t.id) AS total_tasks,
              SUM(CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END) AS completed_tasks,
              SUM(CASE WHEN t.status NOT IN ('completed','cancelled') AND t.due_date IS NOT NULL AND t.due_date < ? THEN 1 ELSE 0 END) AS overdue_tasks,
              (SELECT COUNT(*) FROM unit_memberships m WHERE m.unit_id = u.id AND m.is_active = 1) AS member_count
       FROM units u
       LEFT JOIN tasks t ON t.unit_id = u.id
       WHERE u.is_active = 1
       GROUP BY u.id, u.slug, u.name
       ORDER BY u.sort_order ASC`,
      [todayIso],
    );

    const isExecUser = isExecutive(req.authz!.actor);

    return res.json({
      generatedAt: new Date().toISOString(),
      summary: {
        activeMembers: Number(activeUsers?.c || 0),
        totalTasks: Number(tasksTotal?.c || 0),
        completedTasks: Number(tasksCompleted?.c || 0),
        overdueTasks: Number(tasksOverdue?.c || 0),
        totalEvents: Number(eventsRow?.total_events || 0),
        totalRegisteredAttendees: Number(eventsRow?.total_registered || 0),
        checkedInAttendees: Number(checkedInRow?.c || 0),
        totalProjects: Number(projectsRow?.total_projects || 0),
        budgetTotal: isExecUser ? Number(projectsRow?.budget_total || 0) : null,
        budgetSpent: isExecUser ? Number(projectsRow?.budget_spent || 0) : null,
        accessibilityTotalItems: Number(accRow?.total_items || 0),
        accessibilityCompletedItems: Number(accRow?.done_items || 0),
        openCallsCount: Number(openCallsRow?.total_calls || 0),
        openCallSubmissions: Number(openCallsRow?.total_subs || 0),
        publishedContentCount: Number(publishedContent?.c || 0),
        knowledgeArticlesCount: Number(kbGuides?.c || 0),
      },
      unitBreakdown: unitBreakdown.map((u) => ({
        unitId: Number(u.id),
        slug: u.slug,
        name: u.name.replace(' Koordinatörlüğü', ''),
        totalTasks: Number(u.total_tasks || 0),
        completedTasks: Number(u.completed_tasks || 0),
        overdueTasks: Number(u.overdue_tasks || 0),
        memberCount: Number(u.member_count || 0),
      })),
    });
  });

  // ==========================================================================
  // 5. CMP ASSET & RIGHTS MANAGER (Copyright, licensing & real file storage)
  // ==========================================================================
  router.get('/assets', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const rows = await dbClient.query<any>(
      `SELECT a.*, u.full_name AS uploader_name, un.name AS unit_name
       FROM media_assets a
       JOIN users u ON u.id = a.uploaded_by
       LEFT JOIN units un ON un.id = a.unit_id
       ORDER BY a.id DESC`,
    );

    const visible = rows
      .filter((r) =>
        canAccessDocument(authz, {
          accessLevel: r.scope,
          unitId: r.unit_id ? Number(r.unit_id) : null,
          uploadedBy: Number(r.uploaded_by),
        }),
      )
      .map((r) => ({
        id: Number(r.id),
        title: r.title,
        assetType: r.asset_type,
        copyrightHolder: r.copyright_holder,
        licenseType: r.license_type,
        usageScope: r.usage_scope,
        expiresAt: r.expires_at,
        version: r.version,
        scope: r.scope,
        unitId: r.unit_id ? Number(r.unit_id) : null,
        unitName: r.unit_name || null,
        relatedEntity: r.related_entity,
        fileName: r.file_name,
        mimeType: r.mime_type,
        fileSize: Number(r.file_size || 0),
        hasFile: Boolean(r.storage_key),
        uploaderName: r.uploader_name,
        createdAt: r.created_at,
      }));

    return res.json({ assets: visible });
  });

  router.post('/assets', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const {
      title,
      assetType = 'document',
      copyrightHolder = '',
      licenseType = 'Kurumsal Kullanım İzni',
      usageScope = 'ÇMP Arşiv & Dijital Yayın',
      expiresAt = null,
      version = 'v1.0',
      scope = 'organization',
      unitId = null,
      relatedEntity = '',
      file,
    } = req.body || {};

    if (!title || String(title).trim().length < 2) {
      return res.status(400).json({ error: 'Varlık başlığı zorunludur.' });
    }
    if (scope === 'executive' && !isExecutive(authz.actor)) {
      return res.status(403).json({ error: 'Yürütme kapsamlı varlık yükleme yetkiniz yok.' });
    }

    let fileName = '';
    let mimeType = '';
    let fileSize = 0;
    let storageKey = '';
    if (file?.base64Data && file?.fileName) {
      const saved = saveBase64File({
        category: 'documents',
        fileName: String(file.fileName),
        mimeType: String(file.mimeType || 'application/octet-stream'),
        contentBase64: String(file.base64Data),
      });
      fileName = saved.fileName;
      mimeType = saved.mimeType;
      fileSize = saved.fileSize;
      storageKey = saved.storageKey;
    }

    const r = await dbClient.run(
      `INSERT INTO media_assets
       (title, asset_type, copyright_holder, license_type, usage_scope, expires_at, version, scope, unit_id, related_entity, file_name, mime_type, file_size, storage_key, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(title).trim(),
        assetType,
        String(copyrightHolder).trim(),
        String(licenseType).trim(),
        String(usageScope).trim(),
        expiresAt || null,
        String(version).trim(),
        scope,
        unitId ? Number(unitId) : null,
        String(relatedEntity).trim(),
        fileName,
        mimeType,
        fileSize,
        storageKey,
        req.user!.id,
      ],
    );
    await writeAuditLogAsync(req.user!, 'asset.created', 'media_asset', r.lastInsertRowid, { title, licenseType });
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.get('/assets/:id/download', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const asset = await dbClient.get<any>('SELECT * FROM media_assets WHERE id = ?', [id]);
    if (!asset || !asset.storage_key) return res.status(404).json({ error: 'Dosya bulunamadı.' });
    if (
      !canAccessDocument(req.authz!, {
        accessLevel: asset.scope,
        unitId: asset.unit_id ? Number(asset.unit_id) : null,
        uploadedBy: Number(asset.uploaded_by),
      })
    ) {
      await writeAuditLogAsync(req.user!, 'asset.download.denied', 'media_asset', id, {});
      return res.status(403).json({ error: 'Bu varlığı indirme yetkiniz bulunmamaktadır.' });
    }
    const filePath = resolveConfinedFilePath(asset.storage_key);
    if (!filePath) return res.status(404).json({ error: 'Fiziksel dosya depoda bulunamadı.' });

    await writeAuditLogAsync(req.user!, 'asset.downloaded', 'media_asset', id, { fileName: asset.file_name });
    res.setHeader('Content-Type', asset.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(asset.file_name || 'asset')}"`);
    return res.sendFile(filePath);
  });

  // ==========================================================================
  // 6. CMP RESOURCE MANAGER (Equipment, instruments, halls & reservations)
  // ==========================================================================
  router.get('/resources', requireAuth, async (_req: AuthedRequest, res) => {
    const resources = await dbClient.query<any>(
      `SELECT r.*, u.full_name AS custodian_name
       FROM resources r
       LEFT JOIN users u ON u.id = r.custodian_id
       ORDER BY r.category ASC, r.name ASC`,
    );
    const reservations = await dbClient.query<any>(
      `SELECT rr.*, u.full_name AS reserver_name
       FROM resource_reservations rr
       JOIN users u ON u.id = rr.reserved_by
       ORDER BY rr.start_at DESC`,
    );
    const byRes = new Map<number, any[]>();
    for (const rv of reservations) {
      const rid = Number(rv.resource_id);
      if (!byRes.has(rid)) byRes.set(rid, []);
      byRes.get(rid)!.push({
        id: Number(rv.id),
        reservedBy: Number(rv.reserved_by),
        reserverName: rv.reserver_name,
        purpose: rv.purpose,
        startAt: rv.start_at,
        endAt: rv.end_at,
        status: rv.status,
        returnNote: rv.return_note,
      });
    }

    return res.json({
      resources: resources.map((r) => ({
        id: Number(r.id),
        code: r.code,
        name: r.name,
        category: r.category,
        location: r.location,
        conditionStatus: r.condition_status,
        custodianName: r.custodian_name || null,
        notes: r.notes,
        reservations: byRes.get(Number(r.id)) || [],
      })),
    });
  });

  router.post('/resources', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const canAdd =
      isExecutive(authz.actor) ||
      isArtisticCoordinator(authz) ||
      authz.snapshot.activeCoordinators.some((c) => c.userId === authz.actor.id);
    if (!canAdd) return res.status(403).json({ error: 'Yeni kaynak ekleme yetkisi yöneticiler ve birim koordinatörlerine aittir.' });

    const VALID_RESOURCE_CATEGORIES = new Set([
      'equipment',
      'instrument',
      'music_stand',
      'technical',
      'recorder',
      'hall',
      'rehearsal_room',
    ]);

    const { code, name, category = 'equipment', location = '', notes = '' } = req.body || {};
    if (!name || String(name).trim().length < 2) {
      return res.status(400).json({ error: 'Kaynak adı en az 2 karakter olmalıdır.' });
    }
    const rawCat = String(category || 'equipment').trim();
    const normalizedCategory = rawCat === 'score_kit' ? 'music_stand' : rawCat;
    if (!VALID_RESOURCE_CATEGORIES.has(normalizedCategory)) {
      return res.status(400).json({
        error: 'Geçersiz kaynak kategorisi. Desteklenen türler: ekipman, enstrüman, nota sehpası, teknik, kayıt cihazı, salon, prova odası.',
      });
    }

    const finalCode = code
      ? String(code).trim().toUpperCase()
      : `RES-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const duplicate = await dbClient.get<{ id: number }>('SELECT id FROM resources WHERE code = ?', [finalCode]);
    if (duplicate) {
      return res.status(409).json({ error: `"${finalCode}" kaynak kodu zaten kullanımda. Lütfen farklı bir kod girin.` });
    }

    const r = await dbClient.run(
      `INSERT INTO resources (code, name, category, location, condition_status, custodian_id, notes)
       VALUES (?, ?, ?, ?, 'available', ?, ?)`,
      [finalCode, String(name).trim(), normalizedCategory, String(location).trim(), req.user!.id, String(notes).trim()],
    );
    await writeAuditLogAsync(req.user!, 'resource.created', 'resource', r.lastInsertRowid, {
      code: finalCode,
      name,
      category: normalizedCategory,
    });
    return res.status(201).json({ id: r.lastInsertRowid, code: finalCode, category: normalizedCategory });
  });

  router.patch('/resources/:id', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const canEdit =
      isExecutive(authz.actor) ||
      isArtisticCoordinator(authz) ||
      authz.snapshot.activeCoordinators.some((c) => c.userId === authz.actor.id);
    if (!canEdit) return res.status(403).json({ error: 'Kaynak güncelleme yetkisi yöneticiler ve koordinatörlere aittir.' });

    const id = Number(req.params.id);
    const existing = await dbClient.get<any>('SELECT * FROM resources WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Kaynak bulunamadı.' });

    const { name, category, location, conditionStatus, notes } = req.body || {};
    const validCategories = ['equipment', 'instrument', 'music_stand', 'technical', 'recorder', 'hall', 'rehearsal_room'];
    const validConditions = ['available', 'reserved', 'checked_out', 'maintenance', 'damaged'];
    const nextCategory = category && validCategories.includes(String(category)) ? String(category) : null;
    const nextCond = conditionStatus && validConditions.includes(String(conditionStatus)) ? String(conditionStatus) : null;

    await dbClient.run(
      `UPDATE resources
       SET name = COALESCE(?, name),
           category = COALESCE(?, category),
           location = COALESCE(?, location),
           condition_status = COALESCE(?, condition_status),
           notes = COALESCE(?, notes)
       WHERE id = ?`,
      [
        name !== undefined ? String(name).trim() : null,
        nextCategory,
        location !== undefined ? String(location).trim() : null,
        nextCond,
        notes !== undefined ? String(notes).trim() : null,
        id,
      ],
    );
    await writeAuditLogAsync(req.user!, 'resource.updated', 'resource', id, { conditionStatus: nextCond });
    return res.json({ ok: true });
  });

  router.delete('/resources/:id', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    if (!isExecutive(authz.actor)) {
      return res.status(403).json({ error: 'Kaynak silme yetkisi yalnızca üst yönetime aittir.' });
    }
    const id = Number(req.params.id);
    await dbClient.run('DELETE FROM resources WHERE id = ?', [id]);
    await writeAuditLogAsync(req.user!, 'resource.deleted', 'resource', id, {});
    return res.json({ ok: true });
  });

  router.post('/resources/:id/reservations', requireAuth, async (req: AuthedRequest, res) => {
    const resourceId = Number(req.params.id);
    const { purpose, startAt, endAt } = req.body || {};
    if (!purpose || !startAt || !endAt) {
      return res.status(400).json({ error: 'Amaç, başlangıç ve bitiş zamanı zorunludur.' });
    }
    const resource = await dbClient.get<any>('SELECT * FROM resources WHERE id = ?', [resourceId]);
    if (!resource) return res.status(404).json({ error: 'Kaynak bulunamadı.' });
    if (resource.condition_status === 'maintenance' || resource.condition_status === 'damaged') {
      return res.status(409).json({ error: 'Bu kaynak bakım veya hasar durumunda olduğu için rezerve edilemez.' });
    }

    // Check overlapping active reservations
    const overlap = await dbClient.get<{ id: number }>(
      `SELECT id FROM resource_reservations
       WHERE resource_id = ? AND status IN ('reserved', 'checked_out')
         AND NOT (end_at <= ? OR start_at >= ?)`,
      [resourceId, startAt, endAt],
    );
    if (overlap) {
      return res.status(409).json({ error: 'Seçilen zaman aralığında başka bir aktif rezervasyon mevcut.' });
    }

    const r = await dbClient.run(
      `INSERT INTO resource_reservations (resource_id, reserved_by, purpose, start_at, end_at, status, return_note)
       VALUES (?, ?, ?, ?, ?, 'reserved', '')`,
      [resourceId, req.user!.id, String(purpose).trim(), String(startAt), String(endAt)],
    );
    await dbClient.run("UPDATE resources SET condition_status = 'reserved' WHERE id = ? AND condition_status = 'available'", [resourceId]);
    await writeAuditLogAsync(req.user!, 'resource.reserved', 'resource_reservation', r.lastInsertRowid, { resourceId, startAt, endAt });
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.patch('/resources/reservations/:id', requireAuth, async (req: AuthedRequest, res) => {
    const resId = Number(req.params.id);
    const { status, returnNote = '' } = req.body || {};
    if (!['checked_out', 'returned', 'cancelled'].includes(status)) {
      return res.status(400).json({ error: 'Geçersiz rezervasyon durumu.' });
    }
    const existing = await dbClient.get<any>('SELECT * FROM resource_reservations WHERE id = ?', [resId]);
    if (!existing) return res.status(404).json({ error: 'Rezervasyon bulunamadı.' });

    const allowed = isExecutive(req.authz!.actor) || Number(existing.reserved_by) === req.user!.id;
    if (!allowed) return res.status(403).json({ error: 'Bu rezervasyonu güncelleme yetkiniz yok.' });

    await dbClient.run(
      'UPDATE resource_reservations SET status = ?, return_note = ? WHERE id = ?',
      [status, String(returnNote).trim(), resId],
    );
    if (status === 'checked_out') {
      await dbClient.run("UPDATE resources SET condition_status = 'checked_out' WHERE id = ?", [existing.resource_id]);
    } else if (status === 'returned' || status === 'cancelled') {
      await dbClient.run("UPDATE resources SET condition_status = 'available' WHERE id = ?", [existing.resource_id]);
    }
    return res.json({ ok: true });
  });

  // ==========================================================================
  // 7. REAL EVENT QR CODE CHECK-IN SYSTEM
  // ==========================================================================
  router.get('/events/:id/attendees', requireAuth, async (req: AuthedRequest, res) => {
    const eventId = Number(req.params.id);
    const attendees = await dbClient.query<any>(
      'SELECT * FROM event_attendees WHERE event_id = ? ORDER BY id DESC',
      [eventId],
    );
    const withQr = await Promise.all(
      attendees.map(async (a) => ({
        id: Number(a.id),
        eventId: Number(a.event_id),
        fullName: a.full_name,
        email: a.email,
        accessibilityNeed: a.accessibility_need,
        checkinCode: a.checkin_code,
        checkedInAt: a.checked_in_at,
        qrDataUrl: await QRCode.toDataURL(a.checkin_code, { width: 140, margin: 1 }),
      })),
    );
    return res.json({ attendees: withQr });
  });

  router.post('/events/:id/attendees', requireAuth, async (req: AuthedRequest, res) => {
    const eventId = Number(req.params.id);
    const { fullName, email = '', accessibilityNeed = '' } = req.body || {};
    if (!fullName || String(fullName).trim().length < 2) {
      return res.status(400).json({ error: 'Katılımcı adı soyadı zorunludur.' });
    }
    const ev = await dbClient.get<any>('SELECT id FROM events WHERE id = ?', [eventId]);
    if (!ev) return res.status(404).json({ error: 'Etkinlik bulunamadı.' });

    const checkinCode = `CMP-EV${eventId}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const r = await dbClient.run(
      `INSERT INTO event_attendees (event_id, full_name, email, accessibility_need, checkin_code)
       VALUES (?, ?, ?, ?, ?)`,
      [eventId, String(fullName).trim(), String(email).trim(), String(accessibilityNeed).trim(), checkinCode],
    );
    const countRow = await dbClient.get<{ c: number }>('SELECT COUNT(*) AS c FROM event_attendees WHERE event_id = ?', [eventId]);
    await dbClient.run('UPDATE events SET registered_count = ? WHERE id = ?', [Number(countRow?.c || 0), eventId]);

    const qrDataUrl = await QRCode.toDataURL(checkinCode, { width: 180, margin: 1 });
    return res.status(201).json({ id: r.lastInsertRowid, checkinCode, qrDataUrl });
  });

  router.post('/events/:id/checkin', requireAuth, async (req: AuthedRequest, res) => {
    const eventId = Number(req.params.id);
    const code = String(req.body?.checkinCode || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ error: 'QR check-in kodu zorunludur.' });

    const att = await dbClient.get<any>(
      'SELECT * FROM event_attendees WHERE event_id = ? AND checkin_code = ?',
      [eventId, code],
    );
    if (!att) {
      return res.status(404).json({ error: 'Bu etkinlik için geçerli QR check-in kaydı bulunamadı.' });
    }
    if (att.checked_in_at) {
      return res.json({ alreadyCheckedIn: true, fullName: att.full_name, checkedInAt: att.checked_in_at });
    }

    const nowSql = utcNowSql();
    await dbClient.run(
      'UPDATE event_attendees SET checked_in_at = ?, checked_in_by = ? WHERE id = ?',
      [nowSql, req.user!.id, att.id],
    );
    await writeAuditLogAsync(req.user!, 'event.attendee.checked_in', 'event_attendee', att.id, { eventId, checkinCode: code });
    return res.json({ ok: true, alreadyCheckedIn: false, fullName: att.full_name, checkedInAt: nowSql });
  });

  // ==========================================================================
  // 8. EMBEDDED VENUE / ROOM BOOKING INSIDE EVENT WORKFLOW
  // ==========================================================================
  router.get('/events/:id/venue-booking', requireAuth, async (req: AuthedRequest, res) => {
    const eventId = Number(req.params.id);
    const ev = await dbClient.get<any>('SELECT id, title, venue, event_date AS eventDate FROM events WHERE id = ?', [eventId]);
    if (!ev) return res.status(404).json({ error: 'Etkinlik bulunamadı.' });

    const [venues, bookings] = await Promise.all([
      dbClient.query<any>(
        `SELECT id, code, name, category, location, condition_status AS conditionStatus
         FROM resources
         WHERE category IN ('hall', 'rehearsal_room')
         ORDER BY name ASC`,
      ),
      dbClient.query<any>(
        `SELECT rr.id, rr.resource_id AS resourceId, r.name AS resourceName, r.location AS resourceLocation,
                rr.purpose, rr.start_at AS startAt, rr.end_at AS endAt, rr.status, u.full_name AS reserverName
         FROM resource_reservations rr
         JOIN resources r ON r.id = rr.resource_id
         JOIN users u ON u.id = rr.reserved_by
         WHERE rr.event_id = ? AND rr.status != 'cancelled'
         ORDER BY rr.start_at DESC`,
        [eventId],
      ),
    ]);

    return res.json({ venues, bookings });
  });

  router.post('/events/:id/venue-booking', requireAuth, async (req: AuthedRequest, res) => {
    const eventId = Number(req.params.id);
    const ev = await dbClient.get<any>('SELECT id, title, event_date AS eventDate FROM events WHERE id = ?', [eventId]);
    if (!ev) return res.status(404).json({ error: 'Etkinlik bulunamadı.' });

    const { resourceId, startAt, endAt, purpose } = req.body || {};
    const numResId = Number(resourceId);
    if (!numResId || !startAt || !endAt) {
      return res.status(400).json({ error: 'Salon/oda seçimi, başlangıç ve bitiş saati zorunludur.' });
    }
    const resource = await dbClient.get<any>('SELECT * FROM resources WHERE id = ?', [numResId]);
    if (!resource) return res.status(404).json({ error: 'Mekân/salon kaydı bulunamadı.' });
    if (resource.condition_status === 'maintenance' || resource.condition_status === 'damaged') {
      return res.status(409).json({ error: 'Bu salon şu anda bakım veya onarım durumunda.' });
    }

    const overlap = await dbClient.get<{ id: number }>(
      `SELECT id FROM resource_reservations
       WHERE resource_id = ? AND status IN ('reserved', 'checked_out')
         AND NOT (end_at <= ? OR start_at >= ?)`,
      [numResId, String(startAt), String(endAt)],
    );
    if (overlap) {
      return res.status(409).json({ error: 'Seçilen zaman aralığında bu salon için başka bir aktif rezervasyon var.' });
    }

    const ins = await dbClient.run(
      `INSERT INTO resource_reservations (resource_id, reserved_by, purpose, start_at, end_at, status, return_note, event_id)
       VALUES (?, ?, ?, ?, ?, 'reserved', '', ?)`,
      [numResId, req.user!.id, String(purpose || `${ev.title} Mekân Kullanımı`).trim(), String(startAt), String(endAt), eventId],
    );
    await dbClient.run('UPDATE events SET venue = ? WHERE id = ?', [
      resource.location ? `${resource.name} (${resource.location})` : resource.name,
      eventId,
    ]);
    await writeAuditLogAsync(req.user!, 'event.venue.booked', 'event', eventId, {
      reservationId: ins.lastInsertRowid,
      resourceId: numResId,
      startAt,
      endAt,
    });
    return res.status(201).json({ id: Number(ins.lastInsertRowid), resourceName: resource.name });
  });

  return router;
}
