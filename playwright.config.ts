import { defineConfig, devices } from '@playwright/test';

// End-to-end tests: a real browser opens the built app and taps through it
// like a cashier would. Run: npm run test:e2e
// Two copies of the app are built:
//  - port 4173, "e2e" mode: no online settings, so it runs as an offline-only
//    phone with the demo shop. Most tests use this one.
//  - port 4174, "e2e-online" mode: pretend online settings (.env.e2e-online).
//    The tests answer the Supabase calls themselves (error reports, admin page).
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    // A phone screen.
    ...devices['Pixel 7'],
    locale: 'en-US',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'npx vite build --mode e2e --outDir dist-e2e && node e2e/static-server.mjs dist-e2e 4173',
      url: 'http://localhost:4173',
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
    {
      command: 'npx vite build --mode e2e-online --outDir dist-e2e-online && node e2e/static-server.mjs dist-e2e-online 4174',
      url: 'http://localhost:4174',
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
  ],
});
