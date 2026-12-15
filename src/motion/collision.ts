import { norm2 } from '../core/math'
import { Flags, World, live, Body, Point, Interact } from '../core/types'
import { V, P, eps, clamp, dist, add, flat, unit, sub, mix, dot, up, xz, v } from '../core/math'
import { Spatial, distortion, localS, localT, topAt, inside, distBox, rayBody } from '../world/shape'

export function capsuleHits(b: Body, p: V, r = P.radius, height = P.height) {
  const s = localS(b, p),
    t = localT(b, p),
    a = Math.max(0, Math.abs(s) - b.l * 0.5),
    c = Math.max(0, Math.abs(t) - b.w * 0.5)
  if (a * a + c * c >= r * r - 1e-8) return false
  const top = b.y + clamp(s, -b.l * 0.5, b.l * 0.5) * b.slope
  if (b.walk && top <= p.y + 0.003) return false
  const dy = Math.max(0, p.y + r - top, top - b.h - p.y - height + r)
  return a * a + c * c + dy * dy < r * r - 1e-8
}
export type Probe = { ground: number; ceiling: number; floor?: Body; block?: Body; wet: boolean }
/** Fixed-step vertical capsule. The broad phase only indexes L0. Substeps are
 * substantially shorter than a radius, including diagonals at max velocity. */
export class Collision {
  space: Spatial
  warp: ReturnType<typeof distortion>
  // A metre-sized broad phase. Each entry is the small set of horizontal
  // water bands intersecting this bucket, already indexed before any input.
  waterBuckets = new Map<number, World['water']>()
  constructor(public w: World) {
    this.space = new Spatial(w.bodies)
    this.warp = distortion(w.g)
    for (const h of w.water)
      for (let z = Math.floor(h.z0); z <= h.z1; z++)
        for (let x = Math.floor(h.x0); x <= h.x1; x++) {
          const i = z * 65536 + x
          const list = this.waterBuckets.get(i) ?? []
          list.push(h)
          this.waterBuckets.set(i, list)
        }
  }
  wet(p: V, f: Flags) {
    if (!f.tide || p.y >= 0) return false
    const list = this.waterBuckets.get(Math.floor(p.z) * 65536 + Math.floor(p.x))
    return !!list?.some((a) => p.y < a.high - 0.25 && p.y >= a.bed - 0.5 && inside(a, p))
  }
  canReach(p: V, t: Interact, f: Flags) {
    const a = up(p, P.eye),
      b = up(t.p, t.kind === 'bridge' || t.kind === 'pump' ? 1.53 : 1.07)
    const d = unit(sub(b, a)),
      distance = dist(a, b)
    for (const h of this.space.around(mix(a, b, 0.5), distance * 0.51)) {
      if (!live(h, f) || h.pick === t.id || (t.kind === 'latch' && h.role === 'latch')) continue
      if (rayBody(a, d, h, distance) < distance - 0.025) return false
    }
    return true
  }
  sample(p: V, f: Flags, step = P.step, r = P.radius, list?: Body[]): Probe {
    const arr = list ?? this.space.around(p, r)
    let ground = -Infinity,
      ceiling = Infinity,
      floor: Body | undefined,
      block: Body | undefined
    for (let b of arr) {
      if (p.x < b.x0 - r || p.x > b.x1 + r || p.z < b.z0 - r || p.z > b.z1 + r || !live(b, f)) continue
      let top = topAt(b, p)
      if (top < ground) continue
      let s = Math.max(0, Math.abs(localS(b, p)) - b.l * 0.5),
        t = Math.max(0, Math.abs(localT(b, p)) - b.w * 0.5)
      if (s * s + t * t > r * r - eps) continue
      const dy = top - p.y
      if (dy <= step + 0.001 && b.walk) {
        if (s * s + t * t < (0.91 * r) ** 2 && top > ground) {
          ground = top
          floor = b
        }
      } else if (top - b.h >= p.y + P.height - eps) {
        ceiling = Math.min(top - b.h, ceiling)
      } else if (capsuleHits(b, p, r)) block = b
    }
    return { ground, floor, ceiling, block, wet: this.wet(p, f) }
  }
  fit(p: V, f: Flags, r = P.radius) {
    for (let b of this.space.around(p, r)) if (live(b, f) && capsuleHits(b, p, r)) return b
  }
  /** Horizontal movement is transformed by the inverse shear before collision.
   * Resolve the contact in plan coordinates, then project the remaining input. */
  move(p: V, delta: V, f: Flags, grounded: boolean) {
    let l = norm2(delta.x, delta.z),
      n = Math.max(1, Math.ceil(l / 0.065)),
      q = p
    for (let i = 0; i < n; i++) {
      let d = this.warp.inverse(add(this.warp.map(q), delta, 1 / n)),
        slide = sub(d, q)
      for (let tries = 0; tries < 4; tries++) {
        let step = grounded ? P.step : 0.006,
          a = this.sample(d, f, step)
        if (!a.block) {
          let floor = a.ground,
            dy = floor - q.y
          if (grounded && dy >= -0.13 && dy <= step + 0.001 && floor + P.height <= a.ceiling + eps)
            d = up(d, dy)
          if (!this.fit(d, f)) {
            q = d
            break
          }
        }
        const b = a.block ?? this.fit(d, f)
        if (!b) break
        let s = localS(b, d),
          t = localT(b, d)
        let u = s - clamp(s, -b.l / 2, b.l / 2),
          v0 = t - clamp(t, -b.w / 2, b.w / 2)
        if (Math.abs(u) + Math.abs(v0) < 1e-8) {
          if (b.l / 2 - Math.abs(s) < b.w / 2 - Math.abs(t)) u = Math.sign(s) || 1
          else v0 = Math.sign(t) || 1
        }
        let normal = flat(v(u * b.dx - v0 * b.dz, 0, u * b.dz + v0 * b.dx))
        let towards = dot(normal, slide)
        if (towards >= -1e-7) break
        slide = add(slide, normal, -towards)
        d = add(q, slide)
      }
    }
    return q
  }
  sweep(a: V, b: V, f: Flags, requireGround = true, r = P.radius, spacing = 0.17) {
    let n = Math.max(1, Math.ceil(dist(a, b) / spacing)),
      min = Infinity
    for (let i = 0; i <= n; i++) {
      let p = mix(a, b, i / n),
        s = this.sample(p, f, P.step, r)
      if (s.block || (requireGround && (s.ground - p.y < -0.065 || s.ground - p.y > P.step + eps)))
        return { ok: false, p, reason: s.block?.id ?? 'NO_FLOOR', min }
      min = Math.min(min, s.ceiling - p.y)
    }
    return { ok: true, p: b, reason: '', min }
  }
}
