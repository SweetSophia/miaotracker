// SPDX-License-Identifier: MPL-2.0

package org.askarys.hrttracker.widgets;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.WindowCompat;
import org.askarys.hrttracker.spike.R;
import org.askarys.hrttracker.storage.HrtNativeStoragePlugin;
import org.json.JSONArray;

/** Each tile owns its display source, background, and optional cat. Configuration never reads the health record. */
public final class HormoneWidgetConfigure extends AppCompatActivity {
    private static final String SAMPLE_SERIES = "[[0,0.34],[0.2,0.46],[0.4,0.62],[0.6,0.74],[0.8,0.68],[1,0.78]]";

    private int id;
    private boolean night;
    private HormoneWidgetOptions.Source source;
    private String theme;
    private boolean showCat;

    private View previewRoot;
    private TextView previewTitle;
    private ImageView previewCat;
    private ImageView previewSettings;
    private TextView previewReading;
    private TextView previewTrend;
    private TextView previewStatus;
    private TextView previewTime;
    private ImageView previewGraph;
    private TextView previewHistory;
    private LinearLayout sourceList;
    private LinearLayout themeGrid;
    private LinearLayout catToggleRow;

    @Override protected void attachBaseContext(Context base) {
        super.attachBaseContext(HormoneWidgetLocale.localized(base));
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        setResult(RESULT_CANCELED);
        id = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        if (!HormoneWidgetProvider.owns(this, id)) {
            finish();
            return;
        }

        night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
            == Configuration.UI_MODE_NIGHT_YES;
        getWindow().setStatusBarColor(pageBg());
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
            getWindow().setNavigationBarColor(pageBg());
        }
        androidx.core.view.WindowInsetsControllerCompat insetsController =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        insetsController.setAppearanceLightStatusBars(!night);
        insetsController.setAppearanceLightNavigationBars(!night);

        HormoneWidgetOptions saved = HormoneWidgetOptions.readSaved(this, id);
        if (saved == null) {
            saved = new HormoneWidgetOptions(
                HormoneWidgetOptions.Source.AUTOMATIC,
                HormoneWidgetOptions.DEFAULT_THEME,
                false
            );
        }
        source = state == null ? saved.source : HormoneWidgetOptions.Source.read(state.getString("source"));
        theme = state == null ? saved.theme : HormoneWidgetOptions.normalizeTheme(state.getString("theme"));
        showCat = state == null ? saved.showCat : state.getBoolean("showCat", false);

        LinearLayout root = column();
        root.setBackgroundColor(pageBg());
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        root.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        LinearLayout content = column();
        int padH = dp(20);
        content.setPadding(padH, dp(18), padH, dp(24));
        scroll.addView(content);

        TextView pageHeading = new TextView(this);
        pageHeading.setText(R.string.hormone_widget_settings);
        pageHeading.setTextSize(22);
        pageHeading.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        pageHeading.setTextColor(inkPrimary());
        LinearLayout.LayoutParams headLp =
            new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        headLp.bottomMargin = dp(16);
        content.addView(pageHeading, headLp);

        FrameLayout previewFrame = new FrameLayout(this);
        previewFrame.setBackgroundResource(R.drawable.dose_widget_preview_wallpaper);
        previewFrame.setPadding(dp(16), dp(16), dp(16), dp(16));
        LinearLayout.LayoutParams frameLp =
            new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        frameLp.bottomMargin = dp(20);
        content.addView(previewFrame, frameLp);

