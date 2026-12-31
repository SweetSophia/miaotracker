import type { Lang } from './languages';

/**
 * Copy for the Android neutral launcher icon disguise ("Daily Notes").
 * Kept in the lazy shared locale chunk so entry bundles stay lean.
 */
export const APP_DISGUISE_COPY = {
    en: {
        'settings.section.disguise': 'Discreet launcher',
        'disguise.title': 'Neutral app icon',
        'disguise.name': 'Daily Notes',
        'disguise.desc':
            'Show a neutral “{name}” notebook icon in your launcher and Recents. Hides the quick-add long-press shortcut while enabled; Android may close the app briefly to apply the change.',
        'disguise.status_enabled':
            'Switched to “{name}”. Your home screen may take a moment to refresh, and you may need to re-pin the icon from the app drawer.',
        'disguise.status_disabled': 'Restored the default app icon. Your home screen may take a moment to refresh.',
        'disguise.status_error': 'Could not update the app icon right now. Try again.',
        'disguise.status_read_error': 'Could not read the current app icon state right now.',
        'disguise.retry': 'Try again',
    },
    zh: {
        'settings.section.disguise': '隐私伪装',
        'disguise.title': '中性主屏幕图标与名称',
        'disguise.name': '日常笔记',
        'disguise.desc':
            '在主屏幕与应用切换器中显示中性的“{name}”笔记本图标。开启时会隐藏长按快捷记录入口，切换时应用可能会短暂关闭以便系统更新图标。',
        'disguise.status_enabled': '已切换为“{name}”。主屏幕图标可能需要片刻刷新，必要时可从应用抽屉重新添加到主屏幕。',
        'disguise.status_disabled': '已恢复默认应用图标。主屏幕可能需要片刻刷新。',
        'disguise.status_error': '暂时无法切换应用图标，请稍后重试。',
        'disguise.status_read_error': '暂时无法读取当前应用图标状态。',
        'disguise.retry': '重试',
    },
    'zh-TW': {
        'settings.section.disguise': '隱私偽裝',
        'disguise.title': '中性主畫面圖示與名稱',
        'disguise.name': '日常筆記',
        'disguise.desc':
            '在主畫面與最近使用的應用程式中顯示中性的「{name}」筆記本圖示。開啟時會隱藏長按快速記錄捷徑，切換時應用程式可能會短暫關閉以便系統更新圖示。',
        'disguise.status_enabled': '已切換為「{name}」。主畫面圖示可能需要片刻更新，必要時可從應用程式抽屜重新釘選。',
        'disguise.status_disabled': '已恢復預設應用程式圖示。主畫面可能需要片刻更新。',
        'disguise.status_error': '目前無法更新應用程式圖示，請再試一次。',
        'disguise.status_read_error': '目前無法讀取應用程式圖示狀態。',
        'disguise.retry': '重試',
    },
    yue: {
        'settings.section.disguise': '私隱偽裝',
        'disguise.title': '中性主畫面圖示同名稱',
        'disguise.name': '日常筆記',
        'disguise.desc':
            '喺主畫面同最近開啟嘅應用程式入面顯示中性嘅「{name}」筆記簿圖示。開咗會隱藏長按快速記錄捷徑，切換時應用程式可能會短暫關閉以便系統更新圖示。',
        'disguise.status_enabled':
            '已切換成「{name}」。主畫面圖示可能要少少時間更新，有需要可以喺應用程式清單再加返去主畫面。',
        'disguise.status_disabled': '已還原預設應用程式圖示。主畫面可能要少少時間更新。',
        'disguise.status_error': '暫時改唔到應用程式圖示，遲啲再試吓。',
        'disguise.status_read_error': '暫時讀唔到而家嘅應用程式圖示狀態。',
        'disguise.retry': '再試',
    },
    de: {
        'settings.section.disguise': 'Unauffälliger Start',
        'disguise.title': 'Neutrales App-Symbol',
        'disguise.name': 'Tagesnotizen',
        'disguise.desc':
            'Zeigt ein neutrales Notizbuch-Symbol „{name}“ im Launcher und in der App-Übersicht. Blendet das Schnell-Hinzufügen-Menü aus; Android schließt die App dabei eventuell kurz.',
        'disguise.status_enabled':
            'Auf „{name}“ umgestellt. Der Startbildschirm braucht eventuell einen Moment zur Aktualisierung; bei Bedarf das Symbol neu aus der App-Übersicht anheften.',
        'disguise.status_disabled':
            'Standard-App-Symbol wiederhergestellt. Der Startbildschirm braucht eventuell einen Moment zur Aktualisierung.',
        'disguise.status_error': 'Das App-Symbol konnte gerade nicht geändert werden. Bitte erneut versuchen.',
        'disguise.status_read_error': 'Der aktuelle Status des App-Symbols konnte gerade nicht gelesen werden.',
        'disguise.retry': 'Erneut versuchen',
    },
    ja: {
        'settings.section.disguise': '控えめな表示',
        'disguise.title': '控えめなアプリアイコン',
        'disguise.name': 'デイリーメモ',
        'disguise.desc':
            'ホーム画面とアプリ履歴に控えめなノートアイコン「{name}」を表示します。オンの間は長押しショートカットを非表示にし、切り替え時にアプリが一時的に閉じる場合があります。',
        'disguise.status_enabled':
            '「{name}」に切り替えました。ホーム画面の反映に少し時間がかかる場合があり、必要に応じてアプリ一覧から再配置してください。',
        'disguise.status_disabled':
            '標準のアプリアイコンに戻しました。ホーム画面の反映に少し時間がかかる場合があります。',
        'disguise.status_error': 'アプリアイコンを変更できませんでした。もう一度お試しください。',
        'disguise.status_read_error': '現在のアプリアイコンの状態を読み込めませんでした。',
        'disguise.retry': '再試行',
    },
    ko: {
        'settings.section.disguise': '은밀한 실행',
        'disguise.title': '중립 앱 아이콘',
        'disguise.name': '일일 메모',
        'disguise.desc':
            '런처와 최근 앱 목록에 중립적인 ‘{name}’ 노트 아이콘을 표시합니다. 켜져 있는 동안 길게 누르기 단축키를 숨기며, 변경 시 앱이 잠시 닫힐 수 있습니다.',
        'disguise.status_enabled':
            '‘{name}’ 아이콘으로 변경했습니다. 홈 화면에 반영되기까지 잠시 걸릴 수 있으며, 필요하면 앱 서랍에서 다시 고정해 주세요.',
        'disguise.status_disabled': '기본 앱 아이콘으로 복원했습니다. 홈 화면에 반영되기까지 잠시 걸릴 수 있습니다.',
        'disguise.status_error': '지금은 앱 아이콘을 변경할 수 없습니다. 다시 시도해 주세요.',
        'disguise.status_read_error': '현재 앱 아이콘 상태를 읽을 수 없습니다.',
        'disguise.retry': '다시 시도',
    },
    tr: {
        'settings.section.disguise': 'Gizli görünüm',
        'disguise.title': 'Nötr uygulama simgesi',
        'disguise.name': 'Günlük Notlar',
        'disguise.desc':
            'Başlatıcıda ve son uygulamalarda sade bir “{name}” defter simgesi gösterir. Açıkken uzun basma kısayolunu gizler; Android değişikliği uygularken uygulamayı kısa süreliğine kapatabilir.',
        'disguise.status_enabled':
            '“{name}” görünümüne geçildi. Ana ekranın güncellenmesi biraz sürebilir; gerekirse simgeyi uygulama çekmecesinden yeniden sabitleyin.',
        'disguise.status_disabled':
            'Varsayılan uygulama simgesi geri yüklendi. Ana ekranın güncellenmesi biraz sürebilir.',
        'disguise.status_error': 'Uygulama simgesi şu anda güncellenemedi. Tekrar deneyin.',
        'disguise.status_read_error': 'Mevcut uygulama simgesi durumu okunamadı.',
        'disguise.retry': 'Tekrar dene',
    },
    ru: {
        'settings.section.disguise': 'Незаметный значок',
        'disguise.title': 'Нейтральный значок приложения',
        'disguise.name': 'Заметки',
        'disguise.desc':
            'Показывает нейтральный значок блокнота «{name}» на рабочем столе и в списке недавних приложений. Скрывает ярлык быстрого добавления; Android может ненадолго закрыть приложение при смене значка.',
        'disguise.status_enabled':
            'Переключено на «{name}». Рабочий стол обновится через несколько секунд; при необходимости закрепите значок заново из списка приложений.',
        'disguise.status_disabled':
            'Восстановлен стандартный значок приложения. Рабочий стол обновится через несколько секунд.',
        'disguise.status_error': 'Не удалось обновить значок приложения. Попробуйте ещё раз.',
        'disguise.status_read_error': 'Не удалось проверить текущее состояние значка приложения.',
        'disguise.retry': 'Повторить',
    },
    uk: {
        'settings.section.disguise': 'Непомітний значок',
        'disguise.title': 'Нейтральний значок застосунку',
        'disguise.name': 'Нотатки',
        'disguise.desc':
            'Показує нейтральний значок блокнота «{name}» у лаунчері та серед недавніх застосунків. Приховує ярлик швидкого додавання; Android може ненадовго закрити застосунок під час зміни значка.',
        'disguise.status_enabled':
            'Перемкнено на «{name}». Головний екран може оновлюватися кілька секунд; за потреби закріпіть значок знову зі списку застосунків.',
        'disguise.status_disabled':
            'Відновлено стандартний значок застосунку. Головний екран може оновлюватися кілька секунд.',
        'disguise.status_error': 'Не вдалося оновити значок застосунку. Спробуйте ще раз.',
        'disguise.status_read_error': 'Не вдалося перевірити поточний стан значка застосунку.',
        'disguise.retry': 'Спробувати ще раз',
    },
} as const satisfies Record<Lang, Record<string, string>>;
