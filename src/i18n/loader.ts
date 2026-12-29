import { isLangCode, type Lang } from './languages';
import { browserLanguage } from './preferredLanguage';

/**
 * Fallback chain per language (same rules as LanguageContext): Chinese packs
 * fall back among themselves, and all other scripts fall back to English before
 * Simplified Chinese.
 */
export const LOCALE_FALLBACK: Record<Lang, readonly Lang[]> = {
    zh: ['en'],
    'zh-TW': ['zh', 'en'],
    yue: ['zh-TW', 'zh', 'en'],
    en: ['zh'],
    de: ['en', 'zh'],
    ja: ['en', 'zh'],
    ko: ['en', 'zh'],
    tr: ['en', 'zh'],
    ru: ['en', 'zh'],
    uk: ['en', 'zh'],
};

type LocalePack = Record<string, string>;

const LOADERS: Record<Lang, () => Promise<LocalePack>> = {
    zh: async () => {
        const [{ ZH }, { withSharedCopy }] = await Promise.all([import('./locales/zh'), import('./sharedCopy')]);
        return withSharedCopy('zh', ZH);
    },
    'zh-TW': async () => {
        const [{ ZH_TW }, { withSharedCopy }] = await Promise.all([import('./locales/zh-TW'), import('./sharedCopy')]);
        return withSharedCopy('zh-TW', ZH_TW);
    },
    yue: async () => (await import('./locales/yue')).YUE,
    en: async () => (await import('./locales/en')).EN,
    de: async () => {
        const [{ DE }, { withSharedCopy }] = await Promise.all([import('./locales/de'), import('./sharedCopy')]);
        return withSharedCopy('de', DE);
    },
    ja: async () => (await import('./locales/ja')).JA,
    ko: async () => (await import('./locales/ko')).KO,
    tr: async () => (await import('./locales/tr')).TR,
    ru: async () => {
        const [{ RU }, { withSharedCopy }] = await Promise.all([import('./locales/ru'), import('./sharedCopy')]);
        return withSharedCopy('ru', RU);
    },
    uk: async () => {
        const [{ UK }, { withSharedCopy }] = await Promise.all([import('./locales/uk'), import('./sharedCopy')]);
        return withSharedCopy('uk', UK);
    },
};

const loadedPacks: Partial<Record<Lang, LocalePack>> = {};
const inflight = new Map<Lang, Promise<LocalePack>>();
const listeners = new Set<() => void>();
let cacheVersion = 0;

function notifyListeners() {
    cacheVersion += 1;
    listeners.forEach(listener => listener());
}

export function subscribeLocaleLoader(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getLocaleLoaderVersion(): number {
    return cacheVersion;
}

export function getLoadedPack(lang: Lang): LocalePack | undefined {
    return loadedPacks[lang];
}

export function preloadTargets(lang: Lang): readonly Lang[] {
    if (lang === 'en' || lang === 'zh') return [lang];
    if (lang === 'yue') return ['yue', 'zh-TW', 'zh'];
    return [lang, LOCALE_FALLBACK[lang][0]];
}

export function isLocaleReady(lang: Lang): boolean {
    return preloadTargets(lang).every(code => loadedPacks[code] !== undefined);
}

/** Test-only helper to verify cold-cache dynamic loading and fallback parity. */
export function resetLocaleLoaderForTest(): void {
    for (const key of Object.keys(loadedPacks) as Lang[]) {
        delete loadedPacks[key];
    }
    inflight.clear();
    notifyListeners();
}

export function loadLocalePack(lang: Lang): Promise<LocalePack> {
    const existing = loadedPacks[lang];
    if (existing) return Promise.resolve(existing);
    const pending = inflight.get(lang);
    if (pending) return pending;
    const promise = LOADERS[lang]()
        .then(pack => {
            loadedPacks[lang] = pack;
            inflight.delete(lang);
            notifyListeners();
            return pack;
        })
        .catch(err => {
            inflight.delete(lang);
            throw err;
        });
    inflight.set(lang, promise);
    return promise;
}

/**
 * Loads the target locale pack plus any fallback pack needed so lookups resolve
 * identically to the full translation table without bundling all 10 locales up front.
 */
export async function preloadLocale(lang: Lang): Promise<void> {
    await Promise.all(preloadTargets(lang).map(code => loadLocalePack(code)));
}

export type LanguageChoice = Lang | 'system';

/**
 * Resolves both the stored language choice and the concrete active language
 * from runtime preferences and system language (single source of truth shared
 * by LanguageProvider and bootstrap helpers).
 */
export function resolveLanguageChoice(
    preferences: Readonly<Record<string, string | undefined>>,
    systemLanguage?: Lang,
): { choice: LanguageChoice; lang: Lang } {
    const saved = preferences['hrt-lang'];
    const choice: LanguageChoice = isLangCode(saved) ? saved : systemLanguage ? 'system' : saved ? 'en' : 'zh';
    const lang: Lang = choice === 'system' ? (systemLanguage ?? 'en') : choice;
    return { choice, lang };
}

/**
 * Resolves the active language from runtime preferences and system language.
 */
export function resolveActiveLanguage(
    preferences: Readonly<Record<string, string | undefined>>,
    systemLanguage?: Lang,
): Lang {
    return resolveLanguageChoice(preferences, systemLanguage).lang;
}

/**
 * Best-effort synchronous guess used during bootstrap so the active locale chunk
 * can load in parallel with SQLCipher / record-store initialization.
 */
export function guessBootstrapLanguage(
    storage: Storage | undefined,
    nav: Pick<Navigator, 'language' | 'languages'>,
): Lang {
    let saved: string | null = null;
    try {
        saved = storage?.getItem('hrt-lang') ?? null;
    } catch {
        /* private mode */
    }
    if (isLangCode(saved)) return saved;
    if (typeof __HRT_BUILD_TARGET__ !== 'undefined' && __HRT_BUILD_TARGET__ === 'mobile') {
        return browserLanguage(nav);
    }
    return saved ? 'en' : 'zh';
}

export function translateLoaded(lang: Lang, key: string): string {
    const own = loadedPacks[lang]?.[key];
    if (own !== undefined) return own;
    for (const alt of LOCALE_FALLBACK[lang] ?? LOCALE_FALLBACK.zh) {
        const value = loadedPacks[alt]?.[key];
        if (value !== undefined) return value;
    }
    return key;
}
