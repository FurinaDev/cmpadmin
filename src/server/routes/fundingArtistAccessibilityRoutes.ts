import crypto from 'node:crypto';
import type { Router } from 'express';
import {
  canManageArtistPortal,
  isExecutive,
  isExternalArtistOnly,
} from '../../domain/authorization.ts';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { requireAuth, requireInternalUser, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import { resolveConfinedFilePath, saveBase64File } from '../storage/fileStore.ts';
import { safeJsonParse } from '../security.ts';

function isSafeHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('172.16.') ||
      host === '169.254.169.254' ||
      host.endsWith('.local')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function createFundingArtistAccessibilityRouter(): Router {
  const router = createAsyncRouter();

  // ==========================================================================
  // 1. KAYNAK GELİŞTİRME & FON TAKİP MERKEZİ
  // ==========================================================================
  router.get('/funding/overview', requireAuth, requireInternalUser, async (_req: AuthedRequest, res) => {
    const sources = await dbClient.query<any>(
      'SELECT * FROM funding_sources ORDER BY is_active DESC, name ASC',
    );
    const opportunities = await dbClient.query<any>(
      `SELECT o.*, s.name AS source_name, u.name AS unit_name, cr.full_name AS creator_name
       FROM funding_opportunities o
       LEFT JOIN funding_sources s ON s.id = o.source_id
       LEFT JOIN units u ON u.id = o.owner_unit_id
       JOIN users cr ON cr.id = o.created_by
       ORDER BY o.deadline_date IS NULL, o.deadline_date ASC, o.id DESC`,
    );
    const scanLogs = await dbClient.query<any>(
      `SELECT l.*, u.full_name AS triggered_by_name
       FROM funding_scan_logs l
       LEFT JOIN users u ON u.id = l.triggered_by
       ORDER BY l.id DESC
       LIMIT 30`,
    );

    return res.json({
      sources: sources.map((s) => ({
        id: Number(s.id),
        name: s.name,
        institutionType: s.institution_type,
        officialUrl: s.official_url,
        rssOrApiUrl: s.rss_or_api_url,
        countryRegion: s.country_region,
        isActive: Boolean(s.is_active),
        lastCheckedAt: s.last_checked_at,
        notes: s.notes,
      })),
      opportunities: opportunities.map((o) => ({
        id: Number(o.id),
        sourceId: o.source_id ? Number(o.source_id) : null,
        sourceName: o.source_name || null,
        title: o.title,
        funderName: o.funder_name,
        programCategory: o.program_category,
        officialUrl: o.official_url,
        verifiedAt: o.verified_at,
        deadlineDate: o.deadline_date,
        budgetMin: Number(o.budget_min || 0),
        budgetMax: Number(o.budget_max || 0),
        currency: o.currency,
        eligibilityStatus: o.eligibility_status,
        applicationStatus: o.application_status,
        officialSummary: o.official_summary,
        aiCommentary: o.ai_commentary,
        ownerUnitId: o.owner_unit_id ? Number(o.owner_unit_id) : null,
        ownerUnitName: o.unit_name || null,
        creatorName: o.creator_name,
        updatedAt: o.updated_at,
      })),
      scanLogs: scanLogs.map((l) => ({
        id: Number(l.id),
        sourceName: l.source_name,
        targetUrl: l.target_url,
        status: l.status,
        httpStatus: Number(l.http_status || 0),
        message: l.message,
        triggeredByName: l.triggered_by_name || 'Zamanlanmış Görev',
        createdAt: l.created_at,
      })),
    });
  });

  router.post('/funding/sources', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const canManage =
      isExecutive(authz.actor) ||
      authz.snapshot.activeCoordinators.some((c) => c.userId === authz.actor.id);
    if (!canManage) {
      return res.status(403).json({ error: 'Fon kaynağı ekleme yetkisi yöneticiler ve birim koordinatörlerine aittir.' });
    }
    const { name, institutionType = 'uluslararasi_fon', officialUrl, rssOrApiUrl = '', countryRegion = 'Uluslararası', notes = '' } = req.body || {};
    if (!name || !officialUrl || !isSafeHttpsUrl(String(officialUrl))) {
      return res.status(400).json({ error: 'Kaynak adı ve geçerli bir resmi https:// adresi zorunludur.' });
    }
    if (rssOrApiUrl && !isSafeHttpsUrl(String(rssOrApiUrl))) {
      return res.status(400).json({ error: 'RSS/API adresi güvenli bir https:// adresi olmalıdır.' });
    }
    const r = await dbClient.run(
      `INSERT INTO funding_sources (name, institution_type, official_url, rss_or_api_url, country_region, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [String(name).trim(), String(institutionType).trim(), String(officialUrl).trim(), String(rssOrApiUrl).trim(), String(countryRegion).trim(), String(notes).trim(), req.user!.id],
    );
    await writeAuditLogAsync(req.user!, 'funding.source.created', 'funding_source', r.lastInsertRowid, { name, officialUrl });
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.post('/funding/opportunities', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const {
      sourceId = null,
      title,
      funderName,
      programCategory = 'Kültür & Çağdaş Müzik',
      officialUrl,
      deadlineDate = null,
      budgetMin = 0,
      budgetMax = 0,
      currency = 'EUR',
      eligibilityStatus = 'inceleniyor',
      applicationStatus = 'takipte',
      officialSummary = '',
      aiCommentary = '',
      ownerUnitId = null,
    } = req.body || {};

    if (!title || !funderName || !officialUrl || !isSafeHttpsUrl(String(officialUrl))) {
      return res.status(400).json({ error: 'Fon başlığı, fon sağlayıcı kurum ve doğrulanabilir resmi https:// bağlantısı zorunludur.' });
    }

    const r = await dbClient.run(
      `INSERT INTO funding_opportunities
       (source_id, title, funder_name, program_category, official_url, verified_at, deadline_date, budget_min, budget_max, currency, eligibility_status, application_status, official_summary, ai_commentary, owner_unit_id, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sourceId ? Number(sourceId) : null,
        String(title).trim(),
        String(funderName).trim(),
        String(programCategory).trim(),
        String(officialUrl).trim(),
        utcNowSql(),
        deadlineDate || null,
        Number(budgetMin) || 0,
        Number(budgetMax) || 0,
        String(currency).trim(),
        eligibilityStatus,
        applicationStatus,
        String(officialSummary).trim(),
        String(aiCommentary).trim(),
        ownerUnitId ? Number(ownerUnitId) : null,
        req.user!.id,
      ],
    );
    await writeAuditLogAsync(req.user!, 'funding.opportunity.created', 'funding_opportunity', r.lastInsertRowid, {
      title,
      eligibilityStatus,
    });
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.patch('/funding/opportunities/:id', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<any>('SELECT * FROM funding_opportunities WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Fon fırsatı kaydı bulunamadı.' });

    const eligibilityStatus = req.body?.eligibilityStatus || existing.eligibility_status;
    const applicationStatus = req.body?.applicationStatus || existing.application_status;
    const officialSummary = req.body?.officialSummary !== undefined ? String(req.body.officialSummary) : existing.official_summary;
    const aiCommentary = req.body?.aiCommentary !== undefined ? String(req.body.aiCommentary) : existing.ai_commentary;
    const verifiedAt = req.body?.markVerified ? utcNowSql() : existing.verified_at;

    await dbClient.run(
      `UPDATE funding_opportunities
       SET eligibility_status = ?, application_status = ?, official_summary = ?, ai_commentary = ?, verified_at = ?, updated_at = ?
       WHERE id = ?`,
      [eligibilityStatus, applicationStatus, officialSummary, aiCommentary, verifiedAt, utcNowSql(), id],
    );
    await writeAuditLogAsync(req.user!, 'funding.opportunity.updated', 'funding_opportunity', id, {
      eligibilityStatus,
      applicationStatus,
    });
    return res.json({ ok: true });
  });

  // Real SSRF-guarded HTTP reachability & freshness scan (NEVER fabricates grants!)
  router.post('/funding/scan', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const canScan =
      isExecutive(authz.actor) ||
      authz.snapshot.activeCoordinators.some((c) => c.userId === authz.actor.id);
    if (!canScan) {
      return res.status(403).json({ error: 'Kaynak doğrulama taraması yetkisi yöneticiler ve koordinatörlere aittir.' });
    }

    const sources = await dbClient.query<any>(
      'SELECT * FROM funding_sources WHERE is_active = 1 LIMIT 10',
    );
    const results: any[] = [];

    for (const src of sources) {
      const targetUrl = src.rss_or_api_url || src.official_url;
      if (!isSafeHttpsUrl(targetUrl)) {
        await dbClient.run(
          `INSERT INTO funding_scan_logs (source_id, source_name, target_url, status, http_status, message, triggered_by)
           VALUES (?, ?, ?, 'blocked', 0, 'Güvenlik politikası: Yalnızca genel HTTPS kaynaklar taranır.', ?)`,
          [src.id, src.name, targetUrl, req.user!.id],
        );
        results.push({ sourceId: src.id, status: 'blocked' });
        continue;
      }

      let status: 'success' | 'unreachable' | 'error' = 'unreachable';
      let httpStatus = 0;
      let message = '';
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const resp = await fetch(targetUrl, {
          method: 'HEAD',
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'User-Agent': 'CMP-Core-FundingVerifier/2.5' },
        });
        clearTimeout(timer);
        httpStatus = resp.status;
        if (resp.status >= 200 && resp.status < 400) {
          status = 'success';
          message = `Resmi kaynak erişilebilir doğrulandı (HTTP ${resp.status}). Otomatik sahte fon üretilmez; yeni çağrılar doğrulanarak eklenmelidir.`;
        } else {
          status = 'error';
          message = `Kaynak HTTP ${resp.status} yanıtı döndürdü.`;
        }
      } catch (err: any) {
        status = 'unreachable';
        message = `Bağlantı sağlanamadı veya zaman aşımı: ${err?.name || 'NetworkError'}`;
      }

      await dbClient.run('UPDATE funding_sources SET last_checked_at = ? WHERE id = ?', [utcNowSql(), src.id]);
      await dbClient.run(
        `INSERT INTO funding_scan_logs (source_id, source_name, target_url, status, http_status, message, triggered_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [src.id, src.name, targetUrl, status, httpStatus, message, req.user!.id],
      );
      results.push({ sourceId: Number(src.id), sourceName: src.name, status, httpStatus, message });
    }

    await writeAuditLogAsync(req.user!, 'funding.scan.executed', 'funding_source', 'batch', {
      scannedCount: results.length,
    });
    return res.json({ scannedCount: results.length, results });
  });

  // ==========================================================================
  // 2. CMP ARTIST & COMPOSER PORTAL (Isolated External Artist Workspace + Internal Management)
  // ==========================================================================
  router.get('/artist-portal/me', requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const isExternal = isExternalArtistOnly(req.authz!);
    const isManager = canManageArtistPortal(req.authz!);

    const profile = await dbClient.get<any>('SELECT * FROM artist_profiles WHERE user_id = ?', [uid]);
    const works = await dbClient.query<any>(
      'SELECT * FROM artist_works WHERE artist_user_id = ? ORDER BY id DESC',
      [uid],
    );
    const invitations = await dbClient.query<any>(
      `SELECT i.*, u.full_name AS invited_by_name
       FROM artist_invitations i
       JOIN users u ON u.id = i.invited_by
       WHERE i.artist_user_id = ?
       ORDER BY i.id DESC`,
      [uid],
    );
    const openCalls = await dbClient.query<any>(
      `SELECT id, title, category, deadline, status, summary FROM artistic_open_calls WHERE status IN ('open', 'jury_review') ORDER BY id DESC`,
    );
    const mySubmissions = await dbClient.query<any>(
      `SELECT s.id, s.open_call_id, c.title AS open_call_title, s.blind_code, s.work_title, s.status, s.created_at
       FROM open_call_submissions s
       JOIN artistic_open_calls c ON c.id = s.open_call_id
       WHERE s.applicant_user_id = ?
       ORDER BY s.id DESC`,
      [uid],
    );
    const myContracts = await dbClient.query<any>(
      `SELECT id, code, title, contract_type, start_date, end_date, status, rights_scope
       FROM contracts
       WHERE artist_user_id = ?
       ORDER BY id DESC`,
      [uid],
    );

    // Internal management overview only when authorized
    let managementData: any = null;
    if (isManager && !isExternal) {
      const allArtists = await dbClient.query<any>(
        `SELECT u.id, u.full_name, u.email, u.title, u.global_role, p.artist_discipline, p.city_country
         FROM users u
         LEFT JOIN artist_profiles p ON p.user_id = u.id
         WHERE u.is_active = 1 AND (u.global_role = 'external_collaborator' OR p.user_id IS NOT NULL)
         ORDER BY u.full_name ASC`,
      );
      const allWorks = await dbClient.query<any>(
        `SELECT w.*, u.full_name AS artist_name
         FROM artist_works w
         JOIN users u ON u.id = w.artist_user_id
         ORDER BY w.id DESC`,
      );
      const allInvitations = await dbClient.query<any>(
        `SELECT i.*, u.full_name AS artist_name, inv.full_name AS invited_by_name
         FROM artist_invitations i
         JOIN users u ON u.id = i.artist_user_id
         JOIN users inv ON inv.id = i.invited_by
         ORDER BY i.id DESC`,
      );
      managementData = {
        artists: allArtists,
        works: allWorks,
        invitations: allInvitations,
      };
    }

    return res.json({
      isExternalArtist: isExternal,
      canManagePortal: isManager,
      profile: profile
        ? {
            artistDiscipline: profile.artist_discipline,
            biography: profile.biography,
            websiteUrl: profile.website_url,
            portfolioLinks: safeJsonParse<string[]>(profile.portfolio_links_json, []),
            instruments: safeJsonParse<string[]>(profile.instruments_json, []),
            cityCountry: profile.city_country,
          }
        : {
            artistDiscipline: 'Besteci / İcracı',
            biography: '',
            websiteUrl: '',
            portfolioLinks: [],
            instruments: [],
            cityCountry: '',
          },
      works,
      invitations,
      openCalls,
      mySubmissions,
      myContracts,
      management: managementData,
    });
  });

  router.put('/artist-portal/profile', requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const {
      artistDiscipline = 'Besteci / İcracı',
      biography = '',
      websiteUrl = '',
      portfolioLinks = [],
      instruments = [],
      cityCountry = '',
    } = req.body || {};

    const existing = await dbClient.get<{ user_id: number }>('SELECT user_id FROM artist_profiles WHERE user_id = ?', [uid]);
    if (existing) {
      await dbClient.run(
        `UPDATE artist_profiles
         SET artist_discipline = ?, biography = ?, website_url = ?, portfolio_links_json = ?, instruments_json = ?, city_country = ?, updated_at = ?
         WHERE user_id = ?`,
        [
          String(artistDiscipline).trim(),
          String(biography).trim(),
          String(websiteUrl).trim(),
          JSON.stringify(Array.isArray(portfolioLinks) ? portfolioLinks : []),
          JSON.stringify(Array.isArray(instruments) ? instruments : []),
          String(cityCountry).trim(),
          utcNowSql(),
          uid,
        ],
      );
    } else {
      await dbClient.run(
        `INSERT INTO artist_profiles (user_id, artist_discipline, biography, website_url, portfolio_links_json, instruments_json, city_country)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          uid,
          String(artistDiscipline).trim(),
          String(biography).trim(),
          String(websiteUrl).trim(),
          JSON.stringify(Array.isArray(portfolioLinks) ? portfolioLinks : []),
          JSON.stringify(Array.isArray(instruments) ? instruments : []),
          String(cityCountry).trim(),
        ],
      );
    }
    return res.json({ ok: true });
  });

  router.post('/artist-portal/works', requireAuth, async (req: AuthedRequest, res) => {
    const {
      title,
      workType = 'chamber',
      yearComposed = '',
      durationMin = 8,
      instrumentation = '',
      programNote = '',
      audioRefUrl = '',
      scoreFile,
    } = req.body || {};
    if (!title || String(title).trim().length < 2) {
      return res.status(400).json({ error: 'Eser başlığı zorunludur.' });
    }
    let fileName = '';
    let storageKey = '';
    let mimeType = '';
    if (scoreFile?.contentBase64 && scoreFile?.fileName) {
      const saved = saveBase64File({
        category: 'scores',
        fileName: String(scoreFile.fileName),
        mimeType: scoreFile.mimeType ? String(scoreFile.mimeType) : undefined,
        contentBase64: String(scoreFile.contentBase64),
      });
      fileName = saved.fileName;
      storageKey = saved.storageKey;
      mimeType = saved.mimeType;
    }

    const r = await dbClient.run(
      `INSERT INTO artist_works
       (artist_user_id, title, work_type, year_composed, duration_min, instrumentation, program_note, score_file_name, score_storage_key, score_mime_type, audio_ref_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user!.id,
        String(title).trim(),
        workType,
        String(yearComposed).trim(),
        Math.max(1, Number(durationMin) || 8),
        String(instrumentation).trim(),
        String(programNote).trim(),
        fileName,
        storageKey,
        mimeType,
        String(audioRefUrl).trim(),
      ],
    );
    await writeAuditLogAsync(req.user!, 'artist_portal.work.submitted', 'artist_work', r.lastInsertRowid, { title });
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.get('/artist-portal/works/:id/download', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const work = await dbClient.get<any>('SELECT * FROM artist_works WHERE id = ?', [id]);
    if (!work || !work.score_storage_key) return res.status(404).json({ error: 'Partitür dosyası bulunamadı.' });

    const allowed = Number(work.artist_user_id) === req.user!.id || canManageArtistPortal(req.authz!);
    if (!allowed) return res.status(403).json({ error: 'Bu eser dosyasına erişim yetkiniz yok.' });

    const filePath = resolveConfinedFilePath(work.score_storage_key);
    if (!filePath) return res.status(404).json({ error: 'Dosya depoda bulunamadı.' });
    res.setHeader('Content-Type', work.score_mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(work.score_file_name)}"`);
    return res.sendFile(filePath);
  });

  router.post('/artist-portal/invitations', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    if (!canManageArtistPortal(req.authz!)) {
      return res.status(403).json({ error: 'Sanatçı daveti oluşturma yetkisi Yürütme ve Sanat Koordinatörlüğüne aittir.' });
    }
    const { artistUserId, productionId = null, title, roleDescription = '', eventDate = '', venue = '', feeNote = '' } = req.body || {};
    if (!artistUserId || !title) {
      return res.status(400).json({ error: 'Sanatçı ve davet başlığı zorunludur.' });
    }
    const r = await dbClient.run(
      `INSERT INTO artist_invitations (artist_user_id, production_id, title, role_description, event_date, venue, fee_note, status, artist_response_note, invited_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', '', ?)`,
      [Number(artistUserId), productionId ? Number(productionId) : null, String(title).trim(), String(roleDescription).trim(), String(eventDate).trim(), String(venue).trim(), String(feeNote).trim(), req.user!.id],
    );
    await writeAuditLogAsync(req.user!, 'artist_portal.invitation.created', 'artist_invitation', r.lastInsertRowid, { artistUserId, title });
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.post('/artist-portal/invitations/:id/respond', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const inv = await dbClient.get<any>('SELECT * FROM artist_invitations WHERE id = ?', [id]);
    if (!inv) return res.status(404).json({ error: 'Sanatçı daveti bulunamadı.' });
    if (Number(inv.artist_user_id) !== req.user!.id) {
      return res.status(403).json({ error: 'Yalnızca size gönderilen davetlere yanıt verebilirsiniz.' });
    }
    const { status, responseNote = '' } = req.body || {};
    if (!['accepted', 'declined'].includes(status)) {
      return res.status(400).json({ error: 'Geçerli bir yanıt seçin (accepted veya declined).' });
    }
    await dbClient.run(
      `UPDATE artist_invitations SET status = ?, artist_response_note = ?, responded_at = ? WHERE id = ?`,
      [status, String(responseNote).trim(), utcNowSql(), id],
    );
    // Process-oriented automation proposal when artist accepts invitation
    if (status === 'accepted') {
      await dbClient.run(
        `INSERT INTO automation_approval_queue (scenario_key, title, impact_summary, proposed_actions_json, status, requested_by)
         VALUES ('artist_invitation_accepted', ?, ?, ?, 'pending_approval', ?)`,
        [
          `Sanatçı Daveti Kabul Edildi: ${inv.title}`,
          `${req.user!.fullName} daveti kabul etti. Sözleşme/telif izni, prova takvimi ve erişilebilirlik hazırlık görevleri için yönetici onayı bekleniyor.`,
          JSON.stringify([
            'Sanatçı sözleşmesi ve eser kullanım izni taslağı oluştur',
            'İlgili prodüksiyon için prova ve partitür teslim görevlerini aç',
            'Sanat Koordinatörlüğü ve Erişilebilirlik Merkezi bildirimlerini gönder',
          ]),
          req.user!.id,
        ],
      );
    }
    return res.json({ ok: true, status });
  });

  router.post('/artist-portal/open-calls/:id/apply', requireAuth, async (req: AuthedRequest, res) => {
    const callId = Number(req.params.id);
    const call = await dbClient.get<any>('SELECT * FROM artistic_open_calls WHERE id = ?', [callId]);
    if (!call || call.status !== 'open') {
      return res.status(400).json({ error: 'Bu açık çağrı şu anda başvuruya açık değil.' });
    }
    const { workTitle, instrumentation = '', statement = '' } = req.body || {};
    if (!workTitle || String(workTitle).trim().length < 2) {
      return res.status(400).json({ error: 'Başvuru eser başlığı zorunludur.' });
    }
    const blindCode = `BLIND-${callId}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const r = await dbClient.run(
      `INSERT INTO open_call_submissions (open_call_id, applicant_user_id, applicant_name, applicant_email, blind_code, work_title, instrumentation, statement)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [callId, req.user!.id, req.user!.fullName, req.user!.email, blindCode, String(workTitle).trim(), String(instrumentation).trim(), String(statement).trim()],
    );
    await dbClient.run('UPDATE artistic_open_calls SET submission_count = submission_count + 1 WHERE id = ?', [callId]);
    return res.status(201).json({ id: r.lastInsertRowid, blindCode });
  });

  router.patch('/artist-portal/open-calls/:id/submissions/:subId', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    if (!canManageArtistPortal(req.authz!)) {
      return res.status(403).json({ error: 'Açık çağrı başvurularını değerlendirme yetkisi Sanat Yönetimi ve Yürütmeye aittir.' });
    }
    const callId = Number(req.params.id);
    const subId = Number(req.params.subId);
    const { status, assignedTo, decisionNotes } = req.body ?? {};
    const validStatuses = ['submitted', 'blind_review', 'shortlisted', 'selected', 'declined'];
    if (status && !validStatuses.includes(status)) {
      return res.status(400).json({ error: 'Geçersiz başvuru durumu.' });
    }

    const existing = await dbClient.get<{ id: number }>(
      'SELECT id FROM open_call_submissions WHERE id = ? AND open_call_id = ?',
      [subId, callId],
    );
    if (!existing) {
      return res.status(404).json({ error: 'Başvuru kaydı bulunamadı.' });
    }

    await dbClient.run(
      `UPDATE open_call_submissions
       SET status = COALESCE(?, status),
           assigned_to = CASE WHEN ? = 1 THEN ? ELSE assigned_to END,
           decision_notes = COALESCE(?, decision_notes)
       WHERE id = ? AND open_call_id = ?`,
      [
        status || null,
        assignedTo !== undefined ? 1 : 0,
        assignedTo ? Number(assignedTo) : null,
        decisionNotes !== undefined ? String(decisionNotes) : null,
        subId,
        callId,
      ],
    );

    await writeAuditLogAsync(req.user!, 'open_call.submission.updated', 'open_call_submission', subId, {
      callId,
      status: status || undefined,
    });
    return res.json({ ok: true });
  });

  // ==========================================================================
  // 3. CMP ACCESSIBILITY CENTER
  // ==========================================================================
  router.get('/accessibility/overview', requireAuth, requireInternalUser, async (_req: AuthedRequest, res) => {
    const brailleJobs = await dbClient.query<any>(
      `SELECT b.*, u.full_name AS assignee_name
       FROM accessibility_braille_jobs b
       LEFT JOIN users u ON u.id = b.assigned_to
       ORDER BY b.id DESC`,
    );
    const venues = await dbClient.query<any>(
      'SELECT * FROM venue_accessibility_profiles ORDER BY is_verified DESC, venue_name ASC',
    );
    const docChecks = await dbClient.query<any>(
      `SELECT d.*, u.full_name AS checker_name
       FROM accessible_document_checks d
       JOIN users u ON u.id = d.checked_by
       ORDER BY d.id DESC`,
    );
    const requests = await dbClient.query<any>(
      `SELECT r.*, e.title AS event_title
       FROM accessibility_requests r
       LEFT JOIN events e ON e.id = r.related_event_id
       ORDER BY CASE r.status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END, r.id DESC`,
    );
    const eventChecklists = await dbClient.query<any>(
      `SELECT e.id AS event_id, e.title AS event_title, e.event_date,
              COUNT(i.id) AS total_items,
              SUM(CASE WHEN i.is_completed = 1 THEN 1 ELSE 0 END) AS completed_items
       FROM events e
       LEFT JOIN event_accessibility_items i ON i.event_id = e.id
       GROUP BY e.id, e.title, e.event_date
       ORDER BY e.event_date DESC
       LIMIT 20`,
    );

    return res.json({
      brailleJobs: brailleJobs.map((b) => ({
        id: Number(b.id),
        workTitle: b.work_title,
        composerName: b.composer_name,
        partName: b.part_name,
        stage: b.stage,
        sourceFormat: b.source_format,
        assigneeName: b.assignee_name || null,
        dueDate: b.due_date,
        notes: b.notes,
        updatedAt: b.updated_at,
      })),
      venues: venues.map((v) => ({
        id: Number(v.id),
        venueName: v.venue_name,
        city: v.city,
        address: v.address,
        stepFreeEntry: Boolean(v.step_free_entry),
        accessibleRestroom: Boolean(v.accessible_restroom),
        hearingLoop: Boolean(v.hearing_loop),
        tactileGuidance: Boolean(v.tactile_guidance),
        wheelchairSeats: Number(v.wheelchair_seats || 0),
        verifiedAt: v.verified_at,
        isVerified: Boolean(v.is_verified),
        notes: v.notes,
      })),
      docChecks: docChecks.map((d) => ({
        id: Number(d.id),
        documentTitle: d.document_title,
        formatType: d.format_type,
        altTextChecked: Boolean(d.alt_text_checked),
        contrastChecked: Boolean(d.contrast_checked),
        screenReaderChecked: Boolean(d.screen_reader_checked),
        brailleReady: Boolean(d.braille_ready),
        status: d.status,
        notes: d.notes,
        checkerName: d.checker_name,
        createdAt: d.created_at,
      })),
      requests: requests.map((r) => ({
        id: Number(r.id),
        requesterName: r.requester_name,
        category: r.category,
        relatedEventId: r.related_event_id ? Number(r.related_event_id) : null,
        eventTitle: r.event_title || null,
        description: r.description,
        status: r.status,
        resolutionNote: r.resolution_note,
        createdAt: r.created_at,
      })),
      eventChecklists: eventChecklists.map((e) => ({
        eventId: Number(e.event_id),
        eventTitle: e.event_title,
        eventDate: e.event_date,
        totalItems: Number(e.total_items || 0),
        completedItems: Number(e.completed_items || 0),
      })),
    });
  });

  router.post('/accessibility/braille', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const { workTitle, composerName = '', partName = 'Tam Partitür', sourceFormat = 'MusicXML / PDF', dueDate = null, notes = '' } = req.body || {};
    if (!workTitle) return res.status(400).json({ error: 'Eser başlığı zorunludur.' });
    const r = await dbClient.run(
      `INSERT INTO accessibility_braille_jobs (work_title, composer_name, part_name, stage, source_format, due_date, notes, created_by)
       VALUES (?, ?, ?, 'requested', ?, ?, ?, ?)`,
      [String(workTitle).trim(), String(composerName).trim(), String(partName).trim(), String(sourceFormat).trim(), dueDate || null, String(notes).trim(), req.user!.id],
    );
    await writeAuditLogAsync(req.user!, 'accessibility.braille.created', 'braille_job', r.lastInsertRowid, { workTitle });
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.patch('/accessibility/braille/:id', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { stage, notes } = req.body || {};
    const valid = ['requested', 'format_check', 'transcription', 'proofing', 'delivered'];
    if (stage && !valid.includes(stage)) return res.status(400).json({ error: 'Geçersiz Braille iş akışı aşaması.' });
    const existing = await dbClient.get<any>('SELECT * FROM accessibility_braille_jobs WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Braille üretim kaydı bulunamadı.' });
    await dbClient.run(
      'UPDATE accessibility_braille_jobs SET stage = ?, notes = ?, updated_at = ? WHERE id = ?',
      [stage || existing.stage, notes !== undefined ? String(notes).trim() : existing.notes, utcNowSql(), id],
    );
    return res.json({ ok: true });
  });

  router.post('/accessibility/venues', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const {
      venueName,
      city = 'İstanbul',
      address = '',
      stepFreeEntry = false,
      accessibleRestroom = false,
      hearingLoop = false,
      tactileGuidance = false,
      wheelchairSeats = 0,
      isVerified = false,
      notes = '',
    } = req.body || {};
    if (!venueName) return res.status(400).json({ error: 'Mekân adı zorunludur.' });
    const verifiedAt = isVerified ? new Date().toISOString().slice(0, 10) : null;
    const r = await dbClient.run(
      `INSERT INTO venue_accessibility_profiles
       (venue_name, city, address, step_free_entry, accessible_restroom, hearing_loop, tactile_guidance, wheelchair_seats, verified_at, is_verified, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(venueName).trim(),
        String(city).trim(),
        String(address).trim(),
        stepFreeEntry ? 1 : 0,
        accessibleRestroom ? 1 : 0,
        hearingLoop ? 1 : 0,
        tactileGuidance ? 1 : 0,
        Math.max(0, Number(wheelchairSeats) || 0),
        verifiedAt,
        isVerified ? 1 : 0,
        String(notes).trim(),
        req.user!.id,
      ],
    );
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.post('/accessibility/documents', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const {
      documentTitle,
      formatType = 'PDF / Web',
      altTextChecked = false,
      contrastChecked = false,
      screenReaderChecked = false,
      brailleReady = false,
      notes = '',
    } = req.body || {};
    if (!documentTitle) return res.status(400).json({ error: 'Belge başlığı zorunludur.' });
    const allOk = altTextChecked && contrastChecked && screenReaderChecked;
    const status = allOk ? 'compliant' : 'in_review';
    const r = await dbClient.run(
      `INSERT INTO accessible_document_checks
       (document_title, format_type, alt_text_checked, contrast_checked, screen_reader_checked, braille_ready, status, notes, checked_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(documentTitle).trim(),
        String(formatType).trim(),
        altTextChecked ? 1 : 0,
        contrastChecked ? 1 : 0,
        screenReaderChecked ? 1 : 0,
        brailleReady ? 1 : 0,
        status,
        String(notes).trim(),
        req.user!.id,
      ],
    );
    return res.status(201).json({ id: r.lastInsertRowid, status });
  });

  router.post('/accessibility/requests', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const { requesterName, category = 'Etkinlik Erişimi', relatedEventId = null, description } = req.body || {};
    if (!description || String(description).trim().length < 3) {
      return res.status(400).json({ error: 'Talep veya geri bildirim açıklaması zorunludur.' });
    }
    const r = await dbClient.run(
      `INSERT INTO accessibility_requests (requester_name, category, related_event_id, description, status, resolution_note, created_by)
       VALUES (?, ?, ?, ?, 'open', '', ?)`,
      [
        String(requesterName || req.user!.fullName).trim(),
        String(category).trim(),
        relatedEventId ? Number(relatedEventId) : null,
        String(description).trim(),
        req.user!.id,
      ],
    );
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  router.patch('/accessibility/requests/:id', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { status, resolutionNote = '' } = req.body || {};
    if (!['open', 'in_progress', 'resolved'].includes(status)) {
      return res.status(400).json({ error: 'Geçersiz talep durumu.' });
    }
    await dbClient.run('UPDATE accessibility_requests SET status = ?, resolution_note = ? WHERE id = ?', [
      status,
      String(resolutionNote).trim(),
      id,
    ]);
    return res.json({ ok: true });
  });

  return router;
}
