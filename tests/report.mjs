// Exercise the exported files through the same links a reader clicks.
// No #qa hook, development server, external requests or injected game state.
import { chromium } from 'playwright-core'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { readFileSync, existsSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
const report = 'reports/index.html'
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
const cases = JSON.parse(readFileSync('cases/index.json'))
const survey = JSON.parse(readFileSync('archive/survey.json'))
const controlled = JSON.parse(readFileSync('reports/diversity.json')).example
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || 'msedge',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--disable-gpu-sandbox'],
})
const result = {
  report: sha(report),
  game: sha('dist/index.html'),
  browser: browser.version(),
  tabs: [],
  offlineLinks: [],
  recordings: [],
  samples: [],
  errors: [],
  remote: [],
  widths: [],
}
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 810 },
    offline: true,
    acceptDownloads: true,
    deviceScaleFactor: 1,
  })
  context.setDefaultTimeout(45000)
  const files = new Set()
  context.on('page', (p) => {
    p.on('pageerror', (err) => result.errors.push(String(err)))
    p.on('console', (m) => {
      if (m.type() === 'error') result.errors.push(m.text().slice(0, 300))
    })
  })
  context.on('request', (r) => {
    if (/^https?:/.test(r.url())) result.remote.push(r.url())
  })
  const page = await context.newPage()
  await page.goto(pathToFileURL(report).href)
  const hashes = ['map', 'path', 'proof', 'vision', 'population', 'film']
  const openTab = async (key, k) => {
    await page.locator('#menu a[href="#' + key + '/' + k + '"]').click()
    await page.waitForFunction(
      (s) => document.querySelector('#menu [aria-current]')?.hash === s,
      '#' + key + '/' + k,
    )
  }
  const visit = async (i) => {
    const k = String(i + 1)
    await page.locator('#chapter').selectOption(String(i))
    await page.waitForFunction(
      (n) =>
        document.getElementById('chapter').value === n &&
        document.querySelector('#menu [aria-current]')?.hash.endsWith('/' + (+n + 1)),
      String(i),
    )
    for (const section of hashes) {
      await openTab(section, k)
      const state = await page.locator('#content').evaluate((c) => ({
        width: document.documentElement.scrollWidth,
        inner: innerWidth,
        bad: c.textContent.match(/undefined|NaN|\[object Object\]/g),
        title: c.querySelector('h2')?.textContent,
        figures: c.querySelectorAll('.sheet svg').length,
        urls: [...c.querySelectorAll('a[href]')]
          .map((e) => e.getAttribute('href'))
          .filter((u) => /^[^#]/.test(u) && !u.startsWith('https:')),
      }))
      assert.equal(state.bad, null, section)
      assert.ok(state.width <= state.inner)
      if (section !== 'population') assert.ok(state.title.includes(cases[i].name))
      if (section === 'map') assert.equal(state.figures, 2)
      if (section === 'path') {
        assert.equal(state.figures, 1)
        const panels = page.locator('.stairviews img')
        assert.equal(await panels.count(), 2)
        const images = () =>
          panels.evaluateAll(async (xs) => {
            for (const x of xs) {
              x.loading = 'eager'
              await x.decode()
            }
            return xs.map((x) => [x.naturalWidth, x.naturalHeight, x.src.length])
          })
        const color = await images()
        await page.locator('#stairSwitch').click()
        const gray = await images()
        assert.ok(gray.every(([w, h, size], j) => w === 1440 && h === 810 && size !== color[j][2]))
        await page.locator('#stairSwitch').click()
        assert.deepEqual(await images(), color)
      }
      for (let u of state.urls) files.add(u.split('?')[0])
      if (section === 'vision') {
        const a = JSON.parse(readFileSync('cases/' + cases[i].id + '/validation.json'))
        const doors = page.locator('#doors')
        assert.equal(+(await doors.inputValue()), a.audit.worst)
        for (let j of [0, a.frames.length - 1, Math.floor(a.frames.length * 0.5)]) {
          await doors.selectOption(String(j))
          assert.equal(await page.locator('.rays>div').count(), 45)
          assert.equal(await page.locator('.rays>div.focus').count(), 9)
          await page.locator('.bgrid img').evaluateAll((imgs) => Promise.all(imgs.map((q) => q.decode())))
          const sizes = await page
            .locator('.bgrid img')
            .evaluateAll((imgs) => imgs.map((q) => [q.naturalWidth, q.naturalHeight]))
          assert.deepEqual(sizes, Array(4).fill([64, 64]))
          assert.ok((await page.locator('#readings a').first().getAttribute('href')).endsWith('door=' + j))
        }
        await page.locator('#nextdoor').click()
        await page.locator('#prevdoor').click()
        await page.locator('#weakest').click()
        assert.equal(+(await doors.inputValue()), a.audit.worst)
      }
      if (section === 'population') {
        if (controlled) {
          assert.equal(await page.locator('.controlled svg').count(), 2)
          for (const [id, entry] of [
            ['distant', controlled.distances.at(-1)],
            ['similar', controlled.distances[0]],
          ]) {
            await page.locator('#' + id).click()
            assert.equal(+(await page.locator('#optA').inputValue()), entry.i)
            assert.equal(+(await page.locator('#optB').inputValue()), entry.j)
            assert.ok(
              (await page.locator('#distanceRead').textContent()).includes(
                entry.d.toLocaleString('zh-CN', { maximumFractionDigits: 4 }),
              ),
            )
          }
          await page.locator('#optA').selectOption(await page.locator('#optB').inputValue())
          assert.notEqual(await page.locator('#optA').inputValue(), await page.locator('#optB').inputValue())
        }
        assert.equal(await page.locator('#plot circle').count(), survey.length)
        await page.locator('#abscissa').selectOption('3')
        await page.locator('#ordinate').selectOption('2')
        await page.locator('#cohort').selectOption('hold')
        assert.equal(
          await page.locator('#plot circle').count(),
          survey.filter((x) => x.seed.startsWith('sound-')).length,
        )
        await page.locator('#cohort').selectOption('failed')
        assert.equal(
          await page.locator('#plot circle').count(),
          survey.filter((x) => !x.readable || !x.valid).length,
        )
        assert.equal(await page.locator('#pickinfo a').count(), 0)
        await page.locator('#contrast').click()
        assert.ok(await page.locator('#plot circle').count())
        const pick = Number(await page.locator('#seedpick').inputValue())
        assert.ok(survey[pick].rhythm.negativeRho > 0 && survey[pick].side.ok && survey[pick].jumpEdges > 0)
      }
      if (section === 'film') {
        await page.locator('#wipe').press('ArrowLeft')
        assert.equal(
          await page.locator('#comparison').evaluate((p) => p.style.getPropertyValue('--fraction')),
          '49%',
        )
        await page.locator('.gallery img').first().click()
        assert.ok(await page.locator('#viewer').isVisible())
        await page.keyboard.press('Escape')
        assert.ok(!(await page.locator('#viewer').isVisible()))
      }
      result.tabs.push({ section, i })
    }
  }
  for (let i = 0; i < cases.length; i++) await visit(i)
  for (const u of files) {
    const path = fileURLToPath(new URL(u, pathToFileURL(report)))
    assert.ok(existsSync(path), 'Missing ' + path)
  }
  result.linkCount = files.size
  console.log('Desktop', result.tabs.length, 'views and', files.size, 'local files')
  for (const width of [390, 844, 1280]) {
    await page.setViewportSize({ width, height: width === 844 ? 390 : 844 })
    for (const key of hashes) {
      await openTab(key, 3)
      const x = await page.evaluate(() => [document.body.scrollWidth, innerWidth])
      assert.ok(x[0] <= x[1], key + ' overflow ' + x)
    }
    result.widths.push(width)
  }
  const openGame = async (anchor, mode, task) => {
    const [world] = await Promise.all([context.waitForEvent('page'), anchor.first().click()])
    try {
      await world.waitForFunction(
        (w) =>
          document.body?.dataset.mode === w ||
          document.getElementById('bootText')?.textContent.includes('失败'),
        mode,
      )
      assert.equal(await world.locator('body').getAttribute('data-mode'), mode)
      assert.ok(!(await world.evaluate(() => Boolean(window.tidemarkRead || window.tidemarkClearance))))
      await task(world)
      const params = new URL(world.url()).search
      result.offlineLinks.push({ mode, params })
      console.log('Passed standalone', params)
    } finally {
      await world.close()
    }
  }
  await openTab('vision', 3)
  const door = await page.locator('#doors').inputValue()
  await openGame(page.locator('#readings a'), 'audit', async (g) => {
    assert.equal(await g.locator('#take').inputValue(), door)
    assert.ok(await g.locator('[data-do=take].chosen').isVisible())
  })
  await openTab('proof', 3)
  await openGame(page.locator('[href*="view=fault"]'), 'audit', async (g) => {
    assert.match(await g.locator('#diagnostics').textContent(), /反例实验/)
  })
  await openTab('film', 3)
  await openGame(page.locator('[href*="view=light"]'), 'audit', async (g) => {
    await g.locator('[data-do=red]').click()
    assert.match(await g.locator('#inspectHelp').textContent(), /红地面/)
  })
  await openTab('path', 3)
  for (let i = 0; i < cases.length; i++) {
    await page.locator('#chapter').selectOption(String(i))
    await page.waitForFunction(
      (i) => document.querySelector('#menu [aria-current]')?.hash === '#path/' + (i + 1),
      i,
    )
    const finish = async (g, id) => {
      await g.locator('#scrub').evaluate((s) => {
        s.value = '1000'
        s.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await g.waitForFunction(() => document.getElementById('replayLoc')?.textContent.includes('引航火已点亮'))
      const status = await g.locator('#replayTime').textContent()
      await g.locator('[data-do=replayend]').click()
      assert.equal(await g.locator('#caseTitle').textContent(), cases[i].name)
      result.recordings.push({ seed: cases[i].id, id, status })
    }
    for (const id of ['gold', 'side']) {
      await openGame(page.locator('[href*="route=' + id + '"]'), 'replay', async (g) => {
        const cueList = JSON.parse(readFileSync('cases/' + cases[i].id + '/cues.json'))[id]
        const target = cueList.find((q) => q.name === (id === 'side' ? '打开贯门栓' : '登梯')) ?? cueList[0]
        assert.equal(await g.locator('#cue option').count(), cueList.length + 1)
        await g.locator('#cue').selectOption(String(target.tick))
        assert.equal(await g.locator('#playpause').getAttribute('aria-label'), '播放')
        const ticks = JSON.parse(
          readFileSync('cases/' + cases[i].id + '/' + (id === 'side' ? 'expedition' : 'replay') + '.json'),
        ).summary.ticks
        assert.equal(+(await g.locator('#scrub').inputValue()), Math.round((1000 * target.tick) / ticks))
        await finish(g, id)
        if (id === 'side') return
        const alt = JSON.parse(readFileSync('cases/' + cases[i].id + '/alternatives.json'))
        for (let j = 0; j < alt.length; j++) {
          await g.locator('[data-do=watch]').click()
          await g.locator('[data-do=record-' + j + ']').click()
          await finish(g, j)
        }
      })
    }
  }
  assert.equal(result.recordings.length, JSON.parse(readFileSync('reports/browser.json')).routes.length)
  const marks = JSON.parse(readFileSync('cases/' + cases[2].id + '/cues.json')).side
  const l = marks.find((x) => x.source === 'begin:latch')
  const deep = page.locator('a[href*="route=side&tick=' + l.tick + '"]:visible')
  await openGame(deep, 'replay', async (g) => {
    const record = JSON.parse(readFileSync('cases/' + cases[2].id + '/expedition.json')).summary
    assert.equal(+(await g.locator('#scrub').inputValue()), Math.round((1000 * l.tick) / record.ticks))
    assert.equal(await g.locator('#playpause').getAttribute('aria-label'), '播放')
    await g.keyboard.press('Space')
    await g.waitForFunction(
      () => document.querySelector('#playpause').getAttribute('aria-label') === '暂停回放',
    )
  })
  await openTab('map', 3)
  await openGame(page.locator('[href*="view=gray"]'), 'home', async (g) => {
    assert.equal(await g.locator('#seedText').textContent(), cases[2].id)
    await g.locator('[data-do=play]').click()
    await g.waitForFunction(() => document.body.dataset.mode === 'play')
    await g.keyboard.press('KeyG')
    assert.match(await g.locator('#notice').textContent(), /建筑材质/)
  })
  await openTab('population', 3)
  await page.locator('#contrast').click()
  const pick = Number(await page.locator('#seedpick').inputValue())
  const testSeed = async (anchor, expected) => {
    await openGame(anchor, 'home', async (g) => {
      await g.waitForFunction(
        (id) =>
          document.getElementById('seedText')?.textContent === id ||
          /失败|未通过/.test(document.getElementById('workLog')?.textContent || ''),
        expected.seed,
      )
      assert.equal(await g.locator('#seedText').textContent(), expected.seed)
      await g.locator('[data-do=work]').first().click()
      const [d] = await Promise.all([g.waitForEvent('download'), g.locator('[data-do=report]').first().click()])
      const a = JSON.parse(readFileSync(await d.path(), 'utf8'))
      assert.equal(a.metrics.worldHash, expected.worldHash)
      assert.equal(a.pace.negativeRho, expected.rhythm.negativeRho)
      assert.deepEqual(a.metrics.features, expected.features)
      assert.deepEqual(a.metrics.C1, expected.C1)
      assert.equal(a.metrics.quality, expected.quality)
      await d.delete()
      result.samples.push({ seed: expected.seed, worldHash: a.metrics.worldHash, rho: a.pace.negativeRho })
    })
  }
  await testSeed(page.locator('#pickinfo a'), survey[pick])
  if (controlled)
    for (let [i, item] of controlled.options.entries()) {
      await page.locator('#optA').selectOption(String(i))
      const anchor = page.locator('#traceA a')
      assert.equal((await anchor.getAttribute('href')).split('?seed=')[1], item.seed)
      const expected = survey.find((t) => t.seed === item.seed)
      assert.equal(expected.worldHash, item.hash)
      await testSeed(anchor, expected)
    }
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.remote, [])
  writeFileSync('reports/links.json', JSON.stringify(result, null, 2))
  console.log('Standalone report verified', result.samples)
} finally {
  await browser.close()
}
