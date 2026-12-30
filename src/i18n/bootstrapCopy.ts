import type { Lang } from './languages';

/**
 * Tiny startup/crash/onboarding-sizing copy bundled eagerly so `index.tsx`,
 * `ErrorBoundary.tsx`, and `Onboarding.tsx` never pull all 10 full locale packs
 * (~1 MB raw) into the initial entry chunk. Parity with `TRANSLATIONS` is pinned
 * by `tests/translations.test.ts`.
 */
export const BOOTSTRAP_COPY_KEYS = [
    'common.loading',
    'storage.startup_title',
    'storage.startup_detail',
    'storage.startup_backup',
    'storage.startup_retry',
    'error.title',
    'error.body',
    'error.reload',
    'onboarding.welcome_subtitle',
] as const;

export type BootstrapCopyKey = (typeof BOOTSTRAP_COPY_KEYS)[number];

export const BOOTSTRAP_COPY: Record<Lang, Record<BootstrapCopyKey, string>> = {
    zh: {
        'common.loading': '加载中…',
        'storage.startup_title': '无法打开本机记录',
        'storage.startup_detail':
            'Android 无法打开加密记录。请勿卸载此 App 或清除其存储空间。请保留已导出的备份。重启并解锁手机后，重新加载再试。',
        'storage.startup_backup':
            '如果仍无法打开记录，且你有已导出的备份，请另外安装此 App 的兼容版本，并确认该安装没有任何现有数据。恢复备份和核对记录期间，请保持离线且不要登录。',
        'storage.startup_retry': '重新加载',
        'error.title': '出了点问题',
        'error.body': '应用遇到了预料之外的错误，重新载入页面试试。',
        'error.reload': '重新载入',
        'onboarding.welcome_subtitle':
            '这个小工具会记下你的 HRT 用药，并估算两次抽血之间的激素水平。先挑一个顺手的语言吧。',
    },
    'zh-TW': {
        'common.loading': '載入中…',
        'storage.startup_title': '無法開啟本機記錄',
        'storage.startup_detail':
            'Android 無法開啟加密記錄。請勿移除此 App 或清除它的儲存空間。請保留已匯出的備份。重新啟動並解鎖手機後，再試著重新載入。',
        'storage.startup_backup':
            '如果仍無法開啟記錄，且有已匯出的備份，請另外安裝此 App 的相容版本，並確認該安裝沒有任何既有資料。還原備份並核對記錄期間，請保持離線且不要登入。',
        'storage.startup_retry': '重新載入',
        'error.title': '出了點問題',
        'error.body': '應用程式發生非預期的錯誤，請重新整理頁面試試看。',
        'error.reload': '重新整理',
        'onboarding.welcome_subtitle':
            '這個小工具會記下你的 HRT 用藥，並估算兩次抽血之間的荷爾蒙水平。先挑一個順手的語言吧。',
    },
    yue: {
        'common.loading': '載入中…',
        'storage.startup_title': '開唔到本機記錄',
        'storage.startup_detail':
            'Android 開唔到加密記錄。唔好移除呢個 App 或者清除佢嘅儲存空間。請保留之前匯出嘅備份。重新開機同解鎖之後，再試下重新載入。',
        'storage.startup_backup':
            '如果仲係開唔到記錄，而你有之前匯出嘅備份，請另外安裝呢個 App 嘅相容版本，並確認新裝嗰份 App 入面冇任何現有資料。還原備份同核對記錄嗰陣，請保持離線，亦唔好登入。',
        'storage.startup_retry': '重新載入',
        'error.title': '出咗啲問題',
        'error.body': '軟件遇到咗預料之外嘅錯誤，重新載入頁面試吓。',
        'error.reload': '重新載入',
        'onboarding.welcome_subtitle':
            '呢個小工具會記低你嘅 HRT 用藥，仲會估算兩次抽血之間嘅荷爾蒙水平。先揀返個順手嘅語言啦。',
    },
    en: {
        'common.loading': 'Loading…',
        'storage.startup_title': 'Could not open local records',
        'storage.startup_detail':
            'Android could not open the encrypted records. Do not uninstall this app or clear its storage. Keep any backups you exported. Restart and unlock your phone, then try reloading.',
        'storage.startup_backup':
            'If your records still won’t open and you have an exported backup, use a separate, empty installation of a compatible version of this app. Stay offline and signed out while you restore and verify the records.',
        'storage.startup_retry': 'Reload',
        'error.title': 'Something went wrong',
        'error.body': 'The app hit an unexpected error. Try reloading the page.',
        'error.reload': 'Reload',
        'onboarding.welcome_subtitle':
            'This app keeps track of your HRT doses and estimates where your hormone levels sit between blood tests. Pick a language to start.',
    },
    de: {
        'common.loading': 'Wird geladen …',
        'storage.startup_title': 'Lokale Daten konnten nicht geöffnet werden',
        'storage.startup_detail':
            'Android konnte die verschlüsselten Daten nicht öffnen. Deinstalliere diese App nicht und lösche ihren Speicher nicht. Bewahre alle Sicherungen auf, die du exportiert hast. Starte dein Telefon neu, entsperre es und versuche dann, neu zu laden.',
        'storage.startup_backup':
            'Wenn sich deine Daten weiterhin nicht öffnen lassen und du eine exportierte Sicherung hast, verwende eine separate, leere Installation einer kompatiblen Version dieser App. Bleib offline und abgemeldet, während du die Daten wiederherstellst und prüfst.',
        'storage.startup_retry': 'Neu laden',
        'error.title': 'Etwas ist schiefgelaufen',
        'error.body': 'In der App ist ein unerwarteter Fehler aufgetreten. Lade die Seite neu.',
        'error.reload': 'Neu laden',
        'onboarding.welcome_subtitle':
            'Mit der App erfasst du deine HRT-Dosen und siehst eine Schätzung deiner Hormonwerte zwischen den Blutentnahmen. Wähle eine Sprache, um loszulegen.',
    },
    ja: {
        'common.loading': '読み込み中…',
        'storage.startup_title': '端末内の記録を開けませんでした',
        'storage.startup_detail':
            'Android で暗号化された記録を開けませんでした。このアプリをアンインストールしたり、アプリのストレージを消去したりしないでください。エクスポート済みのバックアップは保管してください。端末を再起動してロックを解除し、再読み込みしてください。',
        'storage.startup_backup':
            '記録を開けず、エクスポート済みのバックアップがある場合は、互換性のあるバージョンを新規にインストールした別の環境で復元してください。復元と記録の確認が終わるまでは、オフラインのままログインせずに作業してください。',
        'storage.startup_retry': '再読み込み',
        'error.title': '問題が発生しました',
        'error.body': '予期しないエラーが発生しました。ページを再読み込みしてみてください。',
        'error.reload': '再読み込み',
        'onboarding.welcome_subtitle':
            'このアプリは HRT の投薬を記録し、採血と採血のあいだのホルモン値を推定します。まずは言語を選んでください。',
    },
    ko: {
        'common.loading': '불러오는 중…',
        'storage.startup_title': '기기에 저장된 기록을 열 수 없습니다',
        'storage.startup_detail':
            'Android에서 암호화된 기록을 열 수 없습니다. 이 앱을 삭제하거나 앱 저장공간을 지우지 마세요. 내보낸 백업은 보관하세요. 휴대전화를 다시 시작하고 잠금을 해제한 뒤 새로고침을 시도하세요.',
        'storage.startup_backup':
            '기록을 여전히 열 수 없고 내보낸 백업이 있다면, 호환되는 버전의 앱을 새로 설치한 별도의 환경에서 복원하세요. 백업을 복원하고 기록을 확인하는 동안 오프라인 상태를 유지하고 로그인하지 마세요.',
        'storage.startup_retry': '새로고침',
        'error.title': '문제가 발생했습니다',
        'error.body': '앱에 예상치 못한 문제가 생겼습니다. 페이지를 새로고침해 보세요.',
        'error.reload': '새로고침',
        'onboarding.welcome_subtitle':
            '이 앱은 HRT 복용을 기록하고, 검사와 검사 사이의 호르몬 수치를 추정합니다. 먼저 언어를 고르세요.',
    },
    tr: {
        'common.loading': 'Yükleniyor…',
        'storage.startup_title': 'Yerel kayıtlar açılamadı',
        'storage.startup_detail':
            'Android şifrelenmiş kayıtları açamadı. Bu uygulamayı kaldırmayın veya depolama alanını temizlemeyin. Dışa aktardığınız yedekleri saklayın. Telefonunuzu yeniden başlatıp kilidini açtıktan sonra yeniden yüklemeyi deneyin.',
        'storage.startup_backup':
            'Kayıtlar hâlâ açılmıyorsa ve dışa aktarılmış bir yedeğiniz varsa, uygulamanın uyumlu bir sürümünü ayrı ve boş bir kurulumda kullanın. Yedeği geri yüklerken ve kayıtları doğrularken çevrimdışı kalın ve oturum açmayın.',
        'storage.startup_retry': 'Yeniden yükle',
        'error.title': 'Bir şeyler ters gitti',
        'error.body': 'Uygulama beklenmeyen bir hatayla karşılaştı. Sayfayı yeniden yüklemeyi dene.',
        'error.reload': 'Yeniden yükle',
        'onboarding.welcome_subtitle':
            'Bu uygulama HRT dozlarını kaydeder ve iki kan tahlili arasındaki hormon düzeylerini tahmin eder. Başlamak için bir dil seçin.',
    },
    ru: {
        'common.loading': 'Загрузка…',
        'storage.startup_title': 'Не удалось открыть локальные записи',
        'storage.startup_detail':
            'Android не смог открыть зашифрованные записи. Не удаляйте приложение и не очищайте его хранилище. Сохраните экспортированные резервные копии. Перезагрузите и разблокируйте телефон, затем попробуйте перезагрузить приложение.',
        'storage.startup_backup':
            'Если записи по-прежнему не открываются и у вас есть экспортированная резервная копия, используйте отдельную установку совместимой версии приложения без данных. Восстановите резервную копию и проверьте записи без подключения к сети и без входа в аккаунт.',
        'storage.startup_retry': 'Перезагрузить',
        'error.title': 'Что-то пошло не так',
        'error.body': 'В приложении произошла непредвиденная ошибка. Попробуйте перезагрузить страницу.',
        'error.reload': 'Перезагрузить',
        'onboarding.welcome_subtitle':
            'Это приложение ведёт учёт ваших доз ЗГТ и оценивает уровень гормонов между анализами крови. Выберите язык, чтобы начать.',
    },
    uk: {
        'common.loading': 'Завантаження…',
        'storage.startup_title': 'Не вдалося відкрити локальні записи',
        'storage.startup_detail':
            'Android не зміг відкрити зашифровані записи. Не видаляйте застосунок і не очищуйте його сховище. Збережіть експортовані резервні копії. Перезавантажте й розблокуйте телефон, а потім спробуйте перезавантажити застосунок.',
        'storage.startup_backup':
            'Якщо записи й далі не відкриваються й у вас є експортована резервна копія, скористайтеся окремою копією сумісної версії застосунку без даних. Відновіть резервну копію та перевірте записи без підключення до мережі й без входу в обліковий запис.',
        'storage.startup_retry': 'Перезавантажити',
        'error.title': 'Щось пішло не так',
        'error.body': 'У застосунку сталася непередбачена помилка. Спробуйте перезавантажити сторінку.',
        'error.reload': 'Перезавантажити',
        'onboarding.welcome_subtitle':
            'Цей застосунок веде облік ваших доз ЗГТ і оцінює рівень гормонів між аналізами крові. Виберіть мову, щоб почати.',
    },
};
