/**
 * Test harness for the sidebar-fold client bundle: loads a built bundle into a
 * stub module environment (`window.__ModuleLoader__`, React hooks, jsx runtime,
 * primitive components, document) and drives the real render functions.
 *
 * Two bundle shapes are supported:
 *  - `mode: 'test'` — a bundle from `build.mjs --test-out`, which re-exports the
 *    internals the fixtures call;
 *  - `mode: 'legacy'` — a pre-source-fork `lib/client.js`, whose minified body
 *    only exposes `apply`/`inject`; the fixture exports are appended at the
 *    `exports.apply=apply;` anchor the old build always emitted.
 */
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const Fragment = Symbol('Fragment')
const makeElement = (type, props, key) => ({ type, props: props ?? {}, key, __el: true })
const jsxRuntime = { jsx: makeElement, jsxs: makeElement, jsxSource: makeElement, jsxDEV: makeElement, Fragment }

const react = {
  Fragment,
  useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
  useRef: (value) => ({ current: value }),
  useMemo: (fn) => fn(),
  useEffect: () => {},
  useLayoutEffect: () => {},
  useCallback: (fn) => fn,
  createContext: () => ({ Provider: () => null, Consumer: () => null }),
}

/** Every other module-table dependency answers with a callable proxy that renders nothing. */
const genericModule = () => {
  const target = function Stub() {}
  const proxy = new Proxy(target, {
    get(_target, prop) {
      if (prop === 'then') return undefined
      if (prop === Symbol.toPrimitive) return () => 'stub'
      if (prop === 'name') return 'Stub'
      const own = target[prop]
      return own === undefined ? proxy : own
    },
    apply: () => ({}),
  })
  return proxy
}

const requireStub = (id) => {
  if (id === 'react') return react
  if (id === 'react/jsx-runtime') return jsxRuntime
  return genericModule()
}

/** A `document` enough for the bundle's style injection and for render functions. */
const makeDocument = () => ({
  head: { appendChild: () => {} },
  body: { appendChild: () => {}, removeAttribute: () => {} },
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: () => ({
    style: {},
    dataset: {},
    setAttribute: () => {},
    appendChild: () => {},
    textContent: '',
  }),
})

/**
 * Evaluate one client bundle and return its exports (and the test internals).
 * @param file - absolute path of the bundle.
 * @param mode - `'test'` (build.mjs --test-out), `'legacy'` (pre-fork build) or
 *   `'production'` (the shipped artifact, which exposes only apply/inject).
 */
export function loadBundle(file, mode) {
  const source = readFileSync(file, 'utf8')
  let code = source
  const legacyAnchor = 'exports.apply=apply;'
  if (mode === 'legacy') {
    if (!code.includes(legacyAnchor)) throw new Error(`legacy bundle anchor missing in ${file}`)
    code = code.replace(legacyAnchor,
      'exports.__test={SessionTree,ProjectRow,deriveGroups,sessionNode,watermarkRows};' + legacyAnchor)
  }
  let captured
  const sandbox = {
    window: { __ModuleLoader__: { load: (mod) => { captured = mod } } },
    require: requireStub,
    console,
    document: makeDocument(),
    setTimeout,
    clearTimeout,
  }
  vm.createContext(sandbox)
  vm.runInContext(code, sandbox, { filename: file })
  if (captured === undefined) throw new Error(`bundle ${file} did not register a module`)
  const moduleExports = captured.factory(requireStub)
  const internals = mode === 'legacy' ? moduleExports.__test : moduleExports
  if (mode !== 'production') {
    for (const name of ['SessionTree', 'ProjectRow']) {
      if (typeof internals[name] !== 'function') throw new Error(`${file}: internals.${name} is missing`)
    }
  }
  return { source, id: captured.id, exports: moduleExports, internals }
}

/* ---------- fixture helpers (mirrors the pre-fork test) ---------- */
const NOW = 1_700_000_000_000
const mkSession = (id, updatedAt, current = false) => ({
  id,
  title: 'session ' + id,
  blank: false,
  running: false,
  updatedAt,
  cwd: 'C:\\t',
  origin: 'user',
  retainedBy: { mainView: current ? 1 : 0 },
})

/**
 * Stateful hook emulation so fixtures can click an overflow row and render
 * again, the way a remount-free state update would. Slots persist until
 * {@link resetHooks}; `useMemo`/effects intentionally keep no slot (their
 * recomputation is what the component does anyway).
 */
