// The mascot vectors are bundled files (CSP `img-src 'self'`): the import is the file's URL.
declare module '*.svg' {
  const url: string;
  export default url;
}
