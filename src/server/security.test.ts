import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';

// Configure isolated temporary DB and uploads directory BEFORE importing db/routes
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmp-core-sec-test-'));
process.env.CMP_DB_PATH = path.join(tempDir, 'test.sqlite');
process.env.CMP_UPLOAD_DIR = path.join(tempDir, 'uploads');

let server: Server;
let baseUrl = '';

async function httpJson(
  urlPath: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string;
    cookie?: string;
    headers?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.cookie) headers.Cookie = options.cookie;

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
  return { status: res.status, headers: res.headers, json, text };
}

describe('ÇMP Core HTTP Security, Isolation & Governance Integration Tests', () => {
  let gadToken = '';
  let gadCookie = '';
  let commsMemberToken = '';
  let hrMemberToken = '';
  let violinistToken = '';
  let cellistToken = '';

  let commsUnitId = 0;
  let hrUnitId = 0;
  let sanatUnitId = 0;
  let productionId = 0;
  let violinistUserId = 0;
  let cellistUserId = 0;
  let commsMemberId = 0;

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

    // 1. Bootstrap General Artistic Director
    const boot = await httpJson('/api/auth/bootstrap', {
      method: 'POST',
      body: {
        fullName: 'Genel Sanat Yönetmeni Test',
        email: 'gad@cagdasmuzik.com',
        password: 'StrongPassword123!',
      },
    });
    assert.equal(boot.status, 201);
    gadToken = boot.json.token;
    const setCookie = boot.headers.get('set-cookie') || '';
    gadCookie = setCookie.split(';')[0];
    assert.match(setCookie, /HttpOnly/i);

    // Fetch canonical units
    const unitsRes = await httpJson('/api/units', { token: gadToken });
    const units = unitsRes.json.units as any[];
    commsUnitId = units.find((u) => u.slug === 'kurumsal-iletisim').id;
    hrUnitId = units.find((u) => u.slug === 'insan-kaynaklari').id;
    sanatUnitId = units.find((u) => u.slug === 'sanat').id;

    // Helper to invite & activate user
    const createUser = async (email: string, fullName: string, globalRole: string, unitId: number | null) => {
      const inv = await httpJson('/api/auth/invitations', {
        method: 'POST',
        token: gadToken,
        body: { email, fullName, globalRole, unitId },
      });
      assert.equal(inv.status, 201);
      const acc = await httpJson('/api/auth/accept-invite', {
        method: 'POST',
        body: { token: inv.json.inviteToken, fullName, password: 'MemberPassword123!' },
      });
      assert.equal(acc.status, 201);
      return { token: acc.json.token as string, userId: acc.json.user.id as number };
    };

    const comms = await createUser('comms@cagdasmuzik.com', 'İletişim Üyesi', 'member', commsUnitId);
    commsMemberToken = comms.token;
    commsMemberId = comms.userId;

    const hr = await createUser('hr@cagdasmuzik.com', 'İK Üyesi', 'member', hrUnitId);
    hrMemberToken = hr.token;

    const violin = await createUser('violin@cagdasmuzik.com', 'Keman İcracısı', 'ensemble_only', null);
    violinistToken = violin.token;
    violinistUserId = violin.userId;

    const cello = await createUser('cello@cagdasmuzik.com', 'Viyolonsel İcracısı', 'ensemble_only', null);
    cellistToken = cello.token;
    cellistUserId = cello.userId;

    // Create Ensemble production explicitly (zero fabricated bootstrap fixtures)
    const prodCreate = await httpJson('/api/ensemble/productions', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'Test Çağdaş Müzik Konseri',
        concertDate: '2027-03-15',
        venue: 'Test Salonu',
        programNotes: 'Entegrasyon testi prodüksiyonu',
      },
    });
    assert.equal(prodCreate.status, 201);
    productionId = prodCreate.json.id;

    await httpJson('/api/ensemble/assignments', {
      method: 'POST',
      token: gadToken,
      body: { productionId, userId: violinistUserId, ensembleRole: 'performer', instrument: 'Keman' },
    });
    await httpJson('/api/ensemble/assignments', {
      method: 'POST',
      token: gadToken,
      body: { productionId, userId: cellistUserId, ensembleRole: 'performer', instrument: 'Viyolonsel' },
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('rejects unauthenticated requests with 401', async () => {
    const res = await httpJson('/api/tasks');
    assert.equal(res.status, 401);
  });

  it('enforces CSRF protection on cookie-authenticated mutations', async () => {
    // Without X-Requested-With or Origin -> 403
    const blocked = await httpJson('/api/announcements', {
      method: 'POST',
      cookie: gadCookie,
      body: { title: 'CSRF Test', body: 'Should be rejected' },
    });
    assert.equal(blocked.status, 403);

    // With X-Requested-With: XMLHttpRequest -> 201
    const allowed = await httpJson('/api/announcements', {
      method: 'POST',
      cookie: gadCookie,
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      body: { title: 'Resmi Duyuru', body: 'CSRF doğrulandı', audienceType: 'organization' },
    });
    assert.equal(allowed.status, 201);
  });

  it('blocks non-executives from Executive Board resolutions, audit logs, and org announcements', async () => {
    const resResolutions = await httpJson('/api/resolutions', { token: commsMemberToken });
    assert.equal(resResolutions.status, 403);

    const resAudit = await httpJson('/api/audit-logs', { token: commsMemberToken });
    assert.equal(resAudit.status, 403);

    const resAnn = await httpJson('/api/announcements', {
      method: 'POST',
      token: commsMemberToken,
      body: { title: 'Unauthorized Org Announcement', body: 'Nope', audienceType: 'organization' },
    });
    assert.equal(resAnn.status, 403);
  });

  it('enforces strict confidential HR and cross-unit isolation (workspace, documents, search)', async () => {
    // Non-HR member blocked from HR applications
    const blockedHr = await httpJson('/api/unit-modules/hr/applications', { token: commsMemberToken });
    assert.equal(blockedHr.status, 403);

    // HR member allowed
    const allowedHr = await httpJson('/api/unit-modules/hr/applications', { token: hrMemberToken });
    assert.equal(allowedHr.status, 200);

    // Non-HR member blocked from HR unit workspace
    const blockedWorkspace = await httpJson('/api/units/insan-kaynaklari/workspace', { token: commsMemberToken });
    assert.equal(blockedWorkspace.status, 403);

    // GAD uploads a confidential HR unit document with real file bytes
    const docCreate = await httpJson('/api/documents', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'GIZLI_KVKK_BASVURU_RAPORU_99',
        category: 'İnsan Kaynakları',
        unitId: hrUnitId,
        accessLevel: 'unit',
        file: {
          fileName: 'kvkk-rapor.txt',
          mimeType: 'text/plain',
          contentBase64: Buffer.from('CONFIDENTIAL_HR_DATA').toString('base64'),
        },
      },
    });
    assert.equal(docCreate.status, 201);
    const hrDocId = docCreate.json.id;

    // Comms member cannot download HR unit doc or find it via /api/search
    const dlBlocked = await httpJson(`/api/documents/${hrDocId}/download`, { token: commsMemberToken });
    assert.equal(dlBlocked.status, 403);

    const searchComms = await httpJson('/api/search?q=GIZLI_KVKK', { token: commsMemberToken });
    assert.equal(searchComms.status, 200);
    assert.equal(searchComms.json.results.length, 0);

    // HR member CAN download and find it
    const dlAllowed = await httpJson(`/api/documents/${hrDocId}/download`, { token: hrMemberToken });
    assert.equal(dlAllowed.status, 200);
    assert.equal(dlAllowed.text, 'CONFIDENTIAL_HR_DATA');
  });

  it('supports multi-unit coordinators while deduplicating Executive Board roster (Stage 1A)', async () => {
    const first = await httpJson(`/api/units/${commsUnitId}/coordinator`, {
      method: 'POST',
      token: gadToken,
      body: { userId: commsMemberId },
    });
    assert.equal(first.status, 200);

    // Stage 1A: the SAME user CAN also be appointed coordinator of Sanat simultaneously
    const second = await httpJson(`/api/units/${sanatUnitId}/coordinator`, {
      method: 'POST',
      token: gadToken,
      body: { userId: commsMemberId },
    });
    assert.equal(second.status, 200);

    // Verify deduplicated Executive Board roster lists the multi-unit coordinator ONCE with 2 coordinated units
    const boardRes = await httpJson('/api/executive-board', { token: gadToken });
    assert.equal(boardRes.status, 200);
    const matchingMembers = (boardRes.json.members as any[]).filter((m) => Number(m.userId) === commsMemberId);
    assert.equal(matchingMembers.length, 1);
    assert.equal(matchingMembers[0].coordinatedUnits.length, 2);

    // Verify /api/auth/me reflects both coordinated units and Executive Board status
    const meRes = await httpJson('/api/auth/me', { token: commsMemberToken });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json.coordinatorUnits.length, 2);
    assert.equal(meRes.json.isExecutiveBoardMember, true);

    // Clean up second unit coordinator & membership so subsequent Sanat unit isolation tests remain strictly isolated
    const delSecondCoord = await httpJson(`/api/units/${sanatUnitId}/coordinator`, {
      method: 'DELETE',
      token: gadToken,
    });
    assert.equal(delSecondCoord.status, 200);
    const restoreUnits = await httpJson(`/api/users/${commsMemberId}`, {
      method: 'PATCH',
      token: gadToken,
      body: { unitIds: [commsUnitId] },
    });
    assert.equal(restoreUnits.status, 200);
  });

  it('enforces strict Ensemble Consensus part & file download isolation', async () => {
    // Performer cannot upload scores
    const blockedUpload = await httpJson('/api/ensemble/scores', {
      method: 'POST',
      token: violinistToken,
      body: { productionId, workTitle: 'Unauthorized', partName: 'Keman', accessScope: 'part' },
    });
    assert.equal(blockedUpload.status, 403);

    // GAD uploads Violin part, Cello part, and Full Score with real files
    const violinUpload = await httpJson('/api/ensemble/scores', {
      method: 'POST',
      token: gadToken,
      body: {
        productionId,
        workTitle: 'Test Eseri',
        composerName: 'Besteci',
        version: 'v1.0',
        partName: 'Keman',
        accessScope: 'part',
        file: {
          fileName: 'keman-partisi.pdf',
          mimeType: 'application/pdf',
          contentBase64: Buffer.from('%PDF-VIOLIN-PART').toString('base64'),
        },
      },
    });
    assert.equal(violinUpload.status, 201);

    const celloUpload = await httpJson('/api/ensemble/scores', {
      method: 'POST',
      token: gadToken,
      body: {
        productionId,
        workTitle: 'Test Eseri',
        composerName: 'Besteci',
        version: 'v1.0',
        partName: 'Viyolonsel',
        accessScope: 'part',
        file: {
          fileName: 'viyolonsel-partisi.pdf',
          mimeType: 'application/pdf',
          contentBase64: Buffer.from('%PDF-CELLO-PART').toString('base64'),
        },
      },
    });
    assert.equal(celloUpload.status, 201);

    const fullScoreUpload = await httpJson('/api/ensemble/scores', {
      method: 'POST',
      token: gadToken,
      body: {
        productionId,
        workTitle: 'Test Eseri',
        composerName: 'Besteci',
        version: 'v1.0',
        partName: 'Tam Partitür',
        accessScope: 'full_score',
        file: {
          fileName: 'tam-partitur.pdf',
          mimeType: 'application/pdf',
          contentBase64: Buffer.from('%PDF-FULL-SCORE').toString('base64'),
        },
      },
    });
    assert.equal(fullScoreUpload.status, 201);

    // Violinist CAN download Violin part
    const dlViolin = await httpJson(`/api/ensemble/scores/${violinUpload.json.id}/download`, { token: violinistToken });
    assert.equal(dlViolin.status, 200);
    assert.equal(dlViolin.text, '%PDF-VIOLIN-PART');

    // Violinist CANNOT download Cello part or Full Score
    const dlCello = await httpJson(`/api/ensemble/scores/${celloUpload.json.id}/download`, { token: violinistToken });
    assert.equal(dlCello.status, 403);

    const dlFull = await httpJson(`/api/ensemble/scores/${fullScoreUpload.json.id}/download`, { token: violinistToken });
    assert.equal(dlFull.status, 403);
  });

  it('enforces strict CMP Connect private DM participant isolation even against executives', async () => {
    const conv = await httpJson('/api/connect/conversations', {
      method: 'POST',
      token: violinistToken,
      body: { participantIds: [cellistUserId] },
    });
    assert.equal(conv.status, 201);
    const convId = conv.json.id;

    const msg = await httpJson(`/api/connect/conversations/${convId}/messages`, {
      method: 'POST',
      token: violinistToken,
      body: { content: 'Prova öncesi yay işaretlerini kontrol edelim.' },
    });
    assert.equal(msg.status, 201);

    // Cellist (participant) can read
    const cellistRead = await httpJson(`/api/connect/conversations/${convId}/messages`, { token: cellistToken });
    assert.equal(cellistRead.status, 200);
    assert.equal(cellistRead.json.messages.length, 1);

    // General Artistic Director (NOT a participant) MUST be denied with 403!
    const gadRead = await httpJson(`/api/connect/conversations/${convId}/messages`, { token: gadToken });
    assert.equal(gadRead.status, 403);
  });

  it('enforces human approval gate before outbound mail send', async () => {
    const draft = await httpJson('/api/mail/messages', {
      method: 'POST',
      token: gadToken,
      body: {
        mailboxEmail: 'iletisim@cagdasmuzik.com',
        unitId: commsUnitId,
        direction: 'draft',
        toAddress: 'press@ornek.org',
        subject: 'Onay Kapısı Testi',
        bodyText: 'Taslak metin',
      },
    });
    assert.equal(draft.status, 201);
    const mailId = draft.json.id;

    // Attempting to send before approval -> 400
    const earlySend = await httpJson(`/api/mail/messages/${mailId}`, {
      method: 'PATCH',
      token: gadToken,
      body: { action: 'send' },
    });
    assert.equal(earlySend.status, 400);

    // Approve then send -> 200
    const approve = await httpJson(`/api/mail/messages/${mailId}`, {
      method: 'PATCH',
      token: gadToken,
      body: { action: 'approve' },
    });
    assert.equal(approve.status, 200);

    const send = await httpJson(`/api/mail/messages/${mailId}`, {
      method: 'PATCH',
      token: gadToken,
      body: { action: 'send' },
    });
    assert.equal(send.status, 200);
  });

  it('serves healthy /api/health probe and enforces Knowledge Base scope isolation', async () => {
    const health = await httpJson('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.status, 'ok');
    assert.equal(health.json.database.ok, true);

    // GAD creates an executive-only Knowledge Base article
    const execKb = await httpJson('/api/knowledge', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'Yürütme Kurulu Gizli Bütçe Yönergesi',
        category: 'Yönetişim',
        scope: 'executive',
        contentMd: 'Sadece üst yönetim erişebilir.',
      },
    });
    assert.equal(execKb.status, 201);

    // Regular non-board member (hrMemberToken) must NOT see executive KB article
    const memberKbList = await httpJson('/api/knowledge', { token: hrMemberToken });
    assert.equal(memberKbList.status, 200);
    assert.equal(
      memberKbList.json.articles.some((a: any) => a.id === execKb.json.id),
      false,
    );

    // GAD CAN see it
    const gadKbList = await httpJson('/api/knowledge', { token: gadToken });
    assert.equal(
      gadKbList.json.articles.some((a: any) => a.id === execKb.json.id),
      true,
    );
  });

  it('generates real QR codes for Event Check-In and prevents duplicate check-in state corruption', async () => {
    const ev = await httpJson('/api/events', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'QR Test Konseri',
        eventDate: '2027-04-20T20:00',
        venue: 'İstanbul Salon',
        capacity: 120,
      },
    });
    assert.equal(ev.status, 201);
    const eventId = ev.json.id;

    const att = await httpJson(`/api/events/${eventId}/attendees`, {
      method: 'POST',
      token: gadToken,
      body: { fullName: 'Test Dinleyici', email: 'dinleyici@ornek.org' },
    });
    assert.equal(att.status, 201);
    assert.match(att.json.qrDataUrl, /^data:image\/png;base64,/);
    const code = att.json.checkinCode;

    const firstScan = await httpJson(`/api/events/${eventId}/checkin`, {
      method: 'POST',
      token: gadToken,
      body: { checkinCode: code },
    });
    assert.equal(firstScan.status, 200);
    assert.equal(firstScan.json.alreadyCheckedIn, false);

    const secondScan = await httpJson(`/api/events/${eventId}/checkin`, {
      method: 'POST',
      token: gadToken,
      body: { checkinCode: code },
    });
    assert.equal(secondScan.status, 200);
    assert.equal(secondScan.json.alreadyCheckedIn, true);
  });

  it('prevents overlapping resource reservations with 409 Conflict', async () => {
    const resCreate = await httpJson('/api/resources', {
      method: 'POST',
      token: gadToken,
      body: { name: 'Zoom H6 Kayıt Cihazı', category: 'equipment', location: 'Depo A' },
    });
    assert.equal(resCreate.status, 201);
    const resourceId = resCreate.json.id;

    const r1 = await httpJson(`/api/resources/${resourceId}/reservations`, {
      method: 'POST',
      token: gadToken,
      body: { purpose: 'Prova Kaydı', startAt: '2027-05-01T14:00', endAt: '2027-05-01T17:00' },
    });
    assert.equal(r1.status, 201);

    const overlap = await httpJson(`/api/resources/${resourceId}/reservations`, {
      method: 'POST',
      token: commsMemberToken,
      body: { purpose: 'Çakışan Kayıt', startAt: '2027-05-01T16:00', endAt: '2027-05-01T18:00' },
    });
    assert.equal(overlap.status, 409);
  });

  it('runs Automation Center Dry-Run and Live Run and blocks unauthorized members', async () => {
    const blocked = await httpJson('/api/automation/rules', { token: hrMemberToken });
    assert.equal(blocked.status, 403);

    const list = await httpJson('/api/automation/rules', { token: gadToken });
    assert.equal(list.status, 200);
    assert.ok(list.json.rules.length >= 7);

    const ruleId = list.json.rules[0].id;
    const dry = await httpJson(`/api/automation/rules/${ruleId}/run`, {
      method: 'POST',
      token: gadToken,
      body: { dryRun: true },
    });
    assert.equal(dry.status, 200);
    assert.equal(dry.json.result.status, 'success');

    const live = await httpJson(`/api/automation/rules/${ruleId}/run`, {
      method: 'POST',
      token: gadToken,
      body: { dryRun: false },
    });
    assert.equal(live.status, 200);
    assert.equal(live.json.result.status, 'success');
  });

  it('enforces External API v1 Bearer token, HMAC-SHA256, idempotency, and webhook SSRF guard', async () => {
    // Reject localhost/SSRF webhook
    const ssrf = await httpJson('/api/integrations/webhooks', {
      method: 'POST',
      token: gadToken,
      body: { name: 'Bad Localhost Hook', targetUrl: 'https://127.0.0.1/hook' },
    });
    assert.equal(ssrf.status, 400);

    // Mint API token
    const minted = await httpJson('/api/integrations/tokens', {
      method: 'POST',
      token: gadToken,
      body: { name: 'Website Sync', serviceAccount: 'cmp-website', scopes: ['sync:write'] },
    });
    assert.equal(minted.status, 201);
    const apiKey = minted.json.token as string;
    assert.match(apiKey, /^cmp_live_/);

    const payload = { entityType: 'grant_opportunity', payload: { externalId: 'ext-101', title: 'Test' } };
    const validSig = crypto.createHmac('sha256', apiKey).update(JSON.stringify(payload)).digest('hex');

    // Reject bad HMAC signature
    const badHmac = await httpJson('/api/external/v1/sync', {
      method: 'POST',
      token: apiKey,
      headers: { 'Idempotency-Key': 'idem-test-1', 'X-CMP-Signature': 'deadbeef' },
      body: payload,
    });
    assert.equal(badHmac.status, 401);

    // Accept valid HMAC + Idempotency-Key
    const firstSync = await httpJson('/api/external/v1/sync', {
      method: 'POST',
      token: apiKey,
      headers: { 'Idempotency-Key': 'idem-test-1', 'X-CMP-Signature': validSig },
      body: payload,
    });
    assert.equal(firstSync.status, 201);

    // Deduplicate repeat request with same Idempotency-Key
    const dupSync = await httpJson('/api/external/v1/sync', {
      method: 'POST',
      token: apiKey,
      headers: { 'Idempotency-Key': 'idem-test-1', 'X-CMP-Signature': validSig },
      body: payload,
    });
    assert.equal(dupSync.status, 200);
    assert.equal(dupSync.json.deduplicated, true);
  });

  it('encrypts CMP Connect messages at rest (AES-256-GCM) while decrypting for authorized participants', async () => {
    const { db } = await import('./db.ts');
    const rawRow = db
      .prepare('SELECT content FROM messages ORDER BY id DESC LIMIT 1')
      .get() as { content: string } | undefined;
    assert.ok(rawRow?.content, 'Expected at least one Connect message row');
    assert.match(rawRow.content, /^enc:v1:/, 'Message content in DB must be AES-256-GCM encrypted');
  });

  it('enforces strict Diagrams Whiteboard RBAC (GAD + HR Coord only), persistence, and 409 concurrency', async () => {
    // Non-GAD, non-HR Coordinator (commsMemberToken) must receive 403
    const denied = await httpJson('/api/diagrams/organization', { token: commsMemberToken });
    assert.equal(denied.status, 403);

    // GAD can load diagram
    const loaded = await httpJson('/api/diagrams/organization', { token: gadToken });
    assert.equal(loaded.status, 200);
    const v0 = loaded.json.diagram?.version ?? 0;

    // Save updated node positions
    const saved = await httpJson('/api/diagrams/organization', {
      method: 'PUT',
      token: gadToken,
      body: {
        title: 'Organizasyon Şeması',
        nodes: [{ id: 'n1', label: 'Genel Sanat Yönetmeni', subtitle: 'Üst Yönetim', kind: 'executive', x: 180, y: 90, color: '#004AC6' }],
        edges: [],
        expectedVersion: v0,
      },
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.version, v0 + 1);

    // Reload verifies persistence
    const reloaded = await httpJson('/api/diagrams/organization', { token: gadToken });
    assert.equal(reloaded.status, 200);
    assert.equal(reloaded.json.diagram.nodes[0].x, 180);

    // Stale expectedVersion triggers 409 Conflict
    const conflict = await httpJson('/api/diagrams/organization', {
      method: 'PUT',
      token: gadToken,
      body: {
        title: 'Stale Save',
        nodes: [],
        edges: [],
        expectedVersion: v0,
      },
    });
    assert.equal(conflict.status, 409);
  });

  it('persists Calendar drag-move, Task reorder, and per-user Dashboard layout', async () => {
    const created = await httpJson('/api/calendar/v2/events', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'Yönetim Kurulu Toplantısı',
        scope: 'organization',
        startAt: '2027-06-10T10:00',
        endAt: '2027-06-10T11:00',
        category: 'meeting',
      },
    });
    assert.equal(created.status, 201);
    const evId = created.json.id;

    const moved = await httpJson(`/api/calendar/v2/events/${evId}`, {
      method: 'PATCH',
      token: gadToken,
      body: {
        startAt: '2027-06-12T14:00',
        endAt: '2027-06-12T15:00',
        expectedVersion: 1,
        confirmed: true,
      },
    });
    assert.equal(moved.status, 200);

    // Task reorder persistence
    const t1 = await httpJson('/api/tasks', {
      method: 'POST',
      token: gadToken,
      body: { title: 'Sıralama Test 1', unitId: sanatUnitId, status: 'planned' },
    });
    const t2 = await httpJson('/api/tasks', {
      method: 'POST',
      token: gadToken,
      body: { title: 'Sıralama Test 2', unitId: sanatUnitId, status: 'planned' },
    });
    const reorder = await httpJson('/api/tasks/reorder', {
      method: 'PATCH',
      token: gadToken,
      body: {
        items: [
          { id: t2.json.id, status: 'in_progress', sortOrder: 10 },
          { id: t1.json.id, status: 'planned', sortOrder: 20 },
        ],
      },
    });
    assert.equal(reorder.status, 200);

    // Dashboard layout persistence
    const layoutPut = await httpJson('/api/settings/dashboard-layout', {
      method: 'PUT',
      token: gadToken,
      body: { layout: ['tasks', 'kpis', 'units', 'events', 'activity'] },
    });
    assert.equal(layoutPut.status, 200);
    const layoutGet = await httpJson('/api/settings/dashboard-layout', { token: gadToken });
    assert.equal(layoutGet.status, 200);
    assert.equal(layoutGet.json.layout[0], 'tasks');
  });

  it('validates Funding Opportunity HTTPS URLs, isolates External Artist Portal, and exposes Knowledge Graph & Approvals', async () => {
    // Reject non-HTTPS / invalid URL
    const badFunding = await httpJson('/api/funding/opportunities', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'Geçersiz URL Fonu',
        funderName: 'Test Kurum',
        officialUrl: 'http://localhost/fake',
      },
    });
    assert.equal(badFunding.status, 400);

    const okFunding = await httpJson('/api/funding/opportunities', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'Avrupa Kültür Fonu Çağrısı',
        funderName: 'Culture Moves Europe',
        officialUrl: 'https://culture.ec.europa.eu/culture-moves-europe',
        eligibilityStatus: 'derneklesme_sonrasi_uygun',
      },
    });
    assert.equal(okFunding.status, 201);

    // Create an external_collaborator user and verify strict isolation
    const inv = await httpJson('/api/auth/invitations', {
      method: 'POST',
      token: gadToken,
      body: {
        email: 'besteci@ornek.org',
        fullName: 'Konuk Besteci',
        globalRole: 'external_collaborator',
      },
    });
    assert.equal(inv.status, 201);
    const accept = await httpJson('/api/auth/accept-invite', {
      method: 'POST',
      body: { token: inv.json.inviteToken, fullName: 'Konuk Besteci', password: 'ArtistPassword123!' },
    });
    assert.equal(accept.status, 201);
    const artistToken = accept.json.token as string;

    // External artist CAN access Artist Portal
    const portalRes = await httpJson('/api/artist-portal/me', { token: artistToken });
    assert.equal(portalRes.status, 200);

    // External artist MUST be blocked (403) from internal tasks, units, and Connect
    assert.equal((await httpJson('/api/tasks', { token: artistToken })).status, 403);
    assert.equal((await httpJson('/api/units', { token: artistToken })).status, 403);
    assert.equal((await httpJson('/api/connect/bootstrap', { token: artistToken })).status, 403);

    // Knowledge Graph link creation & Automation approvals queue
    const graphRes = await httpJson('/api/graph/links', {
      method: 'POST',
      token: gadToken,
      body: {
        sourceType: 'funding',
        sourceId: okFunding.json.id,
        targetType: 'unit',
        targetId: sanatUnitId,
        relationType: 'funds',
        note: 'Sanat üretimi için potansiyel hibe',
      },
    });
    assert.equal(graphRes.status, 201);

    const approvals = await httpJson('/api/automation/approvals', { token: gadToken });
    assert.equal(approvals.status, 200);
    assert.ok(Array.isArray(approvals.json.items));
  });

  it('enforces Connect 2.0 channel post policies, @all RBAC, live polls, and targeted push broadcasts', async () => {
    const boot = await httpJson('/api/connect/bootstrap', { token: gadToken });
    assert.equal(boot.status, 200);
    const genelChan = boot.json.channels.find((c: any) => c.channelType === 'organization');
    assert.ok(genelChan, 'Expected an organization channel');

    // Regular member cannot trigger @all mention (403)
    const deniedAll = await httpJson(`/api/connect/channels/${genelChan.id}/messages`, {
      method: 'POST',
      token: commsMemberToken,
      body: { content: '@all deneme mesajı', isAllMention: true },
    });
    assert.equal(deniedAll.status, 403);

    // GAD can trigger @all mention + safe link preview
    const okAll = await httpJson(`/api/connect/channels/${genelChan.id}/messages`, {
      method: 'POST',
      token: gadToken,
      body: {
        content: '@all Yeni konser programı https://app.cagdasmuzik.com/events yayınlandı.',
        isAllMention: true,
      },
    });
    assert.equal(okAll.status, 201);
    assert.equal(okAll.json.message.isAllMention, true);
    assert.equal(okAll.json.message.linkPreview?.host, 'app.cagdasmuzik.com');

    // Live Poll creation inside Connect channel
    const pollRes = await httpJson(`/api/connect/channels/${genelChan.id}/poll`, {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'Haftalık genel prova günü',
        options: ['Çarşamba 19:00', 'Perşembe 19:00'],
        isAnonymous: false,
      },
    });
    assert.equal(pollRes.status, 201);
    assert.ok(pollRes.json.surveyId);
    assert.equal(pollRes.json.message.linkedPoll?.title, 'Haftalık genel prova günü');

    // Push Broadcast RBAC: regular member gets 403, GAD succeeds
    const deniedPush = await httpJson('/api/connect/push-broadcast', {
      method: 'POST',
      token: commsMemberToken,
      body: { title: 'Yetkisiz', body: 'Test mesajı', targetScope: 'organization' },
    });
    assert.equal(deniedPush.status, 403);

    const okPush = await httpJson('/api/connect/push-broadcast', {
      method: 'POST',
      token: gadToken,
      body: { title: 'Sezon Açılış Duyurusu', body: 'Tüm üyelerimizin katılımını bekliyoruz.', targetScope: 'organization' },
    });
    assert.equal(okPush.status, 201);
    assert.ok(okPush.json.recipientCount >= 1);
  });

  it('supports v2.6.0 Executive Board dynamic roster, Weekly Unit Meetings, Announcement revisions, and Custom Badges', async () => {
    const roster = await httpJson('/api/secretariat/board-members', { token: gadToken });
    assert.equal(roster.status, 200);
    assert.ok(Array.isArray(roster.json.members) && roster.json.members.length >= 1);

    // Weekly Unit Meeting creation + action-to-task conversion
    const uMeeting = await httpJson('/api/meetings', {
      method: 'POST',
      token: gadToken,
      body: {
        meetingType: 'unit',
        unitId: sanatUnitId,
        title: 'Haftalık Sanat Üretimi Toplantısı',
        scheduledAt: '2027-07-05T19:30',
        durationMinutes: 60,
        recurrenceRule: 'FREQ=WEEKLY',
        agenda: ['Repertuvar değerlendirmesi'],
      },
    });
    assert.equal(uMeeting.status, 201);
    const meetingId = uMeeting.json.id;

    const toTask = await httpJson(`/api/meetings/${meetingId}/action-to-task`, {
      method: 'POST',
      token: gadToken,
      body: { title: 'Partisyon kontrollerini tamamla' },
    });
    assert.equal(toTask.status, 201);
    assert.ok(toTask.json.id || toTask.json.taskId);

    // Announcement create + edit + revision history
    const ann = await httpJson('/api/announcements', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'Resmi Duyuru v1',
        body: 'İlk içerik metni.',
        audienceType: 'organization',
      },
    });
    assert.equal(ann.status, 201);

    const annEdit = await httpJson(`/api/announcements/${ann.json.id}`, {
      method: 'PATCH',
      token: gadToken,
      body: { title: 'Resmi Duyuru v2', body: 'Güncellenmiş resmi içerik.' },
    });
    assert.equal(annEdit.status, 200);

    const annRevs = await httpJson(`/api/announcements/${ann.json.id}/revisions`, { token: gadToken });
    assert.equal(annRevs.status, 200);
    assert.ok(annRevs.json.revisions.length >= 1);

    // Custom SVG badge creation
    const badge = await httpJson('/api/recognition/badges', {
      method: 'POST',
      token: gadToken,
      body: {
        name: 'Sezon Açılış Öncüsü',
        description: 'Sezon açılış konserine olağanüstü katkı',
        category: 'artistic',
        iconName: 'laurel',
        colorHex: '#004AC6',
        tierStyle: 'gold',
      },
    });
    assert.equal(badge.status, 201);
  });

  it('supports v2.6.0 Resources music_stand CRUD, KB 2.0 favorites/delete, and honest Google Workspace integration status', async () => {
    // Resource create with music_stand category + PATCH + DELETE
    const resCreate = await httpJson('/api/resources', {
      method: 'POST',
      token: gadToken,
      body: {
        name: 'K&M Orkestra Nota Sehpası #1',
        category: 'music_stand',
        location: 'Depo A',
        capacity: 1,
      },
    });
    assert.equal(resCreate.status, 201);
    const resId = resCreate.json.id;

    const resPatch = await httpJson(`/api/resources/${resId}`, {
      method: 'PATCH',
      token: gadToken,
      body: { name: 'K&M Orkestra Nota Sehpası #1 (Güncel)', location: 'Sahne Deposu' },
    });
    assert.equal(resPatch.status, 200);

    const resDel = await httpJson(`/api/resources/${resId}`, { method: 'DELETE', token: gadToken });
    assert.equal(resDel.status, 200);

    // KB 2.0 create + favorite + view + delete
    const kbCreate = await httpJson('/api/knowledge', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'Sahne Akustik Kontrol Rehberi',
        category: 'operations',
        scopeType: 'organization',
        content: 'Ses dengesi ve mikrofon yerleşim standartları.',
      },
    });
    assert.equal(kbCreate.status, 201);

    const kbFav = await httpJson('/api/favorites', {
      method: 'POST',
      token: gadToken,
      body: { entityType: 'knowledge', entityId: kbCreate.json.id, label: 'Sahne Akustik Kontrol Rehberi' },
    });
    assert.equal(kbFav.status, 201);

    const kbView = await httpJson(`/api/knowledge/${kbCreate.json.id}/view`, {
      method: 'POST',
      token: gadToken,
    });
    assert.equal(kbView.status, 200);

    const kbDel = await httpJson(`/api/knowledge/${kbCreate.json.id}`, {
      method: 'DELETE',
      token: gadToken,
    });
    assert.equal(kbDel.status, 200);

    // Google Workspace status returns honest unconfigured state without secret leak
    const gStatus = await httpJson('/api/google-workspace/status', { token: gadToken });
    assert.equal(gStatus.status, 200);
    assert.equal(typeof gStatus.json.configured, 'boolean');
    assert.equal(gStatus.json.clientSecret, undefined);
  });

  it('enforces GAD, SG, HR Coordinator, and HR Responsible RBAC + audit logs for direct user create & delete', async () => {
    // 1. Standard member and non-HR coordinator CANNOT create users
    const deniedMember = await httpJson('/api/users', {
      method: 'POST',
      token: commsMemberToken,
      body: {
        fullName: 'Yetkisiz Deneme',
        email: 'unauth.create@cagdasmuzik.com',
        password: 'TestPassword123!',
        globalRole: 'member',
      },
    });
    assert.equal(deniedMember.status, 403);

    // 2. GAD creates Secretary General, HR Coordinator, and HR Unit Responsible directly
    const sgCreate = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Test Genel Sekreter RBAC',
        email: 'sg.rbac@cagdasmuzik.com',
        password: 'SgPassword123!',
        globalRole: 'secretary_general',
        title: 'Genel Sekreter',
      },
    });
    assert.equal(sgCreate.status, 201);
    const sgLogin = await httpJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'sg.rbac@cagdasmuzik.com', password: 'SgPassword123!' },
    });
    assert.equal(sgLogin.status, 200);
    const sgToken = sgLogin.json.token as string;

    const hrCoordCreate = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'İK Koordinatörü RBAC',
        email: 'hrcoord.rbac@cagdasmuzik.com',
        password: 'HrCoordPassword123!',
        globalRole: 'member',
        unitIds: [hrUnitId],
      },
    });
    assert.equal(hrCoordCreate.status, 201);
    const hrCoordId = Number(hrCoordCreate.json.id);

    const hrRespCreate = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'İK Sorumlusu RBAC',
        email: 'hrresp.rbac@cagdasmuzik.com',
        password: 'HrRespPassword123!',
        globalRole: 'member',
        unitIds: [hrUnitId],
      },
    });
    assert.equal(hrRespCreate.status, 201);
    const hrRespId = Number(hrRespCreate.json.id);

    // Appoint HR Coordinator & HR Responsible
    const assignHrCoord = await httpJson(`/api/units/${hrUnitId}/coordinator`, {
      method: 'PUT',
      token: gadToken,
      body: { userId: hrCoordId },
    });
    assert.equal(assignHrCoord.status, 200);

    const assignHrResp = await httpJson(`/api/units/${hrUnitId}/responsible`, {
      method: 'PUT',
      token: gadToken,
      body: { userId: hrRespId },
    });
    assert.equal(assignHrResp.status, 200);

    const hrCoordLogin = await httpJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'hrcoord.rbac@cagdasmuzik.com', password: 'HrCoordPassword123!' },
    });
    assert.equal(hrCoordLogin.status, 200);
    const hrCoordToken = hrCoordLogin.json.token as string;

    const hrRespLogin = await httpJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'hrresp.rbac@cagdasmuzik.com', password: 'HrRespPassword123!' },
    });
    assert.equal(hrRespLogin.status, 200);
    const hrRespToken = hrRespLogin.json.token as string;

    // 3. Stage 1B: HR Responsible retains HR records access, but is SEPARATED from user lifecycle & system administration
    const hrRespMe = await httpJson('/api/auth/me', { token: hrRespToken });
    assert.equal(hrRespMe.status, 200);
    assert.equal(hrRespMe.json.canManageUsers, false);

    const hrRespRecords = await httpJson('/api/unit-modules/hr/applications', { token: hrRespToken });
    assert.equal(hrRespRecords.status, 200);

    const hrRespDeniedCreate = await httpJson('/api/users', {
      method: 'POST',
      token: hrRespToken,
      body: {
        fullName: 'Yetkisiz İK Sorumlu Denemesi',
        email: 'denied.hrresp@cagdasmuzik.com',
        password: 'TempPassword123!',
        globalRole: 'member',
        unitIds: [sanatUnitId],
      },
    });
    assert.equal(hrRespDeniedCreate.status, 403);

    const hrRespDeniedAudit = await httpJson('/api/audit-logs', { token: hrRespToken });
    assert.equal(hrRespDeniedAudit.status, 403);

    // HR Coordinator CAN create a regular member and receives canManageUsers: true
    const tempByHrCoord = await httpJson('/api/users', {
      method: 'POST',
      token: hrCoordToken,
      body: {
        fullName: 'Geçici Üye İK Koord',
        email: 'temp.hrresp@cagdasmuzik.com',
        password: 'TempPassword123!',
        globalRole: 'member',
        unitIds: [sanatUnitId],
      },
    });
    assert.equal(tempByHrCoord.status, 201);
    const tempUserId = Number(tempByHrCoord.json.id);

    // Sign in as the newly created temp user to verify session revocation upon deletion
    const tempLogin = await httpJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'temp.hrresp@cagdasmuzik.com', password: 'TempPassword123!' },
    });
    assert.equal(tempLogin.status, 200);
    const tempToken = tempLogin.json.token as string;

    // 4. Privilege escalation blocked: HR Coordinator & SG CANNOT create a GAD; HR Coord CANNOT manage API tokens/system admin
    const hrEscCreate = await httpJson('/api/users', {
      method: 'POST',
      token: hrCoordToken,
      body: {
        fullName: 'Sahte GSY',
        email: 'fake.gad@cagdasmuzik.com',
        password: 'FakePassword123!',
        globalRole: 'general_artistic_director',
      },
    });
    assert.equal(hrEscCreate.status, 403);

    const hrCoordDeniedToken = await httpJson('/api/integrations/tokens', {
      method: 'POST',
      token: hrCoordToken,
      body: { name: 'Yetkisiz API Anahtarı' },
    });
    assert.equal(hrCoordDeniedToken.status, 403);

    const hrCoordSettings = await httpJson('/api/settings/overview', { token: hrCoordToken });
    assert.equal(hrCoordSettings.status, 200);
    assert.equal(hrCoordSettings.json.isExecutive, false);
    assert.equal(hrCoordSettings.json.apiTokens, undefined);

    const sgEscCreate = await httpJson('/api/users', {
      method: 'POST',
      token: sgToken,
      body: {
        fullName: 'Sahte GSY 2',
        email: 'fake.gad2@cagdasmuzik.com',
        password: 'FakePassword123!',
        globalRole: 'general_artistic_director',
      },
    });
    assert.equal(sgEscCreate.status, 403);

    const hrRespDeniedDel = await httpJson(`/api/users/${tempUserId}`, {
      method: 'DELETE',
      token: hrRespToken,
    });
    assert.equal(hrRespDeniedDel.status, 403);

    // Non-HR user cannot delete temp user
    const unauthDel = await httpJson(`/api/users/${tempUserId}`, {
      method: 'DELETE',
      token: commsMemberToken,
    });
    assert.equal(unauthDel.status, 403);

    // 5. HR Coordinator deletes temp user with audit reason; session & login immediately revoked
    const hrDel = await httpJson(`/api/users/${tempUserId}`, {
      method: 'DELETE',
      token: hrCoordToken,
      body: { reason: 'Entegrasyon testi hesap kaldırma' },
    });
    assert.equal(hrDel.status, 200);

    const revokedSessionCheck = await httpJson('/api/auth/me', { token: tempToken });
    assert.equal(revokedSessionCheck.status, 401);

    const revokedLoginCheck = await httpJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'temp.hrresp@cagdasmuzik.com', password: 'TempPassword123!' },
    });
    assert.equal(revokedLoginCheck.status, 401);

    // 6. Verify both user_created and user_deleted are recorded in HR-scoped audit_logs for HR Coordinator
    const hrAudit = await httpJson('/api/audit-logs', { token: hrCoordToken });
    assert.equal(hrAudit.status, 200);
    assert.equal(hrAudit.json.scopedToHr, true);
    const logs = (hrAudit.json.logs || []) as any[];
    assert.ok(logs.some((l) => l.action === 'user_created' && Number(l.targetId) === tempUserId));
    assert.ok(logs.some((l) => l.action === 'user_deleted' && Number(l.targetId) === tempUserId));

    // 7. Secretary General can also create and delete a regular user
    const sgTemp = await httpJson('/api/users', {
      method: 'POST',
      token: sgToken,
      body: {
        fullName: 'SG Tarafından Açılan',
        email: 'sg.temp@cagdasmuzik.com',
        password: 'SgTempPassword123!',
        globalRole: 'member',
      },
    });
    assert.equal(sgTemp.status, 201);
    const sgDel = await httpJson(`/api/users/${sgTemp.json.id}`, {
      method: 'DELETE',
      token: sgToken,
      body: { reason: 'SG test temizliği' },
    });
    assert.equal(sgDel.status, 200);
  });

  it('enforces v2.7.0 user lifecycle transitions, profile/unit sync, password reset clearing, and unified timeline isolation', async () => {
    // 1. Create a disposable internal user and an external collaborator
    const createdUser = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Yaşam Döngüsü Test Üyesi',
        email: 'lifecycle.member@cagdasmuzik.com',
        password: 'LifecyclePassword123!',
        globalRole: 'member',
        title: 'Sanat Asistanı',
        phone: '+90 555 111 22 33',
        unitIds: [commsUnitId],
      },
    });
    assert.equal(createdUser.status, 201);
    const targetId = Number(createdUser.json.id);

    const extCreated = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Dış Sanatçı Timeline Test',
        email: 'ext.timeline@cagdasmuzik.com',
        password: 'ExtPassword123!',
        globalRole: 'external_collaborator',
      },
    });
    assert.equal(extCreated.status, 201);
    const extLogin = await httpJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'ext.timeline@cagdasmuzik.com', password: 'ExtPassword123!' },
    });
    assert.equal(extLogin.status, 200);
    const extToken = extLogin.json.token as string;

    // 2. PATCH /api/users/:id updates profile & syncs unitIds; non-GAD cannot patch GAD/SG
    const patchRes = await httpJson(`/api/users/${targetId}`, {
      method: 'PATCH',
      token: gadToken,
      body: {
        fullName: 'Güncel Yaşam Döngüsü Üyesi',
        phone: '+90 555 999 88 77',
        title: 'Koordinasyon Uzmanı',
        emailVerified: false,
        unitIds: [sanatUnitId],
      },
    });
    assert.equal(patchRes.status, 200);

    const usersAfterPatch = await httpJson('/api/users?status=active', { token: gadToken });
    assert.equal(usersAfterPatch.status, 200);
    const updatedUser = (usersAfterPatch.json.users as any[]).find((u) => Number(u.id) === targetId);
    assert.ok(updatedUser);
    assert.equal(updatedUser.fullName, 'Güncel Yaşam Döngüsü Üyesi');
    assert.equal(updatedUser.phone, '+90 555 999 88 77');
    assert.equal(updatedUser.emailVerified, false);
    assert.deepEqual(updatedUser.unitIds, [sanatUnitId]);

    // Non-GAD SG cannot patch GAD profile
    const sgUser = (usersAfterPatch.json.users as any[]).find((u) => u.globalRole === 'secretary_general');
    const gadUser = (usersAfterPatch.json.users as any[]).find((u) => u.globalRole === 'general_artistic_director');
    assert.ok(gadUser);
    const memberPatchGad = await httpJson(`/api/users/${gadUser.id}`, {
      method: 'PATCH',
      token: commsMemberToken,
      body: { fullName: 'Yetkisiz Değişiklik' },
    });
    assert.equal(memberPatchGad.status, 403);
    if (sgUser) {
      const sgLoginRes = await httpJson('/api/auth/login', {
        method: 'POST',
        body: { email: sgUser.email, password: 'SgPassword123!' },
      });
      if (sgLoginRes.status === 200) {
        const sgPatchGad = await httpJson(`/api/users/${gadUser.id}`, {
          method: 'PATCH',
          token: sgLoginRes.json.token,
          body: { fullName: 'Yetkisiz SG Değişikliği' },
        });
        assert.equal(sgPatchGad.status, 403);
      }
    }

    // 3. Log in as target user, then freeze -> existing session 401 & login 403 -> reactivate -> login 200
    const userLogin1 = await httpJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'lifecycle.member@cagdasmuzik.com', password: 'LifecyclePassword123!' },
    });
    assert.equal(userLogin1.status, 200);
    const activeToken = userLogin1.json.token as string;

    const freezeRes = await httpJson(`/api/users/${targetId}/status`, {
      method: 'PATCH',
      token: gadToken,
      body: { action: 'freeze', reason: 'Geçici izin dondurma testi' },
    });
    assert.equal(freezeRes.status, 200);
    assert.equal(freezeRes.json.accountStatus, 'frozen');

    const frozenSessionMe = await httpJson('/api/auth/me', { token: activeToken });
    assert.equal(frozenSessionMe.status, 401);

    const frozenLogin = await httpJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'lifecycle.member@cagdasmuzik.com', password: 'LifecyclePassword123!' },
    });
    assert.equal(frozenLogin.status, 403);

    const frozenList = await httpJson('/api/users?status=frozen', { token: gadToken });
    assert.equal(frozenList.status, 200);
    assert.ok((frozenList.json.users as any[]).some((u) => Number(u.id) === targetId && u.accountStatus === 'frozen'));

    const reactivateRes = await httpJson(`/api/users/${targetId}/status`, {
      method: 'PATCH',
      token: gadToken,
      body: { action: 'reactivate' },
    });
    assert.equal(reactivateRes.status, 200);

    const userLogin2 = await httpJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'lifecycle.member@cagdasmuzik.com', password: 'LifecyclePassword123!' },
    });
    assert.equal(userLogin2.status, 200);
    const activeToken2 = userLogin2.json.token as string;

    // 4. Force password reset -> login flags mustResetPassword: true -> change-password clears it
    const forceResetRes = await httpJson(`/api/users/${targetId}/force-password-reset`, {
      method: 'POST',
      token: gadToken,
      body: { revokeSessions: true },
    });
    assert.equal(forceResetRes.status, 200);
    assert.ok(forceResetRes.json.previewResetToken);

    const oldTokenCheck = await httpJson('/api/auth/me', { token: activeToken2 });
    assert.equal(oldTokenCheck.status, 401);

    const loginMustReset = await httpJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'lifecycle.member@cagdasmuzik.com', password: 'LifecyclePassword123!' },
    });
    assert.equal(loginMustReset.status, 200);
    assert.equal(loginMustReset.json.user.mustResetPassword, true);
    const tokenBeforeChange = loginMustReset.json.token as string;

    const changePassRes = await httpJson('/api/auth/change-password', {
      method: 'POST',
      token: tokenBeforeChange,
      body: { currentPassword: 'LifecyclePassword123!', newPassword: 'NewLifecyclePassword456!' },
    });
    assert.equal(changePassRes.status, 200);

    const meAfterChange = await httpJson('/api/auth/me', { token: tokenBeforeChange });
    assert.equal(meAfterChange.status, 200);
    assert.equal(meAfterChange.json.user.mustResetPassword, false);

    // 5. Archive & Restore lifecycle
    const archiveRes = await httpJson(`/api/users/${targetId}/status`, {
      method: 'PATCH',
      token: gadToken,
      body: { action: 'archive', reason: 'Görev süresi tamamlandı' },
    });
    assert.equal(archiveRes.status, 200);
    assert.equal(archiveRes.json.accountStatus, 'archived');

    const restoreRes = await httpJson(`/api/users/${targetId}/status`, {
      method: 'PATCH',
      token: gadToken,
      body: { action: 'restore', restoreEmail: 'restored.lifecycle@cagdasmuzik.com' },
    });
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.json.accountStatus, 'active');

    // 6. Unified Timeline (/api/timeline): internal user allowed, external collaborator denied (403), zero HR applicant PII leak
    const secretApplicantName = 'Gizli Başvuru Adayı 999';
    const hrAppCreate = await httpJson('/api/unit-modules/hr/applications', {
      method: 'POST',
      token: hrMemberToken,
      body: {
        applicantName: secretApplicantName,
        applicantEmail: 'gizli.aday.999@example.com',
        targetUnitSlug: 'sanat',
        positionTitle: 'Özel Başvuru Testi',
        stage: 'submitted',
        notes: 'Çok gizli İK notu',
      },
    });
    assert.equal(hrAppCreate.status, 201);

    const extTimeline = await httpJson('/api/timeline', { token: extToken });
    assert.equal(extTimeline.status, 403);

    const memberTimeline = await httpJson('/api/timeline', { token: commsMemberToken });
    assert.equal(memberTimeline.status, 200);
    assert.ok(Array.isArray(memberTimeline.json.stages));
    assert.ok(Array.isArray(memberTimeline.json.items));
    assert.equal(memberTimeline.json.hrPipelineSummary, null);
    assert.equal(memberTimeline.text.includes(secretApplicantName), false);
    assert.equal(memberTimeline.text.includes('gizli.aday.999@example.com'), false);

    // HR member gets aggregate hrPipelineSummary counts only — still zero applicant PII
    const hrTimeline = await httpJson('/api/timeline', { token: hrMemberToken });
    assert.equal(hrTimeline.status, 200);
    assert.ok(hrTimeline.json.hrPipelineSummary);
    assert.ok(Number(hrTimeline.json.hrPipelineSummary.total) >= 1);
    assert.equal(hrTimeline.text.includes(secretApplicantName), false);
    assert.equal(hrTimeline.text.includes('gizli.aday.999@example.com'), false);

    // Cleanup test accounts
    await httpJson(`/api/users/${targetId}`, {
      method: 'DELETE',
      token: gadToken,
      body: { reason: 'Entegrasyon testi temizliği' },
    });
    await httpJson(`/api/users/${extCreated.json.id}`, {
      method: 'DELETE',
      token: gadToken,
      body: { reason: 'Entegrasyon testi temizliği' },
    });
  });

  it('supports v2.8.0 works consolidation, template tasks, venue conflict 409, Drive link RBAC, reorder keys, and honest sync status', async () => {
    // 1. Create a Sanat task and test PATCH /api/tasks/reorder with taskId key
    const taskRes = await httpJson('/api/tasks', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'v2.8.0 Sahne Akustik Kontrolü',
        unitId: sanatUnitId,
        priority: 'normal',
        status: 'planned',
      },
    });
    assert.equal(taskRes.status, 201);
    const createdTaskId = Number(taskRes.json.id);

    const reorderTaskRes = await httpJson('/api/tasks/reorder', {
      method: 'PATCH',
      token: gadToken,
      body: { items: [{ taskId: createdTaskId, status: 'in_progress', sortOrder: 10 }] },
    });
    assert.equal(reorderTaskRes.status, 200);

    // 2. Drive links RBAC + URL validation + previewUrl generation
    const badDriveUrl = await httpJson('/api/drive-links', {
      method: 'POST',
      token: gadToken,
      body: {
        entityType: 'task',
        entityId: createdTaskId,
        title: 'Geçersiz Bağlantı',
        driveUrl: 'http://evil.local/secret.pdf',
      },
    });
    assert.equal(badDriveUrl.status, 400);

    const deniedDrivePost = await httpJson('/api/drive-links', {
      method: 'POST',
      token: commsMemberToken,
      body: {
        entityType: 'task',
        entityId: createdTaskId,
        title: 'Yetkisiz Bağlantı',
        driveUrl: 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz999/edit',
      },
    });
    assert.equal(deniedDrivePost.status, 403);

    const okDrivePost = await httpJson('/api/drive-links', {
      method: 'POST',
      token: gadToken,
      body: {
        entityType: 'task',
        entityId: createdTaskId,
        title: 'Sahne Planı Dokümanı',
        driveUrl: 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz999/edit',
      },
    });
    assert.equal(okDrivePost.status, 201);
    assert.equal(
      okDrivePost.json.previewUrl,
      'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz999/preview',
    );
    const driveLinkId = Number(okDrivePost.json.id);

    const deniedDriveList = await httpJson(
      `/api/drive-links?entityType=task&entityId=${createdTaskId}`,
      { token: commsMemberToken },
    );
    assert.equal(deniedDriveList.status, 403);

    const okDriveList = await httpJson(
      `/api/drive-links?entityType=task&entityId=${createdTaskId}`,
      { token: gadToken },
    );
    assert.equal(okDriveList.status, 200);
    assert.ok((okDriveList.json.links as any[]).some((l) => Number(l.id) === driveLinkId));

    const deniedDriveDel = await httpJson(`/api/drive-links/${driveLinkId}`, {
      method: 'DELETE',
      token: commsMemberToken,
    });
    assert.equal(deniedDriveDel.status, 403);

    const okDriveDel = await httpJson(`/api/drive-links/${driveLinkId}`, {
      method: 'DELETE',
      token: gadToken,
    });
    assert.equal(okDriveDel.status, 200);

    // 3. Create project + milestone and verify PATCH /api/projects/:id/milestones/reorder with milestoneIds key
    const projRes = await httpJson('/api/projects', {
      method: 'POST',
      token: gadToken,
      body: { title: 'v2.8.0 Çağdaş Repertuvar Projesi', unitId: sanatUnitId },
    });
    assert.equal(projRes.status, 201);
    const projId = Number(projRes.json.id);

    const m1 = await httpJson(`/api/projects/${projId}/milestones`, {
      method: 'POST',
      token: gadToken,
      body: { title: 'Aşama 1: Repertuvar', progress: 100, status: 'completed' },
    });
    assert.equal(m1.status, 201);
    const m2 = await httpJson(`/api/projects/${projId}/milestones`, {
      method: 'POST',
      token: gadToken,
      body: { title: 'Aşama 2: Prova', progress: 0, status: 'planned' },
    });
    assert.equal(m2.status, 201);

    const reorderMs = await httpJson(`/api/projects/${projId}/milestones/reorder`, {
      method: 'PATCH',
      token: gadToken,
      body: { milestoneIds: [m2.json.id, m1.json.id] },
    });
    assert.equal(reorderMs.status, 200);

    // 4. Create event -> generate template tasks -> book venue + conflict 409 -> verify GET /api/works
    const evRes = await httpJson('/api/events', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'v2.8.0 Oda Müziği Konseri',
        eventDate: '2027-08-15',
        venue: 'Büyük Salon',
        unitId: sanatUnitId,
      },
    });
    assert.equal(evRes.status, 201);
    const evId = Number(evRes.json.id);

    const tplRes = await httpJson(`/api/events/${evId}/generate-template-tasks`, {
      method: 'POST',
      token: gadToken,
    });
    assert.equal(tplRes.status, 201);
    assert.ok(Array.isArray(tplRes.json.createdTasks) && tplRes.json.createdTasks.length === 3);

    const roomRes = await httpJson('/api/resources', {
      method: 'POST',
      token: gadToken,
      body: { name: 'Büyük Oda Müziği Salonu', category: 'hall', location: 'Kat 2' },
    });
    assert.equal(roomRes.status, 201);
    const roomId = Number(roomRes.json.id);

    const vb1 = await httpJson(`/api/events/${evId}/venue-booking`, {
      method: 'POST',
      token: gadToken,
      body: { resourceId: roomId, startAt: '2027-08-15T18:00', endAt: '2027-08-15T22:00' },
    });
    assert.equal(vb1.status, 201);

    const vbConflict = await httpJson(`/api/events/${evId}/venue-booking`, {
      method: 'POST',
      token: gadToken,
      body: { resourceId: roomId, startAt: '2027-08-15T19:00', endAt: '2027-08-15T21:00' },
    });
    assert.equal(vbConflict.status, 409);

    const worksRes = await httpJson('/api/works', { token: gadToken });
    assert.equal(worksRes.status, 200);
    assert.ok(Array.isArray(worksRes.json.projects));
    assert.ok(Array.isArray(worksRes.json.events));
    const foundProj = (worksRes.json.projects as any[]).find((p) => Number(p.id) === projId);
    assert.ok(foundProj);
    assert.equal(foundProj.progressPct, 50);

    // 5. Honest unconfigured responses for IMAP sync & Google Calendar sync when env secrets absent
    const mailSyncRes = await httpJson('/api/mail/sync', { method: 'POST', token: gadToken, body: {} });
    assert.equal(mailSyncRes.status, 200);
    assert.equal(mailSyncRes.json.ok, false);
    assert.equal(mailSyncRes.json.unconfigured, true);

    const gcalSyncRes = await httpJson('/api/google-workspace/calendar/sync', {
      method: 'POST',
      token: gadToken,
      body: {},
    });
    assert.equal(gcalSyncRes.status, 400);
    assert.equal(gcalSyncRes.json.ok, false);
    assert.equal(gcalSyncRes.json.unconfigured, true);
  });

  it('supports v2.9.0 LinkedIn validation, unit deletion RBAC, project milestone/updates log, direct password reset, and executive task assignment', async () => {
    // 1. Reject javascript: or non-LinkedIn URLs on user creation/update, accept valid LinkedIn
    const badLi = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Geçersiz LinkedIn Test',
        email: 'bad.li@cagdasmuzik.com',
        password: 'TestPassword123!',
        linkedinUrl: 'javascript:alert(1)',
      },
    });
    assert.equal(badLi.status, 400);

    const goodLi = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'LinkedIn Test Üyesi',
        email: 'good.li@cagdasmuzik.com',
        password: 'TestPassword123!',
        phone: '+90 532 555 01 99',
        linkedinUrl: 'linkedin.com/in/cmp-test-user',
        unitIds: [commsUnitId],
      },
    });
    assert.equal(goodLi.status, 201);
    const liUserId = Number(goodLi.json.id);

    const listUsersRes = await httpJson('/api/users?status=active', { token: gadToken });
    const foundLiUser = (listUsersRes.json.users as any[]).find((u) => Number(u.id) === liUserId);
    assert.ok(foundLiUser);
    assert.equal(foundLiUser.linkedinUrl, 'https://linkedin.com/in/cmp-test-user');

    // 2. Direct password reset via force-password-reset + honest emailSent=false for link reset
    const directReset = await httpJson(`/api/users/${liUserId}/force-password-reset`, {
      method: 'POST',
      token: gadToken,
      body: { newPassword: 'DirectResetPass2026!', revokeSessions: true },
    });
    assert.equal(directReset.status, 200);
    assert.equal(directReset.json.mode, 'direct');

    const directLogin = await httpJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'good.li@cagdasmuzik.com', password: 'DirectResetPass2026!' },
    });
    assert.equal(directLogin.status, 200);
    const liToken = directLogin.json.token as string;

    const linkReset = await httpJson(`/api/users/${liUserId}/force-password-reset`, {
      method: 'POST',
      token: gadToken,
      body: { revokeSessions: false },
    });
    assert.equal(linkReset.status, 200);
    assert.equal(linkReset.json.mode, 'link');
    assert.equal(linkReset.json.emailSent, false);
    assert.ok(String(linkReset.json.resetPath || '').includes('/?resetToken='));

    // 3. Responsible with create_tasks (without assign_tasks) CAN assign a task directly to General Artistic Director
    const respAssign = await httpJson(`/api/units/${commsUnitId}/responsible`, {
      method: 'PUT',
      token: gadToken,
      body: { userId: liUserId, delegatedPermissions: ['view_tasks', 'create_tasks'] },
    });
    assert.equal(respAssign.status, 200);

    const gadUserRow = (listUsersRes.json.users as any[]).find(
      (u) => u.globalRole === 'general_artistic_director',
    );
    assert.ok(gadUserRow);
    const assignToExec = await httpJson('/api/tasks', {
      method: 'POST',
      token: liToken,
      body: {
        title: 'Yönetici Onay Talebi (v2.9.0)',
        unitId: commsUnitId,
        assigneeId: gadUserRow.id,
        priority: 'normal',
        status: 'planned',
      },
    });
    assert.equal(assignToExec.status, 201);

    // 4. Project milestones DELETE + dated project_updates CRUD + reflected in GET /api/works
    const proj29 = await httpJson('/api/projects', {
      method: 'POST',
      token: gadToken,
      body: { title: 'v2.9.0 Günlük ve Aşama Projesi', unitId: sanatUnitId },
    });
    assert.equal(proj29.status, 201);
    const proj29Id = Number(proj29.json.id);

    const ms = await httpJson(`/api/projects/${proj29Id}/milestones`, {
      method: 'POST',
      token: gadToken,
      body: { title: 'Aşama Testi', progress: 50, status: 'in_progress' },
    });
    assert.equal(ms.status, 201);
    const msId = Number(ms.json.id);

    const upd = await httpJson(`/api/projects/${proj29Id}/updates`, {
      method: 'POST',
      token: gadToken,
      body: {
        entryType: 'decision',
        entryDate: '2026-12-11',
        content: 'Proje açılış konseri repertuvarı onaylandı.',
      },
    });
    assert.equal(upd.status, 201);
    const updId = Number(upd.json.id);

    const worksAfter = await httpJson('/api/works', { token: gadToken });
    const foundProj29 = (worksAfter.json.projects as any[]).find((p) => Number(p.id) === proj29Id);
    assert.ok(foundProj29);
    assert.equal(foundProj29.progressPct, 50);
    assert.ok((foundProj29.updates as any[]).some((u) => Number(u.id) === updId && u.entryType === 'decision'));

    const delMs = await httpJson(`/api/projects/${proj29Id}/milestones/${msId}`, {
      method: 'DELETE',
      token: gadToken,
    });
    assert.equal(delMs.status, 200);

    const delUpd = await httpJson(`/api/projects/${proj29Id}/updates/${updId}`, {
      method: 'DELETE',
      token: gadToken,
    });
    assert.equal(delUpd.status, 200);

    // 5. Unit deletion: non-GAD receives 403, GAD succeeds cleanly with audit log
    const tempUnit = await httpJson('/api/units', {
      method: 'POST',
      token: gadToken,
      body: { name: 'Geçici Test Birimi', slug: 'gecici-test-birimi', isActive: true },
    });
    assert.equal(tempUnit.status, 201);
    const tempUnitId = Number(tempUnit.json.id);

    const deniedUnitDel = await httpJson(`/api/units/${tempUnitId}`, {
      method: 'DELETE',
      token: commsMemberToken,
    });
    assert.equal(deniedUnitDel.status, 403);

    const okUnitDel = await httpJson(`/api/units/${tempUnitId}`, {
      method: 'DELETE',
      token: gadToken,
    });
    assert.equal(okUnitDel.status, 200);

    // Cleanup disposable user
    await httpJson(`/api/users/${liUserId}`, {
      method: 'DELETE',
      token: gadToken,
      body: { reason: 'v2.9.0 test temizliği' },
    });
  });

  it('enforces Stage 1A independent Executive Board membership, assignable Chairperson, RBAC isolation, and audit logs', async () => {
    // 1. Create a non-coordinator internal member, an advisory board member, and an external collaborator
    const indCreate = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Bağımsız YK Üyesi Test',
        email: 'ind.board@cagdasmuzik.com',
        password: 'IndBoardPassword123!',
        globalRole: 'member',
        title: 'Strateji ve Program Danışmanı',
      },
    });
    assert.equal(indCreate.status, 201);
    const indUserId = Number(indCreate.json.id);

    const indLogin = await httpJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'ind.board@cagdasmuzik.com', password: 'IndBoardPassword123!' },
    });
    assert.equal(indLogin.status, 200);
    const indToken = indLogin.json.token as string;

    const advCreate = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Danışma Kurulu Üyesi Test',
        email: 'adv.board@cagdasmuzik.com',
        password: 'AdvBoardPassword123!',
        globalRole: 'advisory_board',
      },
    });
    assert.equal(advCreate.status, 201);
    const advUserId = Number(advCreate.json.id);

    const extCreate = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Dış İşbirlikçi YK Engel Testi',
        email: 'ext.boardblock@cagdasmuzik.com',
        password: 'ExtBoardPassword123!',
        globalRole: 'external_collaborator',
      },
    });
    assert.equal(extCreate.status, 201);
    const extUserId = Number(extCreate.json.id);

    // 2. Non-executive regular member (indToken) CANNOT appoint board members or change chair (403)
    const unauthAppoint = await httpJson('/api/executive-board/members', {
      method: 'POST',
      token: indToken,
      body: { userId: indUserId },
    });
    assert.equal(unauthAppoint.status, 403);

    const unauthChair = await httpJson('/api/executive-board/chair', {
      method: 'PUT',
      token: indToken,
      body: { userId: indUserId },
    });
    assert.equal(unauthChair.status, 403);

    // 3. Advisory Board & External Collaborator MUST be blocked from coordinator AND Executive Board appointment (400)
    const advCoordBlock = await httpJson(`/api/units/${sanatUnitId}/coordinator`, {
      method: 'PUT',
      token: gadToken,
      body: { userId: advUserId },
    });
    assert.equal(advCoordBlock.status, 400);

    const extCoordBlock = await httpJson(`/api/units/${sanatUnitId}/coordinator`, {
      method: 'PUT',
      token: gadToken,
      body: { userId: extUserId },
    });
    assert.equal(extCoordBlock.status, 400);

    const advBoardBlock = await httpJson('/api/executive-board/members', {
      method: 'POST',
      token: gadToken,
      body: { userId: advUserId },
    });
    assert.equal(advBoardBlock.status, 400);

    const extBoardBlock = await httpJson('/api/executive-board/members', {
      method: 'POST',
      token: gadToken,
      body: { userId: extUserId },
    });
    assert.equal(extBoardBlock.status, 400);

    // 4. Cannot assign a non-board member as Chairperson (400)
    const nonBoardChair = await httpJson('/api/executive-board/chair', {
      method: 'PUT',
      token: gadToken,
      body: { userId: indUserId },
    });
    assert.equal(nonBoardChair.status, 400);

    // 5. Appoint independent non-coordinator member to Executive Board (201)
    const appointRes = await httpJson('/api/executive-board/members', {
      method: 'POST',
      token: gadToken,
      body: {
        userId: indUserId,
        seatTitle: 'Yürütme Kurulu Üyesi (Program)',
        notes: 'Aşama 1A bağımsız YK üyeliği testi',
      },
    });
    assert.equal(appointRes.status, 201);

    // Verify /api/auth/me, /api/executive-board, and /api/secretariat/board-members all agree
    const indMe = await httpJson('/api/auth/me', { token: indToken });
    assert.equal(indMe.status, 200);
    assert.equal(indMe.json.isExecutiveBoardMember, true);
    assert.equal(indMe.json.coordinatorUnits.length, 0);
    assert.equal(indMe.json.isBoardChair, false);

    const boardAfterAppoint = await httpJson('/api/executive-board', { token: gadToken });
    assert.equal(boardAfterAppoint.status, 200);
    assert.equal(boardAfterAppoint.json.chairSource, 'secretary_general_default');
    const foundInd = (boardAfterAppoint.json.members as any[]).find((m) => Number(m.userId) === indUserId);
    assert.ok(foundInd);
    assert.equal(foundInd.isAppointedMember, true);
    assert.equal(foundInd.isNaturalMember, false);

    const secBoard = await httpJson('/api/secretariat/board-members', { token: gadToken });
    assert.equal(secBoard.status, 200);
    assert.ok((secBoard.json.members as any[]).some((m) => Number(m.userId) === indUserId));

    // 6. Assign Chairperson to the independent Executive Board member
    const assignChair = await httpJson('/api/executive-board/chair', {
      method: 'PUT',
      token: gadToken,
      body: { userId: indUserId, notes: 'Dönemsel başkanlık devri testi' },
    });
    assert.equal(assignChair.status, 200);
    assert.equal(assignChair.json.source, 'assigned');

    const boardAfterChair = await httpJson('/api/executive-board', { token: gadToken });
    assert.equal(boardAfterChair.status, 200);
    assert.equal(boardAfterChair.json.chairSource, 'assigned');
    assert.equal(Number(boardAfterChair.json.chair?.id), indUserId);

    const indMeChair = await httpJson('/api/auth/me', { token: indToken });
    assert.equal(indMeChair.json.isBoardChair, true);

    // 7. Removing an appointed member who is currently Chair automatically resets Chair back to SG default
    const removeMember = await httpJson(`/api/executive-board/members/${indUserId}`, {
      method: 'DELETE',
      token: gadToken,
      body: { notes: 'Üyelik sonlandırma testi' },
    });
    assert.equal(removeMember.status, 200);

    const boardAfterRemove = await httpJson('/api/executive-board', { token: gadToken });
    assert.equal(boardAfterRemove.status, 200);
    assert.equal(boardAfterRemove.json.chairSource, 'secretary_general_default');
    assert.equal(
      (boardAfterRemove.json.members as any[]).some((m) => Number(m.userId) === indUserId),
      false,
    );

    // 8. Re-assign Chair to coordinator then explicitly reset back to default via { userId: null }
    const coordChair = await httpJson('/api/executive-board/chair', {
      method: 'PUT',
      token: gadToken,
      body: { userId: commsMemberId },
    });
    assert.equal(coordChair.status, 200);

    const resetChair = await httpJson('/api/executive-board/chair', {
      method: 'PUT',
      token: gadToken,
      body: { userId: null },
    });
    assert.equal(resetChair.status, 200);
    assert.equal(resetChair.json.source, 'secretary_general_default');

    // 9. Verify audit logs recorded all Stage 1A mutations
    const auditRes = await httpJson('/api/audit-logs', { token: gadToken });
    assert.equal(auditRes.status, 200);
    const actions = new Set((auditRes.json.logs as any[]).map((l) => l.action));
    assert.equal(actions.has('executive_board_member_appointed'), true);
    assert.equal(actions.has('executive_board_chair_assigned'), true);
    assert.equal(actions.has('executive_board_member_removed'), true);
    assert.equal(actions.has('executive_board_chair_reset'), true);

    // Cleanup test users
    for (const uid of [indUserId, advUserId, extUserId]) {
      await httpJson(`/api/users/${uid}`, {
        method: 'DELETE',
        token: gadToken,
        body: { reason: 'Stage 1A test temizliği' },
      });
    }
  });

  it('enforces Stage 1B Advisory Board isolation, GAD visibility vs default approval separation, and Stage 2A persona-scoped dashboards', async () => {
    // 1. Create an Advisory Board user and a plain regular Member
    const advCreate = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Danışma Kurulu İzolasyon Test',
        email: 'adv.iso@cagdasmuzik.com',
        password: 'AdvIsoPassword123!',
        globalRole: 'advisory_board',
      },
    });
    assert.equal(advCreate.status, 201);
    const advId = Number(advCreate.json.id);
    const advLogin = await httpJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'adv.iso@cagdasmuzik.com', password: 'AdvIsoPassword123!' },
    });
    assert.equal(advLogin.status, 200);
    const advToken = advLogin.json.token as string;

    // Advisory Board NEGATIVE checks: Sanat workspace, repertoire, open calls, HR, projects, events, works, mail -> ALL 403
    assert.equal((await httpJson('/api/units/sanat/workspace', { token: advToken })).status, 403);
    assert.equal((await httpJson('/api/unit-modules/artistic/repertoire', { token: advToken })).status, 403);
    assert.equal((await httpJson('/api/unit-modules/artistic/open-calls', { token: advToken })).status, 403);
    assert.equal((await httpJson('/api/unit-modules/hr/applications', { token: advToken })).status, 403);
    assert.equal((await httpJson('/api/projects', { token: advToken })).status, 403);
    assert.equal((await httpJson('/api/events', { token: advToken })).status, 403);
    assert.equal((await httpJson('/api/works', { token: advToken })).status, 403);
    assert.equal((await httpJson('/api/mail/messages', { token: advToken })).status, 403);

    // Advisory Board POSITIVE checks: units list has zero hasAccess, dashboard overview returns advisory_board persona with zero units, org announcements/KB allowed
    const advUnits = await httpJson('/api/units', { token: advToken });
    assert.equal(advUnits.status, 200);
    assert.equal((advUnits.json.units as any[]).some((u) => u.hasAccess === true), false);

    const advDash = await httpJson('/api/dashboard/overview', { token: advToken });
    assert.equal(advDash.status, 200);
    assert.equal(advDash.json.persona, 'advisory_board');
    assert.equal(advDash.json.unitCapacityBreakdown.length, 0);

    assert.equal((await httpJson('/api/announcements', { token: advToken })).status, 200);
    assert.equal((await httpJson('/api/knowledge', { token: advToken })).status, 200);

    // 2. Stage 1B: GAD Visibility vs Default Approval Authority Separation
    // Submit a unit_operation approval for Kurumsal İletişim (where commsMemberId IS active coordinator)
    const unitAp = await httpJson('/api/approvals', {
      method: 'POST',
      token: commsMemberToken,
      body: {
        title: 'Birim Sosyal Medya Planı Onayı',
        category: 'unit_operation',
        summary: 'Haftalık yayın takvimi',
        unitId: commsUnitId,
      },
    });
    assert.equal(unitAp.status, 201);
    const unitApId = Number(unitAp.json.id);

    // GAD CAN view it in GET /api/approvals (visibility preserved)
    const gadApprovals = await httpJson('/api/approvals', { token: gadToken });
    assert.equal(gadApprovals.status, 200);
    assert.ok((gadApprovals.json.approvals as any[]).some((a) => Number(a.id) === unitApId));

    // GAD CANNOT auto-approve unit operational approval when unit has an active Coordinator -> 403
    const gadDeniedUnitAp = await httpJson(`/api/approvals/${unitApId}`, {
      method: 'PATCH',
      token: gadToken,
      body: { status: 'approved', reviewNote: 'Otomatik onay denemesi' },
    });
    assert.equal(gadDeniedUnitAp.status, 403);

    // Owning Unit Coordinator CAN approve their own unit operational approval -> 200
    const coordOkUnitAp = await httpJson(`/api/approvals/${unitApId}`, {
      method: 'PATCH',
      token: commsMemberToken,
      body: { status: 'approved', reviewNote: 'Birim koordinatörü onayı' },
    });
    assert.equal(coordOkUnitAp.status, 200);

    // Submit an explicitly GAD-designated artistic approval: Coordinator gets 403, GAD succeeds 200
    const artAp = await httpJson('/api/approvals', {
      method: 'POST',
      token: commsMemberToken,
      body: {
        title: 'Sezon Repertuvar Onayı',
        category: 'artistic',
        summary: '2027 sezon eser listesi',
        unitId: commsUnitId,
      },
    });
    assert.equal(artAp.status, 201);
    const artApId = Number(artAp.json.id);

    const coordDeniedArtAp = await httpJson(`/api/approvals/${artApId}`, {
      method: 'PATCH',
      token: commsMemberToken,
      body: { status: 'approved' },
    });
    assert.equal(coordDeniedArtAp.status, 403);

    const gadOkArtAp = await httpJson(`/api/approvals/${artApId}`, {
      method: 'PATCH',
      token: gadToken,
      body: { status: 'approved', reviewNote: 'Sanatsal onay verildi' },
    });
    assert.equal(gadOkArtAp.status, 200);

    // 3. Stage 2A: Persona-scoped dashboard overview checks
    const memberDash = await httpJson('/api/dashboard/overview', { token: hrMemberToken });
    assert.equal(memberDash.status, 200);
    assert.equal(memberDash.json.persona, 'unit_member');
    assert.equal(memberDash.json.unitCapacityBreakdown.length, 0);

    const coordDash = await httpJson('/api/dashboard/overview', { token: commsMemberToken });
    assert.equal(coordDash.status, 200);
    assert.equal(coordDash.json.persona, 'unit_coordinator');
    assert.equal(coordDash.json.unitCapacityBreakdown.length, 1);
    assert.equal(Number(coordDash.json.unitCapacityBreakdown[0].unitId), commsUnitId);

    const gadDash = await httpJson('/api/dashboard/overview', { token: gadToken });
    assert.equal(gadDash.status, 200);
    assert.equal(gadDash.json.persona, 'general_artistic_director');
    assert.ok(gadDash.json.unitCapacityBreakdown.length >= 5);

    // Cleanup Advisory Board test user
    await httpJson(`/api/users/${advId}`, {
      method: 'DELETE',
      token: gadToken,
      body: { reason: 'Stage 1B test temizliği' },
    });
  });

  it('enforces Stage 2B real project_id & meeting_id task relations, live sync, referential integrity, and RBAC', async () => {
    // 1. Create a Sanat project and a real project-linked task
    const projRes = await httpJson('/api/projects', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'Aşama 2B Konser Prodüksiyonu',
        description: 'Gerçek proje-görev ilişkisi testi',
        unitId: sanatUnitId,
      },
    });
    assert.equal(projRes.status, 201);
    const projectId = Number(projRes.json.id);

    const linkedTaskRes = await httpJson('/api/tasks', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'Sahne Işık Planını Hazırla',
        unitId: sanatUnitId,
        projectId,
        status: 'planned',
        priority: 'high',
      },
    });
    assert.equal(linkedTaskRes.status, 201);
    const linkedTaskId = Number(linkedTaskRes.json.id);

    // 2. Create a legacy-text-only task with a substring project_name (no projectId) — MUST NOT falsely match via LIKE
    const legacyTextTask = await httpJson('/api/tasks', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'Eski Metinli Görev',
        unitId: sanatUnitId,
        projectName: 'Konser Prodüksiyonu (Belirsiz)',
        status: 'planned',
      },
    });
    assert.equal(legacyTextTask.status, 201);
    const legacyTaskId = Number(legacyTextTask.json.id);

    // Verify /api/projects, /api/projects/:id/tasks, /api/works, and /api/tasks?projectId= all show ONLY the real linked task
    const projTasksRes = await httpJson(`/api/projects/${projectId}/tasks`, { token: gadToken });
    assert.equal(projTasksRes.status, 200);
    assert.deepEqual(
      (projTasksRes.json.tasks as any[]).map((t) => Number(t.id)),
      [linkedTaskId],
    );

    const projectsList = await httpJson('/api/projects', { token: gadToken });
    const foundProj = (projectsList.json.projects as any[]).find((p) => Number(p.id) === projectId);
    assert.ok(foundProj);
    assert.equal(foundProj.openTaskCount, 1);
    assert.equal((foundProj.tasks as any[]).length, 1);
    assert.equal(Number(foundProj.tasks[0].id), linkedTaskId);

    const tasksByProj = await httpJson(`/api/tasks?projectId=${projectId}`, { token: gadToken });
    assert.equal(tasksByProj.status, 200);
    assert.equal((tasksByProj.json.tasks as any[]).length, 1);
    assert.equal(Number(tasksByProj.json.tasks[0].projectId), projectId);
    assert.equal(tasksByProj.json.tasks[0].projectTitle, 'Aşama 2B Konser Prodüksiyonu');

    // Legacy link audit report MUST flag legacyTextTask as unmatched without guessing
    const legacyReport = await httpJson('/api/tasks/legacy-link-report', { token: gadToken });
    assert.equal(legacyReport.status, 200);
    assert.ok(
      (legacyReport.json.records as any[]).some(
        (r) => Number(r.taskId) === legacyTaskId && r.match?.status === 'unmatched',
      ),
    );

    // 3. Updating linked task status reflects immediately on /api/projects and /api/works with zero duplicates
    const completeTask = await httpJson(`/api/tasks/${linkedTaskId}`, {
      method: 'PATCH',
      token: gadToken,
      body: { status: 'completed' },
    });
    assert.equal(completeTask.status, 200);

    const worksAfterComplete = await httpJson('/api/works', { token: gadToken });
    const worksProj = (worksAfterComplete.json.projects as any[]).find((p) => Number(p.id) === projectId);
    assert.ok(worksProj);
    assert.equal(worksProj.openTaskCount, 0);
    assert.equal(worksProj.progressPct, 100);
    assert.equal(worksProj.tasks[0].status, 'completed');

    // 4. Create unit meeting and convert action item -> task with real meeting_id FK
    const mtgRes = await httpJson('/api/meetings', {
      method: 'POST',
      token: gadToken,
      body: {
        meetingType: 'unit',
        unitId: sanatUnitId,
        title: 'Aşama 2B Sanat Koordinasyon Toplantısı',
        scheduledAt: '2027-09-10T18:00',
      },
    });
    assert.equal(mtgRes.status, 201);
    const meetingId = Number(mtgRes.json.id);

    const actionTask = await httpJson(`/api/meetings/${meetingId}/action-to-task`, {
      method: 'POST',
      token: gadToken,
      body: { title: 'Toplantı Sonrası Solist Sözleşmesi', projectId },
    });
    assert.equal(actionTask.status, 201);
    assert.equal(Number(actionTask.json.meetingId), meetingId);
    assert.equal(Number(actionTask.json.projectId), projectId);
    const meetingTaskId = Number(actionTask.json.id);

    // Verify task appears on GET /api/meetings/:id/tasks and GET /api/meetings linkedTasks
    const mtgTasks = await httpJson(`/api/meetings/${meetingId}/tasks`, { token: gadToken });
    assert.equal(mtgTasks.status, 200);
    assert.ok((mtgTasks.json.tasks as any[]).some((t) => Number(t.id) === meetingTaskId));

    const mtgList = await httpJson('/api/meetings', { token: gadToken });
    const foundMtg = (mtgList.json.meetings as any[]).find((m) => Number(m.id) === meetingId);
    assert.ok(foundMtg);
    assert.ok((foundMtg.linkedTasks as any[]).some((t) => Number(t.id) === meetingTaskId));

    // 5. Negative RBAC: comms member (no Sanat access) CANNOT link a task to Sanat project or Sanat meeting (403)
    const deniedProjLink = await httpJson('/api/tasks', {
      method: 'POST',
      token: commsMemberToken,
      body: { title: 'Yetkisiz Proje Bağlantısı', unitId: commsUnitId, projectId },
    });
    assert.equal(deniedProjLink.status, 403);

    const deniedMtgLink = await httpJson(`/api/meetings/${meetingId}/tasks`, { token: commsMemberToken });
    assert.equal(deniedMtgLink.status, 403);

    // 6. Referential integrity: deleting project and meeting preserves tasks with null FK (ON DELETE SET NULL)
    const delProj = await httpJson(`/api/projects/${projectId}`, { method: 'DELETE', token: gadToken });
    assert.equal(delProj.status, 200);
    const delMtg = await httpJson(`/api/meetings/${meetingId}`, { method: 'DELETE', token: gadToken });
    assert.equal(delMtg.status, 200);

    const preservedTask = await httpJson(`/api/tasks/${meetingTaskId}`, { token: gadToken });
    assert.equal(preservedTask.status, 200);
    assert.equal(preservedTask.json.task.projectId, null);
    assert.equal(preservedTask.json.task.meetingId, null);
  });

  it('enforces Stage 3A CMP Journey visibility/edit RBAC and Stage 3B CMP OS Roadmap technical detail gating', async () => {
    // Create disposable Advisory Board & External Collaborator users for Stage 3 matrix
    const advCreate = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Stage 3 Danışma Üyesi',
        email: 'stage3.adv@cagdasmuzik.com',
        password: 'Stage3AdvPassword123!',
        globalRole: 'advisory_board',
      },
    });
    assert.equal(advCreate.status, 201);
    const advId = Number(advCreate.json.id);
    const advToken = (
      await httpJson('/api/auth/login', {
        method: 'POST',
        body: { email: 'stage3.adv@cagdasmuzik.com', password: 'Stage3AdvPassword123!' },
      })
    ).json.token as string;

    const extCreate = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Stage 3 Dış Sanatçı',
        email: 'stage3.ext@cagdasmuzik.com',
        password: 'Stage3ExtPassword123!',
        globalRole: 'external_collaborator',
      },
    });
    assert.equal(extCreate.status, 201);
    const extId = Number(extCreate.json.id);
    const extToken = (
      await httpJson('/api/auth/login', {
        method: 'POST',
        body: { email: 'stage3.ext@cagdasmuzik.com', password: 'Stage3ExtPassword123!' },
      })
    ).json.token as string;

    // --- STAGE 3A: CMP'NİN YOLCULUĞU (/api/journey) ---
    // 1. Regular member & Advisory Board CANNOT create journey records (403)
    assert.equal(
      (
        await httpJson('/api/journey', {
          method: 'POST',
          token: hrMemberToken,
          body: { eventDate: '2026-05-01', title: 'Yetkisiz Kayıt', category: 'milestone' },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await httpJson('/api/journey', {
          method: 'POST',
          token: advToken,
          body: { eventDate: '2026-05-01', title: 'Danışma Yetkisiz', category: 'milestone' },
        })
      ).status,
      403,
    );

    // 2. Reject unsafe javascript: URL (400)
    const badUrl = await httpJson('/api/journey', {
      method: 'POST',
      token: gadToken,
      body: {
        eventDate: '2026-05-01',
        title: 'Geçersiz Bağlantı Testi',
        category: 'milestone',
        documentUrl: 'javascript:alert(1)',
      },
    });
    assert.equal(badUrl.status, 400);

    // 3. Create records with distinct visibilities: executives_only, board_and_coordinators, internal_all, public_all
    const execOnlyRes = await httpJson('/api/journey', {
      method: 'POST',
      token: gadToken,
      body: {
        eventDate: '2026-04-01',
        title: 'Üst Yönetim Stratejik Notu',
        category: 'meeting_decision',
        visibility: 'executives_only',
      },
    });
    assert.equal(execOnlyRes.status, 201);
    const execOnlyId = Number(execOnlyRes.json.id);

    const boardOnlyRes = await httpJson('/api/journey', {
      method: 'POST',
      token: commsMemberToken, // active coordinator -> allowed to manage journey
      body: {
        eventDate: '2026-05-15',
        title: 'Koordinatörler İş Birliği Kararı',
        category: 'collaboration',
        visibility: 'board_and_coordinators',
      },
    });
    assert.equal(boardOnlyRes.status, 201);
    const boardOnlyId = Number(boardOnlyRes.json.id);

    const publicFutureRes = await httpJson('/api/journey', {
      method: 'POST',
      token: gadToken,
      body: {
        eventDate: '2028-01-15',
        datePrecision: 'month',
        title: 'Uluslararası Çağdaş Müzik Festivali Hedefi',
        category: 'event_concert',
        visibility: 'public_all',
        isFuturePlan: true,
        documentUrl: 'https://cagdasmuzik.com/festival',
      },
    });
    assert.equal(publicFutureRes.status, 201);
    const publicFutureId = Number(publicFutureRes.json.id);

    // Visibility matrix verification
    const gadJourney = await httpJson('/api/journey', { token: gadToken });
    assert.equal(gadJourney.status, 200);
    assert.equal(gadJourney.json.canManage, true);
    assert.ok((gadJourney.json.events as any[]).some((e) => e.id === execOnlyId));
    assert.ok((gadJourney.json.events as any[]).some((e) => e.id === boardOnlyId));
    assert.ok((gadJourney.json.events as any[]).some((e) => e.id === publicFutureId));

    const coordJourney = await httpJson('/api/journey', { token: commsMemberToken });
    assert.equal(coordJourney.status, 200);
    assert.equal(coordJourney.json.canManage, true);
    assert.equal((coordJourney.json.events as any[]).some((e) => e.id === execOnlyId), false);
    assert.equal((coordJourney.json.events as any[]).some((e) => e.id === boardOnlyId), true);

    const advJourney = await httpJson('/api/journey', { token: advToken });
    assert.equal(advJourney.status, 200);
    assert.equal(advJourney.json.canManage, false);
    assert.equal((advJourney.json.events as any[]).some((e) => e.id === execOnlyId), false);
    assert.equal((advJourney.json.events as any[]).some((e) => e.id === boardOnlyId), false);
    assert.equal((advJourney.json.events as any[]).some((e) => e.id === publicFutureId), true);

    const extJourney = await httpJson('/api/journey', { token: extToken });
    assert.equal(extJourney.status, 200);
    assert.equal((extJourney.json.events as any[]).every((e) => e.visibility === 'public_all'), true);

    // Archive test
    const archiveRes = await httpJson(`/api/journey/${boardOnlyId}`, {
      method: 'PATCH',
      token: gadToken,
      body: { isArchived: true },
    });
    assert.equal(archiveRes.status, 200);
    const afterArchive = await httpJson('/api/journey', { token: gadToken });
    assert.equal((afterArchive.json.events as any[]).some((e) => e.id === boardOnlyId), false);

    // --- STAGE 3B: CMP OS GELİŞİM YOL HARİTASI (/api/roadmap) ---
    // External collaborator MUST receive 403
    assert.equal((await httpJson('/api/roadmap', { token: extToken })).status, 403);

    // Regular member & Advisory Board CAN read roadmap, but technicalDetails MUST be omitted server-side
    const memberRoadmap = await httpJson('/api/roadmap', { token: hrMemberToken });
    assert.equal(memberRoadmap.status, 200);
    assert.equal(memberRoadmap.json.canViewTechnical, false);
    assert.equal(memberRoadmap.json.canManage, false);
    assert.ok((memberRoadmap.json.items as any[]).length >= 5);
    assert.equal(
      (memberRoadmap.json.items as any[]).every((i) => i.technicalDetails === undefined),
      true,
    );

    const advRoadmap = await httpJson('/api/roadmap', { token: advToken });
    assert.equal(advRoadmap.status, 200);
    assert.equal(advRoadmap.json.canViewTechnical, false);
    assert.equal(
      (advRoadmap.json.items as any[]).every((i) => i.technicalDetails === undefined),
      true,
    );

    // GAD & active coordinator receive technicalDetails; only GAD/SG/BT-coord can mutate
    const coordRoadmap = await httpJson('/api/roadmap', { token: commsMemberToken });
    assert.equal(coordRoadmap.status, 200);
    assert.equal(coordRoadmap.json.canViewTechnical, true);
    assert.equal(coordRoadmap.json.canManage, false);
    assert.ok((coordRoadmap.json.items as any[]).some((i) => typeof i.technicalDetails === 'string' && i.technicalDetails.length > 0));

    assert.equal(
      (
        await httpJson('/api/roadmap', {
          method: 'POST',
          token: commsMemberToken,
          body: { phaseCode: 'Aşama 9', title: 'Yetkisiz Yol Haritası' },
        })
      ).status,
      403,
    );

    const gadRoadmapAdd = await httpJson('/api/roadmap', {
      method: 'POST',
      token: gadToken,
      body: {
        phaseCode: 'Aşama 3-Test',
        phaseOrder: 95,
        milestoneLabel: 'Doğrulama',
        title: 'Otomatik Test Yol Haritası Kaydı',
        shortDescription: 'Sade açıklama.',
        technicalDetails: 'Gizli teknik ayrıntı.',
        status: 'planned',
      },
    });
    assert.equal(gadRoadmapAdd.status, 201);
    const roadmapItemId = Number(gadRoadmapAdd.json.id);

    const gadRoadmapPatch = await httpJson(`/api/roadmap/${roadmapItemId}`, {
      method: 'PATCH',
      token: gadToken,
      body: { status: 'in_progress', isArchived: true },
    });
    assert.equal(gadRoadmapPatch.status, 200);

    // Cleanup disposable users
    await httpJson(`/api/users/${advId}`, {
      method: 'DELETE',
      token: gadToken,
      body: { reason: 'Stage 3 test temizliği' },
    });
    await httpJson(`/api/users/${extId}`, {
      method: 'DELETE',
      token: gadToken,
      body: { reason: 'Stage 3 test temizliği' },
    });
  });

  it('enforces Stage 2C Ortak, Kişisel, Birim & multi-unit coordinator calendars without leaks or duplicates', async () => {
    // Create disposable Advisory Board user + Multi-Unit Coordinator (İK + Kurumsal İletişim)
    const advCreate = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Stage 2C Danışma Üyesi',
        email: 'stage2c.adv@cagdasmuzik.com',
        password: 'Stage2cAdvPassword123!',
        globalRole: 'advisory_board',
      },
    });
    assert.equal(advCreate.status, 201);
    const advId = Number(advCreate.json.id);
    const advToken = (
      await httpJson('/api/auth/login', {
        method: 'POST',
        body: { email: 'stage2c.adv@cagdasmuzik.com', password: 'Stage2cAdvPassword123!' },
      })
    ).json.token as string;

    const multiCreate = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Çoklu Birim Koordinatörü 2C',
        email: 'stage2c.multi@cagdasmuzik.com',
        password: 'Stage2cMultiPassword123!',
        globalRole: 'member',
        unitIds: [hrUnitId, commsUnitId],
      },
    });
    assert.equal(multiCreate.status, 201);
    const multiId = Number(multiCreate.json.id);
    const multiToken = (
      await httpJson('/api/auth/login', {
        method: 'POST',
        body: { email: 'stage2c.multi@cagdasmuzik.com', password: 'Stage2cMultiPassword123!' },
      })
    ).json.token as string;

    // Appoint multiId as coordinator of BOTH HR & Comms (temporarily; commsMemberId was comms coordinator)
    assert.equal(
      (
        await httpJson(`/api/units/${hrUnitId}/coordinator`, {
          method: 'PUT',
          token: gadToken,
          body: { userId: multiId },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await httpJson(`/api/units/${commsUnitId}/coordinator`, {
          method: 'PUT',
          token: gadToken,
          body: { userId: multiId },
        })
      ).status,
      200,
    );

    // Seed single-source calendar entries across scopes:
    // 1) Shared org event, 2) Private Sanat meeting, 3) HR unit entry, 4) Comms unit entry, 5) Shared-to-master unit entry with secret description
    const orgEv = await httpJson('/api/calendar/v2/events', {
      method: 'POST',
      token: gadToken,
      body: {
        title: '2C Kurumsal Sezon Açılış Konseri',
        scope: 'organization',
        startAt: '2027-10-10T19:00:00',
        category: 'concert',
        sharedToMaster: true,
      },
    });
    assert.equal(orgEv.status, 201);

    const secretSanatMtg = await httpJson('/api/meetings', {
      method: 'POST',
      token: gadToken,
      body: {
        meetingType: 'unit',
        unitId: sanatUnitId,
        title: 'GİZLİ Sanat İç Değerlendirme 2C',
        scheduledAt: '2027-10-11T15:00',
      },
    });
    assert.equal(secretSanatMtg.status, 201);

    const hrCal = await httpJson('/api/calendar/v2/events', {
      method: 'POST',
      token: multiToken,
      body: {
        title: '2C İK Mülakat Günü',
        description: 'GİZLİ İK değerlendirme notu',
        scope: 'unit',
        unitId: hrUnitId,
        startAt: '2027-10-12T10:00:00',
        category: 'meeting',
        sharedToMaster: true,
      },
    });
    assert.equal(hrCal.status, 201);

    const commsCal = await httpJson('/api/calendar/v2/events', {
      method: 'POST',
      token: multiToken,
      body: {
        title: '2C Basın Bülteni Yayını',
        scope: 'unit',
        unitId: commsUnitId,
        startAt: '2027-10-13T11:00:00',
        category: 'deadline',
        sharedToMaster: false,
      },
    });
    assert.equal(commsCal.status, 201);

    const personalTask = await httpJson('/api/tasks', {
      method: 'POST',
      token: multiToken,
      body: {
        title: '2C Kişisel Görev Termini',
        unitId: commsUnitId,
        assigneeId: multiId,
        dueDate: '2027-10-14',
        priority: 'normal',
      },
    });
    assert.equal(personalTask.status, 201);

    // 1. Advisory Board reads Ortak CMP Takvimi: sees org concert & basic shared title, NEVER sees secret Sanat meeting or HR description, and gets 403 on POST
    const advMaster = await httpJson('/api/calendar/v2/events?viewMode=master', { token: advToken });
    assert.equal(advMaster.status, 200);
    assert.equal(advMaster.json.meta.isAdvisory, true);
    assert.equal(advMaster.json.meta.canCreate, false);
    const advTitles = (advMaster.json.items as any[]).map((i) => i.title);
    assert.equal(advTitles.includes('2C Kurumsal Sezon Açılış Konseri'), true);
    assert.equal(advTitles.includes('GİZLİ Sanat İç Değerlendirme 2C'), false);
    assert.equal(advTitles.includes('2C Basın Bülteni Yayını'), false);
    assert.equal(advMaster.text.includes('GİZLİ İK değerlendirme notu'), false);

    const advPostDenied = await httpJson('/api/calendar/v2/events', {
      method: 'POST',
      token: advToken,
      body: { title: 'Yetkisiz Danışma Kaydı', scope: 'personal', startAt: '2027-10-15T10:00:00' },
    });
    assert.equal(advPostDenied.status, 403);

    // 2. Multi-unit coordinator merges HR + Comms via unitScope=my_units AND unitIds=hr,comms; blocked from Sanat (403)
    const multiMerged = await httpJson('/api/calendar/v2/events?viewMode=unit&unitScope=my_units', {
      token: multiToken,
    });
    assert.equal(multiMerged.status, 200);
    assert.equal(multiMerged.json.meta.isMultiUnitCoordinator, true);
    const mergedTitles = (multiMerged.json.items as any[]).map((i) => i.title);
    assert.equal(mergedTitles.includes('2C İK Mülakat Günü'), true);
    assert.equal(mergedTitles.includes('2C Basın Bülteni Yayını'), true);
    assert.equal(mergedTitles.includes('GİZLİ Sanat İç Değerlendirme 2C'), false);

    // No duplicate IDs in merged view
    const mergedIds = (multiMerged.json.items as any[]).map((i) => i.id);
    assert.equal(mergedIds.length, new Set(mergedIds).size);

    const multiDeniedSanat = await httpJson(
      `/api/calendar/v2/events?viewMode=unit&unitIds=${hrUnitId},${sanatUnitId}`,
      { token: multiToken },
    );
    assert.equal(multiDeniedSanat.status, 403);

    // 3. Personal view combines user's own task + org concert + unit entries without duplicating records
    const personalCal = await httpJson('/api/calendar/v2/events?viewMode=personal', { token: multiToken });
    assert.equal(personalCal.status, 200);
    const pTitles = (personalCal.json.items as any[]).map((i) => String(i.title));
    assert.equal(pTitles.some((t) => t.includes('2C Kişisel Görev Termini')), true);
    assert.equal(pTitles.includes('2C Kurumsal Sezon Açılış Konseri'), true);
    const pIds = (personalCal.json.items as any[]).map((i) => i.id);
    assert.equal(pIds.length, new Set(pIds).size);

    // 4. Type filter isolates tasks & deadlines and excludes concerts/meetings
    const tasksOnly = await httpJson('/api/calendar/v2/events?viewMode=personal&typeFilter=task', {
      token: multiToken,
    });
    assert.equal(tasksOnly.status, 200);
    assert.equal(
      (tasksOnly.json.items as any[]).every((i) => i.sourceType === 'task' || i.category === 'deadline'),
      true,
    );
    assert.equal(
      (tasksOnly.json.items as any[]).some(
        (i) => i.sourceType === 'task' && String(i.title).includes('2C Kişisel Görev Termini'),
      ),
      true,
    );

    // Restore original Comms coordinator & cleanup disposable users
    await httpJson(`/api/units/${commsUnitId}/coordinator`, {
      method: 'PUT',
      token: gadToken,
      body: { userId: commsMemberId },
    });
    await httpJson(`/api/users/${advId}`, {
      method: 'DELETE',
      token: gadToken,
      body: { reason: 'Stage 2C test temizliği' },
    });
    await httpJson(`/api/users/${multiId}`, {
      method: 'DELETE',
      token: gadToken,
      body: { reason: 'Stage 2C test temizliği' },
    });
  });

  it('enforces Stage 2D cross-unit processes: HR onboarding (no PII leak), event safe date-shift cascade, cross-unit requests, Comms Coordinator approval, meeting actions, and RBAC', async () => {
    // Prepare disposable Advisory Board user & Sanat unit member for negative RBAC checks
    const advCreate = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Stage 2D Danışma Üyesi',
        email: 'stage2d.adv@cagdasmuzik.com',
        password: 'Stage2dAdvPassword123!',
        globalRole: 'advisory_board',
      },
    });
    assert.equal(advCreate.status, 201);
    const advId = Number(advCreate.json.id);
    const advToken = (
      await httpJson('/api/auth/login', {
        method: 'POST',
        body: { email: 'stage2d.adv@cagdasmuzik.com', password: 'Stage2dAdvPassword123!' },
      })
    ).json.token as string;

    const sanatUserCreate = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Stage 2D Sanat Üyesi',
        email: 'stage2d.sanat@cagdasmuzik.com',
        password: 'Stage2dSanatPassword123!',
        globalRole: 'member',
        unitIds: [sanatUnitId],
      },
    });
    assert.equal(sanatUserCreate.status, 201);
    const sanatUserId = Number(sanatUserCreate.json.id);
    const sanatToken = (
      await httpJson('/api/auth/login', {
        method: 'POST',
        body: { email: 'stage2d.sanat@cagdasmuzik.com', password: 'Stage2dSanatPassword123!' },
      })
    ).json.token as string;

    // Ensure commsMemberId is active coordinator of Kurumsal İletişim for approval authority checks
    assert.equal(
      (
        await httpJson(`/api/units/${commsUnitId}/coordinator`, {
          method: 'PUT',
          token: gadToken,
          body: { userId: commsMemberId },
        })
      ).status,
      200,
    );

    // -------------------------------------------------------------------------
    // SCENARIO 1: HR Volunteer Application -> 1-Click Onboard -> Unit Assignment + 2 Tasks + ZERO PII LEAK
    // -------------------------------------------------------------------------
    const secretHrNote = 'GIZLI_KVKK_NOTU_TC_999888777';
    const hrAppCreate = await httpJson('/api/unit-modules/hr/applications', {
      method: 'POST',
      token: hrMemberToken,
      body: {
        applicantName: 'Zeynep Yeni Gönüllü',
        applicantEmail: 'stage2d.volunteer@cagdasmuzik.com',
        targetUnitSlug: 'kurumsal-iletisim',
        roleInterest: 'Sosyal Medya Gönüllüsü',
        notes: secretHrNote,
      },
    });
    assert.equal(hrAppCreate.status, 201);
    const hrAppId = Number(hrAppCreate.json.id);

    // Non-HR & Advisory MUST be blocked (403) from HR applications and onboarding
    assert.equal((await httpJson('/api/unit-modules/hr/applications', { token: commsMemberToken })).status, 403);
    assert.equal((await httpJson('/api/unit-modules/hr/applications', { token: advToken })).status, 403);
    assert.equal(
      (
        await httpJson(`/api/unit-modules/hr/applications/${hrAppId}/onboard`, {
          method: 'POST',
          token: commsMemberToken,
          body: { targetUnitId: commsUnitId },
        })
      ).status,
      403,
    );

    const onboardRes = await httpJson(`/api/unit-modules/hr/applications/${hrAppId}/onboard`, {
      method: 'POST',
      token: hrMemberToken,
      body: { targetUnitId: commsUnitId },
    });
    assert.equal(onboardRes.status, 200);
    assert.equal(onboardRes.json.ok, true);
    assert.equal(onboardRes.json.unitId, commsUnitId);
    assert.equal(onboardRes.json.createdTasks.length, 2);
    const onboardedUserId = Number(onboardRes.json.userId);
    assert.ok(onboardedUserId > 0);

    // Idempotent repeat click must NOT duplicate tasks
    const onboardRepeat = await httpJson(`/api/unit-modules/hr/applications/${hrAppId}/onboard`, {
      method: 'POST',
      token: hrMemberToken,
      body: { targetUnitId: commsUnitId },
    });
    assert.equal(onboardRepeat.status, 200);
    assert.equal(onboardRepeat.json.alreadyOnboarded, true);
    assert.equal(onboardRepeat.json.createdTasks.length, 0);

    // Verify created onboarding tasks visible to Comms unit contain ZERO HR PII / secret notes / email
    const commsTasksRes = await httpJson(`/api/tasks?unitId=${commsUnitId}`, { token: commsMemberToken });
    assert.equal(commsTasksRes.status, 200);
    const onboardedTaskIds = new Set((onboardRes.json.createdTasks as any[]).map((t) => Number(t.id)));
    const fetchedOnboardingTasks = (commsTasksRes.json.tasks as any[]).filter((t) => onboardedTaskIds.has(Number(t.id)));
    assert.equal(fetchedOnboardingTasks.length, 2);
    const serializedTasks = JSON.stringify(fetchedOnboardingTasks);
    assert.equal(serializedTasks.includes(secretHrNote), false, 'HR secret notes must NEVER leak into tasks');
    assert.equal(serializedTasks.includes('stage2d.volunteer@cagdasmuzik.com'), false, 'Applicant email must NEVER leak into task text');

    // -------------------------------------------------------------------------
    // SCENARIO 2: Project + Linked Event + Template Prep Tasks + Safe Date-Shift Cascade
    // -------------------------------------------------------------------------
    const projRes = await httpJson('/api/projects', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'Stage 2D Festivali Projesi',
        unitId: sanatUnitId,
        summary: 'Birimler arası koordinasyon testi',
      },
    });
    assert.equal(projRes.status, 201);
    const projectId = Number(projRes.json.id);

    const evRes = await httpJson('/api/events', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'Stage 2D Gala Konseri',
        eventType: 'concert',
        unitId: sanatUnitId,
        projectId,
        eventDate: '2027-11-10',
        venue: 'Büyük Salon',
      },
    });
    assert.equal(evRes.status, 201);
    const eventId = Number(evRes.json.id);

    // Generate 3 template prep tasks linked via real event_id & project_id
    const tmplRes = await httpJson(`/api/events/${eventId}/generate-template-tasks`, {
      method: 'POST',
      token: gadToken,
      body: {},
    });
    assert.equal(tmplRes.status, 201);
    assert.equal(tmplRes.json.createdTasks.length, 3);
    const lockedTaskId = Number(tmplRes.json.createdTasks[0].id);
    const unlockedTaskId = Number(tmplRes.json.createdTasks[1].id);

    // Customize 1 task's dueDate manually -> must set due_date_locked = 1
    const lockPatch = await httpJson(`/api/tasks/${lockedTaskId}`, {
      method: 'PATCH',
      token: gadToken,
      body: { dueDate: '2027-11-01', assigneeId: sanatUserId },
    });
    assert.equal(lockPatch.status, 200);

    // Shift eventDate forward by +5 days (2027-11-10 -> 2027-11-15)
    const evShiftRes = await httpJson(`/api/events/${eventId}`, {
      method: 'PATCH',
      token: gadToken,
      body: {
        eventDate: '2027-11-15',
        postEventNotes: 'Ön değerlendirme notu kaydedildi.',
      },
    });
    assert.equal(evShiftRes.status, 200);
    assert.equal(evShiftRes.json.shiftedTaskCount, 2);
    assert.equal(evShiftRes.json.skippedLockedTaskCount, 1);

    // Verify unlocked task shifted to 2027-11-15 while locked task kept exact custom 2027-11-01
    const afterShiftTasks = await httpJson('/api/tasks', { token: gadToken });
    const tLocked = (afterShiftTasks.json.tasks as any[]).find((t) => Number(t.id) === lockedTaskId);
    const tUnlocked = (afterShiftTasks.json.tasks as any[]).find((t) => Number(t.id) === unlockedTaskId);
    assert.equal(tLocked.dueDate, '2027-11-01');
    assert.equal(tUnlocked.dueDate, '2027-11-15');
    assert.equal(Number(tUnlocked.eventId), eventId);
    assert.equal(Number(tUnlocked.projectId), projectId);

    // Verify event moved to 2027-11-15 on Ortak CMP Takvimi
    const calAfterShift = await httpJson('/api/calendar/v2/events?viewMode=master', { token: gadToken });
    const shiftedCalItem = (calAfterShift.json.items as any[]).find(
      (i) => i.sourceType === 'event' && Number(i.numericId) === eventId,
    );
    assert.ok(shiftedCalItem, 'Shifted event must appear on calendar');
    assert.ok(String(shiftedCalItem.startAt).startsWith('2027-11-15'), `Expected 2027-11-15, got ${shiftedCalItem.startAt}`);

    // -------------------------------------------------------------------------
    // SCENARIO 3: Cross-Unit Request -> Routed to Comms -> Converted to Content Studio
    // -------------------------------------------------------------------------
    // Advisory Board gets 403 on GET & POST cross-unit-requests
    assert.equal((await httpJson('/api/cross-unit-requests', { token: advToken })).status, 403);
    assert.equal(
      (
        await httpJson('/api/cross-unit-requests', {
          method: 'POST',
          token: advToken,
          body: { targetUnitId: commsUnitId, title: 'Yetkisiz Talep' },
        })
      ).status,
      403,
    );

    // Non-executive cannot spoof requesterUnitId of an unrelated unit
    assert.equal(
      (
        await httpJson('/api/cross-unit-requests', {
          method: 'POST',
          token: sanatToken,
          body: { requesterUnitId: hrUnitId, targetUnitId: commsUnitId, title: 'Sahte Birim Talebi' },
        })
      ).status,
      403,
    );

    // Sanat user sends valid cross-unit comms request to Kurumsal İletişim
    const curCreate = await httpJson('/api/cross-unit-requests', {
      method: 'POST',
      token: sanatToken,
      body: {
        requesterUnitId: sanatUnitId,
        targetUnitSlug: 'kurumsal-iletisim',
        projectId,
        eventId,
        title: 'Gala Konseri Sosyal Medya ve Basın Duyurusu',
        description: 'Afiş ve program notu paylaşımı.',
        requestType: 'comms_content',
        dueDate: '2027-11-12',
      },
    });
    assert.equal(curCreate.status, 201);
    const curId = Number(curCreate.json.id);

    // Sanat user CANNOT convert into Comms Content Studio (403)
    assert.equal(
      (
        await httpJson(`/api/cross-unit-requests/${curId}`, {
          method: 'PATCH',
          token: sanatToken,
          body: { convertTo: 'comms_content' },
        })
      ).status,
      403,
    );

    // Comms coordinator converts request into a Content Studio item scheduled for 2027-11-12
    const curConvert = await httpJson(`/api/cross-unit-requests/${curId}`, {
      method: 'PATCH',
      token: commsMemberToken,
      body: {
        convertTo: 'comms_content',
        channel: 'instagram',
        scheduledFor: '2027-11-12',
        responseNote: 'İçerik takvimine alındı.',
      },
    });
    assert.equal(curConvert.status, 200);
    assert.equal(curConvert.json.status, 'in_progress');
    const linkedContentId = Number(curConvert.json.linkedContentId);
    assert.ok(linkedContentId > 0);

    // -------------------------------------------------------------------------
    // SCENARIO 4: Comms Calendar Visibility & Comms Coordinator Approval Authority (NOT GAD!)
    // -------------------------------------------------------------------------
    const commsCalRes = await httpJson(`/api/calendar/v2/events?viewMode=unit&unitId=${commsUnitId}`, {
      token: commsMemberToken,
    });
    assert.equal(commsCalRes.status, 200);
    assert.equal(
      (commsCalRes.json.items as any[]).some(
        (i) => String(i.title).includes('Gala Konseri Sosyal Medya ve Basın Duyurusu') && String(i.startAt).startsWith('2027-11-12'),
      ),
      true,
      'Scheduled Comms content item must appear on Kurumsal İletişim unit calendar',
    );

    // When active Comms Coordinator exists, GAD MUST get 403 on routine comms content approval!
    const gadApproveDenied = await httpJson(`/api/unit-modules/comms/content/${linkedContentId}/approve`, {
      method: 'POST',
      token: gadToken,
      body: {},
    });
    assert.equal(gadApproveDenied.status, 403);

    // Active Comms Coordinator approves -> 200 & moves to scheduled
    const coordApproveOk = await httpJson(`/api/unit-modules/comms/content/${linkedContentId}/approve`, {
      method: 'POST',
      token: commsMemberToken,
      body: {},
    });
    assert.equal(coordApproveOk.status, 200);
    assert.equal(coordApproveOk.json.approvalStatus, 'approved');
    assert.equal(coordApproveOk.json.stage, 'scheduled');

    // -------------------------------------------------------------------------
    // SCENARIO 5: Meeting Action -> Task with Assignee, DueDate, Project, Event + Notification
    // -------------------------------------------------------------------------
    const mtgRes = await httpJson('/api/meetings', {
      method: 'POST',
      token: gadToken,
      body: {
        meetingType: 'unit',
        unitId: sanatUnitId,
        title: 'Stage 2D Festival Koordinasyon Toplantısı',
        scheduledAt: '2027-11-03T14:00',
      },
    });
    assert.equal(mtgRes.status, 201);
    const mtgId = Number(mtgRes.json.id);

    const actionRes = await httpJson(`/api/meetings/${mtgId}/action-to-task`, {
      method: 'POST',
      token: gadToken,
      body: {
        actionTitle: 'Sahne ses düzeni son onayı',
        assigneeId: sanatUserId,
        dueDate: '2027-11-08',
        projectId,
        eventId,
      },
    });
    assert.equal(actionRes.status, 201);
    const actionTaskId = Number(actionRes.json.id);

    const sanatMineTasks = await httpJson('/api/tasks?scope=mine', { token: sanatToken });
    assert.equal(sanatMineTasks.status, 200);
    assert.equal(
      (sanatMineTasks.json.tasks as any[]).some(
        (t) => Number(t.id) === actionTaskId && Number(t.meetingId) === mtgId && Number(t.projectId) === projectId && Number(t.eventId) === eventId,
      ),
      true,
    );

    const sanatNotifs = await httpJson('/api/notifications', { token: sanatToken });
    assert.equal(sanatNotifs.status, 200);
    assert.equal(
      (sanatNotifs.json.notifications as any[]).some((n) => String(n.message || n.title).includes('Sahne ses düzeni son onayı')),
      true,
    );

    // -------------------------------------------------------------------------
    // SCENARIO 6 & 7: Project Hub Aggregation + RBAC Filtering (Comms hidden from Sanat member!)
    // -------------------------------------------------------------------------
    const worksComms = await httpJson('/api/works', { token: commsMemberToken });
    assert.equal(worksComms.status, 200);
    const projForComms = (worksComms.json.projects as any[]).find((p) => Number(p.id) === projectId);
    assert.ok(projForComms);
    assert.equal(projForComms.events.length >= 1, true);
    assert.equal(projForComms.commsItems.length >= 1, true);
    assert.equal(projForComms.crossUnitRequests.length >= 1, true);
    assert.equal(projForComms.involvedUnits.length >= 1, true);

    const worksSanat = await httpJson('/api/works', { token: sanatToken });
    assert.equal(worksSanat.status, 200);
    const projForSanat = (worksSanat.json.projects as any[]).find((p) => Number(p.id) === projectId);
    assert.ok(projForSanat);
    assert.equal(projForSanat.commsItems.length, 0, 'Unrelated Sanat member must NOT receive private Comms Content Studio items');
    assert.equal(projForSanat.meetings.some((m: any) => Number(m.id) === mtgId), true);

    // Advisory Board gets 403 on /api/works
    assert.equal((await httpJson('/api/works', { token: advToken })).status, 403);

    // Cleanup disposable Stage 2D users
    for (const uid of [advId, sanatUserId, onboardedUserId]) {
      await httpJson(`/api/users/${uid}`, {
        method: 'DELETE',
        token: gadToken,
        body: { reason: 'Stage 2D test temizliği' },
      });
    }
  });

  it('enforces Stage 4 Executive Board workspace, configurable voting policy, and idempotent resolution-to-tasks execution', async () => {
    // 1. Create a non-coordinator appointed EB member and an Advisory Board user
    const ebCreate = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Atanmış YK Üyesi (Koordinatör Değil)',
        email: 'stage4.eb@cagdasmuzik.com',
        password: 'Stage4EbPassword123!',
        globalRole: 'member',
      },
    });
    assert.equal(ebCreate.status, 201);
    const ebUserId = Number(ebCreate.json.id);

    const appointRes = await httpJson('/api/executive-board/members', {
      method: 'POST',
      token: gadToken,
      body: { userId: ebUserId, seatTitle: 'Bağımsız Yürütme Kurulu Üyesi' },
    });
    assert.equal(appointRes.status, 201);

    const ebToken = (
      await httpJson('/api/auth/login', {
        method: 'POST',
        body: { email: 'stage4.eb@cagdasmuzik.com', password: 'Stage4EbPassword123!' },
      })
    ).json.token as string;

    const advCreate = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Stage 4 Danışma Üyesi',
        email: 'stage4.adv@cagdasmuzik.com',
        password: 'Stage4AdvPassword123!',
        globalRole: 'advisory_board',
      },
    });
    assert.equal(advCreate.status, 201);
    const advId = Number(advCreate.json.id);
    const advToken = (
      await httpJson('/api/auth/login', {
        method: 'POST',
        body: { email: 'stage4.adv@cagdasmuzik.com', password: 'Stage4AdvPassword123!' },
      })
    ).json.token as string;

    // 2. Non-coordinator EB member CAN access executive meetings, resolutions, and submit agenda proposal; Advisory Board gets 403
    const mtgCreate = await httpJson('/api/meetings', {
      method: 'POST',
      token: gadToken,
      body: {
        meetingType: 'executive_board',
        title: 'Stage 4 Yürütme Kurulu Toplantısı',
        scheduledAt: '2027-12-01T19:00',
      },
    });
    assert.equal(mtgCreate.status, 201);
    const mtgId = Number(mtgCreate.json.id);

    const ebMeetings = await httpJson('/api/meetings', { token: ebToken });
    assert.equal(ebMeetings.status, 200);
    assert.ok((ebMeetings.json.meetings as any[]).some((m) => Number(m.id) === mtgId));

    const proposalRes = await httpJson('/api/board/agenda-proposals', {
      method: 'POST',
      token: ebToken,
      body: {
        meetingId: mtgId,
        title: '2027 Sezon Burs Programı Gündem Önerisi',
        summary: 'Genç besteciler için açık çağrı takviminin belirlenmesi.',
      },
    });
    assert.equal(proposalRes.status, 201);

    assert.equal((await httpJson('/api/board/agenda-proposals', { token: advToken })).status, 403);
    assert.equal((await httpJson('/api/board/voting-policy', { token: advToken })).status, 403);

    // 3. Create draft resolution and open voting BEFORE configuring voting policy -> finalizing MUST fail with 409!
    const resCreate = await httpJson('/api/resolutions', {
      method: 'POST',
      token: gadToken,
      body: {
        meetingId: mtgId,
        decisionDate: '2027-12-01',
        decisionText: 'Genç besteciler için 2027 burs programı başlatılmasına karar verildi.',
        responsibleUnitId: sanatUnitId,
      },
    });
    assert.equal(resCreate.status, 201);
    const resolutionId = Number(resCreate.json.id);

    // Direct status:'adopted' while policy unconfigured -> 409
    const directAdoptBlocked = await httpJson(`/api/resolutions/${resolutionId}`, {
      method: 'PATCH',
      token: gadToken,
      body: { status: 'adopted' },
    });
    assert.equal(directAdoptBlocked.status, 409);

    const openVote = await httpJson(`/api/resolutions/${resolutionId}/voting/open`, {
      method: 'POST',
      token: gadToken,
      body: {},
    });
    assert.equal(openVote.status, 200);

    // Non-coordinator EB member casts vote; Advisory Board gets 403
    assert.equal(
      (
        await httpJson(`/api/resolutions/${resolutionId}/vote`, {
          method: 'POST',
          token: advToken,
          body: { vote: 'approve' },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await httpJson(`/api/resolutions/${resolutionId}/vote`, {
          method: 'POST',
          token: ebToken,
          body: { vote: 'approve', rationale: 'Program hedefleriyle uyumlu.' },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await httpJson(`/api/resolutions/${resolutionId}/vote`, {
          method: 'POST',
          token: commsMemberToken,
          body: { vote: 'approve' },
        })
      ).status,
      200,
    );
    // GAD votes reject to prove NO automatic GAD veto exists!
    assert.equal(
      (
        await httpJson(`/api/resolutions/${resolutionId}/vote`, {
          method: 'POST',
          token: gadToken,
          body: { vote: 'reject', rationale: 'Bütçe şerhi' },
        })
      ).status,
      200,
    );

    // Closing while voting policy is unconfigured MUST return 409
    const closeUnconfigured = await httpJson(`/api/resolutions/${resolutionId}/voting/close`, {
      method: 'POST',
      token: gadToken,
      body: {},
    });
    assert.equal(closeUnconfigured.status, 409);

    // 4. Configure official voting policy (quorum 50%, simple majority of votes cast, no GAD veto)
    const setPolicy = await httpJson('/api/board/voting-policy', {
      method: 'PUT',
      token: gadToken,
      body: {
        quorumMode: 'percentage_of_members',
        quorumValue: 50,
        majorityMode: 'simple_of_votes_cast',
        abstainPolicy: 'exclude_from_denominator',
        tieBreakerPolicy: 'reject_on_tie',
        allowVoteWeight: false,
        policyNote: 'Test amaçlı Yürütme Kurulu oylama yönergesi',
      },
    });
    assert.equal(setPolicy.status, 200);

    // Close voting now -> 2 approve vs 1 reject -> adopted despite GAD voting reject!
    const closeAdopted = await httpJson(`/api/resolutions/${resolutionId}/voting/close`, {
      method: 'POST',
      token: gadToken,
      body: {},
    });
    assert.equal(closeAdopted.status, 200);
    assert.equal(closeAdopted.json.status, 'adopted');

    // 5. Stage 4C: Create multiple tasks from adopted resolution with idempotency + separate execution_status tracking
    const createTasks1 = await httpJson(`/api/resolutions/${resolutionId}/tasks`, {
      method: 'POST',
      token: gadToken,
      body: {
        items: [
          { itemKey: 'burs-metni', title: 'Burs başvuru çağrı metnini hazırla', unitId: commsUnitId, dueDate: '2027-12-10' },
          { itemKey: 'juri-secimi', title: 'Besteci jüri üyelerini belirle', unitId: sanatUnitId, dueDate: '2027-12-15' },
        ],
      },
    });
    assert.equal(createTasks1.status, 201);
    assert.equal(createTasks1.json.createdTasks.length, 2);
    const task1Id = Number(createTasks1.json.createdTasks[0].id);
    const task2Id = Number(createTasks1.json.createdTasks[1].id);

    // Repeat identical call -> zero duplicates created!
    const createTasks2 = await httpJson(`/api/resolutions/${resolutionId}/tasks`, {
      method: 'POST',
      token: gadToken,
      body: {
        items: [
          { itemKey: 'burs-metni', title: 'Burs başvuru çağrı metnini hazırla', unitId: commsUnitId, dueDate: '2027-12-10' },
          { itemKey: 'juri-secimi', title: 'Besteci jüri üyelerini belirle', unitId: sanatUnitId, dueDate: '2027-12-15' },
        ],
      },
    });
    assert.equal(createTasks2.status, 200);
    assert.equal(createTasks2.json.createdTasks.length, 0);
    assert.equal(createTasks2.json.skippedDuplicates.length, 2);

    // Complete both linked tasks -> executionStatus becomes 'completed' while historical decision status STAYS 'adopted'!
    assert.equal((await httpJson(`/api/tasks/${task1Id}`, { method: 'PATCH', token: gadToken, body: { status: 'completed' } })).status, 200);
    assert.equal((await httpJson(`/api/tasks/${task2Id}`, { method: 'PATCH', token: gadToken, body: { status: 'completed' } })).status, 200);

    const resAfterTasks = await httpJson('/api/resolutions', { token: ebToken });
    assert.equal(resAfterTasks.status, 200);
    const foundRes = (resAfterTasks.json.resolutions as any[]).find((r) => Number(r.id) === resolutionId);
    assert.ok(foundRes);
    assert.equal(foundRes.status, 'adopted', 'Historical decision status must remain adopted when tasks finish');
    assert.equal(foundRes.executionStatus, 'completed');
    assert.equal(foundRes.executionSummary.progressPct, 100);
    assert.equal(foundRes.linkedTasks.length, 2);

    // Cleanup Stage 4 users & EB membership
    await httpJson(`/api/executive-board/members/${ebUserId}`, { method: 'DELETE', token: gadToken, body: {} });
    for (const uid of [ebUserId, advId]) {
      await httpJson(`/api/users/${uid}`, {
        method: 'DELETE',
        token: gadToken,
        body: { reason: 'Stage 4 test temizliği' },
      });
    }
  });

  it('enforces Stage 5 Unified Approval Center live aggregation, strict per-source RBAC, and zero duplicate mutations', async () => {
    // 1. Create a comms_content item in review + a unit_operation approval in Comms unit + an Advisory Board user
    const contentRes = await httpJson('/api/unit-modules/comms/content', {
      method: 'POST',
      token: commsMemberToken,
      body: {
        title: 'Stage 5 Birleşik Onay Basın Bülteni',
        channel: 'press_release',
        stage: 'review',
        scheduledDate: '2027-12-20',
      },
    });
    assert.equal(contentRes.status, 201);
    const contentId = Number(contentRes.json.id);

    const apRes = await httpJson('/api/approvals', {
      method: 'POST',
      token: commsMemberToken,
      body: {
        title: 'Stage 5 İletişim Operasyon Onayı',
        category: 'unit_operation',
        summary: 'Matbaa baskı onayı',
        unitId: commsUnitId,
      },
    });
    assert.equal(apRes.status, 201);
    const apId = Number(apRes.json.id);

    const advCreate = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Stage 5 Danışma Üyesi',
        email: 'stage5.adv@cagdasmuzik.com',
        password: 'Stage5AdvPassword123!',
        globalRole: 'advisory_board',
      },
    });
    assert.equal(advCreate.status, 201);
    const advId = Number(advCreate.json.id);
    const advToken = (
      await httpJson('/api/auth/login', {
        method: 'POST',
        body: { email: 'stage5.adv@cagdasmuzik.com', password: 'Stage5AdvPassword123!' },
      })
    ).json.token as string;

    // Advisory Board gets 403 on Unified Approval Center
    assert.equal((await httpJson('/api/approvals/unified', { token: advToken })).status, 403);

    // 2. GAD sees both items in /api/approvals/unified (visibility preserved), but canDecide MUST be false for both!
    const gadUnified = await httpJson('/api/approvals/unified?status=pending', { token: gadToken });
    assert.equal(gadUnified.status, 200);
    const gadContentItem = (gadUnified.json.items as any[]).find(
      (i) => i.sourceType === 'comms_content' && Number(i.sourceId) === contentId,
    );
    const gadUnitApItem = (gadUnified.json.items as any[]).find(
      (i) => i.sourceType === 'approval' && Number(i.sourceId) === apId,
    );
    assert.ok(gadContentItem);
    assert.ok(gadUnitApItem);
    assert.equal(gadContentItem.canDecide, false, 'GAD must NOT be auto-approver for Comms content when Comms Coordinator is active');
    assert.equal(gadUnitApItem.canDecide, false, 'GAD must NOT be auto-approver for unit operational approval when Coordinator is active');

    // GAD attempting to decide via unified endpoint MUST receive 403
    assert.equal(
      (
        await httpJson(`/api/approvals/unified/comms_content/${contentId}/decide`, {
          method: 'POST',
          token: gadToken,
          body: { decision: 'approved', note: 'Yetkisiz onay' },
        })
      ).status,
      403,
    );

    // 3. Comms Coordinator decides comms_content (approved) and unit approval (revision_requested) directly on source tables
    const commsApproveContent = await httpJson(`/api/approvals/unified/comms_content/${contentId}/decide`, {
      method: 'POST',
      token: commsMemberToken,
      body: { decision: 'approved', note: 'İletişim Koordinatörü onayı verildi.' },
    });
    assert.equal(commsApproveContent.status, 200);

    const commsRevisionAp = await httpJson(`/api/approvals/unified/approval/${apId}/decide`, {
      method: 'POST',
      token: commsMemberToken,
      body: { decision: 'revision_requested', note: 'Teklif tutarını güncelleyin.' },
    });
    assert.equal(commsRevisionAp.status, 200);

    // Verify source tables mutated directly (zero duplicate approval copies)
    const verifyApprovals = await httpJson('/api/approvals', { token: commsMemberToken });
    const updatedAp = (verifyApprovals.json.approvals as any[]).find((a) => Number(a.id) === apId);
    assert.ok(updatedAp);
    assert.equal(updatedAp.status, 'revision_requested');

    const policiesRes = await httpJson('/api/approvals/policies', { token: gadToken });
    assert.equal(policiesRes.status, 200);
    assert.ok((policiesRes.json.policies as any[]).length >= 6);

    await httpJson(`/api/users/${advId}`, {
      method: 'DELETE',
      token: gadToken,
      body: { reason: 'Stage 5 test temizliği' },
    });
  });

  it('enforces Stage 6 Google Sign-In & Workspace OAuth separation, CSRF state protection, and honest unconfigured responses', async () => {
    // 1. Google Sign-In endpoint returns honest 501 when GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET absent
    const googleLogin = await httpJson('/api/auth/google');
    assert.equal(googleLogin.status, 501);
    assert.equal(googleLogin.json.configured, false);

    // 2. Google Workspace OAuth URL endpoint is strictly separated and returns honest 501 when unconfigured
    const workspaceUrl = await httpJson('/api/google-workspace/oauth/url', { token: gadToken });
    assert.equal(workspaceUrl.status, 501);
    assert.equal(workspaceUrl.json.configured, false);

    // 3. Callbacks without valid CSRF state + nonce cookie (or unconfigured OAuth) MUST reject cleanly (400 or 501)
    const badLoginCb = await httpJson('/api/auth/google/callback?code=fake&state=tampered');
    assert.ok([400, 501].includes(badLoginCb.status));

    const badWsCb = await httpJson('/api/google-workspace/callback?code=fake&state=tampered');
    assert.ok([400, 501].includes(badWsCb.status));

    // 4. Bidirectional calendar sync returns honest 400 with unconfigured: true (never fakes success)
    const biSync = await httpJson('/api/google-workspace/calendar/sync', {
      method: 'POST',
      token: gadToken,
      body: { direction: 'bidirectional' },
    });
    assert.equal(biSync.status, 400);
    assert.equal(biSync.json.ok, false);
    assert.equal(biSync.json.unconfigured, true);

    const syncLogs = await httpJson('/api/google-workspace/sync-logs', { token: gadToken });
    assert.equal(syncLogs.status, 200);
    assert.ok(Array.isArray(syncLogs.json.logs));
  });

  it('enforces Stage 7 idempotent automations, overdue coordinator escalation, post-event review tasks, and quiet-hours suppression', async () => {
    // 1. Verify all 10 canonical automation rules exist (including 3 new Stage 7 rules)
    const rulesRes = await httpJson('/api/automation/rules', { token: gadToken });
    assert.equal(rulesRes.status, 200);
    const rules = rulesRes.json.rules as any[];
    const reminderRule = rules.find((r) => r.slug === 'task-deadline-reminder');
    const postEventRule = rules.find((r) => r.slug === 'post-event-review-generator');
    const milestoneRule = rules.find((r) => r.slug === 'project-milestone-reminders');
    const meetingRule = rules.find((r) => r.slug === 'meeting-action-followup');
    assert.ok(reminderRule && postEventRule && milestoneRule && meetingRule, 'All Stage 7 automation rules must be seeded');

    // 2. Create a Comms unit member (non-coordinator) and an overdue task assigned to them
    const memCreate = await httpJson('/api/users', {
      method: 'POST',
      token: gadToken,
      body: {
        fullName: 'Stage 7 Geciken Görev Üyesi',
        email: 'stage7.member@cagdasmuzik.com',
        password: 'Stage7MemberPassword123!',
        globalRole: 'member',
        unitIds: [commsUnitId],
      },
    });
    assert.equal(memCreate.status, 201);
    const memId = Number(memCreate.json.id);
    const memToken = (
      await httpJson('/api/auth/login', {
        method: 'POST',
        body: { email: 'stage7.member@cagdasmuzik.com', password: 'Stage7MemberPassword123!' },
      })
    ).json.token as string;

    const overdueTask = await httpJson('/api/tasks', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'Stage 7 Gecikmiş Bülten Taslağı',
        unitId: commsUnitId,
        assigneeId: memId,
        dueDate: '2025-01-10',
        status: 'in_progress',
      },
    });
    assert.equal(overdueTask.status, 201);
    const overdueCode = overdueTask.json.code as string;

    // 3. Run task-deadline-reminder TWICE -> notifies BOTH assignee AND active Comms Coordinator once, zero duplicates on 2nd run!
    const run1 = await httpJson(`/api/automation/rules/${reminderRule.id}/run`, {
      method: 'POST',
      token: gadToken,
      body: { dryRun: false },
    });
    assert.equal(run1.status, 200);

    const run2 = await httpJson(`/api/automation/rules/${reminderRule.id}/run`, {
      method: 'POST',
      token: gadToken,
      body: { dryRun: false },
    });
    assert.equal(run2.status, 200);

    const memNotifs = (await httpJson('/api/notifications', { token: memToken })).json.notifications as any[];
    const coordNotifs = (await httpJson('/api/notifications', { token: commsMemberToken })).json.notifications as any[];
    const memOverdueMatches = memNotifs.filter(
      (n) => n.category === 'automation' && String(n.title).includes(overdueCode),
    );
    const coordOverdueMatches = coordNotifs.filter(
      (n) => n.category === 'automation' && String(n.title).includes(overdueCode),
    );
    assert.equal(memOverdueMatches.length, 1, 'Assignee must receive exactly 1 deduplicated overdue reminder');
    assert.equal(coordOverdueMatches.length, 1, 'Active unit coordinator must receive exactly 1 deduplicated overdue escalation');

    // 4. Notification preferences & quiet hours persistence + automations mute enforcement
    const saveQuiet = await httpJson('/api/settings/notification-prefs', {
      method: 'PUT',
      token: memToken,
      body: {
        tasks: true,
        mentions: true,
        announcements: true,
        approvals: true,
        automations: false,
        quietHoursEnabled: true,
        quietHoursStart: '22:00',
        quietHoursEnd: '08:00',
      },
    });
    assert.equal(saveQuiet.status, 200);
    assert.equal(saveQuiet.json.notificationPrefs.quietHoursEnabled, true);
    assert.equal(saveQuiet.json.notificationPrefs.automations, false);

    const overdueTask2 = await httpJson('/api/tasks', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'Stage 7 Susturulmuş Otomasyon Test Görevi',
        unitId: commsUnitId,
        assigneeId: memId,
        dueDate: '2025-01-11',
        status: 'in_progress',
      },
    });
    assert.equal(overdueTask2.status, 201);
    const overdueCode2 = overdueTask2.json.code as string;

    await httpJson(`/api/automation/rules/${reminderRule.id}/run`, {
      method: 'POST',
      token: gadToken,
      body: { dryRun: false },
    });
    const memNotifsAfterMute = (await httpJson('/api/notifications', { token: memToken })).json.notifications as any[];
    assert.equal(
      memNotifsAfterMute.some((n) => n.category === 'automation' && String(n.title).includes(overdueCode2)),
      false,
      'User with automations=false must NOT receive non-urgent automation reminders',
    );

    // 5. Post-event evaluation task automation creates exactly 1 review task idempotently across repeated runs
    const pastEvent = await httpJson('/api/events', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'Stage 7 Geçmiş Oda Müziği Dinletisi',
        eventDate: '2025-02-01',
        venue: 'Küçük Salon',
        unitId: commsUnitId,
        status: 'completed',
      },
    });
    assert.equal(pastEvent.status, 201);
    const pastEventId = Number(pastEvent.json.id);

    const revRun1 = await httpJson(`/api/automation/rules/${postEventRule.id}/run`, {
      method: 'POST',
      token: gadToken,
      body: { dryRun: false },
    });
    assert.equal(revRun1.status, 200);

    const revRun2 = await httpJson(`/api/automation/rules/${postEventRule.id}/run`, {
      method: 'POST',
      token: gadToken,
      body: { dryRun: false },
    });
    assert.equal(revRun2.status, 200);

    const allTasks = (await httpJson('/api/tasks', { token: gadToken })).json.tasks as any[];
    const reviewTasks = allTasks.filter((t) => String(t.code) === `EV-${pastEventId}-REV`);
    assert.equal(reviewTasks.length, 1, 'Post-event review automation must create exactly 1 task idempotently');

    await httpJson(`/api/users/${memId}`, {
      method: 'DELETE',
      token: gadToken,
      body: { reason: 'Stage 7 test temizliği' },
    });
  });
});







