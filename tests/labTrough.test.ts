import { describe, expect, it } from 'vitest';
import { Ester, ExtraKey, Route, type DoseEvent, type LabResult } from '../logic';
import {
    classifyLabTimingPhase,
    expectedDoseIntervalH,
    findLastHormoneDose,
    getLabTroughContext,
    getLabTroughContextForTime,
    getNextTroughWindow,
} from '../src/utils/labTiming';
import { labDetailsText } from '../src/utils/labReport';
import type { PlanItem } from '../src/utils/plan';
import { NOW_H, dose, lab } from './helpers';

const HOUR_MS = 3_600_000;

const makePlan = (overrides: Partial<PlanItem>): PlanItem => ({
    id: 'plan-1',
    route: Route.injection,
    ester: Ester.EV,
    doseMG: 5,
    extras: {},
    everyDays: 5,
    timesPerDay: 1,
    ...overrides,
});

describe('classifyLabTimingPhase', () => {
    it('classifies injection draws across near-peak, mid-cycle, near-trough, and lapsed intervals', () => {
        // EV every 5 days (120 h): peak < 36 h, trough >= 90 h, lapsed > 240 h
        expect(classifyLabTimingPhase(Route.injection, 24, 120)).toBe('near_peak');
        expect(classifyLabTimingPhase(Route.injection, 60, 120)).toBe('mid_cycle');
        expect(classifyLabTimingPhase(Route.injection, 114, 120)).toBe('near_trough');
        expect(classifyLabTimingPhase(Route.injection, 120, 120)).toBe('near_trough');
        expect(classifyLabTimingPhase(Route.injection, 260, 120)).toBeNull();

        // TE/TC every 7 days (168 h): peak < 50.4 h, trough >= 126 h
        expect(classifyLabTimingPhase(Route.injection, 36, 168)).toBe('near_peak');
        expect(classifyLabTimingPhase(Route.injection, 84, 168)).toBe('mid_cycle');
        expect(classifyLabTimingPhase(Route.injection, 160, 168)).toBe('near_trough');
    });

    it('classifies oral, sublingual, gel, and patch draws accurately', () => {
        // Oral / sublingual twice daily (12 h): peak < 3 h, trough >= 9 h
        expect(classifyLabTimingPhase(Route.sublingual, 1.5, 12)).toBe('near_peak');
        expect(classifyLabTimingPhase(Route.sublingual, 6, 12)).toBe('mid_cycle');
        expect(classifyLabTimingPhase(Route.sublingual, 11, 12)).toBe('near_trough');
        expect(classifyLabTimingPhase(Route.oral, 30, 12)).toBeNull();

        // Gel once daily (24 h): peak < 6 h, trough >= 18 h
        expect(classifyLabTimingPhase(Route.gel, 3, 24)).toBe('near_peak');
        expect(classifyLabTimingPhase(Route.gel, 12, 24)).toBe('mid_cycle');
        expect(classifyLabTimingPhase(Route.gel, 22, 24)).toBe('near_trough');

        // Patch twice weekly (84 h): peak < 12 h, trough >= 63 h
        expect(classifyLabTimingPhase(Route.patchApply, 6, 84)).toBe('near_peak');
        expect(classifyLabTimingPhase(Route.patchApply, 36, 84)).toBe('mid_cycle');
        expect(classifyLabTimingPhase(Route.patchApply, 78, 84)).toBe('near_trough');
    });

    it('stays conservative for pellets, invalid intervals, and short-interval SC cycles', () => {
        expect(classifyLabTimingPhase(Route.pellet, 48, 2160)).toBeNull();
        expect(classifyLabTimingPhase(Route.oral, 2, null)).toBe('near_peak');
        expect(classifyLabTimingPhase(Route.oral, 18, null)).toBeNull();
        expect(classifyLabTimingPhase(Route.injection, 12, null)).toBe('near_peak');
        expect(classifyLabTimingPhase(Route.injection, 72, null)).toBeNull();

        // Non-finite or non-positive intervals fall back to unknown-interval handling.
        expect(classifyLabTimingPhase(Route.injection, 50, Number.POSITIVE_INFINITY)).toBeNull();
        expect(classifyLabTimingPhase(Route.oral, 1, Number.NaN)).toBe('near_peak');
        expect(classifyLabTimingPhase(Route.injection, 10, 0)).toBe('near_peak');
        expect(classifyLabTimingPhase(Route.injection, 10, -10)).toBe('near_peak');

        // Short-interval SC cycles (e.g. 6 h) keep peak cutoff proportional rather than clamping at 6 h.
        expect(classifyLabTimingPhase(Route.sc, 1, 6)).toBe('near_peak');
        expect(classifyLabTimingPhase(Route.sc, 3, 6)).toBe('mid_cycle');
        expect(classifyLabTimingPhase(Route.sc, 5.5, 6)).toBe('near_trough');

        // Long depots (e.g. EU 28 d = 672 h) stay proportional past 72 h (peak < 201.6 h / 8.4 d).
        expect(classifyLabTimingPhase(Route.injection, 96, 672)).toBe('near_peak');
        expect(classifyLabTimingPhase(Route.injection, 336, 672)).toBe('mid_cycle');
        expect(classifyLabTimingPhase(Route.injection, 600, 672)).toBe('near_trough');
    });
});

