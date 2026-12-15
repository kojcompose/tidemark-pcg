import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cpus } from 'node:os'
import sharp from 'sharp'
import { hex } from '../src/core/math.ts'

const partial = process.argv[2]
const out = partial ? '.dev/browsertest' : 'reports'
mkdirSync(out + '/images', { recursive: true })
const read = (p) => JSON.parse(readFileSync(p, 'utf8'))
const data = read('cases/index.json')
const file = 'dist/index.html'
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || 'msedge',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--disable-gpu-sandbox'],
})
const viewport = { width: 1440, height: 810 }
const result = {
  engine: browser.version(),
  channel: process.env.BROWSER_CHANNEL || 'msedge',
  cpu: cpus()[0].model,
  viewport,
  sha256: createHash('sha256').update(readFileSync(file)).digest('hex'),
  errors: [],
  warnings: [],
  remote: [],
  art: [],
  clearances: [],
  routes: [],
  controls: {},
  light: [],
  timing: [],
  worker: [],
  checks: [],
}
let page
const readState = () => page.evaluate(() => window.tidemarkRead())
const button = (k) => page.locator('[data-do="' + k + '"]:visible').first()
const click = (k) => button(k).click({ timeout: 18000 })
const key = (k) => page.keyboard.press(k)
const wait = (ms) => page.waitForTimeout(ms)
const check = async (mode, overlay = '') => {
  const state = await readState()
  assert.equal(state.mode, mode)
  assert.equal(state.page, overlay)
  return state
}
const frames = async (n = 4) =>
  page.evaluate(
    (n) =>
      new Promise((done) => {
        function frame() {
          if (!--n) done()
          else requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      }),
    n,
  )
const q = (xs, t = 0.5) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(t * xs.length))]
const round = (n, k = 3) => +n.toFixed(k)
const image = async (name, hidden = false) => {
  if (hidden) await key('KeyH')
  await frames()
  const buffer = await page.screenshot({ type: 'png' })
  const state = await readState()
  const path = 'images/' + name + '.webp'
  await sharp(buffer)
    .webp({ quality: 94, effort: 4 })
    .toFile(out + '/' + path)
  if (hidden) await key('KeyH')
  result.art.push({ file: path, case: state.active, tick: state.age, mode: state.mode })
  return { buffer, state, path }
}
async function open(mobile = false) {
  page = await browser.newPage({
    viewport: mobile ? { width: 844, height: 390 } : viewport,
    offline: true,
    hasTouch: mobile,
    isMobile: mobile,
    acceptDownloads: true,
    deviceScaleFactor: 1,
  })
  const start = performance.now()
  page.setDefaultTimeout(65000)
  page.on('pageerror', (e) => {
    console.error(e)
    result.errors.push(String(e))
  })
  page.on('console', (m) => {
    if (m.type() === 'error') {
      console.error(m.text().slice(0, 250))
      result.errors.push(m.text().slice(0, 1000))
    } else if (m.type() === 'warning' && result.warnings.length < 20)
      result.warnings.push(m.text().slice(0, 260))
  })
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) result.remote.push(r.url())
  })
  await page.goto(pathToFileURL(file).href + '#qa')
  await page.waitForFunction(
    () =>
      window.tidemarkRead?.().stats.loaded ||
      document.querySelector('#bootText')?.textContent?.includes('失败'),
  )
  const state = await readState()
  assert.ok(state?.stats.loaded, await page.locator('#bootText').textContent())
  assert.equal(state.hash, data[0].metrics.worldHash)
  if (!mobile) {
    result.load = round(performance.now() - start)
    result.gpu = await page.evaluate(() => {
      const gl = document.querySelector('#vista').getContext('webgl2'),
        ext = gl.getExtension('WEBGL_debug_renderer_info')
      return {
        name: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        version: gl.getParameter(gl.VERSION),
        float: !!gl.getExtension('EXT_color_buffer_float'),
      }
    })
  }
  await frames(8)
  console.log(mobile ? 'Touch' : 'Desktop', state.seed, round(performance.now() - start), 'ms')
}
const download = async (id) => {
  const [d] = await Promise.all([page.waitForEvent('download'), click(id)])
  const contents = read(await d.path())
  await d.delete()
  return contents
}
const seek = async (k) => {
  await page.locator('#scrub').evaluate((el, x) => {
    el.value = x
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }, k)
  await frames(2)
}
const choose = async (i) => {
  const s = await readState()
  if (s.active !== i) await click('case-' + i)
  const h = await check('home')
  assert.equal(h.hash, data[i].metrics.worldHash)
  assert.equal(h.score, data[i].metrics.quality)
  return h
}
async function lightStudy(i) {
  const gene = data[i].id,
    meta = read('cases/' + gene + '/lighting.json')
  await click('audit')
  await click('study')
  const proof = meta.experiment
  assert.equal(proof.roi.shade, 45)
  const variants = []
  for (const k of ['blue', 'red', 'neutral', 'blue']) {
    const repeat = variants.length === 3
    await click(k)
    await frames(8)
    const { state, buffer, path } = await image('case' + i + '-' + k + (repeat ? '-repeat' : ''), true)
    assert.equal(state.inspect.view, 'study')
    assert.equal(state.inspect.variant, k === 'red' ? 2 : k === 'blue' ? 1 : 0)
    assert.ok(state.exposureLock > 0)
    const { width, height } = viewport
    const roi = await sharp(buffer)
      .extract({ left: width * 0.2, top: height * 0.2, width: width * 0.6, height: height * 0.6 })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const rgb = [0, 0, 0],
      n = roi.info.width * roi.info.height
    for (let i = 0; i < roi.data.length; i++) rgb[i % 3] += roi.data[i]
    const item = {
      pigment: k,
      path,
      eye: state.eye,
      aim: state.aim,
      ev: state.ev.exposure,
      lock: state.exposureLock,
      mean: rgb.map((c) => round(c / n)),
      regionSHA256: createHash('sha256').update(roi.data).digest('hex'),
    }
    if (variants.length) {
      assert.deepEqual(item.eye, variants[0].eye)
      assert.deepEqual(item.aim, variants[0].aim)
      assert.equal(item.ev, variants[0].ev)
    }
    variants.push(item)
  }
  const [blue, red, neutral, again] = variants
  const delta = red.mean.map((x, j) => round(x - blue.mean[j]))
  const repeatError = Math.max(...blue.mean.map((v, j) => Math.abs(v - again.mean[j])))
  console.log('Shaded patch', gene, blue.mean, red.mean, 'fixed EV', blue.ev, 'repeat', repeatError)
  result.light.push({
    gene,
    variants,
    repeatError,
    delta,
    probe: proof.id,
    samples: proof.roi.shade,
    roi: [0.2, 0.2, 0.6, 0.6],
  })
  assert.ok(delta[0] > 1 && delta[2] < -1 && repeatError < 0.5)
  await click('orbit')
  await click('back')
  assert.equal((await check('home')).exposureLock, 0)
}

