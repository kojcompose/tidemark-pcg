import { Player } from '../src/motion/player'
import { Collision } from '../src/motion/collision'
import { enabled, prepare } from '../src/motion/nav'
import { type Pulse, inputs } from '../src/motion/replay'
import { materialize } from '../src/world/compile'
import { Genome } from '../src/core/types'
import { strict as assert } from 'node:assert'

/** Read switch deltas from a new controller running the exported input rows,
 * including the cycle back to high water and the checkpoint reset. */
export function history(g: Genome, rows: Pulse[]) {
  const w = materialize(structuredClone(g))
  prepare(w)
  const pl = new Player(new Collision(w))
  const read = () => ({ ...pl.f, cp: pl.cp, echoes: pl.echoes, finished: pl.finished })
  let state = read(),
    front = 0
  const results = []
  for (const pulse of inputs(rows)) {
    pl.tick(pulse)
    while (front < pl.events.length) {
      const action = pl.events[front++]
      if (
        ![
          'bridge',
          'seal',
          'call',
          'LADDER',
          'ELEVATOR',
          'pump',
          'latch',
          'checkpoint',
          'beacon',
          'death',
          'respawn',
        ].includes(action.id) &&
        !action.id.startsWith('echo')
      )
        continue
      const next = read()
      const opened = w.edges.filter((q) => !enabled(q, state) && enabled(q, next)).map((q) => q.id)
      const closed = w.edges.filter((q) => enabled(q, state) && !enabled(q, next)).map((q) => q.id)
      results.push({ id: action.id, tick: action.tick, from: state, to: next, opened, closed, at: action.p })
      state = next
    }
  }
  assert.ok(pl.finished && pl.cp && pl.deaths > 0)
  assert.ok(results.some((e) => e.id === 'pump' && e.closed.length))
  assert.ok(results.some((e) => e.id === 'bridge' && e.opened.length))
  assert.ok(results.some((e) => e.id === 'latch' && e.opened.length))
  assert.ok(results.some((e) => e.id === 'call' && e.from.lift !== e.to.lift))
  return results
}
