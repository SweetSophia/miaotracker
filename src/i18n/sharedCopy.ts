import type { Lang } from './languages';
import { APP_DISGUISE_COPY } from './appDisguiseCopy';
import { APP_LOCK_COPY } from './appLockCopy';
import { INSIGHTS_AND_REFILL_COPY } from './insightsAndRefillCopy';
import { APPEARANCE_COPY } from './appearanceCopy';
import { CHECK_IN_COPY } from './checkInCopy';
import { SITE_AND_TROUGH_COPY } from './siteAndTroughCopy';
import { DOSE_WIDGET_COPY } from './doseWidgetCopy';
import { HELP_COPY } from './helpCopy';
import { MOBILE_CREDITS } from './mobileCredits';
import { REGIMEN_FORMS } from './regimenForms';
import { REPORT_COPY } from './reportCopy';

const SHARED_PACKS: readonly Record<Lang, Record<string, string>>[] = [
    MOBILE_CREDITS,
    APPEARANCE_COPY,
    REGIMEN_FORMS,
    REPORT_COPY,
    HELP_COPY,
    DOSE_WIDGET_COPY,
    CHECK_IN_COPY,
    SITE_AND_TROUGH_COPY,
    APP_DISGUISE_COPY,
    APP_LOCK_COPY,
    INSIGHTS_AND_REFILL_COPY,
];

/**
 * Merges shared mobile/report/check-in copy onto base locale modules (`zh`, `zh-TW`, `de`, `ru`, `uk`).
 * Kept in its own module so Vite isolates these tables into a lazy shared chunk outside the entry bundle.
 */
export function withSharedCopy(lang: Lang, base: Record<string, string>): Record<string, string> {
    const merged: Record<string, string> = { ...base };
    for (const pack of SHARED_PACKS) Object.assign(merged, pack[lang]);
    return merged;
}
