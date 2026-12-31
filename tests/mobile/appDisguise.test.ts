import { existsSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LANG_CODES, type Lang } from '../../src/i18n/languages';
import { APP_DISGUISE_COPY } from '../../src/i18n/appDisguiseCopy';
import { TRANSLATIONS } from '../../src/i18n/translations';

const mocks = vi.hoisted(() => ({
    isNativePlatform: vi.fn(() => true),
    getPlatform: vi.fn(() => 'android'),
    isPluginAvailable: vi.fn(() => true),
    getState: vi.fn(async () => ({ disguised: false })),
    setDisguised: vi.fn(async (input: { disguised: boolean }) => ({ disguised: input.disguised })),
    addListener: vi.fn(async () => ({ remove: vi.fn(async () => undefined) })),
}));

vi.mock('@capacitor/core', () => ({
    Capacitor: {
        isNativePlatform: mocks.isNativePlatform,
        getPlatform: mocks.getPlatform,
        isPluginAvailable: mocks.isPluginAvailable,
    },
    registerPlugin: () => ({
        getState: mocks.getState,
        setDisguised: mocks.setDisguised,
    }),
}));

vi.mock('@capacitor/app', () => ({
    App: {
        addListener: mocks.addListener,
    },
}));

import { APP_DISGUISE_PLUGIN, getAndroidAppDisguise } from '../../src/platform/capacitor/appDisguise';

const ANDROID_VALUES_DIR: Record<Lang, string> = {
    en: 'values',
    zh: 'values-zh-rCN',
    'zh-TW': 'values-zh-rTW',
    yue: 'values-b+yue',
    de: 'values-de',
    ja: 'values-ja',
    ko: 'values-ko',
    tr: 'values-tr',
    ru: 'values-ru',
    uk: 'values-uk',
};

describe('Android neutral app icon disguise port', () => {
    beforeEach(() => {
        mocks.isNativePlatform.mockReturnValue(true);
        mocks.getPlatform.mockReturnValue('android');
        mocks.isPluginAvailable.mockReturnValue(true);
        mocks.getState.mockClear();
        mocks.setDisguised.mockClear();
    });

    it('returns the port only on native Android when HrtAppDisguise is registered', async () => {
        const port = getAndroidAppDisguise();
        expect(port).not.toBeNull();
        expect(mocks.isPluginAvailable).toHaveBeenCalledWith(APP_DISGUISE_PLUGIN);
        expect(await port!.getState()).toEqual({ disguised: false });
        expect(await port!.setDisguised({ disguised: true })).toEqual({ disguised: true });

        mocks.isPluginAvailable.mockReturnValue(false);
        expect(getAndroidAppDisguise()).toBeNull();

        mocks.isPluginAvailable.mockReturnValue(true);
        mocks.getPlatform.mockReturnValue('web');
        expect(getAndroidAppDisguise()).toBeNull();

        mocks.getPlatform.mockReturnValue('android');
        mocks.isNativePlatform.mockReturnValue(false);
        expect(getAndroidAppDisguise()).toBeNull();
    });
});

