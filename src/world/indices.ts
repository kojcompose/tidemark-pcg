import { P, V, v, clamp, cfg, dir, add, dist, unit, sub, eps } from '../core/math'
import { Bounds, World, Span, Flags, Body, live } from '../core/types'
import { inside, Spatial, distBox, topAt, localS, localT, rayBody } from './shape'

export type Column = { spans: Span[]; solid: Span[]; sacred: Span[]; water: Span[]; sky: number }
function lower(a: Span[], y: number) {
  let lo = 0,
    hi = a.length
  while (lo < hi) {
    let m = (lo + hi) >>> 1
    if (a[m].y1 < y) lo = m + 1
    else hi = m
  }
  return lo
}
export function support(col: Column, y: number) {
  let a = col.solid,
    i = lower(a, y + eps) - 1
  return i >= 0 ? a[i] : undefined
}
export function ceiling(col: Column, y: number) {
  let a = col.solid,
    i = lower(a, y + eps)
  return a[i]
}
export function headroom(col: Column, y: number) {
  return (ceiling(col, y)?.y0 ?? Infinity) - y
}
export const skyExposed = (col: Column, y: number) => col.sky <= y + eps
/** Sparse exact column materialization. SACRED is a reservation overlay, never an obstacle.
 * The cache key includes all occupancy bits so changes of water, car or gate cannot leak. */
export class CIT {
  table = new Map<string, Column>()
  spatial: Spatial
  sites: Map<number, Map<string, Column>> = new Map()
  constructor(
    public w: World,
    space?: Spatial,
  ) {
    this.spatial = space ?? new Spatial(w.bodies)
  }
  at(p: V, f: Flags): Column {
    const k = p.x + ',' + p.z + ',' + f.mask + ',' + f.tide + ',' + f.lift
    let cached = this.table.get(k)
    if (cached) return cached
    let raw: Span[] = [],
      water: Span[] = [],
      sacred: Span[] = []
    for (let b of this.spatial.at(p)) {
      if (!live(b, f) || Math.abs(localS(b, p)) > b.l / 2 + eps || Math.abs(localT(b, p)) > b.w / 2 + eps)
        continue
      let y = topAt(b, p)
      raw.push({ y0: y - b.h, y1: y, tag: 'SOLID', owner: b.id })
    }
    raw.sort((a, b) => a.y0 - b.y0)
    let solid: Span[] = []
    for (let s of raw) {
      let prev = solid.at(-1)
      if (prev && s.y0 <= prev.y1 + eps) {
        if (s.y1 > prev.y1) {
          prev.y1 = s.y1
          prev.owner = s.owner
        }
      } else solid.push({ ...s })
    }
    for (let h of this.w.reservations)
      if (inside(h, p)) sacred.push({ y0: h.y0, y1: h.y1, tag: 'SACRED', owner: h.owner })
    for (let b of this.w.water)
      if (inside(b, p) && f.tide) water.push({ y0: b.bed, y1: b.high, tag: 'WATER', owner: 'water' + b.c })
    let cuts = [...new Set([-10, 50, ...[...solid, ...sacred, ...water].flatMap((q) => [q.y0, q.y1])])].sort(
      (a, b) => a - b,
    )
    let spans: Span[] = []
    for (let i = 1; i < cuts.length; i++) {
      let y0 = cuts[i - 1],
        y1 = cuts[i]
      if (y1 - y0 < eps) continue
      let m = (y0 + y1) / 2,
        s = [...solid, ...water, ...sacred].find((s) => m > s.y0 && m < s.y1)
      spans.push({ y0, y1, tag: s?.tag ?? 'VOID', owner: s?.owner ?? '' })
    }
    const out = { spans, solid, sacred, water, sky: solid.at(-1)?.y1 ?? -Infinity }
    this.table.set(k, out)
    let c = this.w.g.x.findIndex((x) => x > p.x) - 1 + (this.w.g.z.findIndex((z) => z > p.z) - 1) * this.w.g.nx
    let group = this.sites.get(c) ?? new Map()
    group.set(k, out)
    this.sites.set(c, group)
    return out
  }
  bands() {
    return this.w.water.map((b) => ({
      c: b.c,
      y: [b.low, b.high],
      mask: [1, 0],
      sample: this.at(v((b.x0 + b.x1) / 2, b.bed, (b.z0 + b.z1) / 2), { mask: 0, lift: 0, tide: 1 }).water,
    }))
  }
}
/** Two raster scans with the complete 13-neighbour half masks. A padded
 * ghost layer is used instead of letting x neighbours wrap to adjacent rows. */
