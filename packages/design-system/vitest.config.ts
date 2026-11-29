import { defineConfig } from 'vitest/config';

// Components are tested in jsdom; tokens.css is read as text by the token and contrast tests, never processed.
export default defineConfig({
  test: { environment: 'jsdom', css: false, setupFiles: ['./src/test-support/setup.ts'] },
});
