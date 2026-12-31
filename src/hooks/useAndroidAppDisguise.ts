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

const isUnsupportedError = (error: unknown): boolean =>
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'DISGUISE_UNSUPPORTED';

export function useAndroidAppDisguise(): AndroidAppDisguise | null {
    const [port] = useState(getAndroidAppDisguise);
    const [unsupported, setUnsupported] = useState(false);
    const [disguised, setDisguisedState] = useState<boolean | null>(null);
    const [pending, setPending] = useState(false);
    const [feedback, setFeedback] = useState<AppDisguiseFeedback>(null);
    const updating = useRef(false);
    const mounted = useRef(false);
    const seq = useRef(0);

    const refresh = useCallback(() => {
        if (!port || updating.current) return;
        const requestId = ++seq.current;
        void port
            .getState()
            .then(state => {
                if (!mounted.current || updating.current || seq.current !== requestId) return;
                setDisguisedState(Boolean(state?.disguised));
                setFeedback(prev => (prev === 'readError' ? null : prev));
            })
            .catch((error: unknown) => {
                if (!mounted.current || updating.current || seq.current !== requestId) return;
                if (isUnsupportedError(error)) {
                    setUnsupported(true);
                    return;
                }
                setFeedback('readError');
            });
    }, [port]);

    useEffect(() => {
        if (!port || unsupported) return;
        mounted.current = true;
        // Per-effect disposal flag avoids leaking a listener handle under React.StrictMode double-invocation.
        let effectDisposed = false;
        let resumeHandle: PluginListenerHandle | null = null;
        refresh();
        void onAndroidDisguiseResume(refresh)
            .then(handle => {
                if (effectDisposed) void handle.remove();
                else resumeHandle = handle;
            })
            .catch(() => undefined);
        return () => {
            effectDisposed = true;
            mounted.current = false;
            if (resumeHandle) void resumeHandle.remove();
        };
    }, [port, unsupported, refresh]);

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
                        if (!mounted.current || seq.current !== requestId) return;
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
                    (error: unknown) => {
                        if (!mounted.current || seq.current !== requestId) return;
                        if (isUnsupportedError(error)) {
                            setUnsupported(true);
                            return;
                        }
                        triggerHaptic('warning');
                        setFeedback('writeError');
                    },
                )
                .finally(() => {
                    updating.current = false;
                    if (mounted.current && seq.current === requestId) setPending(false);
                });
        },
        [port],
    );

    const retry = useCallback(() => {
        if (!port || updating.current) return;
        setFeedback(null);
        refresh();
    }, [port, refresh]);

    if (!port || unsupported) return null;
    return { disguised, pending, feedback, setDisguised, retry };
}
