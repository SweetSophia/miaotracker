import type { ApplicationRuntime } from '../application/runtime';

export const ONBOARDING_KEY = 'app-onboarded';

/**
 * Anyone with records on this device has been using the app since before there
 * was an intro, and greeting them as a stranger is the one way this screen can
 * do harm. So an existing dose log counts as having been onboarded.
 */
export const shouldShowOnboarding = (runtime: ApplicationRuntime): boolean =>
    runtime.getState().device[ONBOARDING_KEY] !== 'true' && !runtime.hasPriorRecords;

export const markOnboardingSeen = (runtime: ApplicationRuntime): boolean => runtime.setDevice(ONBOARDING_KEY, 'true');
