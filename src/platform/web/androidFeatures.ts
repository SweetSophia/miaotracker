// Web builds have no Android ports. Keep this stub mirrored to every export of
// the Android-only modules replaced by vite.config.ts aliases.
export function getAndroidAppDisguise() {
    return null;
}

export async function onAndroidDisguiseResume() {
    return { remove: async () => undefined };
}

export function useAndroidAppDisguise() {
    return null;
}

export function getAndroidAppLock() {
    return null;
}

export async function onAndroidAppLockResume() {
    return { remove: async () => undefined };
}

export function useAndroidAppLock() {
    return null;
}

export function getAndroidDoseReminders() {
    return null;
}

export function getAndroidRefillReminders() {
    return null;
}

export async function onAndroidRefillReminderResume() {
    return { remove: async () => undefined };
}

// Match each Android hook’s return value when its feature is unavailable.
export function useAndroidDoseReminders() {
    return null;
}

export function useAndroidRefillReminders() {
    return null;
}

export function useHormoneWidget() {
    return undefined;
}

export function useAndroidUpdates() {
    return undefined;
}

export function useDoseWidgets() {
    return null;
}

export function getBackPort() {
    return null;
}

// Keep useLauncherShortcut's active-editor guard in the web Quick Log fallback.
export function getLauncherShortcutPort() {
    return null;
}

export function connectLaunchActions() {
    return () => undefined;
}

export function createAndroidLanguage() {
    return undefined;
}

export async function connectAndroidLanguage() {
    return undefined;
}

export function triggerHaptic() {
    return undefined;
}

export function notifyFirstPaintReady() {
    return undefined;
}

export default function MobileLicenses() {
    return null;
}
