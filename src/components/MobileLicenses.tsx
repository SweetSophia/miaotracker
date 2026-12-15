// SPDX-License-Identifier: MPL-2.0

import React, { useEffect, useId, useState } from 'react';
import { coveredFiles } from '../data/coveredFiles';
import { ChevronRight } from './icons';
import { rowBleed } from './SettingsListItem';

type Copy = { t: (key: string) => string };

function DocumentText({ file, label, t }: Copy & { file: string; label: string }) {
    const locationId = useId();
    const isSource = file.startsWith('source/');
    const [text, setText] = useState<string>();
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        const cancel = new AbortController();
        const timer = setTimeout(() => {
            cancel.abort();
            setText('');
        }, 10000);
        async function read() {
            try {
                const response = await fetch('/licenses/' + file, { signal: cancel.signal, redirect: 'error' });
                // A missing bundled asset can fall back to the app shell.
                if (!response.ok || response.headers.get('content-type')?.includes('text/html')) throw new Error();
                const content = await response.text();
                if (!cancel.signal.aborted) setText(content.trim() ? content : '');
            } catch {
                if (!cancel.signal.aborted) setText('');
            } finally {
                clearTimeout(timer);
            }
        }
        void read();
        return () => {
            clearTimeout(timer);
            cancel.abort();
        };
    }, [file, attempt]);

    if (text === undefined) return <p role="status">{t('common.loading')}</p>;
    if (!text)
        return (
            <div role="alert">
                {t('mobileCredits.error')}{' '}
                <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                        setText(undefined);
                        setAttempt(n => n + 1);
                    }}
                >
                    {t('mobileCredits.retry')}
                </button>
            </div>
        );
    return (
        <>
            <pre
                tabIndex={0}
                role="region"
                aria-label={label}
                aria-describedby={isSource ? locationId : undefined}
                dir="ltr"
                className="max-h-[min(40vh,20rem)] overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] select-text text-start font-sans text-sm leading-relaxed p-2 rounded-lg bg-[var(--surface-hover)]"
            >
                {text}
            </pre>
            {isSource && (
                <p
                    id={locationId}
                    dir="ltr"
                    className="select-text text-xs text-[var(--text-muted)] [overflow-wrap:anywhere]"
                >
                    {`assets/public/licenses/${file}`}
                </p>
            )}
        </>
    );
}

export default function MobileLicenses({ t }: Copy) {
    const [open, setOpen] = useState(false);
    const [selected, setSelected] = useState(0);
    const panel = useId();
    const documents = [
        ['MIT.txt', 'MIT (Oyama)'],
        ['MPL-2.0.txt', 'Mozilla Public License 2.0'],
        ['DEPENDENCIES.txt', t('mobileCredits.libraries')],
        ['android-libraries.txt', 'Android'],
        ['Apache-2.0.txt', 'Apache 2.0'],
        ['NOTICE.txt', 'SQLite / SQLCipher'],
        ['SQLCIPHER_COMMUNITY_EDITION_LICENSE.txt', 'SQLCipher Community Edition'],
        ['LibTomCrypt-LICENSE.txt', 'LibTomCrypt'],
        ['UPDATE-CLIENT-NOTICE.txt', 'OkHttp / Okio'],
        ['THIRD-PARTY-NOTICES.txt', t('mobileCredits.fonts')],
        ['noto-sans-OFL-1.1.txt', 'Noto Sans'],
        ['noto-sans-cjk-OFL-1.1.txt', 'Noto Sans CJK'],
        ['SOURCE.txt', t('mobileCredits.source')],
        ...coveredFiles.map(path => [
            'source/' + path + '.txt',
            // Keep the class name visible in narrow Android pickers.
            path.endsWith('.java') ? path.slice(path.lastIndexOf('/') + 1) : path,
        ]),
    ];
    const [file, label] = documents[selected];
    return (
        <div className="min-w-0">
            <button
                type="button"
                aria-expanded={open}
                aria-controls={panel}
                onClick={() => setOpen(!open)}
                className={`w-full min-h-14 flex items-center justify-between gap-4 py-3.5 text-start text-sm text-[var(--text)] ${rowBleed}`}
            >
                <span className="[overflow-wrap:anywhere]">{t('mobileCredits.licenses')}</span>
                <ChevronRight size={18} className={`shrink-0 opacity-70 ${open ? 'rotate-90' : ''}`} />
            </button>
            <div id={panel} hidden={!open}>
                {open && (
                    <div className="space-y-3 pb-4 text-sm text-[var(--text)]">
                        <label className="block">
                            {t('mobileCredits.document')}
                            <select
                                className="block mt-1 min-h-12 w-full min-w-0 truncate rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2"
                                value={selected}
                                onChange={e => setSelected(e.currentTarget.selectedIndex)}
                            >
                                {documents.map(([path, name], index) => (
                                    <option key={path} value={index}>
                                        {name}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <DocumentText key={file} file={file} label={label} t={t} />
                        <p className="text-[var(--text-muted)] [overflow-wrap:anywhere]">
                            {t('mobileCredits.instructions')}
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
}
