import React, { Suspense } from 'react';
import { usePixelCats, CatState } from '../contexts/PixelCatContext';
import { CAT_VIEW_H, CAT_VIEW_W } from '../utils/catSchedule';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import type { CatPose } from './CompanionCatArt';

export type { CatPose };

const CompanionCatArt = lazyWithRetry(() => import('./CompanionCatArt'), 'CompanionCatArt');

/** Isolates decorative cat chunk failures so they degrade to null instead of crashing the app. */
export class CatArtBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
    state = { failed: false };

    static getDerivedStateFromError(): { failed: boolean } {
        return { failed: true };
    }

    render() {
        return this.state.failed ? null : this.props.children;
    }
}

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

    const height = Math.round((size * CAT_VIEW_H) / CAT_VIEW_W);
    return (
        <CatArtBoundary>
            <Suspense
                fallback={
                    <svg
                        viewBox={`0 0 ${CAT_VIEW_W} ${CAT_VIEW_H}`}
                        width={size}
                        height={height}
                        aria-hidden="true"
                        focusable="false"
                        className={`shrink-0 ${className}`}
                    />
                }
            >
                <CompanionCatArt
                    pose={pose}
                    state={state ?? catState}
                    style={catStyle}
                    size={size}
                    className={className}
                />
            </Suspense>
        </CatArtBoundary>
    );
};

export default PixelCat;
