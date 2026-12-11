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

  it('enforces single-coordinator-per-user governance rule at HTTP and DB layer', async () => {
    const first = await httpJson(`/api/units/${commsUnitId}/coordinator`, {
      method: 'POST',
      token: gadToken,
      body: { userId: commsMemberId },
    });
    assert.equal(first.status, 200);

    // Attempting to appoint the SAME user as coordinator of Sanat must fail with 409
    const second = await httpJson(`/api/units/${sanatUnitId}/coordinator`, {
      method: 'POST',
      token: gadToken,
      body: { userId: commsMemberId },
    });
    assert.equal(second.status, 409);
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

    // 3. HR Responsible CAN create a regular member and receives canManageUsers: true
    const hrRespMe = await httpJson('/api/auth/me', { token: hrRespToken });
    assert.equal(hrRespMe.status, 200);
    assert.equal(hrRespMe.json.canManageUsers, true);

    const tempByHrResp = await httpJson('/api/users', {
      method: 'POST',
      token: hrRespToken,
      body: {
        fullName: 'Geçici Üye İK Sorumlu',
        email: 'temp.hrresp@cagdasmuzik.com',
        password: 'TempPassword123!',
        globalRole: 'member',
        unitIds: [sanatUnitId],
      },
    });
    assert.equal(tempByHrResp.status, 201);
    const tempUserId = Number(tempByHrResp.json.id);

    // Sign in as the newly created temp user to verify session revocation upon deletion
    const tempLogin = await httpJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'temp.hrresp@cagdasmuzik.com', password: 'TempPassword123!' },
    });
    assert.equal(tempLogin.status, 200);
    const tempToken = tempLogin.json.token as string;

    // 4. Privilege escalation blocked: HR Coordinator & SG CANNOT create a GAD or delete a GAD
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

    const selfDel = await httpJson(`/api/users/${hrRespId}`, {
      method: 'DELETE',
      token: hrRespToken,
    });
    assert.equal(selfDel.status, 403);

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

    // 6. Verify both user_created and user_deleted are recorded in audit_logs (visible to HR officers & executives)
    const hrAudit = await httpJson('/api/audit-logs', { token: hrCoordToken });
    assert.equal(hrAudit.status, 200);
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
});



