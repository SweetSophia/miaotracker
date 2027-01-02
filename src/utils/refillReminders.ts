import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import type { DoseEvent, HRTMode } from '../domain/types';
import type { RefillReminderRule } from '../platform/contracts/refillReminders';
import { localPlanDay } from './planOccurrences';
import { supplyStatus, type Regimen, type Supply } from './regimen';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MAX_HORIZON_DAYS = 3_650;
export const REFILL_REMINDER_MINUTE = 9 * 60;

const civilDay = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;

/**
 * Opaque episode identifier tied to one stock count and lead-time threshold.
 * Recounting or restocking updates `startedAt`, which produces a fresh key so
 * the next stock cycle can remind again without repeating during the same run-low window.
 */
export function refillReminderSupplyKey(
    mode: HRTMode,
    supply: Pick<Supply, 'id' | 'startedAt'>,
    leadDays: number,
): string {
    return bytesToHex(sha256(utf8ToBytes(JSON.stringify(['refill', mode, supply.id, supply.startedAt, leadDays]))));
}

/**
 * Compute opaque civil-day refill reminder rules for active supplies.
 * Supplies already at or inside the lead-time window schedule for the next 09:00
 * local morning (today if before 09:00, otherwise tomorrow) so enabling reminders
 * does not immediately interrupt the user while they are looking at Supplies.
 */
export function scheduleRefillReminders(
    mode: HRTMode,
    supplies: readonly Supply[],
    events: readonly DoseEvent[],
    regimens: readonly Regimen[],
    leadDays: number,
    nowMs: number,
): RefillReminderRule[] {
    if (!Number.isFinite(nowMs) || supplies.length === 0) return [];
    const safeLeadDays = Number.isFinite(leadDays) && leadDays > 0 ? Math.round(leadDays) : 14;
    const today = civilDay(localPlanDay(nowMs));
    const nowDate = new Date(nowMs);
    const nowMinute = nowDate.getHours() * 60 + nowDate.getMinutes();
    const nowH = nowMs / HOUR_MS;
    const byKey = new Map<string, RefillReminderRule>();

    for (const supply of supplies) {
        const status = supplyStatus(supply, events, regimens, nowH);
        if (status.dailyUse === null || status.runOutH === null || !Number.isFinite(status.runOutH)) continue;

        let remindDay: number;
        if (status.remaining <= 0) {
            remindDay = nowMinute < REFILL_REMINDER_MINUTE ? today : today + 1;
        } else {
            // Count the lead time in civil days from the run-out date. Subtracting 24-hour
            // instants instead moves the date by one across a DST transition near midnight.
            const runOutDay = civilDay(localPlanDay(status.runOutH * HOUR_MS));
            if (!Number.isFinite(runOutDay)) continue;
            const thresholdDay = runOutDay - safeLeadDays;
            if (thresholdDay > today + MAX_HORIZON_DAYS) continue;
            if (thresholdDay > today) {
                remindDay = thresholdDay;
            } else {
                remindDay = nowMinute < REFILL_REMINDER_MINUTE ? today : today + 1;
            }
        }

        const supplyKey = refillReminderSupplyKey(mode, supply, safeLeadDays);
        const existing = byKey.get(supplyKey);
        if (!existing || remindDay < existing.remindDay) {
            byKey.set(supplyKey, {
                supplyKey,
                remindDay,
                minuteOfDay: REFILL_REMINDER_MINUTE,
            });
        }
    }

    return [...byKey.values()].sort((a, b) => a.remindDay - b.remindDay || a.supplyKey.localeCompare(b.supplyKey));
}
