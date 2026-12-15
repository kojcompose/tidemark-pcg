import { RNG, clamp, mean, range, cfg, sum, round, hex } from '../core/math'
import { Genome, World, Motif } from '../core/types'
import { makeGenome } from '../genome/grammar'
import { difference } from '../evaluate/diversity'
import { evaluate, Result, Metrics } from '../evaluate/evaluate'
import { shortcutProposals } from './shortcuts'
import { mutate, demolish, repair, polish, Mutation, operators } from './mutations'

export type Specimen = { g: Genome; m: Metrics }
export type Elite = { Feasible?: Specimen; Infeasible?: Specimen }
export const specimen = (a: Result): Specimen => ({ g: a.w.g, m: a.metrics })
export function compare(a: Metrics, b: Metrics) {
  return (
    a.Vhard - b.Vhard ||
    a.penalty - b.penalty ||
    b.quality - a.quality ||
    a.worldHash.localeCompare(b.worldHash)
  )
}
const squared = (x: number[], b: number[]) => sum(x.map((n, i) => (n - b[i]) ** 2))
const unitBox = (a: number[]) =>
  a.map((v, i) => clamp((v - [0.018, 0.12, 0.17, 0.32][i]) / [0.072, 0.56, 0.34, 0.62][i]))
function centroid(x: number[], seeds: number[][]) {
  let i = 0,
    v = Infinity
  for (let j = 0; j < seeds.length; j++) {
    let d = squared(x, seeds[j])
    if (d < v) {
      i = j
      v = d
    }
  }
  return i
}
/** Stratified CVT: family is a decision-graph descriptor, not a reward. */
export function tessellate(n = cfg.sampling.niches) {
  let r = new RNG('tide/cvt/4.1'),
    design = range(1536).map(() => range(4).map(() => r.f()))
  let points = design.slice(0, n)
  for (let k = 0; k < 11; k++) {
    let partition = points.map(() => [] as number[][])
    for (let x of design) partition[centroid(x, points)].push(x)
    points = partition.map((xs, j) => (xs.length ? range(4).map((i) => mean(xs.map((x) => x[i]))) : points[j]))
  }
  return points.map((xs) => xs.map((v) => round(v, 6)))
}
const defaultSeeds = tessellate()
export class Archive {
  bins = new Map<string, Elite>()
  constructor(public centers = defaultSeeds) {}
  address(m: Metrics) {
    return m.features.family + '@' + centroid(unitBox(m.BC), this.centers)
  }
  offer(s: Specimen) {
    let k = this.address(s.m),
      bin = this.bins.get(k) ?? {}
    let type: keyof Elite = s.m.valid ? 'Feasible' : 'Infeasible'
    let prev = bin[type]
    if (!prev || compare(s.m, prev.m) < 0) {
      bin[type] = s
      this.bins.set(k, bin)
      return true
    }
    return false
  }
  add(a: Result) {
    return this.offer(specimen(a))
  }
  all(valid = true) {
    return [...this.bins.values()]
      .flatMap((c) => {
        let item = valid ? c.Feasible : c.Infeasible
        return item ? [item] : []
      })
      .sort((a, b) => compare(a.m, b.m))
  }
  json() {
    return {
      centers: this.centers,
      BC: ['ascent', 'exposure', 'hub-loop', 'skyline'],
      bins: Object.fromEntries(this.bins),
    }
  }
}
export function selectDistant(data: Specimen[], count: number, lead?: (v: Specimen) => boolean) {
  if (count <= 0) return []
  const candidates: Specimen[] = [],
    sort = [...data].sort((a, b) => compare(a.m, b.m))
  for (let s of sort) {
    let f = s.m.features
    if (
      candidates.some((h) => {
        let b = h.m.features
        return (
          b.event === f.event ||
          b.trace === f.trace ||
          b.sky === f.sky ||
          (b.structure === f.structure && difference(f, b) < 0.45)
        )
      })
    )
      continue
    candidates.push(s)
  }
  if (!candidates.length) return []
  let out = [candidates.find((s) => lead?.(s)) ?? candidates[0]]
  while (out.length < count) {
    const avail = candidates.filter((s) => !out.includes(s))
    if (!avail.length) break
    const novel = avail.filter((s) => !out.some((t) => t.g.motif === s.g.motif))
    let pool = novel.length ? novel : avail
    let ranked = pool
      .map((s) => ({ s, d: Math.min(...out.map((b) => difference(s.m.features, b.m.features))) }))
      .sort((a, b) => b.d - a.d || compare(a.s.m, b.s.m))
    out.push(ranked[0].s)
  }
  return out
}
export type Log = {
  phase: string
  op: string
  parent: string
  child: string
  niche: string
  accepted: boolean
  replaced: boolean
  seed: string
  V: number
  C1: number
  Q: number
  failures: string[]
  dirty: number[]
  rebuilt: number[]
  locked: boolean
  timing?: number[]
  priorTiming?: number[]
  change?: { id?: string; old?: number; now?: number; slack?: number[] }
}
export type SearchOptions = {
  seed: string
  motif?: Motif
  roots: number
  hops: number
  polish: number
  champions: number
  initial?: Specimen[]
  // For an episode request, anchor a fresh basin to an existing elite.
  firstMove?: { source: Specimen; mutation: Mutation }
  seekShortcut?: boolean
  onProgress?: (s: {
    phase: string
    index: number
    limit: number
    best: number
    feasible: number
    op: string
  }) => void
}
function stable(a: Result, b: Result) {
  return (
    a.metrics.shape === b.metrics.shape &&
    a.w.g.golden.join('|') === b.w.g.golden.join('|') &&
    b.state.B.bypass === a.state.B.bypass &&
    (!a.metrics.valid || b.metrics.valid)
  )
}
function probabilistic(a: Result, b: Result, r: RNG, temp: number) {
  if (a.metrics.valid !== b.metrics.valid) return b.metrics.valid
  if (compare(b.metrics, a.metrics) <= 0) return true
  let delta =
    b.metrics.Vhard - a.metrics.Vhard ||
    b.metrics.penalty - a.metrics.penalty ||
    a.metrics.quality - b.metrics.quality
  return r.f() < Math.exp(-Math.max(0, delta) / temp)
}
export function search(opt: SearchOptions) {
  const archive = new Archive(),
    random = new RNG('basin/' + opt.seed),
    log: Log[] = []
  for (let t of opt.initial ?? []) archive.offer(t)
  const count = opt.roots + opt.hops * 10 + opt.polish * opt.champions
  const record = (phase: string, a: Result, parent?: Result, m?: Mutation, accepted = true, locked = false) => {
    let metrics = a.metrics
    let replaced = archive.add(a)
    let timing = a.load.events.map((e) => e.seen)
    let item = {
      phase,
      op: m?.op ?? 'Construct',
      parent: parent?.metrics.worldHash ?? '',
      child: metrics.worldHash,
      niche: archive.address(metrics),
      seed: metrics.seed,
      accepted,
      replaced,
      V: metrics.Vhard,
      C1: metrics.penalty,
      Q: metrics.quality,
      failures: [...new Set(a.bad.map((b) => b.code))],
      dirty: m?.dirty ?? [],
      rebuilt: a.w.rebuilt,
      locked,
      timing,
      priorTiming: parent?.load.events.map((e) => e.seen),
      change: m ? { id: m.where, old: m.old, now: m.now, slack: m.slack } : undefined,
    }
    log.push(item)
    opt.onProgress?.({
      phase,
      index: log.length,
      limit: count,
      best: archive.all()[0]?.m.quality ?? 0,
      feasible: archive.all().length,
      op: item.op,
    })
  }
  function child(a: Result, m: Mutation, lock: boolean, stage: string, r: RNG, temp: number) {
    let b = evaluate(m.g, { base: a.w, dirty: m.dirty, repairRoute: !lock, full: true })
    let same = !lock || stable(a, b)
    let chosen = same && probabilistic(a, b, r, temp)
    // The elite archive can accept a new niche independently of the annealing chain.
    // An invalid locked move is rejected; its C0 defects still enter the infeasible pool.
    if (same || !b.metrics.valid) record(stage, b, a, m, chosen, lock)
    else
      log.push({
        phase: stage,
        op: m.op,
        parent: a.metrics.worldHash,
        child: b.metrics.worldHash,
        seed: b.w.g.seed,
        niche: archive.address(b.metrics),
        accepted: false,
        replaced: false,
        V: b.metrics.Vhard,
        C1: b.metrics.penalty,
        Q: b.metrics.quality,
        failures: ['LOCK_MISMATCH'],
        dirty: m.dirty,
        rebuilt: b.w.rebuilt,
        locked: true,
      })
    return { b, chosen }
  }
  function fix(a: Result, r: RNG) {
    for (let i = 0; i < 3 && (a.metrics.Vhard || a.w.repairs.length); i++) {
      let moved = child(a, repair(a, r), false, 'repair', r, 0.00001)
      if (moved.chosen || moved.b.w.repairs.length < a.w.repairs.length) a = moved.b
      else break
    }
    return a
  }
  for (let i = 0; i < opt.roots; i++) {
    let g = makeGenome(i === 0 ? opt.seed : opt.seed + '.' + i, opt.motif)
    let a = evaluate(g, { full: true })
    record('init', a)
    if (opt.hops > 0 || opt.champions > 0) fix(a, random.fork('init' + i))
  }
  let incumbent: Specimen | undefined
  for (let i = 0; i < opt.hops; i++) {
    let r = random.fork('jump' + i),
      pool = archive.all(),
      bad = archive.all(false)
    const first = i === 0 ? opt.firstMove : undefined
    let pick =
      first?.source ??
      ((i % 3 === 2 && bad.length) || !pool.length
        ? r.pick(bad)
        : incumbent && r.chance(0.62)
          ? incumbent
          : r.pick(pool))
    if (!pick) break
    let a = fix(evaluate(copyGene(pick.g), { full: true }), r)
    const targeted =
      first?.mutation ??
      (opt.seekShortcut &&
      i === 0 &&
      a.metrics.valid &&
      !a.loops.cycles.some((c) => c.kind === 'LATCH' && c.seconds > 1 && c.coverage > 0)
        ? shortcutProposals(a)[0]?.mutation
        : undefined)
    let jump = child(
      a,
      targeted ?? mutate(a, r, operators[(i + random.state) % operators.length]),
      false,
      'A',
      r,
      0.06,
    )
    let b = fix(jump.b, r)
    for (let j = 0; j < 9; j++) {
      let m = polish(b, r),
        s = child(b, m, true, 'A', r, 0.035 * (1 - j / 10))
      if (s.chosen) b = s.b
    }
    let keep = probabilistic(a, b, r, 0.04 / (1 + i * 0.12))
    log.push({
      phase: 'basin',
      op: 'Metropolis',
      niche: archive.address(b.metrics),
      seed: b.w.g.seed,
      parent: a.metrics.worldHash,
      child: b.metrics.worldHash,
      accepted: keep,
      replaced: false,
      V: b.metrics.Vhard,
      C1: b.metrics.penalty,
      Q: b.metrics.quality,
      failures: [],
      dirty: [],
      rebuilt: [],
      locked: false,
    })
    incumbent = specimen(keep ? b : a)
  }
  const leaders = selectDistant(archive.all(), opt.champions)
  for (let [i, t] of leaders.entries()) {
    let r = random.fork('polish' + i),
      a = evaluate(copyGene(t.g), { full: true })
    let m = demolish(a)
    if (m) {
      let v = child(a, m, true, 'ruin', r, 0.005)
      if (v.chosen) a = v.b
    }
    for (let j = 0; j < opt.polish; j++) {
      let v = child(a, polish(a, r), true, 'B', r, 0.008 / (j + 1))
      if (v.chosen) a = v.b
    }
  }
  const ranked = archive.all()
  let winner: Result | undefined
  for (let e of ranked) {
    let a = evaluate(copyGene(e.g), { full: true })
    if (
      a.metrics.worldHash !== e.m.worldHash ||
      !a.metrics.valid ||
      !a.metrics.readable ||
      a.w.repairs.length
    ) {
      if (!a.metrics.valid) record('final-failed', a)
      continue
    }
    winner = a
    break
  }
  return { archive, log, winner }
}
export const copyGene = (s: Genome): Genome => structuredClone(s)
