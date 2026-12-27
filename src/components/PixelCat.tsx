import React, { Suspense, lazy } from 'react';
import { usePixelCats, CatState } from '../contexts/PixelCatContext';
import CatPlaceholder from './CatPlaceholder';
import ErrorBoundary from './ErrorBoundary';
import type { CatPose } from './CompanionCatArt';

export type { CatPose };

// Plain React.lazy rather than lazyWithRetry: decorative art must never force a
// full-page reload or consume the shared hrt-chunk-reload budget for route chunks.
const CompanionCatArt = lazy(() => import('./CompanionCatArt'));

interface PixelCatProps {
    pose?: CatPose;
    /** Rendered width in px. Height follows the CAT_VIEW_W:CAT_VIEW_H viewBox. */
    size?: number;
    className?: string;
    /**
     * Show a specific state instead of whatever the clock says. Only the
     * developer-mode gallery passes this — everywhere else the time of day is
     * the point, and pinning it would be a lie about what the cat is doing.
     */
    state?: CatState;
    /** Ignore the "show companion cats" preference. The gallery is about the art. */
    force?: boolean;
}

const PixelCat: React.FC<PixelCatProps> = ({ pose = 'donut', size = 150, className = '', state, force = false }) => {
    const { showCats, catStyle, catState } = usePixelCats();
    if (!showCats && !force) return null;

    const placeholder = <CatPlaceholder size={size} className={className} />;
    return (
        <ErrorBoundary fallback={placeholder}>
            <Suspense fallback={placeholder}>
                <CompanionCatArt
                    pose={pose}
                    state={state ?? catState}
                    style={catStyle}
                    size={size}
                    className={className}
                />
            </Suspense>
        </ErrorBoundary>
    );
};

export default PixelCat;
