// SPDX-License-Identifier: MPL-2.0

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { coveredFiles, emitCoveredSource, mplHeader, sourceRoot } from '../../scripts/mobile/sourceBundle';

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

const apk = process.env.HRT_NOTICE_APK;
it.runIf(apk)('contains the exact MPL sources and retrieval instructions in the APK', () => {
    const unpack = (path: string) =>
        execFileSync('unzip', ['-p', apk!, 'assets/public/' + path], { maxBuffer: 8 * 1024 * 1024 });
    emitCoveredSource((path, bytes) => expect(unpack(path).equals(bytes), path).toBe(true));
    for (const file of coveredFiles)
        expect(unpack(sourceRoot + file + '.txt').equals(readFileSync(file)), file).toBe(true);
    expect(unpack('licenses/SOURCE.txt').toString()).toContain('assets/public/licenses/source/');
});
