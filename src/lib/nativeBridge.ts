import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface AppVersion {
  packageName: string;
  versionName: string;
  versionCode: number;
  lastUpdateTime: number;
}

export interface InstalledApp {
  packageName: string;
  label: string;
  versionName: string;
}

/** Newest artifact and release asset ids already shown to the user. */
export type SeenIds = Record<string, { artifact: number; release: number }>;

/** Implemented in native/android/java/ArtefaktNativePlugin.java. Paths are relative to the app cache. */
interface ArtefaktNativePlugin {
  setBarsColor(options: { color: string }): Promise<void>;
  secureSet(options: { key: string; value: string }): Promise<void>;
  secureGet(options: { key: string }): Promise<{ value: string | null }>;
  secureRemove(options: { key: string }): Promise<void>;
  download(options: {
    id: string;
    url: string;
    path: string;
    token?: string;
    accept?: string;
    /** Hex digest; a file that does not match is deleted and the call fails. */
    sha256?: string;
  }): Promise<{ size: number; verified: boolean }>;
  getDeviceAbis(): Promise<{ abis: string[] }>;
  /** Apps with a launcher icon. */
  listApps(): Promise<{ apps: InstalledApp[] }>;
  /** Text shared from another app; returned once. */
  takeSharedText(): Promise<{ text: string | null }>;
  cancelDownload(options: { id: string }): Promise<void>;
  listZip(options: { path: string }): Promise<{
    entries: Array<{ path: string; size: number; compressedSize: number }>;
    truncated: boolean;
  }>;
  extractZipEntry(options: { path: string; entry: string; target: string }): Promise<void>;
  shareText(options: { text: string; subject: string }): Promise<void>;
  shareFile(options: { path: string; mime: string }): Promise<void>;
  installApk(options: { path: string }): Promise<{ needsPermission: boolean }>;
  getApkInfo(options: { path: string }): Promise<AppVersion>;
  getInstalledApp(options: {
    packageName: string;
  }): Promise<({ installed: true } & AppVersion) | { installed: false }>;
  configureNotifications(options: {
    enabled: boolean;
    repos?: string[];
    /** Repositories tracked for one source only; the others are checked for both. */
    tracks?: Record<string, 'actions' | 'releases'>;
    seen?: SeenIds;
    askPermission?: boolean;
  }): Promise<{ enabled: boolean }>;
  addListener(
    event: 'downloadProgress',
    listener: (event: { id: string; received: number; total: number }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(event: 'textShared', listener: () => void): Promise<PluginListenerHandle>;
}

export const ArtefaktNative = registerPlugin<ArtefaktNativePlugin>('ArtefaktNative');

let deviceAbis: Promise<string[]> | null = null;

/** Processor types of this phone, best first; empty outside of the Android app. */
export function loadDeviceAbis(): Promise<string[]> {
  if (!Capacitor.isNativePlatform()) return Promise.resolve([]);
  deviceAbis ??= ArtefaktNative.getDeviceAbis()
    .then((result) => result.abis)
    .catch(() => []);
  return deviceAbis;
}