const hookSlots = []
let hookCursor = 0
react.useState = (init) => {
  const index = hookCursor++
  if (!(index in hookSlots)) hookSlots[index] = typeof init === 'function' ? init() : init
  return [hookSlots[index], (next) => {
    hookSlots[index] = typeof next === 'function' ? next(hookSlots[index]) : next
  }]
}
react.useRef = (value) => {
  const index = hookCursor++
  if (!(index in hookSlots)) hookSlots[index] = { current: value }
  return hookSlots[index]
}

/** Clear persisted hook state between fixtures. */
export function resetHooks() {
  hookSlots.length = 0
  hookCursor = 0
}

/**
 * Build the props the real SessionTree expects and render once.
 * @param internals - exports carrying SessionTree.
 * @param scenario - fixture description.
 */
export function runScenario(internals, scenario) {
  const props = buildTreeProps(scenario)
  resetHooks()
  hookCursor = 0
  const tree = internals.SessionTree(props)
  return summarizeTree(tree)
}

/**
 * Turn one rendered tree into the facts the assertions use.
 * @param tree - the element tree SessionTree returned.
 */
export function summarizeTree(tree) {
  const rows = new Map()
  const pins = new Map()
  const sessionRows = []
  const sessionNodes = new Map()
  const overflow = []
  const treeOrder = []
  const walk = (node) => {
    if (Array.isArray(node)) { node.forEach(walk); return }
    if (!node || typeof node !== 'object') return
    if (node.__el) {
      const name = typeof node.type === 'function' ? (node.type.name || '') : String(node.type)
      if (name === 'ProjectRowItem') {
        rows.set(node.props.group?.key, node.props.dot)
        pins.set(node.props.group?.key, node.props.pin)
        treeOrder.push(`ws:${node.props.group?.key}:dot=${String(node.props.dot)}`)
      }
      if (name === 'SessionNodeItem') {
        sessionRows.push(node.props.node?.id)
        sessionNodes.set(node.props.node?.id, node.props.node)
        treeOrder.push(`session:${node.props.node?.id}`)
      }
      if (node.type === 'button' && String(node.key ?? '').startsWith('overflow:workspaces')) {
        overflow.push(node)
        treeOrder.push('overflow:workspaces')
      }
      if (node.type === 'button' && String(node.key ?? '').startsWith('overflow:children:')) {
        treeOrder.push(`overflow:children:${String(node.key).slice('overflow:children:'.length)}`)
      }
      if (node.props?.['data-row-key'] === 'pinned:header') treeOrder.push('pinned:header')
      walk(node.props.children)
    }
  }
  walk(tree)
  return {
    tree,
    treeOrder,
    dotOf: (key) => rows.get(key),
    hasRow: (key) => rows.has(key),
    rowKeys: [...rows.keys()],
    sessionRows,
    /** The derived SessionNode of one rendered Session row (pin label, workspace tag, ...). */
    nodeOf: (id) => sessionNodes.get(id),
    /** One Workspace row's pin share, when the surface was given one. */
    pinOf: (key) => pins.get(key),
    overflow: overflow.map((node) => findDotState(node)),
    button: (key) => {
      let found
      const search = (node) => {
        if (found !== undefined) return
        if (Array.isArray(node)) { node.forEach(search); return }
        if (!node || typeof node !== 'object' || !node.__el) return
        if (node.key === key && node.type === 'button') { found = node; return }
        search(node.props.children)
      }
      search(tree)
      return found
    },
  }
}

