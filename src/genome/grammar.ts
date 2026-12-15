import { RNG, clamp, dir, mean, opp, range, round, unique } from '../core/math'
import {
  Genome,
  Link,
  LinkType,
  Motif,
  motifs,
  Pattern,
  Rewrite,
  Slot,
  Vertical,
  VCS,
  Volume,
  sid,
  slot,
} from '../core/types'

import { galleries } from './frontage'
type Grid = Pick<Genome, 'nx' | 'nz'>
export function next(g: Grid, c: number, d: number) {
  const x = (c % g.nx) + dir[d].x,
    z = Math.floor(c / g.nx) + dir[d].z
  return x < 0 || x >= g.nx || z < 0 || z >= g.nz ? -1 : z * g.nx + x
}
export const near = (g: Grid, c: number) => [0, 1, 2, 3].map((d) => next(g, c, d)).filter((n) => n >= 0)
export const orient = (g: Grid, a: number, b: number) => [0, 1, 2, 3].find((d) => next(g, a, d) === b) ?? 0
export const man = (g: Grid, a: number, b: number) =>
  Math.abs((a % g.nx) - (b % g.nx)) + Math.abs(Math.floor(a / g.nx) - Math.floor(b / g.nx))
export const halo = (g: Grid, cs: number[]) => unique(cs.flatMap((c) => [c, ...near(g, c)]))
export function field(type: Motif, x: number, z: number, shift: number) {
  const r = Math.hypot(x, z)
  switch (type) {
    case 'citadel':
      return 1.16 - r * 0.82
    case 'steps':
      return (1 + x * 0.72 + z * 0.52 + shift * 0.3) / 2
    case 'bowl':
      return 0.04 + 0.77 * r
    case 'twins':
      return 1.12 - 1.14 * Math.hypot(Math.abs(x) - 0.63, z + shift * 0.22)
  }
}
function flood(start: number, nb: (c: number) => number[]) {
  let q = [start],
    dd = new Map([[start, 0]])
  for (let c of q)
    for (let t of nb(c))
      if (!dd.has(t)) {
        q.push(t)
        dd.set(t, dd.get(c)! + 1)
      }
  return dd
}
export const edgeKey = (a: number, b: number) => (a < b ? a + '_' + b : b + '_' + a)
function grow(
  g: Grid,
  r: RNG,
  seed: number[],
  allow: number[],
  count: number,
  score: (c: number, set: number[]) => number,
) {
  let a = unique(seed)
  while (a.length < count) {
    let cs = halo(g, a).filter((c) => allow.includes(c) && !a.includes(c))
    if (!cs.length) break
    a.push(r.ranked(cs, (c) => score(c, a) + r.real(-0.48, 0.48))[0])
  }
  return a
}
type Join = { a: number; b: number; op: string; delta: number }
/** Rewrite connected fronts on the *integer* lattice. The order of fork, merge,
 * branch and loop operations is independent of metric coordinates. */
