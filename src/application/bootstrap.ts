import { createWebRuntime, type ApplicationRuntime } from './runtime';
import { createAndroidLanguage } from '../platform/capacitor/androidLanguage';
import { browserLanguage } from '../i18n/preferredLanguage';
import { connectAndroidLanguage } from './androidLanguage';

/** Await the selected store; a native failure must never select an empty web store. */
export async function createApplicationRuntime(
    storage: Storage,
    backend: string,
    locks?: LockManager,
): Promise<ApplicationRuntime> {
    let runtime: ApplicationRuntime;
    if (typeof __HRT_NATIVE_RECORDS__ !== 'undefined' && __HRT_NATIVE_RECORDS__) {
        const { createNativeRuntime } = await import('./nativeRuntime');
        runtime = await createNativeRuntime(storage);
    } else {
        runtime = await createWebRuntime(storage, backend, locks);
    }
    // Let Vite remove the Android bridge and reconciliation code from the web build.
    if (typeof __HRT_BUILD_TARGET__ !== 'undefined' && __HRT_BUILD_TARGET__ === 'mobile') {
        const language = createAndroidLanguage();
        if (language) {
            runtime.setSystemLanguage(browserLanguage(navigator));
            await connectAndroidLanguage(runtime, language, storage);
        }
    }
    return runtime;
}
