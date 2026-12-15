import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { strict as assert } from 'node:assert'
import sharp from 'sharp'
import { cfg, clamp, round, sum, mean, quantile, hex, unique } from '../src/core/math'
import { motifs } from '../src/core/types'
import { difference } from '../src/evaluate/diversity'
import { drawings } from './drawings'
import { controlled } from './contrast'
import { history } from './events'
import { latchControl } from './latch'
import { guidance } from './guidance'
import { cueSheet } from '../src/motion/cues'
import type { Log } from '../src/search/archive'
import type { Metrics } from '../src/evaluate/evaluate'
const draft = process.argv.includes('--draft')
const out = draft ? '.dev/browsertest' : 'reports'
mkdirSync(out, { recursive: true })
const read = (p: string) => readFileSync(p, 'utf8')
const json = (p: string) => JSON.parse(read(p))
const sha = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex')
const link = (p: string, mime: string) => 'data:' + mime + ';base64,' + readFileSync(p).toString('base64')
type Sample = Metrics & {
  protocol: string
  eventRoute: string[]
  alternatives: number
  falls: number
  climbs: number
  visibility: number
  jumpEdges: number
  rhythm: { negativeRho: number; sync: number; peaks: number; meters: number }
  side: { ok: boolean; error: string }
}
const samples: Sample[] = json('archive/survey.json')
const aggregate = json('archive/survey-summary.json'),
  generation = json('archive/run.json')
const log: Log[] = json('archive/search-log.json'),
  front = json('archive/finalists.json')
const browser = draft ? undefined : json(out + '/browser.json')
if (!draft) {
  assert.equal(browser.sha256, sha('dist/index.html'), 'Rerun npm run smoke on current HTML')
  assert.ok(browser.routes.length && browser.clearances.length === browser.routes.length)
  for (const q of browser.clearances) {
    const route = browser.routes.find((x: any) => x.seed === q.case && x.id === q.id)
    assert.ok(route && route.finished && route.ticks === q.ticks)
    assert.ok(
      q.ok &&
        q.malformed === 0 &&
        q.unique > 0 &&
        q.triangles > 0 &&
        q.candidates >= q.tests &&
        q.candidates > 0,
      'Invalid static audit ' + q.case + ': ' + q.id,
    )
  }
  assert.ok(browser.clearances.some((q: any) => q.tests > 0))
}
let images: Record<string, string> = {}
const crossing = draft ? undefined : json(out + '/crossing.json')
if (crossing) {
  assert.equal(crossing.game, browser.sha256, 'Rerun npm run test:crossing on current HTML')
  for (const record of crossing.verified) {
    assert.ok(record.horizontal < 0.09 && record.clearance >= cfg.physics.clearance)
    for (const shot of record.positions)
      for (const image of shot.images) {
        assert.equal(image.sha256, sha(out + '/' + image.file))
        images[image.file] = link(out + '/' + image.file, 'image/webp')
      }
  }
}
if (browser) for (const entry of browser.art) images[entry.file] = link(out + '/' + entry.file, 'image/webp')
const A = log.filter((row) => row.phase === 'A'),
  B = log.filter((row) => row.phase === 'B')
const freq = (keys: string[]) =>
  Object.fromEntries(
    unique(keys)
      .sort()
      .map((k) => [k, keys.filter((t) => k === t).length]),
  )
const stats = (values: number[]) => [0.05, 0.5, 0.95].map((q) => round(quantile(values, q), 3))
const coverage = (bins: any) =>
  Object.values(bins).reduce(
    (a: any, b: any) => ({
      n: a.n + 1,
      green: a.green + Number(!!b.Feasible),
      red: a.red + Number(!!b.Infeasible),
      both: a.both + Number(!!b.Feasible && !!b.Infeasible),
    }),
    { n: 0, green: 0, red: 0, both: 0 },
  )
