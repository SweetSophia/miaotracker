// SPDX-License-Identifier: MPL-2.0

package org.askarys.hrttracker.reminders;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TimeZone;
import java.util.UUID;
import java.util.regex.Pattern;
import org.askarys.hrttracker.spike.MainActivity;
import org.askarys.hrttracker.spike.R;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Offline Android refill reminder engine.
 * Stores only opaque 64-hex supply episode keys, local civil days, and generic copy.
 * Medication names, doses, and quantities never cross into native storage or notifications.
 */
final class RefillReminders {
    static final String FIRE = "org.askarys.hrttracker.refill.FIRE";
    static final String RECOVER = "org.askarys.hrttracker.refill.RECOVER";
    static final String RECOVERY_ATTEMPT = "org.askarys.hrttracker.refill.RECOVERY_ATTEMPT";
    static final String OPEN = "org.askarys.hrttracker.refill.OPEN";
    static final String CHANNEL = "refill-reminders";
    private static final String PREFS = "hrt_refill_reminders";
    private static final String CLEANUP_PENDING = "cleanupPending";
    private static final int SUPPLY_KEY_LENGTH = 64;
    private static final Pattern SUPPLY_KEY = Pattern.compile("[0-9a-f]{" + SUPPLY_KEY_LENGTH + "}");
    private static final int ALARM_REQUEST = 10;
    private static final int FALLBACK_REQUEST = 11;
    private static final int RECOVERY_REQUEST = 12;
    private static final int OPEN_REQUEST = 1;
    private static final int NOTIFICATION_ID = 2;
    private static final long LATE_WINDOW_MS = 12 * 3_600_000L;
    private static final long FALLBACK_DELAY_MS = 5 * 60_000L;
    private static final long CATCHUP_DELAY_MS = 1_500L;
    private static final int MAX_RULES = 256;
    private static final int MAX_SNAPSHOT_CHARS = 65_536;
    private static final int MIN_DAY = -719528;
    private static final int MAX_DAY = 2932896;

    record Rule(String supplyKey, int remindDay, int minuteOfDay) {}
    private record Copy(String title, String body, String channel) {}
    private record Config(List<Rule> rules, Copy copy) {}

    enum DeliveryState { PENDING, POSTED }

    record Delivery(String supplyKey, int remindDay, String token, DeliveryState state) {
        static Delivery claim(String supplyKey, int remindDay) {
            return new Delivery(supplyKey, remindDay, UUID.randomUUID().toString(), DeliveryState.PENDING);
        }

        String tag() { return "refill/" + token; }
        boolean pending() { return state == DeliveryState.PENDING; }
        boolean posted() { return state == DeliveryState.POSTED; }

        boolean matchesOpen(String candidate) {
            return !token.isEmpty() && token.equals(candidate);
        }
    }

    enum SyncResult { READY, RECOVERING, NOT_SAVED }

    private RefillReminders() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean enabled(Context context) {
        return prefs(context).getBoolean("enabled", false);
    }

    static boolean cleanupPending(Context context) {
        SharedPreferences preferences = prefs(context);
        return !preferences.getBoolean("enabled", false) && hasCleanupWork(preferences);
    }

    private static boolean hasCleanupWork(SharedPreferences preferences) {
        return preferences.getBoolean(CLEANUP_PENDING, false)
            || preferences.contains("deliveries")
            || preferences.contains("config");
    }

    static boolean notificationsAllowed(Context context) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;
        NotificationChannel channel = context.getSystemService(NotificationManager.class).getNotificationChannel(CHANNEL);
        return channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    static synchronized boolean setEnabled(Context context, boolean enabled) {
        SharedPreferences preferences = prefs(context);
        boolean wasEnabled = preferences.getBoolean("enabled", false);
        if (enabled && !wasEnabled && hasCleanupWork(preferences) && !refresh(context, false)) return false;
        if (enabled != wasEnabled) {
            armRecovery(context, 0);
            SharedPreferences.Editor edit = preferences.edit().putBoolean("enabled", enabled);
            if (!enabled) edit.putBoolean(CLEANUP_PENDING, true);
            if (!edit.commit()) {
                preferences.edit().putBoolean("enabled", wasEnabled).remove(CLEANUP_PENDING).apply();
                return false;
            }
        }
        try {
            refresh(context, false);
        } catch (RuntimeException unavailable) {
            // Preference is persisted; recovery alarm or next resume completes cleanup.
        }
        return true;
    }

