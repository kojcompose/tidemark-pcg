import * as T from 'three'
import {
  V,
  P,
  RNG,
  tau,
  pi,
  clamp,
  mix,
  sub,
  dir,
  up,
  add,
  place,
  v,
  flat,
  xz,
  range,
  dot,
  perp,
  lerp,
} from '../core/math'
import { World, Bounds } from '../core/types'
import { mid, distortion, size, distBox, Spatial, bounds } from '../world/shape'
import { next } from '../genome/grammar'
import { styles } from '../world/surfaces'
import { Batch, X, Y, Z } from './batch'
import { pennant } from './architecture'

const stone = 0x887e70,
  sand = 0xc8b599,
  salt = 0x97a1a2,
  cut = 0x474b4c
const cardinal = (a: number) => v(Math.cos(a), 0, Math.sin(a))

// A cracked, stratified outcrop. Every row shares a displacement field with
// its neighbours, so the face reads as fractured strata instead of a cone.
function reef(b: Batch, p: V, axis: V, width: number, depth: number, h: number, r: RNG, level = 1, shore?: V) {
  // Lateral displacement follows the same joints on consecutive strata.
  // Small undercuts on paired rings leave bands of darker exposed bedrock.
  const distant = !level,
    seg = distant ? 28 : 16
  const cracks = range(seg).map((i) => r.real(0.71, 1.12))
  const tint = range(seg).map((i) => r.pick([0x656d69, 0x78776c, 0x686b61, 0x555d5c, 0x808277]))
  const path = distant
    ? [-0.16, 0.08, 0.26, 0.32, 0.37, 0.49, 0.64, 0.66, 0.69, 0.79, 0.88, 0.92, 0.96, 1]
    : [-0.14, 0.18, 0.38, 0.49, 0.53, 0.76, 0.91, 1]
  const lean = r.real(-0.24, 0.23) * width,
    bank = r.real(-0.19, 0.22)
  const a0 = r.real(0, pi * 2),
    a1 = r.real(0, pi * 2),
    a2 = r.real(0, pi * 2)
  const strata = range(seg).map(
    (i) =>
      Math.cos(((i * tau) / seg) * 2 + a1) * 0.065 +
      Math.sin(((i * tau) / seg) * 5 + a0) * 0.041 +
      r.real(-0.03, 0.03),
  )
  const columns = range(seg).map((i) => r.real(0.48, 0.85))
  let last: V[] = []
  for (const [layer, u] of path.entries()) {
    const fracture = u === 0.32 || u === 0.66 || u === 0.49
    const ledge = u === 0.37 || u === 0.69 || u === 0.53
    const side = 1.06 - 0.28 * u - 0.41 * clamp((u - 0.78) / 0.22) ** 1.4
    const cover = fracture ? 0.935 : ledge ? 1.042 : 1
    const row = cracks.map((q, i) => {
      const t = (tau * i) / seg + Math.sin(2 * u + a1) * 0.06
      const crown = Math.cos(3 * t + a0) * 0.109 + Math.sin(t * 5 + a2) * 0.065
      const profile = lerp(q, columns[i], clamp(u ** 2) * 0.72)
      const widthFactor = (profile + crown + r.real(-0.041, 0.041)) * side * cover
      const y =
        h * (u + strata[i] + bank * Math.cos(t) + 0.065 * Math.sin(t * 3 + a0) * u + r.real(-0.013, 0.013))
      let vertex = place(
        p,
        axis,
        width * Math.cos(t) * widthFactor + lean * u,
        depth * Math.sin(t) * widthFactor,
        y,
      )
      if (shore) {
        // This is an exterior face of the map. Every vertex, and hence each
        // triangle's convex hull, must lie beyond the basement half-space.
        const x = dot(sub(vertex, shore), axis)
        if (x < 0.12) vertex = add(vertex, axis, 0.12 - x)
        vertex.y = Math.min(-0.76, vertex.y)
      }
      return vertex
    })
    if (last.length)
      for (let i = 0; i < seg; i++) {
        const k = (i + 1) % seg,
          foot = last[i],
          head = row[i]
        const green = u > 0.76 && r.chance(0.58)
        const tone = green ? 0x69705a : tint[i]
        const gain = (fracture ? 0.49 : ledge ? 0.73 : 1) * (0.53 + 0.35 * clamp(u)) * r.real(0.88, 1.09)
        b.poly([foot, head, row[k], last[k]], tone, green ? 'moss' : 'basalt', gain)
      }
    last = row
  }
  const c = last.reduce((pos, q) => add(pos, q, 1 / seg), v())
  const cap = up(c, 0.035 * h)
  for (let i = 0; i < seg; i++) {
    const q = last[i],
      e = last[(i + 1) % seg]
    b.poly([e, q, cap], r.pick([0x687159, 0x636451, 0x5e7057]), 'moss', 0.83)
  }
  if (!shore && h > 6.5 && r.chance(0.57)) {
    const forest = r.fork('canopy/' + p.x)
    for (let j = 0, count = forest.int(3, 12); j < count; j++) {
      const foot = mix(cap, forest.pick(last), forest.real(0.06, 0.87))
      const height = forest.real(0.69, 2.94)
      const top = place(foot, axis, -0.19 * height, 0, height)
      b.tube(up(foot, -0.35), top, 0.067, 0x423d30, 'bark', 4, 0.015)
      for (let layer = 0; layer < 3; layer++) {
        const block = mix(foot, top, 0.21 + layer * 0.19)
        b.tube(
          block,
          up(block, 0.46 * height),
          height * (0.21 - layer * 0.034),
          forest.pick([0x364237, 0x35433a, 0x536045, 0x46533e]),
          'moss',
          6,
          0.006,
        )
      }
    }
  }
}
function ridges(b: Batch, c: V, radius: number, r: RNG) {
  // Periodic 1D value noise makes continuous islands at the +π/-π seam.
  const series = range(8).map((i) => range(4 << i).map(() => r.real(-1, 1)))
  const noise = (u: number, i: number) => {
    const a = series[i],
      x = (((u % 1) + 1) % 1) * a.length,
      s = Math.floor(x),
      k = x - s
    return lerp(a[s % a.length], a[(s + 1) % a.length], k * k * (3 - 2 * k))
  }
  for (let k = 0; k < 3; k++) {
    const N = k === 0 ? 384 : k === 1 ? 536 : 680,
      steps = [-0.24, 0.05, 0.29, 0.54, 0.75, 0.92, 1.01]
    const phase = r.f()
    let old: V[] = []
    for (const y of steps) {
      const row = range(N).map((i) => {
        const u = i / N + phase
        const peak = clamp(
          0.36 +
            0.42 * noise(u, 0) +
            0.39 * noise(u, 1) +
            0.21 * noise(u, 3) +
            0.086 * noise(u, 5) +
            0.042 * noise(u, 7),
          -0.21,
          1.2,
        )
        let h = (17 + k * 12.3) * (peak - 0.18 + k * 0.091)
        let rad =
          radius +
          48 +
          k * 57 +
          noise(u, 1) * 13 +
          noise(u, 3) * 8 +
          noise(u, 5) * 1.67 +
          Math.sin(y * 2.86 - 1) * 8 +
          18 * y
        const q = add(c, cardinal(u * tau - phase * tau), rad + r.real(-0.74, 1))
        return up(q, y < 0 ? -6 : h * y + r.real(-1.4, 0.85) + 0.65 * noise(u, 6))
      })
      if (old.length)
        for (let i = 0; i < N; i++) {
          const j = (i + 1) % N
          let tone = [0x596663, 0x6c777f, 0x798193][k]
          b.poly(
            [old[j], row[j], row[i], old[i]],
            tone,
            k === 0 && y > 0.67 ? 'moss' : 'basalt',
            0.7 + r.f() * 0.24,
          )
        }
      old = row
    }
  }
}
function arch(b: Batch, p: V, n: V, w: number, h: number, d: number, count: number, r: RNG) {
  const inner = w * 0.5,
    band = w * 0.09
  const base = h - inner
  for (const sign of [-1, 1]) {
    let q = place(p, n, 0, sign * (inner + 0.5 * band), base / 2)
    b.box(q, n, d, band, base, stone, 'ashlar')
    b.box(up(q, base * 0.5), n, d + 0.1, band * 1.3, 0.16, sand, 'marble')
  }
  for (let i = 0; i < count; i++) {
    const color = r.pick([stone, salt, 0x928880, 0x7e7873])
    const t = ((i + 0.024) * pi) / count,
      u = ((i + 0.976) * pi) / count
    const radius = inner + band * (i === (count - 1) * 0.5 ? 1.54 : 1)
    const point = (z: number, theta: number, a: number) =>
      place(p, n, (z * d) / 2, Math.cos(theta) * a, base + Math.sin(theta) * a)
    for (const sign of [1, -1]) {
      const face = [
        point(sign, t, inner),
        point(sign, t, radius),
        point(sign, u, radius),
        point(sign, u, inner),
      ]
      b.poly(sign < 0 ? face : face.reverse(), color, 'marble')
    }
    for (const a of [inner, radius]) {
      const face = [point(-1, t, a), point(1, t, a), point(1, u, a), point(-1, u, a)]
      b.poly(a === inner ? face : face.reverse(), color, 'ashlar', 0.74)
    }
  }
}
function seawall(w: World, b: Batch, r: RNG) {
  for (const z of w.zones) {
    if (z.under || z.k !== 0 || z.kind === 'BRIDGE') continue
    for (const [axis, n] of dir.entries()) {
      const c = next(w.g, z.c, axis)
      if (c !== -1 && w.g.volumes.some((u) => u.c === c)) continue
      const L = size(z, perp(n)),
        p = place(mid(z, -6.96), n, size(z, n) / 2)
      const u = r.fork(z.id + '/' + axis)
      const span = Math.max(1, Math.floor(L / 4.5)),
        bay = L / span
      b.box(place(p, n, 0.155, 0, 6.13), n, 0.61, L, 0.29, stone, 'marble')
      b.box(place(p, n, 0.055, 0, 6.52), n, 0.29, L, 0.065, cut, 'marble')
      b.box(place(p, n, 0.12, 0, 1.32), n, 0.5, L, 0.53, 0x515d56, 'moss')
      for (let i = 0; i < span; i++) {
        const q = place(p, n, 0.18, (i + 0.5 - span / 2) * bay)
        const W = Math.min(bay * 0.76, 4.48)
        arch(b, q, n, W, 5.42, 0.64, 15, u)
        for (let j = 0; j < 8; j++) {
          const a = ((j - 3.5) * W) / 8
          const height = 5.4 - W * 0.5 + Math.sqrt((W * 0.5) ** 2 - a * a)
          b.box(place(q, n, -0.024, a, 0.5 * height), n, 0.103, 0.064, height, 0x44423f, 'steel')
        }
        b.box(place(q, n, 0.048, 0, 2.69), n, 0.072, W, 0.12, 0x723c29, 'steel')
        if (u.chance(0.61)) {
          let center = place(p, n, 0.97, (i - 0.5 * span) * bay)
          b.tube(center, up(center, 5.97), 1.04, 0x77766f, 'ashlar', 8, 0.54)
          b.tube(up(center, 5.79), up(center, 6.02), 0.77, sand, 'marble', 8)
        }
      }
      if (c >= 0) continue
      for (let j = 0; j < 11; j++) {
        let q = place(p, n, u.real(-1.1, 4.86), u.real(-0.61, 0.61) * L, -0.78)
        let a = u.real(2.21, 5.4)
        reef(b, q, n, a, a * u.real(0.77, 1.3), u.real(2.19, 6.3), u, 1, p)
      }
    }
  }
}

