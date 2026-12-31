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
    private static final int DISABLED_USER = PackageManager.COMPONENT_ENABLED_STATE_DISABLED_USER;
    private static final int DISABLED_UNTIL_USED = PackageManager.COMPONENT_ENABLED_STATE_DISABLED_UNTIL_USED;
    private static final int DONT_KILL = PackageManager.DONT_KILL_APP;

    private static final class FakeGateway implements AppDisguise.Gateway {
        int defaultState;
        int discreetState;
        boolean throwOnSetState;
        final List<String> log = new ArrayList<>();

        FakeGateway(int defaultState, int discreetState) {
            this.defaultState = defaultState;
            this.discreetState = discreetState;
        }

        @Override public int getState(String aliasClassName) {
            if (AppDisguise.DISCREET_ALIAS_CLASS.equals(aliasClassName)) return discreetState;
            if (AppDisguise.DEFAULT_ALIAS_CLASS.equals(aliasClassName)) return defaultState;
            throw new IllegalArgumentException("Unexpected alias: " + aliasClassName);
        }

        @Override public void setState(String aliasClassName, int newState, int flags) {
            log.add("set:" + aliasClassName + "=" + newState + ":" + flags);
            if (throwOnSetState) throw new SecurityException("Simulated PackageManager write failure");
            if (AppDisguise.DISCREET_ALIAS_CLASS.equals(aliasClassName)) discreetState = newState;
            else if (AppDisguise.DEFAULT_ALIAS_CLASS.equals(aliasClassName)) defaultState = newState;
            else throw new IllegalArgumentException("Unexpected alias: " + aliasClassName);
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

        // Any dual-enabled state fails closed so the neutral alias survives instead of exposing the brand.
        assertTrue(AppDisguise.needsRepair(DEFAULT, ENABLED));
        assertEquals(AppDisguise.RepairAction.DISABLE_DEFAULT, AppDisguise.repairAction(DEFAULT, ENABLED));
        assertTrue(AppDisguise.needsRepair(ENABLED, ENABLED));
        assertEquals(AppDisguise.RepairAction.DISABLE_DEFAULT, AppDisguise.repairAction(ENABLED, ENABLED));

        assertTrue(AppDisguise.needsRepair(DISABLED, DISABLED));
        assertEquals(AppDisguise.RepairAction.ENABLE_DEFAULT, AppDisguise.repairAction(DISABLED, DISABLED));
        assertEquals(AppDisguise.RepairAction.ENABLE_DEFAULT, AppDisguise.repairAction(DISABLED, DEFAULT));

        // Externally disabled components (user hide / system standby) are terminal and never overridden.
        assertEquals(AppDisguise.RepairAction.NONE, AppDisguise.repairAction(DISABLED_USER, DISABLED));
        assertEquals(AppDisguise.RepairAction.NONE, AppDisguise.repairAction(DISABLED, DISABLED_USER));
        assertEquals(AppDisguise.RepairAction.NONE, AppDisguise.repairAction(DISABLED_UNTIL_USED, DEFAULT));
    }

    @Test public void setDisguisedEnablesTargetBeforeDisablingPreviousAndClearsShortcutWhenDisguised() {
        FakeGateway enableFlow = new FakeGateway(DEFAULT, DEFAULT);
        assertTrue(AppDisguise.setDisguised(enableFlow, true));
        assertEquals(
            Arrays.asList(
                "set:" + AppDisguise.DISCREET_ALIAS_CLASS + "=" + ENABLED + ":" + DONT_KILL,
                "set:" + AppDisguise.DEFAULT_ALIAS_CLASS + "=" + DISABLED + ":" + DONT_KILL,
                "clearShortcut"
            ),
            enableFlow.log
        );

        // Disabling disguise enables default BEFORE disabling discreet and skips shortcut removal.
        FakeGateway disableFlow = new FakeGateway(DISABLED, ENABLED);
        assertFalse(AppDisguise.setDisguised(disableFlow, false));
        assertEquals(
            Arrays.asList(
                "set:" + AppDisguise.DEFAULT_ALIAS_CLASS + "=" + ENABLED + ":" + DONT_KILL,
                "set:" + AppDisguise.DISCREET_ALIAS_CLASS + "=" + DISABLED + ":" + DONT_KILL
            ),
            disableFlow.log
        );

        // Already-matching clean default state issues zero PackageManager writes.
        FakeGateway noopDefault = new FakeGateway(DEFAULT, DEFAULT);
        assertFalse(AppDisguise.setDisguised(noopDefault, false));
        assertEquals(Collections.emptyList(), noopDefault.log);

        // Already-matching clean disguised state still clears the shortcut without re-writing aliases.
        FakeGateway noopDisguised = new FakeGateway(DISABLED, ENABLED);
        assertTrue(AppDisguise.setDisguised(noopDisguised, true));
        assertEquals(Collections.singletonList("clearShortcut"), noopDisguised.log);
    }

    @Test public void shortcutPublicationStaysSuppressedAfterFailedStartupRepair() {
        FakeGateway gateway = new FakeGateway(ENABLED, ENABLED);
        gateway.throwOnSetState = true;

        assertTrue(AppDisguise.repairForStartup(gateway, true));
        assertEquals(
            Arrays.asList(
                "set:" + AppDisguise.DEFAULT_ALIAS_CLASS + "=" + DISABLED + ":" + DONT_KILL,
                "clearShortcut"
            ),
            gateway.log
        );
        assertFalse(AppDisguise.isDisguised(gateway));
        assertTrue(AppDisguise.shouldSuppressAddDoseShortcut(gateway));

        gateway.throwOnSetState = false;
        assertFalse(AppDisguise.setDisguised(gateway, false));
        assertFalse(AppDisguise.shouldSuppressAddDoseShortcut(gateway));
    }

    @Test public void repairForStartupHealsInterruptedStatesAndFailsClosedOnWriteFailure() {
        // Interrupted initial switch to disguise fails closed and clears the Add dose shortcut.
        FakeGateway interruptedInitial = new FakeGateway(DEFAULT, ENABLED);
        assertTrue(AppDisguise.repairForStartup(interruptedInitial, true));
        assertEquals(
            Arrays.asList(
                "set:" + AppDisguise.DEFAULT_ALIAS_CLASS + "=" + DISABLED + ":" + DONT_KILL,
                "clearShortcut"
            ),
            interruptedInitial.log
        );

        // Subsequent interrupted dual-enabled state also fails closed instead of exposing the brand.
        FakeGateway bothEnabled = new FakeGateway(ENABLED, ENABLED);
        assertTrue(AppDisguise.repairForStartup(bothEnabled, true));
        assertEquals(
            Arrays.asList(
                "set:" + AppDisguise.DEFAULT_ALIAS_CLASS + "=" + DISABLED + ":" + DONT_KILL,
                "clearShortcut"
            ),
            bothEnabled.log
        );

        // If DISABLE_DEFAULT write throws, Recents branding stays fail-closed (true) and clears the shortcut.
        FakeGateway failingDualWrite = new FakeGateway(ENABLED, ENABLED);
        failingDualWrite.throwOnSetState = true;
        assertTrue(AppDisguise.repairForStartup(failingDualWrite, true));
        assertEquals(
            Arrays.asList(
                "set:" + AppDisguise.DEFAULT_ALIAS_CLASS + "=" + DISABLED + ":" + DONT_KILL,
                "clearShortcut"
            ),
            failingDualWrite.log
        );

        // When unsupported (allowDisguiseRepair=false), dual-enabled does NOT lock the user into disguise.
        FakeGateway unsupportedDual = new FakeGateway(ENABLED, ENABLED);
        assertFalse(AppDisguise.repairForStartup(unsupportedDual, false));
        assertEquals(Collections.emptyList(), unsupportedDual.log);

        // Zero-icon rescue STILL runs even when allowDisguiseRepair=false so the app stays reachable.
        FakeGateway unsupportedZero = new FakeGateway(DISABLED, DISABLED);
        assertFalse(AppDisguise.repairForStartup(unsupportedZero, false));
        assertEquals(
            Collections.singletonList("set:" + AppDisguise.DEFAULT_ALIAS_CLASS + "=" + ENABLED + ":" + DONT_KILL),
            unsupportedZero.log
        );

        // Zero-icon rescue throwing degrades cleanly to reading current state (false) without crashing.
        FakeGateway failingZeroWrite = new FakeGateway(DISABLED, DISABLED);
        failingZeroWrite.throwOnSetState = true;
        assertFalse(AppDisguise.repairForStartup(failingZeroWrite, true));
        assertEquals(
            Collections.singletonList("set:" + AppDisguise.DEFAULT_ALIAS_CLASS + "=" + ENABLED + ":" + DONT_KILL),
            failingZeroWrite.log
        );

        // User-disabled state is untouched on startup repair.
        FakeGateway userDisabled = new FakeGateway(DISABLED, DISABLED_USER);
        assertFalse(AppDisguise.repairForStartup(userDisabled, true));
        assertEquals(Collections.emptyList(), userDisabled.log);

        // Already clean disguised state keeps Recents neutral and shortcut cleared even when unsupported.
        FakeGateway cleanDisguised = new FakeGateway(DISABLED, ENABLED);
        assertTrue(AppDisguise.repairForStartup(cleanDisguised, false));
        assertEquals(Collections.singletonList("clearShortcut"), cleanDisguised.log);

        // Already clean default state is a pure no-op.
        FakeGateway cleanDefault = new FakeGateway(DEFAULT, DEFAULT);
        assertFalse(AppDisguise.repairForStartup(cleanDefault, true));
        assertEquals(Collections.emptyList(), cleanDefault.log);
    }

    @Test public void reappliesRecentsBrandingOnlyWhenLocaleChangesAfterInitialBranding() {
        // Before initial branding settles, config changes do not guess a disguise state.
        assertFalse(HrtAppDisguisePlugin.shouldReapplyBrandingForLocale(null, null, "de-DE,en-US"));
        // Non-locale config changes (orientation, dark mode) skip redundant Recents updates.
        assertFalse(HrtAppDisguisePlugin.shouldReapplyBrandingForLocale(true, "en-US", "en-US"));
        assertFalse(HrtAppDisguisePlugin.shouldReapplyBrandingForLocale(false, "de-DE", ""));
        assertFalse(HrtAppDisguisePlugin.shouldReapplyBrandingForLocale(false, "de-DE", null));
        // Warm locale changes refresh the localized Recents label while keeping the chosen disguise state.
        assertTrue(HrtAppDisguisePlugin.shouldReapplyBrandingForLocale(true, "en-US", "de-DE,en-US"));
        assertTrue(HrtAppDisguisePlugin.shouldReapplyBrandingForLocale(false, "en-US", "zh-CN"));
    }
}
