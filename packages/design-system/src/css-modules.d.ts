// The typings of a CSS module, shipped with the package: a consumer compiles this source and must find them without
// depending on a bundler's client types.
declare module '*.module.css' {
  const classes: { readonly [className: string]: string };
  export default classes;
}
