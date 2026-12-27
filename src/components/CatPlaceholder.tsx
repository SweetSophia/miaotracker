import React, { Suspense } from 'react';
import { CAT_VIEW_H, CAT_VIEW_W } from '../utils/catSchedule';
import ErrorBoundary from './ErrorBoundary';

interface CatPlaceholderProps {
    size: number;
    className?: string;
}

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

/**
 * Isolates lazy companion-cat loading and failures behind the same responsive
 * placeholder box so neither loading nor chunk failure causes a layout shift
 * or takes down the app.
 */
export function CatArtSlot({
    size,
    className = '',
    children,
}: {
    size: number;
    className?: string;
    children: React.ReactNode;
}) {
    const placeholder = <CatPlaceholder size={size} className={className} />;
    return (
        <ErrorBoundary fallback={placeholder}>
            <Suspense fallback={placeholder}>{children}</Suspense>
        </ErrorBoundary>
    );
}

export default CatPlaceholder;
