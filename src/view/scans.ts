import * as T from 'three'
import models from '../../assets/models.json'
import { enhanced, Tile, toBase } from './photometry'
import {
  RNG,
  V,
  add,
  clamp,
  dir,
  dot,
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
} from '../core/math'
import { World, Body } from '../core/types'
import { Spatial, axial, distBox, distortion, mid, size, topAt } from '../world/shape'
import { next } from '../genome/grammar'
import { xyz, Batch, X, Y, Z } from './batch'
import { Fixture } from './architecture'

type Source = { geometry: T.BufferGeometry; dims: number[]; tile: Tile; key: string; leaf: boolean }
const stock: Record<string, Source[]> = {}
export async function loadScans(table: Record<string, string>, done: () => void) {
  const load = async (file: string, color = false) => {
    const i = new Image()
    i.src = 'data:image/webp;base64,' + table[file]
    await i.decode()
    const t = new T.Texture(i)
    t.name = file
    t.flipY = false
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.anisotropy = 4
    t.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace
    t.needsUpdate = true
    done()
    return t
  }
  for (const [key, def] of Object.entries(models)) {
    const [color, normal, orm] = await Promise.all([
      load(def.color.file, true),
      load(def.normal.file),
      load(def.orm.file),
    ])
    const tile = { color, normal, orm, means: [126, 126, 126] }
    const stream = new Blob([toBase(table[def.mesh.file])])
      .stream()
      .pipeThrough(new DecompressionStream('deflate'))
    const data = new Uint16Array(await new Response(stream).arrayBuffer())
    let base = 0
    stock[key] = def.groups.map((h) => {
      const geometry = new T.BufferGeometry(),
        N = h.vertices
      const at = (i: number, j: number) => h.lo[j] + (data[base + i + N * j] * h.span[j]) / 65535
      const position = new Float32Array(N * 3),
        normal = new Float32Array(N * 3),
        uv = new Float32Array(N * 2)
      const dims = h.span.slice(0, 3)
      for (let i = 0; i < N; i++) {
        for (let j = 0; j < 3; j++) {
          const offset = def.leaf && j !== 1 ? 0 : h.lo[j] + (j === 1 ? 0 : h.span[j] * 0.5)
          position[3 * i + j] = (at(i, j) - offset) / dims[1]
          normal[3 * i + j] = at(i, 3 + j)
        }
        uv[2 * i] = at(i, 6)
        uv[2 * i + 1] = at(i, 7)
      }
      base += 8 * N
      geometry.setAttribute('position', new T.BufferAttribute(position, 3))
      geometry.setAttribute('normal', new T.BufferAttribute(normal, 3))
      geometry.setAttribute('uv', new T.BufferAttribute(uv, 2))
      geometry.setAttribute('walk', new T.BufferAttribute(new Uint8Array(N), 1))
      geometry.setAttribute('color', new T.BufferAttribute(new Uint8Array(N * 3).fill(255), 3, true))
      geometry.setIndex(new T.BufferAttribute(data.slice(base, base + h.indices), 1))
      base += h.indices
      geometry.normalizeNormals()
      geometry.computeBoundingSphere()
      return { geometry, dims, tile, key, leaf: def.leaf }
    })
    if (base !== data.length) throw Error('场景网格长度校验失败 ' + key)
    done()
  }
}

