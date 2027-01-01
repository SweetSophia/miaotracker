import type { DoseEvent, HRTMode } from '../domain/types';
import {
    MOOD_LEVELS,
    isValidCivilDate,
    localCivilDate,
    type BuiltInCheckInTag,
    type DailyCheckIn,
    type MoodLevel,
} from './checkIns';
import { getLabTroughContextForTime, type LabHormone } from './labTiming';
import type { PlanItem } from './plan';

export const INSIGHTS_WINDOW_DAYS = 30;
export const MIN_INSIGHTS_CHECK_INS = 7;
export const MIN_CYCLE_BUCKET_CHECK_INS = 2;
const MIN_MULTI_DAY_CYCLE_H = 36;
const CYCLE_DELTA_THRESHOLD = 0.4;
const MAX_TOP_TAGS = 5;

export interface MoodCountRow {
    mood: MoodLevel;
    count: number;
    share: number;
}

export interface TimelineDay {
    date: string;
    mood: MoodLevel | null;
}

export interface InsightTagStat {
    kind: 'builtin' | 'custom';
    /** Built-in tag id or normalized display label for a custom tag. */
    tag: string;
    count: number;
    share: number;
}

export type CycleMoodTrend = 'lower_near_trough' | 'higher_near_trough' | 'steady';

export interface CycleComparisonInsight {
    nearTroughCount: number;
    earlierCount: number;
    nearTroughAvg: number;
    earlierAvg: number;
    delta: number;
    trend: CycleMoodTrend;
    troughTag: InsightTagStat | null;
}

export interface InsufficientCheckInInsights {
    ready: false;
    count: number;
    required: number;
    windowDays: number;
}

export interface ReadyCheckInInsights {
    ready: true;
    count: number;
    required: number;
    windowDays: number;
    averageMood: number;
    dominantMood: MoodLevel;
    distribution: MoodCountRow[];
    timeline: TimelineDay[];
    topTags: InsightTagStat[];
    cycleComparison: CycleComparisonInsight | null;
}

export type CheckInInsights = InsufficientCheckInInsights | ReadyCheckInInsights;

function shiftCivilDate(civilDate: string, deltaDays: number): string {
    const year = Number(civilDate.slice(0, 4));
    const month = Number(civilDate.slice(5, 7));
    const day = Number(civilDate.slice(8, 10));
    const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays));
    return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
}

function roundTenth(value: number): number {
    return Math.round(value * 10) / 10;
}

function entryTags(entry: DailyCheckIn): { key: string; kind: 'builtin' | 'custom'; tag: string }[] {
    const out: { key: string; kind: 'builtin' | 'custom'; tag: string }[] = [];
    const seen = new Set<string>();
    for (const tag of entry.tags) {
        const key = `builtin:${tag}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key, kind: 'builtin', tag });
    }
    for (const raw of entry.customTags ?? []) {
        const trimmed = raw.trim();
        if (!trimmed) continue;
        const key = `custom:${trimmed.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key, kind: 'custom', tag: trimmed });
    }
    return out;
}

function computeTopTags(entries: readonly DailyCheckIn[], limit: number): InsightTagStat[] {
    const counts = new Map<string, { kind: 'builtin' | 'custom'; tag: string; count: number }>();
    for (const entry of entries) {
        for (const item of entryTags(entry)) {
            const prev = counts.get(item.key);
            if (prev) {
                prev.count += 1;
                prev.tag = item.tag;
            } else {
                counts.set(item.key, { kind: item.kind, tag: item.tag, count: 1 });
            }
        }
    }
    const total = entries.length;
    return [...counts.values()]
        .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
        .slice(0, limit)
        .map(item => ({
            kind: item.kind,
            tag: item.tag,
            count: item.count,
            share: total > 0 ? item.count / total : 0,
        }));
}

