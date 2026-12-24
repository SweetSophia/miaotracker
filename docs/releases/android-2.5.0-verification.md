# Android 2.5.0 verification

The signed APK installs as `org.askarys.hrttracker` with version code 26, up from 25 in 2.4.1. It supports Android 7.0 (API 24) and later and targets API 36.

| Artifact                | SHA-256                                                            |
| ----------------------- | ------------------------------------------------------------------ |
| `hrt-tracker-2.5.0.apk` | `7fff3e754bdb7f48eb91b912a48b9ef575134a319e17f5e8e1c592b453937a60` |
| Signing certificate     | `6200ccd2efe6120d78b386298729d98d88dd5c4db4acb5c3adb3bf1d8bd2dac5` |

The signed APK passed v2 and v3 signature verification (`v1=false`, `v2=true`, `v3=true`, `v3.1=false`, `v4=false`) and `zipalign -c -P 16 4`. Its signing certificate (`CN=Askarys HRT Tracker, O=Askarys`) and all four SQLCipher libraries (`arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64`) match the public 2.4.1 APK byte for byte.

## Signed offline upgrade

An Android 17 emulator (API 37, 16 KiB page size) had Wi-Fi and mobile data disabled. The signed 2.4.1 APK (`versionCode 25`, `appId 10234`, verified SHA-256 `a31f4f58d2ac4ae90f0e79b9986375e5668305c37f19306ead82ca987e0f6005`) was installed cleanly and used to log a synthetic 2.00 mg sublingual estradiol valerate dose. After an in-place upgrade with `adb install -r` to the signed 2.5.0 APK (`versionCode 26`) and a force-stop, the numeric Android `appId` (`10234`) and `firstInstallTime` were unchanged. The 2.4.1 dose and its live hormone timeline curve remained intact on Overview.

On a physical Pixel 8 (`arm64-v8a`, Android 17 / API 37), the signed 2.5.0 APK also upgraded cleanly in place over an existing signed 2.4.1 install (`versionCode 25` to `26`, `appId` and `firstInstallTime` unchanged), launched with zero crash, SQLCipher, Keystore, or WebView errors in `logcat`, and passed a live manual check across Overview, History, and the daily check-in flow.

## Complete backups

On the same offline Android 17 emulator (Wi-Fi and mobile data disabled), the signed 2.5.0 APK was used to save a synthetic 2.00 mg sublingual estradiol valerate dose, a 550 pmol/L estradiol lab result, and a daily check-in (`Good`, `Calm`, `High libido`, `Good energy`, note `Steady`). A complete backup was exported through Android's document picker (`ACTION_CREATE_DOCUMENT`), app data was cleared with `pm clear org.askarys.hrttracker`, and the exported JSON file was restored through Android's document picker (`ACTION_OPEN_DOCUMENT`, `Merge`). After a force-stop and relaunch, the dose, live hormone curve, 550 pmol/L lab result, daily check-in card, check-in note in History, and restored display language were all intact.

## Daily check-ins and backups

- On the upgraded signed 2.5.0 build, logged a daily check-in (`Good`, `Calm`, `High libido`) from Overview, force-stopped and relaunched the app, and verified that both the upgraded 2.4.1 dose and the new check-in persisted in SQLCipher with the `Check-ins` chart toggle visible.
- Chromium Playwright mobile tests (`e2e/mobile/daily-checkin.spec.ts` and `e2e/mobile/history-route-filter.spec.ts`) verified Overview check-in creation, persistence across reload, toggleable hormone chart markers, History filtering, inline editing and deletion, Escape and focus restoration, and custom tag retention on past entries.
- Unit and contract tests (`tests/checkIns.test.ts`, `tests/backupBundle.test.ts`, `tests/backupWarnings.test.ts`, `tests/native-storage-contract-fixture.test.ts`, and `tests/translations.test.ts`) verified complete backup export, merge, replace (including clearing check-ins on empty-store replace and leaving existing local check-ins untouched when replacing with a pre-2.5.0 backup that has no check-in category), clock-skew bounds, 128-character duplicate-ID handling, and 10-language parity.

## Offline notices and source

`HRT_NOTICE_APK=hrt-tracker-2.5.0.apk npx vitest run tests/mobile/notices.test.ts tests/mobile/sourceBundle.test.ts` passed (30/30) against the final signed APK. All 65 packaged MPL 2.0 files match the repository source byte for byte.
