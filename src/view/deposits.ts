import { RNG, V, add, up, perp, dot, sub, v, place, pi, tau, range, xz } from '../core/math'
import { World } from '../core/types'
import { inside, axial, mid, Spatial, distBox } from '../world/shape'
import { Batch } from './batch'

/** Loose weathering is generated from the footprints of existing walls and
 * furniture. Reject fragments whose full inset disc is not on a static floor.
 * Pages, leaves and chips remain below 45 mm, including their curled corners. */
export function deposits(w: World, b: Batch) {
  const random = new RNG(w.g.seed + '/flotsam')
  const space = new Spatial(w.bodies)
  const protectedZones = new Set(w.cores.flatMap((c) => [c.from, c.to]))
  const thresholds = w.edges.filter((e) => !['DOOR', 'WALK'].includes(e.kind)).map((e) => e.gate)
  const avoid = thresholds.concat(w.things.map((t) => t.p))
  const dampColors = [0x797261, 0x574e45, 0x293436, 0x6c6259, 0x4b4236]
  const ochres = [0x8a764d, 0x827054, 0x958166, 0x764929, 0x685137]
  const tile = [0x6e8c87, 0x9c896c, 0x67382e, 0x585849, 0xb8a98b]
  const leafTones = [0x925027, 0x755130, 0x938044, 0x717334, 0x765431, 0x9b753c]
  function onStone(q: V, r: number) {
    const near = space.around(q, r)
    const deck = near.find(
      (x) =>
        x.walk &&
        !x.need &&
        !x.hide &&
        x.lift == null &&
        x.slope === 0 &&
        (x.role === 'floor' || x.role === 'foundation') &&
        Math.abs(x.y - q.y) < 0.003 &&
        inside(x, q, r),
    )
    if (!deck || protectedZones.has(deck.owner)) return false
    if (near.some((x) => x !== deck && x.y > q.y + 0.015 && x.y - x.h < q.y + 0.16 && distBox(x, q) < r * 0.92))
      return false
    return !avoid.some((p) => Math.abs(p.y - q.y) < 2.3 && xz(p, q) < 1.13 + r)
  }
  function chip(p: V, n: V, r: RNG, radius: number, tone: number) {
    const count = r.int(4, 7),
      h = r.real(0.006, 0.039),
      k = r.real(0.34, 0.94)
    const rim = range(count).map((i) => {
      const a = (tau * (i + r.real(-0.12, 0.12))) / count
      return place(p, n, Math.cos(a) * radius, Math.sin(a) * radius * k, r.real(0.001, 0.006))
    })
    const top = place(p, n, r.real(-0.35, 0.35) * radius, 0, h)
    for (let i = 0; i < count; i++)
      b.poly([rim[(i + 1) % count], rim[i], top], tone, 'stone', 1, undefined, [0.39, 0.43, 1.3])
  }
  function leaf(p: V, n: V, r: RNG) {
    const k = r.real(0.047, 0.11),
      tone = r.pick(leafTones)
    const a = place(p, n, k, 0, 0.006),
      d = place(p, n, -k, 0, 0.011)
    const m = place(p, n, 0, 0, 0.016)
    for (const sign of [-1, 1]) {
      const z = place(p, n, 0, k * sign * 0.42, 0.018 + r.real(0, 0.015))
      const side = sign === 1 ? [d, z, a, m] : [a, z, d, m]
      b.poly(side, tone, 'stone', 1, undefined, [0.9, 1.25, 0.76, 0.54])
    }
  }
  function page(p: V, n: V, r: RNG) {
    const w = r.real(0.175, 0.234),
      h = w * 1.32
    const shade = r.pick([0xc7ad85, 0xada07e, 0xb6aa90, 0xb8a177])
    const point = (i: number, j: number) =>
      place(p, n, (i - 0.5) * w, (j - 0.5) * h, 0.004 + 0.013 * i * i + 0.015 * j ** 6)
    for (const i of [0, 0.5]) {
      const pts = [point(i, 0), point(i, 1), point(i + 0.5, 1), point(i + 0.5, 0)]
      b.poly(pts, shade, 'folio', 0.87, [i, 0, i, 1, i + 0.5, 1, i + 0.5, 0], [0.7, 0.9, 1, 0.8])
    }
  }
  for (const wall of w.bodies) {
    const paper = wall.role === 'archive' || wall.role === 'armoire'
    const masonry = wall.role === 'wall'
    const outside = wall.role === 'parapet' || wall.role === 'edge'
    if (!(paper || masonry || outside) || wall.l < 0.53) continue
    const z = w.byId.get(wall.owner.replace('craft/', ''))
    if (!z || z.under || protectedZones.has(z.id)) continue
    const r = random.fork(wall.id)
    if (!paper && (!r.chance(outside ? 0.33 : 0.61) || wall.l < 1.9)) continue
    const y = wall.y - wall.h
    if (Math.abs(y - z.p.y) > 0.01) continue
    let face = paper ? axial(wall) : perp(axial(wall))
    if (dot(face, sub(mid(z), wall)) < 0) face = v(-face.x, 0, -face.z)
    const center = place(wall, face, (paper ? wall.l : wall.w) * 0.5, 0, -wall.h)
    const spread = (paper ? wall.w : wall.l) * 0.46
    for (let j = 0; j < (paper ? 2 : 1); j++) {
      const at = r.real(-spread, spread)
      const samples = r.int(17, 38)
      for (let i = 0; i < samples; i++) {
        const sheet = paper && i < 4
        const shift = sheet ? r.real(0.19, 1.75) : 0.096 + r.f() ** 2 * (outside ? 1.25 : 0.86)
        const p = place(center, face, shift, at + (r.f() + r.f() - 1) * (sheet ? 1.28 : 1.84))
        const a = r.real(-pi, pi),
          n = v(Math.sin(a), 0, Math.cos(a))
        const radius = sheet ? 0.21 : r.real(0.018, 0.093)
        if (!onStone(p, sheet ? 0.21 : 0.117)) continue
        if (sheet) page(p, n, r)
        else if (r.chance(outside ? 0.62 : 0.26)) leaf(p, n, r)
        else chip(p, n, r, radius, r.pick(r.chance(0.19) ? tile : y < 0 ? dampColors : ochres))
      }
    }
  }
}
