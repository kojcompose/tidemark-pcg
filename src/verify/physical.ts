import {
  P,
  V,
  add,
  cfg,
  clamp,
  dir,
  dist,
  dot,
  eps,
  flat,
  half,
  maxJump,
  mix,
  pairs,
  perp,
  place,
  range,
  round,
  sub,
  sum,
  up,
  v,
  xz,
} from '../core/math'
import { Body, Bounds, World, Edge, Flags, Problem, Routes, live, sid } from '../core/types'
import {
  Spatial,
  topAt,
  localS,
  localT,
  distortion,
  axial,
  corners,
  distBox,
  overlaps,
  inside,
  mid,
  size,
} from '../world/shape'
import { CIT, Field, ceiling, headroom, skyExposed, support } from '../world/indices'
import { Collision } from '../motion/collision'
import { Pilot, inputs, witness } from '../motion/replay'
import { Player } from '../motion/player'
import { flightSolution } from '../world/traffic'
import { near } from '../genome/grammar'
import { projectGap } from '../world/compile'
import { boundaryProof } from './boundaries'

function planContact(a: Body, b: Body, tol = 0.002) {
  if (!overlaps(a, b, tol)) return false
  for (let x of [a, b]) {
    let y = x === a ? b : a
    let cos = Math.abs(x.dx * y.dx + x.dz * y.dz),
      sin = Math.abs(x.dx * y.dz - x.dz * y.dx)
    if (
      Math.abs(localS(x, y)) > 0.5 * (x.l + y.l * cos + y.w * sin) + tol ||
      Math.abs(localT(x, y)) > 0.5 * (x.w + y.w * cos + y.l * sin) + tol
    )
      return false
  }
  return true
}
function touches(a: Body, b: Body) {
  if (!planContact(a, b)) return false
  let lo = Math.max(a.x0, b.x0),
    hi = Math.min(a.x1, b.x1),
    f = Math.max(a.z0, b.z0),
    g = Math.min(a.z1, b.z1)
  // The vertical separation is linear, so its extrema on the contact rectangle occur at vertices.
  let d0 = Infinity,
    d1 = -Infinity
  for (let x of [lo, hi])
    for (let z of [f, g]) {
      let d = topAt(a, v(x, 0, z)) - topAt(b, v(x, 0, z))
      d0 = Math.min(d0, d)
      d1 = Math.max(d1, d)
    }
  return d0 <= a.h + 0.005 && d1 >= -b.h - 0.005
}
export function supportProof(w: World, space = new Spatial(w.bodies)) {
  let reached = new Set<Body>(),
    via = new Map<Body, Body>(),
    issues: Problem[] = []
  let group = new Map<string, Body[]>(),
    index = new Map<string, Body>()
  for (let b of w.bodies) {
    let arr = group.get(b.owner) ?? []
    arr.push(b)
    group.set(b.owner, arr)
    index.set(b.id, b)
    if (b.y - b.h <= -8.999) reached.add(b)
  }
  // Flood from grounded footings only. Lintels can transfer laterally within a structural unit.
  // Dynamic gates, ornamental trim and railings cannot serve as bearings for a storey.
  const bearing = new Set([
    'foundation',
    'floor',
    'wall',
    'sill',
    'lintel',
    'ramp',
    'turn',
    'sealedRoof',
    'hoist',
    'drawbridge',
    'cantilever',
    'ledger',
    'arcadePier',
  ])
  for (let b of reached) {
    if (!bearing.has(b.role) && b.role !== 'parapet' && b.role !== 'edge') continue
    let candidates = space.around(b, 0.5 * Math.max(b.x1 - b.x0, b.z1 - b.z0) + 0.05)
    for (let a of candidates) {
      if (reached.has(a) || !overlaps(a, b, 0.01) || !touches(a, b)) continue
      if (a.owner !== b.owner && a.y < b.y - 0.001 && a.role !== 'ramp' && a.role !== 'turn') continue
      if (bearing.has(a.role) && !bearing.has(b.role)) continue
      if (b.role === 'drawbridge' && a.owner !== 'span') continue
      if (a.role === 'floor' && b.role === 'floor' && a.owner !== b.owner) continue
      reached.add(a)
      via.set(a, b)
    }
  }
  for (let b of w.bodies)
    if (!reached.has(b)) {
      issues.push({
        code: 'UNSUPPORTED',
        id: b.id,
        value: round(b.l * b.w),
        at: v(b.x, b.y, b.z),
        note: b.role,
      })
    }
  let bridge = w.bodies.find((b) => b.role === 'drawbridge')
  let anchors = bridge
    ? [w.bridge.a, w.bridge.b].map((p) =>
        w.bodies
          .filter(
            (b) =>
              b.role === 'floor' &&
              b.y === p.y &&
              reached.has(b) &&
              distBox(b, p) < 0.025 &&
              planContact(bridge!, b),
          )
          .map((b) => b.id),
      )
    : [[], []]
  if (anchors.some((list) => !list.length))
    issues.push({ code: 'NO_ABUTMENT', id: 'span', value: anchors.filter((list) => !list.length).length })
  return {
    roots: [...reached].filter((b) => !via.has(b)).length,
    supported: reached.size,
    total: w.bodies.length,
    anchors,
    issues,
    predecessor: Object.fromEntries([...via].map(([a, b]) => [a.id, b.id])),
  }
}
export function coreProof(w: World, cit: CIT) {
  let errors: Problem[] = [],
    checks: {
      name: string
      run: number
      pitch: number
      x0: number
      minimum: number
      free: number[]
      cut: number[]
    }[] = []
  const f = { tide: 0, mask: 7, lift: 0 }
  for (let h of w.cores) {
    for (let r of h.runs) {
      let rise = r.q.y - r.p.y,
        L = xz(r.p, r.q),
        p = rise / L,
        t = h.p.y + h.rise
      let x0 = (t - r.p.y - P.thick - P.clearance) / p
      const sol = flightSolution(t - r.p.y, p)
      const free = Math.max(0, (P.thick + P.clearance - (r.p.y - h.p.y)) / p)
      const cutError =
        Math.abs(sol.x0 - r.x0) +
        Math.abs(r.cut[0] - sol.opening[0]) +
        Math.abs(r.cut[1] - L) +
        Math.abs(p - h.pitch)
      if (cutError > eps) errors.push({ id: h.id, code: 'NOTCH', value: cutError })
      const underError = Math.abs(free - r.free[0]) + Math.abs(L - r.free[1])
      if (underError > eps) errors.push({ id: h.id, code: 'FREE_RUN', value: underError })
      if (h.type !== 'CORE' && sol.usable && !h.under)
        errors.push({ id: h.id, code: 'MISSING_UNDER', value: sol.x0 })
      let minimum = Infinity
      const n = flat(sub(r.q, r.p))
      for (let i of [...range(33).map((x) => x / 32), clamp(x0 / L - 0.00001)])
        for (let a of [-0.68, 0, 0.68]) {
          let b = place(mix(r.p, r.q, i), n, 0, a)
          let H = headroom(cit.at(b, f), b.y + 0.00001)
          minimum = Math.min(minimum, H + 0.00001)
        }
      if (minimum < P.clearance - 0.001)
        errors.push({ id: h.id, code: 'HEADROOM', value: P.clearance - minimum })
      checks.push({
        name: h.id,
        run: round(L),
        pitch: round(p),
        x0: round(x0),
        minimum: round(minimum),
        free: r.free,
        cut: r.cut,
      })
      if (h.under) {
        const err =
          dist(h.under.a, add(r.p, n, free)) +
          dist(h.under.b, up(r.q, -rise)) +
          Math.abs(L - free - h.under.width)
        if (err > eps) errors.push({ id: h.id, code: 'UNDER_RANGE', value: err })
        if (h.under.width < P.corridor)
          errors.push({ id: h.id, code: 'UNDER_WIDTH', value: P.corridor - h.under.width })
        for (let p of [h.under.a, mix(h.under.a, h.under.b, 0.5), add(h.under.b, n, -0.01)]) {
          let clearance = headroom(cit.at(p, f), p.y)
          if (clearance < P.clearance - 0.001)
            errors.push({ id: h.id, code: 'UNDER_CLEAR', value: P.clearance - clearance, at: p })
        }
      }
    }
    for (let cut of h.cuts)
      for (let b of w.bodies)
        if (b.role === 'floor' && b.owner === h.to && overlaps(b, cut, -0.00001))
          errors.push({ id: b.id, code: 'PLATE_INTRUSION', value: 1 })
  }
  let inspected = 0
  for (let r of w.reservations)
    for (let b of w.bodies) {
      if (b.owner === r.owner || !overlaps(r, b, -eps)) continue
      inspected++
      const h = b.l * Math.abs(b.slope) * 0.5
      const overlap = Math.min(b.y + h, r.y1) - Math.max(r.y0, b.y - b.h - h)
      if (overlap > eps)
        errors.push({ id: b.id, code: 'SACRED', value: overlap, note: r.owner + ' / ' + b.role })
    }
  return { checks, errors, inspected, reservations: w.reservations.length }
}
export function schmitt(w: World) {
  const warp = distortion(w.g),
    errors: Problem[] = [],
    tests: { id: string; kind: string; r: number; value: number; limit: number; legal: boolean }[] = []
  function test(id: string, kind: string, value: number, limit: number, can: boolean) {
    let ratio = value / limit,
      legal = can ? ratio <= P.stable + eps : ratio >= P.blocked - eps
    tests.push({ id, kind, r: round(ratio), value: round(value), limit, legal })
    if (!legal) errors.push({ id, code: 'SCHMITT', value: can ? ratio - P.stable : P.blocked - ratio })
  }
  for (let e of w.edges) {
    if (e.kind === 'GAP_JUMP') {
      let a = add(e.gate, e.dir, -e.gap! / 2),
        b = add(e.gate, e.dir, e.gap! / 2)
      test(e.id, 'cross', xz(warp.map(a), warp.map(b)), maxJump, true)
    }
    if (e.kind === 'CLIMB') test(e.id, 'mantle', Math.abs(e.high!), P.mantle, true)
    if (e.kind === 'DROP' && e.high !== undefined) {
      if (-e.high > P.safeDrop) errors.push({ id: e.id, code: 'UNSAFE_DROP', value: -e.high - P.safeDrop })
      if (-e.high >= 2 * half) test(e.id, 'return', -e.high, P.mantle, false)
    }
  }
  const maxBoot = P.jump ** 2 / (2 * P.gravity)
  for (let b of w.bodies.filter((a) => a.role === 'parapet' || a.role === 'edge')) {
    let lip = w.bodies.find((v) => v.owner === b.owner && v.role === 'coping' && planContact(v, b))
    test(b.id, 'parapet', b.h + (lip?.h ?? 0), maxBoot, false)
  }
  let det = warp.determinant,
    stretch = warp.stretch
  if (det < 0.85 || det > 1.15 || stretch[1] > 1.15 || stretch[0] < 0.85)
    errors.push({
      code: 'WARP',
      id: 'warp',
      value: Math.max(0.85 - det, det - 1.15, stretch[1] - 1.15, 0.85 - stretch[0]),
    })
  return {
    tests,
    errors,
    projections: w.g.links.filter((l) => l.type === 'gap').map(projectGap),
    maxJump,
    maxBoot,
    warp: { det, stretch, axis: warp.axis, gradient: warp.gradient },
  }
}
export function validatePhysical(c: Collision, routes: Routes, full = true, save = false) {
  let w = c.w,
    cit = new CIT(w, c.space),
    bearing = supportProof(w, c.space),
    cores = coreProof(w, cit),
    guard = schmitt(w)
  const boundary = boundaryProof(c, save)
  const issues: Problem[] = [
    ...boundary.issues,
    ...w.issues,
    ...bearing.issues,
    ...cores.errors,
    ...guard.errors,
  ]
  const bands = cit.bands()
  const wells: { gate: string; samples: number; obstructed: number }[] = []
  for (const e of w.edges)
    if (e.kind === 'GAP_JUMP') {
      // An unsuccessful launch must be able to fall between both decks:
      // test the vertical path itself, not just each distinct landing node.
      const h = w.byId.get(e.a)?.p.y ?? e.gate.y
      const open = { mask: 7, lift: 0, tide: 0 },
        n = e.dir,
        t = perp(n)
      const check = { gate: e.id, samples: 0, obstructed: 0 }
      const margin = Math.max(0, (e.gap ?? 0) * 0.5 - P.radius - 0.04)
      for (let i of [-margin, 0, margin])
        for (let j of [-0.39, 0, 0.39]) {
          const p = add(add(e.gate, n, i), t, j)
          const column = cit.at(p, open)
          const block = column.solid.find((b) => b.y1 > eps && b.y0 < h - 0.01)
          check.samples++
          if (block) {
            check.obstructed++
            issues.push({
              id: e.id,
              code: 'WELL_BLOCKED',
              value: Math.min(h, block.y1) - Math.max(0, block.y0),
              at: p,
              note: block.owner,
            })
          }
        }
      wells.push(check)
    }
  let airborne = 0
  for (let z of w.zones) {
    const col = cit.at(z.p, { mask: 7, tide: 0, lift: 0 })
    const s = support(col, z.p.y + 0.01)
    if (!s || Math.abs(s.y1 - z.p.y) > 0.01) {
      airborne++
      issues.push({ id: z.id, code: 'ANCHOR', value: 1, at: z.p })
    }
    if (headroom(col, z.p.y) < P.clearance - 0.001)
      issues.push({ id: z.id, code: 'CLEAR', value: P.clearance - headroom(col, z.p.y), at: z.p })
  }
  let motions: ReturnType<typeof witness>[] = [],
    bot = new Pilot(c, undefined, save)
  let ok = bot.run(routes.golden)
  if (!ok || !bot.pl.finished || bot.pl.deaths)
    issues.push({
      id: bot.segments.at(-1)?.id ?? 'entry',
      code: 'REPLAY',
      value: 1,
      note: bot.problem,
      at: bot.pl.p,
    })
  if (full)
    for (let e of w.edges)
      for (let reverse of e.one ? [false] : [false, true]) {
        let t = witness(c, e, reverse, save)
        if (!t.ok) issues.push({ id: e.id, code: 'INPUT', value: 1, note: t.why, at: t.end })
        motions.push(t)
      }
  return { issues, airborne, wells, boundary, guard, bearing, cores, bands, motions, bot, cit }
}
