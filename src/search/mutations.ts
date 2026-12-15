import { retime } from './retime'
import {
  P,
  RNG,
  V,
  pairs,
  mix,
  v,
  dir,
  clamp,
  dist,
  dot,
  unique,
  range,
  perp,
  round,
  sub,
  add,
  flat,
  unit,
  xz,
  maxJump,
  hash,
} from '../core/math'
import { Genome, Link, World, Slot, Volume, Zone, Problem, slot, sid } from '../core/types'
import { near, edgeKey, orient, next, halo } from '../genome/grammar'
import { bounds, size, mid, distBox } from '../world/shape'
import { Result } from '../evaluate/evaluate'
import { RayGrid, chamfer345 } from '../world/indices'
import { pointSegment } from '../world/devices'

export type Mutation = {
  g: Genome
  op: string
  dirty: number[]
  slack?: [number, number]
  where?: string
  old?: number
  now?: number
}
const copy = (g: Genome) => structuredClone(g)
const changed = (g: Genome, op: string, dirty: number[], where?: string) => {
  g.lineage.push(op + (where ? ' ' + where : ''))
  return { g, op, dirty: unique(dirty), where }
}
const operatorList = [
  'HeightStep',
  'PlateEdgeShift',
  'ShaftMove',
  'SlabAdd',
  'SlabRemove',
  'WallShift',
  'PortalToggle',
] as const
export type Operator = (typeof operatorList)[number]
export const operators = [...operatorList]
function potentialEdge(g: Genome, r: RNG, a?: Slot) {
  let out: [Slot, Slot][] = []
  for (let q of g.volumes) {
    if ((a && sid(q) !== sid(a)) || q.k === 1 || q.k === 4) continue
    for (let b of near(g, q.c)) {
      let t = g.volumes.find((v) => v.c === b && v.k === q.k)
      if (!t || !!t.annex !== !!q.annex || (!a && q.c > b)) continue
      if (!g.links.some((l) => l.a.k === q.k && l.b.k === q.k && edgeKey(l.a.c, l.b.c) === edgeKey(q.c, b)))
        out.push([slot(q.c, q.k), slot(b, q.k)])
    }
  }
  return out.length ? r.pick(out) : undefined
}
function attach(g: Genome, a: Slot, b: Slot, id?: string) {
  let type: Link['type'] = g.H[a.c] === a.k && g.H[b.c] === b.k ? 'open' : 'door'
  const link = {
    id: id ?? 'x' + a.k + '_' + edgeKey(a.c, b.c),
    type,
    a,
    b,
    width: type === 'open' ? 4.35 : 2.2,
    offset: 0,
    window: 0,
    emergent: true,
  }
  g.links.push(link)
}
function protectedSet(g: Genome) {
  return new Set([
    ...(g.galleries ?? []).flatMap((x) => [...x.cells, ...x.over]),
    g.bridge.a,
    g.bridge.b,
    g.bridge.shaft,
    ...g.loggias.map((h) => h.c),
    ...g.cores.map((h) => h.c),
    ...Object.values(g.sites)
      .flat()
      .map((s) => s.c),
    ...g.links.filter((h) => ['gap', 'climb', 'latch'].includes(h.type)).flatMap((h) => [h.a.c, h.b.c]),
  ])
}
function bare(g: Genome, protect: Set<number>) {
  return g.volumes.filter(
    (t) =>
      t.k === 0 &&
      !protect.has(t.c) &&
      !t.annex &&
      t.kind === 'OPEN' &&
      near(g, t.c).some((c) => g.volumes.some((b) => b.c === c && b.k === 2 && !b.annex)),
  )
}
function tops(g: Genome, protect: Set<number>) {
  return g.volumes.filter(
    (t) =>
      t.k === 2 &&
      !protect.has(t.c) &&
      !t.annex &&
      g.volumes.filter((v) => v.c === t.c && v.k >= 2).length === 1,
  )
}
function raise(g: Genome, c: number, n: number, link = true) {
  let floor = g.volumes.find((t) => t.c === c && t.k === 0)!
  floor.kind = 'INDOOR'
  floor.top = 2
  g.H[c] = 2
  g.volumes.push({ c, k: 2, kind: 'TERRACE', top: 2 })
  g.slabs.push(slot(c, 2))
  g.shafts = g.shafts.filter((s) => s !== c)
  if (link) attach(g, slot(n, 2), slot(c, 2))
}
function lower(g: Genome, c: number) {
  let z = g.volumes.find((t) => t.c === c && t.k === 0)!
  z.kind = 'OPEN'
  z.top = 0
  g.H[c] = 0
  g.volumes = g.volumes.filter((t) => t.c !== c || t.k !== 2)
  g.slabs = g.slabs.filter((t) => t.c !== c || t.k !== 2)
  g.shafts = unique([...g.shafts, c])
}
function toggle(g: Genome, r: RNG) {
  let p = potentialEdge(g, r)
  let removable = g.links.filter(
    (l) =>
      ['door', 'arch', 'open', 'breach'].includes(l.type) &&
      l.a.k === l.b.k &&
      l.a.k !== 1 &&
      !g.links.some((x) => x.type === 'gap' && edgeKey(x.a.c, x.b.c) === edgeKey(l.a.c, l.b.c)),
  )
  if (p && (!removable.length || r.chance(0.47))) {
    attach(g, ...p)
    return changed(
      g,
      'PortalToggle',
      p.map((s) => s.c),
      'add',
    )
  }
  if (removable.length) {
    let l = r.pick(removable)
    g.links.splice(g.links.indexOf(l), 1)
    return changed(g, 'PortalToggle', [l.a.c, l.b.c], 'close ' + l.id)
  }
  return changed(g, 'PortalToggle', [], 'saturated')
}
export function mutate(a: Result, r: RNG, chosen?: Operator): Mutation {
  let g = copy(a.w.g),
    op = chosen ?? r.pick(operators),
    protectedCells = protectedSet(g)
  let plates = tops(g, protectedCells),
    holes = bare(g, protectedCells)
  if (op === 'HeightStep' && plates.length) {
    let z = r.pick(plates),
      k = z.top === 2 ? 4 : z.top > 4 || r.chance(0.5) ? z.top - 2 : z.top + 2
    if (k === 3) k = 2
    g.H[z.c] = z.top = k
    z.kind = k === 2 ? 'TERRACE' : 'INDOOR'
    return changed(g, op, [z.c], z.c + ' -> ' + k)
  }
  if (op === 'SlabAdd' && holes.length) {
    let t = r.pick(holes),
      n = r.pick(near(g, t.c).filter((c) => g.volumes.some((u) => u.c === c && u.k === 2 && !u.annex)))
    raise(g, t.c, n)
    return changed(g, op, [t.c, n])
  }
  if (op === 'SlabRemove' && plates.length) {
    let t = r.pick(plates)
    lower(g, t.c)
    // Incident links deliberately remain in the genome. Materialization produces DANGLING witnesses.
    return changed(g, op, [t.c])
  }
  if (op === 'PlateEdgeShift') {
    const rim = holes.flatMap((t) => plates.filter((p) => near(g, t.c).includes(p.c)).map((p) => [p.c, t.c]))
    if (rim.length) {
      let [from, to] = r.pick(rim)
      lower(g, from)
      raise(g, to, from, false)
      let other = potentialEdge(g, r, slot(to, 2))
      if (other) attach(g, ...other)
      return changed(g, op, [from, to])
    }
  }
  if (op === 'ShaftMove') {
    let options = holes.flatMap((t) =>
      plates.filter((p) => near(g, t.c).includes(p.c) && g.shafts.includes(t.c)).map((p) => [t.c, p.c]),
    )
    if (options.length) {
      let [from, to] = r.pick(options)
      lower(g, to)
      raise(g, from, to, false)
      let dirty = [from, to]
      for (let u of near(g, from).filter((c) => g.volumes.some((v) => v.c === c && !v.annex && v.k === 2))) {
        attach(g, slot(from, 2), slot(u, 2))
        dirty.push(u)
      }
      return changed(g, op, dirty)
    }
  }
  if (op === 'WallShift') {
    // Shift a dividing wall by an integer bay: its original seam becomes
    // a continuous hall and the next arch is infilled up to the door jambs.
    // Keep all reserved cores and shared jump wells out of the proposal.
    const interior = (l: Link) =>
      [l.a, l.b].every(
        (p) =>
          g.volumes.some((z) => sid(z) === sid(p) && z.kind === 'INDOOR') &&
          !g.cores.some((h) => h.c === p.c) &&
          !g.links.some((x) => x.type === 'gap' && (x.a.c === p.c || x.b.c === p.c)),
      )
    const halls = g.links.filter((l) => (l.type === 'arch' || l.type === 'open') && interior(l))
    const moves = g.links
      .filter((l) => l.type === 'door' && interior(l))
      .flatMap((l) =>
        halls
          .filter((b) => [b.a, b.b].some((u) => sid(u) === sid(l.a) || sid(u) === sid(l.b)))
          .map((b) => [l, b]),
      )
    if (moves.length) {
      const [from, to] = r.pick(moves),
        n = dir[orient(g, from.a.c, from.b.c)]
      to.type = 'door'
      to.width = from.width
      to.offset = from.offset
      from.type = 'open'
      from.width = round(size(bounds(g, from.a.c), perp(n)) - 0.45)
      from.offset = 0
      return changed(g, op, [from.a.c, from.b.c, to.a.c, to.b.c], from.id + ' -> ' + to.id)
    }
  }
  return toggle(g, r)
}
type Slider = {
  op: string
  id: string
  set: (x: number) => void
  lo: number
  hi: number
  x: number
  cs: number[]
}
export function polish(a: Result, r: RNG): Mutation {
  if (r.chance(a.metrics.C1.load > 0 ? 0.53 : 0.26)) {
    const m = retime(a, r)
    if (m) return m
  }
  let w = a.w,
    g = copy(w.g),
    sliders: Slider[] = []
  // Door slack is the intersection of both wall runs, jamb, landing and protected-core constraints.
  let rigid = new Set([...g.cores.map((h) => h.c), g.bridge.a, g.bridge.b, g.bridge.shaft])
  for (let l of g.links) {
    if (!['door', 'latch', 'arch', 'breach'].includes(l.type) || rigid.has(l.a.c) || rigid.has(l.b.c)) continue
    let n = dir[orient(g, l.a.c, l.b.c)],
      span = size(bounds(g, l.a.c), perp(n))
    let max = Math.min(2.15, (span - l.width) * 0.5 - 1.12)
    if (max > 0.12)
      sliders.push({
        op: 'Door',
        id: l.id,
        set: (x) => (l.offset = x),
        x: l.offset,
        lo: -max,
        hi: max,
        cs: [l.a.c, l.b.c],
      })
  }
  const windows: Slider[] = []
  for (let o of w.holes.filter((o) => o.kind === 'window')) {
    let z = w.byId.get(o.owner)!,
      c = next(g, z.c, o.axis),
      key = z.k + '/' + (c < 0 ? z.c + '#' + o.axis : Math.min(c, z.c) + '-' + Math.max(c, z.c))
    let length = size(z, perp(o.n)),
      sign = o.axis > 1 ? -1 : 1
    let x = dot(sub(o.p, mid(bounds(g, z.c))), perp(o.n)) * sign
    let max = (length - o.w) * 0.5 - 1.12
    if (max > 0.11)
      windows.push({
        op: 'Window',
        id: key,
        set: (v) => (g.glazing[key] = { width: o.w, offset: v }),
        lo: -max,
        hi: max,
        x,
        cs: [z.c, c].filter((i) => i >= 0),
      })
    let upper = Math.min(5.75, length - 2 * (Math.abs(x) + 1.23))
    if (upper > o.w + 0.3)
      windows.push({
        op: 'Fenestration',
        id: key,
        set: (v) => (g.glazing[key] = { width: v, offset: x }),
        lo: o.w + 0.11,
        hi: upper,
        x: o.w,
        cs: [z.c, c].filter((i) => i >= 0),
      })
  }
  for (let axis of [0, 1]) {
    let coords = axis ? g.z : g.x,
      lines = axis ? g.nz : g.nx
    for (let i = 1; i < lines; i++) {
      let cs = range(g.H.length).filter((c) => [i - 1, i].includes(axis ? Math.floor(c / g.nx) : c % g.nx))
      let minWidth = (j: number) =>
        Math.max(
          8,
          ...g.cores
            .filter((u) => (axis ? Math.floor(u.c / g.nx) : u.c % g.nx) === j)
            .map((h) =>
              h.type === 'CORE'
                ? 10.2
                : h.type === 'FLIGHT' || h.type === 'FacadeStair'
                  ? h.axis % 2 === axis
                    ? 13.15
                    : 9
                  : 9.42,
            ),
        )
      let lo = Math.max(coords[i] - 0.65, coords[i - 1] + minWidth(i - 1)),
        hi = Math.min(coords[i] + 0.65, coords[i + 1] - minWidth(i))
      if (hi - lo > 0.22)
        sliders.push({
          op: 'Line',
          id: (axis ? 'z' : 'x') + i,
          lo,
          hi,
          x: coords[i],
          cs,
          set: (x) => (coords[i] = x),
        })
    }
  }
  let apertures = windows.filter((s) => s.op === 'Fenestration')
  let slot =
    a.metrics.C1.wwr > 0 && apertures.length
      ? r.pick(apertures)
      : r.chance(0.39) && windows.length
        ? r.pick(windows)
        : r.pick(sliders.length ? sliders : windows)
  if (!slot) return changed(g, 'Rigid', [])
  let x = round(r.real(slot.lo, slot.hi))
  slot.set(x)
  return { ...changed(g, slot.op, slot.cs, slot.id), slack: [slot.lo, slot.hi], old: slot.x, now: x }
}

