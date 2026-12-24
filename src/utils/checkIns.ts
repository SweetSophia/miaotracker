import { EVENT_TIME_H_MAX, EVENT_TIME_H_MIN } from '../domain/engine';
import { nsFor, type StorageLike } from './backupState';

export const MOOD_LEVELS = [1, 2, 3, 4, 5] as const;
export type MoodLevel = (typeof MOOD_LEVELS)[number];

export type CatMoodGlyph = 'cat-rough' | 'cat-low' | 'cat-okay' | 'cat-good' | 'cat-great';

export interface MoodMeta {
    readonly level: MoodLevel;
    readonly id: 'rough' | 'low' | 'okay' | 'good' | 'great';
    readonly glyph: CatMoodGlyph;
    readonly labelKey: string;
}

export const MOOD_META: Record<MoodLevel, MoodMeta> = {
    1: { level: 1, id: 'rough', glyph: 'cat-rough', labelKey: 'checkIn.mood_rough' },
    2: { level: 2, id: 'low', glyph: 'cat-low', labelKey: 'checkIn.mood_low' },
    3: { level: 3, id: 'okay', glyph: 'cat-okay', labelKey: 'checkIn.mood_okay' },
    4: { level: 4, id: 'good', glyph: 'cat-good', labelKey: 'checkIn.mood_good' },
    5: { level: 5, id: 'great', glyph: 'cat-great', labelKey: 'checkIn.mood_great' },
};

export const BUILT_IN_CHECK_IN_TAGS = [
    'low_energy',
    'good_energy',
    'brain_fog',
    'calm',
    'anxious',
    'irritable',
    'headache',
    'hot_flashes',
    'high_libido',
    'low_libido',
] as const;

export type BuiltInCheckInTag = (typeof BUILT_IN_CHECK_IN_TAGS)[number];

const BUILT_IN_TAG_SET = new Set<string>(BUILT_IN_CHECK_IN_TAGS);

export const MAX_CUSTOM_TAGS = 20;
export const MAX_CUSTOM_TAG_LENGTH = 32;
export const MAX_NOTE_LENGTH = 300;
export const MAX_CHECK_IN_ENTRIES = 10_000;
const MAX_LOCAL_CLOCK_SKEW_MS = 5 * 60 * 1000;

export const CHECK_IN_STORAGE_SUFFIX = 'check-ins';

export interface DailyCheckIn {
    id: string;
    /** Local civil calendar date in YYYY-MM-DD format; at most one entry per date. */
    date: string;
    /** Epoch hours when the check-in was logged, used to anchor markers on the hormone chart. */
    timeH: number;
    mood: MoodLevel;
    tags: BuiltInCheckInTag[];
    /** Copied custom tag labels so deleting a quick tag from the picker preserves past history. */
    customTags?: string[];
    note?: string;
    updatedAt?: number;
}

export interface DailyCheckInStore {
    entries: DailyCheckIn[];
    customTags: string[];
}

export const EMPTY_CHECK_IN_STORE: DailyCheckInStore = Object.freeze({
    entries: [],
    customTags: [],
}) as unknown as DailyCheckInStore;

const CIVIL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_GLOBAL_RE = /[\u0000-\u001f\u007f]/g;

export function isMoodLevel(value: unknown): value is MoodLevel {
    return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}

export function isBuiltInCheckInTag(value: unknown): value is BuiltInCheckInTag {
    return typeof value === 'string' && BUILT_IN_TAG_SET.has(value);
}

export function isValidCivilDate(value: unknown): value is string {
    if (typeof value !== 'string') return false;
    const match = CIVIL_DATE_RE.exec(value);
    if (!match) return false;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
    const probe = new Date(Date.UTC(year, month - 1, day));
    return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}

export function localCivilDate(nowMs: number = Date.now()): string {
    const d = new Date(nowMs);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Parse a local YYYY-MM-DD civil date into a local noon Date for display formatting. */
export function civilDateToLocalNoon(date: string): Date {
    if (!isValidCivilDate(date)) return new Date(NaN);
    const match = CIVIL_DATE_RE.exec(date)!;
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
}

export function normalizeCustomTag(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    if (CONTROL_CHARS_RE.test(raw)) return null;
    const trimmed = raw.trim().replace(/\s+/g, ' ');
    if (!trimmed || trimmed.length > MAX_CUSTOM_TAG_LENGTH) return null;
    return trimmed;
}

export function dedupeCustomTags(rawTags: readonly unknown[], limit: number = MAX_CUSTOM_TAGS): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of rawTags) {
        const tag = normalizeCustomTag(raw);
        if (!tag) continue;
        const key = tag.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(tag);
        if (out.length >= limit) break;
    }
    return out;
}

