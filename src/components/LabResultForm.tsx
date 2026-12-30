import { useNativeBackOwner } from '../hooks/useNativeBackOwner';
import React, { useState, useRef, useId, useMemo } from 'react';
import { useTranslation } from '../contexts/LanguageContext';
import { useDialog } from '../contexts/DialogContext';
import { useHRTMode } from '../contexts/HRTModeContext';
import { LAB_MARKERS, LAB_UNITS, labMarker, isModelMarker, type LabMarker, type LabUnit } from '../domain/labMarkers';
import { DoseEvent, LabResult, LabAssay, LAB_ASSAYS, convertToPgMl, convertToNgDl } from '../../logic';
import { Check, Trash } from './icons';
import { v4 as uuidv4 } from 'uuid';
import DateTimePicker from './DateTimePicker';
import CustomSelect, { SelectChevron } from './CustomSelect';
import Segmented from './Segmented';
import { LOCALE_MAP } from '../utils/helpers';
import { clinicalUnit } from '../utils/clinicalUnit';
import { sinceDoseLabel } from '../utils/labReport';
import { getLabTroughContextForTime, type LabHormone } from '../utils/labTiming';
import type { PlanItem } from '../utils/plan';
import { esterName, fill } from '../utils/regimenText';
import {
    formatRecordDecimal,
    formatRecordSummary,
    parseRecordDecimal,
    type RecordDecimal,
} from '../utils/recordDecimal';

type Draft = { marker: LabMarker; value: string; unit: LabUnit };

interface LabResultFormProps {
    resultToEdit?: LabResult | null;
    events?: DoseEvent[];
    plan?: PlanItem[];
    onSave: (results: LabResult[]) => Promise<boolean>;
    onCancel: () => void;
    onDelete?: (id: string) => Promise<boolean>;
    defaultUnits?: Partial<Record<LabMarker, LabUnit>>;
    /** Previous E2/T method, for the original two-field form only. */
    defaultAssay?: LabAssay;
}

// "Not sure" is stored as no assay at all.
type AssayChoice = LabAssay | 'unknown';
const ASSAY_CHOICES: AssayChoice[] = ['unknown', ...LAB_ASSAYS];
const withAssay = (choice: AssayChoice) => (choice === 'unknown' ? {} : { assay: choice });

const divider = 'border-b-(length:--hairline) border-[var(--border)]';

// A datetime-local input value in local time, which is what the picker edits.
const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

// A lab value worth saving: a real number above zero. Calibration drops a zero
// anyway, so Save stays disabled rather than accepting one and doing nothing.
const positiveLabValue = (parsed: RecordDecimal): number | null =>
    parsed.kind === 'number' && parsed.value > 0 ? parsed.value : null;

// The same value in the hormone's other unit, for display only. A number in
// the wrong unit is 3.67× (estradiol) or 29× (testosterone) off, and seeing
// "≈ 41 pg/mL" beside a 150 meant as pg/mL is what catches the slip.
const fmtApprox = (v: number) => (v >= 100 ? String(Math.round(v)) : v >= 1 ? v.toFixed(1) : v.toFixed(2));
const otherUnitReading = (value: number, unit: LabUnit, marker: LabMarker, locale: string): string | null => {
    if (!isModelMarker(marker)) return null;
    const other = LAB_UNITS[marker].find(u => u !== unit);
    if (!other) return null;
    const toBase = marker === 'T' ? convertToNgDl : convertToPgMl;
    // Round with the shared thresholds, then reuse the cached record-decimal
    // formatting, so the mark follows the app locale ("40,9" in ru) without
    // building a NumberFormat per row.
    const approx = Number(fmtApprox(toBase(value, unit) / toBase(1, other)));
    return `≈ ${formatRecordDecimal(approx, locale)} ${clinicalUnit(other)}`;
};

