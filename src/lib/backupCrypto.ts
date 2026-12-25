// Password protection of the backup file: PBKDF2-SHA-256 and AES-256-GCM from the browser.

export const MIN_PASSWORD_LENGTH = 8;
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

export function isEncryptedBackup(source: string): boolean {
  return readEncrypted(source) !== null;
}

/** Resolves with null when the password is wrong or the file was damaged. */
export async function decryptBackup(source: string, password: string): Promise<string | null> {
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
