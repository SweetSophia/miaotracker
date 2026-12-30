// SPDX-License-Identifier: MPL-2.0

import { Capacitor } from '@capacitor/core';
import { getBuildTarget } from './runtime';
import { HAPTICS_PLUGIN, triggerAndroidHaptic, type HapticStyle } from './capacitor/haptics';
import { notifyAndroidFirstPaint } from './capacitor';
import { NATIVE_STORAGE_PLUGIN } from './capacitor/bridge';

export type { HapticStyle };

export function triggerHaptic(style: HapticStyle): void {
    if (
        getBuildTarget() === 'mobile' &&
        Capacitor.isNativePlatform() &&
        Capacitor.getPlatform() === 'android' &&
        Capacitor.isPluginAvailable(HAPTICS_PLUGIN)
    ) {
        triggerAndroidHaptic(style);
    }
}

export function notifyFirstPaintReady(): void {
    if (
        getBuildTarget() === 'mobile' &&
        Capacitor.isNativePlatform() &&
        Capacitor.getPlatform() === 'android' &&
        Capacitor.isPluginAvailable(NATIVE_STORAGE_PLUGIN)
    ) {
        void notifyAndroidFirstPaint().catch(() => undefined);
    }
}
