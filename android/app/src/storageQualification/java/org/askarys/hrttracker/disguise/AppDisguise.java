// SPDX-License-Identifier: MPL-2.0

package org.askarys.hrttracker.disguise;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutManager;
import android.os.Build;
import java.util.Collections;
import org.askarys.hrttracker.spike.MainActivity;
import org.askarys.hrttracker.spike.R;

/**
 * Manages the neutral launcher alias ("Daily Notes") without ever disabling MainActivity,
 * keeping home-screen widgets, reminders, and direct launches intact.
 */
public final class AppDisguise {
    public static final String DEFAULT_ALIAS_CLASS = MainActivity.class.getName() + "Default";
    public static final String DISCREET_ALIAS_CLASS = MainActivity.class.getName() + "Discreet";
    private static final String ADD_DOSE_SHORTCUT_ID = "add-dose";
    private static final Object SWITCH_LOCK = new Object();

    private AppDisguise() {}

    public static ComponentName defaultAlias(Context context) {
        return new ComponentName(context.getPackageName(), DEFAULT_ALIAS_CLASS);
    }

    public static ComponentName discreetAlias(Context context) {
        return new ComponentName(context.getPackageName(), DISCREET_ALIAS_CLASS);
    }

    /**
     * Pure state resolver over PackageManager component states.
     * Manifest defaults: MainActivityDefault enabled=true, MainActivityDiscreet enabled=false.
     */
    static boolean resolveDisguised(int defaultState, int discreetState) {
        boolean discreetEnabled = discreetState == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
        boolean defaultEnabled =
            defaultState == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
                || defaultState == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
        return discreetEnabled && !defaultEnabled;
    }

    /** True when both aliases are enabled or both are disabled (e.g. interrupted prior switch). */
    static boolean needsRepair(int defaultState, int discreetState) {
        boolean discreetEnabled = discreetState == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
        boolean defaultEnabled =
            defaultState == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
                || defaultState == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
        return discreetEnabled == defaultEnabled;
    }

    public static boolean isDisguised(Context context) {
        PackageManager pm = context.getPackageManager();
        return resolveDisguised(
            pm.getComponentEnabledSetting(defaultAlias(context)),
            pm.getComponentEnabledSetting(discreetAlias(context))
        );
    }

    /**
     * Switches the active launcher alias atomically: enables the target alias FIRST
     * before disabling the previous alias so the app is never left with zero launcher entries.
     */
    public static boolean setDisguised(Context context, boolean disguised) {
        synchronized (SWITCH_LOCK) {
            PackageManager pm = context.getPackageManager();
            ComponentName defaultComp = defaultAlias(context);
            ComponentName discreetComp = discreetAlias(context);
            int defaultState = pm.getComponentEnabledSetting(defaultComp);
            int discreetState = pm.getComponentEnabledSetting(discreetComp);
            boolean current = resolveDisguised(defaultState, discreetState);
            if (current == disguised && !needsRepair(defaultState, discreetState)) {
                if (disguised) clearAddDoseShortcut(context);
                return disguised;
            }
            ComponentName enable = disguised ? discreetComp : defaultComp;
            ComponentName disable = disguised ? defaultComp : discreetComp;
            pm.setComponentEnabledSetting(
                enable,
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                PackageManager.DONT_KILL_APP
            );
            pm.setComponentEnabledSetting(
                disable,
                PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                PackageManager.DONT_KILL_APP
            );
            if (disguised) {
                clearAddDoseShortcut(context);
            }
            return isDisguised(context);
        }
    }

    /** Remove the "Add dose" long-press shortcut so the disguised launcher icon stays neutral. */
    public static void clearAddDoseShortcut(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N_MR1) return;
        try {
            ShortcutManager manager = context.getSystemService(ShortcutManager.class);
            if (manager != null) {
                manager.removeDynamicShortcuts(Collections.singletonList(ADD_DOSE_SHORTCUT_ID));
            }
        } catch (RuntimeException ignored) {
            // Shortcut cleanup failure never blocks launcher disguise toggling.
        }
    }

    /** Aligns Android Recents task label and icon with the active launcher disguise. */
    public static void applyTaskDescription(Activity activity) {
        if (activity == null) return;
        applyTaskDescription(activity, isDisguised(activity));
    }

    @SuppressWarnings("deprecation")
    public static void applyTaskDescription(Activity activity, boolean disguised) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        String label = activity.getString(disguised ? R.string.app_name_discreet : R.string.app_name);
        int iconRes = disguised ? R.mipmap.ic_launcher_discreet : R.mipmap.ic_launcher;
        try {
            ActivityManager.TaskDescription description;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                description = new ActivityManager.TaskDescription.Builder()
                    .setLabel(label)
                    .setIcon(iconRes)
                    .build();
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                description = new ActivityManager.TaskDescription(label, iconRes);
            } else {
                description = new ActivityManager.TaskDescription(label);
            }
            activity.setTaskDescription(description);
        } catch (RuntimeException ignored) {
            // Recents branding is best-effort and must never interrupt launch.
        }
    }
}
