# Android build and signing guide

The preview runs the shared tracker screens from assets bundled in the Android app. Dose and lab records use the SQLCipher store through the native record bridge. Backup export and import use Android's system document picker.

The debug-signed preview installs as **MiaoTracker Beta** (**喵值 Beta** in Chinese, `org.askarys.hrttracker.spike.offlinebeta`). Its separate app data starts empty. Use synthetic records for this preview.

## Build

Use the [Android development prerequisites](../MOBILE.md#developing-the-android-prototype) for the pinned Node version, JDK 21, and Android SDK Platform 36. Leave `VITE_API_ORIGIN` unset or empty. Run these commands from the repository root.

```sh
npm ci
npm run android:sync
npm run build:mobile:offline-beta
./android/gradlew -p android -PofflineBeta :app:assembleOfflineBeta
```

The APK is at `android/app/build/outputs/apk/offlineBeta/app-offlineBeta.apk`. The two npm build steps supply Capacitor's configuration and the beta's web assets. Run both after changing web assets or switching from a qualification build.

## Run the release-update checks

Run the focused Android instrumented tests on a dedicated emulator with the [Android development tools](../MOBILE.md#developing-the-android-prototype) installed. Gradle uses the separate storage-qualification app. The tests use fake release responses.

From the repository root, run the following commands with one emulator connected. Set `ANDROID_SERIAL` to select it when multiple devices are connected.

```sh
npm run android:sync:storage
./android/gradlew -p android -PstorageQualification \
  -Pandroid.testInstrumentationRunnerArguments.package=org.askarys.hrttracker.updates \
  :app:connectedStorageQualificationAndroidTest
```

Gradle writes the connected test report under `android/app/build/reports/androidTests/connected/`.

After saving a verified download, the native updater opens Android’s package installer with a read-only URI for its private APK copy. The APK must match the installed package and signing certificates, match the release version, and have a higher version code. Android handles permission to install from this source and asks the user to confirm. The file from the save picker remains available for manual installation.

## Build and sign the release APK

**MiaoTracker** (**喵值** in Chinese) installs as `org.askarys.hrttracker`. Keep this ID and the same Android signing key for future updates. APKs signed with the same certificate as the earlier private beta builds install in place. Use `mobile/version.json` to set the version name and increase the version code, and name the signed file `hrt-tracker-<version>.apk`. To move records from the debug preview, export a complete backup there and import it from Settings in MiaoTracker.

After the same npm setup above, assemble the unsigned release variant and align it before signing. Set `HRT_ANDROID_RELEASE_KEYSTORE` to the project keystore outside the checkout. Android's signing tool prompts for its password.

```sh
./android/gradlew -p android -PofflineBeta -PprivateBeta :app:assembleOfflineBeta
sdk_tools="$ANDROID_HOME/build-tools/36.0.0"
unsigned="android/app/build/outputs/apk/offlineBeta/app-offlineBeta-unsigned.apk"
HRT_NOTICE_APK="$unsigned" npx vitest run tests/mobile/notices.test.ts tests/mobile/sourceBundle.test.ts
output=$(mktemp -d)
version=$(node -p "require('./mobile/version.json').versionName")
apk="$output/hrt-tracker-$version.apk"
"$sdk_tools/zipalign" -P 16 4 "$unsigned" "$output/aligned.apk"
"$sdk_tools/apksigner" sign --ks "$HRT_ANDROID_RELEASE_KEYSTORE" --ks-key-alias release \
  --v4-signing-enabled false --out "$apk" "$output/aligned.apk"
"$sdk_tools/apksigner" verify --verbose --print-certs "$apk"
"$sdk_tools/zipalign" -c -P 16 4 "$apk"
printf '%s\n' "$apk"
```

Keep the keystore and its password in project-controlled storage outside Git and preserve both for upgrades. [Android signing and key custody](https://developer.android.com/studio/publish/app-signing)

## Release checklist

For in-app update checks, publish the stable Android release under the tag `android-v<version>` and upload `hrt-tracker-<version>.apk` to that release on [GitHub](https://github.com/SweetSophia/miaotracker/releases). Match `<version>` to `versionName` in the APK and increase `versionCode` from the previous release.

In the release PR, update both READMEs to link to the signed APK and release page for the Android version in `mobile/version.json`. After publishing, open the links from both READMEs. Confirm the APK downloads and the release page displays the English and Simplified Chinese notes.

In each language section of the release notes, include a link to the browser demo beside the APK link. Use [Try MiaoTracker with sample data](https://miaotracker.app/en/) in English and [用示例数据在线体验喵值](https://miaotracker.app/zh/) in Simplified Chinese. Check that each link opens the matching language.

The checker compares Android versions within the first 100 releases returned by GitHub. It reads one response with a 10 MiB limit after decompression. Keep the latest stable Android release in that window as other platforms are added.

Starting with 2.0.2, the updater requests releases by GitHub repository ID and validates the canonical APK URL against the release page in that repository's response. **View release** opens the browser directly. The 2.0.2 build shipped before the repository moved to `SweetSophia/miaotracker`. Keep the old repository name unused so GitHub can redirect older **View release** links and other shared links. Users on 2.0.1 and earlier can install the latest signed APK as an in-place update if it does not appear in the app.

The pinned ID `1466639463` is the value of `gh api repos/SweetSophia/miaotracker --jq .id`.

If the release notes include screenshots, verify that each image loads from the release tag before publishing.

Before publishing, install the signed APK on a device or emulator with no active default network and walk the core offline journey: save a synthetic dose and lab result, force-stop and reopen the app, then export and restore a complete backup through the file picker. Use synthetic records only, and report device-specific problems through [issues](https://github.com/SweetSophia/miaotracker/issues/new/choose).

## Review dependency notices

CI builds the unsigned release profile and checks the APK with `unzip`. To repeat the check on a signed candidate, use `HRT_NOTICE_APK="$apk" npx vitest run tests/mobile/notices.test.ts tests/mobile/sourceBundle.test.ts` in the same checkout with its matching build outputs.

- Vite collects licenses from the main mobile bundle. [The build plugin](../../scripts/mobile/notices.ts) adds the native Capacitor license, generated helpers and embedded notices to `assets/public/licenses/DEPENDENCIES.txt`. Review the actual emitted code and installed notices before changing [the version inventory](../../mobile/reviewed-packages.txt). Keep both versions when two are bundled. The SQLite probe has a separate entry. New worker dependencies require review.
- Check the source links for ELK and elkjs, the notices for pako, es-toolkit and Mermaid, and the license headers in jsPDF, Cytoscape, DOMPurify and normalize-wheel. Preserve the complete conditions and disclaimers. The qrcode.react npm package omits the generator license. Compare the [local copy](../../mobile/notices/qrcodegen-LICENSE.txt) with the [matching source tag](https://github.com/zpao/qrcode.react/blob/v4.2.0/src/third-party/qrcodegen/LICENSE) before updating the version and test digest.
- Keep the Facebook BSD notices in normalize-wheel separate from the borrowed Modernizr code and its MIT grant. For DOMPurify, the pinned build dependency `@babel/helpers` supplies the extra Facebook copyright for regenerator. The `@babel/runtime` license omits that line.
- Check the [Microsoft TypeScript helper notice](./screenshots/licenses-microsoft-helpers.png) in `html2canvas`, `jspdf-autotable` and `svg-pathdata`. Keep the full credit, permission and disclaimer with each library. The test hashes the UTF-8 text after removing the comment borders, trimming each line and joining with LF.
- Review virtual module IDs when updating the bundler. Check Vite's core license and compare the entire Rolldown `THIRD-PARTY-LICENSE` with the previous version. Verify which components contribute to the emitted runtime (currently Rollup and esbuild) before updating the version and SHA-256 in `runtimeNotices()`. Hash the trimmed UTF-8 text with LF line endings.
- The four Oxc helpers in this build come from Babel. Compare the installed Babel runtime license with `package/LICENSE` in the [Oxc 0.162.0 tarball](https://registry.npmjs.org/@oxc-project/runtime/-/runtime-0.162.0.tgz). Its separate esbuild notice covers decorator helpers. Recheck if the helper set changes.
- In **Settings → About → Open-source licenses**, open [Libraries](./screenshots/licenses-libraries-en.png) and [Fonts](./screenshots/licenses-fonts-zh-cn.png) offline. Check KaTeX credits and reserved names against the embedded font metadata. Keep the [notice template](../../src/reports/fonts/THIRD-PARTY-NOTICES.txt) and [distributed copy](../../public/licenses/THIRD-PARTY-NOTICES.txt) in sync.
- Gradle checks selected external runtime modules against [the Android inventory](../../mobile/android-libraries.txt). Inspect changes with `./android/gradlew -p android -PofflineBeta -PprivateBeta :app:dependencies --configuration offlineBetaRuntimeClasspath`. Review upstream POMs and archives, update the inventory and its license summary, and add required notices under `android/app/src/offlineBeta/assets/licenses/`. Review local modules and file dependencies separately.
