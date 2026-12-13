import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { connectAndroidLanguage } from '../../src/application/androidLanguage';
import { RecordController } from '../../src/application/recordController';
import { ApplicationRuntime, createWebRuntime } from '../../src/application/runtime';
import { WebRecordStore } from '../../src/platform/web/recordStore';
import { ANDROID_LOCALES, browserLanguage, preferredLanguage } from '../../src/i18n/preferredLanguage';
import { LANG_CODES } from '../../src/i18n/languages';
import { planCompleteBackup } from '../../src/records';
import { MemoryStorage as MapStorage } from '../memoryStorage';

class MemoryStorage extends MapStorage implements Storage {
    get length() {
        return this.map.size;
    }
    key(i: number) {
        return [...this.map.keys()][i] ?? null;
    }
    clear() {
        this.map.clear();
    }
}

it.each([
    ['fr-FR,ja-JP,de', 'ja'],
    ['es-ES,ar-EG', 'en'],
    ['', 'en'],
    ['zh', 'zh'],
    ['zh-SG', 'zh'],
    ['zh-Hans-HK', 'zh'],
    ['zh-Hant-CN', 'zh-TW'],
    ['zh-HK', 'zh-TW'],
    ['zh-MO', 'zh-TW'],
    ['zh-TW', 'zh-TW'],
    ['zh-CN-u-ca-islamic-tw', 'zh'],
    ['yue-Hant-HK', 'yue'],
    ['yue', 'yue'],
    ['zh-yue-HK', 'yue'],
    ['UK-ua', 'uk'],
])('resolves %s in phone preference order to %s', (tags, expected) => {
    expect(preferredLanguage(tags.split(','))).toBe(expected);
});

it('falls back to a single browser language or English when the locale list is unavailable', () => {
    expect(browserLanguage({ languages: ['ja'], language: 'de' })).toBe('ja');
    expect(browserLanguage({ languages: [], language: 'de' })).toBe('de');
    expect(browserLanguage({})).toBe('en');
});

it('advertises exactly the ten round-trippable app languages to Android', () => {
    const config = readFileSync('android/app/src/main/res/xml/locales_config.xml', 'utf8');
    const tags = Array.from(config.matchAll(/android:name="([^"]+)"/g), match => match[1]);
    expect(tags.sort()).toEqual(Object.values(ANDROID_LOCALES).sort());
    for (const code of LANG_CODES) expect(preferredLanguage([ANDROID_LOCALES[code]])).toBe(code);
});

function phone(appLocales: string | undefined, systemLocales = 'fr,zh-Hant-TW') {
    let changed: () => void;
    const state = { systemLocales, appLocales };
    const port = {
        read: vi.fn(async () => ({ ...state })),
        write: vi.fn(async (value: string) => {
            state.appLocales = value;
            changed();
        }),
        listen: (listener: () => void) => {
            changed = listener;
        },
    };
    return { port, state, refresh: () => changed() };
}

it('follows changes without pinning the resolved language, including before Android 13', async () => {
    for (const overrides of [undefined, '']) {
        const storage = new MemoryStorage();
        const runtime = await createWebRuntime(storage, 'offline');
        const device = phone(overrides);
        await connectAndroidLanguage(runtime, device.port, storage);
        expect(runtime.getState().systemLanguage).toBe('zh-TW');
        device.state.systemLocales = 'yue-HK';
        device.refresh();
        await vi.waitFor(() => expect(runtime.getState().systemLanguage).toBe('yue'));
        expect(storage.getItem('hrt-lang')).toBeNull();
        expect(device.port.write).not.toHaveBeenCalled();
    }
});

it('migrates an explicit upgrade once, then respects an Android reset while closed', async () => {
    const storage = new MemoryStorage();
    storage.setItem('hrt-lang', 'yue');
    const device = phone('');
    await connectAndroidLanguage(await createWebRuntime(storage, 'offline'), device.port, storage);
    expect(device.state.appLocales).toBe('yue-Hant-HK');
    const restarted = await createWebRuntime(storage, 'offline');
    await connectAndroidLanguage(restarted, phone('').port, storage);
    expect(restarted.getState().preferences['hrt-lang']).toBeUndefined();
    expect(restarted.getState().systemLanguage).toBe('zh-TW');
    expect(storage.getItem('hrt-lang')).toBeNull();
});

