package org.askarys.hrttracker.lock;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class AppLockTest {

    @Test public void validatesAndNormalizesLockTimeouts() {
        assertTrue(AppLock.isValidTimeoutSeconds(0));
        assertTrue(AppLock.isValidTimeoutSeconds(60));
        assertTrue(AppLock.isValidTimeoutSeconds(300));
        assertFalse(AppLock.isValidTimeoutSeconds(-1));
        assertFalse(AppLock.isValidTimeoutSeconds(30));
        assertFalse(AppLock.isValidTimeoutSeconds(600));

        assertEquals(0, AppLock.normalizeTimeoutSeconds(0));
        assertEquals(60, AppLock.normalizeTimeoutSeconds(60));
        assertEquals(300, AppLock.normalizeTimeoutSeconds(300));
        assertEquals(AppLock.DEFAULT_TIMEOUT_SECONDS, AppLock.normalizeTimeoutSeconds(42));
    }

    @Test public void coldStartAndImmediateTimeoutAlwaysLockWhenEnabled() {
        // Disabled never locks.
        assertFalse(AppLock.shouldLockOnResume(false, false, -1L, 10_000L, 0));
        assertFalse(AppLock.shouldLockOnResume(false, true, 1_000L, 100_000L, 0));

        // Cold start (sessionUnlocked == false) always locks regardless of timeout.
        assertTrue(AppLock.shouldLockOnResume(true, false, -1L, 10_000L, 300));
        assertTrue(AppLock.shouldLockOnResume(true, false, 9_500L, 10_000L, 300));

        // Returning without ever backgrounding stays unlocked.
        assertFalse(AppLock.shouldLockOnResume(true, true, -1L, 10_000L, 0));

        // Immediate timeout locks as soon as the app was backgrounded.
        assertTrue(AppLock.shouldLockOnResume(true, true, 9_999L, 10_000L, 0));
    }

    @Test public void graceWindowRespectsElapsedTimeAndFailsClosedOnClockAnomaly() {
        // 1-minute timeout: stays unlocked at 59.999s, locks at 60.000s.
        assertFalse(AppLock.shouldLockOnResume(true, true, 10_000L, 69_999L, 60));
        assertTrue(AppLock.shouldLockOnResume(true, true, 10_000L, 70_000L, 60));

        // 5-minute timeout: stays unlocked at 4m 59s, locks at 5m.
        assertFalse(AppLock.shouldLockOnResume(true, true, 10_000L, 309_000L, 300));
        assertTrue(AppLock.shouldLockOnResume(true, true, 10_000L, 310_000L, 300));

        // Negative elapsed delta fails closed.
        assertTrue(AppLock.shouldLockOnResume(true, true, 50_000L, 40_000L, 300));
    }

    @Test public void secureFlagActivatesWhenHideInRecentsOrOverlayIsVisible() {
        assertFalse(AppLock.shouldApplySecureFlag(false, false));
        assertTrue(AppLock.shouldApplySecureFlag(true, false));
        assertTrue(AppLock.shouldApplySecureFlag(false, true));
        assertTrue(AppLock.shouldApplySecureFlag(true, true));
    }
}
