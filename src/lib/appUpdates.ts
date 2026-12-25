import type {
  ArtifactItem,
  ArtifactSource,
  RepoArtifactsResult,
  TrackedRepo,
} from '../types/github';
import { installableApks } from './apkMatch';
import { compareVersions } from './versions';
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
  /** Several files could be the update, so the user has to pick one. */
  needsChoice: boolean;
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

const sameRepo = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Opening the installer does not mean the user confirmed it. The record that counts is the
 * newest one opened before Android's own "last updated" time of that app.
 */
function currentRecord(
  records: InstallRecord[],
  packageName: string,
  app: AppVersion,
): InstallRecord | undefined {
  return records
    .filter((item) => item.packageName === packageName && item.launchedAt <= app.lastUpdateTime)
    .sort((a, b) => b.launchedAt - a.launchedAt)[0];
}

const isMainBranch = (branch: string | null) => branch === 'main' || branch === 'master';

const versionWords = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/(?<![a-z0-9])v(?=\d)/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join(' ')} `;

/** When the installed build was made; files made later are updates. */
function installedBuildTime(
  record: InstallRecord,
  app: AppVersion,
  artifacts: ArtifactItem[],
): number {
  const recorded = Date.parse(record.buildCreatedAt);
  if (!record.versionName || record.versionName === app.versionName) return recorded;
  // Another version is installed than the one in the record: find it by its name.
  const version = versionWords(app.versionName);
  const matching = version.trim()
    ? artifacts.filter((item) =>
        versionWords(`${item.releaseTag ?? ''} ${item.name}`).includes(version),
      )
    : [];
  // Unknown build: it certainly existed when it was installed.
  if (matching.length === 0) return Math.max(recorded, app.lastUpdateTime);
  return Math.max(...matching.map((item) => Date.parse(item.createdAt)));
}

/** "ArtefaktHub-android-v1.8.0-b24" -> "v1.8.0-b24"; release files use the tag. */
export function versionLabel(artifact: ArtifactItem): string {
  if (artifact.releaseTag) return artifact.releaseTag;
  return artifact.name.match(/(?<![a-z0-9])v?\d+(?:\.\d+)+.*$/i)?.[0] ?? artifact.name;
}

export function findUpdates(
  records: InstallRecord[],
  installed: Map<string, AppVersion>,
  artifacts: ArtifactItem[],
  repos: TrackedRepo[] = [],
  deviceAbis: string[] = [],
): AppUpdate[] {
  const updates: AppUpdate[] = [];
  for (const [packageName, app] of installed) {
    const current = currentRecord(records, packageName, app);
    const linked = repos.filter((repo) => repo.installedApp?.packageName === packageName);
    // A link chosen by the user wins over a file installed from another repository.
    if (
      linked.length > 0 &&
      !(current && linked.some((repo) => sameRepo(repo.fullName, current.repoFullName)))
    ) {
      const update = linked
        .map((repo) => findLinkedUpdate(repo, packageName, app, artifacts, deviceAbis))
        .find(Boolean);
      if (update) updates.push(update);
      continue;
    }
    if (!current) continue;

    const sameApp = artifacts.filter(
      (item) =>
        sameRepo(item.repoFullName, current.repoFullName) &&
        item.source === current.source &&
        artifactStem(item.name) === current.stem,
    );
    const installedSince = installedBuildTime(current, app, sameApp);
    const newest = sameApp
      .filter(
        (item) =>
          // A test build from a pull request is followed by the merged version too.
          (item.headBranch === current.branch || isMainBranch(item.headBranch)) &&
          (current.prerelease || !item.prerelease) &&
          getExpiryInfo(item.expiresAt, item.expired).status !== 'expired' &&
          Date.parse(item.createdAt) > installedSince,
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    if (newest) {
      updates.push({
        packageName,
        installedVersion: app.versionName,
        artifact: newest,
        needsChoice: false,
      });
    }
  }
  return updates;
}

/** For apps installed from elsewhere: compares versions, or dates when versions do not say. */
function findLinkedUpdate(
  repo: TrackedRepo,
  packageName: string,
  app: AppVersion,
  artifacts: ArtifactItem[],
  deviceAbis: string[],
): AppUpdate | null {
  const files = artifacts.filter((item) => sameRepo(item.repoFullName, repo.fullName));
  const newestFirst = (a: ArtifactItem, b: ArtifactItem) =>
    Date.parse(b.createdAt) - Date.parse(a.createdAt);
  const isLater = (item: ArtifactItem) => Date.parse(item.createdAt) > app.lastUpdateTime;

  const apks = files
    .filter((item) => item.source === 'release' && /\.apk$/i.test(item.name))
    .sort(newestFirst);
  const latest = apks.find((item) => !item.prerelease) ?? apks[0];
  let candidates: ArtifactItem[] = [];
  if (latest) {
    const versions = compareVersions(latest.releaseTag ?? '', app.versionName);
    if (versions === null ? isLater(latest) : versions > 0) {
      candidates = installableApks(
        apks.filter((item) => item.releaseTag === latest.releaseTag),
        deviceAbis,
      );
    }
  } else {
    const builds = files
      .filter(
        (item) =>
          item.source === 'actions' &&
          item.platform === 'android' &&
          getExpiryInfo(item.expiresAt, item.expired).status !== 'expired',
      )
      .sort(newestFirst);
    candidates = builds.filter((item) => item.workflowRunId === builds[0].workflowRunId);
    if (candidates[0] && !isLater(candidates[0])) candidates = [];
  }
  if (candidates.length === 0) return null;
  return {
    packageName,
    installedVersion: app.versionName,
    artifact: candidates[0],
    needsChoice: candidates.length > 1,
  };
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
