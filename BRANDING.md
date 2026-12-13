# MiaoTracker / 喵值 branding

People use MiaoTracker to keep private health records. A distinct identity helps them recognize who built an app, where its updates come from and who provides support.

## Identifying the official Android app

- [SweetSophia](https://github.com/SweetSophia) maintains [MiaoTracker (喵值)](https://github.com/SweetSophia/miaotracker). Download official APKs from [GitHub Releases](https://github.com/SweetSophia/miaotracker/releases).
- The release package is `org.askarys.hrttracker`. A package name or a familiar cat icon alone cannot authenticate a download.
- To verify an APK with [Android SDK Build Tools](https://developer.android.com/tools/apksigner), run `apksigner verify --print-certs path/to/app.apk`. Check that verification succeeds and compare the signer's certificate SHA-256 digest with the value below. This identifies the release signing certificate. Each APK also has its own file checksum.

```text
62:00:CC:D2:EF:E6:12:0D:78:B3:86:29:87:29:D9:8D:88:DD:5C:4D:B4:AC:B5:C3:AD:B3:BF:1D:8B:D2:DA:C5
```

## Sharing or modifying the app

Links, reviews, translations and accurate references to MiaoTracker are welcome. When sharing an unmodified official APK, please link to the original release so readers can check the version and checksum.

If you distribute a modified build, please choose a distinct name, launcher icon and application ID. Identify the maintainer, support channel and update source. Check the launcher shortcuts, widgets, About screen and update settings for references that might send users to the wrong project.

For example, “Based on MiaoTracker (喵值). Independently maintained by Example Project.” Please avoid suggesting that SweetSophia publishes or endorses your build.

These are requests for clear identification. They add no restrictions to the software licenses, make no claim of trademark registration and grant no separate artwork permissions. Preserve applicable notices when renaming a fork. See [credits](./ATTRIBUTION.md) and [artwork notes](./src/assets/README.md).
