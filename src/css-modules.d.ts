/**
 * Ambient declarations for the CSS-module imports of the vendored upstream
 * sources. The build bundles these through esbuild's `local-css` loader; this
 * file only makes editors and `tsc --noEmit` agree with that.
 */
declare module '*.module.css' {
  const classes: Readonly<Record<string, string>>
  export default classes
}
