import { expect, test, type BrowserContext } from '@playwright/test';
import { baseStorage, seedStorage } from '../helpers';

test.use({ viewport: { width: 390, height: 844 } });

interface DisguiseHarness {
    setDisguisedCalls: boolean[];
    shortcutLabels: string[];
    haptics: string[];
    failNextSet(): void;
}

declare global {
    interface Window {
        __disguiseHarness?: DisguiseHarness;
    }
}

async function installAndroidBridge(
    context: BrowserContext,
    options: { includeDisguise: boolean; failInitialRead?: boolean; unsupportedRead?: boolean },
) {
    await context.addInitScript(({ includeDisguise, failInitialRead, unsupportedRead }) => {
        let disguised = false;
        let failRead = failInitialRead === true;
        let failNextSet = false;
        const setDisguisedCalls: boolean[] = [];
        const shortcutLabels: string[] = [];
        const haptics: string[] = [];
        let id = 0;
        const listenerMethods = [
            { name: 'addListener', rtype: 'callback' },
            { name: 'removeListener', rtype: 'promise' },
            { name: 'minimizeApp', rtype: 'promise' },
        ];
        Object.assign(window, {
            androidBridge: {},
            __disguiseHarness: {
                setDisguisedCalls,
                shortcutLabels,
                haptics,
                failNextSet() {
                    failNextSet = true;
                },
            },
            Capacitor: {
                PluginHeaders: [
                    { name: 'App', methods: listenerMethods },
                    { name: 'HrtHaptics', methods: [{ name: 'impact', rtype: 'promise' }] },
                    { name: 'HrtLauncherShortcut', methods: [{ name: 'publishAddDose', rtype: 'promise' }] },
                    ...(includeDisguise
                        ? [
                              {
                                  name: 'HrtAppDisguise',
                                  methods: [
                                      { name: 'getState', rtype: 'promise' },
                                      { name: 'setDisguised', rtype: 'promise' },
                                  ],
                              },
                          ]
                        : []),
                ],
                nativeCallback: (plugin: string, method: string, options: { eventName: string }) => {
                    if (plugin !== 'App' || method !== 'addListener') {
                        throw new Error(`Unexpected nativeCallback: ${plugin}.${method}`);
                    }
                    if (!['appStateChange', 'appUrlOpen', 'backButton'].includes(options.eventName)) {
                        throw new Error(`Unexpected App event: ${options.eventName}`);
                    }
                    return String(++id);
                },
                nativePromise: async (
                    plugin: string,
                    method: string,
                    input: { disguised?: boolean; label?: string; style?: string },
                ) => {
                    if (plugin === 'App' && (method === 'removeListener' || method === 'minimizeApp')) return {};
                    if (plugin === 'HrtHaptics' && method === 'impact') {
                        if (input.style) haptics.push(input.style);
                        return {};
                    }
                    if (plugin === 'HrtLauncherShortcut' && method === 'publishAddDose') {
                        if (input.label) shortcutLabels.push(input.label);
                        return {};
                    }
                    if (includeDisguise && plugin === 'HrtAppDisguise' && method === 'getState') {
                        if (unsupportedRead) {
                            const error = Object.assign(new Error('App disguise unsupported.'), {
                                code: 'DISGUISE_UNSUPPORTED',
                            });
                            throw error;
                        }
                        if (failRead) {
                            failRead = false;
                            throw new Error('App disguise unavailable.');
                        }
                        return { disguised };
                    }
                    if (includeDisguise && plugin === 'HrtAppDisguise' && method === 'setDisguised') {
                        if (failNextSet) {
                            failNextSet = false;
                            throw new Error('App disguise unavailable.');
                        }
                        disguised = input.disguised === true;
                        setDisguisedCalls.push(disguised);
                        return { disguised };
                    }
                    throw new Error(`Unexpected nativePromise: ${plugin}.${method}`);
                },
            },
        });
    }, options);
}

