import React from 'react';
import { CAT_VIEW_H, CAT_VIEW_W } from '../utils/catSchedule';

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

export default CatPlaceholder;
