import { World, Problem, Flags, Body, Zone, live, sid, slot } from '../core/types'
import {
  P,
  V,
  add,
  sub,
  clamp,
  dir,
  dist,
  dot,
  maxJump,
  mix,
  perp,
  place,
  round,
  up,
  v,
  xz,
} from '../core/math'
import { mid, size, topAt, localS, localT, distBox, corners } from '../world/shape'
import { next } from '../genome/grammar'
import { Collision } from '../motion/collision'

/** Independent L0 boundary reconstruction. The intervals are obtained from
 * solids, not the aperture list. Walk order and portal ids are consulted
 * only after finding a geometric crossing. */
function wallSlice(b: Body, origin: V, n: V) {
  const t = perp(n)
  if (Math.abs(dot(n, v(b.dx, 0, b.dz))) < 1e-7 || Math.abs(dot(t, v(b.dx, 0, b.dz))) < 1e-7) {
    const w = size(b, n) * 0.5
    if (Math.abs(dot(sub(b, origin), n)) > w + 0.004) return
    const center = dot(sub(b, origin), t),
      r = size(b, t) * 0.5
    return [center - r, center + r]
  }
  const pts = corners(b),
    at: number[] = []
  for (let i = 0; i < 4; i++) {
    const a = pts[i],
      c = pts[(i + 1) % 4]
    const da = dot(sub(a, origin), n),
      dc = dot(sub(c, origin), n)
    if (Math.abs(da) < 0.004) at.push(dot(sub(a, origin), t))
    if (da * dc < 0) at.push(dot(sub(mix(a, c, da / (da - dc)), origin), t))
  }
  if (at.length) return [Math.min(...at), Math.max(...at)]
}
function gaps(c: Collision, p: V, n: V, L: number, f: Flags) {
  const blocked: number[][] = []
  for (const b of c.space.around(p, L * 0.5 + 0.4)) {
    if (!live(b, f)) continue
    const tilt = b.l * Math.abs(b.slope) * 0.5
    if (b.y + tilt <= p.y + P.step + 0.003 || b.y - b.h - tilt >= p.y + P.height - 0.001) continue
    const strip = wallSlice(b, p, n)
    if (strip) blocked.push([strip[0] - P.radius, strip[1] + P.radius])
  }
  const side = L * 0.5 - P.radius
  const clear: number[][] = []
  let end = -side
  for (const [lo, hi] of blocked.sort((a, b) => a[0] - b[0])) {
    if (lo > side) break
    if (lo > end + 0.001) clear.push([end, lo])
    end = Math.max(end, hi)
  }
  if (side > end + 0.001) clear.push([end, side])
  return clear
}
const full: Flags = { mask: 7, tide: 0, lift: 0 },
  locked: Flags = { mask: 3, tide: 0, lift: 0 }
export function boundaryProof(c: Collision, save = false) {
  const w = c.w,
    issues: Problem[] = [],
    openings: {
      from: string
      to: string
      lo: number
      hi: number
      axis: number
      gapMeters: number
      edge: string
      classification: string
    }[] = []
  const normalize = (id: string) => id.split('/under')[0]
  let audited = 0,
    closed = 0,
    measured = 0,
    found = 0,
    sealed = 0
  const counts: Record<string, number> = {}
  const table = new Map<string, typeof w.edges>()
  for (const e of w.edges) {
    for (const key of [normalize(e.a), normalize(e.b)]) {
      const list = table.get(key) ?? []
      list.push(e)
      table.set(key, list)
    }
  }
  const walkSurface = (p: V, h: number) =>
    c.space
      .at(p)
      .filter(
        (b) =>
          b.walk &&
          live(b, full) &&
          distBox(b, p) < 0.001 &&
          topAt(b, p) <= h + 0.16 &&
          topAt(b, p) >= h - P.safeDrop - 0.01 &&
          w.byId.has(b.owner),
      )
      .sort((a, b) => topAt(b, p) - topAt(a, p))[0]
  // Compute face strips in both directions: extruded walls can be on
  // either side of a seam, and a drop may only be taken from above.
  for (const z of w.zones) {
    if (z.under || z.kind === 'BRIDGE') continue
    const edges = table.get(z.id) ?? []
    for (const [axis, n] of dir.entries()) {
      const o = add(mid(z, z.p.y), n, size(z, n) / 2),
        L = size(z, perp(n))
      const neighbour = next(w.g, z.c, axis)
      const other = w.byId.get(sid(slot(neighbour, z.k)))
      const width = other ? dot(sub(mid(other), o), n) - size(other, n) / 2 : 0
      const intervals = gaps(c, o, n, L, full)
      audited++
      if (!intervals.length) closed++
      for (const [lo, hi] of intervals) {
        const a = place(o, n, 0, (lo + hi) * 0.5)
        const from = add(a, n, -0.38),
          to = add(a, n, 0.39 + Math.max(0, width))
        const q = c.sample(from, full)
        if (q.block || Math.abs(q.ground - from.y) > 0.16) continue
        const body = walkSurface(to, z.p.y)
        if (body?.owner === z.id) continue
        const b = c.sample(to, full)
        if (b.block) continue
        const elevated = body && z.p.y - topAt(body, to) > 0.8
        const receiver = body?.owner ?? 'VOID'
        if (elevated) {
          const probe = c.sample(up(to, topAt(body!, to) - z.p.y), full)
          if (probe.block) continue
        }
        const crossing = edges.find((e) => {
          if (normalize(e.a) !== receiver && normalize(e.b) !== receiver) return false
          if (e.one && normalize(e.a) !== z.id) return false
          if (width > 0.5 && e.kind !== 'GAP_JUMP') return false
          return true
        })
        let kind = elevated ? 'descent' : width > 0.5 ? 'jump' : 'pass'
        if (!crossing && width < 0.5 && !elevated && !c.sweep(from, to, full, false).ok) continue
        if (!crossing && body && w.byId.get(receiver)?.kind === 'BRIDGE') {
          // A projecting deck can run parallel to a sealed façade.
          if (!c.sweep(from, to, full).ok) continue
        }
        measured++
        if (crossing) {
          found++
          kind = crossing.kind
          if (crossing.kind === 'GAP_JUMP' && Math.abs(width - (crossing.gap ?? 0)) > 1e-5)
            issues.push({
              code: 'GAP_MISMATCH',
              id: crossing.id,
              at: a,
              value: Math.abs(width - (crossing.gap ?? 0)),
            })
          if (crossing.need & 4) {
            if (c.sweep(from, to, locked).ok)
              issues.push({ code: 'LATCH_LEAK', id: crossing.id, at: a, value: hi - lo })
            else sealed++
          }
        } else {
          issues.push({
            code: 'UNLISTED_CROSSING',
            id: z.id + '>' + receiver,
            at: a,
            value: hi - lo,
            note: kind + ' axis ' + axis,
          })
        }
        counts[kind] = (counts[kind] ?? 0) + 1
        if (save)
          openings.push({
            from: z.id,
            to: receiver,
            lo: round(lo),
            hi: round(hi),
            axis,
            gapMeters: round(width),
            edge: crossing?.id ?? '',
            classification: kind,
          })
      }
    }
  }
  return { audited, closed, measured, found, sealed, counts, issues, openings }
}
