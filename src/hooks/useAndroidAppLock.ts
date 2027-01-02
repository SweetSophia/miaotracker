// SPDX-License-Identifier: MPL-2.0

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PluginListenerHandle } from '@capacitor/core';
import { getAndroidAppLock, onAndroidAppLockResume } from '../platform/capacitor/appLock';
import type { AppLockState, AppLockTimeoutSeconds } from '../platform/contracts/appLock';
import { triggerHaptic } from '../platform/haptics';

export type AppLockFeedback = 'enabled' | 'disabled' | 'cancelled' | 'readError' | 'writeError' | null;

export interface AndroidAppLock {
    /** Null while the initial Android check is in flight or failed. */
    state: AppLockState | null;
    pending: boolean;
    feedback: AppLockFeedback;
    setEnabled(next: boolean): void;
    setTimeoutSeconds(seconds: AppLockTimeoutSeconds): void;
    setHideInRecents(next: boolean): void;
    retry(): void;
}

const isUnsupportedError = (error: unknown): boolean =>
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'LOCK_UNSUPPORTED';

const normalizeTimeout = (raw: unknown): AppLockTimeoutSeconds => (raw === 60 || raw === 300 ? raw : 0);

const normalizeState = (raw: AppLockState): AppLockState => {
    // A malformed or missing native payload must surface as a read error with Retry. Coercing it
    // to `available: false` would tell a user who has a screen lock to set one up.
    if (
        !raw ||
        typeof raw.available !== 'boolean' ||
        typeof raw.enabled !== 'boolean' ||
        typeof raw.hideInRecents !== 'boolean'
    ) {
        throw new Error('Malformed app lock state');
    }
    return {
        available: raw.available,
        enabled: raw.enabled,
        timeoutSeconds: normalizeTimeout(raw.timeoutSeconds),
        hideInRecents: raw.hideInRecents,
        ...(raw.cancelled ? { cancelled: true } : {}),
    };
};

export function useAndroidAppLock(): AndroidAppLock | null {
    const [port] = useState(getAndroidAppLock);
    const [unsupported, setUnsupported] = useState(false);
    const [state, setState] = useState<AppLockState | null>(null);
    const [pending, setPending] = useState(false);
    const [feedback, setFeedback] = useState<AppLockFeedback>(null);
    const updating = useRef(false);
    const mounted = useRef(false);
    const seq = useRef(0);

    const refresh = useCallback(() => {
        if (!port || updating.current) return;
        const requestId = ++seq.current;
        void port
            .getState()
            .then(next => {
                if (!mounted.current || updating.current || seq.current !== requestId) return;
                setState(normalizeState(next));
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
        let effectDisposed = false;
        let resumeHandle: PluginListenerHandle | null = null;
        refresh();
        void onAndroidAppLockResume(refresh)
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

    const runMutation = useCallback(
        (work: () => Promise<AppLockState>, onSuccess?: (result: AppLockState) => void) => {
            if (!port || updating.current) return;
            updating.current = true;
            const requestId = ++seq.current;
            setPending(true);
            setFeedback(null);
            void work()
                .then(
                    raw => {
                        if (!mounted.current || seq.current !== requestId) return;
                        const next = normalizeState(raw);
                        setState(next);
                        onSuccess?.(next);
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

    const setEnabled = useCallback(
        (next: boolean) => {
            if (!port) return;
            runMutation(
                () => port.setEnabled({ enabled: next }),
                result => {
                    if (result.cancelled) {
                        setFeedback('cancelled');
                    } else if (result.enabled === next) {
                        triggerHaptic('confirm');
                        setFeedback(result.enabled ? 'enabled' : 'disabled');
                    } else {
                        triggerHaptic('warning');
                        setFeedback('writeError');
                    }
                },
            );
        },
        [port, runMutation],
    );

    const setTimeoutSeconds = useCallback(
        (seconds: AppLockTimeoutSeconds) => {
            if (!port) return;
            runMutation(
                () => port.setTimeout({ timeoutSeconds: seconds }),
                result => {
                    if (result.timeoutSeconds === seconds) {
                        triggerHaptic('select');
                    } else {
                        triggerHaptic('warning');
                        setFeedback('writeError');
                    }
                },
            );
        },
        [port, runMutation],
    );

    const setHideInRecents = useCallback(
        (next: boolean) => {
            if (!port) return;
            runMutation(
                () => port.setHideInRecents({ hideInRecents: next }),
                result => {
                    if (result.hideInRecents === next) {
                        triggerHaptic('select');
                    } else {
                        triggerHaptic('warning');
                        setFeedback('writeError');
                    }
                },
            );
        },
        [port, runMutation],
    );

    const retry = useCallback(() => {
        if (!port || updating.current) return;
        setFeedback(null);
        refresh();
    }, [port, refresh]);

    if (!port || unsupported) return null;
    return { state, pending, feedback, setEnabled, setTimeoutSeconds, setHideInRecents, retry };
}
