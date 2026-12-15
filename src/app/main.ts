import { P, add, sub, round, pi, angles, clamp, lerp, xz, hex, v } from '../core/math'
import { Genome, Motif, initFlags, motifs, World } from '../core/types'
import { mid } from '../world/shape'
import { evaluate, exportSummary, Result } from '../evaluate/evaluate'
import { loadMaterialLibrary, toBase, light } from '../view/photometry'
import { loadScans } from '../view/scans'
import { Stage } from '../view/scene'
import { clearanceAudit } from '../view/occlusion'
import { Player, Input, dt } from '../motion/player'
import { record, Pulse } from '../motion/replay'
import { Journal, chamber, nearest, displayEvent, echoCount } from './journal'
import { Coast } from './audio'
import { Playback, chooseReplay, recording } from './playback'
import { Inspector } from './inspector'
import {
  $,
  btn,
  pane,
  settings,
  esc,
  loadOptions,
  save,
  keyList,
  notice,
  workshop,
  download,
  time,
  randomKey,
  icon,
  set,
  showHome,
  touchInput,
  Card,
  Options,
} from './ui'
import type { Job } from './worker'

declare const __WORKER__: string, __CARDS__: (Card & { hash: string })[]
type Mode = 'home' | 'play' | 'audit' | 'replay' | 'boot'
type Overlay = '' | 'options' | 'work' | 'replays' | 'keys' | 'pause' | 'map' | 'win'
type Session = { p: Player; j: Journal; rows: Pulse[]; started: boolean }
const canvas = $<HTMLCanvasElement>('#vista'),
  panel = $('#panel')
const cards: Card[] = __CARDS__,
  opt = loadOptions()
const keys = new Set<string>(),
  down = (k: string) => Number(keys.has(k)),
  tap = new Set<string>()
const audio = new Coast(),
  library = new Map<Genome, Session>()
let stage: Stage,
  a: Result,
  session: Session,
  active = 0,
  mode: Mode = 'boot',
  page: Overlay = '',
  returnPage: Overlay = ''
let playback: Playback | undefined, audit: Inspector | undefined
let worker: Worker | undefined,
  customLog: unknown,
  accumulator = 0,
  elapsed = 0,
  lastTick = 0,
  lastEvent = 0,
  lastUI = -1,
  hudUntil = 0
let recall = 0,
  recalled = false,
  turnX = 0,
  turnY = 0,
  fallback = false,
  dragId = -1,
  pointerX = 0,
  pointerY = 0,
  joystick = -1,
  stim = { x: 0, z: 0, run: false },
  mutedGain = 0
let cameraYaw = -2.07,
  rotating = false,
  forgot = 0
