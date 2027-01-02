import { expect, test, type BrowserContext } from '@playwright/test';
import { Ester, Route } from '../../src/domain/types';
import type { DailyCheckIn, MoodLevel } from '../../src/utils/checkIns';
import type {
    RefillReminderOpen,
    RefillReminderRule,
    RefillReminderStatus,
    RefillReminderText,
} from '../../src/platform/contracts/refillReminders';
import { baseStorage, seedStorage } from '../helpers';

test.use({ timezoneId: 'UTC', viewport: { width: 390, height: 844 } });

// The browser runs in UTC, so fixtures must use UTC civil dates regardless of the host timezone.
const utcCivilDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

interface RefillHarness {
    setEnabledCalls: boolean[];
    syncs: { rules: RefillReminderRule[]; text: RefillReminderText }[];
    openSettingsCount: number;
    acknowledged: string[];
    triggerOpen(token: string): void;
    setNotificationsAllowed(allowed: boolean): void;
    resume(): void;
}

declare global {
    interface Window {
        __refillHarness?: RefillHarness;
    }
}

async function installRefillBridge(context: BrowserContext, options?: { notificationsAllowed?: boolean }) {
    await context.addInitScript(
        ({ initialAllowed }) => {
            let enabled = false;
            let notificationsAllowed = initialAllowed;
            let id = 0;
            const setEnabledCalls: boolean[] = [];
            const syncs: { rules: RefillReminderRule[]; text: RefillReminderText }[] = [];
            const acknowledged: string[] = [];
            const queue: RefillReminderOpen[] = [];
            const listeners = new Map<string, { plugin: string; event: string; notify: (data: object) => void }>();

            const dispatch = (plugin: string, event: string, data: object) => {
                for (const entry of listeners.values()) {
                    if (entry.plugin === plugin && entry.event === event) entry.notify(data);
                }
            };

            const harness: RefillHarness = {
                setEnabledCalls,
                syncs,
                openSettingsCount: 0,
                acknowledged,
                triggerOpen(token: string) {
                    queue.push({ token });
                    dispatch('HrtRefillReminders', 'refillReminderOpen', {});
                },
                setNotificationsAllowed(allowed: boolean) {
                    notificationsAllowed = allowed;
                },
                resume() {
                    dispatch('App', 'appStateChange', { isActive: true });
                },
            };

            const listenerMethods = [
                { name: 'addListener', rtype: 'callback' },
                { name: 'removeListener', rtype: 'promise' },
                { name: 'minimizeApp', rtype: 'promise' },
            ];

            Object.assign(window, {
                androidBridge: {},
                __refillHarness: harness,
                Capacitor: {
                    PluginHeaders: [
                        { name: 'App', methods: listenerMethods },
                        { name: 'HrtHaptics', methods: [{ name: 'impact', rtype: 'promise' }] },
                        {
                            name: 'HrtRefillReminders',
                            methods: [
                                { name: 'getStatus', rtype: 'promise' },
                                { name: 'setEnabled', rtype: 'promise' },
                                { name: 'syncSchedule', rtype: 'promise' },
                                { name: 'takeOpen', rtype: 'promise' },
                                { name: 'acknowledgeOpen', rtype: 'promise' },
                                { name: 'openSettings', rtype: 'promise' },
                                { name: 'addListener', rtype: 'callback' },
                                { name: 'removeListener', rtype: 'promise' },
                            ],
                        },
                    ],
                    nativeCallback: (
                        plugin: string,
                        method: string,
                        opts: { eventName: string },
                        notify: (data: object) => void,
                    ) => {
                        if (method !== 'addListener') throw new Error(`Unexpected callback: ${plugin}.${method}`);
                        const callbackId = String(++id);
                        listeners.set(callbackId, { plugin, event: opts.eventName, notify });
                        return callbackId;
                    },
                    nativePromise: async (
                        plugin: string,
                        method: string,
                        input: Record<string, unknown> = {},
                    ): Promise<unknown> => {
                        if (method === 'removeListener') {
                            listeners.delete(String(input.callbackId));
                            return {};
                        }
                        if (plugin === 'App' && method === 'minimizeApp') return {};
                        if (plugin === 'HrtHaptics' && method === 'impact') return {};
                        if (plugin === 'HrtRefillReminders') {
                            const status = (): RefillReminderStatus => ({
                                enabled,
                                cleanupPending: false,
                                notificationsAllowed,
                            });
                            if (method === 'getStatus') return status();
                            if (method === 'setEnabled') {
                                enabled = Boolean(input.enabled);
                                setEnabledCalls.push(enabled);
                                return status();
                            }
                            if (method === 'syncSchedule') {
                                syncs.push({
                                    rules: (input.rules as RefillReminderRule[]) ?? [],
                                    text: input.text as RefillReminderText,
                                });
                                return {};
                            }
                            if (method === 'takeOpen') {
                                return { target: queue.shift() ?? null };
                            }
                            if (method === 'acknowledgeOpen') {
                                if (typeof input.token === 'string') acknowledged.push(input.token);
                                return {};
                            }
                            if (method === 'openSettings') {
                                harness.openSettingsCount += 1;
                                return {};
                            }
                        }
                        throw new Error(`Unexpected nativePromise: ${plugin}.${method}`);
                    },
                    getPlatform: () => 'android',
                    isNativePlatform: () => true,
                },
            });
        },
        { initialAllowed: options?.notificationsAllowed ?? true },
    );
}

