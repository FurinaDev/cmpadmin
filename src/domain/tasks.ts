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

export type PrimaryTaskBucket = 'todo' | 'in_progress' | 'completed';

export function mapTaskStatusToPrimaryBucket(status: string): PrimaryTaskBucket {
  if (status === 'completed' || status === 'cancelled') return 'completed';
  if (status === 'in_progress' || status === 'under_review') return 'in_progress';
  return 'todo';
}

export function computeWorkProgress(params: {
  milestones?: { progress?: number; status?: string }[];
  linkedTasks?: { status?: string }[];
}): { progressPct: number; completedCount: number; totalCount: number } {
  const milestones = params.milestones || [];
  const tasks = (params.linkedTasks || []).filter((t) => t.status !== 'cancelled');
  if (milestones.length === 0 && tasks.length === 0) {
    return { progressPct: 0, completedCount: 0, totalCount: 0 };
  }
  const mDone = milestones.filter((m) => m.status === 'completed').length;
  const tDone = tasks.filter((t) => t.status === 'completed').length;
  const totalCount = milestones.length + tasks.length;
  const completedCount = mDone + tDone;

  let weightedSum = 0;
  for (const m of milestones) {
    if (m.status === 'completed') weightedSum += 100;
    else weightedSum += Math.min(100, Math.max(0, Number(m.progress || 0)));
  }
  for (const t of tasks) {
    if (t.status === 'completed') weightedSum += 100;
    else if (t.status === 'in_progress' || t.status === 'under_review') weightedSum += 50;
  }

  return {
    progressPct: Math.round(weightedSum / totalCount),
    completedCount,
    totalCount,
  };
}

export function parseGoogleDriveFileId(rawUrl: string): string {
  const url = String(rawUrl || '').trim();
  if (!url) return '';
  const dMatch = url.match(/\/(?:d|folders)\/([a-zA-Z0-9_-]{12,})/);
  if (dMatch?.[1]) return dMatch[1];
  const idParam = url.match(/[?&]id=([a-zA-Z0-9_-]{12,})/);
  if (idParam?.[1]) return idParam[1];
  return '';
}

export function buildGoogleDrivePreviewUrl(rawUrl: string, fileId?: string): string {
  const cleanUrl = String(rawUrl || '').trim();
  const id = fileId || parseGoogleDriveFileId(cleanUrl);
  if (!id) return cleanUrl;
  if (cleanUrl.includes('docs.google.com/document/')) {
    return `https://docs.google.com/document/d/${id}/preview`;
  }
  if (cleanUrl.includes('docs.google.com/spreadsheets/')) {
    return `https://docs.google.com/spreadsheets/d/${id}/preview`;
  }
  if (cleanUrl.includes('docs.google.com/presentation/')) {
    return `https://docs.google.com/presentation/d/${id}/preview`;
  }
  return `https://drive.google.com/file/d/${id}/preview`;
}

