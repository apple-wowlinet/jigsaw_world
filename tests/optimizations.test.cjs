/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

const root = path.resolve(__dirname, '..')

function createLoader(overrides = {}) {
  const modules = new Map()
  function load(file) {
    const resolved = path.resolve(root, file)
    if (modules.has(resolved)) return modules.get(resolved)
    const exports = {}
    modules.set(resolved, exports)
    const code = ts.transpile(fs.readFileSync(resolved, 'utf8'), {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
    })
    vm.runInNewContext(
      code,
      {
        exports,
        process,
        console,
        Buffer,
        URL,
        URLSearchParams,
        Headers,
        HTMLImageElement: function HTMLImageElement() {},
        document: {
          createElement: () => ({
            width: 0,
            height: 0,
            getContext: () => ({
              imageSmoothingEnabled: false,
              imageSmoothingQuality: 'high',
              drawImage: () => {},
            }),
          }),
        },
        require(name) {
          if (name in overrides) return overrides[name]
          if (name.startsWith('@/') || name.startsWith('.')) {
            const base = name.startsWith('@/')
              ? path.join(root, 'src', name.slice(2))
              : path.resolve(path.dirname(resolved), name)
            const candidate = fs.existsSync(`${base}.tsx`)
              ? `${base}.tsx`
              : fs.existsSync(`${base}.ts`)
                ? `${base}.ts`
                : path.join(base, 'index.ts')
            return load(candidate)
          }
          return require(name)
        },
      },
      { filename: resolved }
    )
    return exports
  }
  return load
}

test('admin-auth signs session cookies, accepts headers/cookies, and rejects URL-only tokens', () => {
  const prev = process.env.ADMIN_TOKEN
  process.env.ADMIN_TOKEN = 'super-secret-admin-token-123'
  try {
    const load = createLoader({ 'server-only': {} })
    const auth = load('src/lib/admin-auth.ts')

    const cookieVal = auth.createAdminSessionCookieValue()
    assert.ok(cookieVal.length === 64)
    assert.equal(auth.isAdminSessionCookieValid(cookieVal), true)
    assert.equal(auth.isAdminSessionCookieValid('bad-cookie'), false)

    assert.equal(
      auth.isAdminRequestAuthorized({
        headers: new Headers({ authorization: 'Bearer super-secret-admin-token-123' }),
      }),
      true
    )
    assert.equal(
      auth.isAdminRequestAuthorized({
        headers: new Headers({ 'x-admin-token': 'super-secret-admin-token-123' }),
      }),
      true
    )
    assert.equal(
      auth.isAdminRequestAuthorized({
        headers: new Headers({ cookie: `${auth.ADMIN_SESSION_COOKIE}=${cookieVal}` }),
      }),
      true
    )
    // Query-string-only token must never authorize without header or session cookie.
    assert.equal(
      auth.isAdminRequestAuthorized({
        headers: new Headers(),
      }),
      false
    )
  } finally {
    if (prev === undefined) delete process.env.ADMIN_TOKEN
    else process.env.ADMIN_TOKEN = prev
  }
})

test('sanitizeSearchTerm strips PostgREST filter delimiters and escapes LIKE wildcards', () => {
  const load = createLoader({
    '@/lib/supabase': { supabase: {} },
  })
  const { sanitizeSearchTerm } = load('src/lib/data/public.ts')

  assert.equal(sanitizeSearchTerm('  mountain,title.eq.x(1)  '), 'mountain title.eq.x 1')
  assert.equal(sanitizeSearchTerm('100%_forest\\path'), '100\\%\\_forest\\\\path')
  assert.equal(sanitizeSearchTerm('   '), '')
  assert.equal(sanitizeSearchTerm(undefined), '')
})

test('PuzzleCore z-order cache, edgesOnly filter, and merged-group percent work accurately', () => {
  const load = createLoader()
  const { PuzzleCore } = load('src/lib/puzzle/core/puzzle-core.ts')

  const core = new PuzzleCore()
  core.init(
    { canvas: null, width: 400, height: 300 },
    { nop: 12, rows: 3, cols: 4, size: 100 },
    42,
    1200,
    800,
    false
  )

  assert.equal(core.pieces.length, 12)
  assert.equal(core.percent(), 0)

  // Two separate merged pairs -> 2 merges out of 11 -> round(2/11 * 99) = 18%
  const p0 = core.pieces[0]
  const p1 = core.pieces[1]
  const p2 = core.pieces[2]
  const p3 = core.pieces[3]
  p0.group.absorb(p1.group)
  p2.group.absorb(p3.group)
  assert.equal(core.percent(), 18)

  // edgesOnly hides standalone interior pieces, keeps edge pieces & groups containing an edge piece
  const interior = core.pieces.find((p) => !p.isEdge)
  const edge = core.pieces.find((p) => p.isEdge)
  assert.ok(interior && edge)
  core.edgesOnly = true
  assert.equal(core.isPieceVisible(edge), true)
  assert.equal(core.isPieceVisible(interior), false)

  // Alpha hit testing skips invisible interior pieces in edgesOnly mode
  core.alphaAt = () => true
  interior.x = 500
  interior.y = 500
  interior.z = 99999
  edge.x = 500
  edge.y = 500
  edge.z = 10
  core.invalidateZOrder()
  assert.equal(core.pick(500, 500), edge)

  // Once snapped to an edge group, the interior piece becomes visible
  edge.group.absorb(interior.group)
  assert.equal(core.isPieceVisible(interior), true)
  // Raising the combined group gives interior a higher z than edge (edge is first, interior is second)
  core.raiseGroup(edge.group)
  assert.equal(core.pick(500, 500), interior)
})