/** Fold one fixture into the exact props SessionTree consumes. */
export function buildTreeProps(scenario) {
  const {
    workspaces, times, unread, pending = {}, running = [], groupExpansion = {},
    current = 'a1', archivedFilter = 'default', archivedIds = [], pinnedIds = [],
    pinnedWorkspaceIds,
  } = scenario
  const byId = {}
  const ids = []
  const statuses = new Map()
  for (const workspace of workspaces) {
    for (const id of workspace.sessionIds) {
      byId[id] = mkSession(id, NOW + (times[id] ?? 0), id === current)
      ids.push(id)
      statuses.set(id, {
        running: running.includes(id),
        completionUnread: unread.includes(id),
        ...(pending[id] === undefined ? {} : { pendingInteraction: { kind: pending[id] } }),
      })
    }
  }
  return {
    list: { byId, ids, phase: 'ready', projectionsBySession: {} },
    useSessionStatus: (select) => select(statuses),
    startSession: () => {},
    open: () => {},
    workspaces,
    ungroupedSessionIds: [],
    rowState: { archivedSessionIds: archivedIds, pinnedSessionIds: pinnedIds, archivedFilter },
    onLeaveArchivedOnly: () => {},
    workspaceReady: true,
    animationResetKey: 0,
    usePanelInfo: (select) => select({ activePanelId: null }),
    useSessionAccess: () => true,
    useWorkspaceAccess: () => true,
    onSessionRenameRequest: () => {},
    renderSlot: () => null,
    renderFactorySlot: () => null,
    useContextMenuTarget: () => false,
    useContextMenu: () => ({ getTriggerProps: () => ({}) }),
    insertWorkspaceBefore: () => Promise.resolve(),
    nestWorkspaces: true,
    // Only a scenario that asks for Workspace pins gets the pin share, so the
    // pin-free fixtures keep rendering exactly the legacy tree (the deep
    // equivalence check compares every prop the rows receive).
    ...(pinnedWorkspaceIds === undefined ? {} : {
      pinnedWorkspaceIds,
      onToggleWorkspacePin: () => {},
    }),
    groupExpansion,
    setGroupExpanded: () => {},
    setSessionOrder: () => {},
    home: 'C:\\t',
    t: (key) => key,
    revealSessionId: undefined,
    onSessionRevealed: () => {},
    shortcuts: [],
  }
}

/** The first status-dot state anywhere under a node. */
export function findDotState(node) {
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findDotState(item)
      if (found !== undefined) return found
    }
    return undefined
  }
  if (!node || typeof node !== 'object' || !node.__el) return undefined
  if (node.props?.state === 'done' || node.props?.state === 'warning' || node.props?.state === 'ongoing') {
    return node.props.state
  }
  return findDotState(node.props.children)
}

/** Whether any node under this subtree carries the given aria-label. */
export function findAria(node, label) {
  if (Array.isArray(node)) return node.some((item) => findAria(item, label))
  if (!node || typeof node !== 'object' || !node.__el) return false
  if (node.props?.['aria-label'] === label) return true
  return findAria(node.props.children, label)
}

/** Render one workspace header row through the real ProjectRow. */
export function renderProjectRow(internals, dot) {
  return internals.ProjectRow({
    group: {
      key: 'R1', workspaceId: 'R1', label: 'A', cwd: 'C:\\t', createdAt: undefined, expanded: false, sessions: [],
    },
    dot,
    onToggle: () => {},
    drag: undefined,
    home: 'C:\\t',
    newShortcut: undefined,
    t: (key) => key,
    actions: { reorder: false, create: undefined },
    renderFactorySlot: () => null,
    useContextMenuTarget: () => false,
    useContextMenu: () => ({ getTriggerProps: () => ({}) }),
  })
}