        View previewTile = LayoutInflater.from(this).inflate(R.layout.hormone_widget_wide, previewFrame, false);
        FrameLayout.LayoutParams tileLp =
            new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(176), Gravity.CENTER);
        previewFrame.addView(previewTile, tileLp);
        previewRoot = previewTile.findViewById(R.id.hormone_widget_wide_root);
        View innerRoot = previewTile.findViewById(R.id.hormone_widget_root);
        if (innerRoot != null) innerRoot.setBackgroundColor(Color.TRANSPARENT);
        previewTitle = previewTile.findViewById(R.id.hormone_widget_title);
        previewCat = previewTile.findViewById(R.id.hormone_widget_cat);
        previewSettings = previewTile.findViewById(R.id.hormone_widget_settings);
        previewReading = previewTile.findViewById(R.id.hormone_widget_reading);
        previewTrend = previewTile.findViewById(R.id.hormone_widget_trend);
        previewStatus = previewTile.findViewById(R.id.hormone_widget_status);
        previewTime = previewTile.findViewById(R.id.hormone_widget_time);
        previewGraph = previewTile.findViewById(R.id.hormone_widget_graph);
        previewHistory = previewTile.findViewById(R.id.hormone_widget_history);

        content.addView(sectionHeading(R.string.widget_background));
        themeGrid = column();
        LinearLayout.LayoutParams themeLp =
            new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        themeLp.bottomMargin = dp(12);
        content.addView(themeGrid, themeLp);

        catToggleRow = new LinearLayout(this);
        catToggleRow.setOrientation(LinearLayout.HORIZONTAL);
        catToggleRow.setGravity(Gravity.CENTER_VERTICAL);
        catToggleRow.setPadding(dp(14), dp(12), dp(14), dp(12));
        catToggleRow.setMinimumHeight(dp(54));
        LinearLayout.LayoutParams catLp =
            new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        catLp.bottomMargin = dp(20);
        content.addView(catToggleRow, catLp);

        content.addView(sectionHeading(R.string.hormone_widget_data));
        TextView hint = new TextView(this);
        hint.setText(R.string.hormone_widget_data_hint);
        hint.setTextSize(13);
        hint.setTextColor(inkMuted());
        hint.setLineSpacing(0f, 1.2f);
        LinearLayout.LayoutParams hintLp =
            new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        hintLp.bottomMargin = dp(10);
        content.addView(hint, hintLp);

        sourceList = column();
        content.addView(sourceList);

        LinearLayout footer = column();
        footer.setBackgroundColor(pageBg());
        View divider = new View(this);
        divider.setBackgroundColor(hairline());
        footer.addView(divider, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1)));

        LinearLayout footerInner = new LinearLayout(this);
        footerInner.setOrientation(LinearLayout.HORIZONTAL);
        footerInner.setPadding(padH, dp(12), padH, dp(14));
        footer.addView(footerInner,
            new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        TextView cancel = makeButton(getString(android.R.string.cancel), false);
        cancel.setOnClickListener(v -> finish());
        LinearLayout.LayoutParams cancelLp = new LinearLayout.LayoutParams(0, dp(46), 1f);
        cancelLp.rightMargin = dp(8);
        footerInner.addView(cancel, cancelLp);

        TextView save = makeButton(getString(R.string.widget_save), true);
        save.setOnClickListener(v -> save());
        LinearLayout.LayoutParams saveLp = new LinearLayout.LayoutParams(0, dp(46), 1.4f);
        footerInner.addView(save, saveLp);

        root.addView(footer,
            new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        setContentView(root);

        renderThemeGrid();
        renderCatToggle();
        renderSourceList();
        renderPreview();
    }

    private void renderPreview() {
        String palette = HormoneWidgetOptions.palette(this);
        String catStyle = HormoneWidgetOptions.catStyle(this);
        DoseWidgetAppearance.Style style = HormoneWidgetOptions.DEFAULT_THEME.equals(theme)
            ? null : DoseWidgetAppearance.styleOf(this, theme, palette);
        boolean darkSurface = style != null ? style.dark : night;
        int nameColor = style == null ? getColor(R.color.hormone_widget_text) : style.nameColor;
        int timeColor = style == null ? nameColor : style.timeColor;
        int accent = style == null ? getColor(R.color.hormone_widget_line) : style.accentColor;

        previewRoot.setBackgroundResource(style == null ? R.drawable.hormone_widget_background : style.backgroundRes);
        int titleRes = source == HormoneWidgetOptions.Source.AUTOMATIC ? R.string.hormone_widget_name : source.label;
        previewTitle.setText(titleRes);
        previewTitle.setTextColor(nameColor);
        previewSettings.setImageTintList(ColorStateList.valueOf(nameColor));

        if (showCat) {
            previewCat.setImageBitmap(WidgetCompanionCat.draw(catStyle, palette, darkSurface, System.currentTimeMillis()));
            previewCat.setVisibility(View.VISIBLE);
        } else {
            previewCat.setVisibility(View.GONE);
        }

        previewStatus.setVisibility(View.GONE);
        previewReading.setVisibility(View.VISIBLE);
        previewReading.setTextColor(nameColor);
        previewReading.setText(sampleReadingFor(source));

        if (source.lab) {
            previewTrend.setVisibility(View.GONE);
            previewGraph.setVisibility(View.GONE);
            previewHistory.setVisibility(View.GONE);
            previewTime.setText(getString(R.string.hormone_widget_measured,
                HormoneWidgetLocale.timestamp(this, System.currentTimeMillis())));
        } else {
            previewTrend.setVisibility(View.VISIBLE);
            previewTrend.setText("\u2197");
            previewTrend.setContentDescription(getText(R.string.hormone_widget_history_higher));
            previewTrend.setTextColor(accent);
            previewTrend.setBackgroundResource(style != null ? style.trendBgRes
                : (darkSurface ? R.drawable.hormone_widget_trend_bg_dark
                    : R.drawable.hormone_widget_trend_bg_light));
            try {
                JSONArray sample = new JSONArray(SAMPLE_SERIES);
                previewGraph.setImageBitmap(HormoneWidgetGraph.draw(sample, accent));
                previewGraph.setVisibility(View.VISIBLE);
                previewHistory.setVisibility(View.VISIBLE);
                previewHistory.setTextColor(timeColor);
            } catch (Exception ignored) {
                previewGraph.setVisibility(View.GONE);
                previewHistory.setVisibility(View.GONE);
            }
            previewTime.setText(getString(R.string.hormone_widget_as_of,
                HormoneWidgetLocale.timestamp(this, System.currentTimeMillis())));
        }
        previewTime.setVisibility(View.VISIBLE);
        previewTime.setTextColor(timeColor);
    }

    private String sampleReadingFor(HormoneWidgetOptions.Source src) {
        if (src == HormoneWidgetOptions.Source.TESTOSTERONE || src == HormoneWidgetOptions.Source.TESTOSTERONE_LAB) {
            return "520 ng/dL";
        }
        if (src == HormoneWidgetOptions.Source.CYPROTERONE) {
            return "6.4 ng/mL";
        }
        return "148.0 pg/mL";
    }

    private void renderThemeGrid() {
        themeGrid.removeAllViews();
        String[][] rows = {
            { HormoneWidgetOptions.DEFAULT_THEME },
            { DoseWidgetAppearance.LIGHT, DoseWidgetAppearance.DARK },
            { DoseWidgetAppearance.GLASS_LIGHT, DoseWidgetAppearance.GLASS_DARK },
        };
        for (int r = 0; r < rows.length; r++) {
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            LinearLayout.LayoutParams rowLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            if (r > 0) rowLp.topMargin = dp(8);
            for (int c = 0; c < rows[r].length; c++) {
                String choice = rows[r][c];
                View card = buildThemeCard(choice);
                LinearLayout.LayoutParams cardLp =
                    new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f);
                if (rows[r].length > 1) {
                    if (c == 0) cardLp.rightMargin = dp(5);
                    else cardLp.leftMargin = dp(5);
                }
                row.addView(card, cardLp);
            }
            themeGrid.addView(row, rowLp);
        }
    }

    private View buildThemeCard(String choice) {
        boolean active = choice.equals(theme);
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.HORIZONTAL);
        card.setGravity(Gravity.CENTER_VERTICAL);
        card.setPadding(dp(12), dp(12), dp(12), dp(12));
        card.setMinimumHeight(dp(52));

        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(14));
        bg.setColor(active ? selectedRowBg() : cardBg());
        bg.setStroke(dp(active ? 2 : 1), active ? accentColor() : hairline());
        card.setBackground(bg);

        FrameLayout swatchFrame = new FrameLayout(this);
        LinearLayout.LayoutParams swatchLp = new LinearLayout.LayoutParams(dp(26), dp(26));
        swatchLp.rightMargin = dp(10);
        if (DoseWidgetAppearance.isTranslucent(choice)) {
            GradientDrawable backdrop = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[] { 0xFFC9A89B, 0xFF53697D });
            backdrop.setCornerRadius(dp(8));
            swatchFrame.setBackground(backdrop);
        }
        View swatch = new View(this);
        DoseWidgetAppearance.Style style = HormoneWidgetOptions.DEFAULT_THEME.equals(choice)
            ? null : DoseWidgetAppearance.styleOf(this, choice, HormoneWidgetOptions.palette(this));
        swatch.setBackgroundResource(style == null ? R.drawable.hormone_widget_background : style.backgroundRes);
        swatchFrame.addView(swatch,
            new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        card.addView(swatchFrame, swatchLp);

        TextView label = new TextView(this);
        label.setText(HormoneWidgetOptions.themeLabel(choice));
        label.setTextSize(13);
        label.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        label.setTextColor(inkPrimary());
        label.setMaxLines(2);
        label.setEllipsize(TextUtils.TruncateAt.END);
        card.addView(label, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView check = new TextView(this);
        check.setText("\u2713");
        check.setTextSize(14);
        check.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        check.setTextColor(accentColor());
        check.setVisibility(active ? View.VISIBLE : View.INVISIBLE);
        card.addView(check, new LinearLayout.LayoutParams(dp(18), ViewGroup.LayoutParams.WRAP_CONTENT));

        card.setOnClickListener(v -> {
            theme = choice;
            renderThemeGrid();
            renderPreview();
        });
        return card;
    }

    private void renderCatToggle() {
        catToggleRow.removeAllViews();
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(14));
        bg.setColor(showCat ? selectedRowBg() : cardBg());
        bg.setStroke(dp(showCat ? 2 : 1), showCat ? accentColor() : hairline());
        catToggleRow.setBackground(bg);

        ImageView icon = new ImageView(this);
        icon.setImageBitmap(WidgetCompanionCat.draw(
            HormoneWidgetOptions.catStyle(this),
            HormoneWidgetOptions.palette(this),
            night,
            System.currentTimeMillis()
        ));
        icon.setScaleType(ImageView.ScaleType.FIT_CENTER);
        LinearLayout.LayoutParams iconLp = new LinearLayout.LayoutParams(dp(34), dp(22));
        iconLp.rightMargin = dp(10);
        catToggleRow.addView(icon, iconLp);

        TextView label = new TextView(this);
        label.setText(R.string.widget_show_cat);
        label.setTextSize(14);
        label.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        label.setTextColor(inkPrimary());
        catToggleRow.addView(label, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView check = new TextView(this);
        check.setText(showCat ? "\u2713" : "");
        check.setTextSize(15);
        check.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        check.setTextColor(accentColor());
        check.setGravity(Gravity.CENTER);
        catToggleRow.addView(check, new LinearLayout.LayoutParams(dp(22), ViewGroup.LayoutParams.WRAP_CONTENT));

        catToggleRow.setOnClickListener(v -> {
            showCat = !showCat;
            renderCatToggle();
            renderPreview();
        });
    }

    private void renderSourceList() {
        sourceList.removeAllViews();
        HormoneWidgetOptions.Source[] all = HormoneWidgetOptions.Source.values();
        for (int i = 0; i < all.length; i++) {
            HormoneWidgetOptions.Source choice = all[i];
            boolean active = choice == source;
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setMinimumHeight(dp(50));
            row.setPadding(dp(12), dp(10), dp(12), dp(10));
            if (active) {
                GradientDrawable bg = new GradientDrawable();
                bg.setCornerRadius(dp(12));
                bg.setColor(selectedRowBg());
                row.setBackground(bg);
            }
            TextView label = new TextView(this);
            label.setText(choice.label);
            label.setTextSize(14);
            label.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
            label.setTextColor(inkPrimary());
            row.addView(label, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

            TextView check = new TextView(this);
            check.setText(active ? "\u2713" : "");
            check.setTextSize(15);
            check.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
            check.setTextColor(accentColor());
            row.addView(check, new LinearLayout.LayoutParams(dp(22), ViewGroup.LayoutParams.WRAP_CONTENT));

            row.setOnClickListener(v -> {
                source = choice;
                renderSourceList();
                renderPreview();
            });
            sourceList.addView(row,
                new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            if (i < all.length - 1) {
                View divider = new View(this);
                divider.setBackgroundColor(hairline());
                LinearLayout.LayoutParams divLp =
                    new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1));
                divLp.leftMargin = dp(12);
                divLp.rightMargin = dp(12);
                sourceList.addView(divider, divLp);
            }
        }
    }

    private void save() {
        if (!HormoneWidgetProvider.owns(this, id)) { finish(); return; }
        new HormoneWidgetOptions(source, theme, showCat).save(this, id);
        HrtNativeStoragePlugin.refreshHormoneWidget(getApplicationContext(), () -> {});
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id));
        finish();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        state.putString("source", source == null ? HormoneWidgetOptions.AUTO : source.key);
        state.putString("theme", theme);
        state.putBoolean("showCat", showCat);
        super.onSaveInstanceState(state);
    }

    private LinearLayout column() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        return layout;
    }

    private TextView sectionHeading(int text) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(13);
        view.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        view.setTextColor(inkMuted());
        view.setPadding(0, dp(4), 0, dp(8));
        return view;
    }

    private TextView makeButton(String label, boolean primary) {
        TextView button = new TextView(this);
        button.setText(label);
        button.setTextSize(15);
        button.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        button.setGravity(Gravity.CENTER);
        button.setTextColor(primary ? 0xFFFFFFFF : inkPrimary());
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(999));
        if (primary) {
            bg.setColor(ctaColor());
        } else {
            bg.setColor(cardBg());
            bg.setStroke(dp(1), hairline());
        }
        button.setBackground(bg);
        return button;
    }

    private int pageBg() { return night ? 0xFF16141A : 0xFFFAF6F2; }
    private int cardBg() { return night ? 0xFF211D26 : 0xFFFFFFFF; }
    private int selectedRowBg() { return night ? 0xFF2D2535 : 0xFFF3E8E2; }
    private int inkPrimary() { return night ? 0xFFF5EFEA : 0xFF2B231E; }
    private int inkMuted() { return night ? 0xFFA89E97 : 0xFF6E5F57; }
    private int hairline() { return night ? 0xFF332E3A : 0xFFE3D9D2; }
    private int accentColor() {
        return DoseWidgetAppearance.paletteAccentColor(HormoneWidgetOptions.palette(this), night);
    }
    private int ctaColor() {
        return DoseWidgetAppearance.paletteCtaColor(HormoneWidgetOptions.palette(this), night);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
