// SPDX-License-Identifier: MPL-2.0

package org.askarys.hrttracker.disguise;

import android.app.Activity;
import android.content.Context;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Bundle;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Collections;

/**
 * Native Capacitor bridge for toggling the neutral Android launcher icon disguise.
 * Restricted to the bundled https://localhost WebView origin with WebMessageListener active.
 */
@CapacitorPlugin(name = "HrtAppDisguise")
public final class HrtAppDisguisePlugin extends Plugin {
    private boolean supported;
    private volatile boolean destroyed;
    private Boolean lastAppliedDisguised;
    private String lastLocaleTags;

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
        // Heal any interrupted alias transition and align Recents off the UI thread at startup.
        boolean allowDisguiseRepair = supported;
        try {
            bridge.execute(() -> {
                if (destroyed) return;
                try {
                    boolean disguised = AppDisguise.repairForStartup(getContext(), allowDisguiseRepair);
                    bridge.executeOnMainThread(() -> applyBranding(disguised));
                } catch (RuntimeException ignored) {
                    // Startup repair and Recents branding are best-effort and never block launch.
                }
            });
        } catch (RuntimeException ignored) {
            // Startup worker scheduling is best-effort and never blocks launch.
        }
    }

    private void applyBranding(boolean disguised) {
        if (destroyed) return;
        Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        lastAppliedDisguised = disguised;
        lastLocaleTags = localeTagsOf(
            activity.getResources() != null ? activity.getResources().getConfiguration() : null
        );
        AppDisguise.applyTaskDescription(activity, disguised);
    }

    private static String localeTagsOf(Configuration config) {
        return config == null || config.getLocales() == null ? "" : config.getLocales().toLanguageTags();
    }

    static boolean shouldReapplyBrandingForLocale(
        Boolean lastDisguised,
        String lastLocaleTags,
        String nextLocaleTags
    ) {
        return lastDisguised != null
            && nextLocaleTags != null
            && !nextLocaleTags.isEmpty()
            && !nextLocaleTags.equals(lastLocaleTags);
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

    @PluginMethod public void getState(PluginCall call) {
        bridge.executeOnMainThread(() -> {
            if (destroyed) {
                reject(call);
                return;
            }
            if (!supported) {
                rejectUnsupported(call);
                return;
            }
            if (!allowed()) {
                reject(call);
                return;
            }
            bridge.execute(() -> {
                if (destroyed) {
                    reject(call);
                    return;
                }
                try {
                    boolean disguised = AppDisguise.isDisguised(getContext());
                    JSObject result = new JSObject();
                    result.put("disguised", disguised);
                    call.resolve(result);
                } catch (RuntimeException unavailable) {
                    reject(call);
                }
            });
        });
    }

    @PluginMethod public void setDisguised(PluginCall call) {
        Boolean requested = call.getBoolean("disguised");
        if (requested == null) {
            call.reject("Invalid disguise state.", "INVALID_DISGUISE_STATE");
            return;
        }
        bridge.executeOnMainThread(() -> {
            if (destroyed) {
                reject(call);
                return;
            }
            if (!supported) {
                rejectUnsupported(call);
                return;
            }
            if (!allowed()) {
                reject(call);
                return;
            }
            bridge.execute(() -> {
                if (destroyed) {
                    reject(call);
                    return;
                }
                try {
                    Context context = getContext();
                    boolean actual = AppDisguise.setDisguised(context, requested);
                    bridge.executeOnMainThread(() -> applyBranding(actual));
                    JSObject result = new JSObject();
                    result.put("disguised", actual);
                    call.resolve(result);
                } catch (RuntimeException unavailable) {
                    reject(call);
                }
            });
        });
    }

    private static void reject(PluginCall call) {
        call.reject("App disguise unavailable.", "DISGUISE_UNAVAILABLE");
    }

    private static void rejectUnsupported(PluginCall call) {
        call.reject("App disguise unsupported.", "DISGUISE_UNSUPPORTED");
    }

    @Override protected void handleOnConfigurationChanged(Configuration newConfig) {
        if (destroyed || newConfig == null) return;
        String nextLocaleTags = localeTagsOf(newConfig);
        if (!shouldReapplyBrandingForLocale(lastAppliedDisguised, lastLocaleTags, nextLocaleTags)) return;
        lastLocaleTags = nextLocaleTags;
        AppDisguise.applyTaskDescription(getActivity(), lastAppliedDisguised);
    }

    @Override protected Bundle saveInstanceState() { return null; }

    @Override protected void handleOnDestroy() { destroyed = true; }
}
