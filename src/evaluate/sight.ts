import { cos, atan2 } from '../core/math'
import {
  P,
  V,
  v,
  clamp,
  cfg,
  unit,
  mix,
  view,
  pi,
  angles,
  flat,
  up,
  add,
  sub,
  xz,
  dot,
  dist,
  len,
  round,
  mean,
  perp,
  cross,
  unique,
  range,
} from '../core/math'
import { Flags, initFlags, World, Route, Routes, PathStep, sid } from '../core/types'
import { RayGrid } from '../world/indices'
import { adjacency, enabled } from '../motion/nav'

export type Shot = {
  index: number
  edge: string
  branch: boolean
  from: string
  to: string
  p: V
  dir: V
  pitch: number
  f: Flags
}
export const rad = pi / 180
export function shots(w: World, routes: Routes) {
  let map = adjacency(w),
    out: Shot[] = [],
    branch: Shot[] = [],
    r = routes.golden
  const selected = new Map(w.edges.map((e) => [e.id, e]))
  function pose(s: PathStep, i: number, other = false) {
    let e = selected.get(s.id)!,
      n = s.reverse ? v(-e.dir.x, 0, -e.dir.z) : e.dir
    let gate = e.gate,
      pts = s.points
    let src = pts[0],
      dest = pts[pts.length - 1],
      h = src.y
    if (s.kind === 'STAIR' || s.kind === 'ELEVATOR' || s.kind === 'LADDER') {
      let j = s.kind === 'STAIR' ? 1 : pts.findIndex((p) => p.act === s.kind)
      gate = pts[Math.max(0, j)]
      n = flat(sub(pts[Math.min(pts.length - 1, j + 1)], gate))
    }
    const approach = flat(sub(gate, src)),
      after = flat(sub(dest, gate))
    let aim = unit(add(n, add(approach, after), 0.19))
    if (!len(aim)) aim = flat(sub(dest, src))
    let pitch = clamp(atan2(dest.y - src.y, Math.max(2, xz(src, dest))), -20 * rad, 15 * rad)
    const p = up(
      add(
        v(gate.x, h, gate.z),
        n,
        -(s.kind === 'GAP_JUMP'
          ? 1.87
          : s.kind === 'CLIMB' && !s.reverse
            ? Math.min(4.26, xz(src, gate))
            : 1.03),
      ),
      P.eye,
    )
    return {
      index: i,
      edge: e.id,
      branch: other,
      from: s.from,
      to: s.to,
      p,
      dir: view(angles(aim).yaw, pitch),
      pitch: round(pitch / rad),
      f: r.states[i],
    }
  }
  for (let i = 0; i < r.steps.length; i++) {
    let s = r.steps[i]
    out.push(pose(s, i))
    for (let alt of map.get(s.from) ?? []) {
      if (
        alt.id === s.id ||
        alt.id === r.steps[i - 1]?.id ||
        !enabled(alt, r.states[i]) ||
        branch.some((b) => b.edge === alt.id)
      )
        continue
      branch.push(pose(alt, i, true))
    }
  }
  let take = Math.min(36, out.length)
  let sampled =
    take < out.length ? range(take).map((j) => out[Math.round((j * (out.length - 1)) / (take - 1))]) : out
  return [...sampled, ...branch.slice(0, 40 - sampled.length)]
}
export function targets(w: World) {
  let pts = w.things.map((t) => ({
    id: t.id,
    p:
      t.kind === 'beacon'
        ? up(t.p, 7.95)
        : t.kind === 'bridge'
          ? up(w.bridge.a, 1.44)
          : up(t.p, t.kind === 'echo' ? 0.85 : 1.16),
    zone: t.zone,
  }))
  for (let h of w.cores) pts.push({ id: h.id, p: up(w.byId.get(h.to)!.p, 1.12), zone: h.to })
  return pts
}
export function inView(o: V, dir: V, p: V, central = false) {
  // Half a sample beyond the outer ray centres bounds the actual 9×5 frustum.
  const d = sub(p, o),
    front = dot(d, dir)
  if (front <= 0) return false
  const right = perp(flat(dir)),
    above = unit(cross(right, dir))
  return (
    Math.abs(dot(d, right)) <= front * 0.195 * (central ? 1.5 : 4.5) &&
    Math.abs(dot(d, above)) <= front * 0.202 * (central ? 1.5 : 2.5)
  )
}
export function framing(w: World, routes: Routes, rays: RayGrid) {
  const poses = shots(w, routes),
    targetsAll = targets(w),
    r = routes.golden
  const stages = new Map<string, number>()
  r.steps.forEach((s, i) => {
    if (!stages.has(s.from)) stages.set(s.from, i)
    if (!stages.has(s.to)) stages.set(s.to, i + 1)
  })
  let frames = poses.map((s) => {
    let right = perp(flat(s.dir)),
      above = unit(cross(right, s.dir)),
      hits: number[] = [],
      depths: number[] = [],
      center: number[] = [],
      border: number[] = []
    let coupons = new Set<string>(),
      coreIds = new Set<string>(),
      across = new Set<string>(),
      source = w.byId.get(s.from)!,
      stage = 0
    let o = s.p
    for (let y = 2; y >= -2; y--)
      for (let x = -4; x <= 4; x++) {
        let d = unit(add(add(s.dir, right, x * 0.195), above, y * 0.202))
        let t = rays.trace(o, d, s.f),
          depth = t.depth,
          body = t.body
        hits.push(t.id)
        depths.push(round(depth, 2))
        let central = Math.abs(x) <= 1 && Math.abs(y) <= 1
        if (central) center.push(depth)
        if (Math.abs(x) === 4 || Math.abs(y) === 2) border.push(depth)
        if (body) {
          const z = w.byId.get(body.owner)
          if (z && (z.k !== source.k || z.kind !== source.kind)) {
            across.add(z.k + '/' + z.kind)
            if ((stages.get(z.id) ?? 0) > s.index + 1 && central) stage = Math.max(stage, 0.6)
          }
          if (body.pick) coupons.add(body.pick)
          if (central && body.pick) coreIds.add(body.pick)
          if (body.role === 'folded' && central) coreIds.add('bridge')
        }
      }
    let seen: string[] = []
    for (let t of targetsAll) {
      if (dist(t.p, o) < 0.56 || !inView(o, s.dir, t.p)) continue
      let ray = rays.trace(o, unit(sub(t.p, o)), s.f, dist(t.p, o))
      if (ray.depth < dist(t.p, o) - 0.26 && ray.body?.pick !== t.id && !coupons.has(t.id)) continue
      seen.push(t.id)
      const z = w.byId.get(t.zone)
      if (z && (z.k !== source.k || z.kind !== source.kind)) across.add(z.k + '/' + z.kind)
      if (inView(o, s.dir, t.p, true)) coreIds.add(t.id)
    }
    seen = unique([...seen, ...coupons])
    for (let id of coreIds) {
      let q = targetsAll.find((t) => t.id === id)
      if (q && (stages.get(q.zone) ?? Infinity) > s.index + 1)
        stage = Math.max(stage, id === 'beacon' ? 1 : id === 'bridge' ? 0.97 : 0.86)
    }
    let delta = mean(center) - mean(border),
      D = clamp(delta / (mean(center) + 0.1)),
      exposure = clamp(across.size / 4)
    let arm = cfg.sampling.arm,
      back = unit(add(v(-s.dir.x, -s.dir.y, -s.dir.z), v(0, 0.12, 0)))
    let armMin = Math.min(
      ...[-0.15, 0, 0.15].map((off) => rays.trace(add(o, right, off), back, s.f, arm).depth),
    )
    return {
      ...s,
      depths,
      hits,
      seen,
      centerIds: [...coreIds],
      across: [...across],
      delta: round(delta),
      central: round(mean(center)),
      border: round(mean(border)),
      stage,
      score: round(clamp(0.5 * D + 0.3 * stage + 0.2 * exposure)),
      retract: round(1 - clamp((armMin - 0.1) / (arm - 0.1))),
    }
  })
  let main = frames.filter((s) => !s.branch)
  let strongest = frames
    .map((f) => f.score)
    .sort((a, b) => b - a)
    .slice(0, Math.ceil(frames.length * 0.28))
  let allSeen = unique(frames.flatMap((f) => f.seen))
  return {
    frames,
    poses,
    allSeen,
    retract: round(mean(main.map((f) => f.retract))),
    score: round(
      clamp(
        0.52 * mean(strongest) +
          0.28 * mean(frames.map((f) => f.score)) +
          (0.2 * allSeen.length) / Math.max(1, targetsAll.length),
      ),
    ),
  }
}
export type Frames = ReturnType<typeof framing>
export function promises(w: World, r: Route, fr: Frames) {
  const zones = [...r.steps.map((s) => s.from), r.steps.at(-1)?.to ?? '']
  const events = w.g.episodes.map((ep) => {
    let entry = zones.indexOf(ep.entry),
      seen = fr.frames.find((x) => !x.branch && x.seen.includes(ep.tease))?.index ?? -1
    const resolve = r.uses.find((u) => u.what === ep.acquire)?.at ?? -1
    const rejoinStep = resolve < 0 ? -1 : zones.indexOf(ep.rejoin, resolve)
    const discovery = seen >= 0 && (entry < 0 || seen < entry) ? 'sight' : entry >= 0 ? 'entry' : 'unseen'
    let start = Math.min(entry < 0 ? Infinity : entry, seen < 0 ? Infinity : seen)
    return {
      ...ep,
      entryStep: entry,
      rejoinStep,
      discovery,
      seen,
      first: Number.isFinite(start) ? start : -1,
      resolve,
    }
  })
  let curve = zones.map(
    (q, i) => events.filter((e) => e.first >= 0 && e.first <= i && (e.resolve < 0 || e.resolve > i)).length,
  )
  const lastLock = Math.max(0, ...r.uses.filter((u) => u.what !== 'beacon').map((u) => u.at))
  // Include the entire main search, including jobs after the crossing.
  // The spawn and the already-unlocked final approach are bookends.
  const start = Math.min(1, curve.length - 1),
    end = Math.min(curve.length, Math.max(start + 1, lastLock))
  let main = curve.slice(start, end)
  return {
    curve,
    events,
    interval: [start, end],
    main,
    inBand: round(main.filter((x) => x >= 2 && x <= 4).length / Math.max(1, main.length)),
  }
}
export function mechanismReadback(w: World, rays: RayGrid) {
  let out = w.things
    .filter((t) => ['pump', 'bridge', 'latch'].includes(t.kind))
    .map((t) => {
      let o = up(t.kind === 'latch' ? add(t.p, t.face, -1.15) : t.at, P.eye)
      const direct = rays.sees(o, t.target, initFlags(), t.kind === 'latch' ? 0.22 : 0.066)
      const visible = t.route.slice(0, 2).filter((p) => rays.sees(o, p, initFlags(), 0.042)).length
      const distance = t.route.reduce((s, p, i) => s + (i ? dist(t.route[i - 1], p) : 0), 0)
      const error = t.route.length ? dist(t.route.at(-1)!, t.target) : 0
      const line = t.route.length >= 2 && visible > 0 && error < 0.01 && Number.isFinite(distance)
      return {
        id: t.id,
        source: o,
        target: t.target,
        direct,
        line,
        ok: direct || line,
        visible,
        conduitMetres: round(distance),
        endpointError: round(error),
      }
    })
  for (let h of w.triggers.filter((t) => t.type === 'ELEVATOR')) {
    for (let p of [h.a, h.b]) {
      let target = add(p, h.n, -1.28),
        o = up(p, P.eye)
      let direct = rays.sees(o, target, { mask: 0, lift: +(p.y > 0), tide: 0 }, 0.18)
      out.push({
        id: h.id + '/' + p.y,
        source: o,
        target,
        direct,
        line: false,
        ok: direct,
        visible: 0,
        conduitMetres: 0,
        endpointError: 0,
      })
    }
  }
  return out
}
