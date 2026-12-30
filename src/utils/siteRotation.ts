import {
    Route,
    isAdministrationSite,
    isSiteRotationRoute,
    type AdministrationSite,
    type DoseEvent,
} from '../domain/types';

const SITES_BY_ROUTE: Partial<Record<Route, readonly AdministrationSite[]>> = {
    [Route.injection]: ['left_thigh', 'right_thigh', 'left_glute', 'right_glute', 'left_arm', 'right_arm'],
    [Route.sc]: ['left_abdomen', 'right_abdomen', 'left_thigh', 'right_thigh', 'left_arm', 'right_arm'],
    [Route.patchApply]: [
        'left_abdomen',
        'right_abdomen',
        'left_glute',
        'right_glute',
        'left_thigh',
        'right_thigh',
        'left_arm',
        'right_arm',
    ],
};

const OPPOSITE_SITE: Record<AdministrationSite, AdministrationSite> = {
    left_thigh: 'right_thigh',
    right_thigh: 'left_thigh',
    left_glute: 'right_glute',
    right_glute: 'left_glute',
    left_abdomen: 'right_abdomen',
    right_abdomen: 'left_abdomen',
    left_arm: 'right_arm',
    right_arm: 'left_arm',
};

export interface SiteRotationHint {
    lastSite: AdministrationSite;
    lastTimeH: number;
    suggestedSite: AdministrationSite;
}

export function sitesForRoute(route: Route): readonly AdministrationSite[] {
    return isSiteRotationRoute(route) ? (SITES_BY_ROUTE[route] ?? []) : [];
}

export function isSiteAllowedForRoute(route: Route, site: AdministrationSite): boolean {
    return sitesForRoute(route).includes(site);
}

export function oppositeSite(site: AdministrationSite): AdministrationSite {
    return OPPOSITE_SITE[site];
}

export function siteTranslationKey(site: AdministrationSite): string {
    return `site.${site}`;
}

/**
 * Find the most recent logged site for the same administration route at or before
 * `beforeTimeH` and recommend the opposite side to support site rotation.
 */
export function getSiteRotationHint(
    route: Route,
    events: readonly DoseEvent[],
    options?: { beforeTimeH?: number; excludeEventId?: string },
): SiteRotationHint | null {
    if (!isSiteRotationRoute(route)) return null;
    const allowed = sitesForRoute(route);
    if (!allowed.length) return null;

    const cutoffH = options?.beforeTimeH ?? Infinity;
    if (Number.isNaN(cutoffH)) return null;
    const excludeId = options?.excludeEventId;
    let latest: (DoseEvent & { site: AdministrationSite }) | null = null;

    for (const ev of events) {
        if (ev.route !== route || ev.id === excludeId) continue;
        if (!Number.isFinite(ev.timeH) || ev.timeH > cutoffH) continue;
        if (!isAdministrationSite(ev.site)) continue;
        if (
            !latest ||
            ev.timeH > latest.timeH ||
            (ev.timeH === latest.timeH &&
                ((ev.updatedAt ?? 0) > (latest.updatedAt ?? 0) ||
                    ((ev.updatedAt ?? 0) === (latest.updatedAt ?? 0) && ev.id > latest.id)))
        ) {
            latest = ev as DoseEvent & { site: AdministrationSite };
        }
    }

    if (!latest) return null;
    const opposite = oppositeSite(latest.site);
    const suggestedSite = allowed.includes(opposite) ? opposite : allowed[0];
    return {
        lastSite: latest.site,
        lastTimeH: latest.timeH,
        suggestedSite,
    };
}
