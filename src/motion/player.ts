import { norm2 } from '../core/math'
import {
  P,
  V,
  v,
  add,
  sub,
  up,
  dot,
  dist,
  flat,
  mix,
  unit,
  xz,
  clamp,
  lerp,
  smoothStep,
  angleDiff,
  angles,
  view,
  eps,
} from '../core/math'
import {
  blockBridge,
  Flags,
  World,
  Use,
  Trigger,
  Interact,
  sid,
  initFlags,
  MASK_BRIDGE,
  MASK_LATCH,
  MASK_SEAL,
} from '../core/types'
import { Collision } from './collision'

export const dt = 1 / P.hz
export interface Input {
  yaw: number
  pitch: number
  x: number
  z: number
  run?: boolean
  jump?: boolean
  use?: boolean
  reset?: boolean
}
export const idle = (yaw = 0, pitch = 0): Input => ({ yaw, pitch, x: 0, z: 0 })
export type Animation = {
  type: Use | 'mantle' | 'reset' | 'call'
  pts: V[]
  dur: number[]
  age: number
  total: number
  arrive: () => void
  object?: Interact
}
export type Event = { tick: number; id: string; p: V; note?: string }
export type Focus = {
  thing?: Interact
  trigger?: Trigger
  reverse?: boolean
  distance: number
  label: string
  ok: boolean
}
const bit = (f: Flags, m: number) => !!(f.mask & m)
export class Player {
  p: V
  velocity = v()
  yaw = 0
  pitch = 0
  vy = 0
  grounded = true
  apex = 0
  age = 0
  steps = 0
  f = initFlags()
  echoes = 0
  start: V
  checkpoint: V
  cp = false
  finished = false
  deaths = 0
  events: Event[] = []
  floor = ''
  motion?: Animation
  blocked = ''
  land = 0
  bob = 0
  jumpQueue = 0
  coyote = 0
  wasJump = false
  wasUse = false
  delay = 0
  constructor(
    public c: Collision,
    p?: V,
  ) {
    const w = c.w,
      z = w.byId.get(sid(w.g.sites.entry))
    this.p = this.start = this.checkpoint = p ?? z?.p ?? v()
    this.apex = this.p.y
    const hint = w.edges.find((e) => e.a === z?.id || e.b === z?.id)?.gate ?? w.bridge.a
    this.yaw = angles(sub(hint, this.p)).yaw
  }
  get w() {
    return this.c.w
  }
  get progress() {
    return this.motion ? clamp(this.motion.age / this.motion.total) : 0
  }
  log(id: string, note?: string) {
    this.events.push({ tick: this.age, id, p: this.p, note })
  }
  at(t: Trigger, rev: boolean) {
    return rev ? t.b : t.a
  }
  focus(allowMantle = false): Focus | undefined {
    let choices: Focus[] = []
    for (let t of this.w.things) {
      let d = dist(this.p, t.p)
      if (d > t.reach || Math.abs(this.p.y - t.p.y) > 0.73 || !this.c.canReach(this.p, t, this.f)) continue
      let ok = true,
        label = t.name
      if (t.kind === 'latch') {
        if (bit(this.f, MASK_LATCH)) continue
        if (dot(sub(this.p, t.p), t.face) > 0.18) {
          label = '门栓在另一侧'
          ok = false
        } else label = '移开门栓'
      }
      if (t.kind === 'pump') label = this.f.tide ? '排空下层水道' : '灌满下层水道'
      if (t.kind === 'bridge') {
        if (bit(this.f, MASK_BRIDGE)) continue
        const reason = blockBridge(this.w.g, this.f)
        label = reason || '放下吊桥'
        ok = !reason
      }
      if (t.kind === 'seal') {
        if (bit(this.f, MASK_SEAL) || (this.f.tide && this.w.byId.get(t.zone)?.wet)) continue
        label = '取走海床印'
      }
      if (t.kind === 'beacon') {
        ok = (this.f.mask & 3) === 3
        label = ok ? '点亮引航火' : '缺少海床印'
      }
      if ((t.kind === 'echo' && this.echoes & (1 << t.index)) || (t.kind === 'checkpoint' && this.cp)) continue
      if (t.kind === 'checkpoint') label = '点燃避潮灯'
      choices.push({ thing: t, distance: d, label, ok })
    }
    for (let t of this.w.triggers) {
      for (let rev of [false, true]) {
        if (t.type === 'CLIMB' && (rev || !allowMantle)) continue
        let p = this.at(t, rev),
          d = xz(p, this.p),
          ld = dot(sub(this.p, p), t.n),
          sd = Math.abs(dot(sub(this.p, p), v(-t.n.z, 0, t.n.x)))
        if (Math.abs(this.p.y - p.y) > 0.46 || sd > (t.type === 'CLIMB' ? 0.58 : 1.0)) continue
        if (t.type === 'CLIMB') {
          if (d > 1.08 || dot(view(this.yaw, 0), t.n) < 0.18) continue
        } else if (d > 1.56 && (ld > 0 || d > 3.15)) continue
        if (d > 0.001 && !this.c.sweep(this.p, p, this.f, false, P.radius, 0.069).ok) continue
        let call = t.type === 'ELEVATOR' && +rev !== this.f.lift
        choices.push({
          trigger: t,
          reverse: rev,
          distance: d,
          label:
            t.type === 'ELEVATOR'
              ? call
                ? '召回升降台'
                : rev
                  ? '乘升降台下降'
                  : '乘升降台上行'
              : t.type === 'LADDER'
                ? rev
                  ? '顺梯而下'
                  : '攀梯向上'
                : '抓沿翻越',
          ok: true,
        })
      }
    }
    return choices.sort((a, b) => a.distance - b.distance)[0]
  }
  private animate(type: Animation['type'], pts: V[], dur: number[], arrive: () => void, object?: Interact) {
    this.motion = {
      type,
      pts: [this.p, ...pts],
      dur,
      age: 0,
      total: dur.reduce((a, b) => a + b, 0),
      arrive,
      object,
    }
    this.velocity = v()
    this.vy = 0
    this.jumpQueue = 0
    this.log('begin:' + type)
  }
  private operate(focus: Focus) {
    const { thing: t, trigger: h, reverse } = focus
    if (!focus.ok) {
      this.log('deny', focus.label)
      return
    }
    if (t) {
      const finish = () => {
        switch (t.kind) {
          case 'pump':
            this.f.tide = 1 - this.f.tide
            break
          case 'seal':
            this.f.mask |= MASK_SEAL
            break
          case 'bridge':
            this.f.mask |= MASK_BRIDGE
            break
          case 'latch':
            this.f.mask |= MASK_LATCH
            break
          case 'echo':
            this.echoes |= 1 << t.index
            break
          case 'checkpoint':
            this.checkpoint = t.at
            this.cp = true
            break
          case 'beacon':
            this.finished = true
            break
        }
        this.log(t.id)
      }
      this.animate(
        t.kind,
        [this.p],
        [t.kind === 'bridge' ? 2.4 : t.kind === 'pump' ? 1.6 : t.kind === 'latch' ? 0.48 : 0.24],
        finish,
        t,
      )
    }
    if (h) {
      const a = reverse ? h.b : h.a,
        b = reverse ? h.a : h.b
      if (h.type === 'CLIMB') {
        let high = up(a, b.y - a.y + 0.08)
        this.animate('mantle', [a, high, up(b, 0.08), b], [0.1, 0.43, 0.26, 0.08], () => this.log('CLIMB'))
      } else {
        const lift = h.type === 'ELEVATOR'
        if (lift && this.f.lift !== Number(reverse)) {
          this.animate('call', [this.p], [1.65], () => {
            this.f.lift = Number(reverse)
            this.log('call')
          })
          return
        }
        const l = lift ? 2.11 : 1.76,
          pi = add(a, h.n, -l),
          po = add(b, h.n, -l)
        this.animate(
          lift ? 'lift' : 'ladder',
          [a, pi, po, b],
          [clamp(dist(a, this.p) / 4, 0.12, 0.74), 0.45, lift ? 1.65 : 1.83, 0.47],
          () => {
            if (lift) this.f.lift = reverse ? 0 : 1
            this.log(h.type)
          },
        )
      }
    }
  }
  reset(why: string) {
    this.deaths++
    this.log('death', why)
    this.animate('reset', [this.p], [0.62], () => {
      this.p = this.checkpoint
      this.log('respawn')
      this.grounded = true
      this.vy = 0
      this.apex = this.p.y
    })
  }
  tick(i: Input) {
    this.age++
    this.yaw = i.yaw
    this.pitch = clamp(i.pitch, -1.5, 1.5)
    let use = i.use && !this.wasUse,
      jump = i.jump && !this.wasJump
    this.wasUse = !!i.use
    this.wasJump = !!i.jump
    this.land *= 0.88
    if (this.finished) return
    if (this.motion) {
      let m = this.motion,
        d = (m.age += dt),
        k = 0
      while (k < m.dur.length - 1 && d > m.dur[k]) {
        d -= m.dur[k]
        k++
      }
      this.p = mix(m.pts[k], m.pts[k + 1], smoothStep(clamp(d / m.dur[k])))
      if (m.type === 'lift' && k >= 2) this.f.lift = clamp(this.p.y / 5)
      if (m.age >= m.total) {
        this.p = m.pts[m.pts.length - 1]
        this.motion = undefined
        m.arrive()
        this.apex = this.p.y
        this.grounded = true
        this.vy = 0
        this.coyote = 0.09
      }
      return
    }
    if (i.reset) {
      this.reset('recall')
      return
    }
    if (jump) this.jumpQueue = 0.135
    if (this.grounded && use) {
      const focus = this.focus()
      if (focus) {
        this.operate(focus)
        if (this.motion) return
      }
    }
    this.coyote = this.grounded ? 0.092 : this.coyote - dt
    if (this.jumpQueue > 0 && this.coyote > 0) {
      let m = this.focus(true)
      this.jumpQueue = 0
      if (m?.trigger?.type === 'CLIMB' && this.grounded) {
        this.operate(m)
        return
      }
      this.grounded = false
      this.vy = P.jump
      this.coyote = 0
      this.log('jump')
    }
    this.jumpQueue -= dt
    let aim = view(i.yaw, 0),
      side = v(-aim.z, 0, aim.x)
    let wish = add(add(v(), aim, i.z), side, i.x),
      s = norm2(i.x, i.z),
      speed = i.run ? P.run : P.walk
    let dest = add(v(), wish, speed / Math.max(1, s)),
      diff = sub(dest, this.velocity)
    const accel = this.grounded ? (s > 0.05 ? 38 : 54) : s > 0.05 ? 15 : 6.5
    let delta = Math.min(1, (dt * accel) / (norm2(diff.x, diff.z) || 1))
    this.velocity = add(this.velocity, diff, delta)
    const prev = this.p,
      grounded = this.grounded
    let next = this.c.move(prev, add(v(), this.velocity, dt), this.f, this.grounded)
    let probe = this.c.sample(next, this.f, this.grounded ? P.step : 0.001)
    if (!this.grounded || probe.ground < next.y - 0.105) {
      this.grounded = false
      let y = next.y + this.vy * dt - (P.gravity * dt * dt) / 2
      this.vy -= P.gravity * dt
      if (y + P.height > probe.ceiling) {
        this.vy = 0
        y = probe.ceiling - P.height
      }
      this.apex = Math.max(this.apex, y)
      if (y <= probe.ground && this.vy <= 0) {
        y = probe.ground
        this.land = clamp(-this.vy / 12)
        this.grounded = true
        this.vy = 0
        let fall = this.apex - y
        if (fall > 0.41) this.log('land', fall.toFixed(2))
        if (fall > P.safeDrop) {
          this.p = up(next, y - next.y)
          this.reset('fall')
          return
        }
      }
      next = up(next, y - next.y)
    } else next = up(next, probe.ground - next.y)
    if (this.grounded) {
      this.apex = next.y
      this.bob += xz(prev, next)
      this.floor = probe.floor?.id ?? ''
    }
    this.p = next
    if (this.p.y < -9.5 || this.c.wet(this.p, this.f)) {
      this.reset(this.p.y < -9.5 ? 'fall' : 'water')
      return
    }
  }
}
