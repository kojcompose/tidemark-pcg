import * as T from 'three'
import {
  P,
  V,
  v,
  dir,
  sub,
  up,
  add,
  unit,
  dot,
  mix,
  flat,
  perp,
  place,
  dist,
  xz,
  RNG,
  pi,
  tau,
  range,
  clamp,
} from '../core/math'
import { World, Body, Aperture, Zone, sid } from '../core/types'
import { styles } from '../world/surfaces'
import { mid, size, axial, corners, topAt, inside } from '../world/shape'
import { Batch, Y, X, Z, xyz } from './batch'
import { ornaments, pediment, buttress, cornerSpire } from './ornament'
import { next } from '../genome/grammar'

export type Fixture = { p: V; color: number; power: number; reach: number; mount?: { p: V; d: V } }
const dark = 0x35424a,
  warm = 0xd0ba94,
  brick = 0x988a78,
  steel = 0x524a43,
  light = 0xfdce85
export function pennant(b: Batch, p: V, n: V, width: number, h: number, c: number) {
  const t = perp(n)
  b.bar(place(p, n, 0, -width * 0.67), place(p, n, 0, width * 0.67), 0.078, 0.075, 0xbe8756, 'brass')
  let sheet = (u: number, y: number) =>
    place(
      p,
      n,
      0.05 + 0.052 * Math.sin((u * 5 + y * 0.42) * pi) + y * y * 0.13,
      width * (u - 0.5),
      -h * y + Math.min(0.2, h * 0.06) * Math.abs(2 * u - 1) * y,
    )
  for (let j = 0; j < 5; j++)
    for (let i = 0; i < 10; i++) {
      let a = i / 10,
        d = a + 0.1,
        e = j / 5,
        f = e + 0.2
      b.poly([sheet(a, e), sheet(d, e), sheet(d, f), sheet(a, f)], c, 'cloth', 1, [
        a,
        1 - e,
        d,
        1 - e,
        d,
        1 - f,
        a,
        1 - f,
      ])
    }
}
export function lantern(b: Batch, p: V, n: V, lights: Fixture[], hot: boolean, watt = 1) {
  let c = hot ? 0xffba68 : 0x8ee6e1
  b.box(add(p, n, -0.073), n, 0.16, 0.164, 0.56, 0x55463e, 'steel')
  const hook = up(p, 0.45)
  b.bar(add(hook, n, -0.12), add(hook, n, 0.196), 0.066, 0.052, 0x846146, 'brass')
  b.bar(add(hook, n, 0.164), place(p, n, -0.05, 0, 0.23), 0.039, 0.046, 0x564030, 'steel')
  b.tube(add(hook, n, 0.184), place(p, n, 0.184, 0, 0.23), 0.017, 0x564030)
  const base = place(p, n, 0.184, 0, -0.27)
  b.tube(up(base, 0.113), up(base, 0.334), 0.072, c, 'lamp', 10, 0.058)
  lights.push({
    p: add(p, n, 0.347),
    color: c,
    power: hot ? 10 * watt : 7 * watt,
    reach: hot ? 6.2 : 5.8,
    mount: { p: base, d: n },
  })
}
function casing(w: World, b: Batch, o: Aperture, random: RNG, lights: Fixture[]) {
  const z = w.byId.get(o.owner)
  if (!z || z.kind !== 'INDOOR' || o.kind === 'open') return
  const n = o.n,
    t = perp(n),
    h = o.h,
    darkStone = z.k === -2 ? 0x635c51 : 0x958774
  const u = o.w * 0.5,
    side = o.kind === 'window' ? 0.145 : 0.215
  let avail = z.top * P.half - P.thick - o.p.y - h
  let w0 = o.kind === 'window',
    width = o.w + side * 2
  for (let front of [false, true]) {
    const sign = front ? 1 : -1,
      d = v(n.x * sign, 0, n.z * sign)
    const pt = (i: number, y: number, q = 0) => place(o.p, n, (front ? 0 : -0.3) + sign * q, i, y)
    const tone = front ? 0xb4a287 : darkStone
    for (let i of [-1, 1]) {
      b.box(pt((u + side * 0.5) * i, h * 0.5, -0.01), t, side, 0.22, h, tone, 'marble')
      b.box(pt((u + side * 0.95) * i, h * 0.5, 0.105), t, 0.036, 0.04, h, 0x605445, 'steel')
      for (let y of [0.11, h - 0.14])
        b.box(pt((u + side * 0.59) * i, y), t, side + 0.075, 0.31, 0.19, 0xa29989, 'stone')
    }
    if (avail > 0.11) {
      b.box(pt(0, h + 0.075), t, width + 0.12, 0.25, 0.15, tone, 'marble')
      if (avail > 0.32) {
        b.box(pt(0, h + 0.21), t, width + 0.33, 0.33, 0.08, 0x584f43, 'marble')
        b.box(pt(0, h + 0.32), t, width + 0.16, 0.28, 0.15, tone, 'marble')
        b.box(pt(0, h + 0.145, 0.08), t, 0.276, 0.24, 0.31, 0xb99766, 'marble')
      }
      // Radial voussoirs are outside the actual clear rectangle.
      if (avail > 0.99 && !w0 && random.chance(0.76)) {
        let m = Math.min(0.96, avail - 0.24)
        for (let j = 0; j < 11; j++) {
          const s = ((j + 0.018) * pi) / 11,
            k = ((j + 0.982) * pi) / 11
          let point = (a: number, r: number) =>
            pt((u + side * r) * Math.cos(a), h + 0.09 + (m - 0.16 + 0.16 * r) * Math.sin(a), 0.11)
          let q = [point(s, 0), point(s, 1), point(k, 1), point(k, 0)]
          if (dot(d, n) > 0) q.reverse()
          b.poly(q, j % 2 ? 0xb4a08b : 0xaf9578, 'marble')
        }
      }
    }
    if (w0) b.box(pt(0, -0.076), t, width + 0.25, 0.45, 0.14, 0xb6a589, 'marble')
    if (!front && !w0 && random.chance(0.56) && h > 2.4) {
      let p = pt(u + 0.44, 2.08, 0.08)
      lantern(b, p, d, lights, z.k !== -2)
    }
  }
}
function spire(b: Batch, p: V, n: V, w: number, d: number, h: number, r: RNG, cloth: number) {
  let patina = r.pick([0x395b62, 0x31545b, 0x49535c, 0x46565f]),
    sand = 0xa2917c
  const l = Math.min(w, d),
    radius = l * 0.3
  let top = up(p, h)

  for (let i = 0; i < 8; i++) {
    const a = (i * pi) / 4,
      d = v(Math.cos(a), 0, Math.sin(a))
    const q = place(p, d, radius * 1.094, 0, h * 0.786)
    b.tube(q, place(p, d, 0.06, 0, h * 1.27), 0.043, 0x966747, 'corrosion', 5, 0.023)
    const u = place(p, d, radius * 0.963, 0, h * 0.81)
    b.tube(up(u, -0.075), up(u, h * 0.118), radius * 0.146, 0x917b62, 'ashlar', 6)
    b.tube(up(u, h * 0.118), up(u, h * 0.245), radius * 0.21, 0x31505e, 'slate', 6, 0.019)
    if (i % 2 === 0) {
      let q = place(p, d, radius * 1.15, 0, h * 0.355)
      b.box(q, d, 0.395, 0.387, h * 0.149, dark, 'steel')
      b.box(add(q, d, 0.22), d, 0.035, 0.14, h * 0.116, 0xffbc77, 'lamp')
    }
  }
  b.tube(p, up(p, h * 0.64), radius * 1.27, 0x777577, 'ashlar', 8, radius * 1.13)
  for (let i = 0; i < 8; i++) {
    let d = v(Math.cos((i * pi) / 4), 0, Math.sin((i * pi) / 4))
    let center = place(p, d, radius * 1.14, 0, h * 0.38)
    b.box(center, d, 0.28, 0.34, h * 0.75, sand, 'marble')
    b.box(place(p, d, radius * 1.1, 0, h * 0.59), d, 0.56, 0.56, 0.64, brick, 'marble')
  }
  for (let t of [0.38, 0.42, 0.59, 0.62])
    b.tube(
      up(p, h * t),
      up(p, h * t + 0.15),
      radius * (t > 0.5 ? 1.34 : 1.22),
      t > 0.4 ? 0xb39b7d : dark,
      'marble',
      8,
    )
  for (let i = 0; i < 8; i++) {
    let a = pi * 0.25 * i,
      pt = add(p, v(Math.cos(a), 0, Math.sin(a)), radius * 0.79)
    b.tube(up(pt, h * 0.63), up(pt, 0.818 * h), 0.173, 0xc6ad88, 'stone', 6)
  }
  b.tube(up(p, 0.63 * h), up(p, 0.83 * h), radius * 0.35, 0x5a6566, 'brass', 8)
  for (let t of [0.68, 0.72, 0.76])
    b.tube(up(p, t * h), up(p, t * h + 0.13), radius * 0.36, 0xffcb86, 'lamp', 8)
  b.tube(up(p, 0.79 * h), up(p, 0.81 * h), radius * 1.14, 0xbda47d, 'marble', 8)
  b.tube(up(p, 0.81 * h), up(p, 0.864 * h), radius * 1.28, patina, 'slate', 8, radius * 0.974)
  b.tube(up(p, 0.86 * h), up(p, 1.27 * h), radius * 0.98, patina, 'slate', 8, 0.072)
  for (let y of [0.86, 0.941, 1.087, 1.174]) {
    const r0 = radius * (1.27 - y) * 2.43 + 0.072
    b.tube(up(p, y * h), up(p, y * h + 0.076), r0 + 0.056, 0x997454, 'brass', 8, r0 + 0.05)
  }
  b.tube(up(p, h * 1.2), up(p, h * 1.38), 0.066, 0xcd9454, 'brass', 6)
  b.ring(up(p, h * 1.31), n, 0.43, 0.041, 0xd1a75e, 'brass', 16)
  pennant(b, place(p, n, radius * 1.28, 0, h * 0.595), n, Math.min(1.48, radius), h * 0.28, cloth)
}
function roof(b: Batch, p: V, n: V, w: number, d: number, h: number, r: RNG) {
  const col = r.pick([0x495d65, 0x3d565e, 0x475261]),
    bias = r.real(-0.12, 0.12) * w
  const y = Math.max(h, (w * 0.5 + Math.abs(bias)) * 0.82)
  const q = (a: number, s: number) => place(p, n, a * d * 0.51, s * w * 0.51)
  const end = (a: number) => place(p, n, a * d * 0.51, bias, y)
  for (let s of [-1, 1]) {
    let pa = q(s, -1),
      pb = q(-s, -1),
      pc = q(-s, 1),
      pd = q(s, 1),
      high = end(s)
    let qq = [pa, pd, high]
    if (s > 0) qq.reverse()
    b.poly(qq, 0x887e70, 'ashlar')
    pediment(b, place(p, n, s * d * 0.51), add(v(), n, s), w, y, r)
    let top = [q(-s, s), q(s, s), end(s), end(-s)]
    if (dot(unit(new T.Vector3().crossVectors(xyz(sub(top[1], top[0])), xyz(sub(top[2], top[0])))), Y) < 0)
      top.reverse()
    b.poly(top, col, 'slate')
    b.bar(pa, high, 0.13, 0.13, warm, 'steel')
    b.bar(pd, high, 0.13, 0.13, warm, 'steel')
    b.bar(q(1, s), q(-1, s), 0.24, 0.16, brick, 'marble')
  }
  b.bar(end(-1), end(1), 0.23, 0.22, 0x9e7654, 'brass')
  let c = place(p, n, r.real(-0.36, 0.36) * d, w * 0.29)
  b.box(up(c, 0.4 * y), n, 0.95, 0.8, y * 0.94, 0x7f766c, 'ashlar')
  b.box(up(c, 0.91 * y), n, 1.1, 0.93, 0.2, 0xaca294, 'marble')
}
function roofline(w: World, b: Batch, z: Zone, r: RNG) {
  let g = w.g,
    p = mid(z, z.top * P.half),
    n = r.pick(dir),
    len = size(z, n),
    wid = size(z, perp(n))
  let cloth = styles[g.style].cloth
  // The silhouette uses the same seeded potentials as the occupied storeys.
  let h = 4 + g.potential[z.c] * 8 + r.real(0.8, 3.6)
  for (let d of dir) {
    let L = size(z, d),
      W = size(z, perp(d))
    for (let j of [-0.47, 0.47]) {
      let a = place(p, d, L / 2 - 0.15, j * W, 1.47)
      b.box(a, d, 0.75, 0.86, 3, 0xa59178, 'marble')
      b.box(up(a, 1.53), d, 0.95, 1.07, 0.19, 0xbeb093, 'marble')
    }
    b.box(place(p, d, L / 2, 0, 2.54), perp(d), W + 0.12, 0.53, 0.21, 0xb29c7b, 'marble')
    if (r.chance(0.57)) pennant(b, place(p, d, L / 2 + 0.15, 0, 2.36), d, 1.12, 3.4, cloth)
  }
  const tower = r.chance(0.28 + 0.4 * g.potential[z.c])
  buttress(b, z, r.fork('buttress'), h, tower)
  if (tower) spire(b, up(p, 2.43), n, wid, len, h, r, cloth)
  else roof(b, up(p, 2.68), n, wid, len, 4 + r.real(0, 2), r)
}
export function masonry(w: World, b: Batch, lights: Fixture[]) {
  const root = new RNG(w.g.seed + '/elevation'),
    cloth = styles[w.g.style].cloth
  ornaments(w, b)
  for (let o of w.holes) casing(w, b, o, root.fork(o.id), lights)
  for (let z of w.zones) {
    if (z.under || z.kind === 'BRIDGE') continue
    let r = root.fork(z.id)
    if (z.kind === 'INDOOR') {
      if (!w.byId.has(z.c + '@' + z.top)) roofline(w, b, z, r)
      let h = (z.top - z.k) * P.half - P.thick,
        base = mid(z, z.p.y)
      const hall = h > 3.7,
        high = h > 6,
        crypt = z.k < 0
      for (let [i, d] of dir.entries()) {
        let t = perp(d),
          W = size(z, t),
          L = size(z, d)
        let front = place(base, d, L / 2),
          other = w.byId.get(next(w.g, z.c, i) + '@' + z.k)
        const ext = other?.kind !== 'INDOOR' && !crypt
        const rear = add(front, d, -0.32)
        let style = crypt ? 0x606461 : 0x84796a
        const o = w.holes.find((o) => o.owner === z.id && o.axis === i)
        if (
          o?.kind === 'open' ||
          w.g.cores.some((u) => u.c === z.c && u.k === z.k && u.type === 'FacadeStair' && u.front === i)
        )
          continue
        for (let sign of [-1, 1]) {
          let a = add(rear, t, sign * (W / 2 - 0.42))
          b.box(up(a, h / 2), t, 0.34, 0.32, h, style, 'marble')
          if (hall) {
            for (let y of [0.26, h - 0.29]) b.box(up(a, y), t, 0.49, 0.45, 0.47, 0x8b8371, 'marble')
            if (ext) b.box(up(add(a, d, 0.31), h / 2), t, 0.64, 0.37, h, 0x998976, 'ashlar')
          }
        }
        if (hall) {
          for (let y of [h - 0.18, h - 0.32])
            b.box(up(rear, y), t, W - 0.44, 0.29, 0.104, y < h - 0.2 ? dark : brick, 'marble')
        }
        if (ext) {
          b.box(up(front, h + 0.106), t, W, 0.38, 0.34, 0x897f6e, 'marble')
          if (hall && r.chance(0.54)) {
            let offset = (W / 2 - 1.36) * r.pick([-1, 1])
            if (!o || Math.abs(dot(sub(o.p, front), t) - offset) > o.w * 0.5 + 0.64) {
              let f = place(front, d, 0.136, offset, h - 0.36)
              pennant(b, f, d, 1.01, Math.min(4.1, h * 0.69), cloth)
            }
          }
        }
        if (high) {
          for (let y of [h - 0.75, h - 1]) b.box(up(front, y), t, W + 0.08, 0.55, 0.17, warm, 'marble')
          for (let a of [-0.25, 0, 0.25]) {
            const q = place(front, d, 0.035, a * W, h - 2.5)
            b.box(q, d, 0.08, 0.67, 2.29, dark, 'steel')
            b.box(add(q, d, 0.05), d, 0.05, 0.24, 1.99, 0xd7a565, 'lamp', 1.3)
            for (let j of [-1, 1]) b.box(up(q, j * 1.15), d, 0.28, 0.94, 0.11, brick, 'marble')
          }
        }
        if (crypt && (!o || o.kind === 'window') && r.chance(0.75)) {
          let a = place(rear, d, -0.186, 0, 2.72)
          b.tube(add(a, t, -W * 0.465), add(a, t, W * 0.465), 0.127, 0x607576, 'brass', 10)
          for (let s of [-1, 0, 1])
            b.tube(add(a, t, W * s * 0.35), add(a, t, W * s * 0.35 + 0.114), 0.18, 0xac7a55, 'brass', 10)
        }
      }
      if (
        hall &&
        !w.cores.some((c) => c.from === z.id || c.to === z.id) &&
        !w.g.loggias.some((l) => l.c === z.c)
      ) {
        const n = r.pick(dir),
          slab = w.byId.get(z.c + '@' + z.top) ?? z,
          W = size(slab, perp(n)),
          D = size(slab, n)
        for (let s of [-0.32, 0, 0.32])
          b.box(
            place(mid(slab, base.y), n, 0, s * W, h - 0.19),
            n,
            D - 0.25,
            0.21,
            0.36,
            crypt ? dark : 0x625448,
            'plank',
          )
        if (r.chance(0.57)) {
          const a = up(base, h - 0.8)
          b.tube(up(a, 0.8), a, 0.029, 0x403933)
          b.tube(a, up(a, -0.37), 0.2, 0xb0834f, 'brass')
          b.ring(up(a, -0.303), Y, 0.614, 0.048, 0x9a7751, 'corrosion', 18)
          for (let k = 0; k < 6; k++) {
            let angle = (k * pi) / 3,
              c = place(up(a, -0.312), v(Math.cos(angle), 0, Math.sin(angle)), 0.612)
            b.tube(up(a, 0.57), c, 0.016, 0x493631, 'steel', 5)
            b.tube(c, up(c, -0.19), 0.06, 0x614834, 'brass', 6, 0.11)
            b.tube(up(c, -0.19), up(c, -0.321), 0.074, crypt ? 0x90cbde : 0xffd291, 'lamp', 6)
          }
          b.tube(up(a, -0.37), up(a, -0.47), 0.29, crypt ? 0x92d8cb : 0xffba6b, 'lamp')
          lights.push({ p: up(a, -0.5), color: crypt ? 0x7acce0 : 0xffb168, power: crypt ? 11 : 12, reach: 7 })
        }
      }
    }
  }
  for (let body of w.bodies) {
    const n = axial(body)
    if (['wall', 'sill', 'edge', 'parapet'].includes(body.role) && body.l > 0.36) {
      const bottom = up(body, -body.h)
      const base = body.role === 'edge' || body.role === 'parapet'
      const rise = base ? 0.115 : 0.21
      b.box(
        up(bottom, rise * 0.5),
        n,
        body.l,
        body.w + 0.088,
        rise,
        base ? 0x766f5e : 0x635a4d,
        base ? 'moss' : 'ashlar',
      )
      b.box(up(bottom, rise + 0.017), n, body.l, body.w + 0.106, 0.038, 0x847966, 'marble')
    }
    if (body.role === 'rail') {
      let a = place(body, n, -body.l / 2, 0, (-body.slope * body.l) / 2),
        e = place(body, n, body.l / 2, 0, (body.slope * body.l) / 2)
      b.bar(a, e, 0.18, 0.085, 0x936d4c, 'brass')
      const count = Math.ceil(body.l / 1.68)
      for (let k = 0; k <= count; k++) {
        let p = mix(a, e, k / count)
        b.box(up(p, -0.42), n, 0.13, 0.18, 0.94, steel, 'steel')
        b.box(p, n, 0.2, 0.2, 0.12, 0xc59965, 'brass')
      }
    } else if (body.role === 'ramp') {
      const steps = Math.round((body.l * body.slope) / 0.166)
      for (let i = 0; i <= steps; i++) {
        let f = body.l * (i / steps - 0.5),
          p = place(body, n, f, 0, body.slope * f + 0.014)
        b.box(p, n, 0.038, body.w - 0.18, 0.026, 0x483f3a, 'steel', 1, body.slope)
        b.box(add(p, n, 0.04), n, 0.038, body.w - 0.18, 0.028, i % 3 ? warm : 0x91643e, 'brass', 1, body.slope)
      }
    } else if (body.role === 'coping') {
      const count = Math.floor(body.l / 1.8)
      for (let i = 1; i <= count; i++)
        b.box(
          place(body, n, body.l * (i / (count + 1) - 0.5), 0, -0.058),
          n,
          0.028,
          body.w + 0.01,
          0.127,
          dark,
          'marble',
        )
    } else if (body.role === 'takeoff') {
      for (let i of [-1, 1])
        b.box(place(body, n, i * body.l * 0.34, 0, 0.004), n, 0.045, body.w * 0.94, 0.012, 0x6e543e, 'brass')
    }
  }
}
