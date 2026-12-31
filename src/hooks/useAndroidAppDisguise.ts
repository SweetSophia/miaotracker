// SPDX-License-Identifier: MPL-2.0

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PluginListenerHandle } from '@capacitor/core';
import { getAndroidAppDisguise, onAndroidDisguiseResume } from '../platform/capacitor/appDisguise';
import { triggerHaptic } from '../platform/haptics';

export type AppDisguiseFeedback = 'enabled' | 'disabled' | 'readError' | 'writeError' | null;

export interface AndroidAppDisguise {
    /** Null while the initial Android PackageManager read is in flight or failed. */
    disguised: boolean | null;
    pending: boolean;
    feedback: AppDisguiseFeedback;
    setDisguised(next: boolean): void;
    retry(): void;
}

export function useAndroidAppDisguise(): AndroidAppDisguise | null {
    const [port] = useState(getAndroidAppDisguise);
    const [disguised, setDisguisedState] = useState<boolean | null>(null);
    const [pending, setPending] = useState(false);
    const [feedback, setFeedback] = useState<AppDisguiseFeedback>(null);
    const updating = useRef(false);
    const stopped = useRef(false);
    const seq = useRef(0);

    const refresh = useCallback(() => {
        if (!port || updating.current) return;
        const requestId = ++seq.current;
        void port
            .getState()
            .then(state => {
                if (!stopped.current && !updating.current && seq.current === requestId) {
                    setDisguisedState(Boolean(state?.disguised));
                    setFeedback(prev => (prev === 'readError' ? null : prev));
                }
            })
            .catch(() => {
                if (!stopped.current && !updating.current && seq.current === requestId) {
                    setFeedback('readError');
                }
            });
    }, [port]);

    useEffect(() => {
        if (!port) return;
        stopped.current = false;
        let resumeHandle: PluginListenerHandle | null = null;
        refresh();
        void onAndroidDisguiseResume(refresh)
            .then(handle => {
                if (stopped.current) void handle.remove();
                else resumeHandle = handle;
            })
            .catch(() => undefined);
        return () => {
            stopped.current = true;
            if (resumeHandle) void resumeHandle.remove();
        };
    }, [port, refresh]);

    const setDisguised = useCallback(
        (next: boolean) => {
            if (!port || updating.current) return;
            updating.current = true;
            const requestId = ++seq.current;
            setPending(true);
            setFeedback(null);
            void port
                .setDisguised({ disguised: next })
                .then(
                    result => {
                        if (stopped.current || seq.current !== requestId) return;
                        const actual = Boolean(result?.disguised);
                        setDisguisedState(actual);
                        if (actual === next) {
                            triggerHaptic('confirm');
                            setFeedback(actual ? 'enabled' : 'disabled');
                        } else {
                            triggerHaptic('warning');
                            setFeedback('writeError');
                        }
                    },
                    () => {
                        if (stopped.current || seq.current !== requestId) return;
                        triggerHaptic('warning');
                        setFeedback('writeError');
                    },
                )
                .finally(() => {
                    updating.current = false;
                    if (!stopped.current && seq.current === requestId) setPending(false);
                });
        },
        [port],
    );

    const retry = useCallback(() => {
        if (!port || updating.current) return;
        setFeedback(null);
        refresh();
    }, [port, refresh]);

    if (!port) return null;
    return { disguised, pending, feedback, setDisguised, retry };
}
