import type { TaskPriority, TaskRecord, TaskStatus } from './types.ts';

const TERMINAL_STATUSES = new Set<TaskStatus>(['completed', 'cancelled']);

export const KANBAN_STATUSES: TaskStatus[] = [
  'backlog',
  'planned',
  'in_progress',
  'under_review',
  'waiting',
  'blocked',
  'completed',
];

/**
 * Evaluates whether a task is overdue relative to referenceDateIso (YYYY-MM-DD in Europe/Istanbul).
 */
export function isTaskOverdue(
  task: Pick<TaskRecord, 'status' | 'dueDate'>,
  referenceDateIso: string = getIstanbulTodayIso(),
): boolean {
  if (!task.dueDate || TERMINAL_STATUSES.has(task.status)) {
    return false;
  }
  const dueDateOnly = task.dueDate.slice(0, 10);
  return dueDateOnly < referenceDateIso.slice(0, 10);
}

/**
 * Returns today's ISO date string (YYYY-MM-DD) in Europe/Istanbul timezone.
 */
export function getIstanbulTodayIso(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}

export interface UnitWorkloadSummary {
  unitId: number;
  unitName: string;
  unitSlug: string;
  openTasks: number;
  inProgressTasks: number;
  completedTasks: number;
  overdueTasks: number;
  criticalTasks: number;
  completionRate: number;
}

/**
 * Computes DB-traceable workload radar metrics per unit (Spec §20: no invented AI scores).
 */
export function computeUnitWorkloadMetrics(
  units: { id: number; name: string; slug: string; isActive: boolean }[],
  tasks: Pick<TaskRecord, 'unitId' | 'status' | 'priority' | 'dueDate'>[],
  referenceDateIso: string = getIstanbulTodayIso(),
): UnitWorkloadSummary[] {
  return units
    .filter((u) => u.isActive)
    .map((unit) => {
      const unitTasks = tasks.filter((t) => t.unitId === unit.id && t.status !== 'cancelled');
      const completedTasks = unitTasks.filter((t) => t.status === 'completed').length;
      const openTasks = unitTasks.filter((t) => t.status !== 'completed').length;
      const inProgressTasks = unitTasks.filter(
        (t) => t.status === 'in_progress' || t.status === 'under_review',
      ).length;
      const overdueTasks = unitTasks.filter((t) => isTaskOverdue(t, referenceDateIso)).length;
      const criticalTasks = unitTasks.filter(
        (t) => t.status !== 'completed' && (t.priority === 'critical' || t.priority === 'high'),
      ).length;

      const total = unitTasks.length;
      const completionRate = total > 0 ? Math.round((completedTasks / total) * 100) : 0;

      return {
        unitId: unit.id,
        unitName: unit.name,
        unitSlug: unit.slug,
        openTasks,
        inProgressTasks,
        completedTasks,
        overdueTasks,
        criticalTasks,
        completionRate,
      };
    });
}

const PRIORITY_WEIGHT: Record<TaskPriority, number> = {
  critical: 4,
  high: 3,
  normal: 2,
  low: 1,
};

export function sortTasksByUrgency(tasks: TaskRecord[], referenceDateIso: string): TaskRecord[] {
  return [...tasks].sort((a, b) => {
    const aOver = isTaskOverdue(a, referenceDateIso) ? 1 : 0;
    const bOver = isTaskOverdue(b, referenceDateIso) ? 1 : 0;
    if (aOver !== bOver) return bOver - aOver;

    const pDiff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
    if (pDiff !== 0) return pDiff;

    if (a.dueDate && b.dueDate) {
      return a.dueDate.localeCompare(b.dueDate);
    }
    if (a.dueDate) return -1;
    if (b.dueDate) return 1;
    return b.id - a.id;
  });
}

/**
 * Generates unique institutional resolution reference codes: YK-YYYY-NNN
 */
export function buildResolutionRefCode(year: number, sequenceNumber: number): string {
  const padded = String(Math.max(1, sequenceNumber)).padStart(3, '0');
  return `YK-${year}-${padded}`;
}

/**
 * Generates unique institutional task codes: CMP-NNN
 */
export function buildTaskCode(sequenceNumber: number): string {
  return `CMP-${String(Math.max(1, sequenceNumber)).padStart(3, '0')}`;
}
