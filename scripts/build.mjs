#!/usr/bin/env node
/**
 * Builds `lib/client.js` — the browser half of sidebar-fold — from the vendored
 * upstream sources in `src/client/`.
 *
 * The upstream package (`@deepseek-ai/dsh-client-ui-workspace`) ships
 * `lib/client.js` as a module-table bundle: a single
 * `window.__ModuleLoader__.load({ id, factory })` call whose factory returns the
 * CommonJS exports (`apply`, `inject`). This script reproduces that envelope
 * with esbuild:
 *
 *  - upstream sources are bundled in-tree (edits live in `src/client/`), so a
 *    DSH upgrade is a source diff, not a string-anchor hunt;
 *  - `react`, `react/jsx-runtime` and the three module-table packages the
 *    upstream bundle requires stay external — the build fails if any other
 *    `require(id)` appears, because that would be a runtime miss;
 *  - CSS modules go through esbuild's `local-css` loader and the emitted CSS is
 *    inlined into one `<style data-plugin-css=…>` tag at factory time, exactly
 *    where upstream injects its per-file tags;
 *  - a generated banner carries the upstream MIT notice.
 *
 * Usage:
 *   node scripts/build.mjs                      # writes lib/client.js
 *   node scripts/build.mjs --out <file>         # out-of-tree build (drafts, spikes)
 *   node scripts/build.mjs --test-out <file>    # same bundle + `__test` internals
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { globSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const PACKAGE_ID = pkg.name

/**
 * Module-table ids the bundle may `require(...)`. This is exactly the set the
 * upstream 0.2.2-rc.5 bundle requires; anything else must be bundled in-tree.
 */
const EXTERNAL = [
  'react',
  'react/jsx-runtime',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-primitives',
]

/**
 * Upstream packages that ship pure, browser-safe code and are inlined by the
 * shipped bundle instead of being requested from the module table. Copies live
 * in `src/vendor/`; see `UPSTREAM.md`.
 */
const INLINE = {
  '@deepseek-ai/dsh-util-values': 'src/vendor/dsh-util-values/index.ts',
  '@deepseek-ai/dsh-util-workspace-path': 'src/vendor/dsh-util-workspace-path/index.ts',
  '@deepseek-ai/dsh-api-workspace-controller/default-workspace': 'src/vendor/default-workspace.ts',
}

/** Route every `@deepseek-ai/*` request to the module table or a vendored copy. */
const upstreamResolution = {
  name: 'upstream-resolution',
  setup(build) {
    build.onResolve({ filter: /^@deepseek-ai\// }, (args) => {
      if (EXTERNAL.includes(args.path)) return { path: args.path, external: true }
      const inline = INLINE[args.path]
      if (inline !== undefined) return { path: join(root, inline) }
      throw new Error(
        `unexpected "@deepseek-ai" import "${args.path}" (from ${args.importer}); `
        + 'add it to EXTERNAL or INLINE in scripts/build.mjs',
      )
    })
  },
}

/** Internals the fixture tests drive directly; only built into the test bundle. */
const TEST_ENTRY = [
  "export * from './src/client/index.ts'",
  "export { SessionTree, watermarkRows } from './src/client/rows/WorkspaceBrowser.tsx'",
  "export { ProjectRow, SessionNodeItem } from './src/client/rows/Rows.tsx'",
  "export { deriveGroups, sessionNode } from './src/client/tree.ts'",
].join('\n')

const BANNER = [
  '/*!',
  ` * sidebar-fold — modified copy of ${'@deepseek-ai/dsh-client-ui-workspace'} 0.2.2-rc.5`,
  ' * Upstream: https://github.com/deepseek-ai/deepseek-harness (packages/client/ui-workspace)',
  ' * MIT License · Copyright (c) 2026 DeepSeek · full text in vendor/LICENSE',
  ' * Modified per src/client/ (source fork); change list in UPSTREAM.md',
  ' */',
  '',
].join('\n')

/** The `<style>` tag the factory injects; the loader claims it for this plugin. */
const STYLE_ID = `${PACKAGE_ID}/client.js`
const cssInjection = (css) => [
  `const __sidebarFoldCss=${JSON.stringify(css)};`,
  '(function(){',
  `const tagId=${JSON.stringify(STYLE_ID)};`,
  'if(document.querySelector("style[data-plugin-css="+JSON.stringify(tagId)+"]")!==null)return;',
  'const tag=document.createElement("style");',
  `tag.dataset.plugin=${JSON.stringify(PACKAGE_ID)};`,
  'tag.dataset.pluginCss=tagId;',
  'tag.textContent=__sidebarFoldCss;',
  'document.head.appendChild(tag)',
  '})();',
].join('')

/**
 * Wrap the bundled CommonJS body in the module-table envelope.
 * @param js - esbuild's CommonJS output.
 * @param css - the emitted stylesheet text (may be empty).
 * @returns the file contents to write.
 */