export function chamfer345(d: Uint16Array, nx: number, ny: number, nz: number) {
  const plane = nx * ny
  const f: number[] = [],
    weights: number[] = []
  for (let z = -1; z <= 0; z++)
    for (let y = -1; y <= 1; y++)
      for (let x = -1; x <= 1; x++) {
        let k = x + y * nx + z * plane
        if (k < 0) {
          f.push(k)
          weights.push(2 + Math.abs(x) + Math.abs(y) + Math.abs(z))
        }
      }
  for (let s of [1, -1])
    for (let zi = 1; zi < nz - 1; zi++) {
      let z = s === 1 ? zi : nz - 1 - zi
      for (let yi = 1; yi < ny - 1; yi++) {
        let y = s === 1 ? yi : ny - 1 - yi
        let i = z * plane + y * nx + (s === 1 ? 1 : nx - 2)
        for (let j = 1; j < nx - 1; j++, i += s) {
          let v = d[i]
          if (v === 0) continue
          for (let k = 0; k < 13; k++) {
            const q = d[i + s * f[k]] + weights[k]
            if (q < v) v = q
          }
          d[i] = v
        }
      }
    }
  return d
}
export class Field {
  nx: number
  ny: number
  nz: number
  plane: number
  origin: V
  solid: Uint8Array
  clear: Uint16Array
  integral: Uint32Array
  constructor(
    w: World,
    public h = cfg.sampling.voxel,
    public flags: Flags = { mask: 7, tide: 0, lift: 0 },
  ) {
    const margin = w.g.galleries?.length ? Math.ceil(3.4 / h) : 0
    this.origin = v(-(2 + margin) * h, -6 - 2 * h, -(2 + margin) * h)
    this.nx = Math.ceil(w.bounds.x1 / h) + 5 + 2 * margin
    this.nz = Math.ceil(w.bounds.z1 / h) + 5 + 2 * margin
    this.ny = Math.ceil((Math.max(...w.g.H) * 2.5 + 10) / h) + 6
    this.plane = this.nx * this.ny
    let n = this.nz * this.plane
    this.solid = new Uint8Array(n)
    this.integral = new Uint32Array(n)
    this.clear = new Uint16Array(n)
    this.clear.fill(50000)
    for (let b of w.bodies) if (live(b, flags)) this.raster(b)
    const { nx, ny, nz, plane, integral: a } = this
    for (let z = 1; z < nz - 1; z++)
      for (let y = 1; y < ny - 1; y++) {
        let i = z * plane + y * nx + 1,
          acc = 0
        for (let x = 1; x < nx - 1; x++, i++) {
          if (this.solid[i]) this.clear[i] = 0
          else acc++
          a[i] = acc + a[i - nx] + a[i - plane] - a[i - plane - nx]
        }
      }
    chamfer345(this.clear, nx, ny, nz)
  }
  raster(b: Body) {
    const { nx, ny, nz, plane, h, origin } = this
    let a = Math.max(1, Math.floor((b.x0 - origin.x + eps) / h)),
      e = Math.min(nx - 2, Math.floor((b.x1 - origin.x - eps) / h))
    let f = Math.max(1, Math.floor((b.z0 - origin.z + eps) / h)),
      g = Math.min(nz - 2, Math.floor((b.z1 - origin.z - eps) / h))
    let pad = 0.5 * h * (Math.abs(b.dx) + Math.abs(b.dz))
    for (let z = f; z <= g; z++)
      for (let x = a; x <= e; x++) {
        let X = origin.x + (x + 0.5) * h - b.x,
          Z = origin.z + (z + 0.5) * h - b.z
        let s = X * b.dx + Z * b.dz,
          t = Z * b.dx - X * b.dz
        if (Math.abs(s) > b.l / 2 + pad - eps || Math.abs(t) > b.w / 2 + pad - eps) continue
        let top = b.y + b.slope * clamp(s, -b.l / 2, b.l / 2),
          thick = pad * Math.abs(b.slope)
        const lo = Math.max(1, Math.floor((top - b.h - thick - origin.y + eps) / h))
        const hi = Math.min(ny - 2, Math.floor((top + thick - origin.y - eps) / h))
        for (let y = lo; y <= hi; y++) this.solid[x + y * nx + z * plane] = 1
      }
  }
  idx(p: V) {
    let { h, origin: o, nx, ny, nz, plane } = this
    return (
      clamp(Math.floor((p.x - o.x) / h), 1, nx - 2) +
      nx * clamp(Math.floor((p.y - o.y) / h), 1, ny - 2) +
      plane * clamp(Math.floor((p.z - o.z) / h), 1, nz - 2)
    )
  }
  meters(p: V) {
    return (this.clear[this.idx(p)] * this.h) / 3
  }
  free(a: V, b: V, inside = false) {
    const { nx, ny, nz, plane, integral: I, h, origin: o } = this
    let low = inside ? Math.ceil : Math.floor,
      hi = inside ? Math.floor : Math.ceil
    let x0 = clamp(low((a.x - o.x) / h) - 1, 0, nx - 2),
      x1 = clamp(hi((b.x - o.x) / h) - 1, 0, nx - 2)
    let y0 = clamp(low((a.y - o.y) / h) - 1, 0, ny - 2),
      y1 = clamp(hi((b.y - o.y) / h) - 1, 0, ny - 2)
    let z0 = clamp(low((a.z - o.z) / h) - 1, 0, nz - 2),
      z1 = clamp(hi((b.z - o.z) / h) - 1, 0, nz - 2)
    if (x1 <= x0 || y1 <= y0 || z1 <= z0) return 0
    let s = (x: number, y: number, z: number) => I[x + y * nx + z * plane]
    return (
      (s(x1, y1, z1) -
        s(x0, y1, z1) -
        s(x1, y0, z1) -
        s(x1, y1, z0) +
        s(x0, y0, z1) +
        s(x0, y1, z0) +
        s(x1, y0, z0) -
        s(x0, y0, z0)) *
      h ** 3
    )
  }
}
/** 3D grid DDA with exact oriented-prism intersections inside each bucket. */
export class RayGrid {
  buckets = new Map<number, number[]>()
  marks: Uint32Array
  epoch = 0
  constructor(
    public w: World,
    public size = 4,
  ) {
    this.marks = new Uint32Array(w.bodies.length)
    for (let [i, b] of w.bodies.entries()) {
      let pad = Math.abs(b.slope) * b.l * 0.5
      for (let x = Math.floor(b.x0 / size); x <= Math.floor(b.x1 / size); x++)
        for (let y = Math.floor((b.y - b.h - pad) / size); y <= Math.floor((b.y + pad) / size); y++)
          for (let z = Math.floor(b.z0 / size); z <= Math.floor(b.z1 / size); z++) {
            let k = x + 256 * y + 65536 * z,
              a = this.buckets.get(k)
            if (a) a.push(i)
            else this.buckets.set(k, [i])
          }
    }
  }
  trace(o: V, d: V, f: Flags, max = cfg.sampling.maxRay, ignore?: string) {
    let h = this.size,
      x = Math.floor(o.x / h),
      y = Math.floor(o.y / h),
      z = Math.floor(o.z / h)
    let dx = d.x >= 0 ? 1 : -1,
      dy = d.y >= 0 ? 1 : -1,
      dz = d.z >= 0 ? 1 : -1
    let X = d.x ? ((x + (dx > 0 ? 1 : 0)) * h - o.x) / d.x : Infinity,
      Y = d.y ? ((y + (dy > 0 ? 1 : 0)) * h - o.y) / d.y : Infinity,
      Z = d.z ? ((z + (dz > 0 ? 1 : 0)) * h - o.z) / d.z : Infinity
    let sx = h / Math.abs(d.x),
      sy = h / Math.abs(d.y),
      sz = h / Math.abs(d.z)
    let id = -1,
      depth = max,
      mark = ++this.epoch
    for (;;) {
      let arr = this.buckets.get(x + 256 * y + 65536 * z)
      if (arr)
        for (let j = 0; j < arr.length; j++) {
          let index = arr[j]
          if (this.marks[index] === mark) continue
          this.marks[index] = mark
          let b = this.w.bodies[index]
          if (!live(b, f) || b.owner === ignore) continue
          let t = rayBody(o, d, b, depth)
          if (t < depth) {
            depth = t
            id = index
          }
        }
      if (Math.min(X, Y, Z) >= depth) break
      if (X <= Y && X <= Z) {
        x += dx
        X += sx
      } else if (Y <= Z) {
        y += dy
        Y += sy
      } else {
        z += dz
        Z += sz
      }
    }
    return { id, depth, body: this.w.bodies[id] as Body | undefined }
  }
  sees(a: V, b: V, f: Flags, tol = 0.12) {
    const d = dist(a, b)
    return d < tol || this.trace(a, unit(sub(b, a)), f, d).depth >= d - tol
  }
}
