import {
    normalizeCalibrationMethod,
    sanitizePKParams,
    type DoseEvent,
    type HRTMode,
    type LabResult,
} from '../domain/engine';
import {
    applySyncedStateToStorage,
    modeKeyFor,
    nsFor,
    readPlanFromStorage,
    type StorageLike,
} from '../utils/backupState';
import {
    ALLOWED_CLOCK_SKEW_MS,
    completeBackupPreviewFingerprint,
    inspectCompleteBackupBundle,
    mergeCompleteBackupBundleToStorage,
    replaceCompleteBackupBundleToStorage,
    type CompleteBackupActive,
    type CompleteBackupContext,
    type CompleteBackupPreview,
} from '../utils/backupBundle';
import { canonical } from '../utils/backupRecords';
import { MODE_KEYS, TOMBSTONE_MAX_PER_KIND, type SyncState } from '../utils/syncMerge';
import { normalizeStoredLab } from '../utils/labPanelBackup';
import { planRecordOperation, RecordOperationDeclined, type RecordContext } from './snapshot';
export { planRecordOperation } from './snapshot';
export type { RecordContext, RecordOperation, RecordPlan } from './snapshot';

function readModeList<T>(storage: StorageLike, owner: string, mode: HRTMode, suffix: string): T[] {
    const raw = storage.getItem(modeKeyFor(owner, mode, suffix));
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('Invalid stored record array');
    return parsed as T[];
}

/** A lab-only merge can still be previewed if the dose history is unreadable. */
export function readModeLabResults(storage: StorageLike, owner: string, mode: HRTMode) {
    return readModeList<LabResult>(storage, owner, mode, 'lab-results').map(normalizeStoredLab);
}

/** A report needs only the confirmed dose and lab entries for the requested mode. */
export function readReportRecords(storage: StorageLike, owner: string, mode: HRTMode) {
    return {
        events: readModeList<DoseEvent>(storage, owner, mode, 'events'),
        labResults: readModeLabResults(storage, owner, mode),
    };
}

export function activeFromSnapshot(storage: StorageLike, context: RecordContext): CompleteBackupActive {
    const { owner, mode } = context.scope;
    const weight = storage.getItem(nsFor(owner, 'weight'));
    const pk = storage.getItem(nsFor(owner, 'pk-params'));
    return {
        ...readReportRecords(storage, owner, mode),
        doseTemplates: readModeList(storage, owner, mode, 'dose-templates'),
        quickDoses: readModeList(storage, owner, mode, 'quick-doses'),
        supplies: readModeList(storage, owner, mode, 'supplies'),
        plan: readPlanFromStorage(storage, owner, mode) ?? [],
        weight: weight === null ? 70 : Number(weight),
        pkParams: pk === null ? null : sanitizePKParams(JSON.parse(pk)),
        calibrationMethod: normalizeCalibrationMethod(storage.getItem(nsFor(owner, 'cal-method'))),
        calibrationHistoryMode:
            storage.getItem(nsFor(owner, 'cal-history-mode')) === 'forward' ? 'forward' : 'retrospective',
    };
}
function checkClock(now: number) {
    if (!Number.isSafeInteger(now) || now <= 0) throw new Error('Invalid operation clock');
}

export class CompleteBackupReviewChanged extends RecordOperationDeclined {}
export class CompleteBackupClockChanged extends RecordOperationDeclined {}

function backupTarget(context: RecordContext, storage: StorageLike, now: number) {
    return {
        storage,
        owner: context.scope.owner,
        mode: context.scope.mode,
        active: activeFromSnapshot(storage, context),
        now,
    };
}

export function previewCompleteBackup(context: RecordContext, raw: unknown, now: number) {
    checkClock(now);
    return planRecordOperation(context, storage =>
        inspectCompleteBackupBundle(raw, backupTarget(context, storage, now)),
    ).result;
}