test('History gates 30-day mood insights behind 7 check-ins', async ({ page, context }) => {
    const nowMs = Date.now();
    const hourMs = 3_600_000;
    const dayMs = 86_400_000;

    const makeEntry = (daysAgo: number, mood: MoodLevel, tags: DailyCheckIn['tags'] = []): DailyCheckIn => {
        const ms = nowMs - daysAgo * dayMs;
        return {
            id: `ci-${daysAgo}`,
            date: utcCivilDate(ms),
            timeH: ms / hourMs,
            mood,
            tags,
            updatedAt: ms,
        };
    };

    await seedStorage(
        context,
        baseStorage({
            'hrt-check-ins': JSON.stringify({
                entries: [makeEntry(0, 4, ['calm']), makeEntry(2, 3), makeEntry(4, 5)],
                customTags: [],
            }),
        }),
    );

    await page.goto('/');
    await page.getByRole('button', { name: 'History', exact: true }).click();

    const insightsSection = page.getByRole('region', { name: '30-day mood patterns' });
    await expect(insightsSection).toBeVisible();
    await expect(insightsSection.getByText('3 of 7 check-ins logged')).toBeVisible();

    const toggle = insightsSection.getByRole('button', { name: /30-day mood patterns/ });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(insightsSection.getByText(/Log 4 more days in the last 30 days/)).toBeVisible();
});

test('History shows full 30-day mood and cycle insights once 7+ check-ins exist', async ({ page, context }) => {
    const nowMs = Date.now();
    const hourMs = 3_600_000;
    const dayMs = 86_400_000;

    const makeEntry = (
        daysAgo: number,
        mood: MoodLevel,
        tags: DailyCheckIn['tags'] = [],
        customTags?: string[],
    ): DailyCheckIn => {
        const ms = nowMs - daysAgo * dayMs;
        return {
            id: `ci-${daysAgo}`,
            date: utcCivilDate(ms),
            timeH: ms / hourMs,
            mood,
            tags,
            ...(customTags ? { customTags } : {}),
            updatedAt: ms,
        };
    };

    const plan = [
        {
            id: 'plan-ev-5d',
            route: Route.injection,
            ester: Ester.EV,
            doseMG: 4,
            extras: {},
            everyDays: 5,
            timesPerDay: 1,
        },
    ];
    const doses = [20, 15, 10, 5, 0].map(daysAgo => ({
        id: `dose-${daysAgo}`,
        route: Route.injection,
        ester: Ester.EV,
        doseMG: 4,
        timeH: (nowMs - daysAgo * dayMs - 4 * hourMs) / hourMs,
        extras: {},
    }));
    const entries: DailyCheckIn[] = [
        makeEntry(18, 5, ['good_energy']),
        makeEntry(16, 2, ['low_energy', 'headache']),
        makeEntry(13, 4, ['calm'], ['Morning walk']),
        makeEntry(11, 2, ['low_energy']),
        makeEntry(8, 5, ['good_energy']),
        makeEntry(6, 2, ['low_energy']),
        makeEntry(3, 4, ['calm'], ['Morning walk']),
        makeEntry(1, 2, ['low_energy']),
    ];

    await seedStorage(
        context,
        baseStorage({
            'hrt-plan': JSON.stringify(plan),
            'hrt-events': JSON.stringify(doses),
            'hrt-check-ins': JSON.stringify({ entries, customTags: ['Morning walk'] }),
        }),
    );

    await page.goto('/');
    await page.getByRole('button', { name: 'History', exact: true }).click();

    // Switching to the Check-ins filter expands the 30-day insights card automatically.
    const insightsSection = page.getByRole('region', { name: '30-day mood patterns' });
    await page.getByRole('button', { name: 'Check-ins', exact: true }).click();
    await expect(insightsSection.getByRole('button', { name: /30-day mood patterns/ })).toHaveAttribute(
        'aria-expanded',
        'true',
    );
    await expect(insightsSection.getByText('Mood breakdown')).toBeVisible();
    await expect(insightsSection.getByText('Most noted tags')).toBeVisible();
    await expect(insightsSection.getByText('Morning walk')).toBeVisible();
    await expect(insightsSection.getByText('Mood tends to dip before your next dose')).toBeVisible();
    await expect(insightsSection.getByText(/Most often noted near your next dose: Low energy/)).toBeVisible();
});

