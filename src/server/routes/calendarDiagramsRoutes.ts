import type { Router } from 'express';
import {
  canAccessCalendarEvent,
  canAccessTask,
  canAccessUnitWorkspace,
  canManageOrgDiagrams,
  hasUnitPermission,
  isExecutive,
} from '../../domain/authorization.ts';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { requireAuth, requireInternalUser, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import { safeJsonParse } from '../security.ts';

const CATEGORY_COLORS: Record<string, string> = {
  meeting: '#004AC6',
  rehearsal: '#2563EB',
  concert: '#0F766E',
  deadline: '#D97706',
  open_call: '#7C3AED',
  production: '#0369A1',
  task: '#475569',
  executive: '#1A1C1C',
};

export function createCalendarDiagramsRouter(): Router {
  const router = createAsyncRouter();

  // ==========================================================================
  // 1. UNIFIED MULTI-VIEW INTERACTIVE CALENDAR (Drag-and-Drop + Conflict Check)
  // ==========================================================================
  router.get('/calendar/v2/events', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const viewMode = String(req.query.viewMode || 'master');
    const unitIdFilter = req.query.unitId ? Number(req.query.unitId) : null;
    const includeTasks = req.query.includeTasks !== '0';

    if (unitIdFilter && !canAccessUnitWorkspace(authz, unitIdFilter)) {
      return res.status(403).json({ error: 'Bu koordinatörlüğün takvimine erişim yetkiniz bulunmamaktadır.' });
    }

    const calRows = await dbClient.query<any>(
      `SELECT c.id, c.title, c.description, c.scope, c.unit_id, u.name AS unit_name,
              c.start_at, c.end_at, c.location, c.event_type, c.category, c.color_hex,
              c.shared_to_master, c.project_id, c.event_id, c.production_id, c.visibility_note,
              c.version, c.creator_id, cu.full_name AS creator_name
       FROM calendar_events c
       LEFT JOIN units u ON u.id = c.unit_id
       JOIN users cu ON cu.id = c.creator_id
       ORDER BY c.start_at ASC`,
    );

    const items: any[] = [];

    for (const ev of calRows) {
      const allowed = canAccessCalendarEvent(authz, {
        scope: ev.scope,
        unitId: ev.unit_id ? Number(ev.unit_id) : null,
        creatorId: Number(ev.creator_id),
      });
      if (!allowed) continue;

      if (unitIdFilter && Number(ev.unit_id) !== unitIdFilter) continue;
      if (viewMode === 'master' && ev.scope === 'unit' && !ev.shared_to_master && !unitIdFilter) {
        // Unit events show in master if shared_to_master = 1 OR if executive requested all
        if (!isExecutive(authz.actor)) continue;
      }
      if (viewMode === 'project' && !ev.project_id && ev.scope !== 'project') continue;
      if (viewMode === 'event' && !ev.event_id && ev.event_type !== 'concert' && ev.category !== 'concert') continue;
      if (viewMode === 'production' && !ev.production_id && ev.category !== 'production') continue;
      if (viewMode === 'ensemble' && ev.scope !== 'ensemble' && ev.category !== 'rehearsal') continue;
      if (viewMode === 'rehearsal' && ev.event_type !== 'rehearsal' && ev.category !== 'rehearsal') continue;
      if (viewMode === 'meeting' && ev.event_type !== 'meeting' && ev.category !== 'meeting') continue;
      if (viewMode === 'open_call' && ev.category !== 'open_call') continue;

      items.push({
        id: `cal-${ev.id}`,
        numericId: Number(ev.id),
        sourceType: 'calendar_event',
        editable:
          isExecutive(authz.actor) ||
          Number(ev.creator_id) === req.user!.id ||
          (ev.unit_id ? hasUnitPermission(authz, Number(ev.unit_id), 'create_calendar') : false),
        title: ev.title,
        description: ev.description || '',
        scope: ev.scope,
        unitId: ev.unit_id ? Number(ev.unit_id) : null,
        unitName: ev.unit_name || null,
        startAt: ev.start_at,
        endAt: ev.end_at || ev.start_at,
        location: ev.location || '',
        category: ev.category || ev.event_type || 'meeting',
        colorHex: ev.color_hex || CATEGORY_COLORS[ev.category || ev.event_type] || '#004AC6',
        sharedToMaster: Boolean(ev.shared_to_master),
        projectId: ev.project_id ? Number(ev.project_id) : null,
        eventId: ev.event_id ? Number(ev.event_id) : null,
        productionId: ev.production_id ? Number(ev.production_id) : null,
        visibilityNote: ev.visibility_note || '',
        version: Number(ev.version || 1),
        creatorName: ev.creator_name,
      });
    }

    // Aggregate institutional Events
    if (['master', 'event', 'unit'].includes(viewMode)) {
      const eventRows = await dbClient.query<any>(
        `SELECT e.id, e.title, e.event_type, e.status, e.unit_id, u.name AS unit_name, e.event_date, e.venue
         FROM events e
         LEFT JOIN units u ON u.id = e.unit_id
         WHERE e.status != 'cancelled'`,
      );
      for (const e of eventRows) {
        if (unitIdFilter && Number(e.unit_id) !== unitIdFilter) continue;
        if (e.unit_id && !canAccessUnitWorkspace(authz, Number(e.unit_id)) && !isExecutive(authz.actor) && viewMode === 'unit') {
          continue;
        }
        items.push({
          id: `event-${e.id}`,
          numericId: Number(e.id),
          sourceType: 'event',
          editable: false,
          title: `[Etkinlik] ${e.title}`,
          description: `Durum: ${e.status}`,
          scope: e.unit_id ? 'unit' : 'organization',
          unitId: e.unit_id ? Number(e.unit_id) : null,
          unitName: e.unit_name || null,
          startAt: e.event_date.includes('T') ? e.event_date : `${e.event_date}T19:00:00`,
          endAt: e.event_date.includes('T') ? e.event_date : `${e.event_date}T21:00:00`,
          location: e.venue || '',
          category: 'concert',
          colorHex: '#0F766E',
          sharedToMaster: true,
        });
      }
    }

    // Aggregate Ensemble Rehearsals (only for authorized ensemble/artistic/exec members)
    if (['master', 'ensemble', 'rehearsal', 'production'].includes(viewMode) && !unitIdFilter) {
      const rehRows = await dbClient.query<any>(
        `SELECT r.id, r.production_id, r.title, r.scheduled_at, r.location, p.title AS prod_title
         FROM ensemble_rehearsals r
         JOIN ensemble_productions p ON p.id = r.production_id`,
      );
      for (const r of rehRows) {
        const canSee =
          isExecutive(authz.actor) ||
          authz.ensembleAssignments.some((a) => a.productionId === Number(r.production_id)) ||
          (authz.artisticUnitId !== null && canAccessUnitWorkspace(authz, authz.artisticUnitId));
        if (!canSee) continue;
        items.push({
          id: `rehearsal-${r.id}`,
          numericId: Number(r.id),
          sourceType: 'rehearsal',
          editable: false,
          title: `[Prova] ${r.title} (${r.prod_title})`,
          description: 'Ensemble Consensus Prova Planı',
          scope: 'ensemble',
          unitId: authz.artisticUnitId,
          unitName: 'Sanat / Ensemble Consensus',
          startAt: r.scheduled_at,
          endAt: r.scheduled_at,
          location: r.location || '',
          category: 'rehearsal',
          colorHex: '#2563EB',
          sharedToMaster: true,
        });
      }
    }

    // Aggregate Open Calls Deadlines
    if (['master', 'open_call'].includes(viewMode)) {
      const callRows = await dbClient.query<any>(
        `SELECT c.id, c.title, c.deadline, c.unit_id, u.name AS unit_name, c.status
         FROM artistic_open_calls c
         LEFT JOIN units u ON u.id = c.unit_id
         WHERE c.deadline != ''`,
      );
      for (const c of callRows) {
        if (unitIdFilter && Number(c.unit_id) !== unitIdFilter) continue;
        items.push({
          id: `call-${c.id}`,
          numericId: Number(c.id),
          sourceType: 'open_call',
          editable: false,
          title: `[Açık Çağrı Son Tarih] ${c.title}`,
          description: `Durum: ${c.status}`,
          scope: 'organization',
          unitId: c.unit_id ? Number(c.unit_id) : null,
          unitName: c.unit_name || null,
          startAt: c.deadline.includes('T') ? c.deadline : `${c.deadline}T17:00:00`,
          endAt: c.deadline.includes('T') ? c.deadline : `${c.deadline}T18:00:00`,
          location: 'ÇMP Portal',
          category: 'open_call',
          colorHex: '#7C3AED',
          sharedToMaster: true,
        });
      }
    }

    // Aggregate Task Deadlines
    if (includeTasks && ['master', 'unit', 'tasks'].includes(viewMode)) {
      const taskRows = await dbClient.query<any>(
        `SELECT t.id, t.code, t.title, t.status, t.priority, t.unit_id, u.name AS unit_name,
                t.creator_id, t.assignee_id, t.due_date, t.is_cross_unit
         FROM tasks t
         LEFT JOIN units u ON u.id = t.unit_id
         WHERE t.due_date IS NOT NULL AND t.due_date != '' AND t.status NOT IN ('completed', 'cancelled')`,
      );
      for (const t of taskRows) {
        if (unitIdFilter && Number(t.unit_id) !== unitIdFilter) continue;
        const ok = canAccessTask(authz, {
          unitId: t.unit_id ? Number(t.unit_id) : null,
          creatorId: Number(t.creator_id),
          assigneeId: t.assignee_id ? Number(t.assignee_id) : null,
          isCrossUnit: Boolean(t.is_cross_unit),
        });
        if (!ok) continue;
        items.push({
          id: `task-${t.id}`,
          numericId: Number(t.id),
          sourceType: 'task',
          editable: true,
          title: `[${t.code}] ${t.title}`,
          description: `Öncelik: ${t.priority} · Durum: ${t.status}`,
          scope: t.unit_id ? 'unit' : 'organization',
          unitId: t.unit_id ? Number(t.unit_id) : null,
          unitName: t.unit_name || null,
          startAt: `${String(t.due_date).slice(0, 10)}T12:00:00`,
          endAt: `${String(t.due_date).slice(0, 10)}T13:00:00`,
          location: t.unit_name || 'Görev Termini',
          category: 'task',
          colorHex: '#475569',
          sharedToMaster: true,
        });
      }
    }

    items.sort((a, b) => String(a.startAt).localeCompare(String(b.startAt)));
    return res.json({ items });
  });

  router.post('/calendar/v2/events', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const {
      title,
      description = '',
      scope = 'organization',
      unitId = null,
      startAt,
      endAt = null,
      location = '',
      category = 'meeting',
      colorHex,
      sharedToMaster = false,
      projectId = null,
      eventId = null,
      productionId = null,
      visibilityNote = '',
    } = req.body || {};

    if (!title || !startAt) {
      return res.status(400).json({ error: 'Takvim kaydı başlığı ve başlangıç tarihi zorunludur.' });
    }
    const validScopes = new Set(['organization', 'unit', 'project', 'ensemble', 'personal', 'executive']);
    const normalizedScope = validScopes.has(String(scope)) ? String(scope) : 'organization';
    const numericUnitId = unitId ? Number(unitId) : null;
    if (normalizedScope === 'executive' && !isExecutive(req.authz!.actor)) {
      return res.status(403).json({ error: 'Yürütme Kurulu takvimine kayıt ekleme yetkiniz yok.' });
    }
    if (normalizedScope === 'unit' && numericUnitId && !hasUnitPermission(req.authz!, numericUnitId, 'create_calendar')) {
      return res.status(403).json({ error: 'Bu birimin takvimine kayıt ekleme yetkiniz bulunmamaktadır.' });
    }

    const finalColor = colorHex || CATEGORY_COLORS[category] || '#004AC6';
    const r = await dbClient.run(
      `INSERT INTO calendar_events
       (title, description, scope, unit_id, start_at, end_at, location, event_type, category, color_hex, shared_to_master, project_id, event_id, production_id, visibility_note, creator_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(title).trim(),
        String(description).trim(),
        normalizedScope,
        numericUnitId,
        String(startAt),
        endAt ? String(endAt) : null,
        String(location).trim(),
        String(category),
        String(category),
        String(finalColor),
        sharedToMaster ? 1 : 0,
        projectId ? Number(projectId) : null,
        eventId ? Number(eventId) : null,
        productionId ? Number(productionId) : null,
        String(visibilityNote).trim(),
        req.user!.id,
      ],
    );

    await writeAuditLogAsync(req.user!, 'calendar.event.created', 'calendar_event', r.lastInsertRowid, {
      title,
      scope,
      startAt,
      sharedToMaster: Boolean(sharedToMaster),
    });
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  // Drag-and-drop move / reschedule / update + conflict detection
  router.patch('/calendar/v2/events/:id', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const rawId = String(req.params.id);
    const { startAt, endAt, title, description, location, sharedToMaster, category, colorHex } = req.body || {};

    // Support dragging a task deadline directly on the calendar
    if (rawId.startsWith('task-')) {
      const taskId = Number(rawId.replace('task-', ''));
      const task = await dbClient.get<any>('SELECT * FROM tasks WHERE id = ?', [taskId]);
      if (!task) return res.status(404).json({ error: 'Görev bulunamadı.' });
      const canAccess = canAccessTask(req.authz!, {
        unitId: task.unit_id ? Number(task.unit_id) : null,
        creatorId: Number(task.creator_id),
        assigneeId: task.assignee_id ? Number(task.assignee_id) : null,
        isCrossUnit: Boolean(task.is_cross_unit),
      });
      if (!canAccess) return res.status(403).json({ error: 'Bu görevin tarihini değiştirme yetkiniz yok.' });
      const nextDueDate = String(startAt || '').slice(0, 10);
      if (!nextDueDate) return res.status(400).json({ error: 'Geçerli bir yeni teslim tarihi gereklidir.' });

      await dbClient.run('UPDATE tasks SET due_date = ?, updated_at = ? WHERE id = ?', [
        nextDueDate,
        utcNowSql(),
        taskId,
      ]);
      await writeAuditLogAsync(req.user!, 'calendar.task_rescheduled', 'task', taskId, {
        previousDueDate: task.due_date,
        newDueDate: nextDueDate,
      });
      return res.json({ ok: true, conflicts: [] });
    }

    const numericId = Number(rawId.replace('cal-', ''));
    const existing = await dbClient.get<any>('SELECT * FROM calendar_events WHERE id = ?', [numericId]);
    if (!existing) return res.status(404).json({ error: 'Takvim kaydı bulunamadı.' });

    const expectedVersion = req.body?.expectedVersion !== undefined ? Number(req.body.expectedVersion) : null;
    const currentVersion = Number(existing.version || 1);
    if (expectedVersion !== null && expectedVersion !== currentVersion) {
      return res.status(409).json({
        error: 'Bu takvim kaydı başka bir kullanıcı tarafından güncellenmiş. Lütfen takvimi yenileyip tekrar deneyin.',
        latestVersion: currentVersion,
      });
    }

    const canEdit =
      isExecutive(req.authz!.actor) ||
      Number(existing.creator_id) === req.user!.id ||
      (existing.unit_id ? hasUnitPermission(req.authz!, Number(existing.unit_id), 'create_calendar') : false);
    if (!canEdit) {
      return res.status(403).json({ error: 'Bu takvim kaydını taşıma veya düzenleme yetkiniz yok.' });
    }

    const nextStart = startAt ? String(startAt) : existing.start_at;
    const nextEnd = endAt !== undefined ? (endAt ? String(endAt) : null) : existing.end_at;
    const nextTitle = title !== undefined ? String(title).trim() : existing.title;
    const nextDesc = description !== undefined ? String(description).trim() : existing.description;
    const nextLoc = location !== undefined ? String(location).trim() : existing.location;
    const nextShared = sharedToMaster !== undefined ? (sharedToMaster ? 1 : 0) : existing.shared_to_master;
    const nextCategory = category !== undefined ? String(category) : existing.category;
    const nextColor = colorHex !== undefined ? String(colorHex) : existing.color_hex;

    // Detect same-day/same-slot potential conflicts (non-blocking warning returned to client)
    const dayPrefix = nextStart.slice(0, 10);
    const sameDayConflicts = await dbClient.query<{ id: number; title: string; start_at: string; location: string }>(
      `SELECT id, title, start_at, location FROM calendar_events
       WHERE id != ? AND start_at LIKE ?
       LIMIT 5`,
      [numericId, `${dayPrefix}%`],
    );

    // Impact analysis when date changes on concert/production/linked event
    let impactAnalysis: {
      dateChanged: boolean;
      affectedTasks: number;
      affectedRehearsals: number;
      approvalProposed: boolean;
    } = {
      dateChanged: false,
      affectedTasks: 0,
      affectedRehearsals: 0,
      approvalProposed: false,
    };

    const dateChanged = String(existing.start_at).slice(0, 10) !== dayPrefix;
    if (dateChanged && (existing.category === 'concert' || existing.category === 'production' || existing.production_id || existing.event_id)) {
      const taskRow = await dbClient.get<{ c: number }>(
        `SELECT COUNT(*) AS c FROM tasks WHERE status NOT IN ('completed','cancelled') AND (unit_id = ? OR event_name LIKE ?)`,
        [existing.unit_id || -1, `%${existing.title.slice(0, 16)}%`],
      );
      const rehRow = existing.production_id
        ? await dbClient.get<{ c: number }>('SELECT COUNT(*) AS c FROM ensemble_rehearsals WHERE production_id = ?', [existing.production_id])
        : { c: 0 };

      impactAnalysis = {
        dateChanged: true,
        affectedTasks: Number(taskRow?.c || 0),
        affectedRehearsals: Number(rehRow?.c || 0),
        approvalProposed: true,
      };

      await dbClient.run(
        `INSERT INTO automation_approval_queue (scenario_key, title, impact_summary, proposed_actions_json, status, requested_by)
         VALUES ('concert_date_changed', ?, ?, ?, 'pending_approval', ?)`,
        [
          `Tarih Değişikliği Etki Analizi: ${nextTitle}`,
          `Tarih ${String(existing.start_at).slice(0, 10)} → ${dayPrefix} olarak değiştirildi. Etkilenebilecek ${impactAnalysis.affectedTasks} görev ve ${impactAnalysis.affectedRehearsals} prova tespit edildi.`,
          JSON.stringify([
            'İlgili görevlerin teslim tarihlerini gözden geçir ve güncelle',
            'İlgili sanatçı, topluluk ve birim üyelerine tarih değişikliği bildirimi gönder',
            'Salon/erişilebilirlik kontrol listesini yeni tarihe göre doğrula',
          ]),
          req.user!.id,
        ],
      );
    }

    const nextVersion = currentVersion + 1;
    await dbClient.run(
      `UPDATE calendar_events
       SET title = ?, description = ?, start_at = ?, end_at = ?, location = ?,
           shared_to_master = ?, category = ?, event_type = ?, color_hex = ?, version = ?
       WHERE id = ?`,
      [nextTitle, nextDesc, nextStart, nextEnd, nextLoc, nextShared, nextCategory, nextCategory, nextColor, nextVersion, numericId],
    );

    await writeAuditLogAsync(req.user!, 'calendar.event.updated', 'calendar_event', numericId, {
      previousStartAt: existing.start_at,
      newStartAt: nextStart,
      sharedToMaster: Boolean(nextShared),
      version: nextVersion,
      impactAnalysis,
    });

    return res.json({
      ok: true,
      version: nextVersion,
      impactAnalysis,
      conflicts: sameDayConflicts.map((c) => ({
        id: Number(c.id),
        title: c.title,
        startAt: c.start_at,
        location: c.location,
      })),
    });
  });

  router.delete('/calendar/v2/events/:id', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const numericId = Number(String(req.params.id).replace('cal-', ''));
    const existing = await dbClient.get<any>('SELECT * FROM calendar_events WHERE id = ?', [numericId]);
    if (!existing) return res.status(404).json({ error: 'Takvim kaydı bulunamadı.' });

    const canDelete =
      isExecutive(req.authz!.actor) ||
      Number(existing.creator_id) === req.user!.id ||
      (existing.unit_id ? hasUnitPermission(req.authz!, Number(existing.unit_id), 'create_calendar') : false);
    if (!canDelete) {
      return res.status(403).json({ error: 'Bu takvim kaydını silme yetkiniz yok.' });
    }
    await dbClient.run('DELETE FROM calendar_events WHERE id = ?', [numericId]);
    await writeAuditLogAsync(req.user!, 'calendar.event.deleted', 'calendar_event', numericId, { title: existing.title });
    return res.json({ ok: true });
  });

  // ==========================================================================
  // 2. ŞEMALAR — ORGANIZASYON ŞEMASI & TEŞKİLAT ŞEMASI (STRICT GAD + HR COORD ONLY)
  // ==========================================================================
  router.get('/diagrams/:type', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    if (!canManageOrgDiagrams(req.authz!)) {
      return res.status(403).json({
        error: 'Organizasyon Şeması ve Teşkilat Şeması yalnızca Genel Sanat Yönetmeni ve İnsan Kaynakları Koordinatörü tarafından görüntülenebilir ve düzenlenebilir.',
      });
    }
    const diagramType = req.params.type === 'personnel' ? 'personnel' : req.params.type === 'organization' ? 'organization' : null;
    if (!diagramType) {
      return res.status(400).json({ error: 'Geçersiz şema türü. Yalnızca organization veya personnel desteklenir.' });
    }

    const existing = await dbClient.get<any>(
      `SELECT d.*, u.full_name AS updater_name
       FROM org_diagrams d
       LEFT JOIN users u ON u.id = d.updated_by
       WHERE d.diagram_type = ?`,
      [diagramType],
    );

    if (existing) {
      const revisions = await dbClient.query<any>(
        `SELECT r.id, r.version, r.change_note, r.created_at, u.full_name AS saved_by_name
         FROM org_diagram_revisions r
         LEFT JOIN users u ON u.id = r.saved_by
         WHERE r.diagram_id = ?
         ORDER BY r.version DESC
         LIMIT 20`,
        [existing.id],
      );
      return res.json({
        diagram: {
          id: Number(existing.id),
          diagramType: existing.diagram_type,
          title: existing.title,
          nodes: safeJsonParse(existing.nodes_json, []),
          edges: safeJsonParse(existing.edges_json, []),
          viewport: safeJsonParse(existing.viewport_json, { x: 0, y: 0, zoom: 1 }),
          version: Number(existing.version || 1),
          updatedByName: existing.updater_name || null,
          updatedAt: existing.updated_at,
        },
        revisions,
      });
    }

    // Hydrate initial graph dynamically from real database units / active members (ZERO fake staff!)
    if (diagramType === 'organization') {
      const units = await dbClient.query<{ id: number; slug: string; name: string; is_active: number }>(
        'SELECT id, slug, name, is_active FROM units WHERE is_active = 1 ORDER BY sort_order ASC',
      );
      const nodes: any[] = [
        { id: 'org-gad', label: 'Genel Sanat Yönetmeni', subtitle: 'Kurumsal Üst Yönetim & Temsil', kind: 'executive', x: 416, y: 36, width: 216, color: '#004AC6' },
        { id: 'org-sg', label: 'Genel Sekreterlik', subtitle: 'İdari Yönetim, Kararlar & Evrak', kind: 'executive', x: 416, y: 164, width: 216, color: '#1A1C1C' },
      ];
      const edges: any[] = [
        { id: 'e-gad-sg', source: 'org-gad', target: 'org-sg', label: 'Yönetim Hattı' },
      ];
      units.forEach((u, idx) => {
        const nodeId = `unit-${u.id}`;
        nodes.push({
          id: nodeId,
          label: u.name,
          subtitle: 'Koordinatörlük Birimi',
          kind: 'unit',
          unitId: Number(u.id),
          x: 20 + idx * 204,
          y: 316,
          width: 192,
          color: '#2563EB',
        });
        edges.push({ id: `e-sg-${u.id}`, source: 'org-sg', target: nodeId, label: 'Bağlı Birim' });
      });

      return res.json({
        diagram: {
          id: null,
          diagramType: 'organization',
          title: 'Çağdaş Müzik Platformu — Kurumsal Organizasyon Şeması',
          nodes,
          edges,
          viewport: { x: 0, y: 0, zoom: 1 },
          version: 0,
          updatedByName: null,
          updatedAt: null,
        },
        revisions: [],
      });
    }

    // Personnel diagram hydrated strictly from real active users in DB
    const users = await dbClient.query<any>(
      `SELECT u.id, u.full_name, u.title, u.global_role,
              (SELECT un.name FROM active_unit_coordinators c JOIN units un ON un.id = c.unit_id WHERE c.user_id = u.id LIMIT 1) AS coord_unit,
              (SELECT un.name FROM unit_memberships m JOIN units un ON un.id = m.unit_id WHERE m.user_id = u.id AND m.is_active = 1 LIMIT 1) AS member_unit
       FROM users u
       WHERE u.is_active = 1 AND u.global_role != 'external_collaborator'
       ORDER BY CASE u.global_role WHEN 'general_artistic_director' THEN 1 WHEN 'secretary_general' THEN 2 ELSE 3 END, u.id ASC`,
    );

    const nodes: any[] = [];
    const edges: any[] = [];
    let topNodeId: string | null = null;
    let rowIdx = 0;

    for (const u of users) {
      const nodeId = `person-${u.id}`;
      const isTop = u.global_role === 'general_artistic_director';
      const isSg = u.global_role === 'secretary_general';
      const roleSubtitle = u.coord_unit
        ? `${u.coord_unit} Koordinatörü`
        : u.title || (isTop ? 'Genel Sanat Yönetmeni' : isSg ? 'Genel Sekreter' : u.member_unit || 'ÇMP Üyesi');

      nodes.push({
        id: nodeId,
        label: u.full_name,
        subtitle: roleSubtitle,
        kind: 'person',
        userId: Number(u.id),
        x: isTop ? 420 : isSg ? 420 : 80 + (rowIdx % 4) * 240,
        y: isTop ? 40 : isSg ? 180 : 340 + Math.floor(rowIdx / 4) * 150,
        color: isTop ? '#004AC6' : isSg ? '#1A1C1C' : '#2563EB',
      });

      if (isTop) {
        topNodeId = nodeId;
      } else {
        if (!isSg) rowIdx++;
        if (topNodeId) {
          edges.push({ id: `ep-${topNodeId}-${nodeId}`, source: topNodeId, target: nodeId, label: '' });
        }
      }
    }

    return res.json({
      diagram: {
        id: null,
        diagramType: 'personnel',
        title: 'Çağdaş Müzik Platformu — Teşkilat Şeması',
        nodes,
        edges,
        viewport: { x: 0, y: 0, zoom: 1 },
        version: 0,
        updatedByName: null,
        updatedAt: null,
      },
      revisions: [],
    });
  });

  router.put('/diagrams/:type', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    if (!canManageOrgDiagrams(req.authz!)) {
      return res.status(403).json({
        error: 'Şema kaydetme yetkisi yalnızca Genel Sanat Yönetmeni ve İnsan Kaynakları Koordinatörüne aittir.',
      });
    }
    const diagramType = req.params.type === 'personnel' ? 'personnel' : req.params.type === 'organization' ? 'organization' : null;
    if (!diagramType) return res.status(400).json({ error: 'Geçersiz şema türü.' });

    const {
      title,
      nodes = [],
      edges = [],
      viewport = { x: 0, y: 0, zoom: 1 },
      changeNote = 'Şema güncellendi',
      expectedVersion,
    } = req.body || {};
    if (!Array.isArray(nodes) || !Array.isArray(edges)) {
      return res.status(400).json({ error: 'Düğüm (nodes) ve bağlantı (edges) listeleri dizi olmalıdır.' });
    }

    const existing = await dbClient.get<{ id: number; version: number }>(
      'SELECT id, version FROM org_diagrams WHERE diagram_type = ?',
      [diagramType],
    );
    if (existing && expectedVersion !== undefined && Number(expectedVersion) !== Number(existing.version)) {
      return res.status(409).json({
        error: `Şema başka bir yetkili tarafından v${existing.version} sürümüne güncellenmiş. Veri kaybını önlemek için lütfen şemayı yenileyin.`,
        latestVersion: Number(existing.version),
      });
    }
    const nowSql = utcNowSql();
    let diagramId: number;
    let nextVersion: number;

    if (existing) {
      diagramId = Number(existing.id);
      nextVersion = Number(existing.version || 1) + 1;
      await dbClient.run(
        `UPDATE org_diagrams
         SET title = ?, nodes_json = ?, edges_json = ?, viewport_json = ?, version = ?, updated_by = ?, updated_at = ?
         WHERE id = ?`,
        [
          String(title || (diagramType === 'organization' ? 'Kurumsal Organizasyon Şeması' : 'Teşkilat Şeması')).trim(),
          JSON.stringify(nodes),
          JSON.stringify(edges),
          JSON.stringify(viewport),
          nextVersion,
          req.user!.id,
          nowSql,
          diagramId,
        ],
      );
    } else {
      nextVersion = 1;
      const ins = await dbClient.run(
        `INSERT INTO org_diagrams (diagram_type, title, nodes_json, edges_json, viewport_json, version, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          diagramType,
          String(title || (diagramType === 'organization' ? 'Kurumsal Organizasyon Şeması' : 'Teşkilat Şeması')).trim(),
          JSON.stringify(nodes),
          JSON.stringify(edges),
          JSON.stringify(viewport),
          req.user!.id,
          nowSql,
        ],
      );
      diagramId = ins.lastInsertRowid;
    }

    await dbClient.run(
      `INSERT INTO org_diagram_revisions (diagram_id, version, nodes_json, edges_json, change_note, saved_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [diagramId, nextVersion, JSON.stringify(nodes), JSON.stringify(edges), String(changeNote).trim(), req.user!.id],
    );

    await writeAuditLogAsync(req.user!, 'diagram.saved', 'org_diagram', diagramId, {
      diagramType,
      version: nextVersion,
      nodeCount: nodes.length,
      edgeCount: edges.length,
    });

    return res.json({ ok: true, id: diagramId, version: nextVersion });
  });

  // ==========================================================================
  // 3. PERSISTENT DRAG & DROP REORDERING (Tasks, Milestones, Documents, Dashboard Layout)
  // ==========================================================================
  router.patch('/tasks/reorder', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const items: { id?: number; taskId?: number; status?: string; sortOrder?: number }[] = Array.isArray(req.body?.items)
      ? req.body.items
      : [];
    if (items.length === 0) {
      return res.status(400).json({ error: 'Sıralanacak görev listesi boş olamaz.' });
    }
    const validStatuses = new Set(['backlog', 'planned', 'in_progress', 'under_review', 'waiting', 'blocked', 'completed', 'cancelled']);
    let updatedCount = 0;

    for (const item of items) {
      const targetTaskId = Number(item.taskId ?? item.id);
      if (!Number.isInteger(targetTaskId) || targetTaskId <= 0) continue;
      const task = await dbClient.get<any>('SELECT * FROM tasks WHERE id = ?', [targetTaskId]);
      if (!task) continue;
      const allowed = canAccessTask(req.authz!, {
        unitId: task.unit_id ? Number(task.unit_id) : null,
        creatorId: Number(task.creator_id),
        assigneeId: task.assignee_id ? Number(task.assignee_id) : null,
        isCrossUnit: Boolean(task.is_cross_unit),
      });
      if (!allowed) {
        return res.status(403).json({ error: `Yetkiniz olmayan bir görevi taşıyamazsınız (${task.code}).` });
      }
      const nextStatus = item.status && validStatuses.has(item.status) ? item.status : task.status;
      await dbClient.run(
        'UPDATE tasks SET status = ?, sort_order = ?, updated_at = ? WHERE id = ?',
        [nextStatus, Number(item.sortOrder) || 0, utcNowSql(), task.id],
      );
      updatedCount++;
    }

    await writeAuditLogAsync(req.user!, 'tasks.reordered', 'task', 'batch', { updatedCount });
    return res.json({ ok: true, updatedCount });
  });

  router.patch('/projects/:id/milestones/reorder', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const projectId = Number(req.params.id);
    const project = await dbClient.get<any>('SELECT * FROM projects WHERE id = ?', [projectId]);
    if (!project) return res.status(404).json({ error: 'Proje bulunamadı.' });
    if (project.unit_id && !isExecutive(req.authz!.actor) && !canAccessUnitWorkspace(req.authz!, Number(project.unit_id))) {
      return res.status(403).json({ error: 'Bu projenin aşamalarını sıralama yetkiniz yok.' });
    }
    const rawIds = Array.isArray(req.body?.orderedIds)
      ? req.body.orderedIds
      : Array.isArray(req.body?.milestoneIds)
        ? req.body.milestoneIds
        : [];
    const orderedIds: number[] = rawIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0);
    for (let idx = 0; idx < orderedIds.length; idx++) {
      await dbClient.run(
        'UPDATE project_milestones SET sort_order = ? WHERE id = ? AND project_id = ?',
        [idx + 1, orderedIds[idx], projectId],
      );
    }
    await writeAuditLogAsync(req.user!, 'project.milestones.reordered', 'project', projectId, { count: orderedIds.length });
    return res.json({ ok: true });
  });

  router.patch('/documents/reorder', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const orderedIds: number[] = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds.map(Number) : [];
    for (let idx = 0; idx < orderedIds.length; idx++) {
      await dbClient.run('UPDATE documents SET sort_order = ? WHERE id = ?', [idx + 1, orderedIds[idx]]);
    }
    await writeAuditLogAsync(req.user!, 'documents.reordered', 'document', 'batch', { count: orderedIds.length });
    return res.json({ ok: true });
  });

  router.get('/settings/dashboard-layout', requireAuth, async (req: AuthedRequest, res) => {
    const row = await dbClient.get<{ dashboard_layout_json: string }>(
      'SELECT dashboard_layout_json FROM user_profiles WHERE user_id = ?',
      [req.user!.id],
    );
    return res.json({ layout: safeJsonParse<string[]>(row?.dashboard_layout_json, []) });
  });

  router.put('/settings/dashboard-layout', requireAuth, async (req: AuthedRequest, res) => {
    const layout: string[] = Array.isArray(req.body?.layout)
      ? req.body.layout.map((k: unknown) => String(k)).slice(0, 12)
      : [];
    const existing = await dbClient.get<{ user_id: number }>('SELECT user_id FROM user_profiles WHERE user_id = ?', [req.user!.id]);
    if (existing) {
      await dbClient.run('UPDATE user_profiles SET dashboard_layout_json = ?, updated_at = ? WHERE user_id = ?', [
        JSON.stringify(layout),
        utcNowSql(),
        req.user!.id,
      ]);
    } else {
      await dbClient.run(
        `INSERT INTO user_profiles (user_id, bio, about_me, education, hobbies, avatar_url, portfolio_links_json, artistic_specialties_json, instruments_json, work_areas_json, availability_note, certificates_json, orientation_steps_json, phone_visibility, notification_prefs_json, dashboard_layout_json)
         VALUES (?, '', '', '', '', '', '[]', '[]', '[]', '[]', '', '[]', '[]', 'officers', '{}', ?)`,
        [req.user!.id, JSON.stringify(layout)],
      );
    }
    await writeAuditLogAsync(req.user!, 'dashboard.layout.saved', 'user_profile', req.user!.id, { layout });
    return res.json({ ok: true, layout });
  });

  return router;
}
