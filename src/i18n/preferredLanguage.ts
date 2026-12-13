import { isLangCode, type Lang } from './languages';

// These are Android's picker tags, not the Intl formatting locales. Cantonese
// needs its own language tag even though the app formats dates with zh-HK.
export const ANDROID_LOCALES: Record<Lang, string> = {
    zh: 'zh-CN',
    'zh-TW': 'zh-TW',
    yue: 'yue-Hant-HK',
    en: 'en',
    de: 'de',
    ja: 'ja',
    ko: 'ko',
    tr: 'tr',
    ru: 'ru',
    uk: 'uk',
};

/** Match in the user's order, ignoring extensions such as calendar preferences. */
export function matchLanguage(tags: readonly string[]): Lang | undefined {
    for (const tag of tags) {
        const [language, second, third] = tag.toLowerCase().split('-', 3);
        if (language === 'zh') {
            if (second === 'yue') return 'yue';
            if (second === 'hant') return 'zh-TW';
            if (second === 'hans') return 'zh';
            const region = second?.length === 4 ? third : second;
            return ['tw', 'hk', 'mo'].includes(region) ? 'zh-TW' : 'zh';
        }
        if (isLangCode(language)) return language;
    }
}

export const preferredLanguage = (tags: readonly string[]): Lang => matchLanguage(tags) ?? 'en';

/** Used before the Android locale service is available, including startup errors. */
export function browserLanguage({ languages, language }: Partial<Pick<Navigator, 'languages' | 'language'>>): Lang {
    return preferredLanguage(languages?.length ? languages : [language ?? '']);
}
