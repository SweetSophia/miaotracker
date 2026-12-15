import { describe, expect, it } from 'vitest';
import { DEFAULT_PK_PARAMS, Ester, Route, type PKCustomParams } from '../logic';
import {
    ALLOWED_CLOCK_SKEW_MS,
    COMPLETE_BACKUP_FORMAT,
    COMPLETE_BACKUP_FORMAT_VERSION,
    CompleteBackupExportError,
    PARTIAL_WRITE_MESSAGE,
    PLAN_EVERY_DAYS_MAX,
    PLAN_TIMES_PER_DAY_MAX,
    buildCompleteBackupBundleFromStorage,
    buildCompleteBackupBundleReportFromStorage,
    classifyCompleteBackupOutcome,
    completeBackupAccountTag,
    completeBackupPreviewFingerprint,
    formatIds,
    inspectCompleteBackupBundle,
    mergeCompleteBackupBundleToStorage,
    readPortablePreferences,
    replaceCompleteBackupBundleToStorage,
    sanitizePortablePreferences,
    type CompleteBackupActive,
    type CompleteBackupBundle,
    type CompleteBackupContext,
} from '../src/utils/backupBundle';
import { processImportedDataToStorage, mergeImportedDataToStorage } from '../src/utils/backupImport';
import {
    applySyncedStateToStorage,
    buildExportPayloadFromStorage,
    MAX_IMPORT_ENTRIES,
    modeKeyFor,
    nsFor,
} from '../src/utils/backupState';
import {
    TOMBSTONE_MAX_PER_KIND,
    TOMBSTONE_TTL_MS,
    emptySyncState,
    mergeSyncStates,
    normalizeSyncState,
    type ModeKey,
    type Tombstones,
} from '../src/utils/syncMerge';
import { normalizePlanItem, regimensFromPlan } from '../src/utils/plan';
import {
    CompleteBackupClockChanged,
    CompleteBackupReviewChanged,
    planCompleteBackup,
    previewCompleteBackup,
} from '../src/records';
import { assertReview, planEdit, reviewBinding } from '../src/records/commands';
import { RecordController } from '../src/application/recordController';
import { namespacesFor, PORTABLE_PREFERENCE_KEYS, recordNamespace, type RecordScope } from '../src/records/scope';
import { planWidgetMutation } from '../src/records/widgetCommands';
import { createWidgetUndoReceipt, quickWidgetUndo, widgetKey, widgetRemovalId } from '../src/utils/doseWidgets';
import { quickLogSlot } from '../src/utils/quickDoseWidget';
import type { RecordContext } from '../src/records/snapshot';
import type { StoreSnapshots } from '../src/platform/contracts';
import { WebRecordStore } from '../src/platform/web/recordStore';
import { MemoryStorage } from './memoryStorage';

/** Synthetic values only. No fixture contains real health data or secrets. */
const OWNER = 'local';
const CREATED_AT = '2030-01-01T00:00:00.000Z';
const NOW = Date.UTC(2030, 0, 2);
const TOMBSTONE_AT = NOW - 60_000;

const modeOf = (result: ReturnType<typeof mergeCompleteBackupBundleToStorage>, key: ModeKey) => {
    const mode = result.modes[key];
    if (!mode) throw new Error(`merge result has no ${key} mode`);
    return mode;
};

/** Fails selected setItem calls so a mid-import write error can be tested. */
class FlakyStorage extends MemoryStorage {
    private calls = 0;
    constructor(
        private readonly failAtCall: number,
        private readonly failForever = false,
    ) {
        super();
    }
    override setItem(key: string, value: string): void {
        this.calls++;
        if (this.failAtCall === this.calls || (this.failForever && this.calls > this.failAtCall)) {
            throw new Error('synthetic storage write failure');
        }
        super.setItem(key, value);
    }
}

const copyInto = (target: MemoryStorage, source: MemoryStorage): void => {
    for (const [key, value] of source.map) target.map.set(key, value);
};

const key = (mode: ModeKey, suffix: string) => modeKeyFor(OWNER, mode, suffix);

const event = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    route: Route.sublingual,
    timeH: 500_000,
    doseMG: 2,
    ester: Ester.E2,
    extras: {},
    updatedAt: 1_000,
    ...overrides,
});

const tEvent = (id: string, overrides: Record<string, unknown> = {}) =>
    event(id, { route: Route.injection, ester: Ester.TE, ...overrides });

const lab = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    timeH: 500_000,
    concValue: 120,
    unit: 'pg/ml',
    updatedAt: 1_000,
    ...overrides,
});

const template = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    name: 'Synthetic template',
    route: Route.oral,
    ester: Ester.E2,
    doseMG: 2,
    extras: {},
    createdAt: 1_000,
    updatedAt: 1_000,
    ...overrides,
});

const quickDose = (id: string) => ({
    id,
    route: Route.sublingual,
    ester: Ester.E2,
    value: 2,
    createdAt: 1_000,
});

const plan = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    route: Route.sublingual,
    ester: Ester.E2,
    doseMG: 2,
    extras: {},
    everyDays: 1,
    timesPerDay: 2,
    ...overrides,
});

const supply = (id: string, pack: Record<string, unknown>, overrides: Record<string, unknown> = {}) => ({
    id,
    route: pack.kind === 'patch' ? Route.patchApply : Route.injection,
    ester: Ester.E2,
    pack,
    count: 2,
    startedAt: 1_000,
    ...overrides,
});

const packs = () => [
    { kind: 'vial', ml: 5, mgPerMl: 40 },
    { kind: 'pill', mg: 2 },
    { kind: 'pump', mg: 1.25 },
    { kind: 'sachet', mg: 1.5 },
    { kind: 'patch' },
    { kind: 'bulk' },
];

const tombstoneSeed = () => ({
    events: { 'deleted-event': TOMBSTONE_AT },
    labResults: { 'deleted-lab': TOMBSTONE_AT + 1 },
    doseTemplates: { 'deleted-template': TOMBSTONE_AT + 2 },
});

const seedMode = (storage: MemoryStorage, mode: ModeKey, prefix: string) => {
    const isT = mode === 'transmasc';
    const ev = isT ? tEvent(`${prefix}-e1`) : event(`${prefix}-e1`);
    const lb = isT ? lab(`${prefix}-l1`, { unit: 'ng/dl' }) : lab(`${prefix}-l1`);
    storage.setItem(key(mode, 'events'), JSON.stringify([ev]));
    storage.setItem(key(mode, 'lab-results'), JSON.stringify([lb]));
    storage.setItem(key(mode, 'dose-templates'), JSON.stringify([template(`${prefix}-t1`)]));
    storage.setItem(key(mode, 'deletions'), JSON.stringify(tombstoneSeed()));
    storage.setItem(key(mode, 'quick-doses'), JSON.stringify([quickDose(`${prefix}-q1`)]));
    storage.setItem(
        key(mode, 'supplies'),
        JSON.stringify(packs().map((pack, index) => supply(`${prefix}-s${index}`, pack))),
    );
    storage.setItem(key(mode, 'plan'), JSON.stringify([plan(`${prefix}-p1`)]));
};

const seed = (): MemoryStorage => {
    const storage = new MemoryStorage();
    seedMode(storage, 'transfem', 'tf');
    seedMode(storage, 'transmasc', 'tm');
    storage.setItem('hrt-weight', '70');
    storage.setItem('hrt-weight-at', '1111');
    storage.setItem('hrt-pk-params', JSON.stringify({ ...DEFAULT_PK_PARAMS, e2_kClear: 0.42 }));
    storage.setItem('hrt-pk-params-at', '2222');
    storage.setItem('hrt-cal-method', 'ekf');
    storage.setItem('hrt-cal-history-mode', 'forward');
    storage.setItem('app-theme', 'dark');
    storage.setItem('app-palette', 'plum');
    storage.setItem('hrt-lang', 'en');
    storage.setItem('app-show-prediction', 'true');
    storage.setItem('app-hide-site-label', 'false');
    storage.setItem('hrt-supply-lead-days', '14');
    storage.setItem('app-auto-backup', 'true');
    storage.setItem('app-dev-mode', 'true');
    storage.setItem('app-onboarded', 'true');
    storage.setItem('site-notice-dismissed', 'true');
    storage.setItem('auth_token', 'synthetic-token');
    storage.setItem('weak_password', 'synthetic-password');
    storage.setItem('login_device_passes', 'synthetic-passes');
    storage.setItem('enc_key', 'synthetic-key');
    return storage;
};

const activeFrom = (storage: MemoryStorage, mode: ModeKey): CompleteBackupActive => {
    const read = <T>(suffix: string): T[] => {
        const raw = storage.getItem(key(mode, suffix));
        return raw ? (JSON.parse(raw) as T[]) : [];
    };
    return {
        events: read('events'),
        labResults: read('lab-results'),
        doseTemplates: read('dose-templates'),
        quickDoses: read('quick-doses'),
        supplies: read('supplies'),
        plan: read('plan'),
        weight: Number(storage.getItem('hrt-weight') ?? '70'),
        pkParams: JSON.parse(storage.getItem('hrt-pk-params') ?? 'null') as PKCustomParams | null,
        calibrationMethod: (storage.getItem('hrt-cal-method') as 'ekf') ?? 'mipd',
        calibrationHistoryMode: (storage.getItem('hrt-cal-history-mode') as 'forward') ?? 'retrospective',
    };
};

const context = (
    storage: MemoryStorage,
    mode: ModeKey = 'transfem',
    active: CompleteBackupActive = activeFrom(storage, mode),
): CompleteBackupContext => ({ storage, owner: OWNER, mode, active, now: NOW });

const build = (storage: MemoryStorage, mode: ModeKey = 'transfem'): CompleteBackupBundle =>
    buildCompleteBackupBundleFromStorage(storage, OWNER, mode, activeFrom(storage, mode), CREATED_AT, NOW);

const buildReport = (storage: MemoryStorage, mode: ModeKey = 'transfem') =>
    buildCompleteBackupBundleReportFromStorage(storage, OWNER, mode, activeFrom(storage, mode), CREATED_AT, NOW);

/** A record context built from the real web store over the given storage. */
const planningContext = async (store: WebRecordStore): Promise<RecordContext> => {
    await store.initialize();
    const scope: RecordScope = { backend: 'offline', owner: OWNER, mode: 'transfem' };
    const snapshots: Record<string, StoreSnapshots[string]> = {};
    for (const namespace of namespacesFor(scope)) snapshots[namespace] = await store.read(namespace);
    return { scope, snapshots };
};

