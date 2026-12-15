import { compress, consequences } from './corridors'
import { atan2, norm2 } from '../core/math'
import {
  P,
  V,
  v,
  dir,
  cfg,
  clamp,
  up,
  add,
  sub,
  mix,
  unit,
  flat,
  dist,
  dot,
  xz,
  pairs,
  mean,
  sum,
  round,
  geo,
  entropy,
  jaccard,
  hex,
  hash,
  unique,
  range,
  pathLength,
  resample,
} from '../core/math'
import { World, Route, Routes, PathStep, Flags, sid, Edge } from '../core/types'
import { Field } from '../world/indices'
import { Frames } from './sight'
import { Network, label, zonePath } from '../genome/routes'
import { adjacency, traverse } from '../motion/nav'
import { near } from '../genome/grammar'

export function pacing(r: Route, fr: Frames, field: Field) {
  const h = cfg.sampling.paceStep
  const points = resample(r.points, h)
  const samples = points.map((p) => {
    let q = up(p, 1.16),
      clear = field.meters(q)
    let a = add(q, v(-3.5, -1, -3.5)),
      b = add(q, v(3.5, 3.4, 3.5))
    let free = field.free(a, b, true)
    return {
      clear: round(clear),
      free: round(free),
      o: round(Math.log1p(clear / (2 * P.radius)) + Math.log1p(free / 25)),
    }
  })
  let o = samples.map((z) => z.o),
    lag = Math.round(cfg.sampling.lagMeters / h)
  let peaks = range(o.length).filter(
    (i) =>
      i > 0 &&
      i < o.length - 1 &&
      o[i] > o[i - 1] &&
      o[i] >= o[i + 1] &&
      o[i] - Math.max(Math.min(...o.slice(Math.max(0, i - 5), i)), Math.min(...o.slice(i + 1, i + 6))) >
        cfg.sampling.peakProminence,
  )
  let rho = autocorrelation(o, lag)
  let sync: { i: number; step: number; change: number; framing: number }[] = []
  let offset = 0
  for (let i = 0; i < r.steps.length; i++) {
    let s = r.steps[i],
      len = pathLength(s.points)
    let f = fr.frames.find((p) => p.index === i && !p.branch)
    if (f) {
      let t = clamp(Math.round((offset + dist(s.points[0], f.p)) / h), 0, o.length - 1)
      let narrow = o.slice(Math.max(t - 3, 0), t),
        big = o.slice(t + 1, t + 5)
      let delta = Math.max(...big) - mean(narrow)
      if (narrow.length >= 2 && Math.max(...narrow) < mean(o) + 0.1 && delta >= 0.35 && f.score >= 0.28)
        sync.push({ i: t, step: i, change: round(delta), framing: f.score })
    }
    offset += len
  }
  const per = (peaks.length * 100) / Math.max(1, offset),
    [lo, hi] = cfg.sampling.peaksPer100m
  const hasRange = Math.max(...o) - Math.min(...o) > 0.2
  let score = hasRange
    ? clamp(
        0.39 * clamp(0.5 - rho * 0.7) +
          0.28 * clamp(Math.min(per / lo, hi / Math.max(0.01, per))) +
          0.33 * (1 - Math.exp(-sync.length / 2)),
      )
    : 0
  return {
    h,
    lag,
    meters: round(offset),
    negativeRho: round(-rho),
    peaks,
    per100: round(per),
    sync,
    samples,
    score: round(score),
  }
}
export function autocorrelation(o: number[], lag: number) {
  if (lag >= o.length) return 0
  let a = o.slice(0, -lag),
    b = o.slice(lag),
    ma = mean(a),
    mb = mean(b)
  let ab = 0,
    aa = 0,
    bb = 0
  for (let i = 0; i < a.length; i++) {
    let x = a[i] - ma,
      y = b[i] - mb
    ab += x * y
    aa += x * x
    bb += y * y
  }
  return aa * bb < 1e-12 ? 0 : clamp(ab / Math.sqrt(aa * bb), -1, 1)
}
function degrees(w: World) {
  let adj = adjacency(w),
    D = new Map<string, number>(),
    between = new Map<string, number>(),
    cuts = new Set<string>()
  for (let [k, ns] of adj) {
    D.set(k, unique(ns.map((e) => e.to)).length)
    between.set(k, 0)
  }
  // Brandes for unweighted decision steps.
  for (let origin of adj.keys()) {
    let q = [origin],
      dist = new Map([[origin, 0]]),
      sigma = new Map([[origin, 1]]),
      back = new Map<string, string[]>(),
      dep = new Map<string, number>()
    for (let a of q)
      for (let e of adj.get(a) ?? []) {
        let b = e.to,
          d = dist.get(a)! + 1
        if (!dist.has(b)) {
          q.push(b)
          dist.set(b, d)
          sigma.set(b, 0)
          back.set(b, [])
        }
        if (dist.get(b) === d) {
          sigma.set(b, sigma.get(b)! + sigma.get(a)!)
          back.get(b)!.push(a)
        }
      }
    for (let a of q.reverse()) {
      for (let parent of back.get(a) ?? []) {
        dep.set(parent, (dep.get(parent) ?? 0) + (sigma.get(parent)! / sigma.get(a)!) * (1 + (dep.get(a) ?? 0)))
      }
      if (a !== origin) between.set(a, between.get(a)! + (dep.get(a) ?? 0))
    }
  }
  let und = new Map<string, Set<string>>()
  for (let a of adj.keys()) und.set(a, new Set())
  for (let e of w.edges) {
    und.get(e.a)!.add(e.b)
    und.get(e.b)!.add(e.a)
  }
  // Low links and dominators are computed before region reduction.
  const dfn = new Map<string, number>(),
    low = new Map<string, number>()
  function visit(a: string, p: string) {
    let t = dfn.size
    dfn.set(a, t)
    low.set(a, t)
    let children = 0
    for (let b of und.get(a) ?? []) {
      if (!dfn.has(b)) {
        children++
        visit(b, a)
        low.set(a, Math.min(low.get(a)!, low.get(b)!))
        if (p && low.get(b)! >= t) cuts.add(a)
      } else if (b !== p) low.set(a, Math.min(low.get(a)!, dfn.get(b)!))
    }
    if (!p && children > 1) cuts.add(a)
  }
  for (let a of und.keys()) if (!dfn.has(a)) visit(a, '')
  const start = sid(w.g.sites.entry),
    goal = sid(w.g.sites.beacon)
  let dom: string[] = []
  for (let k of adj.keys()) {
    if (k === start || k === goal) continue
    let q = new Set([start])
    for (let u of q) for (let e of adj.get(u) ?? []) if (e.to !== k) q.add(e.to)
    if (!q.has(goal)) dom.push(k)
  }
  let scale = Math.max(1, ...between.values())
  let hub = (id: string) =>
    clamp((0.55 * (between.get(id) ?? 0)) / scale + 0.45 * clamp(((D.get(id) ?? 0) - 1) / 3))
  return { adj, D, hub, cuts: [...cuts], dom }
}
export function reuse(w: World, r: Route) {
  let traversed = unique(zonePath(r.steps)),
    multi = new Map<number, Set<number>>()
  for (let z of traversed) {
    let u = w.byId.get(z)!
    if (u.kind === 'BRIDGE') continue
    if (!multi.has(u.c)) multi.set(u.c, new Set())
    multi.get(u.c)!.add(u.k)
  }
  let roof: { c: number; lower: string; upper: string; area: number }[] = []
  let ids = zonePath(r.steps)
  for (let [c, ks] of multi) {
    for (let k of ks) {
      let t = w.byId.get(c + '@' + k)!
      if (t.kind !== 'TERRACE') continue
      let l = w.zones.find(
        (m) =>
          m.c === c &&
          m.top === k &&
          m.kind === 'INDOOR' &&
          ids.includes(m.id) &&
          ids.indexOf(m.id) < ids.lastIndexOf(t.id),
      )
      if (!l) continue
      let area = (Math.min(l.x1, t.x1) - Math.max(l.x0, t.x0)) * (Math.min(l.z1, t.z1) - Math.max(l.z0, t.z0))
      for (let h of w.cores.filter((q) => q.to === t.id))
        for (let b of h.cuts) area -= (b.x1 - b.x0) * (b.z1 - b.z0)
      if (area > 0) roof.push({ c, lower: l.id, upper: t.id, area: round(area) })
    }
  }
  let dual = w.cores
    .filter((h) => h.under)
    .flatMap((c) => {
      let a = r.steps.findIndex((s) => s.id === c.id + '/under'),
        b = r.steps.findIndex((s) => s.id === c.id)
      if (a < 0 || b < 0) return []
      let x = mix(c.under!.cross[0], c.under!.cross[1], 0.5)
      let y = c.pitch * xz(x, c.runs[0].p)
      return [
        {
          id: c.id,
          lower: a,
          upper: b,
          x: round(x.x),
          z: round(x.z),
          rise: round(y),
          clear: round(y - P.thick),
        },
      ]
    })
  let stack = mean([...multi.values()].map((z) => +(z.size > 1)))
  return {
    dual,
    roof,
    stack: round(stack),
    bridgeUnder: ids.includes('span') && ids.includes(w.g.bridge.shaft + '@0'),
    columns: [...multi].map(([c, ks]) => [c, ...ks]),
  }
}
export function continuity(w: World, routes: Routes, fr: Frames) {
  let r = routes.golden,
    net = new Network(w),
    { adj, D, hub, cuts, dom } = degrees(w)
  let f = { mask: 7, tide: 0, lift: 0 }
  const reduction = compress(w),
    future = consequences(w, net, r)
  let cycles: {
    id: string
    kind: string
    detour: number
    depth: number
    seconds: number
    fold: number
    rise: number
    novelty: number
    hub: number
    ids: string[]
    coverage: number
    counter: ReturnType<typeof future.counterfactual>
    localSaving: number
  }[] = []
  let seen = new Set<string>()
  for (let edge of w.edges) {
    if (edge.origin === 'miss') continue
    const omit = (t: PathStep) => (t.id === edge.id ? Infinity : t.cost)
    let alt = net.shortest(edge.b, edge.a, f, omit)
    if (!alt || alt.length < 2) continue
    const set = unique(alt.map((e) => e.id).concat(edge.id)),
      key = set.slice().sort().join(' ')
    if (seen.has(key) && !['LATCH', 'ELEVATOR'].includes(edge.kind)) continue
    seen.add(key)
    let direct = xz(w.byId.get(edge.a)!.p, w.byId.get(edge.b)!.p),
      dy = zonePath(alt).map((n) => w.byId.get(n)!.p.y)
    let time = sum(alt.map((e) => e.cost))
    const counter = future.counterfactual(edge)
    const localSaving = Math.max(0, time - edge.cost)
    const saving = counter.best?.saved ?? 0
    let onPath = new Set(r.steps.map((s) => s.id))
    let coverage = set.filter((x) => onPath.has(x)).length
    cycles.push({
      id: edge.id,
      kind: edge.kind,
      detour: round(time),
      counter,
      localSaving: round(localSaving),
      depth: 1,
      seconds: round(saving),
      fold: round(sum(alt.map((s) => pathLength(s.points))) / Math.max(1, norm2(direct, dy[0] - dy.at(-1)!))),
      rise: Math.max(...dy) - Math.min(...dy),
      novelty: round(1 - coverage / set.length),
      hub: round(Math.max(hub(edge.a), hub(edge.b))),
      ids: set,
      coverage,
    })
  }
  // Actual excursions on the persisted trace, rather than all simple graph cycles.
  let mainFrames = fr.frames.filter((f) => !f.branch),
    nodes = zonePath(r.steps),
    excursions: {
      id: string
      a: number
      b: number
      pivot: number
      outbound: string[]
      inbound: string[]
      repeat: number
      total: number
      nonOverlap: number
      fresh: number
      depth: number
      hub: number
    }[] = []
  function views(a: number, b: number) {
    return unique(
      mainFrames
        .filter((f) => f.index >= a && f.index < b)
        .flatMap((f) =>
          f.hits
            .filter((k) => k >= 0)
            .map((k) => w.bodies[k].owner + '@' + Math.round((atan2(f.dir.z, f.dir.x) * 4) / Math.PI)),
        ),
    )
  }
  for (let a = 0; a < nodes.length; a++) {
    let b = nodes.indexOf(nodes[a], a + 1)
    if (b < a + 2) continue
    let pivot = a + 1,
      best = -1
    for (let i = a + 1; i < b; i++) {
      let d = dist(w.byId.get(nodes[i])!.p, w.byId.get(nodes[a])!.p)
      if (d > best) {
        best = d
        pivot = i
      }
    }
    const segments = reduction.overlap(r.steps.slice(a, pivot), r.steps.slice(pivot, b))
    let vis = views(pivot, b),
      ov = views(a, pivot)
    excursions.push({
      id: nodes[a],
      a,
      b,
      pivot,
      ...segments,
      fresh: round(vis.filter((x) => !ov.includes(x)).length / Math.max(1, vis.length)),
      depth: 1,
      hub: round(hub(nodes[a])),
    })
  }
  excursions.sort((a, b) => a.b - a.a - (b.b - b.a))
  for (let e of excursions)
    e.depth = 1 + Math.max(0, ...excursions.filter((s) => s.a > e.a && s.b < e.b).map((s) => s.depth))
  let layers = reuse(w, r)
  let choices = routes.alternatives.map((a) => 1 - jaccard(reduction.ids(a.steps), reduction.ids(r.steps)))
  let effective = cycles.filter((s) => s.seconds > 1 && s.coverage > 0)
  let strength = mean(effective.map((s) => Math.sqrt((1 - Math.exp(-s.seconds / 8)) * s.hub)))
  let quality = mean(excursions.map((e) => e.nonOverlap * 0.52 + e.fresh * 0.29 + e.hub * 0.19))
  let utility = clamp(0.56 * strength + 0.44 * quality)
  let stack = clamp(
    layers.stack * 1.22 +
      (layers.dual.length ? 0.26 : 0) +
      (layers.roof.length ? 0.2 : 0) +
      (layers.bridgeUnder ? 0.14 : 0),
  )
  let choice = clamp(sum(choices) * 0.68 + Math.min(0.35, effective.length / 16))
  let score = round(geo([utility, stack, choice]))
  return {
    cycles,
    corridors: reduction.groups,
    service: future.anchors,
    excursions,
    choices: choices.map((x) => round(x)),
    effective: effective.length,
    strength: round(strength),
    quality: round(quality),
    layers,
    cuts,
    dominators: dom,
    hubs: [...adj.keys()].map((k) => [k, round(hub(k))] as [string, number]),
    score,
  }
}
