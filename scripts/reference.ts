import type { World } from '../src/core/types'
/**
 * Verification oracle for exported levels. Keep this implementation separate:
 * no region contraction, integer encoding, runtime guards or shared transition
 * helpers. Enumerate explicit door, elevator, checkpoint and water states and
 * find winning states by fixed-point iteration on forward adjacency.
 */
type Position = {
  zone: string
  seal: boolean
  lowered: boolean
  shortcut: boolean
  wet: boolean
  pad: boolean
  upstairs: boolean
}
const key = (p: Position) => [p.zone, p.seal, p.lowered, p.shortcut, p.wet, p.pad, p.upstairs].join('|')
export function reference(w: World, breakSeal = false) {
  const sites = new Map(w.things.map((t) => [t.id, t.zone]))
  const start = w.g.sites.entry.c + '@' + w.g.sites.entry.k
  const queue: Position[] = [],
    edges: { end: string; reset: boolean }[][] = []
  const visited = new Map<string, number>(),
    goals = new Set<string>()
  let resets = 0,
    arcs = 0
  function add(p: Position) {
    const k = key(p)
    if (!visited.has(k)) {
      visited.set(k, queue.length)
      queue.push(p)
    }
    return k
  }
  if (w.byId.has(start))
    add({ zone: start, seal: false, lowered: false, shortcut: false, wet: true, pad: false, upstairs: false })
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i],
      here = (id: string) => sites.get(id) === p.zone
    const send = (q: Partial<Position>, reset = false) => {
      const end = add({ ...p, ...q })
      edges[i].push({ end, reset })
      arcs++
      if (reset) resets++
    }
    const recall = () => {
      const zone = p.pad ? sites.get('checkpoint') : start
      if (zone && (!p.wet || !w.byId.get(zone)?.wet)) send({ zone }, true)
    }
    edges.push([])
    if (here('beacon') && p.seal && p.lowered) goals.add(key(p))
    if (here('pump')) send({ wet: !p.wet })
    if (here('seal') && !p.seal && !(p.pad && breakSeal) && !(p.wet && w.byId.get(p.zone)?.wet))
      send({ seal: true })
    const protocol = w.g.protocol
    const mayLower = protocol === 'relay' ? !p.wet : protocol === 'pressure' ? !p.wet && p.seal : p.seal
    if (here('bridge') && !p.lowered && mayLower) send({ lowered: true })
    if (here('latch') && !p.shortcut) send({ shortcut: true })
    if (here('checkpoint') && !p.pad) send({ pad: true })
    for (const e of w.edges) {
      if (e.a !== p.zone && (e.one || e.b !== p.zone)) continue
      const zone = e.a === p.zone ? e.b : e.a
      if ((e.kind === 'BRIDGE' && !p.lowered) || (e.kind === 'LATCH' && !p.shortcut)) continue
      if (p.wet && (w.byId.get(zone)?.wet || w.byId.get(p.zone)?.wet)) {
        if (w.byId.get(zone)?.wet) recall()
        continue
      }
      if (e.kind === 'ELEVATOR') {
        if (p.upstairs !== (e.b === p.zone)) send({ upstairs: !p.upstairs })
        else send({ upstairs: !p.upstairs, zone })
      } else send({ zone })
    }
    recall()
  }
  function solve(noReset: boolean) {
    const reached = new Set(goals)
    let changed = true,
      passes = 0
    while (changed) {
      changed = false
      passes++
      for (const [k, id] of visited)
        if (!reached.has(k) && edges[id].some((e) => (!noReset || !e.reset) && reached.has(e.end))) {
          reached.add(k)
          changed = true
        }
    }
    return { size: reached.size, passes }
  }
  const full = solve(false),
    live = solve(true)
  return {
    R: visited.size,
    W: full.size,
    win: goals.size,
    arcs,
    resetEdges: resets,
    withoutDeath: live.size,
    iterations: [full.passes, live.passes],
  }
}
export function matches(a: ReturnType<typeof reference>, b: Record<string, any>) {
  return (['R', 'W', 'win', 'arcs', 'resetEdges', 'withoutDeath'] as const).every((k) => a[k] === b[k])
}
