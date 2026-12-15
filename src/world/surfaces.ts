import { Body, Mat, World } from '../core/types'
import { P, V, v, clamp, add, sub, dist, dot, cross, unit, round, up, sum, flat, mix } from '../core/math'
import { corners, axial, localT, localS, topAt, distortion } from './shape'

export type Skin = { factor: number; floor: number; style: number }
export const palette: Record<Mat, number> = {
  stone: 0x72787b,
  floor: 0xcec1a9,
  pave: 0xd3c8b2,
  roof: 0xded5bf,
  rock: 0x465463,
  mortar: 0x41484d,
  cornice: 0x907d6b,
  wood: 0x725440,
  iron: 0x41474c,
  brass: 0xae7148,
  copper: 0x387a79,
  deck: 0xc09570,
  step: 0xc2b7a7,
  cap: 0x868682,
  gate: 0x523d35,
  slate: 0x3d515f,
  beacon: 0x99eddb,
  marker: 0xff9f59,
  cage: 0x624735,
  glass: 0x489597,
  water: 0x265867,
  plinth: 0x696565,
  balustrade: 0x3d454f,
  grip: 0xe7d9c5,
}
export const styles = [
  { trim: 0xa55a3c, color: 0x184e58, cloth: 0xa4462a, wax: 0x80e4d7, name: '海铜与陶赤' },
  { trim: 0xae8152, color: 0x204746, cloth: 0x315268, wax: 0xf4b272, name: '青釉与锡金' },
  { trim: 0xa26942, color: 0x193949, cloth: 0x793734, wax: 0x85d9cb, name: '石青与铁锈' },
  { trim: 0xb18d60, color: 0x264a61, cloth: 0x9b5738, wax: 0x9fdbc7, name: '盐岩与群青' },
]
export function tint(m: Mat, style: number) {
  if (m === 'copper') return styles[style].color
  if (m === 'brass') return styles[style].trim
  return palette[m]
}
function linear(s: number) {
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
export const rgb = (c: number) => [
  linear(((c >> 16) & 255) / 255),
  linear(((c >> 8) & 255) / 255),
  linear((c & 255) / 255),
]
export const Y = (c: number[]) => dot(v(0.2126, 0.7152, 0.0722), v(c[0], c[1], c[2]))
export const sun = unit(v(-0.88, 0.52, 0.64))
export type Face = {
  p: V[]
  n: V
  b: number
  top: boolean
  walk: boolean
  mat: Mat
  indoor: boolean
  luma: number
}
export function surfaces(w: World) {
  let out: Face[] = []
  for (let [i, b] of w.bodies.entries()) {
    let a = corners(b),
      base = a.map((x) => up(x, -b.h)),
      indoor = w.byId.get(b.owner)?.kind === 'INDOOR' || b.y < 0
    function face(q: V[], mat: Mat, top = false) {
      let n = unit(cross(sub(q[1], q[0]), sub(q[2], q[0])))
      let baseY = Y(rgb(tint(mat, w.g.style)))
      let exposure = 0.74 + 0.18 * n.y + (indoor ? 0.035 : 0.32) * Math.max(0, dot(n, sun))
      out.push({ p: q, n, b: i, top, walk: top && b.walk, mat, indoor, luma: baseY * exposure })
    }
    face([a[0], a[3], a[2], a[1]], b.mat, true)
    face(base, b.walk ? 'slate' : b.mat)
    for (let j = 0; j < 4; j++) {
      let k = (j + 1) % 4
      face([a[j], a[k], base[k], base[j]], b.walk ? (b.role === 'foundation' ? 'rock' : 'stone') : b.mat)
    }
  }
  return out
}
type XY = { x: number; z: number }
function signedArea(p: XY[]) {
  let a = 0
  for (let j = 0; j < p.length; j++) {
    const b = p[(j + 1) % p.length]
    a += p[j].x * b.z - b.x * p[j].z
  }
  return a * 0.5
}
function clip(p: XY[], axis: 'x' | 'z', limit: number, sign: number) {
  const q: XY[] = []
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length],
      va = sign * a[axis] - limit,
      vb = sign * b[axis] - limit
    if (va <= 0) q.push(a)
    if (va > 0 !== vb > 0) {
      const t = va / (va - vb)
      q.push({ x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z) })
    }
  }
  return q
}
/** Exact projected symmetric difference on a body-by-body basis. Coincident
 * lift stops and a drawbridge retain their separate occupancy predicates. */
