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

function supplement(entry: Entry): string {
    switch (entry.name) {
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

// Vite collects the main bundle only. Revisit collection if a worker starts importing dependencies.
export const checkWorkerNotices = (): Plugin => ({
    name: 'hrt:worker-notices',
    generateBundle(_, bundle) {
        for (const chunk of Object.values(bundle)) {
            if (chunk.type !== 'chunk') continue;
            const dependency = chunk.moduleIds.find(id => /[/\\]node_modules[/\\]/.test(id));
            if (dependency) throw new Error('Review mobile worker dependency notices for ' + dependency);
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
