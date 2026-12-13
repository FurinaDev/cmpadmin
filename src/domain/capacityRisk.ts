/**
 * CMP OS v4.0.0 — Gerçek Birim Kapasite, İş Yükü ve Operasyonel Risk Motoru
 *
 * Kurumsal İlkeler:
 * - Asla uydurma yüzde veya gönüllü liderlik sıralaması üretmez.
 * - Birden fazla birimde görev alan kişinin haftalık kapasitesi birimler arasında
 *   orantılı bölünür (çift sayım yapılmaz).
 * - Atanmamış görevler birim iş yükü talebine dahil edilir, hiçbir gönüllüye yapay
 *   biçimde yazılmaz.
 * - Net kapasite verisi yoksa 0% değil `null` ("Veri yetersiz") döner.
 * - Operasyonel risk seviyesi kapasite yüzdesinden bağımsız sinyallerle değerlendirilir.
 */

export type AvailabilityStatus = 'available' | 'limited' | 'busy' | 'unavailable';

export type CapacityBand =
  | 'insufficient_data'
  | 'comfortable'
  | 'balanced'
  | 'high_load'
  | 'overloaded';

export type OperationalRiskLevel = 'normal' | 'attention' | 'high' | 'critical';

export interface CapacityUnitInput {
  id: number;
  slug: string;
  name: string;
}

export interface CapacityMemberInput {
  userId: number;
  unitIds: number[];
  weeklyHoursCapacity: number;
  availabilityStatus: AvailabilityStatus;
}

export interface CapacityTaskInput {
  id: number;
  unitId: number | null;
  assigneeId: number | null;
  status: string;
  priority: string;
  dueDate: string | null;
  estimatedHours?: number | null;
  isBlocked?: boolean;
}

export interface UnitCapacityRiskReport {
  unitId: number;
  unitSlug: string;
  unitName: string;
  windowDays: number;
  activeMemberCount: number;
  membersWithCapacityData: number;
  netUsableCapacityHours: number;
  estimatedActiveWorkloadHours: number;
  activeTaskCount: number;
  unassignedTaskCount: number;
  overdueTaskCount: number;
  approachingDeadlineCount: number;
  criticalTaskCount: number;
  blockedTaskCount: number;
  /** `null` when net usable capacity is 0 ("Veri yetersiz") — never fabricated */
  capacityUtilizationPct: number | null;
  capacityBand: CapacityBand;
  capacityLabel: string;
  riskLevel: OperationalRiskLevel;
  riskLabel: string;
  riskReasons: string[];
  dataNotes: string[];
}

export const DEFAULT_TASK_ESTIMATED_HOURS = 2;

const AVAILABILITY_MULTIPLIER: Record<AvailabilityStatus, number> = {
  available: 1.0,
  limited: 0.5,
  busy: 0.25,
  unavailable: 0.0,
};

const CLOSED_TASK_STATUSES = new Set(['done', 'completed', 'cancelled', 'archived']);

