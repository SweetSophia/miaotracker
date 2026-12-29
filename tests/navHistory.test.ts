import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NavEntry } from '../src/hooks/navHistory';

async function loadNavHistoryWith(initialState: unknown) {
    vi.resetModules();
    const historyState = { state: initialState };
    const fakeWindow = {
        history: historyState,
        location: { href: 'http://localhost/' },
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        setTimeout: globalThis.setTimeout,
        clearTimeout: globalThis.clearTimeout,
        dispatchEvent: () => true,
    };
    vi.stubGlobal('window', fakeWindow);
    const mod = await import('../src/hooks/navHistory');
    return { mod, historyState };
}

describe('adoptExternalStartupEntry', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('returns null on a fresh load when history.state stays null', async () => {
        const { mod } = await loadNavHistoryWith(null);
        expect(mod.adoptExternalStartupEntry()).toBeNull();
    });

    it('adopts an entry pushed externally after module load', async () => {
        const { mod, historyState } = await loadNavHistoryWith(null);
        const pushed: NavEntry = { hrtNav: 1, view: 'plan', depth: 1 };
        historyState.state = pushed;
        expect(mod.adoptExternalStartupEntry()).toEqual(pushed);
    });

    it('adopts a same-depth external replacement over an initial depth-0 root', async () => {
        const initial: NavEntry = { hrtNav: 1, view: 'home', depth: 0 };
        const { mod, historyState } = await loadNavHistoryWith(initial);
        const replaced: NavEntry = { hrtNav: 1, view: 'settings', depth: 0 };
        historyState.state = replaced;
        expect(mod.adoptExternalStartupEntry()).toEqual(replaced);
    });

    it('returns null when an initial root entry is unchanged', async () => {
        const initial: NavEntry = { hrtNav: 1, view: 'home', depth: 0 };
        const { mod } = await loadNavHistoryWith(initial);
        expect(mod.adoptExternalStartupEntry()).toBeNull();
    });

    it('returns null on a genuine child reload so startup steps back to root', async () => {
        const child: NavEntry = { hrtNav: 1, view: 'plan', depth: 1 };
        const { mod } = await loadNavHistoryWith(child);
        expect(mod.adoptExternalStartupEntry()).toBeNull();
    });

    it('never adopts an overlay entry without a mounted sheet', async () => {
        const { mod, historyState } = await loadNavHistoryWith(null);
        const overlay: NavEntry = { hrtNav: 1, view: 'home', depth: 1, overlay: 'quick-log' };
        historyState.state = overlay;
        expect(mod.adoptExternalStartupEntry()).toBeNull();
    });
});
