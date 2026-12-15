import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmp-core-v410-'));
process.env.CMP_DB_PATH = path.join(tempDir, 'v410.sqlite');
process.env.CMP_UPLOAD_DIR = path.join(tempDir, 'uploads');

let server: Server;
let baseUrl = '';

async function apiCall(
  urlPath: string,
  options: { method?: string; body?: unknown; token?: string } = {},
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

describe('CMP OS v4.1.0 — UX, Operations, RBAC, Legal Landing, Ventures & Pulse E2E', () => {
  let founderToken = '';
  let sgToken = '';
  let coordToken = '';
  let memberToken = '';
  let parantezCounselToken = '';
  let cmpCounselToken = '';
  let ventureLeadToken = '';

  let sgUserId = 0;
  let coordUserId = 0;
  let memberUserId = 0;
  let parantezCounselId = 0;
  let cmpCounselId = 0;
  let ventureLeadId = 0;
  let commsUnitId = 0;
  let eventUnitId = 0;

  before(async () => {
    const { initDatabase } = await import('./db.ts');
    await initDatabase();
    const { createApiRouter } = await import('./routes.ts');
    const app = express();
    app.use(express.json({ limit: '16mb' }));
    app.use(cookieParser());
    app.use('/api', createApiRouter());

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });

    const boot = await apiCall('/api/auth/bootstrap', {
      method: 'POST',
      body: {
        fullName: 'Efe Özkan',
        email: 'efe.ozkan@cagdasmuzik.com',
        password: 'StrongPassword123!',
      },
    });
    assert.equal(boot.status, 201);
    founderToken = boot.json.token;

    const unitsRes = await apiCall('/api/units', { token: founderToken });
    const units = unitsRes.json.units as any[];
    commsUnitId = units.find((u) => u.slug === 'kurumsal-iletisim').id;
    eventUnitId = units.find((u) => u.slug === 'etkinlik-yonetimi').id;

    async function createUserViaInvite(
      fullName: string,
      email: string,
      globalRole: string,
      unitId?: number,
    ): Promise<{ token: string; userId: number }> {
      const inv = await apiCall('/api/auth/invitations', {
        method: 'POST',
        token: founderToken,
        body: { email, fullName, globalRole, unitId },
      });
      assert.equal(inv.status, 201, `Invite failed for ${email}: ${JSON.stringify(inv.json)}`);
      const acc = await apiCall('/api/auth/accept-invite', {
        method: 'POST',
        body: { token: inv.json.inviteToken, fullName, password: 'StrongPassword123!' },
      });
      assert.equal(acc.status, 201, `Accept failed for ${email}: ${JSON.stringify(acc.json)}`);
      return { token: acc.json.token, userId: acc.json.user.id };
    }

    const sg = await createUserViaInvite('Pınar Azizoğlu', 'pinar.v41@cagdasmuzik.com', 'secretary_general');
    sgToken = sg.token;
    sgUserId = sg.userId;

    // Grant explicit revocable SG memberships on SanatSahnede & OyunEkipman.com ONLY
    for (const slug of ['sanatsahnede', 'oyunekipman']) {
      const grant = await apiCall(`/api/v4/entities/${slug}/memberships`, {
        method: 'POST',
        token: founderToken,
        body: { userId: sgUserId, roleKey: 'operations', title: 'Genel Sekreter — Operasyon Destek' },
      });
      assert.equal(grant.status, 201);
    }

    const coord = await createUserViaInvite('İletişim Koordinatörü', 'koord.v41@cagdasmuzik.com', 'coordinator', commsUnitId);
    coordToken = coord.token;
    coordUserId = coord.userId;
    const assignCoord = await apiCall(`/api/units/${commsUnitId}/coordinator`, {
      method: 'PUT',
      token: founderToken,
      body: { userId: coordUserId },
    });
    assert.equal(assignCoord.status, 200);

    const mem = await createUserViaInvite('İletişim Üyesi', 'uye.v41@cagdasmuzik.com', 'member', commsUnitId);
    memberToken = mem.token;
    memberUserId = mem.userId;

    const pCounsel = await createUserViaInvite('Av. Parantez', 'parantez.hukuk@example.org', 'external_collaborator');
    parantezCounselToken = pCounsel.token;
    parantezCounselId = pCounsel.userId;
    const gP = await apiCall('/api/v4/entities/parantez/memberships', {
      method: 'POST',
      token: founderToken,
      body: { userId: parantezCounselId, roleKey: 'legal_counsel_parantez', title: 'Parantez Hukuk Danışmanı' },
    });
    assert.equal(gP.status, 201);

    const cCounsel = await createUserViaInvite('Av. CMP', 'cmp.hukuk@example.org', 'external_collaborator');
    cmpCounselToken = cCounsel.token;
    cmpCounselId = cCounsel.userId;
    const gC = await apiCall('/api/v4/entities/cmp/memberships', {
      method: 'POST',
      token: founderToken,
      body: { userId: cmpCounselId, roleKey: 'legal_counsel_cmp', title: 'CMP Hukuk Danışmanı' },
    });
    assert.equal(gC.status, 201);

    const vLead = await createUserViaInvite('Girişim Lideri', 'lider.v41@cagdasmuzik.com', 'member', eventUnitId);
    ventureLeadToken = vLead.token;
    ventureLeadId = vLead.userId;
    const gL = await apiCall('/api/v4/entities/sanatsahnede/memberships', {
      method: 'POST',
      token: founderToken,
      body: { userId: ventureLeadId, roleKey: 'lead', title: 'SanatSahnede Girişim Lideri' },
    });
    assert.equal(gL.status, 201);
  });

  after(async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('1. Legal Counsel landing & strict cross-isolation: lands on /legal, isExternalArtist=false, cross-scope=403', async () => {
    const meP = await apiCall('/api/auth/me', { token: parantezCounselToken });
    assert.equal(meP.status, 200);
    assert.equal(meP.json.defaultRoute, '/legal');
    assert.equal(meP.json.dashboardPersona, 'legal_counsel');
    assert.equal(meP.json.isExternalArtist, false);

    const meC = await apiCall('/api/auth/me', { token: cmpCounselToken });
    assert.equal(meC.status, 200);
    assert.equal(meC.json.defaultRoute, '/legal');
    assert.equal(meC.json.dashboardPersona, 'legal_counsel');
    assert.equal(meC.json.isExternalArtist, false);

    // Parantez counsel can access parantez_legal, NEVER cmp_legal
    const okP = await apiCall('/api/v4/legal/parantez_legal', { token: parantezCounselToken });
    assert.equal(okP.status, 200);
    const blockedP = await apiCall('/api/v4/legal/cmp_legal', { token: parantezCounselToken });
    assert.equal(blockedP.status, 403);

    // CMP counsel can access cmp_legal, NEVER parantez_legal
    const okC = await apiCall('/api/v4/legal/cmp_legal', { token: cmpCounselToken });
    assert.equal(okC.status, 200);
    const blockedC = await apiCall('/api/v4/legal/parantez_legal', { token: cmpCounselToken });
    assert.equal(blockedC.status, 403);
  });

  it('2. Action-based Unit RBAC: plain member receives 403 on creating projects/events or updating unit operational status', async () => {
    const projDeny = await apiCall('/api/projects', {
      method: 'POST',
      token: memberToken,
      body: { unitId: commsUnitId, title: 'Yetkisiz Proje Denemesi' },
    });
    assert.equal(projDeny.status, 403);

    const eventDeny = await apiCall('/api/events', {
      method: 'POST',
      token: memberToken,
      body: { unitId: commsUnitId, title: 'Yetkisiz Etkinlik Denemesi', eventDate: '2026-06-01' },
    });
    assert.equal(eventDeny.status, 403);

    const statusDeny = await apiCall(`/api/v41/units/${commsUnitId}/status`, {
      method: 'PATCH',
      token: memberToken,
      body: { operationalStatus: 'planning' },
    });
    assert.equal(statusDeny.status, 403);

    // Coordinator succeeds on own unit
    const statusOk = await apiCall(`/api/v41/units/${commsUnitId}/status`, {
      method: 'PATCH',
      token: coordToken,
      body: { operationalStatus: 'needs_support', operationalStatusNote: 'Yeni sezon görselleri için destek bekleniyor' },
    });
    assert.equal(statusOk.status, 200);
    assert.equal(statusOk.json.operationalStatus, 'needs_support');
  });

  it('3. 8-step operational chain: Founder Instant Directive -> SG Desk -> Task -> Coordinator assigns -> Request Feedback -> Member submits feedback', async () => {
    const idemKey = `v41-test-chain-${Date.now()}`;
    const dirRes = await apiCall('/api/v41/quick-capture/instant', {
      method: 'POST',
      token: founderToken,
      body: {
        rawText: 'Pınar acil sezon basın bülteni metnini Kurumsal İletişime ilet',
        actionMode: 'sg',
        unitId: commsUnitId,
        idempotencyKey: idemKey,
      },
    });
    assert.equal(dirRes.status, 201);
    assert.equal(dirRes.json.recordType, 'directive');
    const directiveId = dirRes.json.id;

    // Duplicate submission with same idempotencyKey must NOT create a second record
    const dupRes = await apiCall('/api/v41/quick-capture/instant', {
      method: 'POST',
      token: founderToken,
      body: {
        rawText: 'Pınar acil sezon basın bülteni metnini Kurumsal İletişime ilet',
        actionMode: 'sg',
        unitId: commsUnitId,
        idempotencyKey: idemKey,
      },
    });
    assert.equal(dupRes.status, 200);
    assert.equal(dupRes.json.duplicate, true);
    assert.equal(dupRes.json.id, directiveId);

    // SG converts directive into a unit task
    const convertRes = await apiCall(`/api/v4/sg-desk/directives/${directiveId}`, {
      method: 'PATCH',
      token: sgToken,
      body: {
        convertToTask: true,
        unitId: commsUnitId,
        status: 'delegated',
        sgNotes: 'Kurumsal İletişim birimine aktarıldı.',
      },
    });
    assert.equal(convertRes.status, 200);
    const taskId = Number(convertRes.json.linkedTaskId);
    assert.ok(taskId > 0);

    // Coordinator assigns task to plain member
    const assignRes = await apiCall(`/api/tasks/${taskId}`, {
      method: 'PATCH',
      token: coordToken,
      body: { assigneeId: memberUserId, workflowStage: 'assigned' },
    });
    assert.equal(assignRes.status, 200);

    // Coordinator requests feedback from member
    const reqFb = await apiCall(`/api/tasks/${taskId}/request-feedback`, {
      method: 'POST',
      token: coordToken,
      body: { note: 'İlk paragraf tonlamasını kontrol edip geri bildirim paylaşır mısın?' },
    });
    assert.equal(reqFb.status, 200);
    assert.equal(reqFb.json.workflowStage, 'feedback_requested');

    // Member submits feedback
    const subFb = await apiCall(`/api/tasks/${taskId}/submit-feedback`, {
      method: 'POST',
      token: memberToken,
      body: { response: 'Taslak metni güncelledim ve yayına hazır hale getirdim.' },
    });
    assert.equal(subFb.status, 200);
    assert.equal(subFb.json.workflowStage, 'pending_approval');

    // Verify task record reflects full chain for Coordinator, SG, and Founder
    const listCoord = await apiCall('/api/tasks', { token: coordToken });
    const updatedTask = (listCoord.json.tasks as any[]).find((t) => t.id === taskId);
    assert.ok(updatedTask);
    assert.equal(updatedTask.workflowStage, 'pending_approval');
    assert.equal(updatedTask.feedbackResponse, 'Taslak metni güncelledim ve yayına hazır hale getirdim.');
  });

  it('4. Explicit SG Venture Grants (OyunEkipman.com & SanatSahnede), new venture isolation, revocability & Venture Role Guard', async () => {
    const sgEntities = await apiCall('/api/v4/entities', { token: sgToken });
    assert.equal(sgEntities.status, 200);
    const ventures = (sgEntities.json.entities as any[]).filter((e) => e.entityType === 'venture');
    const slugs = ventures.map((v) => v.slug);
    assert.ok(slugs.includes('sanatsahnede'));
    assert.ok(slugs.includes('oyunekipman'));
    const oyun = ventures.find((v) => v.slug === 'oyunekipman');
    assert.equal(oyun.name, 'OyunEkipman.com');

    // Founder creates a brand-new venture -> SG must NOT get automatic access (403)
    const createNew = await apiCall('/api/v4/entities', {
      method: 'POST',
      token: founderToken,
      body: {
        name: 'Yeni Kültür Girişimi',
        slug: 'yeni-kultur-girisimi',
        entityType: 'venture',
        description: 'Bağımsız yeni girişim',
        stage: 'idea',
      },
    });
    assert.equal(createNew.status, 201);

    const sgBlockedNew = await apiCall('/api/v4/ventures/yeni-kultur-girisimi', { token: sgToken });
    assert.equal(sgBlockedNew.status, 403);

    // Venture Lead adds a team member with custom title & operations role (201)
    const addOp = await apiCall('/api/v4/entities/sanatsahnede/memberships', {
      method: 'POST',
      token: ventureLeadToken,
      body: { userId: memberUserId, roleKey: 'operations', title: 'Girişim Operasyon Uzmanı' },
    });
    assert.equal(addOp.status, 201);

    // Venture Lead attempts to grant 'founder' role -> MUST be blocked (403)
    const founderRoleBlocked = await apiCall('/api/v4/entities/sanatsahnede/memberships', {
      method: 'POST',
      token: ventureLeadToken,
      body: { userId: coordUserId, roleKey: 'founder', title: 'Sahte Kurucu Denemesi' },
    });
    assert.equal(founderRoleBlocked.status, 403);

    // Revoke SG membership on OyunEkipman.com -> SG immediately loses access (403)
    const revokeSg = await apiCall('/api/v4/entities/oyunekipman/memberships', {
      method: 'POST',
      token: founderToken,
      body: { userId: sgUserId, roleKey: 'operations', status: 'inactive' },
    });
    assert.ok(revokeSg.status === 200 || revokeSg.status === 201);

    const sgAfterRevoke = await apiCall('/api/v4/ventures/oyunekipman', { token: sgToken });
    assert.equal(sgAfterRevoke.status, 403);
  });

  it('5. CMP\'de Şu An pulse, controlled "Görev Almak İstiyorum" workflow, and SG Operational Reports', async () => {
    // Coordinator posts an open support opportunity
    const oppRes = await apiCall('/api/v41/opportunities', {
      method: 'POST',
      token: coordToken,
      body: {
        unitId: commsUnitId,
        title: 'Konser afişi metin redaksiyonu',
        description: 'Kısa tanıtım metni son okuması',
        effortLevel: 'low',
      },
    });
    assert.equal(oppRes.status, 201);
    const oppId = oppRes.json.id;

    // Member reads pulse and clicks "Görev Almak İstiyorum"
    const pulse = await apiCall('/api/v41/pulse', { token: memberToken });
    assert.equal(pulse.status, 200);
    assert.ok(Array.isArray(pulse.json.units) && pulse.json.units.length >= 5);
    assert.ok(pulse.json.opportunities.some((o: any) => o.id === oppId));

    const interestRes = await apiCall(`/api/v41/opportunities/${oppId}/interest`, {
      method: 'POST',
      token: memberToken,
      body: { note: 'Bu hafta 3 saat ayırabilirim.' },
    });
    assert.equal(interestRes.status, 201);
    const interestId = interestRes.json.id;

    // Coordinator approves interest -> real assigned task created
    const approveRes = await apiCall(`/api/v41/opportunities/interests/${interestId}`, {
      method: 'PATCH',
      token: coordToken,
      body: { status: 'accepted', createTask: true },
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.json.status, 'accepted');
    assert.ok(approveRes.json.createdTaskId > 0);

    // SG generates weekly operational report & sends to Founder; plain member gets 403
    const memberRepDeny = await apiCall('/api/v41/sg/reports/generate', {
      method: 'POST',
      token: memberToken,
      body: { periodType: 'weekly', sendToFounder: true },
    });
    assert.equal(memberRepDeny.status, 403);

    const sgRep = await apiCall('/api/v41/sg/reports/generate', {
      method: 'POST',
      token: sgToken,
      body: { periodType: 'weekly', sendToFounder: true },
    });
    assert.equal(sgRep.status, 201);
    assert.ok(sgRep.json.sentToFounderAt);
  });
});
