import { expect, test } from '@playwright/test';
import { TRANSLATIONS } from '../../src/i18n/translations';
import { baseStorage, confirmDialog, seedStorage } from '../helpers';

const mobileRepo = 'https://github.com/SweetSophia/miaotracker';
const webRepo = 'https://github.com/xunxunProjects/Oyama-s-HRT-Tracker';

test('mobile About and Credits identify both projects and their contributor links', async ({ page, context }) => {
    const externalLinks: string[] = [];
    await page.exposeFunction('recordExternalLink', (url: string) => externalLinks.push(url));
    await page.addInitScript(() => {
        const fixture = window as unknown as { recordExternalLink: (url: string) => void };
        window.open = url => {
            fixture.recordExternalLink(String(url));
            return null;
        };
    });
    await seedStorage(context, baseStorage());
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'About', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'App updates' })).toHaveCount(0);
    await page.getByRole('button', { name: 'GitHub repository', exact: true }).click();
    await confirmDialog(page, 'OK');
    await expect.poll(() => externalLinks).toEqual([mobileRepo]);

    await page.getByRole('button', { name: 'Credits', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Original work', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: "Oyama's HRT Tracker Developers", exact: true })).toBeVisible();
    for (const contributor of ['SmirnovaOyama', 'fantuanmtf', 'LaoZhong-Mihari']) {
        await expect(page.getByRole('button', { name: new RegExp('^' + contributor) })).toBeVisible();
    }
    await expect(page.getByRole('heading', { name: 'Mobile HRT Tracker Developers', exact: true })).toBeVisible();
    const maintainer = page.getByRole('button', { name: /^SweetSophia/ });
    const avatar = maintainer.locator('img');
    await expect(avatar).toHaveAttribute('src', /sweetsophia-avatar.*\.webp$/);
    await expect(avatar).toHaveClass(/\brounded-full\b/);
    await expect.poll(() => avatar.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await maintainer.click();
    await expect(page.getByText(/Maintainer of the Mobile Phone HRT Tracker/)).toBeVisible();
    await expect(page.getByText('Android porting', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /GitHub @SweetSophia/ })).toHaveAttribute(
        'href',
        'https://github.com/SweetSophia',
    );
    const repositoryLink = page.getByRole('link', { name: /^Mobile GitHub repository/ });
    await expect(repositoryLink).toHaveText(/SweetSophia\/miaotracker/);
    await expect(repositoryLink).toHaveAttribute('href', mobileRepo);
    await expect(page.getByRole('heading', { name: 'Join us', exact: true })).toBeVisible();
    for (const [name, repo] of [
        ["Oyama's HRT Tracker (web)", webRepo],
        ['Mobile HRT Tracker (Android)', mobileRepo],
    ]) {
        const section = page.getByRole('region', { name, exact: true });
        await expect(section.getByRole('link', { name: 'Contributing guide' })).toHaveAttribute(
            'href',
            `${repo}/blob/main/CONTRIBUTING.md`,
        );
        await expect(section.getByRole('link', { name: 'Open an issue' })).toHaveAttribute(
            'href',
            `${repo}/issues/new/choose`,
        );
    }
});

