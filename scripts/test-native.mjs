// Compiles and runs the plain-Java part of the Android plugin on the local JDK.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..', 'native', 'android');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'artefakthub-native-'));
try {
  execFileSync(
    'javac',
    [
      '-d',
      out,
      path.join(root, 'java', 'ArtifactIo.java'),
      path.join(root, 'test', 'ArtifactIoTest.java'),
    ],
    { stdio: 'inherit' },
  );
  execFileSync('java', ['-cp', out, 'app.artefakthub.android.ArtifactIoTest'], {
    stdio: 'inherit',
  });
} finally {
  fs.rmSync(out, { recursive: true, force: true });
}