it('honours an override before first launch, settings changes, restore, and a return to system', async () => {
    const storage = new MemoryStorage();
    const runtime = await createWebRuntime(storage, 'offline');
    const device = phone('zh-CN');
    await connectAndroidLanguage(runtime, device.port, storage);
    expect(runtime.getState().preferences['hrt-lang']).toBe('zh');
    device.state.appLocales = 'de-DE';
    device.refresh();
    await vi.waitFor(() => expect(storage.getItem('hrt-lang')).toBe('de'));
    await runtime.controller.dispatch(context =>
        planCompleteBackup(
            context,
            {
                format: 'oyama-hrt-complete-backup',
                formatVersion: 1,
                createdAt: new Date().toISOString(),
                mode: 'transfem',
                modes: { transfem: {}, transmasc: {} },
                preferences: { 'hrt-lang': 'zh-TW' },
            },
            'merge',
            Date.now(),
        ),
    );
    await vi.waitFor(() => expect(device.state.appLocales).toBe('zh-TW'));
    await runtime.setPreference('hrt-lang', undefined);
    await vi.waitFor(() => expect(device.state.appLocales).toBe(''));
    expect(storage.getItem('hrt-lang')).toBeNull();
    expect(device.port.write.mock.calls).toEqual([['zh-TW'], ['']]);
});

it('keeps a confirmed manual selection across a failed Android write and retries on resume', async () => {
    const storage = new MemoryStorage();
    const runtime = await createWebRuntime(storage, 'offline');
    const device = phone('');
    await connectAndroidLanguage(runtime, device.port, storage);
    device.port.write.mockRejectedValueOnce(new Error('Unavailable'));
    await runtime.setPreference('hrt-lang', 'ja');
    await vi.waitFor(() => expect(device.port.write).toHaveBeenCalledTimes(1));
    expect(storage.getItem('hrt-lang')).toBe('ja');
    device.refresh();
    await vi.waitFor(() => expect(device.state.appLocales).toBe('ja'));
});

it('allows a manual change while an older Android read is outstanding', async () => {
    const storage = new MemoryStorage();
    const runtime = await createWebRuntime(storage, 'offline');
    const device = phone('');
    await connectAndroidLanguage(runtime, device.port, storage);
    let finish!: (value: typeof device.state) => void;
    device.port.read.mockReturnValueOnce(
        new Promise(resolve => {
            finish = resolve;
        }),
    );
    device.refresh();
    await Promise.resolve();
    await runtime.setPreference('hrt-lang', 'ko');
    finish({ appLocales: 'en', systemLocales: 'en-US' });
    await vi.waitFor(() => expect(device.state.appLocales).toBe('ko'));
    expect(storage.getItem('hrt-lang')).toBe('ko');
});

it('a stalled Android call cannot block startup or a later refresh', async () => {
    vi.useFakeTimers();
    try {
        const storage = new MemoryStorage();
        const runtime = await createWebRuntime(storage, 'offline');
        runtime.setSystemLanguage('en');
        const device = phone('');
        device.port.read.mockReturnValueOnce(new Promise(() => {}));
        const ready = vi.fn();
        void connectAndroidLanguage(runtime, device.port, storage).then(ready);
        await vi.advanceTimersByTimeAsync(2000);
        expect(ready).toHaveBeenCalled();
        expect(runtime.getState().systemLanguage).toBe('en');
        device.refresh();
        await vi.advanceTimersByTimeAsync(0);
        expect(runtime.getState().systemLanguage).toBe('zh-TW');
    } finally {
        vi.useRealTimers();
    }
});

it('a stale unsupported OS override does not prevent choosing a supported language', async () => {
    const storage = new MemoryStorage();
    const runtime = await createWebRuntime(storage, 'offline');
    const device = phone('fr-FR', 'es');
    await connectAndroidLanguage(runtime, device.port, storage);
    expect(runtime.getState().systemLanguage).toBe('en');
    await runtime.setPreference('hrt-lang', 'uk');
    await vi.waitFor(() => expect(device.state.appLocales).toBe('uk'));
});