test('Android neutral app icon toggle switches state, updates status, fires outcome haptics, and handles write errors', async ({
    page,
    context,
}) => {
    await installAndroidBridge(context, { includeDisguise: true });
    await seedStorage(context, baseStorage({ 'hrt-lang': 'en' }));
    await page.goto('/');

    // Initial boot with disguise OFF publishes the Add dose launcher shortcut once.
    await expect.poll(() => page.evaluate(() => window.__disguiseHarness?.shortcutLabels ?? [])).toEqual(['Add dose']);

    // Navigate to Settings -> General.
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /^General\b/ }).click();

    const toggle = page.getByRole('switch', { name: 'Neutral app icon' });
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await page.evaluate(() => {
        if (window.__disguiseHarness) window.__disguiseHarness.haptics.length = 0;
    });

    // Toggle disguise ON -> confirm haptic + polite status update.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('status').filter({ hasText: 'Switched to “Daily Notes”' })).toBeVisible();
    expect(await page.evaluate(() => window.__disguiseHarness?.setDisguisedCalls)).toEqual([true]);

    // Toggle disguise OFF restores default icon and automatically re-publishes the Add dose shortcut.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('status').filter({ hasText: 'Restored the default app icon.' })).toBeVisible();
    expect(await page.evaluate(() => window.__disguiseHarness?.setDisguisedCalls)).toEqual([true, false]);
    await expect
        .poll(() => page.evaluate(() => window.__disguiseHarness?.shortcutLabels ?? []))
        .toEqual(['Add dose', 'Add dose']);

    // Native write error keeps switch in previous state, surfaces an alert, and fires warning haptic.
    await page.evaluate(() => window.__disguiseHarness?.failNextSet());
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('alert')).toContainText('Could not update the app icon right now. Try again.');
    expect(await page.evaluate(() => window.__disguiseHarness?.haptics)).toEqual(['confirm', 'confirm', 'warning']);
});

test('Failed initial disguise read shows read error with Retry and keeps Add dose shortcut published', async ({
    page,
    context,
}) => {
    await installAndroidBridge(context, { includeDisguise: true, failInitialRead: true });
    await seedStorage(context, baseStorage({ 'hrt-lang': 'en' }));
    await page.goto('/');

    // Add dose shortcut is NOT held hostage when getState() fails.
    await expect.poll(() => page.evaluate(() => window.__disguiseHarness?.shortcutLabels ?? [])).toEqual(['Add dose']);

    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /^General\b/ }).click();

    const toggle = page.getByRole('switch', { name: 'Neutral app icon' });
    await expect(toggle).toBeDisabled();
    await expect(page.getByRole('alert')).toContainText('Could not read the current app icon state right now.');

    // Retrying recovers the switch and clears the alert.
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    await expect(toggle).toBeEnabled();
    await expect(page.getByRole('alert')).toHaveCount(0);
});

test('Discreet launcher section stays hidden on Android when HrtAppDisguise plugin is absent', async ({
    page,
    context,
}) => {
    await installAndroidBridge(context, { includeDisguise: false });
    await seedStorage(context, baseStorage({ 'hrt-lang': 'en' }));
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /^General\b/ }).click();
    await expect(page.getByRole('button', { name: /^Language\b/ })).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Neutral app icon' })).toHaveCount(0);
});

test('Discreet launcher section hides cleanly without errors when HrtAppDisguise reports DISGUISE_UNSUPPORTED', async ({
    page,
    context,
}) => {
    await installAndroidBridge(context, { includeDisguise: true, unsupportedRead: true });
    await seedStorage(context, baseStorage({ 'hrt-lang': 'en' }));
    await page.goto('/');

    // Add dose shortcut still publishes when app disguise is unsupported on this WebView.
    await expect.poll(() => page.evaluate(() => window.__disguiseHarness?.shortcutLabels ?? [])).toEqual(['Add dose']);

    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /^General\b/ }).click();
    await expect(page.getByRole('button', { name: /^Language\b/ })).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Neutral app icon' })).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
});
