# Android 2.5.1 verification

The signed APK installs as `org.askarys.hrttracker` with version code 27, up from 26 in 2.5.0. It supports Android 7.0 (API 24) and later and targets API 36.

| Artifact                | SHA-256                                                            |
| ----------------------- | ------------------------------------------------------------------ |
| `hrt-tracker-2.5.1.apk` | `dffe60841178b03e0bf669426ce90194f646da87225b927204d4191f02b2ceed` |
| Signing certificate     | `6200ccd2efe6120d78b386298729d98d88dd5c4db4acb5c3adb3bf1d8bd2dac5` |

The signed APK passed v2 and v3 signature verification (`v1=false`, `v2=true`, `v3=true`, `v3.1=false`, `v4=false`) and `zipalign -c -P 16 4`. Its signing certificate (`CN=Askarys HRT Tracker, O=Askarys`) and all four SQLCipher libraries (`arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64`) match the public 2.5.0 APK byte for byte.

## Signed offline upgrade

An Android 17 emulator (`Medium_Phone_API_37.0`, API 37) had Wi-Fi and mobile data disabled. The signed 2.5.0 APK (`versionCode 26`, `appId 10239`, verified SHA-256 `7fff3e754bdb7f48eb91b912a48b9ef575134a319e17f5e8e1c592b453937a60`) was installed cleanly and used to log a synthetic 2.00 mg sublingual estradiol valerate dose and a `Good` / `Calm` daily check-in. After an in-place upgrade with `adb install -r` to the signed 2.5.1 APK (`versionCode 27`) and a force-stop, the numeric Android `appId` (`10239`) and `firstInstallTime` were unchanged. `libsqlcipher.so` loaded cleanly with zero crash, SQLCipher, Keystore, or WebView errors in `logcat`, both the 2.5.0 dose curve and daily check-in remained intact on Overview, the hand-drawn companion cat rendered on Overview, and selecting the new `Theme` swatch in Settings persisted across a cold restart.

## Companion cats and UI verification

- Unit tests (`tests/companionCats.test.ts`, `tests/lazyWithRetry.test.ts`, and `tests/translations.test.ts`) verified 24-hour schedule coverage across all 9 states, unique per-instance SVG `clipPath` IDs across both poses and all 4 styles, `PixelCat` visibility/force gating, matching `CatPlaceholder` / `CompanionCatArt` geometry, `ErrorBoundary` isolation, 250 ms silent retry backoff and error handling, reduced-motion CSS gating, forced-colors tokens, and 10-language parity.
- Automated Browser E2E (`e2e/atmospheric-glass.spec.ts`) verified the `Companion cats` toggle in **Settings → General** and mobile FAB clearance over the `Pink` and `Theme` cat swatches.
- Manual Chromium verification against the built `dist/` bundle (Playwright Chromium 160) verified lazy chunk splitting (0 `CompanionCatArt` requests when cats are disabled), transient-failure 250 ms retry recovery, persistent-failure placeholder isolation without app crash or reload, dark plum `Theme` contrast, `prefers-reduced-motion: reduce`, `forced-colors: active`, and 320 px / landscape layouts.

## Offline notices and source

`HRT_NOTICE_APK=hrt-tracker-2.5.1.apk npx vitest run tests/mobile/notices.test.ts tests/mobile/sourceBundle.test.ts` passed (30/30) against the final signed APK. All 65 packaged MPL 2.0 files match the repository source byte for byte.
