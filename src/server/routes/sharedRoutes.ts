import type { Router } from 'express';
import type { AiPersonaKey } from '../../domain/types.ts';
import { AI_PERSONA_LABELS } from '../../domain/types.ts';
import { canAccessExecutiveBoard, isExecutiveBoardMember } from '../../domain/governance.ts';
import {
  canAccessAnnouncement,
  canAccessArtisticPipeline,
  canAccessCalendarEvent,
  canAccessChannel,
  canAccessDocument,
  canAccessMeeting,
  canAccessResolution,
  canAccessTask,
  canAccessUnitMailbox,
  canAccessUnitWorkspace,
  canManageSystemAdministration,
  canManageUsers,
  canPublishAnnouncement,
  canUploadDocument,
  hasUnitPermission,
  isExecutive,
} from '../../domain/authorization.ts';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { safeJsonParse } from '../security.ts';
import { resolveConfinedFilePath, saveBase64File } from '../storage/fileStore.ts';
import {
  buildQuickInstitutionalBriefAsync,
  getAiProviderStatus,
  runInstitutionalAssistant,
} from '../ai/orchestrator.ts';
import { requireAuth, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';

async function acknowledgeAnnouncementAsync(announcementId: number, userId: number): Promise<void> {
  const nowSql = utcNowSql();
  const existing = await dbClient.get<{ id: number }>(
    'SELECT id FROM announcement_reads WHERE announcement_id = ? AND user_id = ?',
    [announcementId, userId],
  );
  if (existing) {
    await dbClient.run('UPDATE announcement_reads SET acknowledged_at = ? WHERE id = ?', [
      nowSql,
      Number(existing.id),
    ]);
  } else {
    await dbClient.run(
      'INSERT INTO announcement_reads (announcement_id, user_id, acknowledged_at) VALUES (?, ?, ?)',
      [announcementId, userId, nowSql],
    );
  }
}

export function createSharedRouter(): Router {
  const router = createAsyncRouter();

  // ============================================================================
  // SYSTEM HEALTH CHECK (Hostinger / Cloud Run liveness & DB probe)
  // ============================================================================
  router.get('/health', async (_req, res) => {
    const probe = await dbClient.healthCheck();
    res.status(probe.ok ? 200 : 503).json({
      status: probe.ok ? 'ok' : 'degraded',
      version: '4.0.0',
      timezone: 'Europe/Istanbul',
      database: {
        dialect: dbClient.dialect,
        ok: probe.ok,
        latencyMs: probe.latencyMs,
      },
      timestamp: new Date().toISOString(),
    });
  });

  // ============================================================================
  // ANNOUNCEMENTS (strict read & publish authorization + #duyurular mirror)
  // ============================================================================
  router.get('/announcements', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const rows = await dbClient.query<any>(
      `SELECT a.id, a.title, a.body, a.audience_type AS audienceType, a.unit_id AS unitId,
              un.name AS unitName, a.is_pinned AS isPinned, a.requires_acknowledgement AS requiresAcknowledgement,
              a.published_at AS publishedAt, a.expires_at AS expiresAt, a.linked_channel_id AS linkedChannelId,
              u.full_name AS authorName,
              EXISTS(SELECT 1 FROM announcement_reads r WHERE r.announcement_id = a.id AND r.user_id = ?) AS acknowledged,
              (SELECT COUNT(*) FROM announcement_reads r WHERE r.announcement_id = a.id) AS ackCount
       FROM announcements a
       JOIN users u ON u.id = a.author_id
       LEFT JOIN units un ON un.id = a.unit_id
       ORDER BY a.is_pinned DESC, a.published_at DESC`,
      [req.user!.id],
    );

    const allowed = rows
      .filter((a) =>
        canAccessAnnouncement(authz, {
          audienceType: a.audienceType,
          unitId: a.unitId !== null ? Number(a.unitId) : null,
        }),
      )
      .map((a) => ({
        ...a,
        ackCount: Number(a.ackCount || 0),
        isPinned: Boolean(a.isPinned),
        requiresAcknowledgement: Boolean(a.requiresAcknowledgement),
        acknowledged: Boolean(a.acknowledged),
      }));

    res.json({ announcements: allowed });
  });

  router.post('/announcements', requireAuth, async (req: AuthedRequest, res) => {
    const { title, body, audienceType, unitId, isPinned, requiresAcknowledgement, expiresAt } = req.body ?? {};
    if (!title || !body) return res.status(400).json({ error: 'Duyuru başlığı ve metni zorunludur.' });

    const finalAudience = audienceType || 'organization';
    const numericUnitId = unitId ? Number(unitId) : null;
    const check = canPublishAnnouncement(req.authz!, finalAudience, numericUnitId);
    if (!check.allowed) {
      return res.status(403).json({ error: check.reason });
    }

    const duyuruChan =
      finalAudience === 'organization'
        ? await dbClient.get<{ id: number }>("SELECT id FROM chat_channels WHERE slug = 'duyurular' LIMIT 1")
        : finalAudience === 'unit' && numericUnitId
          ? await dbClient.get<{ id: number }>(
              "SELECT id FROM chat_channels WHERE unit_id = ? AND channel_type = 'unit' LIMIT 1",
              [numericUnitId],
            )
          : undefined;

    const annId = await dbClient.transaction(async (tx) => {
      const ins = await tx.run(
        `INSERT INTO announcements (title, body, audience_type, unit_id, is_pinned, requires_acknowledgement, expires_at, linked_channel_id, author_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          String(title).trim(),
          String(body).trim(),
          finalAudience,
          numericUnitId,
          isPinned ? 1 : 0,
          requiresAcknowledgement ? 1 : 0,
          expiresAt || null,
          duyuruChan ? Number(duyuruChan.id) : null,
          req.user!.id,
        ],
      );

      if (duyuruChan) {
        await tx.run('INSERT INTO messages (channel_id, author_id, content) VALUES (?, ?, ?)', [
          Number(duyuruChan.id),
          req.user!.id,
          `[Resmi Duyuru] ${String(title).trim()}\n\n${String(body).trim()}`,
        ]);
      }

      return Number(ins.lastInsertRowid);
    });

    await writeAuditLogAsync(req.user!, 'announcement_published', 'announcement', annId, {
      title,
      audienceType: finalAudience,
    });
    res.status(201).json({ id: annId });
  });

  const ackAnnouncementHandler = async (req: AuthedRequest, res: any) => {
    const id = Number(req.params.id);
    const ann = await dbClient.get<{ id: number; audienceType: string; unitId: number | null }>(
      'SELECT id, audience_type AS audienceType, unit_id AS unitId FROM announcements WHERE id = ?',
      [id],
    );
    if (!ann) return res.status(404).json({ error: 'Duyuru bulunamadı.' });
    if (
      !canAccessAnnouncement(req.authz!, {
        audienceType: ann.audienceType,
        unitId: ann.unitId !== null ? Number(ann.unitId) : null,
      })
    ) {
      return res.status(403).json({ error: 'Bu duyuruya erişim yetkiniz yok.' });
    }

    await acknowledgeAnnouncementAsync(id, req.user!.id);
    res.json({ ok: true });
  };
  router.post('/announcements/:id/acknowledge', requireAuth, ackAnnouncementHandler);
  router.post('/announcements/:id/ack', requireAuth, ackAnnouncementHandler);

  router.patch('/announcements/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>('SELECT * FROM announcements WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Duyuru bulunamadı.' });

    const canEdit =
      isExecutive(req.user!) ||
      Number(existing.author_id) === req.user!.id ||
      (existing.unit_id && hasUnitPermission(req.authz!, Number(existing.unit_id), 'publish_announcements'));
    if (!canEdit) {
      return res.status(403).json({ error: 'Bu duyuruyu düzenleme yetkiniz bulunmamaktadır.' });
    }

    const { title, body, isPinned, changeNote = 'Duyuru güncellendi' } = req.body ?? {};
    const nextTitle = title !== undefined ? String(title).trim() : existing.title;
    const nextBody = body !== undefined ? String(body).trim() : existing.body;
    if (!nextTitle || !nextBody) {
      return res.status(400).json({ error: 'Duyuru başlığı ve içeriği boş olamaz.' });
    }

    await dbClient.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO announcement_revisions (announcement_id, title, body, edited_by, change_note)
         VALUES (?, ?, ?, ?, ?)`,
        [id, existing.title, existing.body, req.user!.id, String(changeNote).trim()],
      );
      await tx.run(
        `UPDATE announcements SET title = ?, body = ?, is_pinned = COALESCE(?, is_pinned) WHERE id = ?`,
        [nextTitle, nextBody, isPinned !== undefined ? (isPinned ? 1 : 0) : null, id],
      );
    });

    await writeAuditLogAsync(req.user!, 'announcement_updated', 'announcement', id, { title: nextTitle });
    return res.json({ ok: true });
  });

  router.get('/announcements/:id/revisions', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const ann = await dbClient.get<{ audienceType: string; unitId: number | null }>(
      'SELECT audience_type AS audienceType, unit_id AS unitId FROM announcements WHERE id = ?',
      [id],
    );
    if (!ann) return res.status(404).json({ error: 'Duyuru bulunamadı.' });
    if (!canAccessAnnouncement(req.authz!, { audienceType: ann.audienceType, unitId: ann.unitId ? Number(ann.unitId) : null })) {
      return res.status(403).json({ error: 'Bu duyurunun geçmişine erişim yetkiniz yok.' });
    }
    const revisions = await dbClient.query<any>(
      `SELECT r.id, r.title, r.body, r.change_note AS changeNote, r.created_at AS createdAt, u.full_name AS editorName
       FROM announcement_revisions r
       JOIN users u ON u.id = r.edited_by
       WHERE r.announcement_id = ?
       ORDER BY r.id DESC`,
      [id],
    );
    return res.json({ revisions });
  });

  // ============================================================================
  // CALENDAR (full scope isolation for unit/ensemble/personal/executive)
  // ============================================================================
  router.get('/calendar', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const rows = await dbClient.query<any>(
      `SELECT c.id, c.title, c.description, c.scope, c.unit_id AS unitId, u.name AS unitName,
              c.start_at AS startAt, c.end_at AS endAt, c.location, c.event_type AS eventType,
              c.creator_id AS creatorId, cu.full_name AS creatorName
       FROM calendar_events c
       LEFT JOIN units u ON u.id = c.unit_id
       JOIN users cu ON cu.id = c.creator_id
       ORDER BY c.start_at ASC`,
    );

    const allowed = rows.filter((ev) =>
      canAccessCalendarEvent(authz, {
        scope: ev.scope,
        unitId: ev.unitId !== null ? Number(ev.unitId) : null,
        creatorId: Number(ev.creatorId),
      }),
    );

    res.json({ events: allowed });
  });

  router.post('/calendar', requireAuth, async (req: AuthedRequest, res) => {
    const { title, description, scope, unitId, startAt, endAt, location, eventType } = req.body ?? {};
    if (!title || !startAt) return res.status(400).json({ error: 'Etkinlik başlığı ve başlangıç zamanı zorunludur.' });

    const finalScope = scope || 'unit';
    const numericUnitId = unitId ? Number(unitId) : null;

    if (finalScope === 'executive' && !isExecutive(req.user!)) {
      return res.status(403).json({ error: 'Yürütme takvimi kaydı oluşturma yetkiniz bulunmamaktadır.' });
    }
    if (finalScope === 'unit' && numericUnitId !== null && !hasUnitPermission(req.authz!, numericUnitId, 'create_calendar')) {
      return res.status(403).json({ error: 'Bu birimin takvimine kayıt ekleme yetkiniz bulunmamaktadır.' });
    }

    const ins = await dbClient.run(
      `INSERT INTO calendar_events (title, description, scope, unit_id, start_at, end_at, location, event_type, creator_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(title).trim(),
        String(description || '').trim(),
        finalScope,
        numericUnitId,
        String(startAt),
        endAt || null,
        String(location || '').trim(),
        eventType || 'meeting',
        req.user!.id,
      ],
    );

    const eventId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'calendar_event_created', 'calendar_event', eventId, { title, scope: finalScope });
    res.status(201).json({ id: eventId });
  });

  // ============================================================================
  // DOCUMENTS (strict read/write isolation + real confined file storage)
  // ============================================================================
  router.get('/documents', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const rows = await dbClient.query<any>(
      `SELECT d.id, d.title, d.category, d.unit_id AS unitId, un.name AS unitName,
              d.access_level AS accessLevel, d.file_format AS fileFormat, d.version,
              d.summary, d.external_ref AS externalRef, d.file_name AS fileName,
              d.mime_type AS mimeType, d.file_size AS fileSize, d.storage_key AS storageKey,
              COALESCE(d.google_drive_url, '') AS googleDriveUrl,
              COALESCE(d.google_doc_id, '') AS googleDocId,
              COALESCE(d.sort_order, 0) AS sortOrder,
              d.uploaded_by AS uploadedBy, u.full_name AS uploadedByName, d.created_at AS createdAt
       FROM documents d
       LEFT JOIN units un ON un.id = d.unit_id
       JOIN users u ON u.id = d.uploaded_by
       ORDER BY COALESCE(d.sort_order, 0) ASC, d.created_at DESC`,
    );

    const allowed = rows
      .filter((d) =>
        canAccessDocument(authz, {
          accessLevel: d.accessLevel,
          unitId: d.unitId !== null ? Number(d.unitId) : null,
          uploadedBy: Number(d.uploadedBy),
        }),
      )
      .map((d) => ({
        id: Number(d.id),
        title: d.title,
        category: d.category,
        unitId: d.unitId !== null ? Number(d.unitId) : null,
        unitName: d.unitName,
        accessLevel: d.accessLevel,
        fileFormat: d.fileFormat,
        version: d.version,
        summary: d.summary,
        externalRef: d.externalRef,
        googleDriveUrl: d.googleDriveUrl || '',
        googleDocId: d.googleDocId || '',
        fileName: d.fileName,
        fileSize: Number(d.fileSize),
        sortOrder: Number(d.sortOrder || 0),
        hasUploadedFile: Boolean(d.storageKey),
        uploadedBy: Number(d.uploadedBy),
        uploadedByName: d.uploadedByName,
        createdAt: d.createdAt,
      }));

    res.json({ documents: allowed });
  });

  router.post('/documents', requireAuth, async (req: AuthedRequest, res) => {
    const { title, category, unitId, accessLevel, fileFormat, version, summary, externalRef, googleDriveUrl = '', file } = req.body ?? {};
    if (!title) return res.status(400).json({ error: 'Belge başlığı zorunludur.' });

    const finalAccess = accessLevel || 'organization';
    const numericUnitId = unitId ? Number(unitId) : null;
    const check = canUploadDocument(req.authz!, finalAccess, numericUnitId);
    if (!check.allowed) {
      return res.status(403).json({ error: check.reason });
    }

    let storedFile: ReturnType<typeof saveBase64File> | null = null;
    if (file?.contentBase64 && file?.fileName) {
      try {
        storedFile = saveBase64File({
          category: 'documents',
          fileName: String(file.fileName),
          mimeType: file.mimeType ? String(file.mimeType) : undefined,
          contentBase64: String(file.contentBase64),
        });
      } catch (err: any) {
        return res.status(400).json({ error: err?.message || 'Belge dosyası kaydedilemedi.' });
      }
    }

    const ins = await dbClient.run(
      `INSERT INTO documents (title, category, unit_id, access_level, file_format, version, summary, external_ref, google_drive_url, file_name, mime_type, file_size, storage_key, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(title).trim(),
        String(category || 'Genel Sekreterlik').trim(),
        numericUnitId,
        finalAccess,
        String(fileFormat || (storedFile ? storedFile.fileName.split('.').pop()?.toUpperCase() : 'PDF')).trim(),
        String(version || 'v1.0').trim(),
        String(summary || '').trim(),
        String(externalRef || '').trim(),
        String(googleDriveUrl || '').trim(),
        storedFile?.fileName || '',
        storedFile?.mimeType || '',
        storedFile?.fileSize || 0,
        storedFile?.storageKey || '',
        req.user!.id,
      ],
    );

    const docId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'document_created', 'document', docId, {
      title,
      accessLevel: finalAccess,
      hasFile: Boolean(storedFile),
    });
    res.status(201).json({ id: docId });
  });

  router.get('/documents/:id/download', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const doc = await dbClient.get<any>(
      `SELECT id, title, category, unit_id AS unitId, access_level AS accessLevel, version, summary,
              file_name AS fileName, mime_type AS mimeType, storage_key AS storageKey, uploaded_by AS uploadedBy
       FROM documents WHERE id = ?`,
      [id],
    );

    if (!doc) return res.status(404).json({ error: 'Belge bulunamadı.' });
    if (
      !canAccessDocument(req.authz!, {
        accessLevel: doc.accessLevel,
        unitId: doc.unitId !== null ? Number(doc.unitId) : null,
        uploadedBy: Number(doc.uploadedBy),
      })
    ) {
      return res.status(403).json({ error: 'Bu belgeyi indirme yetkiniz bulunmamaktadır.' });
    }

    if (doc.storageKey) {
      const filePath = resolveConfinedFilePath(doc.storageKey);
      if (filePath) {
        res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(doc.fileName || 'belge.pdf')}"`);
        return res.sendFile(filePath);
      }
    }

    const fallback = `ÇMP CORE KURUMSAL BELGE ÖZETİ\nBaşlık: ${doc.title}\nKategori: ${doc.category}\nSürüm: ${doc.version}\n\n${doc.summary}`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="CMP-Belge-${doc.id}.txt"`);
    return res.send(fallback);
  });

  // ============================================================================
  // NOTIFICATIONS, RECOGNITION, AUDIT LOGS
  // ============================================================================
  router.get('/notifications', requireAuth, async (req: AuthedRequest, res) => {
    const rows = await dbClient.query<any>(
      `SELECT id, category, title, message, link_path AS linkPath, is_read AS isRead, created_at AS createdAt
       FROM notifications
       WHERE user_id = ?
       ORDER BY id DESC
       LIMIT 30`,
      [req.user!.id],
    );
    res.json({ notifications: rows.map((r) => ({ ...r, isRead: Boolean(r.isRead) })) });
  });

  router.post('/notifications/read-all', requireAuth, async (req: AuthedRequest, res) => {
    await dbClient.run('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [req.user!.id]);
    res.json({ ok: true });
  });

  const getRecognitionHandler = async (req: AuthedRequest, res: any) => {
    const [badges, myBadges, recentAwards] = await Promise.all([
      dbClient.query(
        `SELECT id, slug, name, description, category, criteria,
                COALESCE(icon_name, 'award') AS iconName,
                COALESCE(color_hex, '#004AC6') AS colorHex,
                COALESCE(tier_style, 'classic') AS tierStyle
         FROM badges ORDER BY id ASC`,
      ),
      dbClient.query(
        `SELECT ub.id, b.slug, b.name, b.description, b.category,
                COALESCE(b.icon_name, 'award') AS iconName,
                COALESCE(b.color_hex, '#004AC6') AS colorHex,
                COALESCE(b.tier_style, 'classic') AS tierStyle,
                ub.reason, ub.awarded_at AS awardedAt,
                aw.full_name AS awardedByName
         FROM user_badges ub
         JOIN badges b ON b.id = ub.badge_id
         LEFT JOIN users aw ON aw.id = ub.awarded_by
         WHERE ub.user_id = ?
         ORDER BY ub.awarded_at DESC`,
        [req.user!.id],
      ),
      dbClient.query(
        `SELECT ub.id, u.id AS userId, u.full_name AS userName, b.name AS badgeName, b.category,
                COALESCE(b.icon_name, 'award') AS iconName,
                COALESCE(b.color_hex, '#004AC6') AS colorHex,
                COALESCE(b.tier_style, 'classic') AS tierStyle,
                ub.reason, ub.awarded_at AS awardedAt, aw.full_name AS awardedByName
         FROM user_badges ub
         JOIN users u ON u.id = ub.user_id
         JOIN badges b ON b.id = ub.badge_id
         LEFT JOIN users aw ON aw.id = ub.awarded_by
         ORDER BY ub.awarded_at DESC
         LIMIT 20`,
      ),
    ]);
    res.json({ badges, myBadges, recentAwards });
  };
  router.get('/recognition', requireAuth, getRecognitionHandler);
  router.get('/badges', requireAuth, getRecognitionHandler);

  // Create custom institutional badge (Executive or Unit Coordinator)
  router.post('/recognition/badges', requireAuth, async (req: AuthedRequest, res) => {
    const isCoord = req.authz!.snapshot.activeCoordinators.some((c) => c.userId === req.user!.id);
    if (!isExecutive(req.user!) && !isCoord) {
      return res.status(403).json({ error: 'Yeni rozet tasarımı oluşturma yetkisi Yürütme ve Koordinatörlere aittir.' });
    }
    const {
      name,
      description = '',
      category = 'Kurumsal Katkı',
      criteria = '',
      iconName = 'award',
      colorHex = '#004AC6',
      tierStyle = 'classic',
    } = req.body ?? {};
    if (!name || String(name).trim().length < 2) {
      return res.status(400).json({ error: 'Rozet adı en az 2 karakter olmalıdır.' });
    }
    const baseSlug = String(name)
      .toLocaleLowerCase('tr-TR')
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ş/g, 's')
      .replace(/ı/g, 'i')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const slug = `${baseSlug || 'rozet'}-${Date.now().toString(36).slice(-4)}`;
    const safeColor = /^#[0-9a-fA-F]{6}$/.test(String(colorHex)) ? String(colorHex) : '#004AC6';
    const ins = await dbClient.run(
      `INSERT INTO badges (slug, name, description, category, criteria, icon_name, color_hex, tier_style)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        slug,
        String(name).trim(),
        String(description).trim(),
        String(category).trim(),
        String(criteria).trim(),
        String(iconName).trim(),
        safeColor,
        String(tierStyle).trim(),
      ],
    );
    await writeAuditLogAsync(req.user!, 'badge_created', 'badge', Number(ins.lastInsertRowid), { name, category });
    return res.status(201).json({ id: Number(ins.lastInsertRowid), slug });
  });

  router.delete('/recognition/badges/:id', requireAuth, async (req: AuthedRequest, res) => {
    if (!isExecutive(req.user!)) {
      return res.status(403).json({ error: 'Rozet silme yetkisi yalnızca üst yönetime aittir.' });
    }
    await dbClient.run('DELETE FROM badges WHERE id = ?', [Number(req.params.id)]);
    return res.json({ ok: true });
  });

  const awardBadgeHandler = async (req: AuthedRequest, res: any) => {
    const isCoord = req.authz!.snapshot.activeCoordinators.some((c) => c.userId === req.user!.id);
    if (!isExecutive(req.user!) && !isCoord) {
      return res.status(403).json({ error: 'Takdir rozeti yalnızca Yürütme veya Birim Koordinatörleri tarafından verilebilir.' });
    }
    const { userId, badgeId, reason } = req.body ?? {};
    if (!userId || !badgeId) return res.status(400).json({ error: 'Üye ve rozet seçimi zorunludur.' });

    const awardId = await dbClient.transaction(async (tx) => {
      const ins = await tx.run(
        'INSERT INTO user_badges (user_id, badge_id, awarded_by, reason) VALUES (?, ?, ?, ?)',
        [Number(userId), Number(badgeId), req.user!.id, String(reason || '').trim()],
      );
      await tx.run(
        'INSERT INTO notifications (user_id, category, title, message, link_path) VALUES (?, ?, ?, ?, ?)',
        [
          Number(userId),
          'recognition',
          'Yeni Kurumsal Takdir Rozeti',
          String(reason || 'Katkılarınız için takdir rozeti tanımlandı.'),
          '/recognition',
        ],
      );
      return Number(ins.lastInsertRowid);
    });

    await writeAuditLogAsync(req.user!, 'badge_awarded', 'user_badge', awardId, { userId, badgeId });
    res.status(201).json({ id: awardId });
  };
  router.post('/recognition/award', requireAuth, awardBadgeHandler);
  router.post('/badges/award', requireAuth, awardBadgeHandler);

  // User Favorites (Sidebar pinned routes & KB favorite articles)
  router.get('/favorites', requireAuth, async (req: AuthedRequest, res) => {
    const itemType = req.query.itemType ? String(req.query.itemType) : null;
    const rows = itemType
      ? await dbClient.query<any>(
          `SELECT id, item_type AS itemType, item_key AS itemKey, label, path, icon_name AS iconName, created_at AS createdAt
           FROM user_favorites WHERE user_id = ? AND item_type = ? ORDER BY id DESC`,
          [req.user!.id, itemType],
        )
      : await dbClient.query<any>(
          `SELECT id, item_type AS itemType, item_key AS itemKey, label, path, icon_name AS iconName, created_at AS createdAt
           FROM user_favorites WHERE user_id = ? ORDER BY id DESC`,
          [req.user!.id],
        );
    return res.json({ favorites: rows });
  });

  router.post('/favorites', requireAuth, async (req: AuthedRequest, res) => {
    const body = req.body ?? {};
    const itemType = String(body.itemType || body.entityType || 'route');
    const itemKey = String(body.itemKey ?? body.entityId ?? '').trim();
    const label = String(body.label || body.title || '').trim();
    const path = String(body.path || '/');
    const iconName = String(body.iconName || 'star');
    if (!itemKey || !label) return res.status(400).json({ error: 'Favori anahtarı ve etiketi zorunludur.' });
    const existing = await dbClient.get<{ id: number }>(
      'SELECT id FROM user_favorites WHERE user_id = ? AND item_type = ? AND item_key = ?',
      [req.user!.id, itemType, itemKey],
    );
    if (existing) {
      return res.json({ id: Number(existing.id), favorite: { id: Number(existing.id) }, existed: true });
    }
    const ins = await dbClient.run(
      `INSERT INTO user_favorites (user_id, item_type, item_key, label, path, icon_name)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [req.user!.id, itemType, itemKey, label, path, iconName],
    );
    const id = Number(ins.lastInsertRowid);
    return res.status(201).json({ id, favorite: { id } });
  });

  router.delete('/favorites/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'Geçersiz favori kimliği.' });
    await dbClient.run('DELETE FROM user_favorites WHERE id = ? AND user_id = ?', [id, req.user!.id]);
    return res.json({ ok: true });
  });

  router.delete('/favorites', requireAuth, async (req: AuthedRequest, res) => {
    const itemType = String(req.query.itemType || req.body?.itemType || 'route');
    const itemKey = String(req.query.itemKey || req.body?.itemKey || '');
    if (!itemKey) return res.status(400).json({ error: 'Silinecek favori anahtarı zorunludur.' });
    await dbClient.run('DELETE FROM user_favorites WHERE user_id = ? AND item_type = ? AND item_key = ?', [
      req.user!.id,
      itemType,
      itemKey,
    ]);
    return res.json({ ok: true });
  });

  const getAuditHandler = async (req: AuthedRequest, res: any) => {
    const isSysAdmin = canManageSystemAdministration(req.authz!);
    const isUserMgr = canManageUsers(req.authz!);
    if (!isSysAdmin && !isUserMgr) {
      return res.status(403).json({
        error: 'Denetim kayıtları yalnızca sistem yöneticileri ve İnsan Kaynakları Birim Koordinatörü tarafından görüntülenebilir.',
      });
    }
    const rows = isSysAdmin
      ? await dbClient.query<any>(
          `SELECT id, actor_id AS actorId, actor_name AS actorName, action,
                  target_type AS targetType, target_id AS targetId, details_json AS detailsJson, created_at AS createdAt
           FROM audit_logs
           ORDER BY id DESC
           LIMIT 150`,
        )
      : await dbClient.query<any>(
          `SELECT id, actor_id AS actorId, actor_name AS actorName, action,
                  target_type AS targetType, target_id AS targetId, details_json AS detailsJson, created_at AS createdAt
           FROM audit_logs
           WHERE target_type IN ('user', 'user_invitation', 'unit')
              OR action IN ('user_created', 'user_deleted', 'user_global_role_updated', 'invitation_created', 'invitation_accepted', 'unit_member_added', 'unit_member_removed')
           ORDER BY id DESC
           LIMIT 150`,
        );

    res.json({
      scopedToHr: !isSysAdmin,
      logs: rows.map((r) => ({ ...r, details: safeJsonParse<Record<string, unknown>>(r.detailsJson, {}) })),
    });
  };
  router.get('/audit-logs', requireAuth, getAuditHandler);
  router.get('/audit', requireAuth, getAuditHandler);

  // ============================================================================
  // GLOBAL UNIVERSAL INSTITUTIONAL SEARCH (Stage 10A — Full RBAC across all domains)
  // ============================================================================
  router.get('/search', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const role = authz.actor.globalRole;
    if (role === 'external_collaborator') {
      return res.status(403).json({ error: 'Dış sanatçı hesapları kurum içi genel aramaya erişemez.' });
    }
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json({ results: [], countsByType: {} });
    const like = `%${q}%`;

    const rawTypes = String(req.query.types || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const typeFilter = rawTypes.length > 0 ? new Set(rawTypes) : null;
    const includeType = (t: string) => !typeFilter || typeFilter.has(t);

    const isAdvisory = role === 'advisory_board';
    const isExecUser = isExecutive(req.user!);
    const isCoord = authz.snapshot.activeCoordinators.some((c) => c.userId === req.user!.id);
    const canSeeCrm = !isAdvisory && (isExecUser || isCoord);
    const canSeeBoard = !isAdvisory && isExecutiveBoardMember(authz.actor, authz.snapshot);
    const canSeeProductions = !isAdvisory && canAccessArtisticPipeline(authz);

    const [
      rawTasks,
      rawUnits,
      rawDocs,
      rawAnns,
      rawProjects,
      rawEvents,
      rawKb,
      crmContacts,
      rawMeetings,
      rawResolutions,
      rawComms,
      rawMails,
      rawChannels,
      rawProductions,
      rawRepertoire,
      rawOpenCalls,
      rawJourney,
    ] = await Promise.all([
      !isAdvisory && includeType('task')
        ? dbClient.query<any>(
            `SELECT id, code, title, status, priority, unit_id AS unitId, creator_id AS creatorId, assignee_id AS assigneeId, is_cross_unit AS isCrossUnit
             FROM tasks WHERE title LIKE ? OR code LIKE ? OR project_name LIKE ? OR description LIKE ? LIMIT 25`,
            [like, like, like, like],
          )
        : Promise.resolve([]),
      !isAdvisory && includeType('unit')
        ? dbClient.query<{ id: number; slug: string; name: string }>(
            'SELECT id, slug, name FROM units WHERE (name LIKE ? OR description LIKE ?) AND is_active = 1 LIMIT 8',
            [like, like],
          )
        : Promise.resolve([]),
      includeType('document')
        ? dbClient.query<any>(
            'SELECT id, title, category, access_level AS accessLevel, unit_id AS unitId, uploaded_by AS uploadedBy FROM documents WHERE title LIKE ? OR summary LIKE ? LIMIT 20',
            [like, like],
          )
        : Promise.resolve([]),
      includeType('announcement')
        ? dbClient.query<any>(
            'SELECT id, title, audience_type AS audienceType, unit_id AS unitId FROM announcements WHERE title LIKE ? OR body LIKE ? LIMIT 15',
            [like, like],
          )
        : Promise.resolve([]),
      !isAdvisory && includeType('project')
        ? dbClient.query<{ id: number; code: string; title: string; status: string; unitId: number | null }>(
            'SELECT id, code, title, status, unit_id AS unitId FROM projects WHERE title LIKE ? OR code LIKE ? OR summary LIKE ? LIMIT 12',
            [like, like, like],
          )
        : Promise.resolve([]),
      includeType('event')
        ? dbClient.query<{ id: number; title: string; venue: string; eventDate: string; status: string; unitId: number | null }>(
            'SELECT id, title, venue, event_date AS eventDate, status, unit_id AS unitId FROM events WHERE title LIKE ? OR venue LIKE ? LIMIT 12',
            [like, like],
          )
        : Promise.resolve([]),
      includeType('knowledge')
        ? dbClient.query<any>(
            `SELECT id, title, category, scope, unit_id AS unitId, author_id AS authorId
             FROM knowledge_articles
             WHERE title LIKE ? OR content_md LIKE ? OR tags_json LIKE ?
             LIMIT 15`,
            [like, like, like],
          )
        : Promise.resolve([]),
      canSeeCrm && includeType('relation')
        ? dbClient.query<{ id: number; contactPerson: string; organizationName: string }>(
            'SELECT id, contact_person AS contactPerson, organization_name AS organizationName FROM crm_contacts WHERE contact_person LIKE ? OR organization_name LIKE ? LIMIT 6',
            [like, like],
          )
        : Promise.resolve([]),
      !isAdvisory && includeType('meeting')
        ? dbClient.query<any>(
            `SELECT id, title, meeting_type AS meetingType, unit_id AS unitId, scheduled_at AS scheduledAt, created_by AS createdBy
             FROM board_meetings
             WHERE title LIKE ? OR minutes_text LIKE ? OR decisions_summary LIKE ?
             ORDER BY scheduled_at DESC LIMIT 15`,
            [like, like, like],
          )
        : Promise.resolve([]),
      canSeeBoard && includeType('resolution')
        ? dbClient.query<any>(
            `SELECT id, ref_code AS resolutionNo, decision_text AS title, status, execution_status AS executionStatus,
                    responsible_unit_id AS responsibleUnitId, responsible_user_id AS responsibleUserId
             FROM board_resolutions
             WHERE ref_code LIKE ? OR decision_text LIKE ?
             ORDER BY id DESC LIMIT 12`,
            [like, like],
          )
        : Promise.resolve([]),
      !isAdvisory && includeType('communication')
        ? dbClient.query<any>(
            `SELECT id, unit_id AS unitId, title, channel, stage
             FROM comm_content_items
             WHERE title LIKE ? OR copy_text LIKE ? OR campaign_name LIKE ?
             ORDER BY id DESC LIMIT 12`,
            [like, like, like],
          )
        : Promise.resolve([]),
      !isAdvisory && includeType('communication')
        ? dbClient.query<any>(
            `SELECT id, unit_id AS unitId, subject, from_address AS fromAddress, folder
             FROM mail_messages
             WHERE subject LIKE ? OR body_text LIKE ?
             ORDER BY id DESC LIMIT 10`,
            [like, like],
          )
        : Promise.resolve([]),
      !isAdvisory && includeType('communication')
        ? dbClient.query<any>(
            `SELECT id, slug, name, channel_type AS channelType, unit_id AS unitId, production_id AS productionId
             FROM chat_channels
             WHERE is_archived = 0 AND (name LIKE ? OR description LIKE ?)
             LIMIT 8`,
            [like, like],
          )
        : Promise.resolve([]),
      canSeeProductions && includeType('production')
        ? dbClient.query<any>(
            `SELECT id, title, season_tag AS seasonTag, stage_key AS stageKey
             FROM production_lifecycle_items
             WHERE title LIKE ? OR notes LIKE ?
             ORDER BY id DESC LIMIT 8`,
            [like, like],
          )
        : Promise.resolve([]),
      canSeeProductions && includeType('production')
        ? dbClient.query<any>(
            `SELECT id, work_title AS workTitle, composer_name AS composerName, review_status AS reviewStatus
             FROM artistic_repertoire
             WHERE work_title LIKE ? OR composer_name LIKE ?
             ORDER BY id DESC LIMIT 8`,
            [like, like],
          )
        : Promise.resolve([]),
      canSeeProductions && includeType('production')
        ? dbClient.query<any>(
            `SELECT id, title, category, status
             FROM artistic_open_calls
             WHERE title LIKE ? OR summary LIKE ?
             ORDER BY id DESC LIMIT 6`,
            [like, like],
          )
        : Promise.resolve([]),
      includeType('journey')
        ? dbClient.query<any>(
            `SELECT id, event_date AS eventDate, title, category, visibility
             FROM cmp_journey_events
             WHERE is_archived = 0 AND (title LIKE ? OR short_summary LIKE ? OR detailed_description LIKE ?)
             ORDER BY event_date DESC LIMIT 10`,
            [like, like, like],
          )
        : Promise.resolve([]),
    ]);

    const tasks = rawTasks
      .filter((t) =>
        canAccessTask(authz, {
          unitId: t.unitId !== null ? Number(t.unitId) : null,
          creatorId: Number(t.creatorId),
          assigneeId: t.assigneeId !== null ? Number(t.assigneeId) : null,
          isCrossUnit: Boolean(t.isCrossUnit),
        }),
      )
      .slice(0, 8);

    const units = rawUnits.filter((u) => canAccessUnitWorkspace(authz, Number(u.id)));

    const projects = rawProjects
      .filter((p) => isExecUser || !p.unitId || canAccessUnitWorkspace(authz, Number(p.unitId)))
      .slice(0, 6);

    const events = rawEvents
      .filter((e) => !isAdvisory || e.status !== 'draft')
      .slice(0, 6);

    const meetings = rawMeetings
      .filter((m) =>
        canAccessMeeting(authz, {
          meetingType: m.meetingType || 'unit',
          unitId: m.unitId !== null ? Number(m.unitId) : null,
          createdBy: Number(m.createdBy || 0),
        }),
      )
      .slice(0, 6);

    const resolutions = rawResolutions
      .filter((r) =>
        canAccessResolution(authz, {
          responsibleUnitId: r.responsibleUnitId !== null ? Number(r.responsibleUnitId) : null,
          responsibleUserId: r.responsibleUserId !== null ? Number(r.responsibleUserId) : null,
        }),
      )
      .slice(0, 6);

    const documents = rawDocs
      .filter((d) =>
        canAccessDocument(authz, {
          accessLevel: d.accessLevel,
          unitId: d.unitId !== null ? Number(d.unitId) : null,
          uploadedBy: Number(d.uploadedBy),
        }),
      )
      .slice(0, 6);

    const announcements = rawAnns
      .filter((a) =>
        canAccessAnnouncement(authz, {
          audienceType: a.audienceType,
          unitId: a.unitId !== null ? Number(a.unitId) : null,
        }),
      )
      .slice(0, 5);

    const knowledge = rawKb
      .filter((kb) =>
        canAccessDocument(authz, {
          accessLevel: kb.scope,
          unitId: kb.unitId !== null ? Number(kb.unitId) : null,
          uploadedBy: Number(kb.authorId || 0),
        }),
      )
      .slice(0, 6);

    const commsItems = rawComms
      .filter((c) => isExecUser || canAccessUnitWorkspace(authz, Number(c.unitId)))
      .slice(0, 5);

    const mailItems = rawMails
      .filter((m) => canAccessUnitMailbox(authz, m.unitId !== null ? Number(m.unitId) : null))
      .slice(0, 5);

    const channels = rawChannels
      .filter((ch) =>
        canAccessChannel(authz, {
          channelType: ch.channelType,
          unitId: ch.unitId !== null ? Number(ch.unitId) : null,
          productionId: ch.productionId !== null ? Number(ch.productionId) : null,
        }),
      )
      .slice(0, 4);

    const journeyItems = rawJourney
      .filter((j) => {
        if (j.visibility === 'public_all') return true;
        if (j.visibility === 'internal_all') return !isAdvisory;
        if (j.visibility === 'board_and_coordinators') return canSeeBoard || isCoord;
        if (j.visibility === 'executives_only') return isExecUser;
        return false;
      })
      .slice(0, 6);

    const results = [
      ...tasks.map((t) => ({
        type: 'task',
        id: Number(t.id),
        title: `${t.code} · ${t.title}`,
        subtitle: `Görev · ${t.status}`,
        path: '/tasks',
      })),
      ...projects.map((p) => ({
        type: 'project',
        id: Number(p.id),
        title: `${p.code} · ${p.title}`,
        subtitle: `Proje · ${p.status}`,
        path: '/projects',
      })),
      ...events.map((e) => ({
        type: 'event',
        id: Number(e.id),
        title: e.venue ? `${e.title} (${e.venue})` : e.title,
        subtitle: `Etkinlik · ${e.eventDate || ''}`,
        path: '/events',
      })),
      ...meetings.map((m) => ({
        type: 'meeting',
        id: Number(m.id),
        title: m.title,
        subtitle: `Toplantı · ${String(m.scheduledAt || '').slice(0, 10)}`,
        path: m.meetingType === 'executive_board' ? '/secretariat' : '/calendar',
      })),
      ...resolutions.map((r) => ({
        type: 'resolution',
        id: Number(r.id),
        title: `${r.resolutionNo} · ${r.title}`,
        subtitle: `Yürütme Kararı · ${r.status}`,
        path: '/secretariat',
      })),
      ...documents.map((d) => ({
        type: 'document',
        id: Number(d.id),
        title: `${d.title} (${d.category})`,
        subtitle: 'Kurumsal Belge',
        path: '/documents',
      })),
      ...announcements.map((a) => ({
        type: 'announcement',
        id: Number(a.id),
        title: a.title,
        subtitle: 'Resmi Duyuru',
        path: '/announcements',
      })),
      ...commsItems.map((c) => ({
        type: 'communication',
        id: Number(c.id),
        title: `${c.title} (${c.channel})`,
        subtitle: `İletişim İçeriği · ${c.stage}`,
        path: '/units/kurumsal-iletisim',
      })),
      ...mailItems.map((m) => ({
        type: 'communication',
        id: Number(m.id) + 100000,
        title: m.subject,
        subtitle: `E-posta · ${m.fromAddress}`,
        path: '/mail',
      })),
      ...channels.map((ch) => ({
        type: 'communication',
        id: Number(ch.id) + 200000,
        title: `#${ch.slug} · ${ch.name}`,
        subtitle: 'ÇMP Connect Kanalı',
        path: '/connect',
      })),
      ...rawProductions.map((p) => ({
        type: 'production',
        id: Number(p.id),
        title: `${p.title} (${p.seasonTag})`,
        subtitle: `Prodüksiyon · ${p.stageKey}`,
        path: '/enterprise',
      })),
      ...rawRepertoire.map((r) => ({
        type: 'production',
        id: Number(r.id) + 100000,
        title: `${r.workTitle} — ${r.composerName}`,
        subtitle: `Repertuvar · ${r.reviewStatus}`,
        path: '/ensemble',
      })),
      ...rawOpenCalls.map((oc) => ({
        type: 'production',
        id: Number(oc.id) + 200000,
        title: oc.title,
        subtitle: `Açık Çağrı · ${oc.status}`,
        path: '/enterprise',
      })),
      ...journeyItems.map((j) => ({
        type: 'journey',
        id: Number(j.id),
        title: `${j.eventDate} · ${j.title}`,
        subtitle: "CMP'nin Yolculuğu",
        path: '/journey',
      })),
      ...knowledge.map((k) => ({
        type: 'knowledge',
        id: Number(k.id),
        title: `${k.title} (${k.category})`,
        subtitle: 'Bilgi Bankası',
        path: '/knowledge',
      })),
      ...units.map((u) => ({
        type: 'unit',
        id: Number(u.id),
        title: u.name,
        subtitle: 'Koordinatörlük',
        path: `/units/${u.slug}`,
      })),
      ...crmContacts.map((c) => ({
        type: 'relation',
        id: Number(c.id),
        title: `${c.organizationName}${c.contactPerson ? ` · ${c.contactPerson}` : ''}`,
        subtitle: 'Paydaş (CRM)',
        path: '/relations',
      })),
    ];

    const countsByType: Record<string, number> = {};
    for (const r of results) {
      countsByType[r.type] = (countsByType[r.type] || 0) + 1;
    }

    res.json({ results, countsByType });
  });

  // ============================================================================
  // CMP INTELLIGENCE ORCHESTRATOR (permission-filtered + Gemini 4)
  // ============================================================================
  router.get('/ai/status', requireAuth, (_req: AuthedRequest, res) => {
    res.json({
      status: getAiProviderStatus(),
      personas: Object.entries(AI_PERSONA_LABELS).map(([key, meta]) => ({
        key,
        ...meta,
      })),
    });
  });

  router.get('/ai/quick-brief', requireAuth, async (req: AuthedRequest, res) => {
    const brief = await buildQuickInstitutionalBriefAsync(req.authz!);
    await writeAuditLogAsync(req.user!, 'ai_quick_brief_viewed', 'ai_orchestrator', 'quick_brief', {
      sectionCount: brief.sections.length,
    });
    res.json(brief);
  });

  router.post('/ai/assist', requireAuth, async (req: AuthedRequest, res) => {
    const { mode, persona, prompt, extraContext } = req.body ?? {};
    const requestedKey = (persona || mode || 'executive_briefing') as AiPersonaKey;
    const validPersona: AiPersonaKey =
      requestedKey in AI_PERSONA_LABELS ? requestedKey : 'executive_briefing';

    const cleanPrompt = String(prompt || '').trim();
    if (!cleanPrompt) {
      return res.status(400).json({ error: 'Lütfen yapay zeka asistanına bir içerik veya soru girin.' });
    }

    try {
      const result = await runInstitutionalAssistant({
        persona: validPersona,
        prompt: cleanPrompt,
        extraContext: extraContext ? String(extraContext) : undefined,
        authz: req.authz!,
      });

      await writeAuditLogAsync(req.user!, 'ai_assist_used', 'ai_orchestrator', validPersona, {
        provider: result.provider,
        model: result.model,
        sourceCount: result.sources.length,
      });

      return res.json(result);
    } catch (err: any) {
      return res.status(503).json({
        error: err?.message || 'Yapay zeka yanıtı üretilirken hata oluştu.',
      });
    }
  });

  return router;
}
