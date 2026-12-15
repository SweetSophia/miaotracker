// SPDX-License-Identifier: MPL-2.0

import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { AndroidLanguagePort } from '../contracts/androidLanguage';

const PLUGIN = 'HrtAppLanguage';

export function createAndroidLanguage(): AndroidLanguagePort | undefined {
    if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable(PLUGIN)) return;
    const bridge = registerPlugin<{
        read: AndroidLanguagePort['read'];
        write(options: { tag: string }): Promise<void>;
        addListener(event: 'change', refresh: () => void): Promise<PluginListenerHandle>;
    }>(PLUGIN);
    return {
        read: () => bridge.read(),
        write: tag => bridge.write({ tag }),
        listen(refresh) {
            void bridge
                .addListener('change', refresh)
                .catch(() => console.warn('Android language listener unavailable'));
        },
    };
}
