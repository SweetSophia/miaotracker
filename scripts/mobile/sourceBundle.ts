// SPDX-License-Identifier: MPL-2.0

import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

// Review each addition for provenance. Never copy a source directory wholesale into a public build.
export const coveredFiles = ['scripts/mobile/sourceBundle.ts', 'tests/mobile/sourceBundle.test.ts'] as const;
export const sourceRoot = 'licenses/source/';
export const mplHeader = '// SPDX-License-Identifier: MPL-2.0';

export function emitCoveredSource(emit: (name: string, content: Buffer) => void) {
    emit('licenses/MPL-2.0.txt', readFileSync('LICENSES/MPL-2.0.txt'));
    emit('licenses/SOURCE.txt', readFileSync('mobile/SOURCE.txt'));
    for (const file of coveredFiles) {
        const bytes = readFileSync(file);
        if (bytes.toString('utf8').split(/\r?\n/, 1)[0] !== mplHeader) throw new Error('Review MPL scope for ' + file);
        emit(sourceRoot + file + '.txt', bytes);
    }
}

export const mobileSourceBundle = (): Plugin => ({
    name: 'hrt:mobile-source',
    apply: 'build',
    generateBundle() {
        emitCoveredSource((fileName, source) => this.emitFile({ type: 'asset', fileName, source }));
    },
});
