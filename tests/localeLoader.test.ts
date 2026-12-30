import { beforeEach, describe, expect, it } from 'vitest';
import { LANG_CODES, type Lang } from '../src/i18n/languages';
import {
    getLoadedPack,
    getLocaleLoaderVersion,
    guessBootstrapLanguage,
    isLocaleReady,
    LOCALE_FALLBACK,
    loadLocalePack,
    preloadLocale,
    preloadTargets,
    resetLocaleLoaderForTest,
    resolveActiveLanguage,
    resolveLanguageChoice,
    subscribeLocaleLoader,
    translateLoaded,
} from '../src/i18n/loader';
import { TRANSLATIONS } from '../src/i18n/translations';

const allKeys = Array.from(new Set(Object.values(TRANSLATIONS).flatMap(pack => Object.keys(pack))));

function legacyTranslate(lang: Lang, key: string): string {
    const own = (TRANSLATIONS[lang] as Record<string, string>)[key];
    if (own !== undefined) return own;
    for (const alt of LOCALE_FALLBACK[lang]) {
        const value = (TRANSLATIONS[alt] as Record<string, string>)[key];
        if (value !== undefined) return value;
    }
    return key;
}

describe('dynamic locale loader', () => {
    beforeEach(() => {
        resetLocaleLoaderForTest();
    });

    it.each(LANG_CODES)('loads %s dynamically with exact parity to TRANSLATIONS', async lang => {
        const pack = await loadLocalePack(lang);
        expect(pack).toEqual(TRANSLATIONS[lang]);
        expect(getLoadedPack(lang)).toBe(pack);
    });

    it('deduplicates concurrent loads and notifies subscribers once', async () => {
        let notifications = 0;
        const unsubscribe = subscribeLocaleLoader(() => {
            notifications += 1;
        });
        const versionBefore = getLocaleLoaderVersion();
        const [first, second] = await Promise.all([loadLocalePack('en'), loadLocalePack('en')]);
        unsubscribe();

        expect(first).toBe(second);
        expect(notifications).toBe(1);
        expect(getLocaleLoaderVersion()).toBe(versionBefore + 1);
    });

    it('keeps base packs complete and terminates every preload chain at a base pack without duplicates', () => {
        for (const base of ['en', 'zh'] as const) {
            const pack = TRANSLATIONS[base] as Record<string, string>;
            const missing = allKeys.filter(key => pack[key] === undefined);
            expect(missing, `${base} missing keys`).toEqual([]);
        }
        for (const lang of LANG_CODES) {
            const chain = preloadTargets(lang);
            expect(chain[0]).toBe(lang);
            expect(['en', 'zh']).toContain(chain[chain.length - 1]);
            expect(new Set(chain).size).toBe(chain.length);
        }
    });

    it.each(LANG_CODES)('preloading %s resolves every translation key identically to full packs', async lang => {
        expect(isLocaleReady(lang)).toBe(false);
        await preloadLocale(lang);
        expect(isLocaleReady(lang)).toBe(true);

        const diffs: string[] = [];
        for (const key of allKeys) {
            const actual = translateLoaded(lang, key);
            const expected = legacyTranslate(lang, key);
            if (actual !== expected) {
                diffs.push(`${key}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
            }
        }
        expect(diffs).toEqual([]);
    });

    it('returns the raw key when no loaded pack contains it', async () => {
        await preloadLocale('en');
        expect(translateLoaded('en', 'nonexistent.key')).toBe('nonexistent.key');
    });

    it('resolves language choice and active language consistently', () => {
        expect(resolveLanguageChoice({ 'hrt-lang': 'de' }, 'en')).toEqual({ choice: 'de', lang: 'de' });
        expect(resolveLanguageChoice({}, 'ja')).toEqual({ choice: 'system', lang: 'ja' });
        expect(resolveLanguageChoice({}, undefined)).toEqual({ choice: 'zh', lang: 'zh' });
        expect(resolveLanguageChoice({ 'hrt-lang': 'invalid' }, undefined)).toEqual({ choice: 'en', lang: 'en' });
        expect(resolveLanguageChoice({ 'hrt-lang': 'invalid' }, 'ko')).toEqual({ choice: 'system', lang: 'ko' });
        expect(resolveActiveLanguage({ 'hrt-lang': 'de' }, 'en')).toBe('de');
        expect(resolveActiveLanguage({}, 'ja')).toBe('ja');
        expect(resolveActiveLanguage({}, undefined)).toBe('zh');
        expect(resolveActiveLanguage({ 'hrt-lang': 'invalid' }, undefined)).toBe('en');
        expect(resolveActiveLanguage({ 'hrt-lang': 'invalid' }, 'ko')).toBe('ko');
    });

    it('guesses bootstrap language safely even if storage throws', () => {
        const memoryStorage = {
            getItem: (key: string) => (key === 'hrt-lang' ? 'zh-TW' : null),
        } as Storage;
        expect(guessBootstrapLanguage(memoryStorage, { language: 'en-US', languages: ['en-US'] })).toBe('zh-TW');

        const throwingStorage = {
            getItem: () => {
                throw new Error('blocked');
            },
        } as unknown as Storage;
        expect(guessBootstrapLanguage(throwingStorage, { language: 'de-DE', languages: ['de-DE'] })).toBe('zh');
    });
});
