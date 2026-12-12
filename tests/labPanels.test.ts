import { describe, expect, it } from 'vitest';
import {
    getHormoneLevelAdvisory,
    labDoseContext,
    rawModelAtLab,
    labInModelUnit,
    type LabResult,
    type SimulationResult,
} from '../logic';
import { computeCalibrationPoints } from '../src/domain/calibration/types';
import { LAB_MARKERS, LAB_UNITS, labMarker, type LabMarker, type LabUnit } from '../src/domain/labMarkers';
import { exportToCSV } from '../src/services/export';
import { sanitizeImportedLabResults } from '../src/utils/backupState';
import { hormoneWidgetLab } from '../src/utils/hormoneWidget';
import { groupLabDraws, labDetailsText } from '../src/utils/labReport';
import { measuredSeries } from '../src/utils/labSeries';
import { splitLabResults } from '../src/utils/labPanelBackup';
import { normalizeSyncState, fingerprintState, mergeSyncStates } from '../src/utils/syncMerge';

const reading = (analyte: LabMarker, unit: LabUnit, concValue: number, timeH = 2): LabResult => ({
    id: analyte + timeH,
    drawId: 'panel',
    analyte,
    unit,
    concValue,
    timeH,
});

const panel = [
    reading('E2', 'pg/ml', 120),
    reading('T', 'nmol/l', 5),
    reading('P4', 'nmol/l', 10),
    reading('PRL', 'ng/ml', 11),
    reading('FSH', 'iu/l', 12),
    reading('LH', 'iu/l', 13),
    reading('SHBG', 'nmol/l', 41),
];

