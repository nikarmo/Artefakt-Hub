# ArtefaktHub

Panel zbierający w jednym miejscu artefakty GitHub Actions i pliki z wydań (Releases) ze
śledzonych repozytoriów. Działa jako strona (PWA) i jako aplikacja Android, która pobiera,
rozpakowuje i instaluje pliki APK.

Przy dodawaniu repozytorium wybierasz, co śledzić: Actions, wydania albo jedno i drugie. Wydania
można śledzić w dowolnym publicznym repozytorium, bez logowania.

W aplikacji Android:

- repozytorium można dodać z przeglądarki przez **Udostępnij → ArtefaktHub**
- przy wydaniach z kilkoma APK zaznaczony jest plik pasujący do procesora telefonu
- pobrany plik jest porównywany z sumą SHA-256 podaną przez GitHub, jeśli GitHub ją podaje
- w **Aplikacjach** można powiązać repozytorium z aplikacją zainstalowaną z innego źródła, aby
  widzieć jej aktualizacje

**Ustawienia → Kopia zapasowa** zapisuje listę repozytoriów do pliku albo wysyła ją jako zaszyfrowany
tekst, na przykład do maila lub notatek. Tekst wczytasz przez wklejenie albo **Udostępnij →
ArtefaktHub**. Logowanie do GitHub trafia do kopii tylko po zaznaczeniu tej opcji i zawsze jest
szyfrowane. Zrób ją przed odinstalowaniem
aplikacji, na przykład przy zmianie klucza podpisu. Plik można zaszyfrować hasłem (AES-256); bez
tego hasła nie da się go odczytać.

## Uruchomienie

Wymagany Node.js 24 i [Bun](https://bun.sh) (zależności są zapisane w `bun.lock`).

```sh
bun install
cp .env.example .env   # opcjonalnie: logowanie GitHub
npm run dev            # http://localhost:3000
```

| Polecenie | Co robi |
| --- | --- |
| `npm run build` i `npm start` | wersja produkcyjna |
| `npm run lint` | kontrola typów |
| `npm test` | testy serwera i klienta |
| `npm run test:native` | testy pobierania i ZIP z części Android (wymaga JDK) |
| `npm run mobile:android:init` | tworzy projekt `android/` |
| `npm run mobile:sync` | buduje stronę i kopiuje ją do `android/` |

## Logowanie

**Android: GitHub App (zalecane).** Utwórz ją na <https://github.com/settings/apps/new>:

1. Odznacz Webhook i zaznacz **Enable Device Flow**.
2. Nadaj uprawnienia repozytorium **Actions: Read-only** i **Contents: Read-only**.
3. Kliknij **Install App** i wybierz repozytoria.
4. Wpisz Client ID w Ustawieniach aplikacji albo zapisz go jako zmienną repozytorium
   `GITHUB_CLIENT_ID`, a trafi do każdego nowego APK.

Token GitHub App domyślnie wygasa po 8 godzinach i aplikacja odnawia go po otwarciu. Sprawdzanie
w tle z wygasłym tokenem obejmuje tylko repozytoria publiczne. Aby obejmowało też prywatne,
wyłącz wygasanie w ustawieniach GitHub App (Optional features, User-to-server token expiration).

OAuth App też działa, ale do prywatnych repozytoriów GitHub daje jej wyłącznie zakres `repo`,
czyli pełny zapis.

**Web:** OAuth App, zmienne `GITHUB_CLIENT_ID` i `GITHUB_CLIENT_SECRET`. Sesja jest w
zaszyfrowanym ciasteczku, więc restart serwera nikogo nie wylogowuje.

**`GITHUB_TOKEN` serwera** jest używany dla niezalogowanych tylko w repozytoriach publicznych.
Wystarczy token z dostępem „Public repositories (read-only)”.

## Podpis APK

Android zaktualizuje aplikację tylko wtedy, gdy nowy plik ma ten sam podpis. Bez własnego klucza
workflow używa klucza debug z cache GitHub Actions, który może zniknąć. Własny klucz:

```sh
keytool -genkeypair -v -keystore release.jks -alias artefakthub \
  -keyalg RSA -keysize 4096 -validity 10950
base64 -w0 release.jks
```

W **Settings → Secrets and variables → Actions** dodaj `ANDROID_KEYSTORE_BASE64` (wynik drugiego
polecenia), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`artefakthub`) i
`ANDROID_KEY_PASSWORD`. Zachowaj kopię `release.jks` poza repozytorium. Po zmianie klucza trzeba
raz odinstalować starą aplikację.

## Budowa kodu

- `server/`: API Express, `server.ts` tylko je uruchamia
- `src/shared/`: zasady wspólne dla serwera i klienta (GitHub API, platformy, ZIP)
- `src/lib/`, `src/hooks/`, `src/components/`: aplikacja React
- `native/android/`: kod Java, który `scripts/configure-android.mjs` dodaje do projektu `android/`