function refillFixture(nowMs: number) {
    const hourMs = 3_600_000;
    const dayMs = 86_400_000;
    return baseStorage({
        'hrt-plan': JSON.stringify([
            {
                id: 'plan-ev',
                route: Route.injection,
                ester: Ester.EV,
                doseMG: 4,
                extras: {},
                everyDays: 4,
                timesPerDay: 1,
            },
        ]),
        'hrt-events': JSON.stringify([
            {
                id: 'd1',
                route: Route.injection,
                ester: Ester.EV,
                doseMG: 4,
                timeH: (nowMs - 8 * dayMs) / hourMs,
                extras: {},
            },
            {
                id: 'd2',
                route: Route.injection,
                ester: Ester.EV,
                doseMG: 4,
                timeH: (nowMs - 4 * dayMs) / hourMs,
                extras: {},
            },
            {
                id: 'd3',
                route: Route.injection,
                ester: Ester.EV,
                doseMG: 4,
                timeH: (nowMs - 1 * hourMs) / hourMs,
                extras: {},
            },
        ]),
        'hrt-supplies': JSON.stringify([
            {
                id: 'vial-estradiol-secret',
                route: Route.injection,
                ester: Ester.EV,
                pack: { kind: 'bulk' },
                count: 25,
                startedAt: nowMs - dayMs,
            },
        ]),
    });
}

test('Supplies toggles offline Android refill reminders with opaque keys and handles notification taps', async ({
    page,
    context,
}) => {
    await installRefillBridge(context, { notificationsAllowed: true });
    await seedStorage(context, refillFixture(Date.now()));

    await page.goto('/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /General/ }).click();
    await page.getByRole('button', { name: /Supplies/ }).click();
    await expect(page.getByRole('heading', { name: /Supplies/ })).toBeVisible();

    const refillSwitch = page.getByRole('switch', { name: 'Refill reminders' });
    await expect(refillSwitch).toBeVisible();
    await expect(refillSwitch).toHaveAttribute('aria-checked', 'false');
    // Off by default: nothing reaches Android even after a resume refresh until the user opts in.
    await page.evaluate(() => window.__refillHarness?.resume());
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => window.__refillHarness?.syncs.length)).toBe(0);

    await refillSwitch.click();
    await expect(refillSwitch).toHaveAttribute('aria-checked', 'true');

    await expect.poll(async () => page.evaluate(() => window.__refillHarness?.syncs.length ?? 0)).toBeGreaterThan(0);

    const lastSync = await page.evaluate(() => {
        const syncs = window.__refillHarness?.syncs ?? [];
        return syncs[syncs.length - 1];
    });
    expect(lastSync.rules).toHaveLength(1);
    expect(lastSync.rules[0].supplyKey).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(lastSync)).not.toMatch(/estradiol|valerate|vial-estradiol-secret|\bEV\b/i);
    expect(lastSync.text).toEqual({
        title: 'Supply check',
        body: 'One of your tracked supplies may be running low.',
        channel: 'Refill reminders',
    });

    // If Android notifications are later blocked, show the settings shortcut row.
    await page.evaluate(() => {
        window.__refillHarness?.setNotificationsAllowed(false);
        window.__refillHarness?.resume();
    });
    const settingsBtn = page.getByRole('button', { name: 'Open notification settings', exact: true });
    await expect(settingsBtn).toBeVisible();
    await settingsBtn.click();
    await expect.poll(() => page.evaluate(() => window.__refillHarness?.openSettingsCount ?? 0)).toBe(1);

    // Tapping a discreet refill notification from Overview opens Supplies and acknowledges the token.
    await page.evaluate(() => {
        window.__refillHarness?.setNotificationsAllowed(true);
        window.__refillHarness?.resume();
    });
    await page.getByRole('button', { name: 'Overview', exact: true }).click();
    const token = '11111111-2222-4333-8444-555555555555';
    await page.evaluate(t => window.__refillHarness?.triggerOpen(t), token);
    await expect(page.getByRole('heading', { name: /Supplies/ })).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__refillHarness?.acknowledged ?? [])).toContain(token);
});

test('Supplies replays a refill tap that arrived while an editor owned Back, and acknowledges it then', async ({
    page,
    context,
}) => {
    await installRefillBridge(context, { notificationsAllowed: true });
    await seedStorage(context, refillFixture(Date.now()));

    await page.goto('/');
    await page.getByRole('button', { name: 'Quick log dose', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Add dose', exact: true });
    await expect(sheet).toBeVisible();

    // The tap arrives while the sheet owns Back. The current screen stays and the notification waits.
    const token = '11111111-2222-4333-8444-555555555555';
    await page.evaluate(t => window.__refillHarness?.triggerOpen(t), token);
    await expect(sheet).toBeVisible();
    await expect(page.getByRole('heading', { name: /Supplies/ })).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.__refillHarness?.acknowledged ?? [])).toEqual([]);

    // Closing the sheet releases Back, so the deferred tap opens Supplies and is acknowledged.
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /Supplies/ })).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__refillHarness?.acknowledged ?? [])).toContain(token);
});