/** Route dangling endpoints to a legal neighbouring bay on the same deck.
 * A redundant opening can be sealed only if both ends cannot be serviced. */
export function repair(a: Result, r: RNG): Mutation {
  let g = copy(a.w.g),
    dirty: number[] = [],
    rebound = 0,
    sealed = 0
  for (let t of a.w.repairs) {
    let link = g.links.find((l) => l.id === t.id)
    if (!link) continue
    dirty.push(link.a.c, link.b.c)
    let remains = [link.a, link.b].filter((s) => g.volumes.some((z) => sid(z) === sid(s)))
    g.links = g.links.filter((l) => l !== link)
    let out = remains.flatMap((s) => {
      let u = potentialEdge(g, r, s)
      return u ? [u] : []
    })[0]
    if (out) {
      attach(g, ...out, link.id)
      dirty.push(out[0].c, out[1].c)
      rebound++
    } else sealed++
  }
  if (rebound + sealed) return changed(g, 'ReattachPortal', dirty, rebound + '/' + sealed)
  let badEdge = a.bad.map((t) => g.links.find((e) => e.id === t.id)).find((l) => l)
  if (badEdge) {
    const l = badEdge
    if (l.type === 'drop' || l.type === 'climb') g.links = g.links.filter((e) => e.id !== l.id)
    else {
      l.offset = 0
      l.width = Math.min(l.width, 2.18)
    }
    return changed(g, 'RepairLanding', [l.a.c, l.b.c], l.id)
  }
  if (a.state.inaccessible.length) {
    let ids = new Set(a.state.inaccessible),
      pairs = g.volumes
        .filter((s) => ids.has(sid(s)))
        .flatMap((s) =>
          near(g, s.c)
            .map((c) =>
              g.volumes.find((t) => t.c === c && t.k === s.k && !!s.annex === !!t.annex && !ids.has(sid(t))),
            )
            .filter((t) => !!t)
            .map((t) => [s, t!]),
        )
    let pick = r.pick(pairs)
    if (pick) {
      let [x, y] = pick
      attach(g, slot(x.c, x.k), slot(y.c, y.k))
      return changed(g, 'Reconnect', [x.c, y.c])
    }
  }
  if (a.bad.some((p) => p.code === 'NO_WIN' || p.code === 'GOLDEN' || p.code === 'UNREACHABLE'))
    return toggle(g, r)
  let issue = a.bad.find((p) => p.at)
  if (issue) {
    const i = g.x.findIndex((x) => x > issue.at!.x) - 1,
      j = g.z.findIndex((z) => z > issue.at!.z) - 1
    let c = i + j * g.nx,
      face = g.links.find((l) => l.type === 'drop' && l.b.c === c)
    if (face) {
      g.links.splice(g.links.indexOf(face), 1)
      return changed(g, 'ProtectFall', [face.a.c, face.b.c])
    }
  }
  return polish(a, r)
}
/** Clearance against the actual mission polyline, plus a 3-D chamfer distance to
 * occupied travel samples. Unreachable fragments have no incident traversable portals. */