export function conservation(w: World, faces: Face[]) {
  const tops = faces.filter((p) => p.walk)
  const covered = new Map<number, Face[]>()
  let diff = 0,
    delta = 0,
    normal = 0,
    count = 0,
    duplicates = 0,
    missing = 0,
    extra = 0,
    flipped = 0
  const D = distortion(w.g)
  for (const f of tops) {
    if (!w.bodies[f.b]?.walk) {
      extra++
      diff += Math.abs(signedArea(f.p))
      continue
    }
    const list = covered.get(f.b) ?? []
    list.push(f)
    covered.set(f.b, list)
  }
  let meshError = 0,
    bound = 0,
    tessellated = 0
  for (let i = 0; i < w.bodies.length; i++) {
    const b = w.bodies[i]
    if (!b.walk) continue
    const list = covered.get(i)
    if (!list) {
      missing++
      diff += b.l * b.w
      continue
    }
    duplicates += list.length - 1
    const face = list[0]
    count++
    let q = face.p.map((p) => ({ x: localS(b, p), z: localT(b, p) })),
      area = signedArea(q)
    if (area >= 0) flipped++
    for (let p of face.p)
      delta = Math.max(
        delta,
        Math.abs(b.y + b.slope * localS(b, p) - p.y),
        Math.abs(Math.abs(localS(b, p)) - b.l * 0.5),
        Math.abs(Math.abs(localT(b, p)) - b.w * 0.5),
      )
    normal = Math.max(normal, 1 - dot(unit(v(-b.slope * b.dx, 1, -b.slope * b.dz)), face.n))
    for (let k of [-1, 1]) q = clip(clip(q, 'x', b.l * 0.5, k), 'z', b.w * 0.5, k)
    diff += Math.abs(b.l * b.w + Math.abs(area) - 2 * Math.abs(signedArea(q)))
    if (face.p.length !== 4) {
      flipped++
      continue
    }
    let mapped = 0
    for (const poly of renderQuads(face, D)) {
      const a = signedArea(poly)
      if (a >= 0) flipped++
      mapped -= a
      tessellated++
      for (let j = 0; j < 4; j++) {
        const p = poly[j],
          q = poly[(j + 1) % 4]
        const actual = mix(p, q, 0.5),
          target = D.map(mix(D.inverse(p), D.inverse(q), 0.5))
        bound = Math.max(bound, dist(actual, target))
      }
    }
    meshError = Math.max(meshError, Math.abs(mapped - b.l * b.w))
  }
  return {
    logical: w.bodies.filter((b) => b.walk).length,
    visual: tops.length,
    count,
    missing,
    extra,
    flipped,
    duplicates,
    tessellated,
    areaError: round(diff, 8),
    warpedAreaError: round(meshError, 8),
    maxEdgeMidpointError: round(bound, 8),
    maxCornerError: round(delta, 8),
    maxNormalError: round(normal, 8),
    ok:
      count === tops.length &&
      !missing &&
      !duplicates &&
      !extra &&
      !flipped &&
      diff < 1e-5 &&
      delta < 1e-5 &&
      normal < 1e-5 &&
      meshError < 1e-5 &&
      bound < 0.002,
  }
}
/** Interpolate all long faces before applying the shear. The same subdivision
 * is consumed by the reference rasterizer and the L1 triangle builder. */
export function renderQuads(f: Face, D: ReturnType<typeof distortion>) {
  const [a, b, c, d] = f.p,
    k = D.axis ? 'z' : 'x'
  // Every axis-aligned edge intersects the same absolute knots. This also
  // holds at T-junctions where two separate meshes have different spans.
  function knots(from: number, to: number) {
    let u = [0, 1],
      length = to - from
    if (Math.abs(length) < 1e-8) return u
    for (let i = 0; i < D.gradient.length; i++) {
      if (!D.gradient[i] || D.grid[i + 1] <= Math.min(from, to) || D.grid[i] >= Math.max(from, to)) continue
      const step = D.grid[i + 1] - D.grid[i],
        n = Math.ceil(step / 0.61)
      for (let j = 0; j <= n; j++) {
        const s = (D.grid[i] + (step * j) / n - from) / length
        if (s > 1e-8 && s < 1 - 1e-8) u.push(s)
      }
    }
    return u.sort((a, b) => a - b).filter((v, i) => !i || v - u[i - 1] > 1e-8)
  }
  const x = knots(a[k], b[k]),
    y = knots(a[k], d[k])
  const fn = (i: number, j: number) => D.map(mix(mix(a, b, x[i]), mix(d, c, x[i]), y[j]))
  const out: V[][] = []
  for (let i = 0; i < x.length - 1; i++)
    for (let j = 0; j < y.length - 1; j++) out.push([fn(i, j), fn(i + 1, j), fn(i + 1, j + 1), fn(i, j + 1)])
  return out
}
