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
const disguiseSourceRoot = `${nativeRoot}disguise/`;
const documentSourceRoot = `${nativeRoot}files/`;
const hapticsSourceRoot = `${nativeRoot}haptics/`;
const lockSourceRoot = `${nativeRoot}lock/`;
const reminderSourceRoot = `${nativeRoot}reminders/`;
const storageBridgeRoot = `${nativeRoot}storage/`;
const storageLibraryRoot = 'android/native-storage/src/main/java/org/askarys/hrttracker/storage/';
const widgetSourceRoot = `${nativeRoot}widgets/`;
const updateSourceRoot = `${nativeRoot}updates/`;

// Each path is copied into the APK verbatim. Keep this explicit and review new entries.
export const coveredFiles = [
    'scripts/mobile/sourceBundle.ts',
    'src/application/androidLanguage.ts',
    'src/application/nativeRuntime.ts',
    'src/components/MobileLicenses.tsx',
    'src/data/coveredFiles.ts',
    'src/hooks/useAndroidAppDisguise.ts',
    'src/hooks/useAndroidAppLock.ts',
    'src/hooks/useAndroidDoseReminders.ts',
    'src/hooks/useAndroidRefillReminders.ts',
    'src/hooks/useAndroidUpdates.ts',
    'src/hooks/useDoseWidgets.ts',
    'src/hooks/useHormoneWidget.ts',
    'src/platform/back.ts',
    'src/platform/capacitor/androidLanguage.ts',
    'src/platform/capacitor/androidUpdates.ts',
    'src/platform/capacitor/appDisguise.ts',
    'src/platform/capacitor/appLock.ts',
    'src/platform/capacitor/bridge.ts',
    'src/platform/capacitor/doseReminders.ts',
    'src/platform/capacitor/doseWidgets.ts',
    'src/platform/capacitor/files.ts',
    'src/platform/capacitor/haptics.ts',
    'src/platform/capacitor/index.ts',
    'src/platform/capacitor/launcherShortcuts.ts',
    'src/platform/capacitor/lifecycle.ts',
    'src/platform/capacitor/recordStore.ts',
    'src/platform/capacitor/refillReminders.ts',
    'src/platform/capacitor/secretStore.ts',
    'src/platform/doseWidgetPublisher.ts',
    'src/platform/doseWidgetSession.ts',
    'src/platform/doseWidgetTime.ts',
    'src/platform/doseWidgets.ts',
    'src/platform/haptics.ts',
    'src/platform/launcherShortcuts.ts',
    `${disguiseSourceRoot}AppDisguise.java`,
    `${disguiseSourceRoot}HrtAppDisguisePlugin.java`,
    `${documentSourceRoot}DocumentIo.java`,
    `${documentSourceRoot}HrtNativeDocumentsPlugin.java`,
    `${hapticsSourceRoot}HrtHapticsPlugin.java`,
    `${lockSourceRoot}AppLock.java`,
    `${lockSourceRoot}AppLockController.java`,
    `${lockSourceRoot}HrtAppLockPlugin.java`,
    `${reminderSourceRoot}DoseReminderReceiver.java`,
    `${reminderSourceRoot}DoseReminders.java`,
    `${reminderSourceRoot}HrtDoseRemindersPlugin.java`,
    `${reminderSourceRoot}HrtRefillRemindersPlugin.java`,
    `${reminderSourceRoot}RefillReminders.java`,
    `${reminderSourceRoot}ReminderPlanChanges.java`,
    `${reminderSourceRoot}ReminderRecovery.java`,
    `${reminderSourceRoot}ReminderSchedule.java`,
    `${reminderSourceRoot}ReminderWorker.java`,
    `${storageBridgeRoot}HrtNativeStoragePlugin.java`,
    `${storageBridgeRoot}StorageBridgeProtocol.java`,
    `${storageLibraryRoot}DurableFiles.java`,
    `${storageLibraryRoot}EncryptedRecordStore.java`,
    `${storageLibraryRoot}KeystoreEnvelope.java`,
    `${storageLibraryRoot}NativeSecretStore.java`,
    `${storageLibraryRoot}RecordProtocol.java`,
    `${storageLibraryRoot}StoreGuard.java`,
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
    `${widgetSourceRoot}HormoneWidgetForecast.java`,
    `${widgetSourceRoot}HormoneWidgetGraph.java`,
    `${widgetSourceRoot}HormoneWidgetLocale.java`,
    `${widgetSourceRoot}HormoneWidgetOptions.java`,
    `${widgetSourceRoot}HormoneWidgetProvider.java`,
    `${widgetSourceRoot}HrtDoseWidgetsPlugin.java`,
    `${widgetSourceRoot}QuickDoseWidgetAgenda.java`,
    `${widgetSourceRoot}WidgetCompanionCat.java`,
    'tests/mobile/sourceBundle.test.ts',
] as const;
