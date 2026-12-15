import { expect, test, type Page } from '@playwright/test';
import { decryptCloudPayload, encryptCloudPayload } from '../src/domain/crypto';
import {
    baseStorage,
    confirmDialog,
    dismissAlert,
    gotoApp,
    makeBundle,
    pasteAndImport,
    pasteAndReplace,
    readStorage,
    type RegisteredUser,
    registerUser,
    seedStorage,
    signedInStorage,
    SYNTHETIC_PASSWORD,
} from './helpers';

const openWeight = async (page: Page) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
    await page.getByRole('tab', { name: 'General', exact: true }).click();
    await page.getByRole('button', { name: /^Weight/ }).click();
};

const holdRecordLock = async (page: Page) => {
    await page.evaluate(() => {
        void navigator.locks.request(
            'hrt-record-store-v1',
            () =>
                new Promise<void>(resolve => {
                    (window as unknown as { releaseRecords: () => void }).releaseRecords = resolve;
                }),
        );
    });
    await expect
        .poll(() => page.evaluate(() => typeof (window as unknown as { releaseRecords?: unknown }).releaseRecords))
        .toBe('function');
    return () => page.evaluate(() => (window as unknown as { releaseRecords: () => void }).releaseRecords());
};

test('startup does not write default record arrays or model settings', async ({ page, context }) => {
    await seedStorage(context, baseStorage());
    await gotoApp(page);
    expect(await page.evaluate(() => localStorage.getItem('hrt-events'))).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('hrt-weight'))).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('hrt-plan'))).toBeNull();
});
test('Quick Log keeps a weight draft open on web without native dialogs', async ({ page, context }) => {
    await page.addInitScript(() => {
        Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { value: undefined });
    });
    await seedStorage(context, baseStorage({ 'hrt-weight': '70' }));
    await gotoApp(page);
    await openWeight(page);
    const field = page.getByRole('spinbutton', { name: 'Weight', exact: true });
    await field.fill('72');
    await page.getByRole('button', { name: 'Quick log dose', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Finish the current step' })).toBeVisible();
    await expect(field).toHaveValue('72');
    expect(await page.evaluate(() => localStorage.getItem('hrt-weight'))).toBe('70');
});

test('failed save keeps the confirmed value and the open edit form', async ({ page, context }, testInfo) => {
    await seedStorage(context, baseStorage({ 'hrt-weight': '70' }));
    await gotoApp(page);
    await openWeight(page);
    await page.evaluate(() => {
        const original = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            if (key === 'hrt-weight' && value === '72')
                throw new DOMException('Synthetic full disk', 'QuotaExceededError');
            return original.call(this, key, value);
        };
    });
    await page.getByRole('spinbutton').fill('72');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('spinbutton')).toHaveValue('72');
    await expect(page.getByRole('alert')).toContainText('could not be saved');
    await page.screenshot({ path: testInfo.outputPath('storage-failure.png') });
    expect(await page.evaluate(() => localStorage.getItem('hrt-weight'))).toBe('70');
});
test('save waits for the browser storage lock before leaving the form', async ({ page, context }) => {
    await seedStorage(context, baseStorage({ 'hrt-weight': '70' }));
    await gotoApp(page);
    await openWeight(page);
    const release = await holdRecordLock(page);
    await page.getByRole('spinbutton').fill('72');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('spinbutton')).toHaveValue('72');
    expect(await page.evaluate(() => localStorage.getItem('hrt-weight'))).toBe('70');
    await release();
    await expect(page.getByRole('spinbutton')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('hrt-weight'))).toBe('72');
});
test('startup recovery failure blocks records and can retry without replacing them', async ({ page, context }) => {
    await seedStorage(context, baseStorage({ 'hrt-weight': '70', 'hrt-replace-journal-v1': '{bad' }));
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Could not open local records' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Settings', exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('hrt-weight'))).toBe('70');
    // Simulate recovery becoming possible; no production bypass is provided.
    await page.evaluate(() => localStorage.removeItem('hrt-replace-journal-v1'));
    await page.getByRole('button', { name: 'Reload', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('hrt-weight'))).toBe('70');
});
test('mode hydration preserves the settings page and shows the selected mode', async ({ page, context }) => {
    await seedStorage(context, baseStorage());
    await gotoApp(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /HRT mode/ }).click();
    await page.getByRole('button', { name: /^Masculinizing HRT/ }).click();
    await expect(page.getByRole('button', { name: /^Masculinizing HRT/ })).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => localStorage.getItem('hrt-mode'))).toBe('transmasc');
    expect(await page.evaluate(() => localStorage.getItem('hrt-masc-events'))).toBeNull();
});
test('a stale tab cannot overwrite a newer committed edit', async ({ page, context }) => {
    await seedStorage(context, baseStorage({ 'hrt-weight': '70' }));
    await gotoApp(page);
    const other = await context.newPage();
    await gotoApp(other);
    await openWeight(page);
    await openWeight(other);
    await page.getByRole('spinbutton').fill('72');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('spinbutton')).toHaveCount(0);
    await other.getByRole('spinbutton').fill('73');
    await other.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(other.getByRole('alert')).toContainText('could not be saved');
    await expect(other.getByRole('spinbutton')).toHaveValue('73');
    expect(await other.evaluate(() => localStorage.getItem('hrt-weight'))).toBe('72');
    await other.close();
});
test('a delayed save cannot navigate away from a newer page', async ({ page, context }) => {
    await seedStorage(context, baseStorage({ 'hrt-weight': '70' }));
    await gotoApp(page);
    await openWeight(page);
    const release = await holdRecordLock(page);
    await page.getByRole('spinbutton').fill('72');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('button', { name: 'Labs', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Lab results', exact: true })).toBeVisible();
    await release();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('hrt-weight'))).toBe('72');
    await expect(page.getByRole('heading', { name: 'Lab results', exact: true })).toBeVisible();
});

