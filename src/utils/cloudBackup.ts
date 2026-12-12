import { flatLabMode, joinLabResults, normalizeStoredLab } from './labPanelBackup';
import { MODE_KEYS, type ModeKey } from './sync/types';
import { decryptCloudPayload, isCloudEncrypted, deriveCloudKey, encryptCloudPayload } from '../../logic';

/**
 * Fired when this device gains (or changes) the key that decrypts cloud
 * backups. Sync is suspended while a backup is readable only in principle, so
 * it needs to know the moment that stops being true — otherwise unlocking on
 * the Account page leaves sync idle until the next scheduled poll.
 */
export const CLOUD_KEY_CHANGED_EVENT = 'hrt-cloud-key-changed';

function announceKeyChange(): void {
    try {
        window.dispatchEvent(new Event(CLOUD_KEY_CHANGED_EVENT));
    } catch {
        /* non-DOM host */
    }
}

/** Cache a derived cloud key on this device and wake anything waiting on one. */
export function cacheCloudKey(rawKeyB64: string | null): void {
    if (rawKeyB64) localStorage.setItem('enc_key', rawKeyB64);
    else localStorage.removeItem('enc_key');
    announceKeyChange();
}

/** This device's cached cloud key, if it has one. */
export function getCloudKey(): string | null {
    return localStorage.getItem('enc_key');
}

/** Whether this device holds a key at all — distinct from holding the right one. */
export function hasCloudKey(): boolean {
    return !!localStorage.getItem('enc_key');
}

/**
 * Derive this device's cloud key from the account password and cache it.
 *
 * The key comes from the password and the user id alone, so every device that
 * knows the password arrives at the same bytes and reads the same backups —
 * and the server, which never sees the password, reads none of them.
 *
 * A derivation that throws clears the cached key rather than leaving whatever
 * was there: a key that could not be derived is not one to keep encrypting
 * with. Every read path
 * already knows how to report `locked`.
 */
export async function deriveAndCacheCloudKey(password: string, userId: string): Promise<boolean> {
    try {
        cacheCloudKey(await deriveCloudKey(password, userId));
        return true;
    } catch {
        cacheCloudKey(null);
        return false;
    }
}

/**
 * Encrypt an export payload for cloud storage. Throws when this device holds no
 * key, rather than uploading the record in the clear.
 *
 * Returning the payload as-is was a silent downgrade: on a passwordless passkey
 * login, or when `deriveCloudKey` fails, no key is ever cached — so the full dose/lab history went to the server as
 * plaintext JSON while the UI reported a successful sync. The read path already
 * refuses to act without a key (`locked`); the write path has to fail the same
 * way. Callers gate on `hasCloudKey()` and surface `locked` instead.
 */
export async function prepareCloudPayload(exportData: any): Promise<any> {
    const key = localStorage.getItem('enc_key');
    if (!key) throw new Error('CLOUD_KEY_MISSING');
    return await encryptCloudPayload(JSON.stringify(exportData), key);
}

export interface BackupSummary {
    events: any[];
    labKeys: string[];
    doseTemplates: any[];
    weight?: number;
}

// Outcome of trying to read a cloud backup:
//  - ok:      decrypted (or plaintext) and ready to use
//  - corrupt: not valid JSON / unexpected shape
//  - locked:  encrypted, but this device has no working key (e.g. signed in
//             with a passkey, or the key was cleared) — the user must unlock
//             with their password.
export type CloudBackupResult = { status: 'ok'; data: any } | { status: 'corrupt' } | { status: 'locked' };

function toEnvelope(rawData: string | unknown): any | undefined {
    try {
        return typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
    } catch {
        return undefined;
    }
}

/** Read a stored cloud backup, decrypting with the cached device key if needed. */
export async function readCloudBackup(rawData: string | unknown): Promise<CloudBackupResult> {
    const parsed = toEnvelope(rawData);
    if (parsed === undefined) return { status: 'corrupt' };
    if (!isCloudEncrypted(parsed)) return { status: 'ok', data: parsed };

    const key = localStorage.getItem('enc_key');
    if (key) {
        const plain = await decryptCloudPayload(parsed, key);
        if (plain !== null) {
            try {
                return { status: 'ok', data: JSON.parse(plain) };
            } catch {
                return { status: 'corrupt' };
            }
        }
    }
    return { status: 'locked' };
}

