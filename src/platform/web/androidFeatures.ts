// Web builds have no Android ports. The hooks skip subscriptions when their port is null.
export function getAndroidDoseReminders() {
    return null;
}

export function onAndroidReminderResume() {
    throw new Error('Android reminder resume requires a native reminder port');
}

export function getDoseWidgetPort() {
    return null;
}

export default function MobileLicenses() {
    return null;
}
