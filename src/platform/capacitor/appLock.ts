// SPDX-License-Identifier: MPL-2.0

import { App } from '@capacitor/app';
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { AppLockPort } from '../contracts/appLock';

const PLUGIN = 'HrtAppLock';
const native = registerPlugin<AppLockPort>(PLUGIN);

export function getAndroidAppLock(): AppLockPort | null {
    if (
        !Capacitor.isNativePlatform() ||
        Capacitor.getPlatform() !== 'android' ||
        !Capacitor.isPluginAvailable(PLUGIN)
    ) {
        return null;
    }
    return native;
}

export function onAndroidAppLockResume(listener: () => void) {
    return App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) listener();
    });
}
