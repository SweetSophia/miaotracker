import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Close, Icon, Plus } from './icons';
import { useDialog } from '../contexts/DialogContext';
import { useTranslation } from '../contexts/LanguageContext';
import { CHECK_IN_EDITOR_COPY } from '../i18n/checkInEditorCopy';
import { useEscape } from '../hooks/useEscape';
import { useNativeBackOwner } from '../hooks/useNativeBackOwner';
import {
    BUILT_IN_CHECK_IN_TAGS,
    MAX_CUSTOM_TAG_LENGTH,
    MAX_CUSTOM_TAGS,
    MAX_NOTE_LENGTH,
    MOOD_LEVELS,
    MOOD_META,
    civilDateToLocalNoon,
    localCivilDate,
    type AddCustomTagResult,
    type BuiltInCheckInTag,
    type DailyCheckIn,
    type MoodLevel,
} from '../utils/checkIns';
import { formatDate } from '../utils/helpers';
import { triggerHaptic } from '../platform/haptics';

export interface DailyCheckInEditorProps {
    /** Civil YYYY-MM-DD date being created or edited. */
    date: string;
    existing: DailyCheckIn | null;
    customTags: readonly string[];
    onSave: (entry: Omit<DailyCheckIn, 'id' | 'updatedAt'> & { id?: string }) => Promise<boolean>;
    onDelete?: (idOrDate: string) => Promise<boolean>;
    onAddCustomTag: (label: string) => Promise<AddCustomTagResult>;
    onRemoveCustomTag: (label: string) => Promise<boolean>;
    onCancel: () => void;
    /** Hide the card heading when embedded inside an already-labeled History row. */
    hideHeading?: boolean;
    /** Move focus onto the editor heading when opened from a trigger that hides while open. */
    autoFocusHeading?: boolean;
}