export function normalizeCheckInNote(raw: unknown): string | undefined {
    if (typeof raw !== 'string') return undefined;
    const cleaned = raw
        .replace(/[\r\n\t]+/g, ' ')
        .replace(CONTROL_CHARS_GLOBAL_RE, '')
        .trim();
    if (!cleaned) return undefined;
    return cleaned.slice(0, MAX_NOTE_LENGTH);
}

function sanitizeTags(raw: unknown): BuiltInCheckInTag[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<BuiltInCheckInTag>();
    const out: BuiltInCheckInTag[] = [];
    for (const item of raw) {
        if (!isBuiltInCheckInTag(item) || seen.has(item)) continue;
        seen.add(item);
        out.push(item);
    }
    return out;
}

export function sanitizeCheckIn(raw: unknown): DailyCheckIn | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const item = raw as Record<string, unknown>;
    if (typeof item.id !== 'string' || !item.id.trim() || item.id.length > 128) return null;
    if (!isValidCivilDate(item.date)) return null;
    if (
        typeof item.timeH !== 'number' ||
        !Number.isFinite(item.timeH) ||
        item.timeH < EVENT_TIME_H_MIN ||
        item.timeH > EVENT_TIME_H_MAX
    ) {
        return null;
    }
    if (!isMoodLevel(item.mood)) return null;

    const tags = sanitizeTags(item.tags);
    const customTags = Array.isArray(item.customTags) ? dedupeCustomTags(item.customTags, MAX_CUSTOM_TAGS) : [];
    const note = normalizeCheckInNote(item.note);
    const updatedAt =
        typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) && item.updatedAt > 0
            ? item.updatedAt
            : undefined;

    return {
        id: item.id,
        date: item.date,
        timeH: item.timeH,
        mood: item.mood,
        tags,
        ...(customTags.length > 0 ? { customTags } : {}),
        ...(note !== undefined ? { note } : {}),
        ...(updatedAt !== undefined ? { updatedAt } : {}),
    };
}

function sortEntriesNewestFirst(entries: DailyCheckIn[]): DailyCheckIn[] {
    return [...entries].sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1;
        return b.timeH - a.timeH;
    });
}

function disambiguateCheckInId(id: string, date: string, seenIds: ReadonlySet<string>): string {
    if (!seenIds.has(id)) return id;
    const dateTail = `:${date}`;
    const withDate = `${id.slice(0, Math.max(0, 128 - dateTail.length))}${dateTail}`;
    if (!seenIds.has(withDate)) return withDate;
    let suffix = 1;
    while (true) {
        const tail = `:${date}:${suffix++}`;
        const candidate = `${id.slice(0, Math.max(0, 128 - tail.length))}${tail}`;
        if (!seenIds.has(candidate)) return candidate;
    }
}

export function sanitizeCheckInStore(raw: unknown): DailyCheckInStore {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { entries: [], customTags: [] };
    }
    const obj = raw as Record<string, unknown>;
    const customTags = Array.isArray(obj.customTags) ? dedupeCustomTags(obj.customTags, MAX_CUSTOM_TAGS) : [];
    const byDate = new Map<string, DailyCheckIn>();
    if (Array.isArray(obj.entries)) {
        for (const candidate of obj.entries) {
            if (byDate.size >= MAX_CHECK_IN_ENTRIES) break;
            const entry = sanitizeCheckIn(candidate);
            if (!entry) continue;
            const prev = byDate.get(entry.date);
            if (!prev || (entry.updatedAt ?? 0) >= (prev.updatedAt ?? 0)) {
                byDate.set(entry.date, entry);
            }
        }
    }
    const sorted = sortEntriesNewestFirst([...byDate.values()]);
    const seenIds = new Set<string>();
    const entries = sorted.map(entry => {
        const uniqueId = disambiguateCheckInId(entry.id, entry.date, seenIds);
        seenIds.add(uniqueId);
        return uniqueId === entry.id ? entry : { ...entry, id: uniqueId };
    });
    return {
        entries,
        customTags,
    };
}

