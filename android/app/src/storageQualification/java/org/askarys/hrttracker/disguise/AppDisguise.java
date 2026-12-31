// SPDX-License-Identifier: MPL-2.0

package org.askarys.hrttracker.disguise;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.os.Build;
import java.util.Collections;
import org.askarys.hrttracker.shortcuts.HrtLauncherShortcutPlugin;
import org.askarys.hrttracker.spike.MainActivity;
import org.askarys.hrttracker.spike.R;

/**
 * Manages the neutral launcher alias ("Daily Notes") without ever disabling MainActivity,
 * keeping home-screen widgets, reminders, and direct launches intact.
 */
public final class AppDisguise {
    public static final String DEFAULT_ALIAS_CLASS = MainActivity.class.getName() + "Default";
    public static final String DISCREET_ALIAS_CLASS = MainActivity.class.getName() + "Discreet";
    private static final Object SWITCH_LOCK = new Object();

    enum RepairAction {
        NONE,
        DISABLE_DISCREET,
        ENABLE_DEFAULT,
    }

    private AppDisguise() {}

    public static ComponentName defaultAlias(Context context) {
        return new ComponentName(context.getPackageName(), DEFAULT_ALIAS_CLASS);
    }

    public static ComponentName discreetAlias(Context context) {
        return new ComponentName(context.getPackageName(), DISCREET_ALIAS_CLASS);
    }

    private static boolean isDefaultEnabled(int defaultState) {
        return defaultState == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
            || defaultState == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
    }

    private static boolean isDiscreetEnabled(int discreetState) {
        return discreetState == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
    }

    /**
     * Pure state resolver over PackageManager component states.
     * Manifest defaults: MainActivityDefault enabled=true, MainActivityDiscreet enabled=false.
     */
    static boolean resolveDisguised(int defaultState, int discreetState) {
        return isDiscreetEnabled(discreetState) && !isDefaultEnabled(defaultState);
    }

    /** Determines whether an interrupted switch left both aliases enabled or both disabled. */
    static RepairAction repairAction(int defaultState, int discreetState) {
        boolean defaultEnabled = isDefaultEnabled(defaultState);
        boolean discreetEnabled = isDiscreetEnabled(discreetState);
        if (defaultEnabled && discreetEnabled) return RepairAction.DISABLE_DISCREET;
        if (!defaultEnabled && !discreetEnabled) return RepairAction.ENABLE_DEFAULT;
        return RepairAction.NONE;
    }

    static boolean needsRepair(int defaultState, int discreetState) {
        return repairAction(defaultState, discreetState) != RepairAction.NONE;
    }

    public static boolean isDisguised(Context context) {
        PackageManager pm = context.getPackageManager();
        return resolveDisguised(
            pm.getComponentEnabledSetting(defaultAlias(context)),
            pm.getComponentEnabledSetting(discreetAlias(context))
        );
    }

    /**
     * Heals an interrupted alias switch so the launcher never shows both icons
     * or zero icons, and returns the resulting disguised state.
     */
    public static boolean repairIfNeeded(Context context) {
        synchronized (SWITCH_LOCK) {
            PackageManager pm = context.getPackageManager();
            ComponentName defaultComp = defaultAlias(context);
            ComponentName discreetComp = discreetAlias(context);
            int defaultState = pm.getComponentEnabledSetting(defaultComp);
            int discreetState = pm.getComponentEnabledSetting(discreetComp);
            RepairAction action = repairAction(defaultState, discreetState);
            if (action == RepairAction.DISABLE_DISCREET) {
                pm.setComponentEnabledSetting(
                    discreetComp,
                    PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                    PackageManager.DONT_KILL_APP
                );
            } else if (action == RepairAction.ENABLE_DEFAULT) {
                pm.setComponentEnabledSetting(
                    defaultComp,
                    PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                    PackageManager.DONT_KILL_APP
                );
            }
            boolean disguised = isDisguised(context);
            if (disguised) clearAddDoseShortcut(context);
            return disguised;
        }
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
                manager.removeDynamicShortcuts(Collections.singletonList(HrtLauncherShortcutPlugin.ADD_DOSE_ID));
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
                Bitmap iconBitmap = decodeLegacyIcon(activity, iconRes);
                description = iconBitmap != null
                    ? new ActivityManager.TaskDescription(label, iconBitmap)
                    : new ActivityManager.TaskDescription(label);
            }
            activity.setTaskDescription(description);
        } catch (RuntimeException ignored) {
            // Recents branding is best-effort and must never interrupt launch.
        }
    }

    /** Renders both legacy PNGs (API 24-25) and AdaptiveIconDrawables (API 26-27) to a Recents bitmap. */
    private static Bitmap decodeLegacyIcon(Activity activity, int iconRes) {
        Bitmap decoded = BitmapFactory.decodeResource(activity.getResources(), iconRes);
        if (decoded != null) return decoded;
        Drawable drawable = activity.getDrawable(iconRes);
        if (drawable == null) return null;
        int width = Math.min(256, Math.max(1, drawable.getIntrinsicWidth() > 0 ? drawable.getIntrinsicWidth() : 96));
        int height = Math.min(
            256,
            Math.max(1, drawable.getIntrinsicHeight() > 0 ? drawable.getIntrinsicHeight() : width)
        );
        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        drawable.setBounds(0, 0, canvas.getWidth(), canvas.getHeight());
        drawable.draw(canvas);
        return bitmap;
    }
}