const stats = { frame: [] as number[], buildMs: 0, workerMs: 0, geometryMs: 0, loaded: false }
const now = () => performance.now()
function changed(next: Mode) {
  mode = next
  document.body.dataset.mode = next
  document.body.classList.remove('clean')
  accumulator = 0
  lastTick = now()
  clearKeys()
}
function clearKeys() {
  keys.clear()
  tap.clear()
  turnX = turnY = recall = 0
  recalled = false
  dragId = joystick = -1
  stim = { x: 0, z: 0, run: false }
  $('#joystick i').style.transform = ''
  $('#recall').textContent = ''
}
function unlock() {
  if (document.pointerLockElement === canvas) document.exitPointerLock()
}
async function lock() {
  if (fallback || !canvas.requestPointerLock || touchInput()) return
  if (document.pointerLockElement === canvas) return
  try {
    await canvas.requestPointerLock()
  } catch {
    noLock()
  }
}
function noLock() {
  fallback = true
  if (mode === 'play' && !page) notice('拖动鼠标或用方向键环视，P 暂停')
}
function onAudio() {
  $('#audioIcon').setAttribute('href', opt.gain ? '#ico-volume' : '#ico-mute')
  audio.set(page && mode === 'play' ? opt.gain * 0.42 : opt.gain)
  save(opt)
}
function createSession(a: Result): Session {
  let p = new Player(a.c),
    j = new Journal(a)
  const first = a.routes.golden.points.find((t) => xz(t, p.p) > 0.44)
  if (first) p.yaw = angles(sub(a.c.warp.map(first), a.c.warp.map(p.p))).yaw
  return { p, j, rows: [], started: false }
}
function select(i: number) {
  let c = cards[i],
    existing = library.get(c.g)
  let start = now()
  let res = existing?.j.a ?? evaluate(structuredClone(c.g), { full: true, save: true })
  const hash = (c as Card & { hash?: string }).hash
  if (hash && res.metrics.worldHash !== hash)
    throw Error('逻辑几何复验不一致 ' + res.metrics.worldHash + ' / ' + hash)
  if (!res.metrics.valid || !res.metrics.readable || res.w.repairs.length)
    throw Error('关卡未通过全量校验。' + res.bad.map((q) => q.code).join(','))
  stats.buildMs = round(now() - start, 2)
  const at = now()
  const volume = c.lighting
  if (volume.basis) {
    let bytes = toBase(volume.basis)
    const length = volume.probes * 4
    if (bytes.length !== length * 3) throw Error('光照体积大小不匹配')
    volume.data = bytes.subarray(0, length)
    volume.blue = bytes.subarray(length, length * 2)
    volume.red = bytes.subarray(length * 2)
    delete volume.basis
  }
  stage.rebuild(res.w, res.proxy.skin, volume)
  stats.geometryMs = round(now() - at, 2)
  a = res
  active = i
  session = existing ?? createSession(a)
  library.set(c.g, session)
  cameraYaw = [-2.05, -0.875, 1.185, -2.1][i]
  home()
}
function abortJob() {
  worker?.terminate()
  worker = undefined
}
function home() {
  abortJob()
  playback = undefined
  audit?.close()
  audit = undefined
  page = returnPage = ''
  panel.innerHTML = ''
  unlock()
  changed('home')
  showHome(cards, active, a, session.started && !session.p.finished)
  $('#readout').classList.remove('open')
  $('#notice').classList.remove('open')
  $('#flash').style.opacity = '0'
  onAudio()
}
function headline(title: string, subtitle: string, secs = 3.2) {
  let h = $('#readout')
  h.innerHTML = esc(title) + '<small>' + esc(subtitle) + '</small>'
  h.classList.add('open')
  hudUntil = elapsed + secs
}
function start(restart = false) {
  if (restart || session.p.finished) {
    session = createSession(a)
    library.set(cards[active].g, session)
  }
  page = returnPage = ''
  panel.innerHTML = ''
  changed('play')
  canvas.focus()
  void lock()
  onAudio()
  lastEvent = session.p.events.length
  lastUI = -1
  if (!session.started) {
    session.started = true
    headline(
      cards[active].name,
      touchInput()
        ? '左侧摇杆移动　·　右侧滑动环视　·　点「寻」指路'
        : '循灯火与铜管辨路　·　M 查看潮汐图　·　Q 指路',
      3.85,
    )
  }
  $('#touch [data-do="hint"]').setAttribute('aria-pressed', String(session.j.reveal))
  $('#touch [data-do="lamp"]').setAttribute('aria-pressed', String(stage.lamp))
  session.j.update(session.p)
}
function toggleGuide() {
  session.j.reveal = !session.j.reveal
  $('#touch [data-do="hint"]').setAttribute('aria-pressed', String(session.j.reveal))
  if (!touchInput()) notice(session.j.reveal ? '已显示下一段方向　·　再次按 Q 隐藏' : '已收起指引', 1650)
  session.j.update(session.p)
}
function overlay(p: Overlay, k?: number) {
  document.body.classList.remove('clean')
  const prior = page
  if (prior === 'work') abortJob()
  returnPage =
    p === 'keys' && prior === 'options'
      ? 'options'
      : (p === 'options' || p === 'keys') && mode === 'play'
        ? 'pause'
        : ''
  page = p
  clearKeys()
  unlock()
  onAudio()
  let body = ''
  if (p === 'options') body = settings(opt)
  if (p === 'work') body = workshop(a)
  if (p === 'replays') body = chooseReplay(a, session.rows)
  if (p === 'keys') body = pane('CONTROLS', '操作说明', keyList() + btn('back', '返回', 'primary wide'))
  if (p === 'pause')
    body = pane(
      'PAUSED　/　' + time(session.p.age * dt),
      cards[active].name,
      `<p class="hint">${chamber(nearest(session.p), a.w)}　·　${session.p.cp ? '已点亮避潮灯' : '起点重置'}　·　收集 ${echoCount(session.p)} / ${a.w.g.sites.echo.length}</p>
  <div class="stack">${btn('play', '继续探索　' + icon('start'), 'primary')}<div class="grid">${btn('map', '潮汐图')}${btn('keys', '操作说明')}${btn('options', '设置')}${btn('restart', '重新开始')}${touchInput() ? btn('grayToggle', stage.gray ? '恢复建筑材质' : '切换逻辑灰盒') + btn('recall', session.p.cp ? '回到避潮灯' : '回到起点') : ''}</div>
  ${btn('home', '返回关卡档案')}</div><div class="minor" style="margin-top:13px">切换关卡会保留本次探索，关闭网页后进度清除。</div>`,
    )
  if (p === 'map') body = session.j.page(session.p, k)
  if (p === 'win') {
    const player = session.p
    body = pane(
      'TIDEMARK　/　' + cards[active].en,
      '引航火已点亮',
      `<p class="hint">海雾有了方向。远处传来第一声回航的船笛。</p>
  <div class="statbar"><div><strong>${time(player.age * dt)}</strong><label>探索时间</label></div><div><strong>${echoCount(player)} / ${a.w.g.sites.echo.length}</strong><label>潮音残片</label></div><div><strong>${player.deaths}</strong><label>重置次数</label></div></div>
  <div class="stack">${btn('ownExport', '保存本次探索输入', 'primary')}${btn('record-own', '观看本次探索')}${btn('home', '返回关卡档案')}</div>`,
    )
  }
  panel.innerHTML = body
  if (p === 'map') session.j.draw(session.p)
}
function back() {
  if (page) {
    if (returnPage) return overlay(returnPage)
    if (mode === 'play') {
      if (page === 'win') return home()
      return start()
    }
    overlay('')
    return
  }
  if (mode === 'play') overlay('pause')
  if (mode === 'audit' || mode === 'replay') home()
}
function launch(job: Job) {
  let log = $('#workLog'),
    button = $<HTMLButtonElement>('#generate'),
    start = now()
  if (worker) {
    abortJob()
    log.textContent = '搜索已取消。'
    button.textContent = '开始生成'
    return
  }
  const url = URL.createObjectURL(new Blob([__WORKER__], { type: 'text/javascript' }))
  worker = new Worker(url)
  URL.revokeObjectURL(url)
  const pending = worker
  log.textContent = job.gene ? '正在全量校验基因…' : '正在物化并验证候选…'
  button.textContent = '取消生成'
  worker.onerror = (e) => {
    abortJob()
    log.textContent = '后台生成失败。' + e.message
    button.textContent = '开始生成'
  }
  worker.onmessage = (e) => {
    if (pending !== worker) return
    let r = e.data
    if (r.type === 'bake') {
      log.textContent = '正在烘焙间接光与反射…'
      return
    }
    if (r.type === 'progress') {
      let progress = clamp(r.index / Math.max(r.limit + 1, r.index + 1))
      log.innerHTML = `<progress max="1" value="${progress}"></progress>${esc(r.phase)} · ${esc(r.op)}　/　第 ${r.index} 次评估<br>${r.feasible} 个可行生态位　·　当前 C2　${r.best.toFixed(3)}`
      return
    }
    stats.workerMs = round(now() - start, 2)
    abortJob()
    button.textContent = '开始生成'
    if (r.type === 'failure') {
      log.textContent = r.text
      return
    }
    let g: Genome = r.g
    const previous = cards[3]
    try {
      cards[3] = {
        name: { twins: '潮鸥双塔', citadel: '海钟卫城', bowl: '沉湾堡垒', steps: '千礁阶城' }[g.motif],
        en: 'GENERATED',
        g,
        hash: r.hash,
        lighting: r.lighting,
      }
      select(3)
      if (previous) library.delete(previous.g)
      customLog = r.log
      notice(
        (job.gene ? '已校验并载入' : '已生成 ') +
          g.seed +
          '　·　' +
          a.w.zones.length +
          ' 区　·　C1 ' +
          (a.metrics.penalty === 0 ? '全项达标' : round(a.metrics.penalty, 6)),
        4300,
      )
    } catch (ex) {
      if (previous) cards[3] = previous
      else cards.length = 3
      log.textContent = '全量复验未通过。' + String(ex)
    }
  }
  worker.postMessage(job)
}
function beginReplay(id: string) {
  const data = recording(a, id, session.rows)
  if (!data.rows.length) return
  page = returnPage = ''
  panel.innerHTML = ''
  unlock()
  changed('replay')
  playback = new Playback(a, data)
  lastEvent = 0
  onAudio()
}

