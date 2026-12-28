// SPDX-License-Identifier: MPL-2.0

package org.askarys.hrttracker.widgets;

import android.content.Context;
import android.graphics.Color;
import org.askarys.hrttracker.spike.R;

/** Surface themes, palette accents, and responsive breakpoints shared by widget renderers and config screens. */
final class DoseWidgetAppearance {
    static final String LIGHT = "light";
    static final String DARK = "dark";
    static final String GLASS_LIGHT = "glass_light";
    static final String GLASS_DARK = "glass_dark";
    static final String[] THEMES = { LIGHT, DARK, GLASS_LIGHT, GLASS_DARK };

    static final String PALETTE_TERRACOTTA = "terracotta";
    static final String PALETTE_PLUM = "plum";
    static final String PALETTE_TEAL = "teal";

    static final int WIDE_MIN_WIDTH_DP = 210;
    static final int TALL_MIN_HEIGHT_DP = 118;

    enum LayoutMode {
        COMPACT,
        WIDE,
        TALL
    }

    static final class Style {
        final String id;
        final boolean dark;
        final int backgroundRes;
        final int nameColor;
        final int timeColor;
        final int accentColor;
        final int trendBgRes;
        final int ctaBgRes;
        final int ctaTextColor;
        final int loggedBgRes;
        final int loggedTextColor;
        final int mutedBgRes;
        final int mutedTextColor;
        final int secondaryBgRes;
        final int secondaryTextColor;

        private Style(Context context, String id, boolean dark, int backgroundRes, int nameColorRes, int timeColorRes,
            int accentColor, int trendBgRes, int ctaBgRes, int ctaTextColorRes, int loggedBgRes, int loggedTextColorRes,
            int mutedBgRes, int mutedTextColorRes, int secondaryBgRes, int secondaryTextColorRes) {
            this.id = id;
            this.dark = dark;
            this.backgroundRes = backgroundRes;
            this.nameColor = context.getColor(nameColorRes);
            this.timeColor = context.getColor(timeColorRes);
            this.accentColor = accentColor;
            this.trendBgRes = trendBgRes;
            this.ctaBgRes = ctaBgRes;
            this.ctaTextColor = context.getColor(ctaTextColorRes);
            this.loggedBgRes = loggedBgRes;
            this.loggedTextColor = context.getColor(loggedTextColorRes);
            this.mutedBgRes = mutedBgRes;
            this.mutedTextColor = context.getColor(mutedTextColorRes);
            this.secondaryBgRes = secondaryBgRes;
            this.secondaryTextColor = context.getColor(secondaryTextColorRes);
        }
    }

    private DoseWidgetAppearance() {}

    static String normalizeTheme(String raw) {
        if (DARK.equals(raw) || GLASS_LIGHT.equals(raw) || GLASS_DARK.equals(raw))
            return raw;
        return LIGHT;
    }

    static String normalizePalette(String raw) {
        if (PALETTE_PLUM.equals(raw) || PALETTE_TEAL.equals(raw))
            return raw;
        return PALETTE_TERRACOTTA;
    }

    static boolean isTranslucent(String theme) {
        return GLASS_LIGHT.equals(theme) || GLASS_DARK.equals(theme);
    }

    static LayoutMode layoutModeForSize(int widthDp, int heightDp) {
        if (heightDp >= TALL_MIN_HEIGHT_DP)
            return LayoutMode.TALL;
        if (widthDp >= WIDE_MIN_WIDTH_DP)
            return LayoutMode.WIDE;
        return LayoutMode.COMPACT;
    }

    static int layoutResource(LayoutMode mode) {
        if (mode == LayoutMode.WIDE)
            return R.layout.dose_widget_wide;
        if (mode == LayoutMode.TALL)
            return R.layout.dose_widget;
        return R.layout.dose_widget_compact;
    }

    static int paletteAccentColor(String rawPalette, boolean dark) {
        String palette = normalizePalette(rawPalette);
        if (PALETTE_PLUM.equals(palette)) {
            return Color.parseColor(dark ? "#D8ABE8" : "#734694");
        }
        if (PALETTE_TEAL.equals(palette)) {
            return Color.parseColor(dark ? "#7AD0C4" : "#2A7269");
        }
        return Color.parseColor(dark ? "#E89A84" : "#A8533E");
    }

