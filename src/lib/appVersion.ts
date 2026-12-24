declare const __APP_VERSION__: string;
declare const __APP_BUILD__: string;
declare const __APP_BUILD_DATE__: string;
declare const __APP_IS_RELEASE_TAG__: boolean;

export interface AppVersionInfo {
  version: string;
  buildNumber: string;
  buildDate: string;
  isReleaseTag: boolean;
  shortLabel: string;
  fullLabel: string;
}

const version = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.4.2';
const buildNumber = typeof __APP_BUILD__ !== 'undefined' ? __APP_BUILD__ : 'dev';
const buildDate = typeof __APP_BUILD_DATE__ !== 'undefined' ? __APP_BUILD_DATE__ : '';
const isReleaseTag =
  typeof __APP_IS_RELEASE_TAG__ !== 'undefined' ? Boolean(__APP_IS_RELEASE_TAG__) : false;

const hasCiBuild = Boolean(buildNumber && buildNumber !== 'dev');
const shortLabel =
  !isReleaseTag && hasCiBuild ? `v${version}+b${buildNumber}` : `v${version}`;
const fullLabel = shortLabel;

export const APP_VERSION_INFO: AppVersionInfo = {
  version,
  buildNumber,
  buildDate,
  isReleaseTag,
  shortLabel,
  fullLabel,
};
