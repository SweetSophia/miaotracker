import { expect, test } from '@playwright/test';
import type { LabResult } from '../../src/domain/types';
import { baseStorage, nowHours, readStorage, seedStorage } from '../helpers';

test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, reducedMotion: 'reduce' });

test('a unitless legacy estradiol result opens on startup with its original value', async ({ context, page }) => {
    const old = { id: 'legacy', timeH: nowHours() - 24, concValue: 125 };
    await seedStorage(context, baseStorage({ 'hrt-lab-results': JSON.stringify([old]) }));
    await page.goto('/');
    await page.getByRole('button', { name: 'Labs', exact: true }).click();
    await expect(page.getByRole('button', { name: /^125 pmol\/L.*Estradiol/ })).toBeVisible();
    expect(await readStorage(page, 'hrt-lab-results')).toEqual([old]);
});

for (const mode of ['transfem', 'transmasc'] as const) {
    test(
        mode + ' keeps seven readings together while editing and deleting individual results',
        async ({ context, page }) => {
            const key = mode === 'transmasc' ? 'hrt-masc-lab-results' : 'hrt-lab-results';
            const previous = { id: 'previous', timeH: nowHours() - 24, analyte: 'SHBG', concValue: 30, unit: 'nmol/l' };
            await seedStorage(context, baseStorage({ 'hrt-mode': mode, [key]: JSON.stringify([previous]) }));
            const button = (name: string | RegExp) =>
                page.getByRole('button', { name, exact: typeof name === 'string' });
            const field = (name: string | RegExp) => page.getByRole('textbox', { name });
            const labs = async () => (await readStorage<LabResult[]>(page, key)) ?? [];
            await page.goto('/');
            await button('Labs').click();
            await button('Add lab result').first().click();
            await field('Estradiol level').fill('140');
            await field('Testosterone level').fill('5.5');
            await page.getByRole('tab', { name: 'nmol/L' }).click();
            for (const [marker, value] of [
                ['P4', '8'],
                ['PRL', '9'],
                ['FSH', '6'],
                ['LH', '4'],
                ['SHBG', '34'],
            ] as const) {
                const name = new RegExp(marker);
                await page.getByRole('group', { name: 'More measurements' }).getByRole('button', { name }).click();
                await field(name).fill(value);
                if (marker === 'P4') {
                    await page.getByRole('tablist', { name }).getByRole('tab', { name: 'nmol/L' }).click();
                }
            }
            await field(/LH/).fill('1.2,3');
            await expect(button('Save')).toBeDisabled();
            await field(/LH/).fill('4');
            await button('Save').click();
            await expect.poll(labs).toHaveLength(8);
            const draw = (await labs()).filter(l => l.id !== previous.id);
            expect(draw[0].drawId).toBeTruthy();
            expect(new Set(draw.map(l => l.id)).size).toBe(7);
            expect(new Set(draw.map(l => l.drawId)).size).toBe(1);
            expect(new Set(draw.map(l => l.timeH)).size).toBe(1);
            const byMarker = (records: LabResult[]) =>
                Object.fromEntries(records.filter(l => l.id !== previous.id).map(l => [l.analyte, l]));
            const original = byMarker(draw);
            expect(Object.keys(original).sort()).toEqual(['E2', 'FSH', 'LH', 'P4', 'PRL', 'SHBG', 'T']);
            await page.reload();
            await button('Labs').click();
            await expect(button(/^34 nmol\/L/)).toBeVisible();
            await button(/^8 nmol\/L/).click();
            await field(/P4/).fill('10');
            await button('Save').click();
            await expect.poll(async () => byMarker(await labs()).P4.concValue).toBe(10);
            await button(/^34 nmol\/L/).click();
            await field(/SHBG/).fill('35');
            await button('Save').click();
            await expect.poll(async () => byMarker(await labs()).SHBG.concValue).toBe(35);
            const edited = byMarker(await labs());
            expect(edited.T).toEqual(original.T);
            for (const marker of ['P4', 'SHBG']) {
                expect(edited[marker]).toMatchObject({
                    id: original[marker].id,
                    drawId: draw[0].drawId,
                    timeH: draw[0].timeH,
                    unit: 'nmol/l',
                });
            }
            await button(/^Sex hormone-binding globulin/).click();
            await expect(button(/^10 nmol\/L/)).toHaveCount(0);
            await expect(page.locator('figure').filter({ hasText: 'SHBG' }).locator('circle')).toHaveCount(2);
            await button(/^35 nmol\/L/).click();
            await button('Delete').click();
            const dialog = page.locator('[data-prompt="confirm"]');
            await expect(dialog).toContainText('SHBG');
            await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
            await expect.poll(labs).toHaveLength(7);
            const remaining = await labs();
            expect(remaining).toContainEqual(previous);
            expect(remaining).toEqual(expect.arrayContaining(Object.values(edited).filter(l => l.analyte !== 'SHBG')));
        },
    );
}

test('a narrow German form fits the marker names and saves SHBG on its own without inheriting an E2 assay', async ({
    page,
    context,
}) => {
    const legacy = { id: 'legacy', timeH: nowHours() - 24, unit: 'pg/ml', concValue: 95, assay: 'lcms' };
    await seedStorage(context, baseStorage({ 'hrt-lang': 'de', 'hrt-lab-results': JSON.stringify([legacy]) }));
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Laborwerte', exact: true }).click();
    await page.getByRole('button', { name: 'Laborwert hinzufügen' }).click();
    await page.evaluate(() => (document.documentElement.style.fontSize = '22px'));
    const choices = page.getByRole('group', { name: 'Weitere Laborwerte' });
    await expect(choices.getByRole('button')).toHaveCount(5);
    for (const choice of await choices.getByRole('button').all()) {
        expect(
            await choice.evaluate(
                el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth,
            ),
        ).toBe(true);
    }
    await choices.getByRole('button', { name: /SHBG/ }).click();
    await page.getByRole('textbox', { name: /SHBG/ }).fill('30,5');
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expect.poll(() => readStorage<LabResult[]>(page, 'hrt-lab-results')).toHaveLength(2);
    const results = await readStorage<LabResult[]>(page, 'hrt-lab-results');
    expect(results?.[0]).toEqual(legacy);
    expect(results?.[1]).toMatchObject({ analyte: 'SHBG', unit: 'nmol/l', concValue: 30.5 });
    expect(results?.[1].assay).toBeUndefined();
});
