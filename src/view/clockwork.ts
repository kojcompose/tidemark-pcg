import { add, clamp, dir, dist, flat, mix, perp, pi, place, range, sub, tau, up, v, V } from '../core/math'
import { Batch, Y } from './batch'
import type { Interact, World } from '../core/types'

const steel = 0x353f40,
  copper = 0x926149,
  brass = 0xc89a63,
  ebony = 0x342f29,
  russet = 0x723927,
  sea = 0x426661
const compass = (p: V, n: V, r: number, t: number, z = 0) => place(p, n, z, Math.sin(t) * r, Math.cos(t) * r)
function rod(
  b: Batch,
  a: V,
  z: V,
  t: number,
  col: number,
  mat: 'steel' | 'brass' | 'plank' | 'corrosion' = 'steel',
) {
  b.tube(a, z, t, col, mat, 8)
}
function cap(
  b: Batch,
  p: V,
  n: V,
  l: number,
  r: number,
  col: number,
  mat: 'steel' | 'brass' | 'lamp' | 'corrosion' | 'marble' = 'steel',
  sides = 18,
) {
  b.tube(p, add(p, n, l), r, col, mat, sides)
}
function boss(b: Batch, p: V, n: V, scale = 1) {
  cap(b, p, n, 0.012 * scale, 0.036 * scale, 0x6a5b45, 'brass', 10)
  cap(b, add(p, n, 0.012 * scale), n, 0.029 * scale, 0.023 * scale, 0x97866a, 'steel', 6)
}
export function plinth(b: Batch, w: World, t: Interact) {
  const metal = t.kind === 'bridge' || t.kind === 'pump'
  const body = w.bodies.find((a) => a.pick === t.id)
  if (!body) return
  const base = t.p,
    h = body.h,
    l = body.l * 0.5
  if (t.kind === 'beacon' || t.kind === 'echo') return
  const finish = metal ? 'steel' : 'marble'
  // Corner stiles, foot and a recessed, riveted inset on each face. The
  // engaged dial, crank and shaft all use the same local facing as the trigger.
  for (const d of dir) {
    const q = (x: number, y: number, z = 0.009) => place(base, d, l + z, x, y)
    for (const side of [-1, 1]) {
      const a = q(side * (l - 0.065), 0.5 * h)
      b.box(a, d, 0.045, 0.062, h - 0.16, metal ? copper : 0xbaa781, metal ? 'corrosion' : 'marble')
      for (let y of [0.19, h - 0.206]) boss(b, q(side * (l - 0.065), y, 0.032), d, 0.76)
    }
    b.box(q(0, h * 0.5), perp(d), 2 * l - 0.206, 0.033, h - 0.367, metal ? 0x314c4a : 0x76674f, finish)
    for (let j = -1; j <= 1; j++) {
      if (metal) b.box(q(j * 0.078, h * 0.46, 0.032), perp(d), 0.033, 0.022, 0.416, 0x9b8063, 'corrosion')
      else b.bar(q(j * 0.121, 0.238, 0.03), q(-j * 0.121, 0.88, 0.03), 0.026, 0.036, brass, 'brass')
    }
    for (let y of [0.109, h - 0.114]) b.box(q(0, y), d, 0.092, 2 * l + 0.09, 0.05, 0x6f716a, finish)
  }
  for (let y of [0.019, h + 0.021])
    b.box(up(base, y), dir[0], body.l + 0.161, body.w + 0.161, 0.074, 0x70665d, finish)
  if (!metal) return
  const p = t.p,
    n = t.face,
    radial = Math.min(0.522, l / Math.max(Math.abs(n.x), Math.abs(n.z)))
  const pump = t.kind === 'pump'
  for (const sign of [-1, 1]) {
    const a = place(p, n, -0.183, sign * 0.195, h + 0.008),
      c = place(p, n, -0.158, sign * 0.087, h + 0.586)
    b.tube(a, c, 0.083, steel, 'steel', 10, 0.062)
    b.tube(up(a, 0.015), up(a, 0.083), 0.114, brass, 'brass', 10, 0.092)
    boss(b, add(a, n, 0.14), Y)
    const valve = place(p, n, 0.006, sign * 0.3, h + 0.023)
    b.tube(valve, up(valve, 0.11), 0.05, steel, 'steel', 8)
    cap(b, up(valve, 0.104), Y, 0.025, 0.062, copper, 'brass', 8)
  }
  const shaft = place(p, n, -0.282, 0, h + 0.608)
  cap(b, shaft, n, 0.39, 0.133, sea, 'corrosion')
  for (const z of [-0.041, 0.013, 0.224, 0.328]) {
    cap(b, add(shaft, n, z), n, 0.038, 0.166, copper, 'brass')
  }
  const face = place(p, n, Math.max(radial, 0.48) + 0.017, -0.112, h * 0.637)
  cap(b, add(face, n, -0.223), n, 0.289, 0.208, steel, 'steel', 28)
  cap(b, add(face, n, 0.067), n, 0.022, 0.2, brass, 'brass', 28)
  cap(b, add(face, n, 0.09), n, 0.009, 0.17, 0xf4e9ca, 'marble', 28)
  const dial = add(face, n, 0.103)
  for (let j = -8; j <= 8; j++) {
    const t = j * 0.272
    rod(
      b,
      compass(dial, n, j % 4 ? 0.121 : 0.1, t),
      compass(dial, n, 0.146, t),
      j % 4 ? 0.0036 : 0.0062,
      j > 5 ? russet : ebony,
    )
  }
  b.ring(dial, n, 0.164, 0.011, copper, 'brass', 32)
  cap(b, dial, n, 0.022, 0.029, copper, 'brass', 12)
  for (const sign of [-1, 1]) {
    const a = place(p, n, radial - 0.036, sign * 0.157, 0.202)
    cap(b, a, Y, 0.243, 0.023, brass, 'brass', 9)
    cap(b, up(a, 0.199), Y, 0.046, 0.044, sea, 'corrosion', 10)
  }
  const socket = place(p, n, radial - 0.06, 0, 0.31)
  cap(b, socket, n, 0.118, 0.071, steel, 'steel', 12)
  cap(b, add(socket, n, 0.119), n, 0.013, 0.048, pump ? 0xa5e6ec : 0xffcd81, 'lamp', 12)
  return { dial: add(dial, n, 0.012), center: place(p, n, 0.135, 0, h + 0.608) }
}
export function control(t: Interact, glow: number) {
  const wheel = new Batch(),
    needle = new Batch(),
    n = t.face,
    pump = t.kind === 'pump'
  const z = v(),
    r = pump ? 0.444 : 0.401,
    count = pump ? 6 : 8
  const q = (x: number, a: number, f = 0) => compass(z, n, x, a, f)
  // A flanged handwheel for the drain. The hoist has a timber capstan
  // with turned handgrips. Only these two assemblies rotate.
  wheel.ring(z, n, r, pump ? 0.051 : 0.044, pump ? sea : 0x594836, pump ? 'corrosion' : 'plank', 40)
  for (const side of [-1, 1]) wheel.ring(add(z, n, side * 0.035), n, r + 0.007, 0.014, brass, 'brass', 40)
  wheel.ring(add(z, n, -0.037), n, 0.201, 0.015, pump ? brass : copper, 'brass', 28)
  for (let j = 0; j < count; j++) {
    const a = (tau * j) / count
    const reach = pump ? 0.375 : 0.57
    const b = q(0.21, a + 0.186 * Number(pump), -0.009),
      start = q(0.085, a, -0.021),
      outer = q(r, a)
    wheel.tube(start, b, 0.036, steel, 'steel', 8, 0.026)
    wheel.tube(b, outer, 0.026, pump ? sea : 0xaa845e, pump ? 'corrosion' : 'plank', 8, 0.035)
    cap(wheel, q(r, a, -0.05), n, 0.097, 0.058, copper, 'brass', 8)
    boss(wheel, q(r, a, 0.05), n, 0.72)
    if (!pump) {
      wheel.tube(q(r + 0.031, a), q(reach - 0.05, a), 0.029, 0x956d49, 'plank', 10, 0.04)
      wheel.tube(q(reach - 0.05, a), q(reach, a), 0.041, 0x96724c, 'plank', 10, 0.025)
      wheel.tube(q(reach, a), q(reach + 0.02, a), 0.029, brass, 'brass', 10, 0.006)
    } else if (j % 3 === 0) {
      cap(wheel, q(r, a, 0.072), n, 0.111, 0.028, 0x82614a, 'corrosion', 10)
      cap(wheel, q(r, a, 0.17), n, 0.021, 0.035, copper, 'brass', 10)
    }
  }
  cap(wheel, add(z, n, -0.087), n, 0.143, 0.148, steel, 'steel', 20)
  cap(wheel, add(z, n, 0.052), n, 0.026, 0.128, copper, 'brass', 22)
  cap(wheel, add(z, n, 0.078), n, 0.054, 0.088, pump ? sea : steel, 'corrosion', 8)
  cap(wheel, add(z, n, 0.129), n, 0.032, 0.052, brass, 'brass', 6)
  wheel.ring(add(z, n, 0.135), n, 0.071, 0.006, glow, 'lamp', 24)
  for (let j = 0; j < 6; j++) boss(wheel, q(0.111, (j * pi) / 3, 0.079), n, 0.41)
  needle.tube(up(z, -0.03), up(z, 0.127), 0.012, 0x942a1e, 'steel', 6, 0.003)
  return { wheel, needle }
}

