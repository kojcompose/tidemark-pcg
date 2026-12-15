import { Heap, add, sub, v, V, dist, xz, sum, mean, round, unique, pairs, hash, jaccard } from '../core/math'
import { blockBridge, Flags, initFlags, PathStep, Route, Routes, World, Use, sid } from '../core/types'
import { adjacency, enabled, traverse } from '../motion/nav'

export const label = (s: PathStep) => (s.reverse ? '-' : '+') + s.id
type Price = (s: PathStep) => number
const wK = (s: string) => parseInt(s.split('@')[1] ?? '0')
const seconds: Price = (e) => e.cost
const edgesCost = (a: PathStep[]) => sum(a.map(seconds))
export const zonePath = (p: PathStep[]) => (p.length ? [p[0].from, ...p.map((e) => e.to)] : [])
export class Network {
  adj: Map<string, PathStep[]>
  constructor(public w: World) {
    this.adj = adjacency(w)
  }
  shortest(start: string, end: string, state: Flags, price: Price = seconds) {
    if (start === end) return []
    const d = new Map([[start, 0]]),
      prev = new Map<string, PathStep>(),
      heap = new Heap<string>()
    heap.push(start, 0)
    while (heap.a.length) {
      let { t: a, w } = heap.pop()
      if (w !== d.get(a)) continue
      if (a === end) {
        let out: PathStep[] = []
        while (a !== start) {
          let e = prev.get(a)!
          out.unshift(e)
          a = e.from
        }
        return out
      }
      for (let e of this.adj.get(a) ?? []) {
        if (!enabled(e, state)) continue
        let value = price(e) + w
        if (value < (d.get(e.to) ?? Infinity) - 1e-6) {
          d.set(e.to, value)
          prev.set(e.to, e)
          heap.push(e.to, value)
        }
      }
    }
    return undefined
  }
  via(a: string, b: string, f: Flags, step: PathStep, price: Price = seconds) {
    if (!enabled(step, f)) return
    const pre = this.shortest(a, step.from, f, (s) => (s.id === step.id ? Infinity : price(s)))
    const post = this.shortest(step.to, b, f, (s) => (s.id === step.id ? Infinity : price(s)))
    if (pre && post) return [...pre, step, ...post]
  }
}
const evTime = (t: Use) => (t === 'pump' ? 1.6 : t === 'bridge' ? 2.4 : 0.24)
function effect(f: Flags, k: Use) {
  if (k === 'seal') f.mask |= 1
  if (k === 'bridge') f.mask |= 2
  if (k === 'pump') f.tide = 1 - f.tide
  if (k === 'latch') f.mask |= 4
}
export function route(name: string, steps: PathStep[], uses: Route['uses'] = [], init = initFlags()): Route {
  let f = { ...init },
    states: Flags[] = [],
    points: V[] = []
  for (let i = 0; i <= steps.length; i++) {
    for (let u of uses.filter((x) => x.at === i)) effect(f, u.what)
    states.push({ ...f })
    if (i < steps.length) {
      let z = steps[i]
      points.push(...(i ? z.points.slice(1) : z.points))
      if (z.kind === 'ELEVATOR') f.lift = z.reverse ? 0 : 1
    }
  }
  return { name, steps, uses, cost: edgesCost(steps) + sum(uses.map((u) => evTime(u.what))), states, points }
}
export function encode(r: Route) {
  let tokens: string[] = []
  for (let i = 0; i <= r.steps.length; i++) {
    for (let u of r.uses) if (u.at === i) tokens.push('!' + u.what)
    if (i < r.steps.length) tokens.push(label(r.steps[i]))
  }
  return tokens
}
function readGolden(net: Network) {
  let w = net.w,
    s = w.g.sites,
    node = sid(s.entry),
    f = initFlags(),
    p: PathStep[] = [],
    uses: Route['uses'] = []
  if (!w.g.golden.length) return
  for (let id of w.g.golden) {
    if (id[0] === '!') {
      let what = id.slice(1) as Use,
        t = w.things.find((t) => t.id === what)
      if (
        !t ||
        t.zone !== node ||
        (what === 'bridge' && blockBridge(w.g, f)) ||
        (what === 'beacon' && (f.mask & 3) !== 3)
      )
        return
      uses.push({ at: p.length, what })
      effect(f, what)
      continue
    }
    let step = net.adj.get(node)?.find((e) => label(e) === id)
    if (!step || !enabled(step, f)) return
    p.push(step)
    node = step.to
  }
  if (node === sid(s.beacon) && uses.at(-1)?.what === 'beacon') return route('推荐探索', p, uses)
}
function mission(net: Network, mode: 'primary' | 'fast' | 'contrast' | 'return', previous?: Route) {
  const { g } = net.w,
    sites = g.sites,
    f = initFlags(),
    steps: PathStep[] = [],
    uses: Route['uses'] = []
  let node = sid(sites.entry)
  const flank = new Set(previous?.steps.map((s) => s.id))
  const direct = net.shortest(node, sid(sites.seal), f)
  let optional = direct && g.episodes.some((ep) => ep.acquire === 'pump' && ep.returnPolicy === 'optional')
  let events: ('pump' | 'seal' | 'bridge' | 'beacon')[] =
    optional && (mode === 'fast' || mode === 'primary')
      ? ['seal', 'bridge', 'beacon']
      : ['pump', 'seal', 'bridge', 'beacon']
  if (g.protocol === 'relay') events = ['pump', 'bridge', 'seal', 'beacon']
  if (g.protocol === 'pressure') {
    let d1 = net.shortest(node, sid(sites.seal), f),
      d2 = net.shortest(node, sid(sites.pump), f)
    if (d1 && (!d2 || edgesCost(d1) < edgesCost(d2) !== (mode === 'contrast')))
      events = ['seal', 'pump', 'bridge', 'beacon']
  }
  let stair = net.w.cores.find((h) => h.type === 'FLIGHT' && h.p.y === 0)
  for (let key of events) {
    let b = sid(sites[key])
    let past = new Set(steps.map((s) => s.id))
    let price = (s: PathStep) => {
      if (mode === 'fast') return s.cost
      let w = 1
      if (mode === 'contrast' && flank.has(s.id)) w *= 3.2
      if (mode === 'return' && s.kind === 'ELEVATOR') w *= 0.16
      if (mode === 'primary' && s.kind === 'ELEVATOR') w *= 2.25
      if (past.has(s.id)) w *= 1.87
      if (s.kind === 'GAP_JUMP' || s.id.endsWith('/under')) w *= 0.55
      if (s.id.includes('/miss')) w *= 5
      return s.cost * w
    }
    let p = net.shortest(node, b, f, price)
    if (!p) return
    if (mode === 'primary' && stair) {
      let id =
        key === 'bridge' && wK(node) <= 0
          ? stair.id
          : key === 'pump' && sites.pump.k === 0 && wK(node) <= 0
            ? stair.id + '/under'
            : ''
      const e = net.w.edges.find((e) => e.id === id)
      if (e) {
        let alternatives = [false, true]
          .filter((r) => key === 'pump' || !r)
          .map((r) => net.via(node, b, f, traverse(e, r), price))
          .filter((t) => !!t) as PathStep[][]
        alternatives.sort((a, b) => edgesCost(a) - edgesCost(b))
        let chosen = alternatives[0]
        if (chosen && edgesCost(chosen) < edgesCost(p) + 15 && !pairs(chosen).some(([a, b]) => a.id === b.id))
          p = chosen
      }
    }
    steps.push(...p)
    node = b
    uses.push({ at: steps.length, what: key })
    effect(f, key)
  }
  return route(
    { primary: '推荐探索', fast: '快速通行', contrast: '交叉支路', return: '升降回接' }[mode],
    steps,
    uses,
  )
}
export function plan(w: World, allowRepair = false): Routes {
  let net = new Network(w),
    g = w.g
  let primary = readGolden(net)
  if (!primary && (!g.golden.length || allowRepair)) {
    primary = mission(net, 'primary')
    if (primary) {
      if (g.golden.length) g.lineage.push('RepairGolden')
      g.golden = encode(primary)
    }
  }
  if (!primary) {
    w.issues.push({ code: 'GOLDEN', id: 'golden', value: Math.max(1, g.golden.length) })
    primary = route('无解', [])
  }
  const alternatives: Route[] = [],
    optional: Route[] = [],
    secret: Route[] = [],
    recovery: Route[] = []
  for (let k of ['fast', 'contrast', 'return'] as const) {
    let alt = mission(net, k, primary)
    if (
      alt &&
      [primary, ...alternatives].every((r) => r.steps.map(label).join('|') !== alt.steps.map(label).join('|'))
    )
      alternatives.push(alt)
  }
  const f = { mask: 7, tide: 0, lift: 0 },
    home = sid(g.sites.entry)
  const main = new Set(primary.steps.map((e) => e.id))
  // Optional destinations and secret entrances are tested from reachable nodes along the mission.
  for (let t of w.things.filter((t) => t.kind === 'echo')) {
    let best: PathStep[] | undefined
    for (let i = 0; i < primary.steps.length; i++) {
      let start = primary.steps[i].from,
        p = net.shortest(start, t.zone, primary.states[i])
      if (p && p.length && (!best || edgesCost(p) < edgesCost(best))) best = p
    }
    if (best) optional.push(route(t.id, best, [], f))
  }
  for (let e of w.edges.filter((e) => e.emergent && !main.has(e.id) && e.origin !== 'miss')) {
    let p = net.via(home, sid(g.sites.beacon), f, traverse(e))
    if (p) secret.push(route(e.id, p, [], f))
  }
  for (let z of [g.sites.entry, g.sites.checkpoint]) {
    let p = net.shortest(sid(z), sid(g.sites.beacon), f)
    if (p) recovery.push(route('回接 ' + sid(z), p, [], f))
  }
  return { golden: primary, alternatives, optional, secret, recovery }
}
