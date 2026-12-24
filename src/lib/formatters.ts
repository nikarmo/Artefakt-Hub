import type { ArtifactPlatform } from '../types/github';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const decimals = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(decimals)} ${units[unitIndex]}`;
}

export function formatRelativeTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '—';

  const diffMs = Date.now() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return 'przed chwilą';

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min temu`;

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} godz. temu`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'wczoraj';
  if (diffDays < 30) return `${diffDays} dni temu`;

  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) return `${diffMonths} mies. temu`;

  return date.toLocaleDateString('pl-PL', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatExactDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getExpiryInfo(
  expiresAt: string,
  expired: boolean,
): {
  status: 'ready' | 'expiring' | 'expired';
  statusLabel: string;
  detailLabel: string;
  daysLeft: number;
} {
  if (expired) {
    return {
      status: 'expired',
      statusLabel: 'Wygasł',
      detailLabel: 'Archiwum usunięte',
      daysLeft: 0,
    };
  }

  // Release assets have no expiry date.
  if (!expiresAt) {
    return {
      status: 'ready',
      statusLabel: 'Wydanie',
      detailLabel: 'Nie wygasa',
      daysLeft: Number.POSITIVE_INFINITY,
    };
  }

  const expiryMs = new Date(expiresAt).getTime();
  if (Number.isNaN(expiryMs)) {
    return {
      status: 'ready',
      statusLabel: 'Gotowy',
      detailLabel: 'Dostępny do pobrania',
      daysLeft: 90,
    };
  }

  const diffMs = expiryMs - Date.now();
  if (diffMs <= 0) {
    return {
      status: 'expired',
      statusLabel: 'Wygasł',
      detailLabel: 'Termin ważności minął',
      daysLeft: 0,
    };
  }

  const daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  if (daysLeft <= 7) {
    return {
      status: 'expiring',
      statusLabel: daysLeft === 1 ? 'Wygasa dziś' : `Wygasa za ${daysLeft} dni`,
      detailLabel: `Do ${new Date(expiryMs).toLocaleDateString('pl-PL')}`,
      daysLeft,
    };
  }

  return {
    status: 'ready',
    statusLabel: 'Gotowy',
    detailLabel: `Wygasa za ${daysLeft} dni`,
    daysLeft,
  };
}

export function parseGitHubRepoInput(raw: string): { owner: string; repo: string } | null {
  const trimmed = raw
    .trim()
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '');
  if (!trimmed) return null;

  // Handle full GitHub URLs
  const urlMatch = trimmed.match(
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([a-zA-Z0-9._-]+)\/([a-zA-Z0-9._-]+)(?:\/.*)?$/i,
  );
  if (urlMatch) {
    const owner = urlMatch[1];
    const repo = urlMatch[2].replace(/\.git$/i, '');
    if (owner && repo && owner !== '.' && owner !== '..' && repo !== '.' && repo !== '..') {
      return { owner, repo };
    }
    return null;
  }

  // Handle owner/repo shorthand
  const shortMatch = trimmed.match(/^([a-zA-Z0-9._-]+)\/([a-zA-Z0-9._-]+)$/);
  if (shortMatch) {
    const owner = shortMatch[1];
    const repo = shortMatch[2].replace(/\.git$/i, '');
    if (owner && repo && owner !== '.' && owner !== '..' && repo !== '.' && repo !== '..') {
      return { owner, repo };
    }
  }

  return null;
}

export function isSafeHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function getPlatformLabel(platform: ArtifactPlatform): string {
  switch (platform) {
    case 'android':
      return 'Android';
    case 'ios':
      return 'iOS';
    case 'windows':
      return 'Windows';
    case 'macos':
      return 'macOS';
    case 'linux':
      return 'Linux';
    case 'web':
      return 'Web / Dist';
    default:
      return 'Archiwum';
  }
}
