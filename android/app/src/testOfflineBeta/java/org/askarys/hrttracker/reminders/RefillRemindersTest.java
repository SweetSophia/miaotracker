package org.askarys.hrttracker.reminders;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.TimeZone;
import org.askarys.hrttracker.reminders.RefillReminders.Delivery;
import org.askarys.hrttracker.reminders.RefillReminders.DeliveryState;
import org.askarys.hrttracker.reminders.RefillReminders.Rule;
import org.junit.Test;

public class RefillRemindersTest {

    private static final String KEY = "b".repeat(64);
    private static final TimeZone UTC = TimeZone.getTimeZone("UTC");
    private static final int DAY = 20_600;
    private static final int NINE_AM = 9 * 60;

    @Test public void futureRuleTargetsItsOwnScheduledMorning() {
        long now = ReminderSchedule.atTime(DAY, 10 * 60, UTC);
        Rule rule = new Rule(KEY, DAY + 5, NINE_AM);

        long expected = ReminderSchedule.atTime(DAY + 5, NINE_AM, UTC);
        assertEquals(expected, RefillReminders.nextFireTime(rule, DAY, now, UTC));
    }

    @Test public void overdueRuleInsideLateWindowFiresToday() {
        long now = ReminderSchedule.atTime(DAY, 15 * 60, UTC); // 6h after 09:00, within 12h late window
        Rule rule = new Rule(KEY, DAY - 2, NINE_AM);

        long expected = ReminderSchedule.atTime(DAY, NINE_AM, UTC);
        assertEquals(expected, RefillReminders.nextFireTime(rule, DAY, now, UTC));
    }

    @Test public void overdueRulePastLateWindowRollsToTomorrowMorning() {
        long now = ReminderSchedule.atTime(DAY, 22 * 60, UTC); // 13h after 09:00, past 12h late window
        Rule rule = new Rule(KEY, DAY - 2, NINE_AM);

        long expected = ReminderSchedule.atTime(DAY + 1, NINE_AM, UTC);
        assertEquals(expected, RefillReminders.nextFireTime(rule, DAY, now, UTC));
    }

    @Test public void claimedDeliveryHasUniqueTagAndMatchesItsTokenOnly() {
        Delivery pending = Delivery.claim(KEY, DAY);
        Delivery another = Delivery.claim(KEY, DAY);

        assertTrue(pending.pending());
        assertFalse(pending.posted());
        assertTrue(pending.tag().startsWith("refill/"));
        assertFalse(pending.tag().equals(another.tag()));
        assertTrue(pending.matchesOpen(pending.token()));
        assertFalse(pending.matchesOpen("other-token"));

        Delivery acknowledged = new Delivery(KEY, DAY, "", DeliveryState.POSTED);
        assertTrue(acknowledged.posted());
        assertFalse(acknowledged.matchesOpen(""));
        assertFalse(acknowledged.matchesOpen(pending.token()));
    }

    @Test public void reSyncKeepsAnAlreadyDueSlotUntilItIsDelivered() {
        Rule dueToday = new Rule(KEY, DAY, NINE_AM);
        Rule deferredToTomorrow = new Rule(KEY, DAY + 1, NINE_AM);

        // A re-sync after 09:00 must not push today's undelivered reminder to tomorrow.
        assertEquals(DAY, RefillReminders.stableRemindDay(deferredToTomorrow, dueToday, DAY, false));
        // Once delivered, the new day applies; a new episode has nothing to preserve.
        assertEquals(DAY + 1, RefillReminders.stableRemindDay(deferredToTomorrow, dueToday, DAY, true));
        assertEquals(DAY + 1, RefillReminders.stableRemindDay(deferredToTomorrow, null, DAY, false));
        // A slot that legitimately moves further out keeps its new day.
        assertEquals(DAY + 20, RefillReminders.stableRemindDay(new Rule(KEY, DAY + 20, NINE_AM), dueToday, DAY, false));
        assertEquals(DAY + 5, RefillReminders.stableRemindDay(
            new Rule(KEY, DAY + 5, NINE_AM), new Rule(KEY, DAY + 3, NINE_AM), DAY, false));
        // After midnight, yesterday's deferral is due today and stays there.
        assertEquals(DAY + 1, RefillReminders.stableRemindDay(
            new Rule(KEY, DAY + 2, NINE_AM), deferredToTomorrow, DAY + 1, false));
    }

    @Test public void deliveredMarkerOutlivesItsRuleForABoundedTime() {
        Delivery posted = new Delivery(KEY, DAY, "", DeliveryState.POSTED);

        assertTrue(RefillReminders.retainDelivered(posted, DAY + 30));
        assertFalse(RefillReminders.retainDelivered(posted, DAY + 31));
        // Only delivered markers are retained, and only for slots that have already arrived.
        assertFalse(RefillReminders.retainDelivered(Delivery.claim(KEY, DAY), DAY));
        assertFalse(RefillReminders.retainDelivered(new Delivery(KEY, DAY + 3, "", DeliveryState.POSTED), DAY));
    }

    @Test public void claimExpiresAfterItsLateWindow() {
        Rule rule = new Rule(KEY, DAY, NINE_AM);
        long slot = ReminderSchedule.atTime(DAY, NINE_AM, UTC);

        assertFalse(RefillReminders.pendingExpired(Delivery.claim(KEY, DAY), rule, slot + 11 * 3_600_000L, UTC));
        assertTrue(RefillReminders.pendingExpired(Delivery.claim(KEY, DAY), rule, slot + 13 * 3_600_000L, UTC));
        assertFalse(RefillReminders.pendingExpired(
            new Delivery(KEY, DAY, "", DeliveryState.POSTED), rule, slot + 13 * 3_600_000L, UTC));
    }
}