function weave(
  g: Grid,
  r: RNG,
  cells: number[],
  origin: number,
  k: number,
  mode: Pattern,
  edits: Rewrite[],
  open: Set<number>,
) {
  let ids = new Set(cells),
    nb = (a: number) => near(g, a).filter((n) => ids.has(n)),
    tree = new Map<number, number[]>(),
    joins: Join[] = []
  for (let c of cells) tree.set(c, [])
  let connected = [origin],
    seen = new Set(connected),
    depth = new Map([[origin, 0]])
  let hub = r.ranked(cells, (c) => nb(c).length - 0.17 * man(g, c, origin) + r.f())[0]
  const add = (a: number, b: number, op: string, delta = 0) => {
    tree.get(a)!.push(b)
    tree.get(b)!.push(a)
    joins.push({ a, b, op, delta })
    edits.push({ op, layer: k, cells: [a, b] })
  }
  while (connected.length < cells.length) {
    let fringe = connected.filter((n) => nb(n).some((m) => !seen.has(m)))
    if (!fringe.length) break
    let a: number
    if (mode === 'hub') a = r.ranked(fringe, (c) => -man(g, c, hub) + r.real(-1, 1))[0]
    else if (mode === 'pilgrim') a = fringe[fringe.length - 1]
    else if (mode === 'brachiate') a = r.ranked(fringe, (c) => tree.get(c)!.length * 0.65 + r.f())[0]
    else a = r.pick(fringe)
    let b = r.pick(nb(a).filter((n) => !seen.has(n)))
    add(a, b, tree.get(a)!.length > 1 ? 'SplitPath' : 'Extend')
    seen.add(b)
    connected.push(b)
    depth.set(b, depth.get(a)! + 1)
  }
  let candidates = cells.flatMap((a) =>
    nb(a)
      .filter((b) => a < b && !tree.get(a)!.includes(b))
      .map((b) => ({ a, b, delta: flood(a, (c) => tree.get(c)!).get(b) ?? 0 })),
  )
  let order = r.ranked(candidates, (e) => e.delta * 0.35 + r.f())
  let prob = { hub: 0.26, pilgrim: 0.08, braid: 0.52, brachiate: 0.18 }[mode]
  for (let { a, b, delta } of order) {
    if (
      (open.has(a) && open.has(b)) ||
      r.chance(prob) ||
      (delta === order[0].delta && joins.length < cells.length)
    ) {
      let d = Math.abs((depth.get(a) ?? 0) - (depth.get(b) ?? 0))
      add(a, b, delta > 7 ? 'NestLoop' : d > 3 ? 'CrossConnect' : 'MergeBranches', delta)
    }
  }
  return { joins, nb, tree, hub }
}
export function makeGenome(seed: string, forced?: Motif): Genome {
  let root = new RNG('4.1/' + seed),
    r = root.fork('mass'),
    q = root.fork('topology')
  const motif = forced ?? r.pick(Object.keys(motifs) as Motif[])
  const pattern = q.pick<Pattern>(['hub', 'pilgrim', 'braid', 'brachiate'])
  let nx = r.int(6, 8),
    nz = r.int(6, 8),
    grid = { nx, nz },
    N = nx * nz,
    all = range(N)
  const nb = (c: number) => near(grid, c),
    walk = (c: number, d: number) => next(grid, c, d)
  let dirs = r.shuffle([0, 1, 2, 3]),
    d = dirs[0],
    turn = (d + 1) % 4
  const interior = all.filter((c) => nb(c).length === 4)
  const shaft = r.pick(interior.filter((c) => nb(walk(c, d)).length === 4 && nb(walk(c, opp(d))).length === 4))
  const landing = walk(shaft, d),
    dock = walk(shaft, opp(d))
  let skew = r.real(-1, 1)
  const potential = all.map((c) => {
    let x = ((c % nx) / (nx - 1) - 0.5) * 2,
      z = (Math.floor(c / nx) / (nz - 1) - 0.5) * 2
    let a = x * dir[d].x + z * dir[d].z,
      b = x * dir[turn].x + z * dir[turn].z
    return round(clamp(field(motif, a, b, skew) + r.real(-0.15, 0.15)))
  })
  const bias = (c: number) =>
    ((c % nx) - (shaft % nx)) * dir[d].x + (Math.floor(c / nx) - Math.floor(shaft / nx)) * dir[d].z
  // A variable footprint around the cut. The receiving bank may spread sideways or climb uphill.
  let wing = grow(
    grid,
    r,
    [landing],
    all.filter((c) => bias(c) > 0),
    r.int(3, 6),
    (c) => 0.65 * potential[c] - 0.09 * man(grid, c, landing),
  )
  let fcore = r.pick(wing.filter((c) => c !== landing)),
    top = grow(grid, r, [fcore], wing, r.int(2, wing.length), (c) => potential[c])
  let beacon = r.ranked(top, (c) => man(grid, fcore, c) + potential[c] + r.f() * 0.45)[0]
  let keep = new Set([...wing, dock, shaft, walk(shaft, turn), walk(shaft, opp(turn))])
  let mask = all.filter(
    (c) => keep.has(c) || (nb(c).length === 4 && r.chance(0.91)) || r.chance(0.66 + 0.18 * potential[c]),
  )
  let base = [...flood(shaft, (c) => nb(c).filter((x) => mask.includes(x))).keys()]
  const mainLand = base.filter((c) => c !== shaft && !wing.includes(c))
  const upperTarget = Math.min(mainLand.length - 2, r.int(12, 21))
  let main = grow(
    grid,
    r,
    [dock],
    mainLand,
    upperTarget,
    (c, S) => potential[c] + 0.14 * nb(c).filter((i) => S.includes(i)).length - 0.07 * man(grid, c, dock),
  )
  // Stair halls need two possible lateral approaches. Their orientation follows the available frontage.
  let axes = (c: number) =>
    [0, 1, 2, 3].filter((a) => base.includes(walk(c, (a + 1) % 4)) && base.includes(walk(c, (a + 3) % 4)))
  let eligible = main.filter((c) => c !== dock && axes(c).length)
  let flight = q.ranked(
    eligible.length ? eligible : main.filter((c) => c !== dock),
    (c) => q.f() * 2 + 0.25 * man(grid, c, dock),
  )[0]
  let fd = q.pick(axes(flight).length ? axes(flight) : dirs)
  let stair: VCS = { c: flight, k: 0, axis: fd, type: 'FLIGHT' }
  let lift = q.ranked(
    main.filter((c) => ![flight, dock].includes(c)),
    (c) => man(grid, c, flight) + q.f() * 2,
  )[0]
  let ladder = q.ranked(
    base.filter((c) => ![shaft, flight, lift, dock].includes(c) && !wing.includes(c)),
    (c) => -man(grid, c, flight) * 0.36 + q.f(),
  )[0]
  let lower = grow(grid, r, [ladder], base, r.int(5, 10), (c, S) => r.f() - 0.08 * man(grid, c, S[0]))
  let dry = new Set([ladder]),
    lDist = flood(ladder, (c) => nb(c).filter((x) => lower.includes(x)))
  if (lower.length > 5 && q.chance(0.68)) dry.add(lower[1])
  let seal = q.ranked(
    lower.filter((c) => !dry.has(c)),
    (c) => (lDist.get(c) ?? 0) + q.f(),
  )[0]
  const freeAxis = (c: number, cells: number[]) =>
    q.ranked(dirs, (t) => +!cells.includes(walk(c, opp(t))) + q.f())[0]
  let cores: VCS[] = [
    stair,
    { c: fcore, k: 2, axis: q.pick(dirs), type: 'CORE' },
    { c: ladder, k: -2, axis: freeAxis(ladder, lower), type: 'LADDER' },
    { c: lift, k: 0, axis: freeAxis(lift, main), type: 'LIFT' },
  ]
  const backSites = lower.filter(
    (c) => c !== ladder && c !== seal && ![lift, flight, fcore, dock, landing].includes(c) && !wing.includes(c),
  )
  let freeSeal = false
  if (backSites.length && (pattern === 'braid' || pattern === 'hub' || q.chance(0.4))) {
    const back = q.ranked(backSites, (c) => (lDist.get(c) ?? 0) + q.f())[0]
    let alternate: Vertical = q.chance(0.56) ? 'FLIGHT' : 'LADDER'
    cores.push({ c: back, k: -2, axis: freeAxis(back, lower), type: alternate })
    dry.add(back)
    if (pattern === 'hub' && lower.length > 4 && q.chance(0.74)) {
      // High water leaves one dry route to the relic. Draining exposes a faster return.
      let chain = [seal],
        dd = flood(back, (c) => nb(c).filter((n) => lower.includes(n)))
      while (chain.at(-1) !== back) {
        let c = chain.at(-1)!,
          u = nb(c).find((n) => lower.includes(n) && dd.get(n) === dd.get(c)! - 1)
        if (u == null) break
        chain.push(u)
      }
      if (new Set([...dry, ...chain]).size < lower.length) {
        for (let c of chain) dry.add(c)
        freeSeal = true
      }
    }
  } else if (q.chance(0.8)) {
    let fa = main.filter(
      (c) => ![dock, ladder, lift, flight].includes(c) && nb(c).some((i) => !main.includes(i)),
    )
    if (fa.length) {
      let c = q.pick(fa)
      cores.push({ c, k: 0, type: 'FacadeStair', axis: freeAxis(c, main) })
    }
  }
  const reserved = cores.map((h) => h.c)
  // Multi-volume parcels. A roof can be a traversable floor under a different volume above.
  let open = base.filter((c) => !main.includes(c) && !wing.includes(c))
  let low = r
    .shuffle(
      open.filter(
        (c) =>
          c !== shaft &&
          !reserved.includes(c) &&
          nb(c).some((n) => main.includes(n) && !reserved.includes(n)) &&
          nb(c).some((n) => open.includes(n)),
      ),
    )
    .slice(0, 1)
  open = open.filter((c) => !low.includes(c))
  let pumpCandidate = walk(flight, (fd + 1) % 4),
    entryNear = walk(flight, (fd + 3) % 4)
  if (
    !base.includes(pumpCandidate) ||
    reserved.includes(pumpCandidate) ||
    pumpCandidate === dock ||
    pumpCandidate === beacon
  )
    pumpCandidate = q.pick(base.filter((c) => !reserved.includes(c) && c !== entryNear && c !== shaft))
  const pump = pumpCandidate
  let entry = q.ranked(
    base.filter((c) => !reserved.includes(c) && c !== pump && c !== dock && c !== shaft && !low.includes(c)),
    (c) => 0.7 * man(grid, c, pump) - 0.79 * man(grid, c, entryNear) + q.f() * 2 + (open.includes(c) ? 0.7 : 0),
  )[0]
  let edits: Rewrite[] = []
  let H = all.map((c) => {
    if (!base.includes(c)) return -4
    if (open.includes(c)) return 0
    if (low.includes(c)) return 1
    if (top.includes(c)) return c === beacon || c === fcore ? 4 : potential[c] > 0.58 ? 6 : 4
    if ([dock, landing, flight, lift].includes(c) || cores.some((u) => u.type === 'FacadeStair' && u.c === c))
      return 2
    return potential[c] + r.real(-0.46, 0.4) > 0.61 ? r.pick([4, 4, 5, 6]) : 2
  })
  for (const u of cores.filter((s) => s.type === 'FacadeStair')) {
    const edgeDirs = dirs.filter((a) => {
      let c = walk(u.c, a)
      return c < 0 || H[c] <= 0
    })
    if (!edgeDirs.length) {
      u.type = 'FLIGHT'
      continue
    }
    u.front = q.ranked(edgeDirs, (i) => Number(walk(u.c, i) < 0) + q.f())[0]
    u.axis = (u.front + 1) % 4
    edits.push({ op: 'ArcadedFront', cells: [u.c], layer: u.k })
  }
  let volumes: Volume[] = [],
    slabs: Slot[] = [],
    links: Link[] = []
  function floor(c: number, k: number, top: number, wet = false, annex = false) {
    const kind = k < top ? 'INDOOR' : k === 0 ? 'OPEN' : 'TERRACE'
    volumes.push({ c, k, kind, top, wet, annex })
    if (k !== 0) slabs.push({ c, k })
  }
  for (let c of lower) floor(c, -2, 0, !dry.has(c))
  for (let c of base) floor(c, 0, Math.min(2, H[c]))
  for (let c of low) floor(c, 1, 1)
  for (let c of main) floor(c, 2, H[c])
  for (let c of wing) floor(c, 2, top.includes(c) ? 4 : H[c], false, true)
  for (let c of top) floor(c, 4, H[c], false, true)
  let isOutside = (c: number, k: number) => H[c] === k
  const joined = new Set<string>()
  function link(a: Slot, b: Slot, type: LinkType, emergent = false, secret = false) {
    let id = 'p' + a.k + '_' + b.k + '_' + edgeKey(a.c, b.c)
    if (joined.has(id)) return
    joined.add(id)
    let width =
      type === 'door' || type === 'latch'
        ? q.real(1.87, 2.75)
        : type === 'arch'
          ? q.real(3.7, 5.1)
          : type === 'open'
            ? q.real(4.1, 5.88)
            : 1.6
    links.push({
      id,
      a,
      b,
      type,
      width: round(width),
      offset: round(q.real(-0.9, 0.9)),
      window: round(q.real(-1.32, 1.32)),
      emergent,
      secret,
    })
  }
  let G = weave(grid, q, base, entry, 0, pattern, edits, new Set(open))
  let canLatch = G.joins.filter(
    (j) =>
      j.delta >= 3 &&
      !reserved.includes(j.a) &&
      !reserved.includes(j.b) &&
      !(open.includes(j.a) && open.includes(j.b)) &&
      !low.includes(j.a) &&
      !low.includes(j.b),
  )
  // Choose the side from which the bolt is reachable *after* the detour.
  let latch = q.ranked(
    canLatch,
    (j) => j.delta - 0.4 * Math.min(man(grid, j.a, entry), man(grid, j.b, entry)),
  )[0]
  if (!latch) {
    let extra = base.flatMap((a) =>
      nb(a)
        .filter(
          (b) =>
            base.includes(b) &&
            a < b &&
            !G.tree.get(a)!.includes(b) &&
            !cores.some((u) => u.type === 'FacadeStair' && (u.c === a || u.c === b)) &&
            !low.includes(a) &&
            !low.includes(b) &&
            !(open.includes(a) && open.includes(b)),
        )
        .map((b) => ({ a, b, op: 'InsertShortcut', delta: flood(a, (c) => G.tree.get(c)!).get(b) ?? 0 })),
    )
    if (extra.length) {
      latch = q.ranked(extra, (e) => e.delta)[0]
      G.joins.push(latch)
      edits.push({ op: latch.op, layer: 0, cells: [latch.a, latch.b] })
    }
  }
  const flightSides = nb(flight).filter((n) => base.includes(n) && orient(grid, flight, n) % 2 !== fd % 2)
  for (let c of flightSides)
    if (!G.tree.get(flight)!.includes(c)) G.joins.push({ a: flight, b: c, op: 'Underpass', delta: 0 })
  const without = flood(entry, (c) =>
    G.tree.get(c)!.filter((n) => !latch || edgeKey(c, n) !== edgeKey(latch.a, latch.b)),
  )
  function wire(set: Join[], k: number) {
    for (let j of set) {
      let { a, b } = j
      if (j === latch) {
        if ((without.get(a) ?? 0) < (without.get(b) ?? 0)) [a, b] = [b, a]
        link(slot(a, k), slot(b, k), 'latch')
        continue
      }
      let outside = isOutside(a, k) && isOutside(b, k)
      link(
        slot(a, k),
        slot(b, k),
        outside
          ? 'open'
          : q.chance(k < 0 ? 0.34 : 0.38) && !reserved.includes(a) && !reserved.includes(b)
            ? 'arch'
            : 'door',
        false,
        j.op === 'CrossConnect' && q.chance(0.4),
      )
    }
  }
  wire(G.joins, 0)
  for (let [cells, k, start] of [
    [lower, -2, ladder],
    [main, 2, flight],
    [wing, 2, landing],
    [top, 4, fcore],
  ] as [number[], number, number][]) {
    let e = weave(
      grid,
      q,
      cells,
      start,
      k,
      q.pick([pattern, 'braid', 'pilgrim']),
      edits,
      new Set(cells.filter((c) => isOutside(c, k))),
    )
    wire(e.joins, k)
  }

  // Independent affordance pass. Edges are proposed from neighbouring exposed surfaces,
  // never by pasting a room template. The final controller rechecks the resulting gaps.
  const extra = root.fork('found')
  for (let c of low) {
    let a = extra.pick(nb(c).filter((i) => open.includes(i))),
      b = extra.pick(nb(c).filter((i) => main.includes(i) && !reserved.includes(i)))
    if (a != null) {
      link(slot(a), slot(c, 1), 'climb', true, true)
      edits.push({ op: 'VerticalFold', layer: 1, cells: [a, c] })
    }
    if (b != null && b !== dock) {
      H[b] = 2
      volumes.find((u) => u.c === b && u.k === 2)!.top = 2
      volumes.find((u) => u.c === b && u.k === 2)!.kind = 'TERRACE'
      link(slot(c, 1), slot(b, 2), 'climb', true, true)
    }
  }
  let roofEdges = links.filter(
    (u) =>
      u.a.k === 2 &&
      u.b.k === 2 &&
      main.includes(u.a.c) &&
      [u.a.c, u.b.c].every((c) => !reserved.includes(c) && c !== dock && !low.some((l) => nb(l).includes(c))),
  )
  let gapped: number[] = []
  for (let gap of extra.shuffle(roofEdges)) {
    let a = gap.a.c,
      b = gap.b.c
    if (gapped.includes(a) || gapped.includes(b)) continue
    // The shaft stays open to the lower passage. Neither the lintel nor a partition may intrude.
    let lowLink = links.find((u) => u.a.k === 0 && u.b.k === 0 && edgeKey(u.a.c, u.b.c) === edgeKey(a, b))
    if (lowLink?.type === 'latch') continue
    if (lowLink) {
      lowLink.type = 'open'
      lowLink.width = 5.8
    } else link(slot(a), slot(b), 'open', true)
    for (let c of [a, b]) {
      H[c] = 2
      let u = volumes.find((u) => u.c === c && u.k === 2)!
      u.kind = 'TERRACE'
      u.top = 2
    }
    gap.type = 'gap'
    gap.requestedGap = round(root.fork('slack/' + gap.id).real(1.18, 2.81))
    gap.width = 1.6
    gap.emergent = true
    gap.offset = round(extra.real(-0.4, 0.4))
    edits.push({ op: 'CutLightwell', layer: 2, cells: [a, b] })
    gapped.push(a, b)
    if (gapped.length >= 4 || extra.chance(0.75)) break
  }
  const drops = main.flatMap((c) =>
    nb(c)
      .filter((n) => open.includes(n) && !reserved.includes(n) && c !== dock && !reserved.includes(c))
      .map((n) => [c, n]),
  )
  for (let [c, n] of extra.shuffle(drops).slice(0, extra.int(2, 5))) {
    // A high indoor wall is pierced by an elevated exit, a roof by a flush coping gap.
    link(slot(c, 2), slot(n), 'drop', true, extra.chance(0.55))
  }
  for (let a of top)
    for (let b of nb(a))
      if (
        wing.includes(b) &&
        !top.includes(b) &&
        H[b] === 2 &&
        b !== landing &&
        !reserved.includes(a) &&
        extra.chance(0.74)
      )
        link(slot(a, 4), slot(b, 2), 'drop', true)
  // Cross-links between wings are deliberately withheld if they would bypass a mandatory state.
  for (let k of [0, 2, -2])
    for (let a of k < 0 ? lower : k ? main : base) {
      for (let b of nb(a))
        if (
          a < b &&
          (k < 0 ? lower : k ? main : base).includes(b) &&
          !joined.has('p' + k + '_' + k + '_' + edgeKey(a, b))
        ) {
          if (
            !reserved.includes(a) &&
            !reserved.includes(b) &&
            !low.includes(a) &&
            !low.includes(b) &&
            !gapped.includes(a) &&
            !gapped.includes(b) &&
            extra.chance(0.17)
          ) {
            link(slot(a, k), slot(b, k), k >= 0 && H[a] === k && H[b] === k ? 'open' : 'breach', true, true)
            edits.push({ op: 'BypassGate', layer: k, cells: [a, b] })
          }
        }
    }
  // A recessed lift / ladder always occupies a free boundary. If there is no such
  // side, use a corner with two unobstructed approaches on the same floor.
  for (let u of cores)
    if (u.type === 'LADDER' || u.type === 'LIFT') {
      const score = (d: number) =>
        links.filter(
          (l) =>
            [l.a, l.b].some((p) => p.c === u.c && (p.k === u.k || p.k === u.k + 2)) &&
            [l.a, l.b].some((p) => p.c === walk(u.c, opp(d))),
        ).length
      u.axis = q.ranked(dirs, (d) => -score(d) + q.f() * 0.1)[0]
    }
  let sizes = (axis: number, n: number) => {
    let res = [0]
    for (let i = 0; i < n; i++) {
      let line = cores.filter((h) => (axis ? Math.floor(h.c / nx) : h.c % nx) === i)
      let min = line.reduce(
        (m, h) =>
          Math.max(
            m,
            h.type === 'LADDER' || h.type === 'LIFT'
              ? 9.5
              : h.axis % 2 === axis
                ? h.type === 'CORE'
                  ? 10.35
                  : 13.3
                : h.type === 'CORE'
                  ? 10.25
                  : 9.1,
          ),
        8.15,
      )
      let w = r.real(min, Math.max(min + 1.05, 11.72))
      res.push(round(res[i] + w, 3))
    }
    return res
  }
  let x = sizes(0, nx),
    z = sizes(1, nz)
  let echo: Slot[] = [],
    excl = new Set([entry, pump, seal, dock, beacon, ...reserved])
  for (let [cells, k] of [
    [main, 2],
    [base, 0],
    [lower, -2],
    [wing, 2],
  ] as [number[], number][]) {
    let options = cells.filter((c) => !excl.has(c) && !low.includes(c) && c !== landing)
    let e = q.ranked(
      options,
      (c) =>
        -links.filter((l) => sid(l.a) === sid(slot(c, k)) || sid(l.b) === sid(slot(c, k))).length + q.f() * 1.6,
    )[0]
    if (e != null) {
      echo.push(slot(e, k))
      excl.add(e)
    }
  }
  let cp =
    q.ranked(
      base.filter((c) => !excl.has(c) && !low.includes(c)),
      (c) => -man(grid, c, ladder) + q.f(),
    )[0] ?? pump
  let sites = {
    entry: slot(entry),
    pump: slot(pump),
    seal: slot(seal, -2),
    bridge: slot(dock, 2),
    beacon: slot(beacon, 4),
    checkpoint: slot(cp),
    echo,
  }
  for (let c of cores)
    edits.push({ op: c.type === 'LIFT' ? 'InsertShortcut' : 'VerticalFold', layer: c.k, cells: [c.c] })
  // Reorder the jobs on independent streams. Some runs begin on a roof or in a dry crypt.
  // In pressure-fed drives players may collect the relic first or drain the well first.
  const jobs = root.fork('episode'),
    protocol = jobs.pick<Genome['protocol']>(['fuse', 'fuse', 'fuse', 'pressure', 'relay'])
  let sky = main.filter((c) => !reserved.includes(c) && c !== dock && c !== pump)
  let chooseUpper = () => slot(jobs.ranked(sky, (t) => man(grid, t, dock) + jobs.f() * 5)[0], 2)
  let accessibleDry = flood(ladder, (c) =>
    nb(c).filter(
      (i) =>
        dry.has(i) &&
        links.some((l) => l.a.k === -2 && l.b.k === -2 && edgeKey(l.a.c, l.b.c) === edgeKey(c, i)),
    ),
  )
  let drySeats = lower.filter((c) => accessibleDry.has(c) && !reserved.includes(c) && c !== seal)
  let entryKind = jobs.f()
  if (sky.length && entryKind < 0.29) sites.entry = chooseUpper()
  else if (entryKind < 0.46 && drySeats.length) sites.entry = slot(jobs.pick(drySeats), -2)
  let pumpSeats = sky.filter((t) => t !== sites.entry.c)
  if (pumpSeats.length && jobs.chance(protocol === 'relay' ? 0.22 : 0.39)) {
    sites.pump = slot(jobs.ranked(pumpSeats, (t) => man(grid, t, ladder) + jobs.f() * 4)[0], 2)
  }
  if (protocol === 'pressure') {
    let safeSeats = sky.filter((c) => c !== sites.entry.c && c !== sites.pump.c)
    if (safeSeats.length) sites.seal = slot(jobs.pick(safeSeats), 2)
    else
      sites.seal = slot(
        jobs.pick(base.filter((c) => !reserved.includes(c) && c !== pump && c !== entry && c !== cp)),
        0,
      )
  }
  if (protocol === 'relay') {
    let receive = wing.filter((c) => c !== landing && c !== fcore && c !== beacon)
    sites.seal = slot(receive.length ? jobs.pick(receive) : landing, 2)
  }
  sites.echo = sites.echo.filter((s) => [sites.entry, sites.pump, sites.seal].every((t) => sid(s) !== sid(t)))
  if (protocol !== 'fuse' && !sites.echo.some((t) => t.k === -2)) sites.echo.push(slot(seal, -2))
  let loggias: { c: number; axis: number }[] = []
  let occupied = new Set([
    ...reserved,
    dock,
    landing,
    ...gapped,
    ...Object.values(sites)
      .flat()
      .map((s) => s.c),
  ])
  let logOptions = volumes.filter(
    (z) =>
      z.k === 2 &&
      !z.annex &&
      !occupied.has(z.c) &&
      z.kind === 'INDOOR' &&
      !links.some((l) => (l.a.c === z.c || l.b.c === z.c) && ['drop', 'climb'].includes(l.type)),
  )
  for (let z of jobs.shuffle(logOptions).slice(0, jobs.int(1, 3))) {
    let axis = jobs.pick(dirs)
    loggias.push({ c: z.c, axis })
    edits.push({ op: 'HollowAtrium', layer: 2, cells: [z.c] })
  }
  let episodes = [
    {
      name: '引航火',
      entry: sid(sites.entry),
      tease: 'beacon',
      obstacle: 'bridge',
      acquire: 'beacon',
      rejoin: sid(sites.beacon),
      returnPolicy: 'forward',
    },
    {
      name: '南岸断跨',
      entry: sid(sites.entry),
      tease: 'bridge',
      obstacle: 'seal',
      acquire: 'bridge',
      rejoin: sid(slot(landing, 2)),
      returnPolicy: 'alternate',
    },
    {
      name: '海床印',
      entry: sid(sites.pump),
      tease: 'seal',
      obstacle: 'water',
      acquire: 'seal',
      rejoin: sid(slot(ladder)),
      returnPolicy: 'shortcut',
    },
    {
      name: '退潮',
      entry: sid(sites.entry),
      tease: 'pump',
      obstacle: 'water',
      acquire: 'pump',
      rejoin: sid(slot(ladder)),
      returnPolicy: 'forward',
    },
  ] as Genome['episodes']
  // Separate the public approach, the lower branch, and the major crossing.
  // A sightline through a portal can announce any job before its branch.
  if (protocol === 'fuse') {
    episodes[1].entry = sid(sites.seal)
    if (freeSeal) {
      episodes[3].returnPolicy = 'optional'
      episodes[3].entry = sid(sites.pump)
      episodes[2].entry = sid(sites.entry)
      episodes[2].obstacle = 'hidden'
    }
  } else if (protocol === 'relay') {
    episodes[2].entry = sid(sites.pump)
    episodes[2].obstacle = 'bridge'
    episodes[2].rejoin = sid(slot(fcore, 2))
    episodes[1].obstacle = 'water'
  } else {
    episodes[2].entry = sid(sites.entry)
    episodes[2].obstacle = 'hidden'
    episodes[1].entry = sid(sites.pump)
    episodes[1].obstacle = 'pressure'
  }
  for (let i = 0; i < sites.echo.length; i++)
    episodes.push({
      name: '潮录 ' + (i + 1),
      entry: sid(sites.echo[i]),
      tease: 'echo' + i,
      obstacle: 'hidden',
      acquire: 'echo' + i,
      rejoin: sid(sites.echo[i]),
      returnPolicy: 'optional',
    })
  // Ruins are unoccupied foundation fragments outside the main parcel graph.
  let ruins = all.filter((c) => !base.includes(c))
  const genome: Genome = {
    version: '4.1.0',
    galleries: [],
    seed,
    protocol,
    loggias,
    motif,
    pattern,
    style: r.int(0, 3),
    nx,
    nz,
    x,
    z,
    H,
    potential,
    volumes,
    shafts: unique([shaft, ...open.filter((c) => nb(c).filter((n) => H[n] >= 2).length >= 2)]),
    slabs,
    cores,
    links,
    edits,
    bridge: { a: dock, b: landing, shaft, dir: d, inset: round(r.real(1.78, 2.4)) },
    sites,
    episodes,
    golden: [],
    lineage: [],
    glazing: {},
    warp: r.real(-0.07, 0.07),
    ruins,
  }
  genome.galleries = galleries(genome)
  for (let h of genome.galleries) edits.push({ op: 'Cantilever', layer: 2, cells: h.cells })
  return genome
}
