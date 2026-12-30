import { expect, test } from '@playwright/test';
import { baseStorage, seedStorage } from '../helpers';

test.use({ viewport: { width: 390, height: 844 } });

test('failed language switch preserves the active language and surfaces an inline reload alert', async ({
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

test('boot-time locale failure shows a localized reload screen with no raw keys', async ({ page, context }) => {
    await seedStorage(context, baseStorage({ 'hrt-lang': 'de' }));
    await page.route('**/assets/de-*.js', route => route.abort());
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'Etwas ist schiefgelaufen', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Neu laden', exact: true })).toBeVisible();
});