describe('complete backup bundle data layer', () => {
    it.each([
        ['local', 'true', true],
        ['local', 'false', false],
        ['synthetic-account', 'true', true],
        ['synthetic-account', 'false', false],
    ] as const)('exports the explicit legacy device age flag for %s when it is %s', (owner, legacy, ageBeta) => {
        const source = new MemoryStorage();
        const other = owner === 'local' ? 'synthetic-account' : 'local';
        source.setItem('app-age-beta', legacy);
        source.setItem(nsFor(owner, 'cal-history-mode'), 'forward');
        source.setItem(nsFor(other, 'age-beta'), String(!ageBeta));
        source.setItem(nsFor(other, 'birth-year'), '1999');
        source.setItem(nsFor(other, 'cal-method'), 'off');
        source.setItem(nsFor(other, 'model-settings-at'), '9000');
        const active = { ...activeFrom(new MemoryStorage(), 'transfem'), calibrationHistoryMode: 'forward' } as const;
        const before = new Map(source.map);
        const bundle = buildCompleteBackupBundleFromStorage(source, owner, 'transfem', active, CREATED_AT, NOW);
        expect(bundle.modelSettings).toEqual({ calibrationMethod: 'mipd', calibrationHistoryMode: 'forward', ageBeta });
        expect(bundle.calibration).toEqual({ method: 'mipd', historyMode: 'forward' });
        expect(bundle).not.toHaveProperty('birthYear');
        expect(bundle).not.toHaveProperty('modelSettingsUpdatedAt');
        expect(source.map).toEqual(before);

        const restored = new MemoryStorage();
        mergeCompleteBackupBundleToStorage(bundle, { ...context(restored), owner });
        expect(restored.getItem(nsFor(owner, 'age-beta'))).toBe(legacy);
        expect(restored.getItem(nsFor(owner, 'model-settings-at'))).toBe('1');
        expect(restored.getItem(nsFor(other, 'age-beta'))).toBeNull();
        expect(restored.getItem('app-age-beta')).toBeNull();
    });

    it('applies the same unstamped precedence to legacy age in export and merge', () => {
        const target = new MemoryStorage();
        target.setItem('app-age-beta', 'true');
        const raw = {
            ...build(new MemoryStorage()),
            modelSettings: { calibrationMethod: 'ekf', calibrationHistoryMode: 'forward', ageBeta: false },
            calibration: { method: 'off', historyMode: 'retrospective' },
        };
        const preview = inspectCompleteBackupBundle(raw, context(target));
        expect(preview.scalars.modelSettings).toMatchObject({ action: 'conflict', current: { ageBeta: true } });
        expect(preview.scalars.calibration?.action).toBe('blocked');
        mergeCompleteBackupBundleToStorage(raw, context(target));
        expect(target.getItem('hrt-age-beta')).toBeNull();
        expect(target.getItem('hrt-cal-method')).toBeNull();
        const exported = build(target);
        expect(exported.modelSettings?.ageBeta).toBe(true);
        expect(inspectCompleteBackupBundle(exported, context(target)).scalars.modelSettings?.action).toBe('unchanged');

        mergeCompleteBackupBundleToStorage({ ...raw, modelSettingsUpdatedAt: 200 }, context(target));
        expect(target.getItem('app-age-beta')).toBe('true');
        expect(build(target)).toMatchObject({
            modelSettings: { calibrationMethod: 'ekf', calibrationHistoryMode: 'forward', ageBeta: false },
            modelSettingsUpdatedAt: 200,
            calibration: { method: 'ekf', historyMode: 'forward' },
        });
    });

    it('omits modelSettings when the only legacy age key has no boolean choice', () => {
        const source = new MemoryStorage();
        source.setItem('app-age-beta', '');
        expect(build(source)).not.toHaveProperty('modelSettings');
    });

    it('round-trips the exporting owner’s birth year and model settings through complete v1 merge', () => {
        const owner = 'synthetic-owner';
        const source = new MemoryStorage();
        source.setItem('hrt-birth-year', '1999');
        source.setItem('app-age-beta', 'false');
        for (const [suffix, value] of Object.entries({
            'birth-year': '1984',
            'birth-year-at': '1234',
            'cal-method': 'ekf',
            'cal-history-mode': 'forward',
            'age-beta': 'true',
            'model-settings-at': '2345',
        })) {
            source.setItem(nsFor(owner, suffix), value);
        }
        const active = { ...activeFrom(source, 'transfem'), calibrationMethod: 'ekf' } as const;
        const bundle = buildCompleteBackupBundleFromStorage(source, owner, 'transfem', active, CREATED_AT, NOW);
        const expected = {
            formatVersion: 1,
            birthYear: 1984,
            birthYearUpdatedAt: 1234,
            modelSettings: { calibrationMethod: 'ekf', calibrationHistoryMode: 'forward', ageBeta: true },
            modelSettingsUpdatedAt: 2345,
            calibration: { method: 'ekf', historyMode: 'forward' },
        };
        expect(bundle).toMatchObject(expected);

        const target = new MemoryStorage();
        const result = mergeCompleteBackupBundleToStorage(bundle, context(target));
        expect(result.applied).toEqual(expect.arrayContaining(['birthYear', 'modelSettings']));
        expect(build(target)).toMatchObject(expected);
    });

    it.each([
        [NOW - 3_000, 'skipped', '1990', 'true', 'mipd', 'retrospective'],
        [undefined, 'skipped', '1990', 'true', 'mipd', 'retrospective'],
        [NOW - 2_000, 'conflict', '1990', 'true', 'mipd', 'retrospective'],
        [NOW - 1_000, 'updated', null, 'false', 'ekf', 'forward'],
    ] as const)(
        'uses the timestamp %s for birth year and the whole model tuple',
        (incomingAt, action, year, ageBeta, method, historyMode) => {
            const target = new MemoryStorage();
            const localAt = String(NOW - 2_000);
            target.setItem('hrt-birth-year', '1990');
            target.setItem('hrt-birth-year-at', localAt);
            target.setItem('hrt-age-beta', 'true');
            target.setItem('hrt-cal-method', 'mipd');
            target.setItem('hrt-cal-history-mode', 'retrospective');
            target.setItem('hrt-model-settings-at', localAt);
            const raw = {
                ...build(new MemoryStorage()),
                birthYear: null,
                birthYearUpdatedAt: incomingAt,
                modelSettings: { calibrationMethod: 'ekf', calibrationHistoryMode: 'forward', ageBeta: false },
                modelSettingsUpdatedAt: incomingAt,
                calibration: { method: 'mipd', historyMode: 'retrospective' },
            };

            const preview = inspectCompleteBackupBundle(raw, context(target));
            expect(preview.scalars.birthYear).toMatchObject({ action, current: 1990, incoming: null });
            expect(preview.scalars.modelSettings?.action).toBe(action);
            expect(preview.scalars.calibration).toMatchObject({
                action: action === 'updated' ? 'overwrite' : action === 'conflict' ? 'blocked' : 'skipped',
                incoming: { method: 'ekf', historyMode: 'forward' },
            });
            const result = mergeCompleteBackupBundleToStorage(raw, context(target));
            expect(target.getItem('hrt-birth-year')).toBe(year);
            expect(target.getItem('hrt-age-beta')).toBe(ageBeta);
            expect(target.getItem('hrt-cal-method')).toBe(method);
            expect(target.getItem('hrt-cal-history-mode')).toBe(historyMode);
            expect(target.getItem('hrt-birth-year-at')).toBe(action === 'updated' ? String(incomingAt) : localAt);
            expect(target.getItem('hrt-model-settings-at')).toBe(action === 'updated' ? String(incomingAt) : localAt);
            if (action === 'updated') {
                expect(result.birthYear).toBeNull();
                expect(build(target)).toMatchObject({ birthYear: null, birthYearUpdatedAt: incomingAt });
            } else if (action === 'skipped') {
                expect(result.skipped).toEqual(expect.arrayContaining(['birthYear', 'modelSettings', 'calibration']));
                expect(result.calibration).toBeUndefined();
            }
        },
    );

    it.each([undefined, null])('keeps an explicit birth-year clear with stamp %s distinct from omission', stamp => {
        const target = new MemoryStorage();
        expect(build(target)).not.toHaveProperty('birthYear');
        mergeCompleteBackupBundleToStorage(
            { ...build(target), birthYear: null, birthYearUpdatedAt: stamp },
            context(target),
        );
        expect(build(target)).toMatchObject({ birthYear: null, birthYearUpdatedAt: 1 });
    });

    it('blocks an orphan birth-year timestamp in merge and refuses replace', () => {
        const target = new MemoryStorage();
        target.setItem('hrt-birth-year', '1984');
        target.setItem('hrt-birth-year-at', '2345');
        const raw = {
            ...build(new MemoryStorage()),
            birthYearUpdatedAt: NOW - 1_000,
            weight: 65,
        };
        expect(raw).not.toHaveProperty('birthYear');
        const preview = inspectCompleteBackupBundle(raw, context(target));
        expect(preview.ok).toBe(true);
        expect(preview.blocked).toContain('birthYear');
        expect(preview.issues).toContain('birthYearUpdatedAt requires birthYear');

        const before = new Map(target.map);
        expect(() => replaceCompleteBackupBundleToStorage(raw, context(target))).toThrow(
            /Invalid complete backup for replace: birthYear: birthYearUpdatedAt requires birthYear/,
        );
        expect(target.map).toEqual(before);

        const merged = mergeCompleteBackupBundleToStorage(raw, context(target));
        expect(merged.blocked).toContain('birthYear');
        expect(merged.applied).toContain('weight');
        expect(target.getItem('hrt-birth-year')).toBe('1984');
        expect(target.getItem('hrt-birth-year-at')).toBe('2345');
    });

    it.each([
        {
            modelSettings: { calibrationMethod: 'ekf', calibrationHistoryMode: 'forward', ageBeta: false },
            modelSettingsUpdatedAt: NOW + ALLOWED_CLOCK_SKEW_MS + 1,
        },
        { modelSettings: { calibrationMethod: 'ekf', calibrationHistoryMode: 'forward', ageBeta: 'false' } },
        { modelSettingsUpdatedAt: NOW - 1_000 },
    ])('blocks malformed age metadata without applying its legacy calibration mirror (%j)', metadata => {
        const target = new MemoryStorage();
        target.setItem('hrt-cal-method', 'mipd');
        const raw = {
            ...build(new MemoryStorage()),
            birthYear: '1984',
            ...metadata,
            calibration: { method: 'off', historyMode: 'forward' },
        };
        const preview = inspectCompleteBackupBundle(raw, context(target));
        expect(preview.blocked).toEqual(expect.arrayContaining(['birthYear', 'modelSettings', 'calibration']));
        expect(preview.issues).toEqual(expect.arrayContaining([expect.stringContaining('modelSettings')]));
        mergeCompleteBackupBundleToStorage(raw, context(target));
        expect(target.getItem('hrt-cal-method')).toBe('mipd');
        expect(target.getItem('hrt-age-beta')).toBeNull();
        expect(target.getItem('hrt-birth-year')).toBeNull();
        const before = new Map(target.map);
        expect(() => replaceCompleteBackupBundleToStorage(raw, context(target))).toThrow(/Invalid complete backup/);
        expect(target.map).toEqual(before);
    });

    it('requires a new review when calibration becomes eligible one millisecond after confirmation', async () => {
        const target = new MemoryStorage();
        target.setItem('hrt-model-settings-at', String(NOW - 3_600_000));
        target.setItem('hrt-age-beta', 'false');
        target.setItem('hrt-cal-method', 'ekf');
        target.setItem('hrt-cal-history-mode', 'retrospective');
        const incoming = {
            format: COMPLETE_BACKUP_FORMAT,
            formatVersion: COMPLETE_BACKUP_FORMAT_VERSION,
            createdAt: CREATED_AT,
            mode: 'transfem',
            modes: { transfem: {}, transmasc: {} },
            preferences: { 'app-theme': 'dark' },
            calibration: { method: 'off', historyMode: 'forward' },
            modelSettings: { calibrationMethod: 'off', calibrationHistoryMode: 'forward', ageBeta: true },
            modelSettingsUpdatedAt: NOW + ALLOWED_CLOCK_SKEW_MS,
        };
        const store = new WebRecordStore(target, 'offline');
        const controller = new RecordController(store);
        await controller.activate({ backend: 'offline', owner: OWNER, mode: 'transfem' });
        const reviewed = controller.getState();
        if (reviewed.status !== 'ready') throw new Error('Expected the offline record store to be ready');
        const binding = reviewBinding(reviewed);
        const before = target.snapshot();
        const confirmed = previewCompleteBackup(reviewed, incoming, NOW - 1);
        expect(confirmed.scalars.calibration?.action).toBe('blocked');

        const merge = (preview: typeof confirmed) =>
            controller.dispatch(current => {
                assertReview(current, binding);
                return planCompleteBackup(current, incoming, 'merge', NOW, { preview, at: NOW });
            });
        await expect(merge(confirmed)).rejects.toBeInstanceOf(CompleteBackupReviewChanged);
        expect(target.snapshot()).toBe(before);
        expect(controller.getState()).not.toHaveProperty('error');

        const refreshed = previewCompleteBackup(reviewed, incoming, NOW);
        expect(refreshed.scalars.calibration?.action).toBe('overwrite');
        await merge(refreshed);
        expect(target.getItem('hrt-cal-method')).toBe('off');
        expect(target.getItem('hrt-cal-history-mode')).toBe('forward');
        expect(target.getItem('hrt-age-beta')).toBe('true');
        expect(target.getItem('hrt-model-settings-at')).toBe(String(incoming.modelSettingsUpdatedAt));
        expect(target.getItem('app-theme')).toBe('dark');
    });

    it('rechecks a complete replacement if the clock moves back across the allowed window', async () => {
        const target = new MemoryStorage();
        const reviewed = await planningContext(new WebRecordStore(target, 'offline'));
        const incoming = { ...build(seed()), weightUpdatedAt: NOW + ALLOWED_CLOCK_SKEW_MS };
        const preview = previewCompleteBackup(reviewed, incoming, NOW);
        expect(preview.issues).toEqual([]);
        const confirmation = { preview, at: NOW };
        expect(() => planCompleteBackup(reviewed, incoming, 'replace', NOW - 1, confirmation)).toThrow(
            CompleteBackupReviewChanged,
        );
        expect(planCompleteBackup(reviewed, incoming, 'replace', NOW + 1, confirmation).result.applied.weight).toBe(70);
    });

    it('stamps edits at queue time and stops on a rollback beyond the clock tolerance', async () => {
        const reviewed = await planningContext(new WebRecordStore(new MemoryStorage(), 'offline'));
        const incoming = build(seed());
        const confirmation = { preview: previewCompleteBackup(reviewed, incoming, NOW), at: NOW };
        const replace = (now: number) => planCompleteBackup(reviewed, incoming, 'replace', now, confirmation);
        const boundary = NOW - ALLOWED_CLOCK_SKEW_MS;
        expect(replace(boundary).changes[0].puts['hrt-weight-at']).toBe(String(boundary));
        expect(() => replace(boundary - 1)).toThrow(CompleteBackupClockChanged);
    });

    it('preserves both a restore and the following manual edit across sync without future dating either', async () => {
        const storage = new MemoryStorage();
        const priorAt = NOW + 4 * 60_000;
        storage.setItem('hrt-weight', '70');
        storage.setItem('hrt-weight-at', String(priorAt));
        const store = new WebRecordStore(storage, 'offline');
        const reviewed = await planningContext(store);
        const incoming = { ...build(new MemoryStorage()), weight: 61, weightUpdatedAt: NOW - 3_600_000 };
        const replace = (at: number) =>
            planCompleteBackup(reviewed, incoming, 'replace', at, {
                preview: previewCompleteBackup(reviewed, incoming, at),
                at,
            });
        expect(() => replace(NOW)).toThrow(CompleteBackupClockChanged);
        expect(() => replace(priorAt)).toThrow(CompleteBackupClockChanged);
        const read = () => ({
            ...emptySyncState(),
            weight: Number(storage.getItem('hrt-weight')),
            weightUpdatedAt: Number(storage.getItem('hrt-weight-at')),
        });
        const prior = read();
        await store.commit(replace(priorAt + 1).changes);
        const restored = read();
        expect(restored.weightUpdatedAt).toBe(priorAt + 1);
        const cloud = mergeSyncStates(restored, prior).merged;
        expect(cloud.weight).toBe(61);
        const edit = planEdit(await planningContext(store), { kind: 'scalar', key: 'weight', value: 62 }, priorAt + 2);
        await store.commit(edit.changes);
        expect(mergeSyncStates(read(), cloud).merged.weight).toBe(62);
    });

    it('still merges records when a future local stamp prevents a legacy calibration change', async () => {
        const storage = new MemoryStorage();
        const future = NOW + 86_400_000;
        storage.setItem('hrt-cal-method', 'ekf');
        storage.setItem('hrt-model-settings-at', String(future));
        const store = new WebRecordStore(storage, 'offline');
        const reviewed = await planningContext(store);
        const incoming = { ...build(new MemoryStorage()), calibration: { method: 'off', historyMode: 'forward' } };
        incoming.modes.transfem.events = [event('incoming')];
        const preview = previewCompleteBackup(reviewed, incoming, NOW);
        expect(preview.scalars.calibration?.action).toBe('blocked');
        const confirmation = { preview, at: NOW };
        expect(() => planCompleteBackup(reviewed, incoming, 'merge', future + 1, confirmation)).toThrow(
            CompleteBackupReviewChanged,
        );
        await store.commit(planCompleteBackup(reviewed, incoming, 'merge', NOW, confirmation).changes);
        expect(storage.getItem('hrt-cal-method')).toBe('ekf');
        expect(storage.getItem('hrt-model-settings-at')).toBe(String(future));
        expect(JSON.parse(storage.getItem(key('transfem', 'events'))!)[0].id).toBe('incoming');
    });

    it('keeps existing future stamps for identical settings and explicit clears during Replace', async () => {
        const storage = new MemoryStorage();
        const future = String(NOW + 86_400_000);
        const fields = ['weight', 'birth-year', 'pk-params', 'model-settings'];
        for (const field of fields) storage.setItem('hrt-' + field + '-at', future);
        storage.setItem('hrt-weight', '70');
        storage.setItem('hrt-cal-method', 'ekf');
        storage.setItem('hrt-cal-history-mode', 'forward');
        storage.setItem('hrt-age-beta', 'true');
        const store = new WebRecordStore(storage, 'offline');
        const reviewed = await planningContext(store);
        const incoming = {
            ...build(new MemoryStorage()),
            weight: 70,
            pkParams: null,
            birthYear: null,
            calibration: { method: 'ekf', historyMode: 'forward' },
            modelSettings: { calibrationMethod: 'ekf', calibrationHistoryMode: 'forward', ageBeta: true },
        };
        incoming.modes.transfem.events = [event('restored')];
        const preview = previewCompleteBackup(reviewed, incoming, NOW);
        expect(preview.issues).toEqual([]);
        await store.commit(planCompleteBackup(reviewed, incoming, 'replace', NOW, { preview, at: NOW }).changes);
        for (const field of fields) expect(storage.getItem('hrt-' + field + '-at')).toBe(future);
        expect(JSON.parse(storage.getItem(key('transfem', 'events'))!)[0].id).toBe('restored');
    });

    it('recognises a legacy default as unchanged without accepting a new value at the same stamp', async () => {
        const storage = new MemoryStorage();
        const stamp = String(NOW + 86_400_000);
        storage.setItem('hrt-pk-params', JSON.stringify({ ...DEFAULT_PK_PARAMS, t_ff_TC: 0.025 }));
        storage.setItem('hrt-pk-params-at', stamp);
        const store = new WebRecordStore(storage, 'offline');
        const reviewed = await planningContext(store);
        const incoming = { ...build(new MemoryStorage()), pkParams: { ...DEFAULT_PK_PARAMS } };
        incoming.modes.transfem.events = [event('restored')];
        const replace = () => {
            const preview = previewCompleteBackup(reviewed, incoming, NOW);
            return planCompleteBackup(reviewed, incoming, 'replace', NOW, { preview, at: NOW });
        };
        incoming.pkParams.e2_kClear = 0.42;
        expect(replace).toThrow(CompleteBackupClockChanged);
        incoming.pkParams.e2_kClear = DEFAULT_PK_PARAMS.e2_kClear;
        await store.commit(replace().changes);
        expect(storage.getItem('hrt-pk-params-at')).toBe(stamp);
        expect(JSON.parse(storage.getItem('hrt-pk-params')!)).toEqual(DEFAULT_PK_PARAMS);
        expect(JSON.parse(storage.getItem(key('transfem', 'events'))!)[0].id).toBe('restored');
    });

    it('uses the queue clock for deletion expiry and legacy calibration after rollback', async () => {
        const storage = new MemoryStorage();
        storage.setItem('hrt-cal-method', 'ekf');
        storage.setItem('hrt-model-settings-at', String(NOW - 1_000));
        const keyName = key('transfem', 'deletions');
        const events = { prior: NOW - TOMBSTONE_TTL_MS };
        storage.setItem(keyName, JSON.stringify({ events, labResults: {}, doseTemplates: {} }));
        const store = new WebRecordStore(storage, 'offline');
        const reviewed = await planningContext(store);
        const incoming = {
            format: COMPLETE_BACKUP_FORMAT,
            formatVersion: COMPLETE_BACKUP_FORMAT_VERSION,
            createdAt: CREATED_AT,
            mode: 'transfem',
            modes: { transfem: {}, transmasc: {} },
            calibration: { method: 'off', historyMode: 'forward' },
        };
        const preview = previewCompleteBackup(reviewed, incoming, NOW);
        const plan = planCompleteBackup(reviewed, incoming, 'merge', NOW - 1, { preview, at: NOW });
        await store.commit(plan.changes);
        expect(storage.getItem('hrt-cal-method')).toBe('off');
        expect(storage.getItem('hrt-model-settings-at')).toBe(String(NOW - 1));
        expect(JSON.parse(storage.getItem(keyName)!).events).toEqual(events);
    });

    it('preserves a replacement deletion already stamped exactly at the allowed limit', async () => {
        const storage = new MemoryStorage();
        storage.setItem(key('transfem', 'events'), JSON.stringify([event('removed')]));
        const store = new WebRecordStore(storage, 'offline');
        const reviewed = await planningContext(store);
        const incoming = build(new MemoryStorage());
        const stamp = NOW + ALLOWED_CLOCK_SKEW_MS;
        incoming.modes.transfem.deletions = { events: { removed: stamp }, labResults: {}, doseTemplates: {} };
        const preview = previewCompleteBackup(reviewed, incoming, NOW);
        expect(preview.issues).toEqual([]);
        await store.commit(planCompleteBackup(reviewed, incoming, 'replace', NOW, { preview, at: NOW }).changes);
        const saved = JSON.parse(storage.getItem(key('transfem', 'deletions'))!) as Tombstones;
        expect(saved.events.removed).toBe(stamp);
    });

    it('stops Replace if a clock rollback puts a removed record ahead of its deletion', async () => {
        const storage = new MemoryStorage();
        const records = key('transfem', 'events');
        const updatedAt = NOW + 2 * 60_000;
        storage.setItem(records, JSON.stringify([event('removed', { updatedAt })]));
        const oldCopy = build(storage);
        const store = new WebRecordStore(storage, 'offline');
        const reviewed = await planningContext(store);
        const incoming = build(new MemoryStorage());
        const at = NOW + 4 * 60_000;
        const preview = previewCompleteBackup(reviewed, incoming, at);
        const before = storage.snapshot();
        expect(() => planCompleteBackup(reviewed, incoming, 'replace', NOW, { preview, at })).toThrow(
            CompleteBackupClockChanged,
        );
        expect(storage.snapshot()).toBe(before);
        // An existing marker that covers the record is enough, even after rollback.
        incoming.modes.transfem.deletions!.events.removed = updatedAt;
        const next = previewCompleteBackup(reviewed, incoming, NOW);
        await store.commit(planCompleteBackup(reviewed, incoming, 'replace', NOW, { preview: next, at: NOW }).changes);
        mergeCompleteBackupBundleToStorage(oldCopy, context(storage));
        expect(JSON.parse(storage.getItem(records)!)).toEqual([]);
    });

    it('a later edit survives merging a replacement made after a clock rollback', async () => {
        const storage = new MemoryStorage();
        const records = key('transfem', 'events');
        storage.setItem(records, JSON.stringify([event('removed')]));
        const store = new WebRecordStore(storage, 'offline');
        const reviewed = await planningContext(store);
        const incoming = build(new MemoryStorage());
        const at = NOW + 4 * 60_000;
        const preview = previewCompleteBackup(reviewed, incoming, at);
        await store.commit(planCompleteBackup(reviewed, incoming, 'replace', NOW, { preview, at }).changes);
        const exported = build(storage);
        expect(exported.modes.transfem.deletions?.events.removed).toBe(NOW);
        const older = new MemoryStorage();
        older.setItem(records, JSON.stringify([event('removed')]));
        mergeCompleteBackupBundleToStorage(exported, context(older));
        expect(JSON.parse(older.getItem(records)!)).toEqual([]);
        const other = new MemoryStorage();
        const edited = event('removed', { updatedAt: NOW + 60_000 });
        other.setItem(records, JSON.stringify([edited]));
        mergeCompleteBackupBundleToStorage(exported, { ...context(other), now: edited.updatedAt });
        expect(JSON.parse(other.getItem(records)!)).toMatchObject([edited]);
    });

    it('waits until replacement deletions can survive merging back into the same full history', async () => {
        const storage = new MemoryStorage();
        const events = Object.fromEntries(
            Array.from({ length: TOMBSTONE_MAX_PER_KIND }, (_, i) => [`prior-${i}`, NOW - 1]),
        );
        storage.setItem(key('transfem', 'events'), JSON.stringify([event('removed'), event('reused')]));
        storage.setItem(key('transfem', 'deletions'), JSON.stringify({ events, labResults: {}, doseTemplates: {} }));
        const store = new WebRecordStore(storage, 'offline');
        const reviewed = await planningContext(store);
        const incoming = build(new MemoryStorage());
        incoming.modes.transfem.deletions = { events: { reused: NOW - 1 }, labResults: {}, doseTemplates: {} };
        const preview = previewCompleteBackup(reviewed, incoming, NOW);
        const other = new MemoryStorage();
        copyInto(other, storage);
        const replace = (now: number) => planCompleteBackup(reviewed, incoming, 'replace', now, { preview, at: NOW });
        expect(() => replace(NOW - 2)).toThrow(CompleteBackupClockChanged);
        expect(storage.snapshot()).toBe(other.snapshot());
        await store.commit(replace(NOW).changes);
        const saved = JSON.parse(storage.getItem(key('transfem', 'deletions'))!) as Tombstones;
        expect(saved.events.reused).toBe(NOW);
        expect(saved.events.removed).toBe(NOW);
        expect(Object.keys(saved.events)).toHaveLength(TOMBSTONE_MAX_PER_KIND);
        const exported = build(storage);
        const synced = mergeSyncStates(normalizeSyncState(exported), normalizeSyncState(build(other))).merged;
        const persisted = new MemoryStorage();
        applySyncedStateToStorage(persisted, OWNER, 'transfem', synced, NOW);
        const markers = JSON.parse(persisted.getItem(key('transfem', 'deletions'))!) as Tombstones;
        expect(markers.events).toMatchObject({ removed: NOW, reused: NOW });
        expect(Object.keys(markers.events)).toHaveLength(TOMBSTONE_MAX_PER_KIND);
        mergeCompleteBackupBundleToStorage(exported, context(other));
        expect(JSON.parse(other.getItem(key('transfem', 'events'))!)).toEqual([]);
    });

    it('can still merge unchanged preferences after a rollback beyond the clock tolerance', async () => {
        const reviewed = await planningContext(new WebRecordStore(new MemoryStorage(), 'offline'));
        const incoming = {
            format: COMPLETE_BACKUP_FORMAT,
            formatVersion: COMPLETE_BACKUP_FORMAT_VERSION,
            createdAt: CREATED_AT,
            mode: 'transfem',
            modes: { transfem: {}, transmasc: {} },
            preferences: { 'app-theme': 'dark' },
        };
        const preview = previewCompleteBackup(reviewed, incoming, NOW);
        const plan = planCompleteBackup(reviewed, incoming, 'merge', NOW - ALLOWED_CLOCK_SKEW_MS - 1, {
            preview,
            at: NOW,
        });
        expect(plan.result.applied.preferences).toEqual({ 'app-theme': 'dark' });
    });

    it('binds changes in the age fields and their precedence to the preview fingerprint', () => {
        const target = new MemoryStorage();
        const raw = {
            ...build(target),
            birthYear: 1984,
            birthYearUpdatedAt: 1234,
            modelSettings: { calibrationMethod: 'mipd', calibrationHistoryMode: 'retrospective', ageBeta: true },
            modelSettingsUpdatedAt: 2345,
        };
        const before = completeBackupPreviewFingerprint(inspectCompleteBackupBundle(raw, context(target)));
        const changedInput = { ...raw, birthYear: null, modelSettingsUpdatedAt: 2346 };
        expect(completeBackupPreviewFingerprint(inspectCompleteBackupBundle(changedInput, context(target)))).not.toBe(
            before,
        );
        target.setItem('hrt-age-beta', 'false');
        target.setItem('hrt-model-settings-at', '2346');
        expect(completeBackupPreviewFingerprint(inspectCompleteBackupBundle(raw, context(target)))).not.toBe(before);
    });

    it.each([
        ['merge', 'hrt-age-beta'],
        ['replace', 'hrt-age-beta'],
        ['merge', 'app-age-beta'],
        ['replace', 'app-age-beta'],
    ] as const)('stamps a legacy calibration change during %s without changing %s', (action, ageKey) => {
        const target = new MemoryStorage();
        target.setItem(ageKey, 'true');
        target.setItem('hrt-birth-year', '1984');
        if (ageKey === 'hrt-age-beta') target.setItem('hrt-model-settings-at', '2345');
        const raw = { ...build(new MemoryStorage()), calibration: { method: 'ekf', historyMode: 'forward' } };
        const apply = action === 'merge' ? mergeCompleteBackupBundleToStorage : replaceCompleteBackupBundleToStorage;

        apply(raw, context(target));

        expect(target.getItem(ageKey)).toBe('true');
        expect(build(target)).toMatchObject({
            birthYear: 1984,
            modelSettings: { calibrationMethod: 'ekf', calibrationHistoryMode: 'forward', ageBeta: true },
            modelSettingsUpdatedAt: NOW,
        });
    });

    it('round-trips both modes, all Supply.pack branches, calibration, scalars, and preferences', () => {
        const source = seed();
        const bundle = build(source);

        expect(bundle.format).toBe(COMPLETE_BACKUP_FORMAT);
        expect(bundle.formatVersion).toBe(COMPLETE_BACKUP_FORMAT_VERSION);
        expect(bundle.createdAt).toBe(CREATED_AT);
        expect(bundle.mode).toBe('transfem');
        expect(bundle.modes.transfem.events?.[0].id).toBe('tf-e1');
        expect(bundle.modes.transmasc.events?.[0].id).toBe('tm-e1');
        expect(bundle.modes.transfem.supplies?.map(s => s.pack.kind)).toEqual([
            'vial',
            'pill',
            'pump',
            'sachet',
            'patch',
            'bulk',
        ]);
        expect(bundle.modes.transfem.deletions?.events).toEqual({ 'deleted-event': TOMBSTONE_AT });
        expect(bundle.calibration).toEqual({ method: 'ekf', historyMode: 'forward' });
        expect(bundle.weight).toBe(70);
        expect(bundle.weightUpdatedAt).toBe(1111);
        expect(bundle.pkParams?.e2_kClear).toBe(0.42);
        expect(bundle.pkParamsUpdatedAt).toBe(2222);
        expect(bundle.preferences).toEqual({
            'app-theme': 'dark',
            'app-palette': 'plum',
            'hrt-lang': 'en',
            'app-show-prediction': true,
            'app-hide-site-label': false,
            'hrt-supply-lead-days': 14,
        });

        const serialized = JSON.stringify(bundle);
        for (const forbidden of [
            'auth_token',
            'weak_password',
            'login_device_passes',
            'enc_key',
            'app-auto-backup',
            'app-dev-mode',
            'app-onboarded',
            'site-notice-dismissed',
        ]) {
            expect(serialized).not.toContain(forbidden);
        }

        const target = new MemoryStorage();
        const preview = inspectCompleteBackupBundle(bundle, context(target));
        expect(preview.ok).toBe(true);
        expect(preview.conflicts).toEqual([]);
        expect(preview.counts.transfem.supplies).toBe(6);
        expect(preview.counts.transfem.quickDoses).toBe(1);
        expect(preview.counts.transfem.plan).toBe(1);
        expect(preview.counts.transfem.deletions).toBe(3);

        const result = mergeCompleteBackupBundleToStorage(bundle, context(target));
        expect(result.blocked).toEqual([]);
        expect(result.added).toBe(22);
        expect(modeOf(result, 'transfem').events?.[0].id).toBe('tf-e1');
        expect(modeOf(result, 'transmasc').events?.[0].id).toBe('tm-e1');
        expect(JSON.parse(target.getItem(key('transfem', 'supplies'))!)).toHaveLength(6);
        expect(JSON.parse(target.getItem(key('transmasc', 'supplies'))!)).toHaveLength(6);
        expect(JSON.parse(target.getItem(key('transfem', 'supplies'))!)[4].pack).toEqual({ kind: 'patch' });
        expect(JSON.parse(target.getItem(key('transfem', 'quick-doses'))!)[0].id).toBe('tf-q1');
        expect(JSON.parse(target.getItem(key('transfem', 'plan'))!)[0]).toMatchObject({
            everyDays: 1,
            timesPerDay: 2,
        });
        expect(JSON.parse(target.getItem(key('transfem', 'deletions'))!).events).toEqual({
            'deleted-event': TOMBSTONE_AT,
        });
        expect(target.getItem('hrt-cal-method')).toBe('ekf');
        expect(target.getItem('hrt-cal-history-mode')).toBe('forward');
        expect(target.getItem('hrt-weight')).toBe('70');
        expect(target.getItem('hrt-pk-params-at')).toBe('2222');
        expect(result.preferences).toEqual(bundle.preferences);
        expect(target.getItem('app-auto-backup')).toBeNull();
        expect(target.getItem('auth_token')).toBeNull();
    });

    it('rejects string and malformed Supply.pack without writing that category', () => {
        const source = seed();
        const bundle = build(source);
        const broken = JSON.parse(JSON.stringify(bundle)) as CompleteBackupBundle;
        (broken.modes.transfem.supplies![0] as { pack: unknown }).pack = 'vial';

        const target = new MemoryStorage();
        const preview = inspectCompleteBackupBundle(broken, context(target));
        expect(preview.ok).toBe(true);
        expect(preview.blocked).toContain('transfem.supplies');
        expect(preview.issues.join(' ')).toContain('pack must be an object');

        const result = mergeCompleteBackupBundleToStorage(broken, context(target));
        expect(result.blocked).toContain('transfem.supplies');
        expect(target.getItem(key('transfem', 'supplies'))).toBeNull();
        // Other categories still land.
        expect(target.getItem(key('transfem', 'events'))).not.toBeNull();
        expect(modeOf(result, 'transmasc').supplies).toHaveLength(6);

        for (const pack of [{ kind: 'unknown' }, { kind: 'pill' }, { kind: 'vial', ml: 0, mgPerMl: 40 }]) {
            const invalid = JSON.parse(JSON.stringify(bundle)) as CompleteBackupBundle;
            (invalid.modes.transfem.supplies![0] as { pack: unknown }).pack = pack;
            expect(inspectCompleteBackupBundle(invalid, context(new MemoryStorage())).blocked).toContain(
                'transfem.supplies',
            );
        }
    });

    it('blocks duplicate ids inside the backup and reports invalid records', () => {
        const source = seed();
        const bundle = build(source);

        const duplicate = JSON.parse(JSON.stringify(bundle)) as CompleteBackupBundle;
        duplicate.modes.transfem.supplies!.push({ ...duplicate.modes.transfem.supplies![0] });
        const duplicatePreview = inspectCompleteBackupBundle(duplicate, context(new MemoryStorage()));
        expect(duplicatePreview.blocked).toContain('transfem.supplies');
        expect(duplicatePreview.issues.join(' ')).toContain('duplicate id');

        const merged = mergeCompleteBackupBundleToStorage(duplicate, context(new MemoryStorage()));
        expect(merged.blocked).toContain('transfem.supplies');
        expect(modeOf(merged, 'transfem').supplies).toBeUndefined();

        const invalid = JSON.parse(JSON.stringify(bundle)) as CompleteBackupBundle;
        (invalid.modes.transfem.events![0] as { route: unknown }).route = 'not-a-route';
        const invalidPreview = inspectCompleteBackupBundle(invalid, context(new MemoryStorage()));
        expect(invalidPreview.blocked).toContain('transfem.events');
        expect(invalidPreview.issues.join(' ')).toContain('unknown route');
        const invalidMerge = mergeCompleteBackupBundleToStorage(invalid, context(new MemoryStorage()));
        expect(modeOf(invalidMerge, 'transfem').events).toBeUndefined();
        expect(modeOf(invalidMerge, 'transfem').labResults).toHaveLength(1);
    });

    it('aborts a category when the same id exists without a reliable updatedAt', () => {
        const source = seed();
        const bundle = build(source);
        const local = new MemoryStorage();
        const localEvent = event('tf-e1');
        delete (localEvent as { updatedAt?: number }).updatedAt;
        local.setItem(key('transfem', 'events'), JSON.stringify([localEvent]));
        local.setItem(key('transfem', 'supplies'), JSON.stringify([supply('tf-s0', packs()[0])]));
        local.setItem(key('transfem', 'lab-results'), JSON.stringify([]));
        local.setItem(key('transfem', 'dose-templates'), JSON.stringify([]));
        local.setItem(key('transfem', 'quick-doses'), JSON.stringify([]));
        local.setItem(key('transfem', 'plan'), JSON.stringify([]));

        const preview = inspectCompleteBackupBundle(bundle, context(local));
        expect(preview.blocked).toContain('transfem.events');
        expect(preview.blocked).toContain('transfem.supplies');
        expect(preview.conflicts.join(' ')).toContain('without a reliable updatedAt');
        expect(preview.conflicts.join(' ')).toContain('no updatedAt');

        const result = mergeCompleteBackupBundleToStorage(bundle, context(local));
        expect(result.blocked).toContain('transfem.events');
        expect(result.blocked).toContain('transfem.supplies');
        expect(JSON.parse(local.getItem(key('transfem', 'events'))!)).toHaveLength(1);
        expect(JSON.parse(local.getItem(key('transfem', 'supplies'))!)).toHaveLength(1);
        expect(modeOf(result, 'transfem').events).toBeUndefined();
        expect(modeOf(result, 'transmasc').events?.[0].id).toBe('tm-e1');
    });

    it('applies newer timestamps and skips older ones for stamped records', () => {
        const source = seed();
        const bundle = build(source);
        const local = new MemoryStorage();
        local.setItem(key('transfem', 'events'), JSON.stringify([event('tf-e1', { doseMG: 1 })]));
        local.setItem(key('transfem', 'lab-results'), JSON.stringify([lab('tf-l1', { concValue: 100 })]));
        local.setItem(key('transfem', 'dose-templates'), JSON.stringify([]));
        local.setItem(key('transfem', 'quick-doses'), JSON.stringify([]));
        local.setItem(key('transfem', 'supplies'), JSON.stringify([]));
        local.setItem(key('transfem', 'plan'), JSON.stringify([]));

        const newer = JSON.parse(JSON.stringify(bundle)) as CompleteBackupBundle;
        newer.modes.transfem.events![0].updatedAt = 2_000;
        newer.modes.transfem.events![0].doseMG = 3;
        newer.modes.transfem.labResults![0].updatedAt = 500;

        const preview = inspectCompleteBackupBundle(newer, context(local));
        expect(preview.blocked).not.toContain('transfem.events');
        expect(preview.blocked).not.toContain('transfem.labResults');
        expect(preview.stats.updated).toBe(1);
        expect(preview.stats.skipped).toBe(1);

        mergeCompleteBackupBundleToStorage(newer, context(local));
        expect(JSON.parse(local.getItem(key('transfem', 'events'))!)[0].doseMG).toBe(3);
        expect(JSON.parse(local.getItem(key('transfem', 'lab-results'))!)[0].concValue).toBe(100);
    });

    it('rejects unknown formats/versions before any write', () => {
        const storage = seed();
        const bundle = build(storage);
        const before = storage.snapshot();

        for (const broken of [
            { ...bundle, format: 'something-else' },
            { ...bundle, formatVersion: 999 },
            { ...bundle, createdAt: 'not-a-date' },
        ]) {
            const preview = inspectCompleteBackupBundle(broken, context(new MemoryStorage()));
            expect(preview.ok).toBe(false);
            expect(preview.errors.length).toBeGreaterThan(0);
            expect(() => mergeCompleteBackupBundleToStorage(broken, context(storage))).toThrow(
                /Invalid complete backup/,
            );
        }
        expect(storage.snapshot()).toBe(before);
    });

    it('distinguishes empty arrays from missing categories', () => {
        const source = seed();
        const bundle = build(source);
        const missing = JSON.parse(JSON.stringify(bundle)) as CompleteBackupBundle;
        delete missing.modes.transfem.quickDoses;
        const missingPreview = inspectCompleteBackupBundle(missing, context(new MemoryStorage()));
        expect(missingPreview.missing).toContain('transfem.quickDoses');
        expect(missingPreview.counts.transfem.quickDoses).toBe(0);

        const empty = JSON.parse(JSON.stringify(bundle)) as CompleteBackupBundle;
        empty.modes.transfem.quickDoses = [];
        const emptyPreview = inspectCompleteBackupBundle(empty, context(new MemoryStorage()));
        expect(emptyPreview.missing).not.toContain('transfem.quickDoses');
        expect(emptyPreview.counts.transfem.quickDoses).toBe(0);

        const local = new MemoryStorage();
        local.setItem(key('transfem', 'quick-doses'), JSON.stringify([quickDose('local-q')]));
        const result = mergeCompleteBackupBundleToStorage(empty, context(local));
        expect(result.applied).toContain('transfem.quickDoses');
        expect(JSON.parse(local.getItem(key('transfem', 'quick-doses'))!)[0].id).toBe('local-q');
    });

    it('exports and applies only the confirmed preference whitelist', () => {
        const sanitized = sanitizePortablePreferences({
            'app-theme': 'dark',
            'app-palette': 'teal',
            'hrt-lang': 'en',
            'app-show-prediction': true,
            'app-hide-site-label': false,
            'hrt-supply-lead-days': 14,
            'app-auto-backup': true,
            'app-dev-mode': true,
            'app-onboarded': true,
            'site-notice-dismissed': true,
            auth_token: 'synthetic-token',
            enc_key: 'synthetic-key',
            'app-theme-extra': 'invalid',
        });
        expect(sanitized.values).toEqual({
            'app-theme': 'dark',
            'app-palette': 'teal',
            'hrt-lang': 'en',
            'app-show-prediction': true,
            'app-hide-site-label': false,
            'hrt-supply-lead-days': 14,
        });
        expect(sanitized.ignored).toEqual(
            expect.arrayContaining([
                'app-auto-backup',
                'app-dev-mode',
                'app-onboarded',
                'site-notice-dismissed',
                'auth_token',
                'enc_key',
                'app-theme-extra',
            ]),
        );
        expect(sanitized.invalid).toEqual([]);
        expect(sanitizePortablePreferences({ 'hrt-supply-lead-days': 0 }).invalid).toEqual(['hrt-supply-lead-days']);
        expect(sanitizePortablePreferences({ 'app-palette': 'chartreuse' }).invalid).toEqual(['app-palette']);
        expect(sanitizePortablePreferences({ 'app-palette': 42 }).invalid).toEqual(['app-palette']);

        const storage = new MemoryStorage();
        storage.setItem('app-theme', 'mono');
        storage.setItem('app-palette', 'teal');
        storage.setItem('hrt-lang', 'tr');
        storage.setItem('app-show-prediction', 'false');
        storage.setItem('app-hide-site-label', 'true');
        storage.setItem('hrt-supply-lead-days', '30');
        storage.setItem('app-auto-backup', 'false');
        storage.setItem('auth_token', 'synthetic-token');
        expect(readPortablePreferences(storage)).toEqual({
            'app-theme': 'mono',
            'app-palette': 'teal',
            'hrt-lang': 'tr',
            'app-show-prediction': false,
            'app-hide-site-label': true,
            'hrt-supply-lead-days': 30,
        });
        storage.setItem('hrt-lang', 'de');
        expect(readPortablePreferences(storage)['hrt-lang']).toBe('de');

        const bundle = build(seed());
        const imported = JSON.parse(JSON.stringify(bundle)) as CompleteBackupBundle;
        imported.preferences = {
            ...imported.preferences,
            'hrt-lang': 'de',
            auth_token: 'synthetic-token',
            'app-auto-backup': true,
        } as CompleteBackupBundle['preferences'];
        const target = new MemoryStorage();
        const result = mergeCompleteBackupBundleToStorage(imported, context(target));
        expect(result.preferences).not.toHaveProperty('auth_token');
        expect(result.preferences).not.toHaveProperty('app-auto-backup');
        expect(result.preferences['hrt-lang']).toBe('de');
        expect(target.getItem('auth_token')).toBeNull();
        expect(target.getItem('app-auto-backup')).toBeNull();
    });

    it.each([
        ['equal-time local provenance', 1_000, 1_000, true],
        ['equal-time incoming provenance', 1_000, 1_000, false],
        ['newer incoming legacy edit', 1_000, 2_000, true],
        ['newer local legacy edit', 2_000, 1_000, false],
    ] as const)(
        'merges complete backups with %s and keeps the batch ID',
        async (_, localAt, incomingAt, localHasBatch) => {
            const batch = { reconstructedBatchId: 'synthetic-batch' };
            const local = event('overlap', {
                doseMG: localAt / 500,
                updatedAt: localAt,
                ...(localHasBatch ? batch : {}),
            });
            const incoming = event('overlap', {
                doseMG: incomingAt / 500,
                updatedAt: incomingAt,
                ...(localHasBatch ? {} : batch),
            });
            const unrelated = event('unrelated');
            const eventsKey = key('transfem', 'events');
            const source = new MemoryStorage();
            source.setItem(eventsKey, JSON.stringify([incoming, unrelated]));
            const target = new MemoryStorage();
            target.setItem(eventsKey, JSON.stringify([local]));
            const store = new WebRecordStore(target, 'offline');

            const merged = planCompleteBackup(await planningContext(store), build(source), 'merge', NOW);
            expect(merged.result.preview.blocked).not.toContain('transfem.events');
            expect(merged.result.applied.applied).toContain('transfem.events');
            await store.commit(merged.changes);
            const winner = incomingAt > localAt ? incoming : local;
            expect(JSON.parse(target.getItem(eventsKey)!)).toEqual([{ ...winner, ...batch }, unrelated]);
        },
    );

    it('blocks equal-time complete backup doses with distinct populated batch IDs', () => {
        const eventsKey = key('transfem', 'events');
        const local = event('overlap', { reconstructedBatchId: 'synthetic-local-batch' });
        const incoming = event('overlap', { reconstructedBatchId: 'synthetic-incoming-batch' });
        const source = new MemoryStorage();
        source.setItem(eventsKey, JSON.stringify([incoming, event('unrelated')]));
        const target = new MemoryStorage();
        target.setItem(eventsKey, JSON.stringify([local]));
        const bundle = build(source);

        expect(inspectCompleteBackupBundle(bundle, context(target)).conflicts).toContainEqual(
            expect.stringContaining('has equal updatedAt but different content'),
        );
        expect(mergeCompleteBackupBundleToStorage(bundle, context(target)).blocked).toContain('transfem.events');
        expect(JSON.parse(target.getItem(eventsKey)!)).toEqual([local]);
    });

    it('still blocks a patch removal with inherited provenance when its linked application would change', () => {
        const eventsKey = key('transfem', 'events');
        const application = event('application', { route: Route.patchApply, doseMG: 0.1 });
        const removal = event('removal', { route: Route.patchRemove, doseMG: 0, timeH: 500_010 });
        const local = [
            { ...application, doseMG: 0.2, updatedAt: 2_000 },
            { ...removal, reconstructedBatchId: 'synthetic-batch' },
        ];
        const source = new MemoryStorage();
        source.setItem(
            eventsKey,
            JSON.stringify([application, { ...removal, patchApplicationId: application.id, updatedAt: 2_000 }]),
        );
        const target = new MemoryStorage();
        target.setItem(eventsKey, JSON.stringify(local));
        const bundle = build(source);

        expect(inspectCompleteBackupBundle(bundle, context(target)).conflicts).toContainEqual(
            expect.stringContaining('patch removal removal would point to a different application'),
        );
        expect(mergeCompleteBackupBundleToStorage(bundle, context(target)).blocked).toContain('transfem.events');
        expect(JSON.parse(target.getItem(eventsKey)!)).toEqual(local);
    });

    it('round-trips portable preferences and keeps the saved palette when an older backup omits it', async () => {
        const source = seed();
        source.setItem('hrt-lang', 'de');
        const bundle = build(source);
        expect(Object.keys(bundle.preferences).sort()).toEqual([...PORTABLE_PREFERENCE_KEYS].sort());
        expect(bundle.preferences['hrt-lang']).toBe('de');

        const mergeStorage = new MemoryStorage();
        const mergeStore = new WebRecordStore(mergeStorage, 'offline');
        const merged = planCompleteBackup(await planningContext(mergeStore), bundle, 'merge', NOW);
        await mergeStore.commit(merged.changes);
        expect(merged.result.applied.preferences).toEqual(bundle.preferences);
        expect(mergeStorage.getItem('app-palette')).toBe('plum');
        expect(mergeStorage.getItem('hrt-lang')).toBe('de');

        const replaceStorage = new MemoryStorage();
        replaceStorage.setItem('app-palette', 'teal');
        const replaceStore = new WebRecordStore(replaceStorage, 'offline');
        const replaced = planCompleteBackup(await planningContext(replaceStore), bundle, 'replace', NOW);
        await replaceStore.commit(replaced.changes);
        expect(replaced.result.applied.preferences).toEqual(bundle.preferences);
        expect(replaceStorage.getItem('app-palette')).toBe('plum');

        const older = structuredClone(bundle);
        delete older.preferences['app-palette'];
        for (const strategy of ['merge', 'replace'] as const) {
            const keepStorage = new MemoryStorage();
            keepStorage.setItem('app-palette', 'teal');
            const keepStore = new WebRecordStore(keepStorage, 'offline');
            const kept = planCompleteBackup(await planningContext(keepStore), older, strategy, NOW);
            await keepStore.commit(kept.changes);
            expect(kept.result.applied.preferences).not.toHaveProperty('app-palette');
            expect(keepStorage.getItem('app-palette')).toBe('teal');
        }
    });

    it('ignores and reports an invalid backup palette without writing it', async () => {
        const bundle = build(seed());
        const imported = { ...bundle, preferences: { ...bundle.preferences, 'app-palette': 'chartreuse' } };
        const target = new MemoryStorage();
        target.setItem('app-palette', 'plum');
        const preview = inspectCompleteBackupBundle(imported, context(target));
        expect(preview.ok).toBe(true);
        expect(preview.preferences.invalid).toEqual(['app-palette']);
        const result = mergeCompleteBackupBundleToStorage(imported, context(target));
        expect(result.preferences).not.toHaveProperty('app-palette');
        const keepStorage = new MemoryStorage();
        keepStorage.setItem('app-palette', 'plum');
        const keepStore = new WebRecordStore(keepStorage, 'offline');
        const planned = planCompleteBackup(await planningContext(keepStore), imported, 'merge', NOW);
        await keepStore.commit(planned.changes);
        expect(keepStorage.getItem('app-palette')).toBe('plum');
        expect(keepStorage.getItem('app-theme')).toBe('dark');
    });

    it('keeps credentials out of the exported JSON even when storage is seeded with them', () => {
        const bundle = build(seed());
        const serialized = JSON.stringify(bundle);
        expect(serialized).not.toContain('synthetic-token');
        expect(serialized).not.toContain('synthetic-password');
        expect(serialized).not.toContain('synthetic-passes');
        expect(serialized).not.toContain('synthetic-key');
    });

    it('names no account when exported signed out, and leaves formatVersion at 1', () => {
        const bundle = build(seed());

        expect(bundle.formatVersion).toBe(1);
        for (const field of ['account', 'accountId', 'sourceAccount', 'sourceAccountId', 'owner', 'user']) {
            expect(bundle).not.toHaveProperty(field);
        }
        const serialized = JSON.stringify(bundle);
        expect(serialized).not.toContain('auth_user');
        expect(serialized).not.toContain('sourceAccount');
    });

    it('names the account it was exported from only by a hash of the account id', () => {
        const storage = seed();
        const owner = 'synthetic-account-id';
        const bundle = buildCompleteBackupBundleFromStorage(
            storage,
            owner,
            'transfem',
            activeFrom(storage, 'transfem'),
            CREATED_AT,
            NOW,
        );

        // Pinned: changing how the tag is made would stop every older backup matching.
        expect(completeBackupAccountTag(owner)).toBe(
            '37c7f3c86ce6d5023385369227ad8d9e755e736833063123b000b0e336e2cb85',
        );
        expect(bundle.sourceAccount).toBe(completeBackupAccountTag(owner));
        expect(JSON.stringify(bundle)).not.toContain(owner);
        expect(completeBackupAccountTag('synthetic-account-2')).not.toBe(bundle.sourceAccount);
        expect(completeBackupAccountTag('local')).toBeUndefined();
        expect(bundle.formatVersion).toBe(1);
    });

    it('tells whether a file came from the account it is going into', () => {
        const storage = seed();
        const exportedBy = (owner: string) =>
            buildCompleteBackupBundleFromStorage(
                storage,
                owner,
                'transfem',
                activeFrom(storage, 'transfem'),
                CREATED_AT,
                NOW,
            );
        const into = (owner: string): CompleteBackupContext => ({ ...context(new MemoryStorage()), owner });
        const mine = exportedBy('synthetic-account-1');

        expect(inspectCompleteBackupBundle(mine, into('synthetic-account-1')).account).toBe('same');
        expect(inspectCompleteBackupBundle(mine, into('synthetic-account-2')).account).toBe('other');
        // Signed out here, or a file that names no account: nothing to compare.
        expect(inspectCompleteBackupBundle(mine, into('local')).account).toBe('unknown');
        expect(inspectCompleteBackupBundle(exportedBy('local'), into('synthetic-account-1')).account).toBe('unknown');
        // Anything but a tag in the field is ignored, neither trusted nor fatal.
        const odd = inspectCompleteBackupBundle(
            { ...mine, sourceAccount: 'synthetic-account-1' },
            into('synthetic-account-1'),
        );
        expect(odd.ok).toBe(true);
        expect(odd.account).toBe('unknown');
    });

    it('does not write anything when the envelope version is unknown', () => {
        const storage = new MemoryStorage();
        const result = inspectCompleteBackupBundle(
            { format: COMPLETE_BACKUP_FORMAT, formatVersion: COMPLETE_BACKUP_FORMAT_VERSION + 1 },
            context(storage),
        );
        expect(result.ok).toBe(false);
        expect(result.errors.join(' ')).toContain('Unsupported backup format version');
        expect(storage.map.size).toBe(0);
    });

    describe('deletion retention at the per-kind limit', () => {
        const records = key('transfem', 'events');
        const deletions = key('transfem', 'deletions');
        const history = (at: number) =>
            Object.fromEntries(Array.from({ length: TOMBSTONE_MAX_PER_KIND - 1 }, (_, i) => [`shared-${i}`, at]));
        const markers = (storage: MemoryStorage) => (JSON.parse(storage.getItem(deletions)!) as Tombstones).events;

        it.each([
            { scenario: 'competing equal-time markers', removed: 'x', restored: false },
            { scenario: 'a newer record freeing a slot', removed: 'z', restored: true },
        ])('keeps the replacement deletion on a peer with $scenario', async ({ removed, restored }) => {
            const source = new MemoryStorage();
            const peer = new MemoryStorage();
            const shared = history(restored ? NOW + 1 : NOW);
            for (const storage of [source, peer]) {
                const extra = restored ? { revived: NOW + 1 } : storage === source ? { older: NOW - 1000 } : { y: NOW };
                storage.setItem(records, JSON.stringify([event(removed, { updatedAt: NOW - 1 })]));
                storage.setItem(deletions, JSON.stringify({ events: { ...shared, ...extra } }));
            }
            const incoming = build(new MemoryStorage());
            if (restored) incoming.modes.transfem.events = [event('revived', { updatedAt: NOW + 2 })];
            else incoming.modes.transfem.deletions!.events = { x: NOW - 2, y: NOW };

            const store = new WebRecordStore(source, 'offline');
            const reviewed = await planningContext(store);
            const preview = previewCompleteBackup(reviewed, incoming, NOW);
            await store.commit(planCompleteBackup(reviewed, incoming, 'replace', NOW, { preview, at: NOW }).changes);
            const exported = build(source);
            expect(exported.modes.transfem.deletions?.events[removed]).toBe(NOW);

            const before = peer.snapshot();
            const merge = inspectCompleteBackupBundle(exported, context(peer));
            expect(peer.snapshot()).toBe(before);
            expect(merge.deletionImpact.find(item => item.mode === 'transfem' && item.kind === 'events')).toMatchObject(
                {
                    removedIds: [removed],
                    accepted: TOMBSTONE_MAX_PER_KIND,
                    droppedIds: [],
                },
            );
            expect(merge.stats.removed).toBe(1);
            expect(mergeCompleteBackupBundleToStorage(exported, context(peer)).removed).toBe(1);
            expect(build(peer).modes.transfem.events?.map(row => row.id)).toEqual(restored ? ['revived'] : []);
            expect(markers(peer)).toEqual(markers(source));
            expect(Object.keys(markers(peer))).toHaveLength(TOMBSTONE_MAX_PER_KIND);
            expect(mergeCompleteBackupBundleToStorage(exported, context(peer)).removed).toBe(0);
            expect(build(peer).modes.transfem).toEqual(exported.modes.transfem);
        });

        it.each([
            { timing: 'tied', offset: 0 },
            { timing: 'one millisecond newer', offset: 1 },
        ])('keeps a stale record hidden on repeat merge when the competing deletion is $timing', async ({ offset }) => {
            const source = new MemoryStorage();
            const peer = new MemoryStorage();
            const shared = history(NOW);
            const original = { ...shared, z: NOW };
            const held = [event('a', { updatedAt: NOW - 1 })];
            for (const storage of [source, peer]) {
                storage.setItem(records, JSON.stringify(held));
                const events = storage === peer ? original : { ...shared, older: NOW - 1000 };
                storage.setItem(deletions, JSON.stringify({ events }));
            }

            const time = NOW + offset;
            const incoming = build(new MemoryStorage());
            incoming.modes.transfem.events = [event('z', { updatedAt: NOW - 1 })];
            incoming.modes.transfem.deletions!.labResults = { unrelated: NOW };
            const store = new WebRecordStore(source, 'offline');
            const reviewed = await planningContext(store);
            const preview = previewCompleteBackup(reviewed, incoming, time);
            await store.commit(planCompleteBackup(reviewed, incoming, 'replace', time, { preview, at: time }).changes);
            const exported = build(source);
            expect(exported.modes.transfem.deletions?.events.a).toBe(time);
            expect(exported.modes.transfem.events?.map(row => row.id)).toEqual(['z']);
            const raw = JSON.stringify(exported);
            const target = new WebRecordStore(peer, 'offline');
            for (let round = 0; round < 2; round++) {
                const bundle = JSON.parse(raw);
                const snapshot = await planningContext(target);
                const merge = previewCompleteBackup(snapshot, bundle, time);
                expect(merge.blocked).toEqual(['transfem.events']);
                expect(merge.conflicts).toContainEqual(expect.stringContaining('local deletion protecting id z'));
                expect(merge.stats).toMatchObject({ added: 0, removed: 0 });
                expect(merge.deletionImpact.find(item => item.kind === 'events')).toMatchObject({
                    accepted: 0,
                    removedIds: [],
                });
                await target.commit(
                    planCompleteBackup(snapshot, bundle, 'merge', time, { preview: merge, at: time }).changes,
                );
                expect(JSON.parse(peer.getItem(records)!)).toEqual(held);
                expect(markers(peer)).toEqual(original);
                expect(build(peer).modes.transfem.deletions?.labResults).toEqual({ unrelated: NOW });
            }
        });

        it('uses the same ID order for tied markers at import, export and sync in either direction', () => {
            const shared = history(NOW);
            const first = emptySyncState();
            const second = emptySyncState();
            first.modes.transfem.deletions.events = { ...shared, a: NOW - 1 };
            second.modes.transfem.deletions.events = { Z: NOW - 1 };
            const expected = { ...shared, Z: NOW - 1 };
            for (const [left, right] of [
                [first, second],
                [second, first],
            ]) {
                const merged = mergeSyncStates(left, right).merged;
                const storage = new MemoryStorage();
                applySyncedStateToStorage(storage, OWNER, 'transfem', merged, NOW);
                expect(markers(storage)).toEqual(expected);

                const raw = { ...left.modes.transfem.deletions.events, ...right.modes.transfem.deletions.events };
                storage.setItem(deletions, JSON.stringify({ events: raw }));
                const report = buildReport(storage);
                expect(report.bundle.modes.transfem.deletions?.events).toEqual(expected);
                expect(report.issues.join(' ')).toContain('dropped 1 tombstone');
                const bundle = build(new MemoryStorage());
                bundle.modes.transfem.deletions!.events = raw;
                const target = new MemoryStorage();
                const preview = inspectCompleteBackupBundle(bundle, context(target));
                expect(preview.deletionImpact.find(item => item.kind === 'events')?.droppedIds).toEqual(['a']);
                mergeCompleteBackupBundleToStorage(bundle, context(target));
                expect(markers(target)).toEqual(expected);
            }
        });

        it('does not reintroduce a marker already outside the local limit when a slot opens', () => {
            const local = new MemoryStorage();
            const events = { ...history(NOW), revived: NOW, outside: NOW - 1 };
            local.setItem(deletions, JSON.stringify({ events }));
            const bundle = build(new MemoryStorage());
            bundle.modes.transfem.events = [event('revived', { updatedAt: NOW + 1 }), event('outside')];
            mergeCompleteBackupBundleToStorage(bundle, context(local));
            const saved = build(local);
            expect(saved.modes.transfem.events?.map(row => row.id)).toEqual(['revived', 'outside']);
            expect(markers(local)).toEqual(history(NOW));
            const sync = mergeSyncStates(normalizeSyncState(saved), emptySyncState());
            expect(sync.stats.removed).toBe(0);
        });

        it('blocks a stale record when the cutoff evicts its newer deletion from the same backup', async () => {
            const local = new MemoryStorage();
            const original = { ...history(NOW), z: NOW - 2 };
            local.setItem(deletions, JSON.stringify({ events: original }));
            const bundle = build(new MemoryStorage());
            bundle.modes.transfem.events = [event('z', { updatedAt: NOW - 1 })];
            bundle.modes.transfem.deletions!.events = { a: NOW, z: NOW };
            bundle.modes.transfem.deletions!.labResults = { unrelated: NOW };

            const store = new WebRecordStore(local, 'offline');
            for (let round = 0; round < 2; round++) {
                const snapshot = await planningContext(store);
                const preview = previewCompleteBackup(snapshot, bundle, NOW);
                expect(preview.blocked).toEqual(['transfem.events']);
                expect(preview.stats).toMatchObject({ added: 0, removed: 0 });
                expect(preview.deletionImpact.find(item => item.kind === 'events')).toMatchObject({
                    accepted: 0,
                    removedIds: [],
                    droppedIds: ['a', 'z'],
                });
                await store.commit(planCompleteBackup(snapshot, bundle, 'merge', NOW, { preview, at: NOW }).changes);
                const saved = build(local).modes.transfem;
                expect(saved.events).toEqual([]);
                expect(markers(local)).toEqual(original);
                expect(saved.deletions?.labResults).toEqual({ unrelated: NOW });
            }
        });

        it('skips a record tied with a local deletion without blocking the category or freeing a slot', () => {
            const local = new MemoryStorage();
            const original = { ...history(NOW), deleted: NOW };
            local.setItem(deletions, JSON.stringify({ events: original }));
            local.setItem(records, JSON.stringify([event('keep')]));
            const bundle = build(new MemoryStorage());
            bundle.modes.transfem.events = [event('deleted', { updatedAt: NOW })];
            bundle.modes.transfem.deletions!.events = { keep: NOW - 1 };
            const preview = inspectCompleteBackupBundle(bundle, context(local));
            expect(preview).toMatchObject({ blocked: [], stats: { removed: 0, skipped: 1 } });
            expect(preview.deletionImpact.find(item => item.kind === 'events')?.droppedIds).toEqual(['keep']);
            mergeCompleteBackupBundleToStorage(bundle, context(local));
            expect(markers(local)).toEqual(original);
            expect(JSON.parse(local.getItem(records)!)).toEqual([event('keep')]);
        });

        it('keeps the full local history if a later record conflict blocks the category', () => {
            const local = new MemoryStorage();
            const original = { ...history(NOW), revived: NOW - 1 };
            local.setItem(deletions, JSON.stringify({ events: original }));
            local.setItem(records, JSON.stringify([event('keep'), event('collision')]));
            const bundle = build(new MemoryStorage());
            bundle.modes.transfem.events = [event('revived', { updatedAt: NOW }), event('collision', { doseMG: 4 })];
            bundle.modes.transfem.deletions!.events = { keep: NOW + 1 };
            bundle.modes.transfem.deletions!.labResults = { unrelated: NOW };
            const preview = inspectCompleteBackupBundle(bundle, context(local));
            expect(preview.blocked).toContain('transfem.events');
            expect(preview.stats.removed).toBe(0);
            expect(preview.deletionImpact.find(item => item.kind === 'events')).toMatchObject({
                removedIds: [],
                accepted: 0,
                droppedIds: ['keep'],
            });
            mergeCompleteBackupBundleToStorage(bundle, context(local));
            expect(markers(local)).toEqual(original);
            expect(JSON.parse(local.getItem(records)!)).toEqual([event('keep'), event('collision')]);
            expect(JSON.parse(local.getItem(deletions)!).labResults).toEqual({ unrelated: NOW });
        });
    });

    it('bounds incoming tombstones by clock skew, TTL and per-kind cap with reports', () => {
        const bundle = build(seed());
        bundle.modes.transfem.deletions = {
            events: {
                future: NOW + ALLOWED_CLOCK_SKEW_MS + 1,
                expired: NOW - TOMBSTONE_TTL_MS - 1,
                valid: NOW - 1_000,
            },
            labResults: {},
            doseTemplates: {},
        };

        const preview = inspectCompleteBackupBundle(bundle, context(new MemoryStorage()));
        expect(preview.issues.join(' ')).toContain('newer than the allowed clock skew');
        expect(preview.issues.join(' ')).toContain('older than the 180-day TTL');
        const impact = preview.deletionImpact.find(item => item.mode === 'transfem' && item.kind === 'events');
        expect(impact).toMatchObject({ incoming: 3, accepted: 1, removedLocal: 0 });
        expect(impact?.droppedIds.sort()).toEqual(['expired', 'future']);

        const target = new MemoryStorage();
        mergeCompleteBackupBundleToStorage(bundle, context(target));
        const stored = JSON.parse(target.getItem(key('transfem', 'deletions'))!) as {
            events: Record<string, number>;
        };
        expect(Object.keys(stored.events)).toEqual(['valid']);

        const capped = build(seed());
        const many: Record<string, number> = {};
        for (let i = 0; i <= TOMBSTONE_MAX_PER_KIND; i++) many[`t${i}`] = NOW - 1 - i;
        capped.modes.transfem.deletions = { events: many, labResults: {}, doseTemplates: {} };
        const cappedPreview = inspectCompleteBackupBundle(capped, context(new MemoryStorage()));
        expect(cappedPreview.issues.join(' ')).toContain(`${TOMBSTONE_MAX_PER_KIND}-per-kind cap`);
        const cappedImpact = cappedPreview.deletionImpact.find(
            item => item.mode === 'transfem' && item.kind === 'events',
        );
        expect(cappedImpact?.incoming).toBe(TOMBSTONE_MAX_PER_KIND + 1);
        expect(cappedImpact?.accepted).toBe(TOMBSTONE_MAX_PER_KIND);
        expect(cappedImpact?.droppedIds).toEqual([`t${TOMBSTONE_MAX_PER_KIND}`]);

        const cappedTarget = new MemoryStorage();
        mergeCompleteBackupBundleToStorage(capped, context(cappedTarget));
        const cappedStored = JSON.parse(cappedTarget.getItem(key('transfem', 'deletions'))!) as {
            events: Record<string, number>;
        };
        expect(Object.keys(cappedStored.events)).toHaveLength(TOMBSTONE_MAX_PER_KIND);
        expect(cappedStored.events.t0).toBe(NOW - 1);
        expect(cappedStored.events[`t${TOMBSTONE_MAX_PER_KIND}`]).toBeUndefined();
    });

    it('does not let a tombstone delete a local record whose updatedAt is newer', () => {
        const bundle = build(seed());
        bundle.modes.transfem.deletions = {
            events: { newer: NOW - 1_000, older: NOW - 1_000 },
            labResults: {},
            doseTemplates: {},
        };
        const local = new MemoryStorage();
        local.setItem(
            key('transfem', 'events'),
            JSON.stringify([event('newer', { updatedAt: NOW - 500 }), event('older', { updatedAt: NOW - 2_000 })]),
        );
        local.setItem(key('transfem', 'deletions'), JSON.stringify({ events: {}, labResults: {}, doseTemplates: {} }));

        const preview = inspectCompleteBackupBundle(bundle, context(local));
        expect(preview.conflicts.join(' ')).toContain('local record newer is newer than the incoming tombstone');
        expect(preview.deletionImpact.find(item => item.kind === 'events')).toMatchObject({
            incoming: 2,
            accepted: 1,
            removedLocal: 1,
            removedIds: ['older'],
            protectedIds: ['newer'],
        });

        mergeCompleteBackupBundleToStorage(bundle, context(local));
        const events = JSON.parse(local.getItem(key('transfem', 'events'))!) as { id: string }[];
        expect(events.map(item => item.id)).toContain('newer');
        expect(events.map(item => item.id)).not.toContain('older');
        const tombstones = JSON.parse(local.getItem(key('transfem', 'deletions'))!) as {
            events: Record<string, number>;
        };
        expect(tombstones.events.newer).toBeUndefined();
        expect(tombstones.events.older).toBe(NOW - 1_000);
    });

    it('does not resurrect a record hidden by a newer local tombstone, and clears an older one', () => {
        const local = new MemoryStorage();
        local.setItem(key('transfem', 'events'), JSON.stringify([]));
        local.setItem(
            key('transfem', 'deletions'),
            JSON.stringify({ events: { old: NOW - 1_000, revived: NOW - 1_000 }, labResults: {}, doseTemplates: {} }),
        );

        const bundle = build(seed());
        bundle.modes.transfem.events = [
            event('old', { updatedAt: NOW - 2_000 }),
            event('revived', { updatedAt: NOW - 500 }),
        ];
        bundle.modes.transfem.labResults = [];
        bundle.modes.transfem.doseTemplates = [];
        bundle.modes.transfem.deletions = { events: {}, labResults: {}, doseTemplates: {} };

        const preview = inspectCompleteBackupBundle(bundle, context(local));
        expect(preview.conflicts.join(' ')).toContain('hidden by a local deletion');
        expect(preview.conflicts.join(' ')).toContain('tombstone cleared');

        const result = mergeCompleteBackupBundleToStorage(bundle, context(local));
        const events = JSON.parse(local.getItem(key('transfem', 'events'))!) as { id: string }[];
        expect(events.map(item => item.id)).toEqual(['revived']);
        const tombstones = JSON.parse(local.getItem(key('transfem', 'deletions'))!) as {
            events: Record<string, number>;
        };
        expect(tombstones.events.old).toBe(NOW - 1_000);
        expect(tombstones.events.revived).toBeUndefined();
        expect(result.applied).toContain('transfem.events');
    });

    it('rejects future updatedAt, weight and pkParams timestamps beyond the allowed skew', () => {
        const future = NOW + ALLOWED_CLOCK_SKEW_MS + 1;

        const eventBundle = build(seed());
        eventBundle.modes.transfem.events![0].updatedAt = future;
        const eventPreview = inspectCompleteBackupBundle(eventBundle, context(new MemoryStorage()));
        expect(eventPreview.blocked).toContain('transfem.events');
        expect(eventPreview.issues.join(' ')).toContain('future beyond the allowed clock skew');

        const scalarBundle = build(seed());
        scalarBundle.weightUpdatedAt = future;
        scalarBundle.pkParamsUpdatedAt = future;
        const scalarPreview = inspectCompleteBackupBundle(scalarBundle, context(new MemoryStorage()));
        expect(scalarPreview.blocked).toEqual(expect.arrayContaining(['weight', 'pkParams']));
        expect(scalarPreview.scalars.weight?.action).toBe('blocked');
        expect(scalarPreview.scalars.pkParams?.action).toBe('blocked');

        const target = seed();
        mergeCompleteBackupBundleToStorage(eventBundle, context(target));
        expect(JSON.parse(target.getItem(key('transfem', 'events'))!)[0].updatedAt).toBe(1_000);
    });

    it('rolls back every targeted key when a write throws mid-merge', () => {
        const source = seed();
        const storage = new FlakyStorage(3);
        copyInto(storage, source);
        const before = storage.snapshot();

        expect(() => mergeCompleteBackupBundleToStorage(build(source), context(storage))).toThrow(
            'synthetic storage write failure',
        );
        expect(storage.snapshot()).toBe(before);
    });

    it('reports partial writes when the rollback itself cannot restore the snapshot', () => {
        const source = seed();
        const storage = new FlakyStorage(1, true);
        copyInto(storage, source);

        expect(() => mergeCompleteBackupBundleToStorage(build(source), context(storage))).toThrow(
            PARTIAL_WRITE_MESSAGE,
        );
    });

    it('bounds plan timesPerDay and everyDays and rejects non-finite values', () => {
        const cases: Record<string, unknown>[] = [
            { timesPerDay: Number.NaN },
            { timesPerDay: Number.POSITIVE_INFINITY },
            { timesPerDay: 0 },
            { timesPerDay: PLAN_TIMES_PER_DAY_MAX + 1 },
            { everyDays: Number.NaN },
            { everyDays: Number.POSITIVE_INFINITY },
            { everyDays: 0 },
            { everyDays: PLAN_EVERY_DAYS_MAX + 1 },
        ];
        for (const overrides of cases) {
            const bundle = build(seed());
            bundle.modes.transfem.plan = [plan('bad-plan', overrides)];
            const preview = inspectCompleteBackupBundle(bundle, context(new MemoryStorage()));
            expect(preview.blocked).toContain('transfem.plan');
            expect(preview.issues.join(' ')).toMatch(/everyDays|timesPerDay/);
        }

        const valid = build(seed());
        valid.modes.transfem.plan = [
            plan('max-plan', { everyDays: PLAN_EVERY_DAYS_MAX, timesPerDay: PLAN_TIMES_PER_DAY_MAX }),
        ];
        const validPreview = inspectCompleteBackupBundle(valid, context(new MemoryStorage()));
        expect(validPreview.blocked).not.toContain('transfem.plan');
    });

    it('round-trips replacePreviousPatch for patch plans and leaves every other plan off', () => {
        const bundle = build(seed());
        bundle.modes.transfem.plan = [
            plan('tf-patch-on', {
                route: Route.patchApply,
                doseMG: 0,
                extras: { releaseRateUGPerDay: 100, patchWearH: 84 },
                everyDays: 3.5,
                timesPerDay: 1,
                replacePreviousPatch: true,
            }),
            // Saved before the preference existed.
            plan('tf-patch-old', {
                route: Route.patchApply,
                doseMG: 0,
                extras: { releaseRateUGPerDay: 50, patchWearH: 168 },
                everyDays: 7,
                timesPerDay: 1,
            }),
            // Only a patch may carry it.
            plan('tf-subl-true', { replacePreviousPatch: true }),
        ];
        const target = new MemoryStorage();
        const preview = inspectCompleteBackupBundle(bundle, context(target));
        expect(preview.blocked).not.toContain('transfem.plan');
        const result = mergeCompleteBackupBundleToStorage(bundle, context(target));
        expect(result.blocked).toEqual([]);
        const stored = JSON.parse(target.getItem(key('transfem', 'plan'))!) as Record<string, unknown>[];
        expect(stored.find(i => i.id === 'tf-patch-on')?.replacePreviousPatch).toBe(true);
        expect('replacePreviousPatch' in stored.find(i => i.id === 'tf-patch-old')!).toBe(false);
        expect('replacePreviousPatch' in stored.find(i => i.id === 'tf-subl-true')!).toBe(false);

        // The export reads a stored patch plan back through the loader with the preference kept.
        target.setItem(
            key('transmasc', 'plan'),
            JSON.stringify([
                {
                    id: 'tm-patch-on',
                    route: Route.patchApply,
                    ester: Ester.T,
                    doseMG: 0,
                    extras: { releaseRateUGPerDay: 50, patchWearH: 168 },
                    everyDays: 7,
                    timesPerDay: 1,
                    replacePreviousPatch: true,
                },
            ]),
        );
        const rebuilt = buildCompleteBackupBundleFromStorage(
            target,
            OWNER,
            'transfem',
            activeFrom(target, 'transfem'),
            CREATED_AT,
            NOW,
        );
        expect((rebuilt.modes.transmasc.plan as Record<string, unknown>[] | undefined)?.[0]?.replacePreviousPatch).toBe(
            true,
        );
    });

    it('round-trips timed plan revisions and outcomes from both modes through merge and replace', async () => {
        const source = seed();
        const revisions = [
            {
                everyDays: 1,
                timesPerDay: 2,
                effectiveOn: '2029-12-28',
                firstDay: '2029-12-28',
                clockTimes: ['07:15', '19:30'],
            },
            {
                everyDays: 1,
                timesPerDay: 2,
                effectiveOn: '2030-01-01',
                firstDay: '2029-12-28',
                clockTimes: ['08:00', '20:00'],
            },
        ];
        const outcomes = [{ slot: '2029-12-30T19:30', eventId: null }];
        const fem = plan('fem-schedule', { schedule: revisions, outcomes });
        const masc = plan('masc-schedule', { route: Route.gel, ester: Ester.T, schedule: revisions, outcomes });
        source.setItem(key('transfem', 'plan'), JSON.stringify([fem]));
        source.setItem(key('transmasc', 'plan'), JSON.stringify([masc]));
        const bundle = build(source);
        for (const strategy of ['merge', 'replace'] as const) {
            const destination = new MemoryStorage();
            const store = new WebRecordStore(destination, 'offline');
            const restored = planCompleteBackup(await planningContext(store), bundle, strategy, NOW);
            await store.commit(restored.changes);
            const backedUpAgain = build(destination);
            expect(backedUpAgain.modes.transfem.plan).toEqual([fem]);
            expect(backedUpAgain.modes.transmasc.plan).toEqual([masc]);
        }
    });

    describe('Quick Log Undo receipts', () => {
        const pillEvent = event('quick-pill', { timeH: NOW / 3_600_000, updatedAt: NOW });
        const patchEvent = event('quick-patch', {
            route: Route.patchApply,
            timeH: NOW / 3_600_000,
            updatedAt: NOW,
            doseMG: 0,
            extras: { releaseRateUGPerDay: 50, patchWearH: 168 },
        });
        const removalId = widgetRemovalId(patchEvent.id);
        const oldPatch = { ...patchEvent, id: 'old-patch', timeH: patchEvent.timeH - 24, updatedAt: NOW - 86_400_000 };
        const patchRemoval = {
            ...patchEvent,
            id: removalId,
            route: Route.patchRemove,
            patchApplicationId: oldPatch.id,
        };
        const pillReceipt = { ...createWidgetUndoReceipt(NOW, [pillEvent]), eventId: pillEvent.id };
        const patchReceipt = { ...createWidgetUndoReceipt(NOW, [patchEvent, patchRemoval]), eventId: patchEvent.id };
        const pillPlan = plan('pill-plan', { quickWidgetUndo: pillReceipt });
        const schedule = [
            { effectiveOn: '2029-12-28', firstDay: '2029-12-28', everyDays: 1, timesPerDay: 1, clockTimes: ['08:00'] },
            { effectiveOn: '2029-12-31', firstDay: '2029-12-28', everyDays: 1, timesPerDay: 1, clockTimes: [] },
        ];
        const patchPlan = plan('patch-plan', {
            route: Route.patchApply,
            doseMG: 0,
            extras: patchEvent.extras,
            timesPerDay: 1,
            replacePreviousPatch: true,
            schedule,
            quickWidgetUndo: patchReceipt,
        });

        it.each([
            ['merge', 1.234123456, 1.234123456],
            ['merge', 0.123456789, 0.123457],
            ['replace', 1.234123456, 1.234123456],
            ['replace', 0.123456789, 0.123457],
        ] as const)('keeps Undo on %s restore of %d mg', async (strategy, doseMG, savedMG) => {
            const source = seed();
            const decimalPlan = normalizePlanItem(plan('decimal-plan', { doseMG, timesPerDay: 1 }))!;
            source.setItem(key('transfem', 'plan'), JSON.stringify([decimalPlan]));
            const sourceStore = new WebRecordStore(source, 'offline');
            const sourceContext = await planningContext(sourceStore);
            const tap = {
                key: widgetKey('transfem', decimalPlan),
                slot: quickLogSlot(NOW, sourceContext.snapshots[recordNamespace(sourceContext.scope)].revision),
            };
            const saved = planWidgetMutation(sourceContext, { ...tap, kind: 'log' }, 'decimal-dose', NOW);
            expect(saved.result).toBe('saved');
            await sourceStore.commit(saved.changes);

            const bundle = JSON.parse(JSON.stringify(build(source))) as CompleteBackupBundle;
            const destination = new MemoryStorage();
            const store = new WebRecordStore(destination, 'offline');
            const restore = planCompleteBackup(await planningContext(store), bundle, strategy, NOW);
            await store.commit(restore.changes);

            const current = await planningContext(store);
            const receipt = activeFrom(destination, 'transfem').plan[0].quickWidgetUndo;
            expect(receipt?.eventId).toBe('decimal-dose');
            expect(activeFrom(destination, 'transfem').events.find(dose => dose.id === 'decimal-dose')?.doseMG).toBe(
                savedMG,
            );
            const undo = planWidgetMutation(
                current,
                {
                    ...tap,
                    slot: quickLogSlot(NOW, current.snapshots[recordNamespace(current.scope)].revision),
                    kind: 'undo',
                    eventId: 'decimal-dose',
                },
                'unused',
                NOW,
            );
            expect(undo.result).toBe('saved');
        });

        it.each(['merge', 'replace'] as const)(
            'can undo single and paired Quick Logs after %s restore',
            async strategy => {
                const source = seed();
                source.setItem(
                    key('transfem', 'events'),
                    JSON.stringify([oldPatch, patchRemoval, patchEvent, pillEvent]),
                );
                source.setItem(key('transfem', 'plan'), JSON.stringify([pillPlan, patchPlan]));
                const before = activeFrom(source, 'transfem');
                expect(quickWidgetUndo(before.plan[0], before.events, NOW)?.ids).toEqual([pillEvent.id]);
                expect(quickWidgetUndo(before.plan[1], before.events, NOW)?.ids).toEqual([patchEvent.id, removalId]);

                const bundle = JSON.parse(JSON.stringify(build(source))) as CompleteBackupBundle;
                expect(bundle.modes.transfem.plan).toEqual([pillPlan, patchPlan]);
                const destination = new MemoryStorage();
                const store = new WebRecordStore(destination, 'offline');
                const restored = planCompleteBackup(await planningContext(store), bundle, strategy, NOW);
                await store.commit(restored.changes);
                const after = activeFrom(destination, 'transfem');
                expect(after.plan).toEqual([pillPlan, patchPlan]);

                for (const [item, id, remaining] of [
                    [after.plan[0], pillEvent.id, [oldPatch.id, removalId, patchEvent.id]],
                    [after.plan[1], patchEvent.id, [oldPatch.id]],
                ] as const) {
                    const current = await planningContext(store);
                    const revision = current.snapshots[recordNamespace(current.scope)].revision;
                    const undo = planWidgetMutation(
                        current,
                        {
                            key: widgetKey('transfem', item),
                            slot: quickLogSlot(NOW, revision),
                            kind: 'undo',
                            eventId: id,
                        },
                        'unused',
                        NOW,
                    );
                    expect(undo.result).toBe('saved');
                    await store.commit(undo.changes);
                    expect(activeFrom(destination, 'transfem').events.map(record => record.id)).toEqual(remaining);
                }
            },
        );

        it.each([
            ['null', null],
            ['a missing event ID', { savedAt: NOW, pairedRemoval: false }],
            ['a prototype event ID', { ...pillReceipt, eventId: 'constructor' }],
            ['a fractional save time', { ...pillReceipt, savedAt: NOW + 0.5 }],
            ['a non-boolean pairedRemoval', { ...pillReceipt, pairedRemoval: 'false' }],
            ['an invalid content hash', { ...pillReceipt, contentHash: 'invalid' }],
        ])('rejects a receipt with %s', (_label, quickWidgetUndo) => {
            const bundle = build(seed());
            bundle.modes.transfem.plan = [plan('invalid', { quickWidgetUndo })];
            const destination = new MemoryStorage();
            expect(() => replaceCompleteBackupBundleToStorage(bundle, context(destination))).toThrow(/quickWidgetUndo/);
            expect(destination.map.size).toBe(0);
            const merged = mergeCompleteBackupBundleToStorage(bundle, context(destination));
            expect(merged.blocked).toContain('transfem.plan');
            expect(destination.getItem(key('transfem', 'plan'))).toBeNull();
        });

        it.each([
            ['an identical dose', pillEvent, pillReceipt],
            ['a newer local dose', { ...pillEvent, updatedAt: NOW + 1 }, undefined],
            ['an equal-stamp collision', { ...pillEvent, doseMG: 1 }, undefined],
        ])('merges a plan alongside %s', (_label, localEvent, expected) => {
            const bundle = build(seed());
            bundle.modes.transfem.plan = [pillPlan];
            bundle.modes.transfem.events = [pillEvent];
            const destination = new MemoryStorage();
            destination.setItem(key('transfem', 'events'), JSON.stringify([localEvent]));

            const applied = mergeCompleteBackupBundleToStorage(bundle, context(destination));

            expect(applied.blocked).not.toContain('transfem.plan');
            expect(activeFrom(destination, 'transfem').events).toEqual([localEvent]);
            expect(activeFrom(destination, 'transfem').plan[0].quickWidgetUndo).toEqual(expected);
        });

        it.each(['merge', 'replace'] as const)('drops a paired receipt with no backup removal on %s', strategy => {
            const bundle = build(seed());
            bundle.modes.transfem.plan = [patchPlan];
            bundle.modes.transfem.events = [oldPatch, patchEvent];
            const destination = new MemoryStorage();
            // A merge must not pair the imported application with a local-only removal.
            destination.setItem(key('transfem', 'events'), JSON.stringify([patchRemoval]));
            const restore =
                strategy === 'merge' ? mergeCompleteBackupBundleToStorage : replaceCompleteBackupBundleToStorage;

            restore(bundle, context(destination));

            const { plan: restoredPlan } = activeFrom(destination, 'transfem');
            expect(restoredPlan[0]).toMatchObject({ id: patchPlan.id, schedule });
            expect(restoredPlan[0].quickWidgetUndo).toBeUndefined();
        });

        it.each(['merge', 'replace'] as const)(
            'drops a receipt for a patch with a surviving removal on %s',
            strategy => {
                const laterRemoval = {
                    ...patchRemoval,
                    id: 'later-removal',
                    patchApplicationId: patchEvent.id,
                    timeH: patchEvent.timeH + 1,
                };
                const bundle = build(seed());
                bundle.modes.transfem.plan = [patchPlan];
                bundle.modes.transfem.events = [oldPatch, patchRemoval, patchEvent];
                const destination = new MemoryStorage();
                if (strategy === 'merge')
                    destination.setItem(key('transfem', 'events'), JSON.stringify([laterRemoval]));
                else bundle.modes.transfem.events.push(laterRemoval);
                const restore =
                    strategy === 'merge' ? mergeCompleteBackupBundleToStorage : replaceCompleteBackupBundleToStorage;

                restore(bundle, context(destination));

                const restored = activeFrom(destination, 'transfem');
                expect(restored.events).toContainEqual(laterRemoval);
                expect(restored.plan[0].quickWidgetUndo).toBeUndefined();
            },
        );
    });

    it('rejects an array above the shared import entry cap', () => {
        const bundle = build(seed());
        bundle.modes.transfem.events = Array.from({ length: MAX_IMPORT_ENTRIES + 1 }, (_, index) =>
            event(`bulk-${index}`),
        );
        const preview = inspectCompleteBackupBundle(bundle, context(new MemoryStorage()));
        expect(preview.blocked).toContain('transfem.events');
        expect(preview.issues.join(' ')).toContain(`${MAX_IMPORT_ENTRIES}-entry import limit`);
    });

    it('reports equal-time scalar conflicts instead of silently skipping them', () => {
        const bundle = build(seed());
        bundle.weightUpdatedAt = 2222;

        const weightLocal = new MemoryStorage();
        weightLocal.setItem('hrt-weight', '80');
        weightLocal.setItem('hrt-weight-at', '2222');
        const weightPreview = inspectCompleteBackupBundle(bundle, context(weightLocal));
        expect(weightPreview.scalars.weight).toMatchObject({
            action: 'conflict',
            current: 80,
            incoming: 70,
        });
        expect(weightPreview.conflicts.join(' ')).toContain('weight has equal updatedAt but different content');
        expect(weightPreview.blocked).toContain('weight');
        mergeCompleteBackupBundleToStorage(bundle, context(weightLocal));
        expect(weightLocal.getItem('hrt-weight')).toBe('80');

        const pkLocal = new MemoryStorage();
        pkLocal.setItem('hrt-pk-params', JSON.stringify({ ...DEFAULT_PK_PARAMS, e2_kClear: 0.11 }));
        pkLocal.setItem('hrt-pk-params-at', '2222');
        const pkPreview = inspectCompleteBackupBundle(bundle, context(pkLocal));
        expect(pkPreview.scalars.pkParams?.action).toBe('conflict');
        expect(pkPreview.conflicts.join(' ')).toContain('pkParams has equal updatedAt but different content');
        expect(pkPreview.blocked).toContain('pkParams');
    });

    it('restores a stamped weight onto a device that only holds the unstamped 70 kg default', () => {
        // Every device persists the default weight without a stamp the first
        // time the app opens, so this is what a brand-new device looks like.
        const bundle = build(seed());
        bundle.weight = 62;
        bundle.weightUpdatedAt = 3333;
        const fresh = new MemoryStorage();
        fresh.setItem('hrt-weight', '70');

        const preview = inspectCompleteBackupBundle(bundle, context(fresh));
        expect(preview.scalars.weight).toMatchObject({ action: 'updated', current: 70, incoming: 62 });
        expect(preview.blocked).not.toContain('weight');

        const result = mergeCompleteBackupBundleToStorage(bundle, context(fresh));
        expect(result.weight).toBe(62);
        expect(fresh.getItem('hrt-weight')).toBe('62');
        expect(fresh.getItem('hrt-weight-at')).toBe('3333');
    });

    it('keeps a stamped local weight or PK value over an unstamped one from the bundle', () => {
        const bundle = build(seed());
        bundle.weight = 62;
        delete bundle.weightUpdatedAt;
        bundle.pkParams = { ...DEFAULT_PK_PARAMS, e2_kClear: 0.5 };
        delete bundle.pkParamsUpdatedAt;

        const local = new MemoryStorage();
        local.setItem('hrt-weight', '80');
        local.setItem('hrt-weight-at', '2222');
        local.setItem('hrt-pk-params', JSON.stringify({ ...DEFAULT_PK_PARAMS, e2_kClear: 0.11 }));
        local.setItem('hrt-pk-params-at', '2222');

        const preview = inspectCompleteBackupBundle(bundle, context(local));
        expect(preview.scalars.weight?.action).toBe('skipped');
        expect(preview.scalars.pkParams?.action).toBe('skipped');
        expect(preview.blocked).not.toEqual(expect.arrayContaining(['weight']));
        expect(preview.blocked).not.toEqual(expect.arrayContaining(['pkParams']));
    });

    it('lets a stamped PK value from the bundle replace an unstamped local one', () => {
        const bundle = build(seed());
        const local = new MemoryStorage();
        local.setItem('hrt-pk-params', JSON.stringify({ ...DEFAULT_PK_PARAMS, e2_kClear: 0.11 }));

        const preview = inspectCompleteBackupBundle(bundle, context(local));
        expect(preview.scalars.pkParams?.action).toBe('updated');
        mergeCompleteBackupBundleToStorage(bundle, context(local));
        expect(JSON.parse(local.getItem('hrt-pk-params') ?? 'null').e2_kClear).toBe(0.42);
        expect(local.getItem('hrt-pk-params-at')).toBe('2222');
    });

    it('previews calibration overwrite and applies it only through the explicit merge action', () => {
        const bundle = build(seed());
        const preview = inspectCompleteBackupBundle(bundle, context(new MemoryStorage()));
        expect(preview.scalars.calibration).toMatchObject({
            action: 'overwrite',
            current: { method: 'mipd', historyMode: 'retrospective' },
            incoming: { method: 'ekf', historyMode: 'forward' },
        });

        const target = new MemoryStorage();
        const result = mergeCompleteBackupBundleToStorage(bundle, context(target));
        expect(result.calibration).toEqual({ method: 'ekf', historyMode: 'forward' });
        expect(target.getItem('hrt-cal-method')).toBe('ekf');
        expect(target.getItem('hrt-cal-history-mode')).toBe('forward');
    });

    it('does not let an expired local tombstone block an older incoming record', () => {
        const tombstoneAt = NOW - TOMBSTONE_TTL_MS - 1;
        const local = new MemoryStorage();
        local.setItem(key('transfem', 'events'), JSON.stringify([]));
        local.setItem(
            key('transfem', 'deletions'),
            JSON.stringify({ events: { revived: tombstoneAt }, labResults: {}, doseTemplates: {} }),
        );

        const bundle = build(seed());
        bundle.modes.transfem.events = [event('revived', { updatedAt: tombstoneAt - 1_000 })];
        bundle.modes.transfem.labResults = [];
        bundle.modes.transfem.doseTemplates = [];
        bundle.modes.transfem.deletions = { events: {}, labResults: {}, doseTemplates: {} };

        const preview = inspectCompleteBackupBundle(bundle, context(local));
        expect(preview.blocked).not.toContain('transfem.events');
        expect(preview.conflicts.join(' ')).not.toContain('hidden by a local deletion');

        const result = mergeCompleteBackupBundleToStorage(bundle, context(local));
        const events = JSON.parse(local.getItem(key('transfem', 'events'))!) as { id: string }[];
        expect(events.map(item => item.id)).toContain('revived');
        expect(result.applied).toContain('transfem.events');
        // The pruned map must be persisted, not just used for this decision.
        expect(result.applied).toContain('transfem.deletions');
        const storedTombstones = JSON.parse(local.getItem(key('transfem', 'deletions'))!) as Tombstones;
        expect(storedTombstones.events).toEqual({});

        // A later sync reads that stored map. If the expired tombstone had
        // survived on disk, this merge would delete the record again.
        const localState = normalizeSyncState({
            modes: {
                transfem: {
                    events,
                    labResults: [],
                    doseTemplates: [],
                    deletions: storedTombstones,
                },
            },
        });
        const synced = mergeSyncStates(localState, emptySyncState());
        expect(synced.merged.modes.transfem.events.map(item => item.id)).toContain('revived');
        expect(synced.stats.removed).toBe(0);

        // A bundle that omits the deletions block skips planDeletions, but the
        // expired local map must still be pruned and persisted.
        const omittedLocal = new MemoryStorage();
        omittedLocal.setItem(key('transfem', 'events'), JSON.stringify([]));
        omittedLocal.setItem(
            key('transfem', 'deletions'),
            JSON.stringify({ events: { revived: tombstoneAt }, labResults: {}, doseTemplates: {} }),
        );
        const omitted = build(seed());
        omitted.modes.transfem.events = [event('revived', { updatedAt: tombstoneAt - 1_000 })];
        omitted.modes.transfem.labResults = [];
        omitted.modes.transfem.doseTemplates = [];
        delete omitted.modes.transfem.deletions;

        const omittedResult = mergeCompleteBackupBundleToStorage(omitted, context(omittedLocal));
        expect(omittedResult.applied).toContain('transfem.deletions');
        expect(
            JSON.parse(omittedLocal.getItem(key('transfem', 'events'))!).map((item: { id: string }) => item.id),
        ).toContain('revived');
        expect(JSON.parse(omittedLocal.getItem(key('transfem', 'deletions'))!).events).toEqual({});
    });

    it('rejects prototype-named record and tombstone ids instead of inheriting a value', () => {
        const protoRecord = build(seed());
        protoRecord.modes.transfem.events = [event('__proto__')];
        const protoPreview = inspectCompleteBackupBundle(protoRecord, context(new MemoryStorage()));
        expect(protoPreview.blocked).toContain('transfem.events');
        expect(protoPreview.issues.join(' ')).toContain('prototype name');

        const constructorRecord = build(seed());
        constructorRecord.modes.transfem.events = [event('constructor')];
        const constructorPreview = inspectCompleteBackupBundle(constructorRecord, context(new MemoryStorage()));
        expect(constructorPreview.blocked).toContain('transfem.events');

        for (const id of ['toString', 'valueOf']) {
            const inheritedName = build(seed());
            inheritedName.modes.transfem.events = [event(id)];
            const recordPreview = inspectCompleteBackupBundle(inheritedName, context(new MemoryStorage()));
            expect(recordPreview.blocked).toContain('transfem.events');
            expect(recordPreview.issues.join(' ')).toContain('prototype name');

            const inheritedTombstone = build(seed());
            inheritedTombstone.modes.transfem.deletions = {
                events: { [id]: NOW - 1_000 },
                labResults: {},
                doseTemplates: {},
            };
            const tombstonePreview = inspectCompleteBackupBundle(inheritedTombstone, context(new MemoryStorage()));
            expect(tombstonePreview.blocked).toContain('transfem.deletions');
            expect(tombstonePreview.issues.join(' ')).toContain('not allowed');
        }

        const protoTombstone = build(seed());
        protoTombstone.modes.transfem.deletions = {
            events: { constructor: NOW - 1_000 },
            labResults: {},
            doseTemplates: {},
        };
        const tombstonePreview = inspectCompleteBackupBundle(protoTombstone, context(new MemoryStorage()));
        expect(tombstonePreview.blocked).toContain('transfem.deletions');
        expect(tombstonePreview.issues.join(' ')).toContain('not allowed');

        // A local `constructor` key must not make an unrelated id look deleted.
        const local = new MemoryStorage();
        local.setItem(key('transfem', 'events'), JSON.stringify([]));
        local.setItem(
            key('transfem', 'deletions'),
            JSON.stringify({ events: { constructor: NOW - 1_000 }, labResults: {}, doseTemplates: {} }),
        );
        const inherited = build(seed());
        inherited.modes.transfem.events = [event('ordinary', { updatedAt: NOW - 2_000 })];
        inherited.modes.transfem.labResults = [];
        inherited.modes.transfem.doseTemplates = [];
        inherited.modes.transfem.deletions = { events: {}, labResults: {}, doseTemplates: {} };
        const inheritedPreview = inspectCompleteBackupBundle(inherited, context(local));
        expect(inheritedPreview.conflicts.join(' ')).not.toContain('hidden by a local deletion');
        mergeCompleteBackupBundleToStorage(inherited, context(local));
        const events = JSON.parse(local.getItem(key('transfem', 'events'))!) as { id: string }[];
        expect(events.map(item => item.id)).toContain('ordinary');
    });

    it('does not treat inherited names as tombstones during a sync merge', () => {
        const surviving = normalizeSyncState({
            modes: {
                transfem: {
                    events: [event('toString'), event('valueOf')],
                    labResults: [],
                    doseTemplates: [],
                    deletions: { events: {}, labResults: {}, doseTemplates: {} },
                },
            },
        });
        const survived = mergeSyncStates(surviving, emptySyncState());
        expect(survived.merged.modes.transfem.events.map(item => item.id)).toEqual(['toString', 'valueOf']);
        expect(survived.stats.removed).toBe(0);

        const withDeletion = normalizeSyncState({
            modes: {
                transfem: {
                    events: [event('toString'), event('valueOf')],
                    labResults: [],
                    doseTemplates: [],
                    // Only valueOf is an explicit deletion; toString must not
                    // inherit Object.prototype.toString as a tombstone value.
                    deletions: { events: { valueOf: NOW - 1_000 }, labResults: {}, doseTemplates: {} },
                },
            },
        });
        const result = mergeSyncStates(withDeletion, emptySyncState());
        expect(result.merged.modes.transfem.events.map(item => item.id)).toEqual(['toString']);
        expect(result.stats.removed).toBe(1);
    });

    it('exports duplicate ids once and reports the collapsed id', () => {
        const storage = seed();
        storage.setItem(
            key('transfem', 'events'),
            JSON.stringify([
                event('tf-e1', { doseMG: 1, updatedAt: 1_000 }),
                event('tf-e1', { doseMG: 9, updatedAt: 2_000 }),
            ]),
        );

        const report = buildReport(storage);
        expect(report.duplicateIds).toEqual(['tf-e1']);
        expect(report.issues.join(' ')).toContain('duplicate id');
        expect(report.droppedRecords).toBe(1);
        expect(report.invalidRecords).toBe(0);
        expect(report.bundle.modes.transfem.events).toHaveLength(1);
        expect(report.bundle.modes.transfem.events?.[0].doseMG).toBe(9);

        const preview = inspectCompleteBackupBundle(report.bundle, context(new MemoryStorage()));
        expect(preview.blocked).toEqual([]);
        const target = new MemoryStorage();
        mergeCompleteBackupBundleToStorage(report.bundle, context(target));
        expect(JSON.parse(target.getItem(key('transfem', 'events'))!)).toHaveLength(1);
    });

    it('refuses to export a category above the shared import entry limit', () => {
        const storage = seed();
        storage.setItem(
            key('transfem', 'events'),
            JSON.stringify(Array.from({ length: MAX_IMPORT_ENTRIES + 1 }, (_, index) => event(`bulk-${index}`))),
        );
        expect(() => buildReport(storage)).toThrow(CompleteBackupExportError);
        expect(() => buildReport(storage)).toThrow(new RegExp(`${MAX_IMPORT_ENTRIES}-entry export limit`));
    });

    it('drops invalid records on export with a report so the bundle still imports', () => {
        const storage = seed();
        storage.setItem(
            key('transfem', 'events'),
            JSON.stringify([event('good'), { id: 'bad', route: 'not-a-route' }]),
        );

        const report = buildReport(storage);
        expect(report.droppedRecords).toBe(1);
        expect(report.invalidRecords).toBe(1);
        expect(report.issues.join(' ')).toContain('unknown route');
        expect(report.bundle.modes.transfem.events?.map(item => item.id)).toEqual(['good']);
        const preview = inspectCompleteBackupBundle(report.bundle, context(new MemoryStorage()));
        expect(preview.blocked).toEqual([]);
    });

    it('exports the mode not on screen the way the app would load it', () => {
        const storage = seed();
        // Saved before supplies had packs, and before cyproterone joined the plan.
        storage.setItem(
            key('transfem', 'supplies'),
            JSON.stringify([{ id: 'old-supply', route: Route.oral, ester: Ester.E2, amount: 60, startedAt: 1_000 }]),
        );
        storage.removeItem(key('transfem', 'plan'));
        storage.setItem('hrt-cpa-plan', JSON.stringify({ plan: 'alternate' }));

        const report = buildReport(storage, 'transmasc');
        expect(report.invalidRecords).toBe(0);
        expect(report.bundle.modes.transfem.supplies).toEqual([
            {
                id: 'old-supply',
                route: Route.oral,
                ester: Ester.E2,
                pack: { kind: 'bulk' },
                count: 60,
                startedAt: 1_000,
            },
        ]);
        expect(report.bundle.modes.transfem.plan?.map(item => [item.id, item.ester, item.everyDays])).toEqual([
            ['cpa', Ester.CPA, 2],
        ]);
        const preview = inspectCompleteBackupBundle(report.bundle, context(new MemoryStorage()));
        expect(preview.blocked).toEqual([]);
    });

    it('uses one cross-version ester rule for events, templates, quick doses, supplies and plan', () => {
        const storage = seed();
        const futureEster = 'FUTURE1';
        storage.setItem(key('transfem', 'events'), JSON.stringify([event('cross-e', { ester: futureEster })]));
        storage.setItem(
            key('transfem', 'dose-templates'),
            JSON.stringify([template('cross-t', { ester: futureEster })]),
        );
        storage.setItem(
            key('transfem', 'quick-doses'),
            JSON.stringify([{ ...quickDose('cross-q'), ester: futureEster }]),
        );
        storage.setItem(
            key('transfem', 'supplies'),
            JSON.stringify([supply('cross-s', packs()[0], { ester: futureEster })]),
        );
        storage.setItem(key('transfem', 'plan'), JSON.stringify([plan('cross-p', { ester: futureEster })]));

        const report = buildReport(storage);
        expect(report.issues).toEqual([]);
        const preview = inspectCompleteBackupBundle(report.bundle, context(new MemoryStorage()));
        expect(preview.blocked).toEqual([]);

        const target = new MemoryStorage();
        mergeCompleteBackupBundleToStorage(report.bundle, context(target));
        for (const suffix of ['events', 'dose-templates', 'quick-doses', 'supplies', 'plan']) {
            const records = JSON.parse(target.getItem(key('transfem', suffix))!) as { ester: string }[];
            expect(records.some(record => record.ester === futureEster)).toBe(true);
        }

        // The plan loader must keep the imported code rather than dropping the
        // row. The simulation has no model for it, so it contributes no curve
        // and is not silently rewritten to a known ester.
        const storedPlan = JSON.parse(target.getItem(key('transfem', 'plan'))!) as Record<string, unknown>[];
        const loadedPlan = normalizePlanItem(storedPlan[0]);
        expect(loadedPlan?.ester).toBe(futureEster);
        expect(regimensFromPlan([loadedPlan!], [], 500_000)[0].hormone).toBe('other');
        expect(normalizePlanItem(plan('bad-code', { ester: 'not a drug code' }))).toBeNull();
    });

    it('applies the import future-stamp bound on export and reports dropped stamps', () => {
        const storage = seed();
        const future = NOW + ALLOWED_CLOCK_SKEW_MS + 1;
        storage.setItem(
            key('transfem', 'events'),
            JSON.stringify([event('past'), event('future', { updatedAt: future })]),
        );
        storage.setItem(
            key('transfem', 'deletions'),
            JSON.stringify({ events: { live: NOW - 1_000, future: future }, labResults: {}, doseTemplates: {} }),
        );
        storage.setItem('hrt-weight-at', String(future));
        storage.setItem('hrt-pk-params-at', String(future));

        const report = buildReport(storage);
        expect(report.bundle.modes.transfem.events?.map(item => item.id)).toEqual(['past']);
        expect(report.bundle.modes.transfem.deletions?.events).toEqual({ live: NOW - 1_000 });
        expect(report.bundle.weightUpdatedAt).toBeUndefined();
        expect(report.bundle.pkParamsUpdatedAt).toBeUndefined();
        expect(report.issues.join(' ')).toContain('future beyond the allowed clock skew');
        expect(report.issues.join(' ')).toContain('weightUpdatedAt');
        expect(report.issues.join(' ')).toContain('pkParamsUpdatedAt');
        expect(report.issues.join(' ')).toContain('tombstone(s) newer than the allowed clock skew');

        const preview = inspectCompleteBackupBundle(report.bundle, context(new MemoryStorage()));
        expect(preview.blocked).toEqual([]);
        expect(preview.ok).toBe(true);
    });

    it('reports nothing applied when every category is blocked', () => {
        const emptyDeletions = { events: {}, labResults: {}, doseTemplates: {} };
        const blockedBundle = {
            format: COMPLETE_BACKUP_FORMAT,
            formatVersion: COMPLETE_BACKUP_FORMAT_VERSION,
            createdAt: CREATED_AT,
            mode: 'transfem',
            modes: {
                transfem: { events: [{ id: 'bad' }], deletions: emptyDeletions },
                transmasc: { events: [{ id: 'bad' }], deletions: emptyDeletions },
            },
            calibration: { method: 'mipd', historyMode: 'retrospective' },
            preferences: {},
        } as CompleteBackupBundle;

        const target = new MemoryStorage();
        const preview = inspectCompleteBackupBundle(blockedBundle, context(target));
        expect(preview.blocked).toEqual(expect.arrayContaining(['transfem.events', 'transmasc.events']));

        const result = mergeCompleteBackupBundleToStorage(blockedBundle, context(target));
        expect(result.applied).toEqual([]);
        expect(result.blocked).toEqual(expect.arrayContaining(['transfem.events', 'transmasc.events']));
        expect(classifyCompleteBackupOutcome(result)).toBe('nothing');
        expect(target.map.size).toBe(0);
    });

    it('returns valid preferences when no category or scalar applies (settings only)', () => {
        const preferencesBundle = {
            format: COMPLETE_BACKUP_FORMAT,
            formatVersion: COMPLETE_BACKUP_FORMAT_VERSION,
            createdAt: CREATED_AT,
            mode: 'transfem',
            modes: { transfem: {}, transmasc: {} },
            calibration: { method: 'mipd', historyMode: 'retrospective' },
            preferences: { 'app-theme': 'dark' },
        } as CompleteBackupBundle;

        const target = new MemoryStorage();
        const preview = inspectCompleteBackupBundle(preferencesBundle, context(target));
        expect(preview.blocked).toEqual([]);
        const result = mergeCompleteBackupBundleToStorage(preferencesBundle, context(target));
        expect(result.applied).toEqual([]);
        expect(result.preferences).toEqual({ 'app-theme': 'dark' });
        expect(classifyCompleteBackupOutcome(result)).toBe('settings-only');
        expect(target.map.size).toBe(0);
    });

    it('reports an id present as both a record and a tombstone in one bundle', () => {
        const bundle = build(seed());
        const emptyDeletions = { events: {}, labResults: {}, doseTemplates: {} };
        bundle.modes.transfem.events = [event('both', { updatedAt: NOW - 2_000 })];
        bundle.modes.transfem.labResults = [];
        bundle.modes.transfem.doseTemplates = [];
        bundle.modes.transfem.quickDoses = [];
        bundle.modes.transfem.supplies = [];
        bundle.modes.transfem.plan = [];
        bundle.modes.transfem.deletions = { ...emptyDeletions, events: { both: NOW - 1_000 } };
        bundle.modes.transmasc = {
            events: [],
            labResults: [],
            doseTemplates: [],
            quickDoses: [],
            supplies: [],
            plan: [],
            deletions: emptyDeletions,
        };

        const preview = inspectCompleteBackupBundle(bundle, context(new MemoryStorage()));
        expect(preview.conflicts.join(' ')).toContain('both a record and a tombstone');
        expect(preview.stats.added).toBe(0);

        const target = new MemoryStorage();
        mergeCompleteBackupBundleToStorage(bundle, context(target));
        const events = JSON.parse(target.getItem(key('transfem', 'events'))!) as { id: string }[];
        expect(events).toEqual([]);
    });

    it('detects a changed preview when active state changes between open and confirm', () => {
        const bundle = build(seed());
        const storage = new MemoryStorage();
        const before = inspectCompleteBackupBundle(bundle, context(storage));
        const changedActive: CompleteBackupActive = {
            ...activeFrom(storage, 'transfem'),
            calibrationMethod: 'ekf',
            calibrationHistoryMode: 'forward',
        };
        const after = inspectCompleteBackupBundle(bundle, context(storage, 'transfem', changedActive));

        expect(before.scalars.calibration?.action).toBe('overwrite');
        expect(after.scalars.calibration?.action).toBe('unchanged');
        expect(completeBackupPreviewFingerprint(before)).not.toBe(completeBackupPreviewFingerprint(after));
    });

    it('includes the target account in the preview fingerprint', () => {
        const bundle = build(seed());
        const storage = new MemoryStorage();
        const first = inspectCompleteBackupBundle(bundle, context(storage));
        const second = inspectCompleteBackupBundle(bundle, {
            ...context(storage),
            owner: 'synthetic-account-2',
        });

        expect(first.targetOwner).toBe(OWNER);
        expect(second.targetOwner).toBe('synthetic-account-2');
        expect(completeBackupPreviewFingerprint(first)).not.toBe(completeBackupPreviewFingerprint(second));
    });

    it('truncates long id lists with a +N more suffix', () => {
        expect(formatIds(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toBe('a, b, c, d, e, +2 more');
        expect(formatIds(['a'])).toBe('a');
    });
});

describe('lab panel interchange', () => {
    it.each([
        [undefined, 'pmol/l'],
        ['pg/mL', 'pg/ml'],
    ] as const)('merges an inactive legacy lab with unit %s back alongside a missing reading', (unit, expected) => {
        const storage = new MemoryStorage();
        const labs = key('transmasc', 'lab-results');
        const older = lab('older', { unit });
        const missing = lab('shbg', { analyte: 'SHBG', unit: 'nmol/l', drawId: 'panel' });
        storage.setItem(labs, JSON.stringify([older, missing]));
        const bundle = build(storage);
        storage.setItem(labs, JSON.stringify([older]));

        const preview = inspectCompleteBackupBundle(bundle, context(storage));
        expect(preview.blocked).not.toContain('transmasc.labResults');
        expect(preview.stats.added).toBe(1);
        expect(preview.stats.skipped).toBe(1);
        const result = mergeCompleteBackupBundleToStorage(bundle, context(storage));
        expect(result.blocked).not.toContain('transmasc.labResults');
        expect(activeFrom(storage, 'transmasc').labResults).toEqual([{ ...older, unit: expected }, missing]);
    });

    it('still blocks a different value at the same edit time as an inactive unitless lab', () => {
        const storage = new MemoryStorage();
        const labs = key('transmasc', 'lab-results');
        storage.setItem(labs, JSON.stringify([lab('older', { unit: undefined })]));
        const bundle = build(storage);
        bundle.modes.transmasc.labResults![0].concValue = 121;
        const before = storage.getItem(labs);
        const result = mergeCompleteBackupBundleToStorage(bundle, context(storage));
        expect(result.blocked).toContain('transmasc.labResults');
        expect(storage.getItem(labs)).toBe(before);
    });

    it('preserves a unitless legacy lab from the inactive mode while flagging malformed tagged rows', () => {
        const storage = new MemoryStorage();
        const older = lab('older', { unit: undefined });
        storage.setItem(
            key('transmasc', 'lab-results'),
            JSON.stringify([older, lab('invalid', { analyte: 'SHBG', unit: undefined })]),
        );
        const report = buildReport(storage);
        expect(report.bundle.modes.transmasc.labResults).toEqual([{ ...older, unit: 'pmol/l' }]);
        expect(report.invalidRecords).toBe(1);
    });

    const source = () => {
        const storage = new MemoryStorage();
        storage.setItem(
            key('transfem', 'lab-results'),
            JSON.stringify([
                lab('legacy'),
                lab('t', { analyte: 'T', unit: 'nmol/l', drawId: 'draw', concValue: 5 }),
                lab('shbg', { analyte: 'SHBG', unit: 'nmol/l', drawId: 'draw', concValue: 45 }),
                lab('p4', { analyte: 'P4', unit: 'nmol/l', drawId: 'draw', concValue: 2.55, assay: 'lcms' }),
            ]),
        );
        storage.setItem(
            key('transmasc', 'lab-results'),
            JSON.stringify([
                lab('lh', { analyte: 'LH', unit: 'iu/l', drawId: 'other', concValue: 3 }),
                lab('fsh', { analyte: 'FSH', unit: 'iu/l', drawId: 'other', concValue: 2 }),
                lab('prl', { analyte: 'PRL', unit: 'miu/l', drawId: 'other', concValue: 11 }),
            ]),
        );
        return storage;
    };
    const recordsContext = (storage: MemoryStorage, mode: ModeKey) => ({
        owner: OWNER,
        storage,
        mode,
        active: { ...activeFrom(storage, mode), birthYear: null },
    });

    it.each(['transfem', 'transmasc'] as const)(
        'round-trips both modes on complete merge and replace with %s active',
        mode => {
            const storage = source();
            const bundle = build(storage, mode);
            expect(bundle.modes.transfem.labResults?.map(r => r.id)).toEqual(['legacy', 't']);
            expect(bundle.modes.transfem.panelResults?.map(r => r.id)).toEqual(['shbg', 'p4']);
            expect(bundle.modes.transmasc.labResults).toEqual([]);
            expect(bundle.modes.transmasc.panelResults).toHaveLength(3);
            for (const restore of [mergeCompleteBackupBundleToStorage, replaceCompleteBackupBundleToStorage]) {
                const dest = new MemoryStorage();
                const ctx = context(dest, mode);
                expect(inspectCompleteBackupBundle(bundle, ctx).blocked).toEqual([]);
                restore(bundle, ctx);
                for (const m of ['transfem', 'transmasc'] as const) {
                    const expected = activeFrom(storage, m).labResults;
                    const actual = activeFrom(dest, m).labResults;
                    expect(actual).toHaveLength(expected.length);
                    expect(actual).toEqual(expect.arrayContaining(expected));
                }
            }
        },
    );
    it.each(['transfem', 'transmasc'] as const)(
        'keeps new markers out of legacy arrays and restores records-only and sync data for %s',
        mode => {
            const storage = source();
            const { active } = recordsContext(storage, mode);
            const payload = buildExportPayloadFromStorage(storage, OWNER, mode, active, CREATED_AT);
            expect(payload.labResults.map(l => l.id)).toEqual(mode === 'transfem' ? ['legacy', 't'] : []);
            expect(payload.modes.transmasc.labResults).toEqual([]);
            expect(payload.modes.transfem.labResults.map(l => l.id)).toEqual(['legacy', 't']);
            const state = normalizeSyncState(payload);
            for (const m of ['transfem', 'transmasc'] as const)
                expect(state.modes[m].labResults).toEqual(activeFrom(storage, m).labResults);
            for (const restore of [processImportedDataToStorage, mergeImportedDataToStorage]) {
                const dest = new MemoryStorage();
                const result = restore(payload, recordsContext(dest, mode), { now: NOW });
                expect(result.labResults).toEqual(active.labResults);
                const other = mode === 'transfem' ? 'transmasc' : 'transfem';
                expect(activeFrom(dest, other).labResults).toEqual(activeFrom(storage, other).labResults);
            }
        },
    );
    it('blocks malformed supplemental markers and repeated IDs across the two arrays before replacement', () => {
        const storage = source();
        for (const change of [{ unit: 'pg/ml' }, { analyte: undefined }, { id: 't' }, { analyte: 'T' }]) {
            const bundle = build(storage);
            const block = bundle.modes.transfem;
            Object.assign(block.panelResults![0], change);
            const dest = new MemoryStorage();
            expect(inspectCompleteBackupBundle(bundle, context(dest)).blocked).toContain('transfem.labResults');
            expect(() =>
                processImportedDataToStorage({ modes: bundle.modes }, recordsContext(dest, 'transfem'), { now: NOW }),
            ).toThrow();
            expect(dest.map.size).toBe(0);
        }
    });
});
