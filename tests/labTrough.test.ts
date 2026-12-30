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

        expect(expectedDoseIntervalH(injDose, 'E2', injectionPlan, [injDose])).toBe(168);
        expect(getLabTroughContextForTime(NOW_H, 'E2', [injDose], injectionPlan)?.phase).toBe('near_trough');

        // An older oral draw without an oral plan or multi-dose oral cadence should NOT inherit 168 h.
        expect(expectedDoseIntervalH(oldOralDose, 'E2', injectionPlan, [oldOralDose])).toBeNull();
        expect(getLabTroughContextForTime(NOW_H, 'E2', [oldOralDose], injectionPlan)?.phase).toBeNull();

        // Switching esters on the same route (e.g. EV 5 d -> EU 28 d) must not leak EU's 672 h onto EV draws.
        const euPlan = [makePlan({ route: Route.injection, ester: Ester.EU, everyDays: 28, timesPerDay: 1 })];
        const evShots = [
            dose(Route.injection, Ester.EV, 5, NOW_H - 234),
            dose(Route.injection, Ester.EV, 5, NOW_H - 114),
        ];
        expect(expectedDoseIntervalH(evShots[1], 'E2', euPlan, evShots)).toBe(120);
        expect(getLabTroughContextForTime(NOW_H, 'E2', evShots, euPlan)?.phase).toBe('near_trough');
    });

    it('falls back to patch wear duration or recent dose cadence when no plan exists', () => {
        const patchDose = dose(Route.patchApply, Ester.E2, 0, NOW_H - 78, {
            [ExtraKey.releaseRateUGPerDay]: 100,
            [ExtraKey.patchWearH]: 84,
        });
        expect(expectedDoseIntervalH(patchDose, 'E2', [], [patchDose])).toBe(84);
        expect(getLabTroughContext(lab(NOW_H, 120), [patchDose], [])?.phase).toBe('near_trough');

        // Infer 120 h cadence from logged EV shots without a plan.
        const shots = [
            dose(Route.injection, Ester.EV, 5, NOW_H - 354),
            dose(Route.injection, Ester.EV, 5, NOW_H - 234),
            dose(Route.injection, Ester.EV, 5, NOW_H - 114),
        ];
        expect(expectedDoseIntervalH(shots[2], 'E2', [], shots)).toBe(120);
        expect(getLabTroughContext(lab(NOW_H, 160), shots, [])?.phase).toBe('near_trough');
    });

    it('ignores split doses below the route cadence floor and non-model lab markers', () => {
        const splitShots = [
            dose(Route.injection, Ester.EV, 2.5, NOW_H - 12),
            dose(Route.injection, Ester.EV, 2.5, NOW_H - 10),
        ];
        expect(expectedDoseIntervalH(splitShots[1], 'E2', [], splitShots)).toBeNull();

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
        expect(expectedDoseIntervalH(octDose, 'E2', revisedPlan, [octDose])).toBe(120);

        // A historical dose taken before the scheduled plan's earliest effectiveOn does NOT inherit the newer plan.
        const septDoseH = new Date(2026, 8, 15, 8, 0).getTime() / HOUR_MS;
        const septDose = dose(Route.injection, Ester.EV, 5, septDoseH);
        expect(expectedDoseIntervalH(septDose, 'E2', revisedPlan, [septDose])).toBeNull();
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
        expect(expectedDoseIntervalH(morningDose, 'E2', unevenOralPlan, [morningDose])).toBe(8);
        expect(getLabTroughContextForTime(morningH + 7.75, 'E2', [morningDose], unevenOralPlan)?.phase).toBe(
            'near_trough',
        );

        // Afternoon dose at 16:00 -> next scheduled slot is 08:00 next day (16 h gap), so 00:00 is mid-cycle and 07:30 is near trough.
        const afternoonH = new Date(2026, 9, 10, 16, 0).getTime() / HOUR_MS;
        const afternoonDose = dose(Route.oral, Ester.E2, 2, afternoonH);
        expect(expectedDoseIntervalH(afternoonDose, 'E2', unevenOralPlan, [afternoonDose])).toBe(16);
        expect(getLabTroughContextForTime(afternoonH + 8, 'E2', [afternoonDose], unevenOralPlan)?.phase).toBe(
            'mid_cycle',
        );
        expect(getLabTroughContextForTime(afternoonH + 15.5, 'E2', [afternoonDose], unevenOralPlan)?.phase).toBe(
            'near_trough',
        );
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

        // Without any logged dose, an untimed plan does not fabricate a window.
        expect(getNextTroughWindow('E2', [untimed], [], nowMs)).toBeNull();

        // A plan switched back to untimed (`clockTimes: []`) also projects from logged history.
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
