import { isLangCode } from '../i18n/languages';
import { ANDROID_LOCALES, matchLanguage, preferredLanguage } from '../i18n/preferredLanguage';
import type { AndroidLanguagePort } from '../platform/contracts/androidLanguage';
import { planRecordOperation } from '../records';
import type { ApplicationRuntime } from './runtime';

// Device-only checkpoint. An empty Android override can mean either an upgrade
// from an older app or an intentional reset in Settings while the app was shut.
const LAST_SYNC = 'app-android-language-sync';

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
    let pendingEdit = false;
    let last: string | null = null;
    try {
        const checkpoint = device.getItem(LAST_SYNC);
        if (checkpoint === 'system' || isLangCode(checkpoint)) last = checkpoint;
    } catch {
        // Continue with an in-memory checkpoint if device storage is unavailable.
        console.warn('Unable to read the Android language checkpoint');
    }

    async function reconcile() {
        const before = saved();
        const { systemLocales, appLocales } = await languageCall(port.read());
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
            }
        }
        const agreed = push ? local : android;
        // The subscription also observes our own pull. Clear it only if
        // another selection hasn't overtaken this operation.
        if ((saved() ?? 'system') === agreed) pendingEdit = false;
        if (last !== agreed) {
            last = agreed;
            try {
                device.setItem(LAST_SYNC, agreed);
            } catch {
                console.warn('Unable to save the Android language checkpoint');
            }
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
        if (observed === saved()) return;
        observed = saved();
        pendingEdit = true;
        refresh();
    });
    port.listen(refresh);
    refresh();
    await pending;
}
