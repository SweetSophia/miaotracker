export type AppLockTimeoutSeconds = 0 | 60 | 300;

export const APP_LOCK_TIMEOUTS: readonly AppLockTimeoutSeconds[] = [0, 60, 300];

export interface AppLockState {
    /** Whether this device has biometrics or a screen lock (PIN/pattern/password) configured. */
    available: boolean;
    enabled: boolean;
    timeoutSeconds: AppLockTimeoutSeconds;
    hideInRecents: boolean;
    cancelled?: boolean;
}

export interface AppLockPort {
    getState(): Promise<AppLockState>;
    setEnabled(input: { enabled: boolean }): Promise<AppLockState>;
    setTimeout(input: { timeoutSeconds: AppLockTimeoutSeconds }): Promise<AppLockState>;
    setHideInRecents(input: { hideInRecents: boolean }): Promise<AppLockState>;
}
