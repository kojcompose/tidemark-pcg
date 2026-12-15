import { round, sum, mean, pathLength, unique } from '../core/math'
import { World, Edge, PathStep, Route, sid } from '../core/types'
import { Network } from '../genome/routes'

/** A corridor stops at a choice, a goal, a change of traversal mode, a
 * condition or a one-way edge. Each undirected run has a single canonical id. */
export function compress(w: World) {
  const edges = new Map<string, Edge[]>()
  const parent = new Map<string, string>()
  for (const e of w.edges) {
    parent.set(e.id, e.id)
    for (const k of [e.a, e.b]) {
      const group = edges.get(k) ?? []
      group.push(e)
      edges.set(k, group)
    }
  }
  const anchors = new Set([sid(w.g.sites.entry), ...w.things.map((t) => t.zone)])
  function root(id: string): string {
    const up = parent.get(id)
    if (up == null || up === id) return id
    const result = root(up)
    parent.set(id, result)
    return result
  }
  for (const [k, list] of edges) {
    if (anchors.has(k) || list.length !== 2) continue
    if (list.some((e) => e.need || e.one || !['DOOR', 'WALK'].includes(e.kind))) continue
    const [a, b] = list
    if (a.water !== b.water || [a.a, a.b].every((u) => u === b.a || u === b.b)) continue
    const x = root(a.id),
      y = root(b.id)
    if (x < y) parent.set(y, x)
    else parent.set(x, y)
  }
  const groups = new Map<string, string[]>()
  for (const e of w.edges) {
    const k = root(e.id),
      group = groups.get(k) ?? []
    group.push(e.id)
    groups.set(k, group)
  }
  const runs = (steps: PathStep[]) => {
    const segments: { id: string; length: number }[] = []
    for (const e of steps) {
      const id = root(e.id),
        prev = segments.at(-1)
      if (prev?.id === id) prev.length += pathLength(e.points)
      else segments.push({ id, length: pathLength(e.points) })
    }
    return segments
  }
  const overlap = (out: PathStep[], back: PathStep[]) => {
    const first = runs(out),
      second = runs(back)
    const visited = new Set(first.map((m) => m.id))
    const repeat = sum(second.filter((k) => visited.has(k.id)).map((k) => k.length))
    const total = sum(second.map((k) => k.length))
    return {
      outbound: first.map((k) => k.id),
      inbound: second.map((k) => k.id),
      repeat: round(repeat),
      total: round(total),
      nonOverlap: round(1 - repeat / Math.max(0.01, total)),
    }
  }
  return { groups: Object.fromEntries(groups), overlap, ids: (s: PathStep[]) => runs(s).map((m) => m.id) }
}

/** Independent trips between real service points in the drained, open
 * world. A disconnected counterfactual is not counted as a time saving. */
export function consequences(w: World, net: Network, r: Route) {
  const anchors = unique([
    sid(w.g.sites.entry),
    ...w.things.filter((t) => !['latch'].includes(t.kind)).map((t) => t.zone),
  ])
  const cp = sid(w.g.sites.checkpoint)
  const f = { mask: 7, lift: 0, tide: 0 }
  const price = (s: PathStep[]) => sum(s.map((k) => k.cost))
  const after = anchors
    .flatMap((a) => anchors.filter((b) => b !== a).map((b) => ({ a, b, path: net.shortest(a, b, f) })))
    .filter((x) => !!x.path)
  const counterfactual = (edge: Edge) => {
    const rows: { from: string; to: string; direct: number; blocked: number; saved: number }[] = []
    let cut = 0
    for (const { a, b, path } of after) {
      if (!path!.some((s) => s.id === edge.id)) continue
      const no = net.shortest(a, b, f, (s) => (s.id === edge.id ? Infinity : s.cost))
      if (!no) {
        cut++
        continue
      }
      const direct = price(path!),
        blocked = price(no),
        saved = blocked - direct
      if (saved > 0.001)
        rows.push({ from: a, to: b, direct: round(direct), blocked: round(blocked), saved: round(saved) })
    }
    rows.sort((a, b) => b.saved - a.saved)
    const saved = sum(rows.map((m) => m.saved))
    return {
      trips: after.length,
      improved: rows.length,
      cut,
      mean: round(saved / Math.max(1, after.length - cut)),
      total: round(saved),
      best: rows[0],
      fromCheckpoint: rows.find((e) => e.from === cp),
    }
  }
  return { counterfactual, anchors }
}
