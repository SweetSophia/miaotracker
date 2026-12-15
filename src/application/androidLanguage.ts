// SPDX-License-Identifier: MPL-2.0

import { isLangCode } from '../i18n/languages';
import { ANDROID_LOCALES, matchLanguage, preferredLanguage } from '../i18n/preferredLanguage';
import type { AndroidLanguagePort } from '../platform/contracts/androidLanguage';
import { planRecordOperation } from '../records';
import { PREFERENCES_NAMESPACE } from '../records/scope';
import type { ApplicationRuntime } from './runtime';

// Device-only checkpoint. An empty Android override can mean either an upgrade
// from an older app or an intentional reset in Settings while the app was shut.
// Keep a pending edit and an agreement mutually exclusive in one storage slot.
const CHECKPOINT = 'app-android-language-sync';
const pendingChoice = (value: string | undefined) => `pending:${isLangCode(value) ? value : 'system'}`;

async function languageCall<T>(operation: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Android language service did not respond')), 1500);
    });
    try {
        return await Promise.race([operation, timeout]);
    } finally {
        clearTimeout(timer);
    }
}

/** One connection per runtime, before React mounts or publishes a shortcut. */
export async function connectAndroidLanguage(
    runtime: ApplicationRuntime,
    port: AndroidLanguagePort,
    device: Pick<Storage, 'getItem' | 'setItem'>,
) {
    const saved = (): string | undefined => runtime.getState().preferences['hrt-lang'];
    let observed = saved();
    let handledSelection = runtime.getState().unpublishedLanguageSelection;
    let editVersion = 0;
    let scopeVersion = 0;
    let loading = false;
    let persisted: string | null = null;
    try {
        persisted = device.getItem(CHECKPOINT);
    } catch {
        // Continue with an in-memory checkpoint if device storage is unavailable.
        console.warn('Unable to read the Android language checkpoint');
    }
    let last = persisted === 'system' || isLangCode(persisted) ? persisted : null;
    let pendingEdit = persisted === pendingChoice(observed);
    let supportsOverrides = true;
    let importing: { revision: number; choice: string } | undefined;

    function persist(value: string) {
        if (value === persisted) return;
        try {
            device.setItem(CHECKPOINT, value);
            persisted = value;
        } catch {
            // Retry on refresh even if the in-memory agreement hasn't changed.
            console.warn('Unable to save the Android language checkpoint');
        }
    }

    function agree(value: string) {
        pendingEdit = false;
        last = value;
        persist(value);
    }

    function markPending(value: string | undefined) {
        editVersion++;
        pendingEdit = true;
        if (supportsOverrides) persist(pendingChoice(value));
    }

    async function reconcile() {
        const version = editVersion;
        const scope = scopeVersion;
        const before = saved();
        if (!loading && pendingEdit && supportsOverrides) persist(pendingChoice(before));
        const { systemLocales, appLocales } = await languageCall(port.read());
        supportsOverrides = appLocales !== undefined;
        // The retry screen needs the phone language even without a usable record store.
        runtime.setSystemLanguage(preferredLanguage(systemLocales.split(',')));
        if (appLocales === undefined || loading || scope !== scopeVersion || editVersion !== version || importing)
            return;

        const local = isLangCode(before) ? before : 'system';
        const android = matchLanguage(appLocales.split(',')) ?? 'system';
        // A confirmed edit wins until synced, even if a failed write was
        // followed by a switch back to the original choice. On first launch
        // migrate a legacy choice only if Android has no override.
        const push = pendingEdit || (last === null ? android === 'system' : local !== last);
        if (local !== android) {
            if (!push) return importChoice(before, android);
            await languageCall(port.write(local === 'system' ? '' : ANDROID_LOCALES[local]));
        }
        // Switching modes invalidates a read, but the language write applies
        // across modes. Only a newer language edit supersedes its acknowledgement.
        if (editVersion === version) agree(local);
    }

    async function importChoice(before: string | undefined, choice: string) {
        try {
            const receipt = await runtime.controller.dispatch(
                context =>
                    planRecordOperation(context, storage => {
                        // A newer manual selection may already be queued.
                        if (pendingEdit || storage.getItem('hrt-lang') !== (before ?? null)) return false;
                        if (choice === 'system') storage.removeItem('hrt-lang');
                        else storage.setItem('hrt-lang', choice);
                        return true;
                    }),
                async context => {
                    // Only a mutation admitted by the controller owns the next revision.
                    importing = { revision: context.snapshots[PREFERENCES_NAMESPACE].revision + 1, choice };
                },
            );
            // A switched-out scope still committed. Keep the revision until
            // the new scope publishes the shared preferences.
            if (receipt.result && !receipt.active) agree(choice);
        } catch (error) {
            importing = undefined;
            throw error;
        }
    }

    // Android also reports our own writes through onConfigurationChanged.
    // Serialize the two directions and re-read after any intervening changes.
    let pending = Promise.resolve();
    let queued = false;
    function refresh() {
        if (queued) return;
        queued = true;
        pending = pending
            .then(() => {
                queued = false;
                return reconcile();
            })
            .catch(() => {
                // Language services must never block access to local records.
                // Keep the confirmed choice and retry on the next resume.
                console.warn('Unable to synchronize Android language');
            });
    }
    runtime.subscribe(() => {
        const state = runtime.controller.getState();
        const selection = runtime.getState().unpublishedLanguageSelection;
        const hasSelection = selection !== handledSelection;
        if (state.status !== 'ready') {
            loading = true;
            // The store is still processing queued work from the previous mode.
            // Block its imports now, then reconcile once the new snapshot arrives.
            if (hasSelection && selection) markPending(selection.value);
            return;
        }
        if (loading) {
            loading = false;
            scopeVersion++;
            refresh();
        }
        handledSelection = selection;
        if (importing && state.snapshots[PREFERENCES_NAMESPACE].revision >= importing.revision) {
            // A mode switch may coalesce the import and later preference commits.
            // Compare against the committed language, even if a newer edit reverted it.
            const { choice } = importing;
            importing = undefined;
            observed = choice === 'system' ? undefined : choice;
            if (!hasSelection && observed === saved()) {
                agree(choice);
                refresh();
                return;
            }
        }
        if (!hasSelection && observed === saved()) return;
        observed = saved();
        markPending(observed);
        refresh();
    });
    port.listen(refresh);
    refresh();
    await pending;
}
