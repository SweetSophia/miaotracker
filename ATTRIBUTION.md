# MiaoTracker / 喵值 credits

## Android development

[SweetSophia](https://github.com/SweetSophia) maintains the independent Android port. The [MiaoTracker contributors](https://github.com/SweetSophia/miaotracker/graphs/contributors) developed the Android storage and file adapters, reminders, home screen widgets and update flow. The [commit history](https://github.com/SweetSophia/miaotracker/commits/main/) records individual changes.

## Web application and model

- [Oyama’s HRT Tracker](https://github.com/SmirnovaOyama/Oyama-s-HRT-Tracker) provides the web application and shared model that MiaoTracker builds on. The [MIT license](./LICENSE) preserves the upstream notice “Copyright (c) 2025 Joseph Smirnova Oyama”. See the [upstream sync log](./docs/upstream/SYNC-LOG.md) for later integrations.
- [LaoZhong-Mihari](https://github.com/LaoZhong-Mihari) created [HRT-Recorder](https://github.com/LaoZhong-Mihari/HRT-Recorder-online) and the [Swift model](https://github.com/LaoZhong-Mihari/HRT-Recorder-PKcomponent-Test). The [algorithm notes](./Algorithm%20Explanation.md) describe how the TypeScript implementation builds on that work.

## Artwork, fonts and libraries

- The [Credits artwork notes](./src/assets/README.md) identify supplied avatars and images excluded from the project MIT license.
- PDF reports use [Noto font subsets](./src/reports/fonts/manifest.json) under the SIL Open Font License 1.1. See the [font notices](./public/licenses/THIRD-PARTY-NOTICES.txt).
- See the [native storage notices](./android/native-storage/src/main/assets/licenses/NOTICE.txt) for SQLCipher, SQLite, LibTomCrypt and AndroidX, and the [update client notices](./android/app/src/offlineBeta/assets/licenses/UPDATE-CLIENT-NOTICE.txt) for OkHttp and Okio.

The [Android 2.4.0 audit](./docs/mobile/licensing-audit-2.4.0.md) inventories additional dependencies and outstanding questions. These credits describe contributions. They grant no new rights and leave existing licenses in place.
