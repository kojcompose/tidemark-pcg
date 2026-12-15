import { sin, maxJump } from '../core/math'
// The landing depth must also admit an intentionally missed jump into the
// well underneath. Metric adjustment only moves the two roof edges.
export function projectGap(l: Link) {
  const requested = l.requestedGap ?? P.gap,
    slack: [number, number] = [1.39, Math.floor((P.stable * maxJump - 0.01) * 1000) / 1000]
  const width = clamp(requested, ...slack)
  return { id: l.id, requested, slack, width, displacement: width - requested }
}
import {
  P,
  add,
  clamp,
  dir,
  dist,
  dot,
  eps,
  flat,
  half,
  mix,
  opp,
  perp,
  place,
  sub,
  up,
  v,
  V,
  xz,
  unique,
} from '../core/math'
import {
  Aperture,
  Bounds,
  CellMesh,
  Edge,
  Genome,
  Interact,
  Link,
  LinkType,
  Mat,
  Problem,
  Slot,
  Use,
  World,
  Zone,
  sid,
  slot,
  MASK_BRIDGE,
  MASK_LATCH,
} from '../core/types'
import { halo, near, next, orient } from '../genome/grammar'
import {
  Builder,
  cut,
  adjusted,
  distBox,
  topAt,
  Spatial,
  axial,
  bounds,
  emptyMesh,
  inside,
  mid,
  size,
  xyRect,
} from './shape'
import { edge, reserve } from './traffic'
import { attachWalks } from './gallery'

