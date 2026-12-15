import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { evaluate, exportSummary, Metrics } from '../src/evaluate/evaluate'
import { difference } from '../src/evaluate/diversity'
import { makeGenome } from '../src/genome/grammar'
import { prepare } from '../src/motion/nav'
import { materialize } from '../src/world/compile'
import { plan, encode } from '../src/genome/routes'
import { regionBenchmark, regions } from '../src/verify/regions'
import { verify } from '../src/verify/state'
import { expedition } from '../src/verify/expedition'
import { Archive, copyGene, Specimen, compare, search, selectDistant } from '../src/search/archive'
import { Pilot, inputs } from '../src/motion/replay'
import { Player } from '../src/motion/player'
import { dist, cfg, mean, hex, unique, round } from '../src/core/math'
import { World, Genome } from '../src/core/types'
import { cpus } from 'node:os'
import { strict as assert } from 'node:assert'
import { lighting } from './illumination'
import { refineReturn } from './returns'
import { timeReturn } from '../src/verify/return'
import { reference, matches } from './reference'
const put = (file: string, o: unknown, pretty = false) =>
  writeFileSync(file, JSON.stringify(o, null, pretty ? 2 : undefined))
const dir = (d: string) => mkdirSync(d, { recursive: true })
dir('cases')
dir('reports')
dir('archive')
const read = (f: string) => JSON.parse(readFileSync(f, 'utf8'))
const specs = read('archive/survey-summary.json')
const began = performance.now()
type S = Metrics & {
  protocol: Genome['protocol']
  entryZone: string
  skyOpening: number
  visibility: number
  loggias: number
  climbs: number
  falls: number
  alternatives: number
  targetSeen: number[]
  eventRoute: string[]
}
const pool: S[] = read('archive/survey.json').slice(0, specs.total)
const qualified = pool.filter(
  (s) => s.valid && s.penalty === 0 && s.readable && s.alternatives >= 1 && s.falls >= 2 && s.climbs > 0,
)
const base = qualified.filter((s) => s.primary >= 23 && s.visibility > 5).sort(compare)
const lead = (t: S) =>
  t.protocol === 'fuse' &&
  t.eventRoute[0] === 'pump' &&
  t.underFirst &&
  t.gap &&
  t.loggias > 0 &&
  t.targetSeen.some((i) => i <= t.primary * 0.45) &&
  t.primary >= 30
console.log(
  'eligible',
  qualified.length,
  'pool',
  base.length,
  'early beacon',
  base
    .filter(lead)
    .map((s) => [s.seed, s.quality, s.motif, s.entryZone])
    .slice(0, 8),
)
function freeze(t: S): Specimen {
  let g = makeGenome(t.seed),
    w = materialize(g)
  prepare(w)
  plan(w)
  return { g, m: t }
}
const cvt = new Archive()
for (let s of pool) cvt.offer({ g: makeGenome(s.seed), m: s })
for (let c of cvt.bins.values())
  for (let a of [c.Feasible, c.Infeasible])
    if (a) {
      let w = materialize(a.g)
      prepare(w)
      plan(w)
    }
put('archive/population.json', cvt.json())
let selected: Specimen[] = [],
  names = ['潮闸塔院', '伏潮回廊', '远灯岬堡'],
  english = ['THE SLUICE', 'UNDERCROFT', 'LANTERN KEEP']
