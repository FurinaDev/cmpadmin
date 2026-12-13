import type { Router } from 'express';
import {
  computeResolutionExecutionSummary,
  evaluateBoardVoting,
  parseBoardVotingPolicy,
  validateVotingPolicyInput,
  type BoardVoteChoice,
  type BoardVotingPolicy,
} from '../../domain/boardVoting.ts';
import { isExecutiveBoardMember, resolveBoardChairpersonUserId } from '../../domain/governance.ts';
import { isExecutive } from '../../domain/authorization.ts';
import { buildTaskCode } from '../../domain/tasks.ts';
import { createDedupedNotificationAsync, dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { safeJsonParse } from '../security.ts';
import { requireAuth, requireInternalUser, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import { buildExecutiveBoardRosterAsync } from './organizationRoutes.ts';

export async function getBoardVotingPolicyAsync(): Promise<BoardVotingPolicy> {
  const row = await dbClient.get<{ votingPolicyJson: unknown }>(
    'SELECT voting_policy_json AS votingPolicyJson FROM executive_board_settings WHERE id = 1',
  );
  return parseBoardVotingPolicy(row?.votingPolicyJson);
}

export async function getEligibleBoardRosterAsync(): Promise<{
  eligibleUserIds: number[];
  chairpersonUserId: number | null;
}> {
  const roster = await buildExecutiveBoardRosterAsync(false);
  const eligibleUserIds = Array.from(new Set((roster.members || []).map((m) => Number(m.userId))));
  const chairpersonUserId = roster.chair ? Number(roster.chair.id) : null;
  return { eligibleUserIds, chairpersonUserId };
}

export async function isBoardChairOrExecAsync(req: AuthedRequest): Promise<boolean> {
  const user = req.user!;
  if (isExecutive(user)) return true;
  const sgRow = await dbClient.get<{ id: number }>(
    "SELECT id FROM users WHERE global_role = 'secretary_general' AND is_active = 1 ORDER BY id ASC LIMIT 1",
  );
  const chair = resolveBoardChairpersonUserId(req.authz!.snapshot, sgRow ? Number(sgRow.id) : null);
  return isExecutiveBoardMember(user, req.authz!.snapshot) && chair.userId === user.id;
}

/**
 * Recomputes `board_resolutions.execution_status` solely from linked tasks (`tasks.resolution_id`).
 * CRITICAL: Never alters `board_resolutions.status` (historical decision status remains immutable).
 */
export async function syncResolutionExecutionStatusAsync(resolutionId: number) {
  const linkedTasks = await dbClient.query<{ status: string }>(
    'SELECT status FROM tasks WHERE resolution_id = ?',
    [resolutionId],
  );
  const summary = computeResolutionExecutionSummary(linkedTasks);
  await dbClient.run('UPDATE board_resolutions SET execution_status = ? WHERE id = ?', [
    summary.executionStatus,
    resolutionId,
  ]);
  return summary;
}

function slugifyItemKey(title: string, idx: number): string {
  const normalized = title
    .toLocaleLowerCase('tr-TR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return normalized ? `item-${normalized}` : `item-${idx + 1}`;
}

export function createBoardVotingRouter(): Router {
  const router = createAsyncRouter();

  // ============================================================
  // STAGE 4A — AGENDA PROPOSALS (Any active EB member can propose)
  // ============================================================
  router.get('/board/agenda-proposals', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    if (!isExecutiveBoardMember(req.user!, req.authz!.snapshot)) {
      return res.status(403).json({ error: 'Gündem önerilerine yalnızca aktif Yürütme Kurulu üyeleri erişebilir.' });
    }
    const meetingIdFilter = req.query.meetingId ? Number(req.query.meetingId) : null;
    const rows = await dbClient.query<any>(
      `SELECT p.id, p.meeting_id AS meetingId, m.title AS meetingTitle,
              p.proposed_by AS proposerId, u.full_name AS proposerName,
              p.title, p.description, p.status,
              p.reviewed_by AS reviewedBy, rv.full_name AS reviewedByName,
              p.review_note AS reviewNote, p.created_at AS createdAt, p.updated_at AS updatedAt
       FROM board_agenda_proposals p
       JOIN users u ON u.id = p.proposed_by
       LEFT JOIN board_meetings m ON m.id = p.meeting_id
       LEFT JOIN users rv ON rv.id = p.reviewed_by
       ${meetingIdFilter ? 'WHERE p.meeting_id = ?' : ''}
       ORDER BY CASE p.status WHEN 'proposed' THEN 1 WHEN 'accepted' THEN 2 WHEN 'deferred' THEN 3 ELSE 4 END,
                p.created_at DESC`,
      meetingIdFilter ? [meetingIdFilter] : [],
    );
    return res.json({ proposals: rows });
  });

  router.post('/board/agenda-proposals', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    if (!isExecutiveBoardMember(req.user!, req.authz!.snapshot)) {
      return res.status(403).json({ error: 'Gündem önerisi yalnızca aktif Yürütme Kurulu üyeleri tarafından eklenebilir.' });
    }
    const { meetingId = null, title, description = '' } = req.body ?? {};
    const cleanTitle = String(title || '').trim();
    if (cleanTitle.length < 3) {
      return res.status(400).json({ error: 'Gündem önerisi başlığı en az 3 karakter olmalıdır.' });
    }
    const numericMeetingId = meetingId ? Number(meetingId) : null;
    if (numericMeetingId) {
      const m = await dbClient.get<{ id: number; meetingType: string }>(
        'SELECT id, meeting_type AS meetingType FROM board_meetings WHERE id = ?',
        [numericMeetingId],
      );
      if (!m || m.meetingType !== 'executive_board') {
        return res.status(404).json({ error: 'Bağlanacak Yürütme Kurulu toplantısı bulunamadı.' });
      }
    }

    const nowSql = utcNowSql();
    const ins = await dbClient.run(
      `INSERT INTO board_agenda_proposals (meeting_id, proposed_by, title, description, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'proposed', ?, ?)`,
      [numericMeetingId, req.user!.id, cleanTitle, String(description || '').trim(), nowSql, nowSql],
    );
    const proposalId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'board_agenda_proposal_created', 'board_agenda_proposal', proposalId, {
      meetingId: numericMeetingId,
      title: cleanTitle,
    });
    return res.status(201).json({ id: proposalId, status: 'proposed' });
  });

  router.patch('/board/agenda-proposals/:id', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<{
      id: number;
      meetingId: number | null;
      proposerId: number;
      title: string;
      status: string;
    }>(
      'SELECT id, meeting_id AS meetingId, proposed_by AS proposerId, title, status FROM board_agenda_proposals WHERE id = ?',
      [id],
    );
    if (!existing) return res.status(404).json({ error: 'Gündem önerisi bulunamadı.' });

    const isChairOrExec = await isBoardChairOrExecAsync(req);
    const { status, reviewNote, meetingId } = req.body ?? {};
    const allowedStatuses = new Set(['proposed', 'accepted', 'deferred', 'rejected']);
    if (!status || !allowedStatuses.has(String(status))) {
      return res.status(400).json({ error: 'Geçerli bir durum seçilmelidir.' });
    }
    if (!isChairOrExec) {
      return res.status(403).json({
        error: 'Gündem önerilerini kabul etme, erteleme veya reddetme yetkisi Kurul Başkanı ve yürütmeye aittir.',
      });
    }

    const targetMeetingId = meetingId !== undefined ? (meetingId ? Number(meetingId) : null) : existing.meetingId;
    await dbClient.run(
      `UPDATE board_agenda_proposals
       SET status = ?,
           meeting_id = ?,
           reviewed_by = ?,
           review_note = ?,
           updated_at = ?
       WHERE id = ?`,
      [String(status), targetMeetingId, req.user!.id, String(reviewNote || '').trim(), utcNowSql(), id],
    );

    // If accepted and linked to an executive board meeting, append to agenda_json idempotently
    if (status === 'accepted' && targetMeetingId) {
      const m = await dbClient.get<{ agendaJson: string }>(
        'SELECT agenda_json AS agendaJson FROM board_meetings WHERE id = ?',
        [targetMeetingId],
      );
      if (m) {
        const currentAgenda = safeJsonParse<string[]>(m.agendaJson, []);
        const alreadyPresent = currentAgenda.some(
          (item) => item.trim().toLocaleLowerCase('tr-TR') === existing.title.trim().toLocaleLowerCase('tr-TR'),
        );
        if (!alreadyPresent) {
          currentAgenda.push(existing.title.trim());
          await dbClient.run('UPDATE board_meetings SET agenda_json = ? WHERE id = ?', [
            JSON.stringify(currentAgenda),
            targetMeetingId,
          ]);
        }
      }
    }

    if (Number(existing.proposerId) !== req.user!.id) {
      const label =
        status === 'accepted' ? 'gündeme alındı' : status === 'deferred' ? 'ertelendi' : 'reddedildi';
      await createDedupedNotificationAsync({
        userId: Number(existing.proposerId),
        category: 'governance',
        title: `Gündem öneriniz ${label}`,
        message: existing.title,
        linkPath: '/secretariat',
        dedupeKey: `board:proposal:${id}:${status}`,
      });
    }

    await writeAuditLogAsync(req.user!, 'board_agenda_proposal_reviewed', 'board_agenda_proposal', id, {
      status,
      meetingId: targetMeetingId,
    });
    return res.json({ ok: true, status, meetingId: targetMeetingId });
  });

  // ============================================================
  // STAGE 4B — CONFIGURABLE VOTING POLICY & BOARD BALLOTS
  // ============================================================
  router.get('/board/voting-policy', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    if (!isExecutiveBoardMember(req.user!, req.authz!.snapshot)) {
      return res.status(403).json({ error: 'Oylama kuralları yalnızca Yürütme Kurulu üyeleri tarafından görüntülenebilir.' });
    }
    const [policy, rosterInfo, canConfigure] = await Promise.all([
      getBoardVotingPolicyAsync(),
      getEligibleBoardRosterAsync(),
      isBoardChairOrExecAsync(req),
    ]);
    return res.json({
      policy,
      eligibleMemberCount: rosterInfo.eligibleUserIds.length,
      chairpersonUserId: rosterInfo.chairpersonUserId,
      canConfigure,
    });
  });

  router.put('/board/voting-policy', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const canConfigure = await isBoardChairOrExecAsync(req);
    if (!canConfigure) {
      return res.status(403).json({
        error: 'Oylama ve yeter sayı kuralları yalnızca Yürütme Kurulu Başkanı veya yetkili yürütme tarafından yapılandırılabilir.',
      });
    }

    const validation = validateVotingPolicyInput(req.body ?? {});
    if (!validation.ok || !validation.policy) {
      return res.status(400).json({ error: validation.error || 'Geçersiz oylama politikası.' });
    }

    const nowSql = utcNowSql();
    const policyToSave: BoardVotingPolicy = {
      ...validation.policy,
      configured: true,
      configuredBy: req.user!.id,
      configuredAt: nowSql,
    };

    const existing = await dbClient.get<{ id: number }>('SELECT id FROM executive_board_settings WHERE id = 1');
    if (!existing) {
      await dbClient.run(
        `INSERT INTO executive_board_settings (id, chairperson_source, voting_policy_json, updated_at)
         VALUES (1, 'secretary_general_default', ?, ?)`,
        [JSON.stringify(policyToSave), nowSql],
      );
    } else {
      await dbClient.run(
        'UPDATE executive_board_settings SET voting_policy_json = ?, updated_at = ? WHERE id = 1',
        [JSON.stringify(policyToSave), nowSql],
      );
    }

    await writeAuditLogAsync(req.user!, 'board_voting_policy_updated', 'executive_board_settings', 1, {
      quorumMode: policyToSave.quorumMode,
      quorumValue: policyToSave.quorumValue,
      majorityMode: policyToSave.majorityMode,
      abstainPolicy: policyToSave.abstainPolicy,
      tieBreakerPolicy: policyToSave.tieBreakerPolicy,
    });

    return res.json({ ok: true, policy: policyToSave });
  });

  router.post('/resolutions/:id/voting/open', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const canManage = await isBoardChairOrExecAsync(req);
    if (!canManage) {
      return res.status(403).json({ error: 'Oylama başlatma yetkisi Kurul Başkanı ve yürütmeye aittir.' });
    }
    const id = Number(req.params.id);
    const existing = await dbClient.get<{ id: number; refCode: string; status: string; rev: string }>(
      'SELECT id, ref_code AS refCode, status, revision_history_json AS rev FROM board_resolutions WHERE id = ?',
      [id],
    );
    if (!existing) return res.status(404).json({ error: 'Karar önerisi bulunamadı.' });
    if (existing.status === 'adopted') {
      return res.status(409).json({ error: 'Kesinleşmiş bir karar için yeniden oylama açılamaz.' });
    }

    const closesAt = req.body?.closesAt ? String(req.body.closesAt).trim() : null;
    const nowSql = utcNowSql();
    const rev = safeJsonParse<{ date: string; note: string }[]>(existing.rev, []);
    rev.push({
      date: nowSql.slice(0, 10),
      note: `${req.user!.fullName} oylamayı başlattı${closesAt ? ` (kapanış: ${closesAt})` : ''}.`,
    });

    await dbClient.run(
      `UPDATE board_resolutions
       SET voting_status = 'open',
           voting_opened_at = ?,
           voting_closes_at = ?,
           voting_closed_at = NULL,
           status = 'under_review',
           revision_history_json = ?
       WHERE id = ?`,
      [nowSql, closesAt, JSON.stringify(rev), id],
    );

    const roster = await getEligibleBoardRosterAsync();
    for (const memberId of roster.eligibleUserIds) {
      if (memberId === req.user!.id) continue;
      await createDedupedNotificationAsync({
        userId: memberId,
        category: 'governance',
        title: `Yürütme Kurulu oylaması açıldı: ${existing.refCode}`,
        message: 'Karar önerisi için oyunuzu Yürütme Kurulu ekranından kullanabilirsiniz.',
        linkPath: '/secretariat',
        dedupeKey: `board:vote-open:${id}:u${memberId}`,
      });
    }

    await writeAuditLogAsync(req.user!, 'resolution_voting_opened', 'board_resolution', id, {
      refCode: existing.refCode,
      closesAt,
    });
    return res.json({ ok: true, votingStatus: 'open', votingOpenedAt: nowSql, votingClosesAt: closesAt });
  });

  router.post('/resolutions/:id/vote', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    if (!isExecutiveBoardMember(req.user!, req.authz!.snapshot)) {
      return res.status(403).json({
        error: 'Yürütme Kurulu oylamalarında yalnızca aktif Yürütme Kurulu üyeleri oy kullanabilir.',
      });
    }
    const id = Number(req.params.id);
    const resolution = await dbClient.get<{ id: number; refCode: string; votingStatus: string; status: string }>(
      "SELECT id, ref_code AS refCode, COALESCE(voting_status, 'not_started') AS votingStatus, status FROM board_resolutions WHERE id = ?",
      [id],
    );
    if (!resolution) return res.status(404).json({ error: 'Karar önerisi bulunamadı.' });
    if (resolution.votingStatus !== 'open') {
      return res.status(409).json({ error: 'Bu karar önerisi için aktif bir oylama açık değildir.' });
    }

    const vote = String(req.body?.vote || '').trim() as BoardVoteChoice;
    if (!['approve', 'reject', 'abstain'].includes(vote)) {
      return res.status(400).json({ error: 'Oy seçeneği kabul (approve), ret (reject) veya çekimser (abstain) olmalıdır.' });
    }
    const rationale = String(req.body?.rationale || '').trim().slice(0, 500);
    const nowSql = utcNowSql();

    const existingVote = await dbClient.get<{ id: number }>(
      'SELECT id FROM board_resolution_votes WHERE resolution_id = ? AND voter_id = ?',
      [id, req.user!.id],
    );
    if (existingVote) {
      await dbClient.run(
        'UPDATE board_resolution_votes SET vote = ?, rationale = ?, updated_at = ? WHERE id = ?',
        [vote, rationale, nowSql, Number(existingVote.id)],
      );
    } else {
      await dbClient.run(
        `INSERT INTO board_resolution_votes (resolution_id, voter_id, vote, vote_weight, rationale, voted_at, updated_at)
         VALUES (?, ?, ?, 1, ?, ?, ?)`,
        [id, req.user!.id, vote, rationale, nowSql, nowSql],
      );
    }

    await writeAuditLogAsync(req.user!, 'resolution_vote_cast', 'board_resolution', id, {
      refCode: resolution.refCode,
      vote,
    });

    const [policy, rosterInfo, allVotes] = await Promise.all([
      getBoardVotingPolicyAsync(),
      getEligibleBoardRosterAsync(),
      dbClient.query<{ voterId: number; vote: BoardVoteChoice; weight: number }>(
        'SELECT voter_id AS voterId, vote, vote_weight AS weight FROM board_resolution_votes WHERE resolution_id = ?',
        [id],
      ),
    ]);
    const evaluation = evaluateBoardVoting({
      policy,
      eligibleMemberCount: rosterInfo.eligibleUserIds.length,
      ballots: allVotes.map((v) => ({ voterId: Number(v.voterId), vote: v.vote, weight: Number(v.weight || 1) })),
      chairpersonUserId: rosterInfo.chairpersonUserId,
    });

    return res.json({ ok: true, vote, evaluation });
  });

  router.post('/resolutions/:id/voting/close', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const canManage = await isBoardChairOrExecAsync(req);
    if (!canManage) {
      return res.status(403).json({ error: 'Oylamayı sonuçlandırma yetkisi Kurul Başkanı ve yürütmeye aittir.' });
    }
    const id = Number(req.params.id);
    const resolution = await dbClient.get<{
      id: number;
      refCode: string;
      votingStatus: string;
      status: string;
      rev: string;
    }>(
      "SELECT id, ref_code AS refCode, COALESCE(voting_status, 'not_started') AS votingStatus, status, revision_history_json AS rev FROM board_resolutions WHERE id = ?",
      [id],
    );
    if (!resolution) return res.status(404).json({ error: 'Karar önerisi bulunamadı.' });
    if (resolution.votingStatus !== 'open') {
      return res.status(409).json({ error: 'Sonuçlandırılacak açık bir oylama bulunmamaktadır.' });
    }

    const [policy, rosterInfo, allVotes] = await Promise.all([
      getBoardVotingPolicyAsync(),
      getEligibleBoardRosterAsync(),
      dbClient.query<{ voterId: number; vote: BoardVoteChoice; weight: number }>(
        'SELECT voter_id AS voterId, vote, vote_weight AS weight FROM board_resolution_votes WHERE resolution_id = ?',
        [id],
      ),
    ]);

    const evaluation = evaluateBoardVoting({
      policy,
      eligibleMemberCount: rosterInfo.eligibleUserIds.length,
      ballots: allVotes.map((v) => ({ voterId: Number(v.voterId), vote: v.vote, weight: Number(v.weight || 1) })),
      chairpersonUserId: rosterInfo.chairpersonUserId,
    });

    // CRITICAL GOVERNANCE GUARD: Block finalization until institutional voting rules are explicitly configured
    if (!evaluation.policyConfigured || !evaluation.canFinalize) {
      return res.status(409).json({
        error:
          evaluation.blockReason ||
          'Kurul yeter sayı ve karar çoğunluğu kuralları henüz yapılandırılmamıştır. Oylama kesinleşmiş karar olarak onaylanamaz.',
        code: 'VOTING_POLICY_UNCONFIGURED',
        evaluation,
      });
    }

    const nowSql = utcNowSql();
    const nextStatus =
      evaluation.outcome === 'adopted'
        ? 'adopted'
        : evaluation.outcome === 'rejected'
          ? 'cancelled'
          : 'under_review';

    const rev = safeJsonParse<{ date: string; note: string }[]>(resolution.rev, []);
    rev.push({
      date: nowSql.slice(0, 10),
      note: `${req.user!.fullName} oylamayı kapattı — Sonuç: ${evaluation.outcomeLabel} (Kabul: ${evaluation.approveCount}, Ret: ${evaluation.rejectCount}, Çekimser: ${evaluation.abstainCount}).`,
    });

    await dbClient.run(
      `UPDATE board_resolutions
       SET voting_status = 'closed',
           voting_closed_at = ?,
           voting_result_summary_json = ?,
           status = ?,
           approved_by = CASE WHEN ? = 'adopted' THEN ? ELSE approved_by END,
           revision_history_json = ?
       WHERE id = ?`,
      [nowSql, JSON.stringify(evaluation), nextStatus, nextStatus, req.user!.id, JSON.stringify(rev), id],
    );

    await writeAuditLogAsync(req.user!, 'resolution_voting_closed', 'board_resolution', id, {
      refCode: resolution.refCode,
      outcome: evaluation.outcome,
      nextStatus,
      approveCount: evaluation.approveCount,
      rejectCount: evaluation.rejectCount,
      abstainCount: evaluation.abstainCount,
    });

    return res.json({
      ok: true,
      status: nextStatus,
      votingStatus: 'closed',
      votingClosedAt: nowSql,
      evaluation,
    });
  });

  // ============================================================
  // STAGE 4C — ADOPTED RESOLUTION -> MULTIPLE IDEMPOTENT TASKS
  // ============================================================
  router.post('/resolutions/:id/tasks', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const canManage = await isBoardChairOrExecAsync(req);
    if (!canManage) {
      return res.status(403).json({
        error: 'Kurul kararından görev oluşturma yetkisi Kurul Başkanı ve yürütmeye aittir.',
      });
    }
    const resolutionId = Number(req.params.id);
    const resolution = await dbClient.get<{
      id: number;
      refCode: string;
      decisionText: string;
      responsibleUnitId: number | null;
      deadline: string | null;
      status: string;
    }>(
      `SELECT id, ref_code AS refCode, decision_text AS decisionText,
              responsible_unit_id AS responsibleUnitId, deadline, status
       FROM board_resolutions WHERE id = ?`,
      [resolutionId],
    );
    if (!resolution) return res.status(404).json({ error: 'Karar kaydı bulunamadı.' });
    if (resolution.status !== 'adopted') {
      return res.status(409).json({
        error: 'Görev dönüşümü yalnızca kesinleşip kabul edilmiş (Kabul Edildi) kurul kararları için yapılabilir.',
      });
    }

    const rawItems = Array.isArray(req.body?.items)
      ? req.body.items
      : req.body?.title
        ? [req.body]
        : [];
    if (rawItems.length === 0) {
      return res.status(400).json({ error: 'En az bir görev maddesi belirtilmelidir.' });
    }
    if (rawItems.length > 25) {
      return res.status(400).json({ error: 'Tek işlemde en fazla 25 görev oluşturulabilir.' });
    }

    const existingTasks = await dbClient.query<{ id: number; code: string; resolutionItemKey: string | null; title: string }>(
      "SELECT id, code, resolution_item_key AS resolutionItemKey, title FROM tasks WHERE resolution_id = ? AND status != 'cancelled'",
      [resolutionId],
    );
    const existingKeys = new Set(
      existingTasks
        .map((t) => (t.resolutionItemKey ? t.resolutionItemKey.trim().toLowerCase() : slugifyItemKey(t.title, 0)))
        .filter(Boolean),
    );

    const createdTasks: any[] = [];
    const skippedDuplicates: { itemKey: string; title: string }[] = [];

    for (let idx = 0; idx < rawItems.length; idx++) {
      const item = rawItems[idx] ?? {};
      const cleanTitle = String(item.title || '').trim();
      if (cleanTitle.length < 2) continue;

      const itemKey = String(item.itemKey || slugifyItemKey(cleanTitle, idx)).trim().toLowerCase();
      if (existingKeys.has(itemKey)) {
        skippedDuplicates.push({ itemKey, title: cleanTitle });
        continue;
      }

      const maxRow = await dbClient.get<{ m: number }>('SELECT COALESCE(MAX(id), 0) AS m FROM tasks');
      const code = buildTaskCode(Number(maxRow?.m || 0) + 1);
      const unitId = item.unitId ? Number(item.unitId) : resolution.responsibleUnitId ? Number(resolution.responsibleUnitId) : null;
      const assigneeId = item.assigneeId ? Number(item.assigneeId) : null;
      const dueDate = item.dueDate ? String(item.dueDate).trim() : resolution.deadline || null;
      const priority = ['low', 'normal', 'high', 'critical'].includes(String(item.priority || ''))
        ? String(item.priority)
        : 'high';
      const description =
        String(item.description || '').trim() ||
        `Yürütme Kurulu kararı (${resolution.refCode}) uygulama görevi: ${resolution.decisionText.slice(0, 240)}`;

      const ins = await dbClient.run(
        `INSERT INTO tasks
         (code, title, description, status, priority, unit_id, resolution_id, resolution_item_key, creator_id, assignee_id, due_date, labels_json)
         VALUES (?, ?, ?, 'planned', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          code,
          cleanTitle,
          description,
          priority,
          unitId,
          resolutionId,
          itemKey,
          req.user!.id,
          assigneeId,
          dueDate,
          JSON.stringify([`Karar:${resolution.refCode}`]),
        ],
      );
      const taskId = Number(ins.lastInsertRowid);
      existingKeys.add(itemKey);

      createdTasks.push({
        id: taskId,
        code,
        title: cleanTitle,
        status: 'planned',
        priority,
        unitId,
        assigneeId,
        dueDate,
        resolutionId,
        resolutionItemKey: itemKey,
      });

      if (assigneeId && assigneeId !== req.user!.id) {
        await createDedupedNotificationAsync({
          userId: assigneeId,
          category: 'task',
          title: `Kurul kararı görevi size atandı: ${code}`,
          message: `${resolution.refCode} — ${cleanTitle}`,
          linkPath: '/tasks',
          dedupeKey: `resolution:${resolutionId}:task:${taskId}:u${assigneeId}`,
        });
      }
    }

    const executionSummary = await syncResolutionExecutionStatusAsync(resolutionId);
    await writeAuditLogAsync(req.user!, 'resolution_tasks_created', 'board_resolution', resolutionId, {
      refCode: resolution.refCode,
      createdCount: createdTasks.length,
      skippedDuplicatesCount: skippedDuplicates.length,
    });

    return res.status(createdTasks.length > 0 ? 201 : 200).json({
      createdTasks,
      skippedDuplicates,
      executionSummary,
    });
  });

  return router;
}
