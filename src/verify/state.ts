import {
  blockBridge,
  World,
  Flags,
  initFlags,
  sid,
  Problem,
  MASK_BRIDGE,
  MASK_LATCH,
  MASK_SEAL,
} from '../core/types'
import { regions } from './regions'
import { round } from '../core/math'

export type Mode = {
  faultSealAfterCP?: boolean
  noCall?: number
  disabled?: string[]
  excludeReset?: boolean
  forceAllBits?: boolean
  noCP?: boolean
}
type S = { r: number; k: number; t: number; cp: number; lift: number }
const code = (s: S) => (((s.r * 8 + s.k) * 2 + s.t) * 2 + s.cp) * 2 + s.lift
type RG = ReturnType<typeof regions>
export type Cert = {
  ids: string[]
  resources: string[]
  states: number
  safe: boolean
  uniform: boolean
  failed: string[]
}
/** Local product of car location and passenger location. Calls are allowed only at
 * landings. Invalid "standing on absent car" tuples are never initial states. */
export function validateLift(noCall?: number) {
  let states = ['0,0', '0,1', '1,0', '1,1', '2,0', '3,1']
  let adj = states.map((id) => {
    let [p, l] = id.split(',').map(Number),
      ar: string[] = []
    if (p >= 2) ar.push(l + ',' + l, 3 - l + ',' + (1 - l))
    else if (p !== l && p !== noCall) ar.push(p + ',' + p)
    else if (p === l) ar.push(p + 2 + ',' + l)
    return ar.map((t) => states.indexOf(t))
  })
  let safe = true,
    uniform = true,
    failed: string[] = []
  const exits = states.map((s, i) => {
    let reach = new Set([i])
    for (let u of reach) for (let t of adj[u]) reach.add(t)
    let pads = [...new Set([...reach].filter((k) => k < 4).map((k) => k >> 1))]
    if (!pads.length) safe = false
    if (pads.length !== 2) {
      uniform = false
      failed.push(s)
    }
    return pads
  })
  return { safe, uniform, failed, exits, states: states.length }
}
function clusters(w: World, opts: Mode) {
  const lifts = w.edges.filter((e) => e.kind === 'ELEVATOR')
  let list: Cert[] = []
  for (let e of lifts) {
    let ids = [e.id],
      res = [e.a, e.b, 'drive/' + e.id]
    let related = list.filter((c) => c.resources.some((k) => res.includes(k)))
    for (let c of related) {
      ids.push(...c.ids)
      res.push(...c.resources)
      list.splice(list.indexOf(c), 1)
    }
    let lc = validateLift(opts.noCall)
    list.push({
      ids,
      resources: [...new Set(res)],
      states: lc.states ** ids.length,
      safe: lc.safe,
      uniform: lc.uniform && ids.length === 1,
      failed: lc.failed,
    })
  }
  return list
}
type ShortMode = 'plus' | 'minus' | 'bit'
function product(w: World, g: RG, short: ShortMode, explicitLift: boolean, opts: Mode) {
  const states: S[] = [],
    rev: number[][] = [],
    revLife: number[][] = [],
    revMinus: number[][] = [],
    index = new Map<number, number>(),
    source: number[] = [],
    op: string[] = [],
    win: number[] = []
  let arcs = 0,
    resets = 0,
    unlicensed = 0
  function visit(s: S, why: string, from = -1, death = false) {
    let id = code(s),
      i = index.get(id)
    if (i === undefined) {
      i = states.length
      index.set(id, i)
      states.push(s)
      source.push(from)
      op.push(why)
      rev.push([])
      revLife.push([])
      revMinus.push([])
    }
    if (from >= 0) {
      rev[i].push(from)
      if (!shortcuts.has(why)) revMinus[i].push(from)
      arcs++
      if (!death) revLife[i].push(from)
      else resets++
    }
  }
  const shortcuts = new Set(w.edges.filter((e) => e.need & MASK_LATCH).map((e) => e.id))
  const thing = (id: string) => g.id.get(w.things.find((t) => t.id === id)?.zone ?? '') ?? -1
  let pump = thing('pump'),
    seal = thing('seal'),
    bridge = thing('bridge'),
    cp = thing('checkpoint'),
    bolt = thing('latch')
  let lift = w.edges.find((e) => e.kind === 'ELEVATOR'),
    lo = g.id.get(lift?.a ?? ''),
    hi = g.id.get(lift?.b ?? '')
  let wet = g.members.map((ms) => ms.some((m) => w.byId.get(m)?.wet))
  let muted = new Set(opts.disabled)
  if (g.start >= 0) visit({ r: g.start, k: 0, t: 1, cp: 0, lift: 0 }, 'entry')
  for (let j = 0; j < states.length; j++) {
    let s = states[j],
      { r, k, t } = s
    if (r === g.end) {
      if ((k & 3) === 3) win.push(j)
      else if (!(k & 2) || w.g.protocol !== 'relay') unlicensed++
    }
    function go(p: Partial<S>, action: string, death = false) {
      visit({ ...s, ...p }, action, j, death)
    }
    function die(why: string) {
      if (opts.excludeReset) return
      let to = s.cp ? cp : g.start
      // Drowned checkpoints must never silently become valid exits.
      if (to >= 0 && !(wet[to] && t)) go({ r: to }, why, true)
    }
    if (r === pump && !muted.has('pump')) go({ t: 1 - t }, 'pump')
    if (r === seal && !(k & 1) && (!t || !wet[r]) && !muted.has('seal') && !(opts.faultSealAfterCP && s.cp))
      go({ k: k | MASK_SEAL }, 'seal')
    if (r === bridge && !blockBridge(w.g, { mask: k, tide: t }) && !(k & 2) && !muted.has('bridge'))
      go({ k: k | MASK_BRIDGE }, 'bridge')
    if (r === cp && !s.cp && !opts.noCP) go({ cp: 1 }, 'checkpoint')
    if (r === bolt && short === 'bit' && !(k & 4)) go({ k: k | MASK_LATCH }, 'latch')
    if (explicitLift && (r === lo || r === hi)) {
      let side = +(r === hi)
      if (s.lift !== side && side !== opts.noCall) go({ lift: side }, 'call')
    }
    for (let e of g.graph[r]) {
      if (muted.has(e.id)) continue
      let keys = k | (short === 'plus' ? MASK_LATCH : 0)
      if ((e.need & keys) !== e.need) continue
      if (!(e.water & (1 << t))) {
        if (wet[e.to]) die('submerged/' + e.id)
        continue
      }
      if (explicitLift && lift && e.id === lift.id) {
        if (s.lift === +(r === hi)) go({ r: e.to, lift: 1 - s.lift }, e.id)
      } else go({ r: e.to }, e.id)
    }
    die('recall')
  }
  return { states, index, rev, revLife, revMinus, win, arcs, resets, unlicensed, source, op }
}
function back(p: ReturnType<typeof product>, life = false) {
  let seen = new Set(p.win)
  for (let q of seen) for (let t of (life ? p.revLife : p.rev)[q]) seen.add(t)
  return seen
}
export function verify(w: World, options: Mode = {}) {
  const t0 = performance.now()
  const g = regions(w, !options.forceAllBits),
    local = clusters(w, options)
  let explicitLift = !!options.forceAllBits || local.some((c) => !c.safe || !c.uniform)
  // To test A, build all vertices reachable in G+ first. Filter A edges from this same
  // graph for CoReach(G-). Re-enumerating from the start in G- could omit new vertices.
  let plus = product(w, g, 'plus', explicitLift, options),
    good = back(plus)
  const shortcuts = new Set(w.edges.filter((e) => e.need & MASK_LATCH).map((e) => e.id))
  let minus = back({ ...plus, rev: plus.revMinus })
  const certificate = minus.size === plus.states.length && plus.states.length > 0
  let explicitA = !!options.forceAllBits || !certificate
  let graph = explicitA ? product(w, g, 'bit', explicitLift, options) : plus
  let W = explicitA ? back(graph) : good,
    noDeath = back(graph, true),
    R = graph.states.length
  let failed = graph.states.findIndex((s, i) => !W.has(i))
  let path: { action: string; zones: string[]; k: number; t: number; cp: number; lift: number }[] = []
  for (let i = failed; i >= 0; i = graph.source[i]) {
    let { r, k, t, cp, lift } = graph.states[i]
    path.unshift({ action: graph.op[i], zones: g.members[r], k, t, cp, lift })
  }
  let visited = new Set(graph.states.flatMap((s) => g.members[s.r]))
  let inaccessible = w.zones.map((n) => n.id).filter((n) => !visited.has(n))
  let bitInitial = g.rows(initFlags()),
    check = g.start < 0 ? { count: 0, missing: [-1] } : bitInitial.check(g.start)
  let cp = w.things.find((t) => t.kind === 'checkpoint')
  let cpSafe = !!cp && !w.byId.get(cp.zone)?.wet
  let problems: Problem[] = []
  function issue(code: string, value: number, id = 'graph') {
    if (value > 0) problems.push({ code, id, value })
  }
  issue('REGION_OVERFLOW', g.members.length - 512)
  issue('BITSET_MISMATCH', check.missing.length)
  issue('SOFTLOCK', R - W.size)
  issue('NEEDS_RESET', W.size - noDeath.size)
  issue('UNREACHABLE', inaccessible.length, inaccessible.join(','))
  issue('BYPASS', graph.unlicensed)
  issue('NO_WIN', +(W.size === 0 || !W.has(0)))
  issue('FLOODED_CP', +!cpSafe)
  issue('LIFT_TRAP', local.filter((c) => !c.safe || !c.uniform).length)
  const result = {
    regions: g.members.length,
    nodes: w.zones.length,
    initial: check.count,
    bitset: !check.missing.length,
    A: {
      shortcuts: shortcuts.size,
      reachPlus: plus.states.length,
      coReachMinus: minus.size,
      certificate,
      enumerated: explicitA,
    },
    B: { mask: [...new Set(graph.states.map((s) => s.k & 3))], bypass: graph.unlicensed },
    C: local,
    D: { groups: 1, states: 2, wetCells: w.water.length, cpSafe },
    R,
    W: W.size,
    win: graph.win.length,
    arcs: graph.arcs,
    resetEdges: graph.resets,
    withoutDeath: noDeath.size,
    needsDeath: W.size - noDeath.size,
    locks: R - W.size,
    inaccessible,
    counterexample: path,
    problems,
    ms: round(performance.now() - t0, 5),
    ok: !problems.length,
  }
  return result
}
