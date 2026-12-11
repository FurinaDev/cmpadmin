import type { Router } from 'express';
import {
  canAccessEnsembleProduction,
  canManageEnsembleScoreStatus,
  canUploadEnsembleScore,
  checkEnsembleScoreRead,
  isArtisticCoordinator,
} from '../../domain/authorization.ts';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { safeJsonParse } from '../security.ts';
import { resolveConfinedFilePath, saveBase64File } from '../storage/fileStore.ts';
import { requireAuth, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';

export function createEnsembleRouter(): Router {
  const router = createAsyncRouter();

  // Strictly isolated Ensemble Consensus Workspace
  router.get('/ensemble/workspace', requireAuth, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const user = req.user!;

    const canManageRoster =
      user.globalRole === 'general_artistic_director' ||
      isArtisticCoordinator(authz) ||
      authz.ensembleAssignments.some((a) => ['conductor', 'librarian', 'coordinator'].includes(a.ensembleRole));

    const [allProductions, allScores, allAnnotations, allRehearsals, allAssignmentsRaw] = await Promise.all([
      dbClient.query<any>(
        `SELECT id, title, concert_date AS concertDate, venue, status, description,
                timeline_json AS timelineJson, accessibility_status AS accessibilityStatus
         FROM ensemble_productions
         ORDER BY concert_date ASC`,
      ),
      dbClient.query<any>(
        `SELECT s.id, s.production_id AS productionId, s.work_title AS workTitle,
                s.composer_name AS composerName, s.duration_min AS durationMin,
                s.instrumentation, s.version, s.part_name AS partName,
                s.access_scope AS accessScope, s.approval_status AS approvalStatus,
                s.braille_status AS brailleStatus, s.revision_notes AS revisionNotes,
                s.file_name AS fileName, s.mime_type AS mimeType, s.file_size AS fileSize,
                s.storage_key AS storageKey,
                s.uploaded_by AS uploadedBy, u.full_name AS uploadedByName, s.created_at AS createdAt
         FROM ensemble_scores s
         JOIN users u ON u.id = s.uploaded_by
         ORDER BY s.created_at DESC`,
      ),
      dbClient.query<any>(
        `SELECT a.id, a.score_id AS scoreId, a.measure_ref AS measureRef, a.note, a.created_at AS createdAt, u.full_name AS authorName
         FROM ensemble_score_annotations a
         JOIN users u ON u.id = a.author_id
         ORDER BY a.created_at DESC`,
      ),
      dbClient.query<any>(
        `SELECT id, production_id AS productionId, title, rehearsal_type AS rehearsalType,
                scheduled_at AS scheduledAt, location, works_note AS worksNote,
                preparation_notes AS preparationNotes, availability_json AS availabilityJson
         FROM ensemble_rehearsals
         ORDER BY scheduled_at ASC`,
      ),
      canManageRoster
        ? dbClient.query<any>(
            `SELECT a.id, a.production_id AS productionId, a.user_id AS userId,
                    u.full_name AS userName, a.ensemble_role AS ensembleRole, a.instrument
             FROM ensemble_assignments a
             JOIN users u ON u.id = a.user_id
             ORDER BY a.production_id ASC, a.ensemble_role ASC`,
          )
        : Promise.resolve([]),
    ]);

    const visibleProductions = allProductions.filter((p) => canAccessEnsembleProduction(authz, Number(p.id)));
    const visibleProdIds = new Set(visibleProductions.map((p) => Number(p.id)));

    const annotationsByScore = new Map<number, any[]>();
    for (const ann of allAnnotations) {
      const sid = Number(ann.scoreId);
      const list = annotationsByScore.get(sid) || [];
      list.push({
        id: Number(ann.id),
        measureRef: ann.measureRef,
        note: ann.note,
        createdAt: ann.createdAt,
        authorName: ann.authorName,
      });
      annotationsByScore.set(sid, list);
    }

    const visibleScores = allScores
      .filter((s) => visibleProdIds.has(Number(s.productionId)))
      .filter((s) =>
        checkEnsembleScoreRead(authz, {
          productionId: Number(s.productionId),
          accessScope: s.accessScope,
          partName: s.partName,
          uploadedBy: Number(s.uploadedBy),
        }).allowed,
      )
      .map((s) => {
        const sid = Number(s.id);
        return {
          id: sid,
          productionId: Number(s.productionId),
          workTitle: s.workTitle,
          composerName: s.composerName,
          durationMin: Number(s.durationMin),
          instrumentation: s.instrumentation,
          version: s.version,
          partName: s.partName,
          accessScope: s.accessScope,
          approvalStatus: s.approvalStatus,
          brailleStatus: s.brailleStatus,
          revisionNotes: s.revisionNotes,
          fileName: s.fileName,
          mimeType: s.mimeType,
          fileSize: Number(s.fileSize),
          hasUploadedFile: Boolean(s.storageKey),
          uploadedBy: Number(s.uploadedBy),
          uploadedByName: s.uploadedByName,
          createdAt: s.createdAt,
          annotations: annotationsByScore.get(sid) || [],
        };
      });

    const rehearsals = allRehearsals
      .filter((r) => visibleProdIds.has(Number(r.productionId)))
      .map((r) => ({ ...r, availability: safeJsonParse<Record<string, string>>(r.availabilityJson, {}) }));

    const allAssignments = allAssignmentsRaw.filter((a) => visibleProdIds.has(Number(a.productionId)));

    res.json({
      canManageRoster,
      canUploadScores: visibleProductions.some((p) => canUploadEnsembleScore(authz, Number(p.id)).allowed),
      canReviewScores: visibleProductions.some((p) => canManageEnsembleScoreStatus(authz, Number(p.id)).allowed),
      productions: visibleProductions.map((p) => ({
        ...p,
        timeline: safeJsonParse<{ step: number; title: string; dueDate: string; status: string }[]>(p.timelineJson, []),
      })),
      scores: visibleScores,
      rehearsals,
      myAssignments: authz.ensembleAssignments,
      allAssignments,
    });
  });

  // Create new production (GAD or Artistic Coordinator)
  router.post('/ensemble/productions', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user!.globalRole !== 'general_artistic_director' && !isArtisticCoordinator(req.authz!)) {
      return res.status(403).json({ error: 'Yeni Ensemble prodüksiyonu yalnızca Genel Sanat Yönetmeni veya Sanat Koordinatörü tarafından oluşturulabilir.' });
    }
    const { title, concertDate, venue, description } = req.body ?? {};
    if (!title || !concertDate) return res.status(400).json({ error: 'Prodüksiyon başlığı ve konser tarihi zorunludur.' });

    const ins = await dbClient.run(
      `INSERT INTO ensemble_productions (title, concert_date, venue, description, timeline_json)
       VALUES (?, ?, ?, ?, ?)`,
      [
        String(title).trim(),
        String(concertDate),
        String(venue || '').trim(),
        String(description || '').trim(),
        JSON.stringify([
          { step: 1, title: 'Repertuvar ve besteci teslimi', dueDate: String(concertDate), status: 'in_progress' },
          { step: 2, title: 'Partitür onayı ve Braille hazırlığı', dueDate: String(concertDate), status: 'planned' },
          { step: 3, title: 'Prova süreci ve konser', dueDate: String(concertDate), status: 'planned' },
        ]),
      ],
    );

    const prodId = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'ensemble_production_created', 'ensemble_production', prodId, { title });
    res.status(201).json({ id: prodId });
  });

  // Assign musician/conductor/composer/librarian to production (portable MySQL/SQLite upsert)
  router.post('/ensemble/assignments', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user!.globalRole !== 'general_artistic_director' && !isArtisticCoordinator(req.authz!)) {
      return res.status(403).json({ error: 'Ensemble kadro ataması yalnızca Genel Sanat Yönetmeni veya Sanat Koordinatörü tarafından yapılabilir.' });
    }
    const { productionId, userId, ensembleRole, instrument } = req.body ?? {};
    if (!productionId || !userId || !ensembleRole) {
      return res.status(400).json({ error: 'Prodüksiyon, üye ve görev rolü zorunludur.' });
    }

    const prodId = Number(productionId);
    const uid = Number(userId);
    const roleStr = String(ensembleRole);
    const instrStr = String(instrument || '').trim();

    await dbClient.transaction(async (tx) => {
      const existing = await tx.get<{ id: number }>(
        'SELECT id FROM ensemble_assignments WHERE production_id = ? AND user_id = ?',
        [prodId, uid],
      );
      if (existing) {
        await tx.run(
          'UPDATE ensemble_assignments SET ensemble_role = ?, instrument = ? WHERE id = ?',
          [roleStr, instrStr, Number(existing.id)],
        );
      } else {
        await tx.run(
          'INSERT INTO ensemble_assignments (production_id, user_id, ensemble_role, instrument) VALUES (?, ?, ?, ?)',
          [prodId, uid, roleStr, instrStr],
        );
      }
    });

    await writeAuditLogAsync(req.user!, 'ensemble_assignment_created', 'ensemble_production', prodId, {
      userId: uid,
      ensembleRole: roleStr,
      instrument: instrStr,
    });
    res.status(201).json({ ok: true });
  });

  router.delete('/ensemble/assignments/:id', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user!.globalRole !== 'general_artistic_director' && !isArtisticCoordinator(req.authz!)) {
      return res.status(403).json({ error: 'Atama kaldırma yetkiniz bulunmamaktadır.' });
    }
    await dbClient.run('DELETE FROM ensemble_assignments WHERE id = ?', [Number(req.params.id)]);
    res.json({ ok: true });
  });

  // Upload score or part (strict role authorization + real file storage + auto-supersede + channel post)
  router.post('/ensemble/scores', requireAuth, async (req: AuthedRequest, res) => {
    const {
      productionId,
      workTitle,
      composerName,
      durationMin,
      instrumentation,
      version,
      partName,
      accessScope,
      brailleStatus,
      revisionNotes,
      file,
    } = req.body ?? {};

    const prodId = Number(productionId);
    if (!prodId || !workTitle) {
      return res.status(400).json({ error: 'Prodüksiyon ve eser adı zorunludur.' });
    }

    const authCheck = canUploadEnsembleScore(req.authz!, prodId);
    if (!authCheck.allowed) {
      return res.status(403).json({ error: authCheck.reason });
    }

    let storedFile: ReturnType<typeof saveBase64File> | null = null;
    if (file?.contentBase64 && file?.fileName) {
      try {
        storedFile = saveBase64File({
          category: 'scores',
          fileName: String(file.fileName),
          mimeType: file.mimeType ? String(file.mimeType) : undefined,
          contentBase64: String(file.contentBase64),
        });
      } catch (err: any) {
        return res.status(400).json({ error: err?.message || 'Nota dosyası kaydedilemedi.' });
      }
    }

    const finalWorkTitle = String(workTitle).trim();
    const finalPartName = String(partName || 'Tam Partitür').trim();
    const finalVersion = String(version || 'v1.0').trim();
    const finalScope = ['full_score', 'part', 'audio_ref', 'program_note'].includes(accessScope)
      ? accessScope
      : 'full_score';

    const scoreId = await dbClient.transaction(async (tx) => {
      await tx.run(
        `UPDATE ensemble_scores
         SET approval_status = 'superseded'
         WHERE production_id = ? AND work_title = ? AND part_name = ?
           AND approval_status NOT IN ('superseded', 'archived')`,
        [prodId, finalWorkTitle, finalPartName],
      );

      const ins = await tx.run(
        `INSERT INTO ensemble_scores (
           production_id, work_title, composer_name, duration_min, instrumentation,
           version, part_name, access_scope, approval_status, braille_status,
           revision_notes, file_name, mime_type, file_size, storage_key, uploaded_by
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?, ?, ?, ?, ?, ?)`,
        [
          prodId,
          finalWorkTitle,
          String(composerName || 'Belirtilmedi').trim(),
          Number(durationMin) || 8,
          String(instrumentation || '').trim(),
          finalVersion,
          finalPartName,
          finalScope,
          brailleStatus || 'pending',
          String(revisionNotes || '').trim(),
          storedFile?.fileName || '',
          storedFile?.mimeType || '',
          storedFile?.fileSize || 0,
          storedFile?.storageKey || '',
          req.user!.id,
        ],
      );

      const ensChan = await tx.get<{ id: number }>(
        "SELECT id FROM chat_channels WHERE slug = 'ensemble-consensus' LIMIT 1",
      );
      if (ensChan) {
        await tx.run('INSERT INTO messages (channel_id, author_id, content) VALUES (?, ?, ?)', [
          Number(ensChan.id),
          req.user!.id,
          `Nota Güncellemesi: "${finalWorkTitle}" — ${finalPartName} (${finalVersion}) yüklendi.${revisionNotes ? ` Not: ${String(revisionNotes).trim()}` : ''}`,
        ]);
      }

      return Number(ins.lastInsertRowid);
    });

    await writeAuditLogAsync(req.user!, 'ensemble_score_uploaded', 'ensemble_score', scoreId, {
      workTitle: finalWorkTitle,
      partName: finalPartName,
      version: finalVersion,
      hasFile: Boolean(storedFile),
    });

    res.status(201).json({ id: scoreId, fileName: storedFile?.fileName || '' });
  });

  // Confined authenticated score download with STRICT part/scope isolation
  router.get('/ensemble/scores/:id/download', requireAuth, async (req: AuthedRequest, res) => {
    const scoreId = Number(req.params.id);
    const score = await dbClient.get<any>(
      `SELECT id, production_id AS productionId, work_title AS workTitle, composer_name AS composerName,
              version, part_name AS partName, access_scope AS accessScope, braille_status AS brailleStatus,
              revision_notes AS revisionNotes, file_name AS fileName, mime_type AS mimeType,
              storage_key AS storageKey, uploaded_by AS uploadedBy
       FROM ensemble_scores
       WHERE id = ?`,
      [scoreId],
    );

    if (!score) return res.status(404).json({ error: 'Nota kaydı bulunamadı.' });

    const accessCheck = checkEnsembleScoreRead(req.authz!, {
      productionId: Number(score.productionId),
      accessScope: score.accessScope,
      partName: score.partName,
      uploadedBy: Number(score.uploadedBy),
    });

    if (!accessCheck.allowed) {
      return res.status(403).json({ error: accessCheck.reason });
    }

    if (score.storageKey) {
      const filePath = resolveConfinedFilePath(score.storageKey);
      if (filePath) {
        res.setHeader('Content-Type', score.mimeType || 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(score.fileName || 'nota.pdf')}"`);
        return res.sendFile(filePath);
      }
    }

    const fallbackText = [
      `ÇMP CORE — ENSEMBLE CONSENSUS NOTA KAYIT ÖZETİ`,
      `Eser: ${score.workTitle}`,
      `Besteci: ${score.composerName}`,
      `Parti / Kapsam: ${score.partName} (${score.accessScope})`,
      `Sürüm: ${score.version}`,
      `Braille Durumu: ${score.brailleStatus}`,
      `Revizyon Notları: ${score.revisionNotes || '—'}`,
      ``,
      `Not: Bu şablon kayıt için henüz ikili nota dosyası (PDF/MusicXML) yüklenmemiştir.`,
    ].join('\n');

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="CMP-Nota-${score.id}-${score.version}.txt"`);
    return res.send(fallbackText);
  });

  // Update score approval / Braille status
  router.patch('/ensemble/scores/:id/status', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = await dbClient.get<{ id: number; productionId: number }>(
      'SELECT id, production_id AS productionId FROM ensemble_scores WHERE id = ?',
      [id],
    );
    if (!existing) return res.status(404).json({ error: 'Nota kaydı bulunamadı.' });

    const check = canManageEnsembleScoreStatus(req.authz!, Number(existing.productionId));
    if (!check.allowed) {
      return res.status(403).json({ error: check.reason });
    }

    const { approvalStatus, brailleStatus, revisionNotes } = req.body ?? {};
    await dbClient.run(
      `UPDATE ensemble_scores
       SET approval_status = COALESCE(?, approval_status),
           braille_status = COALESCE(?, braille_status),
           revision_notes = COALESCE(?, revision_notes)
       WHERE id = ?`,
      [approvalStatus || null, brailleStatus || null, revisionNotes !== undefined ? String(revisionNotes) : null, id],
    );

    await writeAuditLogAsync(req.user!, 'ensemble_score_status_updated', 'ensemble_score', id, {
      approvalStatus,
      brailleStatus,
    });
    res.json({ ok: true });
  });

  // Add measure annotation to an accessible score
  router.post('/ensemble/scores/:id/annotations', requireAuth, async (req: AuthedRequest, res) => {
    const scoreId = Number(req.params.id);
    const score = await dbClient.get<any>(
      'SELECT id, production_id AS productionId, part_name AS partName, access_scope AS accessScope, uploaded_by AS uploadedBy FROM ensemble_scores WHERE id = ?',
      [scoreId],
    );
    if (!score) return res.status(404).json({ error: 'Nota kaydı bulunamadı.' });

    const accessCheck = checkEnsembleScoreRead(req.authz!, {
      productionId: Number(score.productionId),
      partName: score.partName,
      accessScope: score.accessScope,
      uploadedBy: Number(score.uploadedBy),
    });
    if (!accessCheck.allowed) {
      return res.status(403).json({ error: accessCheck.reason });
    }

    const { measureRef, note } = req.body ?? {};
    if (!note || !String(note).trim()) return res.status(400).json({ error: 'Not metni zorunludur.' });

    const ins = await dbClient.run(
      'INSERT INTO ensemble_score_annotations (score_id, author_id, measure_ref, note) VALUES (?, ?, ?, ?)',
      [scoreId, req.user!.id, String(measureRef || 'Genel').trim(), String(note).trim()],
    );

    res.status(201).json({
      id: Number(ins.lastInsertRowid),
      measureRef: String(measureRef || 'Genel').trim(),
      note: String(note).trim(),
      authorName: req.user!.fullName,
      createdAt: utcNowSql(),
    });
  });

  // Create rehearsal & submit availability
  router.post('/ensemble/rehearsals', requireAuth, async (req: AuthedRequest, res) => {
    const { productionId, title, rehearsalType, scheduledAt, location, worksNote, preparationNotes } = req.body ?? {};
    const prodId = Number(productionId);
    if (!prodId || !title || !scheduledAt) {
      return res.status(400).json({ error: 'Prodüksiyon, prova başlığı ve tarih zorunludur.' });
    }

    const check = canManageEnsembleScoreStatus(req.authz!, prodId);
    if (!check.allowed) {
      return res.status(403).json({ error: 'Prova planlama yetkisi şef ve sanat yönetimine aittir.' });
    }

    const ins = await dbClient.run(
      `INSERT INTO ensemble_rehearsals (production_id, title, rehearsal_type, scheduled_at, location, works_note, preparation_notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        prodId,
        String(title).trim(),
        rehearsalType || 'group',
        String(scheduledAt),
        String(location || '').trim(),
        String(worksNote || '').trim(),
        String(preparationNotes || '').trim(),
      ],
    );
    res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.patch('/ensemble/rehearsals/:id/availability', requireAuth, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const row = await dbClient.get<{ productionId: number; avail: string }>(
      'SELECT production_id AS productionId, availability_json AS avail FROM ensemble_rehearsals WHERE id = ?',
      [id],
    );
    if (!row) return res.status(404).json({ error: 'Prova bulunamadı.' });

    if (!canAccessEnsembleProduction(req.authz!, Number(row.productionId))) {
      return res.status(403).json({ error: 'Bu prodüksiyonun prova katılım kaydına erişim yetkiniz yok.' });
    }

    const map = safeJsonParse<Record<string, string>>(row.avail, {});
    map[req.user!.fullName] = String(req.body?.status || 'Uygun');
    await dbClient.run('UPDATE ensemble_rehearsals SET availability_json = ? WHERE id = ?', [JSON.stringify(map), id]);
    res.json({ ok: true, availability: map });
  });

  return router;
}
