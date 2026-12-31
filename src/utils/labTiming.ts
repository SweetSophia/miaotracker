import { Ester, ExtraKey, Route, type DoseEvent, type LabResult } from '../domain/types';
import { T_ESTERS, isEstradiolEster } from '../domain/constants';
import { isModelLab, labMarker } from '../domain/labMarkers';
import type { PlanItem } from './plan';
import {
    followingPlanDay,
    localPlanDay,
    matchesItem,
    nextPlanOccurrence,
    nextUntimedPlanDoseH,
    planAgenda,
    planClockSlotsBetween,
    planScheduleOn,
    type PlanScheduleRevision,
} from './planOccurrences';
import { hormoneOf, lapseH } from './regimen';

const HOUR_MS = 3_600_000;
const LAB_DOSE_LOOKBACK_H = 30 * 24;
const LONG_DEPOT_LOOKBACK_H = 120 * 24;
const MAX_PLAN_LOOKBACK_H = 180 * 24;
const CADENCE_LOOKBACK_H = 42 * 24;
const LONG_DEPOT_CADENCE_LOOKBACK_H = 240 * 24;

const isLongDepotDose = (event: Pick<DoseEvent, 'route' | 'ester'>): boolean =>
    (event.route === Route.injection || event.route === Route.sc) &&
    (event.ester === Ester.TU || event.ester === Ester.EU);

export type LabHormone = 'E2' | 'T';
export type LabTimingPhase = 'near_trough' | 'mid_cycle' | 'near_peak';

export interface LabTroughContext {
    hormone: LabHormone;
    event: DoseEvent;
    hoursSinceDose: number;
    /** Expected cycle length in hours from the matching plan, patch wear, or recent dose cadence. */
    intervalH: number | null;
    /** Relative cycle phase, or null when interval is unknown past peak or the dose is a pellet. */
    phase: LabTimingPhase | null;
}

export interface NextTroughWindow {
    hormone: LabHormone;
    item: PlanItem;
    nextDoseMs: number;
    hasClockTime: boolean;
    dueNow: boolean;
}

const matchesHormone = (event: DoseEvent, hormone: LabHormone): boolean =>
    hormone === 'T' ? T_ESTERS.has(event.ester) : isEstradiolEster(event.ester);

const rhythmIntervalH = (rhythm: Pick<PlanItem, 'everyDays' | 'timesPerDay'>): number | null => {
    if (!Number.isFinite(rhythm.everyDays) || rhythm.everyDays <= 0) return null;
    if (rhythm.everyDays > 1) return rhythm.everyDays * 24;
    if (!Number.isFinite(rhythm.timesPerDay) || rhythm.timesPerDay <= 0) return null;
    return 24 / rhythm.timesPerDay;
};

const median = (values: readonly number[]): number => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const minCadenceGapH = (route: Route): number => {
    if (route === Route.injection || route === Route.sc || route === Route.patchApply) return 24;
    return 4;
};

const lookbackForDoseH = (event: DoseEvent, plan: readonly PlanItem[]): number => {
    const matchingPlan = plan.find(item => item.route === event.route && item.ester === event.ester);
    if (matchingPlan) {
        const candidates = [
            rhythmIntervalH(matchingPlan),
            ...(matchingPlan.schedule ?? []).map(rhythmIntervalH),
        ].filter((value): value is number => value !== null);
        const maxInterval = candidates.length ? Math.max(...candidates) : 0;
        if (maxInterval > 0) {
            return Math.min(MAX_PLAN_LOOKBACK_H, Math.max(LAB_DOSE_LOOKBACK_H, maxInterval * 1.5));
        }
    }
    return isLongDepotDose(event) ? LONG_DEPOT_LOOKBACK_H : LAB_DOSE_LOOKBACK_H;
};

/**
 * Find the newest hormone-matching dose logged at or before `timeH` within its lookback window
 * (30 days by default, scaled up for long-interval depots like EU/TU or matching plans > 30 days).
 */