try {
  await open()
  const want = (k) => !partial || partial === k
  if (want('controls')) await controls()
  for (const i of [0, 1, 2]) {
    if (partial && ['mobile', 'controls', 'worker'].includes(partial)) break
    await choose(i)
    if (want('replay') || partial === 'clip') await replays(i)
    if (want('inspect')) await inspect(i)
    if (want('light')) await lightStudy(i)
  }
  if (want('worker')) await workshop()
  await page.close()
  if (want('mobile')) await mobileCase()
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.remote, [])
  if (!partial) {
    assert.equal(result.light.length, 3)
    writeFileSync(out + '/browser.json', JSON.stringify(result, null, 2))
  }
  console.log('Offline browser verification passed', result.checks)
} catch (e) {
  console.error('Browser proof failed', e)
  try {
    if (page && !page.isClosed()) {
      await page.screenshot({ path: out + '/failure.png' })
      const s = await readState()
      console.error(JSON.stringify({ ...s, stats: undefined }).slice(-1120))
    }
  } catch {}
  writeFileSync(out + '/failure.json', JSON.stringify(result, null, 2))
  process.exitCode = 1
} finally {
  await browser.close()
}

async function replays(i) {
  const h = data[i],
    dir = 'cases/' + h.id + '/'
  if (partial !== 'clip') {
    await wait(740)
    await image('case' + i + '-home')
  }
  const records = [
    { id: 'gold', ...read(dir + 'replay.json') },
    ...read(dir + 'alternatives.json').map((a, j) => ({ id: j, rows: a.inputs, summary: a.summary })),
    { id: 'side', ...read(dir + 'expedition.json') },
  ]
  for (const rec of records) {
    await click('watch')
    await check('home', 'replays')
    if (rec.id === 'gold') {
      const out = await download('downloadReplay')
      assert.equal(out.worldHash, h.metrics.worldHash)
      assert.equal(hex(out.rows), rec.summary.inputHash)
    }
    await click('record-' + rec.id)
    await check('replay')
    await seek(0)
    const initial = await readState()
    assert.ok(initial.replay.paused)
    assert.equal(initial.replay.ticks, rec.summary.ticks)
    assert.equal(initial.replay.signature, hex(rec.rows))
    const envelope = await page.evaluate(() => window.tidemarkClearance())
    console.log(i, rec.id, 'Static visual audit', envelope.camera, envelope.torso, envelope.triangles)
    result.clearances.push({ case: h.id, id: rec.id, ...envelope })
    if (partial === 'clip') writeFileSync(out + '/clearance.json', JSON.stringify(result.clearances))
    if (partial !== 'clip') {
      assert.ok(envelope.ok && envelope.unique > 0 && envelope.triangles > 0 && envelope.candidates > 0)
      assert.equal(envelope.ticks, initial.replay.ticks)
    }
    if (rec.id === 'gold' && partial !== 'clip') {
      await click('speed')
      await click('playpause')
      await frames(12)
      await key('Space')
      assert.ok((await readState()).age > 0)
      await seek(525)
      await seek(25)
      assert.equal((await readState()).age, Math.round(rec.summary.ticks * 0.025))
      const poses = [
        [0, 180, 438, 699, 845],
        [50, 100, 150, 499, 749],
        [100, 222, 499, 699, 949],
      ][i]
      for (const k of poses) {
        await seek(k)
        await wait(1340)
        await image('case' + i + '-walk-' + k, true)
      }
      if (i === 0) {
        await seek(169)
        await wait(1750)
        const from = await readState()
        await seek(499)
        const curve = []
        const began = performance.now()
        for (const delay of [0, 80, 160, 310, 580, 1050]) {
          if (delay) await wait(delay)
          const current = await readState()
          curve.push({ ms: round(performance.now() - began, 1), ...current.ev })
        }
        console.log(
          'Exposure',
          from.ev.exposure,
          curve.map((p) => [p.ms, p.exposure]),
        )
        assert.ok(curve.at(-1).exposure > from.ev.exposure + 0.5)
        assert.ok(curve[0].exposure < curve.at(-1).exposure - 0.2)
        result.adaptation = {
          from: from.ev,
          fromTick: from.age,
          toTick: Math.round(0.499 * rec.summary.ticks),
          curve,
        }
        await image('dark-room', true)
        await key('KeyF')
        await frames(18)
        assert.ok((await readState()).lamp)
        await image('dark-room-lamp', true)
        await key('KeyF')
      }
    }
    await seek(1000)
    const s = await readState(),
      expected = rec.summary
    assert.ok(s.finished && s.replay.paused)
    assert.equal(s.deaths, expected.deaths)
    assert.equal(s.age, expected.ticks)
    assert.equal(s.echoes, expected.echoes)
    assert.deepEqual(
      s.events,
      expected.events.map((e) => e.id),
    )
    assert.deepEqual(s.flags, expected.states)
    const error = Math.hypot(...['x', 'y', 'z'].map((k) => expected.end[k] - s.position[k]))
    assert.ok(error < 0.001)
    result.routes.push({
      i,
      seed: h.id,
      id: rec.id,
      ticks: s.age,
      hash: s.replay.signature,
      deaths: s.deaths,
      events: s.events.length,
      maxEndError: error,
      finished: s.finished,
      mask: s.flags.mask,
    })
    await click('replayend')
  }
  console.log('Passed in-browser playback', h.id, records.length)
  result.checks.push('playback/' + h.id)
}
async function inspect(i) {
  await click('audit')
  const a = await check('audit')
  await click('next')
  const b = await readState()
  assert.notEqual(b.frameId, a.frameId)
  await click('take')
  assert.equal((await readState()).inspect.view, 'take')
  await key('ArrowLeft')
  assert.equal((await readState()).frameId, a.frameId)
  await click('orbit')
  await page.locator('#cut').evaluate((e) => {
    e.value = 6
    e.dispatchEvent(new Event('input', { bubbles: true }))
  })
  for (const flag of ['cit', 'reserved', 'frustum', 'graph']) {
    const control = page.locator('[data-flag="' + flag + '"]')
    await control.check()
    assert.ok((await readState()).inspect.flags[flag])
  }
  if (i === 0) await image('inspection')
  await click('fly')
  await page.keyboard.down('KeyW')
  await frames(5)
  await page.keyboard.up('KeyW')
  await click('fault')
  await click('badnext')
  const h = await readState()
  assert.ok(h.inspect.debugStep >= 1)
  const s = await download('report')
  assert.equal(s.metrics.worldHash, data[i].metrics.worldHash)
  assert.equal(s.state.R, s.state.W)
  assert.equal(s.bad.length, 0)
  await click('back')
  await check('home')
  result.checks.push('inspect/' + i)
}