const times = Object.fromEntries(
  ['physical', 'sight', 'metrics', 'audit', 'total'].map((k) => [
    k,
    stats(samples.map((s) => s.stageTimes[k as keyof Metrics['stageTimes']])),
  ]),
)
const guideTest = json('archive/guidance.json')
assert.equal(guideTest.data.length, samples.length)
assert.ok(samples.every((t, i) => guideTest.data[i].seed === t.seed))
const contrastStudy = controlled(samples, aggregate.total)
writeFileSync(out + '/diversity.json', JSON.stringify(contrastStudy))
const archive = {
  generation,
  contrastStudy,
  guide: guideTest.summary,
  summary: aggregate,
  times,
  centers: front.centers.length,
  coverage: coverage(front.bins),
  base: coverage(json('archive/population.json').bins),
  A: { n: A.length, locked: A.filter((r) => r.locked).length, changed: A.filter((r) => r.accepted).length },
  B: { n: B.length, locked: B.filter((r) => r.locked).length },
  ops: freq(A.map((s) => s.op)),
  phases: freq(log.map((s) => s.phase)),
  failures: freq(log.flatMap((r) => r.failures)),
  failed: log.filter((r) => r.V > 0).length,
  repair: freq(log.filter((t) => t.phase === 'repair').map((s) => s.op)),
  acceptedRepairs: log.filter((r) => r.phase === 'repair' && r.accepted).length,
  repaired: log.filter((r) => r.phase === 'repair' && r.V === 0 && r.C1 === 0).length,
  moved: log.filter(
    (r) => r.priorTiming && r.op === 'RetimeWindow' && r.timing?.some((v, i) => v !== r.priorTiming![i]),
  ),
  dirty: stats(log.filter((r) => r.dirty.length).map((r) => r.rebuilt.length)),
  lockedMismatch: log.filter((r) => r.failures.includes('LOCK_MISMATCH')).length,
  cloud: samples.map((s) => ({
    bc: s.BC,
    q: s.quality,
    seed: s.seed,
    pass: s.valid && !s.penalty && s.readable,
    m: s.motif,
    hash: s.worldHash,
    playable: s.valid && s.readable,
    raw: s.raw,
    misses: Object.keys(s.C1).filter((k) => s.C1[k] > 0),
    penalty: s.penalty,
    family: s.features.family,
    protocol: s.protocol,
    vertical: s.underFirst,
    roof: s.roof,
    jump: s.gap,
    rawJump: s.jumpEdges,
    rhythm: s.rhythm,
    side: s.side,
    steps: s.primary,
    pacing: s.Q.pacing,
    trial:
      s.valid &&
      !s.penalty &&
      s.readable &&
      s.alternatives >= 1 &&
      s.falls >= 2 &&
      s.climbs > 0 &&
      s.primary >= 23 &&
      s.visibility > 5 &&
      (s.Q.pacing > 0.56 || s.quality > 0.616),
  })),
}

