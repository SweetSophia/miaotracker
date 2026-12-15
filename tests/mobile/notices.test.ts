import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { noticePath, renderNotices, runtimeNotices } from '../../scripts/mobile/notices';

const installed = (file: string) => readFileSync('node_modules/' + file, 'utf8').trim();
const microsoftHelpers = ['html2canvas@1.4.1', 'jspdf-autotable@5.0.9', 'svg-pathdata@6.0.3'];
const embedded = [
    ...microsoftHelpers,
    'mermaid@12.4.1',
    'qrcode.react@4.2.0',
    'jspdf@4.2.1',
    'cytoscape@3.34.4',
    'normalize-wheel@1.0.1',
    'dompurify@3.5.1',
];

// Inspect the whole supplier notice within its own section. A shared MIT paragraph
// or another package's attribution elsewhere in the APK cannot satisfy this check.
function checkEmbedded(id: string, section: string) {
    if (microsoftHelpers.includes(id)) {
        const parts = section.split('\n\nMicrosoft TypeScript helpers\n\n');
        expect(parts).toHaveLength(2);
        // All three supplier banners have the same complete text after removing
        // comment borders, line indentation and CRLF differences.
        const notice = parts[1].trim();
        expect(notice).toContain('Copyright (c) Microsoft Corporation.');
        expect(createHash('sha256').update(notice).digest('hex')).toBe(
            '0e8d2550baea17eb3072c4f919b36fbf9852bb49dba948549872e713863c0834',
        );
    } else if (id.startsWith('mermaid@')) {
        expect(section).toContain(installed('mermaid/THIRD_PARTY_NOTICES'));
    } else if (id.startsWith('qrcode.react@')) {
        const license = readFileSync('mobile/notices/qrcodegen-LICENSE.txt', 'utf8').replaceAll('\r\n', '\n');
        expect(createHash('sha256').update(license).digest('hex')).toBe(
            'ba5a977288ff7463c51ea0cc5bf5a34372707985655c1ccc054f2a0caa3d9bff',
        );
        expect(section).toContain(license.trim());
    } else if (id.startsWith('normalize-wheel@')) {
        const event = installed('normalize-wheel/src/isEventSupported.js');
        const header = event.slice(0, event.indexOf('*/') + 2);
        expect(header).toContain('Copyright 2013-2015, Facebook, Inc.');
        expect(header).toContain('BSD-style license');
        expect(header).toContain('PATENTS');
        const mit = installed('@babel/runtime/LICENSE');
        const grant = mit.indexOf('Permission is hereby granted');
        expect(grant).toBeGreaterThanOrEqual(0);
        // Check the headings and their contents together. Finding the grant
        // somewhere else in the same package would misattribute it to Facebook.
        expect(section).toContain(
            [
                'Facebook code in normalize-wheel (BSD-3-Clause)',
                'Copyright 2004-present Facebook. All Rights Reserved.',
                header,
                'The normalize-wheel 1.0.1 npm package omits the PATENTS file mentioned above.',
                'Code borrowed from Modernizr in src/isEventSupported.js',
                'Modernizr 3.0.0pre (Custom Build) | MIT',
                mit.slice(grant),
            ].join('\n\n'),
        );
    } else if (id.startsWith('dompurify@')) {
        const banner = installed('dompurify/dist/purify.es.mjs')
            .split('\n')
            .find(line => line.startsWith('/*! regenerator-runtime'));
        expect(banner).toContain('Copyright (c) 2014-present, Facebook, Inc.');
        expect(section).toContain(banner!.trim());
        expect(section).toContain(installed('@babel/helpers/LICENSE'));
    } else if (id.startsWith('jspdf@') || id.startsWith('cytoscape@')) {
        const pdf = id.startsWith('jspdf@');
        const source = installed(pdf ? 'jspdf/dist/jspdf.es.min.js' : 'cytoscape/dist/cytoscape.esm.mjs');
        const comments = source.match(/\/\*[^]*?\*\//g) ?? [];
        const notices = comments.filter(c => (pdf ? c.includes('@license') : c.startsWith('/*!')));
        expect(notices).toHaveLength(pdf ? 22 : 4);
        for (const notice of notices) expect(section).toContain(notice);
    } else {
        throw new Error('Missing notice expectations for ' + id);
    }
}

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

    it.each(embedded)('keeps the complete embedded notices for %s', id => {
        const [name, version] = id.split('@');
        checkEmbedded(id, renderNotices([{ name, version, text: 'Primary license' }], new Set([id])));
    });

    it.each(embedded)('requires another embedded notice review when upgrading %s', id => {
        const [name, version] = id.split('@');
        expect(() => renderNotices([{ ...entry, name }], new Set([name + '@1']))).toThrow(
            `Review embedded notices for ${name}@1 (expected ${version})`,
        );
    });

    it('reviews new virtual runtime dependencies even when Vite omits them from its manifest', () => {
        expect(() => runtimeNotices(['\0@oxc-project+runtime@0.161.0/helpers/esm/typeof.js'])).toThrow(/review/i);
        expect(() => runtimeNotices(['\0vite/new-runtime.js'])).toThrow(/review/i);
    });

    it('counts included helpers once and ignores ordinary module paths', () => {
        const entries = runtimeNotices([
            'src/App.tsx',
            '\0vite/modulepreload-polyfill.js',
            '\0vite/preload-helper.js',
            '\0rolldown/runtime.js',
            ...['typeof', 'toPrimitive', 'toPropertyKey', 'defineProperty'].map(
                helper => `\0@oxc-project+runtime@0.160.0/helpers/esm/${helper}.js`,
            ),
        ]);
        expect(entries.map(entry => entry.name)).toEqual(['vite', 'rolldown', '@oxc-project/runtime']);
        expect(entries[0].text).toContain('VoidZero Inc. and Vite contributors');
        expect(entries[1].text).toContain('rollup/rollup');
        expect(entries[1].text).toContain('Evan Wallace');
    });

    it('uses the MIT text verified against the Oxc package for its Babel-derived helpers', () => {
        const [oxc] = runtimeNotices(['\0@oxc-project+runtime@0.160.0/helpers/esm/typeof.js']);
        // SHA-256 of package/LICENSE in the npm tarball, without the final newline.
        expect(createHash('sha256').update(oxc.text!).digest('hex')).toBe(
            '8f08c824b2bb54eda2b6ee6053d2eeed46877b3b7b2ef3f60fc2b9fa580f54b2',
        );
    });
});

