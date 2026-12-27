import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import CompanionCatArt, { type CatPose } from '../src/components/CompanionCatArt';
import CatPlaceholder from '../src/components/CatPlaceholder';
import ErrorBoundary from '../src/components/ErrorBoundary';
import { CAT_STATE_WINDOWS, catStateForHour, type CatState, type CatStyle } from '../src/utils/catSchedule';
import { TRANSLATIONS } from '../src/i18n/translations';

const ALL_STATES: CatState[] = [
    'waking',
    'alert',
    'playing',
    'napping',
    'grooming',
    'waiting',
    'eating',
    'winding',
    'asleep',
];
const ALL_POSES: CatPose[] = ['donut', 'loaf'];
const ALL_STYLES: CatStyle[] = ['flag', 'blue', 'pink', 'ink'];
const LOCALES = ['zh', 'zh-TW', 'yue', 'en', 'de', 'ja', 'ko', 'tr', 'ru', 'uk'] as const;

describe('hand-drawn companion cats', () => {
    it('covers all 24 hours across CAT_STATE_WINDOWS with no gaps', () => {
        const seen = new Set<CatState>();
        for (let h = 0; h < 24; h++) {
            seen.add(catStateForHour(h));
        }
        expect([...seen].sort()).toEqual([...ALL_STATES].sort());
        expect(CAT_STATE_WINDOWS).toHaveLength(ALL_STATES.length);
    });

    it('renders every pose, daily state, and color style cleanly with unique clipPath IDs', () => {
        for (const pose of ALL_POSES) {
            for (const state of ALL_STATES) {
                for (const style of ALL_STYLES) {
                    const html = renderToStaticMarkup(
                        React.createElement(CompanionCatArt, {
                            pose,
                            state,
                            style,
                            size: 132,
                            className: '',
                        }),
                    );
                    expect(html).toContain('viewBox="0 0 104 68"');
                    expect(html).toContain('aria-hidden="true"');
                    if (style === 'flag') {
                        expect(html).toContain('<clipPath id="cat-');
                    } else {
                        expect(html).not.toContain('<clipPath');
                    }
                }
            }
        }

        // Two simultaneous flag cats must never collide on clipPath IDs
        const pairHtml = renderToStaticMarkup(
            React.createElement(
                React.Fragment,
                null,
                React.createElement(CompanionCatArt, {
                    pose: 'donut',
                    state: 'alert',
                    style: 'flag',
                    size: 44,
                    className: '',
                }),
                React.createElement(CompanionCatArt, {
                    pose: 'loaf',
                    state: 'alert',
                    style: 'flag',
                    size: 44,
                    className: '',
                }),
            ),
        );
        const ids = [...pairHtml.matchAll(/<clipPath id="([^"]+)"/g)].map(m => m[1]);
        expect(ids).toHaveLength(2);
        expect(ids[0]).not.toBe(ids[1]);
    });

    it('ships companion cat labels and the theme swatch in all 10 locales', () => {
        const requiredKeys = [
            'settings.pixel_cats',
            'settings.pixel_cats_desc',
            'settings.cat_style',
            'settings.cat_style.flag',
            'settings.cat_style.blue',
            'settings.cat_style.pink',
            'settings.cat_style.ink',
            'settings.cat_states',
            'settings.cat_states_desc',
            'settings.cat_states_now',
            'cat.pose.donut',
            'cat.pose.loaf',
            ...ALL_STATES.map(s => `cat.state.${s}`),
        ];

        for (const locale of LOCALES) {
            const pack = TRANSLATIONS[locale] as Record<string, string>;
            for (const key of requiredKeys) {
                expect(pack[key], `${locale}.${key}`).toBeTruthy();
            }
        }
    });

    it('gates companion cat animations behind prefers-reduced-motion: no-preference and provides forced-colors tokens', () => {
        const motionCss = readFileSync(resolve(process.cwd(), 'src/styles/motion.css'), 'utf8');
        expect(motionCss).toContain('@media (prefers-reduced-motion: no-preference)');
        expect(motionCss).toContain('.cat-blink');
        expect(motionCss).toContain('.cat-tail-sway');
        expect(motionCss).not.toContain('.px-blink');

        const tokensCss = readFileSync(resolve(process.cwd(), 'src/styles/oyama-tokens.css'), 'utf8');
        expect(tokensCss).toContain('--cat-ink:');
        expect(tokensCss).toContain('--cat-theme-ink:');
        expect(tokensCss).toContain('--cat-theme-quilt:');
        expect(tokensCss).toContain('--cat-theme-quilt-fold:');
        expect(tokensCss).toContain('@media (forced-colors: active)');
        expect(tokensCss).not.toContain('--pixel-blue:');
        expect(tokensCss).not.toContain('--cat-white-shade:');
    });

    it('renders CatPlaceholder with identical SVG geometry and responsive classes as CompanionCatArt', () => {
        const responsiveClass = 'short:h-auto short:w-36';
        const placeholderHtml = renderToStaticMarkup(
            React.createElement(CatPlaceholder, { size: 184, className: responsiveClass }),
        );
        const artHtml = renderToStaticMarkup(
            React.createElement(CompanionCatArt, {
                pose: 'donut',
                state: 'alert',
                style: 'flag',
                size: 184,
                className: responsiveClass,
            }),
        );

        const attr = (html: string, name: string) => html.match(new RegExp(`${name}="([^"]+)"`))?.[1];
        expect(attr(placeholderHtml, 'viewBox')).toBe(attr(artHtml, 'viewBox'));
        expect(attr(placeholderHtml, 'width')).toBe(attr(artHtml, 'width'));
        expect(attr(placeholderHtml, 'height')).toBe(attr(artHtml, 'height'));
        expect(attr(placeholderHtml, 'aria-hidden')).toBe('true');
        expect(placeholderHtml).toContain(responsiveClass);
        expect(placeholderHtml).not.toContain('style=');
    });

    it('preserves explicit ErrorBoundary fallbacks including null and CatPlaceholder', () => {
        const placeholder = React.createElement(CatPlaceholder, { size: 44 });
        const withPlaceholder = new ErrorBoundary({ fallback: placeholder, children: null });
        withPlaceholder.state = ErrorBoundary.getDerivedStateFromError(new Error('chunk failed'));
        expect(withPlaceholder.render()).toBe(placeholder);

        const withNull = new ErrorBoundary({ fallback: null, children: null });
        withNull.state = ErrorBoundary.getDerivedStateFromError(new Error('chunk failed'));
        expect(withNull.render()).toBeNull();
    });
});
