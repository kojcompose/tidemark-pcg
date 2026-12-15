import {
  P,
  V,
  cfg,
  range,
  dist,
  add,
  v,
  sub,
  clamp,
  round,
  sum,
  mean,
  geo,
  hinge,
  hex,
  unique,
} from '../core/math'
import { World, Genome, Problem, Slot, Routes, sid } from '../core/types'
import { near } from '../genome/grammar'
import { plan } from '../genome/routes'
import { prepare } from '../motion/nav'
import { materialize } from '../world/compile'
import { Field, RayGrid } from '../world/indices'
import { framing, promises, mechanismReadback } from './sight'
import { audit } from './raster'
import { continuity, pacing } from './experience'
import { signature } from './diversity'
import { verify } from '../verify/state'
import { validatePhysical } from '../verify/physical'
import { Pilot } from '../motion/replay'

export type Options = {
  base?: World
  dirty?: number[]
  repairRoute?: boolean
  full?: boolean
  save?: boolean
  field?: Field
}
export const topologyHash = (w: World) =>
  hex(
    w.edges
      .map((e) => [e.id, e.a, e.b, e.kind, e.need, e.water, e.one, e.width === 1.6])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  )
export function envelope(w: World) {
  let H = w.g.H
  let walls = 0,
    windows = 0
  let aspect: number[] = []
  for (let z of w.zones.filter((z) => z.kind === 'INDOOR' && !z.under)) {
    let l = z.x1 - z.x0,
      h = (z.top - z.k) * P.half - P.thick,
      b = z.z1 - z.z0
    walls += 2 * (l + b) * h
    aspect.push(Math.max(l / b, b / l))
  }
  for (let o of w.holes) if (o.kind === 'window') windows += o.w * o.h
  let tv = mean(
    range(H.length).flatMap((c) =>
      near(w.g, c)
        .filter((t) => t < c && H[c] >= 0 && H[t] >= 0)
        .map((t) => Math.abs(H[t] - H[c])),
    ),
  )
  return { wwr: windows / Math.max(0.001, walls), aspect: Math.max(1, ...aspect), tv }
}
export function evaluate(g: Genome, opt: Options = {}) {
  let start = performance.now()
  let w = materialize(g, opt.base, opt.dirty),
    c = prepare(w),
    routes = plan(w, opt.repairRoute)
  let physics = validatePhysical(c, routes, !!opt.full, !!opt.save),
    state = verify(w)
  let physically = performance.now(),
    rays = new RayGrid(w),
    fr = framing(w, routes, rays)
  let load = promises(w, routes.golden, fr),
    readback = mechanismReadback(w, rays),
    envelopeTests = envelope(w)
  let metricTime = performance.now(),
    field = opt.field ?? new Field(w),
    pace = pacing(routes.golden, fr, field)
  let loops = continuity(w, routes, fr),
    features = signature(w, routes, loops)
  let rasterTime = performance.now(),
    proxy = audit(w, fr.poses, opt.save),
    end = performance.now()
  let bad: Problem[] = [...physics.issues, ...state.problems]
  for (let m of readback) if (!m.ok) bad.push({ code: 'READBACK', id: m.id, value: 1, at: m.source })
  if (!proxy.shape.ok) bad.push({ code: 'VISUAL', id: 'surface', value: 1 + proxy.shape.areaError })
  if (fr.poses.length < 15) bad.push({ code: 'FRUSTUM', id: 'Golden', value: 15 - fr.poses.length })
  if (
    g.cores.filter((h) => h.type !== 'LIFT').length < 2 ||
    g.cores.filter((h) => h.type !== 'LIFT').length > 4
  )
    bad.push({ code: 'CORE_COUNT', id: 'world', value: 1 })
  let C0: Record<string, number> = {}
  for (let t of bad) C0[t.code] = (C0[t.code] ?? 0) + Math.max(0.00001, Math.abs(t.value))
  const norms: Record<string, number> = {
    UNSUPPORTED: 100,
    ORPHAN_PLATE: 100,
    SOFTLOCK: Math.max(state.R, 1),
    NEEDS_RESET: Math.max(state.R, 1),
    GOLDEN: Math.max(1, g.golden.length),
    REGION_OVERFLOW: 512,
    UNREACHABLE: Math.max(1, w.zones.length),
  }
  let Vhard = sum(Object.entries(C0).map(([k, v]) => v / (norms[k] ?? 1)))
  let raw = {
    ...envelopeTests,
    load: mean(load.main),
    contrast: proxy.contrast,
    salience: proxy.salience,
    retract: fr.retract,
  }
  let C1: Record<string, number> = {}
  for (let key of Object.keys(cfg.c1) as (keyof typeof cfg.c1)[]) {
    let interval = cfg.c1[key],
      values = key === 'load' ? load.main : [raw[key]]
    C1[key] =
      mean(values.map((n) => hinge(n, interval))) /
      Math.max(0.01, (key === 'contrast' ? 1.8 : interval[1] - interval[0]) ** 2)
  }
  C1.DANGLING = w.repairs.length
  let penalty = sum(Object.values(C1))
  let Q = { framing: fr.score, pacing: pace.score, loop: loops.score }
  let quality = round(geo(Object.values(Q)), 7)
  let shape = topologyHash(w),
    worldHash = hex({
      shape,
      prisms: w.bodies.map((b) => [
        b.owner,
        b.role,
        b.mat,
        b.x,
        b.y,
        b.z,
        b.dx,
        b.dz,
        b.l,
        b.w,
        b.h,
        b.slope,
        b.walk,
        b.need,
        b.hide,
        b.lift,
        b.wetOnly,
      ]),
      logic: [g.protocol, g.sites, g.warp, w.triggers, w.water],
      devices: w.things.map((t) => [t.id, t.p, t.route]),
    })
  let metrics = {
    seed: g.seed,
    motif: g.motif,
    pattern: g.pattern,
    bodies: w.bodies.length,
    zones: w.zones.length,
    edges: w.edges.length,
    shape,
    worldHash,
    C0,
    Vhard,
    valid: !bad.length,
    C1,
    penalty,
    raw,
    Q,
    quality,
    BC: features.BC,
    features,
    readable: proxy.pass,
    primary: routes.golden.steps.length,
    seconds: physics.bot.pl.age / P.hz,
    roof: loops.layers.roof.length,
    under: loops.layers.dual.length,
    underFirst: loops.layers.dual.some((z) => z.lower < z.upper),
    gap: routes.golden.steps.some((s) => s.kind === 'GAP_JUMP'),
    stageTimes: {
      physical: round(physically - start, 2),
      sight: round(metricTime - physically, 2),
      metrics: round(rasterTime - metricTime, 2),
      audit: round(end - rasterTime, 2),
      total: round(end - start, 2),
    },
  }
  return { w, c, routes, physics, state, fr, load, readback, pace, loops, proxy, bad, metrics, field }
}
export type Result = ReturnType<typeof evaluate>
export type Metrics = Result['metrics']
export const brief = (a: Result) => ({
  seed: a.w.g.seed,
  hash: a.metrics.worldHash,
  C0: a.metrics.C0,
  C1: a.metrics.penalty,
  Q: a.metrics.Q,
  q: a.metrics.quality,
  bc: a.metrics.BC,
  fp: a.metrics.features.family,
  R: a.state.R,
  ms: a.metrics.stageTimes.total,
})
export function exportSummary(a: Result) {
  let { metrics, state, load, pace, readback, fr, loops, physics, bad, proxy, w } = a
  let { guard, bearing, cores, bands, boundary, wells } = physics
  const { files, ...audit } = proxy
  return {
    metrics,
    state,
    load,
    pace,
    readback,
    frames: fr.frames,
    loops,
    guard,
    bearing,
    cores,
    bands,
    boundary,
    wells,
    audit,
    bad,
    soft: w.repairs,
    replay: physics.bot.summary(),
    motionCount: physics.motions.length,
  }
}
