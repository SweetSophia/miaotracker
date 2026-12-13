import { isLangCode } from '../i18n/languages';
import { ANDROID_LOCALES, matchLanguage, preferredLanguage } from '../i18n/preferredLanguage';
import type { AndroidLanguagePort } from '../platform/contracts/androidLanguage';
import { planRecordOperation } from '../records';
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
    const saved = () => runtime.getState().preferences['hrt-lang'];
    let observed = saved();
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
    let importing: string | null = null;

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

    async function reconcile() {
        const before = saved();
        if (pendingEdit && supportsOverrides) persist(pendingChoice(before));
        const { systemLocales, appLocales } = await languageCall(port.read());
        supportsOverrides = appLocales !== undefined;
        runtime.setSystemLanguage(preferredLanguage(systemLocales.split(',')));
        if (appLocales === undefined || saved() !== before) return;

        const local = isLangCode(before) ? before : 'system';
        const android = matchLanguage(appLocales.split(',')) ?? 'system';
        // A confirmed edit wins until synced, even if a failed write was
        // followed by a switch back to the original choice. On first launch
        // migrate a legacy choice only if Android has no override.
        const push = pendingEdit || (last === null ? android === 'system' : local !== last);
        if (local !== android) {
            if (push) {
                await languageCall(port.write(local === 'system' ? '' : ANDROID_LOCALES[local]));
            } else {
                importing = android;
                try {
                    const receipt = await runtime.controller.dispatch(context =>
                        planRecordOperation(context, storage => {
                            // A newer manual selection may already be queued.
                            if (pendingEdit || storage.getItem('hrt-lang') !== (before ?? null)) return false;
                            if (android === 'system') storage.removeItem('hrt-lang');
                            else storage.setItem('hrt-lang', android);
                            return true;
                        }),
                    );
                    if (!receipt.active || !receipt.result) return;
                } finally {
                    importing = null;
                }
            }
        }
        const agreed = push ? local : android;
        // A newer selection may already have saved its pending marker.
        if ((saved() ?? 'system') !== agreed) return;
        agree(agreed);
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
        if (observed === saved()) return;
        observed = saved();
        if (!pendingEdit && (observed ?? 'system') === importing) {
            // Even a concurrent local edit matching the import is an agreement.
            agree(importing);
            return;
        }
        pendingEdit = true;
        if (supportsOverrides) persist(pendingChoice(observed));
        refresh();
    });
    port.listen(refresh);
    refresh();
    await pending;
}
