// SPDX-License-Identifier: MPL-2.0

package org.askarys.hrttracker.lock;

import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.SystemClock;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.fragment.app.FragmentActivity;
import java.util.HashMap;
import java.util.Map;
import org.askarys.hrttracker.disguise.AppDisguise;
import org.askarys.hrttracker.spike.R;

/**
 * Coordinates the opaque native lock overlay, BiometricPrompt authentication,
 * Back interception while locked, and WindowManager.LayoutParams.FLAG_SECURE.
 */
public final class AppLockController {
    private static final int OVERLAY_DARK_BG = 0xFF0B1326;
    private static final int OVERLAY_LIGHT_BG = 0xFFEEF2FA;
    private static final int OVERLAY_DARK_TEXT = 0xFFF1F5F9;
    private static final int OVERLAY_LIGHT_TEXT = 0xFF1A2233;
    private static final int OVERLAY_DARK_MUTED = 0xFF94A3B8;
    private static final int OVERLAY_LIGHT_MUTED = 0xFF566177;
    private static final int OVERLAY_ACCENT = 0xFFC2644F;
    private static final int OVERLAY_BADGE_DARK = 0x26C2644F;
    private static final int OVERLAY_BADGE_LIGHT = 0x1FC2644F;

    private final FragmentActivity activity;
    private final Runnable onRevealSplash;
    private final OnBackPressedCallback lockBackCallback;
    private FrameLayout overlayView;
    private boolean lockOverlayVisible;
    private boolean promptDismissedThisResume;
    private final Map<View, Integer> hiddenAccessibility = new HashMap<>();

    public AppLockController(FragmentActivity activity, Runnable onRevealSplash) {
        this.activity = activity;
        this.onRevealSplash = onRevealSplash;
        this.lockBackCallback = new OnBackPressedCallback(false) {
            @Override public void handleOnBackPressed() {
                // Never reveal WebView when pressing Back on the lock overlay.
                activity.moveTaskToBack(true);
            }
        };
        activity.getOnBackPressedDispatcher().addCallback(activity, lockBackCallback);
    }

    public void onCreate() {
        // A newly created Activity cannot receive callbacks from a destroyed Activity's prompt,
        // so clear any stale authenticating flag before resuming or showing the Unlock button.
        AppLock.setAuthenticating(false);
        applySecureFlag();
        if (AppLock.shouldLockOnCreate(activity)) {
            showOverlay();
            // Hand off from the Android splash screen to the opaque lock overlay immediately.
            onRevealSplash.run();
        }
    }

    public void onResume() {
        applySecureFlag();
        if (!AppLock.isEnabled(activity)) {
            hideOverlay();
            return;
        }
        AppLock.Availability availability = AppLock.availability(activity);
        if (availability == AppLock.Availability.NO_CREDENTIAL) {
            // The device screen lock was removed in Android settings; avoid trapping the user.
            AppLock.markUnlocked();
            hideOverlay();
            return;
        }
        if (AppLock.shouldLockNow(activity, SystemClock.elapsedRealtime())) {
            AppLock.markLocked();
            showOverlay();
            // A busy or unknown biometric service keeps the lock; the Unlock button still tries.
            if (availability == AppLock.Availability.READY && !AppLock.isAuthenticating() && !promptDismissedThisResume) {
                promptUnlock();
            }
        } else {
            AppLock.clearBackgroundTimestamp();
            hideOverlay();
        }
    }

    public void onStop() {
        if (activity.isChangingConfigurations()) return;
        AppLock.onActivityStopped(activity, SystemClock.elapsedRealtime());
        promptDismissedThisResume = false;
        if (AppLock.isEnabled(activity)
            && AppLock.getTimeoutSeconds(activity) == AppLock.TIMEOUT_IMMEDIATE
            && !AppLock.isAuthenticating()
            && AppLock.availability(activity) != AppLock.Availability.NO_CREDENTIAL) {
            showOverlay();
        }
    }

    public void applySecureFlag() {
        Window window = activity.getWindow();
        if (window == null) return;
        boolean secure = AppLock.shouldApplySecureFlag(
            AppLock.isHideInRecents(activity), lockOverlayVisible, AppLock.isEnabled(activity));
        if (secure) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }

    public void clearLockOverlay() {
        promptDismissedThisResume = false;
        hideOverlay();
    }

