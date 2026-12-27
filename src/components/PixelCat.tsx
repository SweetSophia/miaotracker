import React, { Suspense } from 'react';
import { usePixelCats, CatState } from '../contexts/PixelCatContext';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import type { CatPose } from './CompanionCatArt';

export type { CatPose };

const CAT_VIEW_W = 104;
const CAT_VIEW_H = 68;

const CompanionCatArt = lazyWithRetry(() => import('./CompanionCatArt'), 'CompanionCatArt');

interface PixelCatProps {
    pose?: CatPose;
    /** Rendered width in px. Height follows the 104:68 viewBox. */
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

    const height = Math.round((size * CAT_VIEW_H) / CAT_VIEW_W);
    return (
        <Suspense
            fallback={
                <span
                    aria-hidden="true"
                    className={`inline-block shrink-0 ${className}`}
                    style={{ width: size, height }}
                />
            }
        >
            <CompanionCatArt pose={pose} state={state ?? catState} style={catStyle} size={size} className={className} />
        </Suspense>
    );
};

export default PixelCat;
