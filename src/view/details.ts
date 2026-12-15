import * as T from 'three'
import {
  V,
  V as Vec,
  v,
  dir,
  xz,
  sub,
  mix,
  flat,
  dot,
  unit,
  add,
  up,
  range,
  RNG,
  pi,
  tau,
  perp,
  place,
  dist,
  clamp,
} from '../core/math'
import { Body, World, Zone } from '../core/types'
import { mid, size, axial, distBox } from '../world/shape'
import { styles } from '../world/surfaces'
import { Batch, X, Y, Z } from './batch'
import { pennant, Fixture, lantern } from './architecture'

const bronze = 0xb99366,
  sand = 0xac9980,
  stone = 0x9c9285,
  deep = 0x36464c
function ivy(b: Batch, p: V, n: V, h: number, r: RNG) {
  const leaf = [0x6a713b, 0x64733c, 0x4f653a, 0x7c8443, 0x415337]
  for (let i = 0; i < r.int(3, 7); i++) {
    let length = r.real(0.29, 1) * h,
      u = r.real(-0.51, 0.51)
    for (let y = 0; y < length; y += r.real(0.071, 0.17)) {
      let d = u + 0.08 * Math.cos(i + y * 7) + r.real(-0.15, 0.15),
        a = place(p, n, r.real(0.015, 0.19), d, -y)
      let rad = r.real(0.065, 0.136),
        color = r.pick(leaf)
      let quad = [
        up(a, 0.065),
        place(a, n, 0.05, -rad),
        place(a, n, 0.086, 0, -rad * 1.53),
        place(a, n, 0.01, rad),
      ]
      b.poly(quad, color, 'stone')
    }
  }
}
function fitting(w: World, b: Batch, x: Body, r: RNG, lights: Fixture[]) {
  const p = up(v(x.x, x.y, x.z), -x.h),
    n = axial(x),
    t = perp(n),
    L = x.l,
    W = x.w,
    H = x.h,
    style = styles[w.g.style]
  const point = (s: number, a: number, h: number) => place(p, n, s, a, h)
  const band = (
    h: number,
    extension: number,
    y: number,
    color: number,
    mat: 'brass' | 'steel' | 'marble' | 'stone' = 'marble',
  ) => {
    b.box(up(p, h), n, L + extension, W + extension, y, color, mat)
  }
  band(0.11, 0.12, 0.18, stone)
  band(0.224, 0.08, 0.067, deep)
  switch (x.role) {
    case 'gallery':
    case 'sanctuary': {
      for (let k of [H - 0.42, H - 0.25, H - 0.084]) band(k, k > H - 0.23 ? 0.36 : 0.17, 0.15, sand)
      for (let i of dir) {
        let a = add(p, i, W * 0.5)
        b.box(up(a, H * 0.49), i, 0.042, W * 0.48, H - 0.97, 0x594f43, 'marble')
        for (let k of [-1, 1])
          b.box(place(a, i, 0.033, k * W * 0.24, H * 0.5), i, 0.056, 0.057, H - 0.91, 0xa38058, 'brass')
        if (x.role === 'sanctuary')
          b.box(place(a, i, 0.06, 0, H * 0.45), i, 0.03, 0.073, 1.62, 0xefab5f, 'lamp')
      }
      if (x.role === 'sanctuary') lights.push({ p: up(p, 1.75), color: 0xff934c, power: 8, reach: 4.65 })
      break
    }
    case 'mast': {
      band(H, 0.1, 0.16, sand)
      const cantilever = w.bodies.find((b) => b.role === 'drawbridge')
      let y = r.real(3.3, 6.73)
      if (cantilever && x.y < cantilever.y && distBox(cantilever, x) < 1.46)
        y = Math.min(y, cantilever.y - cantilever.h - 0.62 - x.y)
      b.tube(up(p, H), up(p, H + y), 0.126, 0x644937, 'plank', 8, 0.057)
      b.tube(up(p, H + y - 0.14), up(p, H + y + 0.24), 0.113, bronze, 'brass', 7, 0.026)
      pennant(b, point(0, 0.64, H + y - 0.31), n, 1.14, y * 0.52, style.cloth)
      break
    }
    case 'archive': {
      for (let i = 0; i < 6; i++) {
        let base = 0.31 + i * 0.37
        band(base, 0.074, 0.069, r.pick([bronze, 0x715038]), 'steel')
        for (let k of [1, -1]) {
          let pos = -W * 0.48
          while (pos < W * 0.46) {
            let width = r.real(0.041, 0.119),
              height = r.real(0.22, 0.35)
            let col = r.pick([0x754538, 0x2c5653, 0x3b444b, 0xaa693e, 0x633b2d, 0x4b2d2c, 0x96794d])
            b.box(
              point(k * (L * 0.5 + 0.025), pos + width / 2, base + 0.035 + height * 0.5),
              n,
              0.063,
              width - 0.009,
              height,
              col,
              'stone',
            )
            if (r.chance(0.73))
              b.box(
                point(k * (L * 0.5 + 0.067), pos + width / 2, base + 0.11),
                n,
                0.009,
                width - 0.014,
                0.014,
                bronze,
                'brass',
              )
            pos += width
          }
        }
      }
      band(H - 0.05, 0.116, 0.15, 0x563e31, 'steel')
      break
    }
    case 'cistern':
    case 'manifold': {
      for (let y of [0.35, H * 0.54, H - 0.1]) band(y, 0.11, 0.114, bronze, 'brass')
      for (let a of [-0.34, 0.34]) {
        b.tube(point(L / 2 + 0.08, W * a, 0.22), point(L / 2 + 0.08, W * a, H + 0.16), 0.087, bronze, 'brass')
        b.tube(point(-L / 2, W * a, H + 0.14), point(L / 2 + 0.08, W * a, H + 0.14), 0.087, 0x537975, 'brass')
      }
      for (let q of [-1, 1]) {
        let u = point(q * (L / 2 + 0.04), 0, H * 0.62)
        b.tube(u, add(u, n, 0.078 * q), 0.28, deep, 'steel', 10)
        b.ring(add(u, n, 0.084 * q), n, 0.25, 0.03, bronze, 'brass', 12)
        b.bar(add(u, n, 0.11 * q), place(u, n, 0.112 * q, 0.1, 0.12), 0.03, 0.038, 0xd9d2aa, 'unlit')
      }
      break
    }
    case 'obelisk': {
      band(H * 0.8, 0.096, 0.16, bronze)
      band(H, 0.25, 0.17, stone)
      b.tube(up(p, H), up(p, H + 0.71), 0.77, style.color, 'slate', 4, 0.028)
      for (let i = 0; i < 4; i++) {
        let a = (i * pi) / 2,
          n2 = add(v(n.x * Math.cos(a), 0, n.z * Math.cos(a)), t, Math.sin(a))
        b.box(place(p, n2, 0.56, 0, H * 0.5), n2, 0.055, 0.59, H * 0.48, 0x826d58, 'marble')
        b.box(place(p, n2, 0.597, 0, H * 0.5), n2, 0.036, 0.43, 0.65, 0xc7b995, 'rune')
      }
      break
    }
    case 'vent': {
      for (let i = 0; i < 6; i++) band(0.36 + i * 0.26, 0.125, 0.126, deep, 'steel')
      let t = up(p, H)
      b.tube(t, up(t, 0.33), 0.51, bronze, 'brass', 10, 0.32)
      b.tube(up(t, 0.33), up(t, 1.56), 0.32, style.color, 'brass', 10)
      b.tube(up(t, 1.56), up(t, 1.75), 0.43, bronze, 'brass', 10)
      break
    }
    case 'grove': {
      band(H - 0.083, 0.117, 0.12, bronze, 'marble')
      for (let i of dir) ivy(b, place(p, i, L * 0.5, 0, H + 0.075), i, 0.8, r)
      break
    }
  }
}
function scatter(b: Batch, p: V, n: V, r: RNG) {
  for (let i = 0; i < 25; i++) {
    let pt = place(p, n, r.real(0.07, 0.32), r.real(-0.61, 0.61), 0.011)
    let a = r.real(0, pi),
      dir = v(Math.sin(a), 0, Math.cos(a))
    const top = place(pt, n, r.real(0.03, 0.19), r.real(-0.16, 0.16), r.real(0.063, 0.32))
    let tri = [place(pt, dir, 0, 0.032), place(pt, dir, 0, -0.032), top]
    let tone = r.pick([0x676634, 0x93803d, 0x594b26, 0x657442])
    b.poly(tri, tone, 'stone')
    b.poly(tri.reverse(), tone, 'stone')
  }
  for (let i = 0; i < 11; i++) {
    let pt = place(p, n, r.real(0.18, 1.6), r.real(-1.25, 1.25), 0.018)
    let u = r.real(0, pi),
      d = v(Math.sin(u), 0, Math.cos(u))
    b.poly(
      [place(pt, d, -0.073), place(pt, d, 0, 0.044, 0.017), place(pt, d, 0.097), place(pt, d, 0, -0.04)],
      r.pick([0x98542d, 0x947144, 0x916038]),
      'stone',
    )
  }
}
export function details(w: World, b: Batch, lights: Fixture[]) {
  const seed = new RNG(w.g.seed + '/carving'),
    style = styles[w.g.style]
  for (let x of w.bodies) {
    let r = seed.fork(x.id),
      n = axial(x)
    if (x.owner.startsWith('craft/') && !['armoire', 'wine', 'cargo', 'effigy'].includes(x.role))
      fitting(w, b, x, r, lights)
    if (x.role === 'wall' && x.l > 2.8 && x.h >= 3.4) {
      let z = w.byId.get(x.owner)
      if (!z || z.k < 0) continue
      let c = mid(z),
        d = perp(n)
      if (dot(sub(x, c), d) < 0) d = v(-d.x, 0, -d.z)
      if (r.chance(0.72))
        ivy(
          b,
          place(x, d, x.w * 0.5 + 0.03, r.real(-1, 1) * (0.5 * x.l - 0.68), -0.05),
          d,
          x.h * r.real(0.24, 0.91),
          r,
        )
      if (r.chance(0.54)) {
        const y = x.y - x.h * 0.5
        const p = place(v(x.x, y, x.z), d, -x.w * 0.5 - 0.051)
        const k = perp(d)
        b.box(p, k, 1.36, 0.063, 2.18, 0x3e4040, 'steel')
        b.box(p, k, 1.18, 0.094, 1.95, style.color, 'cloth')
        for (let i of [-1, 1]) {
          b.box(up(p, i * 0.976), n, 1.39, 0.13, 0.078, bronze, 'brass')
          b.box(place(p, d, -0.054, i * 0.487), n, 0.022, 0.011, 1.93, 0xe6c798, 'cloth', 1.6)
          b.tube(
            place(p, d, -0.03, i * 0.69, 0.976),
            place(p, d, -0.03, i * 0.84, 0.976),
            0.049,
            0xc59354,
            'brass',
            8,
            0.009,
          )
        }
        const medallion = place(p, d, -0.061, 0, 0.12)
        b.ring(medallion, d, 0.33, 0.019, 0xcca169, 'brass', 24)
        for (const y of [-1, 1])
          for (const s of [-1, 1]) {
            const a = up(medallion, y * 0.617),
              m = add(medallion, k, s * 0.177)
            b.bar(a, m, 0.027, 0.038, 0xd3b788, 'cloth')
          }
        b.box(medallion, k, 0.063, 0.038, 0.93, 0xe3b56b, 'brass')
        b.tube(medallion, add(medallion, d, -0.03), 0.108, 0xcb9161, 'brass', 8)
      }
    }
    if (x.role === 'edge' || x.role === 'parapet') {
      let z = w.byId.get(x.owner)
      if (!z || x.l < 2.34) continue
      let d = perp(n)
      if (dot(sub(z.p, x), d) < 0) d = add(v(), d, -1)
      if (r.chance(0.52)) scatter(b, place(x, d, x.w / 2, 0, -x.h), d, r)
      if (r.chance(0.38)) ivy(b, up(add(x, d, -0.21), 0.09), add(v(), d, -1), 0.92, r)
    }
  }
  for (let z of w.zones) {
    if (z.under || z.kind === 'BRIDGE') continue
    let r = seed.fork(z.id)
    if (!w.cores.some((h) => h.to === z.id || h.from === z.id) && !w.g.loggias.some((h) => h.c === z.c)) {
      let base = mid(z, z.p.y)
      if (r.chance(0.052) || w.things.some((t) => t.zone === z.id && !['echo', 'latch'].includes(t.kind))) {
        let p = up(base, 0.014),
          R = Math.min(size(z, X), size(z, Z)) * 0.255
        for (let s of [R, R + 0.127]) b.ring(p, Y, s, 0.015, 0x71604f, 'brass', 36)
        for (let d of range(16)) {
          let rot = (d * pi) / 8,
            n = v(Math.sin(rot), 0, Math.cos(rot))
          let a = place(p, n, R - 0.24),
            c = place(p, n, d % 4 === 0 ? R * 0.41 : R - 0.43)
          b.poly(
            [c, add(a, perp(n), d % 4 === 0 ? 0.18 : 0.082), add(a, perp(n), d % 4 === 0 ? -0.18 : -0.082)],
            0x6b6759,
            'marble',
          )
        }
      }
      if (z.kind === 'INDOOR' && r.chance(0.6)) {
        const d = r.pick(dir)
        const c = place(base, d, -size(z, d) / 2 + 0.858, 0, 0.013)
        let t = perp(d),
          width = size(z, t) * 0.66
        b.box(c, t, width, 0.38, 0.017, 0x4f4a40, 'steel')
        for (let i = 0; i < width / 0.133; i++)
          b.box(add(c, t, i * 0.133 - width * 0.5), d, 0.37, 0.045, 0.029, 0x978b7e, 'brass')
      }
    }
  }
  // Pulley cables between high, already inaccessible volumes; no loose decorative ladders.
  let crowns = w.bodies.filter((b) => b.role === 'sealedRoof')
  for (let [i, a] of crowns.entries()) {
    let r = seed.fork(i)
    let next = crowns.slice(i + 1).filter((b) => xz(a, b) < 26 && xz(a, b) > 10 && Math.abs(a.y - b.y) < 4)
    if (!next.length || !r.chance(0.62)) continue
    let e = r.pick(next),
      p = up(a, 4.41),
      q = up(e, 4.67)
    let can = range(21).every((k) => {
      let pt = mix(p, q, k / 20)
      return !w.zones.some(
        (z) => z.p.y + 5 > pt.y && pt.x >= z.x0 && pt.x <= z.x1 && pt.z >= z.z0 && pt.z <= z.z1,
      )
    })
    if (!can) continue
    for (let off of [0, 0.37]) {
      let at = (i: number) => up(mix(p, q, i / 22), -Math.sin((pi * i) / 22) * (1.9 + off))
      for (let j = 0; j < 22; j++) {
        b.tube(at(j), at(j + 1), 0.033, 0x433b35, 'steel', 5)
        if (j > 4 && j < 18 && j % 2 && off > 0.1)
          b.poly([at(j), at(j + 1), up(at(j), -r.real(0.34, 0.82))], style.cloth, 'cloth')
      }
    }
  }
}
