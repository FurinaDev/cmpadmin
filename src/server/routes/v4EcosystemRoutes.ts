import crypto from 'node:crypto';
import type { Router } from 'express';
import { GoogleGenAI } from '@google/genai';
import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { requireAuth, type AuthedRequest } from '../middleware/auth.ts';
import { encryptField } from '../crypto/fieldEncryption.ts';
import { generateOpaqueToken, isValidEmail, safeJsonParse } from '../security.ts';
import { getHostingerMailConfigStatus } from '../integrations/hostingerMail.ts';
import {
  canAccessLegalScope,
  canAccessMailboxEmail,
  canAccessParantez,
  canAccessSgDesk,
  canAccessUnitWorkspace,
  canAccessVenture,
  canAssignVentureRole,
  canManageParantez,
  canManageVenture,
  getUserUnitIds,
  isExecutive,
  type EntityMembershipLite,
  type LegalScope,
  type MailboxDelegationLite,
} from '../../domain/authorization.ts';
import {
  calculateUnitCapacityAndRisk,
  type AvailabilityStatus,
} from '../../domain/capacityRisk.ts';
import {
  parseQuickCaptureDeterministic,
  type QuickCaptureAnalysis,
  type QuickCaptureKind,
} from '../../domain/quickCapture.ts';

const OFFICIAL_CMP_MAILBOXES: { email: string; displayName: string; unitSlug: string | null }[] = [
  { email: 'efe.ozkan@cagdasmuzik.com', displayName: 'Kurucu / Genel Sanat Yönetmeni (Efe Özkan)', unitSlug: null },
  { email: 'pinar.azizoglu@cagdasmuzik.com', displayName: 'Genel Sekreterlik (Pınar Azizoğlu)', unitSlug: null },
  { email: 'etkinlik@cagdasmuzik.com', displayName: 'Etkinlik Yönetimi Koordinatörlüğü', unitSlug: 'etkinlik-yonetimi' },
  { email: 'ik@cagdasmuzik.com', displayName: 'İnsan Kaynakları Koordinatörlüğü', unitSlug: 'insan-kaynaklari' },
  { email: 'iletisim@cagdasmuzik.com', displayName: 'Kurumsal İletişim Koordinatörlüğü', unitSlug: 'kurumsal-iletisim' },
  { email: 'sanat@cagdasmuzik.com', displayName: 'Sanat Yönetimi Koordinatörlüğü', unitSlug: 'sanat' },
  { email: 'proje@cagdasmuzik.com', displayName: 'Proje Yönetimi Koordinatörlüğü', unitSlug: 'proje-yonetimi' },
];

const CANVAS_BLOCK_KEYS = [
  'key_partners',
  'key_activities',
  'key_resources',
  'value_propositions',
  'customer_relationships',
  'channels',
  'customer_segments',
  'cost_structure',
  'revenue_streams',
] as const;

async function getUserEntityMemberships(userId: number): Promise<EntityMembershipLite[]> {
  const rows = await dbClient.query<{ entitySlug: string; roleKey: string; status: string }>(
    `SELECT e.slug AS entitySlug, em.role_key AS roleKey, em.status
     FROM entity_memberships em
     JOIN entities e ON e.id = em.entity_id
     WHERE em.user_id = ?`,
    [userId],
  );
  return rows;
}

async function getUserActiveDelegations(userId: number): Promise<MailboxDelegationLite[]> {
  const rows = await dbClient.query<{
    mailboxEmail: string;
    delegateUserId: number;
    canRead: number;
    canDraft: number;
    canSend: number;
    isActive: number;
  }>(
    `SELECT mailbox_email AS mailboxEmail, delegate_user_id AS delegateUserId,
            can_read AS canRead, can_draft AS canDraft, can_send AS canSend, is_active AS isActive
     FROM mailbox_delegations
     WHERE delegate_user_id = ? AND is_active = 1`,
    [userId],
  );
  return rows.map((r) => ({
    mailboxEmail: r.mailboxEmail,
    delegateUserId: Number(r.delegateUserId),
    canRead: Boolean(r.canRead),
    canDraft: Boolean(r.canDraft),
    canSend: Boolean(r.canSend),
    isActive: Boolean(r.isActive),
  }));
}

async function getOwnUnitMailboxEmails(req: AuthedRequest): Promise<string[]> {
  const unitIds = Array.from(getUserUnitIds(req.user!.id, req.authz!.snapshot));
  if (unitIds.length === 0) return [];
  const placeholders = unitIds.map(() => '?').join(', ');
  const rows = await dbClient.query<{ officialEmail: string; slug: string }>(
    `SELECT official_email AS officialEmail, slug FROM units WHERE id IN (${placeholders})`,
    unitIds,
  );
  const emails = new Set<string>();
  for (const r of rows) {
    if (r.officialEmail) emails.add(r.officialEmail.trim().toLowerCase());
    const official = OFFICIAL_CMP_MAILBOXES.find((m) => m.unitSlug && r.slug.includes(m.unitSlug));
    if (official) emails.add(official.email.toLowerCase());
  }
  return Array.from(emails);
}

function slugifyEntity(input: string): string {
  return input
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

async function analyzeQuickCaptureWithGemini(
  rawText: string,
  fallback: QuickCaptureAnalysis,
  units: { id: number; slug: string; name: string }[],
  people: { id: number; fullName: string }[],
): Promise<QuickCaptureAnalysis> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return fallback;

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const unitHint = units.map((u) => `${u.id}:${u.slug} (${u.name})`).join(', ');
    const peopleHint = people.slice(0, 40).map((p) => `${p.id}:${p.fullName}`).join(', ');
    const prompt = [
      'CMP OS kurumsal hızlı yakalama metnini sınıflandır ve yalnızca geçerli JSON döndür.',
      'ÖNEMLİ KURAL: Kurucu / Genel Sanat Yönetmeni Pınar veya Genel Sekreterlik üzerinden yönlendirme, takip veya koordinasyon talimatı veriyorsa detectedKind mutlaka "directive" olmalıdır.',
      `Birimler: ${unitHint || 'yok'}`,
      `Kişiler: ${peopleHint || 'yok'}`,
      `Varlıklar: cmp, parantez, sanatsahnede, oyunekipman`,
      `Türler: directive, task, note, idea, reminder, event, meeting, decision_proposal`,
      `Öncelikler: low, normal, high, critical`,
      `Metin: "${rawText}"`,
      'JSON şeması: {"detectedKind":string,"title":string,"entitySlug":string,"suggestedUnitId":number|null,"suggestedAssigneeId":number|null,"relatedPersonName":string,"dueDate":"YYYY-MM-DD"|"" ,"priority":string,"expectedOutput":string,"needsClarification":boolean,"clarificationQuestion":string|null,"confidence":number}',
    ].join('\n');

    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: { responseMimeType: 'application/json' },
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('quick_capture_timeout')), 6000)),
    ]);
    const text = (response.text || '').trim();
    const parsed = safeJsonParse<Record<string, any>>(text, {});
    const validKinds = new Set<QuickCaptureKind>([
      'directive',
      'task',
      'note',
      'idea',
      'reminder',
      'event',
      'meeting',
      'decision_proposal',
    ]);
    const validPriorities = new Set(['low', 'normal', 'high', 'critical']);
    const aiKind = validKinds.has(parsed.detectedKind) ? (parsed.detectedKind as QuickCaptureKind) : fallback.detectedKind;
    const detectedKind: QuickCaptureKind =
      fallback.routeToSgDesk && fallback.detectedKind === 'directive' ? 'directive' : aiKind;
    const suggestedUnitId =
      typeof parsed.suggestedUnitId === 'number' && units.some((u) => u.id === parsed.suggestedUnitId)
        ? parsed.suggestedUnitId
        : fallback.suggestedUnitId;
    const suggestedUnitName = units.find((u) => u.id === suggestedUnitId)?.name ?? fallback.suggestedUnitName;
    const suggestedAssigneeId =
      typeof parsed.suggestedAssigneeId === 'number' && people.some((p) => p.id === parsed.suggestedAssigneeId)
        ? parsed.suggestedAssigneeId
        : fallback.suggestedAssigneeId;

    return {
      ...fallback,
      detectedKind,
      title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim().slice(0, 140) : fallback.title,
      entitySlug: typeof parsed.entitySlug === 'string' && parsed.entitySlug.trim() ? parsed.entitySlug.trim() : fallback.entitySlug,
      suggestedUnitId,
      suggestedUnitName,
      suggestedAssigneeId,
      relatedPersonName: typeof parsed.relatedPersonName === 'string' ? parsed.relatedPersonName.trim() : fallback.relatedPersonName,
      dueDate: typeof parsed.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.dueDate) ? parsed.dueDate : fallback.dueDate,
      priority: validPriorities.has(parsed.priority) ? parsed.priority : fallback.priority,
      expectedOutput: typeof parsed.expectedOutput === 'string' ? parsed.expectedOutput.trim() : fallback.expectedOutput,
      needsClarification: typeof parsed.needsClarification === 'boolean' ? parsed.needsClarification : fallback.needsClarification,
      clarificationQuestion:
        typeof parsed.clarificationQuestion === 'string' ? parsed.clarificationQuestion.trim() : fallback.clarificationQuestion,
      confidence: typeof parsed.confidence === 'number' ? Math.min(1, Math.max(0, parsed.confidence)) : 0.82,
      source: 'gemini',
    };
  } catch {
    return fallback;
  }
}