describe('lab panels', () => {
    it('preserves each marker/unit pair and recognizes historical results without guessing other measurements', () => {
        for (const marker of LAB_MARKERS)
            for (const unit of LAB_UNITS[marker]) {
                const lab = reading(marker, unit, 1.125);
                expect(sanitizeImportedLabResults([lab])[0]).toMatchObject(lab);
            }
        const old = { id: 'legacy', timeH: 2, concValue: 1.25 };
        const historical = ['pg/mL', 'pmol/l', 'ng/dl', 'nmol/l'].map(unit => ({ ...old, unit }));
        expect(sanitizeImportedLabResults(historical).map(labMarker)).toEqual(['E2', 'E2', 'T', 'T']);
        expect(sanitizeImportedLabResults([old])[0].unit).toBe('pmol/l');
        for (const identity of [
            { analyte: 'E2' },
            { analyte: 'SHBG' },
            { unit: 'ng/ml' },
            { analyte: 'unknown', unit: 'nmol/l' },
            { analyte: 'SHBG', unit: 'ng/dl' },
            { analyte: 'T', unit: 'miu/ml' },
            { unit: 'nmol/l', drawId: 'unlabeled' },
            { analyte: 'LH', unit: 'iu/l', drawId: ' ' },
        ])
            expect(() => sanitizeImportedLabResults([{ ...old, ...identity }])).toThrow();
    });

    it('groups only a shared draw at the same instant, keeping legacy and retimed records separate', () => {
        const old: LabResult = { id: 'old', timeH: 2, concValue: 10, unit: 'pg/ml' };
        const groups = groupLabDraws([...panel, old, { ...old, id: 'second' }, reading('SHBG', 'nmol/l', 50, 3)]);
        expect(groups.map(g => g.length)).toEqual([1, 7, 1, 1]);
        expect(groups[1]).toEqual(panel);
    });

    it('keeps additional measurements out of model comparisons, calibration, advisories and widgets', () => {
        const sim = { timeH: [1, 3], concPGmL_E2: [100, 100], concNGdL_T: [250, 250] } as SimulationResult;
        const extras = panel.slice(2);
        for (const lab of extras) {
            expect(labInModelUnit(lab)).toBeNull();
            expect(rawModelAtLab(sim, lab)).toBeNull();
            expect(labDoseContext(lab, [])).toBeNull();
        }
        expect(computeCalibrationPoints(sim, panel).map(p => p.id)).toEqual(['E22']);
        expect(getHormoneLevelAdvisory([reading('E2', 'pg/ml', 9999), ...extras])).toBeNull();
        const now = 4 * 3_600_000;
        for (const marker of ['estradiol', 'testosterone'] as const) {
            expect(hormoneWidgetLab(extras, marker, now, 'en-US')).toBeUndefined();
        }
        expect(hormoneWidgetLab([...extras, reading('T', 'nmol/l', 2, 1)], 'testosterone', now, 'en-US')?.reading).toBe(
            '2 nmol/L',
        );
        const table = labDetailsText(extras, [], sim)
            .split('\n')
            .slice(1)
            .map(row => row.split('\t'));
        expect(table.map(row => row[1])).toEqual(['P4', 'PRL', 'FSH', 'LH', 'SHBG']);
        for (const row of table) expect(row.slice(5).join('')).toBe('');
        const csv = exportToCSV({ events: [], labResults: panel, lang: 'en', weight: 70, t: key => key });
        expect(csv).toContain(',SHBG,41,nmol/l,');
        expect(csv).toContain(',Testosterone,5,nmol/l,');
    });

    it('plots each non-model unit separately and never joins markers that share a unit', () => {
        const labs = [...panel, reading('P4', 'ng/ml', 5, 1), reading('P4', 'nmol/l', 8, 1)];
        expect(measuredSeries(labs, 'P4')).toEqual([
            {
                unit: 'nmol/L',
                points: [
                    { timeH: 1, value: 8 },
                    { timeH: 2, value: 10 },
                ],
                omittedPoints: 0,
            },
            { unit: 'ng/mL', points: [{ timeH: 1, value: 5 }], omittedPoints: 0 },
        ]);
        expect(measuredSeries(labs, 'SHBG')[0].points).toEqual([{ timeH: 2, value: 41 }]);
        expect(measuredSeries(labs, 'T')[0].points[0].value).toBeCloseTo(5 * 28.842);
    });

    it('preserves the mode of a tagged flat panel and routes old untagged results as before', () => {
        const { modes } = normalizeSyncState({
            mode: 'transmasc',
            labResults: [...panel, { id: 'old', timeH: 1, concValue: 50 }],
        });
        expect(modes.transmasc.labResults).toEqual(panel);
        expect(modes.transfem.labResults).toEqual([{ id: 'old', timeH: 1, concValue: 50, unit: 'pmol/l' }]);
    });

    it('can serialize a two-sided sync merge with a unitless legacy lab and a new panel', () => {
        const old = { id: 'unitless', timeH: 1, concValue: 50, updatedAt: 12 };
        const local = normalizeSyncState({ modes: { transfem: splitLabResults(panel) } });
        const remote = normalizeSyncState({ modes: { transfem: { labResults: [old] } } });
        const { merged, localChanged, remoteStale } = mergeSyncStates(local, remote);
        expect(localChanged && remoteStale).toBe(true);
        const wire = splitLabResults(merged.modes.transfem.labResults);
        expect(wire.labResults).toContainEqual({ ...old, unit: 'pmol/l' });
        expect(wire.panelResults).toEqual(panel.slice(2));
        const next = normalizeSyncState(JSON.parse(JSON.stringify({ modes: { transfem: wire } })));
        expect(fingerprintState(next)).toEqual(fingerprintState(merged));
        expect(old).not.toHaveProperty('unit');
    });

    it('rejects invalid tagged units in both flat and multi-mode sync payloads', () => {
        for (const unit of [undefined, 'pg/ml']) {
            const block = { labResults: [{ ...panel[6], unit }] };
            expect(() => normalizeSyncState(block)).toThrow();
            expect(() => normalizeSyncState({ modes: { transfem: block } })).toThrow();
        }
    });

    it('distinguishes markers and opaque draw IDs during sync even with otherwise identical values', () => {
        const fingerprint = (analyte: string, drawId: string) =>
            fingerprintState(
                normalizeSyncState({
                    modes: { transfem: { labResults: [], panelResults: [{ ...panel[4], analyte, drawId }] } },
                }),
            );
        expect(fingerprint('LH', '012')).not.toBe(fingerprint('FSH', '012'));
        expect(fingerprint('LH', '012')).not.toBe(fingerprint('LH', '12'));
    });
});
