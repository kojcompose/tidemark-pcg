import { strict as assert } from 'node:assert'
import { type Genome, type Flags, MASK_LATCH, live } from '../src/core/types'
import { dist, type V, round, P } from '../src/core/math'
import { prepare } from '../src/motion/nav'
import { capsuleHits } from '../src/motion/collision'
import { Player } from '../src/motion/player'
import { type Pulse, inputs } from '../src/motion/replay'
import { materialize } from '../src/world/compile'

type Trip = { rows: Pulse[]; ticks: number }
interface Trial {
  flags: Flags
  initial: V
  target: V
  latch: string
  direct: Trip
  detour: Trip
  seconds: number
}

/** Negative physical control for the route-cost ablation. Reuse identical
 * input streams in a world differing by only the latch bit. The first
 * divergence must occur at the closed door, before any other interaction. */
export function latchControl(g: Genome, trial: Trial) {
  const w = materialize(structuredClone(g))
  const c = prepare(w)
  const latched = { ...trial.flags, mask: trial.flags.mask & ~MASK_LATCH }
  const body = w.bodies.filter((b) => live(b, latched) !== live(b, trial.flags))
  assert.equal(body.length, 1)
  const door = body[0]
  assert.ok(door.role === 'latch' && live(door, latched))
  assert.ok(w.edges.some((e) => e.id === trial.latch && e.kind === 'LATCH' && e.need & MASK_LATCH))
  const compare = (trip: Trip, shortcut: boolean) => {
    const free = new Player(c, trial.initial),
      shut = new Player(c, trial.initial)
    free.f = { ...trial.flags }
    shut.f = { ...latched }
    let first: { tick: number; open: V; closed: V } | null = null
    let maxSeparation = 0
    for (const row of inputs(trip.rows)) {
      free.tick(row)
      shut.tick(row)
      assert.ok(!(shut.f.mask & MASK_LATCH))
      assert.ok(!capsuleHits(door, shut.p))
      const d = dist(free.p, shut.p)
      maxSeparation = Math.max(d, maxSeparation)
      if (d > 1e-6 && !first) {
        first = { tick: shut.age, open: { ...free.p }, closed: { ...shut.p } }
        assert.ok(capsuleHits(door, free.p), 'Paths diverged outside the door')
      }
    }
    const error = dist(shut.p, trial.target)
    assert.equal(free.age, trip.ticks)
    assert.equal(shut.age, trip.ticks)
    assert.ok(!free.deaths && dist(free.p, trial.target) < 0.17)
    assert.equal(!!first, shortcut)
    assert.ok(shortcut ? error > 0.17 : !shut.deaths && error < 0.17 && maxSeparation === 0)
    return {
      first,
      ticks: shut.age,
      maxSeparation: round(maxSeparation),
      error: round(error),
      end: shut.p,
      deaths: shut.deaths,
    }
  }
  const blocked = compare(trial.direct, true),
    bypass = compare(trial.detour, false)
  const seconds = round((bypass.ticks - trial.direct.ticks) / P.hz)
  assert.equal(seconds, trial.seconds)
  return { body: door.id, latch: trial.latch, latched, blocked, bypass, seconds }
}