test('mobile credit additions use the selected language', async ({ page, context }) => {
    const text = TRANSLATIONS.zh;
    await seedStorage(context, baseStorage({ 'hrt-lang': 'zh' }));
    await page.goto('/');
    await page.getByRole('button', { name: text['nav.settings'], exact: true }).click();
    await page.getByRole('tab', { name: text['settings.group.about'], exact: true }).click();
    await page.getByRole('button', { name: text['mobileCredits.title'], exact: true }).click();
    const team = page.getByRole('region', { name: text['mobileCredits.mobile_developers'] });
    await expect(team).toHaveAttribute('lang', 'zh');
    await team.getByRole('button', { name: /^SweetSophia/ }).click();
    await expect(team.getByText(text['mobileCredits.bio'], { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: text['mobileCredits.join'], exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Original work', exact: true })).toBeVisible();
});

for (const locale of ['en', 'zh'] as const) {
    test('bundled license and source reader in ' + locale, async ({ page, context }) => {
        const copy = TRANSLATIONS[locale];
        await page.setViewportSize({ width: 360, height: 800 });
        await seedStorage(context, baseStorage({ 'hrt-lang': locale }));
        await page.goto('/');
        await page.getByRole('button', { name: copy['nav.settings'], exact: true }).click();
        await page.getByRole('button', { name: copy['settings.group.about'] }).click();
        const toggle = page.getByRole('button', { name: copy['mobileCredits.licenses'] });
        await toggle.click();
        const select = page.getByRole('combobox', { name: copy['mobileCredits.document'] });
        const reader = page.locator('pre[role="region"]');
        await expect(reader).toContainText('Joseph Smirnova Oyama');
        await select.selectOption({ label: copy['mobileCredits.libraries'] });
        await expect(reader).toContainText('Drifty Co.');
        await expect(reader).toContainText('Facebook, Inc.');
        await select.selectOption({ label: 'src/components/MobileLicenses.tsx' });
        await expect(reader).toContainText('SPDX-License-Identifier: MPL-2.0');
        await expect(reader.locator('button')).toHaveCount(0);
        await select.selectOption({ label: 'DoseWidgetProvider.java' });
        await expect(reader).toContainText('class DoseWidgetProvider');
        await select.selectOption({ label: 'HormoneWidgetGraph.java' });
        await expect(reader).toContainText('class HormoneWidgetGraph');
        const nativeRoot =
            'assets/public/licenses/source/android/app/src/storageQualification/java/org/askarys/hrttracker/';
        await expect(reader).toHaveAccessibleDescription(nativeRoot + 'widgets/HormoneWidgetGraph.java.txt');
        for (const [file, symbol] of [
            ['src/application/androidLanguage.ts', 'function connectAndroidLanguage'],
            ['src/platform/capacitor/androidLanguage.ts', 'function createAndroidLanguage'],
            ['src/platform/launcherShortcuts.ts', 'function connectLaunchActions'],
            ['src/platform/capacitor/launcherShortcuts.ts', 'const androidLauncherShortcutPort'],
            ['src/hooks/useDoseWidgets.ts', 'function useDoseWidgets'],
        ]) {
            await select.selectOption({ label: file });
            await expect(reader).toContainText(symbol);
            await expect(reader).toHaveAccessibleDescription('assets/public/licenses/source/' + file + '.txt');
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
        await select.selectOption({ label: 'DocumentIo.java' });
        await expect(reader).toContainText('class DocumentIo');
        await expect(reader).toHaveAccessibleDescription(nativeRoot + 'files/DocumentIo.java.txt');
        await select.selectOption({ label: 'HrtNativeDocumentsPlugin.java' });
        await expect(reader).toContainText('class HrtNativeDocumentsPlugin');
        await expect(reader).toHaveAccessibleDescription(nativeRoot + 'files/HrtNativeDocumentsPlugin.java.txt');
        await select.selectOption({ label: 'src/platform/capacitor/files.ts' });
        await expect(reader).toContainText('class NativeFiles');
        await select.selectOption({ label: 'ReminderSchedule.java' });
        await expect(reader).toContainText('class ReminderSchedule');
        await expect(reader).toHaveAccessibleDescription(nativeRoot + 'reminders/ReminderSchedule.java.txt');
        await select.selectOption({ label: 'src/platform/capacitor/doseReminders.ts' });
        await expect(reader).toContainText('function getAndroidDoseReminders');
        await select.selectOption({ label: 'KeystoreEnvelope.java' });
        await expect(reader).toContainText('class KeystoreEnvelope');
        await expect(reader).toHaveAccessibleDescription(
            'assets/public/licenses/source/android/native-storage/src/main/java/org/askarys/hrttracker/storage/KeystoreEnvelope.java.txt',
        );
        await select.selectOption({ label: 'HrtNativeStoragePlugin.java' });
        await expect(reader).toContainText('class HrtNativeStoragePlugin');
        await expect(reader).toHaveAccessibleDescription(nativeRoot + 'storage/HrtNativeStoragePlugin.java.txt');
        await select.selectOption({ label: 'src/platform/capacitor/recordStore.ts' });
        await expect(reader).toContainText('class NativeRecordStore');
        await select.selectOption({ label: 'ReleaseApkInstaller.java' });
        await expect(reader).toContainText('class ReleaseApkInstaller');
        const installerPath = nativeRoot + 'updates/ReleaseApkInstaller.java.txt';
        await expect(page.getByText(installerPath, { exact: true })).toBeVisible();
        await expect(reader).toHaveAccessibleDescription(installerPath);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
        await select.selectOption({ label: 'src/platform/capacitor/androidUpdates.ts' });
        await expect(reader).toContainText('function createAndroidUpdates');
        await expect(reader).toHaveAccessibleDescription(
            'assets/public/licenses/source/src/platform/capacitor/androidUpdates.ts.txt',
        );
        await select.selectOption({ label: 'src/platform/capacitor/doseWidgets.ts' });
        await expect(reader).toContainText('DOSE_WIDGET_PLUGIN');
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
        await page.route(
            '**/licenses/MPL-2.0.txt',
            route => route.fulfill({ contentType: 'text/html', body: '<html>app shell</html>' }),
            { times: 1 },
        );
        await select.selectOption({ label: 'Mozilla Public License 2.0' });
        await expect(page.getByRole('alert')).toContainText(copy['mobileCredits.error']);
        await page.getByRole('button', { name: copy['mobileCredits.retry'], exact: true }).click();
        await expect(reader).toContainText('Mozilla Public License Version 2.0');
        await expect(reader).not.toHaveAttribute('aria-describedby');
        await toggle.click();
        await expect(reader).toHaveCount(0);
    });
}
