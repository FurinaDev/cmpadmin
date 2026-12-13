import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmp-core-v400-'));
process.env.CMP_DB_PATH = path.join(tempDir, 'v400.sqlite');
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

describe('CMP OS v4.0.0 — Multi-Entity, Parantez, Ventures BMC, Legal Cross-Isolation, SG Desk, Capacity & Delegated Mail E2E', () => {
  let founderToken = '';
  let sgToken = '';
  let memberToken = '';
  let parantezCounselToken = '';
  let cmpCounselToken = '';
  let advisoryToken = '';

  let sgUserId = 0;
  let parantezCounselId = 0;
  let cmpCounselId = 0;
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
    ): Promise<{ token: string; userId: number }> {
      const inv = await apiCall('/api/auth/invitations', {
        method: 'POST',
        token: founderToken,
        body: { email, fullName, globalRole },
      });
      assert.equal(inv.status, 201, `Invite failed for ${email}: ${JSON.stringify(inv.json)}`);
      const acc = await apiCall('/api/auth/accept-invite', {
        method: 'POST',
        body: { token: inv.json.inviteToken, fullName, password: 'StrongPassword123!' },
      });
      assert.equal(acc.status, 201, `Accept failed for ${email}: ${JSON.stringify(acc.json)}`);
      return { token: acc.json.token, userId: acc.json.user.id };
    }

    const sg = await createUserViaInvite('Pınar Azizoğlu', 'pinar.azizoglu@cagdasmuzik.com', 'secretary_general');
    sgToken = sg.token;
    sgUserId = sg.userId;

    const mem = await createUserViaInvite('Birim Üyesi Test', 'uye.v4@cagdasmuzik.com', 'member');
    memberToken = mem.token;

    const adv = await createUserViaInvite('Danışma Kurulu Test', 'danisma.v4@cagdasmuzik.com', 'advisory_board');
    advisoryToken = adv.token;

    const pCounsel = await createUserViaInvite('Av. Parantez Test', 'av.parantez@example.org', 'external_collaborator');
    parantezCounselToken = pCounsel.token;
    parantezCounselId = pCounsel.userId;

    const cCounsel = await createUserViaInvite('Av. CMP Test', 'av.cmp@example.org', 'external_collaborator');
    cmpCounselToken = cCounsel.token;
    cmpCounselId = cCounsel.userId;

    // Assign scoped legal counsel memberships
    const assignP = await apiCall('/api/v4/entities/parantez/memberships', {
      method: 'POST',
      token: founderToken,
      body: { userId: parantezCounselId, roleKey: 'legal_counsel_parantez', title: 'Parantez Hukuk Danışmanı' },
    });
    assert.equal(assignP.status, 201);

    const assignC = await apiCall('/api/v4/entities/cmp/memberships', {
      method: 'POST',
      token: founderToken,
      body: { userId: cmpCounselId, roleKey: 'legal_counsel_cmp', title: 'CMP Hukuk Danışmanı' },
    });
    assert.equal(assignC.status, 201);
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it('enforces multi-entity isolation for Parantez Derneği and Ventures, and supports dynamic venture creation + Business Model Canvas', async () => {
    // Member without Parantez membership receives 403
    const memberParantez = await apiCall('/api/v4/parantez/overview', { token: memberToken });
    assert.equal(memberParantez.status, 403);

    // Founder accesses Parantez, creates founding item & isolated finance record
    const founderParantez = await apiCall('/api/v4/parantez/overview', { token: founderToken });
    assert.equal(founderParantez.status, 200);
    assert.equal(founderParantez.json.entity.legalStatus, 'pre_incorporation');
    assert.equal(founderParantez.json.financeSummary.isolatedFromCmp, true);

    const fi = await apiCall('/api/v4/parantez/founding-items', {
      method: 'POST',
      token: founderToken,
      body: { category: 'document', title: 'Kuruluş Bildirimi ve 7 Kurucu İmzası', status: 'in_progress' },
    });
    assert.equal(fi.status, 201);

    const pf = await apiCall('/api/v4/parantez/finances', {
      method: 'POST',
      token: founderToken,
      body: { entryType: 'founding_support', title: 'CMP Kuruluş Desteği', amount: 15000 },
    });
    assert.equal(pf.status, 201);

    // Dynamic new venture + Business Model Canvas persistence
    const newVenture = await apiCall('/api/v4/entities', {
      method: 'POST',
      token: founderToken,
      body: { name: 'AkustikLab', entityType: 'venture', stage: 'fikir', vision: 'Akustik eğitim araçları' },
    });
    assert.equal(newVenture.status, 201);
    assert.equal(newVenture.json.slug, 'akustiklab');

    const bmcSave = await apiCall('/api/v4/ventures/sanatsahnede/canvas', {
      method: 'PUT',
      token: founderToken,
      body: {
        blockKey: 'value_propositions',
        cards: [{ id: 'c1', text: 'Bağımsız müzisyenler ve mekanlar için şeffaf sahne eşleştirme' }],
      },
    });
    assert.equal(bmcSave.status, 200);

    const ventureRead = await apiCall('/api/v4/ventures/sanatsahnede', { token: founderToken });
    assert.equal(ventureRead.status, 200);
    assert.equal(ventureRead.json.canvas.value_propositions.length, 1);

    // Unassigned member cannot access venture
    const memberVenture = await apiCall('/api/v4/ventures/sanatsahnede', { token: memberToken });
    assert.equal(memberVenture.status, 403);
  });

  it('strictly isolates Parantez Legal Counsel and CMP Legal Counsel workspaces (403 cross-scope)', async () => {
    const pCreate = await apiCall('/api/v4/legal/parantez_legal/cases', {
      method: 'POST',
      token: parantezCounselToken,
      body: { category: 'bylaws', title: 'Parantez Tüzük Taslağı İncelemesi' },
    });
    assert.equal(pCreate.status, 201);

    // Parantez counsel CANNOT read or write CMP Legal
    const pCrossRead = await apiCall('/api/v4/legal/cmp_legal', { token: parantezCounselToken });
    assert.equal(pCrossRead.status, 403);

    // CMP counsel CAN read/write CMP Legal, CANNOT read Parantez Legal
    const cCreate = await apiCall('/api/v4/legal/cmp_legal/cases', {
      method: 'POST',
      token: cmpCounselToken,
      body: { category: 'artist_agreement', title: 'Sanatçı Telif Sözleşmesi Taslağı' },
    });
    assert.equal(cCreate.status, 201);

    const cCrossRead = await apiCall('/api/v4/legal/parantez_legal', { token: cmpCounselToken });
    assert.equal(cCrossRead.status, 403);

    // Advisory board blocked from both
    assert.equal((await apiCall('/api/v4/legal/cmp_legal', { token: advisoryToken })).status, 403);
    assert.equal((await apiCall('/api/v4/legal/parantez_legal', { token: advisoryToken })).status, 403);
  });

  it('routes Founder Quick Capture directives to SG Command Desk and converts them to linked tasks & escalations', async () => {
    const analyze = await apiCall('/api/v4/quick-capture/analyze', {
      method: 'POST',
      token: founderToken,
      body: { rawText: 'Pınar acil sezon açılış konser afiş sürecini İletişim birimiyle takip et' },
    });
    assert.equal(analyze.status, 200);
    assert.equal(analyze.json.analysis.detectedKind, 'directive');
    assert.equal(analyze.json.analysis.routeToSgDesk, true);

    const commit = await apiCall('/api/v4/quick-capture/commit', {
      method: 'POST',
      token: founderToken,
      body: {
        rawText: analyze.json.analysis.rawText,
        detectedKind: 'directive',
        title: analyze.json.analysis.title,
        entitySlug: 'cmp',
        unitId: commsUnitId,
        priority: 'critical',
        routeToSgDesk: true,
      },
    });
    assert.equal(commit.status, 201);
    assert.equal(commit.json.routedTo, 'sg_desk');

    // Member cannot access SG Desk
    assert.equal((await apiCall('/api/v4/sg-desk/overview', { token: memberToken })).status, 403);

    // SG reviews directive and converts to linked task
    const desk = await apiCall('/api/v4/sg-desk/overview', { token: sgToken });
    assert.equal(desk.status, 200);
    assert.ok(desk.json.directives.some((d: any) => d.id === commit.json.id));

    const convert = await apiCall(`/api/v4/sg-desk/directives/${commit.json.id}`, {
      method: 'PATCH',
      token: sgToken,
      body: { convertToTask: true, sgNotes: 'İletişim Koordinatörlüğüne görev açıldı.' },
    });
    assert.equal(convert.status, 200);
    assert.ok(convert.json.linkedTaskId > 0);
  });

  it('calculates real capacity & risk, progressive Comms shoot calendar sync, Event Technical Rider share token, and delegated Founder mailbox RBAC', async () => {
    // 1. Capacity API returns honest null ("Veri yetersiz") when no member weekly hours exist
    const capRes = await apiCall('/api/v4/capacity/units?days=14', { token: founderToken });
    assert.equal(capRes.status, 200);
    assert.ok(Array.isArray(capRes.json.units) && capRes.json.units.length >= 5);
    assert.equal(capRes.json.units[0].capacityUtilizationPct, null);
    assert.equal(capRes.json.units[0].capacityLabel, 'Veri yetersiz');
    assert.equal((await apiCall('/api/v4/capacity/units', { token: advisoryToken })).status, 403);

    // 2. Comms progressive production + shootDate calendar & prep task sync
    const createContent = await apiCall('/api/unit-modules/comms/content', {
      method: 'POST',
      token: founderToken,
      body: { title: 'Sezon Tanıtım Videosu – Instagram Reels', channel: 'instagram' },
    });
    assert.equal(createContent.status, 201);
    const contentId = createContent.json.id;

    const prodUpdate = await apiCall(`/api/v4/comms/content/${contentId}/production`, {
      method: 'PATCH',
      token: founderToken,
      body: {
        targetAudience: 'Genç dinleyiciler',
        contentFormat: 'Reels 9:16',
        shootDate: '2026-06-15',
        shootTime: '14:00',
        shootLocation: 'Süreyya Operası Fuaye',
        equipment: ['Sony FX3', 'Yaka Mikrofonu'],
      },
    });
    assert.equal(prodUpdate.status, 200);
    assert.equal(prodUpdate.json.calendarSynced, true);
    assert.equal(prodUpdate.json.prepTaskCreated, true);

    // 3. Event Technical Rider + public read-only share token
    const evCreate = await apiCall('/api/events', {
      method: 'POST',
      token: founderToken,
      body: { title: 'Çağdaş Oda Müziği Akşamı', eventType: 'concert', unitId: eventUnitId, eventDate: '2026-06-20', venue: 'CRR' },
    });
    assert.equal(evCreate.status, 201);
    const evId = evCreate.json.id;

    const riderSave = await apiCall(`/api/v4/events/${evId}/technical-rider`, {
      method: 'PUT',
      token: founderToken,
      body: {
        instruments: ['Kuyruklu Piyano (442 Hz)', 'Viyolonsel'],
        audioLighting: ['2x Kondenser Mikrofon', 'Sıcak Sahne Işığı'],
        stageItems: ['6x Nota Sehpası', '6x Sahne Sandalyesi'],
        runOfShow: [{ time: '18:00', item: 'Soundcheck' }, { time: '20:00', item: 'Konser Başlangıcı' }],
        generalNotes: 'Sessiz klima modu talep edilir.',
      },
    });
    assert.equal(riderSave.status, 200);

    const shareRes = await apiCall(`/api/v4/events/${evId}/rider-share-token`, {
      method: 'POST',
      token: founderToken,
    });
    assert.equal(shareRes.status, 200);
    assert.ok(shareRes.json.token.length >= 24);

    // Public read-only fetch requires NO auth token
    const pubRider = await apiCall(`/api/public/rider/${shareRes.json.token}`);
    assert.equal(pubRider.status, 200);
    assert.equal(pubRider.json.readOnly, true);
    assert.equal(pubRider.json.rider.instruments.length, 2);

    // 4. Delegated Founder Mailbox RBAC
    const sgMailBefore = await apiCall('/api/v4/mail/accessible', { token: sgToken });
    assert.equal(sgMailBefore.status, 200);
    assert.equal(
      sgMailBefore.json.mailboxes.some((m: any) => m.email === 'pinar.azizoglu@cagdasmuzik.com'),
      true,
    );
    assert.equal(
      sgMailBefore.json.mailboxes.some((m: any) => m.email === 'efe.ozkan@cagdasmuzik.com'),
      false,
    );

    // SG cannot self-grant delegation (403)
    const selfGrant = await apiCall('/api/v4/mail/delegations', {
      method: 'PUT',
      token: sgToken,
      body: { mailboxEmail: 'efe.ozkan@cagdasmuzik.com', delegateUserId: sgUserId, canRead: true },
    });
    assert.equal(selfGrant.status, 403);

    // Founder grants delegation to SG
    const grant = await apiCall('/api/v4/mail/delegations', {
      method: 'PUT',
      token: founderToken,
      body: {
        mailboxEmail: 'efe.ozkan@cagdasmuzik.com',
        delegateUserId: sgUserId,
        canRead: true,
        canDraft: true,
        canSend: false,
        isActive: true,
      },
    });
    assert.equal(grant.status, 200);

    const sgMailAfter = await apiCall('/api/v4/mail/accessible', { token: sgToken });
    assert.equal(sgMailAfter.status, 200);
    assert.equal(sgMailAfter.json.mailboxes[0].email, 'pinar.azizoglu@cagdasmuzik.com');
    const delegatedFounder = sgMailAfter.json.mailboxes.find(
      (m: any) => m.email === 'efe.ozkan@cagdasmuzik.com',
    );
    assert.ok(delegatedFounder);
    assert.equal(delegatedFounder.isDelegated, true);

    // Honest Integrations Registry
    const reg = await apiCall('/api/v4/integrations/registry', { token: founderToken });
    assert.equal(reg.status, 200);
    assert.ok(reg.json.integrations.some((i: any) => i.id === 'canva_education' && i.status === 'link_workflow'));
    assert.ok(reg.json.integrations.some((i: any) => i.id === 'mobilet_ticketing' && i.status === 'csv_qr_workflow'));
  });
});
