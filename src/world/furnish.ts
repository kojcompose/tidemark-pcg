import { sin, cos, atan2, norm2 } from '../core/math'
import {
  V,
  P,
  RNG,
  dir,
  add,
  sub,
  clamp,
  dist,
  dot,
  flat,
  perp,
  place,
  pi,
  up,
  v,
  xz,
  pairs,
  range,
} from '../core/math'
import { World, Body, Mat } from '../core/types'
import { Builder, mid, size, inside, distBox, Spatial, overlaps, xyRect } from './shape'
import { pointSegment } from './devices'
/** Each room's fit-out is sampled in the residual area after port routing. All large
 * masses are L0 rectangles. Small carving and foliage stay in the same footprints. */
export function furnish(w: World) {
  let space = new Spatial(w.bodies),
    root = new RNG('craft/' + w.g.seed)
  const special = new Set(w.cores.flatMap((h) => [h.from, h.to]))
  const arcs = w.edges.flatMap((e) => pairs(e.points))
  for (let z of w.zones) {
    if (
      z.under ||
      z.kind === 'BRIDGE' ||
      (z.k === 0 && w.g.galleries?.some((b) => b.over.includes(z.c))) ||
      special.has(z.id) ||
      w.g.loggias.some((a) => a.c === z.c) ||
      z.top === 1
    )
      continue
    const o = mid(z, z.p.y),
      h = z.kind === 'INDOOR' ? (z.top - z.k) * 2.5 - P.thick : 4.6
    let r = root.fork(z.id)
    const paths = arcs.filter(
      ([a, b]) =>
        Math.max(a.x, b.x) > z.x0 - 1 &&
        Math.min(a.x, b.x) < z.x1 + 1 &&
        Math.max(a.z, b.z) > z.z0 - 1 &&
        Math.min(a.z, b.z) < z.z1 + 1 &&
        Math.abs(a.y - o.y) < 5.1,
    )
    const builder = new Builder(w, 'craft/' + z.id)
    const occupied: Body[] = [],
      side = r.pick(dir),
      W = size(z, perp(side)),
      L = size(z, side)
    const candidates = r.shuffle(
      [-1, 1].flatMap((i) =>
        [-1, 1].map((j) =>
          place(o, side, (L * 0.5 - r.real(1.31, 2.4)) * i, (W * 0.5 - r.real(1.35, 2.34)) * j),
        ),
      ),
    )
    let program =
      z.kind === 'OPEN'
        ? r.pick(['grove', 'mast', 'effigy', 'cargo', 'wine', 'grove', 'grove'])
        : z.kind === 'TERRACE'
          ? r.pick(['mast', 'grove', 'obelisk', 'vent', 'wine', 'cargo', 'grove'])
          : z.k < 0
            ? r.pick(['cistern', 'gallery', 'manifold', 'wine', 'cargo'])
            : r.pick([
                'archive',
                'gallery',
                'sanctuary',
                'archive',
                'armoire',
                'cistern',
                'effigy',
                'wine',
                'cargo',
              ])
    let chance = z.kind === 'TERRACE' ? 0.57 : 0.88
    if (!r.chance(chance) && !w.things.some((t) => t.zone === z.id)) continue
    if (program === 'gallery' || program === 'sanctuary') {
      let a = r.real(0.22, 0.31),
        b = r.real(0.22, 0.31)
      candidates.splice(
        0,
        4,
        ...[-1, 1].flatMap((i) => [-1, 1].map((j) => place(o, side, i * a * L, j * b * W))),
      )
    }
    let limit = program === 'gallery' || program === 'sanctuary' ? 4 : r.int(1, 3)
    if (program === 'effigy') limit = 1
    for (let pt of candidates) {
      if (occupied.length >= limit) break
      let d = r.chance(0.5) ? side : perp(side)
      let direction = flat(sub(o, pt))
      let yaw = atan2(d.z, d.x) + (r.chance(0.38) && program !== 'gallery' ? r.real(-0.47, 0.47) : 0)
      let n = v(cos(yaw), 0, sin(yaw))
      if (dot(n, direction) < 0) n = v(-n.x, 0, -n.z)
      let w0 = 1.05,
        l = 1.05,
        y = 1.4,
        mat: Mat = 'stone'
      switch (program) {
        case 'cargo':
          l = 0.72
          w0 = 1.38
          y = 0.49 * r.int(2, 4)
          mat = 'wood'
          break
        case 'effigy':
          l = 1.45
          w0 = 1.62
          y = Math.min(h - 0.26, 2.43)
          mat = 'rock'
          break
        case 'armoire':
          l = 0.89
          w0 = 1.58
          y = 2.48
          mat = 'wood'
          break
        case 'wine':
          l = w0 = 0.818
          y = 1.195
          mat = 'wood'
          break
        case 'gallery':
        case 'sanctuary':
          l = w0 = 0.745
          y = h
          break
        case 'mast':
          l = w0 = 0.86
          y = 1.45
          mat = 'copper'
          break
        case 'grove':
          l = w0 = r.real(1.23, 1.95)
          y = 1.03
          break
        case 'archive':
          w0 = r.real(1.8, 2.3)
          l = 0.68
          y = 2.69
          mat = 'wood'
          break
        case 'cistern':
          l = w0 = 1.56
          y = Math.min(3.75, h - 0.33)
          mat = 'copper'
          break
        case 'manifold':
          l = 0.98
          w0 = 1.5
          y = 1.79
          mat = 'iron'
          break
        case 'obelisk':
          l = w0 = 1.12
          y = r.real(2.16, 3.4)
          mat = 'slate'
          break
        case 'vent':
          l = 1.16
          w0 = 1.32
          y = 1.89
          mat = 'slate'
          break
      }
      const radius = norm2(l, w0) * 0.5
      if (
        !inside(z, pt, radius + 0.5) ||
        paths.some(([a, b]) => pointSegment(pt, a, b) < radius + 0.96) ||
        xz(pt, z.p) < radius + 1.45
      )
        continue
      if (w.triggers.some((t) => dist(t.a, pt) < 3.6 || dist(t.b, pt) < 3.6)) continue
      if (occupied.some((a) => distBox(a, pt) < radius + 1.02)) continue
      if (
        space
          .around(pt, radius + 1.5)
          .some((a) => a.y > pt.y + 0.05 && a.y - a.h < pt.y + y - 0.02 && distBox(a, pt) < radius + 0.39)
      )
        continue
      if (w.things.some((t) => dist(t.p, pt) < radius + 1.1)) continue
      const body = builder.box(up(pt, y), n, l, w0, y, mat, program)
      occupied.push(body)
    }
  }
}
