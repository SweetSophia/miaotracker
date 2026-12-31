import React from 'react';
import { useTranslation } from '../../contexts/LanguageContext';
import type { AdministrationSite, Route } from '../../../logic';
import { fill } from '../../utils/regimenText';
import { sitesForRoute, siteTranslationKey, type SiteRotationHint } from '../../utils/siteRotation';

interface SiteRotationPickerProps {
    route: Route;
    value: AdministrationSite | undefined;
    onChange: (site: AdministrationSite | undefined) => void;
    hint: SiteRotationHint | null;
}

const SiteRotationPicker: React.FC<SiteRotationPickerProps> = ({ route, value, onChange, hint }) => {
    const { t } = useTranslation();
    const hintId = React.useId();
    const routeSites = sitesForRoute(route);
    const options = value && !routeSites.includes(value) ? [...routeSites, value] : routeSites;
    if (!options.length) return null;

    return (
        <fieldset className="mt-4 min-w-0 space-y-2" aria-describedby={hint ? hintId : undefined}>
            <legend className="field-label">{t('site.label')}</legend>
            <div className="flex flex-wrap items-center gap-1.5">
                {options.map(site => {
                    const active = value === site;
                    const suggested = !value && hint?.suggestedSite === site;
                    return (
                        <button
                            key={site}
                            type="button"
                            aria-pressed={active}
                            onClick={() => onChange(active ? undefined : site)}
                            className={`logging-touch-target inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                                active
                                    ? 'border-[var(--accent-ink)] bg-[var(--accent-subtle)] text-[var(--text)] dark:bg-[var(--accent-subtle)]/30'
                                    : suggested
                                      ? 'border-dashed border-[var(--accent-ink)]/70 bg-[var(--surface-hover)]/50 text-[var(--text)] hover:bg-[var(--surface-hover)]'
                                      : 'border-[var(--border)] text-[var(--text-muted)] hover:bg-[var(--surface-hover)]'
                            }`}
                        >
                            <span>{t(siteTranslationKey(site))}</span>
                            {suggested && (
                                <span className="text-[11px] text-[var(--accent-ink)]">({t('site.next')})</span>
                            )}
                        </button>
                    );
                })}
            </div>
            {hint && (
                <p id={hintId} className="field-hint">
                    {fill(t('site.hint_rotation'), {
                        last: t(siteTranslationKey(hint.lastSite)),
                        next: t(siteTranslationKey(hint.suggestedSite)),
                    })}
                </p>
            )}
        </fieldset>
    );
};

export default SiteRotationPicker;
