/** Dotted version inside a tag or version name: "a0.24.3" -> [0, 24, 3]. */
function parseVersion(text: string): number[] | null {
  const match = text.match(/\d+(?:\.\d+)+/);
  return match ? match[0].split('.').map(Number) : null;
}

/** Positive when a is newer; null when the two cannot be compared. */
export function compareVersions(a: string, b: string): number | null {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return null;
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
