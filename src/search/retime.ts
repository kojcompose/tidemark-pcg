import { V, RNG, add, sub, unit, dot, dist, perp, clamp, round } from '../core/math'
import type { Result } from '../evaluate/evaluate'
import { inView, targets } from '../evaluate/sight'
import { next } from '../genome/grammar'
import { mid, size, bounds, rayBody } from '../world/shape'
import { live } from '../core/types'
import type { Mutation } from './mutations'

/** Project lines of sight through both jamb planes. A reveal must clear
 * the complete wall thickness, including the neighbouring room's half.
 * A cover must intercept the line before it reaches the target.
 * These are proposals. All 45 rays and the original main route are then
 * re-evaluated by the regular topology-locked search. */
export function retime(a: Result, r: RNG): Mutation | undefined {
  const { w, fr, load } = a,
    g = w.g
  const jobs = targets(w).filter((t) => g.episodes.some((e) => e.tease === t.id))
  const choices: { m: () => Mutation; score: number }[] = []
  const windows = w.holes.filter((o) => o.kind === 'window')
  for (const frame of fr.frames) {
    if (frame.branch) continue
    const p = frame.p
    for (const t of jobs) {
      if (!inView(p, frame.dir, t.p)) continue
      const promise = load.events.find((s) => s.tease === t.id)!
      const i = frame.index,
        visible = frame.seen.includes(t.id)
      if ((promise.resolve >= 0 && i >= promise.resolve) || (promise.seen >= 0 && i > promise.seen)) continue
      const vector = sub(t.p, p),
        d = unit(vector),
        limit = dist(t.p, p) - 0.26
      const blockers = w.bodies.filter(
        (b) => live(b, frame.f) && b.pick !== t.id && rayBody(p, d, b, limit) < limit,
      )
      if (!visible && (!blockers.length || blockers.some((b) => b.role !== 'wall'))) continue
      for (const o of windows) {
        const n = o.n,
          den = dot(vector, n)
        if (Math.abs(den) < 1e-6) continue
        const z = w.byId.get(o.owner)!,
          c = next(g, z.c, o.axis)
        const neighbour = w.byId.get(c + '@' + z.k),
          paired = neighbour?.kind === 'INDOOR'
        if (!visible && blockers.some((b) => b.owner !== o.owner && (!paired || b.owner !== neighbour?.id)))
          continue
        const side = perp(n),
          sign = o.axis > 1 ? -1 : 1
        const L = size(z, side),
          point = mid(bounds(g, z.c))
        const current = dot(sub(o.p, point), side) * sign
        const k = dot(sub(o.p, p), n)
        const outer = (k + (paired ? 0.19 : 0)) / den,
          inner = (k - (paired ? 0.19 : 0.29)) / den
        if (Math.min(outer, inner) < 0.001 || Math.max(outer, inner) > 0.999) continue
        const pts = [inner, outer].map((t) => add(p, vector, t))
        if (pts.some((q) => q.y < o.p.y + 0.038 || q.y > o.p.y + o.h - 0.038)) continue
        const cross = pts.map((q) => dot(sub(q, point), side) * sign)
        let min = Math.min(...cross),
          max = Math.max(...cross),
          margin = 0.078
        const room = (L - o.w) * 0.5 - 0.81
        let lo = -room,
          hi = room
        if (paired) {
          const m = (size(neighbour!, side) - o.w) * 0.5 - 0.81
          lo = Math.max(lo, -m)
          hi = Math.min(hi, m)
        }
        if (hi - lo < 0.05) continue
        if (visible) {
          if (max > current + o.w * 0.5 || min < current - o.w * 0.5) continue
          if (min - o.w * 0.5 - margin - lo > hi - (max + o.w * 0.5 + margin))
            hi = Math.min(hi, min - o.w * 0.5 - margin)
          else lo = Math.max(lo, max + o.w * 0.5 + margin)
        } else {
          lo = Math.max(lo, max - o.w * 0.5 + margin)
          hi = Math.min(hi, min + o.w * 0.5 - margin)
        }
        if (hi - lo < 0.018) continue
        const offset = round(clamp((max + min) * 0.5, lo + 0.002, hi - 0.002))
        if (Math.abs(current - offset) < 0.032) continue
        const key = z.k + '/' + (c < 0 ? z.c + '#' + o.axis : Math.min(c, z.c) + '-' + Math.max(c, z.c))
        const change = visible ? 'delay' : 'advance'
        const need = load.curve[i] > 4 ? Number(visible) : load.curve[i] < 2 ? Number(!visible) : 0
        const score = 4 * need + Number(!visible) + Number(t.id === 'beacon') + 0.52 * r.f()
        choices.push({
          score,
          m: () => {
            const gene = structuredClone(g)
            gene.glazing[key] = { width: o.w, offset }
            const where = key + ' ' + t.id + ' ' + change + '@' + i
            gene.lineage.push('RetimeWindow ' + where)
            return {
              op: 'RetimeWindow',
              where,
              g: gene,
              dirty: [z.c, c].filter((x) => x >= 0),
              slack: [lo, hi],
              old: current,
              now: offset,
            }
          },
        })
      }
    }
  }
  return choices.sort((x, y) => y.score - x.score)[0]?.m()
}
