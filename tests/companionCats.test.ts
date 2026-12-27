import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import CompanionCatArt, { type CatPose } from '../src/components/CompanionCatArt';
import CompanionCatView, { CatPlaceholder, loadCompanionCatArt } from '../src/components/CompanionCatView';
import PixelCat from '../src/components/PixelCat';
import ErrorBoundary from '../src/components/ErrorBoundary';
import { CAT_STATE_WINDOWS, catStateForHour, type CatState, type CatStyle } from '../src/utils/catSchedule';
import { TRANSLATIONS } from '../src/i18n/translations';

const mockCatContext = vi.hoisted(() => ({
    showCats: true,
    catStyle: 'flag' as CatStyle,
    catState: 'alert' as CatState,
}));

vi.mock('../src/contexts/PixelCatContext', () => ({
    usePixelCats: () => ({
        showCats: mockCatContext.showCats,
        setShowCats: () => {},
        catStyle: mockCatContext.catStyle,
        setCatStyle: () => {},
        catState: mockCatContext.catState,
    }),
}));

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
        const noPrefMatches = [
            ...motionCss.matchAll(/@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{([\s\S]*?)\n\}/g),
        ];
        const catMotionBlock = noPrefMatches.map(m => m[1]).find(block => block.includes('.cat-blink'));
        expect(
            catMotionBlock,
            'companion cat animations must be inside @media (prefers-reduced-motion: no-preference)',
        ).toBeTruthy();
        expect(catMotionBlock).toContain('.cat-tail-sway');
        expect(catMotionBlock).toContain('.cat-breathe');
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

        const attr = (html: string, name: string): string => {
            const match = html.match(new RegExp(`${name}="([^"]+)"`));
            if (!match) throw new Error(`Missing expected attribute "${name}" in: ${html}`);
            return match[1];
        };
        expect(attr(placeholderHtml, 'viewBox')).toBe('0 0 104 68');
        expect(attr(placeholderHtml, 'width')).toBe('184');
        expect(attr(placeholderHtml, 'height')).toBe('120');
        expect(attr(placeholderHtml, 'viewBox')).toBe(attr(artHtml, 'viewBox'));
        expect(attr(placeholderHtml, 'width')).toBe(attr(artHtml, 'width'));
        expect(attr(placeholderHtml, 'height')).toBe(attr(artHtml, 'height'));
        expect(attr(placeholderHtml, 'aria-hidden')).toBe('true');
        expect(placeholderHtml).toContain(responsiveClass);
        expect(placeholderHtml).not.toContain('style=');
    });

    it('wraps lazy companion art in ErrorBoundary and Suspense with matching CatPlaceholder geometry', async () => {
        expect((await loadCompanionCatArt()).default).toBe(CompanionCatArt);

        const tree = CompanionCatView({
            pose: 'loaf',
            state: 'asleep',
            style: 'ink',
            size: 44,
            className: 'custom-cat',
        });
        expect(tree.type).toBe(ErrorBoundary);

        const boundaryFallback = tree.props.fallback as React.ReactElement<{ size: number; className: string }>;
        expect(boundaryFallback.type).toBe(CatPlaceholder);
        expect(boundaryFallback.props).toEqual({ size: 44, className: 'custom-cat' });

        const suspense = tree.props.children as React.ReactElement<{
            fallback: React.ReactElement;
            children: React.ReactElement<{
                pose: CatPose;
                state: CatState;
                style: CatStyle;
                size: number;
                className: string;
            }>;
        }>;
        expect(suspense.type).toBe(React.Suspense);
        expect(suspense.props.fallback).toBe(boundaryFallback);
        expect((suspense.props.children.type as { $$typeof?: symbol }).$$typeof).toBe(Symbol.for('react.lazy'));
        expect(suspense.props.children.props).toEqual({
            pose: 'loaf',
            state: 'asleep',
            style: 'ink',
            size: 44,
            className: 'custom-cat',
        });

        const withPlaceholder = new ErrorBoundary({ fallback: boundaryFallback, children: null });
        withPlaceholder.state = ErrorBoundary.getDerivedStateFromError(new Error('chunk failed'));
        expect(withPlaceholder.render()).toBe(boundaryFallback);

        const withNull = new ErrorBoundary({ fallback: null, children: null });
        withNull.state = ErrorBoundary.getDerivedStateFromError(new Error('chunk failed'));
        expect(withNull.render()).toBeNull();
    });

    it('gates PixelCat rendering on showCats unless force is set and forwards context state/style', () => {
        const assertElement = (node: React.ReactNode): React.ReactElement => {
            if (!React.isValidElement(node)) {
                throw new Error(`Expected React element, got: ${String(node)}`);
            }
            return node;
        };

        mockCatContext.showCats = false;
        mockCatContext.catStyle = 'ink';
        mockCatContext.catState = 'winding';

        const hidden = PixelCat({ pose: 'donut', size: 44 });
        expect(hidden).toBeNull();

        const forced = assertElement(
            PixelCat({
                pose: 'loaf',
                size: 132,
                state: 'napping',
                className: 'max-w-full h-auto',
                force: true,
            }),
        );
        expect(forced.type).toBe(CompanionCatView);
        expect(forced.props).toEqual({
            pose: 'loaf',
            state: 'napping',
            style: 'ink',
            size: 132,
            className: 'max-w-full h-auto',
        });

        mockCatContext.showCats = true;
        const visible = assertElement(PixelCat({ size: 68 }));
        expect(visible.type).toBe(CompanionCatView);
        expect(visible.props).toEqual({
            pose: 'donut',
            state: 'winding',
            style: 'ink',
            size: 68,
            className: '',
        });
    });
});