describe('APP_DISGUISE_COPY and Android resource parity', () => {
    const placeholders = (text: string) => [...text.matchAll(/\{[^}]+\}/g)].map(m => m[0]).sort();

    it('defines non-empty copy with matching placeholders and composes into TRANSLATIONS across all 10 locales', () => {
        const enKeys = Object.keys(APP_DISGUISE_COPY.en).sort();
        for (const lang of LANG_CODES) {
            const pack = APP_DISGUISE_COPY[lang] as Record<string, string>;
            const composed = TRANSLATIONS[lang] as Record<string, string>;
            expect(Object.keys(pack).sort(), lang).toEqual(enKeys);
            for (const key of enKeys) {
                expect(pack[key].trim(), `${lang} ${key}`).toBeTruthy();
                expect(composed[key], `composed ${lang} ${key}`).toBe(pack[key]);
                expect(placeholders(pack[key]), `${lang} ${key}`).toEqual(
                    placeholders(APP_DISGUISE_COPY.en[key as keyof typeof APP_DISGUISE_COPY.en]),
                );
            }
        }
    });

    it('keeps Android app_name_discreet resources aligned with disguise.name across all 10 locales', () => {
        for (const lang of LANG_CODES) {
            const xml = readFileSync(`android/app/src/main/res/${ANDROID_VALUES_DIR[lang]}/strings.xml`, 'utf8');
            const match = xml.match(/<string name="app_name_discreet">([^<]+)<\/string>/);
            expect(match?.[1], lang).toBe(APP_DISGUISE_COPY[lang]['disguise.name']);
        }
    });

    function extractManifestElement(manifest: string, tag: 'activity' | 'activity-alias', name: string): string {
        const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const openRe = new RegExp(`<${tag}\\b(?![-\\w])[^>]*android:name="${escapedName}"[^>]*>`, 'g');
        const matches = [...manifest.matchAll(openRe)];
        expect(matches, `${tag} ${name} match count`).toHaveLength(1);
        const openTag = matches[0][0];
        const start = matches[0].index!;
        if (openTag.endsWith('/>')) return openTag;
        const closeTag = `</${tag}>`;
        const closeIdx = manifest.indexOf(closeTag, start + openTag.length);
        expect(closeIdx, `${tag} ${name} closing tag`).toBeGreaterThan(-1);
        const block = manifest.slice(start, closeIdx + closeTag.length);
        expect(block.slice(openTag.length), `${tag} ${name} single element`).not.toContain(`<${tag}`);
        return block;
    }

    it('keeps MainActivity permanently enabled and moves LAUNCHER intent filters onto default and discreet aliases', () => {
        const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
        const mainActivity = extractManifestElement(manifest, 'activity', '.MainActivity');
        expect(mainActivity).toContain('android:exported="true"');
        expect(mainActivity).not.toMatch(/android:enabled\s*=\s*"false"/);
        expect(mainActivity).not.toContain('android.intent.category.LAUNCHER');

        const defaultAlias = extractManifestElement(
            manifest,
            'activity-alias',
            'org.askarys.hrttracker.spike.MainActivityDefault',
        );
        expect(defaultAlias).toContain('android:targetActivity=".MainActivity"');
        expect(defaultAlias).toContain('android:enabled="true"');
        expect(defaultAlias).toContain('android:exported="true"');
        expect(defaultAlias).toContain('android:label="@string/app_name"');
        expect(defaultAlias).toContain('android:icon="@mipmap/ic_launcher"');
        expect(defaultAlias).toContain('android:roundIcon="@mipmap/ic_launcher_round"');
        expect(defaultAlias).toContain('android.intent.action.MAIN');
        expect(defaultAlias).toContain('android.intent.category.LAUNCHER');

        const discreetAlias = extractManifestElement(
            manifest,
            'activity-alias',
            'org.askarys.hrttracker.spike.MainActivityDiscreet',
        );
        expect(discreetAlias).toContain('android:targetActivity=".MainActivity"');
        expect(discreetAlias).toContain('android:enabled="false"');
        expect(discreetAlias).toContain('android:exported="true"');
        expect(discreetAlias).toContain('android:label="@string/app_name_discreet"');
        expect(discreetAlias).toContain('android:icon="@mipmap/ic_launcher_discreet"');
        expect(discreetAlias).toContain('android:roundIcon="@mipmap/ic_launcher_discreet_round"');
        expect(discreetAlias).toContain('android.intent.action.MAIN');
        expect(discreetAlias).toContain('android.intent.category.LAUNCHER');

        // Verify adaptive icon XMLs, vectors, and all legacy density PNGs exist.
        const requiredAssets = [
            'android/app/src/main/res/drawable-v24/ic_launcher_discreet_background.xml',
            'android/app/src/main/res/drawable-v24/ic_launcher_discreet_foreground.xml',
            'android/app/src/main/res/drawable-v24/ic_launcher_discreet_monochrome.xml',
            'android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_discreet.xml',
            'android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_discreet_round.xml',
            ...['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'].flatMap(d => [
                `android/app/src/main/res/mipmap-${d}/ic_launcher_discreet.png`,
                `android/app/src/main/res/mipmap-${d}/ic_launcher_discreet_round.png`,
            ]),
        ];
        for (const asset of requiredAssets) {
            expect(existsSync(asset), asset).toBe(true);
        }
    });
});
