import { Face, renderQuads, Skin, conservation, surfaces } from '../world/surfaces'
import { World, live } from '../core/types'
import { V, v, add, sub, unit, dot, flat, cross, perp, mix, clamp, round, mean } from '../core/math'
import { Shot, rad } from './sight'
import { distortion } from '../world/shape'

const size = 64,
  N = size * size,
  near = 0.09,
  focal = (size * 0.5) / Math.tan(39 * rad)
function drawTri(a: V, b: V, c: V, id: number, index: Int32Array, zbuf: Float32Array) {
  const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x))),
    x1 = Math.min(size - 1, Math.floor(Math.max(a.x, b.x, c.x)))
  const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y))),
    y1 = Math.min(size - 1, Math.floor(Math.max(a.y, b.y, c.y)))
  if (x0 > x1 || y0 > y1) return
  let dx = b.x - a.x,
    dy = b.y - a.y,
    ex = c.x - a.x,
    ey = c.y - a.y
  let det = dx * ey - dy * ex
  if (Math.abs(det) < 1e-8) return
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const X = x + 0.5 - a.x,
        Y = y + 0.5 - a.y
      let s = (X * ey - Y * ex) / det,
        t = (Y * dx - X * dy) / det
      if (s < -0.000001 || t < -0.000001 || s + t > 1.000001) continue
      const inv = a.z + s * (b.z - a.z) + t * (c.z - a.z),
        k = y * size + x
      if (inv > zbuf[k]) {
        zbuf[k] = inv
        index[k] = id
      }
    }
}
type Model = { faces: Face[]; quads: V[][][]; D: ReturnType<typeof distortion> }
export function proxy(w: World) {
  let faces = surfaces(w),
    D = distortion(w.g)
  return { faces, D, quads: faces.map((f) => renderQuads(f, D)) }
}
export function raster(w: World, m: Model, shot: Shot) {
  const zbuf = new Float32Array(N),
    index = new Int32Array(N)
  index.fill(-1)
  const o = m.D.map(shot.p),
    d = shot.dir,
    right = perp(flat(d)),
    above = unit(cross(right, d))
  for (let i = 0; i < m.faces.length; i++) {
    let f = m.faces[i],
      b = w.bodies[f.b]
    if (!live(b, shot.f)) continue
    // Conservative rejection. The Jacobian shear is small but may change face orientation.
    let x = b.x - o.x,
      y = b.y - o.y,
      z = b.z - o.z,
      r = 0.56 * (b.l + b.w + b.h + Math.abs(b.slope * b.l)) + 2
    let dep = x * d.x + y * d.y + z * d.z
    if (
      dep + r <= near ||
      Math.abs(x * right.x + z * right.z) > (dep + r) * 0.81 + r ||
      Math.abs(x * above.x + y * above.y + z * above.z) > (dep + r) * 0.81 + r
    )
      continue
    for (let q of m.quads[i]) {
      if (dot(sub(o, q[0]), cross(sub(q[1], q[0]), sub(q[2], q[0]))) <= 0) continue
      let cam = q.map((t) => {
        let k = sub(t, o)
        return v(dot(k, right), dot(k, above), dot(k, d))
      })
      let clip: V[] = []
      for (let j = 0; j < 4; j++) {
        let a = cam[j],
          b = cam[(j + 1) % 4]
        if (a.z > near) clip.push(a)
        if (a.z > near !== b.z > near) clip.push(mix(a, b, (near - a.z) / (b.z - a.z)))
      }
      if (clip.length < 3) continue
      for (let t of clip) {
        t.x = 32 + (focal * t.x) / t.z
        t.y = 32 - (focal * t.y) / t.z
        t.z = 1 / t.z
      }
      for (let j = 2; j < clip.length; j++) drawTri(clip[0], clip[j - 1], clip[j], i, index, zbuf)
    }
  }
  return { index, zbuf, shot }
}
type Frame = ReturnType<typeof raster>
/** Compare every adjacent walk/nonwalk pair. Salience uses local edge contrast,
 * a saturating screen-area factor, and photometric luminance. No sky samples. */
