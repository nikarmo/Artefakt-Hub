import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';

interface ApkInstallerPluginInterface {
  canRequestPackageInstalls(): Promise<{ granted: boolean }>;
  installApk(options: { path: string }): Promise<{
    launched: boolean;
    needsPermission: boolean;
  }>;
}

const ApkInstaller = registerPlugin<ApkInstallerPluginInterface>('ApkInstaller');

export function isApkFilename(filename: string): boolean {
  return filename.trim().toLowerCase().endsWith('.apk');
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function sanitizeApkFilename(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  const withExt = cleaned.toLowerCase().endsWith('.apk') ? cleaned : `${cleaned || 'app'}.apk`;
  return withExt.slice(0, 140);
}

export type ApkInstallResult =
  | { status: 'launched'; filename: string }
  | { status: 'needs_permission'; message: string }
  | { status: 'error'; message: string };

/**
 * Writes an extracted .apk binary to Android's FileProvider-backed cache directory
 * and launches the native Android package installer immediately.
 */
export async function installApkBytesOnAndroid(
  bytes: Uint8Array,
  filename: string,
): Promise<ApkInstallResult> {
  if (!Capacitor.isNativePlatform()) {
    return {
      status: 'error',
      message: 'Bezpośrednia instalacja APK działa wyłącznie w aplikacji Android.',
    };
  }

  const safeName = sanitizeApkFilename(filename);
  const cacheRelativePath = `apk-install/${safeName}`;

  try {
    // Write to Directory.Cache which is exposed by Capacitor's FileProvider (<cache-path>)
    const base64 = uint8ArrayToBase64(bytes);
    await Filesystem.writeFile({
      path: cacheRelativePath,
      data: base64,
      directory: Directory.Cache,
      recursive: true,
    });

    const result = await ApkInstaller.installApk({ path: cacheRelativePath });
    if (result.needsPermission) {
      return {
        status: 'needs_permission',
        message:
          'Włącz w Androidzie „Zezwalaj z tego źródła” dla ArtefaktHub, a następnie kliknij Pobierz ponownie.',
      };
    }
    if (result.launched) {
      return { status: 'launched', filename: safeName };
    }
    return {
      status: 'error',
      message: 'Nie udało się otworzyć instalatora Androida.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('unimplemented') || msg.toLowerCase().includes('not implemented')) {
      return {
        status: 'error',
        message:
          'Plik zapisano w Dokumenty/. Zaktualizuj ArtefaktHub do v1.4.0+, aby uruchamiać instalator APK automatycznie.',
      };
    }
    return {
      status: 'error',
      message: 'Plik zapisano, ale nie udało się uruchomić instalatora APK.',
    };
  }
}
