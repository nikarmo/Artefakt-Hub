/** What an APK file name says about the processor it was built for. */
export type ApkFit = 'best' | 'incompatible' | null;

const UNIVERSAL_RANK = 100;
const UNMARKED_RANK = 200;
const INCOMPATIBLE_RANK = 1000;

const isApk = (name: string) => /\.apk$/i.test(name);

/** Android ABI names found in the file name; empty when it does not mention any. */
export function apkAbis(name: string): string[] {
  let rest = name.toLowerCase();
  const found: string[] = [];
  // 64-bit names go first and are cut out, because they contain the 32-bit ones.
  const rules: Array<[RegExp, string]> = [
    [/arm64([-_.]?v8a?)?|aarch64|armv8a?|v8a/g, 'arm64-v8a'],
    [/x86[-_.]?64|(?<![a-z0-9])(x64|amd64)(?![a-z0-9])/g, 'x86_64'],
    [/armeabi([-_.]?v7a?)?|armv7a?|arm32|armhf|v7a|(?<![a-z0-9])arm(?![a-z0-9])/g, 'armeabi-v7a'],
    [/(?<![a-z0-9])(x86|i[36]86)(?![0-9])/g, 'x86'],
  ];
  for (const [pattern, abi] of rules) {
    const next = rest.replace(pattern, ' ');
    if (next !== rest) found.push(abi);
    rest = next;
  }
  return found;
}

function rank(name: string, deviceAbis: string[]): number {
  const abis = apkAbis(name);
  if (abis.length === 0) {
    return /universal|noarch|(?<![a-z])(all|fat)(?![a-z])/i.test(name)
      ? UNIVERSAL_RANK
      : UNMARKED_RANK;
  }
  const positions = abis.map((abi) => deviceAbis.indexOf(abi)).filter((index) => index >= 0);
  return positions.length > 0 ? Math.min(...positions) : INCOMPATIBLE_RANK;
}

/** Marks files only when there is something to choose between. */
export function matchApks(names: string[], deviceAbis: string[]): Map<string, ApkFit> {
  const result = new Map<string, ApkFit>();
  if (deviceAbis.length === 0) return result;
  const ranked = names.filter(isApk).map((name) => ({ name, rank: rank(name, deviceAbis) }));
  const best = Math.min(...ranked.map((item) => item.rank));
  const differ = ranked.some((item) => item.rank !== best);
  for (const item of ranked) {
    if (item.rank === INCOMPATIBLE_RANK) result.set(item.name, 'incompatible');
    else if (differ && item.rank === best) result.set(item.name, 'best');
  }
  return result;
}

/** APKs worth installing on this device; more than one means the user has to choose. */
export function installableApks<T extends { name: string }>(files: T[], deviceAbis: string[]): T[] {
  const apks = files.filter((file) => isApk(file.name));
  const fits = matchApks(
    apks.map((file) => file.name),
    deviceAbis,
  );
  const best = apks.filter((file) => fits.get(file.name) === 'best');
  return best.length > 0 ? best : apks.filter((file) => fits.get(file.name) !== 'incompatible');
}
