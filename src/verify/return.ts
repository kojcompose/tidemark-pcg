import { round, P, dist } from '../core/math'
import { sid } from '../core/types'
import { Network, route, label } from '../genome/routes'
import { Player } from '../motion/player'
import { Pilot } from '../motion/replay'
import type { Result } from '../evaluate/evaluate'

/** Paired local timing trials. Same endpoints, flags, starting pose and driver.
 * One planner may use the latch, the other excludes it. No position changes
 * after either controller is constructed. The full expedition witnesses how
 * the latch is reached, unbolted and used from a normal initial state. */
export function timeReturn(a: Result, save = false) {
  const w = a.w,
    net = new Network(w)
  const cycle = a.loops.cycles.find((q) => q.kind === 'LATCH')
  if (!cycle) return
  const latch = cycle.id
  const cp = sid(w.g.sites.checkpoint)
  const f = { mask: 7, lift: 0, tide: 0 }
  const trials = [cycle.counter.fromCheckpoint, cycle.counter.best]
  for (const row of trials) {
    if (!row || row.saved <= 1) continue
    const { from, to } = row
    const initial = w.byId.get(from)!.p,
      target = w.byId.get(to)!.p
    const run = (closed: boolean) => {
      const steps = net.shortest(from, to, f, (s) => (closed && s.id === latch ? Infinity : s.cost))
      if (!steps || steps.some((s) => s.id === latch) === closed) return
      const pl = new Player(a.c, initial)
      pl.f = { ...f }
      const driver = new Pilot(a.c, pl, save)
      if (!driver.run(route('return', steps, [], f)) || pl.deaths || dist(pl.p, target) > 0.17) return
      return {
        ticks: pl.age,
        seconds: round(pl.age / P.hz),
        path: steps.map(label),
        error: round(dist(pl.p, target)),
        end: pl.p,
        ...(save ? { rows: driver.rows } : {}),
      }
    }
    const direct = run(false),
      detour = run(true)
    if (direct && detour && detour.ticks > direct.ticks + P.hz) {
      return {
        latch,
        from,
        to,
        initial,
        target,
        flags: f,
        fromCheckpoint: from === cp,
        estimate: row.saved,
        seconds: round((detour.ticks - direct.ticks) / P.hz),
        direct,
        detour,
        coverage: cycle.coverage,
        affected: cycle.counter.improved,
        trips: cycle.counter.trips,
      }
    }
  }
}
