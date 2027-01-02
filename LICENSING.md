# MiaoTracker licensing

## Which license applies?

- **MPL 2.0** applies to MiaoTracker files explicitly marked `SPDX-License-Identifier: MPL-2.0`. See the [complete text](./LICENSES/MPL-2.0.txt) and the [reviewed source list](./src/data/coveredFiles.ts). Coverage includes the Android components described below, the offline license viewer, the file list, the packaging helper and its test.
- **MIT** remains the existing project license for code previously distributed under [the upstream MIT notice](./LICENSE). The shared web interface, model and unmarked Android code retain their existing terms.
- **Third-party material** keeps its own terms. See [attribution](./ATTRIBUTION.md), [asset notes](./src/assets/README.md) and [the historical audit](./docs/mobile/licensing-audit-2.4.0.md). The permissions for the original recorder remain an open provenance question. This document does not establish a grant from its authors.

## Android widgets

The maintainer confirmed independent development of the dose, Quick Log and hormone estimate widgets. Starting with this change, the marked Java files in the [widget package](./android/app/src/storageQualification/java/org/askarys/hrttracker/widgets/) and the [Capacitor bridge](./src/platform/capacitor/doseWidgets.ts) use MPL 2.0. Copies already published under MIT remain available under MIT. This change excludes widget resources, widget tests and shared TypeScript logic.

## Android updates

The eight marked Java files in the [update package](./android/app/src/storageQualification/java/org/askarys/hrttracker/updates/) and the [Capacitor update bridge](./src/platform/capacitor/androidUpdates.ts) now use MPL 2.0. They handle release checks, APK downloads, verification and the handoff to Android’s installer. Previously published MIT copies keep their terms. This change excludes the React interface, shared contracts and tests. OkHttp and Okio retain their [Apache 2.0 notices](./android/app/src/offlineBeta/assets/licenses/UPDATE-CLIENT-NOTICE.txt).

## Android reminders

The nine marked Java files in the [reminder package](./android/app/src/storageQualification/java/org/askarys/hrttracker/reminders/) and the Capacitor reminder bridges ([dose reminders](./src/platform/capacitor/doseReminders.ts) and [refill reminders](./src/platform/capacitor/refillReminders.ts)) use MPL 2.0. They handle local scheduling, notification delivery, retries and plan cancellations for dose and supply refill reminders. This includes `ReminderSchedule.java`, which also calculates dates for dose widgets.

Previously published MIT copies keep their terms. The React interface, shared TypeScript scheduling utilities, platform contracts, tests and third-party libraries retain their existing terms.

## Android encrypted storage

MPL 2.0 covers the six marked Java files in the [native storage library](./android/native-storage/src/main/java/org/askarys/hrttracker/storage/), the two Java files in the [storage plugin](./android/app/src/storageQualification/java/org/askarys/hrttracker/storage/) and four Capacitor adapters ([bridge](./src/platform/capacitor/bridge.ts), [registration](./src/platform/capacitor/index.ts), [records](./src/platform/capacitor/recordStore.ts) and [secrets](./src/platform/capacitor/secretStore.ts)). These files implement MiaoTracker’s encrypted record and secret stores, including the code that uses Android Keystore.

SQLCipher, SQLite, LibTomCrypt and AndroidX retain their own [notices and terms](./android/native-storage/src/main/assets/licenses/NOTICE.txt). The shared storage contracts, browser storage implementation and previously distributed MIT copies retain their existing terms.

## Android backup and export files

MPL 2.0 covers the two marked Java files in the [document package](./android/app/src/storageQualification/java/org/askarys/hrttracker/files/) and the [Capacitor file adapter](./src/platform/capacitor/files.ts). They open Android’s system file picker, read the backup the user selects and save exports such as backups, PDF reports and calendar files.

The shared backup format, validation, encryption, report generation, platform contracts, browser implementation and tests retain their existing terms. Previously published MIT copies keep their terms.

## Android haptics

