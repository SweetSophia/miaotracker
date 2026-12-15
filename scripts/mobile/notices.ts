import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

export const licenseManifest = 'licenses/bundled.json';
export const noticePath = 'licenses/DEPENDENCIES.txt';

interface Entry {
    name: string;
    version: string;
    text?: string;
}

const read = (file: string) => readFileSync('node_modules/' + file, 'utf8').trim();

// These packages embed other projects outside their root license. A version
// change needs a separate review even after updating reviewed-packages.txt.
function reviewedNotice(entry: Entry, version: string, text: string, credits: string[]): string {
    const context = `Review embedded notices for ${entry.name}@${entry.version}`;
    if (entry.version !== version) throw new Error(`${context} (expected ${version})`);
    const missing = credits.filter(credit => !text.includes(credit));
    if (missing.length) throw new Error(`${context} (missing ${missing.join(', ')})`);
    return text;
}

function microsoftHelperNotice(entry: Entry, version: string, file: string): string {
    // html2canvas indents the banner, and jspdf-autotable uses a plain block comment.
    const banners = read(entry.name + '/' + file)
        .match(/\/\*[^]*?\*\//g)
        ?.filter(block => block.includes('Copyright (c) Microsoft Corporation.'));
    if (banners?.length !== 1) throw new Error('Review Microsoft helper notices for ' + entry.name);
    const notice = banners[0]
        .split(/\r?\n/)
        .slice(1, -1)
        .map(line => line.trim())
        .join('\n');
    return reviewedNotice(entry, version, 'Microsoft TypeScript helpers\n\n' + notice, [
        'Copyright (c) Microsoft Corporation.',
        'purpose with or without fee is hereby granted.',
        'PERFORMANCE OF THIS SOFTWARE.',
    ]);
}

function supplement(entry: Entry): string {
    switch (entry.name) {
        case 'html2canvas':
            return microsoftHelperNotice(entry, '1.4.1', 'dist/html2canvas.js');
        case 'jspdf-autotable':
            return microsoftHelperNotice(entry, '5.0.9', 'dist/jspdf.plugin.autotable.mjs');
        case 'svg-pathdata':
            return microsoftHelperNotice(entry, '6.0.3', 'lib/SVGPathData.module.js');
        case 'mermaid':
            return reviewedNotice(entry, '12.4.1', read('mermaid/THIRD_PARTY_NOTICES'), ['Pele', 'kepano']);
        case 'qrcode.react':
            // npm omits src/third-party/qrcodegen/LICENSE from the v4.2.0 tag.
            return reviewedNotice(entry, '4.2.0', readFileSync('mobile/notices/qrcodegen-LICENSE.txt', 'utf8').trim(), [
                'Project Nayuki',
                'Permission is hereby granted',
            ]);
        case 'jspdf': {
            const blocks = read('jspdf/dist/jspdf.es.min.js')
                .match(/\/\*\*[^]*?\*\//g)
                ?.filter(block => block.includes('@license'));
            if (blocks?.length !== 22) throw new Error('Review embedded jspdf license blocks');
            return reviewedNotice(entry, '4.2.1', [...new Set(blocks)].join('\n\n'), [
                'Dean McNamee',
                'Adobe Systems Incorporated',
            ]);
        }
        case 'cytoscape': {
            const blocks = read('cytoscape/dist/cytoscape.esm.mjs').match(/\/\*![^]*?\*\//g);
            if (blocks?.length !== 4) throw new Error('Review embedded cytoscape license blocks');
            return reviewedNotice(entry, '3.34.4', blocks.join('\n\n'), [
                'Ralf S. Engelschall',
                'jQuery events',
                'Gaetan Renaudeau',
                'Koen Bok',
            ]);
        }
        case 'normalize-wheel': {
            const event = read('normalize-wheel/src/isEventSupported.js');
            const agent = read('normalize-wheel/src/UserAgent_DEPRECATED.js');
            const notices = [
                'Facebook code in normalize-wheel (BSD-3-Clause)',
                agent.match(/Copyright [^\r\n]+/)?.[0],
                event.match(/^\/\*\*[^]*?\*\//)?.[0],
                'The normalize-wheel 1.0.1 npm package omits the PATENTS file mentioned above.',
                'Code borrowed from Modernizr in src/isEventSupported.js',
                event.match(/Modernizr [^\r\n]+/)?.[0],
                // The Modernizr header names MIT. Supply the complete grant
                // without attributing this code to MiaoTracker or Oyama.
                read('@babel/runtime/LICENSE').match(/Permission is hereby granted[^]*/)?.[0],
            ];
            return reviewedNotice(entry, '1.0.1', notices.join('\n\n'), [
                'Copyright 2004-present Facebook. All Rights Reserved.',
                '2013-2015, Facebook',
                'BSD-style license',
                'PATENTS file in the same directory',
                'Modernizr 3.0.0pre (Custom Build) | MIT',
                'Permission is hereby granted',
            ]);
        }
        case 'dompurify': {
            const credit = read('dompurify/dist/purify.es.mjs').match(/\/\*! regenerator-runtime[^]*?\*\//)?.[0];
            // Only the helpers license includes the Facebook regenerator copyright.
            const helpers = read('@babel/helpers/LICENSE');
            return reviewedNotice(entry, '3.5.1', [credit, helpers].join('\n\n'), [
                'regenerator-runtime -- Copyright',
                'Facebook, Inc. (ONLY ./src/helpers/regenerator* files)',
                'Permission is hereby granted',
            ]);
        }
        case 'es-toolkit': {
            const notice = read('es-toolkit/NOTICE');
            if (!notice.includes('OpenJS Foundation')) throw new Error('Missing es-toolkit attribution');
            return notice;
        }
        case 'elkjs': {
            if (entry.version !== '0.12.1') throw new Error('Review elkjs and ELK source links for ' + entry.version);
            const headers = read('elkjs/lib/elk.bundled.js')
                .match(/\/\*[^]*?\*\//g)
                ?.filter(
                    block => block.includes('Kiel University') && block.includes('SPDX-License-Identifier: EPL-2.0'),
                );
            if (headers?.length !== 2) throw new Error('Missing elkjs copyright notices');
            return [
                ...headers,
                'Distributed under EPL-2.0. Source for elkjs and Eclipse Layout Kernel:',
                'https://github.com/kieler/elkjs/tree/0.12.1',
                'https://github.com/eclipse-elk/elk/tree/v0.12.1',
            ].join('\n');
        }
        case 'pako': {
            const header = read('pako/dist/pako.esm.mjs').split(/\r?\n\r?\n/, 1)[0];
            if (!header.includes('Jean-loup Gailly') || !header.includes('any source distribution.'))
                throw new Error('Missing pako Zlib notice');
            return header;
        }
        default:
            return '';
    }
}

export function renderNotices(entries: Entry[], reviewed: ReadonlySet<string>): string {
    if (!entries.length) throw new Error('Empty mobile license manifest');
    const pending = new Set(reviewed);
    const blocks = entries.map(entry => {
        const id = entry.name + '@' + entry.version;
        if (!entry.text?.trim()) throw new Error('Missing license text for ' + id);
        if (!pending.delete(id)) throw new Error('Review mobile notices for ' + id);
        return [id, entry.text, supplement(entry)].filter(Boolean).join('\n\n');
    });
    if (pending.size) throw new Error('Missing reviewed packages in mobile build: ' + [...pending].join(', '));
    return blocks.join('\n\n') + '\n';
}

// Vite's license manifest skips virtual modules. Check the actual emitted
// helpers so a new runtime or helper prompts review instead of disappearing.
export function runtimeNotices(moduleIds: string[]): Entry[] {
    const pending = new Set(moduleIds.filter(id => id.startsWith('\0')).map(id => id.slice(1)));
    const entries: Entry[] = [];
    const take = (ids: string[]) => {
        const before = pending.size;
        for (const id of ids) pending.delete(id);
        return pending.size < before;
    };
    if (take(['vite/modulepreload-polyfill.js', 'vite/preload-helper.js'])) {
        const [core, bundled] = read('vite/LICENSE.md').split('# Licenses of bundled dependencies');
        if (!bundled || !core.includes('VoidZero Inc.')) throw new Error('Review Vite runtime license');
        entries.push({ name: 'vite', version: JSON.parse(read('vite/package.json')).version, text: core.trim() });
    }
    if (take(['rolldown/runtime.js'])) {
        const version = JSON.parse(read('rolldown/package.json')).version;
        // Only Rollup and esbuild contribute to the emitted runtime. Review
        // the entire supplier file again if any of its 14 sections changes.
        const notices = read('rolldown/THIRD-PARTY-LICENSE');
        const digest = createHash('sha256').update(notices.replaceAll('\r\n', '\n')).digest('hex');
        if (version !== '1.3.4' || digest !== 'c939604246b441e396d41829846446390e5d4ef031cf17139b4953d6151e23c2')
            throw new Error('Review Rolldown runtime licenses for rolldown@' + version);
        const [rollup, esbuild] = notices.split(/\r?\n---\r?\n/);
        entries.push({
            name: 'rolldown',
            version,
            text: [read('rolldown/LICENSE'), rollup.trim(), esbuild.trim()].join('\n\n'),
        });
    }
    const oxc = '0.160.0';
    const helpers = ['typeof', 'toPrimitive', 'toPropertyKey', 'defineProperty'];
    if (take(helpers.map(helper => `@oxc-project+runtime@${oxc}/helpers/esm/${helper}.js`))) {
        // These four Oxc helpers come from Babel. The installed license is
        // byte-identical to the LICENSE in @oxc-project/runtime@0.160.0.
        entries.push({ name: '@oxc-project/runtime', version: oxc, text: read('@babel/runtime/LICENSE') });
    }
    if (pending.size) throw new Error('Review mobile runtime notices for ' + [...pending].join(', '));
    return entries;
}

// Vite collects the main bundle only. Revisit collection if a worker starts importing dependencies.
export const checkWorkerNotices = (): Plugin => ({
    name: 'hrt:worker-notices',
    generateBundle(_, bundle) {
        for (const chunk of Object.values(bundle)) {
            if (chunk.type !== 'chunk') continue;
            const dependency = chunk.moduleIds.find(id => id.startsWith('\0') || /[/\\]node_modules[/\\]/.test(id));
            if (dependency)
                throw new Error('Review mobile worker dependency notices for ' + dependency.replace(/^\0/, ''));
        }
    },
});

export const mobileNotices = (probe: boolean): Plugin => ({
    name: 'hrt:mobile-notices',
    apply: 'build',
    generateBundle: {
        order: 'post',
        handler(_, bundle) {
            const asset = bundle[licenseManifest];
            if (asset?.type !== 'asset' || typeof asset.source !== 'string')
                throw new Error('Missing Vite mobile license manifest');
            const entries: Entry[] = JSON.parse(asset.source);
            const moduleIds = Object.values(bundle).flatMap(chunk => (chunk.type === 'chunk' ? chunk.moduleIds : []));
            entries.push(...runtimeNotices(moduleIds));
            // The native Capacitor library has no JavaScript module in Vite's output.
            entries.push({
                name: '@capacitor/android',
                version: JSON.parse(read('@capacitor/android/package.json')).version,
                text: read('@capacitor/android/LICENSE'),
            });
            const reviewed = new Set(readFileSync('mobile/reviewed-packages.txt', 'utf8').trim().split(/\r?\n/));
            if (probe) reviewed.add('@capacitor-community/sqlite@8.1.1');
            const source = renderNotices(entries, reviewed);
            this.emitFile({ type: 'asset', fileName: noticePath, source });
            delete bundle[licenseManifest];
        },
    },
});
