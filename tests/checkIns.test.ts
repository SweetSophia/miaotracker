import { describe, expect, it } from 'vitest';
import {
    BUILT_IN_CHECK_IN_TAGS,
    CHECK_IN_STORAGE_SUFFIX,
    MAX_CUSTOM_TAG_LENGTH,
    MAX_CUSTOM_TAGS,
    MAX_NOTE_LENGTH,
    MOOD_LEVELS,
    MOOD_META,
    addCustomTagToStore,
    civilDateToLocalNoon,
    deleteDailyCheckIn,
    isValidCivilDate,
    mergeCheckInStores,
    normalizeCheckInNote,
    normalizeCustomTag,
    readCheckInsFromStorage,
    removeCustomTagFromStore,
    sanitizeCheckInStore,
    upsertDailyCheckIn,
    validateCheckInStoreForBackup,
    writeCheckInsToStorage,
    type DailyCheckInStore,
} from '../src/utils/checkIns';
import { clearAccountHealthData, nsFor, type StorageLike } from '../src/utils/backupState';
import {
    COMPLETE_BACKUP_FORMAT,
    buildCompleteBackupBundleFromStorage,
    buildCompleteBackupBundleReportFromStorage,
    inspectCompleteBackupBundle,
    mergeCompleteBackupBundleToStorage,
    replaceCompleteBackupBundleToStorage,
    type CompleteBackupActive,
} from '../src/utils/backupBundle';
import {
    describeBlockedParts,
    describeCompleteBackupPreview,
    describeCompleteBackupReplace,
} from '../src/utils/backupWarnings';
import { TRANSLATIONS } from '../src/i18n/translations';
import { allowedKeys, PREFERENCES_NAMESPACE, recordNamespace, type RecordScope } from '../src/records/scope';
import { planEdit, readRecordState } from '../src/records/commands';
import { CHECK_IN_COPY } from '../src/i18n/checkInCopy';
import { CHECK_IN_EDITOR_COPY } from '../src/i18n/checkInEditorCopy';
import { LANG_CODES } from '../src/i18n/languages';
import { GLYPHS } from '../src/components/icons/glyphs';

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
    const data = { ...initial };
    return {
        data,
        getItem: key => (Object.hasOwn(data, key) ? data[key] : null),
        setItem: (key, value) => {
            data[key] = value;
        },
        removeItem: key => {
            delete data[key];
        },
    };
}

const emptyActive = (): CompleteBackupActive => ({
    events: [],
    labResults: [],
    doseTemplates: [],
    quickDoses: [],
    supplies: [],
    plan: [],
    weight: 70,
    pkParams: null,
    calibrationMethod: 'off',
    calibrationHistoryMode: 'retrospective',
});

