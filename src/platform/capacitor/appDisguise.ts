// SPDX-License-Identifier: MPL-2.0

import { App } from '@capacitor/app';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export const APP_DISGUISE_PLUGIN = 'HrtAppDisguise';

export interface AppDisguiseState {
    disguised: boolean;
}

export interface AppDisguisePort {
    getState(): Promise<AppDisguiseState>;
    setDisguised(input: { disguised: boolean }): Promise<AppDisguiseState>;
}

let plugin: AppDisguisePort | undefined;
const getPlugin = () => (plugin ??= registerPlugin<AppDisguisePort>(APP_DISGUISE_PLUGIN));

const appDisguise: AppDisguisePort = {
    getState: () => getPlugin().getState(),
    setDisguised: input => getPlugin().setDisguised(input),
};

export function getAndroidAppDisguise(): AppDisguisePort | null {
    if (
        !Capacitor.isNativePlatform() ||
        Capacitor.getPlatform() !== 'android' ||
        !Capacitor.isPluginAvailable(APP_DISGUISE_PLUGIN)
    ) {
        return null;
    }
    return appDisguise;
}

export function onAndroidDisguiseResume(listener: () => void): Promise<PluginListenerHandle> {
    return App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) listener();
    });
}
