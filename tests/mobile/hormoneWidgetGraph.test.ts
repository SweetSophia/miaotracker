import { describe, expect, it } from 'vitest';
import { Ester, ExtraKey, Route, runSimulation } from '../../src/domain/engine';
import type { SimulationResult } from '../../src/domain/types';
import {
    HORMONE_WIDGET_FORECAST_AHEAD_H,
    HORMONE_WIDGET_FORECAST_PAST_H,
    HORMONE_WIDGET_FORECAST_STEP_MS,
    hormoneWidgetForecast,
    hormoneWidgetSeries,
} from '../../src/utils/hormoneWidget';

const simulation = {
    timeH: [0, 6, 12, 18, 30, 42],
    concPGmL_E2: [0, 10, 20, 30, 20, 90],
    concNGdL_T: [0, 100, 200, 300, 200, 900],
} as SimulationResult;
const asOf = 30 * 3_600_000;
// Mirrors HormoneWidgetGraph.FLAT_DELTA — TalkBack announces smaller net changes as equal.
const WIDGET_FLAT_DELTA = 0.04;

describe('Android hormone widget graph', () => {
    it('uses the same calibrated estradiol model samples over the 24 hours ending at the reading', () => {
        expect(hormoneWidgetSeries(simulation, 'estradiol', asOf, hour => (hour === 30 ? 2 : 1))).toEqual([
            [0, 0],
            [0.25, 1 / 3],
            [0.5, 2 / 3],
            [1, 1],
        ]);
    });

    it('keeps testosterone uncalibrated and leaves space before the first available sample', () => {
        const partial = { ...simulation, timeH: [18, 30], concNGdL_T: [400, 200] };
        expect(hormoneWidgetSeries(partial, 'testosterone', asOf, () => NaN)).toEqual([
            [0.5, 1],
            [1, 0],
        ]);
    });

    it('keeps stable estradiol plateaus nearly flat instead of stretching tiny drift to full height', () => {
        const steady = {
            ...simulation,
            timeH: [6, 12, 18, 24, 30],
            concPGmL_E2: [340, 339.6, 339.2, 338.8, 338.4],
        };
        const points = hormoneWidgetSeries(steady, 'estradiol', asOf, () => 1);
        expect(points).toHaveLength(5);
        expect(points[0][0]).toBe(0);
        expect(points.at(-1)![0]).toBe(1);
        for (const [, level] of points) {
            expect(level).toBeGreaterThan(0.49);
            expect(level).toBeLessThan(0.51);
        }
        expect(points[0][1]).toBeGreaterThan(points.at(-1)![1]);
    });

    it('applies analyte minimum floors so low-level washout and steady testosterone do not look steep', () => {
        const lowE2 = { ...simulation, timeH: [6, 30], concPGmL_E2: [5, 3] };
        const e2Points = hormoneWidgetSeries(lowE2, 'estradiol', asOf, () => 1);
        expect(e2Points[0][1]).toBeCloseTo(0.55, 10);
        expect(e2Points[1][1]).toBeCloseTo(0.45, 10);

        const steadyT = { ...simulation, timeH: [6, 30], concNGdL_T: [600, 590] };
        const tPoints = hormoneWidgetSeries(steadyT, 'testosterone', asOf, () => 1);
        expect(tPoints[0][1] - tPoints[1][1]).toBeLessThan(WIDGET_FLAT_DELTA);

        const modestDropT = { ...simulation, timeH: [6, 30], concNGdL_T: [300, 290] };
        const modestTPoints = hormoneWidgetSeries(modestDropT, 'testosterone', asOf, () => 1);
        expect(modestTPoints[0][1] - modestTPoints[1][1]).toBeGreaterThanOrEqual(WIDGET_FLAT_DELTA);

        const lowCpa = { ...simulation, timeH: [6, 30], concPGmL_CPA: [0.4, 0.2] };
        const cpaPoints = hormoneWidgetSeries(lowCpa, 'cyproterone', asOf, () => 1);
        expect(cpaPoints[0][1]).toBeCloseTo(0.6, 10);
        expect(cpaPoints[1][1]).toBeCloseTo(0.4, 10);
    });

    it('still uses the full plot height for large daily swings', () => {
        const spike = {
            ...simulation,
            timeH: [6, 12, 18, 24, 30],
            concPGmL_E2: [60, 450, 180, 90, 70],
        };
        const points = hormoneWidgetSeries(spike, 'estradiol', asOf, () => 1);
        expect(Math.min(...points.map(([, y]) => y))).toBe(0);
        expect(Math.max(...points.map(([, y]) => y))).toBe(1);
    });

    it('keeps a simulated steady-state estradiol patch flat across the last 24 hours', () => {
        const endH = 490_000;
        const patchSim = runSimulation(
            [
                {
                    id: 'patch-steady',
                    route: Route.patchApply,
                    ester: Ester.E2,
                    timeH: endH - 48,
                    doseMG: 0,
                    extras: { [ExtraKey.releaseRateUGPerDay]: 300, [ExtraKey.patchWearH]: 96 },
                },
            ],
            65,
        )!;
        const points = hormoneWidgetSeries(patchSim, 'estradiol', endH * 3_600_000, () => 1);
        expect(points.length).toBeGreaterThanOrEqual(2);
        for (const [, level] of points) {
            expect(level).toBeGreaterThan(0.49);
            expect(level).toBeLessThan(0.51);
        }
    });

    it('limits the number of launcher samples and draws a flat estimate at mid-height', () => {
        const timeH = Array.from({ length: 1_441 }, (_, index) => 6 + index / 60);
        const flat = { ...simulation, timeH, concPGmL_E2: timeH.map(() => 50) };
        const points = hormoneWidgetSeries(flat, 'estradiol', asOf, () => 1);
        expect(points.length).toBeLessThanOrEqual(97);
        expect(points[0]).toEqual([0, 0.5]);
        expect(points.at(-1)).toEqual([1, 0.5]);
    });

    it('builds a compact 30-minute forecast spanning [-24h, +72h] around asOf for native widget updates', () => {
        const endH = 490_000;
        const injSim = runSimulation(
            [
                {
                    id: 'inj-ev',
                    route: Route.injection,
                    ester: Ester.EV,
                    timeH: endH - 48,
                    doseMG: 4,
                    extras: {},
                },
            ],
            65,
        )!;
        const forecast = hormoneWidgetForecast(injSim, 'estradiol', endH * 3_600_000, () => 1.2);
        expect(forecast).toBeDefined();
        expect(forecast!.stepMs).toBe(HORMONE_WIDGET_FORECAST_STEP_MS);
        expect(forecast!.unit).toBe('pg/mL');
        expect(forecast!.digits).toBe(1);
        expect(forecast!.minSpan).toBe(20);
        expect(forecast!.startMs).toBe((endH - HORMONE_WIDGET_FORECAST_PAST_H) * 3_600_000);
        const expectedCount =
            ((HORMONE_WIDGET_FORECAST_PAST_H + HORMONE_WIDGET_FORECAST_AHEAD_H) * 3_600_000) /
                HORMONE_WIDGET_FORECAST_STEP_MS +
            1;
        expect(forecast!.values).toHaveLength(expectedCount);
        expect(forecast!.values.every(v => Number.isFinite(v) && v >= 0)).toBe(true);
        // Post-peak EV injection decays monotonically over the 72h ahead window
        const nowIdx = (HORMONE_WIDGET_FORECAST_PAST_H * 3_600_000) / HORMONE_WIDGET_FORECAST_STEP_MS;
        expect(forecast!.values[nowIdx]).toBeGreaterThan(forecast!.values.at(-1)!);
    });

    it('evaluates calibrationFactor strictly on simulation.timeH knots and asOf (matching Android screenModelView)', () => {
        const endH = 490_000.123;
        const injSim = runSimulation(
            [
                {
                    id: 'inj-ev-strict',
                    route: Route.injection,
                    ester: Ester.EV,
                    timeH: endH - 24,
                    doseMG: 4,
                    extras: {},
                },
            ],
            65,
        )!;
        const exactAsOfMs = Math.round(endH * 3_600_000);
        const allowed = new Set<number>([...injSim.timeH, exactAsOfMs / 3_600_000]);
        const strictFactor = (hour: number) => {
            if (!allowed.has(hour)) throw new Error('Model sample unavailable.');
            return 1.15;
        };
        const forecast = hormoneWidgetForecast(injSim, 'estradiol', exactAsOfMs, strictFactor);
        expect(forecast).toBeDefined();
        expect(forecast!.values.length).toBeGreaterThan(48);
    });

    it('returns undefined forecast when asOf is outside the simulation or current value is zero', () => {
        expect(hormoneWidgetForecast(simulation, 'estradiol', 999 * 3_600_000, () => 1)).toBeUndefined();
        const zeroAtNow = { ...simulation, concPGmL_E2: [10, 10, 10, 10, 0, 0] };
        expect(hormoneWidgetForecast(zeroAtNow, 'estradiol', asOf, () => 1)).toBeUndefined();
    });
});