describe('daily check-in model & validation', () => {
    it('validates real civil dates and rejects impossible calendar dates', () => {
        expect(isValidCivilDate('2026-12-24')).toBe(true);
        expect(isValidCivilDate('2024-02-29')).toBe(true);
        expect(isValidCivilDate('2026-02-29')).toBe(false);
        expect(isValidCivilDate('2026-13-01')).toBe(false);
        expect(isValidCivilDate('2026-1-5')).toBe(false);
    });

    it('normalizes custom tags and notes with strict bounds', () => {
        expect(normalizeCustomTag('  Breast   soreness  ')).toBe('Breast soreness');
        expect(normalizeCustomTag('   ')).toBeNull();
        expect(normalizeCustomTag('a\nb')).toBeNull();
        expect(normalizeCustomTag('x'.repeat(MAX_CUSTOM_TAG_LENGTH + 1))).toBeNull();

        expect(normalizeCheckInNote('  Slept\nwell\tday 3  ')).toBe('Slept well day 3');
        expect(normalizeCheckInNote('   ')).toBeUndefined();
        expect(normalizeCheckInNote('a'.repeat(MAX_NOTE_LENGTH + 50))).toHaveLength(MAX_NOTE_LENGTH);
    });

    it('enforces one editable check-in per local civil day, preserving id and newest-first order', () => {
        let store: DailyCheckInStore = { entries: [], customTags: [] };
        store = upsertDailyCheckIn(
            store,
            {
                id: 'ci-1',
                date: '2026-12-22',
                timeH: 499_400,
                mood: 2,
                tags: ['low_energy', 'headache'],
                note: 'Trough day',
            },
            1_000,
        );
        store = upsertDailyCheckIn(
            store,
            {
                id: 'ci-2',
                date: '2026-12-24',
                timeH: 499_448,
                mood: 4,
                tags: ['calm', 'high_libido'],
            },
            2_000,
        );
        // Updating the same day replaces in-place and keeps original ID.
        store = upsertDailyCheckIn(
            store,
            {
                id: 'ci-ignored',
                date: '2026-12-22',
                timeH: 499_405,
                mood: 3,
                tags: ['calm'],
                note: 'Improved later',
            },
            3_000,
        );

        expect(store.entries).toHaveLength(2);
        expect(store.entries.map(e => e.date)).toEqual(['2026-12-24', '2026-12-22']);
        expect(store.entries[1]).toMatchObject({
            id: 'ci-1',
            mood: 3,
            tags: ['calm'],
            note: 'Improved later',
            updatedAt: 3_000,
        });

        store = deleteDailyCheckIn(store, 'ci-1');
        expect(store.entries.map(e => e.date)).toEqual(['2026-12-24']);
    });

    it('enforces custom tag dedup, cap, and preserves historical labels when a custom tag is removed', () => {
        let store: DailyCheckInStore = { entries: [], customTags: [] };
        const added = addCustomTagToStore(store, '  Breast soreness ');
        expect(added.ok).toBe(true);
        if (!added.ok) throw new Error('expected ok');
        store = added.store;

        // Case-insensitive duplicate blocked
        expect(addCustomTagToStore(store, 'breast soreness')).toEqual({ ok: false, reason: 'duplicate' });
        expect(addCustomTagToStore(store, '')).toEqual({ ok: false, reason: 'empty' });
        expect(addCustomTagToStore(store, 'x'.repeat(MAX_CUSTOM_TAG_LENGTH + 1))).toEqual({
            ok: false,
            reason: 'too_long',
        });

        // Attach custom tag to an entry, then remove from saved picker list
        store = upsertDailyCheckIn(
            store,
            {
                id: 'ci-custom',
                date: '2026-12-24',
                timeH: 499_448,
                mood: 4,
                tags: [],
                customTags: ['Breast soreness'],
            },
            5_000,
        );
        store = removeCustomTagFromStore(store, 'BREAST SORENESS');
        expect(store.customTags).toEqual([]);
        expect(store.entries[0].customTags).toEqual(['Breast soreness']);

        // Cap at MAX_CUSTOM_TAGS
        for (let i = 0; i < MAX_CUSTOM_TAGS; i++) {
            const next = addCustomTagToStore(store, `Tag ${i}`);
            expect(next.ok).toBe(true);
            if (next.ok) store = next.store;
        }
        expect(addCustomTagToStore(store, 'One too many')).toEqual({ ok: false, reason: 'limit' });
    });

    it('sanitizes malformed stored payloads gracefully', () => {
        const clean = sanitizeCheckInStore({
            customTags: ['Valid', 'valid', 'bad\ncontrol', 123],
            entries: [
                { id: 'bad-date', date: '2026-02-31', timeH: 499_400, mood: 3, tags: [] },
                { id: 'bad-mood', date: '2026-12-20', timeH: 499_400, mood: 9, tags: [] },
                {
                    id: 'good',
                    date: '2026-12-23',
                    timeH: 499_420,
                    mood: 5,
                    tags: ['calm', 'not-a-tag', 'calm'],
                    customTags: ['Sleepy', 'sleepy'],
                    updatedAt: 100,
                },
            ],
        });
        expect(clean.customTags).toEqual(['Valid']);
        expect(clean.entries).toEqual([
            {
                id: 'good',
                date: '2026-12-23',
                timeH: 499_420,
                mood: 5,
                tags: ['calm'],
                customTags: ['Sleepy'],
                updatedAt: 100,
            },
        ]);
    });
});

