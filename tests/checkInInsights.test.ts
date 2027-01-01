import { describe, expect, it } from 'vitest';
import { Ester, Route, type DoseEvent } from '../src/domain/types';
import type { DailyCheckIn, MoodLevel } from '../src/utils/checkIns';
import {
    computeCheckInInsights,
    formatInsightTagLabel,
    INSIGHTS_WINDOW_DAYS,
    MIN_INSIGHTS_CHECK_INS,
} from '../src/utils/checkInInsights';
import type { PlanItem } from '../src/utils/plan';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

// Pin a mid-month local noon timestamp so civil dates stay deterministic in any timezone.
const NOW_MS = new Date(2026, 6, 20, 12, 0, 0, 0).getTime();

function civilDateDaysAgo(daysAgo: number): { date: string; timeH: number } {
    const d = new Date(2026, 6, 20 - daysAgo, 12, 0, 0, 0);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { date, timeH: d.getTime() / HOUR_MS };
}

function makeCheckIn(
    daysAgo: number,
    mood: MoodLevel,
    opts?: { tags?: DailyCheckIn['tags']; customTags?: string[]; id?: string; updatedAt?: number },
): DailyCheckIn {
    const { date, timeH } = civilDateDaysAgo(daysAgo);
    return {
        id: opts?.id ?? `ci-${daysAgo}`,
        date,
        timeH,
        mood,
        tags: opts?.tags ?? [],
        customTags: opts?.customTags,
        updatedAt: opts?.updatedAt ?? NOW_MS - daysAgo * DAY_MS,
    };
}