describe('expectedDoseIntervalH & getLabTroughContext', () => {
    it('uses the matching route plan interval and does not leak a different route plan onto older draws', () => {
        const injectionPlan = [makePlan({ route: Route.injection, ester: Ester.EV, everyDays: 7, timesPerDay: 1 })];
        const injDose = dose(Route.injection, Ester.EV, 5, NOW_H - 160);
        const oldOralDose = dose(Route.oral, Ester.E2, 2, NOW_H - 18);

        expect(expectedDoseIntervalH(injDose, injectionPlan, [injDose])).toBe(168);
        expect(getLabTroughContextForTime(NOW_H, 'E2', [injDose], injectionPlan)?.phase).toBe('near_trough');

        // An older oral draw without an oral plan or multi-dose oral cadence should NOT inherit 168 h.
        expect(expectedDoseIntervalH(oldOralDose, injectionPlan, [oldOralDose])).toBeNull();
        expect(getLabTroughContextForTime(NOW_H, 'E2', [oldOralDose], injectionPlan)?.phase).toBeNull();

        // Switching esters on the same route (e.g. EV 5 d -> EU 28 d) must not leak EU's 672 h onto EV draws.
        const euPlan = [makePlan({ route: Route.injection, ester: Ester.EU, everyDays: 28, timesPerDay: 1 })];
        const evShots = [
            dose(Route.injection, Ester.EV, 5, NOW_H - 234),
            dose(Route.injection, Ester.EV, 5, NOW_H - 114),
        ];
        expect(expectedDoseIntervalH(evShots[1], euPlan, evShots)).toBe(120);
        expect(getLabTroughContextForTime(NOW_H, 'E2', evShots, euPlan)?.phase).toBe('near_trough');
    });

    it('falls back to patch wear duration or recent dose cadence when no plan exists', () => {
        const patchDose = dose(Route.patchApply, Ester.E2, 0, NOW_H - 78, {
            [ExtraKey.releaseRateUGPerDay]: 100,
            [ExtraKey.patchWearH]: 84,
        });
        expect(expectedDoseIntervalH(patchDose, [], [patchDose])).toBe(84);
        expect(getLabTroughContext(lab(NOW_H, 120), [patchDose], [])?.phase).toBe('near_trough');

        // Infer 120 h cadence from logged EV shots without a plan.
        const shots = [
            dose(Route.injection, Ester.EV, 5, NOW_H - 354),
            dose(Route.injection, Ester.EV, 5, NOW_H - 234),
            dose(Route.injection, Ester.EV, 5, NOW_H - 114),
        ];
        expect(expectedDoseIntervalH(shots[2], [], shots)).toBe(120);
        expect(getLabTroughContext(lab(NOW_H, 160), shots, [])?.phase).toBe('near_trough');
    });

    it('supports >30-day long-acting depot injectables (e.g. 84-day TU) without relaxing standard-ester lookback', () => {
        const tuPlan = [
            makePlan({ route: Route.injection, ester: Ester.TU, doseMG: 1000, everyDays: 84, timesPerDay: 1 }),
        ];
        const tuDay80 = dose(Route.injection, Ester.TU, 1000, NOW_H - 80 * 24);
        const tuContext = getLabTroughContextForTime(NOW_H, 'T', [tuDay80], tuPlan);
        expect(tuContext?.intervalH).toBe(84 * 24);
        expect(tuContext?.phase).toBe('near_trough');

        // Past 1.5x interval (126 d) returns null even with an e84 plan.
        const tuLapsed = dose(Route.injection, Ester.TU, 1000, NOW_H - 170 * 24);
        expect(getLabTroughContextForTime(NOW_H, 'T', [tuLapsed], tuPlan)).toBeNull();

        // Cadence inference without a plan also recovers an 84-day TU interval.
        const tuSeries = [
            dose(Route.injection, Ester.TU, 1000, NOW_H - 164 * 24),
            dose(Route.injection, Ester.TU, 1000, NOW_H - 80 * 24),
        ];
        expect(expectedDoseIntervalH(tuSeries[1], [], tuSeries)).toBe(84 * 24);
        expect(getLabTroughContextForTime(NOW_H, 'T', tuSeries, [])?.phase).toBe('near_trough');

        // Standard weekly TE does NOT inherit TU's 126-day lookback even if a TU plan exists,
        // and standard lookback stays pinned at 30 days (29 d inside, 31 d outside).
        const oldTe = dose(Route.injection, Ester.TE, 50, NOW_H - 50 * 24);
        expect(getLabTroughContextForTime(NOW_H, 'T', [oldTe], tuPlan)).toBeNull();
        expect(findLastHormoneDose(NOW_H, 'E2', [dose(Route.injection, Ester.EV, 5, NOW_H - 29 * 24)])).not.toBeNull();
        expect(findLastHormoneDose(NOW_H, 'E2', [dose(Route.injection, Ester.EV, 5, NOW_H - 31 * 24)])).toBeNull();

        // Copy-details TSV shares the extended >30-day depot lookback when a matching plan is supplied.
        const tuLab: LabResult = { id: 'lab-tu-80', timeH: NOW_H, concValue: 350, unit: 'ng/dl', analyte: 'T' };
        const tsv = labDetailsText([tuLab], [tuDay80], null, tuPlan);
        const [, dataRow] = tsv.split('\n');
        const cols = dataRow.split('\t');
        expect(cols[5]).toBe(Route.injection);
        expect(cols[6]).toBe(Ester.TU);
        expect(cols[9]).toBe('1920');
    });

    it('ignores split doses below the route cadence floor and non-model lab markers', () => {
        const splitShots = [
            dose(Route.injection, Ester.EV, 2.5, NOW_H - 12),
            dose(Route.injection, Ester.EV, 2.5, NOW_H - 10),
        ];
        expect(expectedDoseIntervalH(splitShots[1], [], splitShots)).toBeNull();

        const shbgLab: LabResult = {
            id: 'shbg-1',
            timeH: NOW_H,
            concValue: 65,
            unit: 'nmol/l',
            analyte: 'SHBG',
        };
        expect(getLabTroughContext(shbgLab, splitShots, [])).toBeNull();
        expect(findLastHormoneDose(NOW_H, 'T', splitShots)).toBeNull();
    });

    it('uses the historical plan revision active on the dose day', () => {
        const doseDayMs = new Date(2026, 9, 10, 8, 0).getTime();
        const doseH = doseDayMs / HOUR_MS;
        const revisedPlan = [
            makePlan({
                everyDays: 7,
                timesPerDay: 1,
                schedule: [
                    {
                        effectiveOn: '2026-10-01',
                        firstDay: '2026-10-01',
                        everyDays: 5,
                        timesPerDay: 1,
                        clockTimes: ['08:00'],
                    },
                    {
                        effectiveOn: '2026-10-20',
                        firstDay: '2026-10-20',
                        everyDays: 7,
                        timesPerDay: 1,
                        clockTimes: ['08:00'],
                    },
                ],
            }),
        ];
        const octDose = dose(Route.injection, Ester.EV, 5, doseH);
        expect(expectedDoseIntervalH(octDose, revisedPlan, [octDose])).toBe(120);

        // A historical dose taken before the scheduled plan's earliest effectiveOn does NOT inherit the newer plan.
        const septDoseH = new Date(2026, 8, 15, 8, 0).getTime() / HOUR_MS;
        const septDose = dose(Route.injection, Ester.EV, 5, septDoseH);
        expect(expectedDoseIntervalH(septDose, revisedPlan, [septDose])).toBeNull();
    });

    it('uses actual scheduled slot gaps for unevenly spaced daily clock times', () => {
        const unevenOralPlan = [
            makePlan({
                route: Route.oral,
                ester: Ester.E2,
                doseMG: 2,
                everyDays: 1,
                timesPerDay: 2,
                schedule: [
                    {
                        effectiveOn: '2026-10-01',
                        firstDay: '2026-10-01',
                        everyDays: 1,
                        timesPerDay: 2,
                        clockTimes: ['08:00', '16:00'],
                    },
                ],
            }),
        ];
        // Morning dose at 08:00 -> next scheduled slot is 16:00 (8 h gap), so 15:45 is near trough.
        const morningH = new Date(2026, 9, 10, 8, 0).getTime() / HOUR_MS;
        const morningDose = dose(Route.oral, Ester.E2, 2, morningH);
        expect(expectedDoseIntervalH(morningDose, unevenOralPlan, [morningDose])).toBe(8);
        expect(getLabTroughContextForTime(morningH + 7.75, 'E2', [morningDose], unevenOralPlan)?.phase).toBe(
            'near_trough',
        );

        // Slightly early log (15 min before 08:00) still matches 08:00 -> 8 h gap,
        // while a mid-gap log 3 h before 16:00 (13:00) does not snap forward to 16:00 and falls back to 12 h.
        const earlyMorningH = new Date(2026, 9, 10, 7, 45).getTime() / HOUR_MS;
        expect(expectedDoseIntervalH(dose(Route.oral, Ester.E2, 2, earlyMorningH), unevenOralPlan, [])).toBe(8);
        const midGapH = new Date(2026, 9, 10, 13, 0).getTime() / HOUR_MS;
        expect(expectedDoseIntervalH(dose(Route.oral, Ester.E2, 2, midGapH), unevenOralPlan, [])).toBe(12);

        // Afternoon dose at 16:00 -> next scheduled slot is 08:00 next day (16 h gap), so 00:00 is mid-cycle and 07:30 is near trough.
        const afternoonH = new Date(2026, 9, 10, 16, 0).getTime() / HOUR_MS;
        const afternoonDose = dose(Route.oral, Ester.E2, 2, afternoonH);
        expect(expectedDoseIntervalH(afternoonDose, unevenOralPlan, [afternoonDose])).toBe(16);
        expect(getLabTroughContextForTime(afternoonH + 8, 'E2', [afternoonDose], unevenOralPlan)?.phase).toBe(
            'mid_cycle',
        );
        expect(getLabTroughContextForTime(afternoonH + 15.5, 'E2', [afternoonDose], unevenOralPlan)?.phase).toBe(
            'near_trough',
        );

        // A timed -> untimed -> timed transition must not measure across the intervening untimed day.
        const dailyWithUntimedGap = [
            makePlan({
                route: Route.oral,
                ester: Ester.E2,
                doseMG: 2,
                everyDays: 1,
                timesPerDay: 2,
                schedule: [
                    {
                        effectiveOn: '2026-10-10',
                        firstDay: '2026-10-10',
                        everyDays: 1,
                        timesPerDay: 2,
                        clockTimes: ['08:00', '16:00'],
                    },
                    {
                        effectiveOn: '2026-10-11',
                        firstDay: '2026-10-11',
                        everyDays: 1,
                        timesPerDay: 2,
                        clockTimes: [],
                    },
                    {
                        effectiveOn: '2026-10-12',
                        firstDay: '2026-10-12',
                        everyDays: 1,
                        timesPerDay: 2,
                        clockTimes: ['08:00', '16:00'],
                    },
                ],
            }),
        ];
        expect(expectedDoseIntervalH(afternoonDose, dailyWithUntimedGap, [afternoonDose])).toBe(12);

        // Simultaneous draw at the exact dose timestamp yields 0 h (near_peak) because lookup is inclusive.
        const exactDraw = getLabTroughContextForTime(afternoonH, 'E2', [afternoonDose], unevenOralPlan);
        expect(exactDraw?.hoursSinceDose).toBe(0);
        expect(exactDraw?.phase).toBe('near_peak');
    });
});