describe('record store allowlist, commands, and sign-out cleanup', () => {
    const scope: RecordScope = { backend: 'offline', owner: 'local', mode: 'transfem' };
    const ns = recordNamespace(scope);

    it('allowlists hrt-check-ins and commits check-in edits via planEdit', () => {
        expect(allowedKeys(ns).has(nsFor('local', CHECK_IN_STORAGE_SUFFIX))).toBe(true);

        const baseContext = (entries: Record<string, string> = {}) => ({
            scope,
            snapshots: {
                [ns]: { revision: 1, entries },
                [PREFERENCES_NAMESPACE]: { revision: 1, entries: {} },
            },
        });

        const addedTag = planEdit(baseContext(), { kind: 'check-ins', action: 'add-custom-tag', label: 'Acne' }, 1_000);
        const putsAfterTag = addedTag.changes.find(c => c.namespace === ns)!.puts;
        expect(JSON.parse(putsAfterTag['hrt-check-ins'])).toEqual({ entries: [], customTags: ['Acne'] });

        const saved = planEdit(
            baseContext(putsAfterTag),
            {
                kind: 'check-ins',
                action: 'upsert',
                entry: {
                    id: 'ci-a',
                    date: '2026-12-24',
                    timeH: 499_448,
                    mood: 4,
                    tags: ['good_energy', 'high_libido'],
                    customTags: ['Acne'],
                    note: 'Feeling steady',
                },
            },
            2_000,
        );
        const putsAfterSave = saved.changes.find(c => c.namespace === ns)!.puts;
        const state = readRecordState(baseContext(putsAfterSave));
        expect(state.checkIns.customTags).toEqual(['Acne']);
        expect(state.checkIns.entries).toHaveLength(1);
        expect(state.checkIns.entries[0].mood).toBe(4);

        const removedTag = planEdit(
            baseContext(putsAfterSave),
            { kind: 'check-ins', action: 'remove-custom-tag', label: 'Acne' },
            3_000,
        );
        const deletedEntry = planEdit(
            baseContext(removedTag.changes.find(c => c.namespace === ns)!.puts),
            { kind: 'check-ins', action: 'delete', idOrDate: 'ci-a' },
            4_000,
        );
        // Empty store cleans up the storage key completely.
        expect(deletedEntry.changes.find(c => c.namespace === ns)!.removes).toContain('hrt-check-ins');
    });

    it('clears signed-in check-in data on sign-out while preserving local data', () => {
        const storage = memoryStorage();
        const store: DailyCheckInStore = {
            entries: [{ id: '1', date: '2026-12-24', timeH: 499_448, mood: 4, tags: ['calm'] }],
            customTags: ['Migraine'],
        };
        writeCheckInsToStorage(storage, 'alice', store);
        writeCheckInsToStorage(storage, 'local', store);

        clearAccountHealthData(storage, 'alice');
        expect(readCheckInsFromStorage(storage, 'alice')).toEqual({ entries: [], customTags: [] });
        expect(readCheckInsFromStorage(storage, 'local').entries).toHaveLength(1);
    });
});

