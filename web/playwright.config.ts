import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
  testDir: 'tests/e2e',
  reporter: [['list']],
  // one heavy job at a time on a PC that several sessions share (no queue in CI)
  globalSetup: './tests/tools/slot-setup.mjs',
  // SwiftShader renders on the CPU: parallel tests on a 2-core CI runner starve each other
  workers: process.env.CI ? 1 : undefined,
  // CI runners vary 3x in SwiftShader speed and sometimes fail to create a browser context: one retry
  retries: process.env.CI ? 1 : 0,
  // BASE: another build to compare with
  use: { baseURL: process.env.BASE ?? `http://localhost:${PORT}` },
  // (with BASE the other build has its own server)
  webServer: process.env.BASE
    ? undefined
    : {
        command: `npm run preview -- --port ${PORT} --strictPort`,
        url: `http://localhost:${PORT}`,
        reuseExistingServer: true,
        timeout: 60_000,
      },
  projects: [
    {
      name: 'chromium',
      // Software WebGL so tests also run on CI machines without a GPU.
      // On Windows use the installed (signed) Edge: Smart App Control may block Playwright's own Chromium.
      use: {
        ...devices['Desktop Chrome'],
        channel: process.env.PW_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
        launchOptions: { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] },
      },
    },
  ],
});
