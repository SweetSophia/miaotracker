# Android 2.4.0 verification

The signed APK installs as `org.askarys.hrttracker` with version code 24, up from 23 in 2.3.0. It supports Android 7.0 (API 24) and later and targets API 36.

| Artifact                | SHA-256                                                            |
| ----------------------- | ------------------------------------------------------------------ |
| `hrt-tracker-2.4.0.apk` | `75f8b6d914dde20cc5209ffc59325dc72b771e82756f151374017f613edccddd` |
| Signing certificate     | `6200ccd2efe6120d78b386298729d98d88dd5c4db4acb5c3adb3bf1d8bd2dac5` |

The APK passed v2 and v3 signature verification and `zipalign -c -P 16 4`. Its certificate and all four SQLCipher libraries match the public 2.3.0 APK.

## Signed offline upgrade

An Android 17 emulator (API 37, 16 KiB pages) had no active default network. The installed 2.3.0 APK matched the published SHA-256. It imported a synthetic complete backup through Android’s file picker. After an in-place upgrade with `adb install -r` and a force-stop, the numeric Android app ID and first installation time were unchanged. Both dose records, including a reconstructed dose, and both estradiol results were still visible. The app retained the English language selection.

## Lab panels and language settings

The signed 2.4.0 build offered all seven markers. One save recorded synthetic estradiol and SHBG results together. After a force-stop and a change to Simplified Chinese in Android’s per-app locales, both results appeared in Chinese with their original values and units. Resetting the override returned the open Labs page to English. Filtering by SHBG showed the SHBG reading without the estradiol readings.