export function findLastHormoneDose(
    timeH: number,
    hormone: LabHormone,
    events: readonly DoseEvent[],
    plan: readonly PlanItem[] = [],
): DoseEvent | null {
    if (!Number.isFinite(timeH)) return null;
    let best: DoseEvent | null = null;
    for (const ev of events) {
        if (ev.route === Route.patchRemove) continue;
        if (!Number.isFinite(ev.timeH) || ev.timeH > timeH) continue;
        if (!matchesHormone(ev, hormone)) continue;
        if (timeH - ev.timeH > lookbackForDoseH(ev, plan)) continue;
        if (
            !best ||
            ev.timeH > best.timeH ||
            (ev.timeH === best.timeH &&
                ((ev.updatedAt ?? 0) > (best.updatedAt ?? 0) ||
                    ((ev.updatedAt ?? 0) === (best.updatedAt ?? 0) && ev.id > best.id)))
        ) {
            best = ev;
        }
    }
    return best;
}

/**
 * Determine the expected dosing interval (in hours) for a specific preceding dose.
 * Matches only the same route and ester so switching regimens later does not
 * misclassify historical draws taken under a different route or ester.
 */
export function expectedDoseIntervalH(
    event: DoseEvent,
    plan: readonly PlanItem[],
    events: readonly DoseEvent[],
): number | null {
    if (event.route === Route.pellet || event.route === Route.patchRemove) return null;

    const matchingPlan = plan.find(item => item.route === event.route && item.ester === event.ester);
    if (matchingPlan) {
        const hasSchedule = Array.isArray(matchingPlan.schedule) && matchingPlan.schedule.length > 0;
        const day = localPlanDay(Math.round(event.timeH * HOUR_MS));
        const activeRevision = hasSchedule ? planScheduleOn(matchingPlan.schedule, day) : undefined;
        if (activeRevision) {
            // For unevenly spaced multi-slot daily schedules (e.g. 08:00 and 16:00),
            // use the actual gap between the dose's matched slot and the next scheduled slot.
            if (activeRevision.everyDays <= 1 && activeRevision.clockTimes.length > 1 && matchingPlan.schedule) {
                const eventMs = Math.round(event.timeH * HOUR_MS);
                const slots = planClockSlotsBetween(
                    matchingPlan.schedule,
                    eventMs - 24 * HOUR_MS,
                    eventMs + 48 * HOUR_MS,
                );
                let nearestIdx = -1;
                let nearestOffset = Infinity;
                for (let i = 0; i < slots.length; i++) {
                    const offset = Math.abs(slots[i].ms - eventMs);
                    if (offset < nearestOffset) {
                        nearestOffset = offset;
                        nearestIdx = i;
                    }
                }
                if (nearestIdx >= 0 && nearestIdx + 1 < slots.length) {
                    const matchedDay = slots[nearestIdx].slot.slice(0, 10);
                    const nextSlotDay = slots[nearestIdx + 1].slot.slice(0, 10);
                    const spansUntimed =
                        nextSlotDay > matchedDay &&
                        Boolean(
                            interveningUntimedRevision(
                                matchingPlan.schedule,
                                followingPlanDay(matchedDay),
                                nextSlotDay,
                            ),
                        );
                    const prevGap = nearestIdx > 0 ? slots[nearestIdx].ms - slots[nearestIdx - 1].ms : Infinity;
                    const nextGap = slots[nearestIdx + 1].ms - slots[nearestIdx].ms;
                    const tolerance = Math.min(4 * HOUR_MS, Math.min(prevGap, nextGap) / 2);
                    // Allow small early entries (up to 1 h early) to match their intended slot without
                    // snapping mid-gap entries hours ahead to a future slot.
                    const maxEarlyMs = Math.min(HOUR_MS, tolerance);
                    const diffMs = eventMs - slots[nearestIdx].ms;
                    const withinTolerance = diffMs >= 0 ? diffMs <= tolerance : -diffMs <= maxEarlyMs;
                    if (!spansUntimed && withinTolerance && nextGap > 0) {
                        return nextGap / HOUR_MS;
                    }
                }
            }
            const planned = rhythmIntervalH(activeRevision);
            if (planned !== null) return planned;
        } else if (!hasSchedule) {
            const planned = rhythmIntervalH(matchingPlan);
            if (planned !== null) return planned;
        }
        // A scheduled plan with no revision active on the dose day means the dose predates the plan;
        // fall through to patch wear or logged cadence instead of applying a later plan backward.
    }

    if (event.route === Route.patchApply) {
        const wearH = event.extras[ExtraKey.patchWearH];
        if (typeof wearH === 'number' && Number.isFinite(wearH) && wearH > 0) return wearH;
    }

    const longDepot = isLongDepotDose(event);
    const cadenceWindowH = longDepot ? LONG_DEPOT_CADENCE_LOOKBACK_H : CADENCE_LOOKBACK_H;
    const maxGapH = longDepot ? LONG_DEPOT_LOOKBACK_H : LAB_DOSE_LOOKBACK_H;
    const recentTimes = events
        .filter(
            ev =>
                ev.route === event.route &&
                ev.ester === event.ester &&
                Number.isFinite(ev.timeH) &&
                ev.timeH <= event.timeH &&
                event.timeH - ev.timeH <= cadenceWindowH,
        )
        .map(ev => ev.timeH)
        .sort((a, b) => a - b);

    const floorH = minCadenceGapH(event.route);
    const gaps: number[] = [];
    for (let i = 1; i < recentTimes.length; i++) {
        const gap = recentTimes[i] - recentTimes[i - 1];
        if (gap >= floorH && gap <= maxGapH) gaps.push(gap);
    }
    if (!gaps.length) return null;
    return median(gaps.slice(-4));
}

