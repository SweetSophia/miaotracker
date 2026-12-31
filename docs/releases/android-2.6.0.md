# MiaoTracker / 喵值 2.6.0 for Android

**APK SHA-256** `45010ca5fb65db0b2b6e3ca10c721f696fb722f07db3a0ba14a284cbfcbd0f8e`

## English

**Neutral app icon disguise ("Daily Notes").** Open **Settings → General → Discreet launcher** to switch MiaoTracker's launcher icon and name to a calm sage-slate notebook titled **Daily Notes** (localized across all ten app languages). While active, Android Recents updates to match (including after warm language switches) and the long-press **Add dose** launcher shortcut is hidden automatically. Home-screen widgets, dose reminders, and direct launches keep working without interruption, and startup repair guards against interrupted icon switches.

**Unified Atmospheric Glass widgets and 72-hour offline forecasts.** Replaced the old 60-minute single-reading widget snapshot with a Keystore-sealed 72-hour forecast cache that refreshes every 30 minutes offline without waking the app, fixing the recurring "Tap to refresh" blanking on the Hormone estimate widget. Dose, Quick Log, and Hormone widgets now share one unified Atmospheric Glass design with smooth curved sparklines, automatic syncing with your chosen app palette (Terracotta, Plum, or Teal), and an opt-in **Show companion cat** badge in widget settings.

**Injection and patch site rotation, plus lab trough timing hints.** Logging an injection or patch application now offers an optional **Site** picker (thighs, glutes, arms, or abdomen depending on route) that remembers recent entries and gently suggests rotating away from your last site. When recording estradiol or testosterone lab results, MiaoTracker now shows a local timing hint noting how many hours after your last dose the draw fell (such as near peak or near trough) for context alongside your history. Both features work offline across all ten languages and are preserved in complete backups.

**Faster startup and native Android haptics.** Split locale packs and lazy routes, pre-warmed SQLCipher in parallel during boot, and wired Android's SplashScreen handoff to first paint so the app opens noticeably faster. Added subtle system touch feedback using Android's native haptics (no extra permissions, respects device settings) along with smoother touch handling on sheets and charts.

[Download the signed APK](https://github.com/SweetSophia/miaotracker/releases/download/android-v2.6.0/hrt-tracker-2.6.0.apk) · [Try MiaoTracker with sample data](https://miaotracker.app/en/) · [View the changes since 2.5.1](https://github.com/SweetSophia/miaotracker/compare/android-v2.5.1...android-v2.6.0)

<img src="https://raw.githubusercontent.com/SweetSophia/miaotracker/android-v2.6.0/docs/mobile/screenshots/discreet-launcher-en.png" width="270" alt="Discreet launcher card in Settings showing the neutral Daily Notes notebook icon and switch">

## 简体中文

**新增中性主屏幕图标伪装（「日常笔记」）。** 在「设置 → 常规设置 → 隐私伪装」里，可以把喵值的桌面图标和应用名切换为简洁的灰绿色笔记本图标「日常笔记」（已适配全部 10 种界面语言）。开启后，系统最近任务栏的名称和图标也会同步切换（包含运行中切换应用语言后的即时刷新），并自动隐藏桌面图标长按菜单里的「新增用药」快捷方式。切换过程不会影响已添加的桌面小组件、用药提醒或直接跳转，启动时也会自动修复意外中断的图标状态。

**全新磨砂玻璃小组件与 72 小时离线预测缓存。** 激素估算小组件不再只缓存 60 分钟的单点读数，改为使用 Keystore 加密保存未来 72 小时的离线预测曲线，每 30 分钟在后台自动刷新一次而无需唤醒主应用，解决了小组件频繁变空提示「点按刷新」的问题。用药、快速记录和激素水平小组件现已统一为磨砂玻璃风格，改用平滑曲线迷你图，自动跟随你在应用内选择的主题色（陶土色、梅紫色或青绿色），并可在小组件设置中按需开启「显示陪伴猫猫」。

**新增注射/贴片部位轮换与化验谷值时间提示。** 记录注射或贴片用药时，现在可以选填本次部位（按给药途径提供大腿、臀部、上臂或腹部选项），应用会记住最近使用过的位置并温和建议轮换到其他部位。填写雌二醇或睾酮化验结果时，页面会自动在本地提示本次抽血距离上一次用药隔了多久（例如接近峰值或接近谷值），方便对照曲线回顾。两项功能均完全离线运行、覆盖全部 10 种语言，并会随完整备份一并保存。

**更快的冷启动与原生触感反馈。** 将 10 套语言包与低频页面拆分为按需加载，并在启动时并行预热 SQLCipher 数据库与首帧开屏衔接，整体打开速度更顺滑。同时接入了 Android 原生系统触感反馈（无需额外权限，遵循系统振动设置），并优化了弹窗抽屉和图表的触控手感。

[下载已签名的 Android 安装包](https://github.com/SweetSophia/miaotracker/releases/download/android-v2.6.0/hrt-tracker-2.6.0.apk) · [用示例数据在线体验喵值](https://miaotracker.app/zh/) · [查看 2.5.1 以来的改动](https://github.com/SweetSophia/miaotracker/compare/android-v2.5.1...android-v2.6.0)

<img src="https://raw.githubusercontent.com/SweetSophia/miaotracker/android-v2.6.0/docs/mobile/screenshots/discreet-launcher-zh-cn.png" width="270" alt="「设置 → 常规设置」中的隐私伪装卡片，展示「日常笔记」笔记本图标预览与开关">