export const bridgeFrame = (g: Genome) => {
  const { a, b, inset, dir: d } = g.bridge,
    n = dir[d],
    A = bounds(g, a),
    B = bounds(g, b)
  const p = place(mid(A, 5), n, size(A, n) / 2, -inset),
    q = place(mid(B, 5), n, -size(B, n) / 2, inset)
  const axis = flat(sub(q, p)),
    length = xz(p, q)
  return {
    a: p,
    b: q,
    from: add(p, axis, -1.37),
    to: add(q, axis, 1.37),
    n: axis,
    angle: Math.acos(clamp(dot(axis, n), -1, 1)),
    length,
    width: 2.85,
  }
}
function makeBridge(m: CellMesh, w: World) {
  let { a, b, n, length, width, from, to } = w.bridge
  let B = new Builder(m, 'span'),
    side = perp(n),
    midpoint = mix(a, b, 0.5)
  let deck = B.box(midpoint, n, length + 1.33, width, P.thick, 'deck', 'drawbridge', true)
  deck.need = MASK_BRIDGE
  for (let sign of [-1, 1])
    B.wall(
      place(a, n, 0.44, sign * (width / 2 - 0.075)),
      place(b, n, -0.44, sign * (width / 2 - 0.075)),
      0.15,
      0.93,
      'iron',
      'drawrail',
    ).need = MASK_BRIDGE
  B.box(up(add(a, n, 0.82), length - 0.5), n, 0.32, width, length - 0.5, 'wood', 'folded').hide = MASK_BRIDGE
  B.wall(add(a, side, -width * 0.55), add(a, side, width * 0.55), 0.21, 1.22, 'gate', 'bridgeGate').hide =
    MASK_BRIDGE
  const { g } = w
  let z: Zone = {
    id: 'span',
    p: midpoint,
    ports: [],
    travel: [],
    kind: 'BRIDGE',
    c: g.bridge.shaft,
    k: 2,
    top: 2,
    ...xyRect(midpoint, n, length, width),
  }
  m.zones.push(z)
  const start = edge('span/w', sid(slot(g.bridge.a, 2)), 'span', 'BRIDGE', [from, a, midpoint], a, n)
  const end = edge('span/e', 'span', sid(slot(g.bridge.b, 2)), 'BRIDGE', [midpoint, b, to], b, n)
  for (let e of [start, end]) {
    e.need = MASK_BRIDGE
    e.width = width
    m.edges.push(e)
  }
}
const margin = (g: Genome, c: number, n: V) => size(bounds(g, c), perp(n)) * 0.5
const isSlot = (s: Slot, o: Slot) => s.k === o.k && s.c === o.c
function rel(g: Genome, l: Link) {
  const d = orient(g, l.a.c, l.b.c),
    n = dir[d],
    a = bounds(g, l.a.c)
  let off = l.offset
  for (let u of g.cores) {
    if ((l.a.c !== u.c || l.a.k !== u.k) && (l.b.c !== u.c || l.b.k !== u.k)) continue
    if (u.type === 'FLIGHT' || u.type === 'FacadeStair') {
      if (d % 2 !== u.axis % 2) {
        let m = size(a, dir[u.axis]),
          run = u.run ?? m - 4.26
        off = dot(perp(n), dir[u.axis]) * (2.13 + 0.765 * run - m * 0.5)
      }
    }
  }
  return { d, n, off, center: place(mid(a, l.a.k * half), n, size(a, n) * 0.5, off) }
}
function portals(w: World, z: Zone, d: number) {
  let g = w.g,
    n = dir[d],
    c = next(g, z.c, d),
    id = z.id,
    opening: Aperture | undefined
  let p = add(mid(z, z.p.y), n, size(z, n) * 0.5),
    t = perp(n)
  let wallWide = size(z, t),
    out = z.kind !== 'INDOOR'
  const walk = (g.galleries ?? []).find(
    (q) => z.k === 2 && q.axis === d && (q.cells[0] === z.c || q.cells.at(-1) === z.c),
  )
  if (walk) {
    opening = {
      id: walk.id + (walk.cells[0] === z.c ? '/start' : '/end'),
      owner: z.id,
      kind: 'door',
      w: 2.12,
      h: 3.08,
      axis: d,
      p,
      n,
    }
  } else if (
    z.k === 2 &&
    ((z.c === g.bridge.a && d === g.bridge.dir) || (z.c === g.bridge.b && d === opp(g.bridge.dir)))
  ) {
    opening = {
      id: 'span',
      owner: id,
      kind: 'dock',
      w: 3.15,
      h: 3.42,
      axis: d,
      p: z.c === g.bridge.a ? w.bridge.a : w.bridge.b,
      n,
    }
  } else {
    let matched = g.links.filter(
      (l) =>
        ((isSlot(l.a, z) && l.b.c === c) || (isSlot(l.b, z) && l.a.c === c)) &&
        g.volumes.some((s) => isSlot(s, l.a)) &&
        g.volumes.some((s) => isSlot(s, l.b)),
    )
    // For a drop the bottom wall belongs to the lower floor, no second parapet is inserted.
    let link = matched.find((l) => l.a.k === l.b.k) ?? matched.find((l) => l.type !== 'drop' || l.a.k === z.k)
    if (link) {
      let r = rel(g, link),
        delta = dot(sub(r.center, p), t)
      let center = add(p, t, delta),
        maxW = wallWide - 2 * Math.abs(delta) - 0.46
      let width = link.type === 'open' && z.kind === 'INDOOR' ? wallWide - 0.45 : Math.min(maxW, link.width)
      if (link.type === 'open' && z.kind === 'INDOOR') center = p
      opening = {
        id: link.id,
        owner: id,
        kind: link.type,
        w: width,
        h: Math.min((z.top - z.k) * half - P.thick, link.type === 'arch' || link.type === 'open' ? 4.37 : 3.08),
        p: center,
        n,
        axis: d,
      }
    }
  }
  return { p, t, c, out, opening, wallWide }
}
function boundary(w: World, z: Zone, d: number, B: Builder) {
  let g = w.g,
    { p, t, c, out, opening: o, wallWide: L } = portals(w, z, d),
    n = dir[d],
    m = B.mesh
  const other = g.volumes.find((u) => u.c === c && u.k === z.k)
  const thick = other?.kind === 'INDOOR' ? 0.19 : 0.29
  // Two unequal storeys share only their common clear height. A tall arch
  // over a half-storey neighbor would punch an unlisted drop below a mantle.
  const H = (z.top - z.k) * half - P.thick
  const twinHeight = other?.kind === 'INDOOR' ? (other.top - other.k) * half - P.thick : Infinity
  if (o && !out && o.kind !== 'drop' && o.kind !== 'climb') {
    const well = o.kind === 'open' && z.k === 0 && w.cutbacks.get(sid(slot(z.c, 2)))?.[d] != null
    o.h = Math.min(well ? H : o.h, twinHeight)
  }
  const inset = (s: number, h: number, depth = thick) => place(p, n, -depth * 0.5, s, h)
  function panel(a: number, b: number, h0: number, h1: number, mat: Mat, role: string, depth = thick) {
    if (b - a <= eps || h1 - h0 <= eps) return
    return B.box(inset(0.5 * (a + b), h1, depth), t, b - a, depth, h1 - h0, mat, role)
  }
  const arcade = g.cores.find((u) => u.c === z.c && u.k === z.k && u.type === 'FacadeStair' && u.front === d)
  if (arcade) {
    if (other?.kind === 'INDOOR' || o?.kind === 'latch')
      m.issues.push({ id: z.id, code: 'ARCADE_BLOCKED', value: 1 })
    const m0 = o ? dot(sub(o.p, p), t) : 0
    if (o) m.holes.push({ ...o, h: Math.min(o.h, H) })
    const sides = o
      ? [
          [-L / 2, m0 - o.w / 2],
          [m0 + o.w / 2, L / 2],
        ]
      : [[-L / 2, L / 2]]
    for (const [a, b] of sides) {
      if (b - a < 0.01) continue
      panel(a, b, 0, 0.78, 'stone', 'parapet', 0.31)
      panel(a, b, 0.78, 0.9, 'cap', 'coping', 0.38)
      if (b - a > 1.45) {
        const left = a <= -L / 2 + 0.01
        const s = left ? a + 0.375 : b - 0.375
        panel(s - 0.24, s + 0.24, 0, H, 'stone', 'arcadePier', 0.47)
      }
    }
    if (!o) panel(L / 2 - 0.62, L / 2 - 0.14, 0, H, 'stone', 'arcadePier', 0.47)
    panel(-L * 0.5, L * 0.5, H - 0.32, H, 'cornice', 'lintel', 0.41)
    return
  }
  if (out) {
    if (!o && other?.kind === 'INDOOR') return
    if (!o && g.links.some((l) => l.type === 'drop' && isSlot(l.b, z) && l.a.c === c)) return
    const start = -L / 2,
      end = L / 2,
      rel = o ? dot(sub(o.p, p), t) : 0
    const u = o ? rel - o.w * 0.5 : 0,
      v0 = o ? rel + o.w * 0.5 : 0
    if (o) {
      if (o.w < 1.59) m.issues.push({ id: o.id, value: 1.6 - o.w, code: 'NARROW', at: p })
      m.holes.push({ ...o, h: 3.1 })
    }
    if (
      o?.kind === 'latch' &&
      other?.kind !== 'INDOOR' &&
      g.links.some((l) => l.id === o!.id && isSlot(l.a, z))
    )
      B.box(up(o.p, 2.85), t, o.w + 0.02, 0.16, 2.85, 'gate', 'latch').hide = MASK_LATCH
    if (o?.kind === 'open' && other?.kind !== 'INDOOR') {
      // On the ground an open edge is one continuous plaza. On a roof it has piers.
      if (z.k === 0) return
    }
    if (other?.kind === 'INDOOR' && o?.kind !== 'gap' && o?.kind !== 'drop' && o?.kind !== 'climb') return
    for (let [a, b] of o
      ? [
          [start, u],
          [v0, end],
        ]
      : [[start, end]]) {
      let role = z.k ? 'parapet' : 'edge'
      panel(a, b, 0, 0.78, 'stone', role, 0.31)
      panel(a, b, 0.78, 0.9, 'cap', 'coping', 0.38)
    }
    if (o && ['drop', 'gap', 'climb'].includes(o.kind)) {
      for (let sign of [-1, 1])
        B.box(inset(rel + sign * 0.52, 0.025, 0.57), t, 0.43, 0.57, 0.052, 'grip', 'takeoff', true)
    }
    return
  }
  let nearSide = g.links.find((l) => l.id === o?.id)
  let alt = c < 0 ? sin(z.c * 25 + d * 6) : sin((z.c + c) * 67 + z.k)
  // The two halves of a shared wall have precisely coincident apertures.
  if (
    !o &&
    Math.min(H, twinHeight) >= 2.72 &&
    (z.k >= 0 || other) &&
    !g.cores.some((u) => u.c === z.c && u.type === 'CORE' && u.k === z.k && d === u.axis)
  ) {
    let key = z.k + '/' + (c < 0 ? z.c + '#' + d : Math.min(c, z.c) + '-' + Math.max(c, z.c))
    let custom = g.glazing[key]
    let width = custom?.width ?? Math.min(L * 0.48, 2.82 + alt * 0.76)
    let sibling = g.links.find((l) => [l.a.c, l.b.c].includes(c) && [l.a.c, l.b.c].includes(z.c))
    let offset = (custom?.offset ?? sibling?.window ?? alt * 0.86) * (d > 1 ? -1 : 1)
    let original = mid(bounds(g, z.c), p.y)
    let pp = add(p, t, dot(sub(original, p), t) + offset)
    o = {
      kind: 'window',
      owner: z.id,
      id: 'win' + z.id + '_' + d,
      p: up(pp, 1.28),
      axis: d,
      n,
      w: width,
      h: Math.min(2.5, H - 1.63),
    }
  }
  let x0 = -L / 2,
    x1 = L / 2
  if (o) {
    let center = dot(sub(o.p, p), t),
      lo = center - o.w / 2,
      hi = center + o.w / 2
    if (o.w < 1.58 || Math.min(lo - x0, x1 - hi) < -0.01 || o.h < 0.24)
      m.issues.push({ id: o.id, code: 'APERTURE', value: 1, at: o.p })
    let sill = o.p.y - z.p.y,
      head = Math.min(sill + o.h, H)
    panel(x0, lo, 0, H, 'stone', 'wall')
    panel(hi, x1, 0, H, 'stone', 'wall')
    panel(lo, hi, 0, sill, 'stone', 'sill')
    panel(lo, hi, head, H, 'stone', 'lintel')
    if (o.kind === 'latch' && nearSide && (isSlot(nearSide.a, z) || other?.kind !== 'INDOOR')) {
      B.box(up(o.p, head), t, o.w + 0.02, 0.16, head, 'gate', 'latch').hide = MASK_LATCH
    }
    if (o.kind === 'climb') panel(lo, hi, 0, 0.03, 'grip', 'grip', 0.46)
    m.holes.push(o)
  } else panel(x0, x1, 0, H, 'stone', 'wall')
}