type Instance = { matrix: T.Matrix4; color: T.Color }
export function dress(root: T.Group, w: World, lights: Fixture[], b: Batch) {
  const rand = new RNG(w.g.seed + '/decay'),
    D = distortion(w.g),
    library = new Map<Source, Instance[]>()
  const send = (
    type: string,
    p: V,
    n: V,
    height: number,
    r: RNG,
    tone = 0xffffff,
    width?: number,
    depth?: number,
    tilt?: number,
  ) => {
    const item = r.pick(stock[type]),
      { dims } = item
    const list = library.get(item) ?? []
    const q = D.map(p),
      d = flat(sub(D.map(add(p, n)), q))
    const matrix = new T.Matrix4()
    const rotation = new T.Quaternion().setFromEuler(new T.Euler(tilt ?? 0, Math.atan2(d.x, d.z), 0, 'YXZ'))
    const scale = new T.Vector3(
      width ? (width * dims[1]) / dims[0] : height,
      height,
      depth ? (depth * dims[1]) / dims[2] : height,
    )
    matrix.compose(xyz(q), rotation, scale)
    list.push({ matrix, color: new T.Color(tone) })
    library.set(item, list)
  }
  const direction = (r: RNG) => {
    const a = r.f() * tau
    return v(Math.cos(a), 0, Math.sin(a))
  }
  const greens = [0xaba971, 0xa4b472, 0xa5925f, 0xb3b870, 0xc2ad62, 0xb78d50, 0x8e9149]
  const ferns = [0x9f9b80, 0xc4bd8e, 0x9bb1a2, 0xe2d191]
  const tree = (p: V, r: RNG, diameter: number, high: number) => {
    const n = direction(r)
    const base = up(p, -0.026),
      c = r.pick([0xabaf79, 0xb69e7c, 0xbeb792, 0xc9bc74, 0xb05b30])
    let trunk = base
    for (let i = 1; i <= 5; i++) {
      const prev = trunk
      trunk = place(base, n, 0.126 * Math.sin(i * 0.87), 0.089 * Math.cos(i * 1.35), i * high * 0.133)
      b.tube(prev, trunk, 0.152 - 0.017 * i, 0x735c49, 'bark', 8, 0.143 - 0.017 * i)
      if (i === 1) continue
      for (let j = 0; j < 2; j++) {
        const theta = (j + i * 0.733) * pi
        const d = v(Math.sin(theta), 0, Math.cos(theta))
        const a = place(trunk, d, diameter * r.real(0.16, 0.36), 0, r.real(0.24, 0.39))
        const tip = place(a, d, r.real(0.1, 0.42), 0, 0.54)
        b.tube(trunk, a, 0.091 - 0.008 * i, 0x57452e, 'bark', 5, 0.039)
        b.tube(a, tip, 0.044, 0x625239, 'bark', 5, 0.012)
        for (let t = 0; t < 2; t++)
          send(
            'weed',
            place(tip, d, t * 0.18, 0, -0.32),
            direction(r),
            high * r.real(0.24, 0.34),
            r,
            c,
            diameter * r.real(0.48, 0.78),
            diameter * r.real(0.47, 0.83),
            0.55,
          )
        send(
          'copse',
          up(a, -0.076),
          d,
          high * r.real(0.27, 0.44),
          r,
          c,
          diameter * r.real(0.56, 1.1),
          diameter * r.real(0.71, 1.1),
          0.24,
        )
      }
    }
    for (let j = 0; j < 6; j++) {
      let d = direction(r)
      send('fern', add(p, d, r.real(0.04, 0.43)), d, r.real(0.21, 0.48), r, r.pick(ferns))
    }
  }
  const spatial = new Spatial(w.bodies)
  const ground = (q: V) =>
    spatial
      .at(q)
      .some(
        (a) =>
          a.walk &&
          !a.slope &&
          !a.need &&
          a.lift == null &&
          distBox(a, q) < 0.002 &&
          Math.abs(a.y - q.y) < 0.025,
      )
  for (const a of w.bodies) {
    const r = rand.fork(a.id),
      n = axial(a),
      t = perp(n)
    const p = up(a, -a.h)
    if (a.role === 'grove') {
      const under = spatial
        .around(a, 4)
        .some((f) => f.role === 'drawbridge' && distBox(f, a) < 3.2 && f.y > a.y)
      if (under) {
        for (let i = 0; i < 6; i++)
          send('fern', add(a, direction(r), a.w * 0.27), direction(r), r.real(0.39, 0.76), r, r.pick(ferns))
      } else tree(a, r, a.w, r.real(3.1, 5.2))
    }
    if (a.role === 'armoire') send('armoire', p, n, a.h, r, 0xdbccae, a.w, a.l)
    if (a.role === 'cargo') {
      const levels = Math.round(a.h / 0.49)
      for (let i = 0; i < levels; i++)
        send('chest', up(p, (i * a.h) / levels), n, a.h / levels, r, 0xcdb993, a.w, a.l)
    }
    if (a.role === 'wine') send('cask', p, n, a.h, r, 0xc8b793, a.w, a.l)
    if (a.role === 'effigy') {
      send('effigy', up(p, 0.53), n, a.h - 0.53, r, 0xc9c1ac, a.w * 0.96, a.l * 0.96)
      b.box(up(p, 0.27), n, a.l, a.w, 0.54, 0x69665d, 'marble')
      b.box(up(p, 0.525), n, a.l + 0.11, a.w + 0.11, 0.1, 0xaea38c, 'marble')
    }
    if (a.role === 'wall' || a.role === 'parapet' || a.role === 'edge') {
      const z = w.byId.get(a.owner)
      if (!z || a.l < 1.54) continue
      const outward = dot(sub(a, mid(z)), t) > 0 ? 1 : -1
      const u = add(v(), t, a.role === 'wall' ? outward : -outward)
      const anchor = place(p, u, a.w * 0.5 + 0.046, r.real(-0.34, 0.34) * a.l, 0.004)
      if (!ground(anchor)) continue
      if (z.k >= 0 && r.chance(0.81)) {
        for (let i = 0; i < r.int(1, 4); i++) {
          const q = place(anchor, u, r.real(-0.012, 0.25), r.real(-0.49, 0.49), -0.018)
          const typ = r.pick(['weed', 'tuft', 'tuft', 'fern'])
          send(typ, q, direction(r), r.real(0.166, 0.52) * (typ === 'tuft' ? 0.64 : 1), r, r.pick(ferns))
        }
        for (let i = 0; i < r.int(4, 11); i++) {
          const q = place(anchor, u, r.real(-0.018, 0.123), r.real(-0.75, 0.75), -0.005)
          send('moss', q, direction(r), r.real(0.069, 0.167), r, r.pick(greens))
        }
      }
      if (r.chance(0.33)) send('rock', up(anchor, -0.044), direction(r), r.real(0.083, 0.168), r, 0x8c806b)
    }
  }
  // Planted coastal ledges are outside the perimeter and below the ground deck.
  for (const z of w.zones) {
    if (z.under || z.k !== 0) continue
    const r = rand.fork(z.id)
    for (const [i, d] of dir.entries()) {
      if (next(w.g, z.c, i) >= 0) continue
      let q = place(mid(z, -7.9), d, size(z, d) * 0.5 + 0.79)
      const n = r.int(1, 3)
      for (let j = 0; j < n; j++) {
        const bias = r.real(0.29, 2.3),
          along = r.real(-0.41, 0.41) * size(z, perp(d))
        const angle = direction(r),
          height = r.real(3.33, 6.49),
          w0 = r.real(6.4, 11.1),
          d0 = r.real(6.3, 10.6)
        // Keep every transformed vertex of this scanned rock outside the
        // basement. The bounding radius is independent of its final orientation.
        const p = place(q, d, bias + Math.hypot(w0, d0) * 0.5, along)
        send(stock.shore ? 'shore' : 'rock', p, angle, height, r, 0xc1c5c6, w0, d0)
      }
    }
  }
  for (const fixture of lights)
    if (fixture.mount) send('lamp', fixture.mount.p, fixture.mount.d, 0.637, rand, 0xe5cda3)
  for (const [a, list] of library) {
    const material = enhanced('scan', null, false, a.leaf ? T.DoubleSide : T.FrontSide, a.tile)
    if (a.leaf) {
      material.alphaTest = 0.264
      material.normalScale.setScalar(0.48)
    }
    const mesh = new T.InstancedMesh(a.geometry.clone(), material, list.length)
    mesh.name = 'L2 • ' + a.key
    list.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix)
      mesh.setColorAt(i, color)
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.receiveShadow = true
    mesh.castShadow = true
    mesh.computeBoundingSphere()
    root.add(mesh)
  }
}
export const scanFit = (b: Body) => ['armoire', 'wine', 'cargo', 'effigy'].includes(b.role)