function wrap(js, css) {
  return [
    BANNER,
    `window.__ModuleLoader__.load({id:\`${PACKAGE_ID}\`,factory:require=>{`,
    'var module={exports:{}};var exports=module.exports;',
    css === '' ? '' : cssInjection(css),
    js,
    'Object.defineProperty(module.exports,Symbol.toStringTag,{value:`Module`});',
    'return module.exports}});',
    '',
  ].join('\n')
}

/**
 * Bundle one entry and return the wrapped text plus the raw CSS.
 * @param test - when true, add the `__test` internals exports.
 */
async function bundle(test) {
  const result = await esbuild.build({
    absWorkingDir: root,
    ...(test
      ? { stdin: { contents: TEST_ENTRY, resolveDir: root, sourcefile: 'sidebar-fold-test-entry.ts', loader: 'ts' } }
      : { entryPoints: ['src/client/index.ts'] }),
    outfile: join(root, 'lib', 'client.js'),
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'browser',
    target: ['chrome110', 'firefox115', 'safari16'],
    jsx: 'automatic',
    loader: { '.module.css': 'local-css', '.css': 'css' },
    external: EXTERNAL,
    plugins: [upstreamResolution],
    minifyWhitespace: true,
    minifySyntax: true,
    minifyIdentifiers: false,
    keepNames: true,
    charset: 'utf8',
    legalComments: 'none',
    logLevel: 'warning',
  })
  const jsFile = result.outputFiles.find((file) => file.path.endsWith('.js'))
  const cssFile = result.outputFiles.find((file) => file.path.endsWith('.css'))
  if (jsFile === undefined) throw new Error('build: esbuild emitted no JavaScript')
  return { js: jsFile.text, css: cssFile?.text ?? '' }
}

/** Fail the build rather than ship a bundle that requests a missing module-table row. */
function assertRequires(code) {
  const ids = new Set()
  for (const match of code.matchAll(/require\(\s*"([^"]+)"\s*\)/gu)) ids.add(match[1])
  for (const id of ids) {
    if (!EXTERNAL.includes(id)) throw new Error(`build: bundle requires "${id}", which is not in EXTERNAL`)
  }
  for (const id of EXTERNAL) {
    if (id === 'react' || id === 'react/jsx-runtime') continue
    if (!ids.has(id) && id !== '@deepseek-ai/dsh-client-store') {
      // allow a future upstream to drop an import; nothing to do but report it
      console.warn(`build: EXTERNAL lists "${id}" but the bundle no longer requires it`)
    }
  }
  return [...ids].sort()
}

/**
 * Fail the build when a CSS-module class never reaches the emitted stylesheet,
 * or when the stylesheet carries a scoped class the bundle never uses. Local
 * names follow esbuild's `[name]_[local]` default: the file's basename plus the
 * class name, so a naming change fails the build instead of shipping
 * unstyled rows.
 * @param css - emitted stylesheet text.
 * @param code - wrapped bundle text.
 * @returns every expected scoped class name.
 */
function assertCssReferences(css, code) {
  if (css === '') return []
  const expected = []
  for (const file of globSync('src/client/**/*.module.css', { cwd: root })) {
    const prefix = basename(file).replace(/\.module\.css$/u, '')
    const source = readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//gu, '')
      .replace(/:global\((?:[^()]|\([^()]*\))*\)/gu, '')
    for (const match of source.matchAll(/\.([A-Za-z_][\w-]*)/gu)) {
      const name = `${prefix}_${match[1]}`
      if (expected.includes(name)) continue
      expected.push(name)
      if (!css.includes(`.${name}`)) throw new Error(`build: class ".${name}" is missing from the stylesheet`)
      if (!code.includes(`"${name}"`)) throw new Error(`build: class "${name}" is not referenced by the bundle`)
    }
  }
  return expected.sort()
}

const args = process.argv.slice(2)
const argValue = (name) => {
  const index = args.indexOf(name)
  return index === -1 ? undefined : args[index + 1]
}
const outfile = argValue('--out') ?? join(root, 'lib', 'client.js')
const testOut = argValue('--test-out')
// `--test-out` on its own is a test build: the tests must never rewrite the
// deployed artifact under lib/.
const writeProduction = testOut === undefined || argValue('--out') !== undefined

if (writeProduction) {
  const production = await bundle(false)
  const productionCode = wrap(production.js, production.css)
  assertRequires(productionCode)
  assertCssReferences(production.css, productionCode)
  await mkdir(dirname(outfile), { recursive: true })
  await writeFile(outfile, productionCode, 'utf8')
  console.log(`built ${outfile}: ${Buffer.byteLength(productionCode, 'utf8')} bytes`
    + ` (css ${Buffer.byteLength(production.css, 'utf8')} bytes)`)
}

if (testOut !== undefined) {
  const test = await bundle(true)
  const testCode = wrap(test.js, test.css)
  assertRequires(testCode)
  assertCssReferences(test.css, testCode)
  await mkdir(dirname(testOut), { recursive: true })
  await writeFile(testOut, testCode, 'utf8')
  console.log(`built ${testOut}: ${Buffer.byteLength(testCode, 'utf8')} bytes (test entry)`)
}
