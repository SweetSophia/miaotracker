import type { LabResult } from './types';

// The first unit is the initial choice until a person has logged this marker.
// Additional measurements are stored as entered, with no assumed assay conversions.
export const LAB_UNITS = {
    E2: ['pmol/l', 'pg/ml'],
    T: ['ng/dl', 'nmol/l'],
    P4: ['ng/ml', 'nmol/l'],
    PRL: ['ng/ml', 'miu/l'],
    FSH: ['iu/l', 'miu/ml'],
    LH: ['iu/l', 'miu/ml'],
    SHBG: ['nmol/l'],
} as const;

export type LabMarker = keyof typeof LAB_UNITS;
export type LabUnit = (typeof LAB_UNITS)[LabMarker][number];
export const LAB_MARKERS = Object.keys(LAB_UNITS) as LabMarker[];
export const isLabMarker = (value: unknown): value is LabMarker =>
    typeof value === 'string' && Object.prototype.hasOwnProperty.call(LAB_UNITS, value);

export const isModelMarker = (marker: LabMarker): marker is 'E2' | 'T' => marker === 'E2' || marker === 'T';

/** Only the two historical analytes can be inferred from a unit. */
function legacyMarker(value: unknown) {
    const unit = typeof value === 'string' ? value.toLowerCase() : value;
    if (unit === 'pg/ml' || unit === 'pmol/l') return 'E2';
    if (unit === 'ng/dl' || unit === 'nmol/l') return 'T';
    return null;
}

export function labMarker(lab: LabResult): LabMarker {
    if (lab.analyte !== undefined) return lab.analyte;
    const marker = legacyMarker(lab.unit);
    if (!marker) throw new Error('Unrecognized lab unit');
    return marker;
}

export const isModelLab = (lab: LabResult) => isModelMarker(labMarker(lab));

/** Keep identity validation identical for complete backups and records-only imports. */
export function labIdentity(
    unit: unknown,
    analyte: unknown,
    drawId: unknown,
): Pick<LabResult, 'unit' | 'analyte' | 'drawId'> | null {
    if (drawId !== undefined && (typeof drawId !== 'string' || !drawId.trim() || drawId.length > 128)) return null;
    if (analyte === undefined) {
        if (!legacyMarker(unit) || drawId !== undefined) return null;
        return { unit: String(unit).toLowerCase() as LabUnit };
    }
    if (!isLabMarker(analyte) || !(LAB_UNITS[analyte] as readonly unknown[]).includes(unit)) return null;
    return { unit: unit as LabUnit, analyte, ...(typeof drawId === 'string' ? { drawId } : {}) };
}
