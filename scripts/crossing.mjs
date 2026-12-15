import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import sharp from 'sharp'
import { materialize } from '../src/world/compile.ts'
import { prepare } from '../src/motion/nav.ts'
import { Player } from '../src/motion/player.ts'
import { inputs } from '../src/motion/replay.ts'
import { P, dist, round, xz, mix } from '../src/core/math.ts'
import { topAt, distBox } from '../src/world/shape.ts'
const read = (p) => JSON.parse(readFileSync(p + '.json', 'utf8'))
const hash = (f) => createHash('sha256').update(readFileSync(f)).digest('hex')
const game = 'dist/index.html'
const viewport = { width: 1440, height: 810 }
const results = { game: hash(game), viewport, verified: [] }
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || 'msedge',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--disable-gpu-sandbox'],
})
mkdirSync('reports/images', { recursive: true })
// Choose the midpoint of the lower crossing in L0. Derive both player positions
// by consuming the same 90 Hz recording from spawn, with no movement injection.
function measure(id) {
  const load = (k) => read('cases/' + id + '/' + k)
  const w = materialize(load('genome'))
  const c = prepare(w)
  const core = w.cores.find((v) => v.type === 'FLIGHT' && v.under)
  assert.ok(core)
  const center = mix(...core.under.cross, 0.5)
  const find = (run) => {
    const lo = run.summary.segments.find((v) => v.id === core.id + '/under')
    if (!lo) return
    const hi = run.summary.segments.find((v) => v.id === core.id && !v.reverse && v.begin >= lo.end)
    if (!hi) return
    return { run, lo, hi }
  }
  const main = find(load('replay'))
  const { run, lo, hi } = main ?? find(load('expedition'))
  const pl = new Player(c)
  const hits = [[], []]
  for (const row of inputs(run.rows)) {
    pl.tick(row)
    if (pl.age > hi.end) break
    const i = pl.age >= hi.begin ? 1 : 0,
      seg = i ? hi : lo
    if (pl.age < seg.begin || pl.age > seg.end || !pl.grounded) continue
    const error = xz(pl.p, center)
    if (error < 0.14) hits[i].push({ tick: pl.age, position: { ...pl.p }, error })
  }
  const pairs = hits[0].flatMap((a) => hits[1].map((b) => ({ a, b, horizontal: xz(a.position, b.position) })))
  const best = pairs.sort((x, y) => x.horizontal - y.horizontal)[0]
  assert.ok(best && best.horizontal < 0.09, 'Two occupied surfaces did not overlap within tolerance')
  const ramp = w.bodies.find(
    (t) => t.owner === core.id && t.role === 'ramp' && distBox(t, best.a.position) < 1e-6,
  )
  assert.ok(ramp && distBox(ramp, best.b.position) < 1e-6)
  const rise = best.b.position.y - best.a.position.y
  const clearance = topAt(ramp, best.a.position) - ramp.h - best.a.position.y
  assert.ok(clearance >= P.clearance && rise >= P.clearance + P.thick)
  assert.ok(Math.abs(topAt(ramp, best.b.position) - best.b.position.y) < 0.01)
  return {
    id,
    core: core.id,
    route: main ? 'gold' : 'side',
    center,
    thickness: ramp.h,
    clearance: round(clearance, 6),
    rise: round(rise, 6),
    horizontal: round(best.horizontal, 6),
    positions: [best.a, best.b],
  }
}
try {
  const errors = []
  const page = await browser.newPage({ viewport, offline: true, deviceScaleFactor: 1 })
  page.setDefaultTimeout(65000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (q) => {
    if (/^https?:/.test(q.url())) errors.push(q.url())
  })
  for (const [i, rec] of read('cases/index').entries()) {
    const item = measure(rec.id)
    console.log(
      item.id,
      item.route,
      'horizontal',
      item.horizontal,
      'rise',
      item.rise,
      'clearance',
      item.clearance,
    )
    const state = () => page.evaluate(() => window.tidemarkRead())
    for (const [k, p] of item.positions.entries()) {
      const params = new URLSearchParams({ case: i + 1, route: item.route, tick: p.tick })
      await page.goto(pathToFileURL(game).href + '?' + params + '#qa')
      await page.waitForFunction(() => window.tidemarkRead?.().replay?.paused)
      await page.keyboard.press('KeyH')
      await page.waitForTimeout(1950)
      const base = await state()
      assert.equal(base.age, p.tick)
      assert.equal(base.hash, rec.metrics.worldHash)
      assert.ok(dist(base.position, p.position) < 0.0001)
      p.href = '?' + params
      p.eye = base.eye
      p.aim = base.aim
      p.images = []
      for (const kind of ['lit', 'gray']) {
        if (kind === 'gray') await page.keyboard.press('KeyG')
        await page.waitForTimeout(480)
        const s = await state()
        assert.equal(s.age, p.tick)
        assert.equal(s.gray, kind === 'gray')
        assert.deepEqual(s.eye, base.eye)
        assert.deepEqual(s.aim, base.aim)
        const file = 'images/stair-' + i + '-' + k + '-' + kind + '.webp'
        const img = await page.screenshot({ type: 'png' })
        const stats = await sharp(img).stats()
        assert.ok(stats.channels[0].stdev > 3)
        await sharp(img)
          .webp({ quality: 94, effort: 4 })
          .toFile('reports/' + file)
        p.images.push({ kind, file, sha256: hash('reports/' + file) })
      }
      assert.notEqual(p.images[0].sha256, p.images[1].sha256)
    }
    results.verified.push(item)
  }
  assert.deepEqual(errors, [])
  writeFileSync('reports/crossing.json', JSON.stringify(results, null, 2) + '\n')
} finally {
  await browser.close()
}
