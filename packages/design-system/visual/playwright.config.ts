import { defineConfig } from '@playwright/test';

// The visual snapshots of the design system (ADR 041, DSY-13): one screenshot of every story, at a desktop width and at
// 390 px, compared with the committed baselines (drawn UI only, never game art). The screenshots a run takes are always
// written to visual/actual/, so a CI run can upload them: the first baselines are taken from that artifact.
const PORT = 6101;
const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;

export default defineConfig({
  testDir: '.',
  testMatch: 'stories.visual.ts',
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{arg}{ext}',
  outputDir: './diff',
  fullyParallel: true,
  forbidOnly: true,
  // A missing baseline is a failure that writes nothing; `--update-snapshots=all` (the dispatch) is the only way to write one.
  updateSnapshots: 'none',
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    deviceScaleFactor: 1,
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    launchOptions: asRoot ? { args: ['--no-sandbox'] } : {},
  },
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.002, animations: 'disabled', caret: 'hide' } },
  webServer: {
    command: `node serve.mjs ${PORT}`,
    cwd: import.meta.dirname,
    url: `http://127.0.0.1:${PORT}/index.json`,
    reuseExistingServer: true,
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 720 } } },
    { name: 'phone', use: { viewport: { width: 390, height: 844 } } },
  ],
});
