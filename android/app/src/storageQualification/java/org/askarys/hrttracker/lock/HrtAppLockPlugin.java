// SPDX-License-Identifier: MPL-2.0

package org.askarys.hrttracker.lock;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Collections;
import org.askarys.hrttracker.spike.MainActivity;

/**
 * Native Capacitor bridge for optional on-device biometric/device-credential app lock
 * and WindowManager.LayoutParams.FLAG_SECURE Recents privacy protection.
 */
@CapacitorPlugin(name = "HrtAppLock")
public final class HrtAppLockPlugin extends Plugin {
    private boolean supported;
    private volatile boolean destroyed;
    private boolean enablePromptActive;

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

    private boolean allowed() {
        if (destroyed || !supported) return false;
        Activity activity = getActivity();
        if (activity == null || activity.isDestroyed()) return false;
        String url = bridge.getWebView().getUrl();
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        return "https".equals(uri.getScheme())
            && "localhost".equals(uri.getHost())
            && uri.getPort() == -1
            && uri.getUserInfo() == null;
    }

    private AppLockController controller() {
        Activity activity = getActivity();
        return activity instanceof MainActivity main ? main.getAppLockController() : null;
    }

    private JSObject stateJson(boolean cancelled) {
        JSObject result = new JSObject();
        result.put("available", AppLock.canAuthenticate(getContext()));
        result.put("enabled", AppLock.isEnabled(getContext()));
        result.put("timeoutSeconds", AppLock.getTimeoutSeconds(getContext()));
        result.put("hideInRecents", AppLock.isHideInRecents(getContext()));
        if (cancelled) result.put("cancelled", true);
        return result;
    }

    @PluginMethod public void getState(PluginCall call) {
        onBundledPage(call, () -> call.resolve(stateJson(false)));
    }

    @PluginMethod public void setEnabled(PluginCall call) {
        Boolean requested = call.getBoolean("enabled");
        if (requested == null) {
            call.reject("Invalid app lock state.", "INVALID_LOCK_STATE");
            return;
        }
        onBundledPage(call, () -> {
            if (!requested) {
                if (!AppLock.setEnabled(getContext(), false)) {
                    rejectWrite(call);
                    return;
                }
                AppLockController lock = controller();
                if (lock != null) lock.clearLockOverlay();
                call.resolve(stateJson(false));
                return;
            }
            if (!AppLock.canAuthenticate(getContext())) {
                call.reject("No device screen lock is configured.", "LOCK_UNAVAILABLE");
                return;
            }
            if (AppLock.isEnabled(getContext())) {
                call.resolve(stateJson(false));
                return;
            }
            AppLockController lock = controller();
            if (lock == null || enablePromptActive) {
                reject(call);
                return;
            }
            enablePromptActive = true;
            lock.authenticateForEnable(
                () -> {
                    enablePromptActive = false;
                    if (destroyed) {
                        reject(call);
                        return;
                    }
                    if (!AppLock.setEnabled(getContext(), true)) {
                        rejectWrite(call);
                        return;
                    }
                    lock.applySecureFlag();
                    call.resolve(stateJson(false));
                },
                () -> {
                    enablePromptActive = false;
                    if (destroyed) {
                        reject(call);
                        return;
                    }
                    call.resolve(stateJson(true));
                },
                () -> {
                    enablePromptActive = false;
                    reject(call);
                }
            );
        });
    }

    @PluginMethod public void setTimeout(PluginCall call) {
        Integer requested = call.getInt("timeoutSeconds");
        if (requested == null || !AppLock.isValidTimeoutSeconds(requested)) {
            call.reject("Invalid lock timeout.", "INVALID_LOCK_TIMEOUT");
            return;
        }
        onBundledPage(call, () -> {
            if (!AppLock.setTimeoutSeconds(getContext(), requested)) {
                rejectWrite(call);
                return;
            }
            call.resolve(stateJson(false));
        });
    }

    @PluginMethod public void setHideInRecents(PluginCall call) {
        Boolean requested = call.getBoolean("hideInRecents");
        if (requested == null) {
            call.reject("Invalid Recents privacy state.", "INVALID_LOCK_STATE");
            return;
        }
        onBundledPage(call, () -> {
            if (!AppLock.setHideInRecents(getContext(), requested)) {
                rejectWrite(call);
                return;
            }
            AppLockController lock = controller();
            if (lock != null) lock.applySecureFlag();
            call.resolve(stateJson(false));
        });
    }

    private void onBundledPage(PluginCall call, Runnable work) {
        bridge.executeOnMainThread(() -> {
            if (destroyed) {
                reject(call);
                return;
            }
            if (!supported) {
                call.reject("App lock unsupported.", "LOCK_UNSUPPORTED");
                return;
            }
            if (!allowed()) {
                reject(call);
                return;
            }
            try {
                work.run();
            } catch (RuntimeException unavailable) {
                reject(call);
            }
        });
    }

    private static void reject(PluginCall call) {
        call.reject("App lock unavailable.", "LOCK_UNAVAILABLE");
    }

    /** A preference write that failed is a settings problem, not an unsupported device. */
    private static void rejectWrite(PluginCall call) {
        call.reject("App lock settings could not be saved.", "LOCK_WRITE_FAILED");
    }

    @Override protected Bundle saveInstanceState() { return null; }

    @Override protected void handleOnDestroy() {
        destroyed = true;
        enablePromptActive = false;
    }
}