function parseIsoDay(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const [y, m, d] = trimmed.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function calculateUnitCapacityAndRisk(params: {
  units: CapacityUnitInput[];
  members: CapacityMemberInput[];
  tasks: CapacityTaskInput[];
  windowDays?: number;
  nowDate?: string;
}): UnitCapacityRiskReport[] {
  const windowDays =
    params.windowDays && params.windowDays >= 1 && params.windowDays <= 90
      ? Math.round(params.windowDays)
      : 14;
  const weeksFactor = windowDays / 7;
  const nowDayMs =
    parseIsoDay(params.nowDate) ??
    parseIsoDay(new Date().toISOString().slice(0, 10))!;
  const windowEndMs = nowDayMs + windowDays * 86_400_000;
  const approachingEndMs = nowDayMs + 3 * 86_400_000;

  // Deduplicate active unit IDs per member so proportional split is exact
  const memberCleanList = params.members.map((m) => {
    const uniqueUnits = Array.from(new Set(m.unitIds.filter((id) => Number.isFinite(id))));
    const rawHours = Number(m.weeklyHoursCapacity || 0);
    const safeHours = Number.isFinite(rawHours) && rawHours > 0 ? rawHours : 0;
    const status = (m.availabilityStatus in AVAILABILITY_MULTIPLIER
      ? m.availabilityStatus
      : 'available') as AvailabilityStatus;
    const multiplier = AVAILABILITY_MULTIPLIER[status];
    return {
      userId: m.userId,
      unitIds: uniqueUnits,
      effectiveWeeklyHours: safeHours * multiplier,
      hasCapacityData: safeHours > 0,
    };
  });

  return params.units.map((unit) => {
    let activeMemberCount = 0;
    let membersWithCapacityData = 0;
    let netUsableCapacityHours = 0;

    for (const member of memberCleanList) {
      if (!member.unitIds.includes(unit.id)) continue;
      activeMemberCount += 1;
      if (member.hasCapacityData) {
        membersWithCapacityData += 1;
        // Proportional split across all units the member belongs to (never double-counted)
        const sharePerUnit = member.effectiveWeeklyHours / member.unitIds.length;
        netUsableCapacityHours += sharePerUnit * weeksFactor;
      }
    }

    let estimatedActiveWorkloadHours = 0;
    let activeTaskCount = 0;
    let unassignedTaskCount = 0;
    let overdueTaskCount = 0;
    let approachingDeadlineCount = 0;
    let criticalTaskCount = 0;
    let blockedTaskCount = 0;
    let defaultedEstimateCount = 0;

    for (const task of params.tasks) {
      if (task.unitId !== unit.id) continue;
      const st = String(task.status || '').toLowerCase();
      if (CLOSED_TASK_STATUSES.has(st)) continue;

      const dueMs = parseIsoDay(task.dueDate);
      // Include tasks with no due date, overdue tasks, or tasks due within windowDays
      if (dueMs !== null && dueMs > windowEndMs) {
        continue;
      }

      activeTaskCount += 1;
      const rawEst = task.estimatedHours != null ? Number(task.estimatedHours) : NaN;
      if (Number.isFinite(rawEst) && rawEst > 0) {
        estimatedActiveWorkloadHours += rawEst;
      } else {
        estimatedActiveWorkloadHours += DEFAULT_TASK_ESTIMATED_HOURS;
        defaultedEstimateCount += 1;
      }

      if (task.assigneeId === null || task.assigneeId === undefined) {
        unassignedTaskCount += 1;
      }
      if (dueMs !== null && dueMs < nowDayMs) {
        overdueTaskCount += 1;
      } else if (dueMs !== null && dueMs <= approachingEndMs) {
        approachingDeadlineCount += 1;
      }

      const prio = String(task.priority || '').toLowerCase();
      if (prio === 'critical' || prio === 'urgent') {
        criticalTaskCount += 1;
      }
      if (task.isBlocked || st === 'blocked') {
        blockedTaskCount += 1;
      }
    }

    const roundedCapacity = round1(netUsableCapacityHours);
    const roundedWorkload = round1(estimatedActiveWorkloadHours);

    let capacityUtilizationPct: number | null = null;
    let capacityBand: CapacityBand = 'insufficient_data';
    let capacityLabel = 'Veri yetersiz';

    if (roundedCapacity > 0) {
      capacityUtilizationPct = round1((roundedWorkload / roundedCapacity) * 100);
      if (capacityUtilizationPct > 100) {
        capacityBand = 'overloaded';
        capacityLabel = 'Kapasite Aşımı';
      } else if (capacityUtilizationPct >= 85) {
        capacityBand = 'high_load';
        capacityLabel = 'Yüksek Yoğunluk';
      } else if (capacityUtilizationPct >= 50) {
        capacityBand = 'balanced';
        capacityLabel = 'Dengeli';
      } else {
        capacityBand = 'comfortable';
        capacityLabel = 'Uygun';
      }
    }

    // Independent Operational Risk Assessment
    const riskReasons: string[] = [];
    let riskScore = 0;

    if (overdueTaskCount >= 2) {
      riskScore += 3;
      riskReasons.push(`${overdueTaskCount} gecikmiş görev bulunuyor`);
    } else if (overdueTaskCount === 1) {
      riskScore += 2;
      riskReasons.push('1 gecikmiş görev bulunuyor');
    }

    if (blockedTaskCount > 0) {
      riskScore += blockedTaskCount >= 2 ? 3 : 2;
      riskReasons.push(`${blockedTaskCount} görev blokeli durumda`);
    }

    if (criticalTaskCount > 0 && (overdueTaskCount > 0 || approachingDeadlineCount > 0)) {
      riskScore += 2;
      riskReasons.push(`${criticalTaskCount} kritik öncelikli aktif iş var`);
    } else if (criticalTaskCount > 0) {
      riskScore += 1;
      riskReasons.push(`${criticalTaskCount} kritik öncelikli görev takipte`);
    }

    if (approachingDeadlineCount >= 2) {
      riskScore += 2;
      riskReasons.push(`Önümüzdeki 3 günde ${approachingDeadlineCount} teslim tarihi yaklaşıyor`);
    } else if (approachingDeadlineCount === 1) {
      riskScore += 1;
      riskReasons.push('Önümüzdeki 3 günde 1 yaklaşan teslim var');
    }

    if (unassignedTaskCount >= 2) {
      riskScore += 2;
      riskReasons.push(`${unassignedTaskCount} görev henüz atanmamış`);
    } else if (unassignedTaskCount === 1) {
      riskScore += 1;
      riskReasons.push('1 görev henüz atanmamış');
    }

    if (capacityUtilizationPct !== null && capacityUtilizationPct > 100) {
      riskScore += 2;
      riskReasons.push(`Tahmini iş yükü net kapasitenin üzerinde (%${capacityUtilizationPct})`);
    } else if (capacityUtilizationPct !== null && capacityUtilizationPct >= 85) {
      riskScore += 1;
      riskReasons.push(`Kapasite kullanımı yüksek (%${capacityUtilizationPct})`);
    }

    let riskLevel: OperationalRiskLevel = 'normal';
    let riskLabel = 'Normal';
    if (riskScore >= 5 || (overdueTaskCount >= 2 && blockedTaskCount >= 1)) {
      riskLevel = 'critical';
      riskLabel = 'Kritik';
    } else if (riskScore >= 3) {
      riskLevel = 'high';
      riskLabel = 'Yüksek Yoğunluk';
    } else if (riskScore >= 1) {
      riskLevel = 'attention';
      riskLabel = 'Dikkat';
    } else {
      riskReasons.push('Gecikmiş veya blokeli kritik bir risk sinyali tespit edilmedi');
    }

    const dataNotes: string[] = [];
    if (roundedCapacity === 0) {
      dataNotes.push('Birim üyelerinin haftalık saat kapasitesi girilmediği için kapasite yüzdesi hesaplanamadı.');
    }
    if (defaultedEstimateCount > 0) {
      dataNotes.push(
        `${defaultedEstimateCount} görevde süre tahmini bulunmadığı için varsayılan ${DEFAULT_TASK_ESTIMATED_HOURS} saat esas alındı.`,
      );
    }

    return {
      unitId: unit.id,
      unitSlug: unit.slug,
      unitName: unit.name,
      windowDays,
      activeMemberCount,
      membersWithCapacityData,
      netUsableCapacityHours: roundedCapacity,
      estimatedActiveWorkloadHours: roundedWorkload,
      activeTaskCount,
      unassignedTaskCount,
      overdueTaskCount,
      approachingDeadlineCount,
      criticalTaskCount,
      blockedTaskCount,
      capacityUtilizationPct,
      capacityBand,
      capacityLabel,
      riskLevel,
      riskLabel,
      riskReasons,
      dataNotes,
    };
  });
}
