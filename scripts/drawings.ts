import { writeFileSync } from 'node:fs'
import {
  dir,
  dist,
  dot,
  sub,
  add,
  mix,
  up,
  range,
  pairs,
  sum,
  V,
  clamp,
  P,
  round,
  flat,
} from '../src/core/math'
import { Genome, World, Routes, sid, StairCase } from '../src/core/types'
import { corners, mid, axial, localS, localT, bounds } from '../src/world/shape'
import type { exportSummary } from '../src/evaluate/evaluate'

export type Proof = ReturnType<typeof exportSummary>
export type DrawingWorld = Pick<World, 'zones' | 'edges' | 'bodies' | 'bridge' | 'water'> & {
  routes: Routes
  devices: World['things']
  VCS: StairCase[]
}
const paper = '#f5f2e9',
  ink = '#122e34',
  muted = '#526c6d',
  rule = '#bdc7c0',
  aqua = '#107666',
  red = '#be482c',
  blue = '#236e97',
  gold = '#9c661e'
const bg = { INDOOR: '#d9d6cc', OPEN: '#c8d8c4', TERRACE: '#e8d1a2', BRIDGE: '#91c4bd' }
const use: Record<string, string> = {
  seal: '印',
  pump: '泵',
  bridge: '桥',
  latch: '栓',
  checkpoint: '灯',
  beacon: '终',
  echo: '音',
}
const n = (x: number) => round(x, 2)
const rect = (x: number, y: number, w: number, h: number, color: string, r = 0) =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${color}" rx="${r}"/>`
const path = (d: string, color = ink, t = 1, fill = 'none', extra = '') =>
  `<path d="${d}" fill="${fill}" stroke="${color}" stroke-width="${t}" ${extra}/>`
const line = (x: number, y: number, X: number, Y: number, col = rule, t = 1, extra = '') =>
  path(`M${n(x)},${n(y)}L${n(X)},${n(Y)}`, col, t, 'none', extra)
const text = (x: number, y: number, s: string | number, sz = 16, col = ink, anchor = 'start', bold = 400) =>
  `<text x="${n(x)}" y="${n(y)}" fill="${col}" font-size="${sz}" font-weight="${bold}" text-anchor="${anchor}">${s}</text>`
const circ = (x: number, y: number, r: number, c = red) =>
  `<circle cx="${n(x)}" cy="${n(y)}" r="${r}" fill="${c}"/>`