function inspect(m: Model, frame: Frame, skin: Skin) {
  const { index, zbuf, shot } = frame
  let low = Infinity,
    worst = -1,
    fail = 0,
    checks = 0,
    walkPix = 0,
    nonPix = 0
  let lum = new Float32Array(N),
    cls = new Uint8Array(N),
    sal = new Map<number, { area: number; edges: number; peak: number; walk: boolean }>()
  for (let i = 0; i < N; i++) {
    let id = index[i]
    if (id < 0) continue
    let f = m.faces[id]
    cls[i] = f.walk ? 1 : 2
    if (f.walk) walkPix++
    else nonPix++
    lum[i] = clamp(f.luma * (f.walk ? skin.floor : skin.factor), 0.002, 1)
    let stat = sal.get(id)
    if (!stat) sal.set(id, { area: 1, edges: 0, peak: 0, walk: f.walk })
    else stat.area++
  }
  for (let i = 0; i < N; i++) {
    if (!cls[i]) continue
    for (let v = 0; v < 2; v++) {
      if (!v && i % 64 === 63) continue
      let j = i + (v ? 64 : 1)
      if (!cls[j] || index[j] === index[i]) continue
      let ratio = Math.abs(lum[i] - lum[j]) / (lum[i] + lum[j] + 0.01)
      for (let q of [i, j]) {
        let stat = sal.get(index[q])!
        stat.edges++
        stat.peak = Math.max(stat.peak, lum[q] * (0.6 + 0.4 * ratio))
      }
      if (cls[j] === cls[i]) continue
      let contrast = cls[i] === 1 ? lum[i] / lum[j] : lum[j] / lum[i]
      checks++
      if (contrast < low) {
        low = contrast
        worst = i
      }
      if (contrast < 1.8) fail++
    }
  }
  let a = 0,
    b = 0
  for (let info of sal.values()) {
    const s = info.peak * (0.7 + 0.3 * Math.min(1, Math.sqrt(info.area / 256)))
    if (info.walk) a = Math.max(a, s)
    else b = Math.max(b, s)
  }
  let measure = checks > 0 && a > 0 && walkPix > 12 && nonPix > 0
  return {
    edge: shot.edge,
    branch: shot.branch,
    index: shot.index,
    checks,
    walkPix,
    nonPix,
    low: measure ? round(low, 5) : 0,
    ratio: measure ? round(b / a, 5) : 10,
    worst,
    fail,
    measure,
    pass: measure && fail === 0 && b <= a * 0.8,
  }
}
export function audit(w: World, poses: Shot[], save = false) {
  const m = proxy(w),
    shape = conservation(w, m.faces)
  const buffers = poses.map((s) => raster(w, m, s))
  let skin = { style: w.g.style, factor: 1, floor: 1 }
  const inspectAll = () => buffers.map((frame) => inspect(m, frame, skin))
  let before = inspectAll(),
    after = before,
    repairs: { factor: number; floor: number }[] = []
  for (let iter = 0; iter < 3; iter++) {
    let bad = after.filter((a) => a.measure && !a.pass)
    if (!bad.length) break
    let k = Math.min(...bad.map((a) => Math.min(a.low / 1.88, 0.765 / Math.max(a.ratio, 0.001))))
    skin.floor = Math.min(1.18, skin.floor * 1.05)
    skin.factor = clamp(skin.factor * k, 0.28, 1)
    repairs.push({ factor: skin.factor, floor: skin.floor })
    after = inspectAll()
  }
  let worst = after.reduce((i, a, k) => (a.low < (after[i]?.low ?? Infinity) ? k : i), 0)
  const contrast = after[worst]?.low ?? 0,
    salience = after.length ? Math.max(...after.map((a) => a.ratio)) : 10
  const files = save
    ? buffers.map(({ index, zbuf, shot }, i) => ({
        edge: shot.edge,
        branch: shot.branch,
        step: shot.index,
        depth: Array.from(zbuf, (x) => (x ? Math.round(100 / x) : 0)),
        ids: Array.from(index, (x) => (x < 0 ? -1 : m.faces[x].b)),
        walk: Array.from(index, (x) => (x >= 0 && m.faces[x].walk ? 1 : 0)),
        before: Array.from(index, (x) => (x < 0 ? -1 : Math.round(clamp(m.faces[x].luma) * 255))),
        after: Array.from(index, (x) =>
          x < 0 ? -1 : Math.round(clamp(m.faces[x].luma * (m.faces[x].walk ? skin.floor : skin.factor)) * 255),
        ),
      }))
    : []
  return {
    shape,
    before,
    after,
    worst,
    contrast,
    salience,
    repairs,
    skin,
    pass: after.length >= 15 && after.every((a) => a.pass) && shape.ok,
    files,
  }
}
