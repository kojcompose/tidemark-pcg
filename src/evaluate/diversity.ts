import {
  V,
  v,
  dist,
  sum,
  round,
  mean,
  entropy,
  hex,
  range,
  angles,
  xz,
  sub,
  flat,
  angleDiff,
  unique,
  pairs,
  clamp,
  resample,
} from '../core/math'
import { World, Routes, Route, sid } from '../core/types'
import { continuity } from './experience'
import { adjacency } from '../motion/nav'
import { near } from '../genome/grammar'

export type Signature = {
  event: string
  trace: string
  sky: string
  structure: string
  walk: string
  census: string[]
  skyline: number[]
  BC: number[]
  family: string
}
const runLength = <T>(x: T[]) => x.filter((a, i) => !i || a !== x[i - 1])
export function signature(w: World, routes: Routes, loop: ReturnType<typeof continuity>): Signature {
  const g = w.g,
    H = g.H,
    r = routes.golden
  let m = adjacency(w),
    colored = new Map<string, string>(),
    blind = new Map<string, string>()
  for (let z of w.zones) {
    let tags = w.things
      .filter((t) => t.zone === z.id)
      .map((t) => t.kind)
      .sort()
    colored.set(
      z.id,
      [...tags, z.id === sid(g.sites.entry) ? 'entry' : '', z.kind, z.under ? 'under' : ''].join(':'),
    )
    blind.set(z.id, String(m.get(z.id)?.length))
  }
  for (let i = 0; i < 5; i++) {
    let prev = colored,
      prev0 = blind
    colored = new Map()
    blind = new Map()
    for (let [id, edges] of m) {
      colored.set(
        id,
        hex([
          prev.get(id),
          edges
            .map((e) =>
              [e.kind, e.need, e.water, Math.sign(e.points.at(-1)!.y - e.points[0].y), prev.get(e.to)].join(
                '.',
              ),
            )
            .sort(),
        ]),
      )
      blind.set(id, hex([prev0.get(id), edges.map((e) => prev0.get(e.to)).sort()]))
    }
  }
  let census = r.steps.map((s) => {
    let x = w.byId.get(s.from)!,
      y = w.byId.get(s.to)!
    let d = m.get(s.from)!.length,
      move = s.kind === 'DOOR' || s.kind === 'WALK' ? 'walk' : s.kind
    return [Math.min(d, 4), x.kind[0], move, Math.sign(y.k - x.k)].join(':')
  })
  let walk = runLength(
    r.steps.map((s) => (s.kind === 'WALK' || s.kind === 'DOOR' ? w.byId.get(s.to)!.kind : s.kind)),
  )
  let dirs = r.steps.map((s) => angles(sub(s.points.at(-1)!, s.points[0])).yaw)
  let turns = pairs(dirs).map(([a, b]) => Math.round((angleDiff(b, a) * 4) / Math.PI)),
    mirror = turns.map((x) => -x)
  let trace = hex([census, [turns.join(','), mirror.join(',')].sort()[0]])
  let silhouettes: string[] = [],
    grad: number[] = [],
    skyline: number[] = []
  for (let ax of [0, 1]) {
    let size = ax ? g.nz : g.nx
    let rows = range(size).map((i) =>
      range(H.length)
        .filter((c) => i === (ax ? Math.floor(c / g.nx) : c % g.nx))
        .map((c) => H[c]),
    )
    let top = rows.map((xs) => Math.max(0, ...xs))
    skyline.push(...top)
    grad.push(...pairs(top).map(([a, b]) => Math.abs(a - b)))
    for (let reverse of [false, true]) {
      let lines = reverse ? rows.slice().reverse() : rows
      silhouettes.push(
        lines.map((x) => x.join('.')).join('/'),
        lines.map((x) => x.slice().reverse().join('.')).join('/'),
      )
    }
  }
  let ascent = 0,
    out = 0,
    path = 0
  for (let s of r.steps) {
    let length = sum(pairs(s.points).map(([a, b]) => dist(a, b)))
    ascent += sum(pairs(s.points).map(([a, b]) => Math.max(0, b.y - a.y)))
    let exposed = [s.from, s.to].filter((id) => w.byId.get(id)?.kind !== 'INDOOR').length * 0.5
    out += length * exposed
    path += length
  }
  let centrality = mean(loop.hubs.map((p) => p[1])),
    rank = Math.max(0, w.edges.length - w.zones.length + 1) / Math.max(1, w.zones.length)
  let BC = [
    ascent / Math.max(1, path),
    out / Math.max(1, path),
    Math.sqrt(centrality * rank),
    entropy(grad, 7),
  ].map((x) => round(x, 6))
  let topology = hex([...blind.values()].sort())
  let branchFraction = mean([...m.values()].map((x) => +(x.length >= 3)))
  let family = [
    branchFraction > 0.52 ? 'mesh' : branchFraction > 0.36 ? 'fork' : 'chain',
    loop.dominators.length > 10 ? 'spine' : 'open',
    loop.excursions.some((s) => s.depth >= 3) ? 'nested' : 'simple',
  ].join('/')
  return {
    event: hex([
      [...colored.values()].sort(),
      g.episodes.map((e) => [e.tease, e.acquire, e.returnPolicy]).sort(),
    ]),
    trace,
    sky: hex(silhouettes.sort()[0]),
    structure: topology,
    walk: hex(walk),
    census,
    skyline,
    BC,
    family,
  }
}
export function editDistance(a: (string | number)[], b: (string | number)[]) {
  let v = range(b.length + 1)
  for (let i = 1; i <= a.length; i++) {
    let u = [i]
    for (let j = 1; j <= b.length; j++)
      u.push(Math.min(v[j] + 1, u[j - 1] + 1, v[j - 1] + +(a[i - 1] !== b[j - 1])))
    v = u
  }
  return v[b.length] / Math.max(1, a.length, b.length)
}
export function difference(a: Signature, b: Signature) {
  const paths = editDistance(a.census, b.census),
    height = editDistance(a.skyline, b.skyline)
  const behavior = Math.hypot(...a.BC.map((x, i) => (x - b.BC[i]) * [5, 1.5, 2, 1][i]))
  return Math.hypot(paths, height, behavior, a.family === b.family ? 0 : 0.26)
}
