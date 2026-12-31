# Android 2.6.0 verification

The signed APK installs as `org.askarys.hrttracker` with version code 28, up from 27 in 2.5.1. It supports Android 7.0 (API 24) and later and targets API 36.

| Artifact                | SHA-256                                                            |
| ----------------------- | ------------------------------------------------------------------ |
| `hrt-tracker-2.6.0.apk` | `45010ca5fb65db0b2b6e3ca10c721f696fb722f07db3a0ba14a284cbfcbd0f8e` |
| Signing certificate     | `6200ccd2efe6120d78b386298729d98d88dd5c4db4acb5c3adb3bf1d8bd2dac5` |

The signed APK passed v2 and v3 signature verification (`v1=false`, `v2=true`, `v3=true`, `v3.1=false`, `v4=false`) and `zipalign -c -P 16 4`. Its signing certificate (`CN=Askarys HRT Tracker, O=Askarys`) and all four SQLCipher libraries (`arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64`) match the public 2.5.1 APK byte for byte.

## Signed offline upgrade

An Android 16 emulator (`HRT_Feasibility_API36`, API 36) had Wi-Fi and mobile data disabled. The signed 2.5.1 APK (`versionCode 27`, `appId 10231`, verified SHA-256 `dffe60841178b03e0bf669426ce90194f646da87225b927204d4191f02b2ceed`) was installed cleanly and used to log a synthetic 2.00 mg sublingual estradiol valerate dose and a `Good` / `Calm` daily check-in. After an in-place upgrade with `adb install -r` to the signed 2.6.0 APK (`versionCode 28`) and a force-stop, the numeric Android `appId` (`10231`) and `firstInstallTime` were unchanged. `libsqlcipher.so` loaded cleanly with zero crash, SQLCipher, Keystore, or Capacitor errors in `logcat`, and both the 2.5.1 dose record and daily check-in survived intact in History and Overview.

## Live feature verification on signed 2.6.0

- **Site rotation and lab trough timing hints:** On the upgraded signed 2.6.0 install, switching Add dose to Injection rendered all six site chips (`Left thigh`, `Right thigh`, `Left glute`, `Right glute`, `Left arm`, `Right arm`) and accepted selection. Opening **Labs → Add lab result** displayed the local trough timing hint (`Drawn 0 h after your last Estradiol valerate dose, near peak.` / `Timing context only, not medical advice.`) against the surviving 2.5.1 dose.
- **Discreet launcher ("Daily Notes"):** Toggling **Neutral app icon** ON in **Settings → General → Discreet launcher** switched launcher resolution from `MainActivityDefault` to `MainActivityDiscreet`, updated Android Recents to `Daily Notes` with the neutral notebook icon resource, and removed the dynamic `add-dose` launcher shortcut from `org.askarys.hrttracker`. Switching the app language to Simplified Chinese updated Recents to `日常笔记`, and a warm locale change to `de-DE` updated Recents in place to `Tagesnotizen` without restarting the activity. Toggling OFF restored `MainActivityDefault` and republished the `Add dose` shortcut.
- **Automated suites:** Gradle `:app:testOfflineBetaUnitTest`, `:app:lintVitalOfflineBeta`, and `:app:assembleOfflineBeta` passed (including `AppDisguiseTest`, widget forecast tests, and haptics tests). Typecheck, Vitest (`appDisguise`, `buildConfig`, `launcherShortcuts`, `releaseMetadata`, `sourceBundle`, `translations`, `localeLoader`, `siteRotation`, `labTrough`), web build + size budget, and mobile Playwright suites (`app-disguise.spec.ts`, `launcher-shortcut.spec.ts`, and `site-rotation-and-lab-trough.spec.ts`, 28/28) passed.

## Offline notices and source

`HRT_NOTICE_APK=hrt-tracker-2.6.0.apk npx vitest run tests/mobile/notices.test.ts tests/mobile/sourceBundle.test.ts` passed (30/30) against the final signed APK. All 74 packaged MPL 2.0 files match the repository source byte for byte.
