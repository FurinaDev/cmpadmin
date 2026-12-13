import type { AuthzContext } from './authorization.ts';
import { hasUnitPermission, isAdvisoryBoard, isExecutive } from './authorization.ts';

export type CalendarTypeFilter =
  | 'all'
  | 'event'
  | 'meeting'
  | 'task'
  | 'comms_announcement'
  | 'rehearsal_call';

/**
 * Parses either a single `unitId` query value or comma-separated `unitIds` into a deduplicated positive integer array.
 */
export function parseUnitIdList(unitIdRaw: unknown, unitIdsRaw: unknown): number[] {
  const out = new Set<number>();
  const addVal = (raw: unknown) => {
    if (raw === undefined || raw === null || raw === '') return;
    for (const part of String(raw).split(',')) {
      const n = Number(part.trim());
      if (Number.isInteger(n) && n > 0) out.add(n);
    }
  };
  addVal(unitIdRaw);
  addVal(unitIdsRaw);
  return Array.from(out);
}

/**
 * Deduplicates aggregated calendar records by deterministic source ID so a single record
 * never appears twice across merged personal/unit/organization lenses.
 */
export function dedupeCalendarItems<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

/**
 * Returns all unit IDs where the actor is a coordinator, unit responsible, or member.
 */
export function getUserCalendarUnitIds(ctx: AuthzContext): number[] {
  const set = new Set<number>();
  for (const c of ctx.snapshot.activeCoordinators) {
    if (c.userId === ctx.actor.id) set.add(c.unitId);
  }
  for (const r of ctx.snapshot.activeResponsibles) {
    if (r.userId === ctx.actor.id) set.add(r.unitId);
  }
  for (const m of ctx.snapshot.memberships) {
    if (m.userId === ctx.actor.id) set.add(m.unitId);
  }
  return Array.from(set);
}

/**
 * Returns all unit IDs coordinated by the actor (supports Stage 1A multi-unit coordinators).
 */
export function getCoordinatedUnitIds(ctx: AuthzContext): number[] {
  return Array.from(
    new Set(
      ctx.snapshot.activeCoordinators
        .filter((c) => c.userId === ctx.actor.id)
        .map((c) => c.unitId),
    ),
  );
}

/**
 * Strict server-side calendar mutation permission check:
 * - Advisory Board and External Collaborators cannot create/edit operational calendar entries.
 * - 'executive' scope: GAD / SG only.
 * - 'organization' scope: GAD / SG or any active unit coordinator.
 * - 'unit' scope: GAD / SG or user with 'create_calendar' on that unit.
 * - 'personal' scope: any active internal non-advisory member.
 */
export function canCreateCalendarEntry(
  ctx: AuthzContext,
  scope: string,
  unitId: number | null,
): { allowed: boolean; reason?: string } {
  if (ctx.actor.globalRole === 'external_collaborator') {
    return { allowed: false, reason: 'Harici hesaplar takvim kaydı oluşturamaz.' };
  }
  if (isAdvisoryBoard(ctx.actor)) {
    return { allowed: false, reason: 'Bağımsız Danışma Kurulu hesapları takvim kaydı ekleyemez.' };
  }
  if (isExecutive(ctx.actor)) return { allowed: true };

  if (scope === 'executive') {
    return { allowed: false, reason: 'Yürütme Kurulu takvimine kayıt ekleme yetkiniz yok.' };
  }
  if (scope === 'personal') {
    return { allowed: true };
  }
  if (scope === 'unit') {
    if (!unitId) {
      return { allowed: false, reason: 'Birim takvimi için geçerli bir birim seçilmelidir.' };
    }
    if (hasUnitPermission(ctx, unitId, 'create_calendar')) {
      return { allowed: true };
    }
    return { allowed: false, reason: 'Bu birimin takvimine kayıt ekleme yetkiniz bulunmamaktadır.' };
  }
  if (scope === 'organization' || scope === 'project' || scope === 'ensemble') {
    const isCoord = ctx.snapshot.activeCoordinators.some((c) => c.userId === ctx.actor.id);
    if (isCoord) return { allowed: true };
    if (unitId && hasUnitPermission(ctx, unitId, 'create_calendar')) return { allowed: true };
    return {
      allowed: false,
      reason: 'Ortak kurumsal takvime kayıt eklemek için koordinatör veya yönetim yetkisi gereklidir.',
    };
  }
  return { allowed: false, reason: 'Geçersiz takvim kapsamı.' };
}

/**
 * Maps heterogeneous source types & categories into clean user-facing filter buckets.
 */
export function matchesCalendarTypeFilter(
  item: { sourceType: string; category: string },
  filter: CalendarTypeFilter,
): boolean {
  if (!filter || filter === 'all') return true;
  if (filter === 'event') {
    return (
      item.sourceType === 'event' ||
      item.category === 'concert' ||
      item.category === 'production' ||
      item.category === 'event'
    );
  }
  if (filter === 'meeting') {
    return item.sourceType === 'meeting' || item.category === 'meeting' || item.category === 'executive';
  }
  if (filter === 'task') {
    return item.sourceType === 'task' || item.category === 'task' || item.category === 'deadline';
  }
  if (filter === 'comms_announcement') {
    return (
      item.sourceType === 'announcement' ||
      item.sourceType === 'comms_content' ||
      item.category === 'announcement' ||
      item.category === 'comms_publish'
    );
  }
  if (filter === 'rehearsal_call') {
    return (
      item.sourceType === 'rehearsal' ||
      item.sourceType === 'open_call' ||
      item.category === 'rehearsal' ||
      item.category === 'open_call'
    );
  }
  return true;
}

/**
 * Stage 2D Safe Event-Date Shift Helper:
 * Computes shifted ISO due date (YYYY-MM-DD) for an event-linked task when the event date moves,
 * ONLY when the task's due date was NOT customized independently by a user (`!dueDateLocked`).
 * Preserves exact day delta between old and new event dates.
 */
export function computeShiftedEventTaskDueDate(params: {
  taskDueDate: string | null | undefined;
  dueDateLocked: boolean;
  oldEventDate: string;
  newEventDate: string;
}): string | null {
  if (params.dueDateLocked) return null;
  const oldIso = String(params.oldEventDate || '').slice(0, 10);
  const newIso = String(params.newEventDate || '').slice(0, 10);
  const taskIso = String(params.taskDueDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(oldIso) || !/^\d{4}-\d{2}-\d{2}$/.test(newIso)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(taskIso)) return null;
  if (oldIso === newIso) return null;

  const oldMs = Date.parse(`${oldIso}T12:00:00Z`);
  const newMs = Date.parse(`${newIso}T12:00:00Z`);
  const taskMs = Date.parse(`${taskIso}T12:00:00Z`);
  if (Number.isNaN(oldMs) || Number.isNaN(newMs) || Number.isNaN(taskMs)) return null;

  const deltaMs = newMs - oldMs;
  const shifted = new Date(taskMs + deltaMs);
  return shifted.toISOString().slice(0, 10);
}
