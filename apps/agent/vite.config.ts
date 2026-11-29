import { defineConfig } from 'vitest/config';

// Vite builds the window into dist/, which Tauri serves as frontendDist (design.md § UI). Vitest runs the window
// tests in jsdom.
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  // One React for the app and the design system, whatever the install layout (the package is consumed as source).
  resolve: { dedupe: ['react', 'react-dom'] },
  // The CSP says `img-src 'self'`: no asset is inlined as a data: URL (the mascot).
  build: { outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 0 },
  test: { environment: 'jsdom' },
});
