import * as T from 'three'
import {
  V,
  v,
  dir,
  cross,
  dist,
  unit,
  dot,
  sub,
  up,
  add,
  clamp,
  flat,
  mix,
  perp,
  place,
  xz,
  range,
  tau,
} from '../core/math'
import { Body, World, Mat } from '../core/types'
import { axial, bodyAt, corners, distortion, distBox, Spatial } from '../world/shape'
import { Surface, finish } from './textures'
import { Face, renderQuads, Skin, styles, tint } from '../world/surfaces'

const colorBank = new Map<number, T.Color>()
function color(c: number) {
  if (!colorBank.has(c)) colorBank.set(c, new T.Color(c))
  return colorBank.get(c)!
}
type Part = { p: number[]; uv: number[]; c: number[]; indices: number[]; walk: number[] }
export type MapFn = (p: V) => V
export const xyz = (p: V) => new T.Vector3(p.x, p.y, p.z)
export const Y = v(0, 1),
  X = dir[0],
  Z = dir[1]
export class Batch {
  parts = new Map<Surface, Part>()
  constructor(public warp: MapFn = (p) => p) {}
  poly(
    q: V[],
    tone: number,
    material: Surface = 'stone',
    dark = 1,
    uv?: number[],
    mult?: number[],
    mapped = false,
    walk: boolean | number[] = false,
  ) {
    if (q.length < 3) return
    let part = this.parts.get(material)
    if (!part) {
      part = { p: [], uv: [], c: [], indices: [], walk: [] }
      this.parts.set(material, part)
    }
    let idx = part.p.length / 3,
      col = color(tone)
    const scale =
      material === 'bark'
        ? 1.22
        : material === 'wash'
          ? 3.57
          : material === 'crypt'
            ? 3.23
            : material === 'brick'
              ? 4.84
              : material === 'ashlar'
                ? 4.8
                : material === 'plank'
                  ? 2.1
                  : material === 'pavement'
                    ? 3.18
                    : material === 'cobble'
                      ? 3.04
                      : material === 'basalt'
                        ? 8
                        : material === 'slate'
                          ? 5.5
                          : material === 'steel'
                            ? 2.1
                            : material === 'marble'
                              ? 2.82
                              : 3
    for (let i = 0; i < q.length; i++) {
      const a = mapped ? q[i] : this.warp(q[i]),
        d = dark * (mult?.[i] ?? 1)
      part.walk.push(typeof walk === 'boolean' ? 2 * +walk : 1 + walk[i])
      part.p.push(a.x, a.y, a.z)
      part.c.push(col.r * d, col.g * d, col.b * d)
      if (uv) part.uv.push(uv[i * 2], uv[i * 2 + 1])
      else {
        const horizontal = Math.abs(q[0].y - q[1].y) + Math.abs(q[2].y - q[1].y) < 0.002
        const z =
          Math.abs(q[0].x - q[1].x) + Math.abs(q[2].x - q[1].x) <
          Math.abs(q[0].z - q[1].z) + Math.abs(q[2].z - q[1].z)
        part.uv.push((horizontal ? a.x : z ? a.z : a.x) / scale, (horizontal ? a.z : a.y) / scale)
      }
    }
    for (let i = 2; i < q.length; i++) part.indices.push(idx, idx + i - 1, idx + i)
  }
  box(
    center: V,
    n: V,
    l: number,
    w: number,
    h: number,
    col: number,
    material: Surface = 'stone',
    dark = 1,
    slope = 0,
  ) {
    if (l <= 0.0001 || w <= 0.0001 || h <= 0.0001) return
    const a = corners(bodyAt('', '', up(center, h / 2), n, l, w, h, 'stone', '', false, slope)),
      b = a.map((t) => up(t, -h))
    this.poly([a[0], a[3], a[2], a[1]], col, material, dark)
    this.poly(b, col, material, dark * 0.74)
    for (let j = 0; j < 4; j++) {
      let k = (j + 1) % 4
      this.poly([a[j], a[k], b[k], b[j]], col, material, dark)
    }
  }
  bar(a: V, b: V, width: number, height: number, col: number, mat: Surface = 'steel') {
    let l = xz(a, b)
    if (l < 0.001) {
      this.box(mix(a, b, 0.5), X, width, width, Math.abs(b.y - a.y), col, mat)
      return
    }
    this.box(mix(a, b, 0.5), flat(sub(b, a)), l, width, height, col, mat, 1, (b.y - a.y) / l)
  }
  tube(a: V, b: V, radius: number, col: number, material: Surface = 'steel', seg = 8, r2 = radius, cap = true) {
    let n = unit(sub(b, a)),
      u = unit(cross(n, Math.abs(n.y) > 0.85 ? Z : Y)),
      w = cross(n, u)
    let a0: V[] = [],
      b0: V[] = []
    for (let i = 0; i < seg; i++) {
      let t = (i * tau) / seg,
        h = add(v(), u, Math.cos(t))
      h = add(h, w, Math.sin(t))
      a0.push(add(a, h, radius))
      b0.push(add(b, h, r2))
    }
    for (let i = 0; i < seg; i++) {
      let j = (i + 1) % seg
      this.poly([a0[i], a0[j], b0[j], b0[i]], col, material)
    }
    if (cap) {
      this.poly(a0.reverse(), col, material)
      this.poly(b0, col, material)
    }
  }
  ring(p: V, n: V, r: number, t: number, col: number, mat: Surface = 'brass', steps = 18) {
    const u = unit(cross(n, Math.abs(n.y) > 0.85 ? X : Y)),
      k = cross(n, u)
    const sample = (i: number) =>
      add(add(p, u, Math.cos((i * tau) / steps) * r), k, Math.sin((i * tau) / steps) * r)
    for (let i = 0; i < steps; i++) this.tube(sample(i), sample(i + 1), t, col, mat, 5, t, false)
  }
  bake(parent: T.Object3D, name: string, cast = true) {
    let group = new T.Group()
    group.name = name
    parent.add(group)
    for (let [k, a] of this.parts) {
      if (!a.indices.length) continue
      let b = new T.BufferGeometry()
      b.setAttribute('walk', new T.Float32BufferAttribute(a.walk, 1))
      b.setAttribute('position', new T.Float32BufferAttribute(a.p, 3))
      b.setAttribute('uv', new T.Float32BufferAttribute(a.uv, 2))
      b.setAttribute('color', new T.Float32BufferAttribute(a.c, 3))
      b.setIndex(a.indices)
      b.computeVertexNormals()
      b.computeBoundingSphere()
      let mesh = new T.Mesh(b, finish(k))
      mesh.name = name + ' ' + k
      mesh.castShadow = cast && !['lamp', 'lume', 'unlit'].includes(k)
      mesh.receiveShadow = true
      group.add(mesh)
    }
    this.parts.clear()
    return group
  }
}
export function material(m: Mat): Surface {
  if (m === 'floor' || m === 'pave' || m === 'roof') return 'pavement'
  if (m === 'step' || m === 'deck' || m === 'wood' || m === 'gate') return 'plank'
  if (m === 'stone' || m === 'rock' || m === 'slate') return 'ashlar'
  if (m === 'iron' || m === 'cage') return 'steel'
  if (m === 'brass' || m === 'grip' || m === 'copper') return 'brass'
  return 'marble'
}
const scenery = new WeakMap<World, Spatial>()
export function l1(batch: Batch, f: Face, w: World, D: ReturnType<typeof distortion>, skin: Skin) {
  const b = w.bodies[f.b],
    k0 = f.mat === 'pave' || (f.mat === 'floor' && b.y < 0) ? 'cobble' : material(f.mat),
    c = tint(f.mat, w.g.style)
  const z = w.byId.get(b.owner)
  let k: Surface = k0
  if (k === 'ashlar' && z) {
    const i = (z.c * 19 + z.k * 11 + w.g.style) % 7
    if (z.k < 0) k = 'crypt'
    else if (b.role === 'wall' || b.role === 'sill' || b.role === 'lintel') {
      k = i === 2 ? 'wash' : i === 3 ? 'brick' : i === 5 ? 'crypt' : 'ashlar'
    } else if (b.role === 'foundation') k = 'crypt'
  }
  let strength = f.walk ? skin.floor : skin.factor
  if (f.indoor) strength *= 0.86
  if (z?.k === -2) strength *= 0.73
  const m = renderQuads(f, D)
  if (f.walk && b.l > 1.5 && b.w > 1.5 && b.slope === 0 && b.role !== 'drawbridge' && b.lift == null) {
    let tree = scenery.get(w)
    if (!tree) {
      tree = new Spatial(w.bodies, 2.2)
      scenery.set(w, tree)
    }
    // Subdivide inside the very same mapped quads as the audit. Bilinear
    // interpolation here only adds AO vertices to the existing coplanar strip.
    for (const [a, b0, c0, d] of m) {
      const cols = Math.ceil(dist(a, b0) / 0.72),
        rows = Math.ceil(dist(a, d) / 0.72)
      const pts = range(rows + 1).map((i) =>
        range(cols + 1).map((j) => {
          const vertex = mix(mix(a, b0, j / cols), mix(d, c0, j / cols), i / rows),
            p = D.inverse(vertex)
          let shadow = 1,
            contact = 1
          for (let x of tree!.around(p, 1.8)) {
            if (x.y <= p.y + 0.05 || x.y - x.h > p.y + 0.36 || x.hide || x.need) continue
            let dy = distBox(x, p)
            contact = Math.min(contact, dy / 0.42)
            if (dy < 1.65) shadow *= 1 - 0.37 * Math.exp(-dy * 2.35)
          }
          return { p: vertex, ao: clamp(shadow, 0.37, 1), contact }
        }),
      )
      for (let i = 0; i < rows; i++)
        for (let j = 0; j < cols; j++) {
          let q = [pts[i][j], pts[i][j + 1], pts[i + 1][j + 1], pts[i + 1][j]]
          batch.poly(
            q.map((q) => q.p),
            c,
            k,
            strength,
            undefined,
            q.map((q) => q.ao),
            true,
            q.map((q) => q.contact),
          )
        }
    }
    return
  }
  for (let q of m) {
    let shades = q.map((p) => {
      if (f.top) return 1
      const base = b.y - b.h
      let t = clamp((p.y - base) / Math.max(1, b.h))
      return 0.68 + 0.32 * t
    })
    batch.poly(q, c, k, strength, undefined, shades, true, f.walk)
  }
}
export function disposeGroup(obj: T.Object3D) {
  obj.traverse((o) => {
    let m = o as T.Mesh
    if (m.geometry) m.geometry.dispose()
    if (m instanceof T.InstancedMesh) m.dispose()
    if (m.material) for (let mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose()
  })
  obj.removeFromParent()
}