/**
 * Verify a password against an encrypted backup and, on success, cache the
 * derived key so every other backup decrypts too. Returns `locked` when the
 * password is wrong (or the backup was encrypted under a different/old
 * password). The key is only cached once it has actually decrypted the bundle,
 * so a bad password never poisons future saves.
 */
export async function unlockCloudBackup(
    rawData: string | unknown,
    password: string,
    userId: string,
): Promise<CloudBackupResult> {
    const parsed = toEnvelope(rawData);
    if (parsed === undefined) return { status: 'corrupt' };
    if (!isCloudEncrypted(parsed)) return { status: 'ok', data: parsed };

    let candidate: string;
    try {
        candidate = await deriveCloudKey(password, userId);
    } catch {
        return { status: 'locked' };
    }

    const plain = await decryptCloudPayload(parsed, candidate);
    if (plain === null) return { status: 'locked' };

    localStorage.setItem('enc_key', candidate);
    announceKeyChange();
    try {
        return { status: 'ok', data: JSON.parse(plain) };
    } catch {
        return { status: 'corrupt' };
    }
}

/** Parse a stored cloud backup string/object, decrypting when needed. */
export async function parseCloudBackup(rawData: string | unknown): Promise<any | null> {
    const res = await readCloudBackup(rawData);
    return res.status === 'ok' ? res.data : null;
}

/** Lab IDs are only unique within a tracker mode. The preview needs no measurement values. */
export const previewLabKey = (mode: ModeKey, id: string) => `${mode}:${id}`;

/** Flatten v1/v2 backup payloads into counts usable by the account UI. */
export function normalizeBackupPayload(parsed: any, preferredMode: ModeKey): BackupSummary {
    if (!parsed || typeof parsed !== 'object') {
        return { events: [], labKeys: [], doseTemplates: [] };
    }

    if (parsed.modes && typeof parsed.modes === 'object') {
        const modesBlock = parsed.modes as Record<string, any>;
        const preferredBlock = modesBlock[preferredMode];
        // A merge imports panels from both modes, even when the visible mode has no labs.
        const labKeys = MODE_KEYS.flatMap(mode => {
            const block = modesBlock[mode];
            const labs = block && joinLabResults(block);
            return Array.isArray(labs) ? labs.map(lab => previewLabKey(mode, lab.id)) : [];
        });

        if (preferredBlock && typeof preferredBlock === 'object') {
            return {
                events: Array.isArray(preferredBlock.events) ? preferredBlock.events : [],
                labKeys,
                doseTemplates: Array.isArray(preferredBlock.doseTemplates) ? preferredBlock.doseTemplates : [],
                weight: typeof parsed.weight === 'number' ? parsed.weight : undefined,
            };
        }

        const events: any[] = [];
        const doseTemplates: any[] = [];
        for (const mode of MODE_KEYS) {
            const block = modesBlock[mode];
            if (!block || typeof block !== 'object') continue;
            if (Array.isArray(block.events)) events.push(...block.events);
            if (Array.isArray(block.doseTemplates)) doseTemplates.push(...block.doseTemplates);
        }
        return {
            events,
            labKeys,
            doseTemplates,
            weight: typeof parsed.weight === 'number' ? parsed.weight : undefined,
        };
    }

    const labs = joinLabResults(parsed);
    return {
        events: Array.isArray(parsed.events) ? parsed.events : [],
        labKeys: Array.isArray(labs)
            ? labs.map(row => {
                  const lab = normalizeStoredLab(row);
                  return previewLabKey(flatLabMode(lab, parsed.mode, preferredMode), lab.id);
              })
            : [],
        doseTemplates: Array.isArray(parsed.doseTemplates) ? parsed.doseTemplates : [],
        weight: typeof parsed.weight === 'number' ? parsed.weight : undefined,
    };
}
