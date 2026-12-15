import { strict as assert } from 'node:assert'
import { makeGenome } from '../src/genome/grammar'
import { evaluate, type Metrics } from '../src/evaluate/evaluate'
import { editDistance } from '../src/evaluate/diversity'
import { quantile, round, dist, unique } from '../src/core/math'

type Observation = Metrics & { protocol: string; eventRoute: string[] }
const quantiles = (a: number[]) => [0.05, 0.5, 0.95].map((q) => round(quantile(a, q)))
const family = (row: Observation) => {
  const g = makeGenome(row.seed)
  return [g.nx, g.nz, row.motif, row.pattern, row.protocol, ...row.eventRoute].join('/')
}
function pairs(a: Observation[]) {
  return a.flatMap((x, i) =>
    a.slice(0, i).map((y, j) => ({
      i: j,
      j: i,
      d: round(editDistance(x.features.census, y.features.census), 5),
      sameWalk: x.features.walk === y.features.walk,
    })),
  )
}
/** Fix grid count, silhouette motif, growth preference, puzzle protocol and
 * main event order. This analysis never writes to the elite archive. */
export function controlled(all: Observation[], count: number) {
  const main = all.slice(0, count),
    hold = all.slice(count)
  const groups = new Map<string, Observation[]>()
  for (const row of main) {
    const key = family(row),
      rows = groups.get(key) ?? []
    rows.push(row)
    groups.set(key, rows)
  }
  const buckets = [...groups].filter(([k, v]) => v.length > 1)
  const data = buckets.flatMap(([, g]) => pairs(g))
  const compressed = new Set(main.map((v) => v.features.walk))
  const unseen = hold.filter((x) => !compressed.has(x.features.walk))
  const repeats = main.reduce(
    (s, row, i) => s + main.slice(0, i).filter((v) => v.features.walk === row.features.walk).length,
    0,
  )
  const summary = {
    groups: groups.size,
    repeatedGroups: buckets.length,
    inGroups: buckets.reduce((v, [, r]) => v + r.length, 0),
    controlledPairs: data.length,
    equalWalks: data.filter((x) => x.sameWalk).length,
    p05MedianP95: data.length ? quantiles(data.map((x) => x.d)) : [],
    allPairs: (count * (count - 1)) / 2,
    repeats,
    distinct: compressed.size,
    holdout: hold.length,
    unseen: unseen.length,
    unseenDistinct: unique(unseen.map((x) => x.features.walk)).length,
  }
  // Largest fully usable comparison group. Equal counts use the first
  // observed key. Distances never take part in choosing the group.
  const eligible = buckets
    .map(([key, rows]) => ({ key, usable: rows.filter((v) => v.readable && v.valid && v.penalty === 0) }))
    .filter((q) => q.usable.length >= 2)
    .sort((a, b) => b.usable.length - a.usable.length)
  if (!eligible.length) return { summary, example: null }
  const { key, usable } = eligible[0]
  const samples = usable.slice(0, 12)
  const distances = pairs(samples).sort((a, b) => a.d - b.d)
  const options = samples.map((row) => {
    const g = makeGenome(row.seed),
      a = evaluate(g, { full: true }),
      r = a.routes.golden
    assert.equal(row.worldHash, a.metrics.worldHash)
    assert.deepEqual(row.features, a.metrics.features)
    assert.deepEqual(
      row.eventRoute,
      r.uses.map((v) => v.what),
    )
    assert.ok(a.metrics.valid && !a.metrics.penalty && a.metrics.readable)
    let length = 0
    const knots = r.points.map((p, i, list) => {
      if (i) length += dist(list[i - 1], p)
      return [round(p.x, 2), round(p.z, 2), round(p.y, 2), round(length, 2)]
    })
    const events = r.uses.map((u) => ({
      what: u.what,
      p: Math.max(
        0,
        r.steps.slice(0, u.at).reduce((n, t) => n + t.points.length - 1, 0),
      ),
    }))
    return {
      seed: row.seed,
      hash: row.worldHash,
      walk: row.features.walk,
      structure: row.features.structure,
      zones: row.zones,
      edges: row.edges,
      family: row.features.family,
      under: row.underFirst,
      roof: row.roof,
      primary: row.primary,
      gap: row.gap,
      x: g.x,
      z: g.z,
      H: g.H,
      knots,
      events,
      meters: round(length, 1),
    }
  })
  return { summary, example: { key, total: usable.length, options, distances } }
}
