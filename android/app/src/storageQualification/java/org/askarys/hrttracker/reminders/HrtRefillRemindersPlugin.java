// SPDX-License-Identifier: MPL-2.0

package org.askarys.hrttracker.reminders;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayDeque;
import java.util.Collections;
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(
    name = "HrtRefillReminders",
    permissions = @Permission(alias = "notifications", strings = Manifest.permission.POST_NOTIFICATIONS)
)
public final class HrtRefillRemindersPlugin extends Plugin {
    private static final Pattern OPEN_PATH = Pattern.compile("/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}");
    private boolean supported;
    private volatile boolean destroyed;
    private final ArrayDeque<String> pendingTokens = new ArrayDeque<>();

    @Override public void load() {
        bridge.getWebView().removeJavascriptInterface("androidBridge");
        try {
            supported = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                && !bridge.getConfig().isUsingLegacyBridge() && bridge.getServerUrl() == null
                && bridge.getAllowedOriginRules().equals(Collections.singleton("https://localhost"));
        } catch (RuntimeException unavailable) {
            supported = false;
        }
        acceptOpen(getActivity().getIntent());
    }

    @Override protected void handleOnNewIntent(Intent intent) {
        acceptOpen(intent);
    }

    @Override protected void handleOnResume() {
        if (!supported) return;
        Context context = getContext().getApplicationContext();
        DoseReminders.WORKER.execute(() -> {
            if (destroyed) return;
            try {
                RefillReminders.refresh(context, false);
            } catch (RuntimeException unavailable) {
                // Recovery wake handles retries if needed.
            }
        });
    }

    @Override protected void handleOnDestroy() {
        destroyed = true;
    }

    private void acceptOpen(Intent intent) {
        if (!supported || intent == null || !RefillReminders.OPEN.equals(intent.getAction())) return;
        Uri uri = intent.getData();
        if (uri == null || !"hrttracker".equals(uri.getScheme()) || !"refill-reminder".equals(uri.getEncodedAuthority())) {
            return;
        }
        String path = uri.getEncodedPath();
        if (path == null || !OPEN_PATH.matcher(path).matches() || uri.getQuery() != null || uri.getFragment() != null) {
            return;
        }
        String token = path.substring(1);
        Context context = getContext().getApplicationContext();
        DoseReminders.WORKER.execute(() -> {
            if (destroyed || pendingTokens.contains(token)) return;
            try {
                if (!RefillReminders.recognizesOpen(context, token)) return;
            } catch (RuntimeException unavailable) {
                return;
            }
            pendingTokens.addLast(token);
            bridge.executeOnMainThread(() -> {
                if (!destroyed) notifyListeners("refillReminderOpen", new JSObject());
            });
        });
    }

    @PluginMethod public void getStatus(PluginCall call) {
        onWorker(call, () -> call.resolve(status()));
    }

    @PluginMethod public void setEnabled(PluginCall call) {
        onWorker(call, () -> {
            Object enabled = call.getData().opt("enabled");
            if (!(enabled instanceof Boolean value) || !RefillReminders.setEnabled(getContext(), value)) {
                reject(call);
                return;
            }
            if (value && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && getPermissionState("notifications") != PermissionState.GRANTED) {
                onBundledPage(call, () -> requestPermissionForAlias("notifications", call, "notificationPermissionResult"));
            } else {
                call.resolve(status());
            }
        });
    }

    @PermissionCallback private void notificationPermissionResult(PluginCall call) {
        if (call == null) return;
        onWorker(call, () -> {
            RefillReminders.refresh(getContext(), false);
            call.resolve(status());
        });
    }

    @PluginMethod public void syncSchedule(PluginCall call) {
        onWorker(call, () -> {
            try {
                switch (RefillReminders.replace(
                    getContext(),
                    call.getData().getJSONArray("rules"),
                    call.getData().getJSONObject("text")
                )) {
                    case READY -> call.resolve();
                    case RECOVERING -> call.reject("Android is retrying refill reminder scheduling.", "REMINDERS_RECOVERING");
                    case NOT_SAVED -> reject(call);
                }
            } catch (JSONException invalid) {
                reject(call);
            }
        });
    }

    @PluginMethod public void takeOpen(PluginCall call) {
        onWorker(call, () -> {
            try {
                JSONObject target = null;
                while (!pendingTokens.isEmpty() && target == null) {
                    target = RefillReminders.open(getContext(), pendingTokens.peekFirst());
                    pendingTokens.removeFirst();
                }
                JSObject result = new JSObject();
                result.put("target", target == null ? JSONObject.NULL : target);
                call.resolve(result);
            } catch (JSONException unavailable) {
                reject(call);
            }
        });
    }

    @PluginMethod public void acknowledgeOpen(PluginCall call) {
        onWorker(call, () -> {
            try {
                RefillReminders.acknowledgeOpen(getContext(), call.getString("token"));
                call.resolve();
            } catch (JSONException unavailable) {
                reject(call);
            }
        });
    }

    @PluginMethod public void openSettings(PluginCall call) {
        onBundledPage(call, () -> {
            String app = getContext().getPackageName();
            Intent settings = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, app)
                : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", app, null));
            getActivity().startActivity(settings);
            call.resolve();
        });
    }

    private JSObject status() {
        JSObject result = new JSObject();
        result.put("enabled", RefillReminders.enabled(getContext()));
        result.put("cleanupPending", RefillReminders.cleanupPending(getContext()));
        result.put("notificationsAllowed", RefillReminders.notificationsAllowed(getContext()));
        return result;
    }

    private void onWorker(PluginCall call, Runnable work) {
        onBundledPage(call, () -> DoseReminders.WORKER.execute(() -> {
            if (destroyed) reject(call);
            else runOrReject(call, work);
        }));
    }

    private void onBundledPage(PluginCall call, Runnable work) {
        bridge.executeOnMainThread(() -> {
            if (destroyed || !supported || getActivity().isDestroyed()) {
                reject(call);
                return;
            }
            String url = bridge.getWebView().getUrl();
            Uri uri = Uri.parse(url == null ? "" : url);
            if (!"https".equals(uri.getScheme()) || !"localhost".equals(uri.getEncodedAuthority())) {
                reject(call);
                return;
            }
            runOrReject(call, work);
        });
    }

    private static void runOrReject(PluginCall call, Runnable work) {
        try {
            work.run();
        } catch (RuntimeException unavailable) {
            reject(call);
        }
    }

    private static void reject(PluginCall call) {
        call.reject("Refill reminders are unavailable.", "REMINDERS_UNAVAILABLE");
    }
}
