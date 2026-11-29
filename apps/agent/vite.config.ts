import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// The window shows the agent's version in its footer; tauri.conf.json takes the same one from this package.json (AGS-04).
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

// Vite builds the window into dist/, which Tauri serves as frontendDist (design.md § UI). Vitest runs the window
// tests in jsdom.
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  define: { __APP_VERSION__: JSON.stringify(version) },
  // One React for the app and the design system, whatever the install layout (the package is consumed as source).
  resolve: { dedupe: ['react', 'react-dom'] },
  // The CSP says `img-src 'self'`: no asset is inlined as a data: URL (the mascot).
  build: { outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 0 },
  test: { environment: 'jsdom' },
});
