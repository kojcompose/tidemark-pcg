import * as T from 'three'
import {
  P,
  V,
  angles,
  add,
  sub,
  v,
  view,
  up,
  flat,
  perp,
  cross,
  unit,
  pi,
  range,
  clamp,
  round,
  mix,
} from '../core/math'
import { World, Flags, initFlags, Route, Zone } from '../core/types'
import { Result } from '../evaluate/evaluate'
import { verify } from '../verify/state'
import { Stage } from '../view/scene'
import { selectPigment } from '../view/photometry'
import { LightVolume } from '../view/irradiance'
import { disposeGroup, xyz } from '../view/batch'
import { mid } from '../world/shape'
import { headroom, skyExposed, support } from '../world/indices'
import { chamber } from './journal'
import { $, set, esc, icon, btn, choose, close, names, heig, kinds } from './ui'
const line = (k: string, v: string | number) =>
  `<div class="line"><span>${esc(k)}</span><em>${esc(v)}</em></div>`
const chart = (values: number[], color: string, tip = -1, max = Math.max(...values)) => {
  const x = (i: number) => (i / (values.length - 1)) * 380 + 2
  let points = values.map((n, i) => x(i) + ',' + (85 - (78 * n) / max)).join(' ')
  return `<svg viewBox="0 0 384 90" class="chart"><path d="M2 85H382M2 46H382M2 7H382" stroke="#476264" stroke-width="1" stroke-dasharray="4 4"/><polygon points="2,85 ${points} 382,85" fill="${color}" opacity=".12"/><polyline fill="none" stroke="${color}" stroke-width="2.5" points="${points}"/>${tip < 0 ? '' : `<path d="M${x(tip)} 1V90" stroke="white" stroke-width="2"/>`}</svg>`
}
function axes(q: { dir: V }) {
  let u = perp(flat(q.dir)),
    h = unit(cross(u, q.dir))
  return (j: number) => unit(add(add(q.dir, u, ((j % 9) - 4) * 0.195), h, (2 - Math.floor(j / 9)) * 0.202))
}
export class Inspector {
  cut = 100
  yaw = -2.22
  elev = 0.75
  center: V
  distance = 80
  index = 0
  zone = 0
  camera: 'orbit' | 'take' | 'fly' | 'study' = 'orbit'
  pigment: 0 | 1 | 2 = 0
  fault: ReturnType<typeof verify>
  active = -1
  clock = 0
  playing = false
  glance = v()
  options = { golden: true, graph: false, reserved: false, frustum: false, cit: false, landmarks: true }
  constructor(
    public a: Result,
    public stage: Stage,
    public lighting: LightVolume,
  ) {
    this.fault = verify(a.w, { faultSealAfterCP: true, forceAllBits: true })
    this.center = mid(a.w.bounds, 3)
    this.distance = Math.hypot(a.w.bounds.x1, a.w.bounds.z1) * 0.99
    this.index = a.fr.frames.findIndex((f) => f.seen.includes('beacon') && !f.branch)
    if (this.index === -1) this.index = a.proxy.worst
    this.zone = this.a.w.zones.findIndex((z) => z.id === this.frame.from)
  }
  get frame() {
    return this.a.fr.frames[this.index]
  }
  get f(): Flags {
    const bad = this.fault.counterexample[this.active]
    if (bad) return { mask: bad.k, tide: bad.t, lift: bad.lift }
    return this.frame.f
  }
  open() {
    const { metrics: m, state, fr, w } = this.a
    const flags = [
      ['golden', '主干路线'],
      ['graph', '全通路'],
      ['reserved', '交通核净空'],
      ['frustum', '45 条射线'],
      ['cit', 'CIT 竖列'],
      ['landmarks', '任务锚点'],
    ]
    $('#panel').className = 'inspect'
    set(
      '#panel',
      `<aside class="pane" id="inspector">${close()}<div class="eyebrow">INSPECTOR　/　${m.worldHash}</div><h2>空间审计</h2>
  <div class="statbar"><div><strong>${m.zones}</strong><label>区块</label></div><div><strong>${m.edges}</strong><label>拓扑边</label></div><div><strong>${state.regions}</strong><label>缩点后</label></div></div>
  <div class="grid">${btn('orbit', '环绕视图', 'outline chosen')}${btn('fly', '自由飞行')}</div>${this.lighting.experiment ? btn('study', '间接光实验　/　地面换色', 'outline wide') : ''}<h3 class="line">水平剖切 <span id="cutText">完整建筑</span></h3>
  <input type="range" id="cut" aria-label="剖切标高" min="-5" max="22" value="22" step="0.25">
  <div class="inspector-controls">${flags.map(([k, t]) => `<label><input type="checkbox" data-flag="${k}" ${this.options[k as keyof typeof this.options] ? 'checked' : ''}> ${t}</label>`).join('')}</div>
  <hr><h3 class="line">门点采样　${fr.frames.length}<button data-do="worst" class="key">最弱边界</button></h3>
  <select id="take" class="wide" aria-label="采样门点">${choose(
    fr.frames.map((f, i) => [i, (f.branch ? '支线 ' : '主线 ') + f.index + '　' + f.edge]),
    this.index,
  )}</select>
  <div class="line" style="margin:9px 0 16px">${btn('prev', '上一处')}${btn('take', '进入视角')}${btn('next', '下一处')}</div>
  <h3>CIT 柱列取样</h3><select id="zid" aria-label="CIT 柱列" class="wide">${choose(
    w.zones.map((z, i) => [i, z.id + '　' + chamber(z, w) + ' ' + heig(z.p.y)]),
    this.zone,
  )}</select>
  <div id="inspectTip" style="margin-top:9px"></div>
  <div class="toolbar">${btn('fault', '故障反例')}${btn('report', '导出验收')}${btn('back', '返回')}</div></aside>
  <aside id="diagnostics" class="pane"></aside><div id="inspectHelp" class="stageNotes"></div>`,
    )
    this.refresh()
  }
  diagnostic() {
    const { state: s, metrics: m, proxy, pace, load, physics } = this.a,
      f = this.frame,
      b = proxy.after[this.index]
    if (this.camera === 'study') {
      const e = this.lighting.experiment!,
        l = this.lighting
      const list = (c: number[]) => c.map((n) => round(n, 3)).join(' / ')
      set(
        '#diagnostics',
        `<b>间接光实验　/　背光墙</b>
   <p class="hint">关闭局部灯具，锁定机位、日照、墙材质与曝光。切换画外地面的反射率，观察墙面上的漫反射。每种材质独立计算三轮光照。</p>
   <div class="grid">${btn('blue', '蓝地面', this.pigment === 1 ? 'outline chosen' : 'outline')}${btn('red', '红地面', this.pigment === 2 ? 'outline chosen' : 'outline')}${btn('neutral', '原材质', !this.pigment ? 'outline chosen' : 'outline')}${btn('orbit', '返回环绕')}</div>
   <hr>${line('镜头 / 曝光增益', '34° / ' + round(e.exposure, 2))}${line('机位距墙', '1.42 m')}${line('墙体编号', e.id)}${line('中央阴影采样', e.roi.shade + ' / ' + e.roi.samples)}
   ${line('探针网格', l.nx + ' × ' + l.ny + ' × ' + l.nz)}${line('可用探针', l.active)}${line('主射线', l.rays)}${line('日照射线', l.shadowRays)}
   <hr><b>墙前间接光　/　线性 RGB</b>${line('蓝', list(e.blue))}${line('红', list(e.red))}${line('原材质', list(e.indirect))}
   <p class="hint">体积探针由 L0 静态几何计算。固定退潮、放桥状态。数值是墙前的插值样本，屏幕最终颜色还受石材、曝光和色调映射影响。</p>`,
      )
      return
    }
    if (this.active >= 0) {
      const h = this.fault,
        c = h.counterexample[this.active]
      set(
        '#diagnostics',
        `<b>反例实验　/　独立副本</b><p class="hint">注入故障，点亮避潮灯后无法再取得海床印。回放从出生到首个无解状态的图路径。</p>${line('正式无解状态', s.locks)}${line('故障后 R / W', h.R + ' / ' + h.W)}${line('故障后无解状态', h.locks)}
   <hr>${line('步骤', this.active + 1 + ' / ' + h.counterexample.length)}${line('动作', c.action)}${line('节点', c.zones.join(' '))}${line('潮位', c.t ? '涨' : '退')}${line('检查点', c.cp ? '已开启' : '未开启')}${line('持久掩码', c.k)}
   <p class="hint">${this.active === h.counterexample.length - 1 ? '已进入 R ∖ W。此后即使死亡重置，印信也无法取得。' : '红线为已走路径。'}</p><div class="grid">${btn('badprev', '上一步')}${btn('badnext', '下一步')}${btn('badplay', this.playing ? '暂停' : '播放')}${btn('fault', '退出实验')}</div>`,
      )
      return
    }
    let seen = f.seen.map((x) => names[x] ?? x).join('、') || '无'
    set(
      '#diagnostics',
      `<b>硬约束　/　V = ${round(m.Vhard)}</b>
  ${line('可达 R / 可通关 W', s.R + ' / ' + s.W)}${line('必须靠重置脱困', s.needsDeath)}${line('动作输入通过', physics.motions.filter((z) => z.ok).length + ' / ' + physics.motions.length)}
  ${line('C1 区间罚值', round(m.penalty, 6))}${line('C2 几何均值', round(m.quality))}
  <hr><b>门点 ${f.index}　/　${f.pitch}°</b>${line('中心 / 边框深度 m', round(f.central, 2) + ' / ' + round(f.border, 2))}${line('构图得分', f.score)}${line('亮度比 / 显著性', round(b.low, 3) + ' / ' + round(b.ratio, 3))}
  <div class="muted">可见　${esc(seen)}</div><canvas id="frustum" width="432" height="178"></canvas>
  <b>活跃目标 L(t)　/　${load.curve[f.index]}</b>${chart(load.curve, '#edc386', f.index, Math.max(5, ...load.curve))}
  <b>开阔度　/　−ρ = ${pace.negativeRho}</b>${chart(
    pace.samples.map((q) => q.o),
    '#7cd4ca',
  )}
  ${line('节奏与构图同步', pace.sync.length + ' 处')}${line('跨层屋面复用', m.roof)}${line('梯下及上梯', m.under)}
  <hr><b>承诺起止　/　首次可见</b>${load.events.map((e) => line(e.name, (e.first < 0 ? '—' : e.first) + ' → ' + (e.resolve < 0 ? '…' : e.resolve) + ' / ' + (e.seen < 0 ? '—' : e.seen))).join('')}`,
    )
    let g = $<HTMLCanvasElement>('#frustum').getContext('2d')!
    g.font = '17px Consolas'
    g.textAlign = 'center'
    f.depths.forEach((d, i) => {
      const x = (i % 9) * 48,
        y = Math.floor(i / 9) * 35
      g.fillStyle = `hsl(184 22% ${10 + clamp(Math.log1p(d) / Math.log(70)) * 50}%)`
      g.fillRect(x, y, 46, 33)
      g.fillStyle = '#fff'
      g.fillText(d >= 85 ? '∞' : String(round(d, 1)), x + 23, y + 23)
    })
    g.strokeStyle = '#ffdd9b'
    g.lineWidth = 3
    g.strokeRect(144, 35, 142, 103)
  }
  refresh() {
    let a = this.a,
      w = a.w,
      stage = this.stage,
      f = this.frame,
      z = w.zones[this.zone]
    const col = a.physics.cit.at(z.p, this.f),
      clear = headroom(col, z.p.y)
    $('#inspectTip').textContent =
      `净空 ${Number.isFinite(clear) ? round(clear, 2) + ' m' : '∞'}　天空 ${skyExposed(col, z.p.y) ? '开放' : '遮挡'}\n` +
      col.spans.map((u) => `${u.tag.padEnd(6)} ${round(u.y0, 2)} … ${round(u.y1, 2)} m`).join('\n')
    $('#cutText').textContent = this.cut > 32 ? '完整建筑' : heig(this.cut)
    for (let key of ['orbit', 'fly', 'take', 'study'].filter((k) => k !== 'study' || this.lighting.experiment))
      $('[data-do="' + key + '"]').classList.toggle('chosen', this.camera === key)
    $<HTMLSelectElement>('#take').value = String(this.index)
    $<HTMLSelectElement>('#zid').value = String(this.zone)
    $<HTMLInputElement>('#cut').value = String(this.cut > 32 ? 22 : this.cut)
    for (let el of document.querySelectorAll<HTMLInputElement>('[data-flag]'))
      el.checked = this.options[el.dataset.flag as keyof typeof this.options]
    stage.annotations.visible = this.camera !== 'study'
    $('#inspectHelp').textContent =
      this.camera === 'study'
        ? ['固定机位　·　原地面', '固定机位　·　蓝地面', '固定机位　·　红地面'][this.pigment]
        : this.active >= 0
          ? '检查点故障　/　状态图反例 ' + (this.active + 1) + ' · 再按故障反例退出'
          : this.camera === 'fly'
            ? '拖拽环视　WASD 移动　E / Q 升降　Shift 加速'
            : this.camera === 'take'
              ? '门点相机　·　左右键切换　·　选环绕视图退出'
              : '拖拽旋转　·　滚轮缩放　·　右键平移'
    this.diagnostic()
    disposeGroup(stage.annotations)
    stage.scene.add((stage.annotations = new T.Group()))
    if (this.camera === 'study') return
    const D = (p: V) => xyz(stage.D.map(p))
    let lines: number[] = [],
      colors: number[] = [],
      dots: number[] = [],
      dotColors: number[] = []
    function segment(xs: V[], color: number, y = 0) {
      let c = new T.Color(color)
      for (let i = 1; i < xs.length; i++) {
        for (let p of [xs[i - 1], xs[i]]) {
          lines.push(...D(up(p, y)).toArray())
          colors.push(c.r, c.g, c.b)
        }
      }
    }
    function mark(p: V, color: number) {
      dots.push(...D(p).toArray())
      dotColors.push(...new T.Color(color).toArray())
    }
    if (this.active >= 0) {
      let pts = this.fault.counterexample
        .slice(0, this.active + 1)
        .map((h) => up(w.byId.get(h.zones[0])!.p, 0.63))
      segment(pts, 0xff715a)
      for (let p of pts) mark(p, 0xff715a)
      mark(pts.at(-1)!, 0xffddb7)
    } else if (this.camera !== 'take') {
      if (this.options.graph)
        for (let e of w.edges)
          segment(e.points, e.one ? 0xee936a : e.secret ? 0xd38cc9 : e.need ? 0xffbf58 : 0x79bec9, 0.18)
      if (this.options.golden) {
        segment(a.routes.golden.points, 0xffc873, 0.47)
        for (let u of a.routes.golden.uses) mark(up(w.things.find((t) => t.id === u.what)!.at, 0.47), 0xffdd88)
      }
      if (this.options.landmarks)
        for (let t of w.things) {
          let to = up(t.p, 2.25)
          segment([t.p, to], 0x8cfde6)
          mark(to, 0x8cfde6)
        }
      if (this.options.reserved)
        for (let q of w.reservations) {
          let box = [v(q.x0, q.y0, q.z0), v(q.x1, q.y0, q.z0), v(q.x1, q.y0, q.z1), v(q.x0, q.y0, q.z1)]
          box.push(box[0])
          segment(box, 0x9dd7ff)
          segment(box, 0x9dd7ff, q.y1 - q.y0)
          for (let p of box) segment([p, up(p, q.y1 - q.y0)], 0x9dd7ff)
        }
      if (this.options.cit)
        for (let q of col.spans) {
          const color = { SOLID: 0xee6f45, SACRED: 0x53ffa9, VOID: 0xffffff, WATER: 0x33aaff }[q.tag]
          let p = v(z.p.x, q.y0, z.p.z)
          mark(p, color)
          for (let i = -1; i <= 1; i++)
            segment([add(p, v(0.065), i), add(up(p, q.y1 - q.y0), v(0.065), i)], color)
        }
      const ray = axes(f)
      mark(f.p, 0xffffff)
      if (this.options.frustum)
        for (let j = 0; j < 45; j++)
          segment(
            [f.p, add(f.p, ray(j), f.depths[j])],
            Math.abs((j % 9) - 4) < 2 && Math.abs(Math.floor(j / 9) - 2) < 2 ? 0xff937c : 0x65cbb6,
          )
    }
    for (let points of [false, true]) {
      if (!(points ? dots : lines).length) continue
      let geometry = new T.BufferGeometry()
      geometry.setAttribute('position', new T.Float32BufferAttribute(points ? dots : lines, 3))
      geometry.setAttribute('color', new T.Float32BufferAttribute(points ? dotColors : colors, 3))
      let attr = {
        vertexColors: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        transparent: true,
        opacity: points ? 1 : 0.84,
      }
      let obj = points
        ? new T.Points(geometry, new T.PointsMaterial({ ...attr, size: 8, sizeAttenuation: false }))
        : new T.LineSegments(geometry, new T.LineBasicMaterial(attr))
      obj.renderOrder = points ? 11 : 10
      stage.annotations.add(obj)
    }
  }

