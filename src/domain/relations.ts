import type { AuthzContext } from './authorization.ts';
import { isExecutive, isUnitCoordinator } from './authorization.ts';
import type {
  JourneyCategory,
  JourneyDatePrecision,
  JourneyVisibility,
  RoadmapStatus,
} from './types.ts';

export const JOURNEY_CATEGORY_LABELS: Record<JourneyCategory, string> = {
  founding: 'Kuruluş ve Kurumsal Gelişmeler',
  event_concert: 'Etkinlikler ve Konserler',
  project: 'Projeler',
  artistic_production: 'Sanatsal Üretimler',
  new_unit: 'Yeni Birimlerin Kuruluşu',
  meeting_decision: 'Önemli Toplantılar ve Kararlar',
  collaboration: 'İş Birlikleri',
  milestone: 'Önemli Başarılar ve Dönüm Noktaları',
};

export const JOURNEY_VISIBILITY_LABELS: Record<JourneyVisibility, string> = {
  public_all: 'Tüm Kullanıcılar',
  internal_all: 'Tüm Kurumsal Ekip',
  board_and_coordinators: 'Yürütme Kurulu ve Koordinatörler',
  executives_only: 'Yalnızca Üst Yönetim',
};

export const JOURNEY_DATE_PRECISION_LABELS: Record<JourneyDatePrecision, string> = {
  day: 'Tam Tarih',
  month: 'Ay / Yıl',
  year: 'Yalnızca Yıl',
};

export const ROADMAP_STATUS_LABELS: Record<RoadmapStatus, string> = {
  planned: 'Planlandı',
  in_progress: 'Devam Ediyor',
  completed: 'Tamamlandı',
  deferred: 'Ertelendi',
  blocked: 'Engellendi',
};

export interface LegacyProjectCandidate {
  id: number;
  code: string;
  title: string;
}

export interface LegacyProjectMatchResult {
  status: 'empty' | 'matched' | 'unmatched' | 'ambiguous';
  matchedProjectId: number | null;
  candidateIds: number[];
  reason?: string;
}

function normalizeRelationKey(raw: string | null | undefined): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('tr-TR');
}

/**
 * Stage 2B Safe Legacy Task → Project Matcher:
 * Strictly avoids fuzzy LIKE / substring guessing.
 * Matches ONLY when normalized task.project_name equals a single project's exact code or exact title.
 * If 2+ projects match or 0 match, returns 'ambiguous' or 'unmatched' so callers can report rather than guess.
 */
export function matchLegacyTaskProject(
  legacyProjectName: string | null | undefined,
  projects: LegacyProjectCandidate[],
): LegacyProjectMatchResult {
  const key = normalizeRelationKey(legacyProjectName);
  if (!key) {
    return { status: 'empty', matchedProjectId: null, candidateIds: [] };
  }

  const byCode = projects.filter((p) => normalizeRelationKey(p.code) === key);
  if (byCode.length === 1) {
    return { status: 'matched', matchedProjectId: byCode[0].id, candidateIds: [byCode[0].id] };
  }
  if (byCode.length > 1) {
    return {
      status: 'ambiguous',
      matchedProjectId: null,
      candidateIds: byCode.map((p) => p.id),
      reason: 'Birden fazla proje aynı koda sahip; otomatik eşleştirme yapılmadı.',
    };
  }

  const byTitle = projects.filter((p) => normalizeRelationKey(p.title) === key);
  if (byTitle.length === 1) {
    return { status: 'matched', matchedProjectId: byTitle[0].id, candidateIds: [byTitle[0].id] };
  }
  if (byTitle.length > 1) {
    return {
      status: 'ambiguous',
      matchedProjectId: null,
      candidateIds: byTitle.map((p) => p.id),
      reason: 'Birden fazla proje aynı başlığa sahip; otomatik eşleştirme yapılmadı.',
    };
  }

  return {
    status: 'unmatched',
    matchedProjectId: null,
    candidateIds: [],
    reason: 'Tam kod veya tam başlık eşleşmesi bulunamadı; manuel inceleme gerekiyor.',
  };
}

/**
 * Validates optional document/link URL for CMP Journey records.
 * Accepts empty string, internal app paths starting with '/', or strict HTTPS URLs.
 */
export function isSafeJourneyDocumentUrl(raw: string | null | undefined): boolean {
  const value = String(raw || '').trim();
  if (!value) return true;
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Stage 3A — CMP'nin Yolculuğu View Access:
 * - Every internal team member (including Advisory Board & Ensemble members) can view
 *   institutional history records visible to them ('public_all', 'internal_all').
 * - 'board_and_coordinators' is restricted to GAD, SG, active Coordinators, and active appointed Executive Board members.
 * - 'executives_only' is restricted to GAD and SG.
 * - External collaborators can ONLY see 'public_all'.
 */
export function canViewJourneyEvent(ctx: AuthzContext, visibility: JourneyVisibility): boolean {
  if (isExecutive(ctx.actor)) return true;
  if (ctx.actor.globalRole === 'external_collaborator') {
    return visibility === 'public_all';
  }
  if (visibility === 'public_all' || visibility === 'internal_all') {
    return true;
  }
  if (visibility === 'board_and_coordinators') {
    const isCoord = ctx.snapshot.activeCoordinators.some((c) => c.userId === ctx.actor.id);
    const isBoardMember = (ctx.snapshot.executiveBoardMembers ?? []).some((m) => m.userId === ctx.actor.id);
    return isCoord || isBoardMember;
  }
  return false;
}

/**
 * Stage 3A — CMP'nin Yolculuğu Edit/Create/Archive Permission:
 * Strictly separated from read access:
 * - General Artistic Director & Secretary General
 * - Active Unit Coordinators (for curatorial/institutional updates)
 * Regular members, unit responsibles, advisory board, ensemble_only, and external collaborators are read-only.
 */
export function canManageJourneyEvents(ctx: AuthzContext): boolean {
  if (isExecutive(ctx.actor)) return true;
  if (ctx.actor.globalRole === 'advisory_board' || ctx.actor.globalRole === 'external_collaborator') {
    return false;
  }
  return ctx.snapshot.activeCoordinators.some((c) => c.userId === ctx.actor.id);
}

/**
 * Stage 3B — CMP OS Gelişim Yol Haritası Technical Details Access:
 * Technical implementation notes (migrations, endpoints, test suites) are exposed ONLY to
 * executives (GAD/SG) and active coordinators; regular members see clear non-technical progress.
 */
export function canViewRoadmapTechnicalDetails(ctx: AuthzContext): boolean {
  if (isExecutive(ctx.actor)) return true;
  if (ctx.actor.globalRole === 'advisory_board' || ctx.actor.globalRole === 'external_collaborator') {
    return false;
  }
  return ctx.snapshot.activeCoordinators.some((c) => c.userId === ctx.actor.id);
}

/**
 * Stage 3B — CMP OS Gelişim Yol Haritası Management Permission:
 * GAD, SG, or active BT/Yazılım Coordinator (if that unit exists and is assigned).
 */
export function canManageRoadmap(ctx: AuthzContext, btUnitId: number | null = null): boolean {
  if (isExecutive(ctx.actor)) return true;
  if (btUnitId !== null && isUnitCoordinator(ctx.actor.id, btUnitId, ctx.snapshot)) {
    return true;
  }
  return false;
}
