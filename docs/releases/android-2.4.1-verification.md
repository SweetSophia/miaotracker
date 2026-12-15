# Android 2.4.1 verification

The signed APK installs as `org.askarys.hrttracker` with version code 25, up from 24 in 2.4.0. It supports Android 7.0 (API 24) and later and targets API 36.

| Artifact                | SHA-256                                                            |
| ----------------------- | ------------------------------------------------------------------ |
| `hrt-tracker-2.4.1.apk` | `a31f4f58d2ac4ae90f0e79b9986375e5668305c37f19306ead82ca987e0f6005` |
| Signing certificate     | `6200ccd2efe6120d78b386298729d98d88dd5c4db4acb5c3adb3bf1d8bd2dac5` |

The APK passed v2 and v3 signature verification and `zipalign -c -P 16 4`. Its certificate and all four SQLCipher libraries match the public 2.4.0 APK.

## Signed offline upgrade

An Android 17 emulator (API 37, 16 KiB pages) had no active default network. The installed 2.4.0 APK matched the published SHA-256. It imported a synthetic complete backup through Android’s file picker. After an in-place upgrade with `adb install -r` and a force-stop, the numeric Android app ID and first installation time were unchanged. Both doses, including a reconstructed dose, and both lab results remained visible.

## Complete backups

- Saved a new dose and lab result, restarted the app, and exported a complete backup through the system picker. When a different backup proposed a calibration change, choosing **Keep it** at the second prompt left the dose count unchanged. Replaced the synthetic data with a one-record backup, restored the exported file, then restarted and verified all three doses and three lab results.
- Tested the two [deletion retention cases](https://github.com/SweetSophia/miaotracker/issues/104) in separate clean emulator app states. Each device history began with 4,999 shared deletion markers and one competing marker. With equal timestamps, the preview showed one deletion and History ended empty. When a newer incoming record freed a slot, the preview showed one addition and one deletion. Only the newer record remained.
- Chromium tests covered a changed preview, cancellation, navigation away from the confirmation and clock rollback while a replacement was queued.

## Offline notices and source

Opened **Settings → About → Open-source licenses** offline and checked the MIT and Libraries documents, including all three Microsoft helper notices. APK tests verified the font notices, dependency sections and source retrieval paths. All 65 packaged MPL 2.0 files matched the corresponding source files byte for byte.
