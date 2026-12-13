import crypto from 'node:crypto';
import type { Router } from 'express';
import {
  canAccessDocument,
  canAccessTask,
  canAccessUnitWorkspace,
  canManageFinancialRecords,
  canViewFinancialRecords,
  isExecutive,
} from '../../domain/authorization.ts';
import type { AuthzContext } from '../../domain/authorization.ts';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { requireAuth, requireInternalUser, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import { safeJsonParse } from '../security.ts';

async function resolveAuthorizedEntity(
  authz: AuthzContext,
  entityType: string,
  entityId: number,
): Promise<{ allowed: boolean; label: string; subtitle: string; path: string }> {
  switch (entityType) {
    case 'task': {
      const row = await dbClient.get<any>(
        'SELECT id, code, title, unit_id, creator_id, assignee_id, is_cross_unit FROM tasks WHERE id = ?',
        [entityId],
      );
      if (!row) return { allowed: false, label: '', subtitle: '', path: '/tasks' };
      const ok = canAccessTask(authz, {
        unitId: row.unit_id ? Number(row.unit_id) : null,
        creatorId: Number(row.creator_id),
        assigneeId: row.assignee_id ? Number(row.assignee_id) : null,
        isCrossUnit: Boolean(row.is_cross_unit),
      });
      return { allowed: ok, label: `${row.code}: ${row.title}`, subtitle: 'Görev', path: '/tasks' };
    }
    case 'project': {
      const row = await dbClient.get<any>('SELECT id, code, title, unit_id FROM projects WHERE id = ?', [entityId]);
      if (!row) return { allowed: false, label: '', subtitle: '', path: '/projects' };
      const ok = !row.unit_id || isExecutive(authz.actor) || canAccessUnitWorkspace(authz, Number(row.unit_id));
      return { allowed: ok, label: `${row.code}: ${row.title}`, subtitle: 'Proje', path: '/projects' };
    }
    case 'event': {
      const row = await dbClient.get<any>('SELECT id, title, event_date FROM events WHERE id = ?', [entityId]);
      if (!row) return { allowed: false, label: '', subtitle: '', path: '/events' };
      return { allowed: true, label: row.title, subtitle: `Etkinlik (${row.event_date})`, path: '/events' };
    }
    case 'document': {
      const row = await dbClient.get<any>(
        'SELECT id, title, access_level, unit_id, uploaded_by FROM documents WHERE id = ?',
        [entityId],
      );
      if (!row) return { allowed: false, label: '', subtitle: '', path: '/documents' };
      const ok = canAccessDocument(authz, {
        accessLevel: row.access_level,
        unitId: row.unit_id ? Number(row.unit_id) : null,
        uploadedBy: Number(row.uploaded_by),
      });
      return { allowed: ok, label: row.title, subtitle: 'Belge', path: '/documents' };
    }
    case 'resolution': {
      if (!isExecutive(authz.actor) && authz.actor.globalRole !== 'advisory_board') {
        return { allowed: false, label: '', subtitle: '', path: '/secretariat' };
      }
      const row = await dbClient.get<any>('SELECT id, ref_code, decision_text FROM board_resolutions WHERE id = ?', [entityId]);
      if (!row) return { allowed: false, label: '', subtitle: '', path: '/secretariat' };
      return {
        allowed: true,
        label: `${row.ref_code} — ${String(row.decision_text).slice(0, 50)}`,
        subtitle: 'Yürütme Kurulu Kararı',
        path: '/secretariat',
      };
    }
    case 'member': {
      const row = await dbClient.get<any>('SELECT id, full_name, title FROM users WHERE id = ? AND is_active = 1', [entityId]);
      if (!row) return { allowed: false, label: '', subtitle: '', path: '/members' };
      return { allowed: true, label: row.full_name, subtitle: row.title || 'ÇMP Üyesi', path: `/members/${row.id}` };
    }
    case 'funding': {
      const row = await dbClient.get<any>('SELECT id, title, funder_name FROM funding_opportunities WHERE id = ?', [entityId]);
      if (!row) return { allowed: false, label: '', subtitle: '', path: '/funding' };
      return { allowed: true, label: row.title, subtitle: `Fon: ${row.funder_name}`, path: '/funding' };
    }
    case 'contract': {
      if (!isExecutive(authz.actor) && !authz.snapshot.activeCoordinators.some((c) => c.userId === authz.actor.id)) {
        return { allowed: false, label: '', subtitle: '', path: '/contracts' };
      }
      const row = await dbClient.get<any>('SELECT id, code, title FROM contracts WHERE id = ?', [entityId]);
      if (!row) return { allowed: false, label: '', subtitle: '', path: '/contracts' };
      return { allowed: true, label: `${row.code}: ${row.title}`, subtitle: 'Sözleşme', path: '/contracts' };
    }
    case 'unit': {
      const row = await dbClient.get<any>('SELECT id, slug, name FROM units WHERE id = ?', [entityId]);
      if (!row) return { allowed: false, label: '', subtitle: '', path: '/dashboard' };
      return { allowed: true, label: row.name, subtitle: 'Koordinatörlük', path: `/units/${row.slug}` };
    }
    default:
      return { allowed: true, label: `${entityType} #${entityId}`, subtitle: entityType, path: '/knowledge-graph' };
  }
}

export const PRODUCTION_STAGES_13 = [
  { index: 1, key: 'proposal', label: '1. Öneri & Kurumsal Fikir' },
  { index: 2, key: 'artistic_board', label: '2. Sanat Kurulu Değerlendirmesi' },
  { index: 3, key: 'repertoire_selection', label: '3. Repertuvar & Eser Seçimi' },
  { index: 4, key: 'budget_approval', label: '4. Bütçe & Kaynak Onayı' },
  { index: 5, key: 'rights_contracts', label: '5. Telif, İzin & Sözleşmeler' },
  { index: 6, key: 'score_prep', label: '6. Partitür & Parti Hazırlığı' },
  { index: 7, key: 'braille_accessibility', label: '7. Braille & Erişilebilirlik Kontrolü' },
  { index: 8, key: 'artist_scheduling', label: '8. Sanatçı & Topluluk Takvimleme' },
  { index: 9, key: 'rehearsals', label: '9. Grup & Genel Provalar' },
  { index: 10, key: 'comms_campaign', label: '10. İletişim, Basın & Davet' },
  { index: 11, key: 'stage_technical', label: '11. Sahne, Akustik & Teknik Rider' },
  { index: 12, key: 'concert_delivery', label: '12. Konser / Prömiyer Gerçekleştirme' },
  { index: 13, key: 'archive_impact', label: '13. Medya Arşivi & Etki Raporlaması' },
];

export function createGraphEnterpriseRouter(): Router {
  const router = createAsyncRouter();
  router.use('/graph', requireAuth, requireInternalUser);
  router.use('/common', requireAuth, requireInternalUser);
  router.use('/enterprise', requireAuth, requireInternalUser);

  // ==========================================================================
  // 1. CMP KNOWLEDGE GRAPH (Permission-Filtered Entity Linking)
  // ==========================================================================
  router.get('/graph/links', async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const entityType = req.query.entityType ? String(req.query.entityType) : null;
    const entityId = req.query.entityId ? Number(req.query.entityId) : null;

    const rawLinks =
      entityType && entityId
        ? await dbClient.query<any>(
            `SELECT * FROM entity_links
             WHERE (source_type = ? AND source_id = ?) OR (target_type = ? AND target_id = ?)
             ORDER BY id DESC`,
            [entityType, entityId, entityType, entityId],
          )
        : await dbClient.query<any>('SELECT * FROM entity_links ORDER BY id DESC LIMIT 120');

    const visibleLinks: any[] = [];
    for (const link of rawLinks) {
      const src = await resolveAuthorizedEntity(authz, link.source_type, Number(link.source_id));
      const tgt = await resolveAuthorizedEntity(authz, link.target_type, Number(link.target_id));
      // Strict permission enforcement: hide link if caller cannot access EITHER side
      if (!src.allowed || !tgt.allowed) continue;

      visibleLinks.push({
        id: Number(link.id),
        sourceType: link.source_type,
        sourceId: Number(link.source_id),
        sourceLabel: src.label,
        sourceSubtitle: src.subtitle,
        sourcePath: src.path,
        targetType: link.target_type,
        targetId: Number(link.target_id),
        targetLabel: tgt.label,
        targetSubtitle: tgt.subtitle,
        targetPath: tgt.path,
        relationType: link.relation_type,
        notes: link.notes,
        createdAt: link.created_at,
      });
    }

    return res.json({ links: visibleLinks });
  });

  router.get('/graph/catalog', async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const entities: { type: string; id: number; label: string }[] = [];

    const tasks = await dbClient.query<any>('SELECT id, code, title, unit_id, creator_id, assignee_id, is_cross_unit FROM tasks ORDER BY id DESC LIMIT 30');
    for (const t of tasks) {
      if (canAccessTask(authz, { unitId: t.unit_id, creatorId: t.creator_id, assigneeId: t.assignee_id, isCrossUnit: Boolean(t.is_cross_unit) })) {
        entities.push({ type: 'task', id: Number(t.id), label: `[Görev] ${t.code}: ${t.title}` });
      }
    }
    const projects = await dbClient.query<any>('SELECT id, code, title, unit_id FROM projects ORDER BY id DESC LIMIT 30');
    for (const p of projects) {
      if (!p.unit_id || isExecutive(authz.actor) || canAccessUnitWorkspace(authz, Number(p.unit_id))) {
        entities.push({ type: 'project', id: Number(p.id), label: `[Proje] ${p.code}: ${p.title}` });
      }
    }
    const events = await dbClient.query<any>('SELECT id, title FROM events ORDER BY id DESC LIMIT 30');
    events.forEach((e) => entities.push({ type: 'event', id: Number(e.id), label: `[Etkinlik] ${e.title}` }));

    const members = await dbClient.query<any>("SELECT id, full_name FROM users WHERE is_active = 1 AND global_role != 'external_collaborator' ORDER BY full_name ASC LIMIT 50");
    members.forEach((m) => entities.push({ type: 'member', id: Number(m.id), label: `[Üye] ${m.full_name}` }));

    const fundings = await dbClient.query<any>('SELECT id, title FROM funding_opportunities ORDER BY id DESC LIMIT 20');
    fundings.forEach((f) => entities.push({ type: 'funding', id: Number(f.id), label: `[Fon] ${f.title}` }));

    const units = await dbClient.query<any>('SELECT id, name FROM units WHERE is_active = 1 ORDER BY sort_order ASC');
    units.forEach((u) => entities.push({ type: 'unit', id: Number(u.id), label: `[Birim] ${u.name}` }));

    if (isExecutive(authz.actor)) {
      const resolutions = await dbClient.query<any>('SELECT id, ref_code FROM board_resolutions ORDER BY id DESC LIMIT 20');
      resolutions.forEach((r) => entities.push({ type: 'resolution', id: Number(r.id), label: `[Karar] ${r.ref_code}` }));
      const contracts = await dbClient.query<any>('SELECT id, code, title FROM contracts ORDER BY id DESC LIMIT 20');
      contracts.forEach((c) => entities.push({ type: 'contract', id: Number(c.id), label: `[Sözleşme] ${c.code}: ${c.title}` }));
    }

    return res.json({ entities });
  });

  router.post('/graph/links', async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const { sourceType, sourceId, targetType, targetId, relationType = 'related_to', notes = '' } = req.body || {};
    if (!sourceType || !sourceId || !targetType || !targetId) {
      return res.status(400).json({ error: 'Kaynak ve hedef kayıt seçimi zorunludur.' });
    }
    const src = await resolveAuthorizedEntity(authz, String(sourceType), Number(sourceId));
    const tgt = await resolveAuthorizedEntity(authz, String(targetType), Number(targetId));
    if (!src.allowed || !tgt.allowed) {
      return res.status(403).json({ error: 'Erişim yetkinizin bulunmadığı bir kayıtla ilişki kuramazsınız.' });
    }
    try {
      const r = await dbClient.run(
        `INSERT INTO entity_links (source_type, source_id, target_type, target_id, relation_type, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [String(sourceType), Number(sourceId), String(targetType), Number(targetId), String(relationType), String(notes).trim(), req.user!.id],
      );
      await writeAuditLogAsync(req.user!, 'graph.link.created', 'entity_link', r.lastInsertRowid, {
        sourceType,
        sourceId,
        targetType,
        targetId,
        relationType,
      });
      return res.status(201).json({ id: r.lastInsertRowid });
    } catch {
      return res.status(409).json({ error: 'Bu iki kayıt arasında aynı türde bağlantı zaten mevcut.' });
    }
  });

  router.delete('/graph/links/:id', async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const link = await dbClient.get<any>('SELECT * FROM entity_links WHERE id = ?', [id]);
    if (!link) return res.status(404).json({ error: 'Bağlantı bulunamadı.' });
    if (!isExecutive(req.authz!.actor) && Number(link.created_by) !== req.user!.id) {
      return res.status(403).json({ error: 'Bu bağlantıyı silme yetkiniz yok.' });
    }
    await dbClient.run('DELETE FROM entity_links WHERE id = ?', [id]);
    return res.json({ ok: true });
  });

  // ==========================================================================
  // 2. COMMON INSTITUTIONAL INFRASTRUCTURE (Comments, Approvals, Custom Fields, Saved Views, Templates, Audited Export)
  // ==========================================================================
  router.get('/common/comments', async (req: AuthedRequest, res) => {
    const entityType = String(req.query.entityType || '');
    const entityId = Number(req.query.entityId || 0);
    if (!entityType || !entityId) return res.status(400).json({ error: 'entityType ve entityId zorunludur.' });

    const rows = await dbClient.query<any>(
      `SELECT c.id, c.content, c.created_at, u.id AS author_id, u.full_name AS author_name, u.title AS author_title
       FROM entity_comments c
       JOIN users u ON u.id = c.author_id
       WHERE c.entity_type = ? AND c.entity_id = ?
       ORDER BY c.id ASC`,
      [entityType, entityId],
    );
    return res.json({ comments: rows });
  });

  router.post('/common/comments', async (req: AuthedRequest, res) => {
    const { entityType, entityId, content } = req.body || {};
    if (!entityType || !entityId || !content || String(content).trim().length < 1) {
      return res.status(400).json({ error: 'Yorum metni zorunludur.' });
    }
    const r = await dbClient.run(
      `INSERT INTO entity_comments (entity_type, entity_id, author_id, content) VALUES (?, ?, ?, ?)`,
      [String(entityType), Number(entityId), req.user!.id, String(content).trim()],
    );
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.get('/common/custom-fields', async (req: AuthedRequest, res) => {
    const entityType = req.query.entityType ? String(req.query.entityType) : null;
    const fields = entityType
      ? await dbClient.query<any>('SELECT * FROM custom_fields WHERE entity_type = ? ORDER BY id ASC', [entityType])
      : await dbClient.query<any>('SELECT * FROM custom_fields ORDER BY entity_type ASC, id ASC');
    return res.json({
      fields: fields.map((f) => ({
        id: Number(f.id),
        entityType: f.entity_type,
        fieldKey: f.field_key,
        fieldLabel: f.field_label,
        fieldType: f.field_type,
        options: safeJsonParse<string[]>(f.options_json, []),
        isRequired: Boolean(f.is_required),
      })),
    });
  });

  router.post('/common/custom-fields', async (req: AuthedRequest, res) => {
    if (!isExecutive(req.authz!.actor)) {
      return res.status(403).json({ error: 'Özel alan tanımlama yetkisi yalnızca Genel Sanat Yönetmeni ve Genel Sekreterliğe aittir.' });
    }
    const {
      entityType,
      fieldKey,
      fieldLabel,
      label,
      fieldType = 'text',
      options = [],
      isRequired = false,
    } = req.body || {};
    const resolvedLabel = String(fieldLabel || label || '').trim();
    const resolvedKey = String(fieldKey || resolvedLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_')).trim();
    if (!entityType || !resolvedKey || !resolvedLabel) {
      return res.status(400).json({ error: 'Varlık türü, alan anahtarı ve etiket zorunludur.' });
    }
    const validType = ['text', 'number', 'date', 'select', 'boolean'].includes(String(fieldType))
      ? String(fieldType)
      : 'text';
    try {
      const r = await dbClient.run(
        `INSERT INTO custom_fields (entity_type, field_key, field_label, field_type, options_json, is_required, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [String(entityType), resolvedKey, resolvedLabel, validType, JSON.stringify(Array.isArray(options) ? options : []), isRequired ? 1 : 0, req.user!.id],
      );
      return res.status(201).json({ id: r.lastInsertRowid });
    } catch {
      return res.status(409).json({ error: 'Bu varlık türü için aynı alan anahtarı zaten tanımlı.' });
    }
  });

  router.delete('/common/custom-fields/:id', async (req: AuthedRequest, res) => {
    if (!isExecutive(req.authz!.actor)) {
      return res.status(403).json({ error: 'Özel alan silme yetkisi yalnızca üst yönetime aittir.' });
    }
    await dbClient.run('DELETE FROM custom_fields WHERE id = ?', [Number(req.params.id)]);
    return res.json({ ok: true });
  });

  router.get('/common/saved-views', async (req: AuthedRequest, res) => {
    const moduleKey = req.query.moduleKey ? String(req.query.moduleKey) : null;
    const views = moduleKey
      ? await dbClient.query<any>(
          'SELECT * FROM saved_views WHERE module_key = ? AND (owner_id = ? OR is_shared = 1) ORDER BY id DESC',
          [moduleKey, req.user!.id],
        )
      : await dbClient.query<any>(
          'SELECT * FROM saved_views WHERE owner_id = ? OR is_shared = 1 ORDER BY id DESC',
          [req.user!.id],
        );
    return res.json({
      views: views.map((v) => ({
        id: Number(v.id),
        moduleKey: v.module_key,
        name: v.name,
        filter: safeJsonParse(v.filter_json, {}),
        isShared: Boolean(v.is_shared),
        ownerId: Number(v.owner_id),
      })),
    });
  });

  router.post('/common/saved-views', async (req: AuthedRequest, res) => {
    const { moduleKey, module_key, name, filter, filterConfigJson, isShared = false } = req.body || {};
    const resolvedModule = String(moduleKey || module_key || '').trim();
    if (!resolvedModule || !name) return res.status(400).json({ error: 'Modül ve görünüm adı zorunludur.' });
    const filterPayload =
      typeof filterConfigJson === 'string'
        ? filterConfigJson
        : JSON.stringify(filter && typeof filter === 'object' ? filter : {});
    const r = await dbClient.run(
      `INSERT INTO saved_views (module_key, name, filter_json, is_shared, owner_id) VALUES (?, ?, ?, ?, ?)`,
      [resolvedModule, String(name).trim(), filterPayload, isShared ? 1 : 0, req.user!.id],
    );
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.delete('/common/saved-views/:id', async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>('SELECT owner_id FROM saved_views WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Görünüm bulunamadı.' });
    if (!isExecutive(req.authz!.actor) && Number(existing.owner_id) !== req.user!.id) {
      return res.status(403).json({ error: 'Bu görünümü silme yetkiniz yok.' });
    }
    await dbClient.run('DELETE FROM saved_views WHERE id = ?', [id]);
    return res.json({ ok: true });
  });

  router.get('/common/templates', async (_req: AuthedRequest, res) => {
    const templates = await dbClient.query<any>(
      `SELECT t.*, u.name AS unit_name, cr.full_name AS creator_name
       FROM institutional_templates t
       LEFT JOIN units u ON u.id = t.unit_id
       JOIN users cr ON cr.id = t.created_by
       ORDER BY t.id DESC`,
    );
    return res.json({
      templates: templates.map((t) => ({
        id: Number(t.id),
        category: t.category,
        title: t.title,
        name: t.title,
        description: t.description,
        payload: safeJsonParse(t.payload_json, {}),
        unitName: t.unit_name || 'Kurum Geneli',
        creatorName: t.creator_name,
        createdAt: t.created_at,
      })),
    });
  });

  router.post('/common/templates', async (req: AuthedRequest, res) => {
    const {
      category = 'Süreç Şablonu',
      title,
      name,
      description = '',
      payload,
      contentJson,
      unitId = null,
    } = req.body || {};
    const resolvedTitle = String(title || name || '').trim();
    if (!resolvedTitle) return res.status(400).json({ error: 'Şablon başlığı zorunludur.' });
    const payloadStr =
      typeof contentJson === 'string'
        ? contentJson
        : JSON.stringify(payload && typeof payload === 'object' ? payload : {});
    const r = await dbClient.run(
      `INSERT INTO institutional_templates (category, title, description, payload_json, unit_id, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [String(category), resolvedTitle, String(description).trim(), payloadStr, unitId ? Number(unitId) : null, req.user!.id],
    );
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.delete('/common/templates/:id', async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>('SELECT created_by FROM institutional_templates WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Şablon bulunamadı.' });
    if (!isExecutive(req.authz!.actor) && Number(existing.created_by) !== req.user!.id) {
      return res.status(403).json({ error: 'Bu şablonu silme yetkiniz yok.' });
    }
    await dbClient.run('DELETE FROM institutional_templates WHERE id = ?', [id]);
    return res.json({ ok: true });
  });

  // Permission-Scoped & Audited Export (CSV / JSON)
  router.get('/common/export', async (req: AuthedRequest, res) => {
    const dataset = String(req.query.dataset || req.query.entity || 'tasks');
    const format = req.query.format === 'json' ? 'json' : 'csv';
    const authz = req.authz!;

    let rows: Record<string, any>[] = [];
    if (dataset === 'tasks') {
      const raw = await dbClient.query<any>(
        `SELECT t.id, t.code, t.title, t.status, t.priority, t.due_date, t.unit_id, t.creator_id, t.assignee_id, t.is_cross_unit, u.name AS unit_name
         FROM tasks t LEFT JOIN units u ON u.id = t.unit_id ORDER BY t.id DESC`,
      );
      rows = raw
        .filter((t) =>
          canAccessTask(authz, {
            unitId: t.unit_id ? Number(t.unit_id) : null,
            creatorId: Number(t.creator_id),
            assigneeId: t.assignee_id ? Number(t.assignee_id) : null,
            isCrossUnit: Boolean(t.is_cross_unit),
          }),
        )
        .map((t) => ({
          Kod: t.code,
          Baslik: t.title,
          Durum: t.status,
          Oncelik: t.priority,
          Birim: t.unit_name || 'Genel',
          TeslimTarihi: t.due_date || '',
        }));
    } else if (dataset === 'projects') {
      const raw = await dbClient.query<any>(
        `SELECT p.code, p.title, p.status, p.funder_name, p.budget_total, p.budget_spent, p.currency, p.start_date, p.end_date, p.unit_id, u.name AS unit_name
         FROM projects p LEFT JOIN units u ON u.id = p.unit_id ORDER BY p.id DESC`,
      );
      rows = raw
        .filter((p) => !p.unit_id || isExecutive(authz.actor) || canAccessUnitWorkspace(authz, Number(p.unit_id)))
        .map((p) => ({
          Kod: p.code,
          Baslik: p.title,
          Durum: p.status,
          Birim: p.unit_name || 'Kurum Geneli',
          Destekci: p.funder_name || '',
          Baslangic: p.start_date || '',
          Bitis: p.end_date || '',
        }));
    } else if (dataset === 'events') {
      const raw = await dbClient.query<any>(
        `SELECT e.title, e.event_type, e.status, e.event_date, e.venue, e.capacity, e.registered_count, u.name AS unit_name
         FROM events e LEFT JOIN units u ON u.id = e.unit_id ORDER BY e.event_date DESC`,
      );
      rows = raw.map((e) => ({
        Baslik: e.title,
        Tur: e.event_type,
        Durum: e.status,
        Tarih: e.event_date,
        Mekan: e.venue || '',
        Kapasite: e.capacity,
        Kayitli: e.registered_count,
        Birim: e.unit_name || 'Kurum Geneli',
      }));
    } else if (dataset === 'funding') {
      const raw = await dbClient.query<any>(
        'SELECT title, funder_name, official_url, deadline_date, eligibility_status, application_status, currency, budget_max FROM funding_opportunities ORDER BY id DESC',
      );
      rows = raw.map((o) => ({
        Baslik: o.title,
        Kurum: o.funder_name,
        ResmiURL: o.official_url,
        SonBasvuru: o.deadline_date || '',
        Uygunluk: o.eligibility_status,
        Durum: o.application_status,
        MaksButce: `${o.budget_max} ${o.currency}`,
      }));
    } else if (dataset === 'budget') {
      if (!isExecutive(authz.actor)) {
        return res.status(403).json({ error: 'Bütçe verisi dışa aktarımı yalnızca üst yönetime açıktır.' });
      }
      rows = await dbClient.query<any>(
        'SELECT fiscal_year, category, title, entry_type, planned_amount, actual_amount, currency, status FROM budget_entries ORDER BY id DESC',
      );
    } else if (dataset === 'contracts') {
      if (!isExecutive(authz.actor)) {
        return res.status(403).json({ error: 'Sözleşme listesi dışa aktarımı yalnızca üst yönetime açıktır.' });
      }
      rows = await dbClient.query<any>(
        'SELECT code, title, contract_type, counterparty_name, start_date, end_date, status FROM contracts ORDER BY id DESC',
      );
    } else {
      return res.status(400).json({ error: 'Desteklenmeyen dışa aktarım veri seti.' });
    }

    await writeAuditLogAsync(req.user!, 'common.data.exported', dataset, format, { rowCount: rows.length });

    if (format === 'json') {
      return res.json({ dataset, exportedAt: new Date().toISOString(), count: rows.length, rows });
    }

    const headers = rows.length > 0 ? Object.keys(rows[0]) : ['Bilgi'];
    const csvLines = [
      headers.join(','),
      ...rows.map((r) =>
        headers.map((h) => `"${String(r[h] ?? '').replace(/"/g, '""')}"`).join(','),
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="cmp-core-${dataset}.csv"`);
    return res.send(`\uFEFF${csvLines.join('\n')}`);
  });

  // ==========================================================================
  // 3. EXTENDED CORPORATE MODULES (Contracts, Budget, Open Calls & Blind Jury, 13-Stage Lifecycle, Media, Volunteers, Strategy, Risks, Helpdesk)
  // ==========================================================================
  router.get('/enterprise/overview', async (req: AuthedRequest, res) => {
    const isExecUser = isExecutive(req.authz!.actor);

    const contracts = isExecUser
      ? await dbClient.query<any>('SELECT * FROM contracts ORDER BY id DESC')
      : [];
    const budgetEntries = isExecUser
      ? await dbClient.query<any>(
          `SELECT b.*, u.name AS unit_name FROM budget_entries b LEFT JOIN units u ON u.id = b.unit_id ORDER BY b.id DESC`,
        )
      : [];
    const lifecycleItems = await dbClient.query<any>(
      `SELECT l.*, u.name AS unit_name FROM production_lifecycle_items l LEFT JOIN units u ON u.id = l.lead_unit_id ORDER BY l.id DESC`,
    );
    const mediaArchive = await dbClient.query<any>('SELECT * FROM media_archive_items ORDER BY id DESC');
    const volunteerShifts = await dbClient.query<any>('SELECT * FROM volunteer_shifts ORDER BY shift_date DESC, id DESC');
    const strategicGoals = await dbClient.query<any>(
      `SELECT s.*, u.name AS unit_name FROM strategic_goals s LEFT JOIN units u ON u.id = s.unit_id ORDER BY s.id DESC`,
    );
    const risks = await dbClient.query<any>(
      `SELECT r.*, u.name AS unit_name FROM risk_register r LEFT JOIN units u ON u.id = r.owner_unit_id ORDER BY (r.likelihood * r.impact) DESC, r.id DESC`,
    );
    const tickets = await dbClient.query<any>(
      `SELECT h.*, u.full_name AS requester_name FROM helpdesk_tickets h JOIN users u ON u.id = h.requester_id
       WHERE ? = 1 OR h.requester_id = ?
       ORDER BY h.id DESC`,
      [isExecUser ? 1 : 0, req.user!.id],
    );
    const openCalls = await dbClient.query<any>('SELECT * FROM artistic_open_calls ORDER BY id DESC');
    const submissions = await dbClient.query<any>(
      `SELECT s.id, s.open_call_id, s.blind_code, s.work_title, s.instrumentation, s.statement, s.status, s.created_at,
              ${isExecUser ? 's.applicant_name,' : "'' AS applicant_name,"}
              (SELECT COUNT(*) FROM jury_evaluations j WHERE j.submission_id = s.id) AS eval_count,
              (SELECT ROUND(AVG((j.artistic_score + j.feasibility_score + j.accessibility_score) / 3.0), 2) FROM jury_evaluations j WHERE j.submission_id = s.id) AS avg_score
       FROM open_call_submissions s
       ORDER BY s.id DESC`,
    );

    return res.json({
      isExecutive: isExecUser,
      stages13: PRODUCTION_STAGES_13,
      contracts,
      budgetEntries,
      lifecycleItems,
      mediaArchive,
      volunteerShifts,
      strategicGoals,
      risks,
      tickets,
      openCalls,
      submissions,
    });
  });

  // Individual GET/POST/PATCH/DELETE routes for all 10 Enterprise modules
  // ---- Contracts ----
  router.get('/enterprise/contracts', async (req: AuthedRequest, res) => {
    if (!isExecutive(req.authz!.actor)) {
      return res.json({ contracts: [], restricted: true });
    }
    const contracts = await dbClient.query<any>('SELECT * FROM contracts ORDER BY id DESC');
    return res.json({ contracts });
  });

  router.post('/enterprise/contracts', async (req: AuthedRequest, res) => {
    if (!isExecutive(req.authz!.actor)) {
      return res.status(403).json({ error: 'Sözleşme oluşturma yetkisi yalnızca üst yönetime aittir.' });
    }
    const {
      title,
      contractType = 'Sanatçı / Eser İzni',
      counterpartyName,
      counterparty,
      artistUserId = null,
      startDate = '',
      endDate = '',
      status = 'active',
      rightsScope = '',
      notes = '',
    } = req.body || {};
    const resolvedCounterparty = String(counterpartyName || counterparty || '').trim();
    if (!title || !resolvedCounterparty) {
      return res.status(400).json({ error: 'Sözleşme başlığı ve karşı taraf adı zorunludur.' });
    }
    const validStatus = ['draft', 'under_review', 'active', 'expiring_soon', 'expired', 'terminated'].includes(status)
      ? status
      : 'active';
    const code = `SZL-${new Date().getFullYear()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const r = await dbClient.run(
      `INSERT INTO contracts (code, title, contract_type, counterparty_name, artist_user_id, start_date, end_date, status, rights_scope, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [code, String(title).trim(), String(contractType), resolvedCounterparty, artistUserId ? Number(artistUserId) : null, String(startDate), String(endDate), validStatus, String(rightsScope).trim(), String(notes).trim(), req.user!.id],
    );
    await writeAuditLogAsync(req.user!, 'contract.created', 'contract', r.lastInsertRowid, { code, title });
    return res.status(201).json({ id: r.lastInsertRowid, code });
  });

  router.patch('/enterprise/contracts/:id', async (req: AuthedRequest, res) => {
    if (!isExecutive(req.authz!.actor)) {
      return res.status(403).json({ error: 'Sözleşme güncelleme yetkisi yalnızca üst yönetime aittir.' });
    }
    const id = Number(req.params.id);
    const { title, contractType, counterpartyName, startDate, endDate, status, rightsScope, notes } = req.body || {};
    await dbClient.run(
      `UPDATE contracts
       SET title = COALESCE(?, title),
           contract_type = COALESCE(?, contract_type),
           counterparty_name = COALESCE(?, counterparty_name),
           start_date = COALESCE(?, start_date),
           end_date = COALESCE(?, end_date),
           status = COALESCE(?, status),
           rights_scope = COALESCE(?, rights_scope),
           notes = COALESCE(?, notes)
       WHERE id = ?`,
      [
        title !== undefined ? String(title).trim() : null,
        contractType !== undefined ? String(contractType) : null,
        counterpartyName !== undefined ? String(counterpartyName).trim() : null,
        startDate !== undefined ? String(startDate) : null,
        endDate !== undefined ? String(endDate) : null,
        status && ['draft', 'under_review', 'active', 'expiring_soon', 'expired', 'terminated'].includes(status) ? status : null,
        rightsScope !== undefined ? String(rightsScope).trim() : null,
        notes !== undefined ? String(notes).trim() : null,
        id,
      ],
    );
    await writeAuditLogAsync(req.user!, 'contract.updated', 'contract', id, { status });
    return res.json({ ok: true });
  });

  router.delete('/enterprise/contracts/:id', async (req: AuthedRequest, res) => {
    if (!isExecutive(req.authz!.actor)) {
      return res.status(403).json({ error: 'Sözleşme silme yetkisi yalnızca üst yönetime aittir.' });
    }
    const id = Number(req.params.id);
    await dbClient.run('DELETE FROM contracts WHERE id = ?', [id]);
    await writeAuditLogAsync(req.user!, 'contract.deleted', 'contract', id, {});
    return res.json({ ok: true });
  });

  // ---- Budget (Stage 10C Finance RBAC + Project/Event/Funding Links) ----
  const getFinanceUnitIds = async (): Promise<number[]> => {
    const units = await dbClient.query<{ id: number; slug: string }>(
      'SELECT id, slug FROM units WHERE is_active = 1',
    );
    return units
      .filter((u) => /kaynak|finans|proje|mali/.test(String(u.slug || '').toLowerCase()))
      .map((u) => Number(u.id));
  };

  router.get('/enterprise/budget', async (req: AuthedRequest, res) => {
    const financeUnitIds = await getFinanceUnitIds();
    const canView = canViewFinancialRecords(req.authz!, { financeUnitIds });
    if (!canView) {
      return res.json({ entries: [], restricted: true });
    }
    const entries = await dbClient.query<any>(
      `SELECT b.*, u.name AS unit_name, p.code AS project_code, p.title AS project_title, e.title AS event_title
       FROM budget_entries b
       LEFT JOIN units u ON u.id = b.unit_id
       LEFT JOIN projects p ON p.id = b.project_id
       LEFT JOIN events e ON e.id = b.event_id
       ORDER BY b.id DESC`,
    );
    return res.json({ entries });
  });

  router.post('/enterprise/budget', async (req: AuthedRequest, res) => {
    const financeUnitIds = await getFinanceUnitIds();
    if (!canManageFinancialRecords(req.authz!, financeUnitIds)) {
      return res.status(403).json({
        error: 'Bütçe kaydı ekleme yetkisi yalnızca yetkili yönetim veya kaynak birimine aittir.',
      });
    }
    const {
      fiscalYear = 2026,
      unitId = null,
      projectId = null,
      eventId = null,
      fundingOpportunityId = null,
      sourceName = '',
      category = 'Prodüksiyon',
      title,
      entryType = 'expense',
      plannedAmount = 0,
      actualAmount = 0,
      currency = 'TRY',
      status = 'planned',
      notes = '',
    } = req.body || {};
    if (!title) return res.status(400).json({ error: 'Bütçe kalemi başlığı zorunludur.' });
    const validEntryType = ['income', 'expense', 'grant_allocation'].includes(entryType)
      ? entryType
      : 'expense';
    const validStatus = ['planned', 'approved', 'committed', 'paid'].includes(status)
      ? status
      : 'planned';
    const planned = Number(plannedAmount) || 0;
    const actual = Number(actualAmount) || 0;
    const r = await dbClient.run(
      `INSERT INTO budget_entries
       (fiscal_year, unit_id, project_id, event_id, funding_opportunity_id, source_name, category, title, entry_type, planned_amount, actual_amount, currency, status, entry_date, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        Number(fiscalYear),
        unitId ? Number(unitId) : null,
        projectId ? Number(projectId) : null,
        eventId ? Number(eventId) : null,
        fundingOpportunityId ? Number(fundingOpportunityId) : null,
        String(sourceName || '').trim(),
        String(category),
        String(title).trim(),
        validEntryType,
        planned,
        actual,
        String(currency),
        validStatus,
        new Date().toISOString().slice(0, 10),
        String(notes).trim(),
        req.user!.id,
      ],
    );
    if (actual > planned && planned > 0) {
      await dbClient.run(
        `INSERT INTO automation_approval_queue (scenario_key, title, impact_summary, proposed_actions_json, status, requested_by)
         VALUES ('budget_overrun_detected', ?, ?, ?, 'pending_approval', ?)`,
        [
          `Bütçe Aşımı Uyarısı: ${title}`,
          `Planlanan ${planned} ${currency} tutarına karşılık ${actual} ${currency} gerçekleşme tespit edildi.`,
          JSON.stringify([
            'Yürütme Kurulu revizyon gündemi oluştur',
            'İlgili birim koordinatörüne bütçe dengeleme görevi aç',
          ]),
          req.user!.id,
        ],
      );
    }
    await writeAuditLogAsync(req.user!, 'budget.created', 'budget_entry', r.lastInsertRowid, {
      title,
      planned,
      actual,
      projectId,
      eventId,
    });
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.patch('/enterprise/budget/:id', async (req: AuthedRequest, res) => {
    const financeUnitIds = await getFinanceUnitIds();
    if (!canManageFinancialRecords(req.authz!, financeUnitIds)) {
      return res.status(403).json({
        error: 'Bütçe kaydı güncelleme yetkisi yalnızca yetkili yönetim veya kaynak birimine aittir.',
      });
    }
    const id = Number(req.params.id);
    const {
      title,
      category,
      plannedAmount,
      actualAmount,
      status,
      notes,
      projectId,
      eventId,
      sourceName,
    } = req.body || {};
    await dbClient.run(
      `UPDATE budget_entries
       SET title = COALESCE(?, title),
           category = COALESCE(?, category),
           planned_amount = COALESCE(?, planned_amount),
           actual_amount = COALESCE(?, actual_amount),
           status = COALESCE(?, status),
           notes = COALESCE(?, notes),
           project_id = COALESCE(?, project_id),
           event_id = COALESCE(?, event_id),
           source_name = COALESCE(?, source_name)
       WHERE id = ?`,
      [
        title !== undefined ? String(title).trim() : null,
        category !== undefined ? String(category) : null,
        plannedAmount !== undefined ? Number(plannedAmount) : null,
        actualAmount !== undefined ? Number(actualAmount) : null,
        status && ['planned', 'approved', 'committed', 'paid'].includes(status) ? status : null,
        notes !== undefined ? String(notes).trim() : null,
        projectId !== undefined ? (projectId ? Number(projectId) : null) : null,
        eventId !== undefined ? (eventId ? Number(eventId) : null) : null,
        sourceName !== undefined ? String(sourceName).trim() : null,
        id,
      ],
    );
    return res.json({ ok: true });
  });

  router.delete('/enterprise/budget/:id', async (req: AuthedRequest, res) => {
    const financeUnitIds = await getFinanceUnitIds();
    if (!canManageFinancialRecords(req.authz!, financeUnitIds)) {
      return res.status(403).json({
        error: 'Bütçe kaydı silme yetkisi yalnızca yetkili yönetim veya kaynak birimine aittir.',
      });
    }
    await dbClient.run('DELETE FROM budget_entries WHERE id = ?', [Number(req.params.id)]);
    return res.json({ ok: true });
  });

  // ---- Production Lifecycle (supports both /productions and /lifecycle) ----
  const handleGetProductions = async (_req: AuthedRequest, res: any) => {
    const items = await dbClient.query<any>(
      `SELECT l.*, u.name AS unit_name FROM production_lifecycle_items l LEFT JOIN units u ON u.id = l.lead_unit_id ORDER BY l.id DESC`,
    );
    return res.json({ items, productions: items, stages13: PRODUCTION_STAGES_13 });
  };
  router.get('/enterprise/lifecycle', handleGetProductions);
  router.get('/enterprise/productions', handleGetProductions);

  const handleCreateProduction = async (req: AuthedRequest, res: any) => {
    const { title, seasonTag = '2026–2027', stageIndex = 1, leadUnitId = null, targetConcertDate = '', notes = '' } = req.body || {};
    if (!title || String(title).trim().length < 2) {
      return res.status(400).json({ error: 'Prodüksiyon başlığı zorunludur.' });
    }
    const stage = PRODUCTION_STAGES_13.find((s) => s.index === Number(stageIndex)) || PRODUCTION_STAGES_13[0];
    const r = await dbClient.run(
      `INSERT INTO production_lifecycle_items (title, season_tag, stage_index, stage_key, lead_unit_id, target_concert_date, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [String(title).trim(), String(seasonTag), stage.index, stage.key, leadUnitId ? Number(leadUnitId) : null, String(targetConcertDate), String(notes).trim(), req.user!.id],
    );
    return res.status(201).json({ id: r.lastInsertRowid });
  };
  router.post('/enterprise/lifecycle', handleCreateProduction);
  router.post('/enterprise/productions', handleCreateProduction);

  const handlePatchProduction = async (req: AuthedRequest, res: any) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>('SELECT * FROM production_lifecycle_items WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Prodüksiyon kaydı bulunamadı.' });
    const stageIndex = Math.max(1, Math.min(13, Number(req.body?.stageIndex ?? existing.stage_index ?? 1)));
    const stage = PRODUCTION_STAGES_13.find((s) => s.index === stageIndex) || PRODUCTION_STAGES_13[0];
    const accVerified =
      req.body?.accessibilityVerified !== undefined
        ? req.body.accessibilityVerified
          ? 1
          : 0
        : Number(existing.accessibility_verified || 0);
    await dbClient.run(
      `UPDATE production_lifecycle_items SET stage_index = ?, stage_key = ?, accessibility_verified = ?, notes = COALESCE(?, notes), updated_at = ? WHERE id = ?`,
      [stage.index, stage.key, accVerified, req.body?.notes !== undefined ? String(req.body.notes).trim() : null, utcNowSql(), id],
    );
    return res.json({ ok: true, stage });
  };
  router.patch('/enterprise/lifecycle/:id', handlePatchProduction);
  router.patch('/enterprise/productions/:id/stage', handlePatchProduction);
  router.patch('/enterprise/productions/:id', handlePatchProduction);

  const handleDeleteProduction = async (req: AuthedRequest, res: any) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>('SELECT created_by FROM production_lifecycle_items WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Prodüksiyon bulunamadı.' });
    if (!isExecutive(req.authz!.actor) && Number(existing.created_by) !== req.user!.id) {
      return res.status(403).json({ error: 'Bu prodüksiyonu silme yetkiniz yok.' });
    }
    await dbClient.run('DELETE FROM production_lifecycle_items WHERE id = ?', [id]);
    return res.json({ ok: true });
  };
  router.delete('/enterprise/lifecycle/:id', handleDeleteProduction);
  router.delete('/enterprise/productions/:id', handleDeleteProduction);

  // ---- Open Calls & Blind Jury ----
  router.get('/enterprise/open-calls', async (req: AuthedRequest, res) => {
    const isExecUser = isExecutive(req.authz!.actor);
    const openCalls = await dbClient.query<any>('SELECT * FROM artistic_open_calls ORDER BY id DESC');
    const submissions = await dbClient.query<any>(
      `SELECT s.id, s.open_call_id, s.blind_code, s.work_title, s.instrumentation, s.statement, s.status, s.created_at,
              s.assigned_to, au.full_name AS assigned_name, s.decision_notes,
              ${isExecUser ? 's.applicant_name,' : "'' AS applicant_name,"}
              (SELECT COUNT(*) FROM jury_evaluations j WHERE j.submission_id = s.id) AS eval_count,
              (SELECT ROUND(AVG((j.artistic_score + j.feasibility_score + j.accessibility_score) / 3.0), 2) FROM jury_evaluations j WHERE j.submission_id = s.id) AS avg_score
       FROM open_call_submissions s
       LEFT JOIN users au ON au.id = s.assigned_to
       ORDER BY s.id DESC`,
    );
    return res.json({ openCalls, calls: openCalls, submissions });
  });

  router.post('/enterprise/open-calls', async (req: AuthedRequest, res) => {
    const canManage =
      isExecutive(req.authz!.actor) ||
      req.authz!.snapshot.activeCoordinators.some((c) => c.userId === req.user!.id);
    if (!canManage) {
      return res.status(403).json({ error: 'Açık çağrı açma yetkisi yönetim ve birim koordinatörlerine aittir.' });
    }
    const { title, category = 'composer_call', deadline = '', status = 'open', summary = '', unitId = null } = req.body || {};
    if (!title || String(title).trim().length < 2) {
      return res.status(400).json({ error: 'Açık çağrı başlığı zorunludur.' });
    }
    let resolvedUnitId = unitId ? Number(unitId) : null;
    if (!resolvedUnitId) {
      const sanat = await dbClient.get<{ id: number }>("SELECT id FROM units WHERE slug = 'sanat' LIMIT 1");
      const fallback = sanat || (await dbClient.get<{ id: number }>('SELECT id FROM units ORDER BY id ASC LIMIT 1'));
      resolvedUnitId = fallback ? Number(fallback.id) : null;
    }
    if (!resolvedUnitId) return res.status(400).json({ error: 'İlişkilendirilecek birim bulunamadı.' });
    const validCat = ['composer_call', 'performer_call', 'residency', 'collaboration'].includes(category)
      ? category
      : 'composer_call';
    const validStatus = ['draft', 'open', 'jury_review', 'closed'].includes(status) ? status : 'open';
    const r = await dbClient.run(
      `INSERT INTO artistic_open_calls (unit_id, title, category, deadline, status, summary, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [resolvedUnitId, String(title).trim(), validCat, String(deadline), validStatus, String(summary).trim(), req.user!.id],
    );
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.delete('/enterprise/open-calls/:id', async (req: AuthedRequest, res) => {
    if (!isExecutive(req.authz!.actor)) {
      return res.status(403).json({ error: 'Açık çağrı silme yetkisi üst yönetime aittir.' });
    }
    await dbClient.run('DELETE FROM artistic_open_calls WHERE id = ?', [Number(req.params.id)]);
    return res.json({ ok: true });
  });

  router.post('/enterprise/open-calls/jury', async (req: AuthedRequest, res) => {
    const { submissionId, artisticScore = 3, feasibilityScore = 3, accessibilityScore = 3, comment = '' } = req.body || {};
    if (!submissionId) return res.status(400).json({ error: 'Başvuru kimliği zorunludur.' });
    const existing = await dbClient.get<{ id: number }>(
      'SELECT id FROM jury_evaluations WHERE submission_id = ? AND juror_id = ?',
      [Number(submissionId), req.user!.id],
    );
    if (existing) {
      await dbClient.run(
        `UPDATE jury_evaluations SET artistic_score = ?, feasibility_score = ?, accessibility_score = ?, comment = ? WHERE id = ?`,
        [Number(artisticScore), Number(feasibilityScore), Number(accessibilityScore), String(comment).trim(), existing.id],
      );
    } else {
      await dbClient.run(
        `INSERT INTO jury_evaluations (submission_id, juror_id, artistic_score, feasibility_score, accessibility_score, comment)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [Number(submissionId), req.user!.id, Number(artisticScore), Number(feasibilityScore), Number(accessibilityScore), String(comment).trim()],
      );
    }
    await dbClient.run("UPDATE open_call_submissions SET status = 'blind_review' WHERE id = ? AND status = 'submitted'", [Number(submissionId)]);
    return res.json({ ok: true });
  });

  // ---- Media Archive (supports both /media and /media-archive) ----
  const handleGetMedia = async (_req: AuthedRequest, res: any) => {
    const items = await dbClient.query<any>('SELECT * FROM media_archive_items ORDER BY id DESC');
    return res.json({ items, mediaArchive: items });
  };
  router.get('/enterprise/media', handleGetMedia);
  router.get('/enterprise/media-archive', handleGetMedia);

  const handleCreateMedia = async (req: AuthedRequest, res: any) => {
    const { title, mediaType = 'audio', recordedDate = '', concertOrProject = '', credits = '', rightsClearance = 'Kurumsal Arşiv', externalUrl = '' } = req.body || {};
    if (!title || String(title).trim().length < 2) {
      return res.status(400).json({ error: 'Arşiv kaydı başlığı zorunludur.' });
    }
    const validType = ['audio', 'video', 'photo', 'program_booklet', 'press_clip'].includes(mediaType)
      ? mediaType
      : 'audio';
    const r = await dbClient.run(
      `INSERT INTO media_archive_items (title, media_type, recorded_date, concert_or_project, credits, rights_clearance, external_url, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [String(title).trim(), validType, String(recordedDate), String(concertOrProject).trim(), String(credits).trim(), String(rightsClearance).trim(), String(externalUrl).trim(), req.user!.id],
    );
    return res.status(201).json({ id: r.lastInsertRowid });
  };
  router.post('/enterprise/media', handleCreateMedia);
  router.post('/enterprise/media-archive', handleCreateMedia);

  const handleDeleteMedia = async (req: AuthedRequest, res: any) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>('SELECT created_by FROM media_archive_items WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Medya kaydı bulunamadı.' });
    if (!isExecutive(req.authz!.actor) && Number(existing.created_by) !== req.user!.id) {
      return res.status(403).json({ error: 'Bu medya kaydını silme yetkiniz yok.' });
    }
    await dbClient.run('DELETE FROM media_archive_items WHERE id = ?', [id]);
    return res.json({ ok: true });
  };
  router.delete('/enterprise/media/:id', handleDeleteMedia);
  router.delete('/enterprise/media-archive/:id', handleDeleteMedia);

  // ---- Volunteers ----
  router.get('/enterprise/volunteers', async (_req: AuthedRequest, res) => {
    const shifts = await dbClient.query<any>('SELECT * FROM volunteer_shifts ORDER BY shift_date DESC, id DESC');
    return res.json({ shifts, volunteerShifts: shifts });
  });

  router.post('/enterprise/volunteers', async (req: AuthedRequest, res) => {
    const {
      volunteerName,
      volunteerEmail = '',
      eventTitle,
      shiftTitle,
      roleLabel = 'Karşılama & Erişim Destek',
      shiftDate,
      hoursLogged = 0,
      status = 'assigned',
      notes = '',
    } = req.body || {};
    const resolvedEvent = String(eventTitle || shiftTitle || '').trim();
    const resolvedDate = String(shiftDate || new Date().toISOString().slice(0, 10)).trim();
    if (!volunteerName || !resolvedEvent) {
      return res.status(400).json({ error: 'Gönüllü adı ve görev/etkinlik başlığı zorunludur.' });
    }
    const validStatus = ['assigned', 'confirmed', 'completed', 'cancelled'].includes(status) ? status : 'assigned';
    const r = await dbClient.run(
      `INSERT INTO volunteer_shifts (volunteer_name, volunteer_email, event_title, role_label, shift_date, hours_logged, status, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [String(volunteerName).trim(), String(volunteerEmail).trim(), resolvedEvent, String(roleLabel).trim(), resolvedDate, Number(hoursLogged) || 0, validStatus, String(notes).trim(), req.user!.id],
    );
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.patch('/enterprise/volunteers/:id', async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { status, hoursLogged, notes } = req.body || {};
    await dbClient.run(
      `UPDATE volunteer_shifts
       SET status = COALESCE(?, status),
           hours_logged = COALESCE(?, hours_logged),
           notes = COALESCE(?, notes)
       WHERE id = ?`,
      [
        status && ['assigned', 'confirmed', 'completed', 'cancelled'].includes(status) ? status : null,
        hoursLogged !== undefined ? Number(hoursLogged) : null,
        notes !== undefined ? String(notes).trim() : null,
        id,
      ],
    );
    return res.json({ ok: true });
  });

  router.delete('/enterprise/volunteers/:id', async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>('SELECT created_by FROM volunteer_shifts WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Vardiya bulunamadı.' });
    if (!isExecutive(req.authz!.actor) && Number(existing.created_by) !== req.user!.id) {
      return res.status(403).json({ error: 'Bu vardiya kaydını silme yetkiniz yok.' });
    }
    await dbClient.run('DELETE FROM volunteer_shifts WHERE id = ?', [id]);
    return res.json({ ok: true });
  });

  // ---- Strategy ----
  router.get('/enterprise/strategy', async (_req: AuthedRequest, res) => {
    const goals = await dbClient.query<any>(
      `SELECT s.*, u.name AS unit_name FROM strategic_goals s LEFT JOIN units u ON u.id = s.unit_id ORDER BY s.id DESC`,
    );
    return res.json({ goals, strategicGoals: goals });
  });

  router.post('/enterprise/strategy', async (req: AuthedRequest, res) => {
    if (!isExecutive(req.authz!.actor)) {
      return res.status(403).json({ error: 'Stratejik hedef ekleme yetkisi üst yönetime aittir.' });
    }
    const {
      periodLabel,
      period,
      pillar = 'Sanatsal Üretim',
      objective,
      title,
      keyResult,
      targetMetric,
      unitId = null,
      progressPct,
      progressPercent,
      status = 'on_track',
    } = req.body || {};
    const resolvedObj = String(objective || title || '').trim();
    const resolvedKr = String(keyResult || targetMetric || '').trim();
    const resolvedPeriod = String(periodLabel || period || '2026–2027 Sezonu').trim();
    const resolvedPct = Math.max(0, Math.min(100, Number(progressPct ?? progressPercent ?? 0) || 0));
    if (!resolvedObj || !resolvedKr) return res.status(400).json({ error: 'Amaç ve ölçülebilir sonuç zorunludur.' });
    const validStatus = ['on_track', 'at_risk', 'delayed', 'achieved'].includes(status) ? status : 'on_track';
    const r = await dbClient.run(
      `INSERT INTO strategic_goals (period_label, pillar, objective, key_result, unit_id, progress_pct, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [resolvedPeriod, String(pillar), resolvedObj, resolvedKr, unitId ? Number(unitId) : null, resolvedPct, validStatus, req.user!.id],
    );
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.patch('/enterprise/strategy/:id', async (req: AuthedRequest, res) => {
    if (!isExecutive(req.authz!.actor)) {
      return res.status(403).json({ error: 'Stratejik hedef güncelleme yetkisi üst yönetime aittir.' });
    }
    const id = Number(req.params.id);
    const { progressPct, status, objective, keyResult } = req.body || {};
    await dbClient.run(
      `UPDATE strategic_goals
       SET progress_pct = COALESCE(?, progress_pct),
           status = COALESCE(?, status),
           objective = COALESCE(?, objective),
           key_result = COALESCE(?, key_result)
       WHERE id = ?`,
      [
        progressPct !== undefined ? Math.max(0, Math.min(100, Number(progressPct) || 0)) : null,
        status && ['on_track', 'at_risk', 'delayed', 'achieved'].includes(status) ? status : null,
        objective !== undefined ? String(objective).trim() : null,
        keyResult !== undefined ? String(keyResult).trim() : null,
        id,
      ],
    );
    return res.json({ ok: true });
  });

  router.delete('/enterprise/strategy/:id', async (req: AuthedRequest, res) => {
    if (!isExecutive(req.authz!.actor)) {
      return res.status(403).json({ error: 'Stratejik hedef silme yetkisi üst yönetime aittir.' });
    }
    await dbClient.run('DELETE FROM strategic_goals WHERE id = ?', [Number(req.params.id)]);
    return res.json({ ok: true });
  });

  // ---- Risks ----
  router.get('/enterprise/risks', async (_req: AuthedRequest, res) => {
    const risks = await dbClient.query<any>(
      `SELECT r.*, u.name AS unit_name FROM risk_register r LEFT JOIN units u ON u.id = r.owner_unit_id ORDER BY (r.likelihood * r.impact) DESC, r.id DESC`,
    );
    return res.json({ risks });
  });

  router.post('/enterprise/risks', async (req: AuthedRequest, res) => {
    const { title, category = 'Operasyonel', likelihood, impact, severity, mitigationPlan = '', ownerUnitId = null } = req.body || {};
    if (!title || String(title).trim().length < 2) return res.status(400).json({ error: 'Risk başlığı zorunludur.' });
    const sevMap: Record<string, [number, number]> = {
      low: [1, 2],
      medium: [3, 3],
      high: [4, 4],
      critical: [5, 5],
    };
    const [defL, defI] = sevMap[String(severity || '')] || [2, 3];
    const r = await dbClient.run(
      `INSERT INTO risk_register (title, category, likelihood, impact, mitigation_plan, owner_unit_id, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        String(title).trim(),
        String(category),
        Math.max(1, Math.min(5, Number(likelihood ?? defL) || 2)),
        Math.max(1, Math.min(5, Number(impact ?? defI) || 3)),
        String(mitigationPlan).trim(),
        ownerUnitId ? Number(ownerUnitId) : null,
        req.user!.id,
      ],
    );
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.patch('/enterprise/risks/:id', async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { status, mitigationPlan, likelihood, impact } = req.body || {};
    await dbClient.run(
      `UPDATE risk_register
       SET status = COALESCE(?, status),
           mitigation_plan = COALESCE(?, mitigation_plan),
           likelihood = COALESCE(?, likelihood),
           impact = COALESCE(?, impact)
       WHERE id = ?`,
      [
        status && ['open', 'mitigating', 'closed'].includes(status) ? status : null,
        mitigationPlan !== undefined ? String(mitigationPlan).trim() : null,
        likelihood !== undefined ? Math.max(1, Math.min(5, Number(likelihood) || 2)) : null,
        impact !== undefined ? Math.max(1, Math.min(5, Number(impact) || 3)) : null,
        id,
      ],
    );
    return res.json({ ok: true });
  });

  router.delete('/enterprise/risks/:id', async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>('SELECT created_by FROM risk_register WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Risk kaydı bulunamadı.' });
    if (!isExecutive(req.authz!.actor) && Number(existing.created_by) !== req.user!.id) {
      return res.status(403).json({ error: 'Bu risk kaydını silme yetkiniz yok.' });
    }
    await dbClient.run('DELETE FROM risk_register WHERE id = ?', [id]);
    return res.json({ ok: true });
  });

  // ---- Helpdesk ----
  router.get('/enterprise/helpdesk', async (req: AuthedRequest, res) => {
    const isExecUser = isExecutive(req.authz!.actor);
    const tickets = await dbClient.query<any>(
      `SELECT h.*, u.full_name AS requester_name FROM helpdesk_tickets h JOIN users u ON u.id = h.requester_id
       WHERE ? = 1 OR h.requester_id = ?
       ORDER BY h.id DESC`,
      [isExecUser ? 1 : 0, req.user!.id],
    );
    return res.json({ tickets });
  });

  router.post('/enterprise/helpdesk', async (req: AuthedRequest, res) => {
    const { subject, category = 'Teknik & Hesap', priority = 'normal', description = '' } = req.body || {};
    if (!subject || String(subject).trim().length < 2) {
      return res.status(400).json({ error: 'Destek talebi konusu zorunludur.' });
    }
    const validPriority = ['low', 'normal', 'high', 'critical'].includes(priority) ? priority : 'normal';
    const code = `DST-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const r = await dbClient.run(
      `INSERT INTO helpdesk_tickets (code, subject, category, priority, description, requester_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [code, String(subject).trim(), String(category), validPriority, String(description).trim(), req.user!.id],
    );
    return res.status(201).json({ id: r.lastInsertRowid, code });
  });

  router.patch('/enterprise/helpdesk/:id', async (req: AuthedRequest, res) => {
    if (!isExecutive(req.authz!.actor)) {
      return res.status(403).json({ error: 'Destek talebi durumunu güncelleme yetkisi yöneticilere aittir.' });
    }
    const id = Number(req.params.id);
    const { status = 'resolved', resolutionNote = '' } = req.body || {};
    const validStatus = ['open', 'in_progress', 'waiting_user', 'resolved', 'closed'].includes(status)
      ? status
      : 'resolved';
    await dbClient.run(
      'UPDATE helpdesk_tickets SET status = ?, resolution_note = ?, updated_at = ? WHERE id = ?',
      [validStatus, String(resolutionNote).trim(), utcNowSql(), id],
    );
    return res.json({ ok: true });
  });

  router.delete('/enterprise/helpdesk/:id', async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>('SELECT requester_id FROM helpdesk_tickets WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Destek talebi bulunamadı.' });
    if (!isExecutive(req.authz!.actor) && Number(existing.requester_id) !== req.user!.id) {
      return res.status(403).json({ error: 'Bu destek talebini silme yetkiniz yok.' });
    }
    await dbClient.run('DELETE FROM helpdesk_tickets WHERE id = ?', [id]);
    return res.json({ ok: true });
  });

  return router;
}