/** Every scenario the fixtures drive; keys double as report labels. */
export const scenarios = {
  /** Folded rows raise the dot; amber beats green beats running. */
  A: () => {
    const manyIds = Array.from({ length: 55 }, (_, index) => 'a' + (index + 1))
    const times = {}
    manyIds.forEach((id, index) => { times[id] = 5000 - index })
    const workspaces = [
      { workspaceId: 'R1', path: 'C:\\t\\A', title: 'A', createdAt: '2026-01-01T00:00:00Z', sessionIds: manyIds },
      { workspaceId: 'C1', path: 'C:\\t\\A\\x', title: 'x', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['x1', 'x2'] },
      { workspaceId: 'C2', path: 'C:\\t\\A\\y', title: 'y', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['y1'] },
      { workspaceId: 'C3', path: 'C:\\t\\A\\z', title: 'z', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['z1'] },
      { workspaceId: 'C4', path: 'C:\\t\\A\\w', title: 'w', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['w1'] },
      { workspaceId: 'R2', path: 'C:\\t\\B', title: 'B', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['b1', 'b2'] },
      { workspaceId: 'R3', path: 'C:\\t\\C', title: 'C', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['c1'] },
      { workspaceId: 'R4', path: 'C:\\t\\D', title: 'D', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['d1'] },
      { workspaceId: 'R5', path: 'C:\\t\\E', title: 'E', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['e1', 'e2', 'e3'] },
    ]
    Object.assign(times, {
      a1: 9000, a2: 8900, a3: 8800, x1: 9500, x2: 9400, y1: 9300, z1: 9200, w1: 3000,
      b1: 9900, b2: 9800, c1: 9700, d1: 9600, e1: 1000, e2: 1100, e3: 1200,
    })
    return {
      workspaces,
      times,
      unread: ['a55', 'x2', 'w1', 'b1', 'e1'],
      pending: { x1: 'question', e2: 'approval' },
      running: ['a54', 'y1', 'e3'],
    }
  },
  /** Everything visible: no workspace dot, no overflow row. */
  B: () => ({
    workspaces: [
      { workspaceId: 'R1', path: 'C:\\t\\A', title: 'A', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['a1', 'a2', 'a3'] },
      { workspaceId: 'R2', path: 'C:\\t\\B', title: 'B', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['b1', 'b2', 'b3'] },
    ],
    times: { a1: 9000, a2: 8900, a3: 8800, b1: 9900, b2: 9800, b3: 9700 },
    unread: ['a2', 'b2'],
    pending: { a2: 'question' },
    running: ['a3', 'b3'],
    groupExpansion: { R1: true, R2: true },
  }),
  /** Archived attention raises no dot. */
  C: () => ({
    workspaces: [
      { workspaceId: 'R1', path: 'C:\\t\\A', title: 'A', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['a1', 'a2', 'a3'] },
    ],
    times: { a1: 9000, a2: 8900, a3: 8800 },
    unread: ['a2'],
    pending: { a3: 'approval' },
    groupExpansion: { R1: true },
    archivedFilter: 'show',
    archivedIds: ['a2', 'a3'],
  }),
  /** The dot stops at a visible collapsed parent. */
  E1: () => ({
    workspaces: [
      { workspaceId: 'R1', path: 'C:\\t\\A', title: 'A', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['a1', 'a2', 'a3'] },
      { workspaceId: 'C1', path: 'C:\\t\\A\\x', title: 'x', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['x1'] },
      { workspaceId: 'G1', path: 'C:\\t\\A\\x\\g', title: 'g', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['g1'] },
    ],
    times: { a1: 9000, a2: 8900, a3: 8800, x1: 8000, g1: 7000 },
    unread: [],
    running: ['g1'],
  }),
  /** The dot climbs past a parent folded by the child cap. */
  E2: () => ({
    workspaces: [
      { workspaceId: 'R1', path: 'C:\\t\\A', title: 'A', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['a1', 'a2', 'a3'] },
      { workspaceId: 'C1', path: 'C:\\t\\A\\x', title: 'x', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['x1'] },
      { workspaceId: 'C2', path: 'C:\\t\\A\\y', title: 'y', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['y1'] },
      { workspaceId: 'C3', path: 'C:\\t\\A\\z', title: 'z', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['z1'] },
      { workspaceId: 'C4', path: 'C:\\t\\A\\w', title: 'w', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['w1'] },
      { workspaceId: 'G1', path: 'C:\\t\\A\\w\\g', title: 'g', createdAt: '2026-01-01T00:00:00Z', sessionIds: ['g1'] },
    ],
    times: { a1: 9000, a2: 8900, a3: 8800, x1: 8000, y1: 7900, z1: 7800, w1: 7000, g1: 6900 },
    unread: [],
    running: ['g1'],
  }),
}

/** Run every scenario through one bundle's internals. */
export function runAll(internals) {
  const out = {}
  for (const [name, make] of Object.entries(scenarios)) out[name] = runScenario(internals, make())
  out.rows = {
    warning: renderProjectRow(internals, 'warning'),
    done: renderProjectRow(internals, 'done'),
    ongoing: renderProjectRow(internals, 'ongoing'),
    none: renderProjectRow(internals, undefined),
  }
  return out
}

/** Render once more against the same props, continuing the persisted hook state. */
export function rerender(internals, props) {
  hookCursor = 0
  return summarizeTree(internals.SessionTree(props))
}

/**
 * Interactivity fixture: the root cap and the per-parent child cap must reveal
 * their folded rows when their "show more" row is clicked, and the raised dot
 * has to move from the overflow row to the revealed Workspace row.
 */
