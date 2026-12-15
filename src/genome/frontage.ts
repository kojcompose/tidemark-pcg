import { Genome, Walkway, sid, slot } from '../core/types'
import { next } from './grammar'
import { RNG, round, opp } from '../core/math'
/** Find same-bank upper frontages over lower public lanes. Corridors must
 * maintain a free undercroft and never attach across the stateful crossing. */
export function galleries(g: Genome): Walkway[] {
  let r = new RNG('curtains/v4.1/' + g.seed),
    out: Walkway[] = []
  const exclude = new Set([
    g.bridge.a,
    g.bridge.b,
    g.bridge.shaft,
    ...g.cores.filter((c) => c.k >= 0).map((c) => c.c),
    ...g.loggias.map((z) => z.c),
  ])
  for (let l of g.links)
    if (['climb', 'gap', 'drop'].includes(l.type)) {
      if (l.type === 'gap') {
        exclude.add(l.a.c)
        exclude.add(l.b.c)
      }
    }
  const upper = new Set(g.volumes.filter((z) => z.k === 2 && !z.annex && !exclude.has(z.c)).map((z) => z.c))
  for (let c of upper)
    for (let d = 0; d < 4; d++) {
      let cells = [],
        side: number[] = [],
        row = c,
        forward = (d + 1) % 4
      while (upper.has(row) && cells.length < 5) {
        const n = next(g, row, d)
        if (n >= 0 && (g.H[n] > 0 || exclude.has(n))) break
        if (n >= 0 && g.links.some((l) => l.type === 'drop' && l.b.c === n && l.a.c !== row && l.a.k === 2))
          break
        if (
          g.links.some(
            (l) => (l.a.c === row && l.b.c === n && l.a.k >= 2) || (l.b.c === row && l.a.c === n && l.b.k >= 2),
          )
        )
          break
        cells.push(row)
        if (n >= 0) side.push(n)
        if (cells.length >= 2)
          out.push({
            id: 'balcony' + c + '-' + row,
            axis: d,
            cells: cells.slice(),
            over: side.slice(),
            width: round(r.real(2.42, 3.04), 2),
            kind: r.pick(['open', 'arched']),
          })
        row = next(g, row, forward)
      }
    }
  const order = r.ranked(
    out,
    (e) =>
      e.cells.length * 0.45 +
      e.over.length * 0.56 +
      (g.links.some((l) => l.a.k === 2 && l.b.k === 2 && [l.a.c, l.b.c].every((c) => e.cells.includes(c)))
        ? 0
        : 1.35) +
      r.f(),
  )
  let chosen: Walkway[] = [],
    busy = new Set<number>()
  for (let a of order) {
    if ([...a.cells, ...a.over].some((c) => busy.has(c))) continue
    for (let c of [...a.cells, ...a.over]) busy.add(c)
    chosen.push(a)
    if (chosen.length >= 2 || r.chance(0.65)) break
  }
  return chosen
}
