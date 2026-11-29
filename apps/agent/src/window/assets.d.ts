// The mascot vectors are bundled files (CSP `img-src 'self'`): the import is the file's URL.
declare module '*.svg' {
  const url: string;
  export default url;
}

// The agent's version, fixed at build time from package.json (vite.config.ts), shown in the footer.
declare const __APP_VERSION__: string;