export interface ValidateCheckInBackupOptions {
    now?: number;
    maxClockSkewMs?: number;
}

/** Strict validator for complete backup import/preview. */
export function validateCheckInStoreForBackup(
    raw: unknown,
    options?: ValidateCheckInBackupOptions,
): { store?: DailyCheckInStore; errors: string[] } {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { errors: ['checkIns must be an object'] };
    }
    const obj = raw as Record<string, unknown>;
    const errors: string[] = [];
    if (!Array.isArray(obj.entries)) {
        errors.push('checkIns.entries must be an array');
    } else if (obj.entries.length > MAX_CHECK_IN_ENTRIES) {
        errors.push(`checkIns.entries exceeds ${MAX_CHECK_IN_ENTRIES}`);
    }
    if (obj.customTags !== undefined && !Array.isArray(obj.customTags)) {
        errors.push('checkIns.customTags must be an array');
    } else if (Array.isArray(obj.customTags) && obj.customTags.length > MAX_CUSTOM_TAGS) {
        errors.push(`checkIns.customTags exceeds ${MAX_CUSTOM_TAGS}`);
    }
    if (errors.length > 0) return { errors };

    const rawEntries = obj.entries as unknown[];
    const seenDates = new Set<string>();
    const seenIds = new Set<string>();
    const entries: DailyCheckIn[] = [];
    const now = options?.now;
    const maxClockSkewMs = options?.maxClockSkewMs ?? 0;

    for (let i = 0; i < rawEntries.length; i++) {
        const rawItem = rawEntries[i];
        const prefix = `checkIns.entries[${i}]`;
        if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
            errors.push(`${prefix} is invalid`);
            continue;
        }
        const item = rawItem as Record<string, unknown>;
        const startErrors = errors.length;
        const fail = (detail: string) => errors.push(`${prefix}${detail}`);

        if (typeof item.id !== 'string' || !item.id.trim() || item.id.length > 128) fail('.id is invalid');
        else if (seenIds.has(item.id)) fail(` duplicates id ${item.id}`);

        if (!isValidCivilDate(item.date)) fail('.date is invalid');
        else if (seenDates.has(item.date)) fail(` duplicates date ${item.date}`);

        if (
            typeof item.timeH !== 'number' ||
            !Number.isFinite(item.timeH) ||
            item.timeH < EVENT_TIME_H_MIN ||
            item.timeH > EVENT_TIME_H_MAX
        )
            fail('.timeH is invalid');

        if (!isMoodLevel(item.mood)) fail('.mood is invalid');

        if (!Array.isArray(item.tags)) fail('.tags must be an array');
        else {
            for (let tIdx = 0; tIdx < item.tags.length; tIdx++) {
                if (!isBuiltInCheckInTag(item.tags[tIdx])) fail(`.tags[${tIdx}] is invalid`);
            }
        }

        if (item.customTags !== undefined) {
            if (!Array.isArray(item.customTags)) fail('.customTags must be an array');
            else if (item.customTags.length > MAX_CUSTOM_TAGS) fail(`.customTags exceeds ${MAX_CUSTOM_TAGS}`);
            else {
                for (let cIdx = 0; cIdx < item.customTags.length; cIdx++) {
                    if (!normalizeCustomTag(item.customTags[cIdx])) fail(`.customTags[${cIdx}] is invalid`);
                }
            }
        }

        if (item.note !== undefined) {
            if (typeof item.note !== 'string') fail('.note must be a string');
            else if (CONTROL_CHARS_RE.test(item.note) || item.note.trim().length > MAX_NOTE_LENGTH)
                fail('.note is invalid');
        }

        if (item.updatedAt !== undefined && item.updatedAt !== null) {
            if (typeof item.updatedAt !== 'number' || !Number.isFinite(item.updatedAt) || item.updatedAt <= 0)
                fail('.updatedAt must be a positive finite number');
            else if (now !== undefined && item.updatedAt > now + maxClockSkewMs)
                fail('.updatedAt is in the future beyond the allowed clock skew');
        }

        if (errors.length > startErrors) continue;
        const entry = sanitizeCheckIn(item);
        if (!entry) {
            fail(' is invalid');
            continue;
        }
        seenIds.add(entry.id);
        seenDates.add(entry.date);
        entries.push(entry);
    }

    const customTags: string[] = [];
    if (Array.isArray(obj.customTags)) {
        const seenTags = new Set<string>();
        for (let i = 0; i < obj.customTags.length; i++) {
            const tag = normalizeCustomTag(obj.customTags[i]);
            if (!tag) {
                errors.push(`checkIns.customTags[${i}] is invalid`);
                continue;
            }
            const key = tag.toLowerCase();
            if (!seenTags.has(key)) {
                seenTags.add(key);
                customTags.push(tag);
            }
        }
    }

    if (errors.length > 0) return { errors };
    return {
        store: {
            entries: sortEntriesNewestFirst(entries),
            customTags,
        },
        errors: [],
    };
}

