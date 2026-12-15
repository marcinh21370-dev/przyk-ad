import { defineConfig } from '@playwright/test';

// E2E against the production build (service worker, CSP, bundled .wasm), the way it is deployed.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4173/', viewport: { width: 412, height: 915 }, trace: 'off' },
  // Camera tests decode video with WASM on the CPU: run them after the rest so scanner keystroke timing is not starved.
  projects: [
    { name: 'app', testIgnore: /(vision|offline-camera)\.spec\.ts/ },
    { name: 'camera', testMatch: /(vision|offline-camera)\.spec\.ts/, dependencies: ['app'] },
  ],
  webServer: {
    command: 'npm run build && npm run preview',
    url: 'http://localhost:4173/',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
