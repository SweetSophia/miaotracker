/** Opaque civil-day refill trigger. No medication names, doses, or quantities cross this port. */
export interface RefillReminderRule {
    supplyKey: string;
    remindDay: number;
    minuteOfDay: number;
}

/** Receipt used to acknowledge presentation of a refill notification in the app. */
export interface RefillReminderOpen {
    token: string;
}

export interface RefillReminderStatus {
    enabled: boolean;
    cleanupPending: boolean;
    notificationsAllowed: boolean;
}

export interface RefillReminderText {
    title: string;
    body: string;
    channel: string;
}
