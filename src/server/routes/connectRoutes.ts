import type { Router } from 'express';
import type { ChannelPostPolicy, ChannelType, GlobalRole } from '../../domain/types.ts';
import {
  canAccessChannel,
  canCreateTaskInUnit,
  isExecutive,
  isUnitCoordinator,
} from '../../domain/authorization.ts';
import { buildResolutionRefCode, buildTaskCode } from '../../domain/tasks.ts';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { hashToken, safeJsonParse } from '../security.ts';
import { resolveConfinedFilePath, saveBase64File } from '../storage/fileStore.ts';
import { decryptField, encryptField } from '../crypto/fieldEncryption.ts';
import { requireAuth, requireInternalUser, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';

function extractSafeLinkPreview(text: string): { url: string; host: string; label: string } | null {
  const match = text.match(/https?:\/\/[^\s<>"')]+/i);
  if (!match) return null;
  try {
    const parsed = new URL(match[0]);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    // Block localhost/private hostnames in previews
    if (
      host === 'localhost' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host === '0.0.0.0'
    ) {
      return null;
    }
    const label =
      host.includes('meet.google.com')
        ? 'Google Meet Toplantı Bağlantısı'
        : host.includes('docs.google.com')
          ? 'Google Doküman Bağlantısı'
          : host.includes('drive.google.com')
            ? 'Google Drive Dosyası'
            : host.includes('cagdasmuzik.com')
              ? 'Çağdaş Müzik Platformu Bağlantısı'
              : parsed.pathname && parsed.pathname !== '/'
                ? `${host}${parsed.pathname.slice(0, 42)}`
                : host;
    return { url: parsed.toString(), host, label };
  } catch {
    return null;
  }
}

async function hydratePollAsync(surveyId: number, currentUserId: number) {
  const survey = await dbClient.get<any>(
    `SELECT id, title, description, is_anonymous AS isAnonymous, status, closes_at AS closesAt
     FROM surveys WHERE id = ?`,
    [surveyId],
  );
  if (!survey) return null;

  const myHash = hashToken(`survey-user-${currentUserId}`);
  const [rawQuestions, responses, myResp] = await Promise.all([
    dbClient.query<any>(
      `SELECT id, prompt, question_type AS questionType, options_json AS optionsJson
       FROM survey_questions WHERE survey_id = ? ORDER BY sort_order ASC, id ASC`,
      [surveyId],
    ),
    dbClient.query<{ answersJson: string }>(
      'SELECT answers_json AS answersJson FROM survey_responses WHERE survey_id = ?',
      [surveyId],
    ),
    dbClient.get(
      'SELECT id FROM survey_responses WHERE survey_id = ? AND (respondent_id = ? OR respondent_hash = ?) LIMIT 1',
      [surveyId, currentUserId, myHash],
    ),
  ]);

  const parsedAnswers = responses.map((r) => safeJsonParse<Record<string, unknown>>(r.answersJson, {}));
  const questions = rawQuestions.map((q) => {
    const qid = Number(q.id);
    const options = safeJsonParse<string[]>(q.optionsJson, []);
    const counts: Record<string, number> = {};
    options.forEach((opt) => {
      counts[opt] = 0;
    });
    let totalVotes = 0;
    for (const ans of parsedAnswers) {
      const val = ans[String(qid)];
      if (Array.isArray(val)) {
        val.forEach((v) => {
          const k = String(v);
          counts[k] = (counts[k] || 0) + 1;
          totalVotes += 1;
        });
      } else if (val !== undefined && val !== null && String(val).trim() !== '') {
        const k = String(val);
        counts[k] = (counts[k] || 0) + 1;
        totalVotes += 1;
      }
    }
    return {
      id: qid,
      prompt: q.prompt,
      questionType: q.questionType,
      options,
      counts,
      totalVotes,
    };
  });

  return {
    id: Number(survey.id),
    title: survey.title,
    description: survey.description || '',
    isAnonymous: Boolean(survey.isAnonymous),
    status: survey.status,
    closesAt: survey.closesAt || null,
    responseCount: responses.length,
    hasResponded: Boolean(myResp),
    questions,
  };
}

async function hydrateMessagesAsync(
  rawRows: any[],
  channelIdForPins: number | null,
  currentUserId: number,
  channelUnitId: number | null = null,
) {
  if (rawRows.length === 0) return [];
  const ids = rawRows.map((r) => Number(r.id));
  const placeholders = ids.map(() => '?').join(',');

  const allMentionIds = new Set<number>();
  const surveyIds = new Set<number>();
  for (const row of rawRows) {
    for (const mid of safeJsonParse<number[]>(row.mentionsJson, [])) {
      if (Number(mid)) allMentionIds.add(Number(mid));
    }
    if (row.linkedSurveyId) surveyIds.add(Number(row.linkedSurveyId));
  }

  const [reactionRows, attachmentRows, replyCounts, pinRows, coords, resps] = await Promise.all([
    dbClient.query<{ messageId: number; userId: number; emoji: string }>(
      `SELECT message_id AS messageId, user_id AS userId, emoji FROM message_reactions WHERE message_id IN (${placeholders})`,
      ids,
    ),
    dbClient.query<{ id: number; messageId: number; fileName: string; mimeType: string; fileSize: number }>(
      `SELECT id, message_id AS messageId, file_name AS fileName, mime_type AS mimeType, file_size AS fileSize
       FROM message_attachments
       WHERE message_id IN (${placeholders})`,
      ids,
    ),
    dbClient.query<{ parentId: number; c: number }>(
      `SELECT parent_message_id AS parentId, COUNT(*) AS c
       FROM messages
       WHERE parent_message_id IN (${placeholders}) AND is_deleted = 0
       GROUP BY parent_message_id`,
      ids,
    ),
    channelIdForPins
      ? dbClient.query<{ messageId: number }>(
          `SELECT message_id AS messageId FROM message_pins WHERE channel_id = ? AND message_id IN (${placeholders})`,
          [channelIdForPins, ...ids],
        )
      : Promise.resolve([]),
    dbClient.query<{ userId: number; unitId: number }>('SELECT user_id AS userId, unit_id AS unitId FROM active_unit_coordinators'),
    dbClient.query<{ userId: number; unitId: number }>('SELECT user_id AS userId, unit_id AS unitId FROM active_unit_responsibles'),
  ]);

  const mentionUserMap = new Map<number, string>();
  if (allMentionIds.size > 0) {
    const mIds = Array.from(allMentionIds);
    const mPh = mIds.map(() => '?').join(',');
    const mRows = await dbClient.query<{ id: number; fullName: string }>(
      `SELECT id, full_name AS fullName FROM users WHERE id IN (${mPh})`,
      mIds,
    );
    mRows.forEach((u) => mentionUserMap.set(Number(u.id), u.fullName));
  }

  const pollMap = new Map<number, any>();
  for (const sid of surveyIds) {
    const poll = await hydratePollAsync(sid, currentUserId);
    if (poll) pollMap.set(sid, poll);
  }

  const replyMap = new Map(replyCounts.map((r) => [Number(r.parentId), Number(r.c || 0)]));
  const pinnedSet = new Set<number>(pinRows.map((p) => Number(p.messageId)));

  return rawRows.map((row) => {
    const rowId = Number(row.id);
    const authorId = Number(row.authorId);
    const msgReactions = reactionRows.filter((r) => Number(r.messageId) === rowId);
    const emojiMap = new Map<string, number[]>();
    for (const r of msgReactions) {
      const list = emojiMap.get(r.emoji) || [];
      list.push(Number(r.userId));
      emojiMap.set(r.emoji, list);
    }

    const isCoordHere = channelUnitId
      ? coords.some((c) => Number(c.userId) === authorId && Number(c.unitId) === channelUnitId)
      : coords.some((c) => Number(c.userId) === authorId);
    const isRespHere = channelUnitId
      ? resps.some((r) => Number(r.userId) === authorId && Number(r.unitId) === channelUnitId)
      : resps.some((r) => Number(r.userId) === authorId);
    const authorUnitRole: 'coordinator' | 'responsible' | 'member' | null = isCoordHere
      ? 'coordinator'
      : isRespHere
        ? 'responsible'
        : null;

    const mentions = safeJsonParse<number[]>(row.mentionsJson, []);
    const plainContent = row.isDeleted ? 'Bu mesaj gönderen tarafından silindi.' : decryptField(row.content);
    const storedPreview = row.linkPreviewJson
      ? safeJsonParse<{ url: string; host: string; label: string } | null>(row.linkPreviewJson, null)
      : null;
    const linkPreview = row.isDeleted ? null : storedPreview || extractSafeLinkPreview(plainContent);

    return {
      id: rowId,
      channelId: row.channelId !== null ? Number(row.channelId) : null,
      conversationId: row.conversationId !== null ? Number(row.conversationId) : null,
      parentMessageId: row.parentMessageId !== null ? Number(row.parentMessageId) : null,
      authorId,
      authorName: row.authorName,
      authorTitle: row.authorTitle,
      authorGlobalRole: (row.authorGlobalRole || 'member') as GlobalRole,
      authorUnitRole,
      content: plainContent,
      mentions,
      mentionedUsers: mentions
        .filter((uid) => mentionUserMap.has(uid))
        .map((uid) => ({ id: uid, fullName: mentionUserMap.get(uid)! })),
      isAllMention: Boolean(row.isAllMention),
      linkedSurveyId: row.linkedSurveyId ? Number(row.linkedSurveyId) : null,
      linkedPoll: row.linkedSurveyId ? pollMap.get(Number(row.linkedSurveyId)) || null : null,
      linkPreview,
      isEdited: Boolean(row.isEdited),
      isDeleted: Boolean(row.isDeleted),
      isPinned: pinnedSet.has(rowId),
      replyCount: replyMap.get(rowId) ?? 0,
      reactions: Array.from(emojiMap.entries()).map(([emoji, userIds]) => ({
        emoji,
        count: userIds.length,
        userIds,
      })),
      attachments: row.isDeleted
        ? []
        : attachmentRows
            .filter((a) => Number(a.messageId) === rowId)
            .map((a) => ({
              id: Number(a.id),
              fileName: a.fileName,
              mimeType: a.mimeType,
              fileSize: Number(a.fileSize),
            })),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  });
}

async function getExplicitChannelMembersAsync(channelId: number): Promise<Set<number>> {
  const rows = await dbClient.query<{ userId: number }>(
    'SELECT user_id AS userId FROM chat_channel_members WHERE channel_id = ?',
    [channelId],
  );
  return new Set(rows.map((r) => Number(r.userId)));
}

async function isConversationParticipantAsync(conversationId: number, userId: number): Promise<boolean> {
  const row = await dbClient.get(
    'SELECT id FROM conversation_participants WHERE conversation_id = ? AND user_id = ?',
    [conversationId, userId],
  );
  return Boolean(row);
}

async function upsertChannelReadMarkerAsync(userId: number, channelId: number, maxId: number): Promise<void> {
  const nowSql = utcNowSql();
  const existing = await dbClient.get<{ id: number; lastReadMessageId: number }>(
    'SELECT id, last_read_message_id AS lastReadMessageId FROM message_reads WHERE user_id = ? AND channel_id = ?',
    [userId, channelId],
  );
  if (existing) {
    const nextMax = Math.max(Number(existing.lastReadMessageId || 0), maxId);
    await dbClient.run('UPDATE message_reads SET last_read_message_id = ?, updated_at = ? WHERE id = ?', [
      nextMax,
      nowSql,
      Number(existing.id),
    ]);
  } else {
    await dbClient.run(
      'INSERT INTO message_reads (user_id, channel_id, last_read_message_id, updated_at) VALUES (?, ?, ?, ?)',
      [userId, channelId, maxId, nowSql],
    );
  }
}

async function upsertConversationReadMarkerAsync(
  userId: number,
  conversationId: number,
  maxId: number,
): Promise<void> {
  const nowSql = utcNowSql();
  const existing = await dbClient.get<{ id: number; lastReadMessageId: number }>(
    'SELECT id, last_read_message_id AS lastReadMessageId FROM message_reads WHERE user_id = ? AND conversation_id = ?',
    [userId, conversationId],
  );
  if (existing) {
    const nextMax = Math.max(Number(existing.lastReadMessageId || 0), maxId);
    await dbClient.run('UPDATE message_reads SET last_read_message_id = ?, updated_at = ? WHERE id = ?', [
      nextMax,
      nowSql,
      Number(existing.id),
    ]);
  } else {
    await dbClient.run(
      'INSERT INTO message_reads (user_id, conversation_id, last_read_message_id, updated_at) VALUES (?, ?, ?, ?)',
      [userId, conversationId, maxId, nowSql],
    );
  }
}

function canManageChannel(
  req: AuthedRequest,
  channel: { unitId: number | null; adminUserIds: number[]; createdBy?: number | null },
): boolean {
  const user = req.user!;
  if (isExecutive(user)) return true;
  if (channel.adminUserIds.includes(user.id)) return true;
  if (channel.unitId !== null && isUnitCoordinator(user.id, channel.unitId, req.authz!.snapshot)) return true;
  return false;
}

function canPostInChannel(
  req: AuthedRequest,
  channel: {
    isReadOnly: boolean;
    postPolicy: ChannelPostPolicy;
    allowedWriterIds: number[];
    adminUserIds: number[];
    unitId: number | null;
  },
): boolean {
  const user = req.user!;
  if (isExecutive(user)) return true;
  if (channel.adminUserIds.includes(user.id)) return true;
  if (channel.isReadOnly) return false;
  if (channel.postPolicy === 'admins_only') {
    return channel.unitId !== null && isUnitCoordinator(user.id, channel.unitId, req.authz!.snapshot);
  }
  if (channel.postPolicy === 'selected_writers') {
    return (
      channel.allowedWriterIds.includes(user.id) ||
      (channel.unitId !== null && isUnitCoordinator(user.id, channel.unitId, req.authz!.snapshot))
    );
  }
  return true;
}

// Per-channel @all rate-limit map (channelId -> last epoch ms)
const allMentionCooldown = new Map<number, number>();

export function createConnectRouter(): Router {
  const router = createAsyncRouter();
  router.use('/connect', requireAuth, requireInternalUser);

  // Bootstrap accessible channels & user's private DMs/group conversations
  router.get('/connect/bootstrap', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const authz = req.authz!;

    const [rawChannels, allChannelMembers, convRows] = await Promise.all([
      dbClient.query<any>(
        `SELECT c.id, c.slug, c.name, c.description, c.channel_type AS channelType,
                c.unit_id AS unitId, c.project_id AS projectId, c.event_id AS eventId,
                c.production_id AS productionId, c.is_read_only_for_members AS isReadOnlyForMembers,
                COALESCE(c.post_policy, 'all_members') AS postPolicy,
                c.allowed_writer_ids_json AS allowedWriterIdsJson,
                c.admin_user_ids_json AS adminUserIdsJson,
                c.created_by AS createdBy,
                c.is_archived AS isArchived, c.created_at AS createdAt,
                (SELECT MAX(m.created_at) FROM messages m WHERE m.channel_id = c.id AND m.parent_message_id IS NULL) AS lastMessageAt,
                COALESCE((SELECT mr.last_read_message_id FROM message_reads mr WHERE mr.user_id = ? AND mr.channel_id = c.id), 0) AS lastReadId
         FROM chat_channels c
         WHERE c.is_archived = 0
         ORDER BY CASE c.channel_type
           WHEN 'announcements' THEN 1
           WHEN 'organization' THEN 2
           WHEN 'executive' THEN 3
           WHEN 'unit' THEN 4
           WHEN 'ensemble' THEN 5
           ELSE 6
         END, c.id ASC`,
        [user.id],
      ),
      dbClient.query<{ channelId: number; userId: number }>(
        'SELECT channel_id AS channelId, user_id AS userId FROM chat_channel_members',
      ),
      dbClient.query<any>(
        `SELECT cv.id, cv.title, cv.is_group AS isGroup, cv.created_at AS createdAt,
                COALESCE((SELECT mr.last_read_message_id FROM message_reads mr WHERE mr.user_id = ? AND mr.conversation_id = cv.id), 0) AS lastReadId
         FROM conversations cv
         JOIN conversation_participants cp ON cp.conversation_id = cv.id
         WHERE cp.user_id = ?
         ORDER BY cv.id DESC`,
        [user.id, user.id],
      ),
    ]);

    const memberMap = new Map<number, Set<number>>();
    for (const row of allChannelMembers) {
      const chId = Number(row.channelId);
      const set = memberMap.get(chId) || new Set<number>();
      set.add(Number(row.userId));
      memberMap.set(chId, set);
    }

    const accessibleChannels = rawChannels.filter((c) =>
      canAccessChannel(authz, {
        channelType: c.channelType as ChannelType,
        unitId: c.unitId !== null ? Number(c.unitId) : null,
        productionId: c.productionId !== null ? Number(c.productionId) : null,
        explicitMemberIds: memberMap.get(Number(c.id)) || new Set<number>(),
      }),
    );

    const channels = await Promise.all(
      accessibleChannels.map(async (c) => {
        const chId = Number(c.id);
        const lastReadId = Number(c.lastReadId || 0);
        const unreadMsgs = await dbClient.query<{ mentionsJson: string; isAllMention: number }>(
          `SELECT mentions_json AS mentionsJson, COALESCE(is_all_mention, 0) AS isAllMention
           FROM messages
           WHERE channel_id = ? AND parent_message_id IS NULL AND id > ? AND author_id != ? AND is_deleted = 0`,
          [chId, lastReadId, user.id],
        );

        let mentionCount = 0;
        for (const um of unreadMsgs) {
          const mIds = safeJsonParse<number[]>(um.mentionsJson, []);
          if (Boolean(um.isAllMention) || mIds.includes(user.id)) {
            mentionCount += 1;
          }
        }

        const allowedWriterIds = safeJsonParse<number[]>(c.allowedWriterIdsJson, []);
        const adminUserIds = safeJsonParse<number[]>(c.adminUserIdsJson, []);
        const postPolicy = (c.postPolicy || 'all_members') as ChannelPostPolicy;
        const unitId = c.unitId !== null ? Number(c.unitId) : null;

        return {
          id: chId,
          slug: c.slug,
          name: c.name,
          description: c.description,
          channelType: c.channelType,
          unitId,
          projectId: c.projectId !== null ? Number(c.projectId) : null,
          eventId: c.eventId !== null ? Number(c.eventId) : null,
          productionId: c.productionId !== null ? Number(c.productionId) : null,
          isReadOnlyForMembers: Boolean(c.isReadOnlyForMembers),
          postPolicy,
          allowedWriterIds,
          adminUserIds,
          canPost: canPostInChannel(req, {
            isReadOnly: Boolean(c.isReadOnlyForMembers),
            postPolicy,
            allowedWriterIds,
            adminUserIds,
            unitId,
          }),
          canManage: canManageChannel(req, { unitId, adminUserIds, createdBy: c.createdBy }),
          isArchived: Boolean(c.isArchived),
          unreadCount: unreadMsgs.length,
          mentionCount,
          lastMessageAt: c.lastMessageAt,
          createdAt: c.createdAt,
        };
      }),
    );

    const conversations = await Promise.all(
      convRows.map(async (cv) => {
        const cvId = Number(cv.id);
        const [participants, lastMsg, unreadMsgs] = await Promise.all([
          dbClient.query<{ userId: number; fullName: string; title: string; globalRole: GlobalRole }>(
            `SELECT u.id AS userId, u.full_name AS fullName, u.title, u.global_role AS globalRole
             FROM conversation_participants cp
             JOIN users u ON u.id = cp.user_id
             WHERE cp.conversation_id = ?`,
            [cvId],
          ),
          dbClient.get<{ content: string; createdAt: string; isDeleted: number }>(
            'SELECT content, created_at AS createdAt, is_deleted AS isDeleted FROM messages WHERE conversation_id = ? AND parent_message_id IS NULL ORDER BY id DESC LIMIT 1',
            [cvId],
          ),
          dbClient.query<{ mentionsJson: string }>(
            'SELECT mentions_json AS mentionsJson FROM messages WHERE conversation_id = ? AND parent_message_id IS NULL AND id > ? AND author_id != ? AND is_deleted = 0',
            [cvId, Number(cv.lastReadId || 0), user.id],
          ),
        ]);

        const mentionCount = unreadMsgs.filter((m) =>
          safeJsonParse<number[]>(m.mentionsJson, []).includes(user.id),
        ).length;

        const computedTitle =
          cv.title ||
          participants
            .filter((p) => Number(p.userId) !== user.id)
            .map((p) => p.fullName)
            .join(', ') ||
          'Kişisel Notlar';

        return {
          id: cvId,
          title: computedTitle,
          isGroup: Boolean(cv.isGroup),
          participants: participants.map((p) => ({
            userId: Number(p.userId),
            fullName: p.fullName,
            title: p.title,
            globalRole: p.globalRole,
          })),
          unreadCount: unreadMsgs.length,
          mentionCount,
          lastMessagePreview: lastMsg
            ? lastMsg.isDeleted
              ? 'Mesaj silindi'
              : decryptField(lastMsg.content).slice(0, 80)
            : '',
          lastMessageAt: lastMsg?.createdAt || cv.createdAt,
          createdAt: cv.createdAt,
        };
      }),
    );

    res.json({ channels, conversations });
  });

  // Create new project/event/organization channel
  router.post('/connect/channels', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const canCreate =
      isExecutive(req.user!) ||
      authz.snapshot.activeCoordinators.some((c) => c.userId === req.user!.id);
    if (!canCreate) {
      return res.status(403).json({ error: 'Yeni kanal oluşturma yetkisi Yürütme ve Birim Koordinatörlerine aittir.' });
    }

    const { name, description, channelType, unitId, memberIds, postPolicy = 'all_members', allowedWriterIds = [] } = req.body ?? {};
    if (!name || String(name).trim().length < 2) {
      return res.status(400).json({ error: 'Kanal adı zorunludur.' });
    }

    const cleanName = String(name).trim().startsWith('#') ? String(name).trim() : `#${String(name).trim()}`;
    const slug = cleanName
      .slice(1)
      .toLocaleLowerCase('tr-TR')
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ş/g, 's')
      .replace(/ı/g, 'i')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    const allowedTypes: ChannelType[] = ['organization', 'project', 'event', 'unit', 'ensemble'];
    const finalType: ChannelType = allowedTypes.includes(channelType) ? channelType : 'project';
    const validPolicy: ChannelPostPolicy = ['all_members', 'selected_writers', 'admins_only'].includes(postPolicy)
      ? postPolicy
      : 'all_members';

    const existingSlug = await dbClient.get<{ id: number }>('SELECT id FROM chat_channels WHERE slug = ?', [slug]);
    if (existingSlug) {
      return res.status(409).json({ error: 'Bu kısa ada sahip bir kanal zaten mevcut.' });
    }

    const channelId = await dbClient.transaction(async (tx) => {
      const ins = await tx.run(
        `INSERT INTO chat_channels (slug, name, description, channel_type, unit_id, post_policy, allowed_writer_ids_json, admin_user_ids_json, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          slug || `kanal-${Date.now()}`,
          cleanName,
          String(description || '').trim(),
          finalType,
          unitId ? Number(unitId) : null,
          validPolicy,
          JSON.stringify(Array.isArray(allowedWriterIds) ? allowedWriterIds.map(Number).filter(Boolean) : []),
          JSON.stringify([req.user!.id]),
          req.user!.id,
        ],
      );
      const createdId = Number(ins.lastInsertRowid);

      const added = new Set<number>([req.user!.id]);
      await tx.run('INSERT INTO chat_channel_members (channel_id, user_id, role) VALUES (?, ?, ?)', [
        createdId,
        req.user!.id,
        'owner',
      ]);
      if (Array.isArray(memberIds)) {
        for (const uid of memberIds) {
          const nUid = Number(uid);
          if (nUid && !added.has(nUid)) {
            added.add(nUid);
            await tx.run('INSERT INTO chat_channel_members (channel_id, user_id, role) VALUES (?, ?, ?)', [
              createdId,
              nUid,
              'member',
            ]);
          }
        }
      }
      return createdId;
    });

    await writeAuditLogAsync(req.user!, 'connect_channel_created', 'chat_channel', channelId, {
      name: cleanName,
      channelType: finalType,
      postPolicy: validPolicy,
    });
    res.status(201).json({ id: channelId, slug, name: cleanName });
  });

  // Channel details & members for management drawer
  router.get('/connect/channels/:id/members', requireAuth, async (req: AuthedRequest, res) => {
    const channelId = Number(req.params.id);
    const channel = await dbClient.get<any>(
      `SELECT id, slug, name, description, channel_type AS channelType, unit_id AS unitId,
              COALESCE(post_policy, 'all_members') AS postPolicy,
              allowed_writer_ids_json AS allowedWriterIdsJson,
              admin_user_ids_json AS adminUserIdsJson,
              is_read_only_for_members AS isReadOnly
       FROM chat_channels WHERE id = ?`,
      [channelId],
    );
    if (!channel) return res.status(404).json({ error: 'Kanal bulunamadı.' });

    const explicitMembers = await dbClient.query<any>(
      `SELECT u.id, u.full_name AS fullName, u.title, u.global_role AS globalRole, cm.role AS channelRole
       FROM chat_channel_members cm
       JOIN users u ON u.id = cm.user_id
       WHERE cm.channel_id = ?
       ORDER BY u.full_name ASC`,
      [channelId],
    );

    const adminUserIds = safeJsonParse<number[]>(channel.adminUserIdsJson, []);
    const allowedWriterIds = safeJsonParse<number[]>(channel.allowedWriterIdsJson, []);

    return res.json({
      channel: {
        id: Number(channel.id),
        slug: channel.slug,
        name: channel.name,
        description: channel.description,
        channelType: channel.channelType,
        unitId: channel.unitId !== null ? Number(channel.unitId) : null,
        postPolicy: channel.postPolicy,
        allowedWriterIds,
        adminUserIds,
        isReadOnly: Boolean(channel.isReadOnly),
        canManage: canManageChannel(req, {
          unitId: channel.unitId !== null ? Number(channel.unitId) : null,
          adminUserIds,
        }),
      },
      members: explicitMembers,
    });
  });

  // Update channel name, description, postPolicy, allowed writers, admins
  router.patch('/connect/channels/:id', requireAuth, async (req: AuthedRequest, res) => {
    const channelId = Number(req.params.id);
    const channel = await dbClient.get<any>(
      `SELECT id, name, unit_id AS unitId, admin_user_ids_json AS adminUserIdsJson FROM chat_channels WHERE id = ?`,
      [channelId],
    );
    if (!channel) return res.status(404).json({ error: 'Kanal bulunamadı.' });

    const adminUserIds = safeJsonParse<number[]>(channel.adminUserIdsJson, []);
    if (!canManageChannel(req, { unitId: channel.unitId !== null ? Number(channel.unitId) : null, adminUserIds })) {
      return res.status(403).json({ error: 'Bu kanalı yönetme yetkiniz bulunmamaktadır.' });
    }

    const { name, description, postPolicy, allowedWriterIds, adminUserIds: nextAdmins, isReadOnly } = req.body ?? {};
    const cleanName = name ? (String(name).trim().startsWith('#') ? String(name).trim() : `#${String(name).trim()}`) : null;
    const validPolicy =
      postPolicy && ['all_members', 'selected_writers', 'admins_only'].includes(postPolicy) ? postPolicy : null;

    await dbClient.run(
      `UPDATE chat_channels
       SET name = COALESCE(?, name),
           description = COALESCE(?, description),
           post_policy = COALESCE(?, post_policy),
           allowed_writer_ids_json = COALESCE(?, allowed_writer_ids_json),
           admin_user_ids_json = COALESCE(?, admin_user_ids_json),
           is_read_only_for_members = COALESCE(?, is_read_only_for_members)
       WHERE id = ?`,
      [
        cleanName,
        description !== undefined ? String(description).trim() : null,
        validPolicy,
        Array.isArray(allowedWriterIds) ? JSON.stringify(allowedWriterIds.map(Number).filter(Boolean)) : null,
        Array.isArray(nextAdmins) ? JSON.stringify(nextAdmins.map(Number).filter(Boolean)) : null,
        isReadOnly !== undefined ? (isReadOnly ? 1 : 0) : null,
        channelId,
      ],
    );

    await writeAuditLogAsync(req.user!, 'connect_channel_updated', 'chat_channel', channelId, {
      name: cleanName,
      postPolicy: validPolicy,
    });
    return res.json({ ok: true });
  });

  // Add or remove member from channel
  router.post('/connect/channels/:id/members', requireAuth, async (req: AuthedRequest, res) => {
    const channelId = Number(req.params.id);
    const channel = await dbClient.get<any>(
      'SELECT id, unit_id AS unitId, admin_user_ids_json AS adminUserIdsJson FROM chat_channels WHERE id = ?',
      [channelId],
    );
    if (!channel) return res.status(404).json({ error: 'Kanal bulunamadı.' });

    const adminUserIds = safeJsonParse<number[]>(channel.adminUserIdsJson, []);
    if (!canManageChannel(req, { unitId: channel.unitId !== null ? Number(channel.unitId) : null, adminUserIds })) {
      return res.status(403).json({ error: 'Kanal üyelerini yönetme yetkiniz bulunmamaktadır.' });
    }

    const userId = Number(req.body?.userId);
    const action = req.body?.action === 'remove' ? 'remove' : 'add';
    if (!userId) return res.status(400).json({ error: 'Üye seçimi zorunludur.' });

    if (action === 'remove') {
      await dbClient.run('DELETE FROM chat_channel_members WHERE channel_id = ? AND user_id = ?', [channelId, userId]);
    } else {
      const exists = await dbClient.get(
        'SELECT id FROM chat_channel_members WHERE channel_id = ? AND user_id = ?',
        [channelId, userId],
      );
      if (!exists) {
        await dbClient.run('INSERT INTO chat_channel_members (channel_id, user_id, role) VALUES (?, ?, ?)', [
          channelId,
          userId,
          'member',
        ]);
      }
    }
    await writeAuditLogAsync(req.user!, `connect_channel_member_${action}`, 'chat_channel', channelId, { userId });
    return res.json({ ok: true });
  });

  // Archive / delete channel
  router.delete('/connect/channels/:id', requireAuth, async (req: AuthedRequest, res) => {
    const channelId = Number(req.params.id);
    const channel = await dbClient.get<any>(
      'SELECT id, slug, unit_id AS unitId, admin_user_ids_json AS adminUserIdsJson FROM chat_channels WHERE id = ?',
      [channelId],
    );
    if (!channel) return res.status(404).json({ error: 'Kanal bulunamadı.' });
    if (['duyurular', 'genel', 'yurutme-kurulu'].includes(channel.slug)) {
      return res.status(400).json({ error: 'Temel kurumsal kanallar arşivlenemez veya silinemez.' });
    }
    const adminUserIds = safeJsonParse<number[]>(channel.adminUserIdsJson, []);
    if (!canManageChannel(req, { unitId: channel.unitId !== null ? Number(channel.unitId) : null, adminUserIds })) {
      return res.status(403).json({ error: 'Bu kanalı arşivleme yetkiniz yok.' });
    }
    await dbClient.run('UPDATE chat_channels SET is_archived = 1 WHERE id = ?', [channelId]);
    await writeAuditLogAsync(req.user!, 'connect_channel_archived', 'chat_channel', channelId, { slug: channel.slug });
    return res.json({ ok: true });
  });

  // Channel messages
  router.get('/connect/channels/:id/messages', requireAuth, async (req: AuthedRequest, res) => {
    const channelId = Number(req.params.id);
    const channel = await dbClient.get<{
      id: number;
      channelType: ChannelType;
      unitId: number | null;
      productionId: number | null;
    }>(
      'SELECT id, channel_type AS channelType, unit_id AS unitId, production_id AS productionId FROM chat_channels WHERE id = ?',
      [channelId],
    );

    if (!channel) return res.status(404).json({ error: 'Kanal bulunamadı.' });
    const explicitMemberIds = await getExplicitChannelMembersAsync(channelId);
    if (
      !canAccessChannel(req.authz!, {
        channelType: channel.channelType,
        unitId: channel.unitId !== null ? Number(channel.unitId) : null,
        productionId: channel.productionId !== null ? Number(channel.productionId) : null,
        explicitMemberIds,
      })
    ) {
      return res.status(403).json({ error: 'Bu kanala erişim yetkiniz bulunmamaktadır.' });
    }

    const parentMessageId = req.query.parentMessageId ? Number(req.query.parentMessageId) : null;
    const afterId = req.query.afterId ? Number(req.query.afterId) : 0;
    const q = String(req.query.q || '').trim();
    const pinnedOnly = req.query.pinnedOnly === '1';

    const clauses = ['m.channel_id = ?'];
    const params: unknown[] = [channelId];

    if (parentMessageId) {
      clauses.push('m.parent_message_id = ?');
      params.push(parentMessageId);
    } else {
      clauses.push('m.parent_message_id IS NULL');
    }

    if (afterId > 0) {
      clauses.push('m.id > ?');
      params.push(afterId);
    }
    if (q) {
      clauses.push('m.is_deleted = 0');
    }
    if (pinnedOnly) {
      clauses.push('EXISTS(SELECT 1 FROM message_pins mp WHERE mp.channel_id = m.channel_id AND mp.message_id = m.id)');
    }

    const rows = await dbClient.query<any>(
      `SELECT m.id, m.channel_id AS channelId, m.conversation_id AS conversationId,
              m.parent_message_id AS parentMessageId, m.author_id AS authorId,
              u.full_name AS authorName, u.title AS authorTitle, u.global_role AS authorGlobalRole,
              m.content, m.mentions_json AS mentionsJson,
              COALESCE(m.is_all_mention, 0) AS isAllMention,
              m.linked_survey_id AS linkedSurveyId,
              m.link_preview_json AS linkPreviewJson,
              m.is_edited AS isEdited, m.is_deleted AS isDeleted,
              m.created_at AS createdAt, m.updated_at AS updatedAt
       FROM messages m
       JOIN users u ON u.id = m.author_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY m.id ASC
       LIMIT 250`,
      params,
    );

    const hydrated = await hydrateMessagesAsync(
      rows,
      channelId,
      req.user!.id,
      channel.unitId !== null ? Number(channel.unitId) : null,
    );
    const messages = q
      ? hydrated.filter((m) => m.content.toLocaleLowerCase('tr-TR').includes(q.toLocaleLowerCase('tr-TR')))
      : hydrated.slice(-120);

    if (!parentMessageId && rows.length > 0) {
      const maxId = Number(rows[rows.length - 1].id);
      await upsertChannelReadMarkerAsync(req.user!.id, channelId, maxId);
    }

    res.json({ messages });
  });

  // Post channel message (with postPolicy, true ID-based @mentions, @all RBAC + rate limit, link preview)
  router.post('/connect/channels/:id/messages', requireAuth, async (req: AuthedRequest, res) => {
    const channelId = Number(req.params.id);
    const channel = await dbClient.get<{
      id: number;
      name: string;
      channelType: ChannelType;
      unitId: number | null;
      productionId: number | null;
      isReadOnly: number;
      postPolicy: ChannelPostPolicy;
      allowedWriterIdsJson: string;
      adminUserIdsJson: string;
    }>(
      `SELECT id, name, channel_type AS channelType, unit_id AS unitId, production_id AS productionId,
              is_read_only_for_members AS isReadOnly,
              COALESCE(post_policy, 'all_members') AS postPolicy,
              allowed_writer_ids_json AS allowedWriterIdsJson,
              admin_user_ids_json AS adminUserIdsJson
       FROM chat_channels WHERE id = ?`,
      [channelId],
    );

    if (!channel) return res.status(404).json({ error: 'Kanal bulunamadı.' });
    const explicitMemberIds = await getExplicitChannelMembersAsync(channelId);
    const unitId = channel.unitId !== null ? Number(channel.unitId) : null;
    if (
      !canAccessChannel(req.authz!, {
        channelType: channel.channelType,
        unitId,
        productionId: channel.productionId !== null ? Number(channel.productionId) : null,
        explicitMemberIds,
      })
    ) {
      return res.status(403).json({ error: 'Bu kanala mesaj gönderme yetkiniz bulunmamaktadır.' });
    }

    const allowedWriterIds = safeJsonParse<number[]>(channel.allowedWriterIdsJson, []);
    const adminUserIds = safeJsonParse<number[]>(channel.adminUserIdsJson, []);
    const canPost = canPostInChannel(req, {
      isReadOnly: Boolean(channel.isReadOnly),
      postPolicy: (channel.postPolicy || 'all_members') as ChannelPostPolicy,
      allowedWriterIds,
      adminUserIds,
      unitId,
    });
    if (!canPost) {
      return res.status(403).json({
        error: 'Bu kanalda yalnızca yetkili yöneticiler veya izinli yazarlar mesaj paylaşabilir.',
      });
    }

    const { content, parentMessageId, mentions, attachment, isAllMention: rawAllMention } = req.body ?? {};
    const trimmed = String(content || '').trim();
    if (!trimmed && !attachment?.contentBase64) {
      return res.status(400).json({ error: 'Mesaj metni veya dosya eki gereklidir.' });
    }

    // Check @all permission & rate limit
    const containsAllTag = Boolean(rawAllMention) || /(^|\s)@(all|herkes)\b/i.test(trimmed);
    if (containsAllTag) {
      const canUseAll = canManageChannel(req, { unitId, adminUserIds });
      if (!canUseAll) {
        return res.status(403).json({
          error: '@all toplu kanal bildirimi yalnızca Yürütme, ilgili Birim Koordinatörü veya Kanal Yöneticileri tarafından kullanılabilir.',
        });
      }
      const lastAll = allMentionCooldown.get(channelId) || 0;
      if (Date.now() - lastAll < 60_000 && process.env.NODE_ENV !== 'test') {
        return res.status(429).json({
          error: '@all toplu bildirimi bu kanalda en fazla dakikada bir kez kullanılabilir.',
        });
      }
      allMentionCooldown.set(channelId, Date.now());
    }

    let savedAttachment: ReturnType<typeof saveBase64File> | null = null;
    if (attachment?.contentBase64 && attachment?.fileName) {
      try {
        savedAttachment = saveBase64File({
          category: 'connect',
          fileName: String(attachment.fileName),
          mimeType: attachment.mimeType ? String(attachment.mimeType) : undefined,
          contentBase64: String(attachment.contentBase64),
        });
      } catch (err: any) {
        return res.status(400).json({ error: err?.message || 'Dosya eklenemedi.' });
      }
    }

    const mentionIds = Array.from(
      new Set(Array.isArray(mentions) ? mentions.map((m) => Number(m)).filter(Boolean) : []),
    );
    const plainBody = trimmed || `[Dosya Eki: ${savedAttachment?.fileName}]`;
    const encryptedBody = encryptField(plainBody);
    const linkPreview = extractSafeLinkPreview(plainBody);

    // Resolve recipient IDs for @all
    let allMentionRecipients: number[] = [];
    if (containsAllTag) {
      if (channel.channelType === 'unit' && unitId) {
        const unitMembers = await dbClient.query<{ userId: number }>(
          'SELECT user_id AS userId FROM unit_memberships WHERE unit_id = ? AND is_active = 1',
          [unitId],
        );
        allMentionRecipients = unitMembers.map((u) => Number(u.userId));
      } else if (explicitMemberIds.size > 0) {
        allMentionRecipients = Array.from(explicitMemberIds);
      } else {
        const activeUsers = await dbClient.query<{ id: number }>(
          "SELECT id FROM users WHERE is_active = 1 AND global_role != 'external_collaborator'",
        );
        allMentionRecipients = activeUsers.map((u) => Number(u.id));
      }
    }

    const msgId = await dbClient.transaction(async (tx) => {
      const ins = await tx.run(
        `INSERT INTO messages (channel_id, parent_message_id, author_id, content, mentions_json, is_all_mention, link_preview_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          channelId,
          parentMessageId ? Number(parentMessageId) : null,
          req.user!.id,
          encryptedBody,
          JSON.stringify(mentionIds),
          containsAllTag ? 1 : 0,
          linkPreview ? JSON.stringify(linkPreview) : '',
        ],
      );
      const createdId = Number(ins.lastInsertRowid);

      if (savedAttachment) {
        await tx.run(
          `INSERT INTO message_attachments (message_id, file_name, mime_type, file_size, storage_key, uploaded_by)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            createdId,
            savedAttachment.fileName,
            savedAttachment.mimeType,
            savedAttachment.fileSize,
            savedAttachment.storageKey,
            req.user!.id,
          ],
        );
      }

      const notifiedSet = new Set<number>();
      for (const targetUid of mentionIds) {
        if (targetUid !== req.user!.id && !notifiedSet.has(targetUid)) {
          notifiedSet.add(targetUid);
          await tx.run(
            'INSERT INTO notifications (user_id, category, title, message, link_path) VALUES (?, ?, ?, ?, ?)',
            [
              targetUid,
              'mention',
              `${channel.name} kanalında sizden bahsedildi`,
              `${req.user!.fullName}: ${plainBody.slice(0, 110)}`,
              `/connect?channel=${channelId}&msg=${createdId}`,
            ],
          );
        }
      }

      if (containsAllTag) {
        for (const targetUid of allMentionRecipients) {
          if (targetUid !== req.user!.id && !notifiedSet.has(targetUid)) {
            notifiedSet.add(targetUid);
            await tx.run(
              'INSERT INTO notifications (user_id, category, title, message, link_path) VALUES (?, ?, ?, ?, ?)',
              [
                targetUid,
                'mention',
                `@all · ${channel.name} toplu kanal bildirimi`,
                `${req.user!.fullName}: ${plainBody.slice(0, 110)}`,
                `/connect?channel=${channelId}&msg=${createdId}`,
              ],
            );
          }
        }
      }

      return createdId;
    });

    if (containsAllTag) {
      await writeAuditLogAsync(req.user!, 'connect.all_mention.sent', 'chat_channel', channelId, {
        messageId: msgId,
        recipientCount: allMentionRecipients.length,
      });
    }

    const row = await dbClient.get(
      `SELECT m.id, m.channel_id AS channelId, m.conversation_id AS conversationId,
              m.parent_message_id AS parentMessageId, m.author_id AS authorId,
              u.full_name AS authorName, u.title AS authorTitle, u.global_role AS authorGlobalRole,
              m.content, m.mentions_json AS mentionsJson,
              COALESCE(m.is_all_mention, 0) AS isAllMention,
              m.linked_survey_id AS linkedSurveyId,
              m.link_preview_json AS linkPreviewJson,
              m.is_edited AS isEdited, m.is_deleted AS isDeleted,
              m.created_at AS createdAt, m.updated_at AS updatedAt
       FROM messages m JOIN users u ON u.id = m.author_id WHERE m.id = ?`,
      [msgId],
    );

    const hydrated = await hydrateMessagesAsync([row], channelId, req.user!.id, unitId);
    res.status(201).json({ message: hydrated[0] });
  });

  // Share existing survey OR create live poll directly inside a Connect channel
  router.post('/connect/channels/:id/poll', requireAuth, async (req: AuthedRequest, res) => {
    const channelId = Number(req.params.id);
    const channel = await dbClient.get<any>(
      `SELECT id, name, channel_type AS channelType, unit_id AS unitId, production_id AS productionId,
              is_read_only_for_members AS isReadOnly, COALESCE(post_policy, 'all_members') AS postPolicy,
              allowed_writer_ids_json AS allowedWriterIdsJson, admin_user_ids_json AS adminUserIdsJson
       FROM chat_channels WHERE id = ?`,
      [channelId],
    );
    if (!channel) return res.status(404).json({ error: 'Kanal bulunamadı.' });
    const explicitMemberIds = await getExplicitChannelMembersAsync(channelId);
    const unitId = channel.unitId !== null ? Number(channel.unitId) : null;
    if (
      !canAccessChannel(req.authz!, {
        channelType: channel.channelType,
        unitId,
        productionId: channel.productionId !== null ? Number(channel.productionId) : null,
        explicitMemberIds,
      })
    ) {
      return res.status(403).json({ error: 'Bu kanalda oylama paylaşma yetkiniz yok.' });
    }

    const { existingSurveyId, title, description = '', options = [], isAnonymous = false, closesAt = null, multipleChoice = false } =
      req.body ?? {};

    let surveyId: number;
    let pollTitle = '';

    if (existingSurveyId) {
      const existing = await dbClient.get<{ id: number; title: string }>(
        'SELECT id, title FROM surveys WHERE id = ?',
        [Number(existingSurveyId)],
      );
      if (!existing) return res.status(404).json({ error: 'Paylaşılacak anket bulunamadı.' });
      surveyId = Number(existing.id);
      pollTitle = existing.title;
    } else {
      const cleanOptions = Array.isArray(options)
        ? options.map((o: unknown) => String(o || '').trim()).filter(Boolean)
        : [];
      if (!title || String(title).trim().length < 3 || cleanOptions.length < 2) {
        return res.status(400).json({ error: 'Canlı oylama için soru başlığı ve en az 2 seçenek zorunludur.' });
      }
      pollTitle = String(title).trim();
      const audienceType = channel.channelType === 'unit' && unitId ? 'unit' : 'organization';
      surveyId = await dbClient.transaction(async (tx) => {
        const ins = await tx.run(
          `INSERT INTO surveys (title, description, audience_type, unit_id, is_anonymous, status, closes_at, created_by)
           VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
          [pollTitle, String(description).trim(), audienceType, unitId, isAnonymous ? 1 : 0, closesAt || null, req.user!.id],
        );
        const createdSurveyId = Number(ins.lastInsertRowid);
        await tx.run(
          `INSERT INTO survey_questions (survey_id, prompt, question_type, options_json, required, sort_order)
           VALUES (?, ?, ?, ?, 1, 1)`,
          [
            createdSurveyId,
            pollTitle,
            multipleChoice ? 'multiple_choice' : 'single_choice',
            JSON.stringify(cleanOptions),
          ],
        );
        return createdSurveyId;
      });
    }

    const msgIns = await dbClient.run(
      `INSERT INTO messages (channel_id, author_id, content, linked_survey_id) VALUES (?, ?, ?, ?)`,
      [channelId, req.user!.id, encryptField(`[Canlı Oylama] ${pollTitle}`), surveyId],
    );
    const msgId = Number(msgIns.lastInsertRowid);

    await writeAuditLogAsync(req.user!, 'connect.poll.shared', 'survey', surveyId, { channelId, messageId: msgId });

    const row = await dbClient.get(
      `SELECT m.id, m.channel_id AS channelId, m.conversation_id AS conversationId,
              m.parent_message_id AS parentMessageId, m.author_id AS authorId,
              u.full_name AS authorName, u.title AS authorTitle, u.global_role AS authorGlobalRole,
              m.content, m.mentions_json AS mentionsJson,
              COALESCE(m.is_all_mention, 0) AS isAllMention,
              m.linked_survey_id AS linkedSurveyId,
              m.link_preview_json AS linkPreviewJson,
              m.is_edited AS isEdited, m.is_deleted AS isDeleted,
              m.created_at AS createdAt, m.updated_at AS updatedAt
       FROM messages m JOIN users u ON u.id = m.author_id WHERE m.id = ?`,
      [msgId],
    );
    const hydrated = await hydrateMessagesAsync([row], channelId, req.user!.id, unitId);
    return res.status(201).json({ surveyId, message: hydrated[0] });
  });

  // Executive / Coordinator Targeted Push Broadcast (audited in push_dispatches & audit_logs)
  router.get('/connect/push-broadcasts', requireAuth, async (req: AuthedRequest, res) => {
    const canView =
      isExecutive(req.user!) ||
      req.authz!.snapshot.activeCoordinators.some((c) => c.userId === req.user!.id);
    if (!canView) {
      return res.status(403).json({ error: 'Yayın geçmişi yalnızca yöneticiler ve koordinatörlere açıktır.' });
    }
    const dispatches = await dbClient.query<any>(
      `SELECT p.id, p.title, p.body, p.target_scope AS targetScope, p.target_unit_id AS targetUnitId,
              u.name AS targetUnitName, p.recipient_count AS recipientCount, p.link_url AS linkUrl,
              s.full_name AS senderName, p.created_at AS createdAt
       FROM push_dispatches p
       LEFT JOIN units u ON u.id = p.target_unit_id
       JOIN users s ON s.id = p.sent_by
       ORDER BY p.id DESC LIMIT 25`,
    );
    return res.json({ dispatches });
  });

  router.post('/connect/push-broadcast', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const isExec = isExecutive(req.user!);
    const coordUnitIds = authz.snapshot.activeCoordinators
      .filter((c) => c.userId === req.user!.id)
      .map((c) => c.unitId);

    if (!isExec && coordUnitIds.length === 0) {
      return res.status(403).json({
        error: 'Kurumsal push bildirimi yalnızca Genel Sanat Yönetmeni, Genel Sekreter ve Birim Koordinatörleri tarafından gönderilebilir.',
      });
    }

    const { title, body, targetScope = 'organization', targetUnitId = null, targetUserIds = [], linkUrl = '/connect' } =
      req.body ?? {};
    if (!title || String(title).trim().length < 2 || !body || String(body).trim().length < 2) {
      return res.status(400).json({ error: 'Bildirim başlığı ve mesajı zorunludur.' });
    }

    if (!isExec && targetScope !== 'unit') {
      return res.status(403).json({
        error: 'Birim Koordinatörleri yalnızca kendi birimine yönelik toplu bildirim gönderebilir.',
      });
    }
    if (!isExec && targetScope === 'unit' && (!targetUnitId || !coordUnitIds.includes(Number(targetUnitId)))) {
      return res.status(403).json({ error: 'Yalnızca koordinatörü olduğunuz birime toplu bildirim gönderebilirsiniz.' });
    }

    let recipientIds: number[] = [];
    if (targetScope === 'unit' && targetUnitId) {
      const rows = await dbClient.query<{ userId: number }>(
        'SELECT user_id AS userId FROM unit_memberships WHERE unit_id = ? AND is_active = 1',
        [Number(targetUnitId)],
      );
      recipientIds = rows.map((r) => Number(r.userId));
    } else if (targetScope === 'coordinators') {
      const rows = await dbClient.query<{ userId: number }>('SELECT user_id AS userId FROM active_unit_coordinators');
      recipientIds = rows.map((r) => Number(r.userId));
    } else if (targetScope === 'users' && Array.isArray(targetUserIds)) {
      recipientIds = targetUserIds.map(Number).filter(Boolean);
    } else {
      const rows = await dbClient.query<{ id: number }>(
        "SELECT id FROM users WHERE is_active = 1 AND global_role != 'external_collaborator'",
      );
      recipientIds = rows.map((r) => Number(r.id));
    }

    const uniqueRecipients = Array.from(new Set(recipientIds));
    const safeLink = String(linkUrl || '/connect').startsWith('/') ? String(linkUrl) : '/connect';

    const dispatchId = await dbClient.transaction(async (tx) => {
      const ins = await tx.run(
        `INSERT INTO push_dispatches (title, body, target_scope, target_unit_id, target_user_ids_json, recipient_count, link_url, sent_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          String(title).trim(),
          String(body).trim(),
          String(targetScope),
          targetUnitId ? Number(targetUnitId) : null,
          JSON.stringify(uniqueRecipients),
          uniqueRecipients.length,
          safeLink,
          req.user!.id,
        ],
      );
      for (const uid of uniqueRecipients) {
        await tx.run(
          'INSERT INTO notifications (user_id, category, title, message, link_path) VALUES (?, ?, ?, ?, ?)',
          [uid, 'broadcast', `[Resmi Bildirim] ${String(title).trim()}`, String(body).trim(), safeLink],
        );
      }
      return Number(ins.lastInsertRowid);
    });

    await writeAuditLogAsync(req.user!, 'connect.push_broadcast.sent', 'push_dispatch', dispatchId, {
      targetScope,
      recipientCount: uniqueRecipients.length,
      title,
    });
    return res.status(201).json({ id: dispatchId, recipientCount: uniqueRecipients.length });
  });

  // Direct & Group Conversations (STRICT participant-only isolation!)
  router.post('/connect/conversations', requireAuth, async (req: AuthedRequest, res) => {
    const rawParticipantIds: number[] = Array.isArray(req.body?.participantIds)
      ? req.body.participantIds.map((id: unknown) => Number(id)).filter(Boolean)
      : [];
    const uniqueSet = new Set<number>([req.user!.id, ...rawParticipantIds]);
    if (uniqueSet.size < 2) {
      return res.status(400).json({ error: 'Sohbet başlatmak için en az bir başka ekip üyesi seçmelisiniz.' });
    }

    const participantIds = Array.from(uniqueSet).sort((a, b) => a - b);
    const isGroup = participantIds.length > 2 || Boolean(req.body?.isGroup);
    const title = isGroup ? String(req.body?.title || 'Grup Sohbeti').trim() : '';

    if (!isGroup && participantIds.length === 2) {
      const existing = await dbClient.get<{ id: number }>(
        `SELECT cv.id
         FROM conversations cv
         WHERE cv.is_group = 0
           AND (SELECT COUNT(*) FROM conversation_participants cp WHERE cp.conversation_id = cv.id) = 2
           AND EXISTS(SELECT 1 FROM conversation_participants cp1 WHERE cp1.conversation_id = cv.id AND cp1.user_id = ?)
           AND EXISTS(SELECT 1 FROM conversation_participants cp2 WHERE cp2.conversation_id = cv.id AND cp2.user_id = ?)
         LIMIT 1`,
        [participantIds[0], participantIds[1]],
      );

      if (existing) {
        return res.json({ id: Number(existing.id), reused: true });
      }
    }

    const convId = await dbClient.transaction(async (tx) => {
      const ins = await tx.run(
        'INSERT INTO conversations (title, is_group, created_by) VALUES (?, ?, ?)',
        [title, isGroup ? 1 : 0, req.user!.id],
      );
      const createdId = Number(ins.lastInsertRowid);
      for (const uid of participantIds) {
        await tx.run('INSERT INTO conversation_participants (conversation_id, user_id) VALUES (?, ?)', [
          createdId,
          uid,
        ]);
      }
      return createdId;
    });

    res.status(201).json({ id: convId, reused: false });
  });

  router.get('/connect/conversations/:id/messages', requireAuth, async (req: AuthedRequest, res) => {
    const convId = Number(req.params.id);
    if (!(await isConversationParticipantAsync(convId, req.user!.id))) {
      return res.status(403).json({ error: 'Özel mesajlara yalnızca sohbet katılımcıları erişebilir.' });
    }

    const afterId = req.query.afterId ? Number(req.query.afterId) : 0;
    const rows = await dbClient.query<any>(
      `SELECT m.id, m.channel_id AS channelId, m.conversation_id AS conversationId,
              m.parent_message_id AS parentMessageId, m.author_id AS authorId,
              u.full_name AS authorName, u.title AS authorTitle, u.global_role AS authorGlobalRole,
              m.content, m.mentions_json AS mentionsJson,
              COALESCE(m.is_all_mention, 0) AS isAllMention,
              m.linked_survey_id AS linkedSurveyId,
              m.link_preview_json AS linkPreviewJson,
              m.is_edited AS isEdited, m.is_deleted AS isDeleted,
              m.created_at AS createdAt, m.updated_at AS updatedAt
       FROM messages m
       JOIN users u ON u.id = m.author_id
       WHERE m.conversation_id = ? AND m.parent_message_id IS NULL AND m.id > ?
       ORDER BY m.id ASC
       LIMIT 120`,
      [convId, afterId],
    );

    if (rows.length > 0) {
      const maxId = Number(rows[rows.length - 1].id);
      await upsertConversationReadMarkerAsync(req.user!.id, convId, maxId);
    }

    const messages = await hydrateMessagesAsync(rows, null, req.user!.id, null);
    res.json({ messages });
  });

  router.post('/connect/conversations/:id/messages', requireAuth, async (req: AuthedRequest, res) => {
    const convId = Number(req.params.id);
    if (!(await isConversationParticipantAsync(convId, req.user!.id))) {
      return res.status(403).json({ error: 'Bu özel sohbete mesaj gönderme yetkiniz bulunmamaktadır.' });
    }

    const { content, attachment, mentions } = req.body ?? {};
    const trimmed = String(content || '').trim();
    if (!trimmed && !attachment?.contentBase64) {
      return res.status(400).json({ error: 'Mesaj içeriği boş olamaz.' });
    }

    let savedAttachment: ReturnType<typeof saveBase64File> | null = null;
    if (attachment?.contentBase64 && attachment?.fileName) {
      try {
        savedAttachment = saveBase64File({
          category: 'connect',
          fileName: String(attachment.fileName),
          mimeType: attachment.mimeType ? String(attachment.mimeType) : undefined,
          contentBase64: String(attachment.contentBase64),
        });
      } catch (err: any) {
        return res.status(400).json({ error: err?.message || 'Dosya eklenemedi.' });
      }
    }

    const dmPlain = trimmed || `[Dosya Eki: ${savedAttachment?.fileName}]`;
    const mentionIds = Array.isArray(mentions) ? mentions.map(Number).filter(Boolean) : [];
    const linkPreview = extractSafeLinkPreview(dmPlain);

    const msgId = await dbClient.transaction(async (tx) => {
      const ins = await tx.run(
        'INSERT INTO messages (conversation_id, author_id, content, mentions_json, link_preview_json) VALUES (?, ?, ?, ?, ?)',
        [
          convId,
          req.user!.id,
          encryptField(dmPlain),
          JSON.stringify(mentionIds),
          linkPreview ? JSON.stringify(linkPreview) : '',
        ],
      );
      const createdId = Number(ins.lastInsertRowid);
      if (savedAttachment) {
        await tx.run(
          `INSERT INTO message_attachments (message_id, file_name, mime_type, file_size, storage_key, uploaded_by)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            createdId,
            savedAttachment.fileName,
            savedAttachment.mimeType,
            savedAttachment.fileSize,
            savedAttachment.storageKey,
            req.user!.id,
          ],
        );
      }
      return createdId;
    });

    const row = await dbClient.get(
      `SELECT m.id, m.channel_id AS channelId, m.conversation_id AS conversationId,
              m.parent_message_id AS parentMessageId, m.author_id AS authorId,
              u.full_name AS authorName, u.title AS authorTitle, u.global_role AS authorGlobalRole,
              m.content, m.mentions_json AS mentionsJson,
              COALESCE(m.is_all_mention, 0) AS isAllMention,
              m.linked_survey_id AS linkedSurveyId,
              m.link_preview_json AS linkPreviewJson,
              m.is_edited AS isEdited, m.is_deleted AS isDeleted,
              m.created_at AS createdAt, m.updated_at AS updatedAt
       FROM messages m JOIN users u ON u.id = m.author_id WHERE m.id = ?`,
      [msgId],
    );

    const hydrated = await hydrateMessagesAsync([row], null, req.user!.id, null);
    res.status(201).json({ message: hydrated[0] });
  });

  // Edit own message
  router.patch('/connect/messages/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const msg = await dbClient.get<{ id: number; authorId: number; isDeleted: number }>(
      'SELECT id, author_id AS authorId, is_deleted AS isDeleted FROM messages WHERE id = ?',
      [id],
    );
    if (!msg || msg.isDeleted) return res.status(404).json({ error: 'Mesaj bulunamadı.' });
    if (Number(msg.authorId) !== req.user!.id) {
      return res.status(403).json({ error: 'Yalnızca kendi gönderdiğiniz mesajları düzenleyebilirsiniz.' });
    }
    const content = String(req.body?.content || '').trim();
    if (!content) return res.status(400).json({ error: 'Mesaj metni boş olamaz.' });

    const linkPreview = extractSafeLinkPreview(content);
    await dbClient.run(
      'UPDATE messages SET content = ?, link_preview_json = ?, is_edited = 1, updated_at = ? WHERE id = ?',
      [encryptField(content), linkPreview ? JSON.stringify(linkPreview) : '', utcNowSql(), id],
    );
    res.json({ ok: true });
  });

  // Delete own message (or executive moderation inside channels only)
  router.delete('/connect/messages/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const msg = await dbClient.get<{ id: number; authorId: number; channelId: number | null }>(
      'SELECT id, author_id AS authorId, channel_id AS channelId FROM messages WHERE id = ?',
      [id],
    );
    if (!msg) return res.status(404).json({ error: 'Mesaj bulunamadı.' });

    const canDelete = Number(msg.authorId) === req.user!.id || (msg.channelId !== null && isExecutive(req.user!));
    if (!canDelete) {
      return res.status(403).json({ error: 'Bu mesajı silme yetkiniz bulunmamaktadır.' });
    }

    await dbClient.run("UPDATE messages SET is_deleted = 1, content = '', updated_at = ? WHERE id = ?", [
      utcNowSql(),
      id,
    ]);
    res.json({ ok: true });
  });

  // Toggle reaction
  router.post('/connect/messages/:id/reactions', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const emoji = String(req.body?.emoji || '').trim().slice(0, 8);
    if (!emoji) return res.status(400).json({ error: 'Tepki simgesi gereklidir.' });

    const msg = await dbClient.get<{ id: number; channelId: number | null; conversationId: number | null }>(
      'SELECT id, channel_id AS channelId, conversation_id AS conversationId FROM messages WHERE id = ?',
      [id],
    );
    if (!msg) return res.status(404).json({ error: 'Mesaj bulunamadı.' });

    if (msg.conversationId !== null && !(await isConversationParticipantAsync(Number(msg.conversationId), req.user!.id))) {
      return res.status(403).json({ error: 'Erişim reddedildi.' });
    }
    if (msg.channelId !== null) {
      const chId = Number(msg.channelId);
      const [ch, explicitMemberIds] = await Promise.all([
        dbClient.get<any>(
          'SELECT channel_type AS channelType, unit_id AS unitId, production_id AS productionId FROM chat_channels WHERE id = ?',
          [chId],
        ),
        getExplicitChannelMembersAsync(chId),
      ]);
      if (!ch || !canAccessChannel(req.authz!, { ...ch, explicitMemberIds })) {
        return res.status(403).json({ error: 'Erişim reddedildi.' });
      }
    }

    const existing = await dbClient.get<{ id: number }>(
      'SELECT id FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?',
      [id, req.user!.id, emoji],
    );

    if (existing) {
      await dbClient.run('DELETE FROM message_reactions WHERE id = ?', [Number(existing.id)]);
      return res.json({ toggled: 'removed' });
    }
    await dbClient.run('INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)', [
      id,
      req.user!.id,
      emoji,
    ]);
    res.json({ toggled: 'added' });
  });

  // Toggle pin in channel
  router.post('/connect/messages/:id/pin', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const msg = await dbClient.get<{ id: number; channelId: number | null }>(
      'SELECT id, channel_id AS channelId FROM messages WHERE id = ?',
      [id],
    );
    if (!msg || !msg.channelId) return res.status(404).json({ error: 'Kanal mesajı bulunamadı.' });
    const chId = Number(msg.channelId);

    const ch = await dbClient.get<{ unitId: number | null; adminUserIdsJson: string }>(
      'SELECT unit_id AS unitId, admin_user_ids_json AS adminUserIdsJson FROM chat_channels WHERE id = ?',
      [chId],
    );
    const adminIds = safeJsonParse<number[]>(ch?.adminUserIdsJson, []);
    const canPin = canManageChannel(req, {
      unitId: ch && ch.unitId !== null ? Number(ch.unitId) : null,
      adminUserIds: adminIds,
    });
    if (!canPin) {
      return res.status(403).json({ error: 'Mesaj sabitleme yetkisi Yürütme, Kanal Yöneticisi ve ilgili Birim Koordinatörüne aittir.' });
    }

    const existing = await dbClient.get<{ id: number }>(
      'SELECT id FROM message_pins WHERE channel_id = ? AND message_id = ?',
      [chId, id],
    );

    if (existing) {
      await dbClient.run('DELETE FROM message_pins WHERE id = ?', [Number(existing.id)]);
      return res.json({ pinned: false });
    }
    await dbClient.run('INSERT INTO message_pins (channel_id, message_id, pinned_by) VALUES (?, ?, ?)', [
      chId,
      id,
      req.user!.id,
    ]);
    res.json({ pinned: true });
  });

  // Contextual Action: Convert message to Task, Calendar Entry, Meeting Agenda, Resolution Draft, or Document Note
  router.post('/connect/messages/:id/convert', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { targetType, title, unitId, dueDate, meetingId } = req.body ?? {};
    const msg = await dbClient.get<{ id: number; channelId: number | null; conversationId: number | null; content: string }>(
      'SELECT id, channel_id AS channelId, conversation_id AS conversationId, content FROM messages WHERE id = ? AND is_deleted = 0',
      [id],
    );
    if (!msg) return res.status(404).json({ error: 'Mesaj bulunamadı.' });

    if (msg.conversationId !== null && !(await isConversationParticipantAsync(Number(msg.conversationId), req.user!.id))) {
      return res.status(403).json({ error: 'Bu mesaja erişim yetkiniz yok.' });
    }

    const plainContent = decryptField(msg.content);
    const cleanTitle = String(title || plainContent.slice(0, 80)).trim();
    const numericUnitId = unitId ? Number(unitId) : null;

    if (targetType === 'task') {
      const check = canCreateTaskInUnit(req.authz!, numericUnitId);
      if (!check.allowed) return res.status(403).json({ error: check.reason });

      const maxRow = await dbClient.get<{ m: number }>('SELECT COALESCE(MAX(id), 0) AS m FROM tasks');
      const code = buildTaskCode(Number(maxRow?.m || 0) + 1);
      const ins = await dbClient.run(
        `INSERT INTO tasks (code, title, description, status, priority, unit_id, creator_id, assignee_id, due_date)
         VALUES (?, ?, ?, 'planned', 'normal', ?, ?, ?, ?)`,
        [code, cleanTitle, `ÇMP Connect mesajından oluşturuldu:\n\n${plainContent}`, numericUnitId, req.user!.id, req.user!.id, dueDate || null],
      );

      const taskId = Number(ins.lastInsertRowid);
      await writeAuditLogAsync(req.user!, 'connect_message_to_task', 'task', taskId, { messageId: id, code });
      return res.status(201).json({ ok: true, targetType: 'task', id: taskId, code });
    }

    if (targetType === 'calendar') {
      const ins = await dbClient.run(
        `INSERT INTO calendar_events (title, description, scope, unit_id, start_at, event_type, creator_id)
         VALUES (?, ?, ?, ?, ?, 'meeting', ?)`,
        [
          cleanTitle,
          `ÇMP Connect mesajından eklendi:\n${plainContent}`,
          numericUnitId ? 'unit' : 'organization',
          numericUnitId,
          dueDate || utcNowSql(),
          req.user!.id,
        ],
      );
      return res.status(201).json({ ok: true, targetType: 'calendar', id: Number(ins.lastInsertRowid) });
    }

    if (targetType === 'meeting_agenda' && meetingId) {
      const meeting = await dbClient.get<{ id: number; agendaJson: string }>(
        'SELECT id, agenda_json AS agendaJson FROM board_meetings WHERE id = ?',
        [Number(meetingId)],
      );
      if (!meeting) return res.status(404).json({ error: 'Toplantı bulunamadı.' });
      const agenda = safeJsonParse<string[]>(meeting.agendaJson, []);
      agenda.push(cleanTitle);
      await dbClient.run('UPDATE board_meetings SET agenda_json = ? WHERE id = ?', [
        JSON.stringify(agenda),
        Number(meeting.id),
      ]);
      return res.status(201).json({ ok: true, targetType: 'meeting_agenda', meetingId: Number(meeting.id) });
    }

    if (targetType === 'resolution') {
      if (!isExecutive(req.user!)) {
        return res.status(403).json({ error: 'Karar taslağı oluşturma yetkisi Yürütmeye aittir.' });
      }
      const year = new Date().getFullYear();
      const countRow = await dbClient.get<{ c: number }>(
        'SELECT COUNT(*) AS c FROM board_resolutions WHERE ref_code LIKE ?',
        [`YK-${year}-%`],
      );
      const refCode = buildResolutionRefCode(year, Number(countRow?.c || 0) + 1);
      const ins = await dbClient.run(
        `INSERT INTO board_resolutions (ref_code, decision_date, decision_text, responsible_unit_id, status, revision_history_json)
         VALUES (?, ?, ?, ?, 'draft', ?)`,
        [
          refCode,
          new Date().toISOString().slice(0, 10),
          `${cleanTitle} — ${plainContent}`,
          numericUnitId,
          JSON.stringify([{ date: new Date().toISOString().slice(0, 10), note: 'ÇMP Connect mesajından karar taslağı oluşturuldu.' }]),
        ],
      );
      return res.status(201).json({ ok: true, targetType: 'resolution', id: Number(ins.lastInsertRowid), refCode });
    }

    if (targetType === 'document') {
      const ins = await dbClient.run(
        `INSERT INTO documents (title, category, unit_id, access_level, file_format, version, summary, uploaded_by)
         VALUES (?, 'Connect Kaydı', ?, ?, 'NOT', 'v1.0', ?, ?)`,
        [
          cleanTitle,
          numericUnitId,
          numericUnitId ? 'unit' : 'organization',
          plainContent,
          req.user!.id,
        ],
      );
      return res.status(201).json({ ok: true, targetType: 'document', id: Number(ins.lastInsertRowid) });
    }

    return res.status(400).json({ error: 'Geçersiz dönüştürme hedefi.' });
  });

  // Confined authenticated attachment download
  router.get('/connect/attachments/:id/download', requireAuth, async (req: AuthedRequest, res) => {
    const attId = Number(req.params.id);
    const att = await dbClient.get<{
      id: number;
      fileName: string;
      mimeType: string;
      storageKey: string;
      channelId: number | null;
      conversationId: number | null;
    }>(
      `SELECT a.id, a.file_name AS fileName, a.mime_type AS mimeType, a.storage_key AS storageKey,
              m.channel_id AS channelId, m.conversation_id AS conversationId
       FROM message_attachments a
       JOIN messages m ON m.id = a.message_id
       WHERE a.id = ?`,
      [attId],
    );

    if (!att) return res.status(404).json({ error: 'Dosya eki bulunamadı.' });

    if (att.conversationId !== null && !(await isConversationParticipantAsync(Number(att.conversationId), req.user!.id))) {
      return res.status(403).json({ error: 'Bu dosya ekine erişim yetkiniz bulunmamaktadır.' });
    }
    if (att.channelId !== null) {
      const chId = Number(att.channelId);
      const [ch, explicitMemberIds] = await Promise.all([
        dbClient.get<any>(
          'SELECT channel_type AS channelType, unit_id AS unitId, production_id AS productionId FROM chat_channels WHERE id = ?',
          [chId],
        ),
        getExplicitChannelMembersAsync(chId),
      ]);
      if (!ch || !canAccessChannel(req.authz!, { ...ch, explicitMemberIds })) {
        return res.status(403).json({ error: 'Bu dosya ekine erişim yetkiniz bulunmamaktadır.' });
      }
    }

    const filePath = resolveConfinedFilePath(att.storageKey);
    if (!filePath) return res.status(404).json({ error: 'Dosya sunucu depolamasında bulunamadı.' });

    res.setHeader('Content-Type', att.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(att.fileName)}"`);
    return res.sendFile(filePath);
  });

  return router;
}