/** Classify elapsed time since a dose into near-peak, mid-cycle, or near-trough. */
export function classifyLabTimingPhase(
    route: Route,
    hoursSinceDose: number,
    intervalH: number | null,
): LabTimingPhase | null {
    if (!Number.isFinite(hoursSinceDose) || hoursSinceDose < 0) return null;
    if (route === Route.pellet || route === Route.patchRemove) return null;

    const validIntervalH = intervalH !== null && Number.isFinite(intervalH) && intervalH > 0 ? intervalH : null;

    let peakCutoffH: number;
    switch (route) {
        case Route.oral:
        case Route.sublingual:
        case Route.nasal:
            peakCutoffH = Math.min(4, validIntervalH !== null ? validIntervalH * 0.25 : 4);
            break;
        case Route.gel:
            peakCutoffH = Math.min(6, validIntervalH !== null ? validIntervalH * 0.25 : 6);
            break;
        case Route.patchApply:
            peakCutoffH = Math.min(12, validIntervalH !== null ? validIntervalH * 0.2 : 12);
            break;
        case Route.injection:
        case Route.sc:
            // Keep peak proportional across depot intervals (e.g. EV 5 d -> 36 h, EU 28 d -> 8.4 d),
            // capped at 14 d for ultra-long depots like TU (12 weeks).
            peakCutoffH = validIntervalH !== null ? Math.min(14 * 24, validIntervalH * 0.3) : 24;
            break;
        default:
            return null;
    }

    if (hoursSinceDose < peakCutoffH) return 'near_peak';
    if (validIntervalH === null) return null;
    // Do not label a draw taken long after a lapsed regimen as "near trough".
    if (hoursSinceDose > validIntervalH * 2) return null;
    if (hoursSinceDose >= validIntervalH * 0.75) return 'near_trough';
    return 'mid_cycle';
}

/** Compute dose timing and relative cycle phase for a blood draw timestamp and hormone. */
export function getLabTroughContextForTime(
    timeH: number,
    hormone: LabHormone,
    events: readonly DoseEvent[],
    plan: readonly PlanItem[],
): LabTroughContext | null {
    const event = findLastHormoneDose(timeH, hormone, events, plan);
    if (!event) return null;
    const hoursSinceDose = timeH - event.timeH;
    const intervalH = expectedDoseIntervalH(event, plan, events);
    const phase = classifyLabTimingPhase(event.route, hoursSinceDose, intervalH);
    return { hormone, event, hoursSinceDose, intervalH, phase };
}

