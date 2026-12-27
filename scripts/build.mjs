/**
 * Builds plugins into their `lib`: `index.js` for the Host and `client.js` for dsh's browser module table, with the
 * licenses of the packages that are copied into the latter.
 * Usage: node scripts/build.mjs [directory…]; without any, all of them.
 */
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const top = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const directories = process.argv.length > 2 ? process.argv.slice(2) : ['packages/md-editor', 'packages/md-comments', 'packages/quick-chat', 'packages/agent-note']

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

/** Write down the license of each package that `client.js` has code of. */
const licenses = {
  name: 'licenses',
  setup({ initialOptions, onEnd }) {
    onEnd(({ metafile }) => {
      const [output] = Object.values(metafile?.outputs ?? {})
      if (output === undefined) return
      const packages = new Map()
      for (const [file, { bytesInOutput }] of Object.entries(output.inputs)) {
        const directory = /^.*\/node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/.exec(resolve(top, file))?.[0]
        if (directory === undefined || bytesInOutput === 0) continue
        const { name, version } = JSON.parse(readFileSync(resolve(directory, 'package.json'), 'utf8'))
        const license = readdirSync(directory).find(entry => /^licen[cs]e/i.test(entry))
        if (license === undefined) throw new Error(`${name} comes without its license.`)
        packages.set(`${name} ${version}`, readFileSync(resolve(directory, license), 'utf8').trim())
      }
      // Packages of one project share a text.
      const texts = Map.groupBy([...packages].sort(([a], [b]) => a < b ? -1 : 1), ([, text]) => text)
      writeFileSync(resolve(dirname(initialOptions.outfile), 'THIRD-PARTY-LICENSES.txt'), `client.js contains code of these packages.\n${[...texts].map(([text, group]) => `\n${'-'.repeat(80)}\n${group.map(([name]) => name).join('\n')}\n\n${text}\n`).join('')}`)
    })
  },
}

await Promise.all(directories.flatMap((directory) => {
  const root = resolve(top, directory)
  const { name, dsh } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
  rmSync(resolve(root, 'lib'), { recursive: true, force: true })
  return [
    build({
      entryPoints: [resolve(root, 'src/host.ts')],
      outfile: resolve(root, 'lib/index.js'),
      absWorkingDir: top,
      bundle: true,
      packages: 'external',
      platform: 'node',
      format: 'esm',
      target: 'node22',
      logLevel: 'warning',
    }),
    build({
      entryPoints: [resolve(root, 'src/client.ts')],
      outfile: resolve(root, 'lib/client.js'),
      bundle: true,
      minify: true,
      format: 'cjs',
      target: 'es2022',
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"production"' },
      // The page's one copy of each of these comes from dsh's shared module table, where a plugin can add others.
      external: ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', '@deepseek-ai/dsh-client-ui-primitives/client', ...dsh.client.external ?? []],
      plugins: [cssText, licenses],
      metafile: true,
      absWorkingDir: top,
      banner: { js: `window.__ModuleLoader__.load({id:${JSON.stringify(name)},factory:function(require){var module={exports:{}};var exports=module.exports;` },
      footer: { js: 'return module.exports;}});' },
      logLevel: 'warning',
    }),
  ]
}))
