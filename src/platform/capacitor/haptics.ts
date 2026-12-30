// SPDX-License-Identifier: MPL-2.0

import { registerPlugin } from '@capacitor/core';

export const HAPTICS_PLUGIN = 'HrtHaptics';

export type HapticStyle = 'tick' | 'confirm' | 'select' | 'warning';

interface HrtHapticsPlugin {
    impact(options: { style: HapticStyle }): Promise<void>;
}

let plugin: HrtHapticsPlugin | undefined;
const getPlugin = () => (plugin ??= registerPlugin<HrtHapticsPlugin>(HAPTICS_PLUGIN));

export function triggerAndroidHaptic(style: HapticStyle): void {
    void getPlugin()
        .impact({ style })
        .catch(() => undefined);
}
