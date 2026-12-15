import test from 'node:test'
import assert from 'node:assert/strict'
import { RNG, hinge, geo, range, dist, hex } from '../src/core/math'
import { makeGenome } from '../src/genome/grammar'
import { plan } from '../src/genome/routes'
import { materialize } from '../src/world/compile'
import { prepare } from '../src/motion/nav'
import { evaluate } from '../src/evaluate/evaluate'
import { operators, mutate, polish, repair, demolish } from '../src/search/mutations'
import { Archive, specimen, tessellate, selectDistant, search } from '../src/search/archive'
import { retime } from '../src/search/retime'
const base = evaluate(makeGenome('perimeter0'))

test('Equal seeds reproduce all genes and geometry, unrelated seeds vary graph structure', () => {
  const hashes = new Set<string>(),
    dims = new Set<string>()
  for (let i = 0; i < 32; i++) {
    const g = makeGenome('diversity/' + i)
    assert.deepEqual(g, makeGenome(g.seed))
    const w = materialize(g)
    prepare(w)
    plan(w)
    assert.ok(w.g.golden.length > 0)
    hashes.add(hex(w.edges.map((e) => [e.a, e.b, e.kind])))
    dims.add(g.nx + 'x' + g.nz)
  }
  assert.ok(dims.size >= 4 && hashes.size === 32)
  assert.equal(hinge(2, [2, 4]), 0)
  assert.equal(hinge(4, [2, 4]), 0)
  assert.equal(hinge(3.8, [2, 4]), 0)
  assert.equal(hinge(6, [2, 4]), 4)
  assert.equal(base.metrics.penalty, 0)
  assert.ok(Math.abs(geo(Object.values(base.metrics.Q)) - base.metrics.quality) < 1e-6)
})
test('All integer mutations agree with a fresh rebuild and reference materialization is immutable', () => {
  const before = hex(base.w.bodies)
  for (const op of operators) {
    const m = mutate(base, new RNG(op), op)
    assert.equal(m.op, op)
    const incremental = materialize(m.g, base.w, m.dirty)
    const fresh = materialize(structuredClone(m.g))
    prepare(incremental)
    prepare(fresh)
    plan(incremental, true)
    plan(fresh, true)
    assert.ok(incremental.rebuilt.length > 0 && incremental.rebuilt.length < incremental.g.H.length)
    for (const name of [
      'zones',
      'bodies',
      'edges',
      'things',
      'holes',
      'reservations',
      'issues',
      'repairs',
    ] as const) {
      assert.equal(hex(incremental[name]), hex(fresh[name]), op + ' / ' + name)
    }
    assert.deepEqual(incremental.g.golden, fresh.g.golden)
    assert.equal(hex(base.w.bodies), before)
  }
})
test('Metric edits lie in analytic slack and preserve the persisted door sequence and world masks', () => {
  const orig = base.w.edges.map((e) => [e.id, e.a, e.b, e.kind, e.one, e.need, e.water])
  const random = new RNG('clock-polish')
  const ops = new Set<string>()
  for (let i = 0; i < 36; i++) {
    const m = polish(base, random)
    assert.ok(m.slack && m.now !== undefined)
    assert.ok(m.now >= m.slack[0] - 1e-4 && m.now <= m.slack[1] + 1e-4)
    ops.add(m.op)
    const w = materialize(m.g, base.w, m.dirty),
      c = prepare(w)
    plan(w)
    assert.deepEqual(
      c.w.edges.map((e) => [e.id, e.a, e.b, e.kind, e.one, e.need, e.water]),
      orig,
    )
    assert.deepEqual(w.g.golden, base.w.g.golden)
  }
  assert.ok(ops.has('Line') && ops.has('Door') && ops.has('Window'))
})
test('Dangling endpoints are scored before ReattachPortal, and proposals with violations enter the second pool', () => {
  const m = mutate(base, new RNG('SlabRemove'), 'SlabRemove')
  const a = evaluate(m.g, { base: base.w, dirty: m.dirty })
  assert.ok(a.w.repairs.length > 0 && a.metrics.C1.DANGLING === a.w.repairs.length)
  const r = repair(a, new RNG('route-again'))
  assert.equal(r.op, 'ReattachPortal')
  const b = evaluate(r.g, { base: a.w, dirty: r.dirty, repairRoute: true })
  assert.ok(b.w.repairs.length < a.w.repairs.length)
  const cvt = new Archive(),
    good = specimen(base)
  const sameNiche = { ...a.metrics, valid: false, Vhard: 2, BC: good.m.BC, features: good.m.features }
  cvt.offer(good)
  cvt.offer({ g: a.w.g, m: sameNiche })
  cvt.offer({ g: b.w.g, m: { ...sameNiche, Vhard: 1 } })
  assert.equal(cvt.bins.size, 1)
  assert.equal(cvt.all().length, 1)
  assert.equal(cvt.all(false)[0].m.Vhard, 1)
  assert.equal(cvt.all()[0].g.seed, base.w.g.seed)
  assert.deepEqual(tessellate(), cvt.centers)
  assert.equal(cvt.centers.length, 24)
})
test('The materializer returns finite defects even for zero admissible device positions and absent rooms', () => {
  for (let i = 0; i < 6; i++) {
    const g = makeGenome('perimeter0')
    if (i === 0) g.volumes = []
    if (i === 1) g.x[2] = g.x[1] + 0.22
    if (i === 2) g.slabs = []
    if (i === 3) g.sites.entry.c = -1
    if (i === 4) g.golden = ['void']
    if (i === 5) g.cores = []
    const a = evaluate(g)
    assert.ok(a.bad.length > 0 && !a.metrics.valid)
    assert.ok([a.metrics.Vhard, a.metrics.penalty, a.metrics.quality].every(Number.isFinite))
    assert.ok(a.bad.every((p) => Number.isFinite(p.value)))
  }
})
test('Sliding a real window changes first sight without changing topology or keys', () => {
  const r = new RNG('study-25'),
    a = evaluate(makeGenome(r.key))
  const m = retime(a, r)
  assert.ok(m && m.op === 'RetimeWindow')
  const b = evaluate(m.g, { base: a.w, dirty: m.dirty })
  assert.equal(b.metrics.shape, a.metrics.shape)
  assert.deepEqual(b.w.g.golden, a.w.g.golden)
  assert.notDeepEqual(
    b.load.events.map((t) => t.seen),
    a.load.events.map((t) => t.seen),
  )
  assert.ok(b.state.ok)
})

test('Budget zero never runs elite ruin removal, including seeds with removable walls', () => {
  const seed = 'surge-1ynh0j8'
  const a = evaluate(makeGenome(seed), { full: true })
  assert.ok(demolish(a))
  assert.deepEqual(selectDistant([specimen(a)], 0), [])
  const s = search({ seed, roots: 1, hops: 0, polish: 0, champions: 0 })
  assert.equal(s.winner?.metrics.worldHash, a.metrics.worldHash)
  assert.deepEqual(
    s.log.map((q) => q.op),
    ['Construct'],
  )
  assert.deepEqual(s.winner?.w.g.golden, a.w.g.golden)
  assert.deepEqual(s.winner?.w.g.ruins, a.w.g.ruins)
})
