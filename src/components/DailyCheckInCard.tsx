import React, { Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Icon } from './icons';
import Tick from './Tick';
import { useTranslation } from '../contexts/LanguageContext';
import { NativeBackScope } from '../hooks/useNativeBackOwner';
import { MOOD_META, localCivilDate, type AddCustomTagResult, type DailyCheckIn } from '../utils/checkIns';
import { inertWhen } from '../utils/inert';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import { fill } from '../utils/regimenText';

const DailyCheckInEditor = lazyWithRetry(() => import('./DailyCheckInEditor'), 'DailyCheckInEditor');

interface DailyCheckInCardProps {
    checkIns: readonly DailyCheckIn[];
    customTags: readonly string[];
    nowMs: number;
    onSave: (entry: Omit<DailyCheckIn, 'id' | 'updatedAt'> & { id?: string }) => Promise<boolean>;
    onDelete: (idOrDate: string) => Promise<boolean>;
    onAddCustomTag: (label: string) => Promise<AddCustomTagResult>;
    onRemoveCustomTag: (label: string) => Promise<boolean>;
}

const DailyCheckInCard: React.FC<DailyCheckInCardProps> = ({
    checkIns,
    customTags,
    nowMs,
    onSave,
    onDelete,
    onAddCustomTag,
    onRemoveCustomTag,
}) => {
    const { t } = useTranslation();
    const disclosureId = useId();
    const todayDate = localCivilDate(nowMs);
    const todayEntry = checkIns.find(item => item.date === todayDate) ?? null;

    const [openDate, setOpenDate] = useState<string | null>(null);
    const open = openDate !== null;
    const editorDate = openDate ?? todayDate;
    const editorEntry = checkIns.find(item => item.date === editorDate) ?? null;
    const [justSaved, setJustSaved] = useState(false);
    const triggerRef = useRef<HTMLButtonElement | null>(null);

    useEffect(() => {
        if (!justSaved) return;
        const timer = window.setTimeout(() => setJustSaved(false), 1600);
        return () => window.clearTimeout(timer);
    }, [justSaved]);

    const summaryTags = useMemo(() => {
        if (!todayEntry) return '';
        return [...todayEntry.tags.map(tag => t(`checkIn.tag.${tag}`)), ...(todayEntry.customTags ?? [])].join(', ');
    }, [todayEntry, t]);

    const closeEditor = () => {
        setOpenDate(null);
        requestAnimationFrame(() => triggerRef.current?.focus());
    };

    const handleSave = async (entry: Omit<DailyCheckIn, 'id' | 'updatedAt'> & { id?: string }) => {
        const ok = await onSave(entry);
        if (ok) setJustSaved(true);
        return ok;
    };

    const moodMeta = todayEntry ? MOOD_META[todayEntry.mood] : null;

    return (
        <section className="glass-lens p-4 sm:px-5" aria-label={t('checkIn.title')} data-daily-checkin-card>
            <p className="sr-only" aria-live="polite">
                {justSaved ? t('checkIn.saved') : ''}
            </p>

            {!open && (
                <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                        <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] ${
                                moodMeta
                                    ? 'bg-[var(--accent-subtle)] text-[var(--accent-ink)]'
                                    : 'bg-[var(--glass-track)] text-[var(--text-muted)]'
                            }`}
                        >
                            <Icon name={moodMeta ? moodMeta.glyph : 'cat-okay'} size={22} />
                        </span>
                        <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[var(--text)]">
                                {moodMeta
                                    ? fill(t('checkIn.today_summary'), { mood: t(moodMeta.labelKey) })
                                    : t('checkIn.title')}
                            </p>
                            <p className="truncate text-xs text-[var(--text-muted)]">
                                {todayEntry
                                    ? summaryTags || todayEntry.note || t('checkIn.subtitle')
                                    : t('checkIn.subtitle')}
                            </p>
                        </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                        {justSaved && <Tick on={justSaved} size={16} />}
                        <button
                            ref={triggerRef}
                            type="button"
                            aria-expanded={open}
                            aria-controls={disclosureId}
                            onClick={() => setOpenDate(todayDate)}
                            className={
                                todayEntry
                                    ? 'btn-ghost btn-sm text-[var(--accent-ink)] tap-target'
                                    : 'btn-tonal btn-sm tap-target'
                            }
                        >
                            {todayEntry ? t('checkIn.edit') : t('checkIn.cta')}
                        </button>
                    </div>
                </div>
            )}

            <div id={disclosureId} className="disclosure" data-open={open} {...inertWhen(!open)}>
                <div className="disclosure-inner">
                    <NativeBackScope active={open}>
                        {open && (
                            <Suspense fallback={null}>
                                <DailyCheckInEditor
                                    key={editorDate}
                                    date={editorDate}
                                    existing={editorEntry}
                                    customTags={customTags}
                                    onSave={handleSave}
                                    onDelete={onDelete}
                                    onAddCustomTag={onAddCustomTag}
                                    onRemoveCustomTag={onRemoveCustomTag}
                                    onCancel={closeEditor}
                                    autoFocusHeading
                                />
                            </Suspense>
                        )}
                    </NativeBackScope>
                </div>
            </div>
        </section>
    );
};

export default DailyCheckInCard;
