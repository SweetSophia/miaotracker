import { labInModelUnit } from '../domain/labs';
import { labMarker, type LabMarker } from '../domain/labMarkers';
import type { LabResult } from '../domain/types';
import { clinicalUnit } from './clinicalUnit';

interface MeasuredSeries {
    unit: string;
    points: { timeH: number; value: number }[];
    omittedPoints: number;
}

/** Labs and PDF use the same axes. Only E2/T have conversion rules. Plot
 * other units separately even when two lab methods report the same marker. */
export function measuredSeries(labs: readonly LabResult[], marker: LabMarker): MeasuredSeries[] {
    const groups = new Map<string, MeasuredSeries>();
    for (const lab of labs) {
        if (labMarker(lab) !== marker) continue;
        const unit = marker === 'E2' ? 'pg/mL' : marker === 'T' ? 'ng/dL' : clinicalUnit(lab.unit);
        let series = groups.get(unit);
        if (!series) {
            series = { unit, points: [], omittedPoints: 0 };
            groups.set(unit, series);
        }
        const value = labInModelUnit(lab) ?? lab.concValue;
        // A conversion can overflow even when the original result is finite.
        if (Number.isFinite(value)) series.points.push({ timeH: lab.timeH, value });
        else series.omittedPoints++;
    }
    for (const series of groups.values()) series.points.sort((a, b) => a.timeH - b.timeH);
    return [...groups.values()];
}
