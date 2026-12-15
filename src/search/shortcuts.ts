import { P, dist, sum, round, unique } from '../core/math'
import { initFlags, sid, slot } from '../core/types'
import { edgeKey, near } from '../genome/grammar'
import { Network } from '../genome/routes'
import type { Result } from '../evaluate/evaluate'
import type { Mutation } from './mutations'

/** Generate candidate return doors against real origin/destination pairs.
 * Move a redundant latch to an unopened partition while keeping all traversed
 * edges, locks and the signed Golden list. Approximate trip deltas order the
 * evaluation queue only. The normal compiler, input and state tests still run. */
export function shortcutProposals(parent: Result) {
  const w = parent.w,
    g = w.g,
    net = new Network(w),
    old = g.links.find((l) => l.type === 'latch')
  if (!old || g.golden.some((k) => k === '!latch' || k.slice(1) === old.id)) return []
  const anchors = parent.loops.service
  const cp = sid(g.sites.checkpoint),
    entry = sid(g.sites.entry)
  const wet = initFlags(),
    dry = { mask: 3, lift: 0, tide: 0 }
  const cache = new Map<string, number>()
  const seconds = (start: string, end: string, init = false) => {
    const k = Number(init) + '/' + start + '>' + end
    if (!cache.has(k)) {
      const path = net.shortest(start, end, init ? wet : dry)
      cache.set(k, path ? sum(path.map((v) => v.cost)) : Infinity)
    }
    return cache.get(k)!
  }
  const trips = anchors
    .flatMap((a) => anchors.filter((b) => b !== a).map((b) => ({ a, b, time: seconds(a, b) })))
    .filter((t) => Number.isFinite(t.time))
  const choices: { mutation: Mutation; improved: number; saving: number; fromCP: number; detour: number }[] = []
  const blocked = new Set(
    g.cores.filter((c) => c.type === 'FacadeStair').flatMap((c) => [sid(c), sid(slot(c.c, c.k + 2))]),
  )
  for (const a of g.volumes) {
    if (a.k < 0 || a.k % 2 || a.annex || blocked.has(sid(a))) continue
    for (const col of near(g, a.c)) {
      if (col <= a.c) continue
      const b = g.volumes.find((v) => v.c === col && v.k === a.k && !v.annex)
      if (!b || blocked.has(sid(b)) || (a.kind !== 'INDOOR' && b.kind !== 'INDOOR')) continue
      const key = edgeKey(a.c, b.c)
      if (g.links.some((l) => edgeKey(l.a.c, l.b.c) === key && (l.a.k === a.k || l.b.k === a.k))) continue
      const left = sid(a),
        right = sid(b),
        A = seconds(entry, left, true),
        B = seconds(entry, right, true)
      if (!Number.isFinite(A) || !Number.isFinite(B)) continue
      const direct = dist(w.byId.get(left)!.p, w.byId.get(right)!.p) / P.walk
      const detour = Math.min(seconds(left, right), seconds(right, left)) - direct
      if (!Number.isFinite(detour) || detour < 1) continue
      let total = 0,
        improved = 0,
        fromCP = 0
      for (const t of trips) {
        const via =
          Math.min(seconds(t.a, left) + seconds(right, t.b), seconds(t.a, right) + seconds(left, t.b)) + direct
        if (via >= t.time - 0.01) continue
        const gain = t.time - via
        if (t.a === cp) fromCP = Math.max(fromCP, gain)
        total += gain
        improved++
      }
      if (!improved) continue
      const child = structuredClone(g)
      child.links = child.links.filter((q) => q.id !== old.id)
      const from = slot(A > B ? a.c : b.c, a.k),
        to = slot(A > B ? b.c : a.c, a.k)
      const id = 'p' + a.k + '_' + a.k + '_' + key
      child.links.push({ ...old, id, a: from, b: to, offset: 0 })
      const dirty = unique([old.a.c, old.b.c, a.c, b.c])
      child.edits.push({ op: 'ReturnLatch', layer: a.k, cells: [from.c, to.c] })
      child.lineage.push('ReturnLatch ' + old.id + ' → ' + id)
      const mutation: Mutation = { g: child, op: 'ReturnLatch', dirty, where: id }
      choices.push({ mutation, improved, saving: round(total), fromCP: round(fromCP), detour: round(detour) })
    }
  }
  return choices.sort((a, b) => b.fromCP - a.fromCP || b.saving - a.saving || b.detour - a.detour)
}
