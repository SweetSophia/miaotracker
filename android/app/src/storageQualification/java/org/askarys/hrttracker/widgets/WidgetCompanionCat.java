// SPDX-License-Identifier: MPL-2.0

package org.askarys.hrttracker.widgets;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import java.util.Calendar;

/**
 * Renders a mini hand-drawn Atmospheric Glass companion cat for opt-in widget
 * tiles. Uses the 104x68 proportions, dark/light outlines, and four colour
 * styles (flag, blue, pink, ink/Theme) of CompanionCatArt, mapping the nine
 * hour windows in src/utils/catSchedule.ts onto compact widget poses (awake,
 * eyes-closed rest, and duvet asleep/waking).
 */
final class WidgetCompanionCat {
    static final String STYLE_FLAG = "flag";
    static final String STYLE_BLUE = "blue";
    static final String STYLE_PINK = "pink";
    static final String STYLE_INK = "ink";

    private static final float VIEW_W = 104f;
    private static final float VIEW_H = 68f;
    private static final int BITMAP_W = 156;
    private static final int BITMAP_H = 102;

    static String normalizeStyle(String raw) {
        if (STYLE_BLUE.equals(raw) || STYLE_PINK.equals(raw) || STYLE_INK.equals(raw)) return raw;
        return STYLE_FLAG;
    }

    static Bitmap draw(String style, String palette, boolean darkSurface, long nowMs) {
        Calendar cal = Calendar.getInstance();
        cal.setTimeInMillis(nowMs);
        return drawForHour(style, palette, darkSurface, cal.get(Calendar.HOUR_OF_DAY));
    }

