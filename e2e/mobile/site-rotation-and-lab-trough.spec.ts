import { expect, test } from '@playwright/test';
import { baseStorage, readStorage, seedStorage } from '../helpers';

test.use({ viewport: { width: 390, height: 844 } });

test('site rotation suggests the opposite side on injection logs, displays in History, and clears on edit', async ({
    page,
    context,
}) => {
    await seedStorage(context, baseStorage({ 'hrt-lang': 'en' }));
    await page.goto('/');

    // Open Quick Log and select Injection.
    await page.getByRole('button', { name: 'Quick log dose' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /^Route\b/ }).click();
    await dialog.getByRole('option', { name: 'Injection', exact: true }).click();

    const siteGroup = dialog.getByRole('group', { name: 'Site (optional)' });
    await expect(siteGroup).toBeVisible();
    await expect(siteGroup.getByText(/^Last:/)).toHaveCount(0);

    // Log first dose on Left thigh.
    await siteGroup.getByRole('button', { name: 'Left thigh', exact: true }).click();
    await expect(siteGroup.getByRole('button', { name: 'Left thigh', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
    );
    await dialog.getByRole('textbox', { name: 'Dose (mg)' }).fill('5');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toHaveCount(0);

    // History row shows the logged site cleanly and localStorage persists it across reads.
    const persisted = await readStorage<{ site?: string }[]>(page, 'hrt-events');
    expect(persisted?.[0]?.site).toBe('left_thigh');
    await page.getByRole('button', { name: 'History', exact: true }).click();
    await expect(page.locator('[data-event-id]').filter({ hasText: 'Left thigh' })).toHaveCount(1);

    // Reopening Quick Log suggests Right thigh next.
    await page.getByRole('button', { name: 'Quick log dose' }).click();
    await expect(dialog).toBeVisible();
    await expect(siteGroup.getByText('Last: Left thigh. Suggested next: Right thigh.')).toBeVisible();
    const suggestedBtn = siteGroup.getByRole('button', { name: 'Right thigh (Next)' });
    await expect(suggestedBtn).toBeVisible();
    await suggestedBtn.click();
    await expect(siteGroup.getByRole('button', { name: 'Right thigh', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
    );
    await dialog.getByRole('textbox', { name: 'Dose (mg)' }).fill('5');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toHaveCount(0);

    await expect(page.locator('[data-event-id]').filter({ hasText: 'Right thigh' })).toHaveCount(1);

    // Editing the latest row can clear the optional site.
    const rightRow = page.locator('[data-event-id]').filter({ hasText: 'Right thigh' });
    await rightRow.getByRole('button').first().click();
    const editSiteGroup = rightRow.getByRole('group', { name: 'Site (optional)' });
    await expect(editSiteGroup.getByRole('button', { name: 'Right thigh', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
    );
    await editSiteGroup.getByRole('button', { name: 'Right thigh', exact: true }).click();
    await rightRow.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('[data-event-id]').filter({ hasText: 'Right thigh' })).toHaveCount(0);

    // Switching to Oral hides the site rotation fieldset.
    await page.getByRole('button', { name: 'Quick log dose' }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /^Route\b/ }).click();
    await dialog.getByRole('option', { name: 'Oral', exact: true }).click();
    await expect(dialog.getByRole('group', { name: 'Site (optional)' })).toHaveCount(0);
});

test('Labs shows next trough draw window and live near-trough / near-peak timing context', async ({
    page,
    context,
}) => {
    const nowMs = Date.now();
    const nowH = nowMs / 3_600_000;
    const pad = (n: number) => String(n).padStart(2, '0');
    const localDay = (ms: number) => {
        const d = new Date(ms);
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    };
    const fiveDaysAgoMs = nowMs - 114 * 3_600_000;
    const tenDaysAgoH = nowH - 234;
    const firstDay = localDay(nowMs - 10 * 86_400_000);

    await seedStorage(
        context,
        baseStorage({
            'hrt-lang': 'en',
            'hrt-events': JSON.stringify([
                {
                    id: 'ev-earlier',
                    route: 'injection',
                    ester: 'EV',
                    doseMG: 5,
                    timeH: tenDaysAgoH,
                    extras: {},
                },
                {
                    id: 'ev-recent',
                    route: 'injection',
                    ester: 'EV',
                    doseMG: 5,
                    timeH: fiveDaysAgoMs / 3_600_000,
                    extras: {},
                },
            ]),
            'hrt-plan': JSON.stringify([
                {
                    id: 'plan-ev',
                    route: 'injection',
                    ester: 'EV',
                    doseMG: 5,
                    extras: {},
                    everyDays: 5,
                    timesPerDay: 1,
                    schedule: [
                        {
                            effectiveOn: firstDay,
                            firstDay,
                            everyDays: 5,
                            timesPerDay: 1,
                            clockTimes: ['08:00'],
                        },
                    ],
                },
            ]),
            'hrt-lab-results': JSON.stringify([
                {
                    id: 'lab-peak',
                    timeH: tenDaysAgoH + 24,
                    concValue: 320,
                    unit: 'pg/ml',
                    analyte: 'E2',
                },
            ]),
        }),
    );

    await page.goto('/');
    await page.getByRole('button', { name: 'Labs', exact: true }).click();

    // Next trough draw window card is visible with timing disclaimer.
    await expect(page.getByText('Next trough draw window')).toBeVisible();
    await expect(page.getByText(/Timing context only, not medical advice\./).first()).toBeVisible();

    // Historical lab drawn 24 h after an every-5-day EV shot shows near peak.
    await expect(page.getByText(/24 h after dose, near peak/)).toBeVisible();

    // Opening Add lab result shows live near-trough context for a draw right now (~114 h post-EV).
    await page.getByRole('button', { name: 'Add lab result', exact: true }).click();
    const liveHint = page.getByText(/Drawn 4\.[78] d after your last Estradiol valerate dose, near trough\./);
    await expect(liveHint).toBeVisible();

    // Entering only a non-model marker (SHBG) hides the E2 trough timing hint.
    await page.getByRole('button', { name: 'Sex hormone-binding globulin (SHBG)', exact: true }).click();
    await page.getByRole('textbox', { name: 'Sex hormone-binding globulin (SHBG)' }).fill('65');
    await expect(liveHint).toHaveCount(0);
    await page.getByRole('textbox', { name: 'Sex hormone-binding globulin (SHBG)' }).fill('');
    await expect(liveHint).toBeVisible();

    // Saving a lab result displays near trough on its saved row.
    await page.getByRole('textbox', { name: 'Estradiol level' }).fill('185');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText(/4\.[78] d after dose, near trough/)).toBeVisible();
});
