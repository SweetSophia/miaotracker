// SPDX-License-Identifier: MPL-2.0

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PluginListenerHandle } from '@capacitor/core';
import type { DoseEvent, HRTMode } from '../domain/types';
import { isRecord } from '../platform/capacitor/bridge';
import { getAndroidRefillReminders, onAndroidRefillReminderResume } from '../platform/capacitor/refillReminders';
import type {
    RefillReminderOpen,
    RefillReminderStatus,
    RefillReminderText,
} from '../platform/contracts/refillReminders';
import type { Regimen, Supply } from '../utils/regimen';
import { scheduleRefillReminders } from '../utils/refillReminders';

export interface AndroidRefillReminders {
    status: RefillReminderStatus | null;
    pending: boolean;
    error: boolean;
    settingsError: boolean;
    setEnabled(enabled: boolean): void;
    openSettings(): void;
    retry(): void;
    /** Acknowledge a tap that a navigation blocker deferred, once Supplies has been presented. */
    presentDeferredOpen(): void;
}

/** Return `false` when Supplies could not be presented, so the notification waits for a replay. */
export type RefillReminderOpenHandler = (target: RefillReminderOpen) => boolean | void;

export function useAndroidRefillReminders(
    mode: HRTMode,
    supplies: readonly Supply[],
    events: readonly DoseEvent[],
    regimens: readonly Regimen[],
    leadDays: number,
    nowMs: number,
    text: RefillReminderText,
    onOpen: RefillReminderOpenHandler,
): AndroidRefillReminders | null {
    const [port] = useState(getAndroidRefillReminders);
    const [status, setStatus] = useState<RefillReminderStatus | null>(null);
    const [bridgeError, setBridgeError] = useState(false);
    const [scheduleError, setScheduleError] = useState(false);
    const [settingsError, setSettingsError] = useState(false);
    const [pending, setPending] = useState(false);
    const latestOpen = useRef(onOpen);
    const deferredOpens = useRef<RefillReminderOpen[]>([]);
    const refreshBridge = useRef<(() => void) | null>(null);
    const submitted = useRef<{ signature: string; attempt: number; resume: number; recovering: boolean } | null>(null);
    const updating = useRef(false);
    const [attempt, setAttempt] = useState(0);
    const [resume, setResume] = useState(0);
    const { title, body, channel } = text;

    useLayoutEffect(() => {
        latestOpen.current = onOpen;
    }, [onOpen]);

    useEffect(() => {
        if (!port) return;
        let stopped = false;
        let draining = false;
        let requested = false;
        const listeners: PluginListenerHandle[] = [];
        const fail = () => {
            if (!stopped) setBridgeError(true);
        };
        const listen = async (subscription: Promise<PluginListenerHandle>) => {
            try {
                const handle = await subscription;
                if (stopped) await handle.remove();
                else listeners.push(handle);
            } catch {
                fail();
            }
        };
        const takeOpen = async () => {
            requested = true;
            if (stopped || draining) return;
            draining = true;
            try {
                while (requested && !stopped) {
                    requested = false;
                    const { target } = await port.takeOpen();
                    if (target && !stopped) {
                        if (latestOpen.current(target) === false) {
                            // A navigation blocker kept the current screen. Keep the notification and
                            // its ledger token until the app presents Supplies.
                            if (!deferredOpens.current.some(item => item.token === target.token)) {
                                deferredOpens.current.push(target);
                            }
                        } else {
                            void port.acknowledgeOpen({ token: target.token }).catch(() => undefined);
                        }
                        requested = true;
                    }
                }
            } catch {
                fail();
            } finally {
                draining = false;
            }
        };
        const refreshStatus = () => {
            void port
                .getStatus()
                .then(next => {
                    if (!stopped && !updating.current) setStatus(next);
                })
                .catch(fail);
        };
        const refreshNative = () => {
            refreshStatus();
            void takeOpen();
        };
        refreshBridge.current = refreshNative;
        void listen(port.addListener('refillReminderOpen', () => void takeOpen())).then(takeOpen);
        void listen(
            onAndroidRefillReminderResume(() => {
                refreshNative();
                if (!stopped) setResume(value => value + 1);
            }),
        );
        refreshStatus();
        return () => {
            stopped = true;
            submitted.current = null;
            refreshBridge.current = null;
            for (const listener of listeners) void listener.remove();
        };
    }, [port]);

    useEffect(() => {
        if (!port || !status?.enabled || !title || !body || !channel) {
            if (!port || !status?.enabled) submitted.current = null;
            return;
        }
        const rules = scheduleRefillReminders(mode, supplies, events, regimens, leadDays, Date.now());
        const schedule = { rules, text: { title, body, channel } };
        const signature = JSON.stringify(schedule);
        const previous = submitted.current;
        const unchanged = previous?.signature === signature;
        if (unchanged && previous.attempt === attempt && (!previous.recovering || previous.resume === resume)) return;
        const submission = { signature, attempt, resume, recovering: false };
        submitted.current = submission;
        void port
            .syncSchedule(schedule)
            .then(() => {
                if (submitted.current === submission) setScheduleError(false);
            })
            .catch(error => {
                const code = isRecord(error) ? error.code : undefined;
                if (submitted.current !== submission) return;
                setScheduleError(true);
                if (code === 'REMINDERS_RECOVERING') {
                    submission.recovering = true;
                    return;
                }
                submitted.current = null;
            });
    }, [
        port,
        status?.enabled,
        mode,
        supplies,
        events,
        regimens,
        leadDays,
        nowMs,
        title,
        body,
        channel,
        attempt,
        resume,
    ]);

    useEffect(() => {
        if (status?.cleanupPending) refreshBridge.current?.();
    }, [status?.cleanupPending, nowMs]);

    const setEnabled = useCallback(
        (enabled: boolean) => {
            if (!port || updating.current) return;
            updating.current = true;
            setPending(true);
            setBridgeError(false);
            setSettingsError(false);
            void port
                .setEnabled({ enabled })
                .then(next => {
                    setStatus(next);
                    if (!next.enabled) setScheduleError(false);
                })
                .catch(() => setBridgeError(true))
                .finally(() => {
                    updating.current = false;
                    setPending(false);
                });
        },
        [port],
    );

    const openSettings = useCallback(() => {
        if (!port) return;
        setSettingsError(false);
        void port.openSettings().catch(() => setSettingsError(true));
    }, [port]);

    const presentDeferredOpen = useCallback(() => {
        if (!port || deferredOpens.current.length === 0) return;
        const targets = deferredOpens.current.splice(0);
        for (const target of targets) {
            void port.acknowledgeOpen({ token: target.token }).catch(() => undefined);
        }
    }, [port]);

    const retry = useCallback(() => {
        if (!port) return;
        if (status?.cleanupPending) {
            setEnabled(false);
            return;
        }
        setBridgeError(false);
        refreshBridge.current?.();
        setAttempt(value => value + 1);
    }, [port, setEnabled, status?.cleanupPending]);

    if (!port) return null;

    return {
        status,
        pending,
        error: bridgeError || (status?.enabled === true && scheduleError),
        settingsError,
        setEnabled,
        openSettings,
        retry,
        presentDeferredOpen,
    };
}
