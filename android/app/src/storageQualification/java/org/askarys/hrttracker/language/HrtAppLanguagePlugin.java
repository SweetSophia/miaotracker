package org.askarys.hrttracker.language;

import android.app.LocaleConfig;
import android.app.LocaleManager;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.net.Uri;
import android.os.Build;
import android.os.LocaleList;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Collections;
import java.util.Locale;

/** The WebView's language list can be stale or already include an app override. */
@CapacitorPlugin(name = "HrtAppLanguage")
public final class HrtAppLanguagePlugin extends Plugin {
    private boolean supported;
    private volatile boolean destroyed;

    @Override public void load() {
        try {
            supported = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                && !bridge.getConfig().isUsingLegacyBridge() && bridge.getServerUrl() == null
                && bridge.getAllowedOriginRules().equals(Collections.singleton("https://localhost"));
        } catch (RuntimeException unavailable) {
            supported = false;
        }
    }

    private void runOnBundledHost(PluginCall call, Runnable action) {
        bridge.executeOnMainThread(() -> {
            if (destroyed || !supported) { reject(call); return; }
            String url = bridge.getWebView().getUrl();
            Uri uri = Uri.parse(url == null ? "" : url);
            if (!"https".equals(uri.getScheme()) || !"localhost".equals(uri.getHost())
                    || uri.getPort() != -1 || uri.getUserInfo() != null) { reject(call); return; }
            // Read the manifest and call the system service off the UI thread.
            bridge.execute(() -> {
                if (destroyed) { reject(call); return; }
                try { action.run(); }
                catch (RuntimeException | LinkageError unavailable) { reject(call); }
            });
        });
    }

    @PluginMethod public void read(PluginCall call) {
        runOnBundledHost(call, () -> {
            JSObject result = new JSObject();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                LocaleManager manager = getContext().getSystemService(LocaleManager.class);
                result.put("systemLocales", manager.getSystemLocales().toLanguageTags());
                result.put("appLocales", manager.getApplicationLocales().toLanguageTags());
            } else {
                result.put("systemLocales", Resources.getSystem().getConfiguration().getLocales().toLanguageTags());
            }
            call.resolve(result);
        });
    }

    @PluginMethod public void write(PluginCall call) {
        runOnBundledHost(call, () -> {
            String tag = call.getString("tag");
            if (tag == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) { reject(call); return; }
            LocaleList selection = LocaleList.getEmptyLocaleList();
            if (!tag.isEmpty()) {
                Locale locale = Locale.forLanguageTag(tag);
                LocaleList supportedLocales = new LocaleConfig(getContext()).getSupportedLocales();
                if (!locale.toLanguageTag().equals(tag) || supportedLocales == null
                        || supportedLocales.indexOf(locale) < 0) { reject(call); return; }
                selection = new LocaleList(locale);
            }
            getContext().getSystemService(LocaleManager.class).setApplicationLocales(selection);
            call.resolve();
        });
    }

    // Signal only. Always re-read through the same origin check, also on
    // resume when the choice changed but the effective locale stayed the same.
    private void signalChange() {
        if (supported && !destroyed) notifyListeners("change", new JSObject());
    }

    @Override protected void handleOnConfigurationChanged(Configuration config) { signalChange(); }
    @Override protected void handleOnResume() { signalChange(); }
    @Override protected void handleOnDestroy() { destroyed = true; }

    private static void reject(PluginCall call) {
        call.reject("Android language unavailable.", "LANGUAGE_UNAVAILABLE");
    }
}
