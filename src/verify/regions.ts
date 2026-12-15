import { World, Flags, initFlags, sid } from '../core/types'
import { quantile, round } from '../core/math'
import { adjacency, enabled } from '../motion/nav'

export const checkBit = (a: BigUint64Array, i: number) => !!(a[i >> 6] & (1n << BigInt(i & 63)))
export const markBit = (a: BigUint64Array, i: number) => (a[i >> 6] |= 1n << BigInt(i & 63))
/** 512 bits exactly. Enumerate a word by splitting it into two Uint32 lanes. */
export class Reach512 {
  rows: BigUint64Array
  count: number
  constructor(public nb: number[][]) {
    this.count = nb.length
    this.rows = new BigUint64Array(this.count * 8)
    if (this.count <= 512)
      for (let [i, ns] of nb.entries()) for (let n of ns) this.rows[8 * i + (n >> 6)] |= 1n << BigInt(n & 63)
  }
  reach(start: number) {
    let result = new BigUint64Array(8),
      pending = new BigUint64Array(8)
    if (start < 0 || this.count > 512 || start >= this.count) return result
    markBit(pending, start)
    for (;;) {
      let changed = false
      for (let j = 0; j < 8; j++) {
        let word = pending[j] & ~result[j]
        pending[j] = 0n
        if (!word) continue
        changed = true
        result[j] |= word
        for (let h = 0; h < 2; h++) {
          let lane = Number((word >> BigInt(32 * h)) & 0xffffffffn) >>> 0
          while (lane) {
            let i = (j << 6) + (h << 5) + 31 - Math.clz32(lane & -lane)
            for (let k = 0; k < 8; k++) pending[k] |= this.rows[8 * i + k]
            lane &= lane - 1
          }
        }
      }
      if (!changed) break
    }
    return result
  }
  check(start: number) {
    const visited = new Set([start]),
      bits = this.reach(start)
    for (let a of visited) for (let b of this.nb[a]) visited.add(b)
    let missing = this.nb.map((_, i) => i).filter((i) => visited.has(i) !== checkBit(bits, i))
    return { count: visited.size, missing }
  }
}
export function regions(w: World, shrink = true) {
  const id = new Map<string, number>(),
    members: string[][] = []
  const adj = adjacency(
    w,
    (e) =>
      shrink &&
      !e.one &&
      !e.need &&
      e.water === 3 &&
      !['DOOR', 'ELEVATOR', 'LATCH', 'BRIDGE', 'GAP_JUMP', 'CLIMB', 'LADDER'].includes(e.kind),
  )
  for (let z of w.zones) {
    if (id.has(z.id)) continue
    let component = [z.id],
      i = members.length
    id.set(z.id, i)
    for (let n of component)
      for (let e of adj.get(n) ?? [])
        if (!id.has(e.to)) {
          id.set(e.to, i)
          component.push(e.to)
        }
    members.push(component)
  }
  const graph = members.map(() => [] as { to: number; id: string; need: number; water: number }[])
  for (let e of w.edges) {
    let a = id.get(e.a),
      b = id.get(e.b)
    if (a == null || b == null || a === b) continue
    graph[a].push({ to: b, id: e.id, need: e.need, water: e.water })
    if (!e.one) graph[b].push({ to: a, id: e.id, need: e.need, water: e.water })
  }
  let start = id.get(sid(w.g.sites.entry)) ?? -1,
    end = id.get(sid(w.g.sites.beacon)) ?? -1
  return {
    id,
    members,
    graph,
    start,
    end,
    rows: (f: Flags) => new Reach512(graph.map((ns) => ns.filter((e) => enabled(e, f)).map((e) => e.to))),
  }
}
export function regionBenchmark(w: World, N = 800) {
  let g = regions(w),
    mat = g.rows({ mask: 7, lift: 1, tide: 0 })
  let samples: number[] = []
  for (let i = 0; i < N + 100; i++) {
    const t = performance.now()
    mat.reach(i % mat.count)
    if (i >= 100) samples.push(performance.now() - t)
  }
  return {
    n: mat.count,
    uncompressed: w.zones.length,
    N,
    warmup: 100,
    p50ms: round(quantile(samples, 0.5), 6),
    p95ms: round(quantile(samples, 0.95), 6),
    maxms: round(Math.max(...samples), 6),
    equivalent: mat.nb.every((_, i) => !mat.check(i).missing.length),
  }
}