it('respects a new choice after a failed first read instead of importing an older override', async () => {
    const storage = new MemoryStorage();
    const runtime = await createWebRuntime(storage, 'offline');
    const device = phone('de');
    device.port.read.mockRejectedValueOnce(new Error('Unavailable'));
    await connectAndroidLanguage(runtime, device.port, storage);
    await runtime.setPreference('hrt-lang', 'ko');
    await vi.waitFor(() => expect(device.state.appLocales).toBe('ko'));
    expect(storage.getItem('hrt-lang')).toBe('ko');
});

it.each(['on first launch', 'after sync'])('keeps a return to system across a failed write %s', async phase => {
    const storage = new MemoryStorage();
    const runtime = await createWebRuntime(storage, 'offline');
    const device = phone('');
    if (phase === 'on first launch') device.port.read.mockRejectedValueOnce(new Error('Unavailable'));
    await connectAndroidLanguage(runtime, device.port, storage);

    device.state.appLocales = 'de';
    device.port.write.mockRejectedValueOnce(new Error('Unavailable'));
    await runtime.setPreference('hrt-lang', 'ko');
    await vi.waitFor(() => expect(device.port.write).toHaveBeenCalledWith('ko'));
    await runtime.setPreference('hrt-lang', undefined);
    await vi.waitFor(() => expect(device.state.appLocales).toBe(''));
    expect(storage.getItem('hrt-lang')).toBeNull();

    // Once synced, a later change in Android Settings must still win.
    device.state.appLocales = 'ja';
    device.refresh();
    await vi.waitFor(() => expect(storage.getItem('hrt-lang')).toBe('ja'));
});

it.each(['ko', undefined])('recovers the pending choice %s after a restart during a bridge outage', async choice => {
    const storage = new MemoryStorage();
    if (!choice) storage.setItem('hrt-lang', 'ja');
    const runtime = await createWebRuntime(storage, 'offline');
    const offline = phone('de');
    offline.port.read.mockRejectedValue(new Error('Unavailable'));
    await connectAndroidLanguage(runtime, offline.port, storage);
    await runtime.setPreference('hrt-lang', choice);
    await vi.waitFor(() => expect(offline.port.read).toHaveBeenCalledTimes(2));

    const recovered = phone('de');
    await connectAndroidLanguage(await createWebRuntime(storage, 'offline'), recovered.port, storage);
    expect(recovered.state.appLocales).toBe(choice ?? '');
    expect(storage.getItem('hrt-lang')).toBe(choice ?? null);
    await connectAndroidLanguage(await createWebRuntime(storage, 'offline'), phone('tr').port, storage);
    expect(storage.getItem('hrt-lang')).toBe('tr');
});

it('ignores a pending marker that no longer matches the saved language', async () => {
    const storage = new MemoryStorage();
    const runtime = await createWebRuntime(storage, 'offline');
    const offline = phone('de');
    offline.port.read.mockRejectedValue(new Error('Unavailable'));
    await connectAndroidLanguage(runtime, offline.port, storage);
    await runtime.setPreference('hrt-lang', 'ko');
    storage.removeItem('hrt-lang');
    const recovered = phone('de');
    await connectAndroidLanguage(await createWebRuntime(storage, 'offline'), recovered.port, storage);
    expect(storage.getItem('hrt-lang')).toBe('de');
    expect(recovered.port.write).not.toHaveBeenCalled();
});

function deferred<T = void>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => {
        resolve = done;
    });
    return { promise, resolve };
}

async function delayedCommit(storage: MemoryStorage) {
    const store = new WebRecordStore(storage, 'offline');
    const controller = new RecordController(store);
    await controller.activate({ backend: 'offline', owner: 'local', mode: 'transfem' });
    const runtime = new ApplicationRuntime(controller, 'offline', storage, {}, false);
    const started = deferred();
    const release = deferred();
    const commit = store.commit.bind(store);
    vi.spyOn(store, 'commit').mockImplementationOnce(async changes => {
        started.resolve();
        await release.promise;
        return commit(changes);
    });
    return { runtime, started: started.promise, release: release.resolve };
}

