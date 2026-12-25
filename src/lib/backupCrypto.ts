// Password protection of the backup: PBKDF2-SHA-256 and AES-256-GCM from the browser.

export const MIN_PASSWORD_LENGTH = 8;
/** A backup with the GitHub sign-in is worth guessing the password. */
export const MIN_LOGIN_PASSWORD_LENGTH = 12;
const ITERATIONS = 600_000;
/** A modified file must not be able to freeze the app. */
const MAX_ITERATIONS = 5_000_000;

interface EncryptedBackup {
  app: 'ArtefaktHub';
  encrypted: 1;
  iterations: number;
  salt: string;
  iv: string;
  data: string;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  // The same letters typed on another keyboard may be composed differently.
  const bytes = new TextEncoder().encode(password.normalize('NFC'));
  const material = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptBackup(content: string, password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITERATIONS);
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(content),
  );
  const file: EncryptedBackup = {
    app: 'ArtefaktHub',
    encrypted: 1,
    iterations: ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    data: toBase64(new Uint8Array(data)),
  };
  return JSON.stringify(file, null, 2);
}

function readEncrypted(source: string): EncryptedBackup | null {
  try {
    const file = JSON.parse(source.replace(/^\uFEFF/, '')) as Partial<EncryptedBackup> | null;
    const valid =
      file?.app === 'ArtefaktHub' &&
      file.encrypted === 1 &&
      Number.isInteger(file.iterations) &&
      file.iterations! > 0 &&
      file.iterations! <= MAX_ITERATIONS &&
      [file.salt, file.iv, file.data].every((value) => typeof value === 'string');
    return valid ? (file as EncryptedBackup) : null;
  } catch {
    return null;
  }
}

// --- Text form for e-mails and notes ---
// Base32 has only letters and digits, so apps that tidy up text (dashes, links, letter case)
// cannot damage it. Line breaks, spaces and "> " from quoted e-mails are ignored.

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TEXT_RE = /\[ArtefaktHub:1:([A-Z2-7\s>\u200B-\u200D\u2060\uFEFF]+)\]/i;
const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const LINE_LENGTH = 64;

function toBase32(bytes: Uint8Array): string {
  let result = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      result += BASE32[(buffer >> bits) & 31];
    }
    buffer &= (1 << bits) - 1;
  }
  return bits > 0 ? result + BASE32[(buffer << (5 - bits)) & 31] : result;
}

function fromBase32(text: string): Uint8Array<ArrayBuffer> {
  const letters = text.toUpperCase().replace(/[^A-Z2-7]/g, '');
  const bytes = new Uint8Array(Math.floor((letters.length * 5) / 8));
  let buffer = 0;
  let bits = 0;
  let length = 0;
  for (const letter of letters) {
    buffer = (buffer << 5) | BASE32.indexOf(letter);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes[length] = buffer >> bits;
      length += 1;
    }
    buffer &= (1 << bits) - 1;
  }
  return bytes;
}

async function pipe(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream) {
  const output = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(output).arrayBuffer());
}

/** Short text with the whole backup; compressed first, because encrypted data does not shrink. */
export async function encryptBackupAsText(content: string, password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH));
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const packed = await pipe(new TextEncoder().encode(content), new CompressionStream('gzip'));
  const key = await deriveKey(password, salt, ITERATIONS);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, packed));
  const all = new Uint8Array(SALT_LENGTH + IV_LENGTH + data.length);
  all.set(salt);
  all.set(iv, SALT_LENGTH);
  all.set(data, SALT_LENGTH + IV_LENGTH);
  const lines = toBase32(all).match(new RegExp(`.{1,${LINE_LENGTH}}`, 'g')) ?? [];
  return `[ArtefaktHub:1:\n${lines.join('\n')}\n]`;
}

async function decryptText(body: string, password: string): Promise<string | null> {
  try {
    const all = fromBase32(body);
    const key = await deriveKey(password, all.slice(0, SALT_LENGTH), ITERATIONS);
    const data = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: all.slice(SALT_LENGTH, SALT_LENGTH + IV_LENGTH) },
      key,
      all.slice(SALT_LENGTH + IV_LENGTH),
    );
    const content = await pipe(
      new Uint8Array(data),
      new DecompressionStream('gzip') as CompressionStream,
    );
    return new TextDecoder().decode(content);
  } catch {
    return null;
  }
}

/** Recognises an encrypted file as well as text copied together with the rest of a message. */
export function isEncryptedBackup(source: string): boolean {
  return TEXT_RE.test(source) || readEncrypted(source) !== null;
}

/** The text was meant to be a backup, but its end is missing. */
export function isCutBackup(source: string): boolean {
  return /\[ArtefaktHub:1:/i.test(source) && !TEXT_RE.test(source);
}

/** Resolves with null when the password is wrong or the file was damaged. */
export async function decryptBackup(source: string, password: string): Promise<string | null> {
  const body = source.match(TEXT_RE)?.[1];
  if (body) return decryptText(body, password);
  const file = readEncrypted(source);
  if (!file) return null;
  try {
    const key = await deriveKey(password, fromBase64(file.salt), file.iterations);
    const data = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(file.iv) },
      key,
      fromBase64(file.data),
    );
    return new TextDecoder().decode(data);
  } catch {
    return null;
  }
}