function act(k: string) {
  const g = a.w.g
  if (k === 'back') return back()
  if (k === 'report')
    return download(g.seed + '-validation.json', {
      ...exportSummary(a),
      search: active === 3 ? customLog : undefined,
    })
  if (mode === 'audit') return audit?.action(k)
  if (k === 'home' || k === 'replayend') return home()
  if (k === 'play') return start()
  if (k === 'restart') return start(true)
  if (k === 'hint') return toggleGuide()
  if (mode === 'play' && k === 'lamp') {
    stage.lamp = !stage.lamp
    $('#touch [data-do="lamp"]').setAttribute('aria-pressed', String(stage.lamp))
    return
  }
  if (page === 'pause' && k === 'grayToggle') {
    stage.gray = !stage.gray
    return start()
  }
  if (page === 'pause' && k === 'recall') {
    start()
    tap.add('reset')
    return
  }
  if (k === 'audit') {
    changed('audit')
    audit = new Inspector(a, stage, cards[active].lighting)
    audit.open()
    return
  }
  if (k === 'options' || k === 'work' || k === 'keys' || k === 'pause' || k === 'map') return overlay(k)
  if (k === 'sound') {
    if (opt.gain) {
      mutedGain = opt.gain
      opt.gain = 0
    } else opt.gain = mutedGain || 46
    onAudio()
    notice(opt.gain ? '已开启声音' : '已静音', 1400)
    return
  }
  if (k.startsWith('case-')) {
    let i = +k.slice(5)
    if (i !== active) select(i)
    return
  }
  if (k.startsWith('layer-')) return overlay('map', +k.slice(6))
  if (k === 'save') return download(g.seed + '-genome.json', g)
  if (k === 'import') return $('#import').click()
  if (k === 'roll') {
    $<HTMLInputElement>('#seed').value = randomKey()
    return
  }
  if (k === 'generate') {
    const seed = $<HTMLInputElement>('#seed').value.trim(),
      motif = ($<HTMLSelectElement>('#motif').value || undefined) as Motif | undefined
    if (!seed && !worker) return notice('请填写种子或点击骰子生成随机种子')
    return launch({ seed, motif, budget: +$<HTMLSelectElement>('#budget').value })
  }
  if (k === 'watch') return overlay('replays')
  if (k.startsWith('record-')) return beginReplay(k.slice(7))
  if (k === 'playpause') return playback?.toggle()
  if (k === 'speed') return playback?.changeSpeed()
  if (k === 'ownExport' || k === 'downloadReplay') {
    let own = k === 'ownExport',
      rows = own ? session.rows : a.physics.bot.rows
    return download(g.seed + (own ? '-my' : '') + '-replay.json', {
      seed: g.seed,
      worldHash: a.metrics.worldHash,
      hz: P.hz,
      format: ['ticks', 'yaw', 'pitch', 'buttons'],
      hash: hex(rows),
      rows,
    })
  }
}
document.addEventListener('click', (e) => {
  let el = (e.target as HTMLElement).closest<HTMLElement>('[data-do]')
  if (!el) return
  try {
    audio.enable(opt.gain)
    act(el.dataset.do!)
  } catch (x) {
    console.error(x)
    notice(String(x), 6200)
  }
})
document.addEventListener('input', (e) => {
  let el = e.target as HTMLInputElement
  if (el.id === 'scrub') {
    if (playback) {
      playback.paused = true
      playback.seek(+el.value / 1000)
    }
  } else if (mode === 'audit') audit?.option(el)
  else if (el.dataset.opt) {
    const key = el.dataset.opt as keyof Options
    opt[key] = +el.value
    if (key === 'quality') stage.configure(opt.quality)
    else el.parentElement!.querySelector('b')!.textContent = el.value + (key === 'fov' ? '°' : '%')
    if (key === 'gain') audio.enable(opt.gain)
    onAudio()
  } else if (el.id === 'budget') {
    $('#budgetTip').textContent = +el.value
      ? '搜索会从输入种子及其衍生种子中选优。请导出基因保留优化结果。'
      : '只物化输入种子并逐边验证，不会从衍生种子选优。'
  }
})
$('#import').addEventListener('change', async (e) => {
  let el = e.target as HTMLInputElement,
    f = el.files?.[0]
  el.value = ''
  if (!f || page !== 'work') return
  if (f.size > 900000) return notice('基因文件过大，请选择单关 genome.json')
  try {
    const gene = JSON.parse(await f.text())
    if (page === 'work' && !worker) launch({ gene, seed: gene.seed, budget: 0 })
  } catch {
    notice('无法读取，请选择基因 JSON 文件')
  }
})
window.addEventListener('keydown', (e) => {
  if (mode === 'boot') return
  let k = e.code
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.target instanceof HTMLSelectElement && k !== 'Escape') return
  if (k === 'Escape') {
    if (document.pointerLockElement === canvas) return
    if (!e.repeat && performance.now() - forgot > 160) back()
    return
  }
  if (page && e.target instanceof HTMLInputElement && e.target.type === 'text') {
    if (k === 'Enter' && page === 'work' && !worker) act('generate')
    return
  }
  if (k === 'KeyP' && mode === 'play' && !e.repeat) {
    back()
    return
  }
  if ((k === 'KeyM' || k === 'Tab') && mode === 'play' && (!page || page === 'map')) {
    if (!e.repeat) page ? back() : overlay('map')
    e.preventDefault()
    return
  }
  if (page) return
  if (k === 'KeyG' && !e.repeat && audit?.camera !== 'study') {
    stage.gray = !stage.gray
    notice(stage.gray ? '逻辑灰盒　·　格距 1 m　·　按 G 还原' : '建筑材质　·　按 G 查看灰盒')
    return
  }
  if (k === 'KeyH' && !e.repeat) {
    document.body.classList.toggle('clean')
    return
  }
  if (k === 'KeyF' && (mode === 'play' || mode === 'replay') && !e.repeat) {
    stage.lamp = !stage.lamp
    return
  }
  if (mode === 'home' && k === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault()
    audio.enable(opt.gain)
    start()
    return
  }
  if (mode === 'replay' && playback && !e.repeat) {
    if (k === 'Space') {
      playback.toggle()
      e.preventDefault()
    }
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      playback.seek((playback.pl.age + (k === 'ArrowLeft' ? -1 : 1) * 5 * P.hz) / playback.ticks)
      e.preventDefault()
    }
    return
  }
  if (mode === 'audit' && audit && !e.repeat && (k === 'ArrowLeft' || k === 'ArrowRight')) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
    audit.action(k === 'ArrowLeft' ? 'prev' : 'next')
    e.preventDefault()
    return
  }
  if (mode !== 'play' && mode !== 'audit') return
  if (mode === 'play' && k === 'KeyQ' && !e.repeat) {
    toggleGuide()
    return
  }
  if (['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Space'].includes(k)) e.preventDefault()
  if (!keys.has(k)) tap.add(k)
  keys.add(k)
})
window.addEventListener('keyup', (e) => {
  keys.delete(e.code)
})
window.addEventListener('blur', () => {
  clearKeys()
  if (mode === 'play' && !page) overlay('pause')
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (mode === 'play' && !page) overlay('pause')
    if (playback) {
      playback.paused = true
      playback.sync()
    }
  }
})
document.addEventListener('pointerlockerror', noLock)
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) {
    if (mode !== 'play' || page) unlock()
    return
  }
  if (mode === 'play' && !page) {
    forgot = now()
    overlay('pause')
  }
})
canvas.addEventListener('contextmenu', (e) => e.preventDefault())
canvas.addEventListener('pointerdown', (e) => {
  if (page || mode === 'replay' || mode === 'boot') return
  if (mode === 'play' && e.pointerType !== 'touch' && !document.pointerLockElement && !fallback) void lock()
  if (!document.pointerLockElement) {
    dragId = e.pointerId
    pointerX = e.clientX
    pointerY = e.clientY
    rotating = true
    canvas.setPointerCapture(dragId)
  }
})
function turn(dx: number, dy: number, m = 1) {
  let v = m * (opt.sensitivity * 0.000035 + 0.00057)
  turnX += clamp(dx, -200, 200) * v
  turnY -= clamp(dy, -200, 200) * v
}
document.addEventListener('mousemove', (e) => {
  if (mode === 'play' && !page && document.pointerLockElement === canvas) turn(e.movementX, e.movementY)
})
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== dragId || page || document.pointerLockElement) return
  let x = e.clientX - pointerX,
    y = e.clientY - pointerY
  pointerX = e.clientX
  pointerY = e.clientY
  if (mode === 'audit') audit?.drag(x, y, e.buttons === 2 || e.shiftKey)
  if (mode === 'play') turn(x, y, e.pointerType === 'touch' ? 2.16 : 1)
  if (mode === 'home') cameraYaw += x * 0.0045
})
canvas.addEventListener(
  'wheel',
  (e) => {
    if (mode === 'audit') audit?.wheel(e.deltaY)
  },
  { passive: true },
)
function steer(e: PointerEvent) {
  let a = $('#joystick').getBoundingClientRect(),
    x = e.clientX - a.x - a.width / 2,
    y = e.clientY - a.y - a.height / 2,
    d = Math.hypot(x, y)
  let k = Math.atan2(-y, x),
    j = (Math.round(k / (pi / 4)) * pi) / 4
  stim = { x: d > 9 ? Math.round(Math.cos(j)) : 0, z: d > 9 ? Math.round(Math.sin(j)) : 0, run: d > 40 }
  $('#joystick i').style.transform =
    `translate(${clamp(d, 0, 34) * Math.cos(k)}px,${-clamp(d, 0, 34) * Math.sin(k)}px)`
}
$('#joystick').addEventListener('pointerdown', (e) => {
  joystick = e.pointerId
  $('#joystick').setPointerCapture(joystick)
  steer(e)
})
$('#joystick').addEventListener('pointermove', (e) => {
  if (e.pointerId === joystick) steer(e)
})
for (let type of ['pointerup', 'pointercancel'] as const)
  document.addEventListener(type, (e) => {
    if (e.pointerId === dragId) {
      dragId = -1
      rotating = false
    }
    if (e.pointerId === joystick) {
      joystick = -1
      stim = { x: 0, z: 0, run: false }
      $('#joystick i').style.transform = ''
    }
  })
