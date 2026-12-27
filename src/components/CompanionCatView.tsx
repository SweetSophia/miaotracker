import React, { Suspense } from 'react';
import { CAT_VIEW_H, CAT_VIEW_W, type CatState, type CatStyle } from '../utils/catSchedule';
import { lazyWithSilentRetry } from '../utils/lazyWithRetry';
import ErrorBoundary from './ErrorBoundary';
import type { CatPose } from './CompanionCatArt';

interface CatPlaceholderProps {
    size: number;
    className?: string;
}

export const loadCompanionCatArt = () => import('./CompanionCatArt');

const LazyCompanionCatArt = lazyWithSilentRetry(loadCompanionCatArt);

/**
 * Empty SVG matching CompanionCatArt's viewBox, width, height, and responsive
 * classes so Suspense loading and error fallback preserve identical layout.
 */
const CatPlaceholder: React.FC<CatPlaceholderProps> = ({ size, className = '' }) => (
    <svg
        viewBox={`0 0 ${CAT_VIEW_W} ${CAT_VIEW_H}`}
        width={size}
        height={Math.round((size * CAT_VIEW_H) / CAT_VIEW_W)}
        aria-hidden="true"
        focusable="false"
        className={`shrink-0 ${className}`.trim()}
    />
);

export interface CompanionCatViewProps {
    pose: CatPose;
    state: CatState;
    style: CatStyle;
    size: number;
    className?: string;
}

/**
 * Context-free lazy companion-cat renderer: shares one `size` and `className`
 * between the responsive SVG placeholder and the lazy art chunk, isolating
 * load/render errors behind ErrorBoundary without triggering a page reload.
 */
export function CompanionCatView({ pose, state, style, size, className = '' }: CompanionCatViewProps) {
    const placeholder = <CatPlaceholder size={size} className={className} />;
    return (
        <ErrorBoundary fallback={placeholder}>
            <Suspense fallback={placeholder}>
                <LazyCompanionCatArt pose={pose} state={state} style={style} size={size} className={className} />
            </Suspense>
        </ErrorBoundary>
    );
}

export default CatPlaceholder;
