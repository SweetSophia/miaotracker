// SPDX-License-Identifier: MPL-2.0

package org.askarys.hrttracker.lock;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;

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

    /**
     * Outcome of asking Android whether this device can authenticate. Only a device without any
     * credential is a definitive reason to stop locking; every other answer must keep the app locked.
     */
    enum Availability { READY, NO_CREDENTIAL, UNAVAILABLE }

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
        SharedPreferences preferences = prefs(context);
        boolean previous = preferences.getBoolean(KEY_ENABLED, false);
        if (!preferences.edit().putBoolean(KEY_ENABLED, enabled).commit()) {
            // commit() changes the in-memory value before the disk write; undo it so callers see
            // the same state on disk and in memory after a failed write.
            preferences.edit().putBoolean(KEY_ENABLED, previous).apply();
            return false;
        }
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
        SharedPreferences preferences = prefs(context);
        int previous = preferences.getInt(KEY_TIMEOUT_SECONDS, DEFAULT_TIMEOUT_SECONDS);
        if (preferences.edit().putInt(KEY_TIMEOUT_SECONDS, seconds).commit()) return true;
        preferences.edit().putInt(KEY_TIMEOUT_SECONDS, previous).apply();
        return false;
    }

    public static boolean setHideInRecents(Context context, boolean hide) {
        SharedPreferences preferences = prefs(context);
        boolean previous = preferences.getBoolean(KEY_HIDE_IN_RECENTS, false);
        if (preferences.edit().putBoolean(KEY_HIDE_IN_RECENTS, hide).commit()) return true;
        preferences.edit().putBoolean(KEY_HIDE_IN_RECENTS, previous).apply();
        return false;
    }

    /** Classifies a BiometricManager result without touching Android, so the policy is unit-testable. */
    static Availability classify(int result) {
        if (result == BiometricManager.BIOMETRIC_SUCCESS) return Availability.READY;
        // Device credential is an allowed authenticator, so NONE_ENROLLED means the device has no
        // PIN, pattern or password either. Everything else is transient or unknown.
        if (result == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED) return Availability.NO_CREDENTIAL;
        return Availability.UNAVAILABLE;
    }

    /** Distinguishes a device without any credential from a biometric service that cannot answer. */
    public static Availability availability(Context context) {
        try {
            int result = BiometricManager.from(context.getApplicationContext())
                .canAuthenticate(ALLOWED_AUTHENTICATORS);
            return classify(result);
        } catch (RuntimeException unavailable) {
            return Availability.UNAVAILABLE;
        }
    }

    /** Returns true only when Android currently reports that authentication can succeed. */
    public static boolean canAuthenticate(Context context) {
        return availability(context) == Availability.READY;
    }

    /** Returns true when BiometricPrompt ended because the user or system dismissed it rather than an error. */
    static boolean isUserCancelError(int errorCode) {
        return errorCode == BiometricPrompt.ERROR_USER_CANCELED
            || errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON
            || errorCode == BiometricPrompt.ERROR_CANCELED;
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
    static boolean shouldApplySecureFlag(boolean hideInRecents, boolean lockOverlayVisible, boolean lockEnabled) {
        // Android takes the Recents snapshot before an overlay shown in onStop is drawn, so an
        // enabled lock must keep the window secure while the app is still in the foreground.
        return hideInRecents || lockOverlayVisible || lockEnabled;
    }

    /** Pure cold-start decision: a transient availability failure must not skip the lock. */
    static boolean shouldLockOnCreate(boolean enabled, Availability availability, boolean sessionUnlocked) {
        return enabled && availability != Availability.NO_CREDENTIAL && !sessionUnlocked;
    }

    public static boolean shouldLockOnCreate(Context context) {
        if (!isEnabled(context)) return false;
        synchronized (SESSION_LOCK) {
            return shouldLockOnCreate(true, availability(context), sessionUnlocked);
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

    public static boolean isSessionUnlocked() {
        synchronized (SESSION_LOCK) {
            return sessionUnlocked;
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
