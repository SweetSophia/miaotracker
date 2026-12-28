// SPDX-License-Identifier: MPL-2.0

import { Capacitor } from '@capacitor/core';
import { useEffect, useRef } from 'react';
import { useRecordController } from '../contexts/RecordsContext';
import { useTranslation } from '../contexts/LanguageContext';
import { usePixelCats } from '../contexts/PixelCatContext';
import { appLocale } from '../i18n/locale';
import { PREFERENCES_NAMESPACE, recordNamespace } from '../records/scope';
import { getBuildTarget } from '../platform/runtime';
import { publishHormoneWidget, setHormoneWidgetLocale } from '../platform/capacitor';
import { NATIVE_STORAGE_PLUGIN } from '../platform/capacitor/bridge';
import { CPA_MIN_NGML } from '../domain/simulation/interpolate';
import {
    hormoneWidgetForecast,
    hormoneWidgetLab,
    hormoneWidgetReading,
    hormoneWidgetSeries,
    type HormoneWidgetReading,
    type HormoneWidgetSource,
    type WidgetAnalyte,
} from '../utils/hormoneWidget';
import type { LabResult, SimulationResult } from '../domain/types';

// Native forecast interpolation updates the widget every 30 minutes across 72 hours,
// so idle 60-second clock ticks in the foreground do not need to rebuild and re-seal the payload.
const IDLE_REPUBLISH_MS = 15 * 60_000;

export function useHormoneWidget(
    ready: boolean,
    asOf: number | undefined,
    estradiol: number,
    testosterone: number,
    cyproterone: number,
    labs: readonly LabResult[],
    simulation: SimulationResult | null,
    calibrationFactor: (hour: number) => number,
) {
    const { state } = useRecordController();
    const { lang } = useTranslation();
    const { catStyle } = usePixelCats();
    const lastPublishRef = useRef<{
        baseKey: string;
        readyKey: string;
        modelReady: boolean;
        publishedAt: number;
    } | null>(null);
    const locale = appLocale() ?? lang;
    const widgetAvailable =
        getBuildTarget() === 'mobile' &&
        Capacitor.isNativePlatform() &&
        Capacitor.getPlatform() === 'android' &&
        Capacitor.isPluginAvailable(NATIVE_STORAGE_PLUGIN);
    useEffect(() => {
        if (widgetAvailable) void setHormoneWidgetLocale(locale).catch(() => undefined);
    }, [widgetAvailable, locale]);

    useEffect(() => {
        if (
            !ready ||
            state.status !== 'ready' ||
            state.scope.backend !== 'offline' ||
            state.scope.owner !== 'local' ||
            !widgetAvailable
        )
            return;
        const { mode } = state.scope;
        const recordRevision = state.snapshots[recordNamespace(state.scope)].revision;
        const preferencesRevision = state.snapshots[PREFERENCES_NAMESPACE].revision;
        const palette = state.snapshots[PREFERENCES_NAMESPACE]?.entries['app-palette'] ?? 'terracotta';
        const publishedAt = Date.now();
        const estradiolLab = hormoneWidgetLab(labs, 'estradiol', publishedAt, locale);
        const testosteroneLab = hormoneWidgetLab(labs, 'testosterone', publishedAt, locale);
        const modelReady = asOf !== undefined;
        const hasSimulation = Boolean(modelReady && simulation);
        const cpaActive = mode !== 'transmasc' && cyproterone >= CPA_MIN_NGML;
        const primaryActive = mode === 'transmasc' ? testosterone > 0 : estradiol > 0;
        // useWorkerAppModel briefly enters pending (modelReady=false) on every 60-second clock tick.
        // Skip duplicate pending ticks and idle model-ready ticks for IDLE_REPUBLISH_MS while the
        // revision, display prefs, and selected lab readings stay unchanged, but always publish
        // immediately on the first model-ready transition or any revision/display/lab change.
        const labKey = `${estradiolLab?.reading ?? ''}|${estradiolLab?.asOf ?? ''}|${testosteroneLab?.reading ?? ''}|${testosteroneLab?.asOf ?? ''}`;
        const baseKey = `${mode}|${locale}|${palette}|${catStyle}|${recordRevision}|${preferencesRevision}|${labKey}`;
        const readyKey = `${baseKey}|${hasSimulation ? 1 : 0}|${primaryActive ? 1 : 0}|${cpaActive ? 1 : 0}`;
        const prev = lastPublishRef.current;
        if (
            prev &&
            prev.baseKey === baseKey &&
            publishedAt >= prev.publishedAt &&
            publishedAt - prev.publishedAt < IDLE_REPUBLISH_MS &&
            (!modelReady || (prev.modelReady && prev.readyKey === readyKey))
        ) {
            return;
        }
        const readings: Partial<Record<HormoneWidgetSource, HormoneWidgetReading>> = {
            'estradiol-lab': estradiolLab,
            'testosterone-lab': testosteroneLab,
        };
        if (asOf !== undefined && simulation) {
            const add = (analyte: WidgetAnalyte, value: number) => {
                const reading = hormoneWidgetReading(analyte, value, locale);
                if (reading)
                    readings[analyte] = {
                        reading,
                        asOf,
                        series: hormoneWidgetSeries(simulation, analyte, asOf, calibrationFactor),
                        forecast: hormoneWidgetForecast(simulation, analyte, asOf, calibrationFactor),
                    };
            };
            if (mode === 'transmasc') add('testosterone', testosterone);
            else {
                add('estradiol', estradiol);
                if (cyproterone >= CPA_MIN_NGML) add('cyproterone', cyproterone);
            }
        }
        const token = { baseKey, readyKey, modelReady, publishedAt };
        lastPublishRef.current = token;
        void publishHormoneWidget({
            mode,
            locale,
            palette,
            catStyle,
            modelReady,
            publishedAt,
            readings,
            recordRevision,
            preferencesRevision,
        })
            .then(result => {
                // If native skipped storing (e.g. no widget pinned yet or stale revision), allow immediate retry.
                if (result && result.stored === false && lastPublishRef.current === token) {
                    lastPublishRef.current = null;
                }
            })
            .catch(() => {
                if (lastPublishRef.current === token) lastPublishRef.current = null;
            }); // The launcher will show a refresh prompt when the estimate expires.
    }, [
        ready,
        asOf,
        estradiol,
        testosterone,
        cyproterone,
        labs,
        simulation,
        calibrationFactor,
        state,
        locale,
        catStyle,
        widgetAvailable,
    ]);
}
