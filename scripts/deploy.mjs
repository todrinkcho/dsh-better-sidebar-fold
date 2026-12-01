#!/usr/bin/env node
/**
 * Deploy (or roll back) the browser half of sidebar-fold under `lib/`.
 *
 * Writing `lib/client.js` while DSH is running is not hot-safe: this bundle
 * owns the whole `sidebar.workspaces` slot, so client-hmr re-materialising it
 * cascades into every plugin that injects `uiWorkspace` (the sidebar can come
 * apart, or the page can stall on "Loading plugins…"). The only supported way
 * to pick up a new bundle is to restart DSH, so this script:
 *
 *   1. builds into `lib/client.js.next` (the live file is untouched);
 *   2. syntax-checks the build;
 *   3. keeps the current `lib/client.js` as `lib/client.js.prev` (one-step
 *      rollback) and copies it to `_backup/sidebar-fold-<ts>-pre-deploy`;
 *   4. atomically renames the new file into place.
 *
 * `--rollback` undoes step 3/4: the current file is parked as
 * `lib/client.js.rejected-<ts>` and `lib/client.js.prev` is restored.
 *
 * Both paths expect a DSH restart afterwards.
 */
import { copyFile, mkdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const live = join(root, 'lib', 'client.js')
const next = join(root, 'lib', 'client.js.next')
const prev = join(root, 'lib', 'client.js.prev')
const backupRoot = join(root, '..', '_backup')
const stamp = new Date().toISOString().replace(/[:.]/gu, '-').slice(0, 19)

const run = (args) => {
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' })
  if (result.status !== 0) throw new Error(`${args.join(' ')} exited with ${result.status}`)
}
const exists = (path) => stat(path).then(() => true, () => false)

const rollback = process.argv.includes('--rollback')

if (rollback) {
  if (!(await exists(prev))) throw new Error(`no rollback artifact at ${prev}`)
  if (await exists(live)) await rename(live, join(root, 'lib', `client.js.rejected-${stamp}`))
  await rename(prev, live)
  console.log(`rolled lib/client.js back to the previous build (rejected copy kept as client.js.rejected-${stamp})`)
  console.log('now restart DSH — a page refresh is not enough')
  process.exit(0)
}

console.log('1/4 build → lib/client.js.next')
run([join(root, 'scripts', 'build.mjs'), '--out', next])

// Parse it the way the browser does — as a classic script. (`node --check`
// refuses the ".next" extension, and would parse .js as ESM in this package.)
console.log('2/4 syntax check')
const built = await readFile(next, 'utf8')
try {
  new vm.Script(built, { filename: next })
} catch (error) {
  throw new Error(`syntax check failed: ${error.message}`)
}
if (!built.includes('__ModuleLoader__.load({id:')) throw new Error('built file is not a client bundle')

const size = (await readFile(next)).byteLength
console.log(`3/4 park the current build (${size} bytes built)`)
if (await exists(live)) {
  await copyFile(live, prev)
  await mkdir(backupRoot, { recursive: true })
  const frozen = join(backupRoot, `sidebar-fold-${stamp}-pre-deploy`)
  await mkdir(frozen, { recursive: true })
  await copyFile(live, join(frozen, 'client.js'))
  console.log(`    current build → lib/client.js.prev and ${frozen}`)
} else {
  console.log('    no live build yet; nothing to park')
}

console.log('4/4 swap')
await rename(next, live)
await rm(next, { force: true })
console.log(`deployed ${size} bytes to lib/client.js`)
console.log('')
console.log('NEXT: restart DSH (client bundle swap is not hot-safe). Do not just refresh the page.')
console.log('To undo after the restart: node scripts/deploy.mjs --rollback, then restart again.')