    /** Prompts device authentication before enabling App Lock so a broken prompt cannot lock the user out. */
    public void authenticateForEnable(Runnable onSuccess, Runnable onCancel, Runnable onError) {
        if (!AppLock.canAuthenticate(activity) || AppLock.isAuthenticating()) {
            onError.run();
            return;
        }
        AppLock.setAuthenticating(true);
        try {
            BiometricPrompt prompt = new BiometricPrompt(
                activity,
                ContextCompat.getMainExecutor(activity),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override public void onAuthenticationSucceeded(
                        @NonNull BiometricPrompt.AuthenticationResult result
                    ) {
                        AppLock.setAuthenticating(false);
                        AppLock.markUnlocked();
                        onSuccess.run();
                    }

                    @Override public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                        AppLock.setAuthenticating(false);
                        if (AppLock.isUserCancelError(errorCode)) onCancel.run();
                        else onError.run();
                    }
                }
            );
            BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(displayTitle())
                .setSubtitle(activity.getString(R.string.app_lock_enable_subtitle))
                .setAllowedAuthenticators(AppLock.ALLOWED_AUTHENTICATORS)
                .build();
            prompt.authenticate(info);
        } catch (RuntimeException unavailable) {
            AppLock.setAuthenticating(false);
            onError.run();
        }
    }

    private void promptUnlock() {
        if (activity.isFinishing() || activity.isDestroyed() || AppLock.isAuthenticating()) return;
        if (AppLock.availability(activity) == AppLock.Availability.NO_CREDENTIAL) {
            AppLock.markUnlocked();
            hideOverlay();
            return;
        }
        // READY or UNAVAILABLE both attempt the prompt: the device credential may still work when
        // the biometric service cannot answer, and a failed prompt keeps the overlay in place.
        AppLock.setAuthenticating(true);
        try {
            BiometricPrompt prompt = new BiometricPrompt(
                activity,
                ContextCompat.getMainExecutor(activity),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override public void onAuthenticationSucceeded(
                        @NonNull BiometricPrompt.AuthenticationResult result
                    ) {
                        AppLock.setAuthenticating(false);
                        AppLock.markUnlocked();
                        promptDismissedThisResume = false;
                        hideOverlay();
                    }

                    @Override public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                        AppLock.setAuthenticating(false);
                        promptDismissedThisResume = true;
                        showOverlay();
                    }
                }
            );
            BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(displayTitle())
                .setSubtitle(activity.getString(R.string.app_lock_prompt_subtitle))
                .setAllowedAuthenticators(AppLock.ALLOWED_AUTHENTICATORS)
                .build();
            prompt.authenticate(info);
        } catch (RuntimeException unavailable) {
            AppLock.setAuthenticating(false);
            promptDismissedThisResume = true;
            showOverlay();
        }
    }

    private void showOverlay() {
        ViewGroup content = activity.findViewById(android.R.id.content);
        if (content == null) return;
        if (overlayView == null) {
            overlayView = buildOverlayView();
            content.addView(
                overlayView,
                new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            );
        } else {
            refreshOverlayCopyAndTheme();
            if (overlayView.getParent() == null) {
                content.addView(
                    overlayView,
                    new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                );
            }
            overlayView.bringToFront();
        }
        overlayView.setVisibility(View.VISIBLE);
        // Take focus away from the WebView so a hardware keyboard or a lingering IME cannot edit the
        // form behind the overlay, and hide any open keyboard.
        overlayView.setFocusableInTouchMode(true);
        overlayView.requestFocus();
        Window window = activity.getWindow();
        if (window != null) {
            new WindowInsetsControllerCompat(window, window.getDecorView()).hide(WindowInsetsCompat.Type.ime());
        }
        setBackgroundChildrenAccessible(content, false);
        lockOverlayVisible = true;
        lockBackCallback.setEnabled(true);
        applySecureFlag();
    }

    private void hideOverlay() {
        ViewGroup content = activity.findViewById(android.R.id.content);
        if (overlayView != null) {
            overlayView.clearFocus();
            overlayView.setVisibility(View.GONE);
        }
        if (content != null) {
            setBackgroundChildrenAccessible(content, true);
        }
        lockOverlayVisible = false;
        lockBackCallback.setEnabled(false);
        applySecureFlag();
    }

    private void setBackgroundChildrenAccessible(ViewGroup content, boolean accessible) {
        for (int i = 0; i < content.getChildCount(); i++) {
            View child = content.getChildAt(i);
            if (child == overlayView) continue;
            if (accessible) {
                Integer previous = hiddenAccessibility.get(child);
                child.setImportantForAccessibility(previous != null ? previous : View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
            } else {
                hiddenAccessibility.put(child, child.getImportantForAccessibility());
                child.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            }
        }
        if (accessible) hiddenAccessibility.clear();
    }

    private boolean isDarkTheme() {
        Configuration config = activity.getResources().getConfiguration();
        return (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    private String displayTitle() {
        boolean disguised = AppDisguise.isDisguised(activity);
        return activity.getString(disguised ? R.string.app_name_discreet : R.string.app_name);
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            activity.getResources().getDisplayMetrics()
        ));
    }

    private FrameLayout buildOverlayView() {
        FrameLayout root = new FrameLayout(activity);
        root.setClickable(true);
        root.setFocusable(true);
        root.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);

        LinearLayout column = new LinearLayout(activity);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER_HORIZONTAL);
        column.setPadding(dp(32), dp(32), dp(32), dp(32));

        FrameLayout badge = new FrameLayout(activity);
        badge.setTag("lock_badge");
        LinearLayout.LayoutParams badgeParams = new LinearLayout.LayoutParams(dp(72), dp(72));
        badgeParams.bottomMargin = dp(20);
        badge.setLayoutParams(badgeParams);

        ImageView icon = new ImageView(activity);
        icon.setTag("lock_icon");
        icon.setImageResource(R.drawable.ic_app_lock);
        icon.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        FrameLayout.LayoutParams iconParams = new FrameLayout.LayoutParams(dp(34), dp(34));
        iconParams.gravity = Gravity.CENTER;
        badge.addView(icon, iconParams);
        column.addView(badge);

        TextView title = new TextView(activity);
        title.setTag("lock_title");
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        titleParams.bottomMargin = dp(8);
        column.addView(title, titleParams);

        TextView subtitle = new TextView(activity);
        subtitle.setTag("lock_subtitle");
        subtitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        subtitle.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subtitleParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        subtitleParams.bottomMargin = dp(28);
        column.addView(subtitle, subtitleParams);

        Button unlockBtn = new Button(activity);
        unlockBtn.setTag("lock_button");
        unlockBtn.setAllCaps(false);
        unlockBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
        unlockBtn.setTypeface(Typeface.DEFAULT_BOLD);
        unlockBtn.setTextColor(Color.WHITE);
        unlockBtn.setPadding(dp(28), dp(12), dp(28), dp(12));
        unlockBtn.setMinHeight(dp(48));
        GradientDrawable buttonBg = new GradientDrawable();
        buttonBg.setColor(OVERLAY_ACCENT);
        buttonBg.setCornerRadius(dp(999));
        unlockBtn.setBackground(buttonBg);
        unlockBtn.setOnClickListener(v -> {
            promptDismissedThisResume = false;
            promptUnlock();
        });
        column.addView(unlockBtn);

        FrameLayout.LayoutParams colParams = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        colParams.gravity = Gravity.CENTER;
        root.addView(column, colParams);

        overlayView = root;
        refreshOverlayCopyAndTheme();
        return root;
    }

    private void refreshOverlayCopyAndTheme() {
        if (overlayView == null) return;
        boolean dark = isDarkTheme();
        overlayView.setBackgroundColor(dark ? OVERLAY_DARK_BG : OVERLAY_LIGHT_BG);

        View badge = overlayView.findViewWithTag("lock_badge");
        if (badge != null) {
            GradientDrawable circle = new GradientDrawable();
            circle.setShape(GradientDrawable.OVAL);
            circle.setColor(dark ? OVERLAY_BADGE_DARK : OVERLAY_BADGE_LIGHT);
            badge.setBackground(circle);
        }

        ImageView icon = overlayView.findViewWithTag("lock_icon");
        if (icon != null) {
            icon.setImageTintList(ColorStateList.valueOf(OVERLAY_ACCENT));
        }

        TextView title = overlayView.findViewWithTag("lock_title");
        if (title != null) {
            title.setText(displayTitle());
            title.setTextColor(dark ? OVERLAY_DARK_TEXT : OVERLAY_LIGHT_TEXT);
        }

        TextView subtitle = overlayView.findViewWithTag("lock_subtitle");
        if (subtitle != null) {
            subtitle.setText(activity.getString(R.string.app_lock_prompt_subtitle));
            subtitle.setTextColor(dark ? OVERLAY_DARK_MUTED : OVERLAY_LIGHT_MUTED);
        }

        Button unlockBtn = overlayView.findViewWithTag("lock_button");
        if (unlockBtn != null) {
            unlockBtn.setText(activity.getString(R.string.app_lock_unlock_button));
        }
    }
}
