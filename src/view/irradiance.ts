import {
  P,
  V,
  add,
  v,
  up,
  pi,
  sub,
  clamp,
  unit,
  flat,
  range,
  perp,
  dist,
  dot,
  xz,
  mix,
  sin,
  cos,
  tau,
  round,
  dir,
} from '../core/math'
import { World, Flags, Body, Mat, live } from '../core/types'
import { RayGrid } from '../world/indices'
import { Spatial, axial, localS, localT, distBox, topAt, inside } from '../world/shape'
import { sun, rgb, tint } from '../world/surfaces'

/** World-space, view-independent diffuse light transport on static L0.
 * Each probe integrates equal-area spherical directions. At the first surface,
 * a shadow ray estimates direct solar irradiance. A second gather interpolates
 * the previous irradiance near the hit. Keep the floor's response separate so
 * its reflectance can be changed without treating the camera as a light source. */
export const solarStrength = 8.1
// Linear diffuse ground reflectances for a controlled colour-bleeding test.
export const pigments = [
  [0.025, 0.048, 0.722],
  [0.722, 0.048, 0.025],
]
export type LightStudy = {
  owner: string
  id: string
  origin: V
  target: V
  score: number
  indirect: number[]
  blue: number[]
  red: number[]
  blocked: string
  roi: { samples: number; shade: number }
  exposure: number
}
export type LightVolume = {
  origin: V
  step: V
  nx: number
  ny: number
  nz: number
  data: Uint8Array
  blue: Uint8Array
  red: Uint8Array
  experiment?: LightStudy
  probes: number
  active: number
  skyHits: number
  rays: number
  shadowRays: number
  bounces: number
  samples: number
  ms?: number
}
const probeFlags: Flags = { tide: 0, mask: 3, lift: 0 }
export function hitNormal(b: Body, q: V): V {
  const d = axial(b),
    t = perp(d),
    s = localS(b, q),
    j = localT(b, q),
    h = topAt(b, q) - q.y
  let ds = Math.abs(Math.abs(s) - b.l * 0.5),
    dt = Math.abs(Math.abs(j) - b.w * 0.5)
  if (Math.min(Math.abs(h), Math.abs(b.h - h)) <= Math.min(ds, dt) + 0.00001) {
    const a = h > b.h * 0.5 ? -1 : 1
    return unit(v(-d.x * b.slope * a, a, -d.z * b.slope * a))
  }
  return ds < dt ? add(v(), d, Math.sign(s)) : add(v(), t, Math.sign(j))
}
export function materialColor(w: World, b: Body) {
  let base = rgb(tint(b.mat, w.g.style))
  const substance =
    b.mat === 'iron' || b.mat === 'cage' ? 0.33 : b.mat === 'copper' ? 0.41 : b.walk ? 0.67 : 0.89
  return base.map((c) => clamp(c * substance, 0.015, 0.71))
}
function pack(c: number) {
  return Math.round(Math.sqrt(clamp(c / 1.65)) * 255)
}
const unpack = (n: number) => 1.65 * (n / 255) ** 2
export const volumeIndex = (nx: number, ny: number, x: number, y: number, z: number) => x + (y + z * ny) * nx
export function volumeSample(l: LightVolume, p: V, channel: number, variant: 0 | 1 | 2 = 0) {
  const data = variant === 1 ? l.blue : variant === 2 ? l.red : l.data
  const a = clamp((p.x - l.origin.x) / l.step.x, 0, l.nx - 1.00001),
    b = clamp((p.y - l.origin.y) / l.step.y, 0, l.ny - 1.00001),
    c = clamp((p.z - l.origin.z) / l.step.z, 0, l.nz - 1.00001)
  let n = 0
  for (let i = 0; i < 8; i++) {
    let x = Math.floor(a) + (i & 1),
      y = Math.floor(b) + ((i >> 1) & 1),
      z = Math.floor(c) + (i >> 2)
    let k = volumeIndex(l.nx, l.ny, x, y, z)
    n += data[k * 4 + channel] * (1 - Math.abs(a - x)) * (1 - Math.abs(b - y)) * (1 - Math.abs(c - z))
  }
  return channel === 3 ? n / 255 : unpack(n)
}
export function bake(w: World, count = 32, pitch = 1.82): LightVolume {
  const started = performance.now(),
    rays = new RayGrid(w),
    spatial = new Spatial(w.bodies)
  const origin = v(-3.27, -4.39, -3.27),
    step = v(pitch, 1.25, pitch),
    nx = Math.ceil((w.bounds.x1 + 7) / step.x) + 1,
    ny = 18,
    nz = Math.ceil((w.bounds.z1 + 7) / step.z) + 1,
    N = nx * ny * nz
  const E = new Float32Array(4 * N),
    B = new Float32Array(3 * N),
    baseFloor = new Float32Array(3 * N),
    aux = new Uint8Array(N)
  const links = new Int32Array(count * N),
    indices = new Uint16Array(count * N)
  const albedo = w.bodies.map((a) => materialColor(w, a))
  const directions = range(count).map((k) => {
    let y = 1 - (2 * (k + 0.5)) / count,
      t = k * pi * (3 - Math.sqrt(5)),
      r = Math.sqrt(1 - y * y)
    return v(r * cos(t), y, r * sin(t))
  })
  const lamp = [1, 0.769, 0.515].map((v) => (v * solarStrength) / pi)
  let stats = { active: 0, rays: 0, shadowRays: 0, skyHits: 0 }
  const idx = (p: V) =>
    volumeIndex(
      nx,
      ny,
      clamp(Math.round((p.x - origin.x) / step.x), 0, nx - 1),
      clamp(Math.round((p.y - origin.y) / step.y), 0, ny - 1),
      clamp(Math.round((p.z - origin.z) / step.z), 0, nz - 1),
    )
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const i = volumeIndex(nx, ny, x, y, z),
          o = v(origin.x + step.x * x, origin.y + step.y * y, origin.z + step.z * z)
        let inside = false
        for (let b of spatial.at(o)) {
          if (!live(b, probeFlags) || distBox(b, o) > 0.015) continue
          const h = topAt(b, o) - o.y
          if (h > -0.02 && h < b.h + 0.02) {
            inside = true
            break
          }
        }
        if (inside) continue
        aux[i] = 1
        stats.active++
        let k = i * count
        for (let d of directions) {
          let t = rays.trace(o, d, probeFlags, 40)
          stats.rays++
          if (!t.body) {
            if (d.y > -0.13) {
              let intensity = (0.82 + 0.4 * Math.max(0, d.y)) * 1.83
              E[i * 4] += (0.202 * intensity) / count
              E[i * 4 + 1] += (0.294 * intensity) / count
              E[i * 4 + 2] += (0.425 * intensity) / count
              E[i * 4 + 3] += 1.94 / count
              stats.skyHits++
            } else {
              E[i * 4] += 0.034 / count
              E[i * 4 + 1] += 0.054 / count
              E[i * 4 + 2] += 0.074 / count
            }
            continue
          }
          let q = add(o, d, t.depth),
            n = hitNormal(t.body, q),
            hit = add(q, n, 0.039)
          const alb = albedo[t.id]
          let inc = dot(n, sun)
          if (inc > 0.001) {
            stats.shadowRays++
            const light = rays.trace(hit, sun, probeFlags, 78)
            if (!light.body) {
              for (let j = 0; j < 3; j++) {
                let c = (inc * lamp[j]) / count
                E[i * 4 + j] += c * alb[j]
                if (n.y > 0.999 && t.body.walk) {
                  B[i * 3 + j] += c
                  baseFloor[i * 3 + j] += c * alb[j]
                }
              }
            }
          }
          links[k] = idx(add(q, n, 0.72)) + 1
          indices[k] = t.id | (n.y > 0.999 && t.body.walk ? 32768 : 0)
          k++
        }
      }
  // Two Jacobi steps, with a short extrapolation only into invalid solid probes.
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < N; i++) {
      if (aux[i]) continue
      let x = i % nx,
        y = Math.floor(i / nx) % ny,
        z = Math.floor(i / (nx * ny)),
        n = 0
      for (let j of [
        x ? i - 1 : -1,
        x < nx - 1 ? i + 1 : -1,
        y ? i - nx : -1,
        y < ny - 1 ? i + nx : -1,
        z ? i - nx * ny : -1,
        z < nz - 1 ? i + nx * ny : -1,
      ]) {
        if (j < 0 || !aux[j] || aux[j] > pass + 1) continue
        n++
        for (let k = 0; k < 4; k++) E[i * 4 + k] += E[j * 4 + k]
        for (let k = 0; k < 3; k++) {
          B[i * 3 + k] += B[j * 3 + k]
          baseFloor[i * 3 + k] += baseFloor[j * 3 + k]
        }
      }
      if (n) {
        aux[i] = pass + 2
        for (let k = 0; k < 4; k++) E[i * 4 + k] /= n
        for (let k = 0; k < 3; k++) {
          B[i * 3 + k] /= n
          baseFloor[i * 3 + k] /= n
        }
      }
    }
  }
  // Reuse visibility links only. For each variant replace the sunlit floor
  // term in the first bounce, then re-solve the full three-bounce transport
  // including sky, indirect illumination and multiple floor interactions.
  const solve = (pigment?: number[]) => {
    const direct = E.slice()
    if (pigment)
      for (let i = 0; i < N; i++)
        for (let d = 0; d < 3; d++) direct[i * 4 + d] += B[i * 3 + d] * pigment[d] - baseFloor[i * 3 + d]
    let buffer = direct
    for (let pass = 0; pass < 2; pass++) {
      const prev = buffer
      buffer = direct.slice()
      for (let i = 0; i < N; i++)
        for (let k = i * count; k < (i + 1) * count && links[k]; k++) {
          const j = links[k] - 1,
            b = indices[k]
          const alb = pigment && b & 32768 ? pigment : albedo[b & 32767]
          for (let d = 0; d < 3; d++) buffer[i * 4 + d] += (prev[j * 4 + d] * alb[d]) / count
        }
    }
    const result = new Uint8Array(4 * N)
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < 3; j++) result[i * 4 + j] = pack(buffer[i * 4 + j])
      result[i * 4 + 3] = Math.round(clamp(buffer[i * 4 + 3]) * 255)
    }
    return result
  }
  const data = solve(),
    blue = solve(pigments[0]),
    red = solve(pigments[1])
  return {
    origin,
    step,
    nx,
    ny,
    nz,
    data,
    blue,
    red,
    probes: N,
    ...stats,
    bounces: 3,
    samples: count,
    ms: round(performance.now() - started, 1),
  }
}
