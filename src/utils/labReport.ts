import { labMarker, isModelMarker } from '../domain/labMarkers';
import { DoseEvent, LabResult, SimulationResult, labDoseContext, labInModelUnit, rawModelAtLab } from '../../logic';
import { hasDefaultHormoneDose } from '../domain/dispatch';
import { fill } from './regimenText';
import { formatRecordSummary } from './recordDecimal';
import { getLabTroughContext } from './labTiming';
import type { PlanItem } from './plan';

type T = (key: string) => string;

const trim1 = (n: number) => String(Number(n.toFixed(1)));

/** "5.2 小时", "3 天": how long before the draw, in hours up to two days, in days past that. */
export const sinceDoseLabel = (hours: number, t: T, locale?: string) =>
    fill(t(hours < 48 ? 'lab.hours' : 'lab.days'), {
        n: formatRecordSummary(trim1(hours < 48 ? hours : hours / 24), locale),
    });

/** Lab vs model in percent: +29 is the lab 29% above the model. */
export const labVsModelPct = (lab: number, model: number) => Math.round((lab / model - 1) * 100);

/** Identify draws with a reconstructed dose for their modeled hormone at or before the draw. */
export function reconstructedHormoneHistory(events: readonly DoseEvent[]): (lab: LabResult) => boolean {
    const first = { E2: Infinity, T: Infinity };
    for (const event of events) {
        if (!event.reconstructedBatchId) continue;
        if (hasDefaultHormoneDose(event, 'E2')) first.E2 = Math.min(first.E2, event.timeH);
        else if (hasDefaultHormoneDose(event, 'T')) first.T = Math.min(first.T, event.timeH);
    }
    return lab => {
        const marker = labMarker(lab);
        return isModelMarker(marker) && first[marker] <= lab.timeH;
    };
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const yesNo = (value: boolean) => (value ? 'yes' : 'no');
const localStamp = (timeH: number) => {
    const d = new Date(timeH * 3600000);
    const off = -d.getTimezoneOffset();
    const sign = off >= 0 ? '+' : '-';
    const oh = pad2(Math.floor(Math.abs(off) / 60));
    const om = pad2(Math.abs(off) % 60);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())} UTC${sign}${oh}:${om}`;
};

const ASSAY_TEXT = { lcms: 'LC-MS/MS', immuno: 'immunoassay', chemi: 'chemiluminescence' } as const;

/**
 * Every lab with what is needed to set it beside the model, one tab-separated
 * row each, in English whatever the app's language, so it pastes cleanly into
 * a spreadsheet or a GitHub issue and reads the same to whoever collects it
 * (issue #22 needs exactly these for sublingual). Only what the person
 * logged and what the app worked out from it: no account, no name.
 * The last two columns flag reconstructed timing and hormone history through the draw.
 * The history flag accompanies a raw comparison.
 */
export function labDetailsText(
    labs: LabResult[],
    events: DoseEvent[],
    sim: SimulationResult | null,
    plan: readonly PlanItem[] = [],
): string {
    const header = [
        'drawn',
        'hormone',
        'lab value',
        'lab unit',
        'assay',
        'last dose route',
        'last dose drug',
        'last dose mg',
        'sublingual hold min',
        'hours from dose to draw',
        'model before calibration',
        'model unit',
        'lab vs model',
        'last dose reconstructed',
        'reconstructed modeled dose at or before draw',
    ];
    const hasReconstructedHormoneHistory = reconstructedHormoneHistory(events);
    const rows = labs
        .slice()
        .sort((a, b) => a.timeH - b.timeH)
        .map(lab => {
            const marker = labMarker(lab);
            const isT = marker === 'T';
            const legacy = labDoseContext(lab, events);
            const trough = getLabTroughContext(lab, events, plan);
            const lastEvent = trough?.event ?? legacy?.event ?? null;
            const hoursBefore = trough ? trough.hoursSinceDose : (legacy?.hoursBefore ?? null);
            const holdMin = lastEvent && legacy?.event.id === lastEvent.id ? legacy.holdMin : null;
            const model = rawModelAtLab(sim, lab);
            const measured = labInModelUnit(lab);
            const pct = model != null && measured != null ? labVsModelPct(measured, model) : null;
            return [
                localStamp(lab.timeH),
                isT ? 'testosterone' : marker === 'E2' ? 'estradiol' : marker,
                String(lab.concValue),
                lab.unit,
                lab.assay ? ASSAY_TEXT[lab.assay] : 'not sure',
                lastEvent ? lastEvent.route : '',
                lastEvent ? lastEvent.ester : '',
                lastEvent ? String(lastEvent.doseMG) : '',
                holdMin != null ? String(holdMin) : '',
                hoursBefore != null ? trim1(hoursBefore) : '',
                model != null ? (isT ? String(Math.round(model)) : trim1(model)) : '',
                isT ? 'ng/dL' : marker === 'E2' ? 'pg/mL' : '',
                pct != null ? `${pct > 0 ? '+' : ''}${pct}%` : '',
                lastEvent ? yesNo(!!lastEvent.reconstructedBatchId) : '',
                model != null ? yesNo(hasReconstructedHormoneHistory(lab)) : '',
            ];
        });
    return [header, ...rows].map(r => r.join('\t')).join('\n');
}

/** Same timestamps alone are not evidence of a shared draw. Keep legacy
 * rows independent and separate any conflicting dates after a sync. */
export function groupLabDraws(labs: readonly LabResult[]) {
    const draws = new Map<string, LabResult[]>();
    for (const lab of labs) {
        const key = lab.drawId ? `draw:${lab.timeH}:${lab.drawId}` : `single:${lab.id}`;
        const rows = draws.get(key);
        if (rows) rows.push(lab);
        else draws.set(key, [lab]);
    }
    return [...draws.values()].sort((a, b) => b[0].timeH - a[0].timeH);
}
