import { NativeBackScope, useNativeBackOwner } from '../hooks/useNativeBackOwner';
import { useMounted } from '../hooks/useMounted';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AddCancelLabel } from '../components/StableLabel';
import PageHeader, { PAGE_COLUMN, loggingHeaderAction, loggingHeaderActionAccent } from '../components/PageHeader';
import { Trash, Select, Repeat, ChevronDown, Icon } from '../components/icons';
import { DailyCheckInEditor } from '../components/DailyCheckInEditor';
import CheckInInsightsCard from '../components/CheckInInsightsCard';
import { MOOD_META, civilDateToLocalNoon, type AddCustomTagResult, type DailyCheckIn } from '../utils/checkIns';
import type { PlanItem } from '../utils/plan';
import type { HRTMode } from '../domain/types';
import { useHRTMode } from '../contexts/HRTModeContext';
import Tick from '../components/Tick';
import Switch from '../components/Switch';
import Doodle from '../components/Doodle';
import { v4 as uuidv4 } from 'uuid';
import {
    DoseEvent,
    Route,
    Ester,
    ExtraKey,
    getToE2Factor,
    isAdministrationSite,
    isEstradiolEster,
    isSiteRotationRoute,
    isTestosteroneEster,
} from '../../logic';
import { patchRemovalPairs } from '../domain/shared/patch';
import { LOCALE_MAP, createDayLabelFormatter, formatTime, formatWearDays } from '../utils/helpers';
import { formatRecordDecimal, formatRecordSummary, parseRecordDecimal } from '../utils/recordDecimal';
import { siteTranslationKey } from '../utils/siteRotation';
import { drugLabel, fill } from '../utils/regimenText';
import { useDialog } from '../contexts/DialogContext';
import { useTranslation } from '../contexts/LanguageContext';
import DoseForm from '../components/DoseForm';
import Stepper from '../components/Stepper';
import LogDoodle from '../components/LogDoodle';
import type { DoseTemplate } from '../components/DoseForm';
import { QuickDose } from '../components/dose_form/QuickDoseButtons';
import { DoseDayGroup } from '../hooks/useAppData';
import { inertWhen } from '../utils/inert';

const MAX_BATCH_COUNT = 365;

// Now, in the hours every dose's time is kept in, for a handler to read at
// the moment it runs.
const hoursNow = () => Date.now() / 3600000;

const muted = 'text-[var(--text-muted)]';
const on = 'text-[var(--text)]';
const headerBtn = `${loggingHeaderAction} hover:bg-[var(--surface-hover)]`;

// Keep the selection actions compact on narrow screens. Icon-only buttons
// keep their accessible names.
const iconOnNarrow = 'max-sm:w-11 max-sm:justify-center max-sm:px-0';
const labelOnWide = 'max-sm:hidden';

// The add form folds away over --duration-base. The saved row is looked for
// once it has, so it is scrolled to where it ends up, not to where it was
// while the form still sat above it.
const FOLD_MS = 240;
// How long a row just saved keeps its wash and tick.
const SAVED_MARK_MS = 1500;
// Long enough for the wash to fade back out (.row-wash) and the tick to be
// rubbed out before the tick is unmounted.
const SAVED_FADE_MS = 400;

const scrollBounds = (row: HTMLElement) => {
    const scroller = row.closest('.main-view');
    if (!scroller) return { top: 0, bottom: window.innerHeight };
    const viewport = scroller.getBoundingClientRect();
    const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(scroller);
    return {
        top: viewport.top + (parseFloat(scrollPaddingTop) || 0),
        bottom: viewport.bottom - (parseFloat(scrollPaddingBottom) || 0),
    };
};

// Start tall rows below the sticky headings so their first line stays visible.
const revealRow = (row: HTMLElement) => {
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const { top, bottom } = scrollBounds(row);
    const block = row.getBoundingClientRect().height > bottom - top ? 'start' : 'center';
    row.scrollIntoView({ block, behavior: still ? 'auto' : 'smooth' });
};

const focusAndReveal = (button: HTMLElement) => {
    button.focus({ preventScroll: true });
    const { top, bottom } = button.getBoundingClientRect();
    const visible = scrollBounds(button);
    if (top < visible.top || bottom > visible.bottom) revealRow(button);
};

// A day's label, held under the page header while its rows scroll by. It
// runs the column's full width: as wide as the rows' text only, it sat as a
// white box on an open row's wash, which showed past its ends. Once held, a
// short fade under it lets the rows passing beneath dissolve rather than be
// sliced through a line of text. A marker at the day's top says when it is
// held: gone above the label's own offset, the label has caught on the header.
const PinnedDayLabel: React.FC<{ children: React.ReactNode; headerHeight?: number }> = ({ children, headerHeight }) => {
    const [marker, setMarker] = useState<HTMLDivElement | null>(null);
    const [held, setHeld] = useState(false);
    useEffect(() => {
        const label = marker?.nextElementSibling;
        if (!marker || !label || typeof IntersectionObserver === 'undefined') return;
        const top = headerHeight ?? (parseFloat(getComputedStyle(label).top) || 0);
        const io = new IntersectionObserver(
            ([entry]) => setHeld(!entry.isIntersecting && entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0)),
            { root: marker.closest('.main-view'), rootMargin: `-${top}px 0px 0px 0px` },
        );
        io.observe(marker);
        return () => io.disconnect();
    }, [marker, headerHeight]);
    return (
        <>
            <div ref={setMarker} aria-hidden="true" className="h-0" />
            <div
                data-held={held}
                className="sticky z-10 -mx-6 px-6 md:-mx-8 md:px-8 pt-2 pb-1.5 bg-[var(--glass-header)] data-[held=true]:bg-[var(--surface-solid)] after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-3 after:bg-[linear-gradient(var(--glass-header),transparent)] after:opacity-0 after:content-[''] data-[held=true]:after:opacity-100"
                style={{ top: 'var(--page-header-h, 5rem)' }}
            >
                {children}
            </div>
        </>
    );
};

