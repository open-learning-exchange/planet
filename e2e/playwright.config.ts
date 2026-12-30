import { defineConfig, devices } from '@playwright/test';

import { admin, appUrl, couchUrl, gatewayPort, gatewayUrl } from './stack';

export default defineConfig({
  testDir: '.',
  // Not .spec.ts, which belongs to Vitest
  testMatch: '*.e2e.ts',
  outputDir: './test-results',
  globalSetup: './global-setup.ts',
  fullyParallel: true,
  workers: 2,
  timeout: 60000,
  expect: { timeout: 10000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [ [ 'github' ], [ 'list' ], [ 'html', { open: 'never', outputFolder: './report' } ] ] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: appUrl,
    actionTimeout: 15000,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure'
  },
  webServer: [
    {
      command: 'npm start',
      cwd: '../gateway',
      url: gatewayUrl,
      reuseExistingServer: !process.env.CI,
      env: {
        SERVE_PORT: String(gatewayPort),
        COUCHDB_HOST: couchUrl,
        COUCHDB_USER: admin.name,
        COUCHDB_PASS: admin.password,
        CORS_ORIGINS: appUrl
      }
    },
    {
      command: `npx ng serve --configuration e2e --host localhost --port ${new URL(appUrl).port} --watch false`,
      cwd: '..',
      url: appUrl,
      reuseExistingServer: !process.env.CI,
      timeout: 240000
    }
  ]
});