/** Compute dose timing and relative cycle phase for a saved E2 or T lab record. */
export function getLabTroughContext(
    lab: LabResult,
    events: readonly DoseEvent[],
    plan: readonly PlanItem[],
): LabTroughContext | null {
    if (!isModelLab(lab)) return null;
    const hormone: LabHormone = labMarker(lab) === 'T' ? 'T' : 'E2';
    return getLabTroughContextForTime(lab.timeH, hormone, events, plan);
}

const interveningUntimedRevision = (
    schedule: readonly PlanScheduleRevision[],
    fromDay: string,
    beforeDay?: string,
): PlanScheduleRevision | undefined => {
    if (beforeDay !== undefined && fromDay >= beforeDay) return undefined;
    const startRev = planScheduleOn(schedule, fromDay);
    if (startRev && startRev.clockTimes.length === 0) return startRev;
    return schedule.find(
        rev =>
            rev.effectiveOn > fromDay &&
            (beforeDay === undefined || rev.effectiveOn < beforeDay) &&
            rev.clockTimes.length === 0,
    );
};

/**
 * Find the next upcoming scheduled dose for the active hormone from the user's
 * local medication plan so they can plan a trough blood draw right before it.
 */
export function getNextTroughWindow(
    hormone: LabHormone,
    plan: readonly PlanItem[],
    events: readonly DoseEvent[],
    nowMs: number,
): NextTroughWindow | null {
    if (!Number.isFinite(nowMs)) return null;
    const matchingItems = plan.filter(
        item => item.route !== Route.pellet && item.route !== Route.patchRemove && hormoneOf(item.ester) === hormone,
    );
    if (!matchingItems.length) return null;

    const today = localPlanDay(nowMs);
    const tomorrow = followingPlanDay(today);
    const nowH = nowMs / HOUR_MS;
    let best: NextTroughWindow | null = null;

    const consider = (candidate: NextTroughWindow) => {
        if (!Number.isFinite(candidate.nextDoseMs)) return;
        if (
            !best ||
            (candidate.dueNow && !best.dueNow) ||
            (candidate.dueNow === best.dueNow && candidate.nextDoseMs < best.nextDoseMs)
        ) {
            best = candidate;
        }
    };

    for (const item of matchingItems) {
        const activeToday = item.schedule?.length ? planScheduleOn(item.schedule, today) : undefined;
        let untimedRhythm: Pick<PlanItem, 'everyDays' | 'timesPerDay'> = activeToday ?? item;
        let projectingFutureUntimed = false;
        let hasUpcomingTimed = false;
        if (item.schedule?.length) {
            const agenda = planAgenda(item, events, nowMs);
            if (agenda) {
                const pendingToday = agenda.today
                    .filter(row => row.status === 'pending')
                    .map(row => ({
                        ms:
                            row.scheduledEvent && Number.isFinite(row.scheduledEvent.timeH)
                                ? Math.round(row.scheduledEvent.timeH * HOUR_MS)
                                : row.ms,
                    }))
                    .sort((a, b) => a.ms - b.ms);
                if (pendingToday.length) {
                    const dueSlot = pendingToday.find(entry => entry.ms <= nowMs) ?? pendingToday[0];
                    consider({
                        hormone,
                        item,
                        nextDoseMs: dueSlot.ms,
                        hasClockTime: true,
                        dueNow: dueSlot.ms <= nowMs,
                    });
                    continue;
                }
                const next = agenda.next ?? nextPlanOccurrence(item, tomorrow);
                if (next) {
                    hasUpcomingTimed = true;
                    consider({
                        hormone,
                        item,
                        nextDoseMs: next.ms,
                        hasClockTime: true,
                        dueNow: next.ms <= nowMs,
                    });
                    const untimedGap = interveningUntimedRevision(item.schedule, tomorrow, localPlanDay(next.ms));
                    if (!untimedGap) continue;
                    // An untimed revision sits between tomorrow and the later timed occurrence;
                    // compare its projected dose against the later timed occurrence.
                    untimedRhythm = untimedGap;
                    projectingFutureUntimed = true;
                } else {
                    // Today's timed slots are done and no later timed slot exists; find the upcoming untimed revision.
                    const futureUntimed = interveningUntimedRevision(item.schedule, tomorrow);
                    if (!futureUntimed) continue;
                    untimedRhythm = futureUntimed;
                    projectingFutureUntimed = true;
                }
            } else {
                // Today is untimed (or before the first schedule revision); a future timed revision may still follow.
                const upcomingTimed = nextPlanOccurrence(item, tomorrow);
                if (upcomingTimed) {
                    hasUpcomingTimed = true;
                    consider({
                        hormone,
                        item,
                        nextDoseMs: upcomingTimed.ms,
                        hasClockTime: true,
                        dueNow: upcomingTimed.ms <= nowMs,
                    });
                }
                if (!activeToday) {
                    const futureUntimed = item.schedule.find(
                        rev => rev.effectiveOn >= tomorrow && rev.clockTimes.length === 0,
                    );
                    if (!futureUntimed) continue;
                    untimedRhythm = futureUntimed;
                    projectingFutureUntimed = true;
                }
            }
        }

        const untimedIntervalH = rhythmIntervalH(untimedRhythm);
        if (untimedIntervalH === null) continue;
        // Consider future-logged matching doses on an untimed plan alongside rhythm projection
        // so an earlier pre-logged dose wins without letting a far-future entry hide a closer dose.
        const futureEvents = events
            .filter(ev => matchesItem(item, ev) && Number.isFinite(ev.timeH) && ev.timeH > nowH)
            .sort((a, b) => a.timeH - b.timeH);
        let hasPlannedFuture = false;
        for (const futureEvent of futureEvents) {
            const futureMs = Math.round(futureEvent.timeH * HOUR_MS);
            const futureDay = localPlanDay(futureMs);
            const futureRev = item.schedule?.length ? planScheduleOn(item.schedule, futureDay) : undefined;
            const validUntimedFuture = projectingFutureUntimed
                ? futureDay >= tomorrow && futureRev !== undefined && futureRev.clockTimes.length === 0
                : !futureRev || futureRev.clockTimes.length === 0;
            if (validUntimedFuture) {
                hasPlannedFuture = true;
                consider({
                    hormone,
                    item,
                    nextDoseMs: futureMs,
                    hasClockTime: true,
                    dueNow: false,
                });
                break;
            }
            if (hasUpcomingTimed && futureRev && futureRev.clockTimes.length > 0) {
                hasPlannedFuture = true;
            }
        }
        // Untimed day-based plan: project from the latest matching logged doses.
        const history = events
            .filter(ev => matchesItem(item, ev) && Number.isFinite(ev.timeH) && ev.timeH <= nowH)
            .sort((a, b) => b.timeH - a.timeH);
        const last = history[0];
        if (!last) continue;
        // Do not let an abandoned untimed plan emit months-old dueNow windows or hijack active plans.
        if (nowH - last.timeH > lapseH(untimedIntervalH)) continue;
        const prior = history[1];
        const nextH =
            untimedRhythm.everyDays <= 1 && untimedRhythm.timesPerDay > 1
                ? last.timeH + 24 / untimedRhythm.timesPerDay
                : nextUntimedPlanDoseH(untimedRhythm.everyDays, last.timeH, prior?.timeH);
        const nextDoseMs = Math.round(nextH * HOUR_MS);
        if (!Number.isFinite(nextDoseMs)) continue;
        // An overdue projection is superseded once the user has already logged a later dose.
        if (hasPlannedFuture && nextDoseMs <= nowMs) continue;
        if (item.schedule?.length) {
            const projectedDay = localPlanDay(nextDoseMs);
            const projectedRev = planScheduleOn(item.schedule, projectedDay);
            if (projectingFutureUntimed) {
                if (projectedDay < tomorrow || !projectedRev || projectedRev.clockTimes.length > 0) continue;
            } else if (projectedDay > today && projectedRev && projectedRev.clockTimes.length > 0) {
                continue;
            }
        }
        consider({
            hormone,
            item,
            nextDoseMs,
            hasClockTime: untimedRhythm.timesPerDay > 1,
            dueNow: nextDoseMs <= nowMs,
        });
    }

    return best;
}
