import {
  RNG,
  V,
  add,
  dot,
  clamp,
  dir,
  flat,
  perp,
  pi,
  place,
  range,
  sub,
  tau,
  up,
  v,
  xz,
  unit,
  mix,
  P,
} from '../core/math'
import { World, Zone, Aperture } from '../core/types'
import { axial, mid, size, distBox, Spatial } from '../world/shape'
import { next } from '../genome/grammar'
import { Batch, X, Y, Z } from './batch'
import { styles } from '../world/surfaces'

const bronze = 0x9a7450,
  stone = 0x827461,
  salt = 0xb6a589,
  deep = 0x273236
export function panel(b: Batch, p: V, n: V, W: number, H: number, rose: boolean, frame = true, scene = 0) {
  const q = (a: number, y: number, depth = 0) => place(p, n, depth, a * W * 0.5, H * y * 0.5)
  const lo = rose ? 0 : (scene % 2) * 0.5 + 0.002,
    hi = rose ? 1 : lo + 0.496
  const upper = rose ? 1 : 1 - Math.floor(scene / 2) * 0.5 - 0.002,
    lower = rose ? 0 : upper - 0.496
  b.poly([q(1, -1), q(-1, -1), q(-1, 1), q(1, 1)], 0xffecd6, rose ? 'glasswork' : 'mosaic', rose ? 1.3 : 0.91, [
    hi,
    lower,
    lo,
    lower,
    lo,
    upper,
    hi,
    upper,
  ])
  if (!frame) return
  for (let sign of [-1, 1]) {
    b.box(q(sign, 0), n, 0.094, 0.11, H + 0.12, salt, 'marble')
    b.box(q(0, sign), n, 0.136, W + 0.21, 0.13, stone, 'marble')
    b.box(q(0.968 * sign, 0, 0.04), n, 0.024, 0.034, H, bronze, 'brass')
  }
}
function shrine(b: Batch, p: V, n: V, W: number, H: number, r: RNG) {
  const q = (s: number, y: number, d = 0) => place(p, n, d, s, y)
  // A blind lancet with a double archivolt, patinated shutters and a transom.
  b.box(q(0, H * 0.36), n, 0.055, W, H * 0.73, deep, 'steel')
  for (let k of [-0.32, 0, 0.32])
    b.box(
      q(k * W, 0.36 * H, 0.035),
      n,
      0.019,
      0.163 * W,
      H * 0.66,
      r.pick([0x36434a, 0x5a5148, 0x513f37]),
      'glasswork',
    )
  for (let k of [-1, 1]) {
    b.tube(q(k * W * 0.54, 0, 0.04), q(k * W * 0.54, H * 0.7, 0.04), 0.081, stone, 'marble', 6)
    for (let y of [0.081, H * 0.69]) b.box(q(k * W * 0.54, y, 0.047), n, 0.29, 0.223, 0.154, salt, 'marble')
  }
  for (let i = 0; i < 2; i++) {
    let rad = W * (0.52 - i * 0.084)
    for (let j = 0; j < 12; j++) {
      const s = (j * pi) / 12,
        u = ((j + 1) * pi) / 12
      const arc = (a: number, dr: number) =>
        q((rad + dr) * Math.cos(a), H * 0.698 + (0.29 * H + dr - i * 0.083) * Math.sin(a), 0.11)
      b.poly(
        [arc(s, 0.069), arc(s, -0.016), arc(u, -0.016), arc(u, 0.069)],
        i ? bronze : j % 2 ? stone : salt,
        i ? 'brass' : 'marble',
      )
    }
  }
  b.box(q(0, 0, 0.04), n, 0.34, W + 0.36, 0.112, salt, 'marble')
}
export function cornerSpire(b: Batch, p: V, R: number, H: number, r: RNG) {
  const tile = r.pick([0x44616b, 0x3c5059, 0x2b454a]),
    cap = up(p, H * 0.58)
  b.tube(p, cap, R, 0x8f8980, 'ashlar', 8, R * 0.91)
  for (let y of [0.048, 0.29, 0.51, 0.564]) {
    b.tube(up(p, H * y), up(p, H * y + 0.127), R * 1.14, y === 0.51 ? stone : salt, 'marble', 8)
  }
  for (let n of dir) {
    let a = place(p, n, R * 0.92, 0, H * 0.41)
    b.box(a, n, 0.081, R * 0.36, H * 0.18, 0x151f23, 'steel')
    b.box(up(a, -H * 0.094), n, 0.22, R * 0.72, 0.12, salt, 'marble')
  }
  b.tube(cap, up(cap, H * 0.049), R * 1.4, tile, 'slate', 8, R * 0.897)
  b.tube(up(cap, H * 0.049), up(p, H * 0.98), R * 0.93, tile, 'slate', 8, 0.046)
  for (let d of dir) {
    const a = add(up(cap, H * 0.049), d, R * 0.92)
    b.tube(a, up(p, H * 0.98), 0.031, bronze, 'brass', 4, 0.016, false)
  }
  b.tube(up(p, H * 0.96), up(p, H + 0.58), 0.051, bronze, 'brass', 7, 0.026)
  b.tube(up(p, H - 0.078), up(p, H + 0.15), 0.132, 0xd8b481, 'brass', 8, 0.047)
}
export function buttress(b: Batch, z: Zone, r: RNG, h: number, tower: boolean) {
  const p = mid(z, z.top * P.half)
  const X = z.x1 - z.x0,
    Z = z.z1 - z.z0
  if (tower) {
    // This steep skirt seats the bell tower on top of the sealed storey.
    for (let d of dir) {
      const side = size(z, d) * 0.5,
        edge = size(z, perp(d)) * 0.5
      b.poly(
        [
          place(p, d, side + 0.13, edge + 0.13, 2.57),
          place(p, d, side + 0.13, -edge - 0.13, 2.57),
          place(p, d, side * 0.43, -edge * 0.43, 4.91),
          place(p, d, side * 0.43, edge * 0.43, 4.91),
        ],
        0x304952,
        'slate',
      )
    }
  }
  const high = tower ? r.real(0.64, 0.83) : r.real(0.43, 0.66)
  for (let i of [-1, 1])
    for (let j of [-1, 1]) {
      if (!tower && i !== j && r.chance(0.56)) continue
      const q = v(p.x + i * (X / 2 - 0.265), p.y + 1.04, p.z + j * (Z / 2 - 0.265))
      const R = r.real(0.48, 0.72)
      cornerSpire(b, q, R, (h + 3) * high * r.real(0.69, 1), r)
    }
  for (const n of dir) {
    let W = size(z, perp(n)),
      D = size(z, n)
    let front = place(p, n, D / 2 + 0.014)
    const k = Math.max(2, Math.floor((W - 2.48) / 1.64))
    for (let i = 0; i < k; i++) {
      const a = place(front, n, 0, ((i + 0.5 - k * 0.5) * (W - 1.53)) / k, 0.18)
      shrine(b, a, n, Math.min(0.917, (W - 1.74) / k - 0.43), 2.14, r)
    }
    for (let y of [0, 0.21, 2.49, 2.69])
      b.box(up(front, y), n, 0.57, W + 0.23, 0.143, y === 0.21 ? deep : salt, 'marble')
    for (let i = 0; i < k * 2; i++) {
      const a = place(front, n, 0.23, W * ((i + 0.5) / (2 * k) - 0.5), 0.006)
      b.box(a, n, 0.22, 0.24, 0.39, stone, 'marble')
    }
  }
}
export function pediment(b: Batch, p: V, n: V, width: number, height: number, r: RNG) {
  const rad = Math.min(width * 0.196, height * 0.349)
  const q = place(p, n, 0.064, 0, height * 0.364)
  panel(b, q, n, rad * 1.5, rad * 1.5, true, false)
  b.ring(add(q, n, 0.042), n, rad * 0.76, 0.068, bronze, 'brass', 26)
  b.ring(q, n, rad * 0.862, 0.142, salt, 'marble', 24)
  for (let i = 0; i < 18; i++) {
    const a = (i * pi) / 9
    const e = place(q, n, 0.086, Math.cos(a) * rad * 0.895, Math.sin(a) * rad * 0.895)
    b.tube(e, add(e, n, 0.089), 0.084, 0x87724c, 'brass', 5, 0.039)
  }
  for (let s of [-1, 1])
    for (let k = 0; k < 5; k++) {
      let u = (k + 0.5) / 5
      b.box(
        place(p, n, 0.12, s * width * 0.48 * (1 - u), height * u + 0.14),
        n,
        0.27,
        0.155,
        0.52,
        salt,
        'marble',
      )
    }
}
function shutter(b: Batch, o: Aperture, r: RNG, W: number) {
  const n = o.n
  const tone = r.pick([0x77513b, 0x4d625d, 0x4f6160, 0x523b32])
  for (let k of [-1, 1]) {
    if (r.chance(0.24)) continue
    const q = (x: number, y: number, s: number) => place(o.p, n, s, k * (o.w / 2 + 0.25 + W * 0.5 + x), y)
    b.box(q(0, o.h * 0.5, 0.058), n, 0.09, W, o.h, tone, 'plank')
    for (let y of [0.16, o.h - 0.16]) {
      b.box(q(0, y, 0.117), n, 0.043, W + 0.08, 0.082, deep, 'steel')
      b.box(q(-0.5 * W - 0.081, y, 0.117), n, 0.128, 0.087, 0.27, bronze, 'brass')
    }
    for (let j of [-1, 1]) b.box(q(W * 0.418 * j, o.h * 0.5, 0.139), n, 0.063, 0.077, o.h, stone, 'plank')
    const count = Math.floor((o.h - 0.5) / 0.194)
    for (let j = 0; j < count; j++)
      b.box(q(0, 0.39 + j * 0.19, 0.118), n, 0.044, W * 0.696, 0.133, tone, 'plank', 0.92)
  }
}
export function ornaments(w: World, b: Batch) {
  const seed = new RNG('tracery/' + w.g.seed)
  const exterior = (z: Zone, i: number) =>
    w.byId.get(next(w.g, z.c, i) + '@' + z.k)?.kind !== 'INDOOR' && z.k >= 0
  for (const o of w.holes) {
    const z = w.byId.get(o.owner)
    if (!z || z.kind !== 'INDOOR' || o.kind !== 'window' || !exterior(z, o.axis)) continue
    const r = seed.fork(o.id)
    const W = size(z, perp(o.n)),
      off = Math.abs(dot(sub(o.p, mid(z)), perp(o.n)))
    const available = (W - o.w) * 0.5 - off - 0.86
    if (available > 0.54 && r.chance(0.58)) shutter(b, o, r, Math.min(0.99, available))
    if (o.h >= 2 && o.w > 2.31) {
      for (let k of [-1, 1]) {
        let q = place(o.p, o.n, 0.106, o.w * 0.345 * k, -0.231)
        b.box(q, o.n, 0.45, 0.22, 0.31, salt, 'marble')
        b.box(up(q, -0.19), o.n, 0.21, 0.16, 0.15, stone, 'marble')
      }
    }
  }
  for (const z of w.zones) {
    if (z.under || z.kind !== 'INDOOR') continue
    const r = seed.fork(z.id),
      h = (z.top - z.k) * P.half - P.thick
    const p = mid(z, z.p.y)
    let chapter = r.fork('enamel').int(0, 3)
    const core = w.cores.some((c) => c.from === z.id || c.to === z.id)
    if (!core && h > 3.9 && !w.g.loggias.some((g) => g.c === z.c)) {
      // Arch ribs stay above the tallest jump envelope, well inside the room.
      const n = r.pick(dir),
        W = size(z, perp(n)),
        D = size(z, n)
      if (r.chance(0.62)) {
        for (let x of [-0.32, 0.32]) {
          const pt = (t: number) =>
            place(p, n, D * x, (W * 0.5 - 0.46) * Math.cos(t), h - 1.73 + 1.52 * Math.sin(t))
          for (let i = 0; i < 14; i++) {
            const q = pt((i * pi) / 14),
              a = pt(((i + 1) * pi) / 14)
            b.bar(q, a, 0.261, 0.246, i % 2 ? salt : stone, 'marble')
            b.bar(up(q, -0.133), up(a, -0.133), 0.19, 0.066, deep, 'marble')
          }
        }
      }
    }
    for (const [i, n] of dir.entries()) {
      const L = size(z, n),
        W = size(z, perp(n))
      const front = place(p, n, L / 2 + 0.012)
      const o = w.holes.find((o) => o.owner === z.id && o.axis === i)
      const outside = exterior(z, i)
      if (outside) {
        const count = Math.floor(W / 0.714)
        b.box(place(front, n, 0.008, 0, h - 0.164), n, 0.366, W, 0.093, salt, 'marble')
        for (let u = 0; u < count; u++)
          b.box(
            place(front, n, 0.046, ((u + 0.5 - count * 0.5) * W) / count, h - 0.036),
            n,
            0.322,
            0.225,
            0.317,
            stone,
            'marble',
          )
        if (h > 3.79)
          for (let k of [-1, 1]) {
            const a = place(front, n, 0.093, (W / 2 - 0.409) * k)
            b.tube(a, up(a, h - 0.172), 0.132, 0xc1ad93, 'marble', 8)
            for (let y of [0.52, h - 0.516])
              b.tube(up(a, y - 0.118), up(a, y + 0.058), 0.208, 0x91806c, 'marble', 8)
          }
      }
      if (!o || o.kind === 'open' || h < 3.66) continue
      const midOff = dot(sub(o.p, front), perp(n))
      for (let k of [-1, 1]) {
        const start = o.w * 0.5 + midOff * k + 0.33,
          f = W / 2 - 0.88,
          span = f - start
        if (span < 1.53) continue
        const q = place(front, n, -0.343, k * (start + f) * 0.5, 2.229)
        if (span > 2.56 && r.chance(0.34)) {
          panel(b, q, add(v(), n, -1), Math.min(4.5, span * 0.92), r.real(1.68, 2.36), false, true, chapter)
          chapter = (chapter + 1) % 4
        }
        if (!outside || h < 4.15) continue
        let a = place(front, n, 0.026, k * (start + f) * 0.5, 0.194)
        if (o.kind !== 'window' && span >= 2.15 && r.chance(0.64)) {
          shrine(b, up(a, 1.16), n, 0.85, 2.39, r)
        } else if (span > 2.85 && r.chance(0.58)) {
          // Copper downpipe on the façade with wall clips and a gooseneck.
          const u = place(a, n, 0.141, k * (span * 0.5 - 0.32))
          b.tube(u, up(u, h - 0.3), 0.079, 0x3e6963, 'brass', 9)
          for (let y = 0.27; y < h - 0.41; y += 0.98)
            b.tube(up(u, y), up(u, y + 0.068), 0.112, bronze, 'corrosion', 9)
          b.tube(up(u, h - 0.56), up(u, h - 0.23), 0.073, 0x795643, 'corrosion', 8, 0.18)
        }
      }
    }
  }
}
