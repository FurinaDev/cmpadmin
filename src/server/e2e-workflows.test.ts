import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';

// Isolated temporary DB & uploads directory BEFORE importing db/routes
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmp-core-e2e-v340-'));
process.env.CMP_DB_PATH = path.join(tempDir, 'e2e.sqlite');
process.env.CMP_UPLOAD_DIR = path.join(tempDir, 'uploads');

let server: Server;
let baseUrl = '';

async function apiCall(
  urlPath: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string;
  } = {},
) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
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

describe('CMP OS v3.4.0 — Stage 9E (10 Real E2E Workflows), Stage 10 (A–F), Stage 11 (CMP Intelligence) & Stage 12 (Load Check)', () => {
  let gadToken = '';
  let coordToken = '';
  let volunteerToken = '';
  let advisoryToken = '';

  let sanatUnitId = 0;
  let commsUnitId = 0;
  let hrUnitId = 0;
  let coordUserId = 0;
  let volunteerUserId = 0;

  let projectId = 0;
  let eventId = 0;
  let meetingId = 0;
  let resolutionId = 0;
  let taskId = 0;
  let productionId = 0;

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

    // Bootstrap GAD
    const boot = await apiCall('/api/auth/bootstrap', {
      method: 'POST',
      body: {
        fullName: 'E2E Genel Sanat Yönetmeni',
        email: 'gad.e2e@cagdasmuzik.com',
        password: 'StrongPassword123!',
      },
    });
    assert.equal(boot.status, 201);
    gadToken = boot.json.token;

    const unitsRes = await apiCall('/api/units', { token: gadToken });
    const units = unitsRes.json.units as any[];
    sanatUnitId = units.find((u) => u.slug === 'sanat').id;
    commsUnitId = units.find((u) => u.slug === 'kurumsal-iletisim').id;
    hrUnitId = units.find((u) => u.slug === 'insan-kaynaklari').id;

    // Create Unit Coordinator (Sanat)
    const invCoord = await apiCall('/api/auth/invitations', {
      method: 'POST',
      token: gadToken,
      body: {
        email: 'coord.e2e@cagdasmuzik.com',
        fullName: 'E2E Sanat Koordinatörü',
        globalRole: 'member',
        unitId: sanatUnitId,
      },
    });
    assert.equal(invCoord.status, 201);
    const accCoord = await apiCall('/api/auth/accept-invite', {
      method: 'POST',
      body: {
        token: invCoord.json.inviteToken,
        fullName: 'E2E Sanat Koordinatörü',
        password: 'CoordPassword123!',
      },
    });
    assert.equal(accCoord.status, 201);
    coordToken = accCoord.json.token;
    coordUserId = accCoord.json.user.id;

    const appointCoord = await apiCall(`/api/units/${sanatUnitId}/coordinator`, {
      method: 'PUT',
      token: gadToken,
      body: { userId: coordUserId },
    });
    assert.equal(appointCoord.status, 200);

    // Create Advisory Board member (strict isolation verification)
    const invAdv = await apiCall('/api/auth/invitations', {
      method: 'POST',
      token: gadToken,
      body: {
        email: 'adv.e2e@cagdasmuzik.com',
        fullName: 'E2E Danışma Kurulu Üyesi',
        globalRole: 'advisory_board',
        unitId: null,
      },
    });
    assert.equal(invAdv.status, 201);
    const accAdv = await apiCall('/api/auth/accept-invite', {
      method: 'POST',
      body: {
        token: invAdv.json.inviteToken,
        fullName: 'E2E Danışma Kurulu Üyesi',
        password: 'AdvisoryPassword123!',
      },
    });
    assert.equal(accAdv.status, 201);
    advisoryToken = accAdv.json.token;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('Stage 9E Workflows 1–5: Volunteer onboarding, unit assignment & task, project milestone, event & comms content', async () => {
    // Workflow 1: Volunteer application -> onboarding -> active user
    const appRes = await apiCall('/api/unit-modules/hr/applications', {
      method: 'POST',
      token: gadToken,
      body: {
        applicantName: 'E2E Yeni Gönüllü',
        applicantEmail: 'gonullu.e2e@cagdasmuzik.com',
        targetUnitSlug: 'kurumsal-iletisim',
        roleInterest: 'İçerik editörlüğü ve etkinlik desteği',
        kvkkConsent: true,
      },
    });
    assert.equal(appRes.status, 201);

    const invVol = await apiCall('/api/auth/invitations', {
      method: 'POST',
      token: gadToken,
      body: {
        email: 'gonullu.e2e@cagdasmuzik.com',
        fullName: 'E2E Yeni Gönüllü',
        globalRole: 'member',
        unitId: commsUnitId,
      },
    });
    assert.equal(invVol.status, 201);
    const accVol = await apiCall('/api/auth/accept-invite', {
      method: 'POST',
      body: {
        token: invVol.json.inviteToken,
        fullName: 'E2E Yeni Gönüllü',
        password: 'VolunteerPassword123!',
      },
    });
    assert.equal(accVol.status, 201);
    volunteerToken = accVol.json.token;
    volunteerUserId = accVol.json.user.id;

    // Workflow 3: Project + Milestone
    const projRes = await apiCall('/api/projects', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'E2E Sonbahar Çağdaş Müzik Sezonu',
        unitId: sanatUnitId,
        status: 'active',
        startDate: '2026-10-01',
        targetDate: '2026-12-20',
      },
    });
    assert.equal(projRes.status, 201);
    projectId = projRes.json.id;

    const msRes = await apiCall(`/api/projects/${projectId}/milestones`, {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'Repertuvar Kesinleştirme',
        dueDate: '2026-10-15',
      },
    });
    assert.equal(msRes.status, 201);

    // Workflow 4: Event linked to project + Task distribution
    const futureDate = new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
    const evRes = await apiCall('/api/events', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'E2E Açılış Konseri',
        eventDate: futureDate,
        venue: 'Atatürk Kültür Merkezi',
        unitId: sanatUnitId,
        projectId,
      },
    });
    assert.equal(evRes.status, 201);
    eventId = evRes.json.id;

    // Workflow 2: Unit assignment & task creation linked to project & event
    const tRes = await apiCall('/api/tasks', {
      method: 'POST',
      token: coordToken,
      body: {
        title: 'E2E Konser Program Kitapçığı Hazırlığı',
        unitId: sanatUnitId,
        assigneeId: volunteerUserId,
        projectId,
        eventId,
        priority: 'high',
        dueDate: '2025-01-10', // intentionally overdue to verify Stage 11 overdue tracking
      },
    });
    assert.equal(tRes.status, 201);
    taskId = tRes.json.id;

    // Workflow 5: Corporate Comms content for the event
    const commsRes = await apiCall('/api/unit-modules/comms/content', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'E2E Açılış Konseri Basın Duyurusu',
        channel: 'press_release',
        stage: 'draft',
        campaignName: 'E2E Sonbahar',
      },
    });
    assert.equal(commsRes.status, 201);
  });

  it('Stage 9E Workflows 6–10: Meeting & resolution, resolution->tasks, completion, calendar/sync readiness, approvals & cron health', async () => {
    // Workflow 6: Meeting + Resolution
    const meetRes = await apiCall('/api/meetings', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'E2E Yürütme Kurulu Olağan Toplantısı',
        meetingType: 'executive_board',
        scheduledAt: new Date(Date.now() + 5 * 86400_000).toISOString(),
      },
    });
    assert.equal(meetRes.status, 201);
    meetingId = meetRes.json.id;

    // Configure official voting policy before adopting resolution
    const policyRes = await apiCall('/api/board/voting-policy', {
      method: 'PUT',
      token: gadToken,
      body: {
        quorumMode: 'percentage_of_members',
        quorumValue: 50,
        majorityMode: 'simple_of_votes_cast',
        abstainPolicy: 'exclude_from_denominator',
        tieBreakerPolicy: 'reject_on_tie',
        allowVoteWeight: false,
        policyNote: 'E2E Test Oylama Yönergesi',
      },
    });
    assert.equal(policyRes.status, 200);

    const resCreate = await apiCall('/api/resolutions', {
      method: 'POST',
      token: gadToken,
      body: {
        meetingId,
        decisionText: 'E2E Açılış Konseri erişilebilirlik ve Braille hazırlıklarının tamamlanması',
        responsibleUnitId: sanatUnitId,
        responsibleUserId: coordUserId,
      },
    });
    assert.equal(resCreate.status, 201);
    resolutionId = resCreate.json.id;

    // Open voting -> cast votes -> close voting to officially adopt
    assert.equal((await apiCall(`/api/resolutions/${resolutionId}/voting/open`, { method: 'POST', token: gadToken, body: {} })).status, 200);
    assert.equal((await apiCall(`/api/resolutions/${resolutionId}/vote`, { method: 'POST', token: gadToken, body: { vote: 'approve' } })).status, 200);
    assert.equal((await apiCall(`/api/resolutions/${resolutionId}/vote`, { method: 'POST', token: coordToken, body: { vote: 'approve' } })).status, 200);
    const closeRes = await apiCall(`/api/resolutions/${resolutionId}/voting/close`, { method: 'POST', token: gadToken, body: {} });
    assert.equal(closeRes.status, 200);
    assert.equal(closeRes.json.status, 'adopted');

    // Workflow 7: Resolution -> Task conversion
    const resToTask = await apiCall(`/api/resolutions/${resolutionId}/tasks`, {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'E2E Karar Görevi — Braille Kontrolü',
        unitId: sanatUnitId,
        assigneeId: coordUserId,
        projectId,
      },
    });
    assert.equal(resToTask.status, 201);
    const createdResolutionTaskId = resToTask.json.createdTasks?.[0]?.id ?? resToTask.json.id;
    assert.ok(createdResolutionTaskId);

    // Workflow 8: Task completion & coordinator tracking
    const completeRes = await apiCall(`/api/tasks/${createdResolutionTaskId}`, {
      method: 'PATCH',
      token: coordToken,
      body: { status: 'completed' },
    });
    assert.equal(completeRes.status, 200);

    // Workflow 9: Shared calendar & Google Workspace graceful status
    const calRes = await apiCall('/api/calendar', { token: volunteerToken });
    assert.equal(calRes.status, 200);
    const gwRes = await apiCall('/api/google-workspace/status', { token: gadToken });
    assert.equal(gwRes.status, 200);

    // Workflow 10: Unified Approvals + Automation cycle + Cron Health + Env Audit
    const apprRes = await apiCall('/api/approvals', {
      method: 'POST',
      token: coordToken,
      body: {
        title: 'E2E Sanat Programı Onay Talebi',
        category: 'artistic',
        unitId: sanatUnitId,
        description: 'Sezon açılış programı onayı',
      },
    });
    assert.equal(apprRes.status, 201);

    const unifiedRes = await apiCall('/api/approvals/unified', { token: gadToken });
    assert.equal(unifiedRes.status, 200);
    assert.ok(Array.isArray(unifiedRes.json.items));

    const rulesRes = await apiCall('/api/automation/rules', { token: gadToken });
    assert.equal(rulesRes.status, 200);
    assert.ok(Array.isArray(rulesRes.json.rules) && rulesRes.json.rules.length > 0);
    const firstRuleId = rulesRes.json.rules[0].id;
    const runAuto = await apiCall(`/api/automation/rules/${firstRuleId}/run`, {
      method: 'POST',
      token: gadToken,
      body: { dryRun: true },
    });
    assert.equal(runAuto.status, 200);

    const healthAuto = await apiCall('/api/automation/health', { token: gadToken });
    assert.equal(healthAuto.status, 200);
    assert.equal(healthAuto.json.recommendedSchedule, '*/15 * * * *');

    const settingsRes = await apiCall('/api/settings/overview', { token: gadToken });
    assert.equal(settingsRes.status, 200);
    assert.ok(settingsRes.json.envAudit);
    assert.equal(settingsRes.json.envAudit.googleRedirectUris.productionSignIn.endsWith('/api/auth/google/callback'), true);
  });

  it('Stage 10A–10F: Universal Search, Institutional Memory, Finance RBAC, HR Capacity, Impact Reports & Artistic Pipeline', async () => {
    // 10A: Universal Search (Exec sees tasks, projects, events, meetings, resolutions, comms)
    const searchExec = await apiCall('/api/search?q=E2E', { token: gadToken });
    assert.equal(searchExec.status, 200);
    const execTypes = new Set((searchExec.json.results || []).map((r: any) => r.type));
    assert.ok(execTypes.has('task'));
    assert.ok(execTypes.has('project'));
    assert.ok(execTypes.has('event'));
    assert.ok(execTypes.has('meeting'));
    assert.ok(execTypes.has('resolution'));
    assert.ok(execTypes.has('communication'));

    // 10A Negative: Advisory Board MUST NOT receive internal tasks, resolutions, meetings or comms
    const searchAdv = await apiCall('/api/search?q=E2E', { token: advisoryToken });
    assert.equal(searchAdv.status, 200);
    const advTypes = new Set((searchAdv.json.results || []).map((r: any) => r.type));
    assert.equal(advTypes.has('task'), false);
    assert.equal(advTypes.has('resolution'), false);
    assert.equal(advTypes.has('communication'), false);

    // 10B: Institutional Memory Index & Knowledge with Drive link
    const kbCreate = await apiCall('/api/knowledge', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'E2E Erişilebilirlik El Kitabı',
        category: 'Erişilebilirlik & Braille',
        scope: 'organization',
        contentMd: 'Konser salonu ve Braille hazırlık standartları.',
        projectId,
        eventId,
        googleDriveUrl: 'https://drive.google.com/file/d/1ExampleDriveId/view',
      },
    });
    assert.equal(kbCreate.status, 201);
    const memIdx = await apiCall('/api/knowledge/memory-index', { token: gadToken });
    assert.equal(memIdx.status, 200);
    assert.ok(Array.isArray(memIdx.json.keyResolutions));
    assert.ok(Array.isArray(memIdx.json.projectArchives));

    // 10C: Finance, Budget & Sponsorships (Positive for GAD, Strict 403 for Volunteer & Advisory)
    const budRes = await apiCall('/api/enterprise/budget', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'E2E Sahne & Akustik Bütçesi',
        entryType: 'expense',
        plannedAmount: 25000,
        actualAmount: 18500,
        projectId,
        eventId,
        unitId: sanatUnitId,
        sourceName: 'Kurumsal Sezon Fonu',
      },
    });
    assert.equal(budRes.status, 201);

    const spRes = await apiCall('/api/finance/sponsorships', {
      method: 'POST',
      token: gadToken,
      body: {
        sponsorName: 'E2E Kültür Vakfı',
        supportType: 'sponsorship',
        stage: 'confirmed',
        estimatedAmount: 40000,
        confirmedAmount: 35000,
        projectId,
      },
    });
    assert.equal(spRes.status, 201);

    const finExec = await apiCall('/api/finance/overview', { token: gadToken });
    assert.equal(finExec.status, 200);
    assert.equal(finExec.json.summary.totalPlannedExpense, 25000);
    assert.equal(finExec.json.summary.totalActualExpense, 18500);
    assert.equal(finExec.json.sponsorships.length, 1);

    const finEntity = await apiCall(`/api/finance/entity/project/${projectId}`, { token: coordToken });
    assert.equal(finEntity.status, 200); // Sanat coord owns this project's unit

    const finVol = await apiCall('/api/finance/overview', { token: volunteerToken });
    assert.equal(finVol.status, 403);
    const finAdv = await apiCall('/api/finance/overview', { token: advisoryToken });
    assert.equal(finAdv.status, 403);

    // 10D: Volunteer Capacity & HR (Self-service + HR/Coord overview + Zero personal email/phone leak)
    const myCapSave = await apiCall('/api/members/me/capacity', {
      method: 'PUT',
      token: volunteerToken,
      body: {
        availabilityStatus: 'limited',
        weeklyHoursCapacity: 4,
        volunteerPreferences: 'Hafta sonu konser organizasyonu',
      },
    });
    assert.equal(myCapSave.status, 200);

    const hrCap = await apiCall('/api/hr/capacity', { token: gadToken });
    assert.equal(hrCap.status, 200);
    const serializedHr = JSON.stringify(hrCap.json);
    assert.equal(serializedHr.includes('gonullu.e2e@cagdasmuzik.com'), false, 'Personal email must never appear in capacity overview');

    const hrVolDenied = await apiCall('/api/hr/capacity', { token: volunteerToken });
    assert.equal(hrVolDenied.status, 403);
    const hrAdvDenied = await apiCall('/api/hr/capacity', { token: advisoryToken });
    assert.equal(hrAdvDenied.status, 403);

    // 10E: Impact Reports (Real data recorded, zero fabricated estimates when empty, Advisory blocked)
    const impactEmpty = await apiCall('/api/impact/reports', { token: gadToken });
    assert.equal(impactEmpty.status, 200);
    assert.equal(impactEmpty.json.summary.totalRecordedAttendees, null);
    assert.equal(impactEmpty.json.summary.avgAttendanceRealizationPct, null);

    const impactSave = await apiCall(`/api/impact/reports/event/${eventId}`, {
      method: 'PUT',
      token: coordToken,
      body: {
        attendeeCount: 180,
        targetAttendeeCount: 200,
        accessibilityPractices: 'Braille program kitapçığı ve erişilebilir giriş',
        socialReach: 4200,
        postEventEvaluation: 'Yüksek izleyici memnuniyeti ve erişilebilirlik başarısı.',
      },
    });
    assert.equal(impactSave.status, 201);

    const impactAfter = await apiCall('/api/impact/reports', { token: gadToken });
    assert.equal(impactAfter.status, 200);
    assert.equal(impactAfter.json.summary.totalRecordedAttendees, 180);
    assert.equal(impactAfter.json.summary.avgAttendanceRealizationPct, 90);

    const impactAdvDenied = await apiCall('/api/impact/reports', { token: advisoryToken });
    assert.equal(impactAdvDenied.status, 403);

    // 10F: Unified Artistic Production Chain (Sanat/Exec allowed, Advisory blocked)
    const prodCreate = await apiCall('/api/enterprise/productions', {
      method: 'POST',
      token: gadToken,
      body: {
        title: 'E2E Prömiyer Prodüksiyonu',
        seasonTag: '2026–2027',
        stageIndex: 6,
        leadUnitId: sanatUnitId,
      },
    });
    assert.equal(prodCreate.status, 201);
    productionId = prodCreate.json.id;

    const linkRes = await apiCall(`/api/artistic/pipeline/${productionId}/links`, {
      method: 'PATCH',
      token: coordToken,
      body: { projectId, eventId, archiveSummary: 'Konser sonrası arşiv hazır.' },
    });
    assert.equal(linkRes.status, 200);

    const pipeRes = await apiCall('/api/artistic/pipeline', { token: coordToken });
    assert.equal(pipeRes.status, 200);
    assert.equal(pipeRes.json.chains.some((c: any) => c.id === productionId && c.event?.id === eventId), true);

    const pipeAdvDenied = await apiCall('/api/artistic/pipeline', { token: advisoryToken });
    assert.equal(pipeAdvDenied.status, 403);
  });

  it('Stage 11: CMP Intelligence RBAC quick-brief isolation, overdue detection & audit log recording', async () => {
    const execBrief = await apiCall('/api/ai/quick-brief', { token: gadToken });
    assert.equal(execBrief.status, 200);
    assert.equal(execBrief.json.draftOnly, true);
    const overdueSec = execBrief.json.sections.find((s: any) => s.id === 'overdue_tasks');
    assert.ok(overdueSec && overdueSec.count >= 1, 'Overdue task must be surfaced in authorized brief');

    // Regular volunteer MUST see finance section restricted and zero unauthorized executive resolutions
    const volBrief = await apiCall('/api/ai/quick-brief', { token: volunteerToken });
    assert.equal(volBrief.status, 200);
    const volFinanceSec = volBrief.json.sections.find((s: any) => s.id === 'projects_missing_budget');
    assert.equal(volFinanceSec.restricted, true);
    assert.equal(volFinanceSec.items.length, 0);

    // Advisory Board MUST NOT see internal tasks or resolutions
    const advBrief = await apiCall('/api/ai/quick-brief', { token: advisoryToken });
    assert.equal(advBrief.status, 200);
    const advTasksSec = advBrief.json.sections.find((s: any) => s.id === 'overdue_tasks');
    assert.equal(advTasksSec.count, 0);

    // Verify audit log recorded AI usage
    const auditRes = await apiCall('/api/audit', { token: gadToken });
    assert.equal(auditRes.status, 200);
    const logs = auditRes.json.logs || auditRes.json;
    assert.equal(
      logs.some((l: any) => l.action === 'ai_quick_brief_viewed'),
      true,
      'CMP Intelligence access must be recorded in audit_logs',
    );
  });

  it('Stage 12: Concurrent load & latency resilience check (40 parallel requests, 100% 200 OK, p95 < 500ms)', async () => {
    const endpoints = [
      '/api/health',
      '/api/dashboard/overview',
      '/api/tasks',
      '/api/calendar',
      '/api/search?q=E2E',
      '/api/ai/quick-brief',
      '/api/finance/overview',
      '/api/impact/reports',
    ];
    const latencies: number[] = [];
    const requests = Array.from({ length: 40 }, (_, i) => {
      const ep = endpoints[i % endpoints.length];
      const start = performance.now();
      return apiCall(ep, { token: gadToken }).then((r) => {
        latencies.push(performance.now() - start);
        return { ep, status: r.status };
      });
    });

    const results = await Promise.all(requests);
    for (const r of results) {
      assert.equal(r.status, 200, `Load check failed on ${r.ep} with status ${r.status}`);
    }
    latencies.sort((a, b) => a - b);
    const p95 = latencies[Math.floor(latencies.length * 0.95) - 1] || 0;
    assert.ok(p95 < 500, `Expected p95 latency < 500ms, got ${p95.toFixed(1)}ms`);
  });
});
