import { Result } from '../evaluate/evaluate'
import { Network, route, label } from '../genome/routes'
import { Edge, Use, World, PathStep, sid, Route } from '../core/types'
import { dist, sub, up, add, xz, angles, round, P } from '../core/math'
import { Pilot } from '../motion/replay'
import { Player, idle } from '../motion/player'
import { traverse } from '../motion/nav'
/** End-to-end optional objectives on the same digital inputs as the user.
 * No cursor rewind or transform writes: the two pump reversals, missed jump
 * and drowning are followed by in-game recovery. */
export function expedition(a: Result, save = true) {
  const net = new Network(a.w),
    bot = new Pilot(a.c, undefined, save),
    pl = bot.pl,
    w = a.w
  let node = sid(w.g.sites.entry),
    error = '',
    checks: string[] = []
  let step = (s: PathStep) => {
    if (error) return
    if (node !== s.from || !bot.step(s)) {
      error = 'move ' + s.id + ' ' + bot.problem
      return
    }
    node = s.to
  }
  function move(to: string) {
    if (error) return
    const path = net.shortest(node, to, pl.f, (s) => (s.id.includes('/miss') ? Infinity : s.cost))
    if (!path) {
      error = 'no route ' + node + ' → ' + to
      return
    }
    for (let s of path) step(s)
  }
  function use(id: string) {
    if (error) return
    let t = w.things.find((u) => u.id === id)
    if (!t) {
      error = 'missing ' + id
      return
    }
    move(t.zone)
    if (error) return
    if (!bot.interact(id)) {
      error = 'action ' + id
      return
    }
    checks.push(id)
  }
  function cross(e: Edge | undefined, rev = false) {
    if (!e || error) return
    let s = traverse(e, rev)
    move(s.from)
    step(s)
    if (!error) checks.push(s.kind + ' ' + s.id)
  }
  use('checkpoint')
  let latch = w.edges.find((e) => e.kind === 'LATCH')
  if (latch && !error) {
    move(latch.a)
    let entry = latch.points.find((p) => p.act === 'LATCH')!
    for (let pt of latch.points.slice(1, latch.points.indexOf(entry) + 1))
      if (!error && !bot.go(pt)) error = bot.problem
    if (!error && bot.interact('latch')) {
      checks.push('latch')
      for (let pt of latch.points.slice(0, latch.points.indexOf(entry)).reverse())
        if (!bot.go(pt)) error = bot.problem
      cross(latch)
    } else if (!error) error = 'latch wait'
  }
  use('pump')
  use('pump')
  // Walk across a submerged threshold. Only the water contact system may trigger respawn.
  if (!error) {
    let frontier = [...net.adj].flatMap(([, es]) =>
      es.filter((e) => !w.byId.get(e.from)!.wet && w.byId.get(e.to)!.wet && e.kind !== 'DROP'),
    )
    let gate = frontier.find((s) => net.shortest(node, s.from, pl.f))
    if (gate) {
      move(gate.from)
      let count = pl.deaths
      for (let p of gate.points.slice(1))
        if (pl.deaths === count && !error && !bot.go(p) && pl.deaths === count) error = bot.problem
      bot.settle()
      if (
        pl.deaths !== count + 1 ||
        dist(pl.p, pl.checkpoint) > 0.15 ||
        pl.events.filter((e) => e.id === 'death').at(-1)?.note !== 'water'
      )
        error = 'checkpoint'
      else {
        bot.problem = ''
        checks.push('drowning → checkpoint')
        node = sid(w.g.sites.checkpoint)
      }
    }
  }
  use('pump')
  let elevate = w.edges.find((e) => e.kind === 'ELEVATOR')
  if (elevate) {
    cross(elevate)
    cross(elevate, true)
    if (!error) {
      // Call the car from the other landing after walking up a different stair.
      let detour = net.shortest(node, elevate.b, pl.f, (s) => (s.kind === 'ELEVATOR' ? Infinity : s.cost))
      if (detour) {
        for (let s of detour) step(s)
        cross(elevate, true)
      }
    }
  }
  for (let kind of ['CLIMB', 'GAP_JUMP', 'DROP'] as const) {
    cross(w.edges.find((e) => e.kind === kind && e.origin !== 'miss' && net.shortest(node, e.a, pl.f)))
  }
  cross(w.edges.find((e) => e.origin === 'miss' && net.shortest(node, e.a, pl.f)))
  for (let h of w.cores.filter((h) => h.under)) {
    for (let k of ['/under', '']) cross(w.edges.find((e) => e.id === h.id + k))
  }
  if (w.g.protocol !== 'relay') use('seal')
  use('bridge')
  if (w.g.protocol === 'relay') use('seal')
  for (let t of w.things.filter((t) => t.kind === 'echo')) use(t.id)
  use('beacon')
  if (!error && !pl.finished) error = 'beacon not reached'
  if (!error && !checks.includes('drowning → checkpoint')) error = 'no reachable drowning witness'
  if (!error && !pl.events.some((e) => e.id === 'call')) error = 'no alternate approach for lift call'
  const ok = !error
  return { ok, error, checks, summary: bot.summary(), rows: bot.rows, trace: bot.trace }
}