// Whole days, but quarter days below one so a twice-daily or every-6-hours
// schedule can still be reached from the buttons.
const intervalStep = (v: number, dir: 1 | -1) => ((dir > 0 ? v >= 1 : v > 1) ? 1 : 0.25);

interface HistoryProps {
    t: (key: string) => string;
    isQuickAddOpen: boolean;
    setIsQuickAddOpen: (isOpen: boolean) => void;
    doseTemplates: DoseTemplate[];
    onUpdateEvent: (e: DoseEvent) => Promise<boolean>;
    onDeleteEvent: (id: string) => Promise<boolean>;
    onAddEvents: (events: DoseEvent[], replacePreviousPatch?: boolean) => Promise<boolean>;
    onDeleteEvents: (ids: string[]) => Promise<boolean>;
    onSaveTemplate: (t: DoseTemplate) => Promise<boolean>;
    onDeleteTemplate: (id: string) => Promise<boolean>;
    groupedEvents: DoseDayGroup[];
    /** Every dose, for the add form to start from what was taken last. */
    events?: DoseEvent[];
    /** The one-tap doses, shown at the top of the add form as they are in the edit sheet. */
    quickDoses?: QuickDose[];
    onAddQuickDose?: (dose: QuickDose) => Promise<boolean>;
    onDeleteQuickDose?: (id: string) => Promise<boolean>;
    onAddPastDoses?: (trigger: HTMLButtonElement) => void;
    /** A dose to open for editing on arrival, when another page (a dose on
     *  the Overview's chart) sent someone here to change it. */
    openEditId?: string | null;
    onOpenEditHandled?: () => void;
    checkIns?: readonly DailyCheckIn[];
    customCheckInTags?: readonly string[];
    onSaveCheckIn?: (entry: Omit<DailyCheckIn, 'id' | 'updatedAt'> & { id?: string }) => Promise<boolean>;
    onDeleteCheckIn?: (idOrDate: string) => Promise<boolean>;
    onAddCustomCheckInTag?: (label: string) => Promise<AddCustomTagResult>;
    onRemoveCustomCheckInTag?: (label: string) => Promise<boolean>;
    plan?: readonly PlanItem[];
    mode?: HRTMode;
    nowMs?: number;
}

