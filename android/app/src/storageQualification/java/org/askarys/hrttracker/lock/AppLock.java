// SPDX-License-Identifier: MPL-2.0

package org.askarys.hrttracker.lock;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.biometric.BiometricManager;

/**
 * On-device app lock and Recents privacy policy state.
 * Stores only boolean/integer preferences in app-private SharedPreferences.
 * Session unlock state stays strictly in process memory so cold launches always lock when enabled.
 */
public final class AppLock {
    public static final int TIMEOUT_IMMEDIATE = 0;
    public static final int TIMEOUT_1_MIN = 60;
    public static final int TIMEOUT_5_MIN = 300;
    public static final int DEFAULT_TIMEOUT_SECONDS = TIMEOUT_IMMEDIATE;
    public static final int ALLOWED_AUTHENTICATORS =
        BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL;

    private static final String PREFS = "hrt_app_lock";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_TIMEOUT_SECONDS = "timeoutSeconds";
    private static final String KEY_HIDE_IN_RECENTS = "hideInRecents";

    private static final Object SESSION_LOCK = new Object();
    private static boolean sessionUnlocked;
    private static long lastBackgroundElapsedMs = -1L;
    private static boolean authenticating;

    private AppLock() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static boolean isValidTimeoutSeconds(int seconds) {
        return seconds == TIMEOUT_IMMEDIATE || seconds == TIMEOUT_1_MIN || seconds == TIMEOUT_5_MIN;
    }

    public static int normalizeTimeoutSeconds(int seconds) {
        return isValidTimeoutSeconds(seconds) ? seconds : DEFAULT_TIMEOUT_SECONDS;
    }

    public static boolean isEnabled(Context context) {
        return prefs(context).getBoolean(KEY_ENABLED, false);
    }

    public static int getTimeoutSeconds(Context context) {
        return normalizeTimeoutSeconds(prefs(context).getInt(KEY_TIMEOUT_SECONDS, DEFAULT_TIMEOUT_SECONDS));
    }

    public static boolean isHideInRecents(Context context) {
        return prefs(context).getBoolean(KEY_HIDE_IN_RECENTS, false);
    }

    public static boolean setEnabled(Context context, boolean enabled) {
        if (!prefs(context).edit().putBoolean(KEY_ENABLED, enabled).commit()) return false;
        synchronized (SESSION_LOCK) {
            if (enabled) {
                sessionUnlocked = true;
                lastBackgroundElapsedMs = -1L;
            } else {
                sessionUnlocked = false;
                lastBackgroundElapsedMs = -1L;
            }
            authenticating = false;
        }
        return true;
    }

    public static boolean setTimeoutSeconds(Context context, int seconds) {
        if (!isValidTimeoutSeconds(seconds)) return false;
        return prefs(context).edit().putInt(KEY_TIMEOUT_SECONDS, seconds).commit();
    }

    public static boolean setHideInRecents(Context context, boolean hide) {
        return prefs(context).edit().putBoolean(KEY_HIDE_IN_RECENTS, hide).commit();
    }

    /** Returns true when biometrics or a device PIN/pattern/password can authenticate this device. */
    public static boolean canAuthenticate(Context context) {
        try {
            int result = BiometricManager.from(context.getApplicationContext())
                .canAuthenticate(ALLOWED_AUTHENTICATORS);
            return result == BiometricManager.BIOMETRIC_SUCCESS;
        } catch (RuntimeException unavailable) {
            return false;
        }
    }

    /**
     * Pure resume decision for whether the lock overlay must cover the WebView.
     * Fails closed on cold start (sessionUnlocked == false) and on monotonic clock anomalies.
     */
    static boolean shouldLockOnResume(
        boolean enabled,
        boolean currentlyUnlocked,
        long backgroundElapsedMs,
        long nowElapsedMs,
        int timeoutSeconds
    ) {
        if (!enabled) return false;
        if (!currentlyUnlocked) return true;
        if (backgroundElapsedMs < 0L) return false;
        int normalizedTimeout = normalizeTimeoutSeconds(timeoutSeconds);
        if (normalizedTimeout <= 0) return true;
        long elapsedMs = nowElapsedMs - backgroundElapsedMs;
        if (elapsedMs < 0L) return true;
        return elapsedMs >= normalizedTimeout * 1000L;
    }

    /** Pure WindowManager.LayoutParams.FLAG_SECURE decision. */
    static boolean shouldApplySecureFlag(boolean hideInRecents, boolean lockOverlayVisible) {
        return hideInRecents || lockOverlayVisible;
    }

    public static boolean shouldLockOnCreate(Context context) {
        if (!isEnabled(context) || !canAuthenticate(context)) return false;
        synchronized (SESSION_LOCK) {
            return !sessionUnlocked;
        }
    }

    public static boolean shouldLockNow(Context context, long nowElapsedMs) {
        boolean enabled = isEnabled(context);
        int timeoutSeconds = getTimeoutSeconds(context);
        synchronized (SESSION_LOCK) {
            return shouldLockOnResume(enabled, sessionUnlocked, lastBackgroundElapsedMs, nowElapsedMs, timeoutSeconds);
        }
    }

    public static void onActivityStopped(Context context, long nowElapsedMs) {
        boolean enabled = isEnabled(context);
        int timeoutSeconds = getTimeoutSeconds(context);
        synchronized (SESSION_LOCK) {
            if (!enabled || authenticating) return;
            if (timeoutSeconds <= 0) {
                sessionUnlocked = false;
                lastBackgroundElapsedMs = -1L;
            } else if (sessionUnlocked && lastBackgroundElapsedMs < 0L) {
                lastBackgroundElapsedMs = nowElapsedMs;
            }
        }
    }

    public static void clearBackgroundTimestamp() {
        synchronized (SESSION_LOCK) {
            lastBackgroundElapsedMs = -1L;
        }
    }

    public static void markUnlocked() {
        synchronized (SESSION_LOCK) {
            sessionUnlocked = true;
            lastBackgroundElapsedMs = -1L;
            authenticating = false;
        }
    }

    public static void markLocked() {
        synchronized (SESSION_LOCK) {
            sessionUnlocked = false;
            lastBackgroundElapsedMs = -1L;
        }
    }

    public static boolean isAuthenticating() {
        synchronized (SESSION_LOCK) {
            return authenticating;
        }
    }

    public static void setAuthenticating(boolean active) {
        synchronized (SESSION_LOCK) {
            authenticating = active;
        }
    }

    static void resetSessionForTest() {
        synchronized (SESSION_LOCK) {
            sessionUnlocked = false;
            lastBackgroundElapsedMs = -1L;
            authenticating = false;
        }
    }
}