export function isCheckInStoreEmpty(store: DailyCheckInStore): boolean {
    return store.entries.length === 0 && store.customTags.length === 0;
}

let cachedRawCheckIns: string | null = null;
let cachedParsedCheckIns: DailyCheckInStore = EMPTY_CHECK_IN_STORE;

export function readCheckInsFromStorage(storage: StorageLike, owner: string): DailyCheckInStore {
    const raw = storage.getItem(nsFor(owner, CHECK_IN_STORAGE_SUFFIX));
    if (!raw) return { entries: [], customTags: [] };
    if (raw === cachedRawCheckIns) return cachedParsedCheckIns;
    try {
        const parsed = sanitizeCheckInStore(JSON.parse(raw));
        cachedRawCheckIns = raw;
        cachedParsedCheckIns = parsed;
        return parsed;
    } catch {
        return { entries: [], customTags: [] };
    }
}

export interface CheckInExportReadResult {
    store: DailyCheckInStore;
    droppedRecords: number;
    invalidRecords: number;
    duplicateIds: string[];
    issues: string[];
}

/**
 * Read stored check-ins for complete-backup export using the same clock-skew
 * bound as the importer, separating invalid entries from collapsed duplicates
 * and over-cap drops while preserving `droppedRecords >= invalidRecords`.
 */