const HormoneValueField: React.FC<{
    label: string;
    focusOnAdd: boolean;
    marker: LabMarker;
    unit: LabUnit;
    onUnitChange: (u: LabUnit) => void;
    value: string;
    amount: number | null;
    error: string | null;
    /** Shown only after the field is left with an unfinished value. */
    blurHint: string | null;
    locale: string;
    onValueChange: (v: string) => void;
}> = ({ label, focusOnAdd, marker, unit, onUnitChange, value, amount, error, blurHint, locale, onValueChange }) => {
    const id = useId();
    const errorId = useId();
    // An unfinished prefix is quiet while the person is typing; leaving the
    // field with one shows the hint, since Save is disabled without anything
    // else explaining why.
    const [isFocused, setIsFocused] = useState(false);
    const shownError = error ?? (!isFocused && blurHint ? blurHint : null);
    const reading = amount === null ? null : otherUnitReading(amount, unit, marker, locale);
    const units = LAB_UNITS[marker];
    return (
        <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <label htmlFor={id} className="text-sm text-[var(--text)] [overflow-wrap:anywhere]">
                    {label}
                </label>
                {units.length === 1 ? (
                    <span className="text-sm text-[var(--text-muted)]">{clinicalUnit(unit)}</span>
                ) : (
                    <Segmented<LabUnit>
                        options={units.map(u => ({ id: u, label: clinicalUnit(u) }))}
                        value={unit}
                        onChange={onUnitChange}
                        aria-label={label}
                    />
                )}
            </div>
            {/* The other-unit reading sits inside the field, so it appears
                as you type without pushing the rows below it down. */}
            <div className="relative">
                <input
                    id={id}
                    type="text"
                    inputMode="decimal"
                    autoFocus={focusOnAdd}
                    placeholder="0.0"
                    value={value}
                    onChange={e => onValueChange(e.target.value)}
                    onFocus={() => setIsFocused(true)}
                    onBlur={() => setIsFocused(false)}
                    aria-invalid={shownError ? true : undefined}
                    aria-describedby={shownError ? errorId : undefined}
                    className="input-base w-full text-[var(--text)] placeholder:text-[var(--text-muted)] tabular-nums"
                    style={{ fontSize: '16px', paddingInlineEnd: reading ? '7.5rem' : undefined }}
                />
                {reading && (
                    <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs text-[var(--text-muted)] tabular-nums">
                        {reading}
                    </span>
                )}
            </div>
            {shownError && (
                <p id={errorId} className="field-hint is-error">
                    {shownError}
                </p>
            )}
        </div>
    );
};

