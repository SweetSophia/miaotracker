package org.askarys.hrttracker.disguise;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.content.pm.PackageManager;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import org.junit.Test;

public final class AppDisguiseTest {
    private static final int DEFAULT = PackageManager.COMPONENT_ENABLED_STATE_DEFAULT;
    private static final int ENABLED = PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
    private static final int DISABLED = PackageManager.COMPONENT_ENABLED_STATE_DISABLED;

    private static final class FakeGateway implements AppDisguise.Gateway {
        int defaultState;
        int discreetState;
        final List<String> log = new ArrayList<>();

        FakeGateway(int defaultState, int discreetState) {
            this.defaultState = defaultState;
            this.discreetState = discreetState;
        }

        @Override public int getState(AppDisguise.Alias alias) {
            return alias == AppDisguise.Alias.DISCREET ? discreetState : defaultState;
        }

        @Override public void setState(AppDisguise.Alias alias, int newState) {
            if (alias == AppDisguise.Alias.DISCREET) discreetState = newState;
            else defaultState = newState;
            log.add("set:" + alias.name() + "=" + newState);
        }

        @Override public void clearAddDoseShortcut() {
            log.add("clearShortcut");
        }
    }

    @Test public void exposesStableAliasClassNames() {
        assertEquals("org.askarys.hrttracker.spike.MainActivityDefault", AppDisguise.DEFAULT_ALIAS_CLASS);
        assertEquals("org.askarys.hrttracker.spike.MainActivityDiscreet", AppDisguise.DISCREET_ALIAS_CLASS);
        assertEquals("add-dose", AppDisguise.ADD_DOSE_SHORTCUT_ID);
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

        // Interrupted initial switch TO disguise completes the disguise instead of failing open.
        assertTrue(AppDisguise.needsRepair(DEFAULT, ENABLED));
        assertEquals(AppDisguise.RepairAction.DISABLE_DEFAULT, AppDisguise.repairAction(DEFAULT, ENABLED));

        assertTrue(AppDisguise.needsRepair(ENABLED, ENABLED));
        assertEquals(AppDisguise.RepairAction.DISABLE_DISCREET, AppDisguise.repairAction(ENABLED, ENABLED));

        assertTrue(AppDisguise.needsRepair(DISABLED, DISABLED));
        assertEquals(AppDisguise.RepairAction.ENABLE_DEFAULT, AppDisguise.repairAction(DISABLED, DISABLED));
        assertEquals(AppDisguise.RepairAction.ENABLE_DEFAULT, AppDisguise.repairAction(DISABLED, DEFAULT));
    }

    @Test public void setDisguisedEnablesTargetBeforeDisablingPreviousAndClearsShortcutWhenDisguised() {
        FakeGateway enableFlow = new FakeGateway(DEFAULT, DEFAULT);
        assertTrue(AppDisguise.setDisguised(enableFlow, true));
        assertEquals(
            Arrays.asList("set:DISCREET=" + ENABLED, "set:DEFAULT=" + DISABLED, "clearShortcut"),
            enableFlow.log
        );

        // Disabling disguise enables default BEFORE disabling discreet and skips shortcut removal.
        FakeGateway disableFlow = new FakeGateway(DISABLED, ENABLED);
        assertFalse(AppDisguise.setDisguised(disableFlow, false));
        assertEquals(Arrays.asList("set:DEFAULT=" + ENABLED, "set:DISCREET=" + DISABLED), disableFlow.log);

        // Already-matching clean default state issues zero PackageManager writes.
        FakeGateway noopDefault = new FakeGateway(DEFAULT, DEFAULT);
        assertFalse(AppDisguise.setDisguised(noopDefault, false));
        assertEquals(Collections.emptyList(), noopDefault.log);

        // Already-matching clean disguised state still clears the shortcut without re-writing aliases.
        FakeGateway noopDisguised = new FakeGateway(DISABLED, ENABLED);
        assertTrue(AppDisguise.setDisguised(noopDisguised, true));
        assertEquals(Collections.singletonList("clearShortcut"), noopDisguised.log);
    }

    @Test public void repairIfNeededHealsInterruptedStatesAndClearsShortcutWhenResultIsDisguised() {
        // Interrupted initial switch to disguise finishes disabling default and clears the Add dose shortcut.
        FakeGateway interruptedEnable = new FakeGateway(DEFAULT, ENABLED);
        assertTrue(AppDisguise.repairIfNeeded(interruptedEnable));
        assertEquals(Arrays.asList("set:DEFAULT=" + DISABLED, "clearShortcut"), interruptedEnable.log);

        // Ambiguous both-enabled state falls back to default without touching shortcuts.
        FakeGateway bothEnabled = new FakeGateway(ENABLED, ENABLED);
        assertFalse(AppDisguise.repairIfNeeded(bothEnabled));
        assertEquals(Collections.singletonList("set:DISCREET=" + DISABLED), bothEnabled.log);

        // Zero-icon interrupted state restores default.
        FakeGateway bothDisabled = new FakeGateway(DISABLED, DISABLED);
        assertFalse(AppDisguise.repairIfNeeded(bothDisabled));
        assertEquals(Collections.singletonList("set:DEFAULT=" + ENABLED), bothDisabled.log);

        // Already clean disguised state ensures shortcut stays cleared without modifying aliases.
        FakeGateway cleanDisguised = new FakeGateway(DISABLED, ENABLED);
        assertTrue(AppDisguise.repairIfNeeded(cleanDisguised));
        assertEquals(Collections.singletonList("clearShortcut"), cleanDisguised.log);

        // Already clean default state is a pure no-op.
        FakeGateway cleanDefault = new FakeGateway(DEFAULT, DEFAULT);
        assertFalse(AppDisguise.repairIfNeeded(cleanDefault));
        assertEquals(Collections.emptyList(), cleanDefault.log);
    }
}