export function demolish(a: Result): Mutation | undefined {
  let g = copy(a.w.g),
    f = a.field
  let pts = a.routes.golden.points
  if (!g.ruins.length || pts.length < 2) return
  let d = new Uint16Array(f.solid.length)
  d.fill(50000)
  for (let [p, q] of pairs(pts)) {
    let n = Math.ceil(dist(p, q) / (0.45 * f.h))
    for (let j = 0; j <= n; j++) d[f.idx(mix(p, q, j / Math.max(n, 1)))] = 0
  }
  chamfer345(d, f.nx, f.ny, f.nz)
  let choices: { c: number; clear: number; chamfer: number; angle: number }[] = []
  for (let c of g.ruins) {
    let b = a.w.bodies.find((t) => t.owner === 'ruin' + c)
    if (!b || a.loops.cuts.some((id) => id.split('@')[0] === String(c)) || a.w.zones.some((u) => u.c === c))
      continue
    let radius = Math.hypot(b.w, b.l) / 2
    const p = v(b.x, b.y, b.z)
    let clear = Math.min(...pairs(pts).map(([x, y]) => pointSegment(p, x, y))) - radius
    // Also verify distance from every active walking plate, independently of the chosen route.
    let plates = Math.min(...a.w.bodies.filter((t) => t.walk).map((t) => distBox(t, p))) - radius
    let chamfer = (d[f.idx(p)] * f.h) / 3 - radius - f.h
    let aim = a.w.things.find((t) => t.kind === 'beacon')?.target ?? a.w.bridge.a
    let angle = Math.min(...pts.map((q) => pointSegment(p, q, aim)))
    if (Math.min(clear, chamfer, plates) > maxJump)
      choices.push({ c, clear: Math.min(clear, plates), chamfer, angle })
  }
  if (!choices.length) return
  let t = choices.sort((a, b) => a.angle - b.angle)[0]
  g.ruins = g.ruins.filter((c) => c !== t.c)
  return changed(g, 'RemoveRuin', [t.c], t.c + ' metric=' + round(t.clear) + ' chamfer=' + round(t.chamfer))
}
