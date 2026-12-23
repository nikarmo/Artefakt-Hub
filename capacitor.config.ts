import type { CapacitorConfig } from '@capacitor/cli';

const serverUrl = process.env['CAPACITOR_SERVER_URL']?.trim();

const config: CapacitorConfig = {
  appId: 'app.artefakthub.android',
  appName: 'ArtefaktHub',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    ...(serverUrl
      ? {
          url: serverUrl,
          cleartext: false,
        }
      : {}),
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#000000',
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'disable',
      hidden: false,
    },
  },
};

export default config;
