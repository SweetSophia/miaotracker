// SPDX-License-Identifier: MPL-2.0

export const widgetSourceRoot = 'android/app/src/storageQualification/java/org/askarys/hrttracker/widgets/';

// Each path is copied into the APK verbatim. Keep this explicit and review new entries.
export const coveredFiles = [
    'scripts/mobile/sourceBundle.ts',
    'src/components/MobileLicenses.tsx',
    'src/data/coveredFiles.ts',
    'src/platform/capacitor/doseWidgets.ts',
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
