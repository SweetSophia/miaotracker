import { expect, test } from '@playwright/test';
import { localCivilDate } from '../../src/utils/checkIns';
import { baseStorage, nowHours, seedStorage } from '../helpers';

test('Overview daily check-in logs cat mood, built-in and custom tags, persists across reload, and marks the chart', async ({
    page,
    context,
}) => {
    const dose = {
        id: 'dose-recent',
        route: 'injection',
        ester: 'EV',
        timeH: nowHours() - 12,
        doseMG: 4,
        extras: {},
    };
    await seedStorage(context, baseStorage({ 'app-theme': 'light', 'hrt-events': JSON.stringify([dose]) }));
    await page.goto('/');

    const card = page.locator('[data-daily-checkin-card]');
    await expect(card).toBeVisible();
    await expect(card.getByRole('button', { name: 'Log mood', exact: true })).toBeVisible();

    // Expand inline editor without any modal dialog and move focus off BODY.
    await card.getByRole('button', { name: 'Log mood', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const editorHeading = card.getByRole('heading', { name: 'How are you feeling today?', exact: true });
    await expect(editorHeading).toBeVisible();
    await expect(editorHeading).toBeFocused();

    // Pick "Good" cat mood, built-in tags, inline custom tag, and short note.
    await card.locator('label', { hasText: 'Good' }).click();
    await card.getByRole('button', { name: 'Calm', exact: true }).click();
    await card.getByRole('button', { name: 'High libido', exact: true }).click();
    await expect(card.getByRole('button', { name: 'Calm', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(card.getByRole('button', { name: 'High libido', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
    );

    await card.getByRole('button', { name: 'Custom', exact: true }).click();
    const customInput = card.getByLabel('Custom tag', { exact: true });
    await customInput.fill('Sore chest');
    await card.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(card.getByRole('button', { name: 'Sore chest', exact: true })).toHaveAttribute('aria-pressed', 'true');

    await card.getByLabel('Note (optional)', { exact: true }).fill('Slept well after dose day');
    await card.getByRole('button', { name: 'Save check-in', exact: true }).click();

    // Collapsed card shows today's summary and Edit CTA.
    await expect(card.getByText('Today: Good', { exact: true })).toBeVisible();
    await expect(card.getByText('Calm, High libido, Sore chest')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();

    // Chart displays a baseline check-in marker and a toggle pill with stable accessible name.
    const marker = page.locator('[data-checkin-marker]');
    await expect(marker).toHaveCount(1);
    const chartToggle = page.getByRole('button', { name: 'Check-ins', exact: true });
    await expect(chartToggle).toHaveAttribute('aria-pressed', 'true');
    await chartToggle.click();
    await expect(chartToggle).toHaveAttribute('aria-pressed', 'false');
    await expect(marker).toHaveCount(0);
    await chartToggle.click();
    await expect(chartToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(marker).toHaveCount(1);

    // Persists across reload.
    await page.reload();
    await expect(card.getByText('Today: Good', { exact: true })).toBeVisible();
    await expect(page.locator('[data-checkin-marker]')).toHaveCount(1);
});

test('History filters check-ins, supports inline edit/delete, and preserves past custom tags when removed from picker', async ({
    page,
    context,
}) => {
    const nowH = nowHours();
    const todayDate = localCivilDate(Date.now());
    const twoDaysAgoMs = Date.now() - 2 * 24 * 3_600_000;
    const twoDaysAgoDate = localCivilDate(twoDaysAgoMs);

    const dose = {
        id: 'dose-today',
        route: 'oral',
        ester: 'EV',
        timeH: nowH - 1,
        doseMG: 2,
        extras: {},
    };
    const checkInStore = {
        entries: [
            {
                id: 'ci-today',
                date: todayDate,
                timeH: nowH - 0.5,
                mood: 4,
                tags: ['calm'],
                customTags: ['Morning walk'],
                note: 'Steady day',
                updatedAt: Date.now() - 60_000,
            },
            {
                id: 'ci-older',
                date: twoDaysAgoDate,
                timeH: twoDaysAgoMs / 3_600_000,
                mood: 2,
                tags: ['low_energy'],
                customTags: ['Morning walk'],
                updatedAt: Date.now() - 120_000,
            },
        ],
        customTags: ['Morning walk'],
    };

    await seedStorage(
        context,
        baseStorage({
            'app-theme': 'dark',
            'hrt-events': JSON.stringify([dose]),
            'hrt-check-ins': JSON.stringify(checkInStore),
        }),
    );
    await page.goto('/');
    await page.getByRole('button', { name: 'History', exact: true }).click();

    // Both check-in rows (including the check-in-only older day) and the dose row render.
    await expect(page.locator('[data-event-id="dose-today"]')).toBeVisible();
    await expect(page.locator('[data-checkin-id="ci-today"]')).toBeVisible();
    await expect(page.locator('[data-checkin-id="ci-older"]')).toBeVisible();

    // Check-ins filter isolates check-ins and hides dose rows.
    await page.getByRole('button', { name: 'Check-ins', exact: true }).click();
    await expect(page.locator('[data-event-id="dose-today"]')).toHaveCount(0);
    await expect(page.locator('[data-checkin-id="ci-today"]')).toBeVisible();
    await expect(page.locator('[data-checkin-id="ci-older"]')).toBeVisible();

    // Inline edit: Escape closes and restores focus to the History row button.
    const todayRow = page.locator('[data-checkin-id="ci-today"]');
    const todaySummaryBtn = todayRow.locator('> button');
    await todaySummaryBtn.click();
    await expect(todaySummaryBtn).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(todaySummaryBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(todaySummaryBtn).toBeFocused();

    // Reopen, remove custom tag from picker, upgrade mood to Great, save.
    await todaySummaryBtn.click();
    await todayRow.getByRole('button', { name: 'Remove custom tag Morning walk', exact: true }).click();
    // Existing entry still keeps "Morning walk" selected unless explicitly toggled off.
    await expect(todayRow.getByRole('button', { name: 'Morning walk', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
    );
    await todayRow.locator('label', { hasText: 'Great' }).click();
    await todayRow.getByRole('button', { name: 'Save check-in', exact: true }).click();
    await expect(todaySummaryBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(todaySummaryBtn).toBeFocused();

    await expect(todaySummaryBtn.getByText('Great', { exact: true })).toBeVisible();
    await expect(todaySummaryBtn.getByText(/Morning walk/)).toBeVisible();
    // Older entry also preserved its custom tag.
    await expect(page.locator('[data-checkin-id="ci-older"] > button').getByText(/Morning walk/)).toBeVisible();

    // Delete older check-in via inline editor + inline confirm prompt.
    const olderRow = page.locator('[data-checkin-id="ci-older"]');
    await olderRow.locator('> button').click();
    await olderRow.getByRole('button', { name: 'Delete', exact: true }).click();
    const confirmPrompt = page.locator('[data-prompt="confirm"]');
    await confirmPrompt.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.locator('[data-checkin-id="ci-older"]')).toHaveCount(0);
});
