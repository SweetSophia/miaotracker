// SPDX-License-Identifier: MPL-2.0

package org.askarys.hrttracker.widgets;

import java.text.NumberFormat;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Pure native interpolator for compact multi-day hormone concentration forecasts.
 * Keeps the home-screen widget live across 30-minute intervals for a 72-hour forecast
 * horizon (validated up to 73 hours to tolerate minor clock skew) without launching the
 * WebView or reading raw health records.
 */
final class HormoneWidgetForecast {
    static final long UPDATE_STEP_MS = 30 * 60_000L;
    static final long MAX_HORIZON_MS = 73 * 3_600_000L;
    static final long WINDOW_MS = 24 * 3_600_000L;
    private static final double MIN_RELATIVE_SPAN = 0.5;
    private static final int MAX_SAMPLES = 240;

    record Resolved(String reading, long asOf, long expiresAt, long nextRefresh, JSONArray series, int trend) {}

    record ResolvedValues(String reading, long asOf, long expiresAt, long nextRefresh, double[][] series, int trend) {}

    static long endMs(JSONObject forecast) {
        if (forecast == null) return -1L;
        long start = forecast.optLong("startMs", -1L);
        long step = forecast.optLong("stepMs", -1L);
        JSONArray values = forecast.optJSONArray("values");
        if (start <= 0 || step <= 0 || values == null || values.length() < 2) return -1L;
        return start + (values.length() - 1L) * step;
    }

    static boolean validSpec(
        long start,
        long step,
        double[] values,
        String unit,
        int digits,
        double minSpan,
        long publishedAt
    ) {
        if (publishedAt <= 0 || start <= 0 || step < 60_000L || step > 3_600_000L) return false;
        if (values == null || values.length < 2 || values.length > MAX_SAMPLES) return false;
        if (unit == null || unit.isEmpty() || unit.length() > 16 || digits < 0 || digits > 2) return false;
        if (!Double.isFinite(minSpan) || minSpan <= 0) return false;
        long end = start + (values.length - 1L) * step;
        if (start > publishedAt || end < publishedAt || end - publishedAt > MAX_HORIZON_MS) return false;
        for (double v : values) {
            if (!Double.isFinite(v) || v < 0) return false;
        }
        return true;
    }

    static boolean valid(JSONObject forecast, long publishedAt) {
        if (forecast == null) return false;
        double[] values = readValues(forecast.optJSONArray("values"));
        return validSpec(
            forecast.optLong("startMs", -1L),
            forecast.optLong("stepMs", -1L),
            values,
            forecast.optString("unit", ""),
            forecast.optInt("digits", -1),
            forecast.optDouble("minSpan", Double.NaN),
            publishedAt
        );
    }

    static boolean active(JSONObject forecast, long now) {
        if (forecast == null) return false;
        long start = forecast.optLong("startMs", -1L);
        long end = endMs(forecast);
        return start > 0 && end > start && now >= start && now < end;
    }

    static ResolvedValues resolveValues(
        long start,
        long step,
        double[] values,
        String unit,
        int digits,
        double minSpan,
        long now,
        Locale locale
    ) {
        return resolveValues(start, step, values, unit, digits, minSpan, now, locale, false);
    }

    static ResolvedValues resolveValuesAtOrBeforeEnd(
        long start,
        long step,
        double[] values,
        String unit,
        int digits,
        double minSpan,
        long now,
        Locale locale
    ) {
        return resolveValues(start, step, values, unit, digits, minSpan, now, locale, true);
    }

    private static ResolvedValues resolveValues(
        long start,
        long step,
        double[] values,
        String unit,
        int digits,
        double minSpan,
        long now,
        Locale locale,
        boolean clampPastEnd
    ) {
        if (start <= 0 || step <= 0 || values == null || values.length < 2) return null;
        long end = start + (values.length - 1L) * step;
        if (now < start || (!clampPastEnd && now >= end)) return null;
        long evalTime = clampPastEnd ? Math.min(now, end) : now;
        double current = interpolate(values, start, step, evalTime);
        if (!Double.isFinite(current) || current <= 0) return null;

        String formatted = formatReading(current, digits, unit, locale);
        double[][] series = buildSeriesArray(values, start, step, evalTime, current, minSpan);
        int trend = 0;
        if (series != null && series.length >= 2) {
            trend = HormoneWidgetGraph.trend(series[0][1], series[series.length - 1][1]);
        }
        long nextRefresh = now < end ? nextRefreshAt(start, now, end) : Long.MAX_VALUE;
        return new ResolvedValues(formatted, evalTime, end, nextRefresh, series, trend);
    }

