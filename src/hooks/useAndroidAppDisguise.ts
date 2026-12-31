// SPDX-License-Identifier: MPL-2.0

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PluginListenerHandle } from '@capacitor/core';
import { getAndroidAppDisguise, onAndroidDisguiseResume } from '../platform/capacitor/appDisguise';

export type AppDisguiseFeedback = 'enabled' | 'disabled' | 'error' | null;

export interface AndroidAppDisguise {
    /** Null while the initial Android PackageManager read is in flight. */
    disguised: boolean | null;
    pending: boolean;
    feedback: AppDisguiseFeedback;
    setDisguised(next: boolean): void;
}

export function useAndroidAppDisguise(): AndroidAppDisguise | null {
    const [port] = useState(getAndroidAppDisguise);
    const [disguised, setDisguisedState] = useState<boolean | null>(null);
    const [pending, setPending] = useState(false);
    const [feedback, setFeedback] = useState<AppDisguiseFeedback>(null);
    const updating = useRef(false);
    const stopped = useRef(false);
    const seq = useRef(0);

    useEffect(() => {
        if (!port) return;
        stopped.current = false;
        let resumeHandle: PluginListenerHandle | null = null;
        const refresh = () => {
            if (updating.current) return;
            const requestId = ++seq.current;
            void port
                .getState()
                .then(state => {
                    if (!stopped.current && !updating.current && seq.current === requestId) {
                        setDisguisedState(Boolean(state?.disguised));
                    }
                })
                .catch(() => {
                    if (!stopped.current && !updating.current && seq.current === requestId) {
                        setFeedback('error');
                    }
                });
        };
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
    }, [port]);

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
                        setFeedback(actual === next ? (actual ? 'enabled' : 'disabled') : 'error');
                    },
                    () => {
                        if (stopped.current || seq.current !== requestId) return;
                        setFeedback('error');
                    },
                )
                .finally(() => {
                    updating.current = false;
                    if (!stopped.current && seq.current === requestId) setPending(false);
                });
        },
        [port],
    );

    if (!port) return null;
    return { disguised, pending, feedback, setDisguised };
}
