# MiaoTracker licensing

## Which license applies?

- **MPL 2.0** applies to new MiaoTracker files explicitly marked `SPDX-License-Identifier: MPL-2.0`. See the [complete text](./LICENSES/MPL-2.0.txt) and the [reviewed source list](./scripts/mobile/sourceBundle.ts). The first covered file is the mobile source packaging helper, accompanied by its covered test.
- **MIT** remains the existing project license for code previously distributed under [the upstream MIT notice](./LICENSE). This transition leaves the shared web interface, model, prior Android code and earlier release tags unchanged.
- **Third-party material** keeps its own terms. See [attribution](./ATTRIBUTION.md), [asset notes](./src/assets/README.md) and [the historical audit](./docs/mobile/licensing-audit-2.4.0.md). The permissions for the original recorder remain an open provenance question. This document does not establish a grant from its authors.

## Sharing a modified build

Keep the applicable notices. If you distribute a build containing MPL-covered software, make its corresponding covered source available to recipients under MPL 2.0 and tell them how to get it. Include your modifications. Separate files that contain no MPL code may remain under their own terms. See [Mozilla’s FAQ](https://www.mozilla.org/en-US/MPL/2.0/FAQ/).

MiaoTracker packages the listed files directly inside the Android APK. Open the APK as a ZIP and look in `assets/public/licenses/source/`. Remove the final `.txt` suffix to restore each file. The APK includes [source instructions](./mobile/SOURCE.txt) and the MPL text alongside that directory. The full source for published builds is also available on the [release page](https://github.com/SweetSophia/miaotracker/releases).

## Contributing

Preserve file notices. For new independent MiaoTracker code, confirm the origin and license with the maintainer, add the MPL header as the first line and include the path in the reviewed source list. Check the rights to copied or translated code separately. Keep changes intended for upstream in files under terms the upstream project can accept. Moving MPL code into another file can bring that file into scope.

Run the [Android notice checks](./docs/mobile/15-offline-beta-preview.md#review-dependency-notices) before distribution. If you change packaging, ensure recipients can still obtain the corresponding source.
