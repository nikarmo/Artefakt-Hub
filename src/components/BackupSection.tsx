import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ClipboardPaste, Copy, Download, Eye, EyeOff, Loader2, Share2, Upload } from 'lucide-react';
import {
  MIN_LOGIN_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  decryptBackup,
  isEncryptedBackup,
} from '../lib/backupCrypto';

interface BackupSectionProps {
  /** GitHub account that can be added to the backup (Android). */
  login: { name: string; expires: boolean } | null;
  /** Backup text received from another app. */
  incoming: { text: string } | null;
  onIncomingTaken: () => void;
  /** An empty password saves a readable file. */
  onSave: (password: string, withLogin: boolean) => Promise<void>;
  /** Sends the backup as encrypted text. */
  onSend: (password: string, withLogin: boolean, target: 'share' | 'copy') => Promise<void>;
  /** Content of the chosen file, already decrypted; null when it could not be read. */
  onRestore: (content: string | null, wasEncrypted: boolean) => Promise<void>;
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
  login,
  incoming,
  onIncomingTaken,
  onSave,
  onSend,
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
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState('');
  /** Tried to send a readable backup. */
  const [needsPassword, setNeedsPassword] = useState(false);
  const section = useRef<HTMLElement>(null);
  const [loginChecked, setLoginChecked] = useState(false);
  const withLogin = loginChecked && login !== null;
  const minLength = withLogin ? MIN_LOGIN_PASSWORD_LENGTH : MIN_PASSWORD_LENGTH;
  const tooShort = password.length > 0 && password.length < minLength;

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

  const open = (content: string | null) => {
    closeLocked();
    setPasting(false);
    setPasted('');
    if (content && isEncryptedBackup(content)) setLocked(content);
    else void onRestore(content, false);
  };

  useEffect(() => {
    if (!incoming) return;
    onIncomingTaken();
    open(incoming.text);
    section.current?.scrollIntoView({ block: 'center' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming]);

  const send = (target: 'share' | 'copy' | 'file') => {
    if (!password && (target !== 'file' || withLogin)) {
      setNeedsPassword(true);
      return;
    }
    void run(() =>
      target === 'file' ? onSave(password, withLogin) : onSend(password, withLogin, target),
    );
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
      await onRestore(content, true);
    });
  };

  return (
    <section
      ref={section}
      className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-zinc-800/90 dark:bg-zinc-950"
    >
      <h2 className="text-base font-semibold">Kopia zapasowa</h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-zinc-400">
        Kopia zawiera listę repozytoriów (także nazwy prywatnych), powiązane aplikacje i ustawienia
        pobierania. Logowanie do GitHub jest w niej tylko wtedy, gdy zaznaczysz tę opcję.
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
      ) : pasting ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            open(pasted);
          }}
          className="mt-4 space-y-3"
        >
          <label className="block text-xs font-medium">
            Tekst kopii z maila lub notatki
            <textarea
              value={pasted}
              onChange={(event) => setPasted(event.target.value)}
              rows={5}
              autoFocus
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              placeholder="Wklej całą wiadomość"
              className="mt-1.5 block w-full rounded-lg border border-slate-200 bg-white p-3 font-mono text-xs dark:border-zinc-800 dark:bg-black"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={!pasted.trim()}
              className="inline-flex min-h-[44px] items-center rounded-lg bg-blue-600 px-4 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
            >
              Dalej
            </button>
            <button
              type="button"
              className={buttonClass}
              onClick={() => {
                setPasting(false);
                setPasted('');
              }}
            >
              Anuluj
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="mt-4">
            <PasswordField
              label="Hasło do nowej kopii"
              value={password}
              onChange={(value) => {
                setPassword(value);
                setNeedsPassword(false);
              }}
              autoComplete="new-password"
              hint={
                tooShort
                  ? `Hasło musi mieć co najmniej ${minLength} znaków.`
                  : needsPassword
                    ? 'Ta kopia musi być zaszyfrowana, więc najpierw wpisz hasło.'
                    : password
                      ? 'Zapamiętaj je: bez hasła tej kopii nie da się odczytać.'
                      : 'Wymagane przy tekście. Plik bez hasła może odczytać każdy, kto go ma.'
              }
              hintIsError={tooShort || needsPassword}
            />
          </div>
          {login && (
            <label className="mt-3 flex min-h-[44px] cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={loginChecked}
                onChange={(event) => {
                  setLoginChecked(event.target.checked);
                  setNeedsPassword(false);
                }}
                className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-300 text-blue-600 dark:border-zinc-700 dark:bg-black"
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium">
                  Dołącz logowanie do GitHub (@{login.name})
                </span>
                {withLogin && (
                  <span className="mt-0.5 block text-xs text-amber-700 dark:text-amber-400">
                    Kto ma tę kopię i zna hasło, uzyska dostęp do Twoich repozytoriów. Dostęp
                    cofniesz na GitHubie: Settings, Applications.
                    {login.expires &&
                      ' To logowanie GitHub co kilka godzin wymienia na nowe, więc starsza kopia może już nie zalogować.'}
                  </span>
                )}
              </span>
            </label>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass}
              disabled={busy || tooShort}
              onClick={() => send('share')}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
              Udostępnij tekst
            </button>
            <button
              type="button"
              className={buttonClass}
              disabled={busy || tooShort}
              onClick={() => send('copy')}
            >
              <Copy className="h-4 w-4" />
              Kopiuj tekst
            </button>
            <button
              type="button"
              className={buttonClass}
              disabled={busy || tooShort}
              onClick={() => send('file')}
            >
              <Download className="h-4 w-4" />
              Zapisz plik
            </button>
          </div>
          <h3 className="mt-5 text-xs font-medium">Wczytaj kopię</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass}
              disabled={busy}
              onClick={() => setPasting(true)}
            >
              <ClipboardPaste className="h-4 w-4" />
              Wklej tekst
            </button>
            <button
              type="button"
              className={buttonClass}
              disabled={busy}
              onClick={() => input.current?.click()}
            >
              <Upload className="h-4 w-4" />
              Wybierz plik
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
          if (file) void readFile(file).then(open);
        }}
      />
    </section>
  );
}
