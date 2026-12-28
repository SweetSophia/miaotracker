import type { LabResult, SimulationResult } from '../domain/types';
import { labMarker } from '../domain/labMarkers';
import {
    interpolateConcentration_CPA,
    interpolateConcentration_E2,
    interpolateConcentration_T,
} from '../domain/simulation/interpolate';
import { clinicalUnit } from './clinicalUnit';
import { formatRecordSummary } from './recordDecimal';

const analytes = {
    estradiol: { unit: 'pg/mL', digits: 1, minSpan: 20, interpolate: interpolateConcentration_E2 },
    testosterone: { unit: 'ng/dL', digits: 0, minSpan: 100, interpolate: interpolateConcentration_T },
    cyproterone: { unit: 'ng/mL', digits: 1, minSpan: 1, interpolate: interpolateConcentration_CPA },
} as const;

// Keep stable 24-hour curves from stretching minor drift across the full widget
// height: the vertical axis spans at least 50% of the window midpoint (or the
// analyte's clinical floor from ResultChart, whichever is larger), centered at
// mid-height when the observed range is smaller.
const MIN_RELATIVE_SPAN = 0.5;

export const HORMONE_WIDGET_FORECAST_PAST_H = 24;
export const HORMONE_WIDGET_FORECAST_AHEAD_H = 72;
export const HORMONE_WIDGET_FORECAST_STEP_MS = 30 * 60_000;

export type WidgetAnalyte = keyof typeof analytes;
export type HormoneWidgetSource = WidgetAnalyte | 'estradiol-lab' | 'testosterone-lab';

export interface HormoneWidgetForecast {
    startMs: number;
    stepMs: number;
    values: number[];
    unit: string;
    digits: number;
    minSpan: number;
}

export interface HormoneWidgetReading {
    reading: string;
    asOf: number;
    series?: [number, number][];
    forecast?: HormoneWidgetForecast;
}

export function hormoneWidgetReading(analyte: WidgetAnalyte, value: number, locale: string): string | null {
    if (!Number.isFinite(value) || value <= 0) return null;
    const { unit, digits } = analytes[analyte];
    const reading = new Intl.NumberFormat(locale, {
        useGrouping: false,
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    }).format(value);
    return `${reading} ${unit}`;
}

export function hormoneWidgetLab(
    results: readonly LabResult[],
    analyte: 'estradiol' | 'testosterone',
    now: number,
    locale: string,
): HormoneWidgetReading | undefined {
    let latest: LabResult | undefined;
    for (const result of results) {
        const time = Math.round(result.timeH * 3_600_000);
        if (!Number.isSafeInteger(time) || time <= 0 || time > now) continue;
        if (!Number.isFinite(result.concValue) || result.concValue < 0) continue;
        if (labMarker(result) !== (analyte === 'testosterone' ? 'T' : 'E2')) continue;
        if (!latest || result.timeH > latest.timeH) latest = result;
    }
    if (!latest) return undefined;
    return {
        reading: `${formatRecordSummary(latest.concValue, locale)} ${clinicalUnit(latest.unit)}`,
        asOf: Math.round(latest.timeH * 3_600_000),
    };
}

function firstAtOrAfter(times: number[], time: number): number {
    let low = 0;
    let high = times.length;
    while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (times[mid] < time) low = mid + 1;
        else high = mid;
    }
    return low;
}

/** Normalized drawing points from the same historical curve as Overview. */
export function hormoneWidgetSeries(
    simulation: SimulationResult,
    analyte: WidgetAnalyte,
    asOf: number,
    calibrationFactor: (hour: number) => number,
): [number, number][] {
    const end = asOf / 3_600_000;
    const start = end - 24;
    if (end < simulation.timeH[0] || end > (simulation.timeH.at(-1) ?? -Infinity)) return [];
    const first = firstAtOrAfter(simulation.timeH, start);
    const past = firstAtOrAfter(simulation.timeH, end);
    const stride = Math.max(1, Math.ceil((past - first) / 96));
    const hours: number[] = [];
    for (let index = first; index < past; index += stride) hours.push(simulation.timeH[index]);
    hours.push(end);
    if (hours.length < 2) return [];
    const values = hours.map(hour => {
        const value = analytes[analyte].interpolate(simulation, hour) ?? NaN;
        return analyte === 'estradiol' ? value * calibrationFactor(hour) : value;
    });
    if (values.some(value => !Number.isFinite(value) || value < 0)) return [];
    const low = Math.min(...values);
    const high = Math.max(...values);
    const mid = (low + high) / 2;
    const actualSpan = high - low;
    const minSpan = Math.max(analytes[analyte].minSpan, mid * MIN_RELATIVE_SPAN);
    return hours.map((hour, index) => {
        const raw = actualSpan >= minSpan ? (values[index] - low) / actualSpan : 0.5 + (values[index] - mid) / minSpan;
        return [(hour - start) / 24, Math.min(1, Math.max(0, raw))];
    });
}

