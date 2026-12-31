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
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.drawable.Drawable;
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
    /** Stable launcher shortcut ID shared with HrtLauncherShortcutPlugin without circular package imports. */
    public static final String ADD_DOSE_SHORTCUT_ID = "add-dose";
    private static final Object SWITCH_LOCK = new Object();

    enum RepairAction {
        /** Aliases are already valid or externally disabled by the user/system; make no changes. */
        NONE,
        /** Both aliases are enabled; disable MainActivityDefault so the neutral alias survives (fail closed). */
        DISABLE_DEFAULT,
        /** Neither alias is enabled; re-enable MainActivityDefault so a launcher entry is restored. */
        ENABLE_DEFAULT,
    }

    interface Gateway {
        int getState(String aliasClassName);
        void setState(String aliasClassName, int newState, int flags);
        void clearAddDoseShortcut();
    }

    private AppDisguise() {}

    public static ComponentName defaultAlias(Context context) {
        return new ComponentName(context.getPackageName(), DEFAULT_ALIAS_CLASS);
    }

    private static Gateway systemGateway(Context context) {
        PackageManager pm = context.getPackageManager();
        String packageName = context.getPackageName();
        return new Gateway() {
            @Override public int getState(String aliasClassName) {
                return pm.getComponentEnabledSetting(new ComponentName(packageName, aliasClassName));
            }

            @Override public void setState(String aliasClassName, int newState, int flags) {
                pm.setComponentEnabledSetting(new ComponentName(packageName, aliasClassName), newState, flags);
            }

            @Override public void clearAddDoseShortcut() {
                AppDisguise.clearAddDoseShortcut(context);
            }
        };
    }

    private static boolean isDefaultEnabled(int defaultState) {
        return defaultState == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
            || defaultState == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
    }

    private static boolean isDiscreetEnabled(int discreetState) {
        return discreetState == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
    }

    private static boolean isExternallyDisabled(int state) {
        return state == PackageManager.COMPONENT_ENABLED_STATE_DISABLED_USER
            || state == PackageManager.COMPONENT_ENABLED_STATE_DISABLED_UNTIL_USED;
    }

    /**
     * Pure state resolver over PackageManager component states.
     * Manifest defaults: MainActivityDefault enabled=true, MainActivityDiscreet enabled=false.
     */
    static boolean resolveDisguised(int defaultState, int discreetState) {
        return isDiscreetEnabled(discreetState) && !isDefaultEnabled(defaultState);
    }

    /**
     * Selects the repair action for an interrupted alias switch; the returned action decides
     * which launcher alias survives. User/system-disabled states are treated as terminal, and
     * any dual-enabled state fails closed by keeping the neutral alias active.
     */
    static RepairAction repairAction(int defaultState, int discreetState) {
        if (isExternallyDisabled(defaultState) || isExternallyDisabled(discreetState)) {
            return RepairAction.NONE;
        }
        boolean defaultEnabled = isDefaultEnabled(defaultState);
        boolean discreetEnabled = isDiscreetEnabled(discreetState);
        if (defaultEnabled && discreetEnabled) return RepairAction.DISABLE_DEFAULT;
        if (!defaultEnabled && !discreetEnabled) return RepairAction.ENABLE_DEFAULT;
        return RepairAction.NONE;
    }

    static boolean needsRepair(int defaultState, int discreetState) {
        return repairAction(defaultState, discreetState) != RepairAction.NONE;
    }

    public static boolean isDisguised(Context context) {
        synchronized (SWITCH_LOCK) {
            return isDisguised(systemGateway(context));
        }
    }

    static boolean isDisguised(Gateway gateway) {
        return resolveDisguised(gateway.getState(DEFAULT_ALIAS_CLASS), gateway.getState(DISCREET_ALIAS_CLASS));
    }

    /** Suppresses Add dose while the neutral alias is enabled, including during an incomplete switch. */
    public static boolean shouldSuppressAddDoseShortcut(Context context) {
        synchronized (SWITCH_LOCK) {
            return shouldSuppressAddDoseShortcut(systemGateway(context));
        }
    }

    static boolean shouldSuppressAddDoseShortcut(Gateway gateway) {
        return isDiscreetEnabled(gateway.getState(DISCREET_ALIAS_CLASS));
    }

    /**
     * Startup repair and Recents branding resolver:
     * - Zero-icon rescue (ENABLE_DEFAULT) always runs so an unreachable app is restored even if the
     *   WebView bridge cannot display the disguise toggle.
     * - Dual-enabled fail-closed repair (DISABLE_DEFAULT) only runs when allowDisguiseRepair is true
     *   so an unsupported WebView is never locked into disguise without an in-app way back.
     * - If DISABLE_DEFAULT fails to write, Recents branding still fails closed (neutral) and clears
     *   the Add dose shortcut instead of flashing the brand.
     */
    public static boolean repairForStartup(Context context, boolean allowDisguiseRepair) {
        synchronized (SWITCH_LOCK) {
            return repairForStartup(systemGateway(context), allowDisguiseRepair);
        }
    }

    static boolean repairForStartup(Gateway gateway, boolean allowDisguiseRepair) {
        int defaultState = gateway.getState(DEFAULT_ALIAS_CLASS);
        int discreetState = gateway.getState(DISCREET_ALIAS_CLASS);
        RepairAction action = repairAction(defaultState, discreetState);
        if (action == RepairAction.DISABLE_DEFAULT) {
            if (!allowDisguiseRepair) {
                return resolveDisguised(defaultState, discreetState);
            }
            try {
                gateway.setState(
                    DEFAULT_ALIAS_CLASS,
                    PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                    PackageManager.DONT_KILL_APP
                );
            } catch (RuntimeException repairFailed) {
                // Keep Recents neutral and shortcut cleared even if PackageManager rejects the write.
                gateway.clearAddDoseShortcut();
                return true;
            }
        } else if (action == RepairAction.ENABLE_DEFAULT) {
            try {
                gateway.setState(
                    DEFAULT_ALIAS_CLASS,
                    PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                    PackageManager.DONT_KILL_APP
                );
            } catch (RuntimeException repairFailed) {
                return resolveDisguised(defaultState, discreetState);
            }
        }
        boolean disguised = isDisguised(gateway);
        if (disguised) gateway.clearAddDoseShortcut();
        return disguised;
    }

    /**
     * Enables the target launcher alias before disabling the previous alias.
     * An interrupted switch can leave both aliases enabled for startup repair.
     */
    public static boolean setDisguised(Context context, boolean disguised) {
        synchronized (SWITCH_LOCK) {
            return setDisguised(systemGateway(context), disguised);
        }
    }

    static boolean setDisguised(Gateway gateway, boolean disguised) {
        int defaultState = gateway.getState(DEFAULT_ALIAS_CLASS);
        int discreetState = gateway.getState(DISCREET_ALIAS_CLASS);
        boolean current = resolveDisguised(defaultState, discreetState);
        if (current == disguised && !needsRepair(defaultState, discreetState)) {
            if (disguised) gateway.clearAddDoseShortcut();
            return disguised;
        }
        String enable = disguised ? DISCREET_ALIAS_CLASS : DEFAULT_ALIAS_CLASS;
        String disable = disguised ? DEFAULT_ALIAS_CLASS : DISCREET_ALIAS_CLASS;
        gateway.setState(enable, PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
        gateway.setState(disable, PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
        if (disguised) {
            gateway.clearAddDoseShortcut();
        }
        return isDisguised(gateway);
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

    /** Renders legacy PNGs (API 24-25) and masked AdaptiveIconDrawables (API 26-27) to a Recents bitmap. */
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
        Path clip = new Path();
        clip.addRoundRect(new RectF(0, 0, width, height), width * 0.22f, height * 0.22f, Path.Direction.CW);
        canvas.clipPath(clip);
        drawable.setBounds(0, 0, canvas.getWidth(), canvas.getHeight());
        drawable.draw(canvas);
        return bitmap;
    }
}