function findTroughTag(nearTrough: readonly DailyCheckIn[], earlier: readonly DailyCheckIn[]): InsightTagStat | null {
    const troughCounts = new Map<string, { kind: 'builtin' | 'custom'; tag: string; count: number }>();
    const earlierCounts = new Map<string, number>();

    for (const entry of nearTrough) {
        for (const item of entryTags(entry)) {
            const prev = troughCounts.get(item.key);
            if (prev) {
                prev.count += 1;
                prev.tag = item.tag;
            } else {
                troughCounts.set(item.key, { kind: item.kind, tag: item.tag, count: 1 });
            }
        }
    }
    for (const entry of earlier) {
        for (const item of entryTags(entry)) {
            earlierCounts.set(item.key, (earlierCounts.get(item.key) ?? 0) + 1);
        }
    }

    let best: { stat: InsightTagStat; lift: number } | null = null;
    for (const [key, item] of troughCounts.entries()) {
        if (item.count < MIN_CYCLE_BUCKET_CHECK_INS) continue;
        const troughShare = item.count / nearTrough.length;
        const earlierShare = (earlierCounts.get(key) ?? 0) / earlier.length;
        const lift = troughShare - earlierShare;
        if (troughShare < 0.4 || lift < 0.15) continue;
        const stat: InsightTagStat = {
            kind: item.kind,
            tag: item.tag,
            count: item.count,
            share: troughShare,
        };
        // The card calls this the tag noted most often near the next dose, so among the tags
        // that clear the coverage and lift gates the trough count decides, and lift breaks ties.
        if (
            !best ||
            stat.count > best.stat.count ||
            (stat.count === best.stat.count &&
                (lift > best.lift + 1e-9 || (Math.abs(lift - best.lift) <= 1e-9 && stat.tag < best.stat.tag)))
        ) {
            best = { stat, lift };
        }
    }
    return best?.stat ?? null;
}

function computeCycleComparison(
    entries: readonly DailyCheckIn[],
    events: readonly DoseEvent[],
    plan: readonly PlanItem[],
    hormone: LabHormone,
): CycleComparisonInsight | null {
    if (!events.length) return null;
    // Keep cycle comparisons within a single route and ester so switching regimens
    // mid-month never pools trough days of one regimen against mid-cycle days of another.
    const byRegimen = new Map<string, { nearTrough: DailyCheckIn[]; earlier: DailyCheckIn[]; latestDate: string }>();

    for (const entry of entries) {
        const ctx = getLabTroughContextForTime(entry.timeH, hormone, events, plan);
        if (!ctx || ctx.phase === null || ctx.intervalH === null || ctx.intervalH < MIN_MULTI_DAY_CYCLE_H) continue;
        const regimenKey = `${ctx.event.route}|${ctx.event.ester}`;
        let group = byRegimen.get(regimenKey);
        if (!group) {
            group = { nearTrough: [], earlier: [], latestDate: entry.date };
            byRegimen.set(regimenKey, group);
        }
        if (entry.date > group.latestDate) group.latestDate = entry.date;
        if (ctx.phase === 'near_trough') group.nearTrough.push(entry);
        else group.earlier.push(entry);
    }

    const eligible = [...byRegimen.values()]
        .filter(
            group =>
                group.nearTrough.length >= MIN_CYCLE_BUCKET_CHECK_INS &&
                group.earlier.length >= MIN_CYCLE_BUCKET_CHECK_INS,
        )
        .sort(
            (a, b) =>
                b.latestDate.localeCompare(a.latestDate) ||
                b.nearTrough.length + b.earlier.length - (a.nearTrough.length + a.earlier.length),
        );

    const chosen = eligible[0];
    if (!chosen) return null;
    const { nearTrough, earlier } = chosen;

    const rawNearTroughAvg = nearTrough.reduce((sum, item) => sum + item.mood, 0) / nearTrough.length;
    const rawEarlierAvg = earlier.reduce((sum, item) => sum + item.mood, 0) / earlier.length;
    const rawDelta = rawNearTroughAvg - rawEarlierAvg;
    const trend: CycleMoodTrend =
        rawDelta <= -CYCLE_DELTA_THRESHOLD
            ? 'lower_near_trough'
            : rawDelta >= CYCLE_DELTA_THRESHOLD
              ? 'higher_near_trough'
              : 'steady';

    return {
        nearTroughCount: nearTrough.length,
        earlierCount: earlier.length,
        nearTroughAvg: roundTenth(rawNearTroughAvg),
        earlierAvg: roundTenth(rawEarlierAvg),
        delta: roundTenth(rawDelta),
        trend,
        troughTag: findTroughTag(nearTrough, earlier),
    };
}

