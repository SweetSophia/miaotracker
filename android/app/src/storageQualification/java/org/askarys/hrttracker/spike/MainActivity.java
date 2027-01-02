package org.askarys.hrttracker.spike;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Window;
import android.view.WindowManager;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import org.askarys.hrttracker.disguise.HrtAppDisguisePlugin;
import org.askarys.hrttracker.files.HrtNativeDocumentsPlugin;
import org.askarys.hrttracker.haptics.HrtHapticsPlugin;
import org.askarys.hrttracker.language.HrtAppLanguagePlugin;
import org.askarys.hrttracker.lock.AppLock;
import org.askarys.hrttracker.lock.AppLockController;
import org.askarys.hrttracker.lock.HrtAppLockPlugin;
import org.askarys.hrttracker.reminders.HrtDoseRemindersPlugin;
import org.askarys.hrttracker.reminders.HrtRefillRemindersPlugin;
import org.askarys.hrttracker.shortcuts.HrtLauncherShortcutPlugin;
import org.askarys.hrttracker.storage.HrtNativeStoragePlugin;
import org.askarys.hrttracker.updates.HrtReleaseUpdatesPlugin;
import org.askarys.hrttracker.widgets.HrtDoseWidgetsPlugin;

/** Shared registration for the explicit native storage builds. */
public class MainActivity extends BridgeActivity {
    private static final long MAX_SPLASH_HOLD_MS = 1200L;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable splashTimeout = this::markFirstPaintReady;
    private volatile boolean firstPaintReady;
    private long splashDeadlineMs;
    private AppLockController appLockController;

    @Override public void onCreate(Bundle state) {
        if (AppLock.isHideInRecents(this) || AppLock.shouldLockOnCreate(this)) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        splashDeadlineMs = SystemClock.uptimeMillis() + MAX_SPLASH_HOLD_MS;
        splash.setKeepOnScreenCondition(() -> !firstPaintReady && SystemClock.uptimeMillis() < splashDeadlineMs);
        mainHandler.postDelayed(splashTimeout, MAX_SPLASH_HOLD_MS);
        registerPlugin(HrtNativeStoragePlugin.class);
        registerPlugin(HrtNativeDocumentsPlugin.class);
        registerPlugin(HrtAppLanguagePlugin.class);
        registerPlugin(HrtAppDisguisePlugin.class);
        registerPlugin(HrtAppLockPlugin.class);
        registerPlugin(HrtHapticsPlugin.class);
        registerPlugin(HrtLauncherShortcutPlugin.class);
        registerPlugin(HrtDoseRemindersPlugin.class);
        registerPlugin(HrtRefillRemindersPlugin.class);
        registerPlugin(HrtDoseWidgetsPlugin.class);
        // Update checks exist only in the released application id, never in qualification builds.
        if ("org.askarys.hrttracker".equals(getPackageName())) registerPlugin(HrtReleaseUpdatesPlugin.class);
        super.onCreate(state);
        appLockController = new AppLockController(this, this::markFirstPaintReady);
        appLockController.onCreate();
    }

    public AppLockController getAppLockController() {
        return appLockController;
    }

    @Override public void onResume() {
        super.onResume();
        if (appLockController != null) appLockController.onResume();
    }

    @Override public void onStop() {
        if (appLockController != null) appLockController.onStop();
        super.onStop();
    }

    /** Called once the bundled WebView paints its initial screen so the splash hands off cleanly. */
    public void markFirstPaintReady() {
        if (firstPaintReady) return;
        firstPaintReady = true;
        mainHandler.removeCallbacks(splashTimeout);
        Window window = getWindow();
        if (window != null) {
            window.getDecorView().postInvalidate();
        }
    }

    @Override public void onDestroy() {
        mainHandler.removeCallbacks(splashTimeout);
        super.onDestroy();
    }
}
