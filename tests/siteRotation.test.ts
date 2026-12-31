import { describe, expect, it } from 'vitest';
import {
    ADMINISTRATION_SITES,
    Ester,
    Route,
    isAdministrationSite,
    isSiteRotationRoute,
    type DoseEvent,
} from '../logic';
import { LANG_CODES } from '../src/i18n/languages';
import { SITE_AND_TROUGH_COPY } from '../src/i18n/siteAndTroughCopy';
import { TRANSLATIONS } from '../src/i18n/translations';
import { anonymizeShareEvents } from '../src/services/shareSnapshot';
import { sanitizeShareSnapshot } from '../shareSnapshotSchema';
import {
    buildCompleteBackupBundleFromStorage,
    inspectCompleteBackupBundle,
    mergeCompleteBackupBundleToStorage,
    type CompleteBackupActive,
    type CompleteBackupContext,
} from '../src/utils/backupBundle';
import { sanitizeImportedEvents, type StorageLike } from '../src/utils/backupState';
import { createWidgetUndoReceipt, widgetUndoIds } from '../src/utils/doseWidgets';
import type { PlanItem } from '../src/utils/plan';
import {
    getSiteRotationHint,
    isSiteAllowedForRoute,
    oppositeSite,
    sitesForRoute,
    siteTranslationKey,
} from '../src/utils/siteRotation';
import { emptySyncState, fingerprintState, mergeSyncStates } from '../src/utils/syncMerge';
import { NOW_H, dose } from './helpers';

const createMemoryStorage = (): StorageLike => {
    const map = new Map<string, string>();
    return {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => {
            map.set(key, value);
        },
        removeItem: key => {
            map.delete(key);
        },
    };
};

describe('siteRotation helper', () => {
    it('defines applicable sites only for injection, subcutaneous, and patch routes', () => {
        expect(isSiteRotationRoute(Route.injection)).toBe(true);
        expect(isSiteRotationRoute(Route.sc)).toBe(true);
        expect(isSiteRotationRoute(Route.patchApply)).toBe(true);
        expect(isSiteRotationRoute(Route.oral)).toBe(false);
        expect(isSiteRotationRoute(Route.sublingual)).toBe(false);
        expect(isSiteRotationRoute(Route.gel)).toBe(false);
        expect(isSiteRotationRoute(Route.patchRemove)).toBe(false);

        expect(sitesForRoute(Route.injection)).toEqual([
            'left_thigh',
            'right_thigh',
            'left_glute',
            'right_glute',
            'left_arm',
            'right_arm',
        ]);
        expect(sitesForRoute(Route.sc)).toEqual([
            'left_abdomen',
            'right_abdomen',
            'left_thigh',
            'right_thigh',
            'left_arm',
            'right_arm',
        ]);
        expect(sitesForRoute(Route.patchApply)).toEqual([
            'left_abdomen',
            'right_abdomen',
            'left_glute',
            'right_glute',
            'left_thigh',
            'right_thigh',
            'left_arm',
            'right_arm',
        ]);
        expect(sitesForRoute(Route.oral)).toEqual([]);
    });

    it('pairs every administration site symmetrically with its opposite side', () => {
        for (const site of ADMINISTRATION_SITES) {
            expect(isAdministrationSite(site)).toBe(true);
            const opposite = oppositeSite(site);
            expect(opposite).not.toBe(site);
            expect(oppositeSite(opposite)).toBe(site);
            expect(siteTranslationKey(site)).toBe(`site.${site}`);
        }
        expect(isAdministrationSite('forehead')).toBe(false);
        expect(isAdministrationSite(null)).toBe(false);
        expect(isSiteAllowedForRoute(Route.injection, 'left_abdomen')).toBe(false);
        expect(isSiteAllowedForRoute(Route.sc, 'left_abdomen')).toBe(true);
        // Prototype-named untrusted routes must not crash or return inherited properties.
        expect(sitesForRoute('toString' as Route)).toEqual([]);
        expect(isSiteAllowedForRoute('constructor' as Route, 'left_thigh')).toBe(false);
    });

    it('suggests the opposite side of the most recent sited dose for the same route', () => {
        const events: DoseEvent[] = [
            { ...dose(Route.injection, Ester.EV, 5, NOW_H - 240), id: 'inj-1', site: 'left_thigh' },
            { ...dose(Route.patchApply, Ester.E2, 0, NOW_H - 48), id: 'patch-1', site: 'left_abdomen' },
            { ...dose(Route.injection, Ester.EV, 5, NOW_H - 120), id: 'inj-2', site: 'right_glute' },
            { ...dose(Route.injection, Ester.EV, 5, NOW_H - 12), id: 'inj-unsited' },
            { ...dose(Route.injection, Ester.EV, 5, NOW_H + 24), id: 'inj-future', site: 'left_arm' },
        ];

        const injHint = getSiteRotationHint(Route.injection, events, { beforeTimeH: NOW_H });
        expect(injHint).toEqual({
            lastSite: 'right_glute',
            lastTimeH: NOW_H - 120,
            suggestedSite: 'left_glute',
        });

        const patchHint = getSiteRotationHint(Route.patchApply, events, { beforeTimeH: NOW_H });
        expect(patchHint).toEqual({
            lastSite: 'left_abdomen',
            lastTimeH: NOW_H - 48,
            suggestedSite: 'right_abdomen',
        });

        // Excluding the event being edited falls back to the earlier sited injection.
        const editHint = getSiteRotationHint(Route.injection, events, {
            beforeTimeH: NOW_H - 120,
            excludeEventId: 'inj-2',
        });
        expect(editHint).toEqual({
            lastSite: 'left_thigh',
            lastTimeH: NOW_H - 240,
            suggestedSite: 'right_thigh',
        });

        expect(getSiteRotationHint(Route.oral, events, { beforeTimeH: NOW_H })).toBeNull();
        expect(getSiteRotationHint(Route.sc, events, { beforeTimeH: NOW_H })).toBeNull();
    });

    it('breaks equal-timestamp ties deterministically and falls back if the prior site is outside the route list', () => {
        const tied: DoseEvent[] = [
            { ...dose(Route.sc, Ester.E2, 2, NOW_H - 10), id: 'a', updatedAt: 100, site: 'left_abdomen' },
            { ...dose(Route.sc, Ester.E2, 2, NOW_H - 10), id: 'b', updatedAt: 200, site: 'right_thigh' },
        ];
        expect(getSiteRotationHint(Route.sc, tied, { beforeTimeH: NOW_H })?.suggestedSite).toBe('left_thigh');

        const legacyMismatch: DoseEvent[] = [
            { ...dose(Route.injection, Ester.EV, 5, NOW_H - 10), id: 'm', site: 'left_abdomen' },
        ];
        expect(getSiteRotationHint(Route.injection, legacyMismatch, { beforeTimeH: NOW_H })?.suggestedSite).toBe(
            'left_thigh',
        );
        expect(getSiteRotationHint(Route.injection, legacyMismatch, { beforeTimeH: Number.NaN })).toBeNull();
    });
});

