// Sidebar-fold bundle regression: builds the browser half into a temp dir, loads
// it into the stub module environment (see lib/harness.mjs), drives the real
// SessionTree()/ProjectRow() render functions across fixtures, and — when the
// pre-source-fork artifact is still around — proves both bundles render the same.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import {
  buildTreeProps, findAria, findDotState, loadBundle, rerender, resetHooks, runAll, runOverflowInteraction,
  runScenario, serialize, firstDifference,
} from './lib/harness.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

/* ---------- build (never in-tree: lib/ is the deploy artifact) ---------- */
const temp = mkdtempSync(join(tmpdir(), 'sidebar-fold-test-'))
const testBundle = join(temp, 'client.test.js')
const build = spawnSync(process.execPath, [join(root, 'scripts', 'build.mjs'), '--test-out', testBundle], {
  cwd: root, encoding: 'utf8',
})
if (build.status !== 0) {
  console.error(build.stdout)
  console.error(build.stderr)
  throw new Error('build failed')
}
const { internals, exports: moduleExports, source, id } = loadBundle(testBundle, 'test')

/* ---------- fixtures ---------- */
const runs = runAll(internals)
const A = runs.A
const B = runs.B
const C = runs.C
const E1 = runs.E1
const E2 = runs.E2
const { warning: rowWarning, done: rowDone, ongoing: rowOngoing, none: rowNone } = runs.rows

/* ---------- waterfall base: three rows per Workspace ---------- */
const fourSessions = runScenario(internals, {
  workspaces: [{
    workspaceId: 'R1', path: 'C:\\t\\A', title: 'A', createdAt: '2026-01-01T00:00:00Z',
    sessionIds: ['a1', 'a2', 'a3', 'a4'],
  }],
  times: { a1: 9000, a2: 8900, a3: 8800, a4: 8700 },
  unread: [],
  running: [],
  groupExpansion: { R1: true },
})

const checks = []
const check = (label, ok) => checks.push([label, ok])

check('F: a Workspace shows three session rows and folds the fourth',
  fourSessions.sessionRows.length === 3 && !fourSessions.sessionRows.includes('a4'))

/* ---------- scenario A: folded rows raise the dot ---------- */
check('A: R1 row keeps the green dot (done outranks the running a54)', A.dotOf('R1') === 'done')
check('A: C1 row carries the amber dot (x1 asks, outranks x2 done)', A.dotOf('C1') === 'warning')
check('A: R2 row carries the green dot (b1)', A.dotOf('R2') === 'done')
check('A: C2 row carries the running dot (y1 is running)', A.dotOf('C2') === 'ongoing')
check('A: R3 has no dot', A.hasRow('R3') && A.dotOf('R3') === undefined)
check('A: R4 folded away (no row of its own)', !A.hasRow('R4'))
check('A: C4 folded away (no row of its own)', !A.hasRow('C4'))
check('A: R5 folded away (no row of its own)', !A.hasRow('R5'))
check('A: a55 not rendered as a session row', !A.sessionRows.includes('a55'))
check('A: the folded-root overflow row exists', A.overflow.length === 1)
check('A: the folded-root overflow row carries the amber dot', A.overflow[0] === 'warning')
check('A: only three Workspace rows survive the root cap (R1, R2, R3)',
  A.rowKeys.filter(key => ['R1', 'R2', 'R3', 'R4', 'R5'].includes(key)).length === 3)

/* ---------- scenario B: everything visible ---------- */
check('B: no Workspace dot when its sessions are rendered', B.dotOf('R1') === undefined && B.dotOf('R2') === undefined)
check('B: pending / unread / running sessions are rendered by the raised watermark',
  B.sessionRows.includes('a2') && B.sessionRows.includes('b2') && B.sessionRows.includes('a3'))
check('B: no overflow row', B.overflow.length === 0)

/* ---------- scenario C: archived attention ---------- */
check('C: archived attention raises no dot', C.hasRow('R1') && C.dotOf('R1') === undefined)

/* ---------- scenario D: the row renders the dot ---------- */
check('D: warning row renders an amber dot with the attention label',
  findDotState(rowWarning) === 'warning' && findAria(rowWarning, 'workspaces.attention'))
check('D: done row renders the green dot with the completed label',
  findDotState(rowDone) === 'done' && findAria(rowDone, 'status.completed'))
check('D: ongoing row renders the running dot with the running label',
  findDotState(rowOngoing) === 'ongoing' && findAria(rowOngoing, 'status.running'))
