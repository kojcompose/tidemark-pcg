import { type Genome, blockBridge, sid, MASK_BRIDGE, MASK_LATCH, MASK_SEAL } from '../src/core/types'
import { materialize } from '../src/world/compile'
import { prepare, enabled } from '../src/motion/nav'
import { Player } from '../src/motion/player'
import { plan } from '../src/genome/routes'
import { nearest, Journal, target } from '../src/app/journal'
import { hex } from '../src/core/math'

interface Node {
  zone: string
  mask: number
  tide: number
  cp: boolean
}
const key = (s: Node) => [s.zone, s.mask, s.tide, +s.cp].join('/')
const projected = (s: Node) => [s.zone, s.mask, s.tide].join('/')
type Step = { action: string; to: string; error?: string }
/** Reconstruct a policy over zone centres. The checkpoint bit is retained
 * during expansion (recalls depend on it), then projected out for the HUD.
 * The certified two-sided lift is an unconditional interface. */
export function guidance(g: Genome, detail = false) {
  const w = materialize(structuredClone(g)),
    c = prepare(w)
  plan(w)
  const j = new Journal({ w, c }),
    p = new Player(c)
  const entry = sid(g.sites.entry),
    camp = sid(g.sites.checkpoint)
  const nodes = new Map<string, Node>(),
    visits = new Map<string, Node>()
  function add(s: Node) {
    const k = key(s)
    if (!nodes.has(k)) nodes.set(k, s)
  }
  add({ zone: entry, mask: 0, tide: 1, cp: false })
  function effects(s: Node) {
    const options = new Map<string, Node>()
    const { zone, mask, tide, cp } = s
    for (const a of w.things) {
      if (a.zone !== zone) continue
      if (a.kind === 'pump') options.set(a.id, { ...s, tide: 1 - tide })
      if (a.kind === 'seal' && !(mask & MASK_SEAL) && !(w.byId.get(zone)?.wet && tide))
        options.set(a.id, { ...s, mask: mask | MASK_SEAL })
      if (a.kind === 'bridge' && !(mask & MASK_BRIDGE) && !blockBridge(g, s))
        options.set(a.id, { ...s, mask: mask | MASK_BRIDGE })
      if (a.kind === 'checkpoint' && !cp) options.set(a.id, { ...s, cp: true })
      if (a.kind === 'latch' && !(mask & MASK_LATCH)) options.set(a.id, { ...s, mask: mask | MASK_LATCH })
    }
    return options
  }
  for (const s of nodes.values()) {
    visits.set(projected(s), s)
    add({ ...s, zone: s.cp ? camp : entry })
    for (const next of effects(s).values()) add(next)
    for (const e of j.net.adj.get(s.zone) ?? []) {
      if (enabled(e, { mask: s.mask, tide: s.tide, lift: 0 })) add({ ...s, zone: e.to })
    }
  }
  const policy = new Map<string, Step>()
  const landmarkErrors: string[] = []
  for (const [k, s] of visits) {
    const z = w.byId.get(s.zone)!
    p.p = z.p
    p.f = { mask: s.mask, tide: s.tide, lift: 0 }
    p.cp = s.cp
    const t = target(p).thing
    const local = nearest(p)
    if (local.id !== z.id) landmarkErrors.push(k + ' at ' + local.id)
    const hint = j.guide(p, local, t)
    const fail = (cause: string) => policy.set(k, { action: t.id, to: '', error: cause })
    if (!hint.dest || !hint.note || ![hint.dest.x, hint.dest.y, hint.dest.z].every(Number.isFinite)) {
      fail('no waypoint')
      continue
    }
    if (z.id === t.zone) {
      if (t.kind === 'beacon' && (s.mask & 3) === 3) policy.set(k, { action: 'beacon', to: 'win' })
      else {
        const next = effects(s).get(t.id)
        if (!next) fail('unavailable action')
        else policy.set(k, { action: '!' + t.id, to: projected(next) })
      }
    } else {
      const path = j.net.shortest(s.zone, t.zone, p.f, (step) =>
        step.id.includes('/miss') ? Infinity : step.cost,
      )
      const step = path?.[0]
      if (!step || !step.points.includes(hint.dest)) fail('first step mismatch')
      else
        policy.set(k, { action: (step.reverse ? '-' : '+') + step.id, to: projected({ ...s, zone: step.to }) })
    }
  }
  const errors = new Map<string, string>()
  const depth = new Map<string, number>([['win', 0]])
  for (const start of policy.keys()) {
    let k = start
    const path = new Set<string>()
    while (!depth.has(k)) {
      if (path.has(k)) {
        errors.set(start, 'cycle at ' + k)
        break
      }
      const edge = policy.get(k)
      if (!edge || edge.error) {
        errors.set(start, (edge?.error ?? 'missing state') + ' at ' + k)
        break
      }
      path.add(k)
      k = edge.to
    }
    if (!errors.has(start)) {
      let d = depth.get(k)!
      for (const id of [...path].reverse()) depth.set(id, ++d)
    }
  }
  const max = Math.max(...depth.values())
  const worst = [...depth].find((q) => q[1] === max)![0]
  const trace = []
  for (let k = worst; k !== 'win' && trace.length < policy.size;) {
    const hop = policy.get(k)!
    trace.push({ from: k, ...hop })
    k = hop.to
  }
  return {
    seed: g.seed,
    withCheckpoint: nodes.size,
    states: visits.size,
    wins: depth.size - 1,
    max,
    start: depth.get(projected({ zone: entry, tide: 1, mask: 0, cp: false })),
    hash: hex([...policy]),
    mislocated: landmarkErrors.length,
    stuck: errors.size,
    ...(detail || errors.size || landmarkErrors.length
      ? { trace, examples: [...errors].slice(0, 4), misclassified: landmarkErrors.slice(0, 4) }
      : {}),
  }
}
