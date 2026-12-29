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
import { type Lang } from '../i18n/languages';
import {
    getLoadedPack,
    getLocaleLoaderVersion,
    isLocaleReady,
    preloadLocale,
    resolveLanguageChoice,
    subscribeLocaleLoader,
    translateLoaded,
    type LanguageChoice,
} from '../i18n/loader';
import { useApplicationRuntime } from './RecordsContext';
import { setAppLocale } from '../i18n/locale';
import { notifyFirstPaintReady } from '../platform/haptics';

export type { LanguageChoice };
export type LanguageOption = { value: LanguageChoice; label: string };

const LanguageContext = createContext<{
    lang: Lang;
    choice: LanguageChoice;
    systemLanguage?: Lang;
    ready: boolean;
    loadError: boolean;
    retryLocaleLoad: () => void;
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
    const { choice, lang: targetLang } = resolveLanguageChoice(preferences, systemLanguage);
    const [lastReadyLang, setLastReadyLang] = useState<Lang | null>(() =>
        isLocaleReady(targetLang) ? targetLang : null,
    );
    const [loadError, setLoadError] = useState(false);
    const [retryNonce, setRetryNonce] = useState(0);
    const targetReady = isLocaleReady(targetLang);
    if (targetReady && lastReadyLang !== targetLang) {
        setLastReadyLang(targetLang);
    }
    if (targetReady && loadError) {
        setLoadError(false);
    }
    // Keep the last ready language active if a subsequent locale chunk fails to load,
    // rather than exposing raw translation keys.
    const lang: Lang = targetReady ? targetLang : (lastReadyLang ?? targetLang);
    const ready = targetReady || lastReadyLang !== null;
    const langRequestIdRef = useRef(0);
    const firstPaintNotifiedRef = useRef(false);
    const retryLocaleLoad = useCallback(() => {
        setLoadError(false);
        setRetryNonce(n => n + 1);
    }, []);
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
            // If loading fails, keep the current working language instead of switching into raw keys.
            void preloadLocale(target).then(apply, () => undefined);
        },
        [runtime, systemLanguage],
    );
    setAppLocale(LANG_LOCALE[lang] ?? lang);

    useEffect(() => {
        if (targetReady) return;
        let cancelled = false;
        void preloadLocale(targetLang).then(
            () => {
                if (!cancelled) setLoadError(false);
            },
            () => {
                if (!cancelled) setLoadError(true);
            },
        );
        return () => {
            cancelled = true;
        };
    }, [targetLang, targetReady, retryNonce]);

    useEffect(() => {
        if ((!ready && !loadError) || firstPaintNotifiedRef.current) return;
        // Use setTimeout(0) rather than requestAnimationFrame: Android's SplashScreen
        // blocks pre-draw while waiting for markFirstPaintReady(), which can pause rAF
        // in WebView until the splash timeout expires. Marking the ref inside the timer
        // callback also stays safe under React StrictMode double-invocations.
        const timer = window.setTimeout(() => {
            firstPaintNotifiedRef.current = true;
            notifyFirstPaintReady();
        }, 0);
        return () => window.clearTimeout(timer);
    }, [ready, loadError]);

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
        <LanguageContext.Provider
            value={{ lang, choice, systemLanguage, ready, loadError, retryLocaleLoad, setLang, t }}
        >
            {children}
        </LanguageContext.Provider>
    );
};
