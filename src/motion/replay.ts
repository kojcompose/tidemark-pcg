import { norm2 } from '../core/math'
import {
  P,
  V,
  dist,
  dot,
  flat,
  unit,
  clamp,
  sub,
  add,
  xz,
  angles,
  view,
  round,
  mix,
  up,
  v,
  angleDiff,
  hex,
} from '../core/math'
import { Edge, Flags, PathStep, Point, Route, Use, World, initFlags, sid } from '../core/types'
import { Player, Event, idle, dt, Input } from './player'
import { Collision } from './collision'
import { traverse } from './nav'
export type Pulse = [number, number, number, number] // fixed frames, yaw, pitch, digital keys
export const press = (i: Input) =>
  (i.z > 0 ? 1 : i.z < 0 ? 2 : 0) |
  (i.x > 0 ? 4 : i.x < 0 ? 8 : 0) |
  (i.run ? 16 : 0) |
  (i.use ? 32 : 0) |
  (i.jump ? 64 : 0) |
  (i.reset ? 128 : 0)
export function unpack(a: Pulse): Input {
  const [, yaw, pitch, n] = a
  return {
    yaw,
    pitch,
    z: +!!(n & 1) - +!!(n & 2),
    x: +!!(n & 4) - +!!(n & 8),
    run: !!(n & 16),
    use: !!(n & 32),
    jump: !!(n & 64),
    reset: !!(n & 128),
  }
}
export function record(rows: Pulse[], i: Input) {
  let mask = press(i),
    prev = rows.at(-1)
  if (prev && prev[1] === i.yaw && prev[2] === i.pitch && prev[3] === mask) prev[0]++
  else rows.push([1, i.yaw, i.pitch, mask])
}
export function* inputs(rows: Pulse[]) {
  for (let r of rows) {
    let i = unpack(r)
    for (let j = 0; j < r[0]; j++) yield i
  }
}
export type Segment = {
  id: string
  reverse: boolean
  begin: number
  end: number
  p: V
  goal: V
  dist: number
  ok: boolean
  reason: string
}
export class Pilot {
  rows: Pulse[] = []
  trace: V[] = []
  segments: Segment[] = []
  problem = ''
  posError = 0
  pl: Player
  constructor(
    public c: Collision,
    player?: Player,
    public recording = true,
  ) {
    this.pl = player ?? new Player(c)
  }
  tick(i: Input = idle(this.pl.yaw, this.pl.pitch)) {
    if (this.recording) record(this.rows, i)
    let scripted = this.pl.motion
    this.pl.tick(i)
    if (scripted && scripted.type !== 'reset') {
      let hit = this.c.fit(this.pl.p, this.pl.f)
      if (hit && !this.problem) this.problem = 'overlap/' + scripted.type + '/' + hit.id
    }
    if (this.recording && this.pl.age % 6 === 1) this.trace.push(this.pl.p)
  }
  settle() {
    let i = 0
    while (
      (this.pl.motion || !this.pl.grounded || norm2(this.pl.velocity.x, this.pl.velocity.z) > 0.01) &&
      i++ < 600
    )
      this.tick()
    this.tick()
  }
  fail(msg: string) {
    this.problem = msg
    return false
  }
  go(b: V, run = false, jumpAt?: V, pass = false) {
    let pl = this.pl,
      before = pl.deaths,
      age = 0,
      limit = 135 + Math.ceil(dist(pl.p, b) * 34),
      air = false
    let dir = flat(sub(b, pl.p)),
      takeoff = false
    let az = pl.yaw
    while (age++ < limit) {
      let d = xz(pl.p, b),
        speed = norm2(pl.velocity.x, pl.velocity.z)
      if (pl.deaths > before) return this.fail('death')
      if (pass && d < 0.17 && pl.grounded) return true
      if (d < 0.088 && pl.grounded && speed < 0.16) {
        if (jumpAt && !takeoff) return this.fail('missed jump')
        if (Math.abs(pl.p.y - b.y) > 0.26) return this.fail('wrong elevation')
        return true
      }
      const actual = sub(this.c.warp.map(b), this.c.warp.map(pl.p))
      let want = angles(actual).yaw
      let advancing = dot(view(az, 0), actual) > 0
      if (d > 0.04 && (!advancing || Math.abs(angleDiff(want, az)) > 0.016)) az = want
      let brake = pl.grounded ? (speed * speed) / (2 * 54) : (speed * speed) / 30
      let forward = (d > 0.047 && d > brake + 0.026) || pass
      let jump = false
      if (jumpAt && !takeoff && dot(sub(jumpAt, pl.p), dir) < 0.51) {
        jump = true
        takeoff = true
      }
      this.tick({
        yaw: az,
        pitch: clamp(angles(sub(b, pl.p)).pitch * 0.5, -0.39, 0.34),
        x: 0,
        z: forward ? 1 : 0,
        run,
        jump,
      })
      if (!pl.grounded) air = true
    }
    return this.fail(
      'stalled at ' +
        round(pl.p.x, 2) +
        ',' +
        round(pl.p.y, 2) +
        ',' +
        round(pl.p.z, 2) +
        ' toward ' +
        round(b.x, 2) +
        ',' +
        round(b.y, 2) +
        ',' +
        round(b.z, 2),
    )
  }
  interact(id: string) {
    let pl = this.pl,
      t = pl.w.things.find((f) => f.id === id)
    if (!t) return this.fail('unknown event ' + id)
    this.settle()
    const angle = angles(sub(up(t.p, 1.03), up(pl.p, P.eye)))
    let time = pl.age
    this.tick({ ...idle(angle.yaw, angle.pitch), use: true })
    this.settle()
    return pl.events.some((e) => e.tick > time && e.id === id) || this.fail('event missed ' + id)
  }
  step(s: PathStep) {
    let pl = this.pl,
      begin = pl.age,
      start = pl.p,
      pts = s.points,
      goal = pts.at(-1)!,
      ok = true
    let transit = pts.findIndex((p) => p.act === s.kind)
    let skip = -1
    for (let j = 0; j < pts.length && ok; j++) {
      let p = pts[j]
      if (j === 0 && dist(pl.p, p) < 0.12) continue
      if (j === skip) continue
      if (
        s.kind === 'STAIR' &&
        j > 0 &&
        j < pts.length - 1 &&
        Math.abs(pts[j - 1].y - pts[j + 1].y) > 1 &&
        dot(flat(sub(pts[j + 1], p)), flat(sub(p, pts[j - 1]))) > 0.99
      )
        continue
      ok = this.go(p)
      if (!ok) break
      if (j === transit && s.kind === 'GAP_JUMP') {
        const e = this.c.w.edges.find((e) => e.id === s.id)!
        const dir = flat(sub(pts[j + 1], p)),
          lip = add(e.gate, dir, -(e.gap ?? 0) * 0.5)
        ok = this.go(pts[j + 1], true, lip)
        skip = j + 1
      } else if (j === transit && s.kind === 'CLIMB' && !s.reverse) {
        this.tick({ ...idle(angles(sub(pts[j + 1], p)).yaw), jump: true })
        this.settle()
        ok = dist(pl.p, pts[j + 1]) < 0.21 || this.fail('mantle missed')
        skip = j + 1
      } else if (j === transit && (s.kind === 'ELEVATOR' || s.kind === 'LADDER')) {
        const exit = pts.findIndex((x, i) => i > j && x.act === s.kind)
        for (let tries = 0; tries < 2 && exit >= 0 && dist(pl.p, pts[exit]) > 0.13; tries++) {
          this.tick({ ...idle(angles(sub(pts[j + 1], p)).yaw), use: true })
          this.settle()
        }
        ok = (exit >= 0 && dist(pl.p, pts[exit]) < 0.16) || this.fail('transport missed')
        j = exit
      }
    }
    let error = dist(pl.p, goal)
    if (this.problem) ok = false
    if (ok && error > 0.17) ok = this.fail('drift')
    this.segments.push({
      id: s.id,
      reverse: s.reverse,
      begin,
      end: pl.age,
      p: start,
      goal,
      dist: round(error),
      ok,
      reason: this.problem,
    })
    return ok
  }
  run(r: Route) {
    for (let i = 0; i <= r.steps.length; i++) {
      for (let u of r.uses.filter((f) => f.at === i)) if (!this.interact(u.what)) return false
      if (i < r.steps.length && !this.step(r.steps[i])) return false
    }
    return true
  }
  summary() {
    let p = this.pl
    return {
      ticks: p.age,
      seconds: round(p.age * dt),
      finished: p.finished,
      events: p.events,
      states: { ...p.f },
      end: p.p,
      deaths: p.deaths,
      echoes: p.echoes,
      segments: this.segments,
      fail: this.problem,
      inputHash: hex(this.rows),
    }
  }
}
export function witness(c: Collision, e: Edge, reverse: boolean, save = false) {
  const s = traverse(e, reverse)
  const player = new Player(c, s.points[0])
  player.f = { mask: 7, tide: 0, lift: reverse ? 1 : 0 }
  const bot = new Pilot(c, player, save)
  const ok = bot.step(s)
  return {
    id: e.id,
    reverse,
    ok,
    why: bot.problem,
    ticks: player.age,
    start: s.points[0],
    end: player.p,
    events: player.events,
    ...(save ? { inputs: bot.rows } : {}),
  }
}
