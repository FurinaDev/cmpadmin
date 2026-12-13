/**
 * Stage 7 Notification Preferences & Quiet Hours Policy Engine
 * Pure, deterministic helpers shared between Settings API, DB notification helper, and Automation Engine.
 */

export interface NotificationPreferences {
  tasks: boolean;
  mentions: boolean;
  announcements: boolean;
  approvals: boolean;
  automations: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: string; // HH:MM in Europe/Istanbul (UTC+3), e.g. '22:00'
  quietHoursEnd: string;   // HH:MM in Europe/Istanbul (UTC+3), e.g. '08:00'
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  tasks: true,
  mentions: true,
  announcements: true,
  approvals: true,
  automations: true,
  quietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '08:00',
};

const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function normalizeHHMM(value: unknown, fallback: string): string {
  if (typeof value === 'string' && HHMM_REGEX.test(value.trim())) {
    return value.trim();
  }
  return fallback;
}

export function parseNotificationPreferences(raw: unknown): NotificationPreferences {
  let obj: Record<string, unknown> = {};
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        obj = parsed as Record<string, unknown>;
      }
    } catch {
      obj = {};
    }
  } else if (raw && typeof raw === 'object') {
    obj = raw as Record<string, unknown>;
  }

  return {
    tasks: obj.tasks !== undefined ? Boolean(obj.tasks) : DEFAULT_NOTIFICATION_PREFS.tasks,
    mentions: obj.mentions !== undefined ? Boolean(obj.mentions) : DEFAULT_NOTIFICATION_PREFS.mentions,
    announcements: obj.announcements !== undefined ? Boolean(obj.announcements) : DEFAULT_NOTIFICATION_PREFS.announcements,
    approvals: obj.approvals !== undefined ? Boolean(obj.approvals) : DEFAULT_NOTIFICATION_PREFS.approvals,
    automations: obj.automations !== undefined ? Boolean(obj.automations) : DEFAULT_NOTIFICATION_PREFS.automations,
    quietHoursEnabled:
      obj.quietHoursEnabled !== undefined
        ? Boolean(obj.quietHoursEnabled)
        : DEFAULT_NOTIFICATION_PREFS.quietHoursEnabled,
    quietHoursStart: normalizeHHMM(obj.quietHoursStart, DEFAULT_NOTIFICATION_PREFS.quietHoursStart),
    quietHoursEnd: normalizeHHMM(obj.quietHoursEnd, DEFAULT_NOTIFICATION_PREFS.quietHoursEnd),
  };
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => Number(n));
  return h * 60 + m;
}

/**
 * Checks whether `nowDate` falls inside `[startHHMM, endHHMM)` in the given UTC offset (default UTC+3 Europe/Istanbul).
 * Handles overnight intervals such as 22:00 -> 08:00 as well as same-day intervals such as 13:00 -> 14:30.
 */
export function isWithinQuietHours(
  nowDate: Date,
  startHHMM: string,
  endHHMM: string,
  tzOffsetHours = 3,
): boolean {
  const start = normalizeHHMM(startHHMM, '22:00');
  const end = normalizeHHMM(endHHMM, '08:00');
  const startMin = parseMinutes(start);
  const endMin = parseMinutes(end);
  if (startMin === endMin) return false;

  const localMs = nowDate.getTime() + tzOffsetHours * 60 * 60 * 1000;
  const local = new Date(localMs);
  const nowMin = local.getUTCHours() * 60 + local.getUTCMinutes();

  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin;
  }
  // Overnight wrap (e.g. 22:00 .. 08:00)
  return nowMin >= startMin || nowMin < endMin;
}

export interface NotificationDeliveryDecision {
  allow: boolean;
  suppressedReason?: 'category_muted' | 'quiet_hours';
}

export function shouldDeliverNotification(input: {
  prefs: NotificationPreferences;
  category: string;
  isAutomated?: boolean;
  isUrgent?: boolean;
  nowDate?: Date;
}): NotificationDeliveryDecision {
  const { prefs, category, isAutomated = false, isUrgent = false, nowDate = new Date() } = input;
  const cat = (category || '').toLowerCase();

  // Check category preference (urgent critical alerts bypass non-system mutes only if explicitly flagged urgent)
  if (!isUrgent) {
    if ((cat === 'task' || cat === 'tasks') && !prefs.tasks) {
      return { allow: false, suppressedReason: 'category_muted' };
    }
    if ((cat === 'mention' || cat === 'mentions' || cat === 'connect') && !prefs.mentions) {
      return { allow: false, suppressedReason: 'category_muted' };
    }
    if ((cat === 'announcement' || cat === 'announcements') && !prefs.announcements) {
      return { allow: false, suppressedReason: 'category_muted' };
    }
    if ((cat === 'approval' || cat === 'approvals') && !prefs.approvals) {
      return { allow: false, suppressedReason: 'category_muted' };
    }
    if ((isAutomated || cat === 'automation' || cat === 'automations') && !prefs.automations) {
      return { allow: false, suppressedReason: 'category_muted' };
    }
  }

  // Quiet hours suppress non-urgent automated reminders to prevent off-hours alert fatigue
  if (
    isAutomated &&
    !isUrgent &&
    prefs.quietHoursEnabled &&
    isWithinQuietHours(nowDate, prefs.quietHoursStart, prefs.quietHoursEnd, 3)
  ) {
    return { allow: false, suppressedReason: 'quiet_hours' };
  }

  return { allow: true };
}