describe('computeCheckInInsights', () => {
    it('returns null when there are no check-ins in the trailing 30 civil days', () => {
        expect(computeCheckInInsights([], [], [], 'transfem', NOW_MS)).toBeNull();

        const stale = [makeCheckIn(31, 4), makeCheckIn(40, 3)];
        expect(computeCheckInInsights(stale, [], [], 'transfem', NOW_MS)).toBeNull();
    });

    it('gates full insights behind 7 check-ins so small samples do not mislead', () => {
        const entries = [makeCheckIn(0, 4), makeCheckIn(2, 3), makeCheckIn(5, 5)];
        const result = computeCheckInInsights(entries, [], [], 'transfem', NOW_MS);
        expect(result).toEqual({
            ready: false,
            count: 3,
            required: MIN_INSIGHTS_CHECK_INS,
            windowDays: INSIGHTS_WINDOW_DAYS,
        });
    });

    it('computes 30-day distribution, timeline, and top tags across built-in and custom tags', () => {
        const entries: DailyCheckIn[] = [
            makeCheckIn(0, 4, { tags: ['calm', 'good_energy'], customTags: ['Morning walk'] }),
            makeCheckIn(1, 4, { tags: ['calm'], customTags: ['morning walk'] }),
            makeCheckIn(3, 5, { tags: ['good_energy'] }),
            makeCheckIn(6, 3, { tags: ['calm', 'headache'] }),
            makeCheckIn(9, 2, { tags: ['low_energy', 'headache'] }),
            makeCheckIn(12, 4, { tags: ['calm'] }),
            makeCheckIn(15, 1, { tags: ['low_energy', 'brain_fog'] }),
            makeCheckIn(35, 1, { tags: ['hot_flashes'] }), // outside 30-day window
        ];

        const result = computeCheckInInsights(entries, [], [], 'transfem', NOW_MS);
        expect(result?.ready).toBe(true);
        if (!result || !result.ready) return;

        expect(result.count).toBe(7);
        expect(result.dominantMood).toBe(4);
        expect(result.averageMood).toBe(3.3);
        expect(result.timeline).toHaveLength(30);
        expect(result.timeline[29]).toEqual({ date: civilDateDaysAgo(0).date, mood: 4 });
        expect(result.timeline[28]).toEqual({ date: civilDateDaysAgo(1).date, mood: 4 });
        expect(result.timeline[27]).toEqual({ date: civilDateDaysAgo(2).date, mood: null });

        expect(result.distribution.map(row => [row.mood, row.count])).toEqual([
            [5, 1],
            [4, 3],
            [3, 1],
            [2, 1],
            [1, 1],
        ]);

        // Top tags merge case-insensitive custom tags and ignore entries outside 30 days.
        expect(result.topTags.slice(0, 3)).toEqual([
            { kind: 'builtin', tag: 'calm', count: 4, share: 4 / 7 },
            { kind: 'builtin', tag: 'good_energy', count: 2, share: 2 / 7 },
            { kind: 'builtin', tag: 'headache', count: 2, share: 2 / 7 },
        ]);
        expect(result.topTags.some(stat => stat.tag === 'hot_flashes')).toBe(false);
        const walk = result.topTags.find(stat => stat.kind === 'custom');
        expect(walk?.count).toBe(2);
        expect(formatInsightTagLabel(walk!, key => key)).toBe('Morning walk');
        expect(formatInsightTagLabel(result.topTags[0], key => `T:${key}`)).toBe('T:checkIn.tag.calm');
    });

    it('detects a mood dip and clustering symptom near trough on a 5-day injection cycle', () => {
        const plan: PlanItem[] = [
            {
                id: 'ev-5d',
                route: Route.injection,
                ester: Ester.EV,
                doseMG: 4,
                extras: {},
                everyDays: 5,
                timesPerDay: 1,
            },
        ];
        // Injections on days ago: 20, 15, 10, 5, 0 (every 5 days = 120h; trough >= 90h = 3.75d).
        const events: DoseEvent[] = [20, 15, 10, 5, 0].map(daysAgo => ({
            id: `dose-${daysAgo}`,
            route: Route.injection,
            ester: Ester.EV,
            doseMG: 4,
            timeH: civilDateDaysAgo(daysAgo).timeH - 4, // 08:00 local
            extras: {},
        }));

        // Days 16, 11, 6, 1 are 4 days + 4h (100h) after preceding injection -> near_trough!
        // Days 18, 13, 8, 3 are 2 days + 4h (52h) after preceding injection -> mid_cycle!
        const entries: DailyCheckIn[] = [
            makeCheckIn(18, 5, { tags: ['good_energy'] }),
            makeCheckIn(16, 2, { tags: ['low_energy', 'headache'] }),
            makeCheckIn(13, 4, { tags: ['calm'] }),
            makeCheckIn(11, 2, { tags: ['low_energy'] }),
            makeCheckIn(8, 5, { tags: ['good_energy'] }),
            makeCheckIn(6, 2, { tags: ['low_energy'] }),
            makeCheckIn(3, 4, { tags: ['calm'] }),
            makeCheckIn(1, 3, { tags: ['low_energy'] }),
        ];

        const result = computeCheckInInsights(entries, events, plan, 'transfem', NOW_MS);
        expect(result?.ready).toBe(true);
        if (!result || !result.ready) return;

        expect(result.cycleComparison).not.toBeNull();
        expect(result.cycleComparison?.trend).toBe('lower_near_trough');
        expect(result.cycleComparison?.nearTroughCount).toBe(4);
        expect(result.cycleComparison?.earlierCount).toBe(4);
        expect(result.cycleComparison?.nearTroughAvg).toBe(2.3);
        expect(result.cycleComparison?.earlierAvg).toBe(4.5);
        expect(result.cycleComparison?.troughTag).toEqual({
            kind: 'builtin',
            tag: 'low_energy',
            count: 4,
            share: 1,
        });
    });

    it('reports steady cycle mood when difference is small and skips daily oral regimens', () => {
        const weeklyPlan: PlanItem[] = [
            {
                id: 'tc-7d',
                route: Route.injection,
                ester: Ester.TC,
                doseMG: 50,
                extras: {},
                everyDays: 7,
                timesPerDay: 1,
            },
        ];
        const tEvents: DoseEvent[] = [21, 14, 7, 0].map(daysAgo => ({
            id: `t-${daysAgo}`,
            route: Route.injection,
            ester: Ester.TC,
            doseMG: 50,
            timeH: civilDateDaysAgo(daysAgo).timeH - 4,
            extras: {},
        }));
        const steadyEntries: DailyCheckIn[] = [
            makeCheckIn(19, 4), // 2d after -> mid_cycle
            makeCheckIn(15, 4), // 6d after -> near_trough
            makeCheckIn(12, 4), // 2d after -> mid_cycle
            makeCheckIn(8, 4), // 6d after -> near_trough
            makeCheckIn(5, 4), // 2d after -> mid_cycle
            makeCheckIn(2, 4), // 5d after -> mid_cycle
            makeCheckIn(1, 4), // 6d after -> near_trough
        ];

        const steady = computeCheckInInsights(steadyEntries, tEvents, weeklyPlan, 'transmasc', NOW_MS);
        expect(steady?.ready).toBe(true);
        if (steady?.ready) {
            expect(steady.cycleComparison?.trend).toBe('steady');
            expect(steady.cycleComparison?.troughTag).toBeNull();
        }

        // Daily oral regimen (24h interval) does not fabricate multi-day cycle comparisons.
        const dailyPlan: PlanItem[] = [
            {
                id: 'oral-1d',
                route: Route.oral,
                ester: Ester.E2,
                doseMG: 2,
                extras: {},
                everyDays: 1,
                timesPerDay: 1,
            },
        ];
        const dailyEvents: DoseEvent[] = Array.from({ length: 10 }, (_, i) => ({
            id: `oral-${i}`,
            route: Route.oral,
            ester: Ester.E2,
            doseMG: 2,
            timeH: civilDateDaysAgo(i).timeH - 4,
            extras: {},
        }));
        const dailyResult = computeCheckInInsights(steadyEntries, dailyEvents, dailyPlan, 'transfem', NOW_MS);
        expect(dailyResult?.ready).toBe(true);
        if (dailyResult?.ready) {
            expect(dailyResult.cycleComparison).toBeNull();
        }
    });
});
