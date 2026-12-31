// SPDX-License-Identifier: MPL-2.0

package org.askarys.hrttracker.disguise;

import android.app.Activity;
import android.content.Context;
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
    private final Object startupLock = new Object();
    private boolean supported;
    private volatile boolean destroyed;
    private volatile boolean startupRepaired;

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
        try {
            bridge.execute(() -> {
                if (destroyed) return;
                Context context = getContext();
                boolean disguised;
                try {
                    disguised = ensureStartupRepaired(context);
                } catch (RuntimeException unavailable) {
                    // Never let a repair write failure suppress Recents branding.
                    try {
                        disguised = AppDisguise.isDisguised(context);
                    } catch (RuntimeException ignored) {
                        return;
                    }
                }
                boolean finalDisguised = disguised;
                bridge.executeOnMainThread(() -> {
                    if (!destroyed) AppDisguise.applyTaskDescription(getActivity(), finalDisguised);
                });
            });
        } catch (RuntimeException ignored) {
            // Startup worker scheduling is best-effort and never blocks launch.
        }
    }

    private boolean ensureStartupRepaired(Context context) {
        if (startupRepaired) return AppDisguise.isDisguised(context);
        synchronized (startupLock) {
            if (startupRepaired) return AppDisguise.isDisguised(context);
            boolean disguised = AppDisguise.repairIfNeeded(context);
            startupRepaired = true;
            return disguised;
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
                    boolean disguised = ensureStartupRepaired(getContext());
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
                    bridge.executeOnMainThread(() -> {
                        if (!destroyed) {
                            Activity activity = getActivity();
                            AppDisguise.applyTaskDescription(activity, actual);
                        }
                    });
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

    @Override protected Bundle saveInstanceState() { return null; }

    @Override protected void handleOnDestroy() { destroyed = true; }
}
