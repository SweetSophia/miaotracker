# Android 2.5.0 verification

The signed APK installs as `org.askarys.hrttracker` with version code 26, up from 25 in 2.4.1. It supports Android 7.0 (API 24) and later and targets API 36.

| Artifact                | SHA-256                                                            |
| ----------------------- | ------------------------------------------------------------------ |
| `hrt-tracker-2.5.0.apk` | `7fff3e754bdb7f48eb91b912a48b9ef575134a319e17f5e8e1c592b453937a60` |
| Signing certificate     | `6200ccd2efe6120d78b386298729d98d88dd5c4db4acb5c3adb3bf1d8bd2dac5` |

The signed APK passed v2 and v3 signature verification (`v1=false`, `v2=true`, `v3=true`, `v3.1=false`, `v4=false`) and `zipalign -c -P 16 4`. Its signing certificate (`CN=Askarys HRT Tracker, O=Askarys`) and all four SQLCipher libraries (`arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64`) match the public 2.4.1 APK byte for byte.

## Signed offline upgrade

An Android 17 emulator (API 37, 16 KiB page size) had Wi-Fi and mobile data disabled. The signed 2.4.1 APK (`versionCode 25`, `appId 10234`) was installed cleanly and used to log a synthetic 2.00 mg sublingual estradiol valerate dose. After an in-place upgrade with `adb install -r` to the signed 2.5.0 APK (`versionCode 26`) and a force-stop, the numeric Android `appId` (`10234`) and `firstInstallTime` were unchanged. The 2.4.1 dose and its live hormone timeline curve remained intact on Overview.

## Daily check-ins and backups

- On the upgraded signed 2.5.0 build, logged a daily check-in (`Good`, `Calm`, `High libido`) from Overview, force-stopped and relaunched the app, and verified that both the upgraded 2.4.1 dose and the new check-in persisted in SQLCipher with the `Check-ins` chart toggle visible.
- Chromium Playwright mobile tests (`e2e/mobile/daily-checkin.spec.ts` and `e2e/mobile/history-route-filter.spec.ts`) verified Overview check-in creation, persistence across reload, toggleable hormone chart markers, History filtering, inline editing and deletion, Escape and focus restoration, and custom tag retention on past entries.
- Unit and contract tests (`tests/checkIns.test.ts`, `tests/backupBundle.test.ts`, `tests/backupWarnings.test.ts`, `tests/native-storage-contract-fixture.test.ts`, and `tests/translations.test.ts`) verified complete backup export, merge, replace (including clearing check-ins on empty-store replace and preserving legacy backups without `checkIns`), clock-skew bounds, 128-character duplicate-ID handling, and 10-language parity.

## Offline notices and source

`HRT_NOTICE_APK=hrt-tracker-2.5.0.apk npx vitest run tests/mobile/notices.test.ts tests/mobile/sourceBundle.test.ts` passed (30/30) against the final signed APK. All 65 packaged MPL 2.0 files match the repository source byte for byte.