const openLabs = async (page: Page) => {
    await page.getByRole('button', { name: 'Labs', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Lab results', exact: true })).toBeVisible();
};

const queueReplacement = async (page: Page, weight = '72', weightUpdatedAt = Date.now() - 60_000) => {
    await gotoApp(page);
    await openWeight(page);
    const release = await holdRecordLock(page);
    await page.getByRole('spinbutton').fill(weight);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await openLabs(page);
    await pasteAndReplace(page, JSON.stringify(makeBundle({ weight: 61, weightUpdatedAt })));
    return release;
};

test('a queued replacement cannot reopen over a new import after leaving Settings', async ({ page, context }) => {
    await seedStorage(context, baseStorage({ 'hrt-weight': '70' }));
    const release = await queueReplacement(page);
    await confirmDialog(page, 'Replace everything');

    // The earlier save will invalidate the replacement, but this visit owns a new prompt.
    await openLabs(page);
    await pasteAndImport(page, JSON.stringify(makeBundle()));
    const dialog = page.locator('[data-prompt="confirm"]');
    await expect(dialog).toContainText('Merge this backup?');
    await release();
    // Take the lock again after the save and its queued continuation have run.
    await page.evaluate(() => navigator.locks.request('hrt-record-store-v1', () => undefined));
    await expect(dialog).toContainText('Merge this backup?');
    await confirmDialog(page, 'Cancel');
    await expect(page.getByRole('button', { name: 'Import', exact: true })).toBeEnabled();
    expect(await readStorage(page, 'hrt-weight')).toBe(72);
});

test('a renewed replacement prompt closes when switching from Import to Export', async ({ page, context }) => {
    await seedStorage(context, baseStorage({ 'hrt-weight': '70' }));
    const release = await queueReplacement(page);
    await confirmDialog(page, 'Replace everything');
    const dialog = page.locator('[data-prompt="confirm"]');
    await expect(dialog).toBeHidden();
    await release();
    await expect(dialog).toContainText('Replace this device');
    await page.getByRole('button', { name: 'Export a copy first' }).click();
    await expect(page.getByRole('button', { name: /Complete backup/ })).toBeVisible();
    await expect(dialog).toBeHidden();
    expect(await readStorage(page, 'hrt-weight')).toBe(72);
});

test('a queued replacement waits for the clock to pass the reviewed edit before a retry', async ({ page, context }) => {
    const now = Date.now();
    await page.clock.setFixedTime(now);
    await seedStorage(context, baseStorage({ 'hrt-weight': '70', 'hrt-weight-at': String(now) }));
    // Saving the same value at the same instant holds the queue without changing the snapshot.
    const release = await queueReplacement(page, '70');
    await page.clock.setFixedTime(now + 100);
    await confirmDialog(page, 'Replace everything');
    await page.clock.setFixedTime(now - 100);
    await release();
    await expect(page.locator('[data-prompt="alert"]')).toContainText('Check the date and time');
    await dismissAlert(page);
    expect(await readStorage(page, 'hrt-weight')).toBe(70);
    await page.clock.setFixedTime(now + 100);
    await page.getByRole('button', { name: 'Replace device', exact: true }).click();
    await confirmDialog(page, 'Replace everything');
    await expect(page.locator('[data-prompt="alert"]')).toContainText('Complete backup restored.');
    expect(await readStorage(page, 'hrt-weight')).toBe(61);
    expect(await readStorage(page, 'hrt-weight-at')).toBe(now + 100);
});

test('a queued replacement stops if a one-millisecond rollback invalidates the backup', async ({ page, context }) => {
    const now = Date.now();
    await page.clock.setFixedTime(now);
    await seedStorage(context, baseStorage({ 'hrt-weight': '70', 'hrt-weight-at': String(now) }));
    const release = await queueReplacement(page, '70', now + 5 * 60_000);
    await confirmDialog(page, 'Replace everything');
    await page.clock.setFixedTime(now - 1);
    await release();
    const alert = page.locator('[data-prompt="alert"]');
    await expect(alert).toContainText('not a complete backup');
    await page.getByRole('button', { name: 'Export a copy first' }).click();
    await expect(page.getByRole('button', { name: /Complete backup/ })).toBeVisible();
    await expect(alert).toBeHidden();
    expect(await readStorage(page, 'hrt-weight')).toBe(70);
    expect(await readStorage(page, 'hrt-weight-at')).toBe(now);
    expect(await readStorage(page, 'hrt-cal-method')).toBe('ekf');
});

test('a clock rollback beyond tolerance stops Replace without inviting an unsafe retry', async ({ page, context }) => {
    const now = Date.now();
    await page.clock.setFixedTime(now);
    await seedStorage(context, baseStorage({ 'hrt-weight': '70', 'hrt-weight-at': String(now) }));
    const release = await queueReplacement(page, '70', now - 3_600_000);
    const paste = page.getByPlaceholder('Paste JSON content here...');
    const backup = await paste.inputValue();
    await confirmDialog(page, 'Replace everything');
    await page.clock.setFixedTime(now - 6 * 60_000);
    await release();
    const alert = page.locator('[data-prompt="alert"]');
    await expect(alert).toContainText('Check the date and time');
    await dismissAlert(page);
    await expect(page.locator('[data-prompt="confirm"]')).toBeHidden();
    const replace = page.getByRole('button', { name: 'Replace device', exact: true });
    await expect(replace).toBeEnabled();
    await expect(paste).toHaveValue(backup);
    await replace.click();
    await confirmDialog(page, 'Replace everything');
    await expect(alert).toContainText('Check the date and time');
    await page.getByRole('button', { name: 'Export a copy first' }).click();
    await expect(page.getByRole('button', { name: /Complete backup/ })).toBeVisible();
    await expect(alert).toBeHidden();
    expect(await readStorage(page, 'hrt-weight')).toBe(70);
    expect(await readStorage(page, 'hrt-weight-at')).toBe(now);
});

test('sync uploads the merged panel and unitless legacy E2 reading in their correct arrays', async ({
    page,
    context,
    request,
}) => {
    const user = await registerUser(request, 'lab-sync');
    const key = Buffer.alloc(32, 1).toString('base64');
    const storageKey = `hrt-u${user.user.id}-lab-results`;
    const old = { id: 'legacy', timeH: 500000, concValue: 125 };
    const shbg = { id: 'shbg', timeH: 500001, concValue: 40, unit: 'nmol/l', analyte: 'SHBG', drawId: 'panel' };
    await seedStorage(
        context,
        signedInStorage(user, { 'app-auto-backup': 'true', enc_key: key, [storageKey]: JSON.stringify([shbg]) }),
    );
    const remote = await encryptCloudPayload(JSON.stringify({ labResults: [old] }), key);
    await page.route('**/api/content', route =>
        route.fulfill({
            json: route.request().method() === 'POST' ? { id: 'new' } : [{ id: 'old', created_at: 1700000000 }],
        }),
    );
    await page.route('**/api/content/old', route => route.fulfill({ json: { data: JSON.stringify(remote) } }));
    const upload = page.waitForRequest(r => r.url().endsWith('/api/content') && r.method() === 'POST', {
        timeout: 15_000,
    });
    await gotoApp(page);
    const cleartext = await decryptCloudPayload((await upload).postDataJSON().data, key);
    expect(cleartext).not.toBeNull();
    const payload = JSON.parse(cleartext!);
    const estradiol = { ...old, unit: 'pmol/l' };
    expect(payload.labResults).toEqual([estradiol]);
    expect(payload.modes.transfem.labResults).toEqual([estradiol]);
    expect(payload.modes.transfem.panelResults).toEqual([shbg]);
    expect(await page.evaluate(k => JSON.parse(localStorage.getItem(k)!), storageKey)).toEqual([shbg, estradiol]);
});

async function openCloudBackup(page: Page, backup: unknown) {
    await page.route('**/api/content', route =>
        route.fulfill({ json: [{ id: 'sample', created_at: 1700000000, data_size: 200 }] }),
    );
    await page.route('**/api/content/sample', route => route.fulfill({ json: { data: JSON.stringify(backup) } }));
    await gotoApp(page);
    await page.getByRole('button', { name: 'Account', exact: true }).click();
}

test('a panel merges despite unreadable doses and its result stays reachable after the row closes', async ({
    page,
    context,
    request,
}) => {
    const user = await registerUser(request, 'panel-merge');
    const shbg = { id: 'shbg', timeH: 500001, concValue: 40, unit: 'nmol/l', analyte: 'SHBG', drawId: 'panel' };
    const backup = { mode: 'transmasc', labResults: [], panelResults: [shbg] };
    const eventsKey = `hrt-u${user.user.id}-masc-events`;
    await seedStorage(context, signedInStorage(user, { [eventsKey]: 'malformed' }));
    await openCloudBackup(page, backup);
    const row = page.locator('[role="button"][aria-expanded]');
    await row.click();
    const merge = page.getByRole('button', { name: /^Merge/ });
    const confirm = page.getByRole('button', { name: /^Confirm merge/ });
    await merge.focus();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeFocused();
    await merge.click();
    await expect(confirm).toHaveAccessibleName('Confirm merge (+1)');
    await confirm.click();
    await expect(row).toHaveAttribute('aria-expanded', 'false');
    const alert = page.locator('[data-prompt="alert"]');
    await expect(alert).toContainText('Merged successfully.');
    await alert.getByRole('button', { name: 'OK' }).click({ timeout: 5000 });
    await expect(alert).toHaveCount(0);
    expect(await readStorage(page, `hrt-u${user.user.id}-masc-lab-results`)).toEqual([shbg]);
    expect(await page.evaluate(k => localStorage.getItem(k), eventsKey)).toBe('malformed');
    await row.click();
    await expect(merge).toHaveAccessibleName('Merge');
    await merge.click();
    await expect(page.getByText('No differences', { exact: true })).toBeVisible();
    await expect(confirm).toHaveCount(0);
});

test('a panel in the other mode can be merged even if its ID exists in the active mode', async ({
    page,
    context,
    request,
}) => {
    const user = await registerUser(request, 'panel-ids');
    const key = `hrt-u${user.user.id}-lab-results`;
    const current = { id: 'shared', timeH: 500001, concValue: 125, unit: 'pmol/l' };
    const other = { ...current, analyte: 'SHBG', unit: 'nmol/l', concValue: 40 };
    const backup = {
        modes: { transfem: { labResults: [current] }, transmasc: { labResults: [], panelResults: [other] } },
    };
    await seedStorage(context, signedInStorage(user, { [key]: JSON.stringify([current]) }));
    await openCloudBackup(page, backup);
    await page.locator('[role="button"][aria-expanded]').click();
    await page.getByRole('button', { name: /^Merge/ }).click();
    const confirm = page.getByRole('button', { name: /^Confirm merge/ });
    await expect(confirm).toHaveAccessibleName('Confirm merge (+1)');
    await confirm.click();
    await expect(page.locator('[data-prompt="alert"]')).toContainText('Merged successfully.');
    expect(await readStorage(page, key)).toEqual([current]);
    expect(await readStorage(page, `hrt-u${user.user.id}-masc-lab-results`)).toEqual([other]);
});

for (const mode of ['transfem', 'transmasc']) {
    test(`unreadable transmasc labs only block merges targeting them (destination ${mode})`, async ({
        page,
        context,
        request,
    }) => {
        const user = await registerUser(request, 'panel-local');
        const key = `hrt-u${user.user.id}-masc-lab-results`;
        const lab = { id: 'e2', timeH: 500001, concValue: 125, analyte: 'E2', unit: 'pmol/l' };
        await seedStorage(context, signedInStorage(user, { [key]: 'malformed' }));
        await openCloudBackup(page, { mode, labResults: [lab] });
        await page.locator('[role="button"][aria-expanded]').click();
        await page.getByRole('button', { name: /^Merge/ }).click();
        const confirm = page.getByRole('button', { name: /^Confirm merge/ });
        if (mode === 'transmasc') {
            await expect(page.getByText('Could not open local records', { exact: true })).toBeVisible();
            await expect(confirm).toHaveCount(0);
        } else {
            await expect(confirm).toHaveAccessibleName('Confirm merge (+1)');
        }
        expect(await page.evaluate(k => localStorage.getItem(k), key)).toBe('malformed');
    });
}

test('a cancelled file import cannot poison a later cloud restore', async ({ page, context, request }) => {
    const user = await registerUser(request, 'cancel-import');
    const key = `hrt-u${user.user.id}-events`;
    const event = {
        id: 'existing',
        route: 'oral',
        ester: 'E2',
        doseMG: 2,
        timeH: Math.floor(Date.now() / 3_600_000) - 24,
        extras: {},
    };
    await seedStorage(context, signedInStorage(user, { [key]: JSON.stringify([event]) }));
    const backup = { events: [{ ...event, id: 'cloud-restored' }], weight: 80 };
    await page.route('**/api/content', route =>
        route.fulfill({ json: [{ id: 'synthetic', created_at: 1700000000, data_size: 200 }] }),
    );
    await page.route('**/api/content/synthetic', route =>
        route.fulfill({
            json: { id: 'synthetic', user_id: user.user.id, created_at: 1700000000, data: JSON.stringify(backup) },
        }),
    );
    await gotoApp(page);
    await pasteAndImport(page, JSON.stringify({ events: [{ ...event, id: 'cancelled-file' }] }));
    await confirmDialog(page, 'Keep it');
    await openWeight(page);
    await page.getByRole('spinbutton').fill('72');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('spinbutton')).toHaveCount(0);
    await page.getByRole('button', { name: 'Account', exact: true }).click();
    await page.locator('[role="button"][aria-expanded="false"]').click();
    await page.getByRole('button', { name: 'Restore', exact: true }).click();
    await confirmDialog(page, 'OK');
    await expect(page.locator('[data-prompt="alert"]')).toContainText('Imported doses successfully');
    expect(
        await page.evaluate(
            k => JSON.parse(localStorage.getItem(k) ?? '[]').map((item: { id: string }) => item.id),
            key,
        ),
    ).toEqual(['cloud-restored']);
});

test.describe('account pages', () => {
    // Simulated expiry only clears the browser session. Share one read-only
    // account so registration doesn't exhaust the rate limit shared with DELETE.
    let user: RegisteredUser;
    test.beforeAll(async ({ request }) => {
        user = await registerUser(request, 'expired-view');
    });

    for (const title of ['Edit username', 'Change password', 'Delete account']) {
        test(`session expiry leaves the ${title} page`, async ({ page, context }) => {
            await seedStorage(context, signedInStorage(user));
            await gotoApp(page);
            await page.getByRole('button', { name: 'Account', exact: true }).click();
            await page.getByRole('button', { name: new RegExp(`^${title}`) }).click();
            await page.evaluate(() => window.dispatchEvent(new Event('auth:unauthorized')));
            await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
            expect(await page.evaluate(() => localStorage.getItem('auth_token'))).toBeNull();
        });
    }
});

test('a concurrent session expiry cannot skip local cleanup after account deletion', async ({
    page,
    context,
    request,
}) => {
    const user = await registerUser(request, 'delete-records');
    const accountWeight = `hrt-u${user.user.id}-weight`;
    await seedStorage(context, signedInStorage(user, { [accountWeight]: '80', 'hrt-weight': '70' }));
    await page.route('**/api/user/me', async route => {
        if (route.request().method() !== 'DELETE') return route.continue();
        const response = await route.fetch();
        expect(response.ok(), `DELETE /api/user/me returned ${response.status()}`).toBe(true);
        await page.evaluate(() => window.dispatchEvent(new Event('auth:unauthorized')));
        await route.fulfill({ response });
    });
    await gotoApp(page);
    await page.getByRole('button', { name: 'Account', exact: true }).click();
    await page.getByRole('button', { name: /^Delete account/ }).click();
    await expect(page.getByText(/also removes its records from this device/)).toBeVisible();
    await page.getByLabel('Enter password to confirm').fill(SYNTHETIC_PASSWORD);
    await page.getByRole('button', { name: 'Delete account', exact: true }).click();
    await expect(page.getByText(/Your account has been deleted/)).toBeVisible();
    expect(await page.evaluate(key => localStorage.getItem(key), accountWeight)).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('hrt-weight'))).toBe('70');
});

test('web keeps its manual language picker and saves an explicit choice', async ({ page, context }) => {
    await seedStorage(context, { 'app-onboarded': 'true' });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByRole('button', { name: /^语言设置/ }).click();
    await expect(page.getByRole('button', { name: /跟随系统/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'English', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.reload();
    await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    expect(await page.evaluate(() => localStorage.getItem('hrt-lang'))).toBe('en');
});

test('a failed portable preference retains its selection and displays a storage error', async ({ page, context }) => {
    await seedStorage(context, baseStorage());
    await gotoApp(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /^Language/ }).click();
    await page.evaluate(() => {
        const original = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            if (key === 'hrt-lang' && value === 'ja')
                throw new DOMException('Synthetic full disk', 'QuotaExceededError');
            return original.call(this, key, value);
        };
    });
    await page.getByRole('button', { name: '日本語', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('could not be saved');
    await expect(page.getByRole('button', { name: 'English', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: '日本語', exact: true })).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => localStorage.getItem('hrt-lang'))).toBe('en');
});