describe('complete backup round-trip and backward compatibility', () => {
    const now = Date.UTC(2026, 11, 24, 12, 0, 0);

    it('exports explicit empty checkIns so replace clears check-ins, and round-trips when populated', () => {
        const emptyStorage = memoryStorage();
        const emptyBundle = buildCompleteBackupBundleFromStorage(
            emptyStorage,
            'local',
            'transfem',
            emptyActive(),
            new Date(now).toISOString(),
            now,
        );
        expect(emptyBundle.checkIns).toEqual({ entries: [], customTags: [] });

        // Restoring an empty-check-in backup via Replace clears check-ins on the target device.
        const populatedTarget = memoryStorage();
        writeCheckInsToStorage(populatedTarget, 'local', {
            entries: [
                {
                    id: 'old-ci',
                    date: '2026-12-22',
                    timeH: 499_400,
                    mood: 3,
                    tags: ['calm'],
                    updatedAt: now - 50_000,
                },
            ],
            customTags: ['Old tag'],
        });
        const clearedReplace = replaceCompleteBackupBundleToStorage(emptyBundle, {
            storage: populatedTarget,
            owner: 'local',
            mode: 'transfem',
            active: emptyActive(),
            now,
        });
        expect(clearedReplace.applied).toContain('checkIns');
        expect(clearedReplace.checkIns).toEqual({ entries: [], customTags: [] });
        expect(readCheckInsFromStorage(populatedTarget, 'local')).toEqual({ entries: [], customTags: [] });
        expect(populatedTarget.getItem(nsFor('local', CHECK_IN_STORAGE_SUFFIX))).toBeNull();

        const sourceStorage = memoryStorage();
        const sourceStore: DailyCheckInStore = {
            entries: [
                {
                    id: 'ci-1',
                    date: '2026-12-23',
                    timeH: 499_420,
                    mood: 4,
                    tags: ['calm', 'high_libido'],
                    customTags: ['Breast soreness'],
                    note: 'Day 3 after shot',
                    updatedAt: now - 10_000,
                },
            ],
            customTags: ['Breast soreness'],
        };
        writeCheckInsToStorage(sourceStorage, 'local', sourceStore);

        const exported = buildCompleteBackupBundleFromStorage(
            sourceStorage,
            'local',
            'transfem',
            emptyActive(),
            new Date(now).toISOString(),
            now,
        );
        expect(exported.checkIns).toEqual(sourceStore);

        // Merge into target with a different date + older duplicate date
        const targetStorage = memoryStorage();
        writeCheckInsToStorage(targetStorage, 'local', {
            entries: [
                {
                    id: 'ci-old',
                    date: '2026-12-23',
                    timeH: 499_418,
                    mood: 2,
                    tags: ['low_energy'],
                    updatedAt: now - 50_000,
                },
                {
                    id: 'ci-keep',
                    date: '2026-12-20',
                    timeH: 499_350,
                    mood: 3,
                    tags: [],
                    updatedAt: now - 100_000,
                },
            ],
            customTags: ['Night sweats'],
        });

        const preview = inspectCompleteBackupBundle(exported, {
            storage: targetStorage,
            owner: 'local',
            mode: 'transfem',
            active: emptyActive(),
            now,
        });
        expect(preview.ok).toBe(true);
        expect(preview.checkIns).toEqual(sourceStore);

        const merged = mergeCompleteBackupBundleToStorage(exported, {
            storage: targetStorage,
            owner: 'local',
            mode: 'transfem',
            active: emptyActive(),
            now,
        });
        expect(merged.applied).toContain('checkIns');
        expect(merged.updated).toBe(1);
        const afterMerge = readCheckInsFromStorage(targetStorage, 'local');
        expect(afterMerge.entries.map(e => [e.date, e.mood])).toEqual([
            ['2026-12-23', 4],
            ['2026-12-20', 3],
        ]);
        expect(afterMerge.customTags).toEqual(['Night sweats', 'Breast soreness']);

        // Replace overwrites checkIns cleanly
        const replaced = replaceCompleteBackupBundleToStorage(exported, {
            storage: targetStorage,
            owner: 'local',
            mode: 'transfem',
            active: emptyActive(),
            now,
        });
        expect(replaced.applied).toContain('checkIns');
        expect(readCheckInsFromStorage(targetStorage, 'local')).toEqual(sourceStore);

        // Older backup without checkIns leaves existing check-ins untouched on replace
        const legacyWithoutCheckIns = { ...exported };
        delete legacyWithoutCheckIns.checkIns;
        replaceCompleteBackupBundleToStorage(legacyWithoutCheckIns, {
            storage: targetStorage,
            owner: 'local',
            mode: 'transfem',
            active: emptyActive(),
            now,
        });
        expect(readCheckInsFromStorage(targetStorage, 'local')).toEqual(sourceStore);
    });

    it('rejects invalid checkIns in backup validation', () => {
        expect(validateCheckInStoreForBackup({ entries: 'nope' }).errors.length).toBeGreaterThan(0);
        expect(
            validateCheckInStoreForBackup({
                entries: [
                    { id: '1', date: '2026-12-24', timeH: 499_448, mood: 3, tags: [] },
                    { id: '2', date: '2026-12-24', timeH: 499_449, mood: 4, tags: [] },
                ],
                customTags: [],
            }).errors[0],
        ).toContain('duplicates date');

        const badBundle = {
            format: COMPLETE_BACKUP_FORMAT,
            formatVersion: 1,
            createdAt: new Date(now).toISOString(),
            mode: 'transfem',
            modes: {
                transfem: {
                    events: [],
                    labResults: [],
                    doseTemplates: [],
                    quickDoses: [],
                    supplies: [],
                    plan: [],
                    deletions: { events: {}, labResults: {}, doseTemplates: {} },
                },
                transmasc: {
                    events: [],
                    labResults: [],
                    doseTemplates: [],
                    quickDoses: [],
                    supplies: [],
                    plan: [],
                    deletions: { events: {}, labResults: {}, doseTemplates: {} },
                },
            },
            calibration: { method: 'off', historyMode: 'retrospective' },
            preferences: {},
            checkIns: { entries: [{ id: 'bad', date: 'not-a-date', timeH: 0, mood: 9, tags: [] }] },
        };
        expect(() =>
            replaceCompleteBackupBundleToStorage(badBundle, {
                storage: memoryStorage(),
                owner: 'local',
                mode: 'transfem',
                active: emptyActive(),
                now,
            }),
        ).toThrow(/checkIns/);
    });

    it('merges stores without clobbering newer local edits', () => {
        const current: DailyCheckInStore = {
            entries: [{ id: 'a', date: '2026-12-24', timeH: 499_448, mood: 5, tags: ['calm'], updatedAt: 200 }],
            customTags: ['One'],
        };
        const incoming: DailyCheckInStore = {
            entries: [{ id: 'b', date: '2026-12-24', timeH: 499_448, mood: 1, tags: ['anxious'], updatedAt: 100 }],
            customTags: ['one', 'Two'],
        };
        const res = mergeCheckInStores(current, incoming);
        expect(res.updatedEntries).toBe(0);
        expect(res.addedCustomTags).toBe(1);
        expect(res.store.entries[0].mood).toBe(5);
        expect(res.store.customTags).toEqual(['One', 'Two']);
    });

    it('advances updatedAt and id on identical-content LWW merge so older differing backups cannot overwrite later', () => {
        const local: DailyCheckInStore = {
            entries: [{ id: 'a', date: '2026-12-24', timeH: 499_448, mood: 4, tags: ['calm'], updatedAt: 1_000 }],
            customTags: [],
        };
        const newerIdentical: DailyCheckInStore = {
            entries: [{ id: 'b', date: '2026-12-24', timeH: 499_448, mood: 4, tags: ['calm'], updatedAt: 3_000 }],
            customTags: [],
        };
        const olderDifferent: DailyCheckInStore = {
            entries: [{ id: 'c', date: '2026-12-24', timeH: 499_448, mood: 1, tags: ['anxious'], updatedAt: 2_000 }],
            customTags: [],
        };

        const step1 = mergeCheckInStores(local, newerIdentical);
        expect(step1.updatedEntries).toBe(1);
        expect(step1.store.entries[0].updatedAt).toBe(3_000);
        expect(step1.store.entries[0].id).toBe('b');

        const step2 = mergeCheckInStores(step1.store, olderDifferent);
        expect(step2.updatedEntries).toBe(0);
        expect(step2.skippedEntries).toBe(1);
        expect(step2.store.entries[0].mood).toBe(4);
        expect(step2.store.entries[0].updatedAt).toBe(3_000);
    });

    it('reports check-in-only changes in merge preview, replace count, and localized blocked path', () => {
        const src = memoryStorage();
        const dst = memoryStorage();
        const now = Date.UTC(2026, 11, 24, 12, 0, 0);
        const t = (key: string) => (TRANSLATIONS.en as Record<string, string>)[key] ?? key;

        writeCheckInsToStorage(src, 'local', {
            entries: [
                {
                    id: 'ci-only',
                    date: '2026-12-24',
                    timeH: now / 3_600_000,
                    mood: 4,
                    tags: ['calm'],
                    updatedAt: now - 10_000,
                },
            ],
            customTags: ['Morning walk'],
        });

        const bundle = buildCompleteBackupBundleFromStorage(
            src,
            'local',
            'transfem',
            emptyActive(),
            new Date(now).toISOString(),
            now,
        );

        const preview = inspectCompleteBackupBundle(bundle, {
            storage: dst,
            owner: 'local',
            mode: 'transfem',
            active: emptyActive(),
            now,
        });
        expect(preview.stats.added).toBe(1);
        const mergePrompt = describeCompleteBackupPreview(preview, { t, lang: 'en', user: null });
        expect(mergePrompt).not.toContain(t('import.bundle_nothing_new'));
        expect(mergePrompt).toContain('1');

        const replacePrompt = describeCompleteBackupReplace(preview, { t, lang: 'en', user: null });
        expect(replacePrompt).toContain('1 record');

        const merged = mergeCompleteBackupBundleToStorage(bundle, {
            storage: dst,
            owner: 'local',
            mode: 'transfem',
            active: emptyActive(),
            now,
        });
        expect(merged.added).toBe(preview.stats.added);
        expect(merged.applied).toContain('checkIns');

        expect(describeBlockedParts(['checkIns'], t)).toContain('daily check-ins');
    });

    it('rejects duplicate ids, future updatedAt stamps, and invalid per-entry tags/customTags/notes in backup validation', () => {
        const now = Date.UTC(2026, 11, 24, 12, 0, 0);
        const validBase = {
            id: 'ci-1',
            date: '2026-12-24',
            timeH: now / 3_600_000,
            mood: 4,
            tags: ['calm'],
            updatedAt: now - 5_000,
        };

        const dupIds = validateCheckInStoreForBackup(
            {
                entries: [validBase, { ...validBase, date: '2026-12-23' }],
                customTags: [],
            },
            { now, maxClockSkewMs: 300_000 },
        );
        expect(dupIds.store).toBeUndefined();
        expect(dupIds.errors.some(err => err.includes('duplicates id'))).toBe(true);

        const futureStamp = validateCheckInStoreForBackup(
            {
                entries: [{ ...validBase, updatedAt: now + 600_000 }],
                customTags: [],
            },
            { now, maxClockSkewMs: 300_000 },
        );
        expect(futureStamp.store).toBeUndefined();
        expect(futureStamp.errors.some(err => err.includes('clock skew'))).toBe(true);

        const badNested = validateCheckInStoreForBackup(
            {
                entries: [
                    {
                        ...validBase,
                        tags: ['not-a-tag'],
                        customTags: ['ok', 'bad\nline'],
                        note: 'line1\nline2',
                    },
                ],
                customTags: [],
            },
            { now, maxClockSkewMs: 300_000 },
        );
        expect(badNested.store).toBeUndefined();
        expect(badNested.errors.length).toBeGreaterThanOrEqual(3);
    });

    it('resolves deleteDailyCheckIn by id before date and disambiguates duplicate ids in sanitized storage', () => {
        const sanitized = sanitizeCheckInStore({
            entries: [
                { id: 'dup', date: '2026-12-24', timeH: 499_448, mood: 4, tags: [] },
                { id: 'dup', date: '2026-12-23', timeH: 499_424, mood: 3, tags: [] },
            ],
            customTags: [],
        });
        expect(new Set(sanitized.entries.map(e => e.id)).size).toBe(2);

        const store: DailyCheckInStore = {
            entries: [
                { id: '2026-12-23', date: '2026-12-24', timeH: 499_448, mood: 4, tags: [] },
                { id: 'other', date: '2026-12-23', timeH: 499_424, mood: 3, tags: [] },
            ],
            customTags: [],
        };
        const after = deleteDailyCheckIn(store, '2026-12-23');
        expect(after.entries.map(e => e.id)).toEqual(['other']);
    });

    it('rejects impossible civil dates in civilDateToLocalNoon', () => {
        expect(Number.isNaN(civilDateToLocalNoon('2026-02-31').getTime())).toBe(true);
        expect(Number.isNaN(civilDateToLocalNoon('2026-12-24').getTime())).toBe(false);
    });

    it('terminates when disambiguating duplicate 128-character ids in sanitizer and cross-store backup merge', () => {
        const longId = 'x'.repeat(128);
        const sanitized = sanitizeCheckInStore({
            entries: [
                { id: longId, date: '2026-12-24', timeH: 499_448, mood: 4, tags: [] },
                { id: longId, date: '2026-12-23', timeH: 499_424, mood: 3, tags: [] },
                { id: `${longId.slice(0, 117)}:2026-12-23`, date: '2026-12-22', timeH: 499_400, mood: 2, tags: [] },
            ],
            customTags: [],
        });
        expect(sanitized.entries).toHaveLength(3);
        expect(new Set(sanitized.entries.map(e => e.id)).size).toBe(3);
        for (const entry of sanitized.entries) {
            expect(entry.id.length).toBeLessThanOrEqual(128);
        }

        // Reachability through two individually valid stores sharing a 128-char id on different dates.
        const now = Date.UTC(2026, 11, 24, 12, 0, 0);
        const localStorage = memoryStorage();
        const incomingStorage = memoryStorage();
        writeCheckInsToStorage(localStorage, 'local', {
            entries: [
                {
                    id: longId,
                    date: '2026-12-24',
                    timeH: now / 3_600_000,
                    mood: 4,
                    tags: [],
                    updatedAt: now - 20_000,
                },
            ],
            customTags: [],
        });
        writeCheckInsToStorage(incomingStorage, 'local', {
            entries: [
                {
                    id: longId,
                    date: '2026-12-23',
                    timeH: now / 3_600_000 - 24,
                    mood: 5,
                    tags: [],
                    updatedAt: now - 10_000,
                },
            ],
            customTags: [],
        });

        const bundle = buildCompleteBackupBundleFromStorage(
            incomingStorage,
            'local',
            'transfem',
            emptyActive(),
            new Date(now).toISOString(),
            now,
        );
        const merged = mergeCompleteBackupBundleToStorage(bundle, {
            storage: localStorage,
            owner: 'local',
            mode: 'transfem',
            active: emptyActive(),
            now,
        });
        expect(merged.checkIns?.entries).toHaveLength(2);
        expect(new Set(merged.checkIns?.entries.map(e => e.id)).size).toBe(2);
        for (const entry of merged.checkIns!.entries) {
            expect(entry.id.length).toBeLessThanOrEqual(128);
        }
        // Round-trip read from storage must not hang and must preserve 2 unique ids.
        const reloaded = readCheckInsFromStorage(localStorage, 'local');
        expect(reloaded.entries).toHaveLength(2);
        expect(new Set(reloaded.entries.map(e => e.id)).size).toBe(2);
    });

    it('keeps updatedAt strictly monotonic when wall clock stands still or steps backwards, and self-heals bad future stamps', () => {
        const initial = upsertDailyCheckIn(
            { entries: [], customTags: [] },
            { id: 'ci-1', date: '2026-12-24', timeH: 499_448, mood: 3, tags: [] },
            5_000,
        );
        const sameMs = upsertDailyCheckIn(
            initial,
            { id: 'ci-1', date: '2026-12-24', timeH: 499_448, mood: 4, tags: [] },
            5_000,
        );
        expect(sameMs.entries[0].updatedAt).toBeGreaterThan(initial.entries[0].updatedAt!);

        const backwards = upsertDailyCheckIn(
            sameMs,
            { id: 'ci-1', date: '2026-12-24', timeH: 499_448, mood: 5, tags: ['calm'] },
            4_000,
        );
        expect(backwards.entries[0].mood).toBe(5);
        expect(backwards.entries[0].updatedAt).toBeGreaterThan(sameMs.entries[0].updatedAt!);

        // A badly future-stamped entry (>= 5 min ahead of now) self-heals back to `now` on edit
        // so the +1 bump can never exceed the 5-minute clock-skew ceiling.
        const exactBoundary: DailyCheckInStore = {
            entries: [
                {
                    id: 'ci-1',
                    date: '2026-12-24',
                    timeH: 499_448,
                    mood: 2,
                    tags: [],
                    updatedAt: 100_000 + 5 * 60 * 1000,
                },
            ],
            customTags: [],
        };
        const healedBoundary = upsertDailyCheckIn(
            exactBoundary,
            { id: 'ci-1', date: '2026-12-24', timeH: 499_448, mood: 4, tags: [] },
            100_000,
        );
        expect(healedBoundary.entries[0].updatedAt).toBe(100_000);
    });

    it('reports unreadable, future-stamped, duplicate-date, and invalid custom-tag check-in data cleanly on export', () => {
        const now = Date.UTC(2026, 11, 24, 12, 0, 0);
        const corruptStorage = memoryStorage({
            [nsFor('local', CHECK_IN_STORAGE_SUFFIX)]: '{not-json',
        });
        const corruptReport = buildCompleteBackupBundleReportFromStorage(
            corruptStorage,
            'local',
            'transfem',
            emptyActive(),
            new Date(now).toISOString(),
            now,
        );
        expect(corruptReport.invalidRecords).toBeGreaterThanOrEqual(1);
        expect(corruptReport.droppedRecords).toBeGreaterThanOrEqual(corruptReport.invalidRecords);
        expect(corruptReport.issues.some(issue => issue.includes('checkIns'))).toBe(true);

        const mixedStorage = memoryStorage({
            [nsFor('local', CHECK_IN_STORAGE_SUFFIX)]: JSON.stringify({
                entries: [
                    {
                        id: 'valid-older',
                        date: '2026-12-24',
                        timeH: now / 3_600_000,
                        mood: 3,
                        tags: [],
                        updatedAt: now - 20_000,
                    },
                    {
                        id: 'valid-newer',
                        date: '2026-12-24',
                        timeH: now / 3_600_000,
                        mood: 5,
                        tags: ['calm'],
                        updatedAt: now - 10_000,
                    },
                    {
                        id: 'future-entry',
                        date: '2026-12-23',
                        timeH: now / 3_600_000 - 24,
                        mood: 4,
                        tags: [],
                        updatedAt: now + 600_000,
                    },
                ],
                customTags: ['Walk', 'walk', 'bad\ntag'],
            }),
        });
        const mixedReport = buildCompleteBackupBundleReportFromStorage(
            mixedStorage,
            'local',
            'transfem',
            emptyActive(),
            new Date(now).toISOString(),
            now,
        );
        // 1 future entry + 1 invalid tag => invalidRecords = 2; plus 1 collapsed date + 1 dup tag => droppedRecords = 4.
        expect(mixedReport.invalidRecords).toBe(2);
        expect(mixedReport.droppedRecords).toBe(4);
        expect(mixedReport.bundle.checkIns?.entries.map(e => e.id)).toEqual(['valid-newer']);
        expect(mixedReport.bundle.checkIns?.customTags).toEqual(['Walk']);
        // Exported bundle must pass its own importer with zero check-in errors.
        const preview = inspectCompleteBackupBundle(mixedReport.bundle, {
            storage: memoryStorage(),
            owner: 'local',
            mode: 'transfem',
            active: emptyActive(),
            now,
        });
        expect(preview.blocked).not.toContain('checkIns');
    });
});

