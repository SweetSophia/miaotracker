import { createWebRuntime, type ApplicationRuntime } from './runtime';
import { getBuildTarget } from '../platform/runtime';
import { createAndroidLanguage } from '../platform/capacitor/androidLanguage';
import { preferredLanguage } from '../i18n/preferredLanguage';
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
    const language = getBuildTarget() === 'mobile' && createAndroidLanguage();
    if (language) {
        runtime.setSystemLanguage(
            preferredLanguage(navigator.languages?.length ? navigator.languages : [navigator.language]),
        );
        await connectAndroidLanguage(runtime, language, storage);
    }
    return runtime;
}