export function readCheckInsForExport(
    storage: StorageLike,
    owner: string,
    options?: ValidateCheckInBackupOptions,
): CheckInExportReadResult {
    const raw = storage.getItem(nsFor(owner, CHECK_IN_STORAGE_SUFFIX));
    if (!raw) {
        return {
            store: { entries: [], customTags: [] },
            droppedRecords: 0,
            invalidRecords: 0,
            duplicateIds: [],
            issues: [],
        };
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return {
            store: { entries: [], customTags: [] },
            droppedRecords: 1,
            invalidRecords: 1,
            duplicateIds: [],
            issues: ['checkIns: stored value is not readable JSON'],
        };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {
            store: { entries: [], customTags: [] },
            droppedRecords: 1,
            invalidRecords: 1,
            duplicateIds: [],
            issues: ['checkIns: stored value is not an object'],
        };
    }
    const obj = parsed as Record<string, unknown>;
    const issues: string[] = [];
    const duplicateIds: string[] = [];
    let droppedRecords = 0;
    let invalidRecords = 0;
    const now = options?.now;
    const maxClockSkewMs = options?.maxClockSkewMs ?? 0;

    const byDate = new Map<string, DailyCheckIn>();
    let invalidEntries = 0;
    let collapsedDates = 0;
    let overCapEntries = 0;
    if (obj.entries !== undefined && !Array.isArray(obj.entries)) {
        invalidRecords++;
        droppedRecords++;
        issues.push('checkIns.entries: stored value is not an array');
    } else if (Array.isArray(obj.entries)) {
        for (const candidate of obj.entries) {
            const entry = sanitizeCheckIn(candidate);
            const futureStamp =
                entry?.updatedAt !== undefined && now !== undefined && entry.updatedAt > now + maxClockSkewMs;
            if (!entry || futureStamp) {
                invalidEntries++;
                continue;
            }
            const prev = byDate.get(entry.date);
            if (prev) {
                collapsedDates++;
                if ((entry.updatedAt ?? 0) >= (prev.updatedAt ?? 0)) byDate.set(entry.date, entry);
            } else if (byDate.size >= MAX_CHECK_IN_ENTRIES) {
                overCapEntries++;
            } else {
                byDate.set(entry.date, entry);
            }
        }
        if (invalidEntries > 0) {
            invalidRecords += invalidEntries;
            droppedRecords += invalidEntries;
            issues.push(`checkIns.entries: skipped ${invalidEntries} invalid or future-stamped record(s)`);
        }
        if (collapsedDates > 0) {
            droppedRecords += collapsedDates;
            issues.push(`checkIns.entries: collapsed ${collapsedDates} duplicate-date record(s)`);
        }
        if (overCapEntries > 0) {
            droppedRecords += overCapEntries;
            issues.push(`checkIns.entries: dropped ${overCapEntries} record(s) beyond limit`);
        }
    }

    const sorted = sortEntriesNewestFirst([...byDate.values()]);
    const seenIds = new Set<string>();
    const entries = sorted.map(entry => {
        if (seenIds.has(entry.id)) {
            duplicateIds.push(entry.id);
            issues.push(`checkIns.entries: disambiguated duplicate id ${entry.id}`);
        }
        const uniqueId = disambiguateCheckInId(entry.id, entry.date, seenIds);
        seenIds.add(uniqueId);
        return uniqueId === entry.id ? entry : { ...entry, id: uniqueId };
    });

    const customTags: string[] = [];
    if (obj.customTags !== undefined && !Array.isArray(obj.customTags)) {
        invalidRecords++;
        droppedRecords++;
        issues.push('checkIns.customTags: stored value is not an array');
    } else if (Array.isArray(obj.customTags)) {
        const seenTags = new Set<string>();
        let invalidTags = 0;
        let droppedTags = 0;
        for (const rawTag of obj.customTags) {
            const tag = normalizeCustomTag(rawTag);
            if (!tag) {
                invalidTags++;
                continue;
            }
            const key = tag.toLowerCase();
            if (seenTags.has(key) || customTags.length >= MAX_CUSTOM_TAGS) {
                droppedTags++;
                continue;
            }
            seenTags.add(key);
            customTags.push(tag);
        }
        if (invalidTags > 0) {
            invalidRecords += invalidTags;
            droppedRecords += invalidTags;
            issues.push(`checkIns.customTags: skipped ${invalidTags} invalid tag(s)`);
        }
        if (droppedTags > 0) {
            droppedRecords += droppedTags;
            issues.push(`checkIns.customTags: dropped ${droppedTags} duplicate or over-cap tag(s)`);
        }
    }

    return { store: { entries, customTags }, droppedRecords, invalidRecords, duplicateIds, issues };
}

export function writeCheckInsToStorage(storage: StorageLike, owner: string, store: DailyCheckInStore): void {
    const clean = sanitizeCheckInStore(store);
    const key = nsFor(owner, CHECK_IN_STORAGE_SUFFIX);
    if (isCheckInStoreEmpty(clean)) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(clean));
}

export function upsertDailyCheckIn(
    store: DailyCheckInStore,
    entry: Omit<DailyCheckIn, 'updatedAt'>,
    now: number = Date.now(),
): DailyCheckInStore {
    const existing = store.entries.find(item => item.date === entry.date);
    const prevStamp = existing?.updatedAt;
    // Keep revisions strictly monotonic on rapid or slightly-skewed edits,
    // while letting a badly future-stamped entry self-heal back to `now`.
    const updatedAt =
        prevStamp !== undefined && prevStamp <= now + MAX_LOCAL_CLOCK_SKEW_MS ? Math.max(now, prevStamp + 1) : now;
    const sanitized = sanitizeCheckIn({
        ...entry,
        id: existing?.id ?? entry.id,
        updatedAt,
    });
    if (!sanitized) throw new Error('Invalid daily check-in');
    const rest = store.entries.filter(item => item.date !== sanitized.date);
    return {
        entries: sortEntriesNewestFirst([sanitized, ...rest]),
        customTags: store.customTags,
    };
}

