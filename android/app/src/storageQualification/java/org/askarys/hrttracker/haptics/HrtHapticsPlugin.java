// SPDX-License-Identifier: MPL-2.0

package org.askarys.hrttracker.haptics;

import android.annotation.SuppressLint;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.HapticFeedbackConstants;
import android.view.View;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Collections;

/**
 * Lightweight native Android haptic feedback bridge using View.performHapticFeedback.
 * Automatically honors the user's global Android touch feedback preference and requires
 * no VIBRATE permission. Restricted to the bundled https://localhost WebView origin.
 */
@CapacitorPlugin(name = "HrtHaptics")
public final class HrtHapticsPlugin extends Plugin {
    static final int UNSUPPORTED_STYLE = -1;
    private boolean supported;
    private volatile boolean destroyed;

    @Override public void load() {
        try {
            bridge.getWebView().removeJavascriptInterface("androidBridge");
            supported = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                && !bridge.getConfig().isUsingLegacyBridge()
                && bridge.getServerUrl() == null
                && bridge.getAllowedOriginRules().equals(Collections.singleton("https://localhost"));
        } catch (RuntimeException unavailable) {
            supported = false;
        }
    }

    @SuppressLint("InlinedApi")
    static int constantForStyle(String style, int sdkInt) {
        if (style == null) return UNSUPPORTED_STYLE;
        switch (style) {
            case "tick":
                return HapticFeedbackConstants.CLOCK_TICK;
            case "confirm":
                return sdkInt >= Build.VERSION_CODES.R
                    ? HapticFeedbackConstants.CONFIRM
                    : HapticFeedbackConstants.VIRTUAL_KEY;
            case "select":
                return sdkInt >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                    ? HapticFeedbackConstants.SEGMENT_FREQUENT_TICK
                    : HapticFeedbackConstants.KEYBOARD_TAP;
            case "warning":
                return sdkInt >= Build.VERSION_CODES.R
                    ? HapticFeedbackConstants.REJECT
                    : HapticFeedbackConstants.LONG_PRESS;
            default:
                return UNSUPPORTED_STYLE;
        }
    }

    private boolean allowed() {
        if (destroyed || !supported) return false;
        String url = bridge.getWebView().getUrl();
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        return "https".equals(uri.getScheme())
            && "localhost".equals(uri.getHost())
            && uri.getPort() == -1
            && uri.getUserInfo() == null;
    }

    @PluginMethod public void impact(PluginCall call) {
        int feedback = constantForStyle(call.getString("style"), Build.VERSION.SDK_INT);
        if (feedback == UNSUPPORTED_STYLE) {
            call.reject("Invalid haptic style.", "INVALID_HAPTIC_STYLE");
            return;
        }
        bridge.executeOnMainThread(() -> {
            if (!allowed()) {
                call.resolve();
                return;
            }
            View view = bridge.getWebView();
            if (view != null) {
                view.performHapticFeedback(feedback);
            }
            call.resolve();
        });
    }

    @Override protected Bundle saveInstanceState() { return null; }

    @Override protected void handleOnDestroy() { destroyed = true; }
}
