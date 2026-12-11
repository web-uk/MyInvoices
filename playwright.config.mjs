import {defineConfig,devices} from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  use: {...devices['iPhone 15 Pro'], browserName: 'webkit', baseURL: 'http://127.0.0.1:8178'},
  webServer: {
    command: 'node tests/serve.mjs',
    url: 'http://127.0.0.1:8178',
  },
});
