import type { Router } from 'express';
import { canAccessHrRecords, canAccessTask, canAccessUnitWorkspace, isExecutive } from '../../domain/authorization.ts';
import { dbClient } from '../db.ts';
import { requireAuth, requireInternalUser, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';

export type CanonicalTimelineStage = 'hazirlik' | 'basvuru' | 'degerlendirme' | 'yurutme' | 'raporlama';

export interface TimelineStageMeta {
  key: CanonicalTimelineStage;
  label: string;
  description: string;
}

export const CANONICAL_TIMELINE_STAGES: TimelineStageMeta[] = [
  { key: 'hazirlik', label: 'Hazırlık', description: 'Planlama, kapsam ve taslak çalışmaları' },
  { key: 'basvuru', label: 'Başvuru & Çağrı', description: 'Açık çağrı, hibe ve katılımcı başvuruları' },
  { key: 'degerlendirme', label: 'Değerlendirme', description: 'Jüri, inceleme, revizyon ve onay süreçleri' },
  { key: 'yurutme', label: 'Yürütme', description: 'Aktif prodüksiyon, görev ve etkinlik icrası' },
  { key: 'raporlama', label: 'Raporlama', description: 'Kapanış, sonuç ve etki dokümantasyonu' },
];

export interface TimelineItem {
  id: string;
  entityId: number;
  category: 'project' | 'task' | 'event' | 'open_call';
  title: string;
  subtitle: string;
  stage: CanonicalTimelineStage;
  statusLabel: string;
  progressPct: number;
  unitId: number | null;
  unitName: string | null;
  ownerName: string | null;
  dueDate: string | null;
  linkPath: string;
}

function mapProjectToStage(status: string): { stage: CanonicalTimelineStage; statusLabel: string } {
  switch (status) {
    case 'planning':
      return { stage: 'hazirlik', statusLabel: 'Planlama' };
    case 'grant_submitted':
      return { stage: 'basvuru', statusLabel: 'Başvuru Gönderildi' };
    case 'active':
      return { stage: 'yurutme', statusLabel: 'Aktif Yürütme' };
    case 'reporting':
    case 'completed':
    case 'archived':
      return { stage: 'raporlama', statusLabel: status === 'completed' ? 'Tamamlandı' : status === 'archived' ? 'Arşiv' : 'Raporlama' };
    default:
      return { stage: 'hazirlik', statusLabel: status };
  }
}

function mapTaskToStage(status: string): { stage: CanonicalTimelineStage; statusLabel: string; progressPct: number } {
  switch (status) {
    case 'backlog':
    case 'planned':
      return { stage: 'hazirlik', statusLabel: status === 'backlog' ? 'Birikim' : 'Planlandı', progressPct: 15 };
    case 'under_review':
    case 'waiting':
      return { stage: 'degerlendirme', statusLabel: status === 'under_review' ? 'İncelemede' : 'Beklemede', progressPct: 65 };
    case 'in_progress':
    case 'blocked':
      return { stage: 'yurutme', statusLabel: status === 'blocked' ? 'Engellendi' : 'Devam Ediyor', progressPct: 50 };
    case 'completed':
      return { stage: 'raporlama', statusLabel: 'Tamamlandı', progressPct: 100 };
    default:
      return { stage: 'hazirlik', statusLabel: status, progressPct: 10 };
  }
}

function mapEventToStage(status: string): { stage: CanonicalTimelineStage; statusLabel: string; progressPct: number } {
  switch (status) {
    case 'draft':
    case 'planning':
      return { stage: 'hazirlik', statusLabel: status === 'draft' ? 'Taslak' : 'Planlanıyor', progressPct: 25 };
    case 'confirmed':
    case 'rehearsal':
    case 'live':
      return {
        stage: 'yurutme',
        statusLabel: status === 'confirmed' ? 'Onaylandı' : status === 'rehearsal' ? 'Prova' : 'Canlı',
        progressPct: 75,
      };
    case 'completed':
      return { stage: 'raporlama', statusLabel: 'Tamamlandı', progressPct: 100 };
    default:
      return { stage: 'hazirlik', statusLabel: status, progressPct: 20 };
  }
}

function mapOpenCallToStage(status: string): { stage: CanonicalTimelineStage; statusLabel: string; progressPct: number } {
  switch (status) {
    case 'draft':
      return { stage: 'hazirlik', statusLabel: 'Taslak', progressPct: 20 };
    case 'open':
      return { stage: 'basvuru', statusLabel: 'Başvurular Açık', progressPct: 45 };
    case 'jury_review':
      return { stage: 'degerlendirme', statusLabel: 'Kör Jüri İncelemesi', progressPct: 70 };
    case 'closed':
      return { stage: 'raporlama', statusLabel: 'Sonuçlandı / Kapalı', progressPct: 100 };
    default:
      return { stage: 'hazirlik', statusLabel: status, progressPct: 20 };
  }
}

export function createTimelineRouter(): Router {
  const router = createAsyncRouter();
  router.use('/timeline', requireAuth, requireInternalUser);

  router.get('/timeline', async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const exec = isExecutive(authz.actor);

    const unitFilter = req.query.unitId ? Number(req.query.unitId) : null;
    const categoryFilter = req.query.category ? String(req.query.category) : 'all';
    const stageFilter = req.query.stage ? String(req.query.stage) : 'all';
    const searchQuery = String(req.query.q || '').trim().toLocaleLowerCase('tr-TR');

    const [projects, milestones, tasks, events, openCalls] = await Promise.all([
      dbClient.query<any>(
        `SELECT p.id, p.code, p.title, p.status, p.unit_id AS unitId, u.name AS unitName,
                p.funder_name AS funderName, p.end_date AS endDate
         FROM projects p
         LEFT JOIN units u ON u.id = p.unit_id
         ORDER BY p.id DESC`,
      ),
      dbClient.query<{ projectId: number; progress: number }>(
        'SELECT project_id AS projectId, progress FROM project_milestones',
      ),
      dbClient.query<any>(
        `SELECT t.id, t.code, t.title, t.status, t.unit_id AS unitId, u.name AS unitName,
                t.creator_id AS creatorId, t.assignee_id AS assigneeId, t.is_cross_unit AS isCrossUnit,
                au.full_name AS assigneeName, t.due_date AS dueDate
         FROM tasks t
         LEFT JOIN units u ON u.id = t.unit_id
         LEFT JOIN users au ON au.id = t.assignee_id
         WHERE t.status != 'cancelled'
         ORDER BY COALESCE(t.due_date, '9999-12-31') ASC, t.id DESC`,
      ),
      dbClient.query<any>(
        `SELECT e.id, e.title, e.event_type AS eventType, e.status, e.unit_id AS unitId,
                u.name AS unitName, e.event_date AS eventDate, e.venue
         FROM events e
         LEFT JOIN units u ON u.id = e.unit_id
         WHERE e.status != 'cancelled'
         ORDER BY e.event_date ASC`,
      ),
      exec ||
      authz.actor.globalRole === 'advisory_board' ||
      (authz.artisticUnitId !== null && canAccessUnitWorkspace(authz, authz.artisticUnitId))
        ? dbClient.query<any>(
            `SELECT c.id, c.title, c.category, c.status, c.deadline, c.submission_count AS submissionCount,
                    c.unit_id AS unitId, u.name AS unitName
             FROM artistic_open_calls c
             LEFT JOIN units u ON u.id = c.unit_id
             ORDER BY c.id DESC`,
          )
        : Promise.resolve([]),
    ]);

    const items: TimelineItem[] = [];

    for (const p of projects) {
      const uid = p.unitId !== null ? Number(p.unitId) : null;
      if (!exec && uid !== null && !canAccessUnitWorkspace(authz, uid)) continue;
      const projMilestones = milestones.filter((m) => Number(m.projectId) === Number(p.id));
      const avgProgress =
        projMilestones.length > 0
          ? Math.round(projMilestones.reduce((acc, m) => acc + Number(m.progress || 0), 0) / projMilestones.length)
          : p.status === 'completed'
            ? 100
            : p.status === 'active'
              ? 55
              : 25;
      const mapped = mapProjectToStage(p.status);
      items.push({
        id: `project-${p.id}`,
        entityId: Number(p.id),
        category: 'project',
        title: `${p.code ? `${p.code} · ` : ''}${p.title}`,
        subtitle: p.funderName ? `Proje · ${p.funderName}` : 'Kurumsal Proje',
        stage: mapped.stage,
        statusLabel: mapped.statusLabel,
        progressPct: avgProgress,
        unitId: uid,
        unitName: p.unitName || null,
        ownerName: null,
        dueDate: p.endDate || null,
        linkPath: '/projects',
      });
    }

    for (const t of tasks) {
      const uid = t.unitId !== null ? Number(t.unitId) : null;
      if (
        !canAccessTask(authz, {
          unitId: uid,
          creatorId: Number(t.creatorId),
          assigneeId: t.assigneeId !== null ? Number(t.assigneeId) : null,
          isCrossUnit: Boolean(t.isCrossUnit),
        })
      ) {
        continue;
      }
      const mapped = mapTaskToStage(t.status);
      items.push({
        id: `task-${t.id}`,
        entityId: Number(t.id),
        category: 'task',
        title: `${t.code} · ${t.title}`,
        subtitle: 'Görev',
        stage: mapped.stage,
        statusLabel: mapped.statusLabel,
        progressPct: mapped.progressPct,
        unitId: uid,
        unitName: t.unitName || null,
        ownerName: t.assigneeName || null,
        dueDate: t.dueDate || null,
        linkPath: '/tasks',
      });
    }

    for (const e of events) {
      const uid = e.unitId !== null ? Number(e.unitId) : null;
      if (!exec && uid !== null && !canAccessUnitWorkspace(authz, uid)) continue;
      const mapped = mapEventToStage(e.status);
      items.push({
        id: `event-${e.id}`,
        entityId: Number(e.id),
        category: 'event',
        title: e.title,
        subtitle: e.venue ? `Etkinlik · ${e.venue}` : 'Etkinlik & Konser',
        stage: mapped.stage,
        statusLabel: mapped.statusLabel,
        progressPct: mapped.progressPct,
        unitId: uid,
        unitName: e.unitName || null,
        ownerName: null,
        dueDate: e.eventDate || null,
        linkPath: '/events',
      });
    }

    for (const c of openCalls) {
      const mapped = mapOpenCallToStage(c.status);
      items.push({
        id: `call-${c.id}`,
        entityId: Number(c.id),
        category: 'open_call',
        title: c.title,
        subtitle: `Açık Çağrı · ${Number(c.submissionCount || 0)} başvuru`,
        stage: mapped.stage,
        statusLabel: mapped.statusLabel,
        progressPct: mapped.progressPct,
        unitId: c.unitId !== null ? Number(c.unitId) : null,
        unitName: c.unitName || 'Sanat Koordinatörlüğü',
        ownerName: null,
        dueDate: c.deadline || null,
        linkPath: '/units/sanat',
      });
    }

    // Aggregate HR pipeline stage summary ONLY (zero applicant PII: no names, emails, or notes)
    let hrPipelineSummary: { total: number; stages: Record<string, number> } | null = null;
    if (canAccessHrRecords(authz)) {
      const hrCounts = await dbClient.query<{ stage: string; c: number }>(
        'SELECT stage, COUNT(*) AS c FROM hr_applications GROUP BY stage',
      );
      const stages: Record<string, number> = {};
      let total = 0;
      for (const row of hrCounts) {
        const count = Number(row.c || 0);
        stages[row.stage] = count;
        total += count;
      }
      hrPipelineSummary = { total, stages };
    }

    const baseFiltered = items.filter((item) => {
      if (unitFilter && item.unitId !== unitFilter) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (searchQuery) {
        const hay = `${item.title} ${item.subtitle} ${item.unitName || ''} ${item.ownerName || ''}`.toLocaleLowerCase('tr-TR');
        if (!hay.includes(searchQuery)) return false;
      }
      return true;
    });

    const stageSummary: Record<CanonicalTimelineStage, number> = {
      hazirlik: 0,
      basvuru: 0,
      degerlendirme: 0,
      yurutme: 0,
      raporlama: 0,
    };
    for (const item of baseFiltered) {
      stageSummary[item.stage] += 1;
    }

    const filteredItems =
      stageFilter !== 'all' ? baseFiltered.filter((item) => item.stage === stageFilter) : baseFiltered;

    return res.json({
      stages: CANONICAL_TIMELINE_STAGES,
      stageSummary,
      items: filteredItems,
      totalCount: baseFiltered.length,
      hrPipelineSummary,
    });
  });

  return router;
}
