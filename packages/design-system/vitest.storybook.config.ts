import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

// Every story is a test (ADR 041, DSY-12): it renders in real Chromium, its `play` function runs, and axe checks it
// (a11y `test: 'error'` in .storybook/preview.ts), so a violation fails the run.
// Chromium refuses to start as root without --no-sandbox (a container); a CI runner is not root.
const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;

export default defineConfig({
  plugins: [storybookTest({ configDir: '.storybook' })],
  test: {
    name: 'stories',
    include: [],
    setupFiles: ['./.storybook/vitest.setup.ts'],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright({ launchOptions: asRoot ? { args: ['--no-sandbox'] } : {} }),
      instances: [{ browser: 'chromium' }],
    },
  },
});
