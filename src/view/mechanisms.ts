import * as T from 'three'
import { World, Flags, MASK_BRIDGE, MASK_LATCH, MASK_SEAL } from '../core/types'
import {
  P,
  V,
  pi,
  v,
  up,
  add,
  clamp,
  place,
  mix,
  perp,
  dir,
  sub,
  xz,
  dist,
  range,
  flat,
  tau,
  smoothStep,
} from '../core/math'
import { mid, axial, distortion } from '../world/shape'
import { Face, renderQuads, Skin, styles } from '../world/surfaces'
import { Batch, xyz, X, Y, l1 } from './batch'
import { Fixture, lantern, pennant } from './architecture'
import { Player } from '../motion/player'
import { plinth, control, pipework } from './clockwork'
import { drawgear } from './drawgear'
export type MechanismState = {
  f: Flags
  echoes: number
  cp: boolean
  finished: boolean
  motion?: { type: string; age: number; total: number }
}
const bronze = 0xb98957,
  ink = 0x353a3e,
  gray = 0x99a1a3
export function mechanisms(root: T.Group, w: World, faces: Face[], skin: Skin, lights: Fixture[]) {
  const D = distortion(w.g),
    sty = styles[skin.style]
  const anchored = new Batch(D.map)
  let moving = new Map<string, Batch>()
  function collect(id: string) {
    const b = moving.get(id) ?? new Batch(D.map)
    moving.set(id, b)
    return b
  }
  for (let f of faces) {
    let b = w.bodies[f.b]
    if (b.role === 'lift' && b.lift === 1) continue
    if (b.role === 'folded') continue
    const group =
      b.role === 'liftDoor'
        ? 'gate' + b.lift
        : b.need & MASK_BRIDGE
          ? 'deck'
          : b.hide & MASK_BRIDGE
            ? 'fold'
            : b.hide & MASK_LATCH
              ? 'bolt'
              : b.role === 'lift'
                ? 'lift'
                : null
    if (group) l1(collect(group), f, w, D, skin)
  }
  const deck = collect('deck')
  const { a, b, n, width, length } = w.bridge
  let axle = perp(n)
  for (let side of [-1, 1]) {
    for (let [pos, sign] of [
      [a, -1],
      [b, 1],
    ] as [V, number][]) {
      let p = place(pos, n, sign * 0.14, side * (width / 2 + 0.5))
      anchored.box(up(p, 1.64), n, 0.34, 0.43, 3.39, 0x5b6263, 'steel')
      // A skew deck can leave its outer pulley beyond the straight quay line.
      // Tie each foot into the quay with a steel heel and a diagonal strut.
      const foot = place(pos, n, sign * 1.01, side * (width / 2 + 0.25), -0.142)
      anchored.bar(foot, up(p, -0.14), 0.46, 0.24, 0x3c4947, 'steel')
      anchored.bar(foot, up(p, 0.76), 0.175, 0.185, 0x776351, 'corrosion')
      anchored.box(up(p, 0.065), n, 0.47, 0.52, 0.138, 0x665641, 'steel')
      for (let y of [0.13, 1.3, 2.9]) anchored.box(up(p, y), n, 0.41, 0.53, 0.12, bronze, 'brass')
      anchored.tube(up(p, 3.3), up(p, 3.64), 0.13, sty.wax, 'lamp')
      lights.push({ p: up(p, 3.54), color: sty.wax, power: 2.8, reach: 2.5 })
    }
    const endA = place(a, n, 0.58, side * (width / 2 - 0.086)),
      endB = place(b, n, -0.58, side * (width / 2 - 0.086))
    deck.bar(up(endA, 0.94), up(endB, 0.94), 0.16, 0.12, bronze, 'brass')
    const segments = Math.ceil(length / 1.27)
    for (let i = 0; i < segments; i++) {
      let p = mix(endA, endB, i / segments)
      deck.box(up(p, 0.5), n, 0.13, 0.2, 1.07, ink, 'steel')
      deck.box(up(p, 1.04), n, 0.16, 0.25, 0.09, bronze, 'brass')
    }
  }
  const lower = drawgear(root, w, anchored, deck)
  for (let i = 0; i < Math.floor(length / 0.81); i++) {
    let p = place(a, n, i * 0.81, 0, -0.31)
    deck.box(p, n, 0.21, width + 0.03, 0.19, ink, 'steel')
  }
  let pivot = add(a, n, 0.78)
  let bolt = collect('bolt')
  const rings = new Map<string, T.Group>()
  function hub(name: string, b: Batch, p: V) {
    let o = b.bake(root, name, false)
    o.position.copy(xyz(D.map(p)))
    rings.set(name, o)
    return o
  }
  for (let h of w.triggers) {
    if (h.type === 'CLIMB') {
      let p = h.b,
        N = h.n
      for (let s of [-1, 1]) {
        let x = place(p, N, -0.77, s * 0.48, -0.08)
        anchored.box(x, N, 0.095, 0.28, 0.13, bronze, 'brass')
      }
      continue
    }
    const N = h.n,
      T = perp(N),
      lift = h.type === 'ELEVATOR'
    let A = add(h.a, N, lift ? -3.19 : -2.55)
    if (!lift) {
      for (let sign of [-1, 1])
        anchored.tube(
          place(A, N, 0.42, 0.56 * sign),
          place(A, N, 0.42, 0.56 * sign, 5.74),
          0.067,
          bronze,
          'brass',
        )
      for (let i = 0; i < 16; i++) {
        let t = i * 0.323 + 0.2
        anchored.tube(place(A, N, 0.42, -0.56, t), place(A, N, 0.42, 0.56, t), 0.052, 0xc59360, 'brass')
      }
      for (let i = 0; i < 2; i++) {
        let p = place(h.b, N, -1.24, (i - 0.5) * 1.87)
        anchored.tube(up(p, -0.2), up(p, 0.85), 0.061, bronze, 'brass')
      }
    } else {
      let cabin = collect('lift')
      for (let j of [-1, 1]) {
        let p = place(A, N, 0.17, j * 1.03)
        anchored.tube(p, up(p, 7.1), 0.094, bronze, 'brass')
        cabin.tube(up(p, 0.15), up(p, 2.18), 0.127, ink, 'steel')
        cabin.box(place(A, N, 1, j * 1.05, 0.62), N, 2, 0.108, 1.18, 0x5c594d, 'steel')
      }
      cabin.box(place(A, N, 0.19, 0, 1), T, 2.12, 0.13, 1.93, sty.color, 'steel')
      cabin.ring(place(A, N, 0.285, 0, 1.32), N, 0.39, 0.06, bronze)
      for (let high of [0, 1]) {
        let p = high ? h.b : h.a
        let console = place(p, N, -0.81, -1.25, 1.25)
        anchored.box(console, N, 0.15, 0.29, 0.53, bronze, 'brass')
        anchored.tube(add(console, N, 0.08), add(console, N, 0.14), 0.109, sty.wax, 'lamp')
        lights.push({ p: add(console, N, 0.33), color: sty.wax, power: 3, reach: 3 })
      }
    }
  }
  for (let t of w.things) {
    let p = t.p,
      d = t.face,
      tan = perp(d)
    if (t.kind === 'latch') {
      bolt.box(up(p, 1.23), tan, 2.17, 0.17, 0.23, 0x948069, 'plank')
      for (let i of [-1, 1]) bolt.box(place(p, d, 0, 0.7 * i, 1.23), tan, 0.135, 0.21, 0.47, bronze, 'brass')
      for (let i of [-1, 1])
        bolt.tube(place(p, d, i * 0.27, 0, 1.56), place(p, d, i * 0.35, 0, 1.56), 0.09, 0xada383, 'brass')
      continue
    }
    if (t.kind === 'pump' || t.kind === 'bridge') {
      const gauge = pipework(anchored, t)
      if (gauge) hub('gauge', gauge.glass, gauge.at)
    }
    for (let i = 2; i < t.route.length; i++) {
      let a = t.route[i - 1],
        b = t.route[i]
      anchored.tube(a, b, 0.054, 0xb47046, 'brass', 10)
      const m = Math.ceil(dist(a, b) / 2.2)
      for (let j = 0; j < m; j++)
        anchored.tube(mix(a, b, j / m), mix(a, b, (j + 0.028) / m), 0.087, 0x56706e, 'brass')
    }
    let bright = t.kind === 'pump' || t.kind === 'seal' || t.kind === 'beacon' ? sty.wax : 0xffb664
    let top = up(p, t.kind === 'beacon' ? 7.87 : t.kind === 'echo' ? 0.81 : 1.157)
    const r = t.kind === 'beacon' ? 0.88 : t.kind === 'echo' ? 0.34 : 0.51
    const machine = plinth(anchored, w, t)
    if (t.kind === 'beacon' || t.kind === 'echo')
      for (let h of [0, top.y - p.y - 0.08])
        anchored.box(up(p, h + 0.04), dir[0], 2 * r, 2 * r, 0.115, bronze, 'brass')
    if (t.kind === 'beacon') {
      for (let y = 1; y < 8; y += 0.93) {
        anchored.box(up(p, y), dir[0], 1.445, 1.445, 0.16, 0xa89b85, 'marble')
      }
      const ring = up(top, 2.82),
        a = new Batch()
      anchored.tube(top, ring, 0.16, bronze, 'brass')
      anchored.ring(ring, d, 2.45, 0.141, 0xb99a67, 'brass', 48)
      anchored.ring(ring, flat(add(d, tan, 0.75)), 1.94, 0.085, 0x405755, 'brass', 40)
      a.ring(v(), d, 1.37, 0.058, sty.wax, 'lamp', 34)
      a.tube(v(0, -0.8), v(0, 0.06), 0.075, 0xffdc97, 'lamp', 8, 0.41)
      a.tube(v(0, 0), v(0, 1.05), 0.41, sty.wax, 'lamp', 8, 0.015)
      hub('astrolabe', a, ring)
      for (let s of [-1, 1]) {
        let a = place(top, d, 0.45, s * 0.76)
        pennant(anchored, a, d, 0.56, 4.1, sty.cloth)
      }
      for (let u of dir) {
        let a = place(p, u, 0.69, 0, 1.77)
        anchored.ring(a, u, 0.41, 0.038, bronze)
        anchored.box(a, u, 0.063, 0.08, 0.91, sty.wax, 'lamp')
      }
    } else if (t.kind === 'pump' || t.kind === 'bridge') {
      if (machine) {
        const { wheel, needle } = control(t, bright)
        hub(t.id, wheel, machine.center).userData.axis = xyz(d)
        hub('dial/' + t.id, needle, machine.dial).userData.axis = xyz(d)
      }
    } else if (t.kind === 'checkpoint') {
      for (let i of dir) lantern(anchored, place(top, i, 0.16, 0, 0.28), i, lights, true, 0.32)
      anchored.tube(top, up(top, 1.23), 0.11, bright, 'lamp', 6, 0.024)
    } else {
      const b = new Batch()
      if (t.kind === 'seal') {
        b.ring(v(), d, 0.338, 0.043, bronze)
        b.ring(v(), tan, 0.301, 0.034, bright, 'lamp')
        b.tube(v(0, -0.207), v(), 0.008, bright, 'lamp', 6, 0.14)
        b.tube(v(), v(0, 0.25), 0.14, bright, 'lamp', 6, 0.008)
      } else {
        b.box(v(), X, 0.3, 0.4, 0.092, 0xdbc68a, 'rune')
        b.box(v(0, 0.05), X, 0.039, 0.43, 0.024, 0xffcd72, 'lamp')
      }
      hub(t.id, b, up(top, 0.45))
    }
    lights.push({ p: up(p, 1.95), color: bright, power: t.kind === 'beacon' ? 17 : 9, reach: 5.3 })
  }
  anchored.bake(root, 'fittings')
  const groups = new Map<string, T.Group>()
  for (let [id, b] of moving)
    groups.set(id, b.bake(root, id, ['deck', 'lift', 'fold', 'gate0', 'gate1', 'bolt'].includes(id)))
  let hinge = new T.Group()
  root.add(hinge)
  hinge.position.copy(xyz(D.map(pivot)))
  const panel = groups.get('deck')!
  panel.position.sub(hinge.position)
  hinge.add(panel)
  return (s: MechanismState, time: number) => {
    let f = s.f,
      m = s.motion,
      anim = m ? smoothStep(clamp(m.age / m.total)) : 0
    let bridge = f.mask & 2 ? 1 : m?.type === 'bridge' ? anim : 0
    hinge.quaternion.setFromAxisAngle(xyz(axle), (1 - bridge) * pi * 0.5)
    lower(bridge)
    groups.get('fold')!.visible = bridge < 0.5
    let door = groups.get('bolt')
    if (door) {
      door.visible = !(f.mask & 4)
      door.position.y = m?.type === 'latch' ? anim * 3.3 : 0
    }
    let car = f.lift
    if (m?.type === 'call') car = f.lift ? 1 - anim : anim
    const platform = groups.get('lift')
    if (platform) platform.position.y = car * 5
    for (let i of [0, 1]) {
      let gate = groups.get('gate' + i)
      if (gate) gate.visible = i === 0 ? car < 0.99 : car > 0.01
    }
    for (let [k, obj] of rings) {
      if (k === 'pump' || k === 'bridge') {
        let x = k === 'bridge' ? bridge : 1 - f.tide + (m?.type === 'pump' ? anim * (f.tide ? 1 : -1) : 0)
        obj.quaternion.setFromAxisAngle(obj.userData.axis, x * pi * 3.5)
      } else if (k === 'gauge') {
        const h = f.tide + (m?.type === 'pump' ? (1 - 2 * f.tide) * anim : 0)
        obj.scale.y = 0.08 + 0.92 * h
      } else if (k.startsWith('dial/')) {
        const drive =
          k === 'dial/bridge' ? bridge : 1 - f.tide + (m?.type === 'pump' ? anim * (f.tide ? 1 : -1) : 0)
        obj.quaternion.setFromAxisAngle(obj.userData.axis, drive * 3.66 - 1.83)
      } else if (k === 'seal') {
        obj.visible = !(f.mask & 1)
        obj.rotation.y = time * 0.64
      } else if (k === 'astrolabe') obj.rotation.y = time * (s.finished ? 0.68 : 0.08)
      else obj.visible = !(s.echoes & (1 << Number(k.slice(4))))
    }
  }
}
