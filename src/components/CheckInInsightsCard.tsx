import React, { useId, useMemo, useState } from 'react';
import type { DoseEvent, HRTMode } from '../domain/types';
import { ChevronDown, Icon } from './icons';
import { MOOD_META, type DailyCheckIn, type MoodLevel } from '../utils/checkIns';
import { computeCheckInInsights, formatInsightTagLabel } from '../utils/checkInInsights';
import type { PlanItem } from '../utils/plan';
import { fill } from '../utils/regimenText';
import { inertWhen } from '../utils/inert';
import { triggerHaptic } from '../platform/haptics';

interface CheckInInsightsCardProps {
    checkIns: readonly DailyCheckIn[];
    events: readonly DoseEvent[];
    plan: readonly PlanItem[];
    mode: HRTMode;
    nowMs: number;
    defaultOpen?: boolean;
    wrapperClassName?: string;
    t: (key: string) => string;
}

const MOOD_BAR_STYLE: Record<MoodLevel, { height: string; opacity: number }> = {
    1: { height: '24%', opacity: 0.45 },
    2: { height: '42%', opacity: 0.6 },
    3: { height: '60%', opacity: 0.75 },
    4: { height: '80%', opacity: 0.9 },
    5: { height: '100%', opacity: 1 },
};

const CheckInInsightsCard: React.FC<CheckInInsightsCardProps> = ({
    checkIns,
    events,
    plan,
    mode,
    nowMs,
    defaultOpen = false,
    wrapperClassName,
    t,
}) => {
    const [open, setOpen] = useState(defaultOpen);
    const panelId = useId();

    const insights = useMemo(
        () => computeCheckInInsights(checkIns, events, plan, mode, nowMs),
        [checkIns, events, plan, mode, nowMs],
    );

    if (!insights) return null;

    const headerGlyph = insights.ready ? MOOD_META[insights.dominantMood].glyph : 'cat-good';
    const headerSummary = insights.ready
        ? fill(t('checkInInsights.summary'), {
              count: insights.count,
              mood: t(MOOD_META[insights.dominantMood].labelKey),
          })
        : fill(t('checkInInsights.progress_short'), {
              count: insights.count,
              required: insights.required,
          });

    const toggle = () => {
        triggerHaptic('select');
        setOpen(prev => !prev);
    };

    const cycle = insights.ready ? insights.cycleComparison : null;
    const cycleHeadline = cycle
        ? t(
              cycle.trend === 'lower_near_trough'
                  ? 'checkInInsights.cycle_lower'
                  : cycle.trend === 'higher_near_trough'
                    ? 'checkInInsights.cycle_higher'
                    : 'checkInInsights.cycle_steady',
          )
        : null;

    const card = (
        <section className="glass-lens px-4 py-1" aria-label={t('checkInInsights.title')}>
            <button
                type="button"
                onClick={toggle}
                aria-expanded={open}
                aria-controls={panelId}
                className="w-full min-h-12 flex items-center gap-3 py-3 text-start cursor-pointer"
            >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--accent-subtle)] text-[var(--accent-ink)]">
                    <Icon name={headerGlyph} size={20} />
                </span>
                <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium text-[var(--text)]">{t('checkInInsights.title')}</span>
                    <span className="block text-xs text-[var(--text-muted)] mt-0.5 truncate">{headerSummary}</span>
                </span>
                <ChevronDown
                    size={16}
                    className={`chev text-[var(--text-muted)] shrink-0 ${open ? 'rotate-180' : ''}`}
                />
            </button>

            <div id={panelId} className="disclosure" data-open={open} {...inertWhen(!open)}>
                <div className="disclosure-inner">
                    <div className="pb-4 pt-1 space-y-4 border-t-(length:--hairline) border-[var(--border)]">
                        {!insights.ready ? (
                            <div className="pt-2 space-y-2.5">
                                <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                                    {fill(t('checkInInsights.need_more'), {
                                        remaining: insights.required - insights.count,
                                        required: insights.required,
                                    })}
                                </p>
                                <div className="supply-bar-track" aria-hidden="true">
                                    <div
                                        className="supply-bar-fill"
                                        style={{
                                            width: `${Math.round((insights.count / insights.required) * 100)}%`,
                                        }}
                                    />
                                </div>
                            </div>
                        ) : (
                            <>
                                {/* 30-day rhythm strip */}
                                <div className="pt-2">
                                    <div className="flex items-baseline justify-between gap-2 mb-2">
                                        <p className="text-xs font-medium text-[var(--text)]">
                                            {t('checkInInsights.rhythm_title')}
                                        </p>
                                        <span className="text-xs tabular-nums text-[var(--text-muted)]">
                                            {fill(t('checkInInsights.logged_days'), {
                                                count: insights.count,
                                                days: insights.windowDays,
                                            })}
                                        </span>
                                    </div>
                                    <div className="flex items-end gap-[3px] h-9 px-0.5" aria-hidden="true">
                                        {insights.timeline.map(day => (
                                            <span
                                                key={day.date}
                                                className={`flex-1 rounded-full ${
                                                    day.mood !== null
                                                        ? 'bg-[var(--accent)]'
                                                        : 'h-1.5 bg-[var(--border-strong)] opacity-45'
                                                }`}
                                                style={day.mood !== null ? MOOD_BAR_STYLE[day.mood] : undefined}
                                            />
                                        ))}
                                    </div>
                                </div>

                                {/* Mood distribution */}
                                <div>
                                    <p className="text-xs font-medium text-[var(--text)] mb-2">
                                        {t('checkInInsights.distribution_title')}
                                    </p>
                                    <ul className="space-y-1.5">
                                        {insights.distribution.map(row => {
                                            const meta = MOOD_META[row.mood];
                                            const widthPct =
                                                row.count > 0 ? Math.max(8, Math.round(row.share * 100)) : 0;
                                            return (
                                                <li key={row.mood} className="flex items-center gap-2.5 text-xs">
                                                    <span className="inline-flex items-center gap-1.5 w-24 shrink-0 text-[var(--text)]">
                                                        <Icon
                                                            name={meta.glyph}
                                                            size={16}
                                                            className="shrink-0 text-[var(--accent-ink)]"
                                                        />
                                                        <span className="truncate">{t(meta.labelKey)}</span>
                                                    </span>
                                                    <span
                                                        className="flex-1 h-2 rounded-full bg-[var(--surface-hover)] overflow-hidden"
                                                        aria-hidden="true"
                                                    >
                                                        {widthPct > 0 && (
                                                            <span
                                                                className="block h-full rounded-full bg-[var(--accent)]"
                                                                style={{ width: `${widthPct}%` }}
                                                            />
                                                        )}
                                                    </span>
                                                    <span className="w-6 text-end tabular-nums text-[var(--text-muted)] shrink-0">
                                                        {row.count}
                                                    </span>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </div>

                                {/* Frequent tags */}
                                {insights.topTags.length > 0 && (
                                    <div>
                                        <p className="text-xs font-medium text-[var(--text)] mb-2">
                                            {t('checkInInsights.top_tags_title')}
                                        </p>
                                        <ul className="flex flex-wrap gap-1.5">
                                            {insights.topTags.map(stat => (
                                                <li
                                                    key={`${stat.kind}:${stat.tag}`}
                                                    className="inline-flex items-center gap-1.5 rounded-full border-(length:--hairline) border-[var(--border)] bg-[var(--surface-hover)] px-2.5 py-1 text-xs text-[var(--text)]"
                                                >
                                                    <span className="[overflow-wrap:anywhere]">
                                                        {formatInsightTagLabel(stat, t)}
                                                    </span>
                                                    <span className="tabular-nums text-[var(--text-muted)]">
                                                        {stat.count}
                                                    </span>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}

                                {/* Cycle timing observation */}
                                {cycle && cycleHeadline && (
                                    <div className="rounded-[var(--radius-md)] border-(length:--hairline) border-[var(--border)] bg-[var(--accent-subtle)] px-3 py-2.5 space-y-1">
                                        <p className="text-xs font-medium text-[var(--text)]">{cycleHeadline}</p>
                                        <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                                            {fill(t('checkInInsights.cycle_counts'), {
                                                trough: cycle.nearTroughCount,
                                                earlier: cycle.earlierCount,
                                            })}
                                        </p>
                                        {cycle.troughTag && (
                                            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                                                {fill(t('checkInInsights.cycle_tag'), {
                                                    tag: formatInsightTagLabel(cycle.troughTag, t),
                                                })}
                                            </p>
                                        )}
                                    </div>
                                )}

                                <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                                    {t('checkInInsights.local_note')}
                                </p>
                            </>
                        )}
                    </div>
                </div>
            </div>
        </section>
    );

    return wrapperClassName ? <div className={wrapperClassName}>{card}</div> : card;
};

export default CheckInInsightsCard;
