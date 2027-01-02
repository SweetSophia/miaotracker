import { expect, test, type BrowserContext } from '@playwright/test';
import type { AppLockState, AppLockTimeoutSeconds } from '../../src/platform/contracts/appLock';
import { baseStorage, seedStorage } from '../helpers';

test.use({ viewport: { width: 390, height: 844 } });

interface LockHarness {
    setEnabledCalls: boolean[];
    setTimeoutCalls: AppLockTimeoutSeconds[];
    setHideInRecentsCalls: boolean[];
    cancelNextEnable(): void;
}

declare global {
    interface Window {
        __lockHarness?: LockHarness;
    }
}

async function installLockBridge(
    context: BrowserContext,
    options: {
        includeLock: boolean;
        available?: boolean;
        failInitialRead?: boolean;
        unsupportedRead?: boolean;
    },
) {
    await context.addInitScript(
        ({ includeLock, initialAvailable, failInitialRead, unsupportedRead }) => {
            const available = initialAvailable;
            let enabled = false;
            let timeoutSeconds: AppLockTimeoutSeconds = 0;
            let hideInRecents = false;
            let failRead = failInitialRead === true;
            let cancelNextEnable = false;
            const setEnabledCalls: boolean[] = [];
            const setTimeoutCalls: AppLockTimeoutSeconds[] = [];
            const setHideInRecentsCalls: boolean[] = [];
            let id = 0;

            const state = (cancelled?: boolean): AppLockState => ({
                available,
                enabled,
                timeoutSeconds,
                hideInRecents,
                ...(cancelled ? { cancelled: true } : {}),
            });

            const listenerMethods = [
                { name: 'addListener', rtype: 'callback' },
                { name: 'removeListener', rtype: 'promise' },
                { name: 'minimizeApp', rtype: 'promise' },
            ];

            Object.assign(window, {
                androidBridge: {},
                __lockHarness: {
                    setEnabledCalls,
                    setTimeoutCalls,
                    setHideInRecentsCalls,
                    cancelNextEnable() {
                        cancelNextEnable = true;
                    },
                },
                Capacitor: {
                    PluginHeaders: [
                        { name: 'App', methods: listenerMethods },
                        { name: 'HrtHaptics', methods: [{ name: 'impact', rtype: 'promise' }] },
                        ...(includeLock
                            ? [
                                  {
                                      name: 'HrtAppLock',
                                      methods: [
                                          { name: 'getState', rtype: 'promise' },
                                          { name: 'setEnabled', rtype: 'promise' },
                                          { name: 'setTimeout', rtype: 'promise' },
                                          { name: 'setHideInRecents', rtype: 'promise' },
                                      ],
                                  },
                              ]
                            : []),
                    ],
                    nativeCallback: () => String(++id),
                    nativePromise: async (
                        plugin: string,
                        method: string,
                        input: {
                            enabled?: boolean;
                            timeoutSeconds?: AppLockTimeoutSeconds;
                            hideInRecents?: boolean;
                        } = {},
                    ) => {
                        if (plugin === 'App' && (method === 'removeListener' || method === 'minimizeApp')) return {};
                        if (plugin === 'HrtHaptics' && method === 'impact') return {};
                        if (plugin === 'HrtAppLock') {
                            if (method === 'getState') {
                                if (unsupportedRead) {
                                    throw Object.assign(new Error('Unsupported'), { code: 'LOCK_UNSUPPORTED' });
                                }
                                if (failRead) {
                                    failRead = false;
                                    throw Object.assign(new Error('Read failed'), { code: 'LOCK_UNAVAILABLE' });
                                }
                                return state();
                            }
                            if (method === 'setEnabled') {
                                const next = Boolean(input.enabled);
                                setEnabledCalls.push(next);
                                // Mirror the native plugin: enabling needs a device credential, and an
                                // already-enabled lock resolves without a prompt (so it cannot cancel).
                                if (next && !available) {
                                    throw Object.assign(new Error('No device screen lock is configured.'), {
                                        code: 'LOCK_UNAVAILABLE',
                                    });
                                }
                                if (next && enabled) return state();
                                if (next && cancelNextEnable) {
                                    cancelNextEnable = false;
                                    return state(true);
                                }
                                enabled = next;
                                return state();
                            }
                            if (method === 'setTimeout') {
                                const next = input.timeoutSeconds ?? 0;
                                setTimeoutCalls.push(next);
                                timeoutSeconds = next;
                                return state();
                            }
                            if (method === 'setHideInRecents') {
                                const next = Boolean(input.hideInRecents);
                                setHideInRecentsCalls.push(next);
                                hideInRecents = next;
                                return state();
                            }
                        }
                        throw new Error(`Unexpected nativePromise: ${plugin}.${method}`);
                    },
                    getPlatform: () => 'android',
                    isNativePlatform: () => true,
                },
            });
        },
        {
            includeLock: options.includeLock,
            initialAvailable: options.available ?? true,
            failInitialRead: options.failInitialRead ?? false,
            unsupportedRead: options.unsupportedRead ?? false,
        },
    );
}

test('Privacy and lock section stays hidden when HrtAppLock is unavailable or unsupported', async ({
    page,
    context,
}) => {
    await installLockBridge(context, { includeLock: false });
    await seedStorage(context, baseStorage());
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /General/ }).click();

    // Anchor on a row that only exists once the General panel has rendered, so the absence
    // checks below cannot pass against a page that has not drawn yet.
    await expect(page.getByRole('button', { name: /^Language\b/ })).toBeVisible();
    await expect(page.getByText('Privacy and lock')).toHaveCount(0);
    await expect(page.getByRole('switch', { name: 'App lock' })).toHaveCount(0);
});

