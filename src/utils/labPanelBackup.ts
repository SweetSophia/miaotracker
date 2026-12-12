import { isLabMarker, isModelLab, isModelMarker, labIdentity } from '../domain/labMarkers';
import type { LabResult } from '../domain/types';
import { MAX_IMPORT_ENTRIES } from './backupRecords';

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
