// The mascot vectors are bundled files (CSP `img-src 'self'`): the import is the file's URL.
declare module '*.svg' {
  const url: string;
  export default url;
}

// The agent's version, fixed at build time from package.json (vite.config.ts), shown in the footer.
declare const __APP_VERSION__: string;

// True in preview and staging builds, false in production (vite.config.ts, from D2RMM_CHANNEL): the diagnostics panel exists
// only where this is true.
declare const __DIAGNOSTICS_BUILD__: boolean;
