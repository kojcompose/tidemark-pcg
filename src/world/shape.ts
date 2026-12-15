import { sin, norm2 } from '../core/math'
import { add, clamp, dir, dot, eps, flat, half, mix, perp, place, sub, up, v, V, xz } from '../core/math'
import { Body, Bounds, CellMesh, Flags, Genome, Mat, Slot, Volume, Zone, live, sid } from '../core/types'
export const emptyMesh = (): CellMesh => ({
  bodies: [],
  zones: [],
  reservations: [],
  water: [],
  cores: [],
  holes: [],
  edges: [],
  issues: [],
  triggers: [],
})
export function bounds(g: Genome, c: number): Bounds {
  let i = c % g.nx,
    j = Math.floor(c / g.nx)
  return { x0: g.x[i], x1: g.x[i + 1], z0: g.z[j], z1: g.z[j + 1] }
}
export const mid = (b: Bounds, y = 0) => v((b.x0 + b.x1) / 2, y, (b.z0 + b.z1) / 2)
export const size = (b: Bounds, n: V) => Math.abs(n.x) * (b.x1 - b.x0) + Math.abs(n.z) * (b.z1 - b.z0)
export const overlaps = (a: Bounds, b: Bounds, pad = 0) =>
  a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.z0 < b.z1 + pad && a.z1 > b.z0 - pad
export const inside = (a: Bounds, p: V, pad = 0) =>
  p.x >= a.x0 + pad && p.x <= a.x1 - pad && p.z >= a.z0 + pad && p.z <= a.z1 - pad
export function xyRect(p: V, n: V, l: number, w: number) {
  let a = (Math.abs(n.x) * l + Math.abs(n.z) * w) * 0.5,
    b = (Math.abs(n.z) * l + Math.abs(n.x) * w) * 0.5
  return { x0: p.x - a, x1: p.x + a, z0: p.z - b, z1: p.z + b }
}
export function cut(box: Bounds, h: Bounds) {
  if (!overlaps(box, h)) return [box]
  let { x0, x1, z0, z1 } = box,
    X0 = Math.max(h.x0, x0),
    X1 = Math.min(h.x1, x1)
  return [
    { x0, x1: X0, z0, z1 },
    { x0: X1, x1, z0, z1 },
    { x0: X0, x1: X1, z0, z1: h.z0 },
    { x0: X0, x1: X1, z0: h.z1, z1 },
  ].filter((a) => a.x1 > a.x0 + eps && a.z1 > a.z0 + eps)
}
export function adjusted(g: Genome, c: number, shrink: Record<number, number> | undefined) {
  let b = bounds(g, c)
  if (shrink) {
    b.x1 -= shrink[0] || 0
    b.z1 -= shrink[1] || 0
    b.x0 += shrink[2] || 0
    b.z0 += shrink[3] || 0
  }
  return b
}
export function bodyAt(
  owner: string,
  id: string,
  p: V,
  n: V,
  l: number,
  w: number,
  h: number,
  mat: Mat,
  role: string,
  walk = false,
  slope = 0,
): Body {
  return {
    ...xyRect(p, n, l, w),
    ...p,
    id,
    owner,
    dx: n.x,
    dz: n.z,
    l,
    w,
    h,
    mat,
    role,
    slope,
    walk,
    need: 0,
    hide: 0,
  }
}
export class Builder {
  constructor(
    public mesh: CellMesh,
    public owner: string,
  ) {}
  box(p: V, n: V, l: number, w: number, h: number, mat: Mat, role: string, walk = false, slope = 0) {
    const b = bodyAt(
      this.owner,
      this.owner + '#' + this.mesh.bodies.length,
      p,
      n,
      l,
      w,
      h,
      mat,
      role,
      walk,
      slope,
    )
    if (![p.x, p.y, p.z, l, w, h].every(Number.isFinite) || l <= eps || w <= eps || h <= eps) {
      this.mesh.issues.push({ id: b.id, value: 1, code: 'DEGENERATE', at: p })
      return b
    }
    this.mesh.bodies.push(b)
    return b
  }
  slab(a: Bounds, y: number, t: number, m: Mat, role: string, walk = true) {
    return this.box(mid(a, y), dir[0], a.x1 - a.x0, a.z1 - a.z0, t, m, role, walk)
  }
  wall(a: V, b: V, w: number, h: number, m: Mat, role: string) {
    let l = xz(a, b)
    return this.box(up(mix(a, b, 0.5), h), flat(sub(b, a)), l, w, h, m, role, false, (b.y - a.y) / (l || 1))
  }
}
export const axial = (b: Body) => v(b.dx, 0, b.dz)
export const localS = (b: Body, p: V) => (p.x - b.x) * b.dx + (p.z - b.z) * b.dz
export const localT = (b: Body, p: V) => (p.z - b.z) * b.dx - (p.x - b.x) * b.dz
export function distBox(b: Body, p: V) {
  let s = Math.max(0, Math.abs(localS(b, p)) - b.l * 0.5),
    t = Math.max(0, Math.abs(localT(b, p)) - b.w * 0.5)
  return norm2(s, t)
}
export const topAt = (b: Body, p: V) => b.y + b.slope * clamp(localS(b, p), -b.l / 2, b.l / 2)
export function corners(b: Body) {
  const n = axial(b)
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => place(b, n, (i * b.l) / 2, (j * b.w) / 2, (b.slope * i * b.l) / 2))
}
export function rayBody(o: V, d: V, b: Body, limit: number) {
  const s = localS(b, o),
    t = localT(b, o),
    a = d.x * b.dx + d.z * b.dz,
    c = d.z * b.dx - d.x * b.dz
  let lo = 0,
    hi = limit
  for (let i = 0; i < 3; i++) {
    let x = i === 0 ? s : i === 1 ? t : o.y - b.y + b.h * 0.5 - b.slope * s,
      dx = i === 0 ? a : i === 1 ? c : d.y - b.slope * a
    let r = (i === 0 ? b.l : i === 1 ? b.w : b.h) * 0.5
    if (Math.abs(dx) < 1e-9) {
      if (Math.abs(x) > r) return Infinity
      continue
    }
    let x1 = (-r - x) / dx,
      x2 = (r - x) / dx
    if (x1 > x2) {
      let tmp = x1
      x1 = x2
      x2 = tmp
    }
    if (x1 > lo) lo = x1
    if (x2 < hi) hi = x2
    if (hi < lo) return Infinity
  }
  return lo
}
export class Spatial {
  buckets = new Map<number, Body[]>()
  constructor(
    public bodies: Body[],
    public cell = 3.5,
  ) {
    for (let b of bodies) {
      for (let i = Math.floor((b.x0 - eps) / cell); i <= Math.floor((b.x1 + eps) / cell); i++)
        for (let j = Math.floor((b.z0 - eps) / cell); j <= Math.floor((b.z1 + eps) / cell); j++) {
          let key = i + j * 65536,
            arr = this.buckets.get(key)
          if (arr) arr.push(b)
          else this.buckets.set(key, [b])
        }
    }
  }
  at(p: V): Body[] {
    return this.buckets.get(Math.floor(p.x / this.cell) + 65536 * Math.floor(p.z / this.cell)) ?? []
  }
  around(p: V, r: number) {
    const x0 = Math.floor((p.x - r) / this.cell),
      x1 = Math.floor((p.x + r) / this.cell),
      z0 = Math.floor((p.z - r) / this.cell),
      z1 = Math.floor((p.z + r) / this.cell)
    if (x0 === x1 && z0 === z1) return this.buckets.get(x0 + 65536 * z0) ?? []
    let out = new Set<Body>()
    for (let i = x0; i <= x1; i++)
      for (let j = z0; j <= z1; j++) for (let b of this.buckets.get(i + 65536 * j) ?? []) out.add(b)
    return [...out]
  }
}
/** Smooth invertible regional shear. A whole grid row occupied by a core or an
 * edge with a metric-sensitive manoeuvre remains rigid. */
