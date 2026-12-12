import React from 'react';
import { useTranslation } from '../contexts/LanguageContext';
import type { LabMarker } from '../domain/labMarkers';
import type { LabResult } from '../domain/types';
import { buildDomain } from '../reports/chartScale';
import { formatTickNumber, measurementLabel } from '../reports/labels';
import { createDayLabelFormatter } from '../utils/helpers';
import { measuredSeries } from '../utils/labSeries';

/** Measurements only. The list below gives the exact values, units and times. */
export function LabTrend({ marker, labs }: { marker: LabMarker; labs: LabResult[] }) {
    const { t, lang } = useTranslation();
    const series = React.useMemo(() => measuredSeries(labs, marker), [labs, marker]);
    const date = createDayLabelFormatter(lang);
    return series.map(({ unit, points, omittedPoints }) => {
        if (points.length < 2 || omittedPoints) return null;
        const start = points[0].timeH;
        const end = points[points.length - 1].timeH;
        if (!(end > start) || !Number.isFinite(end - start)) return null;
        let low = Infinity;
        let high = -Infinity;
        for (const point of points) {
            low = Math.min(low, point.value);
            high = Math.max(high, point.value);
        }
        const domain = buildDomain(low, high);
        if (!domain) return null;
        const [bottom, top] = domain;
        if (formatTickNumber(lang, top) === formatTickNumber(lang, bottom)) return null;
        return (
            <figure key={unit} className="pb-4 pt-2 text-xs tabular-nums text-[var(--text-muted)]">
                <figcaption className="mb-3 text-sm font-medium text-[var(--text)] [overflow-wrap:anywhere]">
                    {measurementLabel(marker, t)} ({unit})
                </figcaption>
                <div className="flex items-stretch gap-2" aria-hidden="true">
                    <div className="flex max-w-[40%] flex-col justify-between text-end [overflow-wrap:anywhere]">
                        <span>{formatTickNumber(lang, top)}</span>
                        <span>{formatTickNumber(lang, bottom)}</span>
                    </div>
                    <svg className="h-28 min-w-0 flex-1 text-[var(--chart-lab)]" width="100%">
                        {[6, 50, 94].map(y => (
                            <line key={y} x1="0" x2="100%" y1={y + '%'} y2={y + '%'} stroke="var(--border)" />
                        ))}
                        {points.map(({ timeH, value }, i) => (
                            <circle
                                key={i}
                                cx={2 + 96 * ((timeH - start) / (end - start)) + '%'}
                                cy={6 + 88 * ((top - value) / (top - bottom)) + '%'}
                                r="3.5"
                                fill="currentColor"
                            />
                        ))}
                    </svg>
                </div>
                <div className="mt-1 flex flex-wrap justify-between gap-2">
                    <span>{date(new Date(start * 3600000))}</span>
                    <span>{date(new Date(end * 3600000))}</span>
                </div>
            </figure>
        );
    });
}