it('preserves a manual save matching an older Android read queued behind it', async () => {
    const storage = new MemoryStorage();
    const { runtime, started, release } = await delayedCommit(storage);
    const device = phone('de');
    const read = deferred<typeof device.state>();
    device.port.read.mockReturnValueOnce(read.promise);
    const dispatch = vi.spyOn(runtime.controller, 'dispatch');
    const connected = connectAndroidLanguage(runtime, device.port, storage);
    await vi.waitFor(() => expect(device.port.read).toHaveBeenCalledOnce());
    const captured = { ...device.state };
    device.state.appLocales = 'ja';
    device.refresh();
    const saving = runtime.setPreference('hrt-lang', 'de');
    await started;
    read.resolve(captured);
    await vi.waitFor(() => expect(dispatch).toHaveBeenCalledTimes(2));
    release();
    await Promise.all([saving, connected]);
    await vi.waitFor(() => expect(device.state.appLocales).toBe('de'));
    expect(storage.getItem('hrt-lang')).toBe('de');
});

it.each(['de', undefined])('honours a tap on %s queued behind a matching Android import', async choice => {
    const storage = new MemoryStorage();
    storage.setItem('hrt-lang', 'en');
    const { runtime, started, release } = await delayedCommit(storage);
    const device = phone('en');
    await connectAndroidLanguage(runtime, device.port, storage);
    device.state.appLocales = choice ?? '';
    device.refresh();
    await started;
    device.state.appLocales = 'ja';
    device.refresh();
    const saving = runtime.setPreference('hrt-lang', choice);
    release();
    expect(await saving).toBe(true);
    await vi.waitFor(() => expect(device.state.appLocales).toBe(choice ?? ''));
    expect(storage.getItem('hrt-lang')).toBe(choice ?? null);
});

it.each(['repeat', 'switch back'])(
    'protects a %s queued before a conflicting import across a mode switch',
    async action => {
        const storage = new MemoryStorage();
        storage.setItem('hrt-lang', 'de');
        const { runtime, started, release } = await delayedCommit(storage);
        const device = phone('de');
        await connectAndroidLanguage(runtime, device.port, storage);
        const dispatch = vi.spyOn(runtime.controller, 'dispatch');
        const saves = [];
        if (action === 'switch back') saves.push(runtime.setPreference('hrt-lang', 'ko'));
        saves.push(runtime.setPreference('hrt-lang', 'de'));
        await started;
        device.state.appLocales = 'ja';
        device.refresh();
        await vi.waitFor(() => expect(dispatch).toHaveBeenCalledTimes(saves.length + 1));
        const switched = runtime.controller.activate({ backend: 'offline', owner: 'local', mode: 'transmasc' });
        release();
        await Promise.all([...saves, switched]);
        expect(storage.getItem('hrt-lang')).toBe('de');
        await vi.waitFor(() => expect(device.state.appLocales).toBe('de'));
    },
);

it('accepts a successful Android write across a mode switch before a later Settings change', async () => {
    const storage = new MemoryStorage();
    storage.setItem('hrt-lang', 'en');
    const runtime = await createWebRuntime(storage, 'offline');
    const device = phone('en');
    await connectAndroidLanguage(runtime, device.port, storage);
    const write = deferred();
    device.port.write.mockReturnValueOnce(write.promise);
    await runtime.setPreference('hrt-lang', 'de');
    await vi.waitFor(() => expect(device.port.write).toHaveBeenCalledWith('de'));
    await runtime.controller.activate({ backend: 'offline', owner: 'local', mode: 'transmasc' });
    device.state.appLocales = 'de';
    write.resolve();
    device.state.appLocales = 'ja';
    device.refresh();
    await vi.waitFor(() => expect(storage.getItem('hrt-lang')).toBe('ja'));
    expect(device.port.write).toHaveBeenCalledTimes(1);
});

