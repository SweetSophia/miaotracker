// Web builds have no Android ports. The hooks skip subscriptions when their port is null.
export function getAndroidDoseReminders() {
    return null;
}

// These Android hooks import the native storage bridge even before checking capabilities.
export function useAndroidDoseReminders() {
    return null;
}

export function useHormoneWidget() {
    return undefined;
}

export function getDoseWidgetPort() {
    return null;
}

export default function MobileLicenses() {
    return null;
}