function forgeCell(w: World, c: number) {
  let g = w.g,
    m = emptyMesh(),
    volumes = g.volumes.filter((z) => z.c === c)
  const bounds0 = bounds(g, c)
  const declared = g.slabs.filter((s) => s.c === c)
  for (const s of declared) {
    if (!s.k || !volumes.some((x) => x.k === s.k)) m.issues.push({ code: 'ORPHAN_SLAB', id: sid(s), value: 1 })
  }
  if (volumes.length && Math.max(...volumes.map((u) => u.top)) !== g.H[c])
    m.issues.push({
      code: 'HEIGHT_MISMATCH',
      id: 'H/' + c,
      value: Math.abs(g.H[c] - Math.max(...volumes.map((u) => u.top))),
    })
  if (g.shafts.includes(c) && volumes.some((z) => z.k > 0))
    m.issues.push({ code: 'SHAFT_OCCUPIED', id: 'shaft/' + c, value: volumes.filter((z) => z.k > 0).length })
  if (!volumes.length) {
    if (g.ruins.includes(c)) {
      let B = new Builder(m, 'ruin' + c),
        p = mid(bounds0, Math.floor(g.potential[c] * 7) * 1.3 - 2)
      B.box(p, dir[0], 2.12, 2.3, p.y + 9, 'rock', 'ruin')
    }
    return m
  }
  for (let z of volumes) {
    let b = adjusted(g, c, w.cutbacks.get(sid(z)))
    m.zones.push({ ...z, ...b, id: sid(z), p: mid(b, z.k * half), ports: [], travel: [] })
    if (z.wet) m.water.push({ ...b, c, low: z.k * half - 0.45, high: z.k * half + 1.42, bed: z.k * half })
  }
  for (let u of g.cores.filter((a) => a.c === c)) {
    let low = m.zones.find((s) => s.k === u.k),
      high = m.zones.find((s) => s.k === u.k + 2)
    if (!low || !high) {
      m.issues.push({ code: 'CORE_MISSING', id: sid(u), value: 1 })
      continue
    }
    reserve(u, low, high, new Builder(m, 'v' + u.type + '-' + c))
  }
  // Gallery voids are vertical public rooms, independent of any stair core.
  const loggia = g.loggias.find((l) => l.c === c)
  let loggiaCut: Bounds | undefined
  if (loggia) {
    let z = m.zones.find((z) => z.k === 2),
      low = m.zones.find((z) => z.k === 0)
    if (z && low) {
      let n = dir[loggia.axis],
        p = mid(z, 5),
        l = Math.min(2.4, size(z, n) * 0.21),
        w0 = Math.min(2.6, size(z, perp(n)) * 0.205)
      const B = new Builder(m, z.id)
      loggiaCut = xyRect(p, n, l * 2, w0 * 2)
      z.p = add(p, n, -l - 1.11)
      for (let s of [-1, 1]) for (let t of [-1, 1]) z.travel.push(place(p, n, s * (l + 0.83), t * (w0 + 0.83)))
      function cope(a: V, b: V) {
        B.wall(a, b, 0.18, 0.79, 'stone', 'parapet')
        B.wall(up(a, 0.79), up(b, 0.79), 0.24, 0.11, 'cap', 'coping')
      }
      for (let t of [-1, 1]) {
        cope(place(p, n, -l - 0.11, t * (w0 + 0.1)), place(p, n, l + 0.11, t * (w0 + 0.1)))
        cope(place(p, n, -l - 0.11, t * 0.8), place(p, n, -l - 0.11, t * w0))
        B.box(place(p, n, -l - 0.28, t * 0.52, 0.022), n, 0.54, 0.46, 0.045, 'grip', 'takeoff', true)
      }
      cope(place(p, n, l + 0.11, -w0), place(p, n, l + 0.11, w0))
      let gate = add(p, n, -l)
      const e = edge('gallery' + c, z.id, low.id, 'DROP', [z.p, low.p], gate, n, true)
      e.high = -5
      e.emergent = true
      e.secret = true
      m.edges.push(e)
      m.holes.push({ kind: 'drop', w: 1.6, h: 3.1, axis: loggia.axis, id: e.id, p: gate, n, owner: z.id })
    }
  }
  for (let z of m.zones) {
    if (z.under) continue
    const B = new Builder(m, z.id)
    const below = volumes.find((u) => u.k < z.k && u.top === z.k)
    const T = (z.k === 0 && !below) || z.k < 0 ? z.k * half + 9 : P.thick
    const cuts = m.cores.filter((h) => h.to === z.id).flatMap((h) => h.cuts)
    if (loggiaCut && z.k === 2) cuts.push(loggiaCut)
    let plate: Bounds[] = [{ x0: z.x0, x1: z.x1, z0: z.z0, z1: z.z1 }]
    for (let b of cuts) plate = plate.flatMap((a) => cut(a, b))
    if (!below && z.k > 0)
      m.issues.push({ code: 'ORPHAN_PLATE', id: z.id, value: (z.x1 - z.x0) * (z.z1 - z.z0), at: z.p })
    const count = z.k === 0 ? 1 : declared.filter((s) => s.k === z.k).length
    if (count !== 1)
      m.issues.push({
        code: count ? 'DUPLICATE_SLAB' : 'MISSING_SLAB',
        id: z.id,
        value: (z.x1 - z.x0) * (z.z1 - z.z0) * Math.abs(count - 1),
      })
    if (count)
      for (let box of plate)
        B.slab(
          box,
          z.p.y,
          T,
          z.kind === 'INDOOR' ? 'floor' : z.kind === 'OPEN' ? 'pave' : 'roof',
          T > P.thick ? 'foundation' : 'floor',
        )
    if (z.kind === 'INDOOR' && !volumes.some((s) => s.k === z.top)) {
      let h = z.top * half
      B.slab(z, h, P.thick, 'slate', 'sealedRoof', false)
      for (let n of dir) {
        let a = size(z, n),
          b = size(z, perp(n))
        B.box(place(mid(z, h), n, a / 2 - 0.18, 0, 2.65), perp(n), b, 0.36, 2.65, 'slate', 'fence')
      }
    }
    for (let d = 0; d < 4; d++) boundary(w, z, d, B)
  }
  if (c === g.bridge.shaft) makeBridge(m, w)
  return m
}
/** Look across a real open perimeter. Find the receiving deck by sorting physical landing
 * surfaces, including unanticipated receivers. Consult the genome only for boundary identity
 * and its approach side. Uncovered slots have no assumed continuation. */