export const DailyCheckInEditor: React.FC<DailyCheckInEditorProps> = ({
    date,
    existing,
    customTags,
    onSave,
    onDelete,
    onAddCustomTag,
    onRemoveCustomTag,
    onCancel,
    hideHeading = false,
    autoFocusHeading = false,
}) => {
    const { t, lang } = useTranslation();
    const copy = CHECK_IN_EDITOR_COPY[lang] ?? CHECK_IN_EDITOR_COPY.en;
    const { showDialog } = useDialog();
    const formId = useId();
    const headingId = `${formId}-heading`;
    const noteId = `${formId}-note`;
    const hintId = `${formId}-hint`;
    const customInputId = `${formId}-custom-tag`;
    const customErrorId = `${formId}-custom-err`;

    const [mood, setMood] = useState<MoodLevel>(existing?.mood ?? 3);
    const [selectedTags, setSelectedTags] = useState<BuiltInCheckInTag[]>(existing?.tags ?? []);
    const [selectedCustomTags, setSelectedCustomTags] = useState<string[]>(existing?.customTags ?? []);
    const [note, setNote] = useState<string>(existing?.note ?? '');
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);

    const [addingCustom, setAddingCustom] = useState(false);
    const [customDraft, setCustomDraft] = useState('');
    const [customError, setCustomError] = useState<string | null>(null);
    const [addingCustomBusy, setAddingCustomBusy] = useState(false);
    const customInputRef = useRef<HTMLInputElement | null>(null);
    const headingRef = useRef<HTMLHeadingElement | null>(null);

    const closeCustomInput = () => {
        setAddingCustom(false);
        setCustomDraft('');
        setCustomError(null);
    };

    useNativeBackOwner(() => {
        if (addingCustom) closeCustomInput();
        else onCancel();
    }, !saving);
    useEscape(onCancel, !saving && !addingCustom);

    useEffect(() => {
        if (autoFocusHeading && !hideHeading) headingRef.current?.focus();
    }, [autoFocusHeading, hideHeading]);

    useEffect(() => {
        if (addingCustom) customInputRef.current?.focus();
    }, [addingCustom]);

    // Merge saved custom tags with any legacy custom labels already attached to
    // this entry so users can still toggle them off while editing past entries.
    const visibleCustomTags = useMemo(() => {
        const seen = new Set<string>();
        const list: { label: string; saved: boolean }[] = [];
        for (const tag of customTags) {
            const key = tag.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            list.push({ label: tag, saved: true });
        }
        for (const tag of selectedCustomTags) {
            const key = tag.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            list.push({ label: tag, saved: false });
        }
        return list;
    }, [customTags, selectedCustomTags]);

    const toggleBuiltInTag = (tag: BuiltInCheckInTag) => {
        triggerHaptic('select');
        setSelectedTags(prev => (prev.includes(tag) ? prev.filter(item => item !== tag) : [...prev, tag]));
    };

    const toggleCustomTag = (label: string) => {
        const key = label.toLowerCase();
        const isSelected = selectedCustomTags.some(item => item.toLowerCase() === key);
        if (isSelected) {
            triggerHaptic('select');
            setSelectedCustomTags(prev => prev.filter(item => item.toLowerCase() !== key));
            setCustomError(null);
            return;
        }
        if (selectedCustomTags.length >= MAX_CUSTOM_TAGS) {
            triggerHaptic('warning');
            setCustomError(copy.customErrLimit.replace('{max}', String(MAX_CUSTOM_TAGS)));
            return;
        }
        triggerHaptic('select');
        setCustomError(null);
        setSelectedCustomTags(prev => [...prev, label]);
    };

    const handleAddCustom = async () => {
        if (addingCustomBusy) return;
        setAddingCustomBusy(true);
        setCustomError(null);
        try {
            const outcome = await onAddCustomTag(customDraft);
            if ('reason' in outcome) {
                triggerHaptic('warning');
                if (outcome.reason === 'empty') setCustomError(copy.customErrEmpty);
                else if (outcome.reason === 'too_long')
                    setCustomError(copy.customErrTooLong.replace('{max}', String(MAX_CUSTOM_TAG_LENGTH)));
                else if (outcome.reason === 'duplicate') setCustomError(copy.customErrDuplicate);
                else if (outcome.reason === 'limit')
                    setCustomError(copy.customErrLimit.replace('{max}', String(MAX_CUSTOM_TAGS)));
                else setCustomError(copy.customErrInvalid);
                customInputRef.current?.focus();
                return;
            }
            if (!outcome.saved) {
                triggerHaptic('warning');
                setCustomError(t('storage.save_failed'));
                return;
            }
            const lower = outcome.tag.toLowerCase();
            const alreadySelected = selectedCustomTags.some(item => item.toLowerCase() === lower);
            if (!alreadySelected && selectedCustomTags.length >= MAX_CUSTOM_TAGS) {
                triggerHaptic('warning');
                setCustomError(copy.customErrLimit.replace('{max}', String(MAX_CUSTOM_TAGS)));
            } else if (!alreadySelected) {
                triggerHaptic('select');
                setSelectedCustomTags(prev => [...prev, outcome.tag]);
            } else {
                triggerHaptic('select');
            }
            setCustomDraft('');
            setAddingCustom(false);
        } finally {
            setAddingCustomBusy(false);
        }
    };

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (saving) return;
        setSaving(true);
        setSaveError(null);
        try {
            const nowMs = Date.now();
            // If the editor was opened before midnight and submitted after, keep
            // the anchor inside `date` so chart and History stay on the same day.
            let timeH = existing ? existing.timeH : nowMs / 3_600_000;
            if (!existing && localCivilDate(nowMs) !== date) {
                const anchor = civilDateToLocalNoon(date);
                if (!Number.isNaN(anchor.getTime())) {
                    anchor.setHours(23, 59, 0, 0);
                    timeH = anchor.getTime() / 3_600_000;
                }
            }
            const ok = await onSave({
                id: existing?.id,
                date,
                timeH,
                mood,
                tags: selectedTags,
                ...(selectedCustomTags.length > 0 ? { customTags: selectedCustomTags } : {}),
                ...(note.trim() ? { note: note.trim() } : {}),
            });
            if (ok) {
                triggerHaptic('confirm');
                onCancel();
            } else {
                triggerHaptic('warning');
                setSaveError(t('storage.save_failed'));
            }
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = () => {
        if (!existing || !onDelete || saving) return;
        const formatted = formatDate(civilDateToLocalNoon(date), lang);
        showDialog(
            'confirm',
            copy.deleteConfirm.replace('{date}', formatted),
            async () => {
                setSaving(true);
                setSaveError(null);
                try {
                    const ok = await onDelete(existing.id);
                    if (ok) {
                        triggerHaptic('confirm');
                        onCancel();
                    } else {
                        triggerHaptic('warning');
                        setSaveError(t('storage.save_failed'));
                    }
                } finally {
                    setSaving(false);
                }
            },
            { danger: true, confirmLabel: t('btn.delete') },
        );
    };

    const dateLabel = formatDate(civilDateToLocalNoon(date), lang);

    return (
        <form onSubmit={handleSubmit} aria-labelledby={hideHeading ? undefined : headingId} className="space-y-4">
            {!hideHeading && (
                <div className="flex items-baseline justify-between gap-3">
                    <h2
                        ref={headingRef}
                        id={headingId}
                        tabIndex={-1}
                        className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)] focus:outline-none"
                    >
                        {copy.prompt}
                    </h2>
                    <span className="shrink-0 text-xs tabular-nums text-[var(--text-muted)]">{dateLabel}</span>
                </div>
            )}

            <fieldset className="border-0 p-0">
                <legend className="sr-only">{copy.moodLabel}</legend>
                <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
                    {MOOD_LEVELS.map(level => {
                        const meta = MOOD_META[level];
                        const selected = mood === level;
                        const inputId = `${formId}-mood-${level}`;
                        return (
                            <label
                                key={level}
                                htmlFor={inputId}
                                className={`flex min-h-[4.25rem] cursor-pointer flex-col items-center justify-center gap-1 rounded-[var(--radius-md)] border px-1 py-2 text-center transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--focus-ring)] ${
                                    selected
                                        ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--on-accent-subtle)] font-semibold'
                                        : 'border-transparent bg-[var(--glass-track)] text-[var(--text-muted)] font-medium hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
                                }`}
                            >
                                <input
                                    id={inputId}
                                    type="radio"
                                    name={`${formId}-mood`}
                                    value={level}
                                    checked={selected}
                                    onChange={() => {
                                        if (level !== mood) triggerHaptic('select');
                                        setMood(level);
                                    }}
                                    className="sr-only"
                                />
                                <Icon name={meta.glyph} size={26} strokeWidth={selected ? 2 : 1.75} />
                                <span className="max-w-full truncate text-xs leading-tight">{t(meta.labelKey)}</span>
                            </label>
                        );
                    })}
                </div>
            </fieldset>

            <div>
                <p className="field-label mb-2">{copy.tagsLabel}</p>
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    {BUILT_IN_CHECK_IN_TAGS.map(tag => {
                        const active = selectedTags.includes(tag);
                        return (
                            <button
                                key={tag}
                                type="button"
                                aria-pressed={active}
                                onClick={() => toggleBuiltInTag(tag)}
                                className={`inline-flex min-h-9 items-center rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                                    active
                                        ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--on-accent-subtle)] font-semibold'
                                        : 'border-[var(--glass-border)] bg-[var(--glass-track)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]'
                                }`}
                            >
                                {t(`checkIn.tag.${tag}`)}
                            </button>
                        );
                    })}

                    {visibleCustomTags.map(({ label, saved }) => {
                        const key = label.toLowerCase();
                        const active = selectedCustomTags.some(item => item.toLowerCase() === key);
                        return (
                            <span
                                key={key}
                                className={`inline-flex min-h-9 items-center rounded-full border transition-colors ${
                                    active
                                        ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--on-accent-subtle)]'
                                        : 'border-[var(--glass-border)] bg-[var(--glass-track)] text-[var(--text-secondary)]'
                                }`}
                            >
                                <button
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => toggleCustomTag(label)}
                                    className={`min-h-9 rounded-s-full ps-3 ${saved ? 'pe-1.5' : 'pe-3 rounded-e-full'} py-1 text-xs ${active ? 'font-semibold' : 'font-medium'}`}
                                >
                                    {label}
                                </button>
                                {saved && (
                                    <button
                                        type="button"
                                        aria-label={copy.customRemove.replace('{tag}', label)}
                                        onClick={() => void onRemoveCustomTag(label)}
                                        className="inline-flex h-9 w-7 items-center justify-center rounded-e-full pe-1 text-[var(--text-muted)] hover:text-[var(--text)]"
                                    >
                                        <Close size={12} strokeWidth={2} />
                                    </button>
                                )}
                            </span>
                        );
                    })}

                    {!addingCustom && customTags.length < MAX_CUSTOM_TAGS && (
                        <button
                            type="button"
                            onClick={() => {
                                setAddingCustom(true);
                                setCustomError(null);
                            }}
                            aria-expanded={addingCustom}
                            className="inline-flex min-h-9 items-center gap-1 rounded-full border border-dashed border-[var(--glass-border-strong)] px-3 py-1 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
                        >
                            <Plus size={13} strokeWidth={1.75} />
                            <span>{copy.customAdd.replace(/^\+\s*/, '')}</span>
                        </button>
                    )}
                </div>

                {addingCustom && (
                    <div className="mt-2.5 space-y-1.5">
                        <label htmlFor={customInputId} className="sr-only">
                            {copy.customLabel}
                        </label>
                        <div className="flex items-center gap-2">
                            <input
                                ref={customInputRef}
                                id={customInputId}
                                type="text"
                                value={customDraft}
                                maxLength={MAX_CUSTOM_TAG_LENGTH}
                                enterKeyHint="done"
                                placeholder={copy.customPlaceholder}
                                aria-invalid={!!customError}
                                aria-describedby={customError ? customErrorId : undefined}
                                onChange={e => {
                                    setCustomDraft(e.target.value);
                                    if (customError) setCustomError(null);
                                }}
                                onKeyDown={e => {
                                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                        e.preventDefault();
                                        void handleAddCustom();
                                    } else if (e.key === 'Escape') {
                                        e.preventDefault();
                                        closeCustomInput();
                                    }
                                }}
                                className="input-base min-h-10 flex-1 py-1.5 text-sm"
                            />
                            <button
                                type="button"
                                disabled={addingCustomBusy}
                                onClick={() => void handleAddCustom()}
                                className="btn-tonal btn-sm shrink-0"
                            >
                                {copy.customSave}
                            </button>
                            <button
                                type="button"
                                aria-label={t('btn.cancel')}
                                onClick={closeCustomInput}
                                className="btn-ghost h-9 w-9 shrink-0 p-0"
                            >
                                <Close size={15} />
                            </button>
                        </div>
                    </div>
                )}
                {customError && (
                    <p id={customErrorId} role="alert" className="field-hint is-error mt-1.5">
                        {customError}
                    </p>
                )}
            </div>

            <div>
                <label htmlFor={noteId} className="field-label mb-1.5 block">
                    {copy.noteLabel}
                </label>
                <input
                    id={noteId}
                    type="text"
                    value={note}
                    maxLength={MAX_NOTE_LENGTH}
                    enterKeyHint="done"
                    placeholder={copy.notePlaceholder}
                    aria-describedby={hintId}
                    onChange={e => setNote(e.target.value)}
                    className="input-base min-h-11 py-2 text-sm"
                />
                <p id={hintId} className="field-hint mt-1.5">
                    {copy.hint}
                </p>
            </div>

            {saveError && (
                <p role="alert" className="field-hint is-error">
                    {saveError}
                </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {existing && onDelete && (
                    <button
                        type="button"
                        disabled={saving}
                        onClick={handleDelete}
                        className="btn-ghost me-auto text-sm text-[var(--danger)]"
                    >
                        {t('btn.delete')}
                    </button>
                )}
                <button type="button" disabled={saving} onClick={onCancel} className="btn-ghost text-sm">
                    {t('btn.cancel')}
                </button>
                <button type="submit" disabled={saving} className="btn-primary text-sm">
                    {copy.save}
                </button>
            </div>
        </form>
    );
};

export default DailyCheckInEditor;