it('updates the system language on the retry screen and defers Android imports until recovery', async () => {
    const storage = new MemoryStorage();
    const runtime = await createWebRuntime(storage, 'offline');
    const device = phone('', 'en');
    await connectAndroidLanguage(runtime, device.port, storage);
    const scope = { backend: 'offline', owner: 'local', mode: 'transmasc' } as const;
    vi.spyOn(storage, 'getItem').mockImplementationOnce(() => {
        throw new Error('Unavailable');
    });
    await expect(runtime.controller.activate(scope)).rejects.toThrow('Unavailable');
    device.state.systemLocales = 'de';
    device.state.appLocales = 'ja';
    device.refresh();
    await vi.waitFor(() => expect(runtime.getState().systemLanguage).toBe('de'));
    expect(storage.getItem('hrt-lang')).toBeNull();
    await runtime.controller.activate(scope);
    await vi.waitFor(() => expect(storage.getItem('hrt-lang')).toBe('ja'));
    expect(device.port.write).not.toHaveBeenCalled();
});

it('rechecks an Android change signalled while the new mode is loading', async () => {
    const storage = new MemoryStorage();
    storage.setItem('hrt-lang', 'de');
    const { runtime, started, release } = await delayedCommit(storage);
    const device = phone('de');
    await connectAndroidLanguage(runtime, device.port, storage);
    const theme = runtime.setPreference('app-theme', 'dark');
    await started;
    const switched = runtime.controller.activate({ backend: 'offline', owner: 'local', mode: 'transmasc' });
    device.state.appLocales = 'ja';
    device.refresh();
    await new Promise(resolve => setTimeout(resolve, 0));
    release();
    await Promise.all([theme, switched]);
    await vi.waitFor(() => expect(storage.getItem('hrt-lang')).toBe('ja'));
    expect(device.port.write).not.toHaveBeenCalled();
});

it('retains a matching tap when a mode switch delays publication of the import', async () => {
    const storage = new MemoryStorage();
    const { runtime, started, release } = await delayedCommit(storage);
    const device = phone('de');
    const connected = connectAndroidLanguage(runtime, device.port, storage);
    await started;
    device.state.appLocales = 'ja';
    const saving = runtime.setPreference('hrt-lang', 'de');
    const switched = runtime.controller.activate({ backend: 'offline', owner: 'local', mode: 'transmasc' });
    release();
    await Promise.all([connected, saving, switched]);
    await vi.waitFor(() => expect(device.state.appLocales).toBe('de'));
    expect(storage.getItem('hrt-lang')).toBe('de');
});

it('does not turn a rejected tap into a pending override', async () => {
    const storage = new MemoryStorage();
    const runtime = await createWebRuntime(storage, 'offline');
    const device = phone('de');
    await connectAndroidLanguage(runtime, device.port, storage);
    vi.spyOn(runtime.controller, 'dispatch').mockRejectedValueOnce(new Error('Unavailable'));
    expect(await runtime.setPreference('hrt-lang', 'de')).toBe(false);
    device.state.appLocales = 'ja';
    device.refresh();
    await vi.waitFor(() => expect(storage.getItem('hrt-lang')).toBe('ja'));
    expect(device.port.write).not.toHaveBeenCalled();
});

it('discards a matching Android read that started before the user repeated a choice', async () => {
    const storage = new MemoryStorage();
    storage.setItem('hrt-lang', 'de');
    const runtime = await createWebRuntime(storage, 'offline');
    const device = phone('de');
    await connectAndroidLanguage(runtime, device.port, storage);
    const read = deferred<typeof device.state>();
    device.port.read.mockReturnValueOnce(read.promise);
    device.refresh();
    await vi.waitFor(() => expect(device.port.read).toHaveBeenCalledTimes(2));
    const stale = { ...device.state };
    device.state.appLocales = 'ja';
    await runtime.setPreference('hrt-lang', 'de');
    read.resolve(stale);
    await vi.waitFor(() => expect(device.state.appLocales).toBe('de'));
});