export function deleteDailyCheckIn(store: DailyCheckInStore, idOrDate: string): DailyCheckInStore {
    // Prefer an exact id match so an id that collides with a civil date string
    // cannot delete a second unrelated day's entry.
    const matchesId = store.entries.some(item => item.id === idOrDate);
    return {
        entries: matchesId
            ? store.entries.filter(item => item.id !== idOrDate)
            : store.entries.filter(item => item.date !== idOrDate),
        customTags: store.customTags,
    };
}

export type AddCustomTagOutcome =
    | { ok: true; tag: string; store: DailyCheckInStore }
    | { ok: false; reason: 'empty' | 'too_long' | 'invalid' | 'duplicate' | 'limit' };

export type AddCustomTagResult =
    | { ok: true; tag: string; store: DailyCheckInStore; saved: boolean }
    | { ok: false; reason: 'empty' | 'too_long' | 'invalid' | 'duplicate' | 'limit' };

export function addCustomTagToStore(store: DailyCheckInStore, rawLabel: string): AddCustomTagOutcome {
    const trimmed = rawLabel.trim().replace(/\s+/g, ' ');
    if (!trimmed) return { ok: false, reason: 'empty' };
    if (CONTROL_CHARS_RE.test(rawLabel)) return { ok: false, reason: 'invalid' };
    if (trimmed.length > MAX_CUSTOM_TAG_LENGTH) return { ok: false, reason: 'too_long' };
    const lower = trimmed.toLowerCase();
    if (store.customTags.some(existing => existing.toLowerCase() === lower)) {
        return { ok: false, reason: 'duplicate' };
    }
    if (store.customTags.length >= MAX_CUSTOM_TAGS) return { ok: false, reason: 'limit' };
    return {
        ok: true,
        tag: trimmed,
        store: {
            entries: store.entries,
            customTags: [...store.customTags, trimmed],
        },
    };
}

export function removeCustomTagFromStore(store: DailyCheckInStore, label: string): DailyCheckInStore {
    const lower = label.trim().toLowerCase();
    return {
        entries: store.entries,
        customTags: store.customTags.filter(tag => tag.toLowerCase() !== lower),
    };
}

export interface CheckInMergeResult {
    store: DailyCheckInStore;
    addedEntries: number;
    updatedEntries: number;
    skippedEntries: number;
    addedCustomTags: number;
}

/**
 * Additive LWW merge for daily check-ins (no deletion tombstones):
 * - Entries for new dates are added up to MAX_CHECK_IN_ENTRIES.
 * - Existing dates adopt any incoming entry with a strictly newer `updatedAt`
 *   (including metadata-only timestamp/id advances so older differing backups
 *   cannot later overwrite a newer identical copy).
 * - Custom tag lists are unioned up to MAX_CUSTOM_TAGS.
 */
export function mergeCheckInStores(currentRaw: DailyCheckInStore, incomingRaw: DailyCheckInStore): CheckInMergeResult {
    const current = sanitizeCheckInStore(currentRaw);
    const incoming = sanitizeCheckInStore(incomingRaw);
    const byDate = new Map<string, DailyCheckIn>();
    for (const entry of current.entries) byDate.set(entry.date, entry);

    let addedEntries = 0;
    let updatedEntries = 0;
    let skippedEntries = 0;

    for (const candidate of incoming.entries) {
        const existing = byDate.get(candidate.date);
        if (!existing) {
            if (byDate.size < MAX_CHECK_IN_ENTRIES) {
                byDate.set(candidate.date, candidate);
                addedEntries++;
            } else {
                skippedEntries++;
            }
        } else if ((candidate.updatedAt ?? 0) > (existing.updatedAt ?? 0)) {
            byDate.set(candidate.date, candidate);
            updatedEntries++;
        } else {
            skippedEntries++;
        }
    }

    const mergedTags = dedupeCustomTags([...current.customTags, ...incoming.customTags], MAX_CUSTOM_TAGS);
    const addedCustomTags = Math.max(0, mergedTags.length - current.customTags.length);

    return {
        store: sanitizeCheckInStore({
            entries: sortEntriesNewestFirst([...byDate.values()]),
            customTags: mergedTags,
        }),
        addedEntries,
        updatedEntries,
        skippedEntries,
        addedCustomTags,
    };
}
