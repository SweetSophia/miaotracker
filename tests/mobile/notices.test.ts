import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { noticePath, renderNotices } from '../../scripts/mobile/notices';

describe('mobile dependency notices', () => {
    const entry = { name: 'example', version: '1', text: 'Example copyright' };
    const reviewed = new Set(['example@1']);
    it('requires a one-to-one match including nested versions', () => {
        const second = { ...entry, version: '2', text: 'Other copyright' };
        expect(renderNotices([entry, second], new Set(['example@1', 'example@2']))).toContain(
            'example@2\n\nOther copyright',
        );
        expect(() => renderNotices([second], reviewed)).toThrow('example@2');
        expect(() => renderNotices([entry, entry], reviewed)).toThrow('example@1');
        expect(() => renderNotices([entry], new Set(['example@1', 'missing@1']))).toThrow('missing@1');
    });

    it('rejects absent and empty license texts', () => {
        expect(() => renderNotices([], reviewed)).toThrow('Empty');
        for (const text of [undefined, '  '])
            expect(() => renderNotices([{ ...entry, text }], reviewed)).toThrow('Missing license text');
    });

    it('requires matching ELK source links after an upgrade', () => {
        expect(() => renderNotices([{ ...entry, name: 'elkjs' }], new Set(['elkjs@1']))).toThrow('source links');
    });
});

// Exercise the actual Gradle output, separately from the ordinary Node unit suite.
const apk = process.env.HRT_NOTICE_APK;
describe.runIf(apk)('packaged Android notices', () => {
    const unpack = (file: string) => execFileSync('unzip', ['-p', apk!, file], { maxBuffer: 8 * 1024 * 1024 });
    it('packages the reviewed versions, complete license texts and supplemental notices', () => {
        const bytes = unpack('assets/public/' + noticePath);
        expect(bytes.equals(readFileSync('dist-mobile-offline-beta/' + noticePath))).toBe(true);
        const text = bytes.toString();
        const lines = new Set(text.split(/\r?\n/));
        for (const id of readFileSync('mobile/reviewed-packages.txt', 'utf8').trim().split(/\r?\n/))
            expect(lines.has(id), id).toBe(true);
        for (const file of [
            'react/LICENSE',
            '@capacitor/core/LICENSE',
            '@capacitor/android/LICENSE',
            '@capacitor/app/LICENSE',
            'es-toolkit/NOTICE',
            'elkjs/LICENSE.md',
            'khroma/license',
        ])
            expect(text.includes(readFileSync('node_modules/' + file, 'utf8').trim()), file).toBe(true);
        for (const marker of [
            'Jean-loup Gailly',
            'Kiel University',
            'https://github.com/kieler/elkjs/tree/0.12.1',
            'https://github.com/eclipse-elk/elk/tree/v0.12.1',
        ])
            expect(text.includes(marker), marker).toBe(true);
    });

    it('keeps existing notices and the native dependency inventory intact', () => {
        const matches = (file: string, asset: string) =>
            expect(unpack(asset).equals(readFileSync(file)), file).toBe(true);
        matches('LICENSE', 'assets/licenses/LICENSE');
        matches('mobile/android-libraries.txt', 'assets/licenses/android-libraries.txt');
        for (const [dir, prefix] of [
            ['android/native-storage/src/main/assets/licenses', 'assets/licenses'],
            ['android/app/src/offlineBeta/assets/licenses', 'assets/licenses'],
            ['public/licenses', 'assets/public/licenses'],
        ])
            for (const file of readdirSync(dir)) matches(dir + '/' + file, prefix + '/' + file);
        expect(unpack('okhttp3/internal/publicsuffix/NOTICE').toString()).toContain('publicsuffix.org');
    });
});
