# MiaoTracker / 喵值

English · [简体中文](./README.zh-CN.md)

**MiaoTracker** is an offline HRT tracker for Android. Log hormone replacement therapy (HRT) doses and lab results, view estimated hormone levels, and set dose reminders. It is an independent port of Oyama's HRT Tracker, maintained by SweetSophia at Askarys. The APK includes everything the app needs to work offline from first launch, without a server, an account, or a LAN or Tailscale connection. See the [upstream credits](#upstream-and-attribution) and [SweetSophia's GitHub profile](https://github.com/SweetSophia).

[Download MiaoTracker for Android](#download-for-android)

[**Try the interactive demo**](https://miaotracker.app/en/) · [Step-by-step guides](https://miaotracker.app/en/guides/)

Explore MiaoTracker in your browser with fictional records. No installation or account required.

## App preview

![MiaoTracker in English, showing Overview and dose history in light and dark themes, plus Android home-screen widgets](./docs/images/miaotracker-preview-en.png)

## Android features

### Doses, reminders, and planning

- **Intervals and dose times.** Set a custom interval in **Medication plan**. For timed reminders, turn on **Set dose times** and choose a local time for each dose. Both tracking modes support plans for nasal medication, subcutaneous injections, and pellets.
- **Today's schedule.** **Overview** lists each scheduled dose with its planned time. Log or skip each dose separately and undo a skip if needed. A new plan can start today. Changes to an existing timed schedule start tomorrow.
- **Calendar export.** In **Medication plan**, tap **Remind me in my calendar** to create an `.ics` file offline and save it using Android's file picker. Event titles include medication names and doses or patch release rates. Open the file in your calendar app to import the events. After a schedule change, export and import an updated file, then remove any old reminders that remain in your calendar.
- **Offline dose reminders.** Turn on **Dose reminders** in **Settings → General** and allow notifications. The app schedules reminders for your active tracker mode. Notifications use generic text to keep medication names and doses private. Tap a reminder to review the matching dose before logging it. Android may deliver reminders late when precise timing is unavailable. Tap **Allow precise timing** when shown to open Android's alarm permission settings.
- **Edit a dose from Overview.** Tap **Edit** next to the logging button to record the dose or patch release rate you used for that entry.
- **Patch changes and site rotation.** Enable **Replace previous patch** to log the removal of the old patch and the application of the new one together. When the entries share a time, History shows the old patch's removal first. When logging intramuscular injections, subcutaneous injections, or patch applications, you can also pick an optional body site and let MiaoTracker suggest the opposite side to your last site for that route.
- **Charts and forecasts.** Compare estimated hormone levels with lab results or try a what-if plan. If calibration uses your lab results to estimate estradiol clearance, the dashed forecast in **Overview** uses that estimate for upcoming doses.

### Add past doses

1. Open **Add past doses** from History or Quick Log. Enter the medication, date range, interval, and dose times for each period. If you switched from gel to patches, for example, enter two periods.
2. Review overlaps with existing records, skip individual entries, and add patch removal times if you know them.
3. Save the batch. If you spot a mistake, you can undo the whole batch in the wizard.

History and exports label reconstructed doses. These entries can inform hormone estimates. To mark a scheduled dose as taken and clear its reminder, use regular dose logging.

For an offline walkthrough with screenshots in all ten app languages, open **Settings → Help → Add past doses**.

### Records and exports

- **On-device records.** Log doses and lab results in feminizing and masculinizing modes. Records are encrypted at rest in a local SQLCipher database with a key protected by Android Keystore.
- **Daily mood check-ins.** Log one quick mood and symptom check-in per day from Overview with a five-step cat face scale, built-in and custom quick tags, and an optional short note. Check-ins appear as toggleable markers on the hormone chart, group alongside doses in History, and are included in complete backups while staying out of widgets, reminders, and default PDF reports.
- **Lab panels and trough timing hints.** In **Labs → Add lab result**, record estradiol, testosterone, progesterone, prolactin, FSH, LH and SHBG from one draw. Edit or delete readings individually, filter by marker and choose what goes into a PDF. When entering estradiol or testosterone draws, MiaoTracker also shows a local timing hint comparing the draw time with your recent dose schedule. [Web imports preserve E2 and T only](./docs/mobile/lab-panels.md#backups-and-web-compatibility).
- **Decimal entry.** Enter a dose or lab result as `1,5` or `1.5`. Both save the same value. Ambiguous entries such as `1,234` in English show a format hint.
- **Complete backups.** Use Android's file picker to save records from both modes, plans, supplies, calibration, and portable settings as readable JSON or a password-protected backup. Choose to merge or replace when restoring. Losing the password makes the protected backup unrecoverable. You can also import compatible backups from the web tracker and earlier Android previews.
- **Custom PDF exports.** Choose a date range, medications, and lab measurements. Add optional graphs for measured results and estimated levels. Review your selections and record counts before saving. The app generates the PDF offline in your app language.

### Home-screen widgets

- **Scheduled doses.** Long-press the Android home screen to add a dose widget. Choose a medication and time, including separate morning and evening tiles for the same medication. Tap **Log dose** to record the actual time, even before the scheduled time. Reminders are optional. If an earlier dose needs attention, tap **Review dose**.
- **Quick log without a set time.** Choose **Quick log** for a medication in your plan with no set time. Tap once to record the dose at the current time. The tile follows your plan's dosing frequency. When available, **Undo** reverses an unchanged widget entry and **Edit** opens the dose in History.
- **Estimates and lab results.** Select an estimated estradiol, testosterone, or cyproterone acetate level where available, or display your latest estradiol or testosterone lab result. Estimate tiles keep a Keystore-sealed 72-hour offline forecast cache that refreshes every 30 minutes without waking the app, and resizing vertically shows a smooth 24-hour curve when chart data is available.
- **Unified widget styles and layout.** Dose widgets have four background choices, and Hormone widgets offer those same backgrounds plus **App default**. Dose, Quick Log, and Hormone widgets share an Atmospheric Glass design that syncs automatically with your active app palette (Terracotta, Plum, or Teal), with an optional **Show companion cat** badge in widget settings. Long medication names in dose widgets stay on one line and end in an ellipsis when they run out of room, leaving space for the action buttons. See **Settings → Help → Widgets** for dose widget setup.

### Interface and appearance

- **Atmospheric Glass.** Frosted cards and soft background lighting adapt to light and dark mode.
- **Appearance controls.** Preview Light, Dark, System, and Black & white in **Settings → Appearance**. Choose Terracotta, Plum, or Teal, and turn on **Reduce transparency** for solid cards. Complete backups include your saved palette.
- **Companion cats.** Hand-drawn companion cats on Overview and Onboarding follow your device clock through nine daily states. Switch between Flag, Blue, Pink, and a **Theme** style that adapts to your active palette, or turn them off in **Settings → General → Companion cats**.
- **Quick logging and easier browsing.** Tap **+** in the bottom bar or **Quick log dose** in the landscape sidebar to log a dose and return to the same screen. In **History**, filter records by administration route. In **Supplies**, see how much stock remains on each progress bar.

### Using the app

- **Phone controls and ten languages.** On a narrow phone with text enlarged, date fields show the full year, and History and Labs headings and the bottom tab labels wrap when needed. Logging buttons have 48 dp touch targets on touch screens. The app also supports Android Back. The interface offers Simplified Chinese, Traditional Chinese, Cantonese, English, German, Japanese, Korean, Turkish, Russian, and Ukrainian.
- **Follow system.** On first launch, MiaoTracker uses the first language it supports in your phone’s list, or English if none match. Choose a language during setup or in **Settings → General → Language**. Updates keep your choice. On Android 13 and later, you can also change it in Android’s app language settings. If you change the language while MiaoTracker is closed, reopen it to update widgets, reminders and the Add dose shortcut.
- **Launcher shortcut and discreet icon.** After initial setup, long-press the app icon and choose **Add dose**. The shortcut uses your app language and opens the dose form. Tap **Save** to record the dose. If you want extra visual privacy, turn on **Neutral app icon** in **Settings → General → Discreet launcher** to switch the launcher and Recents icon to a neutral **Daily Notes** notebook and hide the long-press shortcut while keeping widgets and reminders working.
- **Native touch feedback and faster startup.** Subtle Android system haptics confirm actions without extra permissions, and split language bundles plus parallel database warm-up speed up cold launches.
- **Check for updates.** Check manually in **Settings → About**. Automatic checks are off by default and use public release information from GitHub.
- **Install updates.** Starting with 2.3.0, tap **Download** and choose where to save the APK. Android opens its installer for you to confirm the update. The first time, Android may ask you to allow installs from MiaoTracker. You can also open the saved APK later.

## Download for Android

[Download the signed Android APK (MiaoTracker 2.6.0)](https://github.com/SweetSophia/miaotracker/releases/download/android-v2.6.0/hrt-tracker-2.6.0.apk) · [Release notes](https://github.com/SweetSophia/miaotracker/releases/tag/android-v2.6.0)

The app runs on Android 7.0 or newer. The shortcut requires Android 7.1 or newer and a compatible launcher. To update an earlier signed release or the private **HRT Tracker** beta, open the APK and choose **Update** to keep your records. If your installed version predates 2.3.0, open the downloaded APK manually this time. MiaoTracker’s package name (`org.askarys.hrttracker`) and signing key have passed Android developer verification. An iPhone version is planned.

## Build and contribute

Use the Node version in [`.node-version`](./.node-version), JDK 21, and Android SDK Platform 36. Build the debug preview from the repository root:

```sh
npm ci
npm run android:sync
npm run build:mobile:offline-beta
./android/gradlew -p android -PofflineBeta :app:assembleOfflineBeta
```

The preview APK is at `android/app/build/outputs/apk/offlineBeta/app-offlineBeta.apk` and installs as the debug package `org.askarys.hrttracker.spike.offlinebeta`. These commands build the debug preview target only; the release target (`org.askarys.hrttracker`) is aligned and signed with the project keystore as described in the [Android signing guide](./docs/mobile/15-offline-beta-preview.md#build-and-sign-the-release-apk). Run `npm test` for unit tests and `npm run test:e2e:mobile` for browser checks of the mobile bundle.

Android testing, issue reports, translations, accessibility feedback, design, documentation, and code are welcome. Start with the [contributor guide](./CONTRIBUTING.md) or [open an issue](https://github.com/SweetSophia/miaotracker/issues/new/choose). Use sample records when reporting a problem.

## Upstream and attribution

See [Licensing](./LICENSING.md) for the MIT and MPL 2.0 terms. On Android, open **Settings → About → Open-source licenses** to read third-party notices and the covered source files offline. We added the viewer after the [Android 2.4.0 release](https://github.com/SweetSophia/miaotracker/releases/tag/android-v2.4.0). If you use that release, download its source archive from the release page.

[SweetSophia](https://github.com/SweetSophia) maintains MiaoTracker with the [project contributors](https://github.com/SweetSophia/miaotracker/graphs/contributors). Their Android work includes offline storage, dose reminders and home screen widgets. The [MIT license](./LICENSE) retains Joseph Smirnova Oyama’s copyright notice. See the [source and asset credits](./ATTRIBUTION.md) for the history of the port and third-party notices.

[Verify the official Android app or identify a fork](./BRANDING.md).

The Android app bundles the shared React interface and TypeScript model in Capacitor. Android storage, file picking, and lifecycle adapters live at the platform boundary so changes from the web project can be reviewed and brought over. The [upstream sync log](./docs/upstream/SYNC-LOG.md) records that process.

[Oyama's HRT Tracker](https://github.com/xunxunProjects/Oyama-s-HRT-Tracker) is the upstream web project. Its README covers the hosted web app, desktop versions, cloud backup, and share links. The original tracker and pharmacokinetic work come from [LaoZhong-Mihari's HRT-Recorder](https://github.com/LaoZhong-Mihari/HRT-Recorder-online) and [PK model repository](https://github.com/LaoZhong-Mihari/HRT-Recorder-PKcomponent-Test). See the [algorithm explanation](./Algorithm%20Explanation.md).

### Docker

For self-hosting the web tracker, follow the [upstream Docker guide](https://github.com/xunxunProjects/Oyama-s-HRT-Tracker#docker).

> **For information only.** The app shows model estimates that can differ from measured hormone levels. Discuss treatment decisions with a clinician.
