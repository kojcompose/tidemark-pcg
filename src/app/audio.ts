import { RNG, V, add, sub, xz, angleDiff, angles, clamp, tau, lerp } from '../core/math'
import { Player, Event } from '../motion/player'

/** All audio is synthesized locally, after the first user gesture. */
export class Coast {
  ctx?: AudioContext
  master?: GainNode
  space?: ConvolverNode
  surf?: GainNode
  air?: GainNode
  pan?: StereoPannerNode
  noise?: AudioBuffer
  rng = new RNG('shore')
  lastStep = 0
  lastSound = 0
  indoor = false
  set(gain: number) {
    const c = this.ctx
    if (c && this.master) this.master.gain.setTargetAtTime(gain * 0.008, c.currentTime, 0.05)
  }
  enable(gain: number) {
    if (!window.AudioContext) return
    if (this.ctx) {
      void this.ctx.resume()
      this.set(gain)
      return
    }
    const c = (this.ctx = new AudioContext())
    let out = (this.master = c.createGain())
    out.connect(c.destination)
    this.set(gain)
    const noise = (this.noise = c.createBuffer(1, c.sampleRate * 6, c.sampleRate))
    let v = noise.getChannelData(0)
    for (let i = 0; i < v.length; i++) v[i] = this.rng.real(-1, 1)
    let tail = c.createBuffer(2, Math.ceil(c.sampleRate * 1.66), c.sampleRate)
    for (let channel = 0; channel < 2; channel++) {
      let d = tail.getChannelData(channel)
      for (let i = 0; i < d.length; i++)
        d[i] = this.rng.real(-1, 1) * (1 - i / d.length) ** 3 * (i < 0.027 * c.sampleRate ? 0 : 1)
    }
    let hall = (this.space = c.createConvolver())
    hall.buffer = tail
    let wet = c.createGain()
    wet.gain.value = 0.34
    hall.connect(wet).connect(out)
    const wind = (freq: number, hz: number) => {
      let src = c.createBufferSource()
      src.buffer = noise
      src.loop = true
      src.playbackRate.value = hz
      let filter = c.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = freq
      filter.Q.value = 0.3
      let gain = c.createGain()
      gain.gain.value = 0
      src.connect(filter).connect(gain)
      src.start()
      return gain
    }
    this.air = wind(740, 1.29)
    this.air.connect(out)
    this.surf = wind(220, 0.86)
    this.pan = c.createStereoPanner()
    this.surf.connect(this.pan).connect(out)
  }
  tone(f: number, d: number, a: number, start = 0, end = f, pan = 0, noise = false) {
    const c = this.ctx
    if (!c || !this.master || !this.noise) return
    let t = c.currentTime + start,
      out = c.createStereoPanner(),
      env = c.createGain()
    out.pan.value = clamp(pan, -1, 1)
    env.gain.setValueAtTime(0.00001, t)
    env.gain.exponentialRampToValueAtTime(a, t + Math.min(0.06, d * 0.08))
    env.gain.exponentialRampToValueAtTime(0.00001, t + d)
    env.connect(out).connect(this.master)
    if (this.indoor && this.space) out.connect(this.space)
    if (noise) {
      let src = c.createBufferSource(),
        bp = c.createBiquadFilter()
      src.buffer = this.noise
      bp.type = 'bandpass'
      bp.Q.value = 0.58
      bp.frequency.setValueAtTime(f, t)
      bp.frequency.exponentialRampToValueAtTime(end, t + d)
      src.connect(bp).connect(env)
      src.start(t, this.rng.real(0, 1))
      src.stop(t + d)
    } else {
      const o = c.createOscillator()
      o.type = 'sine'
      o.frequency.setValueAtTime(f, t)
      o.frequency.exponentialRampToValueAtTime(end, t + d)
      o.connect(env)
      o.start(t)
      o.stop(t + d)
    }
  }
  event(e: Event, p: Player) {
    let k = e.id,
      src = p.motion?.object?.p
    let pan = src ? Math.sin(angles(sub(src, p.p)).yaw - p.yaw) * 0.7 : 0
    if (['jump', 'land', 'death'].includes(k)) {
      this.tone(k === 'jump' ? 360 : 160, k === 'death' ? 1.7 : 0.38, 0.46, 0, 60, 0, true)
      if (k === 'land') this.tone(89, 0.2, 0.24, 0, 42)
    }
    if (k.startsWith('begin:') && ['bridge', 'latch', 'lift', 'call', 'ladder', 'pump'].includes(k.slice(6))) {
      let n = k.endsWith('latch') ? 2 : k.endsWith('pump') ? 7 : 10
      for (let j = 0; j < n; j++) {
        this.tone(this.rng.real(300, 630), 0.28, 0.21, j * 0.18, 85, pan, true)
        this.tone(127 + j * 2, 0.29, 0.059, j * 0.18, 44, pan)
      }
      this.tone(95, 1.26, 0.26, n * 0.18, 39, pan)
    }
    let chime = (notes: number[]) =>
      notes.forEach((f, i) => {
        this.tone(f, 1.9, 0.105, i * 0.16)
        this.tone(f * 2.01, 1.6, 0.034, i * 0.16)
      })
    if (k === 'checkpoint' || k === 'seal' || k.startsWith('echo'))
      chime(k === 'seal' ? [293.66, 440, 587.33] : [392, 587.33])
    if (k === 'beacon') chime([196, 293.66, 392, 493.88, 587.33, 784])
    if (k === 'deny') this.tone(185, 0.4, 0.07, 0, 140)
  }
  update(p: Player, indoor: boolean) {
    let c = this.ctx
    if (!c || !this.surf || !this.air || !this.pan) return
    this.indoor = indoor
    let t = c.currentTime
    let closest = p.w.water
      .map((b) => ({ x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, y: b.high }))
      .reduce((a, b) => (xz(a, p.p) < xz(b, p.p) ? a : b), { x: -180, z: 0, y: 0 } as V)
    let dist = xz(p.p, closest)
    let tide = p.f.tide ? clamp(1 - dist / 18) : 0
    let reach = indoor ? 0.26 : 1
    this.surf.gain.setTargetAtTime(
      (0.36 + 0.14 * Math.sin(t * 1.07) + 0.06 * Math.sin(t * 0.47)) * (reach + tide),
      t,
      0.12,
    )
    this.pan.pan.setTargetAtTime(Math.sin(angles(sub(closest, p.p)).yaw - p.yaw) * tide * 0.81, t, 0.1)
    this.air.gain.setTargetAtTime((0.055 + 0.03 * Math.cos(t * 0.86)) * reach, t, 0.19)
    if (p.grounded && !p.motion && Math.abs(p.bob - this.lastStep) > 1.68) {
      this.lastStep = p.bob
      let floor = p.w.bodies.find((b) => b.id === p.floor)?.mat
      let f = floor === 'deck' ? 170 : floor === 'step' ? 250 : indoor ? 390 : 600
      this.tone(f * this.rng.real(0.9, 1.2), 0.2, 0.32, 0, 100, this.rng.real(-0.24, 0.24), true)
      this.tone(floor === 'deck' ? 125 : 84, 0.175, 0.09, 0, 44)
    }
    if (t > this.lastSound + 15 && !indoor) {
      this.lastSound = t
      const f = this.rng.pick([109.99, 146.83, 196])
      this.tone(f, 4, 0.027)
      this.tone(f * 1.5, 4, 0.015, 0.4)
    }
  }
}