export function planCompleteBackup(
    context: RecordContext,
    raw: unknown,
    strategy: 'merge' | 'replace',
    now: number,
    confirmation?: { preview: CompleteBackupPreview; at: number },
) {
    checkClock(now);
    if (confirmation) checkClock(confirmation.at);
    if (strategy !== 'merge' && strategy !== 'replace') throw new Error('Invalid restore strategy');
    return planRecordOperation(context, storage => {
        const target: CompleteBackupContext = backupTarget(context, storage, now);
        const preview = inspectCompleteBackupBundle(raw, target);
        if (confirmation) {
            // Timestamps can cross the eligibility boundary in the queue
            // without any record revision changing.
            const expected = completeBackupPreviewFingerprint(confirmation.preview);
            if (completeBackupPreviewFingerprint(preview) !== expected) throw new CompleteBackupReviewChanged();
            // Only locally authored edits get a new stamp. Validation, expiry
            // and incoming merge stamps stay on the ordinary backup path.
            const latest = now + ALLOWED_CLOCK_SKEW_MS;
            target.checkDeletions = (removed, retained, authored) => {
                if (authored && confirmation.at > latest) throw new CompleteBackupClockChanged();
                let covered = 0;
                for (const [id, revision] of removed) {
                    // A marker older than the record cannot hide its pre-restore copy.
                    const stamp = retained[id];
                    if (stamp === undefined) continue;
                    if (stamp < revision || stamp > latest) throw new CompleteBackupClockChanged();
                    covered++;
                }
                // Keep the existing mass-delete limit. A clock rollback must
                // not give slots to older history at the expense of this restore.
                if (covered < Math.min(removed.size, TOMBSTONE_MAX_PER_KIND)) throw new CompleteBackupClockChanged();
            };
            target.localEditStamp = (kind, previous) => {
                if (confirmation.at > latest) throw new CompleteBackupClockChanged();
                // Manual edits use the device clock. A future-dated restore
                // could win over the user's next edit during cloud sync.
                if (previous === undefined || previous < now) return now;
                // Keeping an explicitly stored value (including a clear) does
                // not require a new timestamp to win a sync conflict.
                const field = preview.scalars[kind];
                if (field?.current !== undefined) {
                    // The loader and exporter migrate former PK defaults. Compare
                    // that same value while keeping absent fields distinct from clears.
                    const current = kind === 'pkParams' ? (target.active.pkParams ?? field.current) : field.current;
                    if (canonical(current) === canonical(field.incoming)) return previous;
                }
                throw new CompleteBackupClockChanged();
            };
        }
        const applied =
            strategy === 'replace'
                ? replaceCompleteBackupBundleToStorage(raw, target)
                : mergeCompleteBackupBundleToStorage(raw, target);
        // Upstream returns these for React setters; the async path must commit
        // them with records, before any successful state becomes visible.
        for (const [key, value] of Object.entries(applied.preferences)) storage.setItem(key, String(value));
        return { preview, applied };
    });
}

/** Input is the normalized sync state, not untrusted backup JSON. */
export function planSyncedState(context: RecordContext, state: SyncState, now: number) {
    checkClock(now);
    // Legacy sanitizers generate IDs/dates for incomplete import records. This
    // seam requires those fields to be assigned during normalization instead,
    // keeping planning repeatable and leaving legacy import behavior untouched.
    for (const mode of MODE_KEYS) {
        const block = state.modes[mode];
        for (const records of [block.events, block.labResults, block.doseTemplates]) {
            if (!Array.isArray(records) || records.some(record => !record || typeof record.id !== 'string')) {
                throw new Error('Expected normalized sync records');
            }
        }
        if (block.doseTemplates.some(record => !Number.isFinite(record.createdAt)))
            throw new Error('Expected normalized template dates');
    }
    return planRecordOperation(context, storage =>
        applySyncedStateToStorage(storage, context.scope.owner, context.scope.mode, state, now),
    );
}