export function runOverflowInteraction(internals) {
  const child = (id, parent, rank) => ({
    workspaceId: id,
    path: `${parent}\\${id}`,
    title: id,
    createdAt: '2026-01-01T00:00:00Z',
    sessionIds: [id + 's1', id + 's2'],
  })
  const roots = ['P1', 'P2', 'P3', 'P4', 'P5']
  const workspaces = roots.map(id => ({
    workspaceId: id,
    path: 'C:\\t\\' + id,
    title: id,
    createdAt: '2026-01-01T00:00:00Z',
    sessionIds: [id + 'a1', id + 'a2'],
  }))
  for (const id of ['C1', 'C2', 'C3', 'C4', 'C5']) workspaces.push(child(id, 'C:\\t\\P1', id))
  const times = {}
  roots.forEach((id, index) => { times[id + 'a1'] = 1000 - index; times[id + 'a2'] = 900 - index })
  ;['C1', 'C2', 'C3', 'C4', 'C5'].forEach((id, index) => {
    times[id + 's1'] = 500 - index
    times[id + 's2'] = 400 - index
  })
  const props = buildTreeProps({
    workspaces,
    times,
    unread: ['P4a2'],
    running: [],
    pending: {},
    groupExpansion: { P1: true },
    current: 'P5a1',
  })
  resetHooks()
  let view = rerender(internals, props)
  const steps = []
  const record = (label) => steps.push({
    label,
    rowKeys: view.rowKeys,
    dots: Object.fromEntries(view.rowKeys.map(key => [key, view.dotOf(key) ?? null])),
    treeOrder: view.treeOrder,
    overflowDot: view.overflow,
  })
  record('initial')
  view.button('overflow:workspaces').props.onClick()
  view = rerender(internals, props)
  record('roots-expanded')
  view.button('overflow:children:P1').props.onClick()
  view = rerender(internals, props)
  record('children-expanded')
  view.button('overflow:workspaces').props.onClick()
  view = rerender(internals, props)
  record('roots-collapsed')
  return steps
}

/* ---------- structural comparison ---------- */
const CLASS_PREFIXES = /^(?:GAkraW|wnFoaW|ZOVoma|WorkspaceBrowser|Rows|WorkspacePicker)_/u

const normalizeClass = (value) => value
  .split(/\s+/u)
  .filter(Boolean)
  .map((token) => token.replace(CLASS_PREFIXES, ''))
  .join(' ')

/**
 * Serialize an element tree into plain data so two bundles' output can be
 * compared structurally: style-module hashes are dropped, functions become
 * their names, and every prop key stays visible.
 */
export function serialize(node, depth = 0) {
  if (depth > 60) return '<deep>'
  if (Array.isArray(node)) return node.map((item) => serialize(item, depth + 1))
  if (node === null || node === undefined) return node
  const type = typeof node
  if (type === 'function') return `<fn:${node.name || 'anonymous'}>`
  if (type !== 'object') return node
  if (!node.__el) {
    const plain = {}
    for (const [key, value] of Object.entries(node)) plain[key] = serialize(value, depth + 1)
    return plain
  }
  const props = {}
  for (const [key, value] of Object.entries(node.props ?? {})) {
    if (key === 'children') continue
    // Wall-clock props (the "now" a row formats relative times against) differ
    // between two runs of the same code, so they never count as a difference.
    if (key === 'now' && typeof value === 'number') { props[key] = '<now>'; continue }
    if (typeof value === 'function') { props[key] = `<fn:${value.name || 'anonymous'}>`; continue }
    if (key === 'className' && typeof value === 'string') { props[key] = normalizeClass(value); continue }
    props[key] = serialize(value, depth + 1)
  }
  return {
    type: typeof node.type === 'function' ? `<fn:${node.type.name || 'anonymous'}>` : node.type,
    key: node.key,
    props,
    children: serialize(node.props?.children, depth + 1),
  }
}

/** Find the first path where two serialized values differ, for readable failures. */
export function firstDifference(left, right, path = '$') {
  if (left === right) return undefined
  if (typeof left !== typeof right) return { path, left, right }
  if (left === null || right === null || typeof left !== 'object') return { path, left, right }
  if (Array.isArray(left) !== Array.isArray(right)) return { path, left, right }
  if (Array.isArray(left)) {
    if (left.length !== right.length) return { path: `${path}.length`, left: left.length, right: right.length }
    for (let index = 0; index < left.length; index += 1) {
      const found = firstDifference(left[index], right[index], `${path}[${index}]`)
      if (found !== undefined) return found
    }
    return undefined
  }
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  for (const key of leftKeys) {
    if (!(key in right)) return { path: `${path}.${key}`, left: left[key], right: '<missing>' }
  }
  for (const key of rightKeys) {
    if (!(key in left)) return { path: `${path}.${key}`, left: '<missing>', right: right[key] }
  }
  for (const key of leftKeys) {
    const found = firstDifference(left[key], right[key], `${path}.${key}`)
    if (found !== undefined) return found
  }
  return undefined
}
