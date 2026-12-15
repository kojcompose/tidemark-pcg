import { P, add, dir, dist, dot, flat, mix, pairs, place, sub, up, v, V, xz, eps, clamp } from '../core/math'
import { Edge, Point, World, Zone, Flags, initFlags, PathStep } from '../core/types'
import { inside, mid } from '../world/shape'
import { Collision } from './collision'
import { furnish } from '../world/furnish'
import { install } from '../world/devices'
import { cost } from '../world/traffic'

const clearState: Flags = { tide: 0, lift: 0, mask: 7 }
export function traverse(e: Edge, reverse = false): PathStep {
  const points = reverse ? [...e.points].reverse() : e.points
  return {
    id: e.id,
    reverse,
    from: reverse ? e.b : e.a,
    to: reverse ? e.a : e.b,
    kind: e.kind,
    cost: e.cost,
    points,
    water: e.water,
    need: e.need,
  }
}
export function adjacency(w: World, filter: (e: Edge) => boolean = () => true) {
  let map = new Map<string, PathStep[]>(w.zones.map((z) => [z.id, []]))
  for (let e of w.edges) {
    if (!filter(e)) continue
    map.get(e.a)?.push(traverse(e))
    if (!e.one) map.get(e.b)?.push(traverse(e, true))
  }
  return map
}
export const enabled = (e: { need: number; water: number }, s: Flags) =>
  (e.need & s.mask) === e.need && !!(e.water & (1 << s.tide))

/** Visibility graph in a single convex parcel. Blocked by floor holes as
 * well as by barriers. Expand the graph on demand around a failed sweep. */
function walkIn(c: Collision, z: Zone, port: Point) {
  const p = z.p
  if (dist(p, port) < 0.01) return [port]
  const st = { ...clearState, lift: z.k > 0 ? 1 : 0 }
  const clear = (a: V, b: V) => c.sweep(a, b, st, true, P.radius + 0.075, 0.205).ok
  if (clear(p, port)) return [p, port]
  let aux = [...z.travel]
  const blocked = c.sweep(p, port, st)
  let hit = c.w.bodies.find((b) => b.id === blocked.reason)
  if (hit) {
    let n = v(hit.dx, 0, hit.dz)
    for (let d of [-1, 1])
      for (let t of [-1, 1])
        aux.push(place(v(hit.x, p.y, hit.z), n, (hit.l * 0.5 + 0.67) * d, (hit.w * 0.5 + 0.67) * t))
  }
  for (let t of [-1, 1])
    for (let s of [-1, 1])
      aux.push(v(t < 0 ? z.x0 + 0.94 : z.x1 - 0.94, p.y, s < 0 ? z.z0 + 0.94 : z.z1 - 0.94))
  let nodes = [p, port, ...aux.filter((b) => inside(z, b, 0.46) && clear(b, b))]
  let d = nodes.map(() => Infinity),
    parent = nodes.map(() => -1),
    visited = new Set<number>()
  d[0] = 0
  for (;;) {
    let at = -1,
      min = Infinity
    for (let i = 0; i < nodes.length; i++)
      if (!visited.has(i) && d[i] < min) {
        at = i
        min = d[i]
      }
    if (at === -1) break
    if (at === 1) {
      let pts: Point[] = []
      for (let i = 1; i !== -1; i = parent[i]) pts.unshift(nodes[i])
      return pts
    }
    visited.add(at)
    for (let i = 0; i < nodes.length; i++) {
      let dd = min + dist(nodes[at], nodes[i])
      if (!visited.has(i) && dd < d[i] && clear(nodes[at], nodes[i])) {
        d[i] = dd
        parent[i] = at
      }
    }
  }
  return []
}
export function prepare(w: World, c = new Collision(w)) {
  const graph: Edge[] = []
  let folded = new Map<string, Edge>()
  for (let e of w.edges) {
    let A = w.byId.get(e.a),
      B = w.byId.get(e.b)
    if (!A || !B) continue
    let p = e.points,
      pa = p[0],
      pb = p[p.length - 1]
    let approach = walkIn(c, A, pa),
      exit = walkIn(c, B, pb)
    if (!approach.length || !exit.length) {
      let a = approach.length ? B : A,
        target = approach.length ? pb : pa
      let f = c.sweep(a.p, target, { ...clearState, lift: a.k > 0 ? 1 : 0 })
      w.issues.push({ code: 'APPROACH', id: e.id, value: 1, at: f.p, note: a.id + ' ' + f.reason })
      continue
    }
    if (!['LADDER', 'ELEVATOR', 'CLIMB', 'DROP', 'GAP_JUMP'].includes(e.kind)) {
      let bad = false
      for (let [a, b] of pairs(p)) {
        let r = c.sweep(a, b, clearState)
        if (!r.ok) {
          w.issues.push({ code: 'TRANSIT', id: e.id, value: 1, at: r.p, note: r.reason })
          bad = true
          break
        }
      }
      if (bad) continue
    }
    let points: Point[] = [...approach, ...p.slice(1, -1), ...exit.reverse()]
    e.points = points
    e.cost = cost(points, e.kind)
    if (e.kind === 'DROP') {
      let key = e.a + '/' + e.b + '/' + e.water + '/' + e.need,
        previous = folded.get(key)
      if (
        previous &&
        dot(e.dir, previous.dir) > 0.999 &&
        dist(e.gate, previous.gate) <= 0.5 * (e.width + previous.width) + eps
      ) {
        let lo = Math.min(
          -previous.width / 2,
          dot(sub(e.gate, previous.gate), v(-e.dir.z, 0, e.dir.x)) - e.width / 2,
        )
        let hi = Math.max(
          previous.width / 2,
          dot(sub(e.gate, previous.gate), v(-e.dir.z, 0, e.dir.x)) + e.width / 2,
        )
        previous.gate = place(previous.gate, e.dir, 0, (lo + hi) * 0.5)
        previous.width = hi - lo
        continue
      }
      folded.set(key, e)
    }
    graph.push(e)
  }
  w.edges = graph
  install(w, c.space)
  furnish(w)
  return new Collision(w)
}
