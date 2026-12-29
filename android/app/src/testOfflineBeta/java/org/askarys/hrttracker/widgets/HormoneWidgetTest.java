package org.askarys.hrttracker.widgets;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import java.util.Locale;
import org.junit.Test;

public final class HormoneWidgetTest {
    @Test public void freshnessRejectsOldAndFutureEstimates() {
        long now = 12 * 60 * 60_000L;
        assertTrue(HormoneWidgetProvider.fresh(now, now));
        assertTrue(HormoneWidgetProvider.fresh(now - 59 * 60_000L, now));
        assertFalse(HormoneWidgetProvider.fresh(now - 60 * 60_000L, now));
        assertFalse(HormoneWidgetProvider.fresh(now + 1, now));
    }

    @Test public void graphNeedsBothWidthAndHeight() {
        assertFalse(HormoneWidgetGraph.fits(210, 225));
        assertFalse(HormoneWidgetGraph.fits(199, 226));
        assertTrue(HormoneWidgetGraph.fits(200, 226));
    }

    @Test public void graphTrendTreatsVisuallyFlatDriftAsUnchanged() {
        assertEquals(0, HormoneWidgetGraph.trend(0.5, 0.5));
        assertEquals(0, HormoneWidgetGraph.trend(0.505, 0.495));
        assertEquals(0, HormoneWidgetGraph.trend(0.495, 0.505));
        assertEquals(0, HormoneWidgetGraph.trend(0.519, 0.481));
        assertEquals(1, HormoneWidgetGraph.trend(0.0, 1.0));
        assertEquals(-1, HormoneWidgetGraph.trend(1.0, 0.0));
        assertEquals(1, HormoneWidgetGraph.trend(0.45, 0.55));
        assertEquals(-1, HormoneWidgetGraph.trend(0.55, 0.45));
    }

    @Test public void onlyFreshModelReadingsScheduleARefresh() {
        long readingTime = 12 * 60 * 60_000L;
        long expiresAt = readingTime + 60 * 60_000L;
        assertEquals(expiresAt, HormoneWidgetProvider.expiryFor(readingTime, expiresAt - 1, false));
        assertEquals(Long.MAX_VALUE, HormoneWidgetProvider.expiryFor(readingTime, expiresAt, false));
        assertEquals(Long.MAX_VALUE, HormoneWidgetProvider.expiryFor(readingTime, readingTime, true));
    }

    @Test public void automaticFollowsModeButAnExplicitSourceDoesNot() {
        var auto = HormoneWidgetOptions.Source.AUTOMATIC;
        assertEquals(HormoneWidgetOptions.Source.ESTRADIOL, auto.resolve("transfem"));
        assertEquals(HormoneWidgetOptions.Source.TESTOSTERONE, auto.resolve("transmasc"));
        var blocker = HormoneWidgetOptions.Source.CYPROTERONE;
        assertEquals(blocker, blocker.resolve("transmasc"));
        assertFalse(blocker.availableIn("transmasc"));
        assertTrue(blocker.availableIn("transfem"));
        assertTrue(HormoneWidgetOptions.Source.ESTRADIOL_LAB.availableIn("transmasc"));
    }

    @Test public void savedThemesAcceptTheFourDoseStylesAndDefaultSafely() {
        for (String theme : HormoneWidgetOptions.THEMES) {
            assertEquals(theme, HormoneWidgetOptions.normalizeTheme(theme));
        }
        assertEquals(HormoneWidgetOptions.DEFAULT_THEME, HormoneWidgetOptions.normalizeTheme("invalid"));
    }

    @Test public void paletteAndCompanionCatStyleNormalizeSafely() {
        assertEquals(DoseWidgetAppearance.PALETTE_PLUM, DoseWidgetAppearance.normalizePalette("plum"));
        assertEquals(DoseWidgetAppearance.PALETTE_TEAL, DoseWidgetAppearance.normalizePalette("teal"));
        assertEquals(DoseWidgetAppearance.PALETTE_TERRACOTTA, DoseWidgetAppearance.normalizePalette("unknown"));
        assertEquals(WidgetCompanionCat.STYLE_INK, WidgetCompanionCat.normalizeStyle("ink"));
        assertEquals(WidgetCompanionCat.STYLE_PINK, WidgetCompanionCat.normalizeStyle("pink"));
        assertEquals(WidgetCompanionCat.STYLE_FLAG, WidgetCompanionCat.normalizeStyle("bogus"));
    }