type RecordFrame = { before: number[]; after: number[]; depth: number[]; walk: number[]; ids: number[] }
async function thumbnail(P: RecordFrame, key: 'before' | 'after' | 'depth' | 'walk') {
  const pixels = Buffer.alloc(3 * 4096)
  for (let i = 0; i < 4096; i++) {
    const v = P[key][i],
      dist = clamp(Math.log1p(P.depth[i] * 0.01) / Math.log(87))
    const y = Math.round(255 * clamp(v / 255) ** 0.454545)
    const rgb =
      P.ids[i] < 0
        ? [198, 213, 221]
        : key === 'walk'
          ? v
            ? [224, 178, 86]
            : [42, 66, 75]
          : key === 'depth'
            ? [235 - 210 * dist, 205 - 120 * dist, 145 - 29 * dist]
            : [y, y, y]
    pixels.set(rgb, i * 3)
  }
  const png = await sharp(pixels, { raw: { width: 64, height: 64, channels: 3 } })
    .png()
    .toBuffer()
  return 'data:image/png;base64,' + png.toString('base64')
}
const cards: { name: string; id: string; a: any; [key: string]: unknown }[] = []
for (const { id, name, en, metrics } of json('cases/index.json')) {
  const dir = 'cases/' + id
  const g = json(dir + '/genome.json'),
    world = json(dir + '/world.json'),
    a = json(dir + '/validation.json'),
    l = json(dir + '/lighting.json')
  const motion = json(dir + '/motions.json'),
    files: RecordFrame[] = json(dir + '/raster.json')
  const layout = drawings(dir, g, world, a, name)
  assert.equal(a.metrics.worldHash, metrics.worldHash)
  assert.ok(a.metrics.valid && a.metrics.penalty === 0 && a.audit.pass && a.state.R === a.state.W)
  assert.equal(a.motionCount, motion.length)
  assert.ok(motion.every((r: any) => r.ok && r.inputs.length))
  assert.ok(samples.slice(0, aggregate.total).some((m) => m.seed === id))
  const route = wToSteps(world.routes.golden)
  const raster = []
  for (let [i, t] of files.entries()) {
    const [before, after, depth, walk] = await Promise.all(
      (['before', 'after', 'depth', 'walk'] as const).map((k) => thumbnail(t, k)),
    )
    raster.push({ before, after, depth, walk })
  }
  assert.equal(raster.length, a.frames.length)
  const gold = cueSheet(world.edges, a.replay),
    side = cueSheet(world.edges, a.extended)
  const events = history(g, json(dir + '/expedition.json').rows)
  const physical = latchControl(g, json(dir + '/rejoin.json'))
  assert.equal(physical.seconds, a.shortcut.after.seconds)
  const guide = guidance(g, true)
  assert.deepEqual(
    guideTest.cases.find((t: { seed: string }) => t.seed === id),
    guide,
    'Re-run npm run test:guide on these cases',
  )
  assert.ok(!guide.stuck && !guide.mislocated && guide.states === guide.wins)
  const bookmarks = { gold, side, events, physical, guide }
  writeFileSync(dir + '/cues.json', JSON.stringify(bookmarks, null, 2))
  const stack = crossing?.verified.find((o: { id: string }) => o.id === id)
  if (!draft) assert.ok(stack && stack.positions.length === 2)
  const display = {
    bookmarks,
    stack,
    genome: g,
    lighting: l,
    raster,
    layout,
    route,
    id,
    name,
    en,
    motif: motifs[g.motif as keyof typeof motifs],
    a,
    motions: freq(motion.map((t: any) => world.edges.find((e: any) => e.id === t.id)?.kind)),
    files: [] as { name: string; digest: string }[],
  }
  const evidence = [
    'genome.json',
    'world.json',
    'validation.json',
    'replay.json',
    'rejoin.json',
    'cues.json',
    'expedition.json',
    'alternatives.json',
    'motions.json',
    'raster.json',
    'lighting.bin',
    'lighting.json',
    'events.svg',
    'section.svg',
    'plan.svg',
  ]
  for (const item of evidence) display.files.push({ name: item, digest: sha(dir + '/' + item) })
  writeFileSync(dir + '/sha256.txt', display.files.map((t) => t.digest + '  ' + t.name).join('\n') + '\n')
  cards.push(display)
}
function wToSteps(r: any) {
  return r.steps.map(({ from, to, id, cost, kind }: any, i: number) => ({
    from,
    to,
    id,
    cost,
    kind,
    mask: r.states[i].mask,
    tide: r.states[i].tide,
  }))
}
const comparisons = cards.flatMap((a, i) =>
  cards.slice(0, i).map((b) => ({
    a: b.name,
    b: a.name,
    distance: round(difference(b.a.metrics.features, a.a.metrics.features)),
    distinct: ['event', 'trace', 'sky'].every((k) => a.a.metrics.features[k] !== b.a.metrics.features[k]),
  })),
)
assert.ok(comparisons.every((r) => r.distinct))
const evidence = { archive, cards, comparisons, images, browser, config: cfg }
const payload = JSON.stringify(evidence).replaceAll('<', '\\u003c')
const markup = read('scripts/report.html')
  .replace('/*STYLE*/', () => read('scripts/report.css'))
  .replace('/*DATA*/', () => payload)
  .replace('/*READER*/', () => read('scripts/report-ui.mjs'))
writeFileSync(out + '/index.html', markup)
if (!draft)
  writeFileSync(
    out + '/comparison.json',
    JSON.stringify(
      {
        generation,
        comparisons,
        cases: cards.map((c) => ({
          name: c.name,
          metrics: c.a.metrics,
          state: c.a.state,
          explicit: c.a.explicit,
          verification: c.a.independent,
          quality: c.a.metrics.quality,
        })),
      },
      null,
      2,
    ),
  )
console.log('Report', out, Buffer.byteLength(markup), 'bytes')