// Exercise the actual Gradle output, separately from the ordinary Node unit suite.
const apk = process.env.HRT_NOTICE_APK;
describe.runIf(apk)('packaged Android notices', () => {
    const unpack = (file: string) => execFileSync('unzip', ['-p', apk!, file], { maxBuffer: 8 * 1024 * 1024 });
    it('keeps embedded and generated code notices with their suppliers in the shipped document', () => {
        const text = unpack('assets/public/' + noticePath).toString();
        const sections = text.split(/^(?=(?:@[\w.-]+\/)?[\w.-]+@\d)/m);
        const section = (id: string) => {
            const block = sections.find(s => s.startsWith(id + '\n'));
            if (!block) throw new Error('Missing APK section for ' + id);
            return block;
        };
        for (const id of embedded) checkEmbedded(id, section(id));
        expect(section('vite@8.4.1')).toContain(
            installed('vite/LICENSE.md').split('# Licenses of bundled dependencies')[0].trim(),
        );
        const rolldown = section('rolldown@1.3.4');
        expect(rolldown).toContain(installed('rolldown/LICENSE'));
        const notices = installed('rolldown/THIRD-PARTY-LICENSE').split(/\r?\n---\r?\n/);
        for (const credit of ['rollup/rollup', 'Copyright (c) 2020 Evan Wallace']) {
            const matches = notices.filter(notice => notice.includes(credit));
            expect(matches).toHaveLength(1);
            expect(rolldown).toContain(matches[0].trim());
        }
        expect(section('@oxc-project/runtime@0.160.0')).toContain(installed('@babel/runtime/LICENSE'));
    });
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