    static Bitmap drawForHour(String rawStyle, String rawPalette, boolean darkSurface, int hour) {
        String style = normalizeStyle(rawStyle);
        String palette = DoseWidgetAppearance.normalizePalette(rawPalette);
        int h = ((hour % 24) + 24) % 24;
        // Mirrors src/utils/catSchedule.ts + CompanionCatArt.tsx eye states:
        // droopy (waking [6,8), winding [20,21)), closed (napping [12,15), grooming [15,17), asleep [21,6)), open otherwise.
        boolean waking = h >= 6 && h < 8;
        boolean asleep = h >= 21 || h < 6;
        boolean droopy = waking || (h >= 20 && h < 21);
        boolean eyesClosed = asleep || (h >= 12 && h < 17);

        int ink = darkSurface ? Color.parseColor("#F3E8F0") : Color.parseColor("#33252A");
        int feature = darkSurface ? Color.parseColor("#251D2B") : ink;
        int blush = darkSurface ? Color.parseColor("#F4B2CC") : Color.parseColor("#E9A2BA");
        int earInner = darkSurface ? Color.parseColor("#E9A9C5") : Color.parseColor("#F2B8CC");
        int quilt = quiltColor(style, palette, darkSurface);
        int quiltFold = quiltFoldColor(style, palette, darkSurface);

        Bitmap bitmap = Bitmap.createBitmap(BITMAP_W, BITMAP_H, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        canvas.scale(BITMAP_W / VIEW_W, BITMAP_H / VIEW_H);

        Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        fill.setStyle(Paint.Style.FILL);

        Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setColor(ink);
        stroke.setStrokeWidth(2.6f);
        stroke.setStrokeCap(Paint.Cap.ROUND);
        stroke.setStrokeJoin(Paint.Join.ROUND);

        // Ground shadow
        fill.setColor(Color.argb(darkSurface ? 48 : 34, Color.red(ink), Color.green(ink), Color.blue(ink)));
        canvas.drawRoundRect(new RectF(18f, 57.5f, 82f, 61.5f), 2f, 2f, fill);

        // Curved tail on the right (matching CompanionCatArt donut pose)
        Path tail = new Path();
        tail.moveTo(76f, 54f);
        tail.cubicTo(88f, 55f, 95f, 45f, 92f, 34f);
        tail.cubicTo(90.5f, 29.5f, 85f, 30.5f, 85.5f, 35.5f);
        tail.cubicTo(86.5f, 42f, 82f, 48.5f, 75f, 48.5f);
        tail.close();
        fill.setColor(tailFill(style, palette, darkSurface));
        canvas.drawPath(tail, fill);
        canvas.drawPath(tail, stroke);

        // Rounded cat silhouette + ears
        Path body = new Path();
        body.moveTo(22f, 56f);
        body.cubicTo(16f, 56f, 16f, 39f, 24f, 31f);
        body.lineTo(25f, 17f);
        body.cubicTo(25.3f, 13.5f, 29f, 13f, 32f, 15.8f);
        body.lineTo(39f, 22.8f);
        body.cubicTo(45f, 21.2f, 53f, 21.2f, 59f, 22.8f);
        body.lineTo(66f, 15.8f);
        body.cubicTo(69f, 13f, 72.7f, 13.5f, 73f, 17f);
        body.lineTo(74f, 31f);
        body.cubicTo(82f, 39f, 82f, 56f, 74f, 56f);
        body.close();

        // Fill body (5 clipped stripes for flag; soft solid fill for blue/pink/ink)
        canvas.save();
        canvas.clipPath(body);
        if (STYLE_FLAG.equals(style)) {
            int blue = darkSurface ? Color.parseColor("#8BCFF2") : Color.parseColor("#78C6F2");
            int pink = darkSurface ? Color.parseColor("#F5AFCB") : Color.parseColor("#F5A9C4");
            int white = darkSurface ? Color.parseColor("#EBE5F0") : Color.parseColor("#FFFDFD");
            int[] bands = { blue, pink, white, pink, blue };
            float top = 14f;
            float bandH = (57f - top) / 5f;
            for (int i = 0; i < bands.length; i++) {
                fill.setColor(bands[i]);
                canvas.drawRect(14f, top + i * bandH, 84f, top + (i + 1) * bandH + 0.6f, fill);
            }
        } else {
            fill.setColor(bodyFill(style, palette, darkSurface));
            canvas.drawRect(14f, 13f, 84f, 58f, fill);
        }
        canvas.restore();

        // Inner ear washes
        fill.setColor(earInner);
        Path leftEar = new Path();
        leftEar.moveTo(27.5f, 27.5f);
        leftEar.lineTo(28.3f, 19.2f);
        leftEar.lineTo(35.2f, 25.5f);
        leftEar.close();
        canvas.drawPath(leftEar, fill);
        Path rightEar = new Path();
        rightEar.moveTo(70.5f, 27.5f);
        rightEar.lineTo(69.7f, 19.2f);
        rightEar.lineTo(62.8f, 25.5f);
        rightEar.close();
        canvas.drawPath(rightEar, fill);

        // Body outline
        canvas.drawPath(body, stroke);

        // Cheeks
        fill.setColor(blush);
        canvas.drawOval(new RectF(27f, 39.5f, 34.5f, 44f), fill);
        canvas.drawOval(new RectF(63.5f, 39.5f, 71f, 44f), fill);

        // Eyes & mouth
        Paint face = new Paint(stroke);
        face.setColor(STYLE_FLAG.equals(style) ? feature : ink);
        face.setStrokeWidth(2.4f);
        if (eyesClosed) {
            canvas.drawArc(new RectF(34f, 34f, 42.5f, 40.5f), 15f, 150f, false, face);
            canvas.drawArc(new RectF(55.5f, 34f, 64f, 40.5f), 15f, 150f, false, face);
        } else if (droopy) {
            fill.setColor(face.getColor());
            canvas.drawCircle(38.2f, 38.0f, 2.1f, fill);
            canvas.drawCircle(59.8f, 38.0f, 2.1f, fill);
            canvas.drawLine(34.5f, 35.6f, 42.0f, 35.6f, face);
            canvas.drawLine(56.0f, 35.6f, 63.5f, 35.6f, face);
        } else {
            fill.setColor(face.getColor());
            canvas.drawCircle(38.2f, 36.8f, 2.5f, fill);
            canvas.drawCircle(59.8f, 36.8f, 2.5f, fill);
        }
        // Tiny smile / nose
        Path mouth = new Path();
        mouth.moveTo(45.5f, 40.5f);
        mouth.quadTo(47.2f, 43.2f, 49f, 41f);
        mouth.quadTo(50.8f, 43.2f, 52.5f, 40.5f);
        canvas.drawPath(mouth, face);

        // Whiskers
        Paint whisker = new Paint(stroke);
        whisker.setStrokeWidth(1.9f);
        canvas.drawLine(14f, 37.5f, 21f, 38.5f, whisker);
        canvas.drawLine(14.5f, 43f, 21f, 42.5f, whisker);
        canvas.drawLine(77f, 38.5f, 84f, 37.5f, whisker);
        canvas.drawLine(77f, 42.5f, 83.5f, 43f, whisker);

        // Cozy duvet when asleep or waking up
        if (asleep || waking) {
            RectF duvet = asleep ? new RectF(17f, 44.5f, 80f, 58f) : new RectF(17f, 50f, 80f, 58f);
            fill.setColor(quilt);
            canvas.drawRoundRect(duvet, 7f, 7f, fill);
            canvas.drawRoundRect(duvet, 7f, 7f, stroke);
            Paint fold = new Paint(stroke);
            fold.setColor(quiltFold);
            fold.setStrokeWidth(2.0f);
            float foldY = asleep ? 51f : 54f;
            canvas.drawLine(25f, foldY, 72f, foldY, fold);
        } else {
            // Two little front paws
            fill.setColor(pawFill(style, palette, darkSurface));
            RectF leftPaw = new RectF(32f, 51f, 43f, 58f);
            RectF rightPaw = new RectF(55f, 51f, 66f, 58f);
            canvas.drawRoundRect(leftPaw, 4f, 4f, fill);
            canvas.drawRoundRect(leftPaw, 4f, 4f, stroke);
            canvas.drawRoundRect(rightPaw, 4f, 4f, fill);
            canvas.drawRoundRect(rightPaw, 4f, 4f, stroke);
        }

        // Tiny floating Z when asleep
        if (asleep) {
            Paint zPaint = new Paint(stroke);
            zPaint.setStrokeWidth(1.8f);
            Path z = new Path();
            z.moveTo(81f, 17f);
            z.lineTo(88f, 17f);
            z.lineTo(81f, 24f);
            z.lineTo(88f, 24f);
            canvas.drawPath(z, zPaint);
        }

        return bitmap;
    }

    private static int bodyFill(String style, String palette, boolean dark) {
        if (STYLE_BLUE.equals(style)) return Color.parseColor(dark ? "#8BCFF2" : "#BFE4FA");
        if (STYLE_PINK.equals(style)) return Color.parseColor(dark ? "#F2B2CE" : "#FAD4E3");
        if (DoseWidgetAppearance.PALETTE_PLUM.equals(palette)) {
            return Color.parseColor(dark ? "#6E5485" : "#E8D9F2");
        }
        if (DoseWidgetAppearance.PALETTE_TEAL.equals(palette)) {
            return Color.parseColor(dark ? "#437570" : "#D3ECE8");
        }
        return Color.parseColor(dark ? "#7F5447" : "#F3DFD6");
    }

    private static int tailFill(String style, String palette, boolean dark) {
        if (STYLE_FLAG.equals(style)) return Color.parseColor(dark ? "#F5AFCB" : "#F5A9C4");
        return bodyFill(style, palette, dark);
    }

    private static int pawFill(String style, String palette, boolean dark) {
        if (STYLE_FLAG.equals(style)) return Color.parseColor(dark ? "#8BCFF2" : "#78C6F2");
        return bodyFill(style, palette, dark);
    }

    private static int quiltColor(String style, String palette, boolean dark) {
        if (STYLE_INK.equals(style)) {
            if (DoseWidgetAppearance.PALETTE_PLUM.equals(palette)) {
                return Color.parseColor(dark ? "#4F3A61" : "#D6C0E8");
            }
            if (DoseWidgetAppearance.PALETTE_TEAL.equals(palette)) {
                return Color.parseColor(dark ? "#2E5854" : "#B8DFD9");
            }
            return Color.parseColor(dark ? "#603D33" : "#E6C7BA");
        }
        return Color.parseColor(dark ? "#54485E" : "#EFE2D9");
    }

    private static int quiltFoldColor(String style, String palette, boolean dark) {
        if (STYLE_INK.equals(style)) {
            if (DoseWidgetAppearance.PALETTE_PLUM.equals(palette)) {
                return Color.parseColor(dark ? "#7E6496" : "#B89CD0");
            }
            if (DoseWidgetAppearance.PALETTE_TEAL.equals(palette)) {
                return Color.parseColor(dark ? "#538A84" : "#89C1B9");
            }
            return Color.parseColor(dark ? "#8D6254" : "#C99F8D");
        }
        return Color.parseColor(dark ? "#7D6F88" : "#D2BEB1");
    }

    private WidgetCompanionCat() {}
}
