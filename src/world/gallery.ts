import { V, v, add, up, mix, sub, flat, dir, perp, P, xz, place } from '../core/math'
import { World, Zone, sid, slot, Body, Walkway } from '../core/types'
import { Builder, axial, mid, xyRect, size } from './shape'
import { edge } from './traffic'
/** Corbelled exterior passage carried by a continuous ledger let into the floor
 * of the two rooms. It is a first-class slab with its own approach graph. */
export function attachWalks(w: World) {
  for (let g of w.g.galleries ?? []) {
    let a = w.byId.get(sid(slot(g.cells[0], 2))),
      b = w.byId.get(sid(slot(g.cells.at(-1)!, 2)))
    if (!a || !b) {
      w.repairs.push({ code: 'DANGLING', id: g.id, value: 1 })
      continue
    }
    const n = dir[g.axis],
      t = perp(n),
      l = g.width
    const end = (z: Zone) => add(mid(z, 5), n, size(z, n) * 0.5)
    const A = end(a),
      B = end(b),
      o = mix(A, B, 0.5),
      L = xz(A, B) + 4.35,
      p = add(o, n, l * 0.5)
    const slab: Zone = {
      id: g.id,
      c: g.cells[0],
      k: 2,
      top: 2,
      kind: 'BRIDGE',
      p,
      ...xyRect(p, t, L, l),
      ports: [],
      travel: [],
    }
    w.zones.push(slab)
    w.byId.set(g.id, slab)
    const asm = new Builder(w, g.id)
    asm.box(p, t, L, l, P.thick, 'roof', 'cantilever', true)
    asm.box(place(o, n, 0.12, 0, -P.thick), t, L, 0.42, 0.29, 'stone', 'ledger')
    const at = (x: number, d: number, h = 0) => place(o, n, d, x, h)
    function guard(a: V, b: V) {
      asm.wall(a, b, 0.24, 0.78, 'stone', 'parapet')
      asm.wall(up(a, 0.78), up(b, 0.78), 0.27, 0.12, 'cap', 'coping')
    }
    guard(at(-L / 2, l - 0.13), at(L / 2, l - 0.13))
    for (let sign of [-1, 1]) {
      guard(at(sign * (L / 2 - 0.12), 0), at(sign * (L / 2 - 0.12), l - 0.2))
      const src = sign === -1 ? a : b,
        gate = end(src)
      const e = edge(
        g.id + (sign === -1 ? '/start' : '/end'),
        src.id,
        slab.id,
        'DOOR',
        [add(gate, n, -1.17), add(gate, n, l / 2)],
        gate,
        n,
      )
      e.width = 2.12
      e.emergent = true
      e.secret = true
      e.origin = 'slab'
      w.edges.push(e)
    }
    const count = Math.ceil(L / 3.68)
    for (let i = 0; i <= count; i++) {
      let d = (i / count - 0.5) * (L - 0.48)
      asm.box(at(d, l * 0.46, -0.27), n, l * 0.98, 0.34, 0.24, 'stone', 'bracket', false, 0.17 / l)
      if (g.kind === 'arched') asm.box(at(d, l - 0.22, 3.59), t, 0.376, 0.43, 3.59, 'stone', 'arcadePier')
    }
    if (g.kind === 'arched') asm.box(at(0, l - 0.22, 3.74), t, L, 0.49, 0.31, 'cap', 'arcadeBand')
  }
}