const LabResultForm: React.FC<LabResultFormProps> = ({
    resultToEdit,
    events = [],
    plan = [],
    onSave,
    onCancel,
    onDelete,
    defaultUnits = {},
    defaultAssay,
}) => {
    const { t, lang } = useTranslation();
    const { isTransmasc } = useHRTMode();
    const locale = LOCALE_MAP[lang] ?? 'en-US';
    const { showDialog } = useDialog();
    const [dateStr, setDateStr] = useState('');
    const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);

    const blank = (marker: LabMarker): Draft => ({
        marker,
        value: '',
        unit: defaultUnits[marker] ?? LAB_UNITS[marker][0],
    });
    const [fields, setFields] = useState<Draft[]>([]);
    const [chosenAssay, setAssay] = useState<AssayChoice>();
    // A previous E2/T method says nothing about an expanded panel. Record
    // a method for the whole draw only when the person explicitly picks one.
    const assay = chosenAssay ?? (fields.length <= 2 ? defaultAssay : undefined) ?? 'unknown';

    // Initialize from the record, by adjusting state during render (the React
    // pattern for reacting to prop changes; React 18 has no stable
    // useEffectEvent). The initializer runs whenever the record object is
    // replaced — reopening after a save or a remote same-id update picks up
    // the new result — but not on a language-only change, which preserves the
    // draft the person is typing; the parser accepts either decimal mark in
    // text that was already typed.
    // The prop is optional as well as nullable, so normalize before comparing:
    // an omitted prop must still run the add-date setup once.
    const record = resultToEdit ?? null;
    const [initializedFor, setInitializedFor] = useState<LabResult | null | undefined>(undefined);
    if (initializedFor !== record) {
        setInitializedFor(record);
        if (record) {
            setDateStr(toLocalInput(new Date(record.timeH * 3600000)));
            setFields([
                { marker: labMarker(record), value: formatRecordDecimal(record.concValue, locale), unit: record.unit },
            ]);
            setAssay(record.assay ?? 'unknown');
        } else {
            setDateStr(toLocalInput(new Date()));
            setAssay(undefined);
            setFields([blank('E2'), blank('T')]);
        }
    }

    const remaining = LAB_MARKERS.filter(marker => !fields.some(field => field.marker === marker));
    const updateField = (index: number, change: Partial<Pick<Draft, 'unit' | 'value'>>) =>
        setFields(previous => previous.map((field, i) => (i === index ? { ...field, ...change } : field)));
    const parsed = fields.map(field => parseRecordDecimal(field.value, locale));
    const amounts = parsed.map(positiveLabValue);
    const formatError = t('error.decimalFormat').replace('{example}', formatRecordDecimal(1.5, locale));
    // Malformed text announces immediately. Unfinished prefixes like "0,"
    // (the parser's 'incomplete') are normal mid-typing states: quiet while
    // the field is focused, the same format hint once it is left blurred.
    const errorFor = (input: RecordDecimal): string | null => {
        if (input.kind === 'invalid') return formatError;
        return input.kind === 'number' && input.value <= 0 ? t('error.nonPositive') : null;
    };
    const blurHintFor = (input: RecordDecimal): string | null => (input.kind === 'incomplete' ? formatError : null);
    // A field left empty is fine, and so is a positive value. Anything else —
    // malformed text or an unfinished prefix like "0," — keeps Save disabled,
    // rather than saving the other field and silently dropping this one.
    const canSave =
        amounts.some(value => value !== null) &&
        parsed.every((input, i) => input.kind === 'empty' || amounts[i] !== null);

    // A collapsed or filtered-out editor must not leave a delete prompt
    // targeting a reading that is no longer visible.
    const dismissDelete = useRef<(() => void) | null>(null);
    React.useLayoutEffect(() => () => dismissDelete.current?.(), []);
    const saving = useRef(false);
    useNativeBackOwner(() => {
        if (!saving.current) onCancel();
    });
    const handleSave = async () => {
        if (saving.current) return;
        saving.current = true;
        try {
            if (!dateStr || !canSave) return;
            // Editing a reading alone must preserve the exact draw (including
            // seconds or the second occurrence of a repeated local time).
            const sameDraw = record && dateStr === toLocalInput(new Date(record.timeH * 3600000));
            const timeH = sameDraw ? record.timeH : new Date(dateStr).getTime() / 3600000;
            if (!Number.isFinite(timeH)) return;
            const drawId = sameDraw ? record.drawId : uuidv4();
            const results: LabResult[] = [];
            fields.forEach(({ marker, unit }, i) => {
                const concValue = amounts[i];
                if (concValue !== null)
                    results.push({
                        id: record?.id ?? uuidv4(),
                        timeH,
                        concValue,
                        unit,
                        analyte: marker,
                        ...(drawId ? { drawId } : {}),
                        ...withAssay(assay),
                    });
            });
            await onSave(results);
        } finally {
            saving.current = false;
        }
    };

    const formatWhen = (d: Date) =>
        d.toLocaleString(locale, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    const label = (marker: LabMarker) =>
        t(marker === 'E2' ? 'lab.value' : marker === 'T' ? 'lab.value_t' : `lab.marker.${marker}`);
    const drawTimeH = useMemo(() => {
        if (!dateStr) return null;
        if (record && dateStr === toLocalInput(new Date(record.timeH * 3600000))) return record.timeH;
        const parsedMs = new Date(dateStr).getTime();
        return Number.isFinite(parsedMs) ? parsedMs / 3_600_000 : null;
    }, [dateStr, record]);
    const timingHormone: LabHormone | null = (() => {
        if (record) {
            const marker = labMarker(record);
            return marker === 'E2' || marker === 'T' ? marker : null;
        }
        const hasE2 = fields.some((field, i) => field.marker === 'E2' && amounts[i] !== null);
        const hasT = fields.some((field, i) => field.marker === 'T' && amounts[i] !== null);
        const hasNonModel = fields.some((field, i) => !isModelMarker(field.marker) && amounts[i] !== null);
        if (hasE2 && !hasT) return 'E2';
        if (hasT && !hasE2) return 'T';
        if (!hasE2 && !hasT && hasNonModel) return null;
        return isTransmasc ? 'T' : 'E2';
    })();
    const drawTiming = useMemo(() => {
        if (drawTimeH === null || timingHormone === null) return null;
        return getLabTroughContextForTime(drawTimeH, timingHormone, events, plan);
    }, [drawTimeH, events, plan, timingHormone]);

    return (
        <div className="flex flex-col h-full">
            <div className="flex-1">
                {/* Date row */}
                <button
                    type="button"
                    onClick={() => setIsDatePickerOpen(v => !v)}
                    className={`w-full flex items-center justify-between py-[18px] ${divider} text-start`}
                >
                    <span className="text-sm text-[var(--text)] [overflow-wrap:anywhere]">{t('lab.date')}</span>
                    <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
                        <span className="text-sm tabular-nums">{dateStr ? formatWhen(new Date(dateStr)) : '—'}</span>
                        <SelectChevron open={isDatePickerOpen} />
                    </div>
                </button>
                <DateTimePicker
                    isOpen={isDatePickerOpen}
                    inline
                    onClose={() => setIsDatePickerOpen(false)}
                    onConfirm={date => {
                        setDateStr(toLocalInput(date));
                    }}
                    initialDate={dateStr ? new Date(dateStr) : new Date()}
                    mode="datetime"
                    title={t('lab.date')}
                />
                {drawTiming && (
                    <div className={`py-3 ${divider}`}>
                        <p className="text-xs text-[var(--text)] [overflow-wrap:anywhere]">
                            {drawTiming.phase
                                ? fill(t('lab.timing.drawn_with_phase'), {
                                      when: sinceDoseLabel(drawTiming.hoursSinceDose, t, locale),
                                      drug: esterName(drawTiming.event.ester, t),
                                      phase: t(`lab.phase.${drawTiming.phase}`),
                                  })
                                : fill(t('lab.timing.drawn_only'), {
                                      when: sinceDoseLabel(drawTiming.hoursSinceDose, t, locale),
                                      drug: esterName(drawTiming.event.ester, t),
                                  })}
                        </p>
                        {drawTiming.event.reconstructedBatchId && (
                            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                                {t('history.past.reconstructed_context')}
                            </p>
                        )}
                        <p className="mt-0.5 text-xs text-[var(--text-muted)]">{t('lab.timing.context_note')}</p>
                    </div>
                )}

                {fields.map(({ marker, value, unit }, i) => (
                    <div key={marker} className={`py-[18px] ${divider}`}>
                        <HormoneValueField
                            focusOnAdd={!record && !isModelMarker(marker)}
                            label={label(marker)}
                            marker={marker}
                            unit={unit}
                            onUnitChange={unit => updateField(i, { unit })}
                            value={value}
                            amount={amounts[i]}
                            error={errorFor(parsed[i])}
                            blurHint={blurHintFor(parsed[i])}
                            locale={locale}
                            onValueChange={value => updateField(i, { value })}
                        />
                    </div>
                ))}
                {!record && remaining.length > 0 && (
                    <fieldset className={`min-w-0 pb-4 ${divider}`}>
                        <legend className="pt-4 pb-2 text-sm text-[var(--text)]">{t('lab.more')}</legend>
                        <div className="flex flex-wrap gap-2">
                            {remaining.map(marker => (
                                <button
                                    key={marker}
                                    type="button"
                                    className="btn-secondary logging-touch-target min-w-0 max-w-full h-auto py-2 text-sm [overflow-wrap:anywhere]"
                                    onClick={() => setFields([...fields, blank(marker)])}
                                >
                                    {label(marker)}
                                </button>
                            ))}
                        </div>
                    </fieldset>
                )}

                {/* Optional method for this draw. Each saved result can be edited separately. */}
                <div className={`pt-1.5 pb-[18px] ${divider}`}>
                    <CustomSelect
                        inline
                        label={t('lab.assay')}
                        value={assay}
                        onChange={v => setAssay(v as AssayChoice)}
                        options={ASSAY_CHOICES.map(a => ({ value: a, label: t(`lab.assay.${a}`) }))}
                    />
                    {/* One line on the chosen method, so the choice can be made without looking it up. */}
                    <p className="text-xs text-[var(--text-muted)] pt-0.5">{t(`lab.assay_desc.${assay}`)}</p>
                </div>
                {!resultToEdit && <p className="text-xs text-[var(--text-muted)] pt-2">{t('lab.panel_hint')}</p>}
            </div>

            {/* Footer. Cancel and Save share the row at rest; at the largest
                text sizes they wrap onto full-width rows rather than clip. */}
            <div className="pt-4 flex flex-wrap items-center justify-between gap-2 shrink-0">
                {resultToEdit && onDelete && (
                    <button
                        type="button"
                        // The question is the heading; the body names the one
                        // result going, as saved, so the right row is deleted.
                        onClick={() => {
                            dismissDelete.current = showDialog(
                                'confirm',
                                `${label(labMarker(resultToEdit))}\n${formatRecordSummary(resultToEdit.concValue, locale)} ${clinicalUnit(resultToEdit.unit)}\n${formatWhen(new Date(resultToEdit.timeH * 3600000))}`,
                                async () => {
                                    if (!(await onDelete(resultToEdit.id))) return;
                                    onCancel();
                                },
                                { danger: true, title: t('lab.delete_confirm'), confirmLabel: t('btn.delete') },
                            );
                        }}
                        className="logging-touch-target flex items-center justify-center p-2 text-[var(--text-muted)] hover:text-[var(--danger)] rounded"
                        title={t('btn.delete')}
                        aria-label={t('btn.delete')}
                    >
                        <Trash size={16} />
                    </button>
                )}

                <div className="flex flex-wrap gap-x-2 gap-y-2 ml-auto grow justify-end sm:grow-0">
                    <button
                        onClick={onCancel}
                        className="logging-touch-target flex-1 sm:flex-none sm:min-w-[88px] px-4 py-2 text-sm text-[var(--text-muted)] hover:bg-[var(--surface-hover)] rounded-md flex items-center justify-center"
                    >
                        {t('btn.cancel')}
                    </button>
                    <button
                        onClick={handleSave}
                        disabled={!canSave || !dateStr}
                        className="btn-primary logging-touch-target flex-1 sm:flex-none sm:min-w-[88px]"
                    >
                        <Check size={14} />
                        {t('btn.save')}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default LabResultForm;
