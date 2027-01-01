// SPDX-License-Identifier: MPL-2.0

import { App } from '@capacitor/app';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type {
    RefillReminderOpen,
    RefillReminderRule,
    RefillReminderStatus,
    RefillReminderText,
} from '../contracts/refillReminders';

type RefillScheduleSnapshot = { rules: RefillReminderRule[]; text: RefillReminderText };

interface NativeRefillReminders {
    getStatus(): Promise<RefillReminderStatus>;
    setEnabled(input: { enabled: boolean }): Promise<RefillReminderStatus>;
    syncSchedule(input: RefillScheduleSnapshot): Promise<void>;
    takeOpen(): Promise<{ target: RefillReminderOpen | null }>;
    acknowledgeOpen(input: { token: string }): Promise<void>;
    openSettings(): Promise<void>;
    addListener(event: 'refillReminderOpen', listener: () => void): Promise<PluginListenerHandle>;
}

const PLUGIN = 'HrtRefillReminders';
const native = registerPlugin<NativeRefillReminders>(PLUGIN);

export function getAndroidRefillReminders() {
    if (
        !Capacitor.isNativePlatform() ||
        Capacitor.getPlatform() !== 'android' ||
        !Capacitor.isPluginAvailable(PLUGIN)
    ) {
        return null;
    }
    return native;
}

export function onAndroidRefillReminderResume(listener: () => void) {
    return App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) listener();
    });
}
