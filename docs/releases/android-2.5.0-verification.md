# Android 2.5.0 verification

The release APK installs as `org.askarys.hrttracker` with version code 26, up from 25 in 2.4.1. It supports Android 7.0 (API 24) and later and targets API 36.

| Artifact                | SHA-256                                                            |
| ----------------------- | ------------------------------------------------------------------ |
| `hrt-tracker-2.5.0.apk` | `TBD after release signing`                                        |
| Signing certificate     | `6200ccd2efe6120d78b386298729d98d88dd5c4db4acb5c3adb3bf1d8bd2dac5` |

## Unsigned release candidate and notices

Built the release profile (`-PofflineBeta -PprivateBeta`) with JDK 21 and Android SDK Build-Tools 36.0.0. Confirmed via `aapt2 dump badging` that the package ID is `org.askarys.hrttracker`, `versionName` is `2.5.0`, `versionCode` is `26`, `minSdkVersion` is `24`, and `targetSdkVersion` is `36`. `:app:lintVitalOfflineBeta` and `:app:testOfflineBetaUnitTest` passed.

`tests/mobile/notices.test.ts` and `tests/mobile/sourceBundle.test.ts` passed (30/30) against `app-offlineBeta-unsigned.apk`. All 65 packaged MPL 2.0 files match the repository source byte for byte, and all four SQLCipher libraries (`arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64`) are packaged.

## Daily check-ins and backups

- Tested the daily check-in flow on an Android 16 emulator (`HRT_Feasibility_API36`) with synthetic data: logged a daily check-in (`Good`, `Calm`, `High libido`), force-stopped and relaunched the app, and confirmed SQLCipher persistence on Overview and History.
- Chromium Playwright mobile tests (`e2e/mobile/daily-checkin.spec.ts` and `e2e/mobile/history-route-filter.spec.ts`) verified Overview check-in creation, persistence across reload, toggleable hormone chart markers, History filtering, inline editing and deletion, Escape and focus restoration, and custom tag retention on past entries.
- Unit and contract tests (`tests/checkIns.test.ts`, `tests/backupBundle.test.ts`, `tests/backupWarnings.test.ts`, `tests/native-storage-contract-fixture.test.ts`, and `tests/translations.test.ts`) verified complete backup export, merge, replace (including clearing check-ins on empty-store replace and preserving legacy backups without `checkIns`), clock-skew bounds, 128-character duplicate-ID handling, and 10-language parity.

## Pending before final publish

- Align (`zipalign -P 16 4`) and sign `hrt-tracker-2.5.0.apk` with the project release keystore (`$HRT_ANDROID_RELEASE_KEYSTORE`), then record its SHA-256 and `apksigner verify` output here and in `docs/releases/android-2.5.0.md`.
- Run a signed offline in-place upgrade smoke check from 2.4.1 on an offline emulator with synthetic data before publishing the GitHub release.