async function controls() {
  const desk = result.controls,
    s = await check('home')
  await click('sound')
  assert.equal((await readState()).preferences.gain, 0)
  await click('sound')
  await click('options')
  const slider = async (key, value) =>
    page.locator('[data-opt="' + key + '"]').evaluate((el, k) => {
      el.value = k
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }, value)
  await slider('fov', 80)
  assert.equal((await readState()).preferences.fov, 80)
  await slider('fov', s.preferences.fov)
  await slider('quality', 2)
  await frames(7)
  assert.equal((await readState()).preferences.quality, 2)
  await slider('quality', 1)
  await click('back')
  await key('KeyG')
  await frames(25)
  assert.ok((await readState()).gray)
  await image('graybox', true)
  await key('KeyG')
  await frames(12)
  assert.ok(!(await readState()).gray)
  await click('play')
  await check('play')
  await key('KeyG')
  await frames(12)
  assert.ok((await readState()).gray)
  await image('graybox-play', true)
  await key('KeyG')
  await frames(12)
  assert.ok(!(await readState()).gray)
  result.checks.push('graybox')
  await frames(22)
  desk.lock = (await readState()).lock
  if (!desk.lock) console.warn('Pointer locking unavailable in headless browser')
  await page.mouse.move(606, 422)
  let yaw = (await readState()).yaw
  if (!desk.lock) await page.mouse.down()
  await page.mouse.move(644, 431, { steps: 4 })
  if (!desk.lock) await page.mouse.up()
  await frames(6)
  assert.notEqual((await readState()).yaw, yaw)
  await page.keyboard.down('ShiftLeft')
  await page.keyboard.down('KeyW')
  await wait(352)
  await key('Space')
  await frames(10)
  await page.keyboard.up('KeyW')
  await page.keyboard.up('ShiftLeft')
  await key('KeyE')
  const moved = await readState()
  assert.ok(moved.events.includes('jump'))
  desk.travel = round(Math.hypot(moved.position.x - s.position.x, moved.position.z - s.position.z))
  assert.ok(desk.travel > 0.55)
  await key('KeyF')
  assert.equal((await readState()).lamp, true)
  await key('KeyF')
  await key('KeyQ')
  assert.ok((await readState()).guide)
  await key('KeyQ')
  await key('KeyM')
  await check('play', 'map')
  await image('journal')
  await key('KeyM')
  await page.keyboard.down('KeyR')
  await page.waitForFunction(() => window.tidemarkRead().events.includes('death'), null, { timeout: 9000 })
  await page.keyboard.up('KeyR')
  await page.waitForFunction(() => window.tidemarkRead().events.includes('respawn'), null, { timeout: 7000 })
  const restored = await readState()
  assert.deepEqual(s.position, restored.position)
  desk.reset = restored.deaths
  await wait(1060)
  const start = performance.now()
  await frames(124)
  const elapsed = performance.now() - start
  const perf = await readState()
  const times = perf.stats.frame.slice(-120)
  result.timing.push({
    samples: times.length,
    mode: 'play',
    quality: perf.preferences.quality,
    position: perf.position,
    p50: round(q(times)),
    p95: round(q(times, 0.95)),
    p99: round(q(times, 0.99)),
    interval: round(elapsed),
    ...perf.draw,
    ...perf.memory,
  })
  await key('KeyP')
  const pause = await check('play', 'pause')
  await frames(10)
  assert.equal(pause.age, (await readState()).age)
  await click('keys')
  await check('play', 'keys')
  await click('back')
  await click('home')
  await click('watch')
  await click('record-own')
  await seek(1000)
  const own = await readState()
  assert.equal(own.deaths, desk.reset)
  assert.deepEqual(own.events, restored.events)
  await click('replayend')
  await click('play')
  await key('KeyP')
  await click('restart')
  await frames(4)
  const fresh = await check('play')
  assert.equal(fresh.deaths, 0)
  if (fresh.lock) await page.evaluate(() => document.exitPointerLock())
  else await key('KeyP')
  await page.waitForFunction(() => window.tidemarkRead().page === 'pause')
  await click('home')
  console.log('Play, map, reset, history, restart', result.controls, result.timing)
  result.checks.push('controls')
}
async function workshop() {
  await click('work')
  await check('home', 'work')
  await image('workshop')
  const original = await download('save')
  const prior = await readState()
  const inject = async (g) =>
    page.locator('#import').setInputFiles({
      name: 'level.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(g)),
    })
  await inject({ ...original, version: '0.0' })
  await page.waitForFunction(() => document.querySelector('#workLog')?.textContent.includes('失败'))
  assert.equal((await readState()).hash, prior.hash)
  await page.locator('#seed').fill('harbor-exam')
  await page.locator('#motif').selectOption('twins')
  await page.locator('#budget').selectOption('1')
  await click('generate')
  await click('generate')
  assert.match(await page.locator('#workLog').textContent(), /取消/)
  const built = async () => {
    await page.waitForFunction(
      () =>
        window.tidemarkRead().page === '' ||
        /未通过|失败|没有通过/.test(document.querySelector('#workLog')?.textContent ?? ''),
      null,
      { timeout: 130000 },
    )
    const s = await readState()
    assert.equal(
      s.page,
      '',
      (await page.locator('#workLog').count()) ? await page.locator('#workLog').textContent() : '',
    )
    assert.equal(s.active, 3)
    result.worker.push({
      hash: s.hash,
      seed: s.seed,
      workerMs: s.stats.workerMs,
      validationMs: s.stats.buildMs,
      geometryMs: s.stats.geometryMs,
    })
    return s
  }
  await click('generate')
  const created = await built()
  await click('work')
  const gene = await download('save'),
    valid = await download('report')
  assert.equal(gene.motif, 'twins')
  assert.ok(gene.seed.startsWith('harbor-exam'))
  assert.equal(valid.metrics.worldHash, created.hash)
  assert.ok(valid.metrics.valid && valid.state.ok && valid.search.length >= 10)
  await inject(gene)
  assert.equal((await built()).hash, created.hash)
  await click('work')
  await inject(original)
  assert.equal((await built()).hash, prior.hash)
  await click('work')
  await page.locator('#seed').fill('perimeter0')
  await page.locator('#budget').selectOption('0')
  await click('generate')
  const raw = await built()
  assert.equal(raw.seed, 'perimeter0')
  await click('play')
  await frames(18)
  assert.ok((await readState()).age > 0)
  await key('KeyP')
  await click('home')
  console.log('Worker search and round-trip', result.worker)
  result.checks.push('worker')
}
async function mobileCase() {
  await open(true)
  await image('touch-home')
  await button('play').tap()
  await frames(17)
  const p = await check('play')
  assert.ok(!p.lock)
  const pos = await page.locator('#joystick').boundingBox()
  assert.ok(pos && pos.width > 60 && pos.y > 0 && pos.y + pos.height <= 390)
  const cdp = await page.context().newCDPSession(page)
  const x = pos.x + pos.width / 2,
    y = pos.y + pos.height / 2
  const send = (type, coordinates = []) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: coordinates.map(([x, y]) => ({ x, y })) })
  await send('touchStart', [[x, y]])
  await send('touchMove', [[x, y - 49]])
  await wait(375)
  await send('touchEnd')
  await page.locator('[data-key=Space]').tap()
  await frames(11)
  const h = await readState()
  assert.ok(h.events.includes('jump'))
  result.controls.mobileTravel = round(Math.hypot(h.position.x - p.position.x, h.position.z - p.position.z))
  assert.ok(result.controls.mobileTravel > 0.36)
  await button('hint').tap()
  await frames(4)
  const auditTouch = async () => {
    const overlaps = await page.evaluate(() => {
      const nodes = [
        ...document.querySelectorAll('#touch button,#joystick,#guide,#use,#goal,.loc,#tokens,.heading'),
      ]
        .map((e) => ({
          id: e.id || e.dataset.do || e.dataset.key || e.className,
          b: e.getBoundingClientRect(),
        }))
        .filter((e) => e.b.width && e.b.height)
      const error = []
      for (let [i, { id, b }] of nodes.entries()) {
        if (b.left < 0 || b.right > innerWidth || b.top < 0 || b.bottom > innerHeight)
          error.push(id + ' outside')
        for (const o of nodes.slice(i + 1)) {
          if (
            Math.min(o.b.right, b.right) > Math.max(o.b.left, b.left) + 1 &&
            Math.min(o.b.bottom, b.bottom) > Math.max(o.b.top, b.top) + 1
          )
            error.push(id + ' / ' + o.id)
        }
      }
      return error
    })
    assert.deepEqual(overlaps, [])
    assert.doesNotMatch(await page.locator('#readout').textContent(), / M | Q |M 查看|Q 指路/)
  }
  await auditTouch()
  await image('touch-hud')
  await button('lamp').tap()
  assert.notEqual((await readState()).lamp, h.lamp)
  await button('lamp').tap()
  assert.equal((await readState()).lamp, h.lamp)
  await button('map').tap()
  await check('play', 'map')
  await button('back').tap()
  await check('play')
  await button('pause').tap()
  await check('play', 'pause')
  await button('grayToggle').tap()
  assert.equal((await check('play')).gray, true)
  await button('pause').tap()
  await button('grayToggle').tap()
  assert.equal((await check('play')).gray, false)
  await button('pause').tap()
  await button('recall').tap()
  await page.waitForFunction(() => window.tidemarkRead().events.includes('respawn'))
  const after = await check('play')
  assert.equal(after.deaths, 1)
  assert.ok(Math.hypot(p.position.x - after.position.x, p.position.z - after.position.z) < 0.02)
  result.controls.touch = { lamp: true, gray: true, recall: true }
  await button('pause').tap()
  await button('home').tap()
  await check('home')
  await page.setViewportSize({ width: 390, height: 844 })
  await frames(12)
  await image('phone-home')
  await button('play').tap()
  await frames(8)
  assert.equal((await check('play')).active, 0)
  await auditTouch()
  await image('phone-hud')
  await page.close()
  result.checks.push('touch')
}