    static synchronized SyncResult replace(Context context, JSONArray incomingRules, JSONObject text)
        throws JSONException {
        if (!enabled(context)) return SyncResult.READY;
        SharedPreferences preferences = prefs(context);
        Copy copy = new Copy(copyText(text, "title"), copyText(text, "body"), copyText(text, "channel"));
        JSONArray savedRules = new JSONArray();
        Set<String> seenKeys = new HashSet<>();
        int count = Math.min(incomingRules.length(), MAX_RULES);
        for (int i = 0; i < count; i++) {
            Rule rule = readRule(incomingRules.getJSONObject(i));
            if (!seenKeys.add(rule.supplyKey())) continue;
            savedRules.put(new JSONObject()
                .put("supplyKey", rule.supplyKey())
                .put("remindDay", rule.remindDay())
                .put("minuteOfDay", rule.minuteOfDay()));
        }
        JSONObject snapshot = new JSONObject()
            .put("rules", savedRules)
            .put("title", copy.title())
            .put("body", copy.body())
            .put("channel", copy.channel());
        String serialized = snapshot.toString();
        if (serialized.length() > MAX_SNAPSHOT_CHARS) throw new JSONException("Refill schedule exceeds cap");

        String previousConfig = preferences.getString("config", null);
        if (!Objects.equals(serialized, previousConfig)) {
            armRecovery(context, 0);
            if (!preferences.edit().putString("config", serialized).commit()) {
                preferences.edit().putString("config", previousConfig).apply();
                return SyncResult.NOT_SAVED;
            }
        }
        try {
            createChannel(context, copy);
            return refresh(context, false) ? SyncResult.READY : SyncResult.RECOVERING;
        } catch (RuntimeException unavailable) {
            return SyncResult.RECOVERING;
        }
    }

    static synchronized void clockChanged(Context context) {
        if (!enabled(context)) {
            if (cleanupPending(context)) refresh(context, false);
            return;
        }
        armRecovery(context, 0);
        refresh(context, false);
    }

    static boolean refresh(Context context, boolean fire) {
        return refresh(context, fire, 0);
    }

