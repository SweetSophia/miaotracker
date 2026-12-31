import { NativeBackScope } from '../hooks/useNativeBackOwner';
import { useMounted } from '../hooks/useMounted';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import PageHeader, { PAGE_COLUMN, loggingHeaderActionAccent } from '../components/PageHeader';
import { ChevronRight } from '../components/icons';
import {
    LabResult,
    CalibrationMethod,
    CalibrationResult,
    CalibrationPoint,
    DoseEvent,
    SimulationResult,
    getHormoneLevelAdvisory,
    labInModelUnit,
    rawModelAtLab,
} from '../../logic';
import { Lang } from '../i18n/translations';
import { LAB_MARKERS, isModelLab, labMarker, type LabMarker, type LabUnit } from '../domain/labMarkers';
import { LabTrend } from '../components/LabTrend';
import { measurementLabel } from '../reports/labels';
import { createDayLabelFormatter, formatTime, LOCALE_MAP } from '../utils/helpers';
import LabResultForm from '../components/LabResultForm';
import VialDoodle from '../components/VialDoodle';
import CalibrationPlot from '../components/CalibrationPlot';
import { HormoneLevelAdvisoryLine } from '../components/DoseAdvisory';
import { esterName, fill } from '../utils/regimenText';
import type { PlanItem } from '../utils/plan';
import { getLabTroughContext, getNextTroughWindow, type LabTroughContext } from '../utils/labTiming';
import {
    groupLabDraws,
    labDetailsText,
    labVsModelPct,
    reconstructedHormoneHistory,
    sinceDoseLabel,
} from '../utils/labReport';
import { useHRTMode } from '../contexts/HRTModeContext';
import { copyText } from '../utils/clipboard';
import { clinicalUnit } from '../utils/clinicalUnit';
import { AddCancelLabel, SwapLabel } from '../components/StableLabel';
import { CopyTick } from '../components/Tick';
import { scrollParent } from '../utils/scrollParent';
import { inertWhen } from '../utils/inert';
import { formatRecordPercent, formatRecordSummary } from '../utils/recordDecimal';

interface LabProps {
    t: (key: string) => string;
    isQuickAddLabOpen: boolean;
    setIsQuickAddLabOpen: (isOpen: boolean) => void;
    labResults: LabResult[];
    /** The dose log and the model run, for each lab's timing and the copied details. */
    events: DoseEvent[];
    plan?: PlanItem[];
    nowMs?: number;
    simulation: SimulationResult | null;
    onSaveLabResult: (res: LabResult[]) => Promise<boolean>;
    onDeleteLabResult: (id: string) => Promise<boolean>;
    onClearLabResults: () => void;
    calibrationMethod: CalibrationMethod;
    calibration: CalibrationResult;
    modelReady?: boolean;
    onOpenCalibrationSettings: () => void;
    lang: Lang;
}