/**
 * Evaluate a calibrated analyte concentration at any timestamp inside
 * `simulation.timeH` while calling `calibrationFactor` strictly on exact
 * `simulation.timeH` knots (or `exactAsOfH`), matching Android's worker-backed
 * `screenModelView` lookup contract.
 */
function calibratedConcentrationAt(
    simulation: SimulationResult,
    analyte: WidgetAnalyte,
    hour: number,
    exactAsOfH: number,
    calibrationFactor: (hour: number) => number,
): number {
    const spec = analytes[analyte];
    if (analyte !== 'estradiol') {
        return spec.interpolate(simulation, hour) ?? NaN;
    }
    if (hour === exactAsOfH) {
        const value = spec.interpolate(simulation, hour) ?? NaN;
        return value * calibrationFactor(exactAsOfH);
    }
    const times = simulation.timeH;
    const hi = firstAtOrAfter(times, hour);
    if (hi < times.length && times[hi] === hour) {
        const value = spec.interpolate(simulation, times[hi]) ?? NaN;
        return value * calibrationFactor(times[hi]);
    }
    if (hi <= 0 || hi >= times.length) {
        const clamped = times[Math.min(times.length - 1, Math.max(0, hi))];
        const value = spec.interpolate(simulation, clamped) ?? NaN;
        return value * calibrationFactor(clamped);
    }
    const t0 = times[hi - 1];
    const t1 = times[hi];
    const v0 = (spec.interpolate(simulation, t0) ?? NaN) * calibrationFactor(t0);
    const v1 = (spec.interpolate(simulation, t1) ?? NaN) * calibrationFactor(t1);
    const span = t1 - t0;
    if (!(span > 0)) return v0;
    const frac = (hour - t0) / span;
    return v0 + frac * (v1 - v0);
}

/**
 * Compact deterministic concentration timeline spanning [-24h, +72h] around
 * `asOf` on a 30-minute grid so the native Android widget can keep interpolating
 * live estimates and sliding its 24-hour sparkline without launching the WebView.
 */
export function hormoneWidgetForecast(
    simulation: SimulationResult,
    analyte: WidgetAnalyte,
    asOf: number,
    calibrationFactor: (hour: number) => number,
): HormoneWidgetForecast | undefined {
    const asOfH = asOf / 3_600_000;
    const simStartH = simulation.timeH[0];
    const simEndH = simulation.timeH.at(-1) ?? -Infinity;
    if (!Number.isFinite(simStartH) || !Number.isFinite(simEndH) || asOfH < simStartH || asOfH > simEndH) {
        return undefined;
    }

    const stepH = HORMONE_WIDGET_FORECAST_STEP_MS / 3_600_000;
    const pastSteps = Math.round(HORMONE_WIDGET_FORECAST_PAST_H / stepH);
    const aheadSteps = Math.round(HORMONE_WIDGET_FORECAST_AHEAD_H / stepH);
    const minK = Math.max(-pastSteps, Math.ceil((simStartH - asOfH) / stepH));
    const maxK = Math.min(aheadSteps, Math.floor((simEndH - asOfH) / stepH));
    if (minK > 0 || maxK < 0 || maxK - minK < 1) return undefined;

    const spec = analytes[analyte];
    const scale = 10 ** Math.max(spec.digits + 1, 1);
    const values: number[] = [];
    for (let k = minK; k <= maxK; k++) {
        const hour = k === 0 ? asOfH : asOfH + k * stepH;
        const calibrated = calibratedConcentrationAt(simulation, analyte, hour, asOfH, calibrationFactor);
        if (!Number.isFinite(calibrated) || calibrated < 0) return undefined;
        values.push(Math.round(calibrated * scale) / scale);
    }
    if (values.length < 2) return undefined;
    const currentIndex = -minK;
    if (values[currentIndex] <= 0) return undefined;

    return {
        startMs: Math.round(asOf + minK * HORMONE_WIDGET_FORECAST_STEP_MS),
        stepMs: HORMONE_WIDGET_FORECAST_STEP_MS,
        values,
        unit: spec.unit,
        digits: spec.digits,
        minSpan: spec.minSpan,
    };
}
