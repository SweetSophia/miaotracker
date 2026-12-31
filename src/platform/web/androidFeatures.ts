// Web builds have no Android ports. The hooks skip subscriptions when their port is null.
export function getAndroidAppDisguise() {
    return null;
}

export function useAndroidAppDisguise() {
    return null;
}

export function getAndroidDoseReminders() {
    return null;
}

// Match each Android hook’s return value when its feature is unavailable.
export function useAndroidDoseReminders() {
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
