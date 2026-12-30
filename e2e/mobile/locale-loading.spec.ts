import { expect, test } from '@playwright/test';
import { baseStorage, seedStorage } from '../helpers';

test.use({ viewport: { width: 390, height: 844 } });

test('failed language switch in Settings preserves the active language and surfaces an inline reload alert', async ({
    page,
    context,
}) => {
    await seedStorage(context, baseStorage({ 'hrt-lang': 'en' }));
    await page.route('**/assets/de-*.js', route => route.abort());
    await page.goto('/');

    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /^General/ }).click();
    await page.getByRole('button', { name: /^Language/ }).click();
    await expect(page.getByRole('heading', { name: /^Language\b/ })).toBeVisible();

    await page.getByRole('button', { name: 'Deutsch', exact: true }).click();
    const alert = page.getByRole('alert').filter({ hasText: 'unexpected error' });
    await expect(alert).toBeVisible();
    await expect(alert.getByRole('button', { name: 'Reload', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('button', { name: 'English', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Deutsch', exact: true })).toHaveAttribute('aria-pressed', 'false');

    // Switching back to an already-loaded language clears the error banner cleanly.
    await page.getByRole('button', { name: 'English', exact: true }).click();
    await expect(alert).toHaveCount(0);
});

test('failed language switch in Onboarding preserves the active language and surfaces an inline reload alert', async ({
    page,
    context,
}) => {
    await seedStorage(context, baseStorage({ 'app-onboarded': 'false', 'hrt-lang': 'en' }));
    await page.route('**/assets/de-*.js', route => route.abort());
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'Hello there' })).toBeVisible();
    await page.getByRole('button', { name: 'Deutsch', exact: true }).click();

    const alert = page.getByRole('alert').filter({ hasText: 'unexpected error' });
    await expect(alert).toBeVisible();
    await expect(alert.getByRole('button', { name: 'Reload', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'English', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Deutsch', exact: true })).toHaveAttribute('aria-pressed', 'false');

    await page.getByRole('button', { name: 'English', exact: true }).click();
    await expect(alert).toHaveCount(0);
});

test('boot-time locale loading announces localized status without aria-busy and falls back to reload UI on failure', async ({
    page,
    context,
}) => {
    await seedStorage(context, baseStorage({ 'hrt-lang': 'de' }));
    let failLocale: (() => void) | null = null;
    const holdLocale = new Promise<void>(resolve => {
        failLocale = resolve;
    });
    let localeHandled: (() => void) | null = null;
    const localeDone = new Promise<void>(resolve => {
        localeHandled = resolve;
    });
    let localeRequested = false;
    await page.route('**/assets/de-*.js', async route => {
        localeRequested = true;
        await holdLocale;
        await route.abort();
        localeHandled?.();
    });

    try {
        await page.goto('/');
        const status = page.getByRole('status');
        await expect(status).toBeVisible();
        await expect(status).toHaveText('Wird geladen …');
        await expect(status).not.toHaveAttribute('aria-busy');

        failLocale?.();
        await expect(page.getByRole('heading', { name: 'Etwas ist schiefgelaufen', exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Neu laden', exact: true })).toBeVisible();
    } finally {
        failLocale?.();
        if (localeRequested) {
            await localeDone;
        }
        await page.unroute('**/assets/de-*.js');
    }
});

test('external Android system language change clears a prior locale-load failure', async ({ page, context }) => {
    const storage = baseStorage();
    delete storage['hrt-lang'];
    await seedStorage(context, storage);
    await context.addInitScript(() => {
        const locales = { systemLocales: 'de-DE', appLocales: '' };
        let onChange: (() => void) | undefined;
        Object.assign(window, {
            androidBridge: {},
            __testAndroidLanguage: {
                switchTo(systemLocales: string) {
                    locales.systemLocales = systemLocales;
                    onChange?.();
                },
            },
            Capacitor: {
                PluginHeaders: [
                    {
                        name: 'HrtAppLanguage',
                        methods: [
                            { name: 'read', rtype: 'promise' },
                            { name: 'write', rtype: 'promise' },
                            { name: 'addListener', rtype: 'callback' },
                        ],
                    },
                ],
                nativeCallback: (
                    plugin: string,
                    _method: string,
                    options: { eventName?: string },
                    callback: (event: unknown) => void,
                ) => {
                    if (plugin === 'HrtAppLanguage' && options.eventName === 'change') {
                        onChange = () => callback({});
                        return 'language';
                    }
                    return 'noop';
                },
                nativePromise: async (plugin: string, method: string, options?: { tag?: string }) => {
                    if (plugin === 'HrtAppLanguage') {
                        if (method === 'read') return { ...locales };
                        if (method === 'write') {
                            locales.appLocales = options?.tag ?? '';
                            return {};
                        }
                    }
                    return {};
                },
            },
        });
    });

    await page.route('**/assets/de-*.js', route => route.abort());
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Etwas ist schiefgelaufen', exact: true })).toBeVisible();

    // System language changes externally to a healthy locale; the stale German error must clear.
    await page.evaluate(() => {
        (
            window as unknown as { __testAndroidLanguage: { switchTo: (tag: string) => void } }
        ).__testAndroidLanguage.switchTo('en-US');
    });
    await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /^General/ }).click();
    await page.getByRole('button', { name: /^Language/ }).click();
    await expect(page.getByRole('heading', { name: /^Language\b/ })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
});
