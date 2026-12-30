export interface GitHubUser {
  login: string;
  name: string | null;
  avatar_url: string;
  html_url: string;
}

export interface AuthStatusResponse {
  connected: boolean;
  oauthConfigured: boolean;
  serverTokenConfigured: boolean;
  canDirectDownload: boolean;
  user: GitHubUser | null;
  callbackUrl: string;
}

export interface GitHubRepoSummary {
  full_name: string;
  owner: string;
  name: string;
  description: string | null;
  private: boolean;
  html_url: string;
  default_branch: string;
  pushed_at: string | null;
  language: string | null;
  stargazers_count: number;
}

export type ArtifactPlatform = 'android' | 'ios' | 'windows' | 'macos' | 'linux' | 'web' | 'other';

export type ArtifactSource = 'actions' | 'release';

export interface ArtifactItem {
  /** Unique across sources: Actions artifacts and release assets have separate id spaces. */
  uid: string;
  source: ArtifactSource;
  releaseTag: string | null;
  prerelease: boolean;
  /** Public browser download address of a release asset. */
  releaseAssetUrl: string | null;
  id: number;
  name: string;
  repoFullName: string;
  owner: string;
  repo: string;
  sizeInBytes: number;
  expired: boolean;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  workflowRunId: number | null;
  headBranch: string | null;
  headSha: string | null;
  githubRunUrl: string;
  directDownloadPath: string;
  platform: ArtifactPlatform;
  detectedExtension: string | null;
  /** "sha256:..." of the file (for Actions: of the ZIP); older files have none. */
  digest?: string | null;
}

export interface RateLimitInfo {
  remaining: number | null;
  limit: number | null;
  resetAt: string | null;
}

/** A workflow run that has not finished or has recently failed. */
export interface BuildRun {
  id: number;
  title: string;
  workflow: string;
  branch: string | null;
  state: 'queued' | 'running' | 'failed';
  /** Start of the run; for a failed one, its end. */
  since: string;
  url: string;
}

export interface RepoArtifactsResult {
  repoFullName: string;
  artifacts: ArtifactItem[];
  totalCount: number;
  /** Older artifacts that exist on GitHub but were not loaded. */
  hiddenCount?: number;
  /** Markdown descriptions by release tag. */
  releaseNotes?: Record<string, string>;
  /** Only fetched with a GitHub account. */
  buildRuns?: BuildRun[];
  error?: string;
  statusCode?: number;
}

export interface BatchArtifactsResponse {
  results: RepoArtifactsResult[];
  rateLimit: RateLimitInfo;
  authenticated: boolean;
}

/** What to show from a repository. */
export type RepoTrack = 'all' | 'actions' | 'releases';

export interface TrackedRepo {
  /** Missing in lists saved before 1.6, which means "all". */
  track?: RepoTrack;
  fullName: string;
  owner: string;
  name: string;
  description?: string | null;
  private?: boolean;
  htmlUrl: string;
  addedAt: string;
  pinned?: boolean;
  /** App on this phone that the repository publishes, chosen by the user. */
  installedApp?: { packageName: string; label: string };
}

export interface ArtifactZipEntry {
  path: string;
  fileName: string;
  uncompressedSize: number;
  compressedSize: number;
  isInstaller: boolean;
}

export interface ArtifactContentsResponse {
  artifactId: number;
  repoFullName: string;
  zipFilename: string;
  totalFiles: number;
  truncated: boolean;
  autoPickFile: string | null;
  entries: ArtifactZipEntry[];
}
