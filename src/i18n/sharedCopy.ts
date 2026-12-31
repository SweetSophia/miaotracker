import type { Lang } from './languages';
import { APP_DISGUISE_COPY } from './appDisguiseCopy';
import { APPEARANCE_COPY } from './appearanceCopy';
import { CHECK_IN_COPY } from './checkInCopy';
import { SITE_AND_TROUGH_COPY } from './siteAndTroughCopy';
import { DOSE_WIDGET_COPY } from './doseWidgetCopy';
import { HELP_COPY } from './helpCopy';
import { MOBILE_CREDITS } from './mobileCredits';
import { REGIMEN_FORMS } from './regimenForms';
import { REPORT_COPY } from './reportCopy';

/**
 * Merges shared mobile/report/check-in copy onto base locale modules (`zh`, `zh-TW`, `de`, `ru`, `uk`).
 * Kept in its own module so Vite isolates these tables into a lazy shared chunk outside the entry bundle.
 */
export function withSharedCopy(lang: Lang, base: Record<string, string>): Record<string, string> {
    return {
        ...base,
        ...MOBILE_CREDITS[lang],
        ...APPEARANCE_COPY[lang],
        ...REGIMEN_FORMS[lang],
        ...REPORT_COPY[lang],
        ...HELP_COPY[lang],
        ...DOSE_WIDGET_COPY[lang],
        ...CHECK_IN_COPY[lang],
        ...SITE_AND_TROUGH_COPY[lang],
        ...APP_DISGUISE_COPY[lang],
    };
}
