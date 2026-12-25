import { useId, useRef, useState, type FormEvent } from 'react';
import { Download, Eye, EyeOff, Loader2, Share2, Upload } from 'lucide-react';
import { MIN_PASSWORD_LENGTH, decryptBackup, isEncryptedBackup } from '../lib/backupCrypto';

interface BackupSectionProps {
  canShare: boolean;
  /** An empty password saves a readable file. */
  onSave: (password: string) => Promise<void>;
  onShare: (password: string) => Promise<void>;
  /** Content of the chosen file, already decrypted; null when it could not be read. */
  onRestore: (content: string | null) => void;
  readFile: (file: File) => Promise<string | null>;
}

const buttonClass =
  'inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-zinc-800 dark:bg-black dark:text-zinc-200 dark:hover:bg-zinc-900';

interface PasswordFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: 'new-password' | 'current-password';
  autoFocus?: boolean;
  hint?: string;
  hintIsError?: boolean;
}

function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  autoFocus,
  hint,
  hintIsError,
}: PasswordFieldProps) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className="max-w-sm">
      <label htmlFor={id} className="block text-xs font-medium">
        {label}
      </label>
      <div className="relative mt-1.5">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoFocus={autoFocus}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className="h-11 w-full rounded-lg border border-slate-200 bg-white pr-12 pl-3 text-sm dark:border-zinc-800 dark:bg-black"
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? 'Ukryj hasło' : 'Pokaż hasło'}
          className="absolute top-0 right-0 flex h-11 w-11 items-center justify-center text-slate-500 dark:text-zinc-400"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {hint && (
        <p
          id={`${id}-hint`}
          role={hintIsError ? 'alert' : undefined}
          className={`mt-1.5 text-xs ${
            hintIsError ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-zinc-400'
          }`}
        >
          {hint}
        </p>
      )}
    </div>
  );
}

export function BackupSection({
  canShare,
  onSave,
  onShare,
  onRestore,
  readFile,
}: BackupSectionProps) {
  const input = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  /** An encrypted file waiting for its password. */
  const [locked, setLocked] = useState<string | null>(null);
  const [unlockPassword, setUnlockPassword] = useState('');
  const [wrongPassword, setWrongPassword] = useState(false);
  const tooShort = password.length > 0 && password.length < MIN_PASSWORD_LENGTH;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  const closeLocked = () => {
    setLocked(null);
    setUnlockPassword('');
    setWrongPassword(false);
  };

  const openFile = async (file: File) => {
    closeLocked();
    const content = await readFile(file);
    if (content && isEncryptedBackup(content)) setLocked(content);
    else onRestore(content);
  };

  const unlock = (event: FormEvent) => {
    event.preventDefault();
    if (!locked || !unlockPassword) return;
    void run(async () => {
      const content = await decryptBackup(locked, unlockPassword);
      if (content === null) {
        setWrongPassword(true);
        return;
      }
      closeLocked();
      onRestore(content);
    });
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-zinc-800/90 dark:bg-zinc-950">
      <h2 className="text-base font-semibold">Kopia zapasowa</h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-zinc-400">
        Plik zawiera listę repozytoriów (także nazwy prywatnych), powiązane aplikacje i ustawienia
        pobierania. Nie ma w nim logowania do GitHub.
      </p>

      {locked ? (
        <form onSubmit={unlock} className="mt-4 space-y-3">
          <PasswordField
            label="Hasło do wczytywanej kopii"
            value={unlockPassword}
            onChange={(value) => {
              setUnlockPassword(value);
              setWrongPassword(false);
            }}
            autoComplete="current-password"
            autoFocus
            hint={wrongPassword ? 'Złe hasło albo uszkodzony plik.' : undefined}
            hintIsError
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy || !unlockPassword}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Odblokuj i wczytaj
            </button>
            <button type="button" className={buttonClass} onClick={closeLocked} disabled={busy}>
              Anuluj
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="mt-4">
            <PasswordField
              label="Hasło do nowej kopii (opcjonalne)"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
              hint={
                tooShort
                  ? `Hasło musi mieć co najmniej ${MIN_PASSWORD_LENGTH} znaków.`
                  : password
                    ? 'Zapamiętaj je: bez hasła tej kopii nie da się odczytać.'
                    : 'Bez hasła każdy, kto ma plik, może go odczytać.'
              }
              hintIsError={tooShort}
            />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass}
              disabled={busy || tooShort}
              onClick={() => void run(() => onSave(password))}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              Zapisz kopię
            </button>
            {canShare && (
              <button
                type="button"
                className={buttonClass}
                disabled={busy || tooShort}
                onClick={() => void run(() => onShare(password))}
              >
                <Share2 className="h-4 w-4" />
                Udostępnij
              </button>
            )}
            <button
              type="button"
              className={buttonClass}
              disabled={busy}
              onClick={() => input.current?.click()}
            >
              <Upload className="h-4 w-4" />
              Wczytaj kopię
            </button>
          </div>
        </>
      )}
      {/* No "accept": Android greys out JSON files whose type it does not know. */}
      <input
        ref={input}
        type="file"
        className="hidden"
        aria-label="Plik kopii zapasowej"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void openFile(file);
        }}
      />
    </section>
  );
}
