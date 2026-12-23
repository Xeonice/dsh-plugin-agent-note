/** `scripts/build.mjs` turns a stylesheet import into its bundled text. */
declare module '*.css' {
  const text: string
  export default text
}