    static int paletteCtaColor(String rawPalette, boolean dark) {
        String palette = normalizePalette(rawPalette);
        if (PALETTE_PLUM.equals(palette)) {
            return Color.parseColor(dark ? "#8A56B2" : "#7A4E9A");
        }
        if (PALETTE_TEAL.equals(palette)) {
            return Color.parseColor(dark ? "#2B7F74" : "#2A7269");
        }
        return Color.parseColor(dark ? "#C4684F" : "#A8533E");
    }

    private static int paletteCtaDrawable(String rawPalette, boolean dark) {
        String palette = normalizePalette(rawPalette);
        if (PALETTE_PLUM.equals(palette)) {
            return dark ? R.drawable.dose_widget_cta_plum_dark : R.drawable.dose_widget_cta_plum_light;
        }
        if (PALETTE_TEAL.equals(palette)) {
            return dark ? R.drawable.dose_widget_cta_teal_dark : R.drawable.dose_widget_cta_teal_light;
        }
        return dark ? R.drawable.dose_widget_cta_dark : R.drawable.dose_widget_cta_light;
    }

    static Style styleOf(Context context, String rawTheme) {
        return styleOf(context, rawTheme, HormoneWidgetOptions.palette(context));
    }

    static Style styleOf(Context context, String rawTheme, String rawPalette) {
        String theme = normalizeTheme(rawTheme);
        String palette = normalizePalette(rawPalette);
        if (DARK.equals(theme)) {
            return new Style(context, DARK, true, R.drawable.dose_widget_bg_dark,
                R.color.dose_widget_dark_name, R.color.dose_widget_dark_time,
                paletteAccentColor(palette, true), R.drawable.hormone_widget_trend_bg_dark,
                paletteCtaDrawable(palette, true), R.color.dose_widget_cta_text,
                R.drawable.dose_widget_status_logged_dark, R.color.dose_widget_dark_logged,
                R.drawable.dose_widget_status_muted_dark, R.color.dose_widget_dark_muted,
                R.drawable.dose_widget_secondary_dark, R.color.dose_widget_dark_secondary);
        }
        if (GLASS_LIGHT.equals(theme)) {
            return new Style(context, GLASS_LIGHT, false, R.drawable.dose_widget_bg_glass_light,
                R.color.dose_widget_glass_light_name, R.color.dose_widget_glass_light_time,
                paletteAccentColor(palette, false), R.drawable.hormone_widget_trend_bg_light,
                paletteCtaDrawable(palette, false), R.color.dose_widget_cta_text,
                R.drawable.dose_widget_status_logged_glass_light, R.color.dose_widget_glass_light_logged,
                R.drawable.dose_widget_status_muted_glass_light, R.color.dose_widget_glass_light_muted,
                R.drawable.dose_widget_secondary_glass_light, R.color.dose_widget_glass_light_secondary);
        }
        if (GLASS_DARK.equals(theme)) {
            return new Style(context, GLASS_DARK, true, R.drawable.dose_widget_bg_glass_dark,
                R.color.dose_widget_glass_dark_name, R.color.dose_widget_glass_dark_time,
                paletteAccentColor(palette, true), R.drawable.hormone_widget_trend_bg_dark,
                paletteCtaDrawable(palette, true), R.color.dose_widget_cta_text,
                R.drawable.dose_widget_status_logged_glass_dark, R.color.dose_widget_glass_dark_logged,
                R.drawable.dose_widget_status_muted_glass_dark, R.color.dose_widget_glass_dark_muted,
                R.drawable.dose_widget_secondary_glass_dark, R.color.dose_widget_glass_dark_secondary);
        }
        return new Style(context, LIGHT, false, R.drawable.dose_widget_bg_light,
            R.color.dose_widget_light_name, R.color.dose_widget_light_time,
            paletteAccentColor(palette, false), R.drawable.hormone_widget_trend_bg_light,
            paletteCtaDrawable(palette, false), R.color.dose_widget_cta_text,
            R.drawable.dose_widget_status_logged_light, R.color.dose_widget_light_logged,
            R.drawable.dose_widget_status_muted_light, R.color.dose_widget_light_muted,
            R.drawable.dose_widget_secondary_light, R.color.dose_widget_light_secondary);
    }
}
