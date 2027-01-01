import { describe, expect, it } from 'vitest';
import { Ester, Route, type DoseEvent } from '../src/domain/types';
import type { Regimen, Supply } from '../src/utils/regimen';
import { REFILL_REMINDER_MINUTE, refillReminderSupplyKey, scheduleRefillReminders } from '../src/utils/refillReminders';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

function civilDayOf(date: Date): number {
    const str = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return Date.parse(`${str}T00:00:00Z`) / DAY_MS;
}

function makeRegimen(overrides?: Partial<Regimen>): Regimen {
    return {
        key: 'injection|EV|4.000||||',
        route: Route.injection,
        ester: Ester.EV,
        doseMG: 4,
        extras: {},
        hormone: 'E2',
        intervalH: 96, // 4 mg every 4 days = 1 mg/day
        lastH: 0,
        nextH: 96,
        scheduledH: [],
        sinceH: 0,
        ...overrides,
    };
}

describe('refillReminderSupplyKey', () => {
    it('produces an opaque 64-hex hash that stays stable until recount or lead-time change', () => {
        const s1 = { id: 'supply-estradiol-vial', startedAt: 1_700_000_000_000 };
        const key1 = refillReminderSupplyKey('transfem', s1, 14);
        const keySame = refillReminderSupplyKey('transfem', { ...s1 }, 14);
        const keyRestocked = refillReminderSupplyKey('transfem', { ...s1, startedAt: s1.startedAt + 1_000 }, 14);
        const keyLeadChanged = refillReminderSupplyKey('transfem', s1, 7);
        const keyOtherMode = refillReminderSupplyKey('transmasc', s1, 14);

        expect(key1).toMatch(/^[0-9a-f]{64}$/);
        expect(key1).not.toContain('estradiol');
        expect(key1).toBe(keySame);
        expect(key1).not.toBe(keyRestocked);
        expect(key1).not.toBe(keyLeadChanged);
        expect(key1).not.toBe(keyOtherMode);
    });
});

describe('scheduleRefillReminders', () => {
    it('schedules a future morning reminder on the day stock enters the lead-time window', () => {
        const now = new Date(2026, 6, 10, 11, 0, 0, 0);
        const nowMs = now.getTime();
        const today = civilDayOf(now);

        // 30 mg on hand at 1 mg/day -> runs out in 30 days.
        // With 14-day lead time, reminder falls 16 days from today.
        const supply: Supply = {
            id: 'sup-vial',
            route: Route.injection,
            ester: Ester.EV,
            pack: { kind: 'bulk' },
            count: 30,
            startedAt: nowMs,
        };
        const rules = scheduleRefillReminders('transfem', [supply], [], [makeRegimen()], 14, nowMs);

        expect(rules).toHaveLength(1);
        expect(rules[0]).toEqual({
            supplyKey: refillReminderSupplyKey('transfem', supply, 14),
            remindDay: today + 16,
            minuteOfDay: REFILL_REMINDER_MINUTE,
        });
    });

    it('schedules already-low supplies for today 09:00 before 09:00, and tomorrow 09:00 after 09:00', () => {
        const earlyMorning = new Date(2026, 6, 10, 7, 30, 0, 0);
        const afternoon = new Date(2026, 6, 10, 14, 0, 0, 0);
        const today = civilDayOf(earlyMorning);

        // 5 mg left at 1 mg/day -> runs out in 5 days, already inside 14-day lead window.
        const lowSupply: Supply = {
            id: 'sup-low',
            route: Route.injection,
            ester: Ester.EV,
            pack: { kind: 'bulk' },
            count: 5,
            startedAt: earlyMorning.getTime() - DAY_MS,
        };

        const beforeNine = scheduleRefillReminders(
            'transfem',
            [lowSupply],
            [],
            [makeRegimen()],
            14,
            earlyMorning.getTime(),
        );
        expect(beforeNine).toHaveLength(1);
        expect(beforeNine[0].remindDay).toBe(today);
        expect(beforeNine[0].minuteOfDay).toBe(540);

        const afterNine = scheduleRefillReminders(
            'transfem',
            [lowSupply],
            [],
            [makeRegimen()],
            14,
            afternoon.getTime(),
        );
        expect(afterNine).toHaveLength(1);
        expect(afterNine[0].remindDay).toBe(today + 1);
    });

    it('ignores unused supplies and accounts for logged doses subtracted from remaining stock', () => {
        const now = new Date(2026, 6, 10, 10, 0, 0, 0);
        const nowMs = now.getTime();
        const today = civilDayOf(now);

        const unusedSupply: Supply = {
            id: 'sup-unused',
            route: Route.gel,
            ester: Ester.E2,
            pack: { kind: 'pump', mg: 1.25 },
            count: 10,
            startedAt: nowMs - DAY_MS,
        };
        const activeSupply: Supply = {
            id: 'sup-used',
            route: Route.injection,
            ester: Ester.EV,
            pack: { kind: 'bulk' },
            count: 24,
            startedAt: nowMs - 2 * DAY_MS,
        };
        // Logged 4 mg since startedAt -> 20 mg remaining at 1 mg/day -> 20 days left -> 6 days until 14d lead time.
        const events: DoseEvent[] = [
            {
                id: 'dose-1',
                route: Route.injection,
                ester: Ester.EV,
                doseMG: 4,
                timeH: (nowMs - DAY_MS) / HOUR_MS,
                extras: {},
            },
        ];

        const rules = scheduleRefillReminders(
            'transfem',
            [unusedSupply, activeSupply],
            events,
            [makeRegimen()],
            14,
            nowMs,
        );
        expect(rules).toHaveLength(1);
        expect(rules[0].supplyKey).toBe(refillReminderSupplyKey('transfem', activeSupply, 14));
        expect(rules[0].remindDay).toBe(today + 6);
    });

    it('counts the lead time in civil days across a DST transition', () => {
        const previousTz = process.env.TZ;
        process.env.TZ = 'America/New_York';
        try {
            // 00:30 on 25 October 2026 in New York (EDT). Fifteen 24-hour days later the
            // instant lands at 23:30 on 8 November (EST), because the clocks went back on 1 November.
            const now = new Date(2026, 9, 25, 0, 30, 0, 0);
            const today = civilDayOf(now);
            const supply: Supply = {
                id: 'sup-dst',
                route: Route.injection,
                ester: Ester.EV,
                pack: { kind: 'bulk' },
                count: 15, // 15 mg at 1 mg/day -> runs out on 8 November at 23:30 local.
                startedAt: now.getTime(),
            };

            const rules = scheduleRefillReminders('transfem', [supply], [], [makeRegimen()], 14, now.getTime());

            // 8 November minus 14 civil days is 25 October, so the supply is already due today.
            expect(rules).toHaveLength(1);
            expect(rules[0].remindDay).toBe(today);
        } finally {
            if (previousTz === undefined) delete process.env.TZ;
            else process.env.TZ = previousTz;
        }
    });

    it('ignores supplies whose run-out lands beyond the supported calendar range', () => {
        const now = new Date(2026, 6, 10, 10, 0, 0, 0);
        const astronomical: Supply = {
            id: 'sup-astronomical',
            route: Route.injection,
            ester: Ester.EV,
            pack: { kind: 'bulk' },
            count: 1e15, // 1e15 mg at 1 mg/day is far outside JavaScript's Date range.
            startedAt: now.getTime(),
        };

        expect(scheduleRefillReminders('transfem', [astronomical], [], [makeRegimen()], 14, now.getTime())).toEqual([]);
    });
});
