// SPDX-License-Identifier: MPL-2.0

package org.askarys.hrttracker.widgets;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Shader;
import org.askarys.hrttracker.spike.R;
import org.json.JSONArray;

final class HormoneWidgetGraph {
    static final int WIDTH_DP = HormoneWidgetProvider.WIDTH_DP;
    static final int HEIGHT_DP = HormoneWidgetProvider.HEIGHT_DP + 42;

    static boolean fits(int width, int height) {
        return width >= WIDTH_DP && height >= HEIGHT_DP;
    }

    static boolean valid(JSONArray series) {
        if (series == null || series.length() < 2 || series.length() > 97) return false;
        double previous = -1;
        for (int i = 0; i < series.length(); i++) {
            JSONArray point = series.optJSONArray(i);
            if (point == null || point.length() != 2 || !(point.opt(0) instanceof Number)
                || !(point.opt(1) instanceof Number)) return false;
            double offset = point.optDouble(0, Double.NaN);
            double level = point.optDouble(1, Double.NaN);
            if (!(offset >= 0 && offset <= 1 && offset > previous && level >= 0 && level <= 1)) return false;
            previous = offset;
        }
        return true;
    }

    // Keep in sync with WIDGET_FLAT_DELTA in tests/mobile/hormoneWidgetGraph.test.ts.
    // Normalized vertical changes below ~4% of plot height (~5.6 px on 140 px) read as visually flat.
    private static final double FLAT_DELTA = 0.04;

    static int trend(double start, double end) {
        if (end - start >= FLAT_DELTA) return 1;
        if (start - end >= FLAT_DELTA) return -1;
        return 0;
    }

    // Called with the points accepted by draw().
    static int description(JSONArray series) {
        int direction = trend(series.optJSONArray(0).optDouble(1),
            series.optJSONArray(series.length() - 1).optDouble(1));
        if (direction > 0) return R.string.hormone_widget_history_higher;
        if (direction < 0) return R.string.hormone_widget_history_lower;
        return R.string.hormone_widget_history_same;
    }

    /**
     * The launcher receives only relative drawing coordinates, with no lab values or dose history.
     * Every stroke, area gradient, midline, and halo shares the base color's RGB with varying alpha
     * so Android's SRC_IN image tint list recolors the full graph cleanly for day/night themes.
     */
    static Bitmap draw(JSONArray series, int color) {
        if (!valid(series)) return null;
        final int width = 480;
        final int height = 160;
        final float padX = 12f;
        final float padTop = 14f;
        final float padBottom = 14f;
        final float plotW = width - 2f * padX;
        final float plotH = height - padTop - padBottom;

        int n = series.length();
        float[] xs = new float[n];
        float[] ys = new float[n];
        for (int i = 0; i < n; i++) {
            JSONArray point = series.optJSONArray(i);
            xs[i] = padX + (float) point.optDouble(0) * plotW;
            ys[i] = height - padBottom - (float) point.optDouble(1) * plotH;
        }

        // Smooth Catmull-Rom to cubic Bezier curve clamped to the plot bounds.
        Path curve = new Path();
        curve.moveTo(xs[0], ys[0]);
        if (n == 2) {
            curve.lineTo(xs[1], ys[1]);
        } else {
            for (int i = 0; i < n - 1; i++) {
                float x0 = i > 0 ? xs[i - 1] : xs[i];
                float y0 = i > 0 ? ys[i - 1] : ys[i];
                float x1 = xs[i];
                float y1 = ys[i];
                float x2 = xs[i + 1];
                float y2 = ys[i + 1];
                float x3 = i + 2 < n ? xs[i + 2] : xs[i + 1];
                float y3 = i + 2 < n ? ys[i + 2] : ys[i + 1];

                float cp1x = x1 + (x2 - x0) / 6f;
                float cp1y = clamp(y1 + (y2 - y0) / 6f, padTop, height - padBottom);
                float cp2x = x2 - (x3 - x1) / 6f;
                float cp2y = clamp(y2 - (y3 - y1) / 6f, padTop, height - padBottom);
                curve.cubicTo(cp1x, cp1y, cp2x, cp2y, x2, y2);
            }
        }

        Path area = new Path(curve);
        area.lineTo(xs[n - 1], height - padBottom);
        area.lineTo(xs[0], height - padBottom);
        area.close();

        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);

        // Subtle dashed horizontal midline for calm spatial grounding.
        Paint guide = new Paint(Paint.ANTI_ALIAS_FLAG);
        guide.setStyle(Paint.Style.STROKE);
        guide.setStrokeWidth(2f);
        guide.setColor(withAlpha(color, 36));
        guide.setPathEffect(new DashPathEffect(new float[] { 6f, 8f }, 0f));
        float midY = padTop + plotH * 0.5f;
        canvas.drawLine(padX, midY, width - padX, midY, guide);

        // Translucent vertical gradient wash beneath the curve.
        Paint wash = new Paint(Paint.ANTI_ALIAS_FLAG);
        wash.setStyle(Paint.Style.FILL);
        wash.setShader(new LinearGradient(
            0f, padTop, 0f, height - padBottom,
            withAlpha(color, 58), withAlpha(color, 0),
            Shader.TileMode.CLAMP
        ));
        canvas.drawPath(area, wash);

        // Primary curve stroke.
        Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
        line.setColor(color);
        line.setStrokeWidth(6f);
        line.setStrokeJoin(Paint.Join.ROUND);
        line.setStrokeCap(Paint.Cap.ROUND);
        line.setStyle(Paint.Style.STROKE);
        canvas.drawPath(curve, line);

        // Soft halo + crisp dot marking the current reading.
        float endX = xs[n - 1];
        float endY = ys[n - 1];
        Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
        dot.setStyle(Paint.Style.FILL);
        dot.setColor(withAlpha(color, 64));
        canvas.drawCircle(endX, endY, 12f, dot);
        dot.setColor(color);
        canvas.drawCircle(endX, endY, 6.5f, dot);

        return bitmap;
    }

    private static int withAlpha(int color, int alpha) {
        return Color.argb(alpha, Color.red(color), Color.green(color), Color.blue(color));
    }

    private static float clamp(float value, float min, float max) {
        return Math.max(min, Math.min(max, value));
    }

    private HormoneWidgetGraph() {}
}
