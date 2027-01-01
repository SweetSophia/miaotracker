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

        assertTrue(pending.pending());
        assertFalse(pending.posted());
        assertTrue(pending.tag().startsWith("refill/"));
        assertTrue(pending.matchesOpen(pending.token()));
        assertFalse(pending.matchesOpen("other-token"));

        Delivery acknowledged = new Delivery(KEY, DAY, "", DeliveryState.POSTED);
        assertTrue(acknowledged.posted());
        assertFalse(acknowledged.matchesOpen(""));
        assertFalse(acknowledged.matchesOpen(pending.token()));
    }
}