for (let target of document.querySelectorAll<HTMLElement>('[data-key]'))
  target.addEventListener('pointerdown', (e) => {
    tap.add(target.dataset.key!)
    e.preventDefault()
  })
function simulation() {
  if (mode === 'replay' && playback && !playback.paused) {
    playback.advance()
    return
  }
  if (mode !== 'play' || page) return
  const p = session.p
  let look = dt * 2.16
  if (down('KeyR')) recall += dt
  else {
    recall = 0
    recalled = false
  }
  let reset = (tap.has('reset') || recall >= 1) && !recalled && !p.motion
  if (reset) recalled = true
  const i: Input = {
    x: clamp(down('KeyD') - down('KeyA') + stim.x, -1, 1),
    z: clamp(down('KeyW') - down('KeyS') + stim.z, -1, 1),
    yaw: p.yaw + turnX + (down('ArrowRight') - down('ArrowLeft')) * look,
    pitch: p.pitch + turnY + (down('ArrowUp') - down('ArrowDown')) * look,
    run: keys.has('ShiftLeft') || keys.has('ShiftRight') || stim.run,
    jump: tap.has('Space') || keys.has('Space'),
    use: tap.has('KeyE') || keys.has('KeyE'),
    reset,
  }
  const pending = tap.has('reset') && !reset
  tap.clear()
  if (pending) tap.add('reset')
  turnX = turnY = 0
  record(session.rows, i)
  p.tick(i)
  if (p.finished) overlay('win')
}
function draw(nowMs: number) {
  let delta = clamp((nowMs - lastTick) * 0.001, 0, 0.153)
  if (nowMs > lastTick && stats.loaded) {
    stats.frame.push(nowMs - lastTick)
    if (stats.frame.length > 480) stats.frame.shift()
  }
  lastTick = nowMs
  elapsed += delta
  if (mode === 'boot') return
  stage.lens = opt.lens * 0.01
  const t = elapsed
  if (mode === 'home') {
    let w = a.w,
      d = Math.hypot(w.bounds.x1, w.bounds.z1)
    let mobile = innerWidth / innerHeight < 0.95
    let offset = mobile ? -d * 0.08 : -d * 0.151
    stage.overview(
      cameraYaw + 0.058 * Math.sin(t * 0.133),
      mobile ? 0.3 : 0.237 + 0.014 * Math.sin(t * 0.18),
      d * (mobile ? 1.34 : active === 0 ? 1.034 : 1.005),
      mid(w.bounds, mobile ? 7 : [10.95, 9.38, 8.6, 9.1][active]),
      offset,
      mobile ? 54 : 38,
    )
    stage.draw({ f: { mask: 2, lift: 0, tide: 1 }, echoes: 0, cp: false, finished: false }, t)
    if (!page) audio.update(session.p, false)
  } else if (mode === 'audit') audit!.draw(t, delta, down)
  else {
    if (!page) {
      accumulator += delta * (playback ? (playback.paused ? 0 : playback.speed) : 1)
      while (accumulator >= dt) {
        simulation()
        accumulator -= dt
      }
    }
    const p = playback?.pl ?? session.p
    if (p.events.length < lastEvent) lastEvent = p.events.length
    if (p.events.length - lastEvent > 4) lastEvent = p.events.length - 1
    for (; lastEvent < p.events.length; lastEvent++) {
      const e = p.events[lastEvent]
      audio.event(e, p)
      let note = displayEvent(p, e)
      if (mode === 'play' && note) headline(note[0], note[1])
    }
    if (playback) playback.render(stage, opt.fov, opt.bob / 100, delta, t)
    else {
      if (!page && (t - lastUI > 0.04 || lastUI < 0)) {
        session.j.update(p)
        lastUI = t
        set('#recall', recall && !recalled ? `返回避潮灯 <progress value="${recall}" max="1"></progress>` : '')
        if (t > hudUntil) $('#readout').classList.remove('open')
      }
      stage.pov(p, opt.fov, opt.bob / 100)
      stage.draw(p, t)
    }
    audio.update(p, nearest(p).kind === 'INDOOR')
  }
  stats.loaded = true
}
function fatal(e: unknown) {
  console.error(e)
  changed('boot')
  $('#bootText').textContent = '载入失败。' + String(e) + '　请使用支持 WebGL 2 的桌面浏览器重试。'
}
function frame(t: number) {
  try {
    draw(t)
    requestAnimationFrame(frame)
  } catch (e) {
    fatal(e)
  }
}
if (location.hash === '#qa') {
  Object.defineProperty(window, 'tidemarkClearance', {
    value: () => clearanceAudit(a.c, playback?.data.rows ?? a.physics.bot.rows, [stage.root, stage.oceanGroup]),
  })
  Object.defineProperty(window, 'tidemarkRead', {
    value: () => {
      if (!a) return { mode, page, stats }
      const p = playback?.pl ?? session.p
      return {
        mode,
        page,
        stats,
        seed: a.w.g.seed,
        hash: a.metrics.worldHash,
        flags: p.f,
        position: p.p,
        yaw: p.yaw,
        pitch: p.pitch,
        age: p.age,
        events: p.events.map((e) => e.id),
        finished: p.finished,
        deaths: p.deaths,
        echoes: p.echoes,
        lock: !!document.pointerLockElement,
        score: a.metrics.quality,
        lamp: stage.lamp,
        ev: stage.film.meter(),
        hdr: stage.film.hdr,
        draw: stage.film.stats,
        memory: stage.renderer.info.memory,
        cp: p.cp,
        steps: a.routes.golden.steps.length,
        session: session.started,
        frameId: audit?.index,
        active,
        inspect: audit
          ? {
              view: audit.camera,
              variant: audit.pigment,
              debugStep: audit.active,
              flags: audit.options,
              cut: audit.cut,
            }
          : null,
        replay: playback
          ? { ticks: playback.ticks, paused: playback.paused, signature: hex(playback.data.rows) }
          : null,
        eye: stage.camera.position.toArray(),
        aim: stage.camera.quaternion.toArray(),
        exposureLock: stage.film.manual,
        guide: session.j.reveal,
        preferences: opt,
        gray: stage.gray,
      }
    },
  })
}
requestAnimationFrame(async () => {
  try {
    await loadMaterialLibrary((t) => {
      $('#bootText').textContent = '装载材质与光照　' + Math.round(t * 100) + ' %'
    }, loadScans)
    stage = new Stage(canvas)
    stage.configure(opt.quality)
    const launch = new URLSearchParams(location.search)
    const chapter = Number(launch.get('case') ?? 1) - 1
    stage.gray = launch.get('view') === 'gray'
    onAudio()
    select(Number.isInteger(chapter) && chapter >= 0 && chapter < cards.length ? chapter : 0)
    const freshSeed = launch.get('seed')
    if (freshSeed && /^[a-zA-Z0-9._-]{1,72}$/.test(freshSeed)) {
      act('work')
      $<HTMLInputElement>('#seed').value = freshSeed
      $<HTMLSelectElement>('#budget').value = '0'
      $('#budgetTip').textContent = '按抽样时的原始种子重新生成，并复核物理与机关。'
      act('generate')
    } else if (launch.has('door') || launch.get('view') === 'light' || launch.get('view') === 'fault') {
      act('audit')
      if (launch.get('view') === 'light') audit?.action('study')
      else if (launch.get('view') === 'fault') audit?.action('fault')
      else {
        const id = Number(launch.get('door'))
        audit?.inspect(Number.isInteger(id) && id >= 0 && id < a.fr.frames.length ? id : 0)
        audit?.action('take')
      }
    } else if (['side', 'gold'].includes(launch.get('route') ?? '')) {
      beginReplay(launch.get('route')!)
      const tick = Number(launch.get('tick'))
      if (launch.has('tick') && Number.isInteger(tick) && tick >= 0 && playback) playback.bookmark(tick)
    }
    requestAnimationFrame(frame)
  } catch (e) {
    fatal(e)
  }
})