    @Test public void multiDayForecastInterpolatesSlidesWindowAndSchedulesThirtyMinuteUpdates() {
        long step = HormoneWidgetForecast.UPDATE_STEP_MS;
        long publishedAt = 48 * 3_600_000L;
        long startMs = publishedAt - 24 * 3_600_000L;
        // Production-shaped grid: 24h past + 72h ahead on 30-min grid = 193 points, decaying linearly.
        double[] values = new double[193];
        for (int i = 0; i < values.length; i++) {
            values[i] = 250.0 - i;
        }

        assertTrue(HormoneWidgetForecast.validSpec(startMs, step, values, "pg/mL", 1, 20.0, publishedAt));
        // Minor clock skew between asOf and publishedAt (e.g. 5 minutes) stays within MAX_HORIZON_MS headroom.
        assertTrue(HormoneWidgetForecast.validSpec(startMs + 5 * 60_000L, step, values, "pg/mL", 1, 20.0, publishedAt));

        // 12h15m after publishing (well past the legacy 60-minute expiry): index 72.5 -> 177.5 pg/mL
        long later = publishedAt + 12 * 3_600_000L + 15 * 60_000L;
        HormoneWidgetForecast.ResolvedValues resolved = HormoneWidgetForecast.resolveValues(
            startMs, step, values, "pg/mL", 1, 20.0, later, Locale.GERMANY
        );
        assertNotNull(resolved);
        assertEquals("177,5 pg/mL", resolved.reading());
        assertEquals(later, resolved.asOf());
        assertEquals(-1, resolved.trend());
        assertEquals(startMs + 73 * step, resolved.nextRefresh());
        assertNotNull(resolved.series());
        assertTrue(resolved.series().length >= 48);
        assertEquals(1.0, resolved.series()[resolved.series().length - 1][0], 1e-6);

        // Exactly at endMs and past endMs, the normal horizon is exclusive so the widget transitions cleanly to Tap to refresh
        // instead of stranding with a cancelled alarm.
        long endMs = startMs + 192 * step;
        assertNull(HormoneWidgetForecast.resolveValues(
            startMs, step, values, "pg/mL", 1, 20.0, endMs, Locale.US
        ));
        assertNull(HormoneWidgetForecast.resolveValues(
            startMs, step, values, "pg/mL", 1, 20.0, endMs + 1L, Locale.US
        ));
        assertEquals(Long.MAX_VALUE, HormoneWidgetForecast.nextRefreshAt(startMs, endMs, endMs));

        // Stale-forecast fallback after a Dose widget tap clamps past endMs so the cached curve stays visible
        // with "Tap to refresh" and no alarm loop instead of blanking out.
        HormoneWidgetForecast.ResolvedValues stalePastEnd = HormoneWidgetForecast.resolveValuesAtOrBeforeEnd(
            startMs, step, values, "pg/mL", 1, 20.0, endMs + 24 * 3_600_000L, Locale.US
        );
        assertNotNull(stalePastEnd);
        assertEquals("58.0 pg/mL", stalePastEnd.reading());
        assertEquals(endMs, stalePastEnd.asOf());
        assertEquals(Long.MAX_VALUE, stalePastEnd.nextRefresh());
        assertNotNull(stalePastEnd.series());
        assertTrue(stalePastEnd.series().length >= 48);
    }

    @Test public void staleForecastGateEnforcesModePreferencesRevisionAndDosePresence() {
        assertTrue(HormoneWidgetProvider.allowStaleForecast("transfem", 1, 2, "transfem", 2, 2, true));
        assertFalse(HormoneWidgetProvider.allowStaleForecast("transfem", 1, 2, "transmasc", 2, 2, true));
        assertFalse(HormoneWidgetProvider.allowStaleForecast("transfem", 1, 2, "transfem", 2, 3, true));
        assertFalse(HormoneWidgetProvider.allowStaleForecast("transfem", 2, 2, "transfem", 2, 2, true));
        assertFalse(HormoneWidgetProvider.allowStaleForecast("transfem", 2, 2, "transfem", 1, 2, true));
        assertFalse(HormoneWidgetProvider.allowStaleForecast("transfem", 1, 2, "transfem", 2, 2, false));
    }

    @Test public void forecastValidationRejectsExcessiveHorizonOrInvalidValues() {
        long publishedAt = 100 * 3_600_000L;
        double[] tooFar = new double[80]; // 79h > 73h cap
        assertFalse(HormoneWidgetForecast.validSpec(publishedAt, 3_600_000L, tooFar, "pg/mL", 1, 20.0, publishedAt));

        double[] exactLimit = new double[74]; // 73h == MAX_HORIZON_MS
        assertTrue(HormoneWidgetForecast.validSpec(publishedAt, 3_600_000L, exactLimit, "pg/mL", 1, 20.0, publishedAt));
        // 1ms beyond MAX_HORIZON_MS is rejected.
        assertFalse(HormoneWidgetForecast.validSpec(publishedAt, 3_600_000L, exactLimit, "pg/mL", 1, 20.0, publishedAt - 1L));

        double[] negative = new double[] { 100.0, -1.0 };
        assertFalse(HormoneWidgetForecast.validSpec(
            publishedAt - 3_600_000L, 3_600_000L, negative, "pg/mL", 1, 20.0, publishedAt
        ));
    }
}
