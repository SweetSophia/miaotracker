package org.askarys.hrttracker.disguise;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.content.pm.PackageManager;
import org.junit.Test;

public final class AppDisguiseTest {
    private static final int DEFAULT = PackageManager.COMPONENT_ENABLED_STATE_DEFAULT;
    private static final int ENABLED = PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
    private static final int DISABLED = PackageManager.COMPONENT_ENABLED_STATE_DISABLED;

    @Test public void exposesStableAliasClassNames() {
        assertEquals("org.askarys.hrttracker.spike.MainActivityDefault", AppDisguise.DEFAULT_ALIAS_CLASS);
        assertEquals("org.askarys.hrttracker.spike.MainActivityDiscreet", AppDisguise.DISCREET_ALIAS_CLASS);
    }

    @Test public void resolvesDisguisedStateFromPackageManagerSettings() {
        assertFalse(AppDisguise.resolveDisguised(DEFAULT, DEFAULT));
        assertFalse(AppDisguise.resolveDisguised(DEFAULT, DISABLED));
        assertFalse(AppDisguise.resolveDisguised(ENABLED, DISABLED));
        assertTrue(AppDisguise.resolveDisguised(DISABLED, ENABLED));
        // Interrupted transitions with both aliases enabled or both disabled never falsely claim disguised.
        assertFalse(AppDisguise.resolveDisguised(ENABLED, ENABLED));
        assertFalse(AppDisguise.resolveDisguised(DEFAULT, ENABLED));
        assertFalse(AppDisguise.resolveDisguised(DISABLED, DISABLED));
    }

    @Test public void selectsRepairActionForInterruptedAliasStates() {
        assertFalse(AppDisguise.needsRepair(DEFAULT, DEFAULT));
        assertEquals(AppDisguise.RepairAction.NONE, AppDisguise.repairAction(DEFAULT, DEFAULT));
        assertEquals(AppDisguise.RepairAction.NONE, AppDisguise.repairAction(ENABLED, DISABLED));
        assertEquals(AppDisguise.RepairAction.NONE, AppDisguise.repairAction(DISABLED, ENABLED));

        assertTrue(AppDisguise.needsRepair(ENABLED, ENABLED));
        assertEquals(AppDisguise.RepairAction.DISABLE_DISCREET, AppDisguise.repairAction(ENABLED, ENABLED));
        assertEquals(AppDisguise.RepairAction.DISABLE_DISCREET, AppDisguise.repairAction(DEFAULT, ENABLED));

        assertTrue(AppDisguise.needsRepair(DISABLED, DISABLED));
        assertEquals(AppDisguise.RepairAction.ENABLE_DEFAULT, AppDisguise.repairAction(DISABLED, DISABLED));
        assertEquals(AppDisguise.RepairAction.ENABLE_DEFAULT, AppDisguise.repairAction(DISABLED, DEFAULT));
    }
}
