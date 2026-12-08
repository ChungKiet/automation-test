import { defineConfig, devices } from '@playwright/test';
import { API_URL, WEB_URL } from './support/env';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 4 : undefined,
  timeout: 60_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ['junit', { outputFile: 'test-results/junit.xml' }],
  ],
  use: {
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'api',
      testDir: './tests/api',
      use: { baseURL: API_URL, extraHTTPHeaders: { Accept: 'application/json' } },
    },
    {
      name: 'web',
      testDir: './tests/web',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: WEB_URL,
        locale: 'vi-VN',
        screenshot: 'only-on-failure',
        video: 'retain-on-failure',
      },
    },
    // Cross-browser: run the critical smoke journey + accessibility checks on Firefox and WebKit too.
    // (The full web suite runs on Chromium above; re-running every test on 3 engines adds little signal.)
    {
      name: 'web-firefox',
      testDir: './tests/web',
      grep: /@smoke|@a11y/,
      use: { ...devices['Desktop Firefox'], baseURL: WEB_URL, locale: 'vi-VN', screenshot: 'only-on-failure' },
    },
    {
      name: 'web-webkit',
      testDir: './tests/web',
      grep: /@smoke|@a11y/,
      use: { ...devices['Desktop Safari'], baseURL: WEB_URL, locale: 'vi-VN', screenshot: 'only-on-failure' },
    },
    {
      // Real Android device via Appium. One phone → serial execution. Excluded from default runs.
      name: 'mobile',
      testDir: './tests/mobile',
      fullyParallel: false,
      timeout: 240_000,
      // Real consumer phone: on this MediaTek/ColorOS device a system SIGQUIT (stack-dump request) is
      // occasionally turned into a kill by the vendor `apitrace` hook during app start-up. One retry;
      // anything that needed it is reported as "flaky", never hidden.
      retries: 1,
    },
  ],
});
