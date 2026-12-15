import { bake, LightVolume, LightStudy, volumeSample } from './irradiance'
import type { Result } from '../evaluate/evaluate'
import { RayGrid } from '../world/indices'
import { V, v, add, up, dot, sub, flat, perp, P, clamp, range, place, pi, unit } from '../core/math'
import { sun } from '../world/surfaces'
import { mid, axial } from '../world/shape'

/** Fixed position, horizontal aim and 34° vertical FoV. Verify by tracing
 * the central patch in L0. The shaded patch and the floor never coincide. */
export function study(a: Result, l: LightVolume) {
  const w = a.w,
    rays = new RayGrid(w),
    f = { mask: 3, tide: 0, lift: 0 }
  const choices: LightStudy[] = []
  for (const wall of w.bodies.filter((b) => b.role === 'wall' && b.l > 2.7 && b.h > 3.4 && b.y > 1.9)) {
    const z = w.byId.get(wall.owner)
    if (!z) continue
    const d = perp(axial(wall))
    for (const sign of [1, -1]) {
      const n = add(v(), d, sign)
      if (dot(n, sun) > -0.01) continue
      for (const t of [0, -0.14, 0.14, -0.27, 0.27]) {
        const q = place(v(wall.x, wall.y - wall.h, wall.z), n, wall.w * 0.5 + 0.008, wall.l * t, P.eye)
        const p = add(q, n, 1.42)
        if (p.x < 0 || p.x > w.bounds.x1 || p.z < 0 || p.z > w.bounds.z1) continue
        if (!a.c.sweep(up(p, -P.eye), up(p, -P.eye), f).ok) continue
        const blocked = rays.trace(add(q, n, 0.03), sun, f, 80)
        if (!blocked.body || !rays.sees(p, q, f, 0.03)) continue
        const pos = add(q, n, 0.69),
          sample = (variant: 0 | 1 | 2) => range(3).map((c) => volumeSample(l, pos, c, variant))
        const indirect = sample(0),
          blue = sample(1),
          red = sample(2)
        if (red[0] <= blue[0] || blue[2] <= red[2]) continue
        const roi = { samples: 0, shade: 0 }
        for (let j = -2; j <= 2; j++)
          for (let i = -4; i <= 4; i++) {
            const pt = place(q, n, 0, i * 0.193, j * 0.214)
            const hit = rays.trace(p, unit(sub(pt, p)), f, 4)
            roi.samples++
            if (hit.body === wall && rays.trace(add(pt, n, 0.03), sun, f, 80).body) roi.shade++
          }
        if (roi.shade !== roi.samples) continue
        // Exclude decorative occluders such as tapestries from the centre patch.
        const outside = dot(sub(wall, mid(z)), n) > 0
        let score = (red[0] - blue[0] + blue[2] - red[2]) / (0.1 + indirect[0] + indirect[2])
        if (!outside) score *= 0.78
        const exposure = clamp(0.91 / (indirect[0] + 0.145), 1.1, 3.3)
        choices.push({
          owner: wall.owner,
          id: wall.id,
          origin: p,
          target: q,
          score,
          indirect,
          blue,
          red,
          blocked: blocked.body.id,
          roi,
          exposure,
        })
      }
    }
  }
  return choices.sort((a, b) => b.score - a.score)[0]
}
export function bakeStudy(a: Result, count = 32, pitch = 1.82) {
  const l = bake(a.w, count, pitch)
  l.experiment = study(a, l)
  return l
}
