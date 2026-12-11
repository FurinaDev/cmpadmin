import type { Router } from 'express';
import {
  canAccessHrRecords,
  canAccessUnitMailbox,
  canAccessUnitWorkspace,
  canCreateTaskInUnit,
  isExecutive,
  isUnitCoordinator,
} from '../../domain/authorization.ts';
import { buildTaskCode, computeWorkProgress } from '../../domain/tasks.ts';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { hashToken, safeJsonParse } from '../security.ts';
import { requireAuth, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import {
  fetchHostingerAttachment,
  getHostingerMailConfigStatus,
  sendHostingerMail,
  syncHostingerInbox,
} from '../integrations/hostingerMail.ts';

async function getUnitIdBySlugAsync(slug: string): Promise<number | null> {
  const row = await dbClient.get<{ id: number }>('SELECT id FROM units WHERE slug = ?', [slug]);
  return row ? Number(row.id) : null;
}

export function createUnitModulesRouter(): Router {
  const router = createAsyncRouter();

  // ============================================================================
  // PROJECTS PORTFOLIO (Independent relational module + Milestones + Budget)
  // ============================================================================
  router.get('/projects', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const rows = await dbClient.query<any>(
      `SELECT p.id, p.code, p.title, p.summary, p.unit_id AS unitId, u.name AS unitName,
              p.status, p.funder_name AS funderName, p.grant_program AS grantProgram,
              p.budget_total AS budgetTotal, p.budget_spent AS budgetSpent, p.currency,
              p.start_date AS startDate, p.end_date AS endDate, p.impact_notes AS impactNotes,
              p.evidence_summary AS evidenceSummary, p.created_at AS createdAt
       FROM projects p
       LEFT JOIN units u ON u.id = p.unit_id
       ORDER BY p.created_at DESC`,
    );

    const visibleRows = rows.filter((p) => {
      if (isExecutive(req.user!) || !p.unitId) return true;
      if (req.user!.globalRole === 'member') return true;
      return canAccessUnitWorkspace(authz, Number(p.unitId));
    });

    const projects = await Promise.all(
      visibleRows.map(async (p) => {
        const [milestones, updates, openTaskRow] = await Promise.all([
          dbClient.query(
            `SELECT id, project_id AS projectId, title, owner_name AS ownerName,
                    start_date AS startDate, due_date AS dueDate, progress, status
             FROM project_milestones
             WHERE project_id = ?
             ORDER BY sort_order ASC, id ASC`,
            [Number(p.id)],
          ),
          dbClient.query(
            `SELECT pu.id, pu.project_id AS projectId, pu.entry_type AS entryType,
                    pu.content, pu.entry_date AS entryDate, pu.author_id AS authorId,
                    COALESCE(u.full_name, 'Kurumsal Kullanıcı') AS authorName, pu.created_at AS createdAt
             FROM project_updates pu
             LEFT JOIN users u ON u.id = pu.author_id
             WHERE pu.project_id = ?
             ORDER BY pu.entry_date DESC, pu.id DESC`,
            [Number(p.id)],
          ),
          dbClient.get<{ c: number }>(
            "SELECT COUNT(*) AS c FROM tasks WHERE project_name LIKE ? AND status NOT IN ('completed', 'cancelled')",
            [`%${String(p.title || '').split(':')[0]}%`],
          ),
        ]);
        return { ...p, milestones, updates, openTaskCount: Number(openTaskRow?.c || 0) };
      }),
    );

    res.json({ projects });
  });

  router.post('/projects', requireAuth, async (req: AuthedRequest, res) => {
    const { title, summary, unitId, status, funderName, grantProgram, budgetTotal, budgetSpent, currency, startDate, endDate, impactNotes, evidenceSummary } =
      req.body ?? {};
    if (!title || String(title).trim().length < 2) {
      return res.status(400).json({ error: 'Proje başlığı zorunludur.' });
    }
    const numericUnitId = unitId ? Number(unitId) : await getUnitIdBySlugAsync('proje-yonetimi');
    const canWrite =
      isExecutive(req.user!) ||
      (numericUnitId !== null && canAccessUnitWorkspace(req.authz!, numericUnitId));
    if (!canWrite) return res.status(403).json({ error: 'Proje oluşturma yetkiniz bulunmamaktadır.' });

    const countRow = await dbClient.get<{ c: number }>('SELECT COUNT(*) AS c FROM projects');
    const code = `PRJ-${new Date().getFullYear()}-${String(Number(countRow?.c || 0) + 1).padStart(2, '0')}`;

    const ins = await dbClient.run(
      `INSERT INTO projects (code, title, summary, unit_id, status, funder_name, grant_program, budget_total, budget_spent, currency, start_date, end_date, impact_notes, evidence_summary, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        code,
        String(title).trim(),
        String(summary || '').trim(),
        numericUnitId,
        status || 'planning',
        String(funderName || '').trim(),
        String(grantProgram || '').trim(),
        Number(budgetTotal) || 0,
        Number(budgetSpent) || 0,
        String(currency || 'TRY').trim(),
        String(startDate || ''),
        String(endDate || ''),
        String(impactNotes || '').trim(),
        String(evidenceSummary || '').trim(),
        req.user!.id,
      ],
    );

    const projectId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'project_created', 'project', projectId, { code, title });
    res.status(201).json({ id: projectId, code });
  });

  router.patch('/projects/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<{ id: number; unitId: number | null }>(
      'SELECT id, unit_id AS unitId FROM projects WHERE id = ?',
      [id],
    );
    if (!existing) return res.status(404).json({ error: 'Proje bulunamadı.' });
    if (!isExecutive(req.user!) && (!existing.unitId || !canAccessUnitWorkspace(req.authz!, Number(existing.unitId)))) {
      return res.status(403).json({ error: 'Bu projeyi güncelleme yetkiniz bulunmamaktadır.' });
    }

    const { status, budgetTotal, budgetSpent, impactNotes, evidenceSummary } = req.body ?? {};
    await dbClient.run(
      `UPDATE projects
       SET status = COALESCE(?, status),
           budget_total = COALESCE(?, budget_total),
           budget_spent = COALESCE(?, budget_spent),
           impact_notes = COALESCE(?, impact_notes),
           evidence_summary = COALESCE(?, evidence_summary)
       WHERE id = ?`,
      [
        status || null,
        budgetTotal !== undefined ? Number(budgetTotal) : null,
        budgetSpent !== undefined ? Number(budgetSpent) : null,
        impactNotes !== undefined ? String(impactNotes) : null,
        evidenceSummary !== undefined ? String(evidenceSummary) : null,
        id,
      ],
    );
    res.json({ ok: true });
  });

  router.post('/projects/:id/milestones', requireAuth, async (req: AuthedRequest, res) => {
    const projectId = Number(req.params.id);
    const { title, ownerName, startDate, dueDate, progress, status } = req.body ?? {};
    if (!title) return res.status(400).json({ error: 'Kilometre taşı başlığı zorunludur.' });

    const ins = await dbClient.run(
      `INSERT INTO project_milestones (project_id, title, owner_name, start_date, due_date, progress, status, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, 10)`,
      [
        projectId,
        String(title).trim(),
        String(ownerName || '').trim(),
        String(startDate || ''),
        String(dueDate || ''),
        Math.min(100, Math.max(0, Number(progress) || 0)),
        status || 'planned',
      ],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.patch('/projects/:id/milestones/:mid', requireAuth, async (req: AuthedRequest, res) => {
    const projectId = Number(req.params.id);
    const mid = Number(req.params.mid);
    const existing = await dbClient.get<{ id: number; unitId: number | null }>(
      'SELECT id, unit_id AS unitId FROM projects WHERE id = ?',
      [projectId],
    );
    if (!existing) return res.status(404).json({ error: 'Proje bulunamadı.' });
    if (!isExecutive(req.user!) && existing.unitId && !canAccessUnitWorkspace(req.authz!, Number(existing.unitId))) {
      return res.status(403).json({ error: 'Bu projede değişiklik yetkiniz yok.' });
    }
    const { progress, status, title, dueDate } = req.body ?? {};
    const validStatuses = ['planned', 'in_progress', 'completed', 'delayed'];
    const safeStatus = status && validStatuses.includes(status) ? status : null;
    await dbClient.run(
      `UPDATE project_milestones
       SET progress = COALESCE(?, progress),
           status = COALESCE(?, status),
           title = COALESCE(?, title),
           due_date = COALESCE(?, due_date)
       WHERE id = ? AND project_id = ?`,
      [
        progress !== undefined ? Math.min(100, Math.max(0, Number(progress))) : null,
        safeStatus,
        title !== undefined ? String(title).trim() : null,
        dueDate !== undefined ? String(dueDate).trim() : null,
        mid,
        projectId,
      ],
    );
    res.json({ ok: true });
  });

  router.delete('/projects/:id/milestones/:mid', requireAuth, async (req: AuthedRequest, res) => {
    const projectId = Number(req.params.id);
    const mid = Number(req.params.mid);
    const existing = await dbClient.get<{ id: number; unitId: number | null }>(
      'SELECT id, unit_id AS unitId FROM projects WHERE id = ?',
      [projectId],
    );
    if (!existing) return res.status(404).json({ error: 'Proje bulunamadı.' });
    if (!isExecutive(req.user!) && existing.unitId && !canAccessUnitWorkspace(req.authz!, Number(existing.unitId))) {
      return res.status(403).json({ error: 'Bu projede silme yetkiniz yok.' });
    }
    await dbClient.run('DELETE FROM project_milestones WHERE id = ? AND project_id = ?', [mid, projectId]);
    res.json({ ok: true });
  });

  router.get('/projects/:id/updates', requireAuth, async (req: AuthedRequest, res) => {
    const projectId = Number(req.params.id);
    const existing = await dbClient.get<{ id: number; unitId: number | null }>(
      'SELECT id, unit_id AS unitId FROM projects WHERE id = ?',
      [projectId],
    );
    if (!existing) return res.status(404).json({ error: 'Proje bulunamadı.' });
    const updates = await dbClient.query(
      `SELECT pu.id, pu.project_id AS projectId, pu.entry_type AS entryType,
              pu.content, pu.entry_date AS entryDate, pu.author_id AS authorId,
              COALESCE(u.full_name, 'Kurumsal Kullanıcı') AS authorName, pu.created_at AS createdAt
       FROM project_updates pu
       LEFT JOIN users u ON u.id = pu.author_id
       WHERE pu.project_id = ?
       ORDER BY pu.entry_date DESC, pu.id DESC`,
      [projectId],
    );
    res.json({ updates });
  });

  router.post('/projects/:id/updates', requireAuth, async (req: AuthedRequest, res) => {
    const projectId = Number(req.params.id);
    const existing = await dbClient.get<{ id: number; unitId: number | null }>(
      'SELECT id, unit_id AS unitId FROM projects WHERE id = ?',
      [projectId],
    );
    if (!existing) return res.status(404).json({ error: 'Proje bulunamadı.' });
    if (!isExecutive(req.user!) && existing.unitId && !canAccessUnitWorkspace(req.authz!, Number(existing.unitId))) {
      return res.status(403).json({ error: 'Bu projeye güncelleme ekleme yetkiniz yok.' });
    }
    const { content, entryType, entryDate } = req.body ?? {};
    const cleanContent = String(content || '').trim();
    if (cleanContent.length < 2) {
      return res.status(400).json({ error: 'Güncelleme veya karar metni zorunludur.' });
    }
    const safeType = ['progress', 'decision', 'addition', 'risk'].includes(entryType) ? entryType : 'progress';
    const cleanDate = String(entryDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const ins = await dbClient.run(
      `INSERT INTO project_updates (project_id, entry_type, content, entry_date, author_id)
       VALUES (?, ?, ?, ?, ?)`,
      [projectId, safeType, cleanContent, cleanDate, req.user!.id],
    );
    const updateId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'project_update_added', 'project', projectId, { updateId, entryType: safeType });
    res.status(201).json({ id: updateId });
  });

  router.delete('/projects/:id/updates/:uid', requireAuth, async (req: AuthedRequest, res) => {
    const projectId = Number(req.params.id);
    const uid = Number(req.params.uid);
    const existing = await dbClient.get<{ id: number; unitId: number | null }>(
      'SELECT id, unit_id AS unitId FROM projects WHERE id = ?',
      [projectId],
    );
    if (!existing) return res.status(404).json({ error: 'Proje bulunamadı.' });
    if (!isExecutive(req.user!) && existing.unitId && !canAccessUnitWorkspace(req.authz!, Number(existing.unitId))) {
      return res.status(403).json({ error: 'Bu projeden kayıt silme yetkiniz yok.' });
    }
    await dbClient.run('DELETE FROM project_updates WHERE id = ? AND project_id = ?', [uid, projectId]);
    res.json({ ok: true });
  });

  // ============================================================================
  // EVENTS PRODUCTION (Run of Show, Technical Rider, Accessibility Checklist)
  // ============================================================================
  router.get('/events', requireAuth, async (_req: AuthedRequest, res) => {
    const rows = await dbClient.query<any>(
      `SELECT e.id, e.title, e.event_type AS eventType, e.status, e.unit_id AS unitId,
              u.name AS unitName, e.event_date AS eventDate, e.venue, e.capacity,
              e.registered_count AS registeredCount, e.technical_rider AS technicalRider,
              e.accessibility_summary AS accessibilitySummary, e.created_at AS createdAt
       FROM events e
       LEFT JOIN units u ON u.id = e.unit_id
       ORDER BY e.event_date ASC`,
    );

    const events = await Promise.all(
      rows.map(async (e) => {
        const [runOfShow, accRows] = await Promise.all([
          dbClient.query(
            `SELECT id, event_id AS eventId, time_slot AS timeSlot, duration_min AS durationMin,
                    title, responsible_name AS responsibleName, technical_cue AS technicalCue,
                    status, sort_order AS sortOrder
             FROM event_run_of_show
             WHERE event_id = ?
             ORDER BY time_slot ASC, sort_order ASC`,
            [Number(e.id)],
          ),
          dbClient.query<any>(
            `SELECT id, event_id AS eventId, category, requirement, is_completed AS isCompleted, notes
             FROM event_accessibility_items
             WHERE event_id = ?
             ORDER BY id ASC`,
            [Number(e.id)],
          ),
        ]);

        return {
          ...e,
          runOfShow,
          accessibilityItems: accRows.map((item) => ({ ...item, isCompleted: Boolean(item.isCompleted) })),
        };
      }),
    );

    res.json({ events });
  });

  router.post('/events', requireAuth, async (req: AuthedRequest, res) => {
    const { title, eventType, status, unitId, eventDate, venue, capacity, technicalRider, accessibilitySummary } = req.body ?? {};
    if (!title || !eventDate) return res.status(400).json({ error: 'Etkinlik başlığı ve tarihi zorunludur.' });

    const numericUnitId = unitId ? Number(unitId) : await getUnitIdBySlugAsync('etkinlik-yonetimi');
    const canWrite =
      isExecutive(req.user!) ||
      (numericUnitId !== null && canAccessUnitWorkspace(req.authz!, numericUnitId));
    if (!canWrite) return res.status(403).json({ error: 'Etkinlik oluşturma yetkiniz bulunmamaktadır.' });

    const ins = await dbClient.run(
      `INSERT INTO events (title, event_type, status, unit_id, event_date, venue, capacity, technical_rider, accessibility_summary, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(title).trim(),
        eventType || 'concert',
        status || 'planning',
        numericUnitId,
        String(eventDate),
        String(venue || '').trim(),
        Number(capacity) || 150,
        String(technicalRider || '').trim(),
        String(accessibilitySummary || '').trim(),
        req.user!.id,
      ],
    );

    const eventId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'event_created', 'event', eventId, { title });
    res.status(201).json({ id: eventId });
  });

  router.patch('/events/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { status, registeredCount, technicalRider, accessibilitySummary } = req.body ?? {};
    await dbClient.run(
      `UPDATE events
       SET status = COALESCE(?, status),
           registered_count = COALESCE(?, registered_count),
           technical_rider = COALESCE(?, technical_rider),
           accessibility_summary = COALESCE(?, accessibility_summary)
       WHERE id = ?`,
      [
        status || null,
        registeredCount !== undefined ? Number(registeredCount) : null,
        technicalRider !== undefined ? String(technicalRider) : null,
        accessibilitySummary !== undefined ? String(accessibilitySummary) : null,
        id,
      ],
    );
    res.json({ ok: true });
  });

  router.post('/events/:id/run-of-show', requireAuth, async (req: AuthedRequest, res) => {
    const eventId = Number(req.params.id);
    const { timeSlot, durationMin, title, responsibleName, technicalCue } = req.body ?? {};
    if (!timeSlot || !title) return res.status(400).json({ error: 'Saat ve akış başlığı zorunludur.' });

    const ins = await dbClient.run(
      `INSERT INTO event_run_of_show (event_id, time_slot, duration_min, title, responsible_name, technical_cue, status, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 10)`,
      [
        eventId,
        String(timeSlot).trim(),
        Number(durationMin) || 15,
        String(title).trim(),
        String(responsibleName || '').trim(),
        String(technicalCue || '').trim(),
      ],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.patch('/events/:id/run-of-show/:itemId', requireAuth, async (req: AuthedRequest, res) => {
    await dbClient.run('UPDATE event_run_of_show SET status = ? WHERE id = ? AND event_id = ?', [
      String(req.body?.status || 'ready'),
      Number(req.params.itemId),
      Number(req.params.id),
    ]);
    res.json({ ok: true });
  });

  router.post('/events/:id/accessibility', requireAuth, async (req: AuthedRequest, res) => {
    const eventId = Number(req.params.id);
    const { category, requirement, notes } = req.body ?? {};
    if (!requirement) return res.status(400).json({ error: 'Erişilebilirlik gereksinimi zorunludur.' });
    const ins = await dbClient.run(
      'INSERT INTO event_accessibility_items (event_id, category, requirement, is_completed, notes) VALUES (?, ?, ?, 0, ?)',
      [eventId, String(category || 'Mekân Erişimi').trim(), String(requirement).trim(), String(notes || '').trim()],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.patch('/events/:id/accessibility/:itemId', requireAuth, async (req: AuthedRequest, res) => {
    await dbClient.run('UPDATE event_accessibility_items SET is_completed = ? WHERE id = ? AND event_id = ?', [
      req.body?.isCompleted ? 1 : 0,
      Number(req.params.itemId),
      Number(req.params.id),
    ]);
    res.json({ ok: true });
  });

  // 1-Click Event Prep Task + Checklist Generator
  router.post('/events/:id/generate-template-tasks', requireAuth, async (req: AuthedRequest, res) => {
    const eventId = Number(req.params.id);
    const ev = await dbClient.get<any>('SELECT * FROM events WHERE id = ?', [eventId]);
    if (!ev) return res.status(404).json({ error: 'Etkinlik bulunamadı.' });
    const numericUnitId = ev.unit_id ? Number(ev.unit_id) : await getUnitIdBySlugAsync('etkinlik-yonetimi');
    const createCheck = canCreateTaskInUnit(req.authz!, numericUnitId);
    if (!createCheck.allowed && !isExecutive(req.user!)) {
      return res.status(403).json({ error: createCheck.reason });
    }

    const templateSpecs = [
      {
        title: `${ev.title} — Mekân, Sahne & Teknik Rider Hazırlığı`,
        priority: 'high',
        checklists: [
          'Mekân rezervasyonunu ve teknik sorumluyu kesinleştir',
          'Ses / ışık / sahne planı kontrol listesini tamamla',
          'Erişilebilirlik (basamaksız giriş, tekerlekli sandalye alanı) teyidi',
        ],
      },
      {
        title: `${ev.title} — Duyuru, Bilet / QR Kayıt & Program Notu`,
        priority: 'normal',
        checklists: [
          'Etkinlik afişi ve kısa metni paylaş',
          'QR check-in katılımcı listesini aç',
          'Büyük punto / erişilebilir program notunu hazırla',
        ],
      },
      {
        title: `${ev.title} — Prova Akışı ve Gün İçi Koordinasyon`,
        priority: 'normal',
        checklists: [
          'Soundcheck ve kapı açılış saatlerini teyit et',
          'Görevli ekip dağılımını yayınla',
        ],
      },
    ];

    const createdTasks: { id: number; code: string; title: string }[] = [];
    await dbClient.transaction(async (tx) => {
      const maxRow = await tx.get<{ m: number }>('SELECT COALESCE(MAX(id), 0) AS m FROM tasks');
      let seq = Number(maxRow?.m || 0) + 1;
      for (const spec of templateSpecs) {
        const code = buildTaskCode(seq++);
        const ins = await tx.run(
          `INSERT INTO tasks (code, title, description, status, priority, unit_id, event_name, creator_id, assignee_id, due_date, labels_json, is_cross_unit)
           VALUES (?, ?, ?, 'planned', ?, ?, ?, ?, ?, ?, '[]', 0)`,
          [
            code,
            spec.title,
            `Etkinlik şablonundan otomatik oluşturuldu (${ev.event_date})`,
            spec.priority,
            numericUnitId,
            ev.title,
            req.user!.id,
            req.user!.id,
            String(ev.event_date || '').slice(0, 10) || null,
          ],
        );
        const taskId = Number(ins.lastInsertRowid);
        for (let idx = 0; idx < spec.checklists.length; idx++) {
          await tx.run(
            'INSERT INTO task_checklists (task_id, title, is_done, sort_order) VALUES (?, ?, 0, ?)',
            [taskId, spec.checklists[idx], idx + 1],
          );
        }
        createdTasks.push({ id: taskId, code, title: spec.title });
      }
    });

    await writeAuditLogAsync(req.user!, 'event.template_tasks.generated', 'event', eventId, {
      count: createdTasks.length,
    });
    return res.status(201).json({ ok: true, createdTasks });
  });

  // Consolidated Works Overview (Projects, Events, Funding, Open Calls, Productions with auto-calculated progress %)
  router.get('/works', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const [allTasks, rawProjects, rawMilestones, rawProjectUpdates, rawEvents, rawFunding, rawOpenCalls, rawProductions, driveLinks] =
      await Promise.all([
        dbClient.query<any>('SELECT id, status, project_name AS projectName, event_name AS eventName, unit_id AS unitId FROM tasks'),
        dbClient.query<any>(
          `SELECT p.id, p.code, p.title, p.summary, p.unit_id AS unitId, u.name AS unitName,
                  p.status, p.funder_name AS funderName, p.grant_program AS grantProgram,
                  p.start_date AS startDate, p.end_date AS endDate, p.created_at AS createdAt
           FROM projects p LEFT JOIN units u ON u.id = p.unit_id ORDER BY p.created_at DESC`,
        ),
        dbClient.query<any>(
          'SELECT id, project_id AS projectId, title, owner_name AS ownerName, due_date AS dueDate, progress, status FROM project_milestones ORDER BY sort_order ASC, id ASC',
        ),
        dbClient.query<any>(
          `SELECT pu.id, pu.project_id AS projectId, pu.entry_type AS entryType,
                  pu.content, pu.entry_date AS entryDate, pu.author_id AS authorId,
                  COALESCE(u.full_name, 'Kurumsal Kullanıcı') AS authorName, pu.created_at AS createdAt
           FROM project_updates pu
           LEFT JOIN users u ON u.id = pu.author_id
           ORDER BY pu.entry_date DESC, pu.id DESC`,
        ),
        dbClient.query<any>(
          `SELECT e.id, e.title, e.event_type AS eventType, e.status, e.unit_id AS unitId, u.name AS unitName,
                  e.event_date AS eventDate, e.venue, e.capacity, e.registered_count AS registeredCount,
                  e.technical_rider AS technicalRider, e.accessibility_summary AS accessibilitySummary
           FROM events e LEFT JOIN units u ON u.id = e.unit_id ORDER BY e.event_date ASC`,
        ),
        dbClient.query<any>(
          `SELECT id, title, funder_name AS funderName, program_category AS programCategory,
                  official_url AS officialUrl, deadline_date AS deadlineDate,
                  eligibility_status AS eligibilityStatus, application_status AS applicationStatus,
                  currency, budget_max AS budgetMax
           FROM funding_opportunities ORDER BY deadline_date IS NULL, deadline_date ASC, id DESC`,
        ),
        dbClient.query<any>(
          `SELECT id, unit_id AS unitId, title, category, deadline, status, submission_count AS submissionCount, summary
           FROM artistic_open_calls ORDER BY id DESC`,
        ),
        dbClient.query<any>(
          `SELECT id, title, season_tag AS seasonTag, stage_index AS stageIndex, stage_key AS stageKey,
                  lead_unit_id AS leadUnitId, target_concert_date AS targetConcertDate,
                  accessibility_verified AS accessibilityVerified, notes
           FROM production_lifecycle_items ORDER BY id DESC`,
        ),
        dbClient.query<any>('SELECT id, entity_type AS entityType, entity_id AS entityId, title, drive_url AS driveUrl FROM entity_drive_links'),
      ]);

    const visibleProjects = rawProjects
      .filter((p) => isExecutive(req.user!) || !p.unitId || req.user!.globalRole === 'member' || canAccessUnitWorkspace(authz, Number(p.unitId)))
      .map((p) => {
        const ms = rawMilestones.filter((m) => Number(m.projectId) === Number(p.id));
        const ups = rawProjectUpdates.filter((u) => Number(u.projectId) === Number(p.id));
        const keyTitle = String(p.title || '').split(':')[0].toLowerCase();
        const linkedTasks = allTasks.filter(
          (t) => t.projectName && (String(t.projectName).toLowerCase().includes(keyTitle) || String(t.projectName).toLowerCase() === String(p.code).toLowerCase()),
        );
        const calc = computeWorkProgress({ milestones: ms, linkedTasks });
        return {
          ...p,
          id: Number(p.id),
          progressPct: calc.progressPct,
          completedCount: calc.completedCount,
          totalCount: calc.totalCount,
          milestones: ms,
          updates: ups,
          driveLinkCount: driveLinks.filter((d) => d.entityType === 'project' && Number(d.entityId) === Number(p.id)).length,
        };
      });

    const enrichedEvents = rawEvents.map((e) => {
      const keyTitle = String(e.title || '').toLowerCase();
      const linkedTasks = allTasks.filter((t) => t.eventName && String(t.eventName).toLowerCase().includes(keyTitle));
      const calc = computeWorkProgress({ linkedTasks });
      return {
        ...e,
        id: Number(e.id),
        progressPct: calc.progressPct,
        completedCount: calc.completedCount,
        totalCount: calc.totalCount,
        driveLinkCount: driveLinks.filter((d) => d.entityType === 'event' && Number(d.entityId) === Number(e.id)).length,
      };
    });

    return res.json({
      projects: visibleProjects,
      events: enrichedEvents,
      funding: rawFunding.map((f) => ({ ...f, id: Number(f.id) })),
      openCalls: rawOpenCalls.map((o) => ({ ...o, id: Number(o.id) })),
      productions: rawProductions.map((p) => ({
        ...p,
        id: Number(p.id),
        progressPct: Math.min(100, Math.round((Number(p.stageIndex || 1) / 8) * 100)),
      })),
    });
  });

  // ============================================================================
  // SURVEYS & AVAILABILITY POLLS
  // ============================================================================
  router.get('/surveys', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const user = req.user!;
    const rows = await dbClient.query<any>(
      `SELECT s.id, s.title, s.description, s.audience_type AS audienceType,
              s.unit_id AS unitId, u.name AS unitName, s.is_anonymous AS isAnonymous,
              s.status, s.closes_at AS closesAt, s.created_by AS createdBy,
              cu.full_name AS creatorName, s.created_at AS createdAt,
              (SELECT COUNT(*) FROM survey_responses sr WHERE sr.survey_id = s.id) AS responseCount
       FROM surveys s
       LEFT JOIN units u ON u.id = s.unit_id
       JOIN users cu ON cu.id = s.created_by
       ORDER BY s.created_at DESC`,
    );

    const myHash = hashToken(`survey-user-${user.id}`);

    const filtered = rows.filter((s) => {
      if (isExecutive(user) || Number(s.createdBy) === user.id || s.audienceType === 'organization') return true;
      if (s.audienceType === 'unit' && s.unitId) return canAccessUnitWorkspace(authz, Number(s.unitId));
      if (s.audienceType === 'ensemble') return authz.ensembleAssignments.length > 0 || user.globalRole === 'ensemble_only';
      if (s.audienceType === 'executive_board') return authz.snapshot.activeCoordinators.some((c) => c.userId === user.id);
      return false;
    });

    const visible = await Promise.all(
      filtered.map(async (s) => {
        const sid = Number(s.id);
        const [rawQuestions, respRow] = await Promise.all([
          dbClient.query<any>(
            `SELECT id, prompt, question_type AS questionType, options_json AS optionsJson, required, sort_order AS sortOrder
             FROM survey_questions WHERE survey_id = ? ORDER BY sort_order ASC, id ASC`,
            [sid],
          ),
          dbClient.get(
            'SELECT id FROM survey_responses WHERE survey_id = ? AND (respondent_id = ? OR respondent_hash = ?) LIMIT 1',
            [sid, user.id, myHash],
          ),
        ]);

        const questions = rawQuestions.map((q) => ({
          ...q,
          options: safeJsonParse<string[]>(q.optionsJson, []),
          required: Boolean(q.required),
        }));

        return {
          ...s,
          responseCount: Number(s.responseCount || 0),
          isAnonymous: Boolean(s.isAnonymous),
          questions,
          hasResponded: Boolean(respRow),
        };
      }),
    );

    res.json({ surveys: visible });
  });

  router.post('/surveys', requireAuth, async (req: AuthedRequest, res) => {
    const { title, description, audienceType, unitId, isAnonymous, closesAt, questions } = req.body ?? {};
    if (!title || !Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({ error: 'Anket başlığı ve en az bir soru zorunludur.' });
    }
    const canCreate =
      isExecutive(req.user!) ||
      req.authz!.snapshot.activeCoordinators.some((c) => c.userId === req.user!.id);
    if (!canCreate) {
      return res.status(403).json({ error: 'Anket oluşturma yetkisi Yürütme ve Birim Koordinatörlerine aittir.' });
    }

    const surveyId = await dbClient.transaction(async (tx) => {
      const ins = await tx.run(
        `INSERT INTO surveys (title, description, audience_type, unit_id, is_anonymous, status, closes_at, created_by)
         VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
        [
          String(title).trim(),
          String(description || '').trim(),
          audienceType || 'organization',
          unitId ? Number(unitId) : null,
          isAnonymous ? 1 : 0,
          closesAt || null,
          req.user!.id,
        ],
      );
      const createdId = Number(ins.lastInsertRowid);
      for (let idx = 0; idx < questions.length; idx++) {
        const q = questions[idx];
        if (!q?.prompt) continue;
        await tx.run(
          `INSERT INTO survey_questions (survey_id, prompt, question_type, options_json, required, sort_order)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            createdId,
            String(q.prompt).trim(),
            q.questionType || 'single_choice',
            JSON.stringify(Array.isArray(q.options) ? q.options : []),
            q.required === false ? 0 : 1,
            idx + 1,
          ],
        );
      }
      return createdId;
    });

    await writeAuditLogAsync(req.user!, 'survey_created', 'survey', surveyId, { title, isAnonymous: Boolean(isAnonymous) });
    res.status(201).json({ id: surveyId });
  });

  router.post('/surveys/:id/responses', requireAuth, async (req: AuthedRequest, res) => {
    const surveyId = Number(req.params.id);
    const survey = await dbClient.get<{ id: number; isAnonymous: number; status: string }>(
      'SELECT id, is_anonymous AS isAnonymous, status FROM surveys WHERE id = ?',
      [surveyId],
    );
    if (!survey || survey.status !== 'active') {
      return res.status(404).json({ error: 'Aktif anket bulunamadı.' });
    }

    const respondentHash = hashToken(`survey-user-${req.user!.id}`);
    const already = await dbClient.get(
      'SELECT id FROM survey_responses WHERE survey_id = ? AND (respondent_id = ? OR respondent_hash = ?)',
      [surveyId, req.user!.id, respondentHash],
    );
    if (already) {
      return res.status(409).json({ error: 'Bu anketi zaten yanıtladınız.' });
    }

    await dbClient.run(
      `INSERT INTO survey_responses (survey_id, respondent_id, respondent_hash, answers_json)
       VALUES (?, ?, ?, ?)`,
      [
        surveyId,
        survey.isAnonymous ? null : req.user!.id,
        respondentHash,
        JSON.stringify(req.body?.answers || {}),
      ],
    );

    res.status(201).json({ ok: true });
  });

  router.get('/surveys/:id/results', requireAuth, async (req: AuthedRequest, res) => {
    const surveyId = Number(req.params.id);
    const survey = await dbClient.get<{ id: number; title: string; isAnonymous: number; createdBy: number; unitId: number | null }>(
      'SELECT id, title, is_anonymous AS isAnonymous, created_by AS createdBy, unit_id AS unitId FROM surveys WHERE id = ?',
      [surveyId],
    );
    if (!survey) return res.status(404).json({ error: 'Anket bulunamadı.' });

    const canViewResults =
      isExecutive(req.user!) ||
      Number(survey.createdBy) === req.user!.id ||
      (survey.unitId !== null && isUnitCoordinator(req.user!.id, Number(survey.unitId), req.authz!.snapshot));
    if (!canViewResults) {
      return res.status(403).json({ error: 'Anket sonuç analizi yalnızca anket sahibi, Birim Koordinatörü ve Yürütme tarafından görüntülenebilir.' });
    }

    const [rawQuestions, responses] = await Promise.all([
      dbClient.query<any>(
        'SELECT id, prompt, question_type AS questionType, options_json AS optionsJson FROM survey_questions WHERE survey_id = ? ORDER BY sort_order ASC',
        [surveyId],
      ),
      dbClient.query<any>(
        `SELECT r.id, r.respondent_id AS respondentId, u.full_name AS respondentName,
                r.answers_json AS answersJson, r.submitted_at AS submittedAt
         FROM survey_responses r
         LEFT JOIN users u ON u.id = r.respondent_id
         WHERE r.survey_id = ?
         ORDER BY r.submitted_at DESC`,
        [surveyId],
      ),
    ]);

    const questions = rawQuestions.map((q) => ({ ...q, options: safeJsonParse<string[]>(q.optionsJson, []) }));

    const parsedResponses = responses.map((r) => ({
      id: Number(r.id),
      respondentName: survey.isAnonymous ? 'Anonim Yanıt' : r.respondentName || 'Üye',
      answers: safeJsonParse<Record<string, unknown>>(r.answersJson, {}),
      submittedAt: r.submittedAt,
    }));

    const analytics = questions.map((q) => {
      const counts: Record<string, number> = {};
      const textAnswers: string[] = [];
      for (const resp of parsedResponses) {
        const val = resp.answers[String(q.id)];
        if (Array.isArray(val)) {
          val.forEach((v) => {
            counts[String(v)] = (counts[String(v)] || 0) + 1;
          });
        } else if (val !== undefined && val !== null && String(val).trim() !== '') {
          if (q.questionType === 'text') {
            textAnswers.push(String(val).trim());
          } else {
            counts[String(val)] = (counts[String(val)] || 0) + 1;
          }
        }
      }
      return {
        questionId: Number(q.id),
        prompt: q.prompt,
        questionType: q.questionType,
        counts,
        textAnswers,
      };
    });

    res.json({
      survey: { id: Number(survey.id), title: survey.title, isAnonymous: Boolean(survey.isAnonymous) },
      totalResponses: parsedResponses.length,
      analytics,
      responses: parsedResponses,
    });
  });

  router.get('/surveys/:id/export.csv', requireAuth, async (req: AuthedRequest, res) => {
    const surveyId = Number(req.params.id);
    const survey = await dbClient.get<{ id: number; title: string; isAnonymous: number; createdBy: number; unitId: number | null }>(
      'SELECT id, title, is_anonymous AS isAnonymous, created_by AS createdBy, unit_id AS unitId FROM surveys WHERE id = ?',
      [surveyId],
    );
    if (!survey) return res.status(404).json({ error: 'Anket bulunamadı.' });

    const canExport =
      isExecutive(req.user!) ||
      Number(survey.createdBy) === req.user!.id ||
      (survey.unitId !== null && isUnitCoordinator(req.user!.id, Number(survey.unitId), req.authz!.snapshot));
    if (!canExport) return res.status(403).json({ error: 'CSV dışa aktarma yetkiniz yok.' });

    const [questions, responses] = await Promise.all([
      dbClient.query<{ id: number; prompt: string }>(
        'SELECT id, prompt FROM survey_questions WHERE survey_id = ? ORDER BY sort_order ASC',
        [surveyId],
      ),
      dbClient.query<any>(
        `SELECT r.submitted_at AS submittedAt, u.full_name AS respondentName, r.answers_json AS answersJson
         FROM survey_responses r LEFT JOIN users u ON u.id = r.respondent_id WHERE r.survey_id = ?`,
        [surveyId],
      ),
    ]);

    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Tarih', 'Katılımcı', ...questions.map((q) => q.prompt)].map(esc).join(',');
    const lines = responses.map((r) => {
      const ans = safeJsonParse<Record<string, unknown>>(r.answersJson, {});
      return [
        r.submittedAt,
        survey.isAnonymous ? 'Anonim' : r.respondentName || 'Üye',
        ...questions.map((q) => {
          const val = ans[String(q.id)];
          return Array.isArray(val) ? val.join(' | ') : val ?? '';
        }),
      ]
        .map(esc)
        .join(',');
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="cmp-anket-${surveyId}.csv"`);
    res.send(`\uFEFF${[header, ...lines].join('\n')}`);
  });

  // ============================================================================
  // UNIT-SPECIFIC SPECIALIZED MODULES (Comms Content Studio, HR Confidential, Art)
  // ============================================================================

  // 1. Kurumsal İletişim — Content Studio
  router.get('/unit-modules/comms/content', requireAuth, async (req: AuthedRequest, res) => {
    const commsId = await getUnitIdBySlugAsync('kurumsal-iletisim');
    if (!commsId || !canAccessUnitWorkspace(req.authz!, commsId)) {
      return res.status(403).json({ error: 'İçerik Stüdyosu yalnızca Kurumsal İletişim birimi ve Yürütme tarafından görüntülenebilir.' });
    }
    const items = await dbClient.query(
      `SELECT c.id, c.unit_id AS unitId, c.title, c.channel, c.stage,
              c.scheduled_for AS scheduledFor, c.campaign_name AS campaignName,
              c.copy_text AS copyText, c.owner_id AS ownerId, u.full_name AS ownerName, c.created_at AS createdAt
       FROM comm_content_items c
       LEFT JOIN users u ON u.id = c.owner_id
       WHERE c.unit_id = ?
       ORDER BY c.created_at DESC`,
      [commsId],
    );
    res.json({ items });
  });

  router.post('/unit-modules/comms/content', requireAuth, async (req: AuthedRequest, res) => {
    const commsId = await getUnitIdBySlugAsync('kurumsal-iletisim');
    if (!commsId || !canAccessUnitWorkspace(req.authz!, commsId)) {
      return res.status(403).json({ error: 'İçerik oluşturma yetkiniz bulunmamaktadır.' });
    }
    const { title, channel, stage, scheduledFor, campaignName, copyText } = req.body ?? {};
    if (!title) return res.status(400).json({ error: 'İçerik başlığı zorunludur.' });

    const ins = await dbClient.run(
      `INSERT INTO comm_content_items (unit_id, title, channel, stage, scheduled_for, campaign_name, copy_text, owner_id, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        commsId,
        String(title).trim(),
        channel || 'instagram',
        stage || 'idea',
        scheduledFor || null,
        String(campaignName || '').trim(),
        String(copyText || '').trim(),
        req.user!.id,
        req.user!.id,
      ],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.patch('/unit-modules/comms/content/:id', requireAuth, async (req: AuthedRequest, res) => {
    const commsId = await getUnitIdBySlugAsync('kurumsal-iletisim');
    if (!commsId || !canAccessUnitWorkspace(req.authz!, commsId)) {
      return res.status(403).json({ error: 'İçerik güncelleme yetkiniz bulunmamaktadır.' });
    }
    const { stage, scheduledFor, copyText } = req.body ?? {};
    await dbClient.run(
      `UPDATE comm_content_items
       SET stage = COALESCE(?, stage),
           scheduled_for = COALESCE(?, scheduled_for),
           copy_text = COALESCE(?, copy_text)
       WHERE id = ? AND unit_id = ?`,
      [stage || null, scheduledFor ?? null, copyText !== undefined ? String(copyText) : null, Number(req.params.id), commsId],
    );
    res.json({ ok: true });
  });

  // 2. İnsan Kaynakları — Strictly Confidential Volunteer Applications & Onboarding
  router.get('/unit-modules/hr/applications', requireAuth, async (req: AuthedRequest, res) => {
    if (!canAccessHrRecords(req.authz!)) {
      return res.status(403).json({
        error: 'Gönüllü başvuru kayıtları KVKK gereği yalnızca İnsan Kaynakları Koordinatörlüğü ve Yürütme tarafından görüntülenebilir.',
      });
    }
    const rows = await dbClient.query<any>(
      `SELECT h.id, h.unit_id AS unitId, h.applicant_name AS applicantName, h.applicant_email AS applicantEmail,
              h.target_unit_slug AS targetUnitSlug, h.role_interest AS roleInterest, h.stage,
              h.skills_json AS skillsJson, h.kvkk_consent AS kvkkConsent,
              h.onboarding_checklist_json AS checklistJson, h.notes,
              h.assigned_to AS assignedTo, u.full_name AS assignedName,
              h.decision_notes AS decisionNotes, h.created_at AS createdAt
       FROM hr_applications h
       LEFT JOIN users u ON u.id = h.assigned_to
       ORDER BY h.created_at DESC`,
    );

    res.json({
      applications: rows.map((r) => ({
        ...r,
        assignedTo: r.assignedTo !== null && r.assignedTo !== undefined ? Number(r.assignedTo) : null,
        assignedName: r.assignedName || null,
        decisionNotes: r.decisionNotes || '',
        skills: safeJsonParse<string[]>(r.skillsJson, []),
        kvkkConsent: Boolean(r.kvkkConsent),
        onboardingChecklist: safeJsonParse<{ label: string; done: boolean }[]>(r.checklistJson, []),
      })),
    });
  });

  router.post('/unit-modules/hr/applications', requireAuth, async (req: AuthedRequest, res) => {
    if (!canAccessHrRecords(req.authz!)) {
      return res.status(403).json({ error: 'İK başvuru kaydı ekleme yetkiniz bulunmamaktadır.' });
    }
    const hrId = await getUnitIdBySlugAsync('insan-kaynaklari');
    if (!hrId) return res.status(404).json({ error: 'İK birimi bulunamadı.' });

    const { applicantName, applicantEmail, targetUnitSlug, roleInterest, skills, notes } = req.body ?? {};
    if (!applicantName) return res.status(400).json({ error: 'Başvuran adı zorunludur.' });

    const defaultChecklist = [
      { label: 'KVKK aydınlatma onayı alındı', done: true },
      { label: 'İlk değerlendirme görüşmesi yapıldı', done: false },
      { label: 'Birim koordinatörü onayı ve ÇMP Core daveti', done: false },
    ];

    const ins = await dbClient.run(
      `INSERT INTO hr_applications (unit_id, applicant_name, applicant_email, target_unit_slug, role_interest, stage, skills_json, kvkk_consent, onboarding_checklist_json, notes, created_by)
       VALUES (?, ?, ?, ?, ?, 'received', ?, 1, ?, ?, ?)`,
      [
        hrId,
        String(applicantName).trim(),
        String(applicantEmail || '').trim(),
        String(targetUnitSlug || '').trim(),
        String(roleInterest || '').trim(),
        JSON.stringify(Array.isArray(skills) ? skills : []),
        JSON.stringify(defaultChecklist),
        String(notes || '').trim(),
        req.user!.id,
      ],
    );
    const appId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'hr_application_created', 'hr_application', appId, { targetUnitSlug });
    res.status(201).json({ id: appId });
  });

  router.patch('/unit-modules/hr/applications/:id', requireAuth, async (req: AuthedRequest, res) => {
    if (!canAccessHrRecords(req.authz!)) {
      return res.status(403).json({ error: 'İK başvuru kaydı güncelleme yetkiniz bulunmamaktadır.' });
    }
    const appId = Number(req.params.id);
    const { stage, onboardingChecklist, notes, assignedTo, decisionNotes } = req.body ?? {};
    await dbClient.run(
      `UPDATE hr_applications
       SET stage = COALESCE(?, stage),
           onboarding_checklist_json = COALESCE(?, onboarding_checklist_json),
           notes = COALESCE(?, notes),
           assigned_to = CASE WHEN ? = 1 THEN ? ELSE assigned_to END,
           decision_notes = COALESCE(?, decision_notes)
       WHERE id = ?`,
      [
        stage || null,
        Array.isArray(onboardingChecklist) ? JSON.stringify(onboardingChecklist) : null,
        notes !== undefined ? String(notes) : null,
        assignedTo !== undefined ? 1 : 0,
        assignedTo ? Number(assignedTo) : null,
        decisionNotes !== undefined ? String(decisionNotes) : null,
        appId,
      ],
    );
    await writeAuditLogAsync(req.user!, 'hr_application_updated', 'hr_application', appId, {
      stage: stage || undefined,
      assignedTo: assignedTo !== undefined ? (assignedTo ? Number(assignedTo) : null) : undefined,
    });
    res.json({ ok: true });
  });

  // 3. Sanat Koordinatörlüğü — Repertoire Archive & Open Calls
  router.get('/unit-modules/artistic/repertoire', requireAuth, async (req: AuthedRequest, res) => {
    const sanatId = await getUnitIdBySlugAsync('sanat');
    if (!sanatId || !canAccessUnitWorkspace(req.authz!, sanatId)) {
      return res.status(403).json({ error: 'Repertuvar arşivine yalnızca Sanat Koordinatörlüğü, Sanat Kurulu ve Yürütme erişebilir.' });
    }
    const items = await dbClient.query(
      `SELECT id, unit_id AS unitId, work_title AS workTitle, composer_name AS composerName,
              year_composed AS yearComposed, duration_min AS durationMin, instrumentation,
              season_tag AS seasonTag, review_status AS reviewStatus, notes, created_at AS createdAt
       FROM artistic_repertoire
       WHERE unit_id = ?
       ORDER BY created_at DESC`,
      [sanatId],
    );
    res.json({ items });
  });

  router.post('/unit-modules/artistic/repertoire', requireAuth, async (req: AuthedRequest, res) => {
    const sanatId = await getUnitIdBySlugAsync('sanat');
    if (!sanatId || !canAccessUnitWorkspace(req.authz!, sanatId)) {
      return res.status(403).json({ error: 'Repertuvar kaydı ekleme yetkiniz bulunmamaktadır.' });
    }
    const { workTitle, composerName, yearComposed, durationMin, instrumentation, seasonTag, reviewStatus, notes } = req.body ?? {};
    if (!workTitle || !composerName) return res.status(400).json({ error: 'Eser ve besteci adı zorunludur.' });

    const ins = await dbClient.run(
      `INSERT INTO artistic_repertoire (unit_id, work_title, composer_name, year_composed, duration_min, instrumentation, season_tag, review_status, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sanatId,
        String(workTitle).trim(),
        String(composerName).trim(),
        String(yearComposed || '').trim(),
        Number(durationMin) || 8,
        String(instrumentation || '').trim(),
        String(seasonTag || '2026–2027').trim(),
        reviewStatus || 'proposed',
        String(notes || '').trim(),
        req.user!.id,
      ],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.patch('/unit-modules/artistic/repertoire/:id', requireAuth, async (req: AuthedRequest, res) => {
    const sanatId = await getUnitIdBySlugAsync('sanat');
    if (!sanatId || !canAccessUnitWorkspace(req.authz!, sanatId)) {
      return res.status(403).json({ error: 'Repertuvar güncelleme yetkiniz bulunmamaktadır.' });
    }
    const { reviewStatus, notes } = req.body ?? {};
    await dbClient.run(
      'UPDATE artistic_repertoire SET review_status = COALESCE(?, review_status), notes = COALESCE(?, notes) WHERE id = ? AND unit_id = ?',
      [reviewStatus || null, notes !== undefined ? String(notes) : null, Number(req.params.id), sanatId],
    );
    res.json({ ok: true });
  });

  router.get('/unit-modules/artistic/open-calls', requireAuth, async (req: AuthedRequest, res) => {
    const sanatId = await getUnitIdBySlugAsync('sanat');
    if (!sanatId || !canAccessUnitWorkspace(req.authz!, sanatId)) {
      return res.status(403).json({ error: 'Açık çağrı yönetimine erişim yetkiniz bulunmamaktadır.' });
    }
    const calls = await dbClient.query(
      `SELECT id, unit_id AS unitId, title, category, deadline, status,
              submission_count AS submissionCount, summary, created_at AS createdAt
       FROM artistic_open_calls
       WHERE unit_id = ?
       ORDER BY created_at DESC`,
      [sanatId],
    );
    res.json({ calls });
  });

  router.post('/unit-modules/artistic/open-calls', requireAuth, async (req: AuthedRequest, res) => {
    const sanatId = await getUnitIdBySlugAsync('sanat');
    if (!sanatId || !canAccessUnitWorkspace(req.authz!, sanatId)) {
      return res.status(403).json({ error: 'Açık çağrı oluşturma yetkiniz bulunmamaktadır.' });
    }
    const { title, category, deadline, status, summary } = req.body ?? {};
    if (!title) return res.status(400).json({ error: 'Çağrı başlığı zorunludur.' });
    const ins = await dbClient.run(
      `INSERT INTO artistic_open_calls (unit_id, title, category, deadline, status, summary, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [sanatId, String(title).trim(), category || 'composer_call', String(deadline || ''), status || 'open', String(summary || '').trim(), req.user!.id],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  // ============================================================================
  // MAIL CENTER (Unit-scoped mailboxes + Hostinger IMAP/SMTP + approval gate)
  // ============================================================================
  router.get('/mail/messages', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const unitFilter = req.query.unitId ? Number(req.query.unitId) : null;
    const folderFilter = req.query.folder ? String(req.query.folder) : null;
    const searchQ = req.query.q ? String(req.query.q).trim().toLowerCase() : '';

    if (unitFilter && !canAccessUnitMailbox(authz, unitFilter)) {
      return res.status(403).json({ error: 'Bu koordinatörlüğün kurumsal e-posta kutusuna erişim yetkiniz bulunmamaktadır.' });
    }

    const rows = await dbClient.query<any>(
      `SELECT m.id, m.mailbox_email AS mailboxEmail, m.unit_id AS unitId,
              m.direction, m.folder, m.from_address AS fromAddress, m.to_address AS toAddress,
              m.subject, m.body_text AS bodyText, m.labels_json AS labelsJson,
              m.assigned_to AS assignedTo, au.full_name AS assignedName,
              m.internal_notes AS internalNotes, m.linked_task_id AS linkedTaskId,
              m.approval_status AS approvalStatus, apu.full_name AS approvedByName,
              m.imap_uid AS imapUid, m.message_id AS messageId, m.in_reply_to AS inReplyTo,
              m.attachments_json AS attachmentsJson,
              m.created_at AS createdAt
       FROM mail_messages m
       LEFT JOIN users au ON au.id = m.assigned_to
       LEFT JOIN users apu ON apu.id = m.approved_by
       ORDER BY m.created_at DESC, m.id DESC`,
    );

    const visible = rows
      .filter((m) => canAccessUnitMailbox(authz, m.unitId !== null ? Number(m.unitId) : null))
      .filter((m) => (unitFilter ? Number(m.unitId) === unitFilter : true))
      .filter((m) => (folderFilter && folderFilter !== 'all' ? m.folder === folderFilter : true))
      .filter((m) => {
        if (!searchQ) return true;
        return (
          String(m.subject || '').toLowerCase().includes(searchQ) ||
          String(m.fromAddress || '').toLowerCase().includes(searchQ) ||
          String(m.toAddress || '').toLowerCase().includes(searchQ) ||
          String(m.bodyText || '').toLowerCase().includes(searchQ)
        );
      })
      .map((m) => ({
        ...m,
        id: Number(m.id),
        labels: safeJsonParse<string[]>(m.labelsJson, []),
        attachments: safeJsonParse<any[]>(m.attachmentsJson, []),
      }));

    const unitMailbox = unitFilter
      ? await dbClient.get<{ id: number; name: string; officialEmail: string; mailboxModel: string }>(
          'SELECT id, name, official_email AS officialEmail, mailbox_model AS mailboxModel FROM units WHERE id = ?',
          [unitFilter],
        )
      : null;

    const mailConfig = getHostingerMailConfigStatus();
    const hostingerConnected = mailConfig.imapConfigured || mailConfig.smtpConfigured || mailConfig.apiTokenPresent;

    res.json({
      hostingerConnected,
      mailConfig,
      unitMailbox,
      messages: visible,
    });
  });

  router.post('/mail/sync', requireAuth, async (req: AuthedRequest, res) => {
    const requestedUnitId = req.body?.unitId ? Number(req.body.unitId) : null;
    if (requestedUnitId && !canAccessUnitMailbox(req.authz!, requestedUnitId)) {
      return res.status(403).json({ error: 'Bu posta kutusunu eşitleme yetkiniz bulunmamaktadır.' });
    }
    let mailboxEmail = String(req.body?.mailboxEmail || '').trim();
    if (!mailboxEmail && requestedUnitId) {
      const unitRow = await dbClient.get<{ official_email: string }>('SELECT official_email FROM units WHERE id = ?', [
        requestedUnitId,
      ]);
      mailboxEmail = unitRow?.official_email || '';
    }
    const result = await syncHostingerInbox({
      actor: req.user!,
      unitId: requestedUnitId,
      mailboxEmail: mailboxEmail || 'sekreterya@cagdasmuzik.com',
      limit: Number(req.body?.limit || 25),
    });
    if (!result.ok) {
      return res.status(result.unconfigured ? 200 : 502).json(result);
    }
    return res.json(result);
  });

  router.get('/mail/messages/:id/attachments/:idx', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const idx = Number(req.params.idx);
    const mail = await dbClient.get<any>('SELECT * FROM mail_messages WHERE id = ?', [id]);
    if (!mail) return res.status(404).json({ error: 'E-posta kaydı bulunamadı.' });
    if (!canAccessUnitMailbox(req.authz!, mail.unit_id !== null ? Number(mail.unit_id) : null)) {
      return res.status(403).json({ error: 'Bu e-posta ekine erişim yetkiniz yok.' });
    }
    const attachments = safeJsonParse<any[]>(mail.attachments_json, []);
    const target = attachments[idx];
    if (!target || !mail.imap_uid) {
      return res.status(404).json({ error: 'Ek dosya bulunamadı veya IMAP UID eksik.' });
    }
    const dl = await fetchHostingerAttachment({
      mailboxEmail: mail.mailbox_email,
      imapUid: String(mail.imap_uid),
      partId: String(target.partId || idx + 1),
    });
    if (!dl.ok || !dl.buffer) {
      return res.status(dl.unconfigured ? 400 : 502).json({ error: dl.error || 'Ek indirilemedi.' });
    }
    res.setHeader('Content-Type', dl.contentType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(dl.filename || target.filename || 'ek')}"`);
    return res.send(dl.buffer);
  });

  router.post('/mail/messages', requireAuth, async (req: AuthedRequest, res) => {
    const { mailboxEmail, unitId, direction, toAddress, fromAddress, subject, bodyText, labels, internalNotes, inReplyTo } = req.body ?? {};
    if (!subject || !toAddress) return res.status(400).json({ error: 'Alıcı ve konu zorunludur.' });

    const numericUnitId = unitId ? Number(unitId) : null;
    if (!canAccessUnitMailbox(req.authz!, numericUnitId)) {
      return res.status(403).json({ error: 'Bu kurumsal posta kutusunda işlem yapma yetkiniz bulunmamaktadır.' });
    }

    const dir = direction === 'inbound' ? 'inbound' : 'draft';
    const folder = dir === 'inbound' ? 'inbox' : 'drafts';
    const approvalStatus = dir === 'draft' ? 'pending_approval' : 'not_required';

    const ins = await dbClient.run(
      `INSERT INTO mail_messages (mailbox_email, unit_id, direction, folder, from_address, to_address, subject, body_text, labels_json, assigned_to, internal_notes, approval_status, in_reply_to, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(mailboxEmail || 'sekreterya@cagdasmuzik.com').trim(),
        numericUnitId,
        dir,
        folder,
        String(fromAddress || mailboxEmail || 'sekreterya@cagdasmuzik.com').trim(),
        String(toAddress).trim(),
        String(subject).trim(),
        String(bodyText || '').trim(),
        JSON.stringify(Array.isArray(labels) ? labels : []),
        req.user!.id,
        String(internalNotes || '').trim(),
        approvalStatus,
        String(inReplyTo || '').trim(),
        req.user!.id,
      ],
    );

    const mailId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'mail_message_saved', 'mail_message', mailId, { direction: dir, subject });
    res.status(201).json({ id: mailId });
  });

  router.patch('/mail/messages/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>(
      `SELECT id, mailbox_email AS mailboxEmail, from_address AS fromAddress, to_address AS toAddress,
              subject, body_text AS bodyText, in_reply_to AS inReplyTo,
              unit_id AS unitId, approval_status AS approvalStatus
       FROM mail_messages WHERE id = ?`,
      [id],
    );
    if (!existing) return res.status(404).json({ error: 'E-posta kaydı bulunamadı.' });
    if (!canAccessUnitMailbox(req.authz!, existing.unitId !== null ? Number(existing.unitId) : null)) {
      return res.status(403).json({ error: 'Bu e-postayı yönetme yetkiniz bulunmamaktadır.' });
    }

    const { internalNotes, assignedTo, folder, bodyText, action } = req.body ?? {};

    if (action === 'approve') {
      const canApprove =
        isExecutive(req.user!) ||
        (existing.unitId !== null && isUnitCoordinator(req.user!.id, Number(existing.unitId), req.authz!.snapshot));
      if (!canApprove) {
        return res.status(403).json({ error: 'Dış e-posta gönderim onayı yalnızca Yürütme veya ilgili Birim Koordinatörü tarafından verilebilir.' });
      }
      await dbClient.run("UPDATE mail_messages SET approval_status = 'approved', approved_by = ? WHERE id = ?", [
        req.user!.id,
        id,
      ]);
      await writeAuditLogAsync(req.user!, 'mail_approved', 'mail_message', id);
      return res.json({ ok: true, approvalStatus: 'approved' });
    }

    if (action === 'send') {
      if (existing.approvalStatus !== 'approved') {
        return res.status(400).json({ error: 'İnsan onayı tamamlanmadan e-posta gönderilemez.' });
      }
      const smtpResult = await sendHostingerMail({
        mailboxEmail: existing.mailboxEmail,
        fromAddress: existing.fromAddress,
        toAddress: existing.toAddress,
        subject: existing.subject,
        bodyText: existing.bodyText,
        inReplyTo: existing.inReplyTo || undefined,
      });

      if (!smtpResult.ok && !smtpResult.unconfigured) {
        return res.status(502).json({ error: smtpResult.error || 'SMTP gönderimi başarısız oldu.' });
      }

      const deliveryMode = smtpResult.ok ? 'smtp_delivered' : 'recorded_without_smtp';
      await dbClient.run(
        "UPDATE mail_messages SET approval_status = 'sent', direction = 'outbound', folder = 'sent', message_id = COALESCE(NULLIF(?, ''), message_id) WHERE id = ?",
        [smtpResult.messageId || '', id],
      );
      await writeAuditLogAsync(req.user!, 'mail_marked_sent', 'mail_message', id, {
        deliveryMode,
        messageId: smtpResult.messageId || undefined,
      });
      return res.json({
        ok: true,
        approvalStatus: 'sent',
        deliveryMode,
        messageId: smtpResult.messageId || null,
      });
    }

    await dbClient.run(
      `UPDATE mail_messages
       SET internal_notes = COALESCE(?, internal_notes),
           assigned_to = COALESCE(?, assigned_to),
           folder = COALESCE(?, folder),
           body_text = COALESCE(?, body_text)
       WHERE id = ?`,
      [
        internalNotes !== undefined ? String(internalNotes) : null,
        assignedTo ? Number(assignedTo) : null,
        folder || null,
        bodyText !== undefined ? String(bodyText) : null,
        id,
      ],
    );
    res.json({ ok: true });
  });

  router.post('/mail/messages/:id/to-task', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const mail = await dbClient.get<{
      id: number;
      unitId: number | null;
      subject: string;
      bodyText: string;
      fromAddress: string;
    }>(
      'SELECT id, unit_id AS unitId, subject, body_text AS bodyText, from_address AS fromAddress FROM mail_messages WHERE id = ?',
      [id],
    );
    if (!mail) return res.status(404).json({ error: 'E-posta bulunamadı.' });
    const mailUnitId = mail.unitId !== null ? Number(mail.unitId) : null;
    if (!canAccessUnitMailbox(req.authz!, mailUnitId)) {
      return res.status(403).json({ error: 'Erişim reddedildi.' });
    }
    const createCheck = canCreateTaskInUnit(req.authz!, mailUnitId);
    if (!createCheck.allowed) return res.status(403).json({ error: createCheck.reason });

    const { taskId, code } = await dbClient.transaction(async (tx) => {
      const maxRow = await tx.get<{ m: number }>('SELECT COALESCE(MAX(id), 0) AS m FROM tasks');
      const generatedCode = buildTaskCode(Number(maxRow?.m || 0) + 1);
      const ins = await tx.run(
        `INSERT INTO tasks (code, title, description, status, priority, unit_id, creator_id, assignee_id)
         VALUES (?, ?, ?, 'planned', 'normal', ?, ?, ?)`,
        [
          generatedCode,
          mail.subject,
          `E-postadan dönüştürüldü (${mail.fromAddress}):\n\n${mail.bodyText}`,
          mailUnitId,
          req.user!.id,
          req.user!.id,
        ],
      );
      const createdTaskId = Number(ins.lastInsertRowid);
      await tx.run('UPDATE mail_messages SET linked_task_id = ? WHERE id = ?', [createdTaskId, id]);
      return { taskId: createdTaskId, code: generatedCode };
    });

    await writeAuditLogAsync(req.user!, 'mail_to_task', 'task', taskId, { mailId: id, code });
    res.status(201).json({ taskId, code });
  });

  return router;
}