export function createV4EcosystemRouter(): Router {
  const router = createAsyncRouter();

  // ---------------------------------------------------------------------------
  // 1. MULTI-ENTITY REGISTRY, ORG MAP & INTER-ENTITY TRACEABLE RECORDS
  // ---------------------------------------------------------------------------
  router.get('/v4/entities', requireAuth, async (req: AuthedRequest, res) => {
    const memberships = await getUserEntityMemberships(req.user!.id);
    const allEntities = await dbClient.query<any>(
      `SELECT id, slug, name, entity_type AS entityType, legal_status AS legalStatus,
              description, vision, problem_statement AS problemStatement,
              solution_statement AS solutionStatement, stage, is_active AS isActive,
              metadata_json AS metadataJson, created_at AS createdAt
       FROM entities
       WHERE is_active = 1
       ORDER BY id ASC`,
    );

    const visible = allEntities
      .filter((e) => {
        if (e.slug === 'cmp') return true;
        if (e.slug === 'parantez') return canAccessParantez(req.user!, memberships);
        if (e.entityType === 'venture') return canAccessVenture(req.user!, e.slug, memberships);
        return isExecutive(req.user!);
      })
      .map((e) => ({
        ...e,
        isActive: Boolean(e.isActive),
        metadata: safeJsonParse<Record<string, any>>(e.metadataJson, {}),
        userRoles: memberships.filter((m) => m.entitySlug === e.slug && m.status === 'active').map((m) => m.roleKey),
      }));

    res.json({
      entities: visible,
      memberships,
      access: {
        canAccessParantez: canAccessParantez(req.user!, memberships),
        canManageParantez: canManageParantez(req.user!, memberships),
        canAccessSgDesk: canAccessSgDesk(req.user!),
        canAccessParantezLegal: canAccessLegalScope(req.user!, 'parantez_legal', memberships),
        canAccessCmpLegal: canAccessLegalScope(req.user!, 'cmp_legal', memberships),
        canCreateVenture: req.user!.globalRole === 'general_artistic_director' || req.user!.globalRole === 'secretary_general',
      },
    });
  });

  router.post('/v4/entities', requireAuth, async (req: AuthedRequest, res) => {
    if (!isExecutive(req.user!)) {
      return res.status(403).json({ error: 'Yeni girişim veya yapı oluşturma yetkisi yalnızca Kurucu ve Genel Sekreterliğe aittir.' });
    }
    const { name, slug, entityType, legalStatus, description, vision, problemStatement, solutionStatement, stage } = req.body ?? {};
    const cleanName = String(name || '').trim();
    if (!cleanName || cleanName.length < 2) {
      return res.status(400).json({ error: 'Yapı / girişim adı en az 2 karakter olmalıdır.' });
    }
    const cleanSlug = slugifyEntity(String(slug || cleanName));
    if (!cleanSlug) return res.status(400).json({ error: 'Geçerli bir kısa kod (slug) oluşturulamadı.' });

    const existing = await dbClient.get<{ id: number }>('SELECT id FROM entities WHERE slug = ?', [cleanSlug]);
    if (existing) {
      return res.status(409).json({ error: `"${cleanSlug}" kodlu yapı zaten mevcut.` });
    }

    const typeVal = ['venture', 'association', 'platform'].includes(entityType) ? entityType : 'venture';
    const legalVal = ['active', 'pre_incorporation', 'incorporating', 'incorporated'].includes(legalStatus)
      ? legalStatus
      : 'pre_incorporation';

    const ins = await dbClient.run(
      `INSERT INTO entities (slug, name, entity_type, legal_status, description, vision, problem_statement, solution_statement, stage, is_active, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      [
        cleanSlug,
        cleanName,
        typeVal,
        legalVal,
        String(description || '').trim(),
        String(vision || '').trim(),
        String(problemStatement || '').trim(),
        String(solutionStatement || '').trim(),
        String(stage || 'fikir').trim(),
        req.user!.id,
      ],
    );
    const entityId = Number(ins.lastInsertRowid);

    // Assign creator: Founder gets 'founder'; SG gets 'lead' (never founder)
    const creatorRole = req.user!.globalRole === 'general_artistic_director' ? 'founder' : 'lead';
    const creatorTitle = req.user!.globalRole === 'general_artistic_director' ? 'Kurucu' : 'Girişim Lideri';
    await dbClient.run(
      `INSERT INTO entity_memberships (entity_id, user_id, role_key, title, status, created_by)
       VALUES (?, ?, ?, ?, 'active', ?)`,
      [entityId, req.user!.id, creatorRole, creatorTitle, req.user!.id],
    );

    await writeAuditLogAsync(req.user!, 'entity_created', 'entity', entityId, { slug: cleanSlug, name: cleanName, typeVal });
    res.status(201).json({ id: entityId, slug: cleanSlug, name: cleanName });
  });

  router.patch('/v4/entities/:slug', requireAuth, async (req: AuthedRequest, res) => {
    const slug = String(req.params.slug || '').trim();
    const entity = await dbClient.get<any>('SELECT * FROM entities WHERE slug = ?', [slug]);
    if (!entity) return res.status(404).json({ error: 'Yapı bulunamadı.' });
    const memberships = await getUserEntityMemberships(req.user!.id);
    const allowed =
      slug === 'parantez'
        ? canManageParantez(req.user!, memberships)
        : entity.entity_type === 'venture'
          ? canManageVenture(req.user!, slug, memberships)
          : isExecutive(req.user!);
    if (!allowed) return res.status(403).json({ error: 'Bu yapıyı güncelleme yetkiniz bulunmamaktadır.' });

    const { name, legalStatus, description, vision, problemStatement, solutionStatement, stage } = req.body ?? {};
    await dbClient.run(
      `UPDATE entities
       SET name = COALESCE(?, name),
           legal_status = COALESCE(?, legal_status),
           description = COALESCE(?, description),
           vision = COALESCE(?, vision),
           problem_statement = COALESCE(?, problem_statement),
           solution_statement = COALESCE(?, solution_statement),
           stage = COALESCE(?, stage)
       WHERE id = ?`,
      [
        name ? String(name).trim() : null,
        legalStatus && ['active', 'pre_incorporation', 'incorporating', 'incorporated'].includes(legalStatus)
          ? legalStatus
          : null,
        description !== undefined ? String(description) : null,
        vision !== undefined ? String(vision) : null,
        problemStatement !== undefined ? String(problemStatement) : null,
        solutionStatement !== undefined ? String(solutionStatement) : null,
        stage !== undefined ? String(stage).trim() : null,
        entity.id,
      ],
    );
    await writeAuditLogAsync(req.user!, 'entity_updated', 'entity', entity.id, { slug });
    res.json({ ok: true });
  });

  router.post('/v4/entities/:slug/memberships', requireAuth, async (req: AuthedRequest, res) => {
    const slug = String(req.params.slug || '').trim();
    const entity = await dbClient.get<{ id: number; entity_type: string }>('SELECT id, entity_type FROM entities WHERE slug = ?', [slug]);
    if (!entity) return res.status(404).json({ error: 'Yapı bulunamadı.' });
    const actorMemberships = await getUserEntityMemberships(req.user!.id);
    const canManage =
      slug === 'parantez'
        ? canManageParantez(req.user!, actorMemberships)
        : entity.entity_type === 'venture'
          ? canManageVenture(req.user!, slug, actorMemberships)
          : isExecutive(req.user!);
    if (!canManage) {
      return res.status(403).json({ error: 'Bu yapıda üyelik/rol atama yetkiniz bulunmamaktadır.' });
    }

    const { userId, roleKey, title, organKey } = req.body ?? {};
    const targetUserId = Number(userId);
    const cleanRole = String(roleKey || '').trim();
    if (!Number.isFinite(targetUserId) || !cleanRole) {
      return res.status(400).json({ error: 'Kullanıcı ve rol seçimi zorunludur.' });
    }

    if (entity.entity_type === 'venture') {
      const roleCheck = canAssignVentureRole(req.user!, cleanRole, slug, actorMemberships);
      if (!roleCheck.allowed) {
        return res.status(403).json({ error: roleCheck.reason });
      }
    } else if (cleanRole === 'founder' && req.user!.globalRole !== 'general_artistic_director') {
      return res.status(403).json({ error: 'Kurucu rolü yalnızca Kurucu tarafından atanabilir.' });
    }

    const existing = await dbClient.get<{ id: number }>(
      'SELECT id FROM entity_memberships WHERE entity_id = ? AND user_id = ? AND role_key = ?',
      [entity.id, targetUserId, cleanRole],
    );
    if (existing) {
      const nextStatus = req.body?.status === 'inactive' ? 'inactive' : 'active';
      await dbClient.run(
        `UPDATE entity_memberships SET status = ?, title = COALESCE(NULLIF(?, ''), title), organ_key = COALESCE(NULLIF(?, ''), organ_key) WHERE id = ?`,
        [nextStatus, String(title || '').trim(), String(organKey || '').trim(), existing.id],
      );
      await writeAuditLogAsync(req.user!, 'entity_membership_updated', 'entity_membership', existing.id, { slug, targetUserId, cleanRole, status: nextStatus });
      return res.json({ id: existing.id, updated: true, status: nextStatus });
    }

    const ins = await dbClient.run(
      `INSERT INTO entity_memberships (entity_id, user_id, role_key, title, organ_key, status, joined_at, created_by)
       VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
      [
        entity.id,
        targetUserId,
        cleanRole,
        String(title || '').trim(),
        String(organKey || '').trim(),
        new Date().toISOString().slice(0, 10),
        req.user!.id,
      ],
    );
    await writeAuditLogAsync(req.user!, 'entity_membership_added', 'entity_membership', Number(ins.lastInsertRowid), {
      slug,
      targetUserId,
      cleanRole,
    });
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.delete('/v4/entities/:slug/memberships/:membershipId', requireAuth, async (req: AuthedRequest, res) => {
    const slug = String(req.params.slug || '').trim();
    const entity = await dbClient.get<{ id: number; entity_type: string }>('SELECT id, entity_type FROM entities WHERE slug = ?', [slug]);
    if (!entity) return res.status(404).json({ error: 'Yapı bulunamadı.' });
    const actorMemberships = await getUserEntityMemberships(req.user!.id);
    const canManage =
      slug === 'parantez'
        ? canManageParantez(req.user!, actorMemberships)
        : entity.entity_type === 'venture'
          ? canManageVenture(req.user!, slug, actorMemberships)
          : isExecutive(req.user!);
    if (!canManage) return res.status(403).json({ error: 'Üyelik kaldırma yetkiniz bulunmamaktadır.' });

    const id = Number(req.params.membershipId);
    await dbClient.run('DELETE FROM entity_memberships WHERE id = ? AND entity_id = ?', [id, entity.id]);
    await writeAuditLogAsync(req.user!, 'entity_membership_removed', 'entity_membership', id, { slug });
    res.json({ ok: true });
  });

  router.get('/v4/entities/:slug/org-map', requireAuth, async (req: AuthedRequest, res) => {
    const slug = String(req.params.slug || '').trim();
    const memberships = await getUserEntityMemberships(req.user!.id);
    const entity = await dbClient.get<any>(
      'SELECT id, slug, name, entity_type AS entityType, legal_status AS legalStatus, stage FROM entities WHERE slug = ?',
      [slug],
    );
    if (!entity) return res.status(404).json({ error: 'Yapı bulunamadı.' });

    if (slug === 'parantez' && !canAccessParantez(req.user!, memberships)) {
      return res.status(403).json({ error: 'Parantez Derneği organizasyon haritasına erişim yetkiniz yok.' });
    }
    if (entity.entityType === 'venture' && !canAccessVenture(req.user!, slug, memberships)) {
      return res.status(403).json({ error: 'Bu girişimin organizasyon haritasına erişim yetkiniz yok.' });
    }

    if (slug === 'cmp') {
      const units = await dbClient.query<any>(
        `SELECT id, slug, name, official_email AS officialEmail, is_active AS isActive
         FROM units
         WHERE is_active = 1
         ORDER BY id ASC`,
      );
      const users = await dbClient.query<any>(
        `SELECT id, full_name AS fullName, email, title, global_role AS globalRole, phone, linkedin_url AS linkedinUrl
         FROM users
         WHERE is_active = 1
         ORDER BY full_name ASC`,
      );
      const coordinators = await dbClient.query<{ unitId: number; userId: number }>(
        'SELECT unit_id AS unitId, user_id AS userId FROM active_unit_coordinators',
      );
      const responsibles = await dbClient.query<{ unitId: number; userId: number }>(
        'SELECT unit_id AS unitId, user_id AS userId FROM active_unit_responsibles',
      );
      const unitMembers = await dbClient.query<{ unitId: number; userId: number }>(
        'SELECT unit_id AS unitId, user_id AS userId FROM unit_memberships WHERE is_active = 1',
      );
      const userById = new Map(users.map((u) => [Number(u.id), u]));
      const executives = users.filter(
        (u) => u.globalRole === 'general_artistic_director' || u.globalRole === 'secretary_general',
      );
      const advisoryBoard = users.filter((u) => u.globalRole === 'advisory_board');

      const unitNodes = units.map((u) => {
        const coords = coordinators.filter((c) => Number(c.unitId) === Number(u.id)).map((c) => userById.get(Number(c.userId))).filter(Boolean);
        const resps = responsibles.filter((r) => Number(r.unitId) === Number(u.id)).map((r) => userById.get(Number(r.userId))).filter(Boolean);
        const mems = unitMembers.filter((m) => Number(m.unitId) === Number(u.id)).map((m) => userById.get(Number(m.userId))).filter(Boolean);
        return {
          id: Number(u.id),
          slug: u.slug,
          name: u.name,
          officialEmail: u.officialEmail,
          coordinators: coords,
          responsibles: resps,
          members: mems,
        };
      });

      return res.json({ entity, executives, advisoryBoard, unitNodes, entityMembers: [] });
    }

    const entityMembers = await dbClient.query<any>(
      `SELECT em.id, em.user_id AS userId, em.role_key AS roleKey, em.title, em.organ_key AS organKey, em.status,
              u.full_name AS fullName, u.email, u.phone, u.linkedin_url AS linkedinUrl
       FROM entity_memberships em
       JOIN users u ON u.id = em.user_id
       WHERE em.entity_id = ? AND em.status = 'active'
       ORDER BY em.id ASC`,
      [entity.id],
    );
    const parantezMembers =
      slug === 'parantez'
        ? await dbClient.query<any>(
            `SELECT id, full_name AS fullName, email, phone, member_type AS memberType, organ_role AS organRole
             FROM parantez_members ORDER BY id ASC`,
          )
        : [];
    return res.json({ entity, executives: [], advisoryBoard: [], unitNodes: [], entityMembers, parantezMembers });
  });

  router.get('/v4/inter-entity-records', requireAuth, async (req: AuthedRequest, res) => {
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!isExecutive(req.user!) && !canAccessParantez(req.user!, memberships)) {
      return res.status(403).json({ error: 'Yapılar arası transfer ve destek kayıtlarına erişim yetkiniz bulunmamaktadır.' });
    }
    const rows = await dbClient.query<any>(
      `SELECT r.id, r.source_entity_id AS sourceEntityId, se.slug AS sourceSlug, se.name AS sourceName,
              r.target_entity_id AS targetEntityId, te.slug AS targetSlug, te.name AS targetName,
              r.record_type AS recordType, r.title, r.description, r.amount, r.currency,
              r.record_date AS recordDate, r.status, r.reference_no AS referenceNo, r.created_at AS createdAt
       FROM inter_entity_records r
       JOIN entities se ON se.id = r.source_entity_id
       JOIN entities te ON te.id = r.target_entity_id
       ORDER BY r.id DESC`,
    );
    res.json({ records: rows });
  });

  router.post('/v4/inter-entity-records', requireAuth, async (req: AuthedRequest, res) => {
    if (!isExecutive(req.user!)) {
      return res.status(403).json({ error: 'Yapılar arası resmi destek/transfer kaydı yalnızca Kurucu ve Genel Sekreterlik tarafından oluşturulabilir.' });
    }
    const { sourceSlug, targetSlug, recordType, title, description, amount, currency, recordDate, status, referenceNo } = req.body ?? {};
    const src = await dbClient.get<{ id: number }>('SELECT id FROM entities WHERE slug = ?', [String(sourceSlug || 'cmp')]);
    const tgt = await dbClient.get<{ id: number }>('SELECT id FROM entities WHERE slug = ?', [String(targetSlug || 'parantez')]);
    if (!src || !tgt) return res.status(400).json({ error: 'Kaynak ve hedef yapı seçimi geçersiz.' });
    if (!String(title || '').trim()) return res.status(400).json({ error: 'Kayıt başlığı zorunludur.' });

    const validTypes = ['founding_support', 'donation', 'in_kind', 'service_agreement', 'joint_project', 'resource_sharing'];
    const rType = validTypes.includes(recordType) ? recordType : 'founding_support';
    const rStatus = ['planned', 'approved', 'completed', 'cancelled'].includes(status) ? status : 'planned';

    const ins = await dbClient.run(
      `INSERT INTO inter_entity_records (source_entity_id, target_entity_id, record_type, title, description, amount, currency, record_date, status, reference_no, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        src.id,
        tgt.id,
        rType,
        String(title).trim(),
        String(description || '').trim(),
        Number(amount || 0),
        String(currency || 'TRY').trim().toUpperCase(),
        String(recordDate || new Date().toISOString().slice(0, 10)).trim(),
        rStatus,
        String(referenceNo || '').trim(),
        req.user!.id,
      ],
    );
    await writeAuditLogAsync(req.user!, 'inter_entity_record_created', 'inter_entity_record', Number(ins.lastInsertRowid), {
      sourceSlug,
      targetSlug,
      rType,
      amount: Number(amount || 0),
    });
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  // ---------------------------------------------------------------------------
  // 2. PARANTEZ DERNEĞİ WORKSPACE (Strictly Isolated from CMP Finances & Volunteers)
  // ---------------------------------------------------------------------------
  router.get('/v4/parantez/overview', requireAuth, async (req: AuthedRequest, res) => {
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!canAccessParantez(req.user!, memberships)) {
      return res.status(403).json({ error: 'Parantez Derneği çalışma alanına erişim yetkiniz bulunmamaktadır.' });
    }
    const entity = await dbClient.get<any>(
      `SELECT id, slug, name, entity_type AS entityType, legal_status AS legalStatus, description, vision, stage
       FROM entities WHERE slug = 'parantez'`,
    );
    const foundingItems = await dbClient.query<any>(
      `SELECT id, category, title, description, status, owner_name AS ownerName, due_date AS dueDate,
              document_url AS documentUrl, legal_note AS legalNote, sort_order AS sortOrder, updated_at AS updatedAt
       FROM parantez_founding_items ORDER BY sort_order ASC, id ASC`,
    );
    const members = await dbClient.query<any>(
      `SELECT id, user_id AS userId, full_name AS fullName, email, phone, member_type AS memberType,
              organ_role AS organRole, application_date AS applicationDate, decision_date AS decisionDate,
              decision_no AS decisionNo, notes, created_at AS createdAt
       FROM parantez_members ORDER BY id DESC`,
    );
    const meetings = await dbClient.query<any>(
      `SELECT id, organ_type AS organType, title, meeting_date AS meetingDate, status,
              agenda_text AS agendaText, minutes_text AS minutesText,
              decisions_json AS decisionsJson, attendees_json AS attendeesJson, created_at AS createdAt
       FROM parantez_organs_meetings ORDER BY meeting_date DESC, id DESC`,
    );
    const bylaws = await dbClient.query<any>(
      `SELECT id, version_label AS versionLabel, status, summary, content_text AS contentText,
              legal_review_notes AS legalReviewNotes, document_url AS documentUrl, updated_at AS updatedAt
       FROM parantez_bylaw_versions ORDER BY id DESC`,
    );
    const finances = await dbClient.query<any>(
      `SELECT id, entry_type AS entryType, category, title, amount, currency, entry_date AS entryDate,
              counterparty, inter_entity_record_id AS interEntityRecordId, receipt_ref AS receiptRef, notes
       FROM parantez_finances ORDER BY entry_date DESC, id DESC`,
    );
    const interEntityTransfers = entity
      ? await dbClient.query<any>(
          `SELECT r.id, se.name AS sourceName, te.name AS targetName, r.record_type AS recordType,
                  r.title, r.amount, r.currency, r.record_date AS recordDate, r.status, r.reference_no AS referenceNo
           FROM inter_entity_records r
           JOIN entities se ON se.id = r.source_entity_id
           JOIN entities te ON te.id = r.target_entity_id
           WHERE r.source_entity_id = ? OR r.target_entity_id = ?
           ORDER BY r.id DESC`,
          [entity.id, entity.id],
        )
      : [];

    const totalInflow = finances
      .filter((f) => ['income', 'dues', 'donation', 'founding_support'].includes(f.entryType))
      .reduce((acc, f) => acc + Number(f.amount || 0), 0);
    const totalExpense = finances
      .filter((f) => f.entryType === 'expense')
      .reduce((acc, f) => acc + Number(f.amount || 0), 0);

    res.json({
      entity,
      canManage: canManageParantez(req.user!, memberships),
      disclaimer:
        'Bu çalışma alanı dernek kuruluş hazırlığı ve idari takip amaçlıdır; hukuki danışmanlık veya resmi tescil yerine geçmez.',
      foundingItems,
      members,
      meetings: meetings.map((m) => ({
        ...m,
        decisions: safeJsonParse<string[]>(m.decisionsJson, []),
        attendees: safeJsonParse<string[]>(m.attendeesJson, []),
      })),
      bylaws,
      finances,
      financeSummary: {
        totalInflow,
        totalExpense,
        netBalance: totalInflow - totalExpense,
        isolatedFromCmp: true,
      },
      interEntityTransfers,
    });
  });

  router.post('/v4/parantez/founding-items', requireAuth, async (req: AuthedRequest, res) => {
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!canManageParantez(req.user!, memberships)) {
      return res.status(403).json({ error: 'Parantez kuruluş maddesi ekleme yetkiniz yok.' });
    }
    const { category, title, description, status, ownerName, dueDate, documentUrl, legalNote } = req.body ?? {};
    if (!String(title || '').trim()) return res.status(400).json({ error: 'Madde başlığı zorunludur.' });
    const cat = ['document', 'legal_review', 'official_filing', 'founder_prep', 'governance'].includes(category)
      ? category
      : 'document';
    const st = ['pending', 'in_progress', 'review', 'completed', 'blocked'].includes(status) ? status : 'pending';
    const ins = await dbClient.run(
      `INSERT INTO parantez_founding_items (category, title, description, status, owner_name, due_date, document_url, legal_note, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        cat,
        String(title).trim(),
        String(description || '').trim(),
        st,
        String(ownerName || '').trim(),
        String(dueDate || '').trim(),
        String(documentUrl || '').trim(),
        String(legalNote || '').trim(),
        req.user!.id,
      ],
    );
    await writeAuditLogAsync(req.user!, 'parantez_founding_item_created', 'parantez_founding_item', Number(ins.lastInsertRowid), { title });
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.patch('/v4/parantez/founding-items/:id', requireAuth, async (req: AuthedRequest, res) => {
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!canManageParantez(req.user!, memberships)) {
      return res.status(403).json({ error: 'Parantez kuruluş maddesini güncelleme yetkiniz yok.' });
    }
    const id = Number(req.params.id);
    const { status, ownerName, dueDate, legalNote, documentUrl } = req.body ?? {};
    await dbClient.run(
      `UPDATE parantez_founding_items
       SET status = COALESCE(?, status),
           owner_name = COALESCE(?, owner_name),
           due_date = COALESCE(?, due_date),
           legal_note = COALESCE(?, legal_note),
           document_url = COALESCE(?, document_url)
       WHERE id = ?`,
      [
        status && ['pending', 'in_progress', 'review', 'completed', 'blocked'].includes(status) ? status : null,
        ownerName !== undefined ? String(ownerName).trim() : null,
        dueDate !== undefined ? String(dueDate).trim() : null,
        legalNote !== undefined ? String(legalNote).trim() : null,
        documentUrl !== undefined ? String(documentUrl).trim() : null,
        id,
      ],
    );
    res.json({ ok: true });
  });

  router.post('/v4/parantez/members', requireAuth, async (req: AuthedRequest, res) => {
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!canManageParantez(req.user!, memberships)) {
      return res.status(403).json({ error: 'Parantez Derneği üye kaydı ekleme yetkiniz yok.' });
    }
    const { fullName, email, phone, memberType, organRole, applicationDate, decisionDate, decisionNo, notes, userId } = req.body ?? {};
    if (!String(fullName || '').trim()) return res.status(400).json({ error: 'Üye adı soyadı zorunludur.' });
    const mType = ['candidate', 'founding', 'active', 'resigned'].includes(memberType) ? memberType : 'candidate';
    const ins = await dbClient.run(
      `INSERT INTO parantez_members (user_id, full_name, email, phone, member_type, organ_role, application_date, decision_date, decision_no, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId ? Number(userId) : null,
        String(fullName).trim(),
        String(email || '').trim(),
        String(phone || '').trim(),
        mType,
        String(organRole || '').trim(),
        String(applicationDate || new Date().toISOString().slice(0, 10)).trim(),
        String(decisionDate || '').trim(),
        String(decisionNo || '').trim(),
        String(notes || '').trim(),
        req.user!.id,
      ],
    );
    await writeAuditLogAsync(req.user!, 'parantez_member_created', 'parantez_member', Number(ins.lastInsertRowid), { fullName, mType });
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.post('/v4/parantez/meetings', requireAuth, async (req: AuthedRequest, res) => {
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!canManageParantez(req.user!, memberships)) {
      return res.status(403).json({ error: 'Dernek organ toplantısı ekleme yetkiniz yok.' });
    }
    const { organType, title, meetingDate, status, agendaText, minutesText, decisions, attendees } = req.body ?? {};
    if (!String(title || '').trim()) return res.status(400).json({ error: 'Toplantı başlığı zorunludur.' });
    const oType = ['genel_kurul', 'yonetim_kurulu', 'denetim_kurulu', 'komisyon'].includes(organType)
      ? organType
      : 'yonetim_kurulu';
    const st = ['planned', 'completed', 'cancelled'].includes(status) ? status : 'planned';
    const ins = await dbClient.run(
      `INSERT INTO parantez_organs_meetings (organ_type, title, meeting_date, status, agenda_text, minutes_text, decisions_json, attendees_json, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        oType,
        String(title).trim(),
        String(meetingDate || '').trim(),
        st,
        String(agendaText || '').trim(),
        String(minutesText || '').trim(),
        JSON.stringify(Array.isArray(decisions) ? decisions : []),
        JSON.stringify(Array.isArray(attendees) ? attendees : []),
        req.user!.id,
      ],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.post('/v4/parantez/bylaws', requireAuth, async (req: AuthedRequest, res) => {
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!canManageParantez(req.user!, memberships)) {
      return res.status(403).json({ error: 'Tüzük sürümü ekleme yetkiniz yok.' });
    }
    const { versionLabel, status, summary, contentText, legalReviewNotes, documentUrl } = req.body ?? {};
    if (!String(versionLabel || '').trim()) return res.status(400).json({ error: 'Sürüm etiketi zorunludur (örn. v0.1 Taslak).' });
    const st = ['draft', 'legal_review', 'approved', 'filed'].includes(status) ? status : 'draft';
    const ins = await dbClient.run(
      `INSERT INTO parantez_bylaw_versions (version_label, status, summary, content_text, legal_review_notes, document_url, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        String(versionLabel).trim(),
        st,
        String(summary || '').trim(),
        String(contentText || '').trim(),
        String(legalReviewNotes || '').trim(),
        String(documentUrl || '').trim(),
        req.user!.id,
      ],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.post('/v4/parantez/finances', requireAuth, async (req: AuthedRequest, res) => {
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!canManageParantez(req.user!, memberships)) {
      return res.status(403).json({ error: 'Parantez Derneği mali kaydı ekleme yetkiniz yok.' });
    }
    const { entryType, category, title, amount, currency, entryDate, counterparty, interEntityRecordId, receiptRef, notes } = req.body ?? {};
    if (!String(title || '').trim()) return res.status(400).json({ error: 'Mali kayıt açıklaması zorunludur.' });
    const eType = ['income', 'expense', 'dues', 'donation', 'in_kind', 'founding_support'].includes(entryType)
      ? entryType
      : 'income';
    const ins = await dbClient.run(
      `INSERT INTO parantez_finances (entry_type, category, title, amount, currency, entry_date, counterparty, inter_entity_record_id, receipt_ref, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        eType,
        String(category || '').trim(),
        String(title).trim(),
        Number(amount || 0),
        String(currency || 'TRY').trim().toUpperCase(),
        String(entryDate || new Date().toISOString().slice(0, 10)).trim(),
        String(counterparty || '').trim(),
        interEntityRecordId ? Number(interEntityRecordId) : null,
        String(receiptRef || '').trim(),
        String(notes || '').trim(),
        req.user!.id,
      ],
    );
    await writeAuditLogAsync(req.user!, 'parantez_finance_created', 'parantez_finance', Number(ins.lastInsertRowid), {
      eType,
      amount: Number(amount || 0),
    });
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  // ---------------------------------------------------------------------------
  // 3. VENTURES HUB (SanatSahnede, OyunEkipman.com & Dynamic Ventures + BMC)
  // ---------------------------------------------------------------------------
  router.get('/v4/ventures/:slug', requireAuth, async (req: AuthedRequest, res) => {
    const slug = String(req.params.slug || '').trim();
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!canAccessVenture(req.user!, slug, memberships)) {
      return res.status(403).json({ error: 'Bu girişim çalışma alanına erişim yetkiniz bulunmamaktadır.' });
    }
    const entity = await dbClient.get<any>(
      `SELECT id, slug, name, entity_type AS entityType, legal_status AS legalStatus,
              description, vision, problem_statement AS problemStatement,
              solution_statement AS solutionStatement, stage
       FROM entities WHERE slug = ? AND entity_type = 'venture'`,
      [slug],
    );
    if (!entity) return res.status(404).json({ error: 'Girişim bulunamadı.' });

    const blockRows = await dbClient.query<{ blockKey: string; cardsJson: any; updatedAt: string }>(
      'SELECT block_key AS blockKey, cards_json AS cardsJson, updated_at AS updatedAt FROM venture_canvas_blocks WHERE entity_id = ?',
      [entity.id],
    );
    const canvas: Record<string, { id: string; text: string; tag?: string }[]> = {};
    for (const key of CANVAS_BLOCK_KEYS) {
      const row = blockRows.find((b) => b.blockKey === key);
      canvas[key] = row ? safeJsonParse(row.cardsJson, []) : [];
    }

    const milestones = await dbClient.query<any>(
      `SELECT id, title, milestone_type AS milestoneType, status, owner_name AS ownerName,
              target_date AS targetDate, details, created_at AS createdAt
       FROM venture_milestones WHERE entity_id = ? ORDER BY target_date ASC, id DESC`,
      [entity.id],
    );
    const investors = await dbClient.query<any>(
      `SELECT id, name, investor_type AS investorType, stage, contact_info AS contactInfo,
              deck_url AS deckUrl, ticket_estimate AS ticketEstimate, notes, created_at AS createdAt
       FROM venture_investors WHERE entity_id = ? ORDER BY id DESC`,
      [entity.id],
    );
    const finances = await dbClient.query<any>(
      `SELECT id, entry_type AS entryType, category, title, amount, currency, entry_date AS entryDate, notes
       FROM venture_finances WHERE entity_id = ? ORDER BY entry_date DESC, id DESC`,
      [entity.id],
    );
    const team = await dbClient.query<any>(
      `SELECT em.id, em.user_id AS userId, em.role_key AS roleKey, em.title, u.full_name AS fullName, u.email
       FROM entity_memberships em
       JOIN users u ON u.id = em.user_id
       WHERE em.entity_id = ? AND em.status = 'active'`,
      [entity.id],
    );

    const totalIn = finances
      .filter((f) => ['revenue', 'grant', 'investment', 'inter_entity'].includes(f.entryType))
      .reduce((acc, f) => acc + Number(f.amount || 0), 0);
    const totalOut = finances
      .filter((f) => f.entryType === 'expense')
      .reduce((acc, f) => acc + Number(f.amount || 0), 0);

    res.json({
      entity,
      canManage: canManageVenture(req.user!, slug, memberships),
      canvas,
      milestones,
      investors,
      finances,
      financeSummary: { totalIn, totalOut, netBalance: totalIn - totalOut, isolatedFromCmp: true },
      team,
    });
  });

  router.put('/v4/ventures/:slug/canvas', requireAuth, async (req: AuthedRequest, res) => {
    const slug = String(req.params.slug || '').trim();
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!canAccessVenture(req.user!, slug, memberships)) {
      return res.status(403).json({ error: 'İş Modeli Kanvasını düzenleme yetkiniz yok.' });
    }
    const entity = await dbClient.get<{ id: number }>(
      "SELECT id FROM entities WHERE slug = ? AND entity_type = 'venture'",
      [slug],
    );
    if (!entity) return res.status(404).json({ error: 'Girişim bulunamadı.' });

    const { blockKey, cards } = req.body ?? {};
    if (!CANVAS_BLOCK_KEYS.includes(blockKey)) {
      return res.status(400).json({ error: 'Geçersiz kanvas bloğu.' });
    }
    const cleanCards = (Array.isArray(cards) ? cards : [])
      .map((c: any) => ({
        id: String(c?.id || crypto.randomBytes(4).toString('hex')),
        text: String(c?.text || '').trim().slice(0, 280),
        tag: c?.tag ? String(c.tag).trim().slice(0, 40) : undefined,
      }))
      .filter((c: any) => c.text.length > 0);

    const existing = await dbClient.get<{ id: number }>(
      'SELECT id FROM venture_canvas_blocks WHERE entity_id = ? AND block_key = ?',
      [entity.id, blockKey],
    );
    if (existing) {
      await dbClient.run(
        'UPDATE venture_canvas_blocks SET cards_json = ?, updated_by = ? WHERE id = ?',
        [JSON.stringify(cleanCards), req.user!.id, existing.id],
      );
    } else {
      await dbClient.run(
        'INSERT INTO venture_canvas_blocks (entity_id, block_key, cards_json, updated_by) VALUES (?, ?, ?, ?)',
        [entity.id, blockKey, JSON.stringify(cleanCards), req.user!.id],
      );
    }
    await writeAuditLogAsync(req.user!, 'venture_canvas_updated', 'venture', entity.id, { slug, blockKey, count: cleanCards.length });
    res.json({ ok: true, blockKey, cards: cleanCards });
  });

  router.post('/v4/ventures/:slug/milestones', requireAuth, async (req: AuthedRequest, res) => {
    const slug = String(req.params.slug || '').trim();
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!canAccessVenture(req.user!, slug, memberships)) return res.status(403).json({ error: 'Erişim yetkiniz yok.' });
    const entity = await dbClient.get<{ id: number }>("SELECT id FROM entities WHERE slug = ? AND entity_type = 'venture'", [slug]);
    if (!entity) return res.status(404).json({ error: 'Girişim bulunamadı.' });

    const { title, milestoneType, status, ownerName, targetDate, details } = req.body ?? {};
    if (!String(title || '').trim()) return res.status(400).json({ error: 'Başlık zorunludur.' });
    const mType = ['roadmap', 'partnership', 'meeting', 'risk', 'decision'].includes(milestoneType) ? milestoneType : 'roadmap';
    const st = ['planned', 'in_progress', 'completed', 'blocked'].includes(status) ? status : 'planned';
    const ins = await dbClient.run(
      `INSERT INTO venture_milestones (entity_id, title, milestone_type, status, owner_name, target_date, details, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [entity.id, String(title).trim(), mType, st, String(ownerName || '').trim(), String(targetDate || '').trim(), String(details || '').trim(), req.user!.id],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.post('/v4/ventures/:slug/investors', requireAuth, async (req: AuthedRequest, res) => {
    const slug = String(req.params.slug || '').trim();
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!canManageVenture(req.user!, slug, memberships)) {
      return res.status(403).json({ error: 'Yatırımcı kaydı ekleme yetkiniz yok.' });
    }
    const entity = await dbClient.get<{ id: number }>("SELECT id FROM entities WHERE slug = ? AND entity_type = 'venture'", [slug]);
    if (!entity) return res.status(404).json({ error: 'Girişim bulunamadı.' });
    const { name, investorType, stage, contactInfo, deckUrl, ticketEstimate, notes } = req.body ?? {};
    if (!String(name || '').trim()) return res.status(400).json({ error: 'Yatırımcı / fon adı zorunludur.' });
    const iType = ['angel', 'vc', 'grant', 'corporate', 'strategic'].includes(investorType) ? investorType : 'angel';
    const st = ['research', 'contacted', 'meeting', 'due_diligence', 'committed', 'passed'].includes(stage) ? stage : 'research';
    const ins = await dbClient.run(
      `INSERT INTO venture_investors (entity_id, name, investor_type, stage, contact_info, deck_url, ticket_estimate, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entity.id,
        String(name).trim(),
        iType,
        st,
        String(contactInfo || '').trim(),
        String(deckUrl || '').trim(),
        String(ticketEstimate || '').trim(),
        String(notes || '').trim(),
        req.user!.id,
      ],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.post('/v4/ventures/:slug/finances', requireAuth, async (req: AuthedRequest, res) => {
    const slug = String(req.params.slug || '').trim();
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!canManageVenture(req.user!, slug, memberships)) {
      return res.status(403).json({ error: 'Girişim mali kaydı ekleme yetkiniz yok.' });
    }
    const entity = await dbClient.get<{ id: number }>("SELECT id FROM entities WHERE slug = ? AND entity_type = 'venture'", [slug]);
    if (!entity) return res.status(404).json({ error: 'Girişim bulunamadı.' });
    const { entryType, category, title, amount, currency, entryDate, notes } = req.body ?? {};
    if (!String(title || '').trim()) return res.status(400).json({ error: 'Açıklama zorunludur.' });
    const eType = ['revenue', 'expense', 'grant', 'investment', 'inter_entity'].includes(entryType) ? entryType : 'expense';
    const ins = await dbClient.run(
      `INSERT INTO venture_finances (entity_id, entry_type, category, title, amount, currency, entry_date, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entity.id,
        eType,
        String(category || '').trim(),
        String(title).trim(),
        Number(amount || 0),
        String(currency || 'TRY').trim().toUpperCase(),
        String(entryDate || new Date().toISOString().slice(0, 10)).trim(),
        String(notes || '').trim(),
        req.user!.id,
      ],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  // ---------------------------------------------------------------------------
  // 4. SCOPED LEGAL COUNSEL WORKSPACES (Strict Cross-Counsel Isolation)
  // ---------------------------------------------------------------------------
  router.get('/v4/legal/:scope', requireAuth, async (req: AuthedRequest, res) => {
    const scope = String(req.params.scope || '').trim() as LegalScope;
    if (scope !== 'parantez_legal' && scope !== 'cmp_legal') {
      return res.status(400).json({ error: 'Geçersiz hukuki çalışma alanı kapsamı.' });
    }
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!canAccessLegalScope(req.user!, scope, memberships)) {
      return res.status(403).json({
        error: 'Bu hukuki danışmanlık alanına erişim yetkiniz bulunmamaktadır. Her hukuk danışmanı yalnızca yetkilendirildiği yapının dosyalarını görebilir.',
      });
    }

    const cases = await dbClient.query<any>(
      `SELECT id, legal_scope AS legalScope, entity_id AS entityId, category, title, status, priority,
              counsel_notes AS counselNotes, client_notes AS clientNotes, document_url AS documentUrl,
              due_date AS dueDate, assigned_user_id AS assignedUserId, created_at AS createdAt, updated_at AS updatedAt
       FROM legal_cases
       WHERE legal_scope = ?
       ORDER BY id DESC`,
      [scope],
    );
    await writeAuditLogAsync(req.user!, 'legal_workspace_viewed', 'legal_scope', scope, { count: cases.length });
    res.json({
      scope,
      scopeLabel: scope === 'parantez_legal' ? 'Parantez Derneği Hukuk Alanı' : 'CMP Hukuk Alanı',
      disclaimer:
        'CMP OS hukuki süreç ve belge takip ortamıdır; resmi hukuki mütalaa yerine geçmez. Tüm hukuki değerlendirmeler yetkili avukat incelemesiyle yürütülür.',
      cases,
    });
  });

  router.post('/v4/legal/:scope/cases', requireAuth, async (req: AuthedRequest, res) => {
    const scope = String(req.params.scope || '').trim() as LegalScope;
    if (scope !== 'parantez_legal' && scope !== 'cmp_legal') {
      return res.status(400).json({ error: 'Geçersiz hukuki kapsam.' });
    }
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!canAccessLegalScope(req.user!, scope, memberships)) {
      return res.status(403).json({ error: 'Bu hukuki alana dosya ekleme yetkiniz bulunmamaktadır.' });
    }
    const { category, title, status, priority, counselNotes, clientNotes, documentUrl, dueDate } = req.body ?? {};
    if (!String(title || '').trim()) return res.status(400).json({ error: 'Dosya / inceleme başlığı zorunludur.' });
    const entitySlug = scope === 'parantez_legal' ? 'parantez' : 'cmp';
    const entity = await dbClient.get<{ id: number }>('SELECT id FROM entities WHERE slug = ?', [entitySlug]);
    const validCats = ['founding', 'bylaws', 'contract', 'partnership', 'artist_agreement', 'event_permit', 'ip_rights', 'compliance', 'general'];
    const cat = validCats.includes(category) ? category : 'general';
    const st = ['open', 'in_review', 'awaiting_info', 'approved', 'closed'].includes(status) ? status : 'open';
    const prio = ['low', 'normal', 'high', 'critical'].includes(priority) ? priority : 'normal';

    const ins = await dbClient.run(
      `INSERT INTO legal_cases (legal_scope, entity_id, category, title, status, priority, counsel_notes, client_notes, document_url, due_date, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        scope,
        entity?.id ?? null,
        cat,
        String(title).trim(),
        st,
        prio,
        String(counselNotes || '').trim(),
        String(clientNotes || '').trim(),
        String(documentUrl || '').trim(),
        String(dueDate || '').trim(),
        req.user!.id,
      ],
    );
    await writeAuditLogAsync(req.user!, 'legal_case_created', 'legal_case', Number(ins.lastInsertRowid), { scope, cat });
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.patch('/v4/legal/:scope/cases/:id', requireAuth, async (req: AuthedRequest, res) => {
    const scope = String(req.params.scope || '').trim() as LegalScope;
    if (scope !== 'parantez_legal' && scope !== 'cmp_legal') {
      return res.status(400).json({ error: 'Geçersiz hukuki kapsam.' });
    }
    const memberships = await getUserEntityMemberships(req.user!.id);
    if (!canAccessLegalScope(req.user!, scope, memberships)) {
      return res.status(403).json({ error: 'Bu hukuki dosyayı güncelleme yetkiniz bulunmamaktadır.' });
    }
    const id = Number(req.params.id);
    const { status, priority, counselNotes, clientNotes, documentUrl, dueDate } = req.body ?? {};
    const existing = await dbClient.get<{ id: number }>('SELECT id FROM legal_cases WHERE id = ? AND legal_scope = ?', [id, scope]);
    if (!existing) return res.status(404).json({ error: 'Hukuki dosya bu kapsamda bulunamadı.' });

    await dbClient.run(
      `UPDATE legal_cases
       SET status = COALESCE(?, status),
           priority = COALESCE(?, priority),
           counsel_notes = COALESCE(?, counsel_notes),
           client_notes = COALESCE(?, client_notes),
           document_url = COALESCE(?, document_url),
           due_date = COALESCE(?, due_date)
       WHERE id = ? AND legal_scope = ?`,
      [
        status && ['open', 'in_review', 'awaiting_info', 'approved', 'closed'].includes(status) ? status : null,
        priority && ['low', 'normal', 'high', 'critical'].includes(priority) ? priority : null,
        counselNotes !== undefined ? String(counselNotes) : null,
        clientNotes !== undefined ? String(clientNotes) : null,
        documentUrl !== undefined ? String(documentUrl).trim() : null,
        dueDate !== undefined ? String(dueDate).trim() : null,
        id,
        scope,
      ],
    );
    await writeAuditLogAsync(req.user!, 'legal_case_updated', 'legal_case', id, { scope, status });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 5. NATURAL-LANGUAGE QUICK CAPTURE & FOUNDER DIRECTIVE -> SG COMMAND DESK
  // ---------------------------------------------------------------------------
  router.post('/v4/quick-capture/analyze', requireAuth, async (req: AuthedRequest, res) => {
    const rawText = String(req.body?.rawText || '').trim();
    if (!rawText || rawText.length < 3) {
      return res.status(400).json({ error: 'Lütfen en az 3 karakterlik bir görev, not, fikir veya talimat yazın.' });
    }
    const units = await dbClient.query<{ id: number; slug: string; name: string }>(
      'SELECT id, slug, name FROM units WHERE is_active = 1 ORDER BY id ASC',
    );
    const people = await dbClient.query<{ id: number; fullName: string }>(
      'SELECT id, full_name AS fullName FROM users WHERE is_active = 1 ORDER BY full_name ASC',
    );
    const deterministic = parseQuickCaptureDeterministic({
      rawText,
      actorRole: req.user!.globalRole,
      units,
      people,
    });
    const analysis = await analyzeQuickCaptureWithGemini(rawText, deterministic, units, people);
    res.json({ analysis, units, people });
  });

  router.post('/v4/quick-capture/commit', requireAuth, async (req: AuthedRequest, res) => {
    const {
      rawText,
      detectedKind,
      title,
      entitySlug,
      unitId,
      assigneeId,
      relatedPersonName,
      dueDate,
      priority,
      expectedOutput,
      routeToSgDesk,
      aiSource,
      aiConfidence,
    } = req.body ?? {};

    const cleanTitle = String(title || rawText || '').trim().slice(0, 220);
    if (!cleanTitle) return res.status(400).json({ error: 'Kayıt başlığı zorunludur.' });

    const kind: QuickCaptureKind = [
      'directive',
      'task',
      'note',
      'idea',
      'reminder',
      'event',
      'meeting',
      'decision_proposal',
    ].includes(detectedKind)
      ? detectedKind
      : 'note';
    const prio = ['low', 'normal', 'high', 'critical'].includes(priority) ? priority : 'normal';
    const safeUnitId = unitId ? Number(unitId) : null;
    const safeAssigneeId = assigneeId ? Number(assigneeId) : null;

    // Founder directives or SG-routed items go directly to the Secretary General Command Desk
    if (routeToSgDesk || kind === 'directive') {
      const ins = await dbClient.run(
        `INSERT INTO executive_directives
         (raw_text, detected_kind, title, entity_slug, unit_id, target_user_id, related_person_name, expected_output, priority, status, follow_up_date, ai_source, ai_confidence, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?, ?, ?)`,
        [
          String(rawText || cleanTitle).trim(),
          kind,
          cleanTitle,
          String(entitySlug || 'cmp').trim(),
          safeUnitId,
          safeAssigneeId,
          String(relatedPersonName || '').trim(),
          String(expectedOutput || '').trim(),
          prio,
          String(dueDate || '').trim(),
          String(aiSource || 'deterministic').slice(0, 32),
          Number(aiConfidence || 0),
          req.user!.id,
          req.user!.id,
        ],
      );
      const directiveId = Number(ins.lastInsertRowid);
      await writeAuditLogAsync(req.user!, 'executive_directive_created', 'executive_directive', directiveId, {
        kind,
        entitySlug,
      });
      return res.status(201).json({ createdType: 'directive', id: directiveId, routedTo: 'sg_desk' });
    }

    if (kind === 'task') {
      const targetUnit = safeUnitId;
      if (targetUnit !== null && !isExecutive(req.user!) && !canAccessUnitWorkspace(req.authz!, targetUnit)) {
        return res.status(403).json({ error: 'Seçilen birimde görev oluşturma yetkiniz bulunmamaktadır.' });
      }
      const taskCode = `CMP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const ins = await dbClient.run(
        `INSERT INTO tasks (code, title, description, status, priority, unit_id, creator_id, assignee_id, due_date, estimated_hours)
         VALUES (?, ?, ?, 'planned', ?, ?, ?, ?, ?, 2)`,
        [
          taskCode,
          cleanTitle,
          String(rawText || '').trim(),
          prio,
          targetUnit,
          req.user!.id,
          safeAssigneeId,
          dueDate ? String(dueDate).trim() : null,
        ],
      );
      const taskId = Number(ins.lastInsertRowid);
      await writeAuditLogAsync(req.user!, 'quick_capture_task_created', 'task', taskId, { entitySlug });
      return res.status(201).json({ createdType: 'task', id: taskId, routedTo: 'tasks' });
    }

    const itemKind = ['note', 'idea', 'reminder', 'decision_proposal'].includes(kind) ? kind : 'note';
    const ins = await dbClient.run(
      `INSERT INTO quick_capture_items (item_kind, title, body_text, entity_slug, unit_id, due_date, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`,
      [
        itemKind,
        cleanTitle,
        String(rawText || '').trim(),
        String(entitySlug || 'cmp').trim(),
        safeUnitId,
        String(dueDate || '').trim(),
        req.user!.id,
      ],
    );
    const itemId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'quick_capture_item_created', 'quick_capture_item', itemId, { itemKind });
    return res.status(201).json({ createdType: 'quick_item', id: itemId, routedTo: 'quick_capture' });
  });

  router.get('/v4/quick-capture/items', requireAuth, async (req: AuthedRequest, res) => {
    const items = await dbClient.query<any>(
      `SELECT id, item_kind AS itemKind, title, body_text AS bodyText, entity_slug AS entitySlug,
              unit_id AS unitId, due_date AS dueDate, status, created_at AS createdAt
       FROM quick_capture_items
       WHERE created_by = ?
       ORDER BY id DESC
       LIMIT 30`,
      [req.user!.id],
    );
    res.json({ items });
  });

  router.patch('/v4/quick-capture/items/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const status = ['open', 'done', 'archived'].includes(req.body?.status) ? req.body.status : null;
    if (!status) return res.status(400).json({ error: 'Geçersiz durum.' });
    await dbClient.run('UPDATE quick_capture_items SET status = ? WHERE id = ? AND created_by = ?', [
      status,
      id,
      req.user!.id,
    ]);
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 6. SECRETARY GENERAL COMMAND DESK & FOUNDER DIGEST / ESCALATION QUEUE
  // ---------------------------------------------------------------------------
  router.get('/v4/sg-desk/overview', requireAuth, async (req: AuthedRequest, res) => {
    if (!canAccessSgDesk(req.user!)) {
      return res.status(403).json({ error: 'Genel Sekreterlik Operasyon Masasına yalnızca Genel Sekreter ve Kurucu erişebilir.' });
    }

    const directives = await dbClient.query<any>(
      `SELECT d.id, d.raw_text AS rawText, d.detected_kind AS detectedKind, d.title, d.entity_slug AS entitySlug,
              d.unit_id AS unitId, u.name AS unitName, d.target_user_id AS targetUserId,
              tu.full_name AS targetUserName, d.related_person_name AS relatedPersonName,
              d.expected_output AS expectedOutput, d.priority, d.status, d.sg_notes AS sgNotes,
              d.founder_escalation_note AS founderEscalationNote, d.linked_task_id AS linkedTaskId,
              d.follow_up_date AS followUpDate, d.ai_source AS aiSource, d.created_at AS createdAt,
              cu.full_name AS createdByName
       FROM executive_directives d
       LEFT JOIN units u ON u.id = d.unit_id
       LEFT JOIN users tu ON tu.id = d.target_user_id
       LEFT JOIN users cu ON cu.id = d.created_by
       ORDER BY CASE d.status WHEN 'new' THEN 0 WHEN 'escalated_to_founder' THEN 1 WHEN 'triaged' THEN 2 WHEN 'in_progress' THEN 3 WHEN 'delegated' THEN 4 ELSE 5 END, d.id DESC`,
    );

    const todayIso = new Date().toISOString().slice(0, 10);
    const overdueTasks = await dbClient.query<any>(
      `SELECT t.id, t.title, t.due_date AS dueDate, t.priority, t.status, u.name AS unitName, usr.full_name AS assigneeName
       FROM tasks t
       LEFT JOIN units u ON u.id = t.unit_id
       LEFT JOIN users usr ON usr.id = t.assignee_id
       WHERE t.status NOT IN ('done', 'completed', 'cancelled', 'archived')
         AND t.due_date IS NOT NULL AND t.due_date <> '' AND t.due_date < ?
       ORDER BY t.due_date ASC LIMIT 20`,
      [todayIso],
    );
    const pendingApprovals = await dbClient.query<any>(
      `SELECT a.id, a.title, a.category, a.status, a.created_at AS createdAt, u.name AS unitName
       FROM approvals a
       LEFT JOIN units u ON u.id = a.unit_id
       WHERE a.status IN ('submitted', 'under_review', 'revision_requested')
       ORDER BY a.id DESC LIMIT 20`,
    );
    const openCrossUnit = await dbClient.query<any>(
      `SELECT c.id, c.code, c.title, c.priority, c.status, c.due_date AS dueDate, tu.name AS targetUnitName
       FROM cross_unit_requests c
       LEFT JOIN units tu ON tu.id = c.target_unit_id
       WHERE c.status IN ('open', 'in_progress')
       ORDER BY c.id DESC LIMIT 15`,
    );
    const upcomingMeetings = await dbClient.query<any>(
      `SELECT id, title, meeting_type AS meetingType, scheduled_at AS meetingDate, status
       FROM board_meetings
       WHERE status <> 'cancelled'
       ORDER BY scheduled_at DESC LIMIT 10`,
    );
    const unansweredMail = await dbClient.query<any>(
      `SELECT id, mailbox_email AS mailboxEmail, from_address AS fromAddress, subject, created_at AS createdAt
       FROM mail_messages
       WHERE direction = 'inbound' AND (folder = 'inbox' OR approval_status = 'pending_approval')
       ORDER BY id DESC LIMIT 10`,
    );

    res.json({
      directives,
      founderEscalations: directives.filter((d) => d.status === 'escalated_to_founder'),
      overdueTasks,
      pendingApprovals,
      openCrossUnit,
      upcomingMeetings,
      unansweredMail,
      counts: {
        newDirectives: directives.filter((d) => d.status === 'new').length,
        activeDirectives: directives.filter((d) => !['resolved'].includes(d.status)).length,
        escalatedToFounder: directives.filter((d) => d.status === 'escalated_to_founder').length,
        overdueTasks: overdueTasks.length,
        pendingApprovals: pendingApprovals.length,
        openCrossUnit: openCrossUnit.length,
      },
    });
  });

  router.patch('/v4/sg-desk/directives/:id', requireAuth, async (req: AuthedRequest, res) => {
    if (!canAccessSgDesk(req.user!)) {
      return res.status(403).json({ error: 'Yalnızca Genel Sekreterlik ve Kurucu bu direktifi işleyebilir.' });
    }
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>('SELECT * FROM executive_directives WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Direktif bulunamadı.' });

    const { status, unitId, targetUserId, sgNotes, founderEscalationNote, followUpDate, priority, convertToTask } = req.body ?? {};

    let linkedTaskId = existing.linked_task_id ? Number(existing.linked_task_id) : null;
    if (convertToTask && !linkedTaskId) {
      const targetUnit = unitId !== undefined ? (unitId ? Number(unitId) : null) : existing.unit_id;
      const targetUser = targetUserId !== undefined ? (targetUserId ? Number(targetUserId) : null) : existing.target_user_id;
      const taskCode = `CMP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const insTask = await dbClient.run(
        `INSERT INTO tasks (code, title, description, status, priority, unit_id, creator_id, assignee_id, due_date, estimated_hours)
         VALUES (?, ?, ?, 'planned', ?, ?, ?, ?, ?, 2)`,
        [
          taskCode,
          existing.title,
          [existing.raw_text || '', sgNotes ? `Genel Sekreterlik Notu: ${sgNotes}` : ''].filter(Boolean).join('\n\n'),
          ['low', 'normal', 'high', 'critical'].includes(existing.priority) ? existing.priority : 'normal',
          targetUnit ?? null,
          req.user!.id,
          targetUser ?? null,
          followUpDate || existing.follow_up_date || null,
        ],
      );
      linkedTaskId = Number(insTask.lastInsertRowid);
    }

    const validStatuses = ['new', 'triaged', 'in_progress', 'delegated', 'escalated_to_founder', 'resolved'];
    const nextStatus = validStatuses.includes(status) ? status : convertToTask ? 'delegated' : existing.status;

    await dbClient.run(
      `UPDATE executive_directives
       SET status = ?,
           unit_id = COALESCE(?, unit_id),
           target_user_id = COALESCE(?, target_user_id),
           sg_notes = COALESCE(?, sg_notes),
           founder_escalation_note = COALESCE(?, founder_escalation_note),
           follow_up_date = COALESCE(?, follow_up_date),
           priority = COALESCE(?, priority),
           linked_task_id = COALESCE(?, linked_task_id),
           updated_by = ?
       WHERE id = ?`,
      [
        nextStatus,
        unitId !== undefined ? (unitId ? Number(unitId) : null) : null,
        targetUserId !== undefined ? (targetUserId ? Number(targetUserId) : null) : null,
        sgNotes !== undefined ? String(sgNotes) : null,
        founderEscalationNote !== undefined ? String(founderEscalationNote) : null,
        followUpDate !== undefined ? String(followUpDate).trim() : null,
        priority && ['low', 'normal', 'high', 'critical'].includes(priority) ? priority : null,
        linkedTaskId,
        req.user!.id,
        id,
      ],
    );
    await writeAuditLogAsync(req.user!, 'executive_directive_updated', 'executive_directive', id, {
      nextStatus,
      linkedTaskId,
    });
    res.json({ ok: true, status: nextStatus, linkedTaskId });
  });

  // ---------------------------------------------------------------------------
  // 7. REAL UNIT CAPACITY & OPERATIONAL RISK ENGINE
  // ---------------------------------------------------------------------------
  router.get('/v4/capacity/units', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user!.globalRole === 'advisory_board' || req.user!.globalRole === 'external_collaborator') {
      return res.status(403).json({ error: 'Birim kapasite ve operasyonel risk verilerine erişim yetkiniz bulunmamaktadır.' });
    }
    const rawDays = Number(req.query.days || 14);
    const windowDays = [7, 14, 30].includes(rawDays) ? rawDays : 14;

    const units = await dbClient.query<{ id: number; slug: string; name: string }>(
      'SELECT id, slug, name FROM units WHERE is_active = 1 ORDER BY id ASC',
    );
    const visibleUnits = isExecutive(req.user!)
      ? units
      : units.filter((u) => canAccessUnitWorkspace(req.authz!, u.id));

    const profiles = await dbClient.query<{
      userId: number;
      weeklyHoursCapacity: number;
      availabilityStatus: string;
    }>(
      `SELECT u.id AS userId,
              COALESCE(p.weekly_hours_capacity, 0) AS weeklyHoursCapacity,
              COALESCE(p.availability_status, 'available') AS availabilityStatus
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE u.is_active = 1`,
    );

    const coords = await dbClient.query<{ userId: number; unitId: number }>(
      'SELECT user_id AS userId, unit_id AS unitId FROM active_unit_coordinators',
    );
    const resps = await dbClient.query<{ userId: number; unitId: number }>(
      'SELECT user_id AS userId, unit_id AS unitId FROM active_unit_responsibles',
    );
    const mems = await dbClient.query<{ userId: number; unitId: number }>(
      'SELECT user_id AS userId, unit_id AS unitId FROM unit_memberships WHERE is_active = 1',
    );

    const unitsByUser = new Map<number, Set<number>>();
    for (const row of [...coords, ...resps, ...mems]) {
      const uid = Number(row.userId);
      const unitId = Number(row.unitId);
      const set = unitsByUser.get(uid) || new Set<number>();
      set.add(unitId);
      unitsByUser.set(uid, set);
    }

    const memberInputs = profiles
      .filter((p) => (unitsByUser.get(Number(p.userId))?.size || 0) > 0)
      .map((p) => ({
        userId: Number(p.userId),
        unitIds: Array.from(unitsByUser.get(Number(p.userId)) || []),
        weeklyHoursCapacity: Number(p.weeklyHoursCapacity || 0),
        availabilityStatus: (p.availabilityStatus || 'available') as AvailabilityStatus,
      }));

    const taskRows = await dbClient.query<{
      id: number;
      unitId: number | null;
      assigneeId: number | null;
      status: string;
      priority: string;
      dueDate: string | null;
      estimatedHours: number | null;
    }>(
      `SELECT id, unit_id AS unitId, assignee_id AS assigneeId, status, priority,
              due_date AS dueDate, estimated_hours AS estimatedHours
       FROM tasks
       WHERE unit_id IS NOT NULL`,
    );

    const reports = calculateUnitCapacityAndRisk({
      units: visibleUnits.map((u) => ({ id: Number(u.id), slug: u.slug, name: u.name })),
      members: memberInputs,
      tasks: taskRows.map((t) => ({
        id: Number(t.id),
        unitId: t.unitId !== null ? Number(t.unitId) : null,
        assigneeId: t.assigneeId !== null ? Number(t.assigneeId) : null,
        status: t.status,
        priority: t.priority,
        dueDate: t.dueDate,
        estimatedHours: t.estimatedHours !== null ? Number(t.estimatedHours) : null,
      })),
      windowDays,
    });

    res.json({ windowDays, units: reports });
  });

  // ---------------------------------------------------------------------------
  // 8. CORPORATE COMMS PROGRESSIVE PRODUCTION WORKFLOW
  // ---------------------------------------------------------------------------
  router.get('/v4/comms/content/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const row = await dbClient.get<any>(
      `SELECT id, unit_id AS unitId, title, channel, stage, owner_id AS ownerId, scheduled_for AS scheduledFor,
              project_id AS projectId, event_id AS eventId, approval_status AS approvalStatus,
              target_audience AS targetAudience, content_format AS contentFormat, crew_json AS crewJson,
              shoot_date AS shootDate, shoot_time AS shootTime, shoot_location AS shootLocation,
              equipment_json AS equipmentJson, script_text AS scriptText, drive_folder_url AS driveFolderUrl,
              versions_json AS versionsJson, publish_url AS publishUrl, metrics_json AS metricsJson,
              copy_text AS briefNotes
       FROM comm_content_items WHERE id = ?`,
      [id],
    );
    if (!row) return res.status(404).json({ error: 'İçerik kaydı bulunamadı.' });
    if (!isExecutive(req.user!) && !canAccessUnitWorkspace(req.authz!, Number(row.unitId))) {
      return res.status(403).json({ error: 'Bu iletişim içeriğine erişim yetkiniz yok.' });
    }
    res.json({
      content: {
        ...row,
        crew: safeJsonParse<Record<string, string>>(row.crewJson, {}),
        equipment: safeJsonParse<string[]>(row.equipmentJson, []),
        versions: safeJsonParse<{ label: string; url: string; note?: string; date?: string }[]>(row.versionsJson, []),
        metrics: safeJsonParse<Record<string, number>>(row.metricsJson, {}),
      },
    });
  });

  router.patch('/v4/comms/content/:id/production', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>('SELECT * FROM comm_content_items WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'İçerik kaydı bulunamadı.' });
    if (!isExecutive(req.user!) && !canAccessUnitWorkspace(req.authz!, Number(existing.unit_id))) {
      return res.status(403).json({ error: 'Bu içerik kartını düzenleme yetkiniz yok.' });
    }

    const {
      targetAudience,
      contentFormat,
      crew,
      shootDate,
      shootTime,
      shootLocation,
      equipment,
      scriptText,
      driveFolderUrl,
      versions,
      publishUrl,
      metrics,
      briefNotes,
      stage,
    } = req.body ?? {};

    await dbClient.run(
      `UPDATE comm_content_items
       SET target_audience = COALESCE(?, target_audience),
           content_format = COALESCE(?, content_format),
           crew_json = COALESCE(?, crew_json),
           shoot_date = COALESCE(?, shoot_date),
           shoot_time = COALESCE(?, shoot_time),
           shoot_location = COALESCE(?, shoot_location),
           equipment_json = COALESCE(?, equipment_json),
           script_text = COALESCE(?, script_text),
           drive_folder_url = COALESCE(?, drive_folder_url),
           versions_json = COALESCE(?, versions_json),
           publish_url = COALESCE(?, publish_url),
           metrics_json = COALESCE(?, metrics_json),
           copy_text = COALESCE(?, copy_text),
           stage = COALESCE(?, stage)
       WHERE id = ?`,
      [
        targetAudience !== undefined ? String(targetAudience).trim() : null,
        contentFormat !== undefined ? String(contentFormat).trim() : null,
        crew !== undefined ? JSON.stringify(crew) : null,
        shootDate !== undefined ? String(shootDate).trim() : null,
        shootTime !== undefined ? String(shootTime).trim() : null,
        shootLocation !== undefined ? String(shootLocation).trim() : null,
        equipment !== undefined ? JSON.stringify(Array.isArray(equipment) ? equipment : []) : null,
        scriptText !== undefined ? String(scriptText) : null,
        driveFolderUrl !== undefined ? String(driveFolderUrl).trim() : null,
        versions !== undefined ? JSON.stringify(Array.isArray(versions) ? versions : []) : null,
        publishUrl !== undefined ? String(publishUrl).trim() : null,
        metrics !== undefined ? JSON.stringify(metrics) : null,
        briefNotes !== undefined ? String(briefNotes) : null,
        stage !== undefined ? String(stage).trim() : null,
        id,
      ],
    );

    // Progressive automation: setting a shootDate syncs a calendar event & prep task idempotently
    let calendarSynced = false;
    let prepTaskCreated = false;
    const cleanShootDate = typeof shootDate === 'string' ? shootDate.trim() : '';
    if (cleanShootDate && /^\d{4}-\d{2}-\d{2}$/.test(cleanShootDate)) {
      const calTitle = `Çekim: ${existing.title}`;
      const existingCal = await dbClient.get<{ id: number }>(
        'SELECT id FROM calendar_events WHERE title = ? AND unit_id = ?',
        [calTitle, existing.unit_id],
      );
      const startAt = `${cleanShootDate}T${String(shootTime || '10:00').trim().slice(0, 5)}:00`;
      if (!existingCal) {
        await dbClient.run(
          `INSERT INTO calendar_events (title, description, scope, unit_id, start_at, end_at, location, creator_id)
           VALUES (?, ?, 'unit', ?, ?, ?, ?, ?)`,
          [
            calTitle,
            `Kurumsal İletişim içerik çekimi (#${id})`,
            existing.unit_id,
            startAt,
            startAt,
            String(shootLocation || '').trim(),
            req.user!.id,
          ],
        );
        calendarSynced = true;
      }

      const prepTitle = `Çekim Hazırlığı: ${existing.title}`;
      const existingTask = await dbClient.get<{ id: number }>(
        'SELECT id FROM tasks WHERE title = ? AND unit_id = ?',
        [prepTitle, existing.unit_id],
      );
      if (!existingTask) {
        const taskCode = `CMP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        await dbClient.run(
          `INSERT INTO tasks (code, title, description, status, priority, unit_id, creator_id, assignee_id, due_date, estimated_hours)
           VALUES (?, ?, ?, 'planned', 'normal', ?, ?, ?, ?, 2)`,
          [
            taskCode,
            prepTitle,
            `Ekipman ve çekim mekanı (${String(shootLocation || 'belirtilecek')}) hazırlığı.`,
            existing.unit_id,
            req.user!.id,
            existing.owner_id ?? null,
            cleanShootDate,
          ],
        );
        prepTaskCreated = true;
      }
    }

    await writeAuditLogAsync(req.user!, 'comms_production_updated', 'comm_content', id, {
      calendarSynced,
      prepTaskCreated,
    });
    res.json({ ok: true, calendarSynced, prepTaskCreated });
  });

  // ---------------------------------------------------------------------------
  // 9. EVENT SINGLE-RECORD TECHNICAL RIDER & READ-ONLY SHARE TOKEN
  // ---------------------------------------------------------------------------
  router.get('/v4/events/:id/technical-rider', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const ev = await dbClient.get<any>(
      `SELECT id, title, event_date AS eventDate, venue, unit_id AS unitId,
              technical_rider AS technicalRiderText, technical_rider_json AS technicalRiderJson,
              rider_share_token AS riderShareToken
       FROM events WHERE id = ?`,
      [id],
    );
    if (!ev) return res.status(404).json({ error: 'Etkinlik bulunamadı.' });
    if (req.user!.globalRole === 'advisory_board' || req.user!.globalRole === 'external_collaborator') {
      return res.status(403).json({ error: 'Etkinlik teknik rider kaydına erişim yetkiniz yok.' });
    }
    res.json({
      event: {
        id: Number(ev.id),
        title: ev.title,
        eventDate: ev.eventDate,
        venue: ev.venue,
        riderShareToken: ev.riderShareToken || '',
        rider: safeJsonParse(ev.technicalRiderJson, {
          instruments: [],
          audioLighting: [],
          stageItems: [],
          runOfShow: [],
          generalNotes: ev.technicalRiderText || '',
        }),
      },
    });
  });

  router.put('/v4/events/:id/technical-rider', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const ev = await dbClient.get<{ id: number; unit_id: number | null }>('SELECT id, unit_id FROM events WHERE id = ?', [id]);
    if (!ev) return res.status(404).json({ error: 'Etkinlik bulunamadı.' });
    if (!isExecutive(req.user!) && ev.unit_id && !canAccessUnitWorkspace(req.authz!, Number(ev.unit_id))) {
      return res.status(403).json({ error: 'Teknik rider düzenleme yetkiniz yok.' });
    }
    const { instruments, audioLighting, stageItems, runOfShow, generalNotes } = req.body ?? {};
    const payload = {
      instruments: Array.isArray(instruments) ? instruments : [],
      audioLighting: Array.isArray(audioLighting) ? audioLighting : [],
      stageItems: Array.isArray(stageItems) ? stageItems : [],
      runOfShow: Array.isArray(runOfShow) ? runOfShow : [],
      generalNotes: String(generalNotes || '').trim(),
    };
    await dbClient.run(
      'UPDATE events SET technical_rider_json = ?, technical_rider = ? WHERE id = ?',
      [JSON.stringify(payload), payload.generalNotes, id],
    );
    await writeAuditLogAsync(req.user!, 'event_technical_rider_updated', 'event', id, {
      runOfShowCount: payload.runOfShow.length,
    });
    res.json({ ok: true, rider: payload });
  });

  router.post('/v4/events/:id/rider-share-token', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const ev = await dbClient.get<{ id: number; unit_id: number | null }>('SELECT id, unit_id FROM events WHERE id = ?', [id]);
    if (!ev) return res.status(404).json({ error: 'Etkinlik bulunamadı.' });
    if (!isExecutive(req.user!) && ev.unit_id && !canAccessUnitWorkspace(req.authz!, Number(ev.unit_id))) {
      return res.status(403).json({ error: 'Paylaşım bağlantısı üretme yetkiniz yok.' });
    }
    const token = generateOpaqueToken(24);
    await dbClient.run('UPDATE events SET rider_share_token = ? WHERE id = ?', [token, id]);
    await writeAuditLogAsync(req.user!, 'event_rider_share_token_generated', 'event', id);
    res.json({ token, sharePath: `/api/public/rider/${token}` });
  });

  // Read-only public Technical Rider endpoint for venue technicians (strictly scoped to rider fields only)
  router.get('/public/rider/:token', async (req, res) => {
    const token = String(req.params.token || '').trim();
    if (!token || token.length < 16) return res.status(404).json({ error: 'Geçersiz paylaşım bağlantısı.' });
    const ev = await dbClient.get<any>(
      `SELECT title, event_date AS eventDate, venue, technical_rider_json AS technicalRiderJson, technical_rider AS technicalRiderText
       FROM events WHERE rider_share_token = ?`,
      [token],
    );
    if (!ev) return res.status(404).json({ error: 'Teknik rider bulunamadı.' });
    res.json({
      title: ev.title,
      eventDate: ev.eventDate,
      venue: ev.venue,
      readOnly: true,
      rider: safeJsonParse(ev.technicalRiderJson, {
        instruments: [],
        audioLighting: [],
        stageItems: [],
        runOfShow: [],
        generalNotes: ev.technicalRiderText || '',
      }),
    });
  });

  // ---------------------------------------------------------------------------
  // 10. OFFICIAL 7 MAILBOXES, FOUNDER DELEGATION & HONEST IMAP/SMTP TEST
  // ---------------------------------------------------------------------------
  router.get('/v4/mail/accessible', requireAuth, async (req: AuthedRequest, res) => {
    const ownUnitEmails = await getOwnUnitMailboxEmails(req);
    const activeDelegations = await getUserActiveDelegations(req.user!.id);
    const storedAccounts = await dbClient.query<any>(
      `SELECT mailbox_email AS mailboxEmail, display_name AS displayName, imap_host AS imapHost, imap_port AS imapPort,
              smtp_host AS smtpHost, smtp_port AS smtpPort, connection_status AS connectionStatus,
              last_tested_at AS lastTestedAt, last_test_error AS lastTestError
       FROM mailbox_accounts`,
    );
    const storedMap = new Map(storedAccounts.map((a) => [String(a.mailboxEmail).toLowerCase(), a]));
    const envStatus = getHostingerMailConfigStatus();

    const accessible = OFFICIAL_CMP_MAILBOXES.filter((mb) =>
      canAccessMailboxEmail({
        actor: req.user!,
        mailboxEmail: mb.email,
        ownUnitMailboxEmails: ownUnitEmails,
        activeDelegations,
        intent: 'read',
      }),
    ).map((mb) => {
      const lower = mb.email.toLowerCase();
      const stored = storedMap.get(lower);
      const delegation = activeDelegations.find((d) => d.mailboxEmail.toLowerCase() === lower);
      const isEnvConfigured = envStatus.configuredAccounts.includes(lower);
      const connectionStatus =
        stored?.connectionStatus && stored.connectionStatus !== 'unconfigured'
          ? stored.connectionStatus
          : isEnvConfigured
            ? 'configured'
            : 'unconfigured';
      return {
        email: mb.email,
        displayName: stored?.displayName || mb.displayName,
        unitSlug: mb.unitSlug,
        isDelegated: Boolean(delegation),
        delegationPermissions: delegation
          ? { canRead: delegation.canRead, canDraft: delegation.canDraft, canSend: delegation.canSend }
          : null,
        connectionStatus,
        lastTestedAt: stored?.lastTestedAt || '',
        lastTestError: stored?.lastTestError || '',
      };
    });

    // Prioritize SG's own mailbox first for Secretary General
    if (req.user!.globalRole === 'secretary_general') {
      accessible.sort((a, b) =>
        a.email === 'pinar.azizoglu@cagdasmuzik.com' ? -1 : b.email === 'pinar.azizoglu@cagdasmuzik.com' ? 1 : 0,
      );
    }

    // Log delegated mailbox inspection when SG or delegate accesses Founder mailbox
    const delegatedEmails = accessible.filter((a) => a.isDelegated).map((a) => a.email);
    if (delegatedEmails.length > 0) {
      await writeAuditLogAsync(req.user!, 'delegated_mailbox_list_viewed', 'mailbox', delegatedEmails.join(','), {
        actorUserId: req.user!.id,
        delegatedEmails,
      });
    }

    res.json({
      mailboxes: accessible,
      canManageDelegations: req.user!.globalRole === 'general_artistic_director',
      envMailConfig: envStatus,
    });
  });

  router.get('/v4/mail/delegations', requireAuth, async (req: AuthedRequest, res) => {
    if (!isExecutive(req.user!)) {
      return res.status(403).json({ error: 'Posta kutusu yetki devri listesini yalnızca Kurucu ve Genel Sekreterlik görebilir.' });
    }
    const delegations = await dbClient.query<any>(
      `SELECT d.id, d.mailbox_email AS mailboxEmail, d.delegate_user_id AS delegateUserId,
              u.full_name AS delegateName, u.email AS delegateEmail, u.global_role AS delegateRole,
              d.can_read AS canRead, d.can_draft AS canDraft, d.can_send AS canSend,
              d.is_active AS isActive, d.updated_at AS updatedAt
       FROM mailbox_delegations d
       JOIN users u ON u.id = d.delegate_user_id
       ORDER BY d.id DESC`,
    );
    res.json({
      delegations: delegations.map((d) => ({
        ...d,
        canRead: Boolean(d.canRead),
        canDraft: Boolean(d.canDraft),
        canSend: Boolean(d.canSend),
        isActive: Boolean(d.isActive),
      })),
    });
  });

  router.put('/v4/mail/delegations', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user!.globalRole !== 'general_artistic_director') {
      return res.status(403).json({
        error: 'Kurucu posta kutusu yetki devri yalnızca Kurucu / Genel Sanat Yönetmeni tarafından verilebilir veya kaldırılabilir.',
      });
    }
    const { mailboxEmail, delegateUserId, canRead, canDraft, canSend, isActive } = req.body ?? {};
    const email = String(mailboxEmail || 'efe.ozkan@cagdasmuzik.com').trim().toLowerCase();
    const targetId = Number(delegateUserId);
    if (!isValidEmail(email) || !Number.isFinite(targetId)) {
      return res.status(400).json({ error: 'Geçerli bir posta kutusu ve yetki devredilecek kullanıcı seçin.' });
    }

    const existing = await dbClient.get<{ id: number }>(
      'SELECT id FROM mailbox_delegations WHERE LOWER(mailbox_email) = ? AND delegate_user_id = ?',
      [email, targetId],
    );
    if (existing) {
      await dbClient.run(
        `UPDATE mailbox_delegations
         SET can_read = ?, can_draft = ?, can_send = ?, is_active = ?, granted_by = ?
         WHERE id = ?`,
        [canRead ? 1 : 0, canDraft ? 1 : 0, canSend ? 1 : 0, isActive !== false ? 1 : 0, req.user!.id, existing.id],
      );
    } else {
      await dbClient.run(
        `INSERT INTO mailbox_delegations (mailbox_email, delegate_user_id, can_read, can_draft, can_send, granted_by, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [email, targetId, canRead !== false ? 1 : 0, canDraft !== false ? 1 : 0, canSend ? 1 : 0, req.user!.id, isActive !== false ? 1 : 0],
      );
    }

    await writeAuditLogAsync(req.user!, 'mailbox_delegation_updated', 'mailbox_delegation', email, {
      onBehalfOfMailbox: email,
      delegateUserId: targetId,
      canRead: Boolean(canRead !== false),
      canDraft: Boolean(canDraft !== false),
      canSend: Boolean(canSend),
      isActive: isActive !== false,
    });
    res.json({ ok: true });
  });

  router.put('/v4/mail/accounts', requireAuth, async (req: AuthedRequest, res) => {
    if (!isExecutive(req.user!)) {
      return res.status(403).json({ error: 'IMAP/SMTP hesap yapılandırması yalnızca Kurucu ve Genel Sekreterlik tarafından güncellenebilir.' });
    }
    const { mailboxEmail, displayName, imapHost, imapPort, smtpHost, smtpPort, username, password } = req.body ?? {};
    const email = String(mailboxEmail || '').trim().toLowerCase();
    if (!isValidEmail(email)) return res.status(400).json({ error: 'Geçerli bir e-posta adresi girin.' });

    const encryptedPass = password ? encryptField(String(password)) : null;
    const existing = await dbClient.get<{ id: number; password_encrypted: string | null }>(
      'SELECT id, password_encrypted FROM mailbox_accounts WHERE LOWER(mailbox_email) = ?',
      [email],
    );
    const hasCreds = Boolean((imapHost || process.env.MAIL_IMAP_HOST) && (encryptedPass || existing?.password_encrypted));
    const status = hasCreds ? 'configured' : 'unconfigured';

    if (existing) {
      await dbClient.run(
        `UPDATE mailbox_accounts
         SET display_name = COALESCE(?, display_name),
             imap_host = COALESCE(?, imap_host),
             imap_port = COALESCE(?, imap_port),
             smtp_host = COALESCE(?, smtp_host),
             smtp_port = COALESCE(?, smtp_port),
             username = COALESCE(?, username),
             password_encrypted = COALESCE(?, password_encrypted),
             connection_status = ?
         WHERE id = ?`,
        [
          displayName ? String(displayName).trim() : null,
          imapHost ? String(imapHost).trim() : null,
          imapPort ? Number(imapPort) : null,
          smtpHost ? String(smtpHost).trim() : null,
          smtpPort ? Number(smtpPort) : null,
          username ? String(username).trim() : null,
          encryptedPass,
          status,
          existing.id,
        ],
      );
    } else {
      await dbClient.run(
        `INSERT INTO mailbox_accounts (mailbox_email, display_name, imap_host, imap_port, smtp_host, smtp_port, username, password_encrypted, connection_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          email,
          String(displayName || email).trim(),
          String(imapHost || 'imap.hostinger.com').trim(),
          Number(imapPort || 993),
          String(smtpHost || 'smtp.hostinger.com').trim(),
          Number(smtpPort || 465),
          String(username || email).trim(),
          encryptedPass,
          status,
        ],
      );
    }
    await writeAuditLogAsync(req.user!, 'mailbox_account_configured', 'mailbox_account', email, { status });
    res.json({ ok: true, connectionStatus: status });
  });

  router.post('/v4/mail/accounts/test', requireAuth, async (req: AuthedRequest, res) => {
    if (!isExecutive(req.user!)) {
      return res.status(403).json({ error: 'Bağlantı testi yetkiniz bulunmamaktadır.' });
    }
    const email = String(req.body?.mailboxEmail || '').trim().toLowerCase();
    const envStatus = getHostingerMailConfigStatus();
    if (!envStatus.imapConfigured && !envStatus.smtpConfigured) {
      return res.json({
        ok: false,
        connectionStatus: 'unconfigured',
        message:
          'Hostinger IMAP/SMTP ortam değişkenleri (MAIL_IMAP_HOST, MAIL_SMTP_HOST, MAIL_USER, MAIL_PASS) tanımlı değil. Gerçek bağlantı doğrulanamadı.',
      });
    }

    let imapOk = false;
    let smtpOk = false;
    let errMsg = '';
    try {
      if (envStatus.imapConfigured && process.env.MAIL_USER && process.env.MAIL_PASS) {
        const client = new ImapFlow({
          host: envStatus.imapHost,
          port: Number(process.env.MAIL_IMAP_PORT || 993),
          secure: true,
          auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
          logger: false,
        });
        await client.connect();
        await client.logout();
        imapOk = true;
      }
      if (envStatus.smtpConfigured && process.env.MAIL_USER && process.env.MAIL_PASS) {
        const transport = nodemailer.createTransport({
          host: envStatus.smtpHost,
          port: Number(process.env.MAIL_SMTP_PORT || 465),
          secure: Number(process.env.MAIL_SMTP_PORT || 465) === 465,
          auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
        });
        await transport.verify();
        smtpOk = true;
      }
    } catch (err: any) {
      errMsg = err?.message || 'IMAP/SMTP bağlantısı doğrulanamadı.';
    }

    const ok = imapOk || smtpOk;
    if (email) {
      await dbClient.run(
        `UPDATE mailbox_accounts SET connection_status = ?, last_tested_at = ?, last_test_error = ? WHERE LOWER(mailbox_email) = ?`,
        [ok ? 'verified' : 'error', new Date().toISOString(), errMsg, email],
      );
    }
    res.json({
      ok,
      imapOk,
      smtpOk,
      connectionStatus: ok ? 'verified' : 'error',
      message: ok ? 'Hostinger IMAP/SMTP bağlantısı doğrulandı.' : errMsg || 'Bağlantı başarısız.',
    });
  });

  // ---------------------------------------------------------------------------
  // 11. HONEST EXTERNAL INTEGRATIONS REGISTRY
  // ---------------------------------------------------------------------------
  router.get('/v4/integrations/registry', requireAuth, async (req: AuthedRequest, res) => {
    const mailCfg = getHostingerMailConfigStatus();
    const googleConfigured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
    const geminiConfigured = Boolean((process.env.GEMINI_API_KEY || '').trim());
    const mysqlConfigured = process.env.DB_DIALECT === 'mysql';

    res.json({
      integrations: [
        {
          id: 'hostinger_mysql',
          name: 'Hostinger MySQL Veritabanı',
          category: 'Altyapı',
          status: mysqlConfigured ? 'configured' : 'local_dev_sqlite',
          honestNote: mysqlConfigured
            ? 'DB_DIALECT=mysql aktif; üretim veritabanı bağlantısı yapılandırıldı.'
            : 'Yerel geliştirme ortamında SQLite çalışıyor; üretimde DB_DIALECT=mysql zorunludur.',
          fallbackMode: 'Migration 001–014 SQLite/MySQL 1:1 uyumlu',
        },
        {
          id: 'hostinger_mail',
          name: 'Hostinger Kurumsal E-posta (IMAP/SMTP)',
          category: 'İletişim',
          status: mailCfg.imapConfigured || mailCfg.smtpConfigured ? 'configured' : 'unconfigured',
          honestNote:
            mailCfg.imapConfigured || mailCfg.smtpConfigured
              ? 'IMAP/SMTP ortam değişkenleri mevcut; bağlantı testi ile canlı doğrulama yapılabilir.'
              : 'IMAP/SMTP kimlik bilgileri tanımlı değil; taslak kayıt ve manuel takip aktiftir.',
          fallbackMode: 'Kurumsal taslak & onay akışı + manuel bağlantı testi',
        },
        {
          id: 'google_workspace',
          name: 'Google Workspace (Takvim, Drive, Docs, Sheets)',
          category: 'Üretkenlik',
          status: googleConfigured ? 'configured' : 'unconfigured',
          honestNote: googleConfigured
            ? 'Google OAuth istemci kimliği tanımlı; kullanıcı bazlı OAuth bağlantısı yapılabilir.'
            : 'GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET ortam değişkeni bekleniyor.',
          fallbackMode: 'Doğrudan Drive/Docs bağlantı alanı & dahili takvim',
        },
        {
          id: 'gemini_ai',
          name: 'CMP Intelligence (Gemini 4)',
          category: 'Yapay Zeka',
          status: geminiConfigured ? 'configured' : 'deterministic_fallback',
          honestNote: geminiConfigured
            ? 'GEMINI_API_KEY tanımlı; taslak-only akıllı ayrıştırma ve özetleme aktif.'
            : 'GEMINI_API_KEY tanımlı değil; Hızlı Yakalama şeffaf kural tabanlı ayrıştırıcıyla çalışır.',
          fallbackMode: 'Kural tabanlı Türkçe Hızlı Yakalama ayrıştırıcı',
        },
        {
          id: 'canva_education',
          name: 'Canva Education',
          category: 'Tasarım & İletişim',
          status: 'link_workflow',
          honestNote:
            'Canva Connect API kurumsal uygulama onayı gerektirir; tasarım şablon bağlantıları içerik kartlarına doğrudan eklenebilir.',
          fallbackMode: 'İçerik kartında doğrudan Canva/Drive tasarım bağlantısı',
        },
        {
          id: 'meta_instagram_linkedin',
          name: 'Instagram / Meta & LinkedIn',
          category: 'Sosyal Medya',
          status: 'manual_tracking',
          honestNote:
            'Meta Graph / LinkedIn API uygulama onayı tanımlı değildir; yayın URL’si ve erişim/etkileşim metrikleri içerik kartında manuel veya dışa aktarımla kaydedilir.',
          fallbackMode: 'İçerik kartı yayın bağlantısı + erişim/etkileşim kayıt alanı',
        },
        {
          id: 'mobilet_ticketing',
          name: 'Mobilet / Bilet & QR Check-in',
          category: 'Etkinlik',
          status: 'csv_qr_workflow',
          honestNote:
            'Mobilet kamuya açık doğrudan API sunmadığından bilet satış linki, CSV katılımcı içe aktarımı ve dahili QR check-in akışı desteklenir.',
          fallbackMode: 'Etkinlik bilet linki + CSV içe aktarım + dahili QR',
        },
      ],
    });
  });

  return router;
}
