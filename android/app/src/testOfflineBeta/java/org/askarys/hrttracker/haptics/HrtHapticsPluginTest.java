package org.askarys.hrttracker.haptics;

import static org.junit.Assert.assertEquals;
import android.os.Build;
import android.view.HapticFeedbackConstants;
import org.junit.Test;

public final class HrtHapticsPluginTest {
    @Test public void mapsStylesAcrossAndroidApiLevels() {
        assertEquals(HapticFeedbackConstants.CLOCK_TICK, HrtHapticsPlugin.constantForStyle("tick", Build.VERSION_CODES.N));
        assertEquals(
            HapticFeedbackConstants.CLOCK_TICK,
            HrtHapticsPlugin.constantForStyle("tick", Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
        );

        assertEquals(
            HapticFeedbackConstants.VIRTUAL_KEY,
            HrtHapticsPlugin.constantForStyle("confirm", Build.VERSION_CODES.N)
        );
        assertEquals(
            HapticFeedbackConstants.CONFIRM,
            HrtHapticsPlugin.constantForStyle("confirm", Build.VERSION_CODES.R)
        );

        assertEquals(
            HapticFeedbackConstants.KEYBOARD_TAP,
            HrtHapticsPlugin.constantForStyle("select", Build.VERSION_CODES.R)
        );
        assertEquals(
            HapticFeedbackConstants.SEGMENT_FREQUENT_TICK,
            HrtHapticsPlugin.constantForStyle("select", Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
        );

        assertEquals(
            HapticFeedbackConstants.LONG_PRESS,
            HrtHapticsPlugin.constantForStyle("warning", Build.VERSION_CODES.Q)
        );
        assertEquals(
            HapticFeedbackConstants.REJECT,
            HrtHapticsPlugin.constantForStyle("warning", Build.VERSION_CODES.R)
        );
    }

    @Test public void rejectsNullAndUnknownStyles() {
        assertEquals(HrtHapticsPlugin.UNSUPPORTED_STYLE, HrtHapticsPlugin.constantForStyle(null, Build.VERSION_CODES.UPSIDE_DOWN_CAKE));
        assertEquals(HrtHapticsPlugin.UNSUPPORTED_STYLE, HrtHapticsPlugin.constantForStyle("", Build.VERSION_CODES.UPSIDE_DOWN_CAKE));
        assertEquals(HrtHapticsPlugin.UNSUPPORTED_STYLE, HrtHapticsPlugin.constantForStyle("heavy", Build.VERSION_CODES.UPSIDE_DOWN_CAKE));
    }
}
