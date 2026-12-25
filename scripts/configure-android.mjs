// Applies ArtefaktHub's native code, permissions and version to the generated android/ project.
// Safe to run repeatedly.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const app = path.join(root, 'android', 'app');
const manifestPath = path.join(app, 'src', 'main', 'AndroidManifest.xml');

if (!fs.existsSync(manifestPath)) {
  console.error('Brak projektu android/. Uruchom najpierw: npx cap add android');
  process.exit(1);
}

const javaTarget = path.join(app, 'src', 'main', 'java', 'app', 'artefakthub', 'android');
if (!fs.existsSync(path.join(javaTarget, 'MainActivity.java'))) {
  console.error(`Nie znaleziono MainActivity.java w ${javaTarget}`);
  process.exit(1);
}
const javaSource = path.join(root, 'native', 'android', 'java');
for (const file of fs.readdirSync(javaSource)) {
  fs.copyFileSync(path.join(javaSource, file), path.join(javaTarget, file));
}

let manifest = fs.readFileSync(manifestPath, 'utf8');
// Backups would copy app data (tracked private repositories, encrypted session) off the phone.
manifest = manifest.replace('android:allowBackup="true"', 'android:allowBackup="false"');
if (!manifest.includes('android:allowBackup="false"')) {
  throw new Error('Nie udało się wyłączyć allowBackup w AndroidManifest.xml');
}

const shareFilter = `

            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
            </intent-filter>`;
if (!manifest.includes('android.intent.action.SEND"')) {
  // The first filter belongs to MainActivity.
  manifest = manifest.replace('</intent-filter>', `</intent-filter>${shareFilter}`);
}

const service = `
        <service
            android:name=".NewBuildJobService"
            android:permission="android.permission.BIND_JOB_SERVICE"
            android:exported="false" />
`;
if (!manifest.includes('.NewBuildJobService')) {
  manifest = manifest.replace('</application>', `${service}    </application>`);
}

const extras = [
  'REQUEST_INSTALL_PACKAGES',
  'POST_NOTIFICATIONS',
  'RECEIVE_BOOT_COMPLETED',
  'ACCESS_NETWORK_STATE',
]
  .filter((name) => !manifest.includes(`android.permission.${name}"`))
  .map((name) => `    <uses-permission android:name="android.permission.${name}" />\n`)
  .join('');
// Lets the app read versions of installed launcher apps (update detection) without QUERY_ALL_PACKAGES.
const queries = manifest.includes('<queries>')
  ? ''
  : `    <queries>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LAUNCHER" />
        </intent>
    </queries>
`;
manifest = manifest.replace('</manifest>', `${extras}${queries}</manifest>`);
fs.writeFileSync(manifestPath, manifest);

const { VERSION_CODE, VERSION_NAME } = process.env;
if (VERSION_CODE && VERSION_NAME) {
  if (!/^\d+$/.test(VERSION_CODE) || !/^[\w.+-]+$/.test(VERSION_NAME)) {
    throw new Error('Nieprawidłowe VERSION_CODE lub VERSION_NAME');
  }
  const gradlePath = path.join(app, 'build.gradle');
  const gradle = fs
    .readFileSync(gradlePath, 'utf8')
    .replace(/versionCode\s+\d+/, `versionCode ${VERSION_CODE}`)
    .replace(/versionName\s+"[^"]*"/, `versionName "${VERSION_NAME}"`);
  if (
    !gradle.includes(`versionCode ${VERSION_CODE}`) ||
    !gradle.includes(`versionName "${VERSION_NAME}"`)
  ) {
    throw new Error('Nie udało się ustawić wersji w build.gradle');
  }
  fs.writeFileSync(gradlePath, gradle);
}
console.log('Projekt Android skonfigurowany.');
