import type { ArtifactItem, ArtifactSource, RepoArtifactsResult } from '../types/github';
import type { AppVersion, SeenIds } from './nativeBridge';
import { getExpiryInfo } from './formatters';

const RECORDS_KEY = 'artefakthub_installs_v1';
const MAX_RECORDS_PER_PACKAGE = 5;

/** Written whenever the Android installer is opened for a downloaded APK. */
export interface InstallRecord {
  packageName: string;
  versionName: string;
  launchedAt: number;
  uid: string;
  buildCreatedAt: string;
  repoFullName: string;
  source: ArtifactSource;
  stem: string;
  branch: string | null;
  prerelease: boolean;
}

export interface AppUpdate {
  packageName: string;
  installedVersion: string;
  artifact: ArtifactItem;
}

/** Artifact name without versions, build numbers and commit hashes. */
export function artifactStem(name: string): string {
  return name
    .toLowerCase()
    .replace(/x86[-_]64/g, 'x8664')
    .split(/[-_+.\s]+/)
    .filter(
      (part) =>
        part &&
        !/^(v|b|r|build|run)?\d+$/.test(part) &&
        !(/^[0-9a-f]{7,40}$/.test(part) && /\d/.test(part)),
    )
    .join('-');
}

export function loadInstallRecords(): InstallRecord[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(RECORDS_KEY) || '[]') as unknown;
    return Array.isArray(parsed) ? (parsed as InstallRecord[]) : [];
  } catch {
    return [];
  }
}

export function addInstallRecord(
  records: InstallRecord[],
  artifact: ArtifactItem,
  apk: AppVersion,
  now = Date.now(),
): InstallRecord[] {
  const record: InstallRecord = {
    packageName: apk.packageName,
    versionName: apk.versionName,
    launchedAt: now,
    uid: artifact.uid,
    buildCreatedAt: artifact.createdAt,
    repoFullName: artifact.repoFullName,
    source: artifact.source,
    stem: artifactStem(artifact.name),
    branch: artifact.headBranch,
    prerelease: artifact.prerelease,
  };
  const same = records.filter((item) => item.packageName === apk.packageName);
  const others = records.filter((item) => item.packageName !== apk.packageName);
  return [...others, record, ...same.slice(0, MAX_RECORDS_PER_PACKAGE - 1)];
}

export function saveInstallRecords(records: InstallRecord[]): void {
  try {
    window.localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
  } catch {
    // Without the record this app simply gets no update hint.
  }
}

/**
 * Opening the installer does not mean the user confirmed it. The record that counts is the
 * newest one opened before Android's own "last updated" time of that app.
 */
export function findUpdates(
  records: InstallRecord[],
  installed: Map<string, AppVersion>,
  artifacts: ArtifactItem[],
): AppUpdate[] {
  const updates: AppUpdate[] = [];
  for (const [packageName, app] of installed) {
    const current = records
      .filter((item) => item.packageName === packageName && item.launchedAt <= app.lastUpdateTime)
      .sort((a, b) => b.launchedAt - a.launchedAt)[0];
    if (!current) continue;

    const newest = artifacts
      .filter(
        (item) =>
          item.repoFullName.toLowerCase() === current.repoFullName.toLowerCase() &&
          item.source === current.source &&
          item.headBranch === current.branch &&
          (current.prerelease || !item.prerelease) &&
          artifactStem(item.name) === current.stem &&
          getExpiryInfo(item.expiresAt, item.expired).status !== 'expired' &&
          Date.parse(item.createdAt) > Date.parse(current.buildCreatedAt),
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    if (newest) {
      updates.push({ packageName, installedVersion: app.versionName, artifact: newest });
    }
  }
  return updates;
}

/** Newest ids per repository, so the background check only announces later builds. */
export function collectSeenIds(results: RepoArtifactsResult[]): SeenIds {
  const seen: SeenIds = {};
  for (const result of results) {
    if (result.error) continue;
    const newest = (source: ArtifactSource) =>
      Math.max(0, ...result.artifacts.filter((a) => a.source === source).map((a) => a.id));
    seen[result.repoFullName] = { artifact: newest('actions'), release: newest('release') };
  }
  return seen;
}
