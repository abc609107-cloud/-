import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sekka.auto',
  appName: 'سِكّة',
  webDir: 'www',
  server: {
    url: 'https://worker.abc609107.workers.dev/',
    cleartext: false,
    androidScheme: 'https'
  },
  android: {
    allowMixedContent: false
  }
};

export default config;
