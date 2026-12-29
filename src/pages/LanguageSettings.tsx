import React from 'react';
import PageHeader, { PAGE_COLUMN } from '../components/PageHeader';

import Tick from '../components/Tick';
import { useTranslation, type LanguageOption } from '../contexts/LanguageContext';

interface LanguageSettingsProps {
    languageOptions: LanguageOption[];
    onBack: () => void;
}

const LanguageSettings: React.FC<LanguageSettingsProps> = ({ languageOptions, onBack }) => {
    const { t, choice, loadError, setLang } = useTranslation();

    return (
        <div className="relative space-y-4 md:pb-32">
            <PageHeader onBack={onBack} title={t('drawer.lang')} />

            <div className={`${PAGE_COLUMN} space-y-3`}>
                {loadError && (
                    <div role="alert" className="glass-lens flex flex-wrap items-center justify-between gap-3 p-4">
                        <p className="text-sm text-[var(--danger)]">{t('error.body')}</p>
                        <button
                            type="button"
                            className="btn-secondary btn-sm shrink-0"
                            onClick={() => window.location.reload()}
                        >
                            {t('error.reload')}
                        </button>
                    </div>
                )}
                <div className="glass-lens px-4 py-1">
                    {languageOptions.map(({ value, label }) => (
                        <button
                            key={value}
                            onClick={() => setLang(value)}
                            aria-pressed={choice === value}
                            className="w-full flex items-center justify-between gap-4 py-4 border-b-(length:--hairline) border-[var(--border)] last:border-b-0 text-start"
                        >
                            <span
                                className={`text-sm ${
                                    choice === value ? 'font-semibold text-[var(--text)]' : 'text-[var(--text)]'
                                }`}
                            >
                                {label}
                            </span>
                            <Tick on={choice === value} />
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
};

export default LanguageSettings;
