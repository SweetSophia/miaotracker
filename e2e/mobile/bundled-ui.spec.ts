import { expect, test } from '@playwright/test';
import { baseStorage, seedStorage, makeBundle, pasteAndImport, confirmDialog, readStorage } from '../helpers';

test('reviews newly eligible backup fields at both confirmations and lets the user cancel', async ({
    page,
    context,
}) => {
    const now = Date.now();
    const localAt = now - 3_600_000;
    const modelAt = now + 5 * 60_000;
    await page.clock.setFixedTime(now - 1);
    await seedStorage(
        context,
        baseStorage({
            'hrt-model-settings-at': String(localAt),
            'hrt-age-beta': 'false',
            'hrt-weight': '70',
            'hrt-weight-at': String(localAt),
            'app-theme': 'light',
        }),
    );
    const bundle = {
        ...makeBundle({
            calibration: { method: 'off', historyMode: 'forward' },
            weight: 64,
            weightUpdatedAt: modelAt + 1,
            preferences: { 'app-theme': 'dark' },
        }),
        modelSettings: { calibrationMethod: 'off', calibrationHistoryMode: 'forward', ageBeta: true },
        modelSettingsUpdatedAt: modelAt,
    };
    await page.goto('/');
    await pasteAndImport(page, JSON.stringify(bundle));
    const dialog = page.locator('[data-prompt="confirm"]');
    await expect(dialog).toContainText('calibration');

    // Model settings enter the allowed window first, then weight a millisecond later.
    await page.clock.setFixedTime(now);
    await confirmDialog(page, 'Merge');
    await expect(dialog).toContainText('weight');
    await expect(dialog).not.toContainText('calibration');
    await confirmDialog(page, 'Merge');
    await expect(dialog).toContainText("Use the backup's calibration too?");
    await page.clock.setFixedTime(now + 1);
    await confirmDialog(page, "Use the backup's");
    await expect(dialog).toContainText('Merge this backup?');
    await expect(dialog).not.toContainText('weight');
    await confirmDialog(page, 'Merge');
    await confirmDialog(page, 'Keep it');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Import', exact: true })).toBeEnabled();
    await expect(page.getByPlaceholder('Paste JSON content here...')).toHaveValue(JSON.stringify(bundle));
    await page.reload();
    await expect(page.getByRole('button', { name: 'Overview', exact: true })).toBeVisible();
    expect(await readStorage(page, 'hrt-cal-method')).toBe('ekf');
    expect(await readStorage(page, 'hrt-cal-history-mode')).toBe('retrospective');
    expect(await readStorage(page, 'hrt-age-beta')).toBe(false);
    expect(await readStorage(page, 'hrt-model-settings-at')).toBe(localAt);
    expect(await readStorage(page, 'hrt-weight')).toBe(70);
    expect(await readStorage(page, 'app-theme')).toBe('light');
});

test('imports both modes and renders bundled diagrams without a backend', async ({ page, context }) => {
    await seedStorage(context, baseStorage());
    await page.goto('/');
    const bundle = makeBundle();
    bundle.calibration.method = 'ekf';
    const common = { timeH: Date.now() / 3_600_000 - 24, route: 'injection', extras: {} };
    bundle.modes.transfem.events = [{ ...common, id: 'synthetic-f', ester: 'EV', doseMG: 4 }];
    bundle.modes.transmasc.events = [{ ...common, id: 'synthetic-m', ester: 'TE', doseMG: 50 }];
    await pasteAndImport(page, JSON.stringify(bundle));
    await confirmDialog(page, 'Merge');
    await expect(page.locator('[data-prompt="alert"]')).toContainText('Backup merged.');
    await page.locator('[data-prompt="alert"]').getByRole('button', { name: 'OK', exact: true }).click();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Overview', exact: true })).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('hrt-events') ?? '[]')[0].id)).toBe('synthetic-f');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('hrt-masc-events') ?? '[]')[0].id)).toBe(
        'synthetic-m',
    );
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'About', exact: true }).click();
    await page.getByRole('button', { name: 'Everyday security', exact: true }).click();
    const section = page.locator('#extended-network-map');
    await section.scrollIntoViewIfNeeded();
    await expect(section.locator('.opsec-mermaid svg')).toHaveCount(1, { timeout: 30_000 });
    await expect(section.locator('.opsec-mermaid-fallback')).toHaveCount(0);
});