describe('cat mood glyphs and 10-language check-in copy', () => {
    it('defines all 5 stylized cat glyphs in GLYPHS', () => {
        for (const level of MOOD_LEVELS) {
            const glyph = MOOD_META[level].glyph;
            expect(GLYPHS[glyph].length).toBeGreaterThanOrEqual(4);
        }
    });

    it('authors every check-in key across all 10 supported locales', () => {
        const enKeys = Object.keys(CHECK_IN_COPY.en).sort();
        for (const tag of BUILT_IN_CHECK_IN_TAGS) {
            expect(enKeys).toContain(`checkIn.tag.${tag}`);
        }
        for (const lang of LANG_CODES) {
            const pack = CHECK_IN_COPY[lang] as Record<string, string>;
            expect(Object.keys(pack).sort()).toEqual(enKeys);
            for (const key of enKeys) {
                expect(pack[key]?.trim().length).toBeGreaterThan(0);
            }
        }
        const editorKeys = Object.keys(CHECK_IN_EDITOR_COPY.en).sort();
        for (const lang of LANG_CODES) {
            const pack = CHECK_IN_EDITOR_COPY[lang] as Record<string, string>;
            expect(Object.keys(pack).sort()).toEqual(editorKeys);
            for (const key of editorKeys) {
                expect(pack[key]?.trim().length).toBeGreaterThan(0);
            }
        }
    });
});
