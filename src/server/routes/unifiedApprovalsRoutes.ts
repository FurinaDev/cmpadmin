import type { Router } from 'express';
import {
  canAccessApproval,
  canAccessUnitWorkspace,
  canDecideApproval,
  isExecutive,
  isUnitCoordinator,
} from '../../domain/authorization.ts';
import { createDedupedNotificationAsync, dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { requireAuth, requireInternalUser, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';

export type UnifiedApprovalSource =
  | 'approval'
  | 'workflow'
  | 'comms_content'
  | 'outbound_mail'
  | 'automation_critical';

export type UnifiedApprovalStatus = 'pending' | 'approved' | 'rejected' | 'revision_requested';

export interface UnifiedApprovalItem {
  uid: string;
  sourceType: UnifiedApprovalSource;
  sourceId: number;
  sourceLabel: string;
  category: string;
  title: string;
  summary: string;
  unitId: number | null;
  unitName: string | null;
  relatedEntity: { type: string; id: number | null; label: string } | null;
  requesterId: number | null;
  requesterName: string;
  approverScopeLabel: string;
  canDecide: boolean;
  decisionBlockReason?: string;
  status: UnifiedApprovalStatus;
  rawStatus: string;
  dueDate: string | null;
  createdAt: string;
  decidedAt: string | null;
  deciderName: string | null;
  reviewNote: string;
  detailPath: string;
}

function normalizeGenericStatus(raw: string): UnifiedApprovalStatus {
  const s = String(raw || '').toLowerCase();
  if (s === 'approved' || s === 'executed' || s === 'sent') return 'approved';
  if (s === 'rejected' || s === 'cancelled') return 'rejected';
  if (s === 'revision_requested') return 'revision_requested';
  return 'pending';
}

export function createUnifiedApprovalsRouter(): Router {
  const router = createAsyncRouter();

  // Strictly block external artists and advisory board from internal approval queues
  const blockAdvisoryBoard = (req: AuthedRequest, res: any, next: any) => {
    if (req.user?.globalRole === 'advisory_board') {
      return res.status(403).json({
        error: 'Bağımsız Danışma Kurulu üyeleri iç operasyonel onay kuyruklarına erişemez.',
      });
    }
    return next();
  };
  router.use('/approvals/unified', requireAuth, requireInternalUser, blockAdvisoryBoard);
  router.use('/approvals/policies', requireAuth, requireInternalUser, blockAdvisoryBoard);

  router.get('/approvals/policies', async (req: AuthedRequest, res) => {
    const rows = await dbClient.query<any>(
      `SELECT id, policy_key AS policyKey, label AS displayName,
              approver_scope AS approverRoleRule,
              require_revision_note AS requiresNoteOnReject, is_active AS isActive, updated_at AS updatedAt
       FROM approval_routing_policies
       ORDER BY id ASC`,
    );
    return res.json({
      canEditPolicies: isExecutive(req.user!),
      policies: rows.map((r) => ({
        ...r,
        id: Number(r.id),
        allowGadOverride: r.approverRoleRule === 'general_artistic_director' || r.approverRoleRule === 'executives',
        requiresNoteOnReject: Boolean(r.requiresNoteOnReject),
        isActive: Boolean(r.isActive),
      })),
    });
  });

  router.put('/approvals/policies/:policyKey', async (req: AuthedRequest, res) => {
    if (!isExecutive(req.user!)) {
      return res.status(403).json({ error: 'Onay yönlendirme politikalarını yalnızca yetkili yürütme düzenleyebilir.' });
    }
    const policyKey = String(req.params.policyKey || '').trim();
    const existing = await dbClient.get<{ id: number }>(
      'SELECT id FROM approval_routing_policies WHERE policy_key = ?',
      [policyKey],
    );
    if (!existing) return res.status(404).json({ error: 'Onay politikası bulunamadı.' });

    const { approverRoleRule, requiresNoteOnReject, isActive } = req.body ?? {};
    const validRules = new Set([
      'unit_coordinator',
      'comms_coordinator',
      'secretary_general',
      'general_artistic_director',
      'executive_board',
      'executives',
    ]);
    if (approverRoleRule !== undefined && !validRules.has(String(approverRoleRule))) {
      return res.status(400).json({ error: 'Geçersiz onay makamı kuralı.' });
    }

    await dbClient.run(
      `UPDATE approval_routing_policies
       SET approver_scope = COALESCE(?, approver_scope),
           require_revision_note = COALESCE(?, require_revision_note),
           is_active = COALESCE(?, is_active),
           updated_by = ?,
           updated_at = ?
       WHERE policy_key = ?`,
      [
        approverRoleRule ? String(approverRoleRule) : null,
        requiresNoteOnReject !== undefined ? (requiresNoteOnReject ? 1 : 0) : null,
        isActive !== undefined ? (isActive ? 1 : 0) : null,
        req.user!.id,
        utcNowSql(),
        policyKey,
      ],
    );

    await writeAuditLogAsync(req.user!, 'approval_policy_updated', 'approval_routing_policy', Number(existing.id), {
      policyKey,
      approverRoleRule,
      requiresNoteOnReject,
      isActive,
    });
    return res.json({ ok: true });
  });

  // ============================================================
  // LIVE UNIFIED AGGREGATION ACROSS ALL 5 EXISTING APPROVAL SOURCES
  // Zero duplicate tables — mutating an item updates the real source record directly.
  // ============================================================
  router.get('/approvals/unified', async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const user = req.user!;
    const statusFilter = String(req.query.status || 'all');
    const sourceFilter = String(req.query.sourceType || 'all');
    const mineOnly = String(req.query.mine || '') === 'true';

    const [
      approvalRows,
      workflowRows,
      commsRows,
      mailRows,
      autoRows,
      policyRows,
    ] = await Promise.all([
      dbClient.query<any>(
        `SELECT a.id, a.title, a.category, a.summary, a.unit_id AS unitId, u.name AS unitName, u.slug AS unitSlug,
                a.project_id AS projectId, p.title AS projectTitle,
                a.event_id AS eventId, ev.title AS eventTitle,
                a.due_date AS dueDate, a.requested_by AS requestedBy, reqU.full_name AS requestedByName,
                a.status, a.review_note AS reviewNote, a.decided_at AS decidedAt,
                revU.full_name AS reviewerName, a.created_at AS createdAt
         FROM approvals a
         LEFT JOIN units u ON u.id = a.unit_id
         LEFT JOIN projects p ON p.id = a.project_id
         LEFT JOIN events ev ON ev.id = a.event_id
         JOIN users reqU ON reqU.id = a.requested_by
         LEFT JOIN users revU ON revU.id = a.reviewer_id
         ORDER BY a.created_at DESC`,
      ),
      dbClient.query<any>(
        `SELECT w.id, w.entity_type AS entityType, w.entity_id AS entityId, w.title, w.step_name AS stepName,
                w.status, w.requested_by AS requestedBy, reqU.full_name AS requestedByName,
                w.decided_by AS decidedBy, decU.full_name AS deciderName,
                w.decision_note AS decisionNote, w.decided_at AS decidedAt, w.created_at AS createdAt
         FROM workflow_approvals w
         JOIN users reqU ON reqU.id = w.requested_by
         LEFT JOIN users decU ON decU.id = w.decided_by
         ORDER BY w.created_at DESC`,
      ),
      dbClient.query<any>(
        `SELECT c.id, c.unit_id AS unitId, u.name AS unitName, u.slug AS unitSlug,
                c.title, c.channel, c.stage, c.scheduled_for AS scheduledFor, c.campaign_name AS campaignName,
                c.project_id AS projectId, p.title AS projectTitle,
                c.event_id AS eventId, ev.title AS eventTitle,
                c.approval_status AS approvalStatus, c.approved_at AS approvedAt,
                c.created_by AS createdBy, cu.full_name AS creatorName,
                ap.full_name AS approverName, c.created_at AS createdAt
         FROM comm_content_items c
         JOIN units u ON u.id = c.unit_id
         LEFT JOIN projects p ON p.id = c.project_id
         LEFT JOIN events ev ON ev.id = c.event_id
         JOIN users cu ON cu.id = c.created_by
         LEFT JOIN users ap ON ap.id = c.approver_id
         WHERE COALESCE(c.approval_status, 'not_required') != 'not_required'
         ORDER BY c.created_at DESC`,
      ),
      dbClient.query<any>(
        `SELECT m.id, m.mailbox_email AS mailboxEmail, m.unit_id AS unitId, u.name AS unitName, u.slug AS unitSlug,
                m.to_address AS toAddress, m.subject, m.internal_notes AS internalNotes,
                m.approval_status AS approvalStatus, m.created_by AS createdBy,
                cu.full_name AS creatorName, ap.full_name AS approverName, m.created_at AS createdAt
         FROM mail_messages m
         LEFT JOIN units u ON u.id = m.unit_id
         LEFT JOIN users cu ON cu.id = m.created_by
         LEFT JOIN users ap ON ap.id = m.approved_by
         WHERE m.approval_status != 'not_required'
         ORDER BY m.created_at DESC`,
      ),
      dbClient.query<any>(
        `SELECT q.id, q.scenario_key AS scenarioKey, q.title, q.impact_summary AS impactSummary,
                q.status, q.requested_by AS requestedBy, reqU.full_name AS requesterName,
                q.decided_by AS decidedBy, decU.full_name AS deciderName,
                q.decision_note AS decisionNote, q.decided_at AS decidedAt, q.created_at AS createdAt
         FROM automation_approval_queue q
         LEFT JOIN users reqU ON reqU.id = q.requested_by
         LEFT JOIN users decU ON decU.id = q.decided_by
         ORDER BY q.created_at DESC`,
      ),
      dbClient.query<any>(
        'SELECT policy_key AS policyKey, label AS displayName, approver_scope AS approverRoleRule FROM approval_routing_policies',
      ),
    ]);

    const items: UnifiedApprovalItem[] = [];

    // 1. Standard institutional & unit approvals (`approvals`)
    for (const a of approvalRows) {
      const unitId = a.unitId !== null ? Number(a.unitId) : null;
      const requestedBy = Number(a.requestedBy);
      if (!canAccessApproval(authz, { unitId, requestedBy })) continue;

      const decisionAuth = canDecideApproval(authz, {
        category: a.category,
        unitId,
        requestedBy,
      });
      const normStatus = normalizeGenericStatus(a.status);
      items.push({
        uid: `approval:${a.id}`,
        sourceType: 'approval',
        sourceId: Number(a.id),
        sourceLabel: 'Kurumsal / Birim Onayı',
        category: a.category,
        title: a.title,
        summary: a.summary || '',
        unitId,
        unitName: a.unitName || null,
        relatedEntity: a.projectId
          ? { type: 'project', id: Number(a.projectId), label: a.projectTitle || `Proje #${a.projectId}` }
          : a.eventId
            ? { type: 'event', id: Number(a.eventId), label: a.eventTitle || `Etkinlik #${a.eventId}` }
            : null,
        requesterId: requestedBy,
        requesterName: a.requestedByName || 'Üye',
        approverScopeLabel: unitId ? `${a.unitName || 'Birim'} Koordinatörü` : 'Genel Sekreterlik / Yetkili Makam',
        canDecide: decisionAuth.allowed && (normStatus === 'pending' || normStatus === 'revision_requested'),
        decisionBlockReason: decisionAuth.allowed ? undefined : decisionAuth.reason,
        status: normStatus,
        rawStatus: a.status,
        dueDate: a.dueDate || null,
        createdAt: a.createdAt,
        decidedAt: a.decidedAt || null,
        deciderName: a.reviewerName || null,
        reviewNote: a.reviewNote || '',
        detailPath: a.unitSlug ? `/units/${a.unitSlug}` : '/secretariat',
      });
    }

    // 2. Workflow approvals (`workflow_approvals`)
    for (const w of workflowRows) {
      const requestedBy = Number(w.requestedBy);
      const isCoord = authz.snapshot.activeCoordinators.some((c) => c.userId === user.id);
      if (!isExecutive(user) && !isCoord && requestedBy !== user.id) continue;

      // Secretary General handles admin/secretariat workflows; GAD does NOT auto-approve unrelated operational steps unless explicitly designated
      const isSg = user.globalRole === 'secretary_general';
      const isArtisticEntity = ['artist_work', 'repertoire', 'production', 'open_call'].includes(String(w.entityType || ''));
      const canDecideWorkflow =
        isSg || (user.globalRole === 'general_artistic_director' && isArtisticEntity);
      const normStatus = normalizeGenericStatus(w.status);

      items.push({
        uid: `workflow:${w.id}`,
        sourceType: 'workflow',
        sourceId: Number(w.id),
        sourceLabel: 'İş Akışı Onayı',
        category: w.stepName || w.entityType,
        title: w.title,
        summary: `${w.stepName} · İlgili kayıt: ${w.entityType} #${w.entityId}`,
        unitId: null,
        unitName: null,
        relatedEntity: { type: w.entityType, id: Number(w.entityId), label: `${w.entityType} #${w.entityId}` },
        requesterId: requestedBy,
        requesterName: w.requestedByName || 'Üye',
        approverScopeLabel: isArtisticEntity ? 'Genel Sanat Yönetmeni / Genel Sekreter' : 'Genel Sekreterlik',
        canDecide: canDecideWorkflow && (normStatus === 'pending' || normStatus === 'revision_requested'),
        decisionBlockReason: canDecideWorkflow
          ? undefined
          : 'Bu iş akışı adımını yalnızca yetkili onay makamı karara bağlayabilir.',
        status: normStatus,
        rawStatus: w.status,
        dueDate: null,
        createdAt: w.createdAt,
        decidedAt: w.decidedAt || null,
        deciderName: w.deciderName || null,
        reviewNote: w.decisionNote || '',
        detailPath: w.entityType === 'contract' ? '/contracts' : w.entityType === 'budget' ? '/budget' : '/works',
      });
    }

    // 3. Communications Publish Approvals (`comm_content_items`) — ONLY Comms Coordinator decides (GAD does NOT auto-approve!)
    for (const c of commsRows) {
      const unitId = Number(c.unitId);
      const createdBy = Number(c.createdBy);
      const canSee = isExecutive(user) || canAccessUnitWorkspace(authz, unitId) || createdBy === user.id;
      if (!canSee) continue;

      const isCommsCoord = isUnitCoordinator(user.id, unitId, authz.snapshot);
      const normStatus = normalizeGenericStatus(c.approvalStatus);

      items.push({
        uid: `comms_content:${c.id}`,
        sourceType: 'comms_content',
        sourceId: Number(c.id),
        sourceLabel: 'İletişim Yayın Onayı',
        category: `Yayın · ${c.channel}`,
        title: c.title,
        summary: c.campaignName ? `Kampanya: ${c.campaignName} (${c.stage})` : `Kanal: ${c.channel} (${c.stage})`,
        unitId,
        unitName: c.unitName || 'İletişim Koordinatörlüğü',
        relatedEntity: c.eventId
          ? { type: 'event', id: Number(c.eventId), label: c.eventTitle || `Etkinlik #${c.eventId}` }
          : c.projectId
            ? { type: 'project', id: Number(c.projectId), label: c.projectTitle || `Proje #${c.projectId}` }
            : null,
        requesterId: createdBy,
        requesterName: c.creatorName || 'Üye',
        approverScopeLabel: 'İletişim Koordinatörü',
        canDecide: isCommsCoord && (normStatus === 'pending' || normStatus === 'revision_requested'),
        decisionBlockReason: isCommsCoord
          ? undefined
          : 'İletişim yayın onayları yalnızca İletişim Koordinatörü tarafından verilir.',
        status: normStatus,
        rawStatus: c.approvalStatus,
        dueDate: c.scheduledFor ? String(c.scheduledFor).slice(0, 10) : null,
        createdAt: c.createdAt,
        decidedAt: c.approvedAt || null,
        deciderName: c.approverName || null,
        reviewNote: '',
        detailPath: `/units/${c.unitSlug}/content_studio`,
      });
    }

    // 4. Outbound Institutional Mail Approvals (`mail_messages`)
    for (const m of mailRows) {
      const unitId = m.unitId !== null ? Number(m.unitId) : null;
      const createdBy = m.createdBy !== null ? Number(m.createdBy) : null;
      const canSee =
        isExecutive(user) ||
        (unitId !== null && canAccessUnitWorkspace(authz, unitId)) ||
        createdBy === user.id;
      if (!canSee) continue;

      const canDecideMail =
        unitId !== null
          ? isUnitCoordinator(user.id, unitId, authz.snapshot)
          : user.globalRole === 'secretary_general';
      const normStatus = normalizeGenericStatus(m.approvalStatus);

      items.push({
        uid: `outbound_mail:${m.id}`,
        sourceType: 'outbound_mail',
        sourceId: Number(m.id),
        sourceLabel: 'Resmî E-posta Gönderim Onayı',
        category: m.mailboxEmail,
        title: m.subject,
        summary: `Alıcı: ${m.toAddress} · Posta kutusu: ${m.mailboxEmail}`,
        unitId,
        unitName: m.unitName || null,
        relatedEntity: null,
        requesterId: createdBy,
        requesterName: m.creatorName || 'Üye',
        approverScopeLabel: unitId ? `${m.unitName || 'Birim'} Koordinatörü` : 'Genel Sekreter',
        canDecide: canDecideMail && normStatus === 'pending',
        decisionBlockReason: canDecideMail
          ? undefined
          : 'Birim posta kutusu gönderim onayları ilgili Birim Koordinatörüne aittir.',
        status: normStatus,
        rawStatus: m.approvalStatus,
        dueDate: null,
        createdAt: m.createdAt,
        decidedAt: null,
        deciderName: m.approverName || null,
        reviewNote: m.internalNotes || '',
        detailPath: '/mail',
      });
    }

    // 5. Critical Automation Approval Queue (`automation_approval_queue`)
    for (const q of autoRows) {
      const requestedBy = q.requestedBy !== null ? Number(q.requestedBy) : null;
      if (!isExecutive(user) && requestedBy !== user.id) continue;

      const canDecideAuto = isExecutive(user);
      const normStatus = normalizeGenericStatus(q.status);

      items.push({
        uid: `automation_critical:${q.id}`,
        sourceType: 'automation_critical',
        sourceId: Number(q.id),
        sourceLabel: 'Kritik Otomasyon Onayı',
        category: q.scenarioKey,
        title: q.title,
        summary: q.impactSummary,
        unitId: null,
        unitName: null,
        relatedEntity: null,
        requesterId: requestedBy,
        requesterName: q.requesterName || 'CMP Otomasyon Motoru',
        approverScopeLabel: 'Yürütme Yetkilisi (GSY / Genel Sekreter)',
        canDecide: canDecideAuto && normStatus === 'pending',
        decisionBlockReason: canDecideAuto ? undefined : 'Kritik otomasyon onayları yalnızca yürütme tarafından verilebilir.',
        status: normStatus,
        rawStatus: q.status,
        dueDate: null,
        createdAt: q.createdAt,
        decidedAt: q.decidedAt || null,
        deciderName: q.deciderName || null,
        reviewNote: q.decisionNote || '',
        detailPath: '/automation',
      });
    }

    // Sort pending first, then newest
    items.sort((a, b) => {
      const pA = a.status === 'pending' ? 0 : a.status === 'revision_requested' ? 1 : 2;
      const pB = b.status === 'pending' ? 0 : b.status === 'revision_requested' ? 1 : 2;
      if (pA !== pB) return pA - pB;
      return String(b.createdAt).localeCompare(String(a.createdAt));
    });

    const counts = {
      total: items.length,
      pending: items.filter((i) => i.status === 'pending').length,
      actionableByMe: items.filter((i) => i.canDecide).length,
      approved: items.filter((i) => i.status === 'approved').length,
      rejected: items.filter((i) => i.status === 'rejected').length,
      revisionRequested: items.filter((i) => i.status === 'revision_requested').length,
    };

    const filtered = items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (sourceFilter !== 'all' && item.sourceType !== sourceFilter) return false;
      if (mineOnly && !item.canDecide) return false;
      return true;
    });

    return res.json({
      counts,
      policies: policyRows,
      items: filtered,
    });
  });

  // ============================================================
  // DIRECT SOURCE-RECORD MUTATION (ZERO DUPLICATION)
  // ============================================================
  router.post('/approvals/unified/:sourceType/:id/decide', async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const user = req.user!;
    const sourceType = String(req.params.sourceType || '') as UnifiedApprovalSource;
    const id = Number(req.params.id);
    const decision = String(req.body?.decision || '').trim() as 'approved' | 'rejected' | 'revision_requested';
    const note = String(req.body?.note || '').trim().slice(0, 1000);

    if (!['approved', 'rejected', 'revision_requested'].includes(decision)) {
      return res.status(400).json({ error: 'Karar değeri approved, rejected veya revision_requested olmalıdır.' });
    }

    const nowSql = utcNowSql();

    if (sourceType === 'approval') {
      const existing = await dbClient.get<{
        id: number;
        title: string;
        category: string;
        unitId: number | null;
        requestedBy: number;
      }>(
        'SELECT id, title, category, unit_id AS unitId, requested_by AS requestedBy FROM approvals WHERE id = ?',
        [id],
      );
      if (!existing) return res.status(404).json({ error: 'Onay kaydı bulunamadı.' });
      const check = canDecideApproval(authz, {
        category: existing.category,
        unitId: existing.unitId !== null ? Number(existing.unitId) : null,
        requestedBy: Number(existing.requestedBy),
      });
      if (!check.allowed) return res.status(403).json({ error: check.reason });

      await dbClient.run(
        `UPDATE approvals
         SET status = ?, review_note = ?, reviewer_id = ?, decided_at = ?
         WHERE id = ?`,
        [decision, note, user.id, nowSql, id],
      );
      if (Number(existing.requestedBy) !== user.id) {
        await createDedupedNotificationAsync({
          userId: Number(existing.requestedBy),
          category: 'approval',
          title: `Onay talebiniz güncellendi: ${existing.title}`,
          message:
            decision === 'approved'
              ? 'Talebiniz onaylandı.'
              : decision === 'revision_requested'
                ? `Revizyon istendi${note ? `: ${note}` : ''}`
                : `Talebiniz reddedildi${note ? `: ${note}` : ''}`,
          linkPath: '/approvals',
          dedupeKey: `unified-approval:approval:${id}:${decision}:${nowSql.slice(0, 13)}`,
        });
      }
      await writeAuditLogAsync(user, 'unified_approval_decided', 'approval', id, { sourceType, decision });
      return res.json({ ok: true, sourceType, id, status: decision });
    }

    if (sourceType === 'workflow') {
      const existing = await dbClient.get<{ id: number; title: string; entityType: string; requestedBy: number }>(
        'SELECT id, title, entity_type AS entityType, requested_by AS requestedBy FROM workflow_approvals WHERE id = ?',
        [id],
      );
      if (!existing) return res.status(404).json({ error: 'İş akışı onayı bulunamadı.' });
      const isSg = user.globalRole === 'secretary_general';
      const isArtisticEntity = ['artist_work', 'repertoire', 'production', 'open_call'].includes(
        String(existing.entityType || ''),
      );
      if (!isSg && !(user.globalRole === 'general_artistic_director' && isArtisticEntity)) {
        return res.status(403).json({ error: 'Bu iş akışı onayını karara bağlama yetkiniz bulunmamaktadır.' });
      }
      await dbClient.run(
        `UPDATE workflow_approvals
         SET status = ?, decision_note = ?, decided_by = ?, decided_at = ?
         WHERE id = ?`,
        [decision, note, user.id, nowSql, id],
      );
      if (Number(existing.requestedBy) !== user.id) {
        await createDedupedNotificationAsync({
          userId: Number(existing.requestedBy),
          category: 'approval',
          title: `İş akışı onayı güncellendi: ${existing.title}`,
          message: note || decision,
          linkPath: '/approvals',
          dedupeKey: `unified-approval:workflow:${id}:${decision}:${nowSql.slice(0, 13)}`,
        });
      }
      await writeAuditLogAsync(user, 'unified_approval_decided', 'workflow_approval', id, { sourceType, decision });
      return res.json({ ok: true, sourceType, id, status: decision });
    }

    if (sourceType === 'comms_content') {
      const existing = await dbClient.get<{ id: number; unitId: number; title: string; createdBy: number; stage: string }>(
        'SELECT id, unit_id AS unitId, title, created_by AS createdBy, stage FROM comm_content_items WHERE id = ?',
        [id],
      );
      if (!existing) return res.status(404).json({ error: 'İletişim içerik kaydı bulunamadı.' });
      // STRICT INSTITUTIONAL RULE: Only active Coordinator of the Comms unit may decide comms publish approvals (NEVER GAD auto-approve)
      if (!isUnitCoordinator(user.id, Number(existing.unitId), authz.snapshot)) {
        return res.status(403).json({
          error: 'İletişim yayın onayları yalnızca ilgili İletişim Koordinatörü tarafından verilebilir.',
        });
      }
      const nextStage =
        decision === 'approved'
          ? ['idea', 'draft', 'review'].includes(existing.stage)
            ? 'approved'
            : existing.stage
          : 'draft';
      await dbClient.run(
        `UPDATE comm_content_items
         SET approval_status = ?, stage = ?, approver_id = ?, approved_at = ?
         WHERE id = ?`,
        [decision, nextStage, user.id, nowSql, id],
      );
      if (Number(existing.createdBy) !== user.id) {
        await createDedupedNotificationAsync({
          userId: Number(existing.createdBy),
          category: 'approval',
          title: `Yayın onayı güncellendi: ${existing.title}`,
          message:
            decision === 'approved'
              ? 'İçerik yayına hazır olarak onaylandı.'
              : decision === 'revision_requested'
                ? `Revizyon istendi${note ? `: ${note}` : ''}`
                : `Yayın onayı reddedildi${note ? `: ${note}` : ''}`,
          linkPath: '/approvals',
          dedupeKey: `unified-approval:comms:${id}:${decision}:${nowSql.slice(0, 13)}`,
        });
      }
      await writeAuditLogAsync(user, 'unified_approval_decided', 'comm_content_item', id, {
        sourceType,
        decision,
        nextStage,
      });
      return res.json({ ok: true, sourceType, id, status: decision, stage: nextStage });
    }

    if (sourceType === 'outbound_mail') {
      const existing = await dbClient.get<{
        id: number;
        unitId: number | null;
        subject: string;
        createdBy: number | null;
        internalNotes: string;
      }>(
        'SELECT id, unit_id AS unitId, subject, created_by AS createdBy, internal_notes AS internalNotes FROM mail_messages WHERE id = ?',
        [id],
      );
      if (!existing) return res.status(404).json({ error: 'E-posta kaydı bulunamadı.' });
      const canDecideMail =
        existing.unitId !== null
          ? isUnitCoordinator(user.id, Number(existing.unitId), authz.snapshot)
          : user.globalRole === 'secretary_general';
      if (!canDecideMail) {
        return res.status(403).json({
          error: 'Bu e-posta gönderimini onaylama yetkisi ilgili Birim Koordinatörü veya Genel Sekretere aittir.',
        });
      }
      const nextStatus = decision === 'approved' ? 'approved' : 'not_required';
      const nextFolder = decision === 'approved' ? undefined : 'drafts';
      const notePrefix =
        decision === 'revision_requested'
          ? `[Revizyon Talebi — ${user.fullName}]`
          : decision === 'rejected'
            ? `[Reddedildi — ${user.fullName}]`
            : `[Onaylandı — ${user.fullName}]`;
      const updatedNotes = [existing.internalNotes, note ? `${notePrefix} ${note}` : notePrefix]
        .filter(Boolean)
        .join('\n');

      await dbClient.run(
        `UPDATE mail_messages
         SET approval_status = ?,
             folder = COALESCE(?, folder),
             approved_by = ?,
             internal_notes = ?
         WHERE id = ?`,
        [nextStatus, nextFolder ?? null, user.id, updatedNotes, id],
      );
      if (existing.createdBy && Number(existing.createdBy) !== user.id) {
        await createDedupedNotificationAsync({
          userId: Number(existing.createdBy),
          category: 'approval',
          title: `E-posta gönderim onayı: ${existing.subject}`,
          message: note || notePrefix,
          linkPath: '/mail',
          dedupeKey: `unified-approval:mail:${id}:${decision}:${nowSql.slice(0, 13)}`,
        });
      }
      await writeAuditLogAsync(user, 'unified_approval_decided', 'mail_message', id, { sourceType, decision });
      return res.json({ ok: true, sourceType, id, status: decision });
    }

    if (sourceType === 'automation_critical') {
      const existing = await dbClient.get<{ id: number; title: string; requestedBy: number | null }>(
        'SELECT id, title, requested_by AS requestedBy FROM automation_approval_queue WHERE id = ?',
        [id],
      );
      if (!existing) return res.status(404).json({ error: 'Otomasyon onay kaydı bulunamadı.' });
      if (!isExecutive(user)) {
        return res.status(403).json({ error: 'Kritik otomasyon onayları yalnızca yürütme tarafından verilebilir.' });
      }
      const nextStatus = decision === 'approved' ? 'approved' : 'rejected';
      const finalNote = decision === 'revision_requested' ? `[Revizyon Talebi] ${note}`.trim() : note;
      await dbClient.run(
        `UPDATE automation_approval_queue
         SET status = ?, decided_by = ?, decision_note = ?, decided_at = ?
         WHERE id = ?`,
        [nextStatus, user.id, finalNote, nowSql, id],
      );
      await writeAuditLogAsync(user, 'unified_approval_decided', 'automation_approval', id, {
        sourceType,
        decision,
      });
      return res.json({ ok: true, sourceType, id, status: decision });
    }

    return res.status(400).json({ error: 'Desteklenmeyen onay kaynağı türü.' });
  });

  return router;
}