MPL 2.0 covers the marked Java file in the [haptics package](./android/app/src/storageQualification/java/org/askarys/hrttracker/haptics/HrtHapticsPlugin.java), the [Capacitor haptics adapter](./src/platform/capacitor/haptics.ts), and the [haptics facade](./src/platform/haptics.ts). They deliver system touch feedback via Android’s `View.performHapticFeedback` without extra permissions. Web builds substitute no-op stubs under MIT.

## Android neutral app icon disguise

MPL 2.0 covers the two marked Java files in the [disguise package](./android/app/src/storageQualification/java/org/askarys/hrttracker/disguise/), the [Capacitor disguise adapter](./src/platform/capacitor/appDisguise.ts), and the [disguise hook](./src/hooks/useAndroidAppDisguise.ts). They switch between the default and neutral launcher aliases, keep Recents branding aligned, and suppress the dynamic launcher shortcut while disguised. The React settings interface, alias resources and icons, shared contracts, web stubs and tests retain their existing terms.

## Android app lock and Recents privacy

MPL 2.0 covers the three marked Java files in the [lock package](./android/app/src/storageQualification/java/org/askarys/hrttracker/lock/), the [Capacitor lock adapter](./src/platform/capacitor/appLock.ts), and the [lock hook](./src/hooks/useAndroidAppLock.ts). They provide optional on-device biometric/device-credential app locking with a native lock overlay and `FLAG_SECURE` Recents privacy protection. AndroidX Biometric retains its Apache 2.0 license. The React settings interface, vector icons, shared contracts, web stubs and tests retain their existing terms.

## Android TypeScript integrations

The [reviewed source list](./src/data/coveredFiles.ts) also covers the marked TypeScript files that start the native runtime, synchronize Android language settings, handle Back, app disguise, haptics and launcher actions, and connect reminders, updates and widgets to the app. This includes the Android dose widget publisher, session and time checks.

Shared platform contracts, scheduling and model utilities, and the [launcher hook](./src/hooks/useLauncherShortcut.ts) retain their existing terms. The hook also protects unsaved edits in the web app. Previously distributed MIT copies keep their terms.

## Web builds

The web app, including the version served by Docker, excludes the covered Android integrations and the APK license viewer. The web build checks its output against the [covered file list](./src/data/coveredFiles.ts). If you add covered code to the web distribution, provide matching source and notices for that distribution.

## Finding a source file

On Android, open **Settings → About → Open-source licenses**. Choose **Libraries** for package and embedded code notices, **Fonts** for font credits, or a source file to read its contents. The picker shows Java filenames for readability. The full path inside the APK appears below the selected source.

Android 2.4.0 predates this viewer and the MPL source bundle. Its [release page](https://github.com/SweetSophia/miaotracker/releases/tag/android-v2.4.0) provides the matching source archive.

## Sharing a modified build

Keep the applicable notices. If you distribute a build containing MPL-covered software, make its corresponding covered source available to recipients under MPL 2.0 and tell them how to get it. Include your modifications. Separate files that contain no MPL code may remain under their own terms. See [Mozilla’s FAQ](https://www.mozilla.org/en-US/MPL/2.0/FAQ/).

MiaoTracker packages the listed files directly inside the Android APK. Open the APK as a ZIP and look in `assets/public/licenses/source/`. Remove the final `.txt` suffix to restore each file. The APK includes [source instructions](./mobile/SOURCE.txt) and the MPL text alongside that directory. The full source for published builds is also available on the [release page](https://github.com/SweetSophia/miaotracker/releases).

## Contributing

Preserve file notices. For new independent MiaoTracker code, confirm the origin and license with the maintainer, add the MPL header as the first line and include the path in the reviewed source list. Check the rights to copied or translated code separately. Keep changes intended for upstream in files under terms the upstream project can accept. Moving MPL code into another file can bring that file into scope.

Run the [Android notice checks](./docs/mobile/15-offline-beta-preview.md#review-dependency-notices) before distribution. If you change packaging, ensure recipients can still obtain the corresponding source.