    static synchronized boolean refresh(Context context, boolean fire, int recoveryAttempt) {
        SharedPreferences preferences = prefs(context);
        if (!preferences.getBoolean("enabled", false)) {
            boolean pending = hasCleanupWork(preferences);
            if (pending) armRecovery(context, recoveryAttempt);
            cancelAlarms(context);
            if (pending) {
                for (Delivery outstanding : deliveries(preferences)) cancelNotification(context, outstanding);
                if (!preferences.edit()
                    .remove("config")
                    .remove("deliveries")
                    .remove(CLEANUP_PENDING)
                    .commit()) {
                    preferences.edit().putBoolean(CLEANUP_PENDING, true).apply();
                    return false;
                }
            }
            cancelRecovery(context);
            return true;
        }

        armRecovery(context, recoveryAttempt);
        Config config = config(preferences);
        boolean allowed = notificationsAllowed(context);
        long now = System.currentTimeMillis();
        TimeZone zone = TimeZone.getDefault();
        int today = ReminderSchedule.dayAt(now, zone);

        Set<String> activeKeys = new HashSet<>();
        for (Rule rule : config.rules()) activeKeys.add(rule.supplyKey());

        Map<String, Delivery> ledger = new HashMap<>();
        for (Delivery existing : deliveries(preferences)) {
            if (!activeKeys.contains(existing.supplyKey())) {
                // Supply was restocked, deleted, or leadDays changed: retract any stale alert.
                cancelNotification(context, existing);
                continue;
            }
            if (!allowed && existing.posted() && !existing.token().isEmpty()) {
                cancelNotification(context, existing);
                ledger.put(existing.supplyKey(),
                    new Delivery(existing.supplyKey(), existing.remindDay(), "", DeliveryState.POSTED));
                continue;
            }
            ledger.put(existing.supplyKey(), existing);
        }

        long next = Long.MAX_VALUE;
        for (Rule rule : config.rules()) {
            if (ledger.containsKey(rule.supplyKey())) continue;
            long at = nextFireTime(rule, today, now, zone);
            if (at <= now && at >= now - LATE_WINDOW_MS) {
                if (allowed && fire) {
                    ledger.put(rule.supplyKey(), Delivery.claim(rule.supplyKey(), Math.max(rule.remindDay(), today)));
                } else if (allowed) {
                    // Past-due supply discovered during a non-fire refresh (e.g., after reboot): wake shortly to deliver.
                    next = Math.min(next, now + CATCHUP_DELAY_MS);
                } else {
                    next = Math.min(next, ReminderSchedule.atTime(today + 1, rule.minuteOfDay(), zone));
                }
            } else {
                next = Math.min(next, at);
            }
        }

        boolean pendingDelivery = ledger.values().stream().anyMatch(Delivery::pending);
        if (pendingDelivery) {
            int pendingAttempt = ReminderRecovery.forPendingDelivery(recoveryAttempt);
            if (pendingAttempt != recoveryAttempt) armRecovery(context, pendingAttempt);
        }
        if (!saveLedger(preferences.edit(), ledger.values())) return false;

        boolean postedAll = !allowed || postPending(context, preferences, ledger, config.copy());
        if (next == Long.MAX_VALUE) cancelAlarms(context);
        else arm(context, Math.max(next, now + 1));
        if (postedAll && (allowed || !pendingDelivery)) cancelRecovery(context);
        return postedAll;
    }

    /**
     * Computes the target instant for an undelivered refill rule.
     * Future rules fire on their scheduled civil day; past-due rules fire on today's
     * morning slot if still inside the late catch-up window, or tomorrow morning otherwise.
     */
    static long nextFireTime(Rule rule, int today, long now, TimeZone zone) {
        int effectiveDay = Math.max(rule.remindDay(), today);
        long at = ReminderSchedule.atTime(effectiveDay, rule.minuteOfDay(), zone);
        if (at < now - LATE_WINDOW_MS) {
            return ReminderSchedule.atTime(today + 1, rule.minuteOfDay(), zone);
        }
        return at;
    }

    private static boolean postPending(
        Context context,
        SharedPreferences preferences,
        Map<String, Delivery> ledger,
        Copy copy
    ) {
        boolean changed = false;
        boolean complete = true;
        for (Map.Entry<String, Delivery> entry : ledger.entrySet()) {
            Delivery delivery = entry.getValue();
            if (!delivery.pending()) continue;
            createChannel(context, copy);
            if (post(context, delivery, copy)) {
                entry.setValue(
                    new Delivery(delivery.supplyKey(), delivery.remindDay(), delivery.token(), DeliveryState.POSTED));
                changed = true;
            } else {
                complete = false;
            }
        }
        boolean saved = !changed || saveLedger(preferences.edit(), ledger.values());
        return saved && complete;
    }

    static synchronized boolean recognizesOpen(Context context, String token) {
        if (token == null || token.isEmpty() || !enabled(context)) return false;
        SharedPreferences preferences = prefs(context);
        for (Delivery delivery : deliveries(preferences)) {
            if (delivery.matchesOpen(token)) return true;
        }
        return false;
    }

