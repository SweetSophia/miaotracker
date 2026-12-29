import React, {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    useSyncExternalStore,
} from 'react';
import { isLangCode, type Lang } from '../i18n/languages';
import {
    getLoadedPack,
    getLocaleLoaderVersion,
    isLocaleReady,
    preloadLocale,
    subscribeLocaleLoader,
    translateLoaded,
} from '../i18n/loader';
import { useApplicationRuntime } from './RecordsContext';
import { setAppLocale } from '../i18n/locale';
import { notifyFirstPaintReady } from '../platform/haptics';

export type LanguageChoice = Lang | 'system';
export type LanguageOption = { value: LanguageChoice; label: string };

const LanguageContext = createContext<{
    lang: Lang;
    choice: LanguageChoice;
    systemLanguage?: Lang;
    ready: boolean;
    setLang: (language: LanguageChoice) => void;
    t: (k: string) => string;
} | null>(null);

export const useTranslation = () => {
    const ctx = useContext(LanguageContext);
    if (!ctx) throw new Error('useTranslation must be used within LanguageProvider');
    return ctx;
};

const LANG_LOCALE: Record<Lang, string> = {
    zh: 'zh-CN',
    'zh-TW': 'zh-TW',
    yue: 'zh-HK',
    en: 'en',
    de: 'de-DE',
    ja: 'ja',
    ko: 'ko',
    tr: 'tr',
    ru: 'ru',
    uk: 'uk',
};

export const LanguageProvider = ({ children }: { children: React.ReactNode }) => {
    const runtime = useApplicationRuntime();
    const { preferences, systemLanguage } = useSyncExternalStore(runtime.subscribe, runtime.getState);
    const loaderVersion = useSyncExternalStore(subscribeLocaleLoader, getLocaleLoaderVersion);
    const saved = preferences['hrt-lang'];
    const choice: LanguageChoice = isLangCode(saved) ? saved : systemLanguage ? 'system' : saved ? 'en' : 'zh';
    const targetLang = choice === 'system' ? (systemLanguage ?? 'en') : choice;
    const [lastReadyLang, setLastReadyLang] = useState<Lang | null>(() =>
        isLocaleReady(targetLang) ? targetLang : null,
    );
    const [failedLang, setFailedLang] = useState<Lang | null>(null);
    const targetReady = isLocaleReady(targetLang);
    if (targetReady && lastReadyLang !== targetLang) {
        setLastReadyLang(targetLang);
    }
    const lang: Lang = targetReady || failedLang === targetLang ? targetLang : (lastReadyLang ?? targetLang);
    const ready = targetReady || lastReadyLang !== null || failedLang === targetLang;
    const langRequestIdRef = useRef(0);
    const firstPaintNotifiedRef = useRef(false);
    const setLang = useCallback(
        (language: LanguageChoice) => {
            const requestId = ++langRequestIdRef.current;
            const target: Lang = language === 'system' ? (systemLanguage ?? 'en') : language;
            const apply = () => {
                if (langRequestIdRef.current !== requestId) return;
                runtime.setPreference('hrt-lang', language === 'system' ? undefined : language);
            };
            if (isLocaleReady(target)) {
                apply();
                return;
            }
            // Warm the target locale chunk before switching preference so the UI updates without flicker.
            void preloadLocale(target)
                .catch(() => undefined)
                .then(apply);
        },
        [runtime, systemLanguage],
    );
    setAppLocale(LANG_LOCALE[lang] ?? lang);

    useEffect(() => {
        if (targetReady) return;
        let cancelled = false;
        void preloadLocale(targetLang).then(
            () => {
                if (!cancelled) setFailedLang(prev => (prev === targetLang ? null : prev));
            },
            () => {
                if (!cancelled) setFailedLang(targetLang);
            },
        );
        return () => {
            cancelled = true;
        };
    }, [targetLang, targetReady]);

    useEffect(() => {
        if (!ready || firstPaintNotifiedRef.current) return;
        firstPaintNotifiedRef.current = true;
        let inner = 0;
        const outer = requestAnimationFrame(() => {
            inner = requestAnimationFrame(() => notifyFirstPaintReady());
        });
        return () => {
            cancelAnimationFrame(outer);
            cancelAnimationFrame(inner);
        };
    }, [ready]);

    // Set the default before a page supplies a more specific accessible title.
    useLayoutEffect(() => {
        if (!ready) return;
        document.title = getLoadedPack(lang)?.['app.title'] ?? 'MiaoTracker';
        document.documentElement.lang = LANG_LOCALE[lang] ?? lang;
    }, [lang, loaderVersion, ready]);

    const t = useCallback(
        (key: string) => {
            void loaderVersion;
            return translateLoaded(lang, key);
        },
        [lang, loaderVersion],
    );

    return (
        <LanguageContext.Provider value={{ lang, choice, systemLanguage, ready, setLang, t }}>
            {children}
        </LanguageContext.Provider>
    );
};