    static Resolved resolve(JSONObject forecast, long now, Locale locale) {
        if (!active(forecast, now)) return null;
        return resolveInternal(forecast, now, locale, false);
    }

    /**
     * Resolves a stale forecast after a record revision change, clamping at the terminal grid point
     * once wall-clock time passes endMs so the cached curve stays visible with "Tap to refresh".
     */
    static Resolved resolveStale(JSONObject forecast, long now, Locale locale) {
        if (forecast == null) return null;
        long start = forecast.optLong("startMs", -1L);
        long end = endMs(forecast);
        if (start <= 0 || end <= start || now < start) return null;
        return resolveInternal(forecast, now, locale, true);
    }

    private static Resolved resolveInternal(JSONObject forecast, long now, Locale locale, boolean clampPastEnd) {
        double[] values = readValues(forecast.optJSONArray("values"));
        ResolvedValues rv = resolveValues(
            forecast.optLong("startMs"),
            forecast.optLong("stepMs"),
            values,
            forecast.optString("unit", ""),
            forecast.optInt("digits", 1),
            forecast.optDouble("minSpan", 20.0),
            now,
            locale,
            clampPastEnd
        );
        if (rv == null) return null;
        return new Resolved(rv.reading(), rv.asOf(), rv.expiresAt(), rv.nextRefresh(), toJsonSeries(rv.series()), rv.trend());
    }

    static long nextRefreshAt(long startMs, long now, long endMs) {
        if (now >= endMs) return Long.MAX_VALUE;
        long elapsed = Math.max(0L, now - startMs);
        long aligned = startMs + ((elapsed / UPDATE_STEP_MS) + 1L) * UPDATE_STEP_MS;
        if (aligned <= now) aligned = now + UPDATE_STEP_MS;
        return Math.min(endMs, aligned);
    }

    static String formatReading(double value, int digits, String unit, Locale locale) {
        NumberFormat fmt = NumberFormat.getNumberInstance(locale == null ? Locale.US : locale);
        fmt.setGroupingUsed(false);
        fmt.setMinimumFractionDigits(digits);
        fmt.setMaximumFractionDigits(digits);
        return fmt.format(value) + " " + unit;
    }

    private static double[] readValues(JSONArray array) {
        if (array == null) return null;
        int len = array.length();
        double[] out = new double[len];
        for (int i = 0; i < len; i++) {
            out[i] = array.optDouble(i, Double.NaN);
        }
        return out;
    }

    private static double interpolate(double[] values, long start, long step, long instant) {
        int last = values.length - 1;
        if (instant <= start) return values[0];
        double pos = (double) (instant - start) / (double) step;
        int idx = (int) Math.floor(pos);
        if (idx >= last) return values[last];
        double frac = pos - idx;
        return values[idx] + frac * (values[idx + 1] - values[idx]);
    }

    private static double[][] buildSeriesArray(
        double[] values,
        long start,
        long step,
        long now,
        double current,
        double floorSpan
    ) {
        long windowStart = now - WINDOW_MS;
        int count = values.length;
        double[] times = new double[count + 1];
        double[] samples = new double[count + 1];
        int len = 0;
        for (int i = 0; i < count; i++) {
            long t = start + i * step;
            if (t < windowStart) continue;
            if (t >= now) break;
            double v = values[i];
            if (!Double.isFinite(v) || v < 0) return null;
            times[len] = (double) (t - windowStart) / (double) WINDOW_MS;
            samples[len] = v;
            len++;
        }
        times[len] = 1.0;
        samples[len] = current;
        len++;
        if (len < 2) return null;

        double low = samples[0];
        double high = samples[0];
        for (int i = 1; i < len; i++) {
            if (samples[i] < low) low = samples[i];
            if (samples[i] > high) high = samples[i];
        }
        double mid = (low + high) / 2.0;
        double actualSpan = high - low;
        double minSpan = Math.max(floorSpan, mid * MIN_RELATIVE_SPAN);

        double[][] series = new double[len][2];
        for (int i = 0; i < len; i++) {
            double raw = actualSpan >= minSpan
                ? (samples[i] - low) / actualSpan
                : 0.5 + (samples[i] - mid) / minSpan;
            series[i][0] = times[i];
            series[i][1] = Math.min(1.0, Math.max(0.0, raw));
        }
        return series;
    }

    private static JSONArray toJsonSeries(double[][] points) {
        if (points == null) return null;
        JSONArray series = new JSONArray();
        try {
            for (double[] pt : points) {
                JSONArray entry = new JSONArray();
                entry.put(pt[0]);
                entry.put(pt[1]);
                series.put(entry);
            }
        } catch (JSONException unexpected) {
            return null;
        }
        return series;
    }

    private HormoneWidgetForecast() {}
}