// Offshore defences originate on rock below sea level. They are separated
// from all playable cells by open water and sit beyond the jump envelope.
function seaTower(b: Batch, p: V, s: number, h: number, r: RNG, flag: number, far = false) {
  const x = r.int(11, 16),
    top = up(p, h),
    tile = r.pick([0x34515c, 0x3a505b, 0x354755])
  const round = (
    a: number,
    e: number,
    rad: number,
    f: number,
    c: number,
    k: 'marble' | 'ashlar' | 'slate' | 'moss' | 'brass',
  ) => b.tube(up(p, a), up(p, e), s * rad, c, k, x, s * f)
  round(-2, h * 0.44, 1.26, 1.025, 0x5f6a65, 'moss')
  round(h * 0.36, h, 1.09, 0.97, 0x72777a, 'ashlar')
  for (let t of [0.37, 0.78, 0.95, 1]) {
    let k = t > 0.9 ? 1.21 : 1.085
    round(t * h - 0.25, t * h, k - 0.048, k, t > 0.8 ? sand : stone, 'marble')
  }
  const slate = r.chance(0.56)
  for (let j = 0; j < x; j++) {
    const n = cardinal((tau * (j + 0.5)) / x)
    const base = place(p, n, s, 0, h - 0.36)
    b.box(base, n, s * 0.34, 0.46, 0.74, stone, 'marble')
    b.box(up(base, 0.73), n, s * 0.34, ((s * pi) / x) * 1.38, 0.87, stone, 'ashlar')
    b.box(up(base, 1.22), n, s * 0.39, ((s * pi) / x) * 1.54, 0.14, sand, 'marble')
    if (far && j % 2) continue
    for (let y of far ? [0.852] : [0.514, 0.671, 0.856]) {
      const win = place(p, n, s * (1.12 - y * 0.18), 0, h * y)
      b.box(win, n, 0.081, 0.32, h * 0.068, 0x152128, 'steel')
      b.box(up(win, -h * 0.035), n, 0.126, 0.49, 0.1, salt, 'marble')
      if (r.chance(0.28)) b.box(add(win, n, 0.046), n, 0.016, 0.098, h * 0.06, 0xff9e58, 'lamp', 1.5)
    }
  }
  if (slate) {
    let cap = r.real(1.67, 3.41) * s
    round(h - 0.1, h + cap * 0.13, 1.22, 0.95, 0x364d5a, 'slate')
    round(h + 0.13 * cap, h + cap, 0.97, 0.038, tile, 'slate')
    for (const y of [0.135, 0.77, 0.87])
      round(h + cap * y, h + cap * y + 0.09, (1 - y) * 1.09 + 0.063, (1 - y) * 1.09 + 0.063, 0x937651, 'brass')
    const q = up(top, cap - 0.4)
    b.tube(q, up(q, 2.86), 0.074, 0x956239, 'brass', 6, 0.027)
    b.tube(up(q, 1.33), up(q, 1.67), 0.23, 0xb69562, 'brass', 6, 0.075)
    if (!far)
      for (let j = 0; j < 6; j++) {
        const n = cardinal((tau * j) / 6)
        let q = place(top, n, s * 0.77, 0, cap * 0.18)
        b.box(q, n, 0.48, 0.88, 1.46, stone, 'ashlar')
        b.box(add(q, n, 0.25), n, 0.046, 0.49, 1.1, 0x22282b, 'steel')
        b.tube(up(q, 0.73), up(q, 1.89), 0.75, tile, 'slate', 4, 0.03)
      }
  }
  if (!far)
    pennant(
      b,
      place(top, flat(sub(v(0), p)), s * 1.1, 0, -0.46),
      flat(sub(v(), p)),
      1.48,
      Math.min(5, h * 0.4),
      flag,
    )
}
export function coast(root: T.Group, w: World) {
  const r = new RNG(w.g.seed + '/tidewall'),
    D = distortion(w.g)
  const base = mid(w.bounds, -7.4),
    R = Math.hypot(w.bounds.x1, w.bounds.z1) * 0.5
  const b = new Batch(),
    bastion = new Batch(D.map)
  ridges(b, base, R, r)
  const cloth = styles[w.g.style].cloth
  for (let a = r.f(); a < tau; a += r.real(0.45, 1.12)) {
    const n = cardinal(a),
      center = add(base, n, R + r.real(27, 62))
    const L = r.real(8, 26),
      h = r.real(3, 14)
    for (let i = 0; i < r.int(5, 13); i++) {
      let p = place(center, n, r.real(-4, 4), r.real(-L, L), -0.56)
      reef(b, p, n, r.real(3.5, 11), r.real(5, 17), h * r.real(0.57, 1.52), r, 0)
    }
    if (r.chance(0.48)) {
      const width = r.real(1.96, 3.31)
      seaTower(b, center, width, h + r.real(4, 12), r, cloth, true)
      for (let i of [-1, 1])
        if (r.chance(0.6)) seaTower(b, place(center, n, 1.39, i * 6.4), width * 0.65, h + 4, r, cloth, true)
    }
  }
  // The arches and abutments end underneath the existing coping.
  seawall(w, bastion, r)
  for (const [k, n] of dir.entries()) {
    const t = perp(n)
    const W = size(w.bounds, t),
      L = size(w.bounds, n)
    let center = place(base, n, L / 2 + r.real(14, 24), W * r.pick([-0.37, -0.27, 0.12, 0.32]))
    let span = r.int(1, 3),
      bay = r.real(6.4, 9.3),
      elev = r.real(8.6, 14.3)
    const a = place(center, n, 0, -span * bay * 0.5)
    for (let i = 0; i <= span; i++) {
      const q = place(a, n, 0, i * bay)
      const rad = r.real(1.94, 3.12)
      for (let j = 0; j < 4; j++)
        reef(
          b,
          place(q, n, r.real(-2, 2), r.real(-2, 2), -0.75),
          n,
          r.real(2.68, 5.24),
          r.real(2.45, 6),
          r.real(3, 8),
          r,
        )
      if (i === 0 || i === span) {
        seaTower(b, q, rad, elev + r.real(3.1, 10.9), r, cloth)
      } else {
        b.tube(q, up(q, elev), 1.69, stone, 'ashlar', 9, 1.11)
        b.tube(up(q, elev - 0.2), up(q, elev + 0.3), 1.59, sand, 'marble', 9)
      }
      if (i === span) break
      const a0 = place(q, n, 0, bay / 2)
      arch(b, a0, n, bay * 0.84, elev - 0.29, 1.94, 19, r)
      b.box(up(a0, elev + 0.2), t, bay, 2.11, 0.39, stone, 'ashlar')
      b.box(up(a0, elev + 0.41), t, bay, 2.32, 0.12, sand, 'marble')
      for (let sign of [-1, 1]) {
        b.box(place(a0, n, sign * 0.91, 0, elev + 0.76), t, bay, 0.31, 0.72, 0x797879, 'ashlar')
        for (let j = 0; j < 6; j++)
          if (r.chance(0.86))
            b.box(
              place(q, n, sign * 0.89, (bay * j) / 6, elev + 1.38),
              t,
              bay * 0.093,
              0.39,
              0.59,
              0x918479,
              'marble',
            )
      }
    }
  }
  b.bake(root, 'L2 • coastal islands', false)
  bastion.bake(root, 'L2 • sea wall')
}