function landings(w: World, spatial: Spatial, l: Link): Link | undefined {
  if (!['climb', 'drop', 'gap'].includes(l.type)) return l
  const mouths = w.holes.filter((o) => o.id === l.id)
  const mouth = mouths.find((o) => o.owner === sid(l.a)) ?? mouths[0]
  if (!mouth) return
  const point = mouth.p
  const source = w.byId.get(mouth.owner)
  if (!source) return
  const across = add(
    point,
    mouth.n,
    l.type === 'gap' ? projectGap(l).width + 0.61 : l.type === 'drop' ? 2.01 : 0.76,
  )
  const contacts = spatial
    .at(across)
    .filter(
      (b) =>
        b.walk &&
        !b.need &&
        b.lift == null &&
        ['foundation', 'floor'].includes(b.role) &&
        distBox(b, across) < 0.001 &&
        topAt(b, across) <= source.p.y + P.mantle + 0.001 &&
        topAt(b, across) >= source.p.y - P.safeDrop - 0.01,
    )
  contacts.sort((a, b) => b.y - a.y)
  let to = contacts.map((t) => w.byId.get(t.owner)).find((z) => z && z.c !== source.c)
  if (!to) return
  let dy = to.p.y - source.p.y
  let a = slot(source.c, source.k),
    b = slot(to.c, to.k)
  if (Math.abs(dy) < eps) {
    let paired = mouths.find((o) => o.owner === to!.id)
    if (!paired || xz(paired.p, point) < 0.6 || dot(paired.n, mouth.n) > -0.99) return
    return { ...l, a, b, type: 'gap' }
  }
  if (Math.abs(dy) <= P.mantle * P.stable) {
    const low = dy < 0 ? b : a,
      high = dy < 0 ? a : b
    return { ...l, a: low, b: high, type: 'climb' }
  }
  if (dy < -P.mantle && -dy <= P.safeDrop) return { ...l, a, b, type: 'drop' }
}
function crossLink(w: World, l: Link, space: Spatial) {
  let { g } = w
  let A = w.byId.get(sid(l.a)),
    B = w.byId.get(sid(l.b))
  if (!A || !B || !near(g, l.a.c).includes(l.b.c)) {
    w.repairs.push({ code: 'DANGLING', id: l.id, value: 1, at: A?.p ?? B?.p })
    return
  }
  const proposal = landings(w, space, l)
  if (!proposal) {
    w.repairs.push({ code: 'DANGLING', id: l.id, value: 1, at: A.p })
    return
  }
  l = proposal
  A = w.byId.get(sid(l.a))!
  B = w.byId.get(sid(l.b))!
  let { n, center } = rel(g, l)
  const under = (z: Zone, out: V) => {
    let u = w.cores.find((h) => h.from === z.id && h.under)
    if (u && dot(out, perp(u.n)) < -0.5) return w.byId.get(z.id + '/under') ?? z
    return z
  }
  A = under(A, n)
  B = under(B, v(-n.x, 0, -n.z))
  let a = add(center, n, -1.1),
    b = up(add(center, n, 1.1), half * (l.b.k - l.a.k))
  let t = l.type,
    kind: Edge['kind'] =
      t === 'gap'
        ? 'GAP_JUMP'
        : t === 'drop'
          ? 'DROP'
          : t === 'climb'
            ? 'CLIMB'
            : t === 'latch'
              ? 'LATCH'
              : t === 'open'
                ? 'WALK'
                : 'DOOR'
  const gap = projectGap(l).width
  if (kind === 'GAP_JUMP') {
    a = add(center, n, -(gap / 2 + 1.95))
    b = add(center, n, gap / 2 + 1.95)
  } else if (kind === 'CLIMB') {
    a = add(center, n, -0.72)
    b = up(add(center, n, 0.76), half)
    w.triggers.push({ type: 'CLIMB', id: l.id, a, b, n })
  } else if (kind === 'DROP') {
    b = up(add(center, n, 2.01), b.y - center.y)
  }
  let e = edge(
    l.id,
    A.id,
    B.id,
    kind,
    [
      { ...a, act: kind },
      { ...b, act: kind },
    ],
    center,
    n,
    kind === 'DROP',
  )
  e.gap = t === 'gap' ? gap : undefined
  e.high = b.y - a.y
  e.width = l.width
  e.emergent = !!l.emergent
  e.secret = !!l.secret
  e.origin = l.id
  if (t === 'latch') e.need = MASK_LATCH
  w.edges.push(e)
  if (t === 'gap') {
    // Walking off either launch instead of jumping lands in the shared lower lightwell.
    for (let [z, s] of [
      [A, 1],
      [B, -1],
    ] as [Zone, number][]) {
      const lower = w.byId.get(sid(slot(z.c)))
      if (!lower) continue
      let axis = v(n.x * s, 0, n.z * s),
        lip = add(center, axis, -gap * 0.5)
      let drop = edge(
        l.id + '/miss' + s,
        z.id,
        lower.id,
        'DROP',
        [add(lip, axis, -0.81), up(add(lip, axis, 0.6), -5)],
        lip,
        axis,
        true,
      )
      drop.origin = 'miss'
      drop.emergent = true
      drop.secret = true
      drop.high = -5
      w.edges.push(drop)
    }
  }
}
function instruments(w: World) {
  let s = w.g.sites
  const thing = (
    id: string,
    kind: Use,
    S: Slot | undefined,
    name: string,
    i = 0,
    custom?: V,
    target?: V,
    face?: V,
  ) => {
    let z = S ? w.byId.get(sid(S)) : undefined
    if (!z) {
      w.issues.push({ id, code: 'MISSING_EVENT', value: 1 })
      return
    }
    let sign = dir[(z.c + 1) % 4]
    let at = custom ?? z.p,
      p = custom ?? add(z.p, sign, 1.16)
    let end = target ?? up(p, 1.4)
    let route: V[] = []
    if (kind === 'pump') {
      const depth = w.water[0]
      if (depth) end = mid(depth, depth.high)
    }
    // Visible sockets and concealed service runs are resolved after pad fitting.
    w.things.push({
      id,
      kind,
      p,
      zone: z.id,
      at,
      target: end,
      face: face ?? sign,
      route,
      name,
      index: i,
      reach: kind === 'beacon' ? 3.1 : 2.42,
    })
  }
  thing('pump', 'pump', s.pump, '潮位调节轮')
  thing('seal', 'seal', s.seal, '海床印')
  thing('bridge', 'bridge', s.bridge, '绞盘', 0, undefined, up(w.bridge.a, 1.18))
  thing('beacon', 'beacon', s.beacon, '引航火')
  thing('checkpoint', 'checkpoint', s.checkpoint, '避潮灯')
  s.echo.forEach((u, i) => thing('echo' + i, 'echo', u, '潮录残页', i))
  let latch = w.edges.find((e) => e.kind === 'LATCH'),
    z = w.byId.get(latch?.a ?? '')
  if (latch && z)
    thing('latch', 'latch', z, '贯门栓', 0, add(latch.gate, latch.dir, -0.16), up(latch.gate, 1.28), latch.dir)
}
// Compile pure per-parcel meshes. Raw fragments are immutable and may be shared between proposals.
// Global port stitching and state masks are always rebuilt, even after a single-cell edit.
export function materialize(g: Genome, base?: World, dirty?: number[]): World {
  let w: World = {
    ...emptyMesh(),
    g,
    pieces: new Map(),
    rebuilt: [],
    things: [],
    bridge: bridgeFrame(g),
    cutbacks: new Map(),
    byId: new Map(),
    repairs: [],
    bounds: { x0: g.x[0], x1: g.x[g.nx], z0: g.z[0], z1: g.z[g.nz] },
  }
  for (let l of g.links.filter((l) => l.type === 'gap')) {
    for (let [u, t] of [
      [l.a, l.b],
      [l.b, l.a],
    ]) {
      let id = sid(u),
        s = w.cutbacks.get(id) ?? {}
      s[orient(g, u.c, t.c)] = projectGap(l).width * 0.5
      w.cutbacks.set(id, s)
    }
  }
  let invalidate = base && dirty ? new Set(halo(g, dirty)) : undefined
  if (invalidate && [g.bridge.a, g.bridge.b, g.bridge.shaft].some((c) => invalidate!.has(c)))
    for (let c of [g.bridge.a, g.bridge.b, g.bridge.shaft]) invalidate.add(c)
  for (let c = 0; c < g.nx * g.nz; c++) {
    let m = invalidate && !invalidate.has(c) ? base?.pieces.get(c) : undefined
    if (!m) {
      m = forgeCell(w, c)
      w.rebuilt.push(c)
    }
    w.pieces.set(c, m)
    for (let raw of m.zones) {
      let z = { ...raw, ports: [] }
      w.zones.push(z)
      w.byId.set(z.id, z)
    }
    for (let k of ['bodies', 'issues', 'water', 'holes', 'triggers', 'cores', 'reservations'] as const)
      (w[k] as any[]).push(...m[k])
    for (let e of m.edges) w.edges.push({ ...e, points: e.points.slice() })
  }
  attachWalks(w)
  const spatial = new Spatial(w.bodies)
  for (let l of g.links) crossLink(w, l, spatial)
  for (let e of w.edges) {
    let a = w.byId.get(e.a),
      b = w.byId.get(e.b)
    if (!a || !b) {
      w.issues.push({ code: 'EDGE_ORPHAN', id: e.id, value: 1 })
      continue
    }
    e.water = a.wet || b.wet ? 1 : 3
    a.ports.push(e.points[0])
    b.ports.push(e.points[e.points.length - 1])
  }
  instruments(w)
  return w
}