const History: React.FC<HistoryProps> = ({
    t,
    isQuickAddOpen,
    setIsQuickAddOpen,
    doseTemplates,
    onUpdateEvent,
    onDeleteEvent,
    onAddEvents,
    onDeleteEvents,
    onSaveTemplate,
    onDeleteTemplate,
    groupedEvents,
    events,
    quickDoses,
    onAddQuickDose,
    onDeleteQuickDose,
    onAddPastDoses,
    openEditId,
    onOpenEditHandled,
    checkIns = [],
    customCheckInTags = [],
    onSaveCheckIn,
    onDeleteCheckIn,
    onAddCustomCheckInTag,
    onRemoveCustomCheckInTag,
    plan = [],
    mode,
    nowMs,
}) => {
    const { showDialog } = useDialog();
    const { lang } = useTranslation();
    const { mode: hrtMode } = useHRTMode();
    const activeMode = mode ?? hrtMode;
    const locale = LOCALE_MAP[lang] ?? 'en-US';
    const isMounted = useMounted();
    const quickAddId = React.useId();
    const [headerHeight, setHeaderHeight] = useState<number>();
    const [editingId, setEditingId] = useState<string | null>(openEditId ?? null);

    // Batch add applies to one save. Disarm it on every close, including when
    // the past-dose wizard closes the form. Keep the interval and count.
    const [batchOn, setBatchOn] = useState(false);
    const [batchIntervalDays, setBatchIntervalDays] = useState('1');
    const [batchCount, setBatchCount] = useState('7');
    if (!isQuickAddOpen && batchOn) setBatchOn(false);

    // Batch delete: selection mode over the list.
    const [selectMode, setSelectMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [routeFilter, setRouteFilter] = useState<Route | 'all' | 'check-ins'>('all');
    const [editingCheckInId, setEditingCheckInId] = useState<string | null>(null);
    const editingCheckInRowRef = useRef<HTMLButtonElement | null>(null);
    useNativeBackOwner(() => {
        setSelectMode(false);
        setSelectedIds(new Set());
    }, selectMode);

    // Doses later than now fold into one section above the list, closed. A
    // batch add writes up to a year ahead, and newest first, those weeks that
    // had not happened yet pushed today's doses out of sight.
    const [plannedOpen, setPlannedOpen] = useState(false);

    // The row just added or edited. Once the form is out of the way it is
    // scrolled into view and marked for a moment, so a save shows where the
    // dose went instead of only changing the count, which invited logging it
    // twice. A new object on every save, so saving one row twice marks it twice.
    const [saved, setSaved] = useState<{ id: string } | null>(null);
    const [savedMarkOn, setSavedMarkOn] = useState(false);
    const savedRowRef = useRef<HTMLButtonElement | null>(null);
    // The row whose form is open, for focus to go back to when the form
    // closes. Closing it unmounts the control that had focus, which dropped
    // focus on the page itself, and a keyboard or screen reader that does
    // not keep its place started again from the top.
    const editingRowRef = useRef<HTMLButtonElement | null>(null);
    const filterBarRef = useRef<HTMLDivElement | null>(null);
    const pastRowsRef = useRef<HTMLDivElement | null>(null);
    const restoreFilteredFocusRef = useRef(false);

    useLayoutEffect(() => {
        if (!restoreFilteredFocusRef.current) return;
        restoreFilteredFocusRef.current = false;
        const survivingRow = Array.from(
            pastRowsRef.current?.querySelectorAll<HTMLButtonElement>('[data-event-id] > button') ?? [],
        ).find(row => !row.closest('[inert], [hidden]'));
        const activePill = filterBarRef.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
        const fallback = survivingRow ?? activePill;
        if (fallback) focusAndReveal(fallback);
        else document.getElementById('main-content')?.focus({ preventScroll: true });
    }, [editingId, editingCheckInId]);

    useEffect(() => {
        if (!saved) return;
        const timers = [
            window.setTimeout(() => {
                const row = savedRowRef.current;
                if (row) revealRow(row);
                // Focus goes on to the row the save made, so the next Tab
                // starts from there. Only while the form's Save button has left
                // it nowhere: anything focused since is left where it is.
                const active = document.activeElement;
                if (!active || active === document.body) row?.focus({ preventScroll: true });
                setSavedMarkOn(true);
            }, FOLD_MS),
            window.setTimeout(() => setSavedMarkOn(false), FOLD_MS + SAVED_MARK_MS),
            window.setTimeout(() => setSaved(null), FOLD_MS + SAVED_MARK_MS + SAVED_FADE_MS),
        ];
        return () => timers.forEach(clearTimeout);
    }, [saved]);

    const allEvents = useMemo(() => groupedEvents.flatMap(g => g.events), [groupedEvents]);

    const revealEvent = (event: DoseEvent) => {
        if (event.timeH > hoursNow()) setPlannedOpen(true);
        else setRouteFilter(filter => (filter === event.route ? filter : 'all'));
    };

    // Sent here to edit one dose: its form is already open (editingId starts
    // on it), and its row is brought into view, with the
    // planned section unfolded first if that's where it sits. The request is
    // taken in hand at once, not when the row is reached: leaving within the
    // fold left it standing, and the form opened again on the next visit. So
    // the timer stops only with the page, not when the request is cleared.
    const centerTimer = useRef(0);
    useEffect(() => {
        const timer = centerTimer;
        return () => window.clearTimeout(timer.current);
    }, []);
    useEffect(() => {
        if (!openEditId) return;
        setEditingId(openEditId);
        const ev = allEvents.find(e => e.id === openEditId);
        if (ev) revealEvent(ev);
        onOpenEditHandled?.();
        window.clearTimeout(centerTimer.current);
        centerTimer.current = window.setTimeout(() => {
            const row = document.querySelector<HTMLElement>(`[data-event-id="${CSS.escape(openEditId)}"]`);
            if (row) revealRow(row);
        }, FOLD_MS);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [openEditId]);
    const totalRecords = allEvents.length;
    const nowH = Date.now() / 3600000;
    const availableRoutes = useMemo(() => {
        const seen = new Set<Route>();
        for (const ev of allEvents) {
            if (ev.timeH <= nowH) seen.add(ev.route);
        }
        return Array.from(seen);
    }, [allEvents, nowH]);
    const activeRouteFilter =
        routeFilter === 'check-ins' && checkIns.length > 0 && !selectMode
            ? 'check-ins'
            : routeFilter !== 'all' &&
                routeFilter !== 'check-ins' &&
                availableRoutes.includes(routeFilter) &&
                !selectMode
              ? routeFilter
              : 'all';

    // Each day split at now, so the planned part of today goes with the rest
    // of the planned doses and the part already taken stays in the list.
    const plannedDays: DoseDayGroup[] = [];
    const pastDays: DoseDayGroup[] = [];
    for (const day of groupedEvents) {
        const ahead = day.events.filter(e => e.timeH > nowH);
        if (ahead.length) plannedDays.push({ ...day, events: ahead });
        if (ahead.length < day.events.length) {
            const past = ahead.length ? day.events.filter(e => e.timeH <= nowH) : day.events;
            // Keep an actively edited row mounted across route filter changes so unsaved edits are never discarded.
            const filtered =
                activeRouteFilter === 'all'
                    ? past
                    : activeRouteFilter === 'check-ins'
                      ? past.filter(e => !selectMode && e.id === editingId)
                      : past.filter(e => e.route === activeRouteFilter || (!selectMode && e.id === editingId));
            if (filtered.length) pastDays.push({ ...day, events: filtered });
        }
    }
    const plannedCount = plannedDays.reduce((n, day) => n + day.events.length, 0);

    const historyDays = (() => {
        const formatLabel = createDayLabelFormatter(lang);
        const byDay = new Map<string, { key: string; label: string; events: DoseEvent[]; checkIn?: DailyCheckIn }>();
        for (const day of pastDays) {
            byDay.set(day.key, { ...day });
        }
        const includeAllCheckIns = !selectMode && (activeRouteFilter === 'all' || activeRouteFilter === 'check-ins');
        if (!selectMode) {
            for (const entry of checkIns) {
                if (!includeAllCheckIns && entry.id !== editingCheckInId) continue;
                const existing = byDay.get(entry.date);
                if (existing) existing.checkIn = entry;
                else {
                    byDay.set(entry.date, {
                        key: entry.date,
                        label: formatLabel(civilDateToLocalNoon(entry.date)),
                        events: [],
                        checkIn: entry,
                    });
                }
            }
        }
        return [...byDay.values()].sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0));
    })();

    const removedPatches = patchRemovalPairs(events ?? allEvents);

    const markSaved = (e: DoseEvent) => {
        // A dose saved for later lands in the planned section: open it, or
        // there would be no row to show. Measured against now, not the last
        // render's nowH: typing in the form does not re-render this page, so
        // that could be minutes old.
        revealEvent(e);
        setSavedMarkOn(false);
        setSaved({ id: e.id });
    };

    // Cancel hands focus back to the row. Cancel sits at the foot of a form
    // that can run past the screen. Bring the row into view if it sits
    // beneath the sticky headings or the bottom navigation. When the row was
    // kept mounted only because it was being edited under a different route
    // filter, hand focus to a surviving row or the active filter pill instead
    // of letting unmount drop focus to document.body.
    const closeEdit = (closingEvent?: DoseEvent) => {
        const willFilterOut =
            activeRouteFilter !== 'all' &&
            !!closingEvent &&
            closingEvent.timeH <= nowH &&
            closingEvent.route !== activeRouteFilter;
        const row = editingRowRef.current;
        if (willFilterOut) {
            restoreFilteredFocusRef.current = true;
            editingRowRef.current = null;
            setEditingId(null);
            return;
        }
        setEditingId(null);
        if (row) focusAndReveal(row);
    };

    const closeCheckInEdit = (restoreFocus = true) => {
        const willFilterOut = activeRouteFilter !== 'all' && activeRouteFilter !== 'check-ins';
        const row = editingCheckInRowRef.current;
        editingCheckInRowRef.current = null;
        if (restoreFocus && willFilterOut) {
            restoreFilteredFocusRef.current = true;
            setEditingCheckInId(null);
            return;
        }
        setEditingCheckInId(null);
        if (restoreFocus && row) focusAndReveal(row);
    };

    const closeQuickAdd = () => setIsQuickAddOpen(false);

    const parsedInterval = parseRecordDecimal(batchIntervalDays, locale);
    const parsedCount = parseRecordDecimal(batchCount, locale);
    const interval = parsedInterval.kind === 'number' ? parsedInterval.value : 0;
    const count = parsedCount.kind === 'number' ? Math.min(MAX_BATCH_COUNT, Math.floor(parsedCount.value)) : 0;
    const batchIsValid = interval > 0 && count >= 2;
    const decimalError = t('error.decimalFormat').replace('{example}', formatRecordDecimal(1.5, locale));
    const intervalError =
        parsedInterval.kind === 'invalid'
            ? decimalError
            : parsedInterval.kind === 'number' && interval <= 0
              ? t('error.nonPositive')
              : null;
    const countError =
        parsedCount.kind === 'invalid'
            ? decimalError
            : parsedCount.kind === 'number' && count < 2
              ? t('timeline.batch_count_min')
              : null;

    const handleQuickSave = async (e: DoseEvent, replacePreviousPatch = false) => {
        if (batchOn && !batchIsValid) return false;
        const list = [e];
        if (batchOn) {
            const { site: _site, ...repeatedBase } = e;
            void _site;
            for (let k = 1; k < count; k++) {
                list.push({
                    ...repeatedBase,
                    id: uuidv4(),
                    timeH: e.timeH + k * interval * 24,
                    extras: { ...e.extras },
                });
            }
        }
        if (!(await onAddEvents(list, replacePreviousPatch)) || !isMounted()) return false;
        closeQuickAdd();
        // For a batch, the first of the series: the dose at the time chosen.
        markSaved(e);
        return true;
    };

    const enterSelectMode = () => {
        setSelectMode(true);
        setSelectedIds(new Set());
        setEditingId(null);
        setEditingCheckInId(null);
        if (isQuickAddOpen) closeQuickAdd();
    };

    const exitSelectMode = () => {
        setSelectMode(false);
        setSelectedIds(new Set());
    };

    const toggleSelected = (id: string) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const toggleSelectAll = () => {
        // All includes the planned doses: show them ticked rather than delete
        // rows that were folded away out of sight.
        if (selectedIds.size !== totalRecords) setPlannedOpen(true);
        setSelectedIds(prev => (prev.size === totalRecords ? new Set() : new Set(allEvents.map(e => e.id))));
    };

    // The question names the doses ticked when it was asked. Ticking more, or
    // fewer, while it's open takes it away, so Delete never removes a set
    // other than the one it named.
    const askDelete = useRef<(() => void) | null>(null);
    useEffect(() => {
        askDelete.current?.();
        askDelete.current = null;
    }, [selectedIds]);

    const handleDeleteSelected = () => {
        if (!selectedIds.size) return;
        const msg = t('timeline.batch_delete_confirm').replace('{n}', String(selectedIds.size));
        askDelete.current = showDialog(
            'confirm',
            msg,
            async () => {
                if (!(await onDeleteEvents([...selectedIds])) || !isMounted()) return;
                exitSelectMode();
            },
            { danger: true, title: t('timeline.batch_delete_title'), confirmLabel: t('btn.delete') },
        );
    };

    const batchHint = t('timeline.batch_hint')
        .replace('{d}', interval > 0 ? formatRecordDecimal(interval, locale) : '?')
        .replace('{n}', count >= 2 ? formatRecordDecimal(count, locale) : '?');

    const renderRow = (ev: DoseEvent) => {
        const isEditing = editingId === ev.id;
        const isSelected = selectedIds.has(ev.id);
        const isFuture = ev.timeH > nowH;
        const isSaved = saved?.id === ev.id;
        const isMarked = isSaved && savedMarkOn;
        const isRemoval = ev.route === Route.patchRemove;
        const applied = isRemoval ? removedPatches.get(ev) : undefined;
        const wornH = applied && ev.timeH - applied.timeH;
        const editOpen = isEditing && !selectMode;
        return (
            <div
                key={ev.id}
                data-event-id={ev.id}
                className="border-b-(length:--hairline) border-[var(--border)] last:border-b-0"
            >
                {/* A button, so a keyboard reaches every record: it opens the
                    record's form, or in select mode ticks it. The drawing at its
                    head says the route, which the first line alone does not when
                    gel, patch, tablet and pill all read "Estradiol (E2)". */}
                <button
                    type="button"
                    ref={el => {
                        if (isSaved) savedRowRef.current = el;
                        if (isEditing) editingRowRef.current = el;
                    }}
                    onClick={() => {
                        if (selectMode) toggleSelected(ev.id);
                        else if (isEditing) closeEdit(ev);
                        else {
                            setEditingCheckInId(null);
                            setEditingId(ev.id);
                        }
                    }}
                    {...(selectMode
                        ? { role: 'checkbox', 'aria-checked': isSelected }
                        : { 'aria-expanded': isEditing })}
                    className={`w-[calc(100%+1rem)] py-3.5 flex items-center gap-3 text-start cursor-pointer -mx-2 px-2 rounded-md ${isSaved ? 'row-wash' : ''} ${isMarked ? 'bg-[var(--accent-subtle)]' : `hover:bg-[var(--surface-hover)] ${isEditing || (selectMode && isSelected) ? 'bg-[var(--surface-hover)]' : ''}`}`}
                >
                    {selectMode ? (
                        <span
                            data-checked={isSelected ? 'true' : undefined}
                            className={`check-dot inline-flex shrink-0 items-center justify-center w-4 h-4 rounded-full border ${isSelected ? 'bg-[var(--accent)] border-[var(--accent-ink)]' : 'border-[var(--ink-rule-color)]'}`}
                        >
                            <Tick
                                on={isSelected}
                                size={11}
                                strokeWidth={2.5}
                                tone="current"
                                className="text-[var(--on-accent)]"
                            />
                        </span>
                    ) : null}
                    <Doodle name={ev.route} size={1.75} asleep={isFuture} />
                    <div className="flex-1 min-w-0">
                        {/* Let the time move down when a large label needs the full line. */}
                        <div className="flex flex-wrap items-center gap-x-2">
                            <div className="flex min-w-0 flex-auto flex-wrap items-baseline gap-x-2">
                                <span className="font-medium text-[var(--text)] [overflow-wrap:anywhere] text-sm">
                                    {isRemoval ? t('route.patchRemove') : drugLabel(ev.ester, t)}
                                </span>
                                {ev.reconstructedBatchId && (
                                    <span className={`text-xs ${muted}`}>{t('history.past.reconstructed')}</span>
                                )}
                                {wornH !== undefined && (
                                    <span className={`text-xs [overflow-wrap:anywhere] ${muted}`}>
                                        {t('timeline.patch_worn').replace(
                                            '{d}',
                                            `${formatWearDays(wornH / 24, locale)} ${t('unit.day_short')}`,
                                        )}
                                    </span>
                                )}
                            </div>
                            <span className="ms-auto inline-flex shrink-0 items-center gap-1 text-xs tabular-nums text-[var(--text-muted)]">
                                {isSaved && <Tick on={savedMarkOn} size={14} />}
                                {formatTime(new Date(ev.timeH * 3600000))}
                            </span>
                        </div>
                        {/* A removal is the one line: its route is its name,
                            and it has no amount of its own. */}
                        {!isRemoval && (
                            <div className="mt-1 flex flex-wrap items-baseline gap-x-3 text-xs tabular-nums text-[var(--text-muted)]">
                                <span className="truncate">{t(`route.${ev.route}`)}</span>
                                {ev.extras[ExtraKey.releaseRateUGPerDay] ? (
                                    <>
                                        <span className="text-[var(--text)]">{`${formatRecordSummary(ev.extras[ExtraKey.releaseRateUGPerDay], locale)} µg/d`}</span>
                                    </>
                                ) : (
                                    <>
                                        <span className="text-[var(--text)] font-medium">{`${formatRecordSummary(ev.doseMG.toFixed(2), locale)} mg`}</span>
                                        {ev.ester !== Ester.E2 && isEstradiolEster(ev.ester) && (
                                            <span className="opacity-70">
                                                {`(${fill(t('label.equivalent'), { hormone: t('label.e2') })} ${formatRecordSummary((ev.doseMG * getToE2Factor(ev.ester)).toFixed(2), locale)} mg)`}
                                            </span>
                                        )}
                                        {isTestosteroneEster(ev.ester) && ev.ester !== Ester.T && (
                                            <span className="opacity-70">
                                                {`(${fill(t('label.equivalent'), { hormone: t('label.t') })} ${formatRecordSummary((ev.doseMG * getToE2Factor(ev.ester)).toFixed(2), locale)} mg)`}
                                            </span>
                                        )}
                                    </>
                                )}
                                {ev.route === Route.patchApply &&
                                    typeof ev.extras[ExtraKey.patchWearH] === 'number' &&
                                    ev.extras[ExtraKey.patchWearH]! > 0 && (
                                        <>
                                            <span className="text-[var(--text)]">{`${formatWearDays(ev.extras[ExtraKey.patchWearH]! / 24, locale)} ${t('unit.day_short')}`}</span>
                                        </>
                                    )}
                                {ev.site && isSiteRotationRoute(ev.route) && isAdministrationSite(ev.site) && (
                                    <span className="truncate">{t(siteTranslationKey(ev.site))}</span>
                                )}
                            </div>
                        )}
                    </div>
                    {!selectMode && (
                        <ChevronDown size={16} className={`chev ${muted} shrink-0 ${isEditing ? 'rotate-180' : ''}`} />
                    )}
                </button>

                <div className="disclosure" data-open={editOpen} {...inertWhen(!editOpen)}>
                    <div className="disclosure-inner">
                        {/* Mounted only for the row being edited — with hundreds of
                            records, keeping every row's form mounted (even collapsed
                            to zero height) made every dose add/edit re-render all of
                            them at once. */}
                        {editOpen && (
                            <div className="pb-4 pt-1">
                                <DoseForm
                                    eventToEdit={ev}
                                    onSave={async e => {
                                        if (!(await onUpdateEvent(e)) || !isMounted()) return false;
                                        setEditingId(null);
                                        markSaved(e);
                                        return true;
                                    }}
                                    onCancel={() => closeEdit(ev)}
                                    onDelete={async id => {
                                        // The form calls onCancel after this, and the
                                        // row is going: nothing to hand focus back to.
                                        editingRowRef.current = null;
                                        if (!(await onDeleteEvent(id)) || !isMounted()) return false;
                                        setEditingId(null);
                                        return true;
                                    }}
                                    templates={doseTemplates}
                                    onSaveTemplate={onSaveTemplate}
                                    onDeleteTemplate={onDeleteTemplate}
                                    isInline={true}
                                    hideHeader={true}
                                    events={allEvents}
                                />
                            </div>
                        )}
                    </div>
                </div>
            </div>
        );
    };

    const renderCheckInRow = (entry: DailyCheckIn) => {
        const isEditing = editingCheckInId === entry.id && !selectMode;
        const meta = MOOD_META[entry.mood];
        const tagSummary = [...entry.tags.map(tag => t(`checkIn.tag.${tag}`)), ...(entry.customTags ?? [])].join(', ');
        const canEdit = !!(onSaveCheckIn && onDeleteCheckIn && onAddCustomCheckInTag && onRemoveCustomCheckInTag);
        return (
            <div
                key={`checkin-${entry.id}`}
                data-checkin-id={entry.id}
                className="border-b-(length:--hairline) border-[var(--border)] last:border-b-0"
            >
                <button
                    ref={el => {
                        if (isEditing) editingCheckInRowRef.current = el;
                    }}
                    type="button"
                    disabled={!canEdit}
                    onClick={event => {
                        setEditingId(null);
                        if (isEditing) {
                            closeCheckInEdit(false);
                        } else {
                            editingCheckInRowRef.current = event.currentTarget;
                            setEditingCheckInId(entry.id);
                        }
                    }}
                    aria-expanded={isEditing}
                    className={`w-[calc(100%+1rem)] py-3.5 flex items-center gap-3 text-start cursor-pointer -mx-2 px-2 rounded-md hover:bg-[var(--surface-hover)] ${isEditing ? 'bg-[var(--surface-hover)]' : ''}`}
                >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--accent-subtle)] text-[var(--accent-ink)]">
                        <Icon name={meta.glyph} size={20} />
                    </span>
                    <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2">
                            <span className="font-medium text-[var(--text)] text-sm">{t(meta.labelKey)}</span>
                            <span className="ms-auto shrink-0 text-xs tabular-nums text-[var(--text-muted)]">
                                {formatTime(new Date(entry.timeH * 3600000))}
                            </span>
                        </div>
                        {(tagSummary || entry.note) && (
                            <p className="mt-1 text-xs text-[var(--text-muted)] [overflow-wrap:anywhere]">
                                {tagSummary && entry.note ? `${tagSummary} — ${entry.note}` : tagSummary || entry.note}
                            </p>
                        )}
                    </div>
                    {canEdit && (
                        <ChevronDown size={16} className={`chev ${muted} shrink-0 ${isEditing ? 'rotate-180' : ''}`} />
                    )}
                </button>
                {canEdit && (
                    <div className="disclosure" data-open={isEditing} {...inertWhen(!isEditing)}>
                        <div className="disclosure-inner">
                            <NativeBackScope active={isEditing}>
                                {isEditing && (
                                    <div className="pb-4 pt-2">
                                        <DailyCheckInEditor
                                            key={`${entry.date}-${entry.updatedAt ?? entry.id}`}
                                            date={entry.date}
                                            existing={entry}
                                            customTags={customCheckInTags}
                                            onSave={onSaveCheckIn}
                                            onDelete={async id => {
                                                const ok = await onDeleteCheckIn(id);
                                                if (ok) editingCheckInRowRef.current = null;
                                                return ok;
                                            }}
                                            onAddCustomTag={onAddCustomCheckInTag}
                                            onRemoveCustomTag={onRemoveCustomCheckInTag}
                                            onCancel={() => closeCheckInEdit(true)}
                                            hideHeading
                                        />
                                    </div>
                                )}
                            </NativeBackScope>
                        </div>
                    </div>
                )}
            </div>
        );
    };

    // `pinned` keeps the day's label under the header while its rows scroll
    // by. Not inside the planned section: that folds, and a fold clips.
    // A pinned label paints over the rows, so it stops 4px short of them and
    // the rows take the 4px up: the focus ring stands 4px off a row, and the
    // label's own padding hid the top of it on each day's first row.
    const renderDay = (
        { key, label, events: dayEvents, checkIn }: DoseDayGroup & { checkIn?: DailyCheckIn },
        pinned: boolean,
    ) => {
        const text = <span className="text-xs font-semibold text-[var(--text-muted)]">{label}</span>;
        return (
            <div key={key} className="history-day mb-4 last:mb-0">
                {pinned ? (
                    <PinnedDayLabel headerHeight={headerHeight}>{text}</PinnedDayLabel>
                ) : (
                    <div className="pt-2 pb-1">{text}</div>
                )}
                <div className="glass-lens -mx-3 mt-1 px-3 sm:mx-0 sm:px-4">
                    {checkIn && renderCheckInRow(checkIn)}
                    {dayEvents.map(renderRow)}
                </div>
            </div>
        );
    };

    return (
        <div className="relative md:pb-32">
            <PageHeader
                reflow
                onHeightChange={setHeaderHeight}
                title={t('timeline.title')}
                subtitle={
                    selectMode
                        ? t('timeline.selected').replace('{n}', String(selectedIds.size))
                        : totalRecords === 1
                          ? t('timeline.records_one')
                          : t('timeline.records_n').replace('{n}', String(totalRecords))
                }
                actions={
                    selectMode ? (
                        <>
                            <button
                                type="button"
                                onClick={toggleSelectAll}
                                aria-label={t('timeline.select_all')}
                                className={`${headerBtn} ${muted} ${iconOnNarrow}`}
                            >
                                <Select size={15} strokeWidth={1.5} />
                                <span className={labelOnWide}>{t('timeline.select_all')}</span>
                            </button>
                            <button
                                type="button"
                                onClick={handleDeleteSelected}
                                disabled={!selectedIds.size}
                                className={`${headerBtn} text-[var(--danger)] disabled:opacity-40`}
                            >
                                <Trash size={15} strokeWidth={1.5} className={labelOnWide} />
                                <span>
                                    {t('btn.delete')}
                                    {selectedIds.size ? ` (${selectedIds.size})` : ''}
                                </span>
                            </button>
                            <button type="button" onClick={exitSelectMode} className={`${headerBtn} ${muted}`}>
                                <span>{t('btn.cancel')}</span>
                            </button>
                        </>
                    ) : (
                        <>
                            {totalRecords > 0 && (
                                <button
                                    type="button"
                                    onClick={enterSelectMode}
                                    aria-label={t('timeline.select')}
                                    className={`${headerBtn} ${muted} ${iconOnNarrow}`}
                                >
                                    <Select size={15} strokeWidth={1.5} />
                                    <span className={labelOnWide}>{t('timeline.select')}</span>
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => (isQuickAddOpen ? closeQuickAdd() : setIsQuickAddOpen(true))}
                                aria-expanded={isQuickAddOpen}
                                aria-controls={quickAddId}
                                className={loggingHeaderActionAccent}
                            >
                                <AddCancelLabel
                                    wrap
                                    open={isQuickAddOpen}
                                    add={t('btn.add')}
                                    cancel={t('btn.cancel')}
                                />
                            </button>
                        </>
                    )
                }
            />

            {/* Said aloud when a save is marked, for anyone who cannot see the tick. */}
            <p className="sr-only" aria-live="polite">
                {savedMarkOn ? t('timeline.saved') : ''}
            </p>

            {/* Inert while closed, so a keyboard does not tab through a form it cannot see. */}
            <div id={quickAddId} className="disclosure mt-4" data-open={isQuickAddOpen} {...inertWhen(!isQuickAddOpen)}>
                <div className="disclosure-inner">
                    <div className={`${PAGE_COLUMN} mb-6`}>
                        <div className="glass-lens p-4 sm:p-5">
                            <div className="flex items-center justify-between gap-4 py-2">
                                <div>
                                    <p className={`text-sm font-medium ${on}`}>{t('timeline.batch')}</p>
                                    <p id={`${quickAddId}-batch-hint`} className={`text-xs ${muted} mt-0.5`}>
                                        {fill(t('timeline.batch_desc'), { plan: t('plan.title') })}
                                    </p>
                                </div>
                                <Switch
                                    checked={batchOn}
                                    onChange={setBatchOn}
                                    label={t('timeline.batch')}
                                    describedBy={`${quickAddId}-batch-hint`}
                                />
                            </div>
                            {batchOn && (
                                <div className="pb-4 pt-1 animate-[fade-in_var(--duration-base)_var(--ease-standard)] motion-reduce:animate-none">
                                    <div className="grid grid-cols-2 gap-3">
                                        <Stepper
                                            label={t('timeline.batch_interval')}
                                            value={batchIntervalDays}
                                            onChange={setBatchIntervalDays}
                                            min={0.25}
                                            step={intervalStep}
                                            inputStep="0.25"
                                            decimalLocale={locale}
                                            error={intervalError}
                                        />
                                        <Stepper
                                            label={t('timeline.batch_count')}
                                            value={batchCount}
                                            onChange={setBatchCount}
                                            min={2}
                                            max={MAX_BATCH_COUNT}
                                            step={() => 1}
                                            inputStep="1"
                                            decimalLocale={locale}
                                            error={countError}
                                        />
                                    </div>
                                    <p className={`mt-3 flex items-start gap-2 text-xs ${muted}`}>
                                        <span className="icon-line">
                                            <Repeat size={14} />
                                        </span>
                                        <span>{batchHint}</span>
                                    </p>
                                </div>
                            )}
                            <NativeBackScope active={isQuickAddOpen}>
                                <DoseForm
                                    // Force remount on open so the default date resets to "now" (this row never unmounts, only collapses via CSS).
                                    key={isQuickAddOpen ? 'open' : 'closed'}
                                    eventToEdit={null}
                                    onSave={handleQuickSave}
                                    onCancel={closeQuickAdd}
                                    onDelete={async () => false}
                                    templates={doseTemplates}
                                    onSaveTemplate={onSaveTemplate}
                                    onDeleteTemplate={onDeleteTemplate}
                                    saveBlockedReason={
                                        batchOn && !batchIsValid ? t('timeline.batch_check_fields') : undefined
                                    }
                                    isInline={true}
                                    events={events ?? allEvents}
                                    quickDoses={quickDoses}
                                    onAddQuickDose={onAddQuickDose}
                                    onDeleteQuickDose={onDeleteQuickDose}
                                    onAddPastDoses={onAddPastDoses}
                                />
                            </NativeBackScope>
                        </div>
                    </div>
                </div>
            </div>

            {/* The same empty state the Overview has, ending in the one thing
                to do here. Not while the form is open: it is already doing it. */}
            {groupedEvents.length === 0 && checkIns.length === 0 && !isQuickAddOpen && (
                <div className={`${PAGE_COLUMN} py-6`}>
                    <div className="glass-lens glass-lens-hero flex flex-col items-center text-center py-14 px-6">
                        <LogDoodle className="w-24 h-auto mb-6" />
                        <p className={`text-base font-semibold ${on} mb-1.5`}>{t('home.empty_title')}</p>
                        <p className={`text-sm ${muted} mb-6 max-w-xs text-balance`}>{t('home.empty_subtitle')}</p>
                        <button
                            type="button"
                            onClick={() => setIsQuickAddOpen(true)}
                            className="btn-primary h-auto min-h-9 max-w-full py-2 [overflow-wrap:anywhere] logging-touch-target"
                        >
                            {t('home.empty_cta')}
                        </button>
                    </div>
                </div>
            )}

            {plannedCount > 0 && (
                <div className={`${PAGE_COLUMN} mb-4`}>
                    <div className="glass-lens px-4 py-1">
                        <button
                            type="button"
                            onClick={() => setPlannedOpen(o => !o)}
                            aria-expanded={plannedOpen}
                            className="w-full min-h-11 flex items-center gap-2 py-3 text-start"
                        >
                            <span className={`text-xs font-semibold ${muted}`}>{t('timeline.future')}</span>
                            <span className={`text-xs tabular-nums ${muted}`}>{plannedCount}</span>
                            <ChevronDown
                                size={16}
                                className={`chev ${muted} shrink-0 ms-auto ${plannedOpen ? 'rotate-180' : ''}`}
                            />
                        </button>
                        <div className="disclosure -mx-3" data-open={plannedOpen} {...inertWhen(!plannedOpen)}>
                            <div className="disclosure-inner">
                                <NativeBackScope active={plannedOpen}>
                                    <div className="px-3 pb-3">{plannedDays.map(day => renderDay(day, false))}</div>
                                </NativeBackScope>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {availableRoutes.length + (checkIns.length > 0 ? 1 : 0) > 1 && !selectMode && (
                <div
                    ref={filterBarRef}
                    className={`${PAGE_COLUMN} mb-3 flex items-center gap-2 overflow-x-auto scrollbar-hide py-1`}
                >
                    <button
                        type="button"
                        aria-pressed={activeRouteFilter === 'all'}
                        onClick={() => setRouteFilter('all')}
                        className="filter-pill"
                    >
                        {t('history.filter_all')}
                    </button>
                    {checkIns.length > 0 && (
                        <button
                            type="button"
                            aria-pressed={activeRouteFilter === 'check-ins'}
                            onClick={() => setRouteFilter('check-ins')}
                            className="filter-pill"
                        >
                            {t('checkIn.chart_label')}
                        </button>
                    )}
                    {availableRoutes.map(route => (
                        <button
                            key={route}
                            type="button"
                            aria-pressed={activeRouteFilter === route}
                            onClick={() => setRouteFilter(route)}
                            className="filter-pill"
                        >
                            {t(`route.${route}`)}
                        </button>
                    ))}
                </div>
            )}

            {!selectMode &&
                checkIns.length > 0 &&
                (activeRouteFilter === 'all' || activeRouteFilter === 'check-ins') && (
                    <div className={`${PAGE_COLUMN} mb-4`}>
                        <CheckInInsightsCard
                            key={activeRouteFilter === 'check-ins' ? 'check-ins' : 'all'}
                            checkIns={checkIns}
                            events={events ?? allEvents}
                            plan={plan}
                            mode={activeMode}
                            nowMs={nowMs ?? nowH * 3600000}
                            defaultOpen={activeRouteFilter === 'check-ins'}
                            t={t}
                        />
                    </div>
                )}

            {historyDays.length > 0 && (
                <div ref={pastRowsRef} className={PAGE_COLUMN}>
                    {historyDays.map(day => renderDay(day, true))}
                </div>
            )}
        </div>
    );
};

export default History;
