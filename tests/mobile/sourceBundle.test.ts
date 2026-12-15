// SPDX-License-Identifier: MPL-2.0

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { emitCoveredSource, mplHeader } from '../../scripts/mobile/sourceBundle';
import {
    apkLicenseRoot,
    coveredFiles,
    sourceDirectory,
    sourceDocument,
    sourceLabel,
} from '../../src/data/coveredFiles';

it('lists every project file with the MPL header and includes the unmodified license', () => {
    const files = execFileSync('git', ['ls-files', '-z', '--', '*.java', '*.kt', '*.ts', '*.tsx', '*.js', '*.mjs'], {
        encoding: 'utf8',
    })
        .split('\0')
        .filter(Boolean);
    const marked = files.filter(path => readFileSync(path, 'utf8').split(/\r?\n/, 1)[0] === mplHeader);
    expect(marked.sort()).toEqual([...coveredFiles].sort());
    expect(createHash('sha256').update(readFileSync('LICENSES/MPL-2.0.txt')).digest('hex')).toBe(
        '1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5',
    );
});

it('keeps every source label in the Android picker unambiguous', () => {
    const labels = coveredFiles.map(sourceLabel);
    expect(labels).toEqual([...new Set(labels)]);
});

const apk = process.env.HRT_NOTICE_APK;
it.runIf(apk)('contains the exact MPL sources and retrieval instructions in the APK', () => {
    const unpack = (path: string) => execFileSync('unzip', ['-p', apk!, path], { maxBuffer: 8 * 1024 * 1024 });
    emitCoveredSource((path, bytes) => expect(unpack('assets/public/' + path).equals(bytes), path).toBe(true));
    // Read each entry using the exact path shown to users, independently of Vite's output path.
    for (const file of coveredFiles) {
        const displayedPath = apkLicenseRoot + sourceDocument(file);
        expect(unpack(displayedPath).equals(readFileSync(file)), displayedPath).toBe(true);
    }
    expect(unpack(apkLicenseRoot + 'SOURCE.txt').toString()).toContain(apkLicenseRoot + sourceDirectory);
});