describe('site persistence, sync, backup, and share privacy', () => {
    it('sanitizes valid sites on rotation routes and drops invalid or mismatched ones', () => {
        const sanitized = sanitizeImportedEvents([
            { ...dose(Route.injection, Ester.EV, 5, NOW_H - 24), id: 'ok-inj', site: 'left_thigh' },
            { ...dose(Route.patchApply, Ester.E2, 0, NOW_H - 20), id: 'ok-patch', site: 'right_abdomen' },
            { ...dose(Route.injection, Ester.EV, 5, NOW_H - 16), id: 'bad-val', site: 'not_a_site' },
            { ...dose(Route.injection, Ester.EV, 5, NOW_H - 14), id: 'bad-im-site', site: 'left_abdomen' },
            { ...dose(Route.oral, Ester.E2, 2, NOW_H - 12), id: 'bad-route', site: 'left_thigh' },
            { ...dose(Route.injection, Ester.EV, 5, NOW_H - 10), id: 'null-site', site: null },
        ]);
        expect(sanitized.find(e => e.id === 'ok-inj')?.site).toBe('left_thigh');
        expect(sanitized.find(e => e.id === 'ok-patch')?.site).toBe('right_abdomen');
        expect(sanitized.find(e => e.id === 'bad-val')?.site).toBeUndefined();
        expect(sanitized.find(e => e.id === 'bad-im-site')?.site).toBeUndefined();
        expect(sanitized.find(e => e.id === 'bad-route')?.site).toBeUndefined();
        expect(sanitized.find(e => e.id === 'null-site')?.site).toBeUndefined();
    });

    it('round-trips site through complete backup bundles and rejects invalid site entries', () => {
        const storage = createMemoryStorage();
        const now = 1_700_000_200_000;
        const sitedEvent: DoseEvent = {
            ...dose(Route.injection, Ester.EV, 5, NOW_H - 24),
            id: 'site-backup-1',
            site: 'left_glute',
            updatedAt: 1_700_000_000_000,
        };
        const sourceActive: CompleteBackupActive = {
            events: [sitedEvent],
            labResults: [],
            doseTemplates: [],
            quickDoses: [],
            supplies: [],
            plan: [],
            weight: 65,
            pkParams: null,
            calibrationMethod: 'off',
            calibrationHistoryMode: 'retrospective',
        };
        const bundle = buildCompleteBackupBundleFromStorage(
            storage,
            'local',
            'transfem',
            sourceActive,
            new Date(1_700_000_100_000).toISOString(),
            now,
        );
        expect(bundle.modes.transfem.events?.[0].site).toBe('left_glute');

        const targetStorage = createMemoryStorage();
        const targetCtx: CompleteBackupContext = {
            storage: targetStorage,
            owner: 'local',
            mode: 'transfem',
            active: { ...sourceActive, events: [] },
            now,
        };
        const merged = mergeCompleteBackupBundleToStorage(bundle, targetCtx);
        expect(merged.blocked).toEqual([]);
        expect(merged.modes.transfem?.events?.[0].site).toBe('left_glute');

        const corrupted = structuredClone(bundle);
        (corrupted.modes.transfem.events![0] as unknown as Record<string, unknown>).site = 'invalid_zone';
        const preview = inspectCompleteBackupBundle(corrupted, targetCtx);
        expect(preview.blocked).toContain('transfem.events');

        const wrongRoute = structuredClone(bundle);
        wrongRoute.modes.transfem.events![0].route = Route.oral;
        const wrongRoutePreview = inspectCompleteBackupBundle(wrongRoute, targetCtx);
        expect(wrongRoutePreview.blocked).toContain('transfem.events');

        const disallowedForRoute = structuredClone(bundle);
        disallowedForRoute.modes.transfem.events![0].site = 'left_abdomen';
        expect(inspectCompleteBackupBundle(disallowedForRoute, targetCtx).blocked).toContain('transfem.events');

        // Explicit `site: null` from external serializers is treated as absent, matching `assay: null`.
        const nullSite = structuredClone(bundle);
        (nullSite.modes.transfem.events![0] as unknown as Record<string, unknown>).site = null;
        const nullSitePreview = inspectCompleteBackupBundle(nullSite, targetCtx);
        expect(nullSitePreview.blocked).toEqual([]);
        const nullSiteMerged = mergeCompleteBackupBundleToStorage(nullSite, {
            ...targetCtx,
            storage: createMemoryStorage(),
        });
        expect(nullSiteMerged.modes.transfem?.events?.[0].site).toBeUndefined();

        // Equal-timestamp divergence on `site` triggers a conflict block in complete-backup merge,
        // while a newer timestamp propagates updates and clears cleanly.
        const divergentLocal: CompleteBackupActive = {
            ...sourceActive,
            events: [{ ...sitedEvent, site: 'right_glute' }],
        };
        const conflictPreview = inspectCompleteBackupBundle(bundle, {
            ...targetCtx,
            storage: createMemoryStorage(),
            active: divergentLocal,
        });
        expect(conflictPreview.blocked).toContain('transfem.events');

        const newerClearedBundle = structuredClone(bundle);
        delete newerClearedBundle.modes.transfem.events![0].site;
        newerClearedBundle.modes.transfem.events![0].updatedAt = sitedEvent.updatedAt! + 1000;
        const clearedMerge = mergeCompleteBackupBundleToStorage(newerClearedBundle, {
            ...targetCtx,
            storage: createMemoryStorage(),
            active: sourceActive,
        });
        expect(clearedMerge.blocked).toEqual([]);
        expect(clearedMerge.modes.transfem?.events?.[0].site).toBeUndefined();
    });

    it('syncs site additions, edits, and clears while treating omitted site identically to undefined', () => {
        const base = { ...dose(Route.injection, Ester.EV, 5, NOW_H - 24), id: 'sync-1' };
        const withEvent = (ev: object) => {
            const st = emptySyncState();
            st.modes.transfem.events = [ev];
            return st;
        };

        expect(fingerprintState(withEvent({ ...base }))).toBe(
            fingerprintState(withEvent({ ...base, site: undefined })),
        );
        // Invalid or non-rotation-route site tags hash identically to absent so sync never churns after sanitize.
        expect(fingerprintState(withEvent({ ...base }))).toBe(
            fingerprintState(withEvent({ ...base, site: 'unknown_future_site' })),
        );
        const oralBase = { ...dose(Route.oral, Ester.E2, 2, NOW_H - 24), id: 'sync-oral' };
        expect(fingerprintState(withEvent(oralBase))).toBe(
            fingerprintState(withEvent({ ...oralBase, site: 'left_thigh' })),
        );
        const protoRoute = { ...dose('toString' as Route, Ester.E2, 2, NOW_H - 24), id: 'sync-proto' };
        expect(fingerprintState(withEvent(protoRoute))).toBe(
            fingerprintState(withEvent({ ...protoRoute, site: 'left_thigh' })),
        );

        const added = mergeSyncStates(
            withEvent({ ...base, updatedAt: 1 }),
            withEvent({ ...base, site: 'right_thigh', updatedAt: 2 }),
        );
        expect(added.localChanged).toBe(true);
        expect(added.merged.modes.transfem.events[0].site).toBe('right_thigh');

        const cleared = mergeSyncStates(
            withEvent({ ...base, site: 'right_thigh', updatedAt: 2 }),
            withEvent({ ...base, updatedAt: 3 }),
        );
        expect(cleared.localChanged).toBe(true);
        expect(cleared.merged.modes.transfem.events[0].site).toBeUndefined();
    });

    it('keeps widget undo receipts backward compatible when site is omitted and invalidates undo after a site edit', () => {
        const plain: DoseEvent = { ...dose(Route.injection, Ester.EV, 5, NOW_H), id: 'w-1', updatedAt: 1000 };
        const withUndefined: DoseEvent = { ...plain, site: undefined };
        const withSite: DoseEvent = { ...plain, site: 'left_thigh' };

        const plainReceipt = createWidgetUndoReceipt(1000, [plain]);
        expect(plainReceipt.contentHash).toBe(createWidgetUndoReceipt(1000, [withUndefined]).contentHash);
        expect(createWidgetUndoReceipt(1000, [withSite]).contentHash).not.toBe(plainReceipt.contentHash);

        const slot = '2026-10-06T08:00';
        const item: PlanItem = {
            id: 'plan-w1',
            route: Route.injection,
            ester: Ester.EV,
            doseMG: 5,
            everyDays: 5,
            timesPerDay: 1,
            extras: {},
            outcomes: [{ slot, eventId: plain.id, widgetUndo: plainReceipt }],
        };
        const row = {
            id: 'plan-w1',
            slot,
            day: '2026-10-06',
            time: '08:00',
            ms: Math.round(NOW_H * 3_600_000),
            status: 'logged' as const,
            event: plain,
        };
        expect(widgetUndoIds(item, row, [plain])).toEqual([plain.id]);
        expect(widgetUndoIds(item, { ...row, event: withSite }, [withSite])).toBeUndefined();
    });

    it('strips personal site tags before sealing public dosage share snapshots', () => {
        const events: DoseEvent[] = [
            { ...dose(Route.injection, Ester.EV, 5, NOW_H - 24), id: 'private-site', site: 'left_glute' },
        ];
        const shared = anonymizeShareEvents(events);
        expect('site' in shared[0]).toBe(false);

        const checked = sanitizeShareSnapshot({
            version: 1,
            mode: 'transfem',
            timezone: 'UTC',
            createdAt: Date.now(),
            events: shared,
            simulation: null,
        });
        expect(checked.error).toBeUndefined();
        expect(checked.snapshot?.events).toHaveLength(1);

        // Even if an event still carries `site` directly into sanitizeShareSnapshot, the allowlist strips it.
        const rawChecked = sanitizeShareSnapshot({
            version: 1,
            mode: 'transfem',
            timezone: 'UTC',
            createdAt: Date.now(),
            events: [{ ...events[0], site: 'left_glute' }],
            simulation: null,
        });
        expect(rawChecked.error).toBeUndefined();
        expect(rawChecked.snapshot?.events).toHaveLength(1);
        expect('site' in rawChecked.snapshot!.events[0]).toBe(false);
    });
});

describe('SITE_AND_TROUGH_COPY parity', () => {
    const placeholders = (text: string) => [...text.matchAll(/\{[^}]+\}/g)].map(m => m[0]).sort();

    it('defines non-empty copy with matching placeholders and composes into TRANSLATIONS across all 10 locales', () => {
        const enKeys = Object.keys(SITE_AND_TROUGH_COPY.en).sort();
        for (const lang of LANG_CODES) {
            const pack = SITE_AND_TROUGH_COPY[lang] as Record<string, string>;
            const composed = TRANSLATIONS[lang] as Record<string, string>;
            expect(Object.keys(pack).sort(), lang).toEqual(enKeys);
            for (const key of enKeys) {
                expect(pack[key].trim(), `${lang} ${key}`).toBeTruthy();
                expect(composed[key], `composed ${lang} ${key}`).toBe(pack[key]);
                expect(placeholders(pack[key]), `${lang} ${key}`).toEqual(
                    placeholders(SITE_AND_TROUGH_COPY.en[key as keyof typeof SITE_AND_TROUGH_COPY.en]),
                );
            }
        }
    });
});
