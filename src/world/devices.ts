import { sin, cos } from '../core/math'
import {
  V,
  v,
  dir,
  perp,
  sub,
  mix,
  dist,
  flat,
  clamp,
  dot,
  pairs,
  add,
  place,
  up,
  xz,
  range,
  pi,
} from '../core/math'
import { World, Interact } from '../core/types'
import { Builder, Spatial, inside, distBox, localS, axial } from './shape'
import { CIT } from './indices'
/** Route the drain into real bearing walls. Each change of direction is
 * concealed by a floor plate, or is flush with a socket visible to players.
 * A tall pump may occupy the roof of a hall with another cellar below it. */
function plumbing(w: World, t: Interact, side: number, space: Spatial) {
  const n = t.face,
    y = t.p.y
  const spout = place(t.p, n, side * 0.71 + 0.045, side * 0.35, 0.91)
  const base = up(spout, -0.856)
  if (t.kind === 'bridge') {
    const b = w.bridge
    // The cable runs to the winding drum mounted on one side of the sill.
    const sign = dot(sub(base, b.a), perp(b.n)) > 0 ? 1 : -1
    const drum = place(b.a, b.n, -0.14, sign * (b.width / 2 + 0.5), 0.053)
    t.route = [spout, base, drum, up(drum, 2.839)]
    t.target = up(drum, 2.839)
    return
  }
  const basin = w.water[0],
    zone = w.byId.get(t.zone)
  if (!basin || !zone) {
    t.route = []
    return
  }
  const path = [spout, base, up(base, -0.186)]
  const cit = new CIT(w, space)
  let p = base
  for (let high = y; high >= 0; high -= 5) {
    const low = high - 5
    const options = [p]
    // At two different storeys the two wall centre-lines can be offset.
    // A service run can bend inside the intervening slab.
    for (const b of w.bodies) {
      if (!['foundation', 'wall', 'arcadePier'].includes(b.role) || b.y - b.h > low + 0.01 || b.y < high - 0.32)
        continue
      if (b.x0 > zone.x1 || b.x1 < zone.x0 || b.z0 > zone.z1 || b.z1 < zone.z0) continue
      const v0 = v(b.x, 0, b.z),
        d = Math.max(0, b.l / 2 - 0.23)
      for (const s of [clamp(localS(b, p), -d, d), 0, d, -d]) {
        const q = add(v0, axial(b), s)
        if (inside(zone, q, 0.052)) options.push(q)
      }
    }
    let target: V | undefined
    const previous = path.at(-1)!
    const flag = { mask: 0, lift: 0, tide: 0 }
    const covered = (q: V, a: number, b: number) =>
      cit.at(q, flag).solid.some((s) => s.y0 <= a + 1e-5 && s.y1 >= b - 1e-5)
    const fits = (q: V) => {
      const n = Math.ceil(xz(q, previous) / 0.21)
      for (let i = 1; i < n; i++)
        if (!covered(mix(previous, q, i / n), high - 0.175, high - 0.075)) return false
      return covered(q, low - 0.117, high - 0.075)
    }
    for (const q of options.sort((a, b) => xz(a, p) - xz(b, p)))
      if (fits(q)) {
        target = q
        break
      }
    if (!target) {
      w.issues.push({ code: 'UTILITY_CHASE', value: 1, id: t.id, at: previous })
      target = options[0]
    }
    const elbow = v(target.x, high - 0.132, target.z)
    if (dist(previous, elbow) > 0.01) path.push(elbow)
    p = up(elbow, -5)
    path.push(p)
  }
  const drain = v((basin.x0 + basin.x1) * 0.5, basin.bed + 0.012, (basin.z0 + basin.z1) * 0.5)
  // The main is below both the playable cellar and the sea surface.
  path.push(v(p.x, -8.35, p.z), v(p.x, -8.35, drain.z), v(drain.x, -8.35, drain.z), drain)
  t.target = drain
  t.route = path.filter((k, i) => !i || dist(k, path[i - 1]) > 0.005)
}
export function pointSegment(p: V, a: V, b: V) {
  const d = sub(b, a)
  return dist(p, mix(a, b, clamp(dot(sub(p, a), d) / (dot(d, d) || 1))))
}
/** Fit hardware after routing, in free floor sectors outside swept paths. */
export function install(w: World, space: Spatial) {
  for (let t of w.things) {
    if (t.kind === 'latch') continue
    let zone = w.byId.get(t.zone)
    if (!zone) continue
    const b = new Builder(w, 'device/' + t.id)
    let heavy = t.kind === 'beacon',
      l = heavy ? 1.34 : t.kind === 'echo' ? 0.51 : 0.77
    let max = heavy ? 2.72 : 2.01
    const y = t.at.y
    let edges = w.edges.filter((e) => e.a === t.zone || e.b === t.zone).flatMap((e) => pairs(e.points))
    let best = -Infinity,
      candidate = t.p
    for (let i of range(32))
      for (let r of [max, max - 0.38]) {
        let a = (i * pi) / 16,
          p = add(t.at, v(cos(a), 0, sin(a)), r)
        if (!inside(zone, p, l * 0.71 + 0.48)) continue
        let score = Math.min(
          4,
          ...edges.map(([u, v]) => pointSegment(p, u, v)),
          ...space
            .around(p, 2.8)
            .filter((b) => b.y > y + 0.1 && b.y - b.h < y + 1.84)
            .map((b) => distBox(b, p)),
          ...w.things.filter((x) => x !== t && x.zone === t.zone).map((t) => dist(t.p, p)),
        )
        if (score > best + 1e-8) {
          best = score
          candidate = p
        }
      }
    if (!Number.isFinite(best)) {
      // A degenerate unit can have zero admissible candidate centres. Record
      // its actual residual floor radius so FI-2Pop can still order the defect.
      candidate = t.at
      const margin = Math.min(
        candidate.x - zone.x0,
        zone.x1 - candidate.x,
        candidate.z - zone.z0,
        zone.z1 - candidate.z,
      )
      best = clamp(
        Math.min(
          margin,
          ...space
            .around(candidate, 1.5)
            .filter((b) => b.y > y + 0.1 && b.y - b.h < y + 1.84)
            .map((b) => distBox(b, candidate)),
        ),
        0,
        0.62,
      )
      w.issues.push({
        id: t.id,
        code: 'NO_DEVICE_PAD',
        value: Math.max(0.001, l * 0.71 + 0.48 - margin),
        at: candidate,
      })
    }
    if (best < l * 0.71 + 0.46) {
      l = Math.max(0.22, (best - 0.46) / 0.71)
      if (best < 0.63) w.issues.push({ id: t.id, code: 'DEVICE_FIT', value: 0.63 - best })
    }
    let old = t.p
    t.p = candidate
    t.face = flat(sub(t.at, t.p))
    if (t.kind === 'pump' || t.kind === 'bridge') plumbing(w, t, l, space)
    else t.target = up(t.p, heavy ? 6.8 : 1.02)
    let h = heavy ? 7.8 : t.kind === 'echo' ? 0.76 : 1.11
    let body = b.box(
      up(t.p, h),
      dir[0],
      l,
      l,
      h,
      t.kind === 'echo' ? 'wood' : heavy ? 'slate' : 'copper',
      'device',
    )
    body.pick = t.id
  }
}
