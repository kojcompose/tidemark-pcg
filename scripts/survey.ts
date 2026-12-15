import { Worker } from 'node:worker_threads'
import { build } from 'esbuild'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { range, quantile, round, mean, entropy, unique, hash } from '../src/core/math'
import { Metrics } from '../src/evaluate/evaluate'
import { editDistance } from '../src/evaluate/diversity'

const total = Number(process.argv[2] ?? 1000),
  holdout = Number(process.argv[3] ?? 128)
const concurrency = Math.min(total + holdout, Number(process.argv[4] ?? 5))
const source = (
  await build({
    entryPoints: ['scripts/survey-worker.ts'],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node22',
    write: false,
  })
).outputFiles[0].text
mkdirSync('archive', { recursive: true })
type Sample = Metrics & {
  galleries: number
  loggias: number
  protocol: string
  coreTypes: string[]
  boundaries: number
  crossings: number
  adjusted: number
  frames: number
  load: number
  alternatives: number
  R: number
  locks: number
  tests: number
  falls: number
  motionsBad: number
  noDeath: number
  issues: string[]
  routeSig: string[]
  steps: number
  branches: number
  climbs: number
  exposure: number
  visibility: number
  echo: number
  skyOpening: number
  rhythm: { negativeRho: number; sync: number; peaks: number; meters: number }
  side: { ok: boolean; error: string; completed: boolean }
}
let results: Sample[] = [],
  cursor = 0,
  received = 0
let t = Date.now()
await Promise.all(
  range(concurrency).map(
    (k) =>
      new Promise<void>((resolve, reject) => {
        let worker = new Worker(source, { eval: true })
        function next() {
          if (cursor >= total + holdout) {
            worker.terminate().then(() => resolve())
            return
          }
          const i = cursor++
          const seed = (i < total ? 'surge-' : 'sound-') + hash('tide-4.1-frozen/' + i).toString(36)
          worker.postMessage({ i, seed })
        }
        worker.on('message', ({ i, m }) => {
          results[i] = m
          if (++received % 50 === 0)
            console.log(received, '/', total + holdout, Math.round((Date.now() - t) / 1000) + 's')
          next()
        })
        worker.on('error', reject)
        next()
      }),
  ),
)
function freq(items: string[]) {
  const m = new Map<string, number>()
  for (let i of items) m.set(i, (m.get(i) ?? 0) + 1)
  return Object.fromEntries([...m].sort((a, b) => b[1] - a[1]))
}
function stats(a: Sample[]) {
  let n = a.length
  if (!n) return null
  let paths = a.map((s) => s.features.census),
    distance: number[] = [],
    closest = a.map(() => Infinity)
  for (let i = 0; i < n; i++)
    for (let j = 0; j < i; j++) {
      let d = editDistance(paths[i], paths[j])
      distance.push(d)
      closest[i] = Math.min(closest[i], d)
      closest[j] = Math.min(closest[j], d)
    }
  let pass = a.filter((s) => s.valid && s.readable && !s.penalty),
    sign = (k: 'event' | 'structure' | 'trace' | 'sky' | 'walk') => unique(a.map((s) => s.features[k])).length
  let dist = (xs: number[]) => [0.05, 0.5, 0.95].map((q) => round(quantile(xs, q)))
  return {
    n,
    hard: a.filter((s) => s.valid).length,
    fullyQualified: pass.length,
    complete: a.filter((s) => s.primary > 0 && !s.issues.includes('REPLAY')).length,
    zeroLocks: a.filter((s) => s.R > 0 && s.locks === 0 && s.noDeath === s.R).length,
    tests: a.reduce((x, s) => x + s.tests, 0),
    motionFailures: a.reduce((x, s) => x + s.motionsBad, 0),
    observed: freq(a.flatMap((s) => s.issues)),
    sideWitnesses: a.filter((s) => s.side.ok).length,
    sideCompletions: a.filter((s) => s.side.completed).length,
    sideMiss: freq(a.filter((s) => !s.side.ok).map((s) => s.side.error)),
    alternating: a.filter((s) => s.rhythm.negativeRho > 0).length,
    rhythm: dist(a.map((s) => s.rhythm.negativeRho)),
    boundaries: a.reduce((x, s) => x + s.boundaries, 0),
    crossings: a.reduce((x, s) => x + s.crossings, 0),
    adjusted: a.reduce((x, s) => x + s.adjusted, 0),
    galleries: a.filter((s) => s.galleries).length,
    loggias: a.filter((s) => s.loggias).length,
    protocols: freq(a.map((s) => s.protocol)),
    coreTypes: freq(a.flatMap((s) => s.coreTypes)),
    graph: sign('structure'),
    events: sign('event'),
    traces: sign('trace'),
    skylines: sign('sky'),
    walks: sign('walk'),
    family: freq(a.map((s) => s.features.family)),
    motifs: freq(a.map((s) => s.motif)),
    patterns: freq(a.map((s) => s.pattern)),
    alternatives: freq(a.map((s) => String(s.alternatives))),
    nearestDistance: dist(closest),
    pairwiseDistance: dist(distance),
    length: dist(a.map((s) => s.primary)),
    seconds: dist(a.map((s) => s.seconds)),
    quality: dist(a.map((s) => s.quality)),
    Q: Object.fromEntries(
      ['framing', 'pacing', 'loop'].map((k) => [k, dist(a.map((s) => s.Q[k as keyof Sample['Q']]))]),
    ),
    dual: a.filter((s) => s.underFirst).length,
    roomRoof: a.filter((s) => s.roof).length,
    gaps: a.filter((s) => s.gap).length,
  }
}
writeFileSync('archive/survey.json', JSON.stringify(results))
const summary = {
  total,
  holdout,
  threads: concurrency,
  elapsed: (Date.now() - t) / 1000,
  main: stats(results.slice(0, total)),
  reserve: stats(results.slice(total)),
}
writeFileSync('archive/survey-summary.json', JSON.stringify(summary, null, 2))
console.log(summary)