describe('getNextTroughWindow', () => {
    it('finds the next pending timed slot, marks due slots as dueNow, and advances after today is logged', () => {
        const planItem = makePlan({
            everyDays: 5,
            timesPerDay: 1,
            schedule: [
                {
                    effectiveOn: '2026-10-01',
                    firstDay: '2026-10-01',
                    everyDays: 5,
                    timesPerDay: 1,
                    clockTimes: ['08:00'],
                },
            ],
        });

        // 06:00 on 2026-10-06 (dose day at 08:00) -> upcoming slot today at 08:00
        const beforeSlotMs = new Date(2026, 9, 6, 6, 0).getTime();
        const upcoming = getNextTroughWindow('E2', [planItem], [], beforeSlotMs);
        expect(upcoming?.hasClockTime).toBe(true);
        expect(upcoming?.dueNow).toBe(false);
        expect(upcoming?.nextDoseMs).toBe(new Date(2026, 9, 6, 8, 0).getTime());

        // 09:30 on 2026-10-06 (slot still pending) -> dueNow = true
        const pastSlotMs = new Date(2026, 9, 6, 9, 30).getTime();
        const due = getNextTroughWindow('E2', [planItem], [], pastSlotMs);
        expect(due?.dueNow).toBe(true);
        expect(due?.nextDoseMs).toBe(new Date(2026, 9, 6, 8, 0).getTime());

        // Once 2026-10-06 dose is logged, window advances to 2026-10-11 08:00
        const loggedToday: DoseEvent[] = [
            { ...dose(Route.injection, Ester.EV, 5, new Date(2026, 9, 6, 8, 5).getTime() / HOUR_MS), id: 'd-oct6' },
        ];
        const nextCycle = getNextTroughWindow('E2', [planItem], loggedToday, pastSlotMs);
        expect(nextCycle?.dueNow).toBe(false);
        expect(nextCycle?.nextDoseMs).toBe(new Date(2026, 9, 11, 8, 0).getTime());

        // Pre-logged pending timed dose uses the recorded scheduledEvent timestamp (both earlier and later shifts,
        // and when ordering multiple pending slots).
        const preloggedEarlierMs = new Date(2026, 9, 6, 6, 0).getTime();
        const preloggedEarlier: DoseEvent[] = [
            { ...dose(Route.injection, Ester.EV, 5, preloggedEarlierMs / HOUR_MS), id: 'd-early' },
        ];
        const beforeEarly = getNextTroughWindow(
            'E2',
            [planItem],
            preloggedEarlier,
            new Date(2026, 9, 6, 5, 0).getTime(),
        );
        expect(beforeEarly?.dueNow).toBe(false);
        expect(beforeEarly?.nextDoseMs).toBe(preloggedEarlierMs);

        const preloggedLaterMs = new Date(2026, 9, 6, 10, 0).getTime();
        const preloggedLater: DoseEvent[] = [
            { ...dose(Route.injection, Ester.EV, 5, preloggedLaterMs / HOUR_MS), id: 'd-late' },
        ];
        const beforeLate = getNextTroughWindow('E2', [planItem], preloggedLater, new Date(2026, 9, 6, 9, 0).getTime());
        expect(beforeLate?.dueNow).toBe(false);
        expect(beforeLate?.nextDoseMs).toBe(preloggedLaterMs);

        const linkedMultiSlot = makePlan({
            route: Route.oral,
            ester: Ester.E2,
            doseMG: 2,
            everyDays: 1,
            timesPerDay: 2,
            schedule: [
                {
                    effectiveOn: '2026-10-01',
                    firstDay: '2026-10-01',
                    everyDays: 1,
                    timesPerDay: 2,
                    clockTimes: ['08:00', '16:00'],
                },
            ],
            outcomes: [{ slot: '2026-10-06T16:00', eventId: 'd-linked-early' }],
        });
        const linkedEarlyMs = new Date(2026, 9, 6, 7, 0).getTime();
        const linkedOrdered = getNextTroughWindow(
            'E2',
            [linkedMultiSlot],
            [{ ...dose(Route.oral, Ester.E2, 2, linkedEarlyMs / HOUR_MS), id: 'd-linked-early' }],
            new Date(2026, 9, 6, 5, 0).getTime(),
        );
        expect(linkedOrdered?.dueNow).toBe(false);
        expect(linkedOrdered?.nextDoseMs).toBe(linkedEarlyMs);

        // Switching a timed plan to untimed starting tomorrow after logging today's slot must NOT resurrect
        // today's already-logged 08:00 slot as dueNow; it projects the next untimed dose instead.
        const transitioning = makePlan({
            everyDays: 5,
            timesPerDay: 1,
            schedule: [
                {
                    effectiveOn: '2026-10-01',
                    firstDay: '2026-10-01',
                    everyDays: 5,
                    timesPerDay: 1,
                    clockTimes: ['08:00'],
                },
                {
                    effectiveOn: '2026-10-07',
                    firstDay: '2026-10-07',
                    everyDays: 5,
                    timesPerDay: 1,
                    clockTimes: [],
                },
            ],
        });
        const afterTransition = getNextTroughWindow('E2', [transitioning], loggedToday, pastSlotMs);
        expect(afterTransition?.dueNow).toBe(false);
        expect(afterTransition?.hasClockTime).toBe(false);
        expect(afterTransition?.nextDoseMs).toBe(new Date(2026, 9, 11, 8, 5).getTime());

        // Timed -> untimed -> timed sequence still picks the intervening untimed dose on Oct 11
        // instead of skipping ahead to the timed revision resuming on Oct 20.
        const timedUntimedTimed = makePlan({
            everyDays: 5,
            timesPerDay: 1,
            schedule: [
                {
                    effectiveOn: '2026-10-01',
                    firstDay: '2026-10-01',
                    everyDays: 5,
                    timesPerDay: 1,
                    clockTimes: ['08:00'],
                },
                {
                    effectiveOn: '2026-10-07',
                    firstDay: '2026-10-07',
                    everyDays: 5,
                    timesPerDay: 1,
                    clockTimes: [],
                },
                {
                    effectiveOn: '2026-10-20',
                    firstDay: '2026-10-20',
                    everyDays: 5,
                    timesPerDay: 1,
                    clockTimes: ['08:00'],
                },
            ],
        });
        const intervening = getNextTroughWindow('E2', [timedUntimedTimed], loggedToday, pastSlotMs);
        expect(intervening?.dueNow).toBe(false);
        expect(intervening?.hasClockTime).toBe(false);
        expect(intervening?.nextDoseMs).toBe(new Date(2026, 9, 11, 8, 5).getTime());

        expect(getNextTroughWindow('E2', [planItem], loggedToday, Number.NaN)).toBeNull();
    });

    it('projects untimed day-based plans from the latest logged dose and falls through when switched to untimed', () => {
        const lastMs = new Date(2026, 9, 1, 9, 0).getTime();
        const nowMs = new Date(2026, 9, 4, 12, 0).getTime();
        const untimed = makePlan({ everyDays: 7, timesPerDay: 1 });
        const events: DoseEvent[] = [{ ...dose(Route.injection, Ester.EV, 5, lastMs / HOUR_MS), id: 'ev-1' }];

        const window = getNextTroughWindow('E2', [untimed], events, nowMs);
        expect(window?.dueNow).toBe(false);
        expect(window?.hasClockTime).toBe(false);
        expect(window?.nextDoseMs).toBe(new Date(2026, 9, 8, 9, 0).getTime());

        // Pre-logged future dose on an untimed plan wins when earlier than the projected date,
        // while a far-future pre-logged dose does not hide a closer projected dose.
        const preloggedMs = new Date(2026, 9, 5, 9, 0).getTime();
        const withPrelogged = [
            ...events,
            { ...dose(Route.injection, Ester.EV, 5, preloggedMs / HOUR_MS), id: 'ev-fut' },
        ];
        const futureWindow = getNextTroughWindow('E2', [untimed], withPrelogged, nowMs);
        expect(futureWindow?.dueNow).toBe(false);
        expect(futureWindow?.hasClockTime).toBe(true);
        expect(futureWindow?.nextDoseMs).toBe(preloggedMs);

        const farFutureMs = new Date(2026, 9, 15, 9, 0).getTime();
        const withFarFuture = [
            ...events,
            { ...dose(Route.injection, Ester.EV, 5, farFutureMs / HOUR_MS), id: 'ev-far' },
        ];
        const closerProjected = getNextTroughWindow('E2', [untimed], withFarFuture, nowMs);
        expect(closerProjected?.dueNow).toBe(false);
        expect(closerProjected?.hasClockTime).toBe(false);
        expect(closerProjected?.nextDoseMs).toBe(new Date(2026, 9, 8, 9, 0).getTime());

        // An overdue projection yields to a dose the user already logged for later.
        const overdueNowMs = new Date(2026, 9, 9, 12, 0).getTime();
        const preloggedLaterMs = new Date(2026, 9, 10, 9, 0).getTime();
        const overdueWithFuture = [
            ...events,
            { ...dose(Route.injection, Ester.EV, 5, preloggedLaterMs / HOUR_MS), id: 'ev-later' },
        ];
        const supersededWindow = getNextTroughWindow('E2', [untimed], overdueWithFuture, overdueNowMs);
        expect(supersededWindow?.dueNow).toBe(false);
        expect(supersededWindow?.nextDoseMs).toBe(preloggedLaterMs);

        // Without any logged dose, an untimed plan does not fabricate a window.
        expect(getNextTroughWindow('E2', [untimed], [], nowMs)).toBeNull();

        // A plan switched back to untimed (`clockTimes: []`) also projects from logged history,
        // including when the projected untimed dose is already overdue on an active untimed day.
        const switchedUntimed = makePlan({
            everyDays: 7,
            timesPerDay: 1,
            schedule: [
                {
                    effectiveOn: '2026-09-20',
                    firstDay: '2026-09-20',
                    everyDays: 7,
                    timesPerDay: 1,
                    clockTimes: ['08:00'],
                },
                { effectiveOn: '2026-10-02', firstDay: '2026-10-02', everyDays: 7, timesPerDay: 1, clockTimes: [] },
            ],
        });
        expect(getNextTroughWindow('E2', [switchedUntimed], events, nowMs)?.nextDoseMs).toBe(
            new Date(2026, 9, 8, 9, 0).getTime(),
        );
        const overdueUntimedEvents: DoseEvent[] = [
            { ...dose(Route.injection, Ester.EV, 5, new Date(2026, 8, 29, 8, 0).getTime() / HOUR_MS), id: 'ev-sep29' },
        ];
        const overdueSwitched = makePlan({
            everyDays: 5,
            timesPerDay: 1,
            schedule: [
                {
                    effectiveOn: '2026-09-20',
                    firstDay: '2026-09-20',
                    everyDays: 5,
                    timesPerDay: 1,
                    clockTimes: ['08:00'],
                },
                { effectiveOn: '2026-10-05', firstDay: '2026-10-05', everyDays: 5, timesPerDay: 1, clockTimes: [] },
            ],
        });
        const overdueWindow = getNextTroughWindow(
            'E2',
            [overdueSwitched],
            overdueUntimedEvents,
            new Date(2026, 9, 6, 12, 0).getTime(),
        );
        expect(overdueWindow?.dueNow).toBe(true);
        expect(overdueWindow?.nextDoseMs).toBe(new Date(2026, 9, 4, 8, 0).getTime());

        // On a still-timed off-day with an old pre-schedule dose and a future timed -> untimed -> timed transition,
        // the old pre-schedule dose must not fabricate a past-due projection that beats the upcoming timed slot.
        const timedOffDayToFutureUntimed = makePlan({
            everyDays: 5,
            timesPerDay: 1,
            schedule: [
                {
                    effectiveOn: '2026-10-01',
                    firstDay: '2026-10-01',
                    everyDays: 5,
                    timesPerDay: 1,
                    clockTimes: ['08:00'],
                },
                { effectiveOn: '2026-10-07', firstDay: '2026-10-07', everyDays: 5, timesPerDay: 1, clockTimes: [] },
                {
                    effectiveOn: '2026-10-20',
                    firstDay: '2026-10-20',
                    everyDays: 5,
                    timesPerDay: 1,
                    clockTimes: ['08:00'],
                },
            ],
        });
        const preScheduleOldDose: DoseEvent[] = [
            { ...dose(Route.injection, Ester.EV, 5, new Date(2026, 8, 20, 8, 0).getTime() / HOUR_MS), id: 'ev-old' },
        ];
        // On Oct 2 (off-day under Oct 1 every-5-days timed schedule), next timed slot is Oct 6 08:00.
        const offDayWindow = getNextTroughWindow(
            'E2',
            [timedOffDayToFutureUntimed],
            preScheduleOldDose,
            new Date(2026, 9, 2, 12, 0).getTime(),
        );
        expect(offDayWindow?.dueNow).toBe(false);
        expect(offDayWindow?.nextDoseMs).toBe(new Date(2026, 9, 6, 8, 0).getTime());
    });

    it('supports patch plans and prioritizes due-now items across multiple matching plans', () => {
        const nowMs = new Date(2026, 9, 6, 9, 30).getTime();
        const untimedPatch = makePlan({
            id: 'patch-untimed',
            route: Route.patchApply,
            ester: Ester.E2,
            doseMG: 0,
            everyDays: 3.5,
            timesPerDay: 1,
        });
        const lastPatchMs = new Date(2026, 9, 4, 8, 0).getTime();
        const patchEvents: DoseEvent[] = [{ ...dose(Route.patchApply, Ester.E2, 0, lastPatchMs / HOUR_MS), id: 'p-1' }];
        const patchWindow = getNextTroughWindow('E2', [untimedPatch], patchEvents, nowMs);
        expect(patchWindow?.dueNow).toBe(false);
        expect(patchWindow?.nextDoseMs).toBe(new Date(2026, 9, 7, 20, 0).getTime());

        const timedPatch = makePlan({
            id: 'patch-timed',
            route: Route.patchApply,
            ester: Ester.E2,
            doseMG: 0,
            everyDays: 3.5,
            timesPerDay: 1,
            schedule: [
                {
                    effectiveOn: '2026-10-01',
                    firstDay: '2026-10-06',
                    everyDays: 3.5,
                    timesPerDay: 1,
                    clockTimes: ['08:00'],
                },
            ],
        });
        const upcomingOral = makePlan({
            id: 'oral-upcoming',
            route: Route.oral,
            ester: Ester.E2,
            doseMG: 2,
            everyDays: 1,
            timesPerDay: 1,
            schedule: [
                {
                    effectiveOn: '2026-10-01',
                    firstDay: '2026-10-01',
                    everyDays: 1,
                    timesPerDay: 1,
                    clockTimes: ['12:00'],
                },
            ],
        });
        const combined = getNextTroughWindow('E2', [upcomingOral, timedPatch], [], nowMs);
        expect(combined?.item.id).toBe('patch-timed');
        expect(combined?.dueNow).toBe(true);
        expect(combined?.nextDoseMs).toBe(new Date(2026, 9, 6, 8, 0).getTime());
    });

    it('uses the upcoming untimed revision rhythm, scans past invalid future logs, and ignores lapsed untimed plans', () => {
        // P2 #1: Multi-day timed revision (every 14 d) cut off by a later untimed revision (every 5 d, starting Oct 8).
        const cutOffTimedToUntimed = makePlan({
            id: 'cutoff-untimed',
            everyDays: 5,
            timesPerDay: 1,
            schedule: [
                {
                    effectiveOn: '2026-10-01',
                    firstDay: '2026-10-01',
                    everyDays: 14,
                    timesPerDay: 1,
                    clockTimes: ['08:00'],
                },
                {
                    effectiveOn: '2026-10-08',
                    firstDay: '2026-10-08',
                    everyDays: 5,
                    timesPerDay: 1,
                    clockTimes: [],
                },
            ],
        });
        const oct4Dose: DoseEvent[] = [
            { ...dose(Route.injection, Ester.EV, 5, new Date(2026, 9, 4, 8, 0).getTime() / HOUR_MS), id: 'ev-oct4' },
        ];
        const cutOffWindow = getNextTroughWindow(
            'E2',
            [cutOffTimedToUntimed],
            oct4Dose,
            new Date(2026, 9, 6, 10, 0).getTime(),
        );
        expect(cutOffWindow?.dueNow).toBe(false);
        expect(cutOffWindow?.nextDoseMs).toBe(new Date(2026, 9, 9, 8, 0).getTime());

        // P2 #2A: An extra future dose later today on a timed day must not mask a valid pre-logged untimed dose on Oct 9.
        const timedToUntimedTomorrow = makePlan({
            id: 'timed-to-untimed',
            everyDays: 5,
            timesPerDay: 1,
            schedule: [
                {
                    effectiveOn: '2026-10-01',
                    firstDay: '2026-10-01',
                    everyDays: 5,
                    timesPerDay: 1,
                    clockTimes: ['08:00'],
                },
                {
                    effectiveOn: '2026-10-07',
                    firstDay: '2026-10-07',
                    everyDays: 5,
                    timesPerDay: 1,
                    clockTimes: [],
                },
            ],
        });
        const multiFutureEvents: DoseEvent[] = [
            { ...dose(Route.injection, Ester.EV, 5, new Date(2026, 9, 6, 8, 5).getTime() / HOUR_MS), id: 'd-done' },
            { ...dose(Route.injection, Ester.EV, 5, new Date(2026, 9, 6, 18, 0).getTime() / HOUR_MS), id: 'd-extra' },
            { ...dose(Route.injection, Ester.EV, 5, new Date(2026, 9, 9, 9, 0).getTime() / HOUR_MS), id: 'd-oct9' },
        ];
        const scannedFuture = getNextTroughWindow(
            'E2',
            [timedToUntimedTomorrow],
            multiFutureEvents,
            new Date(2026, 9, 6, 10, 0).getTime(),
        );
        expect(scannedFuture?.dueNow).toBe(false);
        expect(scannedFuture?.hasClockTime).toBe(true);
        expect(scannedFuture?.nextDoseMs).toBe(new Date(2026, 9, 9, 9, 0).getTime());

        // P2 #2B: An overdue untimed projection yields when the user already pre-logged tomorrow's timed revision slot.
        const untimedToTimedTomorrow = makePlan({
            id: 'untimed-to-timed',
            everyDays: 5,
            timesPerDay: 1,
            schedule: [
                {
                    effectiveOn: '2026-09-20',
                    firstDay: '2026-09-20',
                    everyDays: 5,
                    timesPerDay: 1,
                    clockTimes: [],
                },
                {
                    effectiveOn: '2026-10-07',
                    firstDay: '2026-10-07',
                    everyDays: 5,
                    timesPerDay: 1,
                    clockTimes: ['08:00'],
                },
            ],
        });
        const preloggedTimedEvents: DoseEvent[] = [
            { ...dose(Route.injection, Ester.EV, 5, new Date(2026, 8, 29, 8, 0).getTime() / HOUR_MS), id: 'd-sep29' },
            { ...dose(Route.injection, Ester.EV, 5, new Date(2026, 9, 7, 8, 0).getTime() / HOUR_MS), id: 'd-oct7' },
        ];
        const yieldsToPreloggedTimed = getNextTroughWindow(
            'E2',
            [untimedToTimedTomorrow],
            preloggedTimedEvents,
            new Date(2026, 9, 6, 12, 0).getTime(),
        );
        expect(yieldsToPreloggedTimed?.dueNow).toBe(false);
        expect(yieldsToPreloggedTimed?.nextDoseMs).toBe(new Date(2026, 9, 7, 8, 0).getTime());

        // P2 #3: A 3-month-lapsed untimed oral plan must not emit an ancient dueNow window or hijack an active EV plan.
        const abandonedOral = makePlan({
            id: 'abandoned-oral',
            route: Route.oral,
            ester: Ester.E2,
            doseMG: 2,
            everyDays: 1,
            timesPerDay: 1,
        });
        const activeTimedEv = makePlan({
            id: 'active-ev',
            route: Route.injection,
            ester: Ester.EV,
            doseMG: 5,
            everyDays: 5,
            timesPerDay: 1,
            schedule: [
                {
                    effectiveOn: '2026-10-01',
                    firstDay: '2026-10-07',
                    everyDays: 5,
                    timesPerDay: 1,
                    clockTimes: ['08:00'],
                },
            ],
        });
        const lapsedEvents: DoseEvent[] = [
            { ...dose(Route.oral, Ester.E2, 2, new Date(2026, 6, 1, 8, 0).getTime() / HOUR_MS), id: 'oral-jul' },
        ];
        const activeWins = getNextTroughWindow(
            'E2',
            [abandonedOral, activeTimedEv],
            lapsedEvents,
            new Date(2026, 9, 6, 12, 0).getTime(),
        );
        expect(activeWins?.item.id).toBe('active-ev');
        expect(activeWins?.dueNow).toBe(false);
        expect(activeWins?.nextDoseMs).toBe(new Date(2026, 9, 7, 8, 0).getTime());
        expect(
            getNextTroughWindow('E2', [abandonedOral], lapsedEvents, new Date(2026, 9, 6, 12, 0).getTime()),
        ).toBeNull();
    });

    it('breaks equal-timestamp dose ties deterministically in findLastHormoneDose', () => {
        const tied: DoseEvent[] = [
            { ...dose(Route.injection, Ester.EV, 5, NOW_H - 12), id: 'a', updatedAt: 100 },
            { ...dose(Route.injection, Ester.EV, 6, NOW_H - 12), id: 'b', updatedAt: 100 },
            { ...dose(Route.injection, Ester.EV, 4, NOW_H - 12), id: 'c', updatedAt: 50 },
        ];
        expect(findLastHormoneDose(NOW_H, 'E2', tied)?.id).toBe('b');
        const newerStamp: DoseEvent[] = [
            { ...dose(Route.injection, Ester.EV, 5, NOW_H - 12), id: 'z', updatedAt: 100 },
            { ...dose(Route.injection, Ester.EV, 6, NOW_H - 12), id: 'a', updatedAt: 200 },
        ];
        expect(findLastHormoneDose(NOW_H, 'E2', newerStamp)?.id).toBe('a');
    });

    it('ignores non-matching hormones and pellet plans', () => {
        const nowMs = new Date(2026, 9, 6, 6, 0).getTime();
        const cpaPlan = makePlan({
            id: 'cpa',
            route: Route.oral,
            ester: Ester.CPA,
            doseMG: 12.5,
            everyDays: 1,
            timesPerDay: 1,
        });
        const pelletPlan = makePlan({ id: 'pellet', route: Route.pellet, ester: Ester.E2, everyDays: 90 });
        expect(getNextTroughWindow('E2', [cpaPlan, pelletPlan], [], nowMs)).toBeNull();
    });
});