    static synchronized JSONObject open(Context context, String token) throws JSONException {
        if (!enabled(context) || !notificationsAllowed(context) || token == null) return null;
        SharedPreferences preferences = prefs(context);
        for (Delivery delivery : deliveries(preferences)) {
            if (delivery.matchesOpen(token)) {
                return new JSONObject().put("token", token);
            }
        }
        return null;
    }

    static synchronized void acknowledgeOpen(Context context, String token) throws JSONException {
        if (token == null || token.isEmpty() || !enabled(context)) return;
        SharedPreferences preferences = prefs(context);
        List<Delivery> ledger = deliveries(preferences);
        for (int i = 0; i < ledger.size(); i++) {
            Delivery sent = ledger.get(i);
            if (!sent.matchesOpen(token)) continue;
            String previous = preferences.getString("deliveries", "[]");
            cancelNotification(context, sent);
            ledger.set(i, new Delivery(sent.supplyKey(), sent.remindDay(), "", DeliveryState.POSTED));
            if (!saveLedger(preferences.edit(), ledger)) {
                preferences.edit().putString("deliveries", previous).apply();
                throw new JSONException("Could not save refill reminder acknowledgement");
            }
            return;
        }
    }

    private static void arm(Context context, long when) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent exact = alarmIntent(context, ALARM_REQUEST);
        PendingIntent fallback = alarmIntent(context, FALLBACK_REQUEST);
        if (DoseReminders.exactAlarmsAllowed(context)) {
            try {
                alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when + FALLBACK_DELAY_MS, fallback);
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, exact);
                return;
            } catch (SecurityException revoked) {
                // Fall back to inexact idle-allowed wakeup.
            }
        }
        alarms.cancel(exact);
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, fallback);
    }

    private static PendingIntent alarmIntent(Context context, int request) {
        Intent intent = new Intent(context, DoseReminderReceiver.class).setAction(FIRE);
        return PendingIntent.getBroadcast(context, request, intent, PendingIntent.FLAG_IMMUTABLE);
    }

    private static void armRecovery(Context context, int attempt) {
        long delay = ReminderRecovery.delayMs(attempt);
        if (delay == 0L) return;
        Intent next = new Intent(context, DoseReminderReceiver.class).setAction(RECOVER)
            .putExtra(RECOVERY_ATTEMPT, attempt + 1);
        PendingIntent pending = PendingIntent.getBroadcast(context, RECOVERY_REQUEST, next,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        context.getSystemService(AlarmManager.class).setAndAllowWhileIdle(
            AlarmManager.ELAPSED_REALTIME_WAKEUP,
            SystemClock.elapsedRealtime() + delay,
            pending);
    }

    private static void cancelRecovery(Context context) {
        Intent recovery = new Intent(context, DoseReminderReceiver.class).setAction(RECOVER);
        PendingIntent pending = PendingIntent.getBroadcast(context, RECOVERY_REQUEST, recovery,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_NO_CREATE);
        if (pending != null) context.getSystemService(AlarmManager.class).cancel(pending);
    }

    private static void cancelAlarms(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        alarms.cancel(alarmIntent(context, ALARM_REQUEST));
        alarms.cancel(alarmIntent(context, FALLBACK_REQUEST));
    }

    private static void createChannel(Context context, Copy copy) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel channel =
            new NotificationChannel(CHANNEL, copy.channel(), NotificationManager.IMPORTANCE_DEFAULT);
        channel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PRIVATE);
        context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }

    private static boolean post(Context context, Delivery delivery, Copy copy) {
        if (!notificationsAllowed(context)) return false;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (StatusBarNotification active : manager.getActiveNotifications()) {
            if (active.getId() == NOTIFICATION_ID && delivery.tag().equals(active.getTag())) return true;
        }
        Intent launch = new Intent(context, MainActivity.class).setAction(OPEN)
            .setData(Uri.parse("hrttracker://refill-reminder/" + delivery.token()));
        PendingIntent open = PendingIntent.getActivity(context, OPEN_REQUEST, launch, PendingIntent.FLAG_IMMUTABLE);
        try {
            manager.notify(
                delivery.tag(),
                NOTIFICATION_ID,
                new NotificationCompat.Builder(context, CHANNEL)
                    .setSmallIcon(R.drawable.ic_stat_reminder)
                    .setContentTitle(copy.title())
                    .setContentText(copy.body())
                    .setOnlyAlertOnce(true)
                    .setCategory(NotificationCompat.CATEGORY_REMINDER)
                    .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                    .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                    .setContentIntent(open)
                    .build());
            return notificationsAllowed(context);
        } catch (SecurityException revoked) {
            return false;
        }
    }

    private static void cancelNotification(Context context, Delivery delivery) {
        if (!delivery.token().isEmpty()) {
            context.getSystemService(NotificationManager.class).cancel(delivery.tag(), NOTIFICATION_ID);
        }
    }

    private static Config config(SharedPreferences preferences) {
        try {
            JSONObject json = new JSONObject(preferences.getString("config", "{}"));
            JSONArray rows = json.getJSONArray("rules");
            List<Rule> rules = new ArrayList<>();
            for (int i = 0; i < rows.length(); i++) {
                rules.add(readRule(rows.getJSONObject(i)));
            }
            return new Config(rules, new Copy(json.getString("title"), json.getString("body"), json.getString("channel")));
        } catch (JSONException invalid) {
            return new Config(Collections.emptyList(), new Copy("", "", ""));
        }
    }

    private static Rule readRule(JSONObject row) throws JSONException {
        String supplyKey = row.getString("supplyKey");
        if (!SUPPLY_KEY.matcher(supplyKey).matches()) throw new JSONException("Invalid refill supply key");
        int remindDay = integer(row.get("remindDay"), MIN_DAY, MAX_DAY);
        int minuteOfDay = integer(row.get("minuteOfDay"), 0, 1439);
        return new Rule(supplyKey, remindDay, minuteOfDay);
    }

    private static int integer(Object value, int min, int max) throws JSONException {
        if (value instanceof Number number) {
            int asInt = number.intValue();
            if (number.doubleValue() == asInt && asInt >= min && asInt <= max) return asInt;
        }
        throw new JSONException("Invalid refill reminder integer");
    }

    private static String copyText(JSONObject text, String key) throws JSONException {
        Object raw = text.get(key);
        if (raw instanceof String value && !value.trim().isEmpty() && value.length() <= 160
            && !value.matches("(?s).*[\\x00-\\x1f].*")) return value;
        throw new JSONException("Invalid refill reminder copy");
    }

    private static List<Delivery> deliveries(SharedPreferences preferences) {
        List<Delivery> result = new ArrayList<>();
        try {
            JSONArray rows = new JSONArray(preferences.getString("deliveries", "[]"));
            for (int i = 0; i < rows.length(); i++) {
                JSONObject row = rows.getJSONObject(i);
                DeliveryState state = row.optBoolean("posted", true) ? DeliveryState.POSTED : DeliveryState.PENDING;
                result.add(new Delivery(
                    row.getString("supplyKey"),
                    row.getInt("remindDay"),
                    row.getString("token"),
                    state));
            }
        } catch (JSONException invalid) {
            result.clear();
        }
        return result;
    }

    private static JSONArray deliveryJson(Iterable<Delivery> deliveries) throws JSONException {
        JSONArray result = new JSONArray();
        for (Delivery delivery : deliveries) {
            result.put(new JSONObject()
                .put("supplyKey", delivery.supplyKey())
                .put("remindDay", delivery.remindDay())
                .put("token", delivery.token())
                .put("posted", delivery.posted()));
        }
        return result;
    }

    private static boolean saveLedger(SharedPreferences.Editor edit, Iterable<Delivery> deliveries) {
        try {
            return edit.putString("deliveries", deliveryJson(deliveries).toString()).commit();
        } catch (JSONException invalid) {
            return false;
        }
    }
}