it.each([false, true])('recognizes an import across a mode switch (queued theme change: %s)', async changeTheme => {
    const storage = new MemoryStorage();
    const { runtime, started, release } = await delayedCommit(storage);
    const device = phone('de');
    const connected = connectAndroidLanguage(runtime, device.port, storage);
    await started;
    const theme = changeTheme && runtime.setPreference('app-theme', 'dark');
    const switched = runtime.controller.activate({ backend: 'offline', owner: 'local', mode: 'transmasc' });
    device.port.read.mockRejectedValue(new Error('Unavailable'));
    release();
    await Promise.all([connected, switched, theme]);
    expect(runtime.getState().preferences['hrt-lang']).toBe('de');

    const recovered = phone('ja');
    await connectAndroidLanguage(await createWebRuntime(storage, 'offline'), recovered.port, storage);
    expect(storage.getItem('hrt-lang')).toBe('ja');
    expect(recovered.port.write).not.toHaveBeenCalled();
});

it('checkpoints an Android import directly without marking it as a pending local edit', async () => {
    const checkpoint = new MemoryStorage();
    const save = vi.spyOn(checkpoint, 'setItem');
    await connectAndroidLanguage(await createWebRuntime(new MemoryStorage(), 'offline'), phone('de').port, checkpoint);
    expect(save.mock.calls.map(([, value]) => value)).toEqual(['de']);
});

it('does not let an older write clear a newer pending reset before restart', async () => {
    const storage = new MemoryStorage();
    const runtime = await createWebRuntime(storage, 'offline');
    const device = phone('');
    await connectAndroidLanguage(runtime, device.port, storage);
    let finish!: () => void;
    device.port.write.mockImplementationOnce(() => new Promise(resolve => (finish = resolve)));
    await runtime.setPreference('hrt-lang', 'ko');
    await vi.waitFor(() => expect(device.port.write).toHaveBeenCalledWith('ko'));
    device.port.read.mockRejectedValue(new Error('Unavailable'));
    await runtime.setPreference('hrt-lang', undefined);
    finish();
    await vi.waitFor(() => expect(device.port.read).toHaveBeenCalledTimes(3));

    const recovered = phone('ko');
    await connectAndroidLanguage(await createWebRuntime(storage, 'offline'), recovered.port, storage);
    expect(recovered.state.appLocales).toBe('');
});

it('retries a failed checkpoint save on resume so a later Android reset survives restart', async () => {
    const storage = new MemoryStorage();
    storage.setItem('hrt-lang', 'de');
    const device = phone('de');
    const checkpoint = new MemoryStorage();
    const save = vi.spyOn(checkpoint, 'setItem').mockImplementationOnce(() => {
        throw new Error('Storage full');
    });
    await connectAndroidLanguage(await createWebRuntime(storage, 'offline'), device.port, checkpoint);
    device.refresh();
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));

    const reset = phone('');
    await connectAndroidLanguage(await createWebRuntime(storage, 'offline'), reset.port, checkpoint);
    expect(storage.getItem('hrt-lang')).toBeNull();
    expect(reset.port.write).not.toHaveBeenCalled();
});

it('keeps the in-memory checkpoint and identifies a failed device save', async () => {
    const storage = new MemoryStorage();
    storage.setItem('hrt-lang', 'ko');
    const runtime = await createWebRuntime(storage, 'offline');
    const device = phone('ko');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
        await connectAndroidLanguage(runtime, device.port, {
            getItem: () => null,
            setItem() {
                throw new Error('Storage full');
            },
        });
        expect(warn).toHaveBeenCalledWith('Unable to save the Android language checkpoint');
        device.state.appLocales = '';
        device.refresh();
        await vi.waitFor(() => expect(storage.getItem('hrt-lang')).toBeNull());
        expect(device.port.write).not.toHaveBeenCalled();
    } finally {
        warn.mockRestore();
    }
});

it('keeps the language picker available when the device checkpoint cannot be read', async () => {
    const runtime = await createWebRuntime(new MemoryStorage(), 'offline');
    const device = phone('');
    await connectAndroidLanguage(runtime, device.port, {
        getItem() {
            throw new Error('Unavailable');
        },
        setItem: vi.fn(),
    });
    expect(runtime.getState().systemLanguage).toBe('zh-TW');
});