test('Privacy and lock section hides itself when Android reports LOCK_UNSUPPORTED', async ({ page, context }) => {
    await installLockBridge(context, { includeLock: true, unsupportedRead: true });
    await seedStorage(context, baseStorage());
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /General/ }).click();

    await expect(page.getByRole('button', { name: /^Language\b/ })).toBeVisible();
    await expect(page.getByText('Privacy and lock')).toHaveCount(0);
    await expect(page.getByRole('switch', { name: 'App lock' })).toHaveCount(0);
});

test('Settings toggles App lock, lock timeout, and Hide in Recents with verification handling', async ({
    page,
    context,
}) => {
    await installLockBridge(context, { includeLock: true, available: true });
    await seedStorage(context, baseStorage());
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /General/ }).click();

    const lockSwitch = page.getByRole('switch', { name: 'App lock' });
    const recentsSwitch = page.getByRole('switch', { name: 'Hide in Recents' });
    await expect(lockSwitch).toBeVisible();
    await expect(lockSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(recentsSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByText('Lock after')).toHaveCount(0);

    // Hide in Recents toggles independently while App lock is off.
    await recentsSwitch.click();
    await expect(recentsSwitch).toHaveAttribute('aria-checked', 'true');
    await recentsSwitch.click();
    await expect(recentsSwitch).toHaveAttribute('aria-checked', 'false');
    await expect
        .poll(() => page.evaluate(() => window.__lockHarness?.setHideInRecentsCalls ?? []))
        .toEqual([true, false]);

    // Cancelled biometric prompt leaves App lock off and reports cancellation.
    await page.evaluate(() => window.__lockHarness?.cancelNextEnable());
    await lockSwitch.click();
    await expect(
        page.getByRole('status').filter({ hasText: 'Verification was cancelled. App lock stayed off.' }),
    ).toBeVisible();
    // Post-conditions once the cancelled mutation has settled: the call was made and nothing changed.
    await expect.poll(() => page.evaluate(() => window.__lockHarness?.setEnabledCalls ?? [])).toEqual([true]);
    await expect(lockSwitch).toHaveAttribute('aria-checked', 'false');

    // Confirmed enable turns App lock on, reveals the timeout control, and locks Hide in Recents on.
    await lockSwitch.click();
    await expect(lockSwitch).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('status').filter({ hasText: 'App lock is on.' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Immediately', exact: true })).toBeVisible();
    await expect(recentsSwitch).toHaveAttribute('aria-checked', 'true');
    await expect(recentsSwitch).toBeDisabled();
    await expect(
        page.getByText('Always on while App lock is enabled so Android Recents previews stay blank').first(),
    ).toBeVisible();

    await page.getByRole('tab', { name: '1 min', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.__lockHarness?.setTimeoutCalls ?? [])).toEqual([60]);

    await page.getByRole('tab', { name: '5 min', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.__lockHarness?.setTimeoutCalls ?? [])).toEqual([60, 300]);

    // Turning App lock off hides the timeout row again and restores independent Hide in Recents control.
    await lockSwitch.click();
    await expect(lockSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('status').filter({ hasText: 'App lock is off.' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Immediately', exact: true })).toHaveCount(0);
    await expect(recentsSwitch).toBeEnabled();
    await expect(recentsSwitch).toHaveAttribute('aria-checked', 'false');

    await recentsSwitch.click();
    await expect(recentsSwitch).toHaveAttribute('aria-checked', 'true');
    await expect
        .poll(() => page.evaluate(() => window.__lockHarness?.setHideInRecentsCalls ?? []))
        .toEqual([true, false, true]);
});

test('App lock stays disabled with guidance when no device screen lock is set, while Hide in Recents still works', async ({
    page,
    context,
}) => {
    await installLockBridge(context, { includeLock: true, available: false });
    await seedStorage(context, baseStorage());
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /General/ }).click();

    const lockSwitch = page.getByRole('switch', { name: 'App lock' });
    const recentsSwitch = page.getByRole('switch', { name: 'Hide in Recents' });
    await expect(lockSwitch).toBeDisabled();
    await expect(
        page.getByRole('status').filter({
            hasText: 'Set a screen lock (PIN, pattern, password, or biometrics) in Android settings first.',
        }),
    ).toBeVisible();

    await expect(recentsSwitch).toBeEnabled();
    await recentsSwitch.click();
    await expect(recentsSwitch).toHaveAttribute('aria-checked', 'true');
});

test('App lock recovers cleanly after an initial read error via Retry', async ({ page, context }) => {
    await installLockBridge(context, { includeLock: true, available: true, failInitialRead: true });
    await seedStorage(context, baseStorage());
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /General/ }).click();

    await expect(
        page.getByRole('alert').filter({ hasText: 'Could not read app lock settings from Android.' }),
    ).toBeVisible();
    const retryBtn = page.getByRole('button', { name: 'Retry', exact: true });
    await expect(retryBtn).toBeVisible();
    await retryBtn.click();

    const lockSwitch = page.getByRole('switch', { name: 'App lock' });
    await expect(lockSwitch).toBeEnabled();
    await expect(
        page.getByRole('alert').filter({ hasText: 'Could not read app lock settings from Android.' }),
    ).toHaveCount(0);
});