  drag(dx: number, dy: number, pan: boolean) {
    if (this.camera === 'take' || this.camera === 'study') return
    if (pan && this.camera === 'orbit') {
      let r = this.distance * 0.0012
      this.center = add(add(this.center, perp(view(this.yaw, 0)), dx * r), view(this.yaw, 0), -dy * r)
    } else {
      this.yaw += dx * 0.006
      this.elev = clamp(
        this.elev + dy * (this.camera === 'orbit' ? 0.006 : -0.006),
        this.camera === 'orbit' ? -0.24 : -1.55,
        1.56,
      )
    }
  }
  wheel(d: number) {
    this.distance = clamp(this.distance * Math.exp(d * 0.001), 2.5, 224)
  }
  leaveStudy() {
    if (this.camera !== 'study') return
    this.stage.film.manual = 0
    this.stage.film.reset()
    selectPigment(0)
    this.camera = 'orbit'
  }
  option(el: HTMLInputElement) {
    this.leaveStudy()
    if (el.id === 'take') this.inspect(+el.value)
    else if (el.id === 'cut') {
      this.cut = +el.value === 22 ? 100 : +el.value
      this.refresh()
    } else if (el.id === 'zid') {
      this.zone = +el.value
      this.options.cit = true
      this.refresh()
    } else if (el.dataset.flag) {
      this.options[el.dataset.flag as keyof typeof this.options] = el.checked
      this.refresh()
    }
  }
  inspect(index: number) {
    let n = this.a.fr.frames.length
    this.index = (index + n) % n
    this.zone = this.a.w.zones.findIndex((z) => z.id === this.frame.from)
    this.active = -1
    this.playing = false
    this.refresh()
  }
  action(k: string) {
    if (['study', 'red', 'blue', 'neutral'].includes(k) && this.lighting.experiment) {
      this.pigment = k === 'red' ? 2 : k === 'neutral' ? 0 : 1
      this.camera = 'study'
      this.active = -1
      this.playing = false
      this.cut = 100
      this.stage.film.manual = this.lighting.experiment.exposure
      selectPigment(this.pigment)
      this.refresh()
      return
    }
    this.leaveStudy()
    if (k === 'prev' || k === 'next' || k === 'worst')
      return this.inspect(k === 'worst' ? this.a.proxy.worst : this.index + (k === 'next' ? 1 : -1))
    if (k === 'orbit' || k === 'take' || k === 'fly') {
      if (k === 'fly') {
        let p = this.stage.camera.position,
          d = this.stage.camera.getWorldDirection(new T.Vector3())
        this.glance = v(p.x, p.y, p.z)
        let a = angles(d)
        this.elev = a.pitch
        this.yaw = a.yaw
      }
      if (k === 'orbit' && this.camera !== 'orbit') {
        this.elev = 0.77
        this.yaw = -2.25
      }
      if (k === 'take') {
        this.cut = 100
        this.active = -1
        this.playing = false
      }
      this.camera = k
    } else if (k === 'fault') {
      this.active = this.active >= 0 ? -1 : 0
      this.playing = this.active >= 0
      this.clock = 0
      this.camera = 'orbit'
      this.cut = 100
      this.elev = 0.87
    } else if (k === 'badprev' || k === 'badnext') {
      this.playing = false
      this.active = clamp(this.active + (k === 'badprev' ? -1 : 1), 0, this.fault.counterexample.length - 1)
    } else if (k === 'badplay') {
      if (this.active === this.fault.counterexample.length - 1) this.active = 0
      this.playing = !this.playing
      this.clock = 0
    }
    this.refresh()
  }
  draw(t: number, delta: number, down: (k: string) => number) {
    if (this.camera === 'study') {
      const e = this.lighting.experiment!,
        stage = this.stage
      stage.aim(stage.D.map(e.origin), stage.D.map(e.target), 34)
      stage.draw({ f: { mask: 3, tide: 0, lift: 0 }, cp: false, echoes: 0, finished: false }, 0)
      return
    }
    if (this.playing && (this.clock += delta) > 1.1) {
      this.clock = 0
      if (this.active < this.fault.counterexample.length - 1) this.active++
      if (this.active >= this.fault.counterexample.length - 1) this.playing = false
      this.refresh()
    }
    if (this.camera === 'orbit')
      this.stage.overview(this.yaw, this.elev, this.distance, this.center, -this.distance * 0.035, 45)
    else if (this.camera === 'take') {
      let D = this.stage.D,
        p = this.frame.p
      this.stage.aim(D.map(p), D.map(add(p, this.frame.dir)), 59)
    } else {
      let s = (down('ShiftLeft') ? 24 : 9) * delta,
        d = view(this.yaw, this.elev)
      let p = add(
        add(this.glance, d, s * (down('KeyW') - down('KeyS'))),
        perp(view(this.yaw, 0)),
        s * (down('KeyD') - down('KeyA')),
      )
      this.glance = up(p, s * (down('KeyE') - down('KeyQ')))
      this.stage.aim(this.glance, add(this.glance, d), 70)
    }
    this.stage.draw(
      { f: this.f, cp: !!this.fault.counterexample[this.active]?.cp, echoes: 0, finished: false },
      t,
      this.cut,
    )
  }
  close() {
    this.leaveStudy()
    disposeGroup(this.stage.annotations)
    this.stage.annotations = new T.Group()
    $('#panel').className = ''
  }
}
