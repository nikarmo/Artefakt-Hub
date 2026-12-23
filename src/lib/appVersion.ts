declare const __APP_VERSION__: string;
declare const __APP_BUILD__: string;
declare const __APP_COMMIT__: string;
declare const __APP_BUILD_DATE__: string;

export interface AppVersionInfo {
  version: string;
  buildNumber: string;
  commitSha: string;
  buildDate: string;
  shortLabel: string;
  fullLabel: string;
}

const version = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.2.0';
const buildNumber = typeof __APP_BUILD__ !== 'undefined' ? __APP_BUILD__ : 'dev';
const commitSha = typeof __APP_COMMIT__ !== 'undefined' ? __APP_COMMIT__ : 'local';
const buildDate = typeof __APP_BUILD_DATE__ !== 'undefined' ? __APP_BUILD_DATE__ : '';

const buildSuffix = buildNumber === 'dev' ? 'dev' : `b${buildNumber}`;
const shortLabel = `v${version}+${buildSuffix}`;
const fullLabel =
  commitSha && commitSha !== 'local'
    ? `v${version}+${buildSuffix} (${commitSha})`
    : `v${version}+${buildSuffix}`;

export const APP_VERSION_INFO: AppVersionInfo = {
  version,
  buildNumber,
  commitSha,
  buildDate,
  shortLabel,
  fullLabel,
};