export function distortion(g: Genome) {
  let locked = new Set([
    ...g.cores.map((h) => h.c),
    g.bridge.a,
    g.bridge.b,
    g.bridge.shaft,
    ...g.links.filter((l) => ['drop', 'gap', 'climb'].includes(l.type)).flatMap((l) => [l.a.c, l.b.c]),
  ])
  function build(axis: number) {
    let grid = axis ? g.z : g.x,
      blocked = new Set([...locked].map((c) => (axis ? Math.floor(c / g.nx) : c % g.nx)))
    let cumulative = [0],
      gradient: number[] = []
    for (let i = 0; i < grid.length - 1; i++) {
      let s = blocked.has(i) ? 0 : g.warp * (i & 1 ? 1 : -1)
      gradient.push(s)
      cumulative.push(cumulative[i] + (grid[i + 1] - grid[i]) * s * 0.5)
    }
    return { grid, cumulative, gradient, active: gradient.filter((x) => x !== 0).length, axis }
  }
  let a = build(0),
    b = build(1),
    { grid, cumulative, gradient, axis } = a.active > b.active ? a : b
  function delta(p: V) {
    let t = axis ? p.z : p.x
    if (t <= 0) return 0
    let i = 0
    while (i < grid.length - 1 && t >= grid[i + 1]) i++
    if (i === gradient.length || gradient[i] === 0) return cumulative[i]
    let l = grid[i + 1] - grid[i],
      u = (t - grid[i]) / l
    return cumulative[i] + l * gradient[i] * 0.5 * (u - sin(2 * Math.PI * u) / (2 * Math.PI))
  }
  function map(p: V, s = 1) {
    let f = delta(p) * s
    return axis ? v(p.x + f, p.y, p.z) : v(p.x, p.y, p.z + f)
  }
  let max = Math.max(...gradient.map(Math.abs)),
    s = Math.sqrt(1 + (max * max) / 4) + max / 2
  return {
    axis,
    grid,
    gradient,
    determinant: 1,
    stretch: [1 / s, s],
    map,
    inverse: (p: V) => map(p, -1),
    delta,
  }
}
