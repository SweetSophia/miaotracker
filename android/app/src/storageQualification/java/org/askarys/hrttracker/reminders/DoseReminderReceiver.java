// SPDX-License-Identifier: MPL-2.0

package org.askarys.hrttracker.reminders;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

/** Android owns wakeups while the WebView is closed. Every wake reads the current rules. */
public final class DoseReminderReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (action == null) return;
        Context app = context.getApplicationContext();
        Runnable work = switch (action) {
            case DoseReminders.FIRE -> () -> DoseReminders.refresh(app, true);
            case DoseReminders.RECOVER -> () -> DoseReminders.refresh(app, true,
                intent.getIntExtra(DoseReminders.RECOVERY_ATTEMPT, 1));
            case RefillReminders.FIRE -> () -> RefillReminders.refresh(app, true);
            case RefillReminders.RECOVER -> () -> RefillReminders.refresh(app, true,
                intent.getIntExtra(RefillReminders.RECOVERY_ATTEMPT, 1));
            case Intent.ACTION_TIME_CHANGED -> () -> runBoth(
                () -> DoseReminders.clockChanged(app, false),
                () -> RefillReminders.clockChanged(app));
            case Intent.ACTION_TIMEZONE_CHANGED -> () -> runBoth(
                () -> DoseReminders.clockChanged(app, true),
                () -> RefillReminders.clockChanged(app));
            case Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED,
                AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED,
                NotificationManager.ACTION_APP_BLOCK_STATE_CHANGED,
                NotificationManager.ACTION_NOTIFICATION_CHANNEL_BLOCK_STATE_CHANGED -> () -> runBoth(
                () -> DoseReminders.refresh(app, false),
                () -> RefillReminders.refresh(app, false));
            default -> null;
        };
        if (work == null) return;
        PendingResult pending = goAsync();
        DoseReminders.WORKER.executeWake(() -> {
            try {
                work.run();
            } catch (RuntimeException unavailable) {
                Log.w("DoseReminders", "Reminder reconciliation could not finish.");
            } finally {
                pending.finish();
            }
        });
    }

    private static void runBoth(Runnable first, Runnable second) {
        RuntimeException failure = null;
        try {
            first.run();
        } catch (RuntimeException error) {
            failure = error;
        }
        try {
            second.run();
        } catch (RuntimeException error) {
            if (failure == null) failure = error;
        }
        if (failure != null) throw failure;
    }
}
