/**
 * Builds plugins into their `lib`: `index.js` for the Host and `client.js` for dsh's browser module table.
 * Usage: node scripts/build.mjs [directory…]; without any, all of them.
 */
import { readFileSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const top = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const directories = process.argv.length > 2 ? process.argv.slice(2) : ['packages/md-editor', '.']

/** Bundle an imported stylesheet, its own `@import`s included, into a string export. */
const cssText = {
  name: 'css-text',
  setup({ onLoad }) {
    onLoad({ filter: /\.css$/ }, async ({ path }) => {
      const result = await build({ entryPoints: [path], bundle: true, minify: true, write: false, logLevel: 'error' })
      return { contents: result.outputFiles[0].text, loader: 'text' }
    })
  },
}

await Promise.all(directories.flatMap((directory) => {
  const root = resolve(top, directory)
  const { name, dsh } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
  rmSync(resolve(root, 'lib'), { recursive: true, force: true })
  return [
    build({
      entryPoints: [resolve(root, 'src/index.ts')],
      outfile: resolve(root, 'lib/index.js'),
      bundle: true,
      packages: 'external',
      platform: 'node',
      format: 'esm',
      target: 'node22',
      logLevel: 'warning',
    }),
    build({
      entryPoints: [resolve(root, 'src/client/index.ts')],
      outfile: resolve(root, 'lib/client.js'),
      bundle: true,
      minify: true,
      format: 'cjs',
      target: 'es2022',
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"production"' },
      // The page's one copy of each of these comes from dsh's shared module table, where a plugin can add others.
      external: ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', '@deepseek-ai/dsh-client-ui-primitives/client', ...dsh.client.external ?? []],
      plugins: [cssText],
      banner: { js: `window.__ModuleLoader__.load({id:${JSON.stringify(name)},factory:function(require){var module={exports:{}};var exports=module.exports;` },
      footer: { js: 'return module.exports;}});' },
      logLevel: 'warning',
    }),
  ]
}))
