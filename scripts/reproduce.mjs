import { readFileSync, writeFileSync, realpathSync, readdirSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { strict as assert } from 'node:assert'
// Compare two complete runs. Source trees and all physical fields must
// match. Never omit the event timing arrays in the search history.
assert.ok(process.argv[2], 'Pass the path of a second project with newly generated artifacts')
const second = realpathSync(resolve(process.argv[2]))
assert.notEqual(second, realpathSync('.'), 'Need a distinct second build')
const surveyOnly = process.argv.includes('--survey')
const sha = (data) => createHash('sha256').update(data).digest('hex')
const get = (path, alt = false) => readFileSync(alt ? join(second, path) : path)
const json = (path, alt = false) => JSON.parse(get(path, alt))
const volatile = new Set([
  'ms',
  'stageTimes',
  'p50ms',
  'p95ms',
  'maxms',
  'elapsed',
  'elapsedSeconds',
  'threads',
  'cpu',
])
const canon = (text) => JSON.stringify(JSON.parse(text), (k, v) => (volatile.has(k) ? undefined : v))
const checks = []
function diff(a, b, path = '') {
  if (Object.is(a, b)) return ''
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object')
    return path + ' ' + String(a).slice(0, 70) + ' vs ' + String(b).slice(0, 70)
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const s = diff(a[k], b[k], path + '/' + k)
    if (s) return s
  }
  return ''
}
function compare(path, normalize = false) {
  const raw = get(path),
    rerun = get(path, true)
  const first = normalize ? canon(raw) : raw,
    other = normalize ? canon(rerun) : rerun
  const a = sha(first),
    b = sha(other)
  if (a !== b)
    throw Error(
      'Mismatch at ' +
        path +
        ' ' +
        (normalize
          ? diff(JSON.parse(first), JSON.parse(other)) || 'keys in different order'
          : 'file bytes changed'),
    )
  checks.push({ path, mode: normalize ? 'json except performance fields' : 'bytes', first: a, rerun: b })
}
const source = []
function walk(dir) {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const path = dir + '/' + name.name
    if (name.isDirectory()) walk(path)
    else source.push(path)
  }
}
for (const dir of ['src', 'assets', 'configs']) walk(dir)
source.push(
  'package-lock.json',
  'tsconfig.json',
  ...[
    'generate.ts',
    'returns.ts',
    'reference.ts',
    'survey-worker.ts',
    'survey.ts',
    'illumination.ts',
    'check-guide.ts',
    'guidance.ts',
    'build.mjs',
  ].map((x) => 'scripts/' + x),
)
const sourceHashes = []
for (const f of source.sort()) {
  const h = sha(get(f))
  assert.equal(h, sha(get(f, true)), f)
  sourceHashes.push(h + '  ' + f)
}
const info = (alt) => {
  const s = json('archive/survey-summary.json', alt)
  return { workers: s.threads, main: s.total, holdout: s.holdout, seconds: s.elapsed }
}
const runs = [info(false), info(true)]
compare('archive/survey-summary.json', true)
compare('archive/survey.json', true)
console.log('All survey rows reproduced', runs)
if (surveyOnly) process.exit(0)
for (const f of ['population', 'finalists', 'return-gates', 'run']) compare('archive/' + f + '.json', true)
for (const f of ['guidance', 'search-log']) compare('archive/' + f + '.json')
compare('cases/index.json', true)
const cases = json('cases/index.json')
for (const { id } of cases) {
  assert.match(id, /^[a-z0-9-]+$/)
  for (const name of [
    'genome.json',
    'world.json',
    'rejoin.json',
    'lighting.bin',
    'expedition.json',
    'motions.json',
    'alternatives.json',
    'replay.json',
    'raster.json',
  ])
    compare('cases/' + id + '/' + name)
  for (const name of ['validation.json', 'lighting.json']) compare('cases/' + id + '/' + name, true)
}
compare('dist/index.html')
const n = checks.filter((t) => t.mode === 'bytes').length
const result = {
  runs,
  source: { count: sourceHashes.length, sha256: sha(sourceHashes.join('\n')) },
  game: sha(get('dist/index.html')),
  seeds: cases.map((c) => c.id),
  excludedTimingFields: [...volatile],
  byteIdentical: n,
  normalizedIdentical: checks.length - n,
  checks,
}
mkdirSync('reports', { recursive: true })
writeFileSync('reports/reproduction.json', JSON.stringify(result, null, 2) + '\n')
console.log('Matched', n, 'raw and', checks.length - n, 'performance-normalized files. SHA-256', result.game)