/** Hydraulic sight glass bound to the water state. The drain grille and
 * socket share their centre lines with the two ends of the L0 conduit. */
export function pipework(b: Batch, t: Interact) {
  const [source, bottom] = t.route,
    d = t.face
  if (!source || !bottom) return
  const hot = t.kind === 'pump'
  const mount = add(source, d, -0.467)
  rod(b, mount, source, 0.053, copper, 'corrosion')
  for (const a of [-0.05, -0.128]) {
    const q = add(source, d, a)
    cap(b, q, d, 0.037, 0.081, brass, 'brass', 10)
  }
  const upstand = up(bottom, 0.115)
  b.tube(bottom, up(source, 0.025), 0.044, hot ? 0x527578 : steel, 'corrosion', 18)
  for (const q of [bottom, upstand, up(source, -0.068), source]) {
    b.tube(up(q, -0.032), up(q, 0.032), 0.069, copper, 'brass', 12)
    b.ring(up(q, 0.012), Y, 0.07, 0.006, brass, 'brass')
  }
  const dial = add(upstand, d, 0.05)
  for (let j = 1; j < 13; j++) {
    const u = up(dial, j * 0.045)
    rod(b, place(u, d, 0, -0.026), place(u, d, 0, -0.035 - (j % 3 ? 0 : 0.014)), 0.004, brass)
  }
  if (hot) {
    const drain = t.route.at(-1)!
    b.ring(drain, Y, 0.356, 0.021, 0x757869, 'steel', 24)
    for (let i = -4; i <= 4; i++) {
      const r = Math.sqrt(0.356 ** 2 - (i * 0.073) ** 2)
      b.bar(place(drain, d, i * 0.073, -r), place(drain, d, i * 0.073, r), 0.026, 0.022, 0x444d48, 'steel')
    }
    const float = new Batch()
    float.tube(v(), up(v(), 0.57), 0.014, 0xb7e1e8, 'lamp', 8)
    return { glass: float, at: dial }
  }
}
