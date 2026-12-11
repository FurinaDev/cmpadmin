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

export function sanitizeLinkedinUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) return '';
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    const host = parsed.hostname.toLowerCase();
    if (host !== 'linkedin.com' && !host.endsWith('.linkedin.com')) return '';
    parsed.protocol = 'https:';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function formatWhatsAppUrl(rawPhone: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length < 10) return '';
  let normalized = digits;
  if (digits.length === 10 && digits.startsWith('5')) {
    normalized = `90${digits}`;
  } else if (digits.length === 11 && digits.startsWith('05')) {
    normalized = `90${digits.slice(1)}`;
  } else if (digits.startsWith('00')) {
    normalized = digits.slice(2);
  }
  return `https://wa.me/${normalized}`;
}

export const TASK_BUCKET_STYLES: Record<
  PrimaryTaskBucket,
  {
    label: string;
    dotClass: string;
    headerBg: string;
    headerBorder: string;
    headerText: string;
    badgeClass: string;
    cardAccent: string;
  }
> = {
  todo: {
    label: 'Yapılacak',
    dotClass: 'bg-indigo-500',
    headerBg: 'bg-indigo-50/75 dark:bg-indigo-950/35',
    headerBorder: 'border-indigo-200/80 dark:border-indigo-800/60',
    headerText: 'text-indigo-700 dark:text-indigo-300',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200/80 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/60',
    cardAccent: 'border-l-[3px] border-l-indigo-500',
  },
  in_progress: {
    label: 'Devam Ediyor',
    dotClass: 'bg-amber-500',
    headerBg: 'bg-amber-50/80 dark:bg-amber-950/30',
    headerBorder: 'border-amber-200/80 dark:border-amber-800/60',
    headerText: 'text-amber-700 dark:text-amber-300',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
    cardAccent: 'border-l-[3px] border-l-amber-500',
  },
  completed: {
    label: 'Tamamlandı',
    dotClass: 'bg-emerald-500',
    headerBg: 'bg-emerald-50/80 dark:bg-emerald-950/30',
    headerBorder: 'border-emerald-200/80 dark:border-emerald-800/60',
    headerText: 'text-emerald-700 dark:text-emerald-300',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
    cardAccent: 'border-l-[3px] border-l-emerald-500',
  },
};


