import { isLabMarker, isModelLab, isModelMarker, labIdentity, labMarker } from '../domain/labMarkers';
import type { HRTMode, LabResult } from '../domain/types';
import { isObject, MAX_IMPORT_ENTRIES } from './backupRecords';

/** Before panels, an omitted unit meant E2 in pmol/L. Never guess a tagged reading's unit. */
export function storedLabIdentity(row: unknown) {
    if (!isObject(row)) return null;
    const { unit, analyte, drawId } = row;
    return labIdentity(unit === undefined && analyte === undefined ? 'pmol/l' : unit, analyte, drawId);
}

/** Normalize before classification, without changing record IDs, edit stamps or the stored snapshot. */
export function normalizeStoredLab(lab: LabResult): LabResult {
    const identity = storedLabIdentity(lab);
    if (!identity) throw new Error('Invalid lab marker or unit');
    return lab.unit === identity.unit ? lab : { ...lab, unit: identity.unit };
}

/** Tagged draws stay in the file's mode. Only historical rows were routed by unit. */
export function flatLabMode(lab: LabResult, source: unknown, fallback: HRTMode): HRTMode {
    if (lab.analyte === undefined) return labMarker(lab) === 'T' ? 'transmasc' : 'transfem';
    return source === 'transmasc' || source === 'transfem' ? source : fallback;
}

/**
 * Older readers infer testosterone from nmol/L and even default an unfamiliar
 * unit to estradiol. Never put other markers in their labResults array.
 * This is only a wire extension. Both arrays share IDs, limits and tombstones.
 */
export function splitLabResults(labResults: LabResult[]): { labResults: LabResult[]; panelResults?: LabResult[] } {
    const panelResults = labResults.filter(lab => !isModelLab(lab));
    return panelResults.length ? { labResults: labResults.filter(isModelLab), panelResults } : { labResults };
}

/** Rejoin before validation and reconciliation. A damaged extension cannot
 * silently become a hormone or an instruction to replace the user's labs. */
export function joinLabResults(block: { labResults?: unknown; panelResults?: unknown }): unknown {
    const { labResults, panelResults } = block;
    if (panelResults === undefined) return labResults;
    if (
        !Array.isArray(labResults) ||
        !Array.isArray(panelResults) ||
        labResults.length + panelResults.length > MAX_IMPORT_ENTRIES ||
        panelResults.some(
            row =>
                !isLabMarker(row?.analyte) ||
                isModelMarker(row.analyte) ||
                !labIdentity(row.unit, row.analyte, row.drawId),
        )
    ) {
        throw new Error('Invalid lab panel');
    }
    return [...labResults, ...panelResults];
}
