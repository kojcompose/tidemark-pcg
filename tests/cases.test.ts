import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import * as T from 'three'
import { cfg, dist, hash, hex, dir, v } from '../src/core/math'
import { Genome } from '../src/core/types'
import { evaluate, Metrics } from '../src/evaluate/evaluate'
import { makeGenome } from '../src/genome/grammar'
import { verify } from '../src/verify/state'
import { validatePhysical } from '../src/verify/physical'
import { mechanismReadback } from '../src/evaluate/sight'
import { inputs, Pulse } from '../src/motion/replay'
import { Player } from '../src/motion/player'
import { Collision } from '../src/motion/collision'
import { bodyAt } from '../src/world/shape'
import { RayGrid } from '../src/world/indices'
import { clearanceAudit } from '../src/view/occlusion'
import { matches, reference } from '../scripts/reference'
import { materialize } from '../src/world/compile'
import { prepare } from '../src/motion/nav'
import { timeReturn } from '../src/verify/return'
import { history } from '../scripts/events'
import { latchControl } from '../scripts/latch'
import { guidance } from '../scripts/guidance'
import { cueSheet } from '../src/motion/cues'
import { bakeStudy } from '../src/view/study'

const json = (filename: string) => JSON.parse(readFileSync(filename + '.json', 'utf8'))
const cases: { id: string; metrics: Metrics }[] = json('cases/index')
const read = (id: string, key: string) => json('cases/' + id + '/' + key)
const checksum = (data: Buffer) => createHash('sha256').update(data).digest('hex')
for (const { id, metrics: m } of cases) {
  test('Exported case is reproducible and solvable · ' + id, () => {
    const g: Genome = read(id, 'genome')
    const gates = structuredClone(g.golden)
    const a = evaluate(g, { full: true, save: true })
    const val = read(id, 'validation')
    assert.equal(a.metrics.worldHash, m.worldHash)
    assert.equal(a.metrics.shape, m.shape)
    assert.deepEqual(a.w.g.golden, gates)
    assert.equal(a.metrics.quality, m.quality)
    assert.ok(!a.metrics.penalty && a.metrics.valid && a.metrics.readable)
    assert.deepEqual(a.bad, [])
    assert.ok(a.physics.motions.length === val.motionCount && a.physics.motions.every((q) => q.ok))
    assert.equal(hex(a.physics.motions), hex(read(id, 'motions')))
    assert.equal(hex(a.proxy.files), hex(read(id, 'raster')))
    assert.ok(a.fr.frames.length >= 15 && a.fr.frames.length <= 40)
    assert.ok(a.fr.frames.every((f) => f.depths.length === 45 && f.pitch >= -20 && f.pitch <= 15))
    assert.ok(a.load.main.every((n) => n >= 2 && n <= 4))
    assert.deepEqual(a.load.curve, val.load.curve)
    assert.ok(a.physics.wells.length && a.physics.wells.every((h) => h.samples === 9 && !h.obstructed))
    assert.ok(a.readback.length >= 3 && a.readback.every((q) => q.ok))
    for (const fault of [false, true]) {
      const exp = verify(a.w, { forceAllBits: true, faultSealAfterCP: fault }),
        oracle = reference(a.w, fault)
      assert.ok(matches(oracle, exp))
      assert.deepEqual(oracle, fault ? val.negativeIndependent : val.independent)
      assert.equal(exp.R - exp.W, fault ? val.negative.locks : 0)
      assert.equal(exp.ok, !fault)
      if (fault) assert.ok(exp.counterexample.length && exp.locks > 0)
      else assert.equal(exp.withoutDeath, exp.R)
    }
    const raw = read(id, 'replay'),
      side = read(id, 'expedition')
    assert.equal(raw.hz, cfg.physics.hz)
    assert.ok(side.ok && side.checks.includes('drowning → checkpoint'))
    const replay = [
      raw,
      side,
      ...read(id, 'alternatives').map((q: any) => ({ rows: q.inputs, summary: q.summary })),
    ]
    for (const { rows, summary } of replay) {
      assert.equal(hex(rows), summary.inputHash)
      const pl = new Player(a.c)
      for (const f of inputs(rows)) pl.tick(f)
      assert.equal(pl.age, summary.ticks)
      assert.ok(pl.finished && dist(pl.p, summary.end) < 0.001)
      assert.deepEqual(
        pl.events.map((e) => [e.id, e.tick]),
        summary.events.map((e: any) => [e.id, e.tick]),
      )
      assert.deepEqual(pl.f, summary.states)
      assert.equal(pl.deaths, summary.deaths)
      assert.equal(pl.echoes, summary.echoes)
    }
    const shortcut = read(id, 'rejoin')
    const timed = timeReturn(a, true)
    assert.ok(timed && timed.seconds > 1 && timed.coverage > 0)
    assert.deepEqual(JSON.parse(JSON.stringify(timed)), shortcut)
    for (const name of ['direct', 'detour']) {
      const trace = shortcut[name]
      const pl = new Player(a.c, shortcut.initial)
      pl.f = { ...shortcut.flags }
      for (const input of inputs(trace.rows)) pl.tick(input)
      assert.equal(pl.age, trace.ticks)
      assert.ok(!pl.deaths && dist(pl.p, shortcut.target) < 0.17)
      assert.equal(
        trace.path.some((step: string) => step.slice(1) === shortcut.latch),
        name === 'direct',
      )
    }
    const eventlog = history(g, side.rows)
    assert.ok(eventlog.some((q) => q.id === 'latch' && q.opened.includes(shortcut.latch)))
    const cues = cueSheet(a.w.edges, side.summary)
    assert.ok(
      cues.every((c, i) => c.at >= c.tick && c.tick < side.summary.ticks && (!i || cues[i - 1].tick <= c.tick)),
    )
    assert.ok(cues.some((c) => c.source === 'begin:call') && cues.some((c) => c.source.endsWith('/under')))
    const light = read(id, 'lighting')
    assert.equal(light.hash, m.worldHash)
    assert.equal(light.sha256, checksum(readFileSync('cases/' + id + '/lighting.bin')))
    assert.equal(light.experiment.roi.shade, 45)
    assert.equal(light.rays, light.active * light.samples)
    assert.equal(light.bounces, 3)
    if (id === cases[0].id) {
      const f = bakeStudy(a, 44, 1.68)
      assert.equal(checksum(Buffer.concat([f.data, f.blue, f.red])), light.sha256)
      assert.notDeepEqual(f.red, f.blue)
    }
  })
}
test('HUD decisions end at the beacon from every reachable zone, mask and tide', () => {
  for (const { id } of cases) {
    const guide = guidance(read(id, 'genome'), true)
    assert.equal(guide.stuck, 0)
    assert.equal(guide.mislocated, 0)
    assert.ok(guide.states > 0 && guide.start && guide.start <= guide.max)
    assert.equal(guide.states, guide.wins)
    assert.equal(guide.max, guide.trace?.length)
    assert.equal(guide.trace?.at(-1)?.action, 'beacon')
    assert.ok(guide.trace?.every((q) => !q.action.includes('/miss')))
  }
})
test('Closed gates collide on direct inputs and leave each detour unchanged at every tick', () => {
  for (const { id } of cases) {
    const trial = read(id, 'rejoin')
    const res = latchControl(read(id, 'genome'), trial)
    assert.ok(res.blocked.first && res.blocked.first.tick > 0 && res.blocked.error > 0.17)
    assert.equal(res.seconds, trial.seconds)
    assert.equal(res.bypass.maxSeparation, 0)
    assert.equal(res.bypass.first, null)
  }
})
test('Survey and withheld seed stream regenerate without importing an optimized genome', () => {
  const results: Metrics[] = json('archive/survey'),
    { total, holdout } = json('archive/survey-summary')
  assert.equal(results.length, total + holdout)
  for (const [i, s] of results.entries()) {
    assert.equal(s.seed, (i < total ? 'surge-' : 'sound-') + hash('tide-4.1-frozen/' + i).toString(36))
  }
  assert.equal(new Set(results.map((v) => v.seed)).size, results.length)
  for (const i of new Set([0, total - 1, total, total + holdout - 1])) {
    const t = results[i]
    if (!t) continue
    const a = evaluate(makeGenome(t.seed), { full: true })
    assert.equal(a.metrics.worldHash, t.worldHash)
    assert.equal(a.metrics.quality, t.quality)
    assert.deepEqual(a.metrics.features, t.features)
    assert.deepEqual(a.metrics.C1, t.C1)
  }
  assert.equal(new Set(cases.map((c) => c.metrics.motif)).size, cases.length)
  for (const key of ['trace', 'sky', 'event'] as const)
    assert.equal(new Set(cases.map((c) => c.metrics.features[key])).size, cases.length)
})
test('Visual clearance detects indexed, transformed, instanced and flat intrusive triangles', () => {
  const w = materialize(makeGenome('perimeter0'))
  prepare(w)
  const c = new Collision(w),
    rows: Pulse[] = [[1, 0, 0, 0]]
  const pl = new Player(c)
  for (const i of inputs(rows)) pl.tick(i)
  const p = c.warp.map(pl.p)
  const root = new T.Group()
  root.position.set(p.x, p.y, p.z)
  const geom = new T.PlaneGeometry(2, 2)
  const mesh = new T.Mesh(geom.toNonIndexed())
  mesh.name = 'L2/wall'
  root.add(mesh)
  mesh.position.y = cfg.physics.eye
  let fail = clearanceAudit(c, rows, [root])
  assert.ok(!fail.ok && fail.camera === 1 && fail.torso === 1 && fail.tests > 0)
  mesh.position.x = 4
  const block = new T.InstancedMesh(geom, new T.MeshBasicMaterial(), 2)
  block.name = 'fittings/frame'
  block.setMatrixAt(0, new T.Matrix4().makeTranslation(3, 0, 2))
  block.setMatrixAt(1, new T.Matrix4().makeTranslation(0, 0.93, 0.18))
  root.add(block)
  fail = clearanceAudit(c, rows, [root])
  assert.ok(!fail.ok && fail.camera === 0 && fail.torso === 1)
  block.position.z = 3
  const ok = clearanceAudit(c, rows, [root])
  assert.ok(ok.ok && ok.unique === 2 && ok.meshes === 3 && ok.tests === 0)
})
test('An extra plate in the missed-jump shaft and a severed readback pipe each fail independently', () => {
  const a = evaluate(read(cases[0].id, 'genome'), { full: true })
  const u = a.readback.find((q) => !q.direct && q.line)!
  assert.ok(u)
  const device = a.w.things.find((z) => z.id === u.id)!
  const old = device.route
  device.route = []
  assert.ok(mechanismReadback(a.w, new RayGrid(a.w)).some((q) => q.id === u.id && !q.ok))
  device.route = old
  const e = a.w.edges.find((e) => e.kind === 'GAP_JUMP')!
  a.w.bodies.push(
    bodyAt(e.a, 'test/ceiling', v(e.gate.x, 2.5, e.gate.z), dir[0], 0.8, 0.8, 0.3, 'stone', 'plate'),
  )
  const phys = validatePhysical(new Collision(a.w), a.routes, false)
  assert.ok(phys.issues.some((q) => q.code === 'WELL_BLOCKED' && q.id === e.id))
})