check('D: no dot for an undefined state', findDotState(rowNone) === undefined)

/* ---------- scenario E: nested stops ---------- */
check('E1: running dot stops at the visible collapsed parent', E1.dotOf('C1') === 'ongoing')
check('E1: the outer row does not double-show the same dot', E1.dotOf('R1') === undefined)
check('E2: running dot climbs past the folded parent to the outermost visible row', E2.dotOf('R1') === 'ongoing')
check('E2: the folded parent keeps no row of its own', !E2.hasRow('C4'))

/* ---------- interactivity: both caps reveal on click ---------- */
const steps = runOverflowInteraction(internals)
const [initial, rootsExpanded, childrenExpanded, rootsCollapsed] = steps
check('I: initial view keeps the root cap (P4 folded) and raises its dot on the overflow row',
  !initial.rowKeys.includes('P4') && initial.overflowDot[0] === 'done')
check('I: root overflow reveals every root and moves the dot onto P4',
  rootsExpanded.rowKeys.includes('P4') && rootsExpanded.overflowDot[0] === undefined
  && rootsExpanded.dots.P4 === 'done')
check('I: the child cap folds P1 to three children plus one overflow row',
  initial.rowKeys.filter(key => /^C\d$/u.test(key)).length === 3)
check('I: the child overflow reveals all five children',
  childrenExpanded.rowKeys.filter(key => /^C\d$/u.test(key)).length === 5)
check('I: collapsing the root list folds P4 again', !rootsCollapsed.rowKeys.includes('P4'))

/* ---------- global pinned section: nested Workspace, folded group ---------- */
const pinnedFixture = (overrides = {}) => buildTreeProps({
  workspaces: [
    { workspaceId: 'P', path: 'C:\\t\\P', title: 'P', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['p1', 'p2'] },
    { workspaceId: 'PC', path: 'C:\\t\\P\\c', title: 'C', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['pc1', 'pc2'] },
  ],
  times: { p1: 9000, p2: 8000, pc1: 9500, pc2: 7000 },
  unread: [],
  current: 'p1',
  pinnedIds: ['pc1'],
  ...overrides,
})
const pinnedCollapsed = (() => {
  resetHooks()
  return rerender(internals, pinnedFixture())
})()
check('P1: a pinned Session of a folded child Workspace leads the whole region in its own section',
  pinnedCollapsed.treeOrder[0] === 'pinned:header'
  && pinnedCollapsed.treeOrder[1] === 'session:pc1')
check('P1: the pinned row renders exactly once', pinnedCollapsed.sessionRows.filter(id => id === 'pc1').length === 1)
check('P1: the pinned row carries its owning Workspace label',
  pinnedCollapsed.nodeOf('pc1')?.workspaceLabel === 'C')
const pinnedExpanded = (() => {
  resetHooks()
  return rerender(internals, pinnedFixture({ groupExpansion: { P: true, PC: true } }))
})()
check('P1b: an expanded group no longer duplicates the pinned row',
  pinnedExpanded.sessionRows.filter(id => id === 'pc1').length === 1
  && pinnedExpanded.sessionRows.includes('pc2'))
const archivedOnlyPinned = (() => {
  resetHooks()
  return rerender(internals, pinnedFixture({ archivedFilter: 'only', archivedIds: ['p2'] }))
})()
check('P1c: the archived-only filter hides the pinned section', !archivedOnlyPinned.treeOrder.includes('pinned:header'))

/* ---------- Workspace pins: promote and keep visible ---------- */
const workspacePinFixture = (overrides = {}) => buildTreeProps({
  workspaces: [
    { workspaceId: 'R1', path: 'C:\\t\\A', title: 'A', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['a1'] },
    { workspaceId: 'C1', path: 'C:\\t\\A\\x', title: 'x', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['x1'] },
    { workspaceId: 'C2', path: 'C:\\t\\A\\y', title: 'y', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['y1'] },
    { workspaceId: 'R2', path: 'C:\\t\\B', title: 'B', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['b1'] },
  ],
  times: { a1: 9000, x1: 3000, y1: 2000, b1: 8000 },
  unread: [],
  // The current Session lives in the other root, so A's subtree stays folded:
  // the promotion check is about a pinned child leaving a closed parent.
  current: 'b1',
  pinnedWorkspaceIds: ['C2'],
  ...overrides,
})
const workspacePinView = (() => {
  resetHooks()
  return rerender(internals, workspacePinFixture())
})()
check('W1: a pinned child Workspace is promoted to the root and leads the list',
  workspacePinView.treeOrder[0].startsWith('ws:C2') && workspacePinView.hasRow('R1'))
