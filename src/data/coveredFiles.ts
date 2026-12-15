// SPDX-License-Identifier: MPL-2.0

// Vite emits paths relative to the web root. Capacitor packages that root under assets/public/.
export const licenseRoot = 'licenses/';
export const apkLicenseRoot = 'assets/public/' + licenseRoot;
export const sourceDirectory = 'source/';

export function sourceDocument(file: string) {
    return sourceDirectory + file + '.txt';
}

export function sourceLabel(file: string) {
    // Keep the class name visible in narrow Android pickers.
    return file.endsWith('.java') ? file.slice(file.lastIndexOf('/') + 1) : file;
}

const nativeRoot = 'android/app/src/storageQualification/java/org/askarys/hrttracker/';
const reminderSourceRoot = `${nativeRoot}reminders/`;
const widgetSourceRoot = `${nativeRoot}widgets/`;
const updateSourceRoot = `${nativeRoot}updates/`;

// Each path is copied into the APK verbatim. Keep this explicit and review new entries.
export const coveredFiles = [
    'scripts/mobile/sourceBundle.ts',
    'src/components/MobileLicenses.tsx',
    'src/data/coveredFiles.ts',
    'src/platform/capacitor/androidUpdates.ts',
    'src/platform/capacitor/doseReminders.ts',
    'src/platform/capacitor/doseWidgets.ts',
    `${reminderSourceRoot}DoseReminderReceiver.java`,
    `${reminderSourceRoot}DoseReminders.java`,
    `${reminderSourceRoot}HrtDoseRemindersPlugin.java`,
    `${reminderSourceRoot}ReminderPlanChanges.java`,
    `${reminderSourceRoot}ReminderRecovery.java`,
    `${reminderSourceRoot}ReminderSchedule.java`,
    `${reminderSourceRoot}ReminderWorker.java`,
    `${updateSourceRoot}AndroidReleasePreferences.java`,
    `${updateSourceRoot}GitHubReleaseFetcher.java`,
    `${updateSourceRoot}HrtReleaseUpdatesPlugin.java`,
    `${updateSourceRoot}ReleaseApkDownloads.java`,
    `${updateSourceRoot}ReleaseApkInstaller.java`,
    `${updateSourceRoot}ReleaseCatalog.java`,
    `${updateSourceRoot}ReleaseUpdateEngine.java`,
    `${updateSourceRoot}ReleaseUpdateState.java`,
    `${widgetSourceRoot}DoseWidgetAgenda.java`,
    `${widgetSourceRoot}DoseWidgetAppearance.java`,
    `${widgetSourceRoot}DoseWidgetConfigure.java`,
    `${widgetSourceRoot}DoseWidgetProvider.java`,
    `${widgetSourceRoot}DoseWidgetState.java`,
    `${widgetSourceRoot}DoseWidgetTap.java`,
    `${widgetSourceRoot}HormoneWidgetConfigure.java`,
    `${widgetSourceRoot}HormoneWidgetGraph.java`,
    `${widgetSourceRoot}HormoneWidgetLocale.java`,
    `${widgetSourceRoot}HormoneWidgetOptions.java`,
    `${widgetSourceRoot}HormoneWidgetProvider.java`,
    `${widgetSourceRoot}HrtDoseWidgetsPlugin.java`,
    `${widgetSourceRoot}QuickDoseWidgetAgenda.java`,
    'tests/mobile/sourceBundle.test.ts',
] as const;