/**
 * Local-only 30-day mood and symptom summary linked to hormone dosing phases.
 * Returns null when there are no check-ins in the trailing 30 civil days, and
 * gates full pattern output behind MIN_INSIGHTS_CHECK_INS so small samples do
 * not mislead.
 */
export function computeCheckInInsights(
    checkIns: readonly DailyCheckIn[],
    events: readonly DoseEvent[],
    plan: readonly PlanItem[],
    mode: HRTMode,
    nowMs: number,
): CheckInInsights | null {
    if (!Number.isFinite(nowMs) || checkIns.length === 0) return null;

    const today = localCivilDate(nowMs);
    const earliest = shiftCivilDate(today, -(INSIGHTS_WINDOW_DAYS - 1));

    const byDate = new Map<string, DailyCheckIn>();
    for (const entry of checkIns) {
        if (!isValidCivilDate(entry.date)) continue;
        if (entry.date < earliest || entry.date > today) continue;
        const prev = byDate.get(entry.date);
        if (!prev || (entry.updatedAt ?? 0) >= (prev.updatedAt ?? 0)) {
            byDate.set(entry.date, entry);
        }
    }

    const recent = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    if (recent.length === 0) return null;

    if (recent.length < MIN_INSIGHTS_CHECK_INS) {
        return {
            ready: false,
            count: recent.length,
            required: MIN_INSIGHTS_CHECK_INS,
            windowDays: INSIGHTS_WINDOW_DAYS,
        };
    }

    const moodTotals = new Map<MoodLevel, number>();
    let sum = 0;
    for (const entry of recent) {
        sum += entry.mood;
        moodTotals.set(entry.mood, (moodTotals.get(entry.mood) ?? 0) + 1);
    }
    const rawAvg = sum / recent.length;

    const distribution: MoodCountRow[] = [...MOOD_LEVELS].reverse().map(mood => {
        const count = moodTotals.get(mood) ?? 0;
        return { mood, count, share: count / recent.length };
    });

    let dominantMood: MoodLevel = 3;
    let bestCount = -1;
    for (const row of distribution) {
        if (
            row.count > bestCount ||
            (row.count === bestCount && Math.abs(row.mood - rawAvg) < Math.abs(dominantMood - rawAvg))
        ) {
            bestCount = row.count;
            dominantMood = row.mood;
        }
    }

    const timeline: TimelineDay[] = [];
    for (let i = 0; i < INSIGHTS_WINDOW_DAYS; i++) {
        const date = shiftCivilDate(earliest, i);
        timeline.push({ date, mood: byDate.get(date)?.mood ?? null });
    }

    const hormone: LabHormone = mode === 'transmasc' ? 'T' : 'E2';

    return {
        ready: true,
        count: recent.length,
        required: MIN_INSIGHTS_CHECK_INS,
        windowDays: INSIGHTS_WINDOW_DAYS,
        averageMood: roundTenth(rawAvg),
        dominantMood,
        distribution,
        timeline,
        topTags: computeTopTags(recent, MAX_TOP_TAGS),
        cycleComparison: computeCycleComparison(recent, events, plan, hormone),
    };
}

export function formatInsightTagLabel(stat: InsightTagStat, t: (key: string) => string): string {
    return stat.kind === 'builtin' ? t(`checkIn.tag.${stat.tag as BuiltInCheckInTag}`) : stat.tag;
}
