import { expect, test } from '@playwright/test';
import { baseStorage, seedStorage } from '../helpers';

test.use({ viewport: { width: 390, height: 844 } });

interface DisguiseHarness {
    setDisguisedCalls: boolean[];
    shortcutLabels: string[];
    failNextSet(): void;
}

declare global {
    interface Window {
        __disguiseHarness?: DisguiseHarness;
    }
}

test('Android neutral app icon toggle switches state, updates status, pauses/restores shortcut, and handles errors', async ({
    page,
    context,
}) => {
    await context.addInitScript(() => {
        let disguised = false;
        let failNext = false;
        const setDisguisedCalls: boolean[] = [];
        const shortcutLabels: string[] = [];
        let id = 0;
        const listenerMethods = [
            { name: 'addListener', rtype: 'callback' },
            { name: 'removeListener', rtype: 'promise' },
        ];
        Object.assign(window, {
            androidBridge: {},
            __disguiseHarness: {
                setDisguisedCalls,
                shortcutLabels,
                failNextSet() {
                    failNext = true;
                },
            },
            Capacitor: {
                PluginHeaders: [
                    { name: 'App', methods: listenerMethods },
                    {
                        name: 'HrtAppDisguise',
                        methods: [
                            { name: 'getState', rtype: 'promise' },
                            { name: 'setDisguised', rtype: 'promise' },
                        ],
                    },
                    {
                        name: 'HrtLauncherShortcut',
                        methods: [{ name: 'publishAddDose', rtype: 'promise' }],
                    },
                ],
                nativeCallback: () => String(++id),
                nativePromise: async (
                    plugin: string,
                    method: string,
                    input: { disguised?: boolean; label?: string },
                ) => {
                    if (plugin === 'HrtAppDisguise' && method === 'getState') return { disguised };
                    if (plugin === 'HrtAppDisguise' && method === 'setDisguised') {
                        if (failNext) {
                            failNext = false;
                            throw new Error('App disguise unavailable.');
                        }
                        disguised = input.disguised === true;
                        setDisguisedCalls.push(disguised);
                        return { disguised };
                    }
                    if (plugin === 'HrtLauncherShortcut' && method === 'publishAddDose') {
                        if (input.label) shortcutLabels.push(input.label);
                        return {};
                    }
                    return {};
                },
                isNativePlatform: () => true,
                getPlatform: () => 'android',
                isPluginAvailable: (name: string) =>
                    name === 'App' || name === 'HrtAppDisguise' || name === 'HrtLauncherShortcut',
            },
        });
    });

    await seedStorage(context, baseStorage({ 'hrt-lang': 'en' }));
    await page.goto('/');

    // Initial boot with disguise OFF publishes the Add dose launcher shortcut once.
    await expect.poll(() => page.evaluate(() => window.__disguiseHarness?.shortcutLabels.length ?? 0)).toBe(1);

    // Navigate to Settings -> General.
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /^General\b/ }).click();

    const toggle = page.getByRole('switch', { name: 'Neutral app icon' });
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');

    // Toggle disguise ON.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('status').filter({ hasText: 'Switched to "Daily Notes"' })).toBeVisible();
    expect(await page.evaluate(() => window.__disguiseHarness?.setDisguisedCalls)).toEqual([true]);

    // Toggle disguise OFF restores default icon and automatically re-publishes the Add dose shortcut.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('status').filter({ hasText: 'Restored the default app icon.' })).toBeVisible();
    expect(await page.evaluate(() => window.__disguiseHarness?.setDisguisedCalls)).toEqual([true, false]);
    await expect.poll(() => page.evaluate(() => window.__disguiseHarness?.shortcutLabels.length ?? 0)).toBe(2);

    // Native error keeps switch in previous state and surfaces an alert.
    await page.evaluate(() => window.__disguiseHarness?.failNextSet());
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('alert')).toContainText('Could not update the app icon right now. Try again.');
});

test('Discreet launcher section stays hidden when HrtAppDisguise is unavailable', async ({ page, context }) => {
    await seedStorage(context, baseStorage({ 'hrt-lang': 'en' }));
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /^General\b/ }).click();
    await expect(page.getByRole('switch', { name: 'Neutral app icon' })).toHaveCount(0);
});
