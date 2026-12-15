import { P, V, add, dir, dist, flat, half, mix, pathLength, perp, place, sub, up, v, xz } from '../core/math'
import { ActionKind, Bounds, CellMesh, Edge, Point, StairCase, VCS, Zone } from '../core/types'
import { Builder, mid, size, xyRect } from './shape'

export function edge(
  id: string,
  a: string,
  b: string,
  kind: ActionKind,
  points: Point[],
  gate: V,
  n: V,
  one = false,
): Edge {
  return {
    id,
    a,
    b,
    kind,
    one,
    points,
    gate,
    dir: n,
    cost: cost(points, kind),
    need: 0,
    water: 3,
    emergent: false,
    secret: false,
    width: P.corridor,
  }
}
export const cost = (pts: Point[], k: ActionKind) =>
  pathLength(pts) / P.walk +
    (
      { GAP_JUMP: 0.35, LADDER: 1.65, ELEVATOR: 2.4, CLIMB: 0.85, DROP: 0.4 } as Partial<
        Record<ActionKind, number>
      >
    )[k as ActionKind]! || pathLength(pts) / P.walk
export function flightSolution(rise: number, pitch: number, t = P.thick, h = P.clearance) {
  const length = rise / pitch,
    x0 = (rise - t - h) / pitch
  return {
    length,
    x0,
    opening: [Math.max(0, x0), length],
    pass: [Math.max(0, length - x0), length],
    usable: Math.min(length, x0) >= P.corridor,
  }
}
export function reserve(u: VCS, low: Zone, high: Zone, builder: Builder) {
  const m = builder.mesh,
    owner = builder.owner
  const n = dir[u.axis],
    L = size(low, n),
    W = size(low, perp(n)),
    origin = add(mid(low, low.p.y), n, -L / 2)
  // The arcaded run follows the outside elevation. Its leading foot,
  // stairwell and clear side passage share one transverse offset.
  const p =
    u.type === 'FacadeStair' && u.front != null
      ? add(origin, dir[u.front], Math.max(0, W * 0.5 - (u.span ?? 2.48) * 0.5 - 2.06))
      : origin
  const pt = (s: number, t = 0, y = 0) => place(p, n, s, t, y)
  const rise = high.p.y - low.p.y,
    interval = (a: number, b: number, c: number, d: number) =>
      xyRect(pt((a + b) / 2, (c + d) / 2), n, b - a, d - c)
  const core: StairCase = {
    id: owner,
    type: u.type,
    from: low.id,
    to: high.id,
    p,
    n,
    rise,
    length: L,
    width: W,
    x0: 0,
    pitch: 0,
    cuts: [],
    runs: [],
  }
  m.cores.push(core)
  const rail = (a: V, b: V) => builder.wall(a, b, 0.12, 0.9, 'iron', 'rail')
  function keep(b: Bounds, y0: number, y1: number) {
    // The retained slab above the first steps is outside the reserved void.
    // Only the well itself needs the band above the soffit.
    const soffit = high.p.y - P.thick
    m.reservations.push({ ...b, y0, y1: soffit, owner })
    for (const cut of core.cuts) m.reservations.push({ ...cut, y0: soffit, y1, owner })
  }
  function guides(z: Zone) {
    for (let x of [1.05, L - 1.05])
      for (let t of [1.06 - W / 2, W / 2 - 1.06]) z.travel.push(place(origin, n, x, t, z.k * half - origin.y))
  }
  guides(low)
  guides(high)
  if (u.type === 'FLIGHT' || u.type === 'FacadeStair') {
    // The central strip has its own sloping underside. The upper plate is cut from x0 onward.
    const start = 2.13,
      end = L - 2.13,
      run = u.run ?? end - start,
      finish = start + run,
      w = u.span ?? 2.48
    if (run < 5 || finish > L - 0.95 || w < 1.6 || w > W - 2.4) {
      m.issues.push({
        code: 'STAIR_FIT',
        id: owner,
        value: Math.max(0.01, 5 - run, finish - L + 0.95, 1.6 - w, w - W + 2.4),
      })
      return
    }
    const pitch = rise / run,
      sol = flightSolution(rise, pitch),
      split = start + sol.x0
    const foot = pt(start),
      head = pt(finish, 0, rise),
      top = pt(finish + 1, 0, rise)
    Object.assign(core, { length: run, width: w, pitch, x0: sol.x0 })
    core.cuts.push(interval(split, finish, -w / 2, w / 2))
    core.runs.push({ p: foot, q: head, x0: sol.x0, cut: sol.opening, free: sol.pass })
    keep(interval(start, finish, -w / 2, w / 2), p.y, p.y + rise + P.clearance)
    builder.box(mix(foot, head, 0.5), n, run, w, P.thick, 'step', 'ramp', true, pitch)
    for (let d of [-1, 1]) {
      rail(pt(start, d * (w / 2 - 0.07)), pt(finish, d * (w / 2 - 0.07), rise))
      rail(pt(split, d * (w / 2 + 0.06), rise), pt(finish, d * (w / 2 + 0.06), rise))
    }
    rail(pt(split - 0.06, -w / 2, rise), pt(split - 0.06, w / 2, rise))
    low.p = pt(start - 1)
    high.p = top
    let side = w / 2 + 0.95,
      midUnder = finish - sol.x0 * 0.47
    for (let d of [-1, 1]) {
      low.travel.push(pt(start - 1, side * d), pt(midUnder, d * side), pt(finish + 1, d * side))
      high.travel.push(
        pt(start - 1, side * d, rise),
        pt(midUnder, d * side, rise),
        pt(finish + 1, d * side, rise),
      )
    }
    m.edges.push(edge(owner, low.id, high.id, 'STAIR', [low.p, foot, head, top], foot, n))
    if (sol.usable) {
      const cross = [pt(midUnder, -side), pt(midUnder, side)]
      const tunnel = {
        ...low,
        id: low.id + '/under',
        p: cross[0],
        under: owner,
        travel: low.travel.slice(),
        ports: [],
      }
      core.under = { a: pt(finish - sol.x0), b: pt(finish), cross, width: sol.x0 }
      m.zones.push(tunnel)
      m.edges.push(
        edge(
          owner + '/under',
          tunnel.id,
          low.id,
          'WALK',
          [...cross, pt(start - 1, side), low.p],
          pt(midUnder),
          perp(n),
        ),
      )
      const aisle = edge(
        owner + '/aisle',
        tunnel.id,
        low.id,
        'WALK',
        [tunnel.p, pt(start - 1, -side), low.p],
        pt(start - 1, -side),
        n,
      )
      aisle.emergent = true
      m.edges.push(aisle)
    }
  } else if (u.type === 'CORE') {
    let a = 2.47,
      b = L - 2.55,
      run = b - a,
      h = rise / 2,
      pitch = h / run,
      w = 2.15,
      t = w / 2 + 0.16
    if (run < 3.7 || W < 2 * w + 2.5) {
      m.issues.push({ code: 'CORE_FIT', id: owner, value: Math.max(3.7 - run, 2 * w + 2.5 - W) })
      return
    }
    core.width = w
    core.pitch = pitch
    core.x0 = (rise - P.thick - P.clearance) / pitch
    core.length = 2 * run
    let p0 = pt(a, -t),
      p1 = pt(b, -t, h),
      p2 = pt(b, t, h),
      p3 = pt(a, t, rise)
    for (let [f, e, dirSign, remaining] of [
      [p0, p1, 1, rise],
      [p2, p3, -1, h],
    ] as [V, V, number, number][]) {
      let x0 = (remaining - P.thick - P.clearance) / pitch
      let L0 = h / pitch
      let under0 = Math.max(0, (P.clearance + P.thick - (f.y - p.y)) / pitch)
      core.runs.push({ p: f, q: e, x0, cut: [Math.max(0, x0), L0], free: [under0, L0] })
      if (x0 < L0 - 1e-6) {
        const r = dirSign === 1 ? -t : t
        core.cuts.push(
          interval(
            dirSign === 1 ? a + Math.max(0, x0) : a,
            dirSign === 1 ? b : b - Math.max(0, x0),
            r - w / 2,
            r + w / 2,
          ),
        )
      }
      builder.box(
        mix(f, e, 0.5),
        v(dirSign * n.x, 0, dirSign * n.z),
        run,
        w,
        P.thick,
        'step',
        'ramp',
        true,
        pitch,
      )
      for (let d of [-1, 1]) rail(add(f, perp(n), d * (w / 2 - 0.07)), add(e, perp(n), d * (w / 2 - 0.07)))
    }
    builder.slab(interval(b, L - 0.4, -t - w / 2, t + w / 2), p.y + h, P.thick, 'step', 'turn')
    for (let d of [-1, 1]) {
      rail(pt(b, d * (t + w / 2), h), pt(L - 0.37, d * (t + w / 2), h))
      rail(pt(a, t + d * (w / 2 + 0.06), rise), pt(b, t + d * (w / 2 + 0.06), rise))
    }
    rail(pt(L - 0.42, -t - w / 2, h), pt(L - 0.42, t + w / 2, h))
    rail(pt(b + 0.06, t - w / 2, rise), pt(b + 0.06, t + w / 2, rise))
    keep(interval(a, L - 0.4, -t - w / 2, t + w / 2), p.y, p.y + rise + P.clearance)
    low.p = pt(a - 1, -t)
    high.p = pt(a - 1, t, rise)
    for (let d of [-1, 1]) {
      low.travel.push(pt(a - 1, d * (t + w / 2 + 0.7)), pt(b + 1, d * (t + w / 2 + 0.7)))
      high.travel.push(pt(a - 1, d * (t + w / 2 + 0.7), rise), pt(b + 1, d * (t + w / 2 + 0.7), rise))
    }
    m.edges.push(
      edge(
        owner,
        low.id,
        high.id,
        'STAIR',
        [low.p, p0, p1, pt(b + 1, -t, h), pt(b + 1, t, h), p2, p3, high.p],
        p0,
        n,
      ),
    )
  } else {
    const lift = u.type === 'LIFT',
      w = lift ? 2.52 : 1.82
    const start = 0.55,
      end = start + (lift ? 2.5 : 1.8),
      t = -W / 2 + 0.65 + w * 0.5
    const b = interval(start, end, t - w / 2, t + w / 2)
    keep(b, p.y, p.y + rise + P.clearance)
    core.cuts.push(b)
    core.width = w
    core.length = end - start
    const front = pt(end + 0.86, t),
      exit = up(front, rise),
      insideBottom = pt((start + end) * 0.5, t)
    const top = up(insideBottom, rise)
    builder.wall(pt(start, t - w / 2), pt(start, t + w / 2), 0.14, rise + 2.35, 'iron', 'hoist')
    for (let d of [-1, 1]) {
      builder.wall(pt(start, t + (d * w) / 2), pt(end, t + (d * w) / 2), 0.12, rise + 2.35, 'iron', 'hoist')
    }
    if (lift) {
      builder.slab(b, p.y, P.thick, 'deck', 'lift', true).lift = 0
      builder.slab(b, p.y + rise, P.thick, 'deck', 'lift', true).lift = 1
      // The fixed lower floor remains the bottom of the well. Mechanical gates guard both sills.
      for (let i = 0; i < 2; i++) {
        let bar = builder.wall(
          pt(end, t - w / 2, i * rise),
          pt(end, t + w / 2, i * rise),
          0.12,
          1.05,
          'cage',
          'liftDoor',
        )
        bar.lift = 1 - i
      }
    }
    for (let z of [low, high]) {
      let y = half * z.k - p.y
      z.travel.push(
        pt(end + 0.84, t, y),
        pt(end + 0.84, t + w * 0.5 + 0.89, y),
        pt(start + 0.7, t + w * 0.5 + 0.89, y),
      )
    }
    const type = lift ? 'ELEVATOR' : 'LADDER'
    m.triggers.push({ type, a: front, b: exit, n, id: owner })
    m.edges.push(
      edge(
        owner,
        low.id,
        high.id,
        type,
        [low.p, { ...front, act: type }, insideBottom, top, { ...exit, act: type }, high.p],
        front,
        n,
      ),
    )
  }
}
