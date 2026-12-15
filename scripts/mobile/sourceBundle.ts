// SPDX-License-Identifier: MPL-2.0

import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

import { coveredFiles, licenseRoot, sourceDocument } from '../../src/data/coveredFiles.ts';
export const mplHeader = '// SPDX-License-Identifier: MPL-2.0';

export function emitCoveredSource(emit: (name: string, content: Buffer) => void) {
    emit(licenseRoot + 'MPL-2.0.txt', readFileSync('LICENSES/MPL-2.0.txt'));
    emit(licenseRoot + 'SOURCE.txt', readFileSync('mobile/SOURCE.txt'));
    for (const file of coveredFiles) {
        const bytes = readFileSync(file);
        if (bytes.toString('utf8').split(/\r?\n/, 1)[0] !== mplHeader) throw new Error('Review MPL scope for ' + file);
        emit(licenseRoot + sourceDocument(file), bytes);
    }
}

export const mobileSourceBundle = (): Plugin => ({
    name: 'hrt:mobile-source',
    apply: 'build',
    generateBundle() {
        // Capacitor serves only public assets to the UI. Keep the original native notices in place.
        const nativeNotices = [
            'LICENSE',
            'mobile/android-libraries.txt',
            'android/app/src/offlineBeta/assets/licenses/UPDATE-CLIENT-NOTICE.txt',
            ...[
                'NOTICE.txt',
                'SQLCIPHER_COMMUNITY_EDITION_LICENSE.txt',
                'LibTomCrypt-LICENSE.txt',
                'Apache-2.0.txt',
            ].map(name => 'android/native-storage/src/main/assets/licenses/' + name),
        ];
        for (const file of nativeNotices) {
            const name = file === 'LICENSE' ? 'MIT.txt' : file.split('/').pop();
            this.emitFile({ type: 'asset', fileName: licenseRoot + name, source: readFileSync(file) });
        }
        emitCoveredSource((fileName, source) => this.emitFile({ type: 'asset', fileName, source }));
    },
});