const dash = 'stroke-dasharray="5 4"'
function header(W: number, H: number, title: string, tag: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${title}" font-family="Arial,Microsoft YaHei,sans-serif" stroke-linejoin="round" stroke-linecap="round">${rect(0, 0, W, H, paper)}
 ${text(40, 45, 'TIDEMARK     /     4.1      +      L0', 15, aqua, 'start', 700)}${text(40, 88, title, 32, ink, 'start', 700)}${text(W - 40, 83, tag, 18, muted, 'end')}${line(40, 109, W - 40, 109, rule, 1.4)}`
}
function plan(g: Genome, w: DrawingWorld, name: string) {
  const levels = [...new Set(w.zones.map((a) => a.k))].sort((a, b) => a - b)
  const W = 1584,
    H = 168 + 542 * Math.ceil((levels.length + 1) / 3)
  let s = header(
    W,
    H,
    name + '  ·  分层平面',
    g.seed + '    /    ' + g.nx + ' × ' + g.nz + '    /    净标高以米计',
  )
  const scale = 422 / Math.max(g.x[g.nx], g.z[g.nz])
  for (const [i, k] of levels.entries()) {
    const x = 36 + (i % 3) * 510,
      y = 135 + Math.floor(i / 3) * 542,
      Y = k * P.half
    const xx = (u: number) => x + 243 + (u - g.x[g.nx] * 0.5) * scale
    const yy = (u: number) => y + 269 + (u - g.z[g.nz] * 0.5) * scale
    const q = (p: V) => n(xx(p.x)) + ',' + n(yy(p.z))
    const marker = (p: V, name: string, color: string, r = 10) => {
      s += circ(xx(p.x), yy(p.z), r, color) + text(xx(p.x), yy(p.z) + 4, name, 12, '#fff', 'middle', 700)
    }
    s += rect(x, y, 492, 518, '#e9ece4', 7)
    s += text(x + 19, y + 29, (Y > 0 ? '+' : '') + Y + ' m', 21, ink, 'start', 700)
    s += text(x + 466, y + 29, 'K₂   ' + k, 15, muted, 'end')
    for (const a of g.x) s += line(xx(a), yy(0), xx(a), yy(g.z[g.nz]), '#c6d0ca', 0.65)
    for (const a of g.z) s += line(xx(0), yy(a), xx(g.x[g.nx]), yy(a), '#c6d0ca', 0.65)
    const ids = new Map(w.zones.map((z) => [z.id, z]))
    for (const b of w.bodies) {
      const z = ids.get(b.owner)
      if (!b.walk || !z || z.k !== k || b.y !== Y || b.role === 'takeoff') continue
      s += path('M' + corners(b).map(q).join('L') + 'Z', '#63716b', 0.59, z.wet ? '#a6c8d7' : bg[z.kind])
    }
    for (const b of w.bodies) {
      if (
        b.y <= Y + 0.01 ||
        b.y - b.h >= Y + 1.58 ||
        b.lift === 1 ||
        b.role === 'folded' ||
        b.role === 'bridgeGate'
      )
        continue
      if (b.walk && b.role !== 'ramp') continue
      const c =
        b.role === 'ramp'
          ? gold
          : b.role === 'latch'
            ? red
            : ['wall', 'sill', 'edge', 'parapet'].includes(b.role)
              ? ink
              : '#717975'
      s += path('M' + corners(b).map(q).join('L') + 'Z', c, 0.37, c)
    }
    for (const z of w.zones) {
      if (z.k !== k || z.under || z.kind === 'BRIDGE') continue
      s += text(xx(z.x0) + 4.5, yy(z.z0) + 12, z.c, 9.5, muted)
    }
    for (const h of w.VCS) {
      const p = w.zones.find((z) => z.id === (h.p.y === Y ? h.from : h.p.y + h.rise === Y ? h.to : ''))?.p
      if (!p) continue
      const label = { LIFT: '升', LADDER: '梯', CORE: '折', FacadeStair: '外', FLIGHT: '直' }[h.type]
      marker(p, label, gold, 8.8)
    }
    // Plan coordinates are deliberately pre-shear. Locate each real
    // centre-line interval where it crosses this horizontal band.
    for (const u of w.routes.golden.steps)
      for (const [a, b] of pairs(u.points)) {
        if (Math.max(a.y, b.y) < Y - 0.05 || Math.min(a.y, b.y) > Y + 0.05) continue
        const y0 = Y - 0.28,
          y1 = Y + 0.28,
          d = b.y - a.y
        const l = d ? clamp(((d > 0 ? y0 : y1) - a.y) / d) : 0,
          r = d ? clamp(((d > 0 ? y1 : y0) - a.y) / d) : 1
        const p = mix(a, b, l),
          p1 = mix(a, b, r)
        if (l >= r) continue
        const color = u.kind === 'GAP_JUMP' || u.kind === 'DROP' ? blue : red
        const t = 'M' + q(p) + 'L' + q(p1)
        s += path(t, paper, 3.56) + path(t, color, 2.14)
        if (dist(p, p1) * scale > 20) {
          const center = mix(p, p1, 0.52),
            d = flat(sub(p1, p))
          const x = xx(center.x),
            y = yy(center.z)
          for (const j of [-1, 1])
            s += line(x, y, x - 5 * d.x + j * 3 * d.z, y - 5 * d.z - j * 3 * d.x, color, 2.12)
        }
      }
    for (const t of w.devices)
      if (Math.abs(t.p.y - Y) < 0.01)
        marker(
          t.p,
          use[t.kind] ?? t.kind.slice(0, 1),
          t.kind === 'echo' ? muted : t.kind === 'beacon' ? red : aqua,
        )
    const entrance = ids.get(sid(g.sites.entry))
    if (entrance && entrance.k === k) marker(entrance.p, '起', ink)
    s +=
      line(x + 25, y + 494, x + 25 + 10 * scale, y + 494, muted, 2) +
      text(x + 31 + 10 * scale, y + 498, '10 m', 12, muted)
    s += text(x + 467, y + 498, '−Z  ↑', 12, muted, 'end')
  }
  const j = levels.length,
    x = 51 + (j % 3) * 510,
    y = 160 + Math.floor(j / 3) * 542
  s += text(x, y + 9, '阅读平面', 22, ink, 'start', 700)
  const keys = [
    ['室内', bg.INDOOR],
    ['露天', bg.OPEN],
    ['退台', bg.TERRACE],
    ['桥面', bg.BRIDGE],
    ['淹水', '#a6c8d7'],
  ]
  keys.forEach(
    ([label, c], i) => (s += rect(x + i * 90, y + 38, 20, 18, c) + text(x + i * 90 + 26, y + 53, label, 14)),
  )
  s += line(x, y + 95, x + 39, y + 95, red, 3) + text(x + 50, y + 100, '主线与方向', 16)
  s += line(x + 199, y + 95, x + 238, y + 95, blue, 3) + text(x + 249, y + 100, '跳跃或落差', 16)
  const legend = [
    '起  出生点      终  引航火      灯  避潮灯',
    '泵  调水轮      印  海床印      桥  绞盘',
    '栓  单向解锁   音  可选潮录',
    '直  直跑梯      外  立面梯      折  折返梯',
    '升  升降机      梯  爬梯',
    '数字是柱列编号，左上为格网原点。',
    '按原始逻辑坐标绘制，吊桥处于落下状态。',
    '楼板切口保留，室内陈设按碰撞轮廓显示。',
  ]
  legend.forEach((t, i) => (s += text(x, y + 154 + 42 * i, t, 16, i > 4 ? muted : ink)))
  return s + '</svg>'
}

function section(g: Genome, w: DrawingWorld, a: Proof, name: string) {
  const W = 1344,
    H = 898
  let s = header(W, H, name + '  ·  剖面与行走高程', g.seed + '     /     纵轴为米')
  const h = w.VCS.find((c) => c.id === a.loops.layers.dual[0]?.id) ?? w.VCS.find((c) => c.under)!
  const r = h.runs[0],
    L = h.length,
    x0 = h.x0
  const factor = Math.min(52, 616 / (L + 4.2))
  const x = (d: number) => 152 + d * factor,
    y = (z: number) => 513 - z * factor
  const point = (d: number, h: number) => n(x(d)) + ',' + n(y(h))
  const plate = (d: number, end: number, t: number) =>
    rect(x(d), y(t), factor * (end - d), P.thick * factor, ink, 1)
  s += text(
    42,
    148,
    h.id + '     /     ' + (h.type === 'FacadeStair' ? '外侧直梯' : '直跑梯') + '   ·   沿坡向',
    20,
    ink,
    'start',
    700,
  )
  s += rect(x(0), y(5 + P.clearance), L * factor, (h.rise + P.clearance) * factor, '#e3ebe6', 2)
  s += rect(x(L - x0), y(P.clearance), x0 * factor, P.clearance * factor, '#b9d9cf', 1)
  s += path(
    'M' + [point(0, 0), point(L, h.rise), point(L, h.rise - P.thick), point(0, -P.thick)].join('L') + 'Z',
    aqua,
    1,
    aqua,
  )
  s += plate(-1.9, L + 1.86, 0) + plate(-1.91, x0, h.rise) + plate(L, L + 1.86, h.rise)
  const dim = (d0: number, d1: number, t: number, label: string) => {
    s += line(x(d0), t, x(d1), t, red, 1.46)
    for (const a of [x(d0), x(d1)]) s += line(a, t - 5, a, t + 6, red, 1.46)
    s += text((x(d0) + x(d1)) * 0.5, t - 9, label, 14, red, 'middle', 600)
  }
  dim(x0, L, y(5) - 24, '上部开口   ' + n(L - x0) + ' m')
  dim(L - x0, L, 556, '独立通道   ' + n(x0) + ' m')
  s += line(x(x0), y(5 - P.thick), x(x0), y(h.pitch * x0), red, 1.6, dash)
  s += text(x(x0) - 8, y(3.61), '净高 ' + P.clearance, 15, red, 'end')
  const person = (offset: number, z: number, col: string) => {
    const side = x(offset),
      p = (dy: number) => y(z + dy),
      thick = factor * 0.076
    s += circ(side, p(1.63), 0.134 * factor, col)
    s += line(side, p(1.45), side, p(0.77), col, thick * 2)
    for (const sign of [-1, 1]) {
      s += line(side, p(1.36), x(offset + 0.276 * sign), p(0.84), col, thick)
      s += line(side, p(0.77), x(offset + 0.18 * sign), p(0.04), col, thick * 1.37)
    }
  }
  const u = dot(sub(mix(h.under!.cross[0], h.under!.cross[1], 0.5), r.p), h.n)
  person(u, 0, ink)
  person(L * 0.68, h.rise * 0.68, red)
  s += line(745, 158, 745, 540, rule)
  s += text(790, 181, '开口与梯下净空', 23, ink, 'start', 700)
  const lines = [
    '爬升 ' + n(h.rise) + ' m      坡度 ' + round(h.pitch, 4) + '      投影 L = ' + n(L) + ' m',
    'x₀ = (Δz − t − Hₘᵢₙ) / p = ' + round(x0, 3) + ' m',
    '井口 x ∈ [' + round(r.cut[0], 3) + ', ' + round(r.cut[1], 3) + ']',
    '通廊 x ∈ [' + round(r.free[0], 3) + ', ' + round(r.free[1], 3) + ']',
    '横穿中心 x = ' + n(u) + ' m      上方净空 ' + n(u * h.pitch - P.thick) + ' m',
    '净宽要求 ' + P.corridor + ' m       实得 ' + round(h.under!.width, 3) + ' m',
    '下层标高 ' + n(h.p.y) + ' m        楼板厚 ' + P.thick + ' m',
  ]
  lines.forEach((t, i) => (s += text(791, 232 + i * 39, t, 17, i === 1 ? aqua : muted)))
  const dual = a.loops.layers.dual.find((b) => b.id === h.id)
  s += text(
    791,
    527,
    dual
      ? '主线第 ' + (dual.lower + 1) + ' 段横穿，第 ' + (dual.upper + 1) + ' 段登梯。'
      : '独立穿行见全机关路线。',
    18,
    aqua,
    'start',
    600,
  )
  s += line(42, 588, W - 42, 588) + text(42, 631, '主线剖面', 20, ink, 'start', 700)
  const route = w.routes.golden
  let samples: [number, number, number][] = [[0, route.points[0].y, 0]],
    length = 0
  for (const [index, step] of route.steps.entries())
    for (const [a, b] of pairs(step.points)) {
      length += dist(a, b)
      samples.push([length, b.y, index])
    }
  const X = (d: number) => 116 + ((W - 176) * d) / length,
    Y = (h: number) => 784 - h * 11
  for (const v of [-5, 0, 5, 10]) {
    s += line(X(0), Y(v), X(length), Y(v), rule, 1, dash) + text(91, Y(v) + 5, v + ' m', 14, muted, 'end')
  }
  for (const [a, b] of pairs(samples)) {
    const k = route.steps[b[2]].kind
    s += line(
      X(a[0]),
      Y(a[1]),
      X(b[0]),
      Y(b[1]),
      ['WALK', 'DOOR', 'LATCH'].includes(k) ? aqua : k === 'BRIDGE' ? blue : red,
      3,
    )
  }
  for (let i = 0; i < 6; i++)
    s += text(X((length * i) / 5), 873, Math.round((length * i) / 5) + ' m', 14, muted, 'middle')
  s += text(W - 55, 630, '按中心线累计距离展开      朱红为换层及跳跃      蓝色为吊桥', 15, muted, 'end')
  return s + '</svg>'
}
function eventDiagram(g: Genome, w: DrawingWorld, a: Proof, name: string) {
  const { events, curve, interval } = a.load
  const W = 1456,
    H = 540 + events.length * 54
  const x = (i: number) => 198 + ((W - 266) * i) / (curve.length - 1)
  let s = header(W, H, name + '  ·  事件图与探索负荷', g.seed + '    /    ' + (curve.length - 1) + ' 段')
  const Y = 170
  for (let j = 0; j < curve.length; j++) {
    const u = x(j)
    if (j % 2 === 0 || j === curve.length - 1) s += text(u, Y + 5, j, 14, muted, 'middle')
    s += line(u, Y + 16, u, H - 85, '#d1d8d2', 0.82)
  }
  s += text(45, Y + 5, '完成段数', 15, muted)
  for (let [i, e] of events.entries()) {
    const y = Y + 53 + i * 54
    s += text(44, y + 6, e.name, 16, ink, 'start', 600)
    if (e.first < 0) {
      s += text(x(0), y + 4, '本次未触发', 14, muted)
      continue
    }
    const color = e.resolve < 0 ? gold : aqua
    const j = e.resolve < 0 ? curve.length - 1 : e.resolve
    s += line(x(e.first), y, x(j), y, color, 6, e.resolve < 0 ? dash : '')
    if (e.seen >= 0) s += circ(x(e.seen), y, 7, red)
    if (e.entryStep >= 0) s += rect(x(e.entryStep) - 5, y - 5, 10, 10, ink)
    if (e.resolve >= 0) s += circ(x(e.resolve), y, 9, aqua) + circ(x(e.resolve), y, 4, paper)
    if (e.rejoinStep > e.resolve && e.resolve >= 0) {
      s += line(x(e.resolve), y + 8, x(e.rejoinStep), y + 8, color, 1.7, dash)
      s += text(x(e.rejoinStep), y + 14, '↺', 19, color, 'middle')
    }
  }
  const ym = H - 110,
    y = (v: number) => ym - 29 * v
  s += text(43, y(4), '活跃任务数', 15, ink, 'start', 700)
  s += rect(x(interval[0]), y(4), x(interval[1]) - x(interval[0]), 58, '#c7e0d2')
  for (const k of [0, 2, 4, 6]) {
    s +=
      line(x(0), y(k), x(curve.length - 1), y(k), rule, 1, dash) + text(172, y(k) + 5, k, 15, muted, 'middle')
  }
  const d = curve.map((v, i) => (i ? 'H' + n(x(i)) + 'V' + y(v) : 'M' + x(i) + ',' + y(v))).join('')
  s += path(d, aqua, 3)
  for (const e of w.routes.golden.uses) {
    s += text(x(e.at), ym + 25, use[e.what] ?? e.what, 14, red, 'middle', 700)
  }
  s += text(
    42,
    H - 35,
    '■ 进入分支       ● 红色标记首次看见       ◎ 完成       ↺ 回接       虚线表示未解决的可选任务       浅绿带为主力区间 [2, 4]',
    16,
    muted,
  )
  return s + '</svg>'
}
export function drawings(path: string, g: Genome, w: DrawingWorld, a: Proof, name: string) {
  const views = { plan: plan(g, w, name), section: section(g, w, a, name), events: eventDiagram(g, w, a, name) }
  for (const [k, v] of Object.entries(views)) writeFileSync(path + '/' + k + '.svg', v)
  return views
}
