import test from 'node:test'
import assert from 'node:assert/strict'
import { RNG, P, range, v, dist, up, unit, add, dir, mix, maxJump } from '../src/core/math'
import { initFlags, live } from '../src/core/types'
import { makeGenome } from '../src/genome/grammar'
import { materialize, projectGap } from '../src/world/compile'
import { Builder, rayBody, distortion, mid } from '../src/world/shape'
import { flightSolution } from '../src/world/traffic'
import { surfaces, conservation } from '../src/world/surfaces'
import { CIT, ceiling, support, headroom, skyExposed, chamfer345, Field, RayGrid } from '../src/world/indices'
import { prepare } from '../src/motion/nav'
import { Collision } from '../src/motion/collision'
import { schmitt, supportProof, coreProof } from '../src/verify/physical'
import { boundaryProof } from '../src/verify/boundaries'
const fixture = (seed = 'perimeter0') => {
  const w = materialize(makeGenome(seed))
  prepare(w)
  return w
}
const unlocked = { mask: 7, tide: 0, lift: 0 }
const eq = (a: number, b: number, tol = 1e-7) => assert.ok(Math.abs(a - b) < tol || a === b, `${a} ≠ ${b}`)
test('3-4-5 scan is the exact integer chamfer metric on an empty grid with point seeds', () => {
  const n = 13,
    m = 10,
    h = 15,
    d = new Uint16Array(n * m * h).fill(50000)
  const solids = [
    [2, 1, 1],
    [5, 6, 10],
    [11, 7, 2],
    [10, 8, 12],
  ]
  for (const [x, y, z] of solids) d[x + n * y + n * m * z] = 0
  chamfer345(d, n, m, h)
  for (let z = 1; z < h - 1; z++)
    for (let y = 1; y < m - 1; y++)
      for (let x = 1; x < n - 1; x++) {
        const expected = Math.min(
          ...solids.map(([i, j, k]) => {
            const [a, b, c] = [Math.abs(x - i), Math.abs(y - j), Math.abs(z - k)].sort((a, b) => a - b)
            return 5 * a + 4 * (b - a) + 3 * (c - b)
          }),
        )
        assert.equal(d[x + n * y + n * m * z], expected)
      }
})
test('Free volume by prefix sums equals a direct voxel sum, with nested bounds off grid', () => {
  const f = new Field(fixture()),
    rnd = new RNG('integral')
  const p = (i: number, j: number, k: number) => add(f.origin, v(i, j, k), f.h)
  for (let n = 0; n < 160; n++) {
    const x = rnd.int(1, f.nx - 16),
      y = rnd.int(1, f.ny - 16),
      z = rnd.int(1, f.nz - 16)
    const X = x + rnd.int(1, 13),
      Y = y + rnd.int(1, 13),
      Z = z + rnd.int(1, 13)
    let cells = 0
    for (let i = x; i < X; i++)
      for (let j = y; j < Y; j++) for (let k = z; k < Z; k++) cells += 1 - f.solid[i + f.nx * j + f.plane * k]
    const vol = cells * f.h ** 3
    for (const inner of [true, false]) eq(f.free(p(x, y, z), p(X, Y, Z), inner), vol)
    const a = p(x + 0.32, y + 0.05, z + 0.2),
      b = p(X - 0.02, Y - 0.44, Z - 0.12)
    eq(f.free(a, b), vol)
    assert.ok(f.free(a, b, true) <= vol)
  }
})
test('Exact CIT binary searches match interval scans with submerged, clear, reserved and sloping columns', () => {
  const w = fixture(),
    c = new CIT(w),
    wet = initFlags()
  const samples = [
    ...w.zones.map((z) => z.p),
    ...w.cores.flatMap((h) => h.runs.flatMap((r) => range(9).map((i) => mix(r.p, r.q, i / 8)))),
    ...w.water.map((a) => mid(a, a.bed)),
  ]
  for (const p of samples)
    for (const f of [wet, unlocked]) {
      const column = c.at(p, f)
      assert.strictEqual(c.at(p, f), column)
      for (let j = 1; j < column.spans.length; j++) eq(column.spans[j - 1].y1, column.spans[j].y0)
      for (let y = -7; y < 22; y += 0.25) {
        const floor = column.solid.filter((s) => s.y1 <= y + 1e-6).at(-1)
        const roof = column.solid.find((s) => s.y1 > y + 1e-6)
        assert.equal(support(column, y), floor)
        assert.equal(ceiling(column, y), roof)
        assert.equal(skyExposed(column, y), !roof)
        eq(headroom(column, y), (roof?.y0 ?? Infinity) - y)
      }
    }
  for (const h of w.water) {
    const p = mid(h, h.bed)
    assert.ok(c.at(p, wet).water.length)
    assert.equal(c.at(p, unlocked).water.length, 0)
    const col = new Collision(w)
    assert.ok(col.wet(p, wet) && !col.wet(p, unlocked))
  }
  for (const r of w.reservations) assert.ok(c.at(mid(r), unlocked).sacred.some((s) => s.owner === r.owner))
})
test('DDA hit distances and occlusion agree with all analytic oriented primitives', () => {
  const w = fixture(),
    rays = new RayGrid(w),
    r = new RNG('ray/control')
  for (let i = 0; i < 420; i++) {
    const z = r.pick(w.zones),
      o = up(z.p, P.eye),
      f = { mask: r.int(0, 7), tide: i % 2, lift: r.int(0, 1) }
    const d = i < 4 ? dir[i] : unit(v(r.real(-1, 1), r.real(-0.7, 0.7), r.real(-1, 1)))
    const hit = rays.trace(o, d, f, 85)
    let depth = 85
    for (const b of w.bodies) if (live(b, f)) depth = Math.min(depth, rayBody(o, d, b, depth))
    eq(hit.depth, depth)
  }
})
test('Every expected cut, free passage and reserved shaft is checked independently', () => {
  const sol = flightSolution(5, 0.5)
  assert.equal(sol.length, 10)
  assert.deepEqual(sol.opening, [5, 10])
  assert.deepEqual(sol.pass, [5, 10])
  assert.ok(sol.usable && !flightSolution(2.5, 0.5).usable)
  for (const seed of ['perimeter0', 'perimeter7', 'perimeter94']) {
    const w = fixture(seed),
      c = new CIT(w)
    assert.deepEqual(coreProof(w, c).errors, [])
    const h = w.cores.find((x) => x.under)!
    const r = h.runs[0]
    r.cut[0] += 0.3
    r.free[0] += 0.32
    const illegal = coreProof(w, c).errors.map((x) => x.code)
    assert.ok(illegal.includes('NOTCH') && illegal.includes('FREE_RUN'))
    const b = h.cuts[0]
    new Builder(w, 'adversarial').slab(b, h.p.y + h.rise, P.thick, 'floor', 'floor')
    assert.ok(coreProof(w, new CIT(w)).errors.some((x) => x.code === 'SACRED'))
  }
})
test('Structural bearing flood rejects detached masses and requires both bridge ends', () => {
  const w = fixture(),
    good = supportProof(w)
  assert.deepEqual(good.issues, [])
  assert.ok(good.anchors.every((b) => b.length))
  new Builder(w, 'isolated').box(v(-10, 10, -10), dir[0], 2, 2, 1, 'floor', 'floor', true)
  const broken = supportProof(w)
  assert.equal(broken.total - broken.supported, 1)
  assert.equal(broken.issues[0].code, 'UNSUPPORTED')
})
test('Independent perimeter scan detects a missing latch solid and an omitted passable door', () => {
  const w = fixture()
  const audit = boundaryProof(new Collision(w), true)
  assert.ok(audit.audited > 150 && audit.measured === audit.found && audit.sealed === 2)
  assert.deepEqual(audit.issues, [])
  w.bodies = w.bodies.filter((b) => b.role !== 'latch')
  const door = audit.openings.find((o) => o.classification === 'DOOR')!
  w.edges = w.edges.filter((e) => e.id !== door.edge)
  const broken = boundaryProof(new Collision(w))
  assert.ok(broken.issues.some((x) => x.code === 'LATCH_LEAK'))
  assert.ok(broken.issues.some((x) => x.code === 'UNLISTED_CROSSING'))
})
test('Half-storey and full-storey thresholds, real gap projections, Jacobian and distorted mesh', () => {
  const w = fixture(),
    r = new RNG('warping'),
    map = distortion(w.g)
  assert.ok(P.half <= P.stable * P.mantle && 2 * P.half >= P.blocked * P.mantle)
  assert.ok((P.jump ** 2 / (2 * P.gravity)) * P.blocked < 0.9)
  const gap = w.g.links.find((e) => e.type === 'gap')!
  assert.ok(gap)
  for (const requestedGap of [0.3, 1.58, maxJump, 80]) {
    const a = projectGap({ ...gap, requestedGap })
    assert.ok(a.width <= maxJump * P.stable && a.width >= a.slack[0])
  }
  for (let i = 0; i < 150; i++) {
    const p = v(r.real(0, w.bounds.x1), r.real(-5, 11), r.real(0, w.bounds.z1)),
      h = 0.0001,
      o = map.map(p)
    eq(dist(map.inverse(o), p), 0)
    const a = map.map(add(p, dir[0], h)),
      b = map.map(add(p, dir[1], h))
    eq(((a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x)) / (h * h), 1, 1e-5)
  }
  assert.equal(schmitt(w).errors.length, 0)
  w.edges.find((e) => e.kind === 'GAP_JUMP')!.gap = maxJump
  assert.ok(schmitt(w).errors.some((t) => t.code === 'SCHMITT'))
  assert.ok(boundaryProof(new Collision(w)).issues.some((t) => t.code === 'GAP_MISMATCH'))
  const faces = surfaces(w),
    i = faces.findIndex((f) => f.walk),
    one = faces[i]
  assert.ok(conservation(w, faces).ok)
  assert.ok(
    conservation(
      w,
      faces.filter((f) => f !== one),
    ).missing,
  )
  assert.ok(conservation(w, faces.concat(one)).duplicates)
  assert.ok(
    conservation(
      w,
      faces.map((f) => (f === one ? { ...f, p: [...f.p].reverse() } : f)),
    ).flipped,
  )
  const off = faces.map((f) => (f === one ? { ...f, p: f.p.map((p) => add(p, dir[0], 0.05)) } : f))
  assert.ok(conservation(w, off).areaError > 0)
})