let batch: number = Number(process.argv[2] ?? 22)
const archive = new Archive()
let logs: any[] = []
for (let i = 0; i < 3; i++) {
  let family = (['fuse', 'pressure', 'relay'] as const)[i]
  let list = base.filter((t) =>
    i === 0
      ? lead(t)
      : t.protocol === family &&
        !selected.some((s) => s.g.motif === t.motif || s.g.pattern === t.pattern) &&
        t.quality > 0.56,
  )
  if (!list.length)
    list = base.filter((t) => t.protocol === family && !selected.some((s) => s.g.motif === t.motif))
  let take = list.slice(0, Math.min(i ? 22 : 5, list.length)).map(freeze)
  if (i && selected.length) {
    let order = take.map((t) => ({
      t,
      d: Math.min(...selected.map((s) => difference(s.m.features, t.m.features))),
    }))
    take = order
      .sort((a, b) => b.d - a.d)
      .slice(0, 5)
      .map((a) => a.t)
  }
  const initial = take
  if (!initial.length) throw Error('No qualifying root for ' + family)
  for (let h of initial) archive.offer(h)
  let run =
    batch === 0
      ? undefined
      : search({
          seed: 'ARCHIVE/' + family,
          roots: 0,
          hops: batch,
          polish: 9,
          champions: 3,
          initial,
          onProgress: (e) => {
            if (!(e.index % 20)) console.log(family, e.index, e.op, 'quality', e.best)
          },
        })
  if (run) {
    logs.push(...run.log)
    for (let v of [...run.archive.all(), ...run.archive.all(false)]) archive.offer(v)
  }
  let options = [...(run?.archive.all() ?? []), ...take]
    .filter((s) => s.m.valid && s.m.penalty === 0 && s.m.readable)
    .sort((a, b) => compare(a.m, b.m))
  const contenders: Specimen[] = []
  let seen = new Set<string>()
  for (let t of options) {
    if (seen.has(t.m.worldHash) || contenders.length >= 10) continue
    seen.add(t.m.worldHash)
    let a = evaluate(copyGene(t.g), { full: true })
    if (!a.metrics.valid || a.metrics.penalty || !a.metrics.readable || a.metrics.worldHash !== t.m.worldHash)
      continue
    if (
      i === 0 &&
      (!a.metrics.underFirst ||
        !a.metrics.roof ||
        !a.metrics.gap ||
        !a.fr.frames.some((f) => !f.branch && f.seen.includes('beacon') && f.index <= a.metrics.primary * 0.45))
    )
      continue
    if (!a.w.edges.some((e) => e.kind === 'CLIMB') || !a.w.edges.some((e) => e.kind === 'GAP_JUMP')) continue
    const ex = expedition(a, false)
    if (!ex.ok) {
      console.log('side route failed:', t.g.seed, ex.error)
      continue
    }
    if (
      !a.routes.alternatives.every((r) => {
        let p = new Pilot(a.c, undefined, false)
        return p.run(r) && p.pl.finished && !p.pl.deaths
      })
    )
      continue
    contenders.push(t)
  }
  const finalist =
    i === 0
      ? contenders[0]
      : (selectDistant([...selected, ...contenders], selected.length + 1, (v) => v === selected[0]).find(
          (v) => !selected.includes(v),
        ) ?? contenders[0])
  if (!finalist) throw Error('No elite passed end-to-end validation for ' + family)
  selected.push(finalist)
  console.log('selected', finalist.g.seed, finalist.g.motif, finalist.m.quality, 'lineage', finalist.g.lineage)
  put('archive/search-log.json', logs)
  put('archive/finalists.json', archive.json())
}
const beforeReturns = selected
const returns = beforeReturns.map(refineReturn)
const returnArchives = returns.map(({ winner, attempts, prior, pair }, j) => {
  for (const trial of attempts) {
    logs.push(...trial.log)
    for (const h of [...trial.archive.all(), ...trial.archive.all(false)]) archive.offer(h)
  }
  console.log('return', winner.g.seed, prior?.id, pair?.latch, pair?.seconds, attempts.length)
  return {
    parent: beforeReturns[j],
    prior,
    pair,
    winner: winner.m.worldHash,
    bins: attempts.map((a) => a.archive.json()),
  }
})
put('archive/return-gates.json', returnArchives)
put('archive/search-log.json', logs)
put('archive/finalists.json', archive.json())
selected = returns.map((q) => q.winner)
assert(
  returns.every((q) => q.pair),
  'Not all return doors have controller witnesses. See archive/return-gates.json.',
)
assert.equal(selectDistant(selected, selected.length).length, selected.length)
const index = []
for (let [i, t] of selected.entries()) {
  const g = copyGene(t.g)
  let a = evaluate(g, { full: true, save: true }),
    w = a.w,
    e = expedition(a)
  let ref = verify(w, { forceAllBits: true }),
    bench = regionBenchmark(w)
  let key = 'cases/' + g.seed
  dir(key)
  let rg = regions(w)
  const saved = exportSummary(a)
  const alt = a.routes.alternatives.map((r) => {
    let b = new Pilot(a.c)
    let ok = b.run(r) && b.pl.finished && !b.pl.deaths
    return { name: r.name, ok, inputs: b.rows, summary: b.summary(), trace: b.trace }
  })
  const replay = {
    hz: cfg.physics.hz,
    format: ['ticks', 'yaw', 'pitch', 'keys'],
    rows: a.physics.bot.rows,
    summary: saved.replay,
    trace: a.physics.bot.trace,
  }
  for (let f of [replay, e, ...alt.map((r) => ({ rows: r.inputs, summary: r.summary }))]) {
    let pl = new Player(a.c)
    for (let i of inputs(f.rows)) pl.tick(i)
    assert(pl.finished && dist(pl.p, f.summary.end) < 0.001 && pl.age === f.summary.ticks, 'Replay diverged')
  }
  assert(
    e.ok &&
      a.metrics.valid &&
      !a.metrics.penalty &&
      a.metrics.readable &&
      ref.ok &&
      bench.equivalent &&
      alt.every((b) => b.ok),
  )
  assert.equal(t.m.worldHash, a.metrics.worldHash)
  assert.equal(t.m.quality, a.metrics.quality)
  const landing = Object.fromEntries(
    w.zones.map((z) => [z.id, a.physics.cit.at(z.p, { mask: 7, tide: 0, lift: 0 })]),
  )
  const independent = reference(w)
  const negative = verify(w, { forceAllBits: true, faultSealAfterCP: true })
  const failure = reference(w, true)
  assert(matches(independent, ref), 'Reference graph disagrees with explicit product')
  assert(!negative.ok && negative.locks > 0 && negative.counterexample.length > 0 && matches(failure, negative))
  const measured = timeReturn(a, true)
  assert(measured && measured.coverage > 0 && measured.seconds > 1)
  put(key + '/rejoin.json', measured)
  const summary = {
    ...saved,
    shortcut: { before: returns[i].prior, after: timeReturn(a) },
    independent,
    negative,
    negativeIndependent: failure,
    benchmark: { ...bench, cpu: cpus()[0].model, node: process.version },
    explicit: ref,
    extended: e.summary,
    checks: e.checks,
    alternatives: alt.map((s) => ({ ok: s.ok, name: s.name, summary: s.summary })),
    machineProof: true,
  }
  lighting(a, key)
  put(key + '/genome.json', g, true)
  put(key + '/world.json', {
    version: g.version,
    columns: g.H,
    volumes: g.volumes,
    zones: w.zones,
    spans: landing,
    bodies: w.bodies,
    sacred: w.reservations,
    water: w.water,
    doors: w.holes,
    VCS: w.cores,
    devices: w.things,
    hooks: w.triggers,
    bridge: w.bridge,
    edges: w.edges,
    regions: rg.members,
    regionGraph: rg.graph,
    routes: a.routes,
  })
  put(key + '/validation.json', summary)
  put(key + '/replay.json', replay)
  put(key + '/expedition.json', e)
  put(key + '/alternatives.json', alt)
  put(key + '/motions.json', a.physics.motions)
  put(key + '/raster.json', a.proxy.files)
  let entry = {
    id: g.seed,
    name: names[i],
    en: english[i],
    metrics: a.metrics,
    checks: e.checks,
    proof: bench,
    episodeSeconds: e.summary.seconds,
  }
  index.push(entry)
  console.log('exported', key, a.physics.motions.length, e.summary.seconds + 's')
}
put('cases/index.json', index, true)
put(
  'archive/run.json',
  {
    node: process.version,
    training: pool.length,
    retained: qualified.length,
    base: base.length,
    lead: base.filter(lead).length,
    hopsPerFamily: batch,
    returnBasins: returns.map((t) => t.attempts.length),
    elapsedSeconds: round((performance.now() - began) / 1000),
    finalists: index.map((s) => s.id),
  },
  true,
)
