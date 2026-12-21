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

export type ArtifactPlatform =
  | 'android'
  | 'ios'
  | 'windows'
  | 'macos'
  | 'linux'
  | 'web'
  | 'other';

export interface ArtifactItem {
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
}

export interface RateLimitInfo {
  remaining: number | null;
  limit: number | null;
  resetAt: string | null;
}

export interface RepoArtifactsResult {
  repoFullName: string;
  artifacts: ArtifactItem[];
  totalCount: number;
  error?: string;
  statusCode?: number;
}

export interface BatchArtifactsResponse {
  results: RepoArtifactsResult[];
  rateLimit: RateLimitInfo;
  authenticated: boolean;
}

export interface TrackedRepo {
  fullName: string;
  owner: string;
  name: string;
  description?: string | null;
  private?: boolean;
  htmlUrl: string;
  addedAt: string;
  pinned?: boolean;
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