check('W1: the promoted Workspace left its folded parent', !workspacePinView.hasRow('C1'))
check('W1: the pinned row exposes its pin state, unpinned rows do not claim one',
  workspacePinView.pinOf('C2')?.pinned === true && workspacePinView.pinOf('R1')?.pinned === false)
const rootCapFixture = (overrides = {}) => ({
  workspaces: ['R1', 'R2', 'R3', 'R4', 'R5'].map((id, index) => ({
    workspaceId: id,
    path: `C:\\t\\${id}`,
    title: id,
    createdAt: '2026-01-01T00:00:00Z',
    sessionIds: [id + 's'],
  })),
  times: { R1s: 500, R2s: 400, R3s: 300, R4s: 200, R5s: 100 },
  unread: [],
  current: 'R1s',
  pinnedWorkspaceIds: ['R5'],
  ...overrides,
})
const rootCapView = (() => {
  resetHooks()
  return rerender(internals, buildTreeProps(rootCapFixture()))
})()
check('W2: a pinned root Workspace bypasses the "show more" cap and leads',
  rootCapView.hasRow('R5') && rootCapView.treeOrder[0].startsWith('ws:R5'))
const flatGroupsView = (() => {
  resetHooks()
  return rerender(internals, { ...buildTreeProps(rootCapFixture()), nestWorkspaces: false })
})()
check('W3: the flat grouped view also leads with the pinned Workspace',
  flatGroupsView.hasRow('R5') && flatGroupsView.treeOrder[0].startsWith('ws:R5'))

/* ---------- bundle hygiene ---------- */
const requires = [...new Set([...source.matchAll(/require\(\s*"([^"]+)"\s*\)/gu)].map(match => match[1]))].sort()
const ALLOWED = [
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-primitives',
  'react',
  'react/jsx-runtime',
]
check('H: the module id is the package name', id === pkg.name)
check('H: the factory exports apply and inject',
  typeof moduleExports.apply === 'function' && Array.isArray(moduleExports.inject))
check('H: every require() has a module-table row', requires.every(name => ALLOWED.includes(name)))
check('H: the bundle carries no reload guard',
  !source.includes('__dshSidebarFoldBooted') && !source.includes('location.reload'))
check('H: the bundle carries the upstream MIT banner', source.startsWith('/*!') && source.includes('MIT License'))
check('H: the bundle is valid CommonJS-free module-table code', source.includes('__ModuleLoader__.load({id:'))

/* ---------- equivalence with the shipped pre-fork artifact ---------- */
const legacyCandidates = [join(root, 'lib', 'client.js.legacy'), join(root, 'lib', 'client.js')]
const legacyFile = legacyCandidates.find(file => existsSync(file)
  && readFileSync(file, 'utf8').includes('exports.apply=apply;'))
if (legacyFile !== undefined) {
  const legacy = loadBundle(legacyFile, 'legacy')
  const legacyRuns = runAll(legacy.internals)
  const diffs = []
  for (const scenario of Object.keys(legacyRuns)) {
    const diff = firstDifference(serialize(legacyRuns[scenario]), serialize(runs[scenario]))
    if (diff !== undefined) diffs.push(`${scenario} @ ${diff.path}`)
  }
  const legacySteps = runOverflowInteraction(legacy.internals)
  const stepDiff = firstDifference(serialize(legacySteps), serialize(steps))
  if (stepDiff !== undefined) diffs.push(`overflow-interaction @ ${stepDiff.path}`)
  check(`EQ: renders identically to ${legacyFile.endsWith('.legacy') ? 'the legacy artifact' : 'the shipped 0.4.0 artifact'}`,
    diffs.length === 0)
  check('EQ: registers the same Cordis services in the same order',
    JSON.stringify(legacy.exports.inject) === JSON.stringify(moduleExports.inject))
  if (diffs.length > 0) console.log('  equivalence differences:', diffs.join('; '))
} else {
  console.log('note: no pre-fork artifact found (lib/client.js.legacy), skipping the equivalence diff')
}

/* ---------- report ---------- */
let failed = 0
for (const [label, ok] of checks) {
  console.log((ok ? 'PASS ' : 'FAIL ') + label)
  if (!ok) failed += 1
}
console.log(failed === 0 ? `\nall ${checks.length} checks passed` : `\n${failed} of ${checks.length} check(s) failed`)
process.exit(failed === 0 ? 0 : 1)