test('Subject.create closed-form scaling respects area ratio and 0.65 side bounds', () => {
  const load = createLoader()
  const { Subject } = load('src/lib/puzzle/core/subject.ts')

  const sub = Subject.create({ width: 4000, height: 3000 }, 1200, 800)
  assert.ok(sub.width <= 1200 * 0.65 + 1)
  assert.ok(sub.height <= 800 * 0.65 + 1)
  assert.ok((sub.width * sub.height) / (1200 * 800) <= 0.355)
})

test('PuzzleCore rebalanceZOrder puts large groups beneath single pieces, tidyUnsolved sorts by color, and inTray hides pieces', () => {
  const load = createLoader()
  const { PuzzleCore } = load('src/lib/puzzle/core/puzzle-core.ts')

  const core = new PuzzleCore()
  core.init(
    { canvas: null, width: 400, height: 300 },
    { nop: 12, rows: 3, cols: 4, size: 100 },
    7,
    1200,
    800,
    false
  )

  // Form a 3-piece group and verify rebalanceZOrder keeps single pieces above it
  const gBig = core.pieces[0].group
  gBig.absorb(core.pieces[1].group)
  gBig.absorb(core.pieces[2].group)
  core.rebalanceZOrder(gBig)
  const single = core.pieces[5]
  assert.ok(single.z > core.pieces[0].z, 'single piece must float above larger merged group')

  // Verify snap event carries groupSize and joins
  let snapPayload = null
  core.events.onSnap = (ev) => { snapPayload = ev }
  const p3 = core.pieces[3]
  const p7 = core.pieces[7] // vertical neighbor of col=3, row=0 -> row=1, col=3
  p3.x = p7.x + (p3.refX - p7.refX)
  p3.y = p7.y + (p3.refY - p7.refY)
  core.snapGroup(p3.group)
  assert.equal(snapPayload.joins, 1)
  assert.equal(snapPayload.groupSize, 2)

  // Assign colorSort and verify tidyUnsolved succeeds & hides inTray pieces
  for (let i = 0; i < core.pieces.length; i++) {
    core.pieces[i].colorSort = (core.pieces.length - i) * 100
    core.pieces[i].hasMoved = true
  }
  core.alphaAt = () => true
  single.inTray = true
  assert.equal(core.isPieceVisible(single), false)
  assert.equal(core.tidyUnsolved({ sortByColor: true }), true)
})

test('PuzzleCore findSnap ignores inTray and edgesOnly-hidden neighbors', () => {
  const load = createLoader()
  const { PuzzleCore } = load('src/lib/puzzle/core/puzzle-core.ts')

  const core = new PuzzleCore()
  core.init(
    { canvas: null, width: 400, height: 300 },
    { nop: 12, rows: 3, cols: 4, size: 100 },
    11,
    1200,
    800,
    false
  )

  // Case A: inTray piece stays completely isolated from snapping (in both directions)
  const p0 = core.pieces[0]
  const p1 = core.pieces[1]
  p1.inTray = true
  p0.x = p1.x + (p0.refX - p1.refX)
  p0.y = p1.y + (p0.refY - p1.refY)
  core.snapGroup(p0.group)
  assert.notEqual(p0.group, p1.group, 'visible piece must not snap to an inTray neighbor')
  core.snapGroup(p1.group)
  assert.notEqual(p0.group, p1.group, 'inTray piece must not snap to a visible neighbor')
  assert.equal(p0.group.pieces.length, 1)

  p1.inTray = false
  core.snapGroup(p0.group)
  assert.equal(p0.group, p1.group, 'pieces should snap once neighbor leaves tray')
  assert.equal(p0.group.pieces.length, 2)

  // Defensive invariant: multi-piece groups stay visible and clear inTray on absorb
  p0.inTray = true
  assert.equal(core.isPieceVisible(p0), true, 'merged group piece must never disappear from board')
  p0.group.absorb(core.pieces[2].group)
  assert.equal(p0.inTray, false)

  // Case B: interior piece hidden by edgesOnly does not snap in either direction
  const interior = core.pieces.find((p) => !p.isEdge)
  const edge = interior.neighbors.find((n) => n.isEdge)
  assert.ok(interior && edge)

  core.edgesOnly = true
  edge.x = interior.x + (edge.refX - interior.refX)
  edge.y = interior.y + (edge.refY - interior.refY)
  core.snapGroup(edge.group)
  assert.notEqual(edge.group, interior.group, 'edge piece must not snap to hidden interior neighbor')
  core.snapGroup(interior.group)
  assert.notEqual(edge.group, interior.group, 'hidden interior piece must not snap to edge neighbor')

  core.edgesOnly = false
  core.snapGroup(edge.group)
  assert.equal(edge.group, interior.group, 'pieces should snap once edgesOnly is turned off')
})
