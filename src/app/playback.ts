import { P, V, angleDiff, clamp, lerp, round, hex, sub, up, angles } from '../core/math'
import { Player, Input, dt } from '../motion/player'
import { Pilot, Pulse, inputs } from '../motion/replay'
import { Result } from '../evaluate/evaluate'
import { expedition } from '../verify/expedition'
import { $, btn, esc, pane, notice, icon, time, heig, set } from './ui'
import { chamber, nearest } from './journal'
import { Stage } from '../view/scene'
import { type Cue, cueSheet } from '../motion/cues'

export type Recording = { name: string; rows: Pulse[]; cues?: Cue[] }
export function recording(a: Result, k: string, own: Pulse[]): Recording {
  if (k === 'gold')
    return { name: '推荐探索', rows: a.physics.bot.rows, cues: cueSheet(a.w.edges, a.physics.bot.summary()) }
  if (k === 'side') {
    let r = expedition(a)
    if (!r.ok) throw Error('此布局的全机关连走未通过。' + r.error)
    return { name: '全机关与潮音', rows: r.rows, cues: cueSheet(a.w.edges, r.summary) }
  }
  if (k === 'own') return { name: '我的探索', rows: own }
  let r = a.routes.alternatives[+k]
  if (!r) throw Error('此路线不存在')
  let b = new Pilot(a.c)
  if (!b.run(r) || !b.pl.finished) throw Error('支路回放未通过。' + b.problem)
  return { name: r.name, rows: b.rows, cues: cueSheet(a.w.edges, b.summary()) }
}
export function chooseReplay(a: Result, own: Pulse[]) {
  const b = (k: string, label: string, note: string) =>
    btn('record-' + k, '<span>' + label + '</span><span class="minor">' + note + '</span>', 'outline line')
  return pane(
    'PLAYBACK　/　90 HZ',
    '路线回放',
    `<p class="hint">从出生点重新执行方向和按键。拖动进度条可以复看门点、失足和机关状态变化。</p>
 <div class="stack">
 ${b('gold', '推荐探索', a.metrics.primary + ' 段　/　' + time(a.metrics.seconds))}
 ${a.routes.alternatives.map((r, i) => b('' + i, r.name, r.steps.length + ' 段')).join('')}
 ${b('side', '全机关与潮音', '含落水与检查点重置')}
 ${own.length ? b('own', '我的探索', time(own.reduce((n, r) => n + r[0], 0) * dt)) : ''}
 </div><div class="toolbar">${btn('downloadReplay', '导出主线输入')}${btn('back', '返回')}</div>`,
  )
}
export class Playback {
  pl: Player
  frames: Generator<Input>
  paused = false
  speed = 1
  ticks: number
  last = -1
  yaw = 0
  pitch = 0
  constructor(
    public a: Result,
    public data: Recording,
  ) {
    this.pl = new Player(a.c)
    this.frames = inputs(data.rows)
    this.ticks = data.rows.reduce((n, t) => n + t[0], 0)
    this.yaw = data.rows[0]?.[1] ?? 0
    this.pitch = data.rows[0]?.[2] ?? 0
    $('#replayName').textContent = data.name
    const cue = $<HTMLSelectElement>('#cue')
    cue.hidden = !data.cues?.length
    cue.replaceChildren(
      new Option('跳至回放事件  ·  ' + (data.cues?.length ?? 0) + ' 处', ''),
      ...(data.cues ?? []).map((q) => new Option(time(q.tick / P.hz) + '　' + q.name, String(q.tick))),
    )
    cue.onchange = () => {
      if (!cue.value) return
      this.bookmark(+cue.value)
      cue.value = ''
      cue.blur()
    }
    this.sync()
  }
  sync() {
    const p = this.pl
    set('#playpause', icon(this.paused ? 'play' : 'pause'))
    $('#playpause').setAttribute('aria-label', this.paused ? '播放' : '暂停回放')
    $('#speed').textContent = this.speed + '×'
    $('#replayTime').textContent = time(p.age / P.hz) + ' / ' + time(this.ticks / P.hz)
    $<HTMLInputElement>('#scrub').value = String(Math.round((p.age * 1000) / this.ticks))
    let top = chamber(nearest(p), p.w)
    $('#replayLoc').textContent = (p.finished ? '引航火已点亮' : top) + '　' + heig(p.p.y)
  }
  advance() {
    let r = this.frames.next()
    if (r.done) {
      this.paused = true
      return
    }
    this.pl.tick(r.value)
    if (this.pl.age >= this.ticks) {
      this.paused = true
      this.sync()
    }
  }
  seek(fraction: number) {
    let target = Math.round(this.ticks * clamp(fraction))
    if (target < this.pl.age) {
      this.frames = inputs(this.data.rows)
      this.pl = new Player(this.a.c)
    }
    while (this.pl.age < target) this.advance()
    this.yaw = this.pl.yaw
    this.pitch = this.pl.pitch
    this.sync()
  }
  bookmark(tick: number) {
    this.paused = true
    this.seek(tick / this.ticks)
  }
  toggle() {
    if (this.pl.age === this.ticks) {
      this.seek(0)
      this.paused = false
    } else this.paused = !this.paused
    this.sync()
  }
  changeSpeed() {
    const levels = [0.5, 1, 1.5, 2, 4]
    this.speed = levels[(levels.indexOf(this.speed) + 1) % levels.length]
    this.sync()
  }
  render(stage: Stage, fov: number, bob: number, seconds: number, t: number) {
    let p = this.pl,
      r = 1 - Math.exp(-seconds * 11 * this.speed)
    this.yaw += r * angleDiff(p.yaw, this.yaw)
    this.pitch = lerp(this.pitch, p.pitch, r)
    let follow = up(
      stage.D.map(p.p),
      P.eye + ((p.grounded ? Math.sin(p.bob * 3.55) * 0.014 : 0) - p.land * 0.09) * bob,
    )
    let d = {
      x: Math.sin(this.yaw) * Math.cos(this.pitch),
      y: Math.sin(this.pitch),
      z: -Math.cos(this.yaw) * Math.cos(this.pitch),
    }
    stage.aim(follow, { x: follow.x + d.x, y: follow.y + d.y, z: follow.z + d.z }, fov)
    stage.draw(p, t)
    if (this.last !== Math.floor(p.age / 11)) {
      this.last = Math.floor(p.age / 11)
      this.sync()
    }
  }
}