const Lab: React.FC<LabProps> = ({
    t,
    isQuickAddLabOpen,
    setIsQuickAddLabOpen,
    labResults,
    events,
    plan = [],
    nowMs,
    simulation,
    onSaveLabResult,
    onDeleteLabResult,
    onClearLabResults,
    calibrationMethod,
    calibration,
    modelReady = true,
    onOpenCalibrationSettings,
    lang,
}) => {
    const isMounted = useMounted();
    const quickAddId = React.useId();
    const [editingLabId, setEditingLabId] = useState<string | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const { isTransmasc } = useHRTMode();

    // The add form always opens at the top of the page, so when Add is
    // tapped from further down (where the list is) the page goes back up to
    // it; otherwise the only visible change is the header pill turning into
    // Cancel. Nothing is focused, so a phone keyboard doesn't cover the date
    // row, which is often the first thing to change.
    useEffect(() => {
        if (!isQuickAddLabOpen) return;
        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        scrollParent(rootRef.current)?.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
    }, [isQuickAddLabOpen]);

    const dayLabel = useMemo(() => createDayLabelFormatter(lang), [lang]);
    const [filter, setFilter] = useState<LabMarker | null>(null);
    const newest = useMemo(() => labResults.slice().sort((a, b) => b.timeH - a.timeH), [labResults]);
    const defaultUnits = useMemo(() => {
        const units: Partial<Record<LabMarker, LabUnit>> = {};
        for (const lab of newest) units[labMarker(lab)] ??= lab.unit;
        return units;
    }, [newest]);
    const lastAssay = newest.find(r => r.assay && isModelLab(r))?.assay;
    const selected = filter && defaultUnits[filter] ? filter : null;
    const visible = useMemo(
        () => (selected ? newest.filter(lab => labMarker(lab) === selected) : newest),
        [newest, selected],
    );
    const draws = useMemo(() => groupLabDraws(visible), [visible]);

    // Copying the details: a tick while it worked, nothing on failure but the
    // button staying as it was. Nothing leaves the device but the clipboard.
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        if (!copied) return;
        const id = setTimeout(() => setCopied(false), 2000);
        return () => clearTimeout(id);
    }, [copied]);
    const copyDetails = async () => {
        try {
            await copyText(labDetailsText(visible, events, simulation, plan));
            setCopied(true);
        } catch {
            /* the clipboard was refused; the button stays as it was */
        }
    };

    const muted = 'text-[var(--text-muted)]';
    const on = 'text-[var(--text)]';

    const pointById = useMemo(() => {
        const m = new Map<string, CalibrationPoint>();
        for (const p of calibration.points) m.set(p.id, p);
        return m;
    }, [calibration.points]);

    const hasReconstructedHormoneHistory = useMemo(() => reconstructedHormoneHistory(events), [events]);

    const [mountedNowMs] = useState(() => Date.now());
    const effectiveNowMs = nowMs ?? mountedNowMs;
    const hasCal = modelReady && calibration.points.length > 0;
    const hormoneAdvisory = useMemo(() => getHormoneLevelAdvisory(labResults), [labResults]);
    const locale = LOCALE_MAP[lang];
    const nextTrough = useMemo(
        () => getNextTroughWindow(isTransmasc ? 'T' : 'E2', plan, events, effectiveNowMs),
        [effectiveNowMs, events, isTransmasc, plan],
    );
    const nextTroughLine = useMemo(() => {
        if (!nextTrough) return null;
        const drug = esterName(nextTrough.item.ester, t);
        const date = new Date(nextTrough.nextDoseMs);
        const when = nextTrough.hasClockTime
            ? date.toLocaleString(locale, {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
              })
            : date.toLocaleDateString(locale, {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
              });
        return fill(t(nextTrough.dueNow ? 'lab.trough_window.due_now' : 'lab.trough_window.before_dose'), {
            when,
            drug,
        });
    }, [locale, nextTrough, t]);
    const troughByLabId = useMemo(() => {
        const map = new Map<string, LabTroughContext>();
        for (const res of labResults) {
            const ctx = getLabTroughContext(res, events, plan);
            if (ctx) map.set(res.id, ctx);
        }
        return map;
    }, [events, labResults, plan]);

    // One-line summary of the active calibration for the settings entry row.
    // Before any usable labs exist there's no fit to show, so we fall back to
    // just the method name (a bare "×1.00" would be misleading).
    const calSummary =
        calibrationMethod === 'off'
            ? t('cal.off')
            : !hasCal
              ? t(`cal.${calibrationMethod}`)
              : [
                    t(`cal.${calibrationMethod}`),
                    `×${formatRecordSummary(calibration.scale.toFixed(2), locale)}`,
                    calibration.fitErrPct !== null
                        ? `±${formatRecordPercent(calibration.fitErrPct.toFixed(0), locale)}`
                        : null,
                ]
                    .filter(Boolean)
                    .join(', ');

    function renderReading(res: LabResult, grouped: boolean) {
        const d = new Date(res.timeH * 3600000);
        const isEditing = editingLabId === res.id;
        const marker = labMarker(res);
        const pt = marker === 'E2' ? pointById.get(res.id) : undefined;
        const isT = marker === 'T';
        // An estradiol lab the model has no level for is left out
        // of calibration, and the row says so. The reason names
        // estradiol: in transmasc mode the doses logged are
        // testosterone, so "no recent dose" would be untrue.
        // Testosterone labs are not explained here: in transmasc
        // mode nearly every lab is one, and a note on each would
        // be noise.
        const unused = modelReady && !pt && marker === 'E2';
        // E2 uses calibration points. Compare T against the raw model.
        const tModel = isT ? rawModelAtLab(simulation, res) : null;
        const measured = labInModelUnit(res);
        const cmp = pt
            ? { pred: pt.pred, pct: Math.round((pt.ratio - 1) * 100) }
            : tModel != null && measured != null
              ? { pred: tModel, pct: labVsModelPct(measured, tModel) }
              : null;
        const pct = cmp?.pct ?? 0;
        const timing = troughByLabId.get(res.id) ?? null;
        const hasReconstructedDoseByDraw = modelReady && cmp !== null && hasReconstructedHormoneHistory(res);
        return (
            <div key={res.id} className="border-b-(length:--hairline) border-[var(--border)] last:border-b-0">
                {/* Each reading opens its own editor, including within a draw. */}
                <button
                    type="button"
                    aria-expanded={isEditing}
                    className={`w-[calc(100%+1rem)] py-3.5 flex items-start gap-3 text-start cursor-pointer -mx-2 px-2 rounded-md hover:bg-[var(--surface-hover)] ${isEditing ? 'bg-[var(--surface-hover)]' : ''}`}
                    onClick={() => setEditingLabId(isEditing ? null : res.id)}
                >
                    <span
                        className={`mt-[7px] w-1.5 h-1.5 rounded-full shrink-0 ${unused ? 'bg-[var(--border-strong)]' : 'bg-[var(--accent)]'}`}
                    />
                    <span className="flex-1 min-w-0">
                        <span className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                            <span className="max-w-full text-sm [overflow-wrap:anywhere]">
                                <span className={`font-medium tabular-nums ${on}`}>
                                    {formatRecordSummary(res.concValue, locale)} {clinicalUnit(res.unit)}
                                </span>
                                <span className={muted}>
                                    {', '}
                                    {measurementLabel(marker, t)}
                                </span>
                            </span>
                            {!grouped && (
                                <span className={`ms-auto shrink-0 text-xs tabular-nums ${muted}`}>
                                    {formatTime(d)}
                                </span>
                            )}
                        </span>
                        <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                            {/* Show dose timing only for related model inputs. */}
                            <span className={`max-w-full text-xs tabular-nums [overflow-wrap:anywhere] ${muted}`}>
                                {!grouped && dayLabel(d)}
                                {timing &&
                                    `${grouped ? '' : ', '}${fill(t('lab.after_dose'), { when: sinceDoseLabel(timing.hoursSinceDose, t, locale) })}`}
                                {timing?.phase && `, ${t(`lab.phase.${timing.phase}`)}`}
                                {timing?.event.reconstructedBatchId && (
                                    <span className="mt-1 block">{t('history.past.reconstructed_context')}</span>
                                )}
                            </span>
                            {/* Compare against the raw model, as in the plot. */}
                            {cmp && (
                                <span className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-1.5 text-end text-xs tabular-nums [overflow-wrap:anywhere]">
                                    <span className={muted}>
                                        {t('cal.plot.before')} {Math.round(cmp.pred)}
                                    </span>
                                    <span
                                        className="rounded-full px-1.5 py-0.5 font-medium"
                                        style={{
                                            color: 'var(--on-accent-subtle)',
                                            background: 'var(--accent-subtle)',
                                        }}
                                    >
                                        {pct === 0
                                            ? `±${formatRecordPercent(0, locale)}`
                                            : fill(t(pct > 0 ? 'lab.ratio_above' : 'lab.ratio_below'), {
                                                  pct: Math.abs(pct),
                                              })}
                                    </span>
                                </span>
                            )}
                        </span>
                        {hasReconstructedDoseByDraw && (
                            <span className={`block text-xs ${muted} mt-1`}>{t('history.past.model_context')}</span>
                        )}
                        {unused && <span className={`block text-xs ${muted} mt-1`}>{t('lab.not_used')}</span>}
                    </span>
                </button>
                {isEditing && (
                    <div className="pb-4 pt-1">
                        <LabResultForm
                            resultToEdit={res}
                            events={events}
                            plan={plan}
                            onSave={async updated => {
                                if (!(await onSaveLabResult(updated)) || !isMounted()) return false;
                                setEditingLabId(null);
                                return true;
                            }}
                            onCancel={() => setEditingLabId(null)}
                            onDelete={async id => {
                                if (!(await onDeleteLabResult(id)) || !isMounted()) return false;
                                setEditingLabId(null);
                                return true;
                            }}
                        />
                    </div>
                )}
            </div>
        );
    }

    return (
        <div ref={rootRef} className="relative md:pb-32">
            {/* Header */}
            <PageHeader
                reflow
                title={t('lab.title')}
                actions={
                    <button
                        onClick={() => setIsQuickAddLabOpen(!isQuickAddLabOpen)}
                        aria-expanded={isQuickAddLabOpen}
                        aria-controls={quickAddId}
                        className={loggingHeaderActionAccent}
                    >
                        <AddCancelLabel
                            wrap
                            open={isQuickAddLabOpen}
                            add={t('lab.add_title')}
                            cancel={t('btn.cancel')}
                        />
                    </button>
                }
            />

            {/* Expandable add form */}
            <div
                id={quickAddId}
                className="disclosure"
                data-open={isQuickAddLabOpen}
                aria-hidden={!isQuickAddLabOpen}
                {...inertWhen(!isQuickAddLabOpen)}
            >
                <div className="disclosure-inner">
                    <div className={`${PAGE_COLUMN} mt-3 mb-5`}>
                        <div className="glass-lens p-4 sm:p-5">
                            <NativeBackScope active={isQuickAddLabOpen}>
                                <LabResultForm
                                    // Force remount on open so the values clear and the date resets to "now" (this row never unmounts, only collapses via CSS).
                                    key={isQuickAddLabOpen ? 'open' : 'closed'}
                                    resultToEdit={null}
                                    events={events}
                                    plan={plan}
                                    defaultUnits={defaultUnits}
                                    defaultAssay={lastAssay}
                                    onSave={async res => {
                                        if (!(await onSaveLabResult(res)) || !isMounted()) return false;
                                        setFilter(null);
                                        setIsQuickAddLabOpen(false);
                                        return true;
                                    }}
                                    onCancel={() => setIsQuickAddLabOpen(false)}
                                    onDelete={async () => false}
                                />
                            </NativeBackScope>
                        </div>
                    </div>
                </div>
            </div>

            <div className={`${PAGE_COLUMN} mt-3 space-y-4`}>
                {hormoneAdvisory && (
                    <div className="glass-lens px-4 py-3">
                        <HormoneLevelAdvisoryLine advisory={hormoneAdvisory} t={t} />
                    </div>
                )}

                {/* Calibration settings entry — always available; how labs feed the estimate */}
                <button
                    onClick={onOpenCalibrationSettings}
                    className="glass-lens -mx-3 flex w-[calc(100%+1.5rem)] items-center justify-between gap-3 px-3 py-4 text-start hover:bg-[var(--glass-lens-hover)] sm:mx-0 sm:w-full sm:px-4"
                >
                    <div className="min-w-0">
                        <p className={`text-sm font-medium ${on}`}>{t('cal.settings')}</p>
                        {modelReady && <p className={`text-xs ${muted} mt-0.5 tabular-nums`}>{calSummary}</p>}
                    </div>
                    <ChevronRight size={16} className={`${muted} shrink-0`} />
                </button>

                {nextTroughLine && (
                    <div className="glass-lens -mx-3 px-3 py-3.5 sm:mx-0 sm:px-4">
                        <p className={`text-xs font-medium ${muted}`}>{t('lab.trough_window.title')}</p>
                        <p className={`mt-1 text-sm ${on} [overflow-wrap:anywhere]`}>{nextTroughLine}</p>
                        <p className={`mt-1 text-xs ${muted}`}>{t('lab.trough_window.note')}</p>
                    </div>
                )}

                {/* Lab results list. */}
                {labResults.length === 0 ? (
                    <div className="glass-lens glass-lens-hero flex flex-col items-center py-14 px-6 text-center">
                        <VialDoodle className="w-24 h-auto mb-6" />
                        <p className={`text-base font-semibold ${on} mb-1.5`}>{t('lab.empty')}</p>
                        {!isTransmasc && (
                            <p className={`text-sm ${muted} max-w-xs text-balance`}>
                                {t('onboarding.how_calibrate_desc')}
                            </p>
                        )}
                        {!isQuickAddLabOpen && (
                            <button
                                onClick={() => setIsQuickAddLabOpen(true)}
                                className="btn-primary mt-6 h-auto min-h-9 max-w-full py-2 [overflow-wrap:anywhere] logging-touch-target"
                            >
                                {t('lab.add_title')}
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="glass-lens -mx-3 px-3 py-1 sm:mx-0 sm:px-4">
                        <div role="group" aria-label={t('report.hormones')} className="flex flex-wrap gap-2 py-3">
                            {[null, ...LAB_MARKERS.filter(marker => defaultUnits[marker])].map(marker => (
                                <button
                                    key={marker ?? 'all'}
                                    type="button"
                                    aria-pressed={selected === marker}
                                    aria-label={
                                        marker === 'E2' || marker === 'T'
                                            ? measurementLabel(marker, t) + ' (' + marker + ')'
                                            : marker
                                              ? measurementLabel(marker, t)
                                              : t('history.filter_all')
                                    }
                                    onClick={() => {
                                        setFilter(marker);
                                        setEditingLabId(null);
                                        setCopied(false);
                                    }}
                                    className="logging-touch-target rounded-full border border-[var(--border)] px-3 py-1.5 text-sm aria-pressed:bg-[var(--accent-subtle)] aria-pressed:text-[var(--on-accent-subtle)]"
                                >
                                    {marker ?? t('history.filter_all')}
                                </button>
                            ))}
                        </div>
                        {selected && <LabTrend marker={selected} labs={visible} />}
                        {draws.map(draw => {
                            const grouped = draw.length > 1;
                            const drawn = new Date(draw[0].timeH * 3600000);
                            return (
                                <section
                                    key={draw[0].id}
                                    className="border-t-(length:--hairline) border-[var(--border)]"
                                >
                                    {grouped && (
                                        <h3 className="pt-3 text-sm font-medium text-[var(--text-muted)]">
                                            {dayLabel(drawn)}, {formatTime(drawn)}
                                        </h3>
                                    )}
                                    {draw.map(res => renderReading(res, grouped))}
                                </section>
                            );
                        })}

                        {/* A filtered list must never offer to erase hidden results. */}
                        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-4">
                            <button
                                onClick={copyDetails}
                                className="logging-touch-target inline-flex max-w-full items-center gap-1 text-start text-sm font-medium text-[var(--accent-ink)] [overflow-wrap:anywhere]"
                            >
                                <CopyTick copied={copied} size={14} />
                                <SwapLabel show={copied} off={t('lab.copy_details')} on={t('lab.copied')} />
                            </button>
                            {!selected && (
                                <button
                                    onClick={onClearLabResults}
                                    className="logging-touch-target ms-auto max-w-full text-end text-sm font-medium text-[var(--danger)] [overflow-wrap:anywhere]"
                                >
                                    {t('lab.clear_all')}
                                </button>
                            )}
                        </div>
                    </div>
                )}

                {/* How the labs sit against the model, before and after calibration */}
                {hasCal && (!selected || selected === 'E2') && (
                    <div className="glass-lens -mx-3 p-4 sm:mx-0 sm:p-5">
                        <CalibrationPlot calibration={calibration} t={t} lang={lang} />
                    </div>
                )}
            </div>
        </div>
    );
};

export default Lab;
