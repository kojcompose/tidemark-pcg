import {
  P,
  V,
  sub,
  up,
  v,
  mix,
  angleDiff,
  angles,
  clamp,
  xz,
  dist,
  dot,
  unit,
  pi,
  tau,
  add,
  round,
  range,
  unique,
  perp,
  view,
  flat,
} from '../core/math'
import {
  Domain,
  World,
  Zone,
  Interact,
  Flags,
  ActionKind,
  PathStep,
  blockBridge,
  live,
  sid,
} from '../core/types'
import { Network } from '../genome/routes'
import { inside, corners, distortion, mid } from '../world/shape'
import { Player, Event } from '../motion/player'
import { Result } from '../evaluate/evaluate'
import { $, btn, names, heig, kinds, set, time, esc, pane, icon, touchInput } from './ui'

export const lore = [
  ['最初的潮记', '守门人把灯挂在低处，说游子先认得自家的窗。'],
  ['泵房的涂写', '海水退走后，才知道脚下还有一座城。'],
  ['长梯上的刻痕', '弟弟走梯下，姐姐从顶上扔下一粒石子。'],
  ['末班船', '我一直没听见船笛。可他们说，雾里有一盏灯。'],
]
export const actionNames: Record<ActionKind, string> = {
  WALK: '穿过长廊',
  STEP: '踏上石阶',
  STAIR: '沿楼梯通行',
  DROP: '从缺口落下',
  GAP_JUMP: '对准双石缺口，助跑起跳',
  CLIMB: '靠近握沿，按空格翻越',
  LADDER: '靠近直梯按 E',
  ELEVATOR: '按 E 召回或乘梯',
  BRIDGE: '穿过吊桥',
  DOOR: '穿过门洞',
  LATCH: '走回捷径',
  VAULT: '越过栏墙',
}
export const echoCount = (p: Player) => p.w.g.sites.echo.filter((_, i) => p.echoes & (1 << i)).length
const planMark: Record<string, string> = {
  beacon: '火',
  seal: '印',
  bridge: '桥',
  pump: '闸',
  checkpoint: '灯',
  latch: '栓',
}
const colors: Record<Domain, string> = {
  INDOOR: '#566468',
  OPEN: '#243f46',
  TERRACE: '#716853',
  BRIDGE: '#a38969',
}
const locationName = (z: Zone) => {
  if (z.under) return '梯下拱廊'
  if (z.kind === 'BRIDGE') return z.id === 'span' ? '悬潮桥' : '临海挑廊'
  if (z.k < 0) return z.wet ? '暗潮水道' : '退潮墓廊'
  if (z.k >= 4) return z.kind === 'TERRACE' ? '瞭望台' : '望海楼'
  if (z.kind === 'TERRACE') return z.k === 1 ? '低檐回廊' : '瓦上连庭'
  if (z.kind === 'INDOOR') return z.k === 0 ? '拱券厅' : '上层长廊'
  return '城内露庭'
}
export function nearest(p: Player) {
  const w = p.w,
    t = p.p
  let best = Infinity,
    zone = w.zones[0]
  for (let z of w.zones) {
    let d =
      dist(t, z.p) * 0.042 +
      Math.abs(t.y - z.p.y) * 1.8 +
      Math.hypot(Math.max(0, z.x0 - t.x, t.x - z.x1), Math.max(0, z.z0 - t.z, t.z - z.z1))
    if (z.id === 'span') {
      let a = w.bridge,
        n = flat(sub(a.b, a.a)),
        delta = sub(t, a.a)
      if (
        !(p.f.mask & 2) ||
        Math.abs(dot(delta, perp(n))) > a.width * 0.5 ||
        dot(delta, n) < -0.4 ||
        dot(delta, n) > a.length + 0.4
      )
        continue
      d = Math.abs(t.y - z.p.y) * 2
    }
    if (d < best) {
      best = d
      zone = z
    }
  }
  return zone
}
export function chamber(z: Zone, w: World) {
  const h = w.cores.find((h) => h.from === z.id)
  let name = w.things.find(
    (t) => t.zone === z.id && ['seal', 'bridge', 'pump', 'beacon'].includes(t.kind),
  )?.kind
  if (name)
    return ({ seal: '守印所', bridge: '吊桥机房', pump: '泵房', beacon: '引航火台' } as Record<string, string>)[
      name
    ]
  if (h)
    return { LIFT: '升降井', CORE: '折梯塔', FLIGHT: '长梯厅', LADDER: '竖井', FacadeStair: '外墙阶道' }[h.type]
  return locationName(z)
}
const shortTask = {
  pump: '转动泵闸，排空水道',
  seal: '取得海床印',
  bridge: '操作绞盘，放下吊桥',
  beacon: '点亮引航火',
}
type StepName = keyof typeof shortTask
export function tasks(p: Player) {
  let g = p.w.g,
    s = p.f,
    seal = !!(s.mask & 1),
    bridge = !!(s.mask & 2)
  let order: StepName[] =
    g.protocol === 'relay' ? ['pump', 'bridge', 'seal', 'beacon'] : ['pump', 'seal', 'bridge', 'beacon']
  if (g.protocol === 'pressure' && g.golden.indexOf('!pump') > g.golden.indexOf('!seal'))
    order = ['seal', 'pump', 'bridge', 'beacon']
  let done = {
    pump: !s.tide || (g.protocol === 'fuse' && (seal || !g.golden.includes('!pump'))) || bridge,
    seal,
    bridge,
    beacon: p.finished,
  }
  return order.map((id) => ({
    id,
    done: done[id],
    title: shortTask[id],
    thing: p.w.things.find((t) => t.id === id)!,
  }))
}
export const target = (p: Player) => tasks(p).find((t) => !t.done) ?? tasks(p).at(-1)!
export function displayEvent(p: Player, e: Event) {
  let id = e.id
  if (id.startsWith('echo')) return lore[+id.slice(4)] ?? ['潮音', '残片已收回']
  const map: Record<string, string[]> = {
    pump: [p.f.tide ? '暗渠再度涨潮' : '水位已下降', p.f.tide ? '水道已被淹没' : '沿水痕寻找干涸的通道'],
    seal: ['海床印', '印面仍有余温'],
    bridge: ['吊桥已放下', '桥对面，石阶通向守灯人的楼阁'],
    latch: ['门栓已移开', '两侧都可通行'],
    checkpoint: ['避潮灯已点亮', touchInput() ? '可从暂停菜单返回这里' : '落水或长按 R 可回到这里'],
    call: ['升降台已到', touchInput() ? '再点「用」乘梯' : '再按 E 乘梯'],
    deny: [e.note ?? '机关尚不可用', ''],
    respawn: [p.cp ? '回到避潮灯' : '回到起点', '已开启的机关保持原状'],
  }
  return map[id]
}
function compass(c: HTMLCanvasElement, yaw: number, to?: number) {
  let ctx = c.getContext('2d')!
  ctx.clearRect(0, 0, c.width, c.height)
  ctx.fillStyle = '#fffaeb'
  ctx.font = '23px Georgia'
  ctx.textAlign = 'center'
  ctx.shadowColor = '#000'
  ctx.shadowBlur = 5
  const n = ['北', '东', '南', '西']
  for (let i = 0; i < 48; i++) {
    const d = angleDiff((i * tau) / 48, yaw),
      x = 300 + d * 174
    if (x < 1 || x > 599) continue
    ctx.globalAlpha = clamp(1 - Math.pow(d / 1.7, 4))
    if (i % 12 === 0) ctx.fillText(n[i / 12], x, 43)
    else ctx.fillRect(x, 45, 2, i % 3 ? 6 : 12)
  }
  ctx.globalAlpha = 1
  ctx.fillStyle = '#ffdfa3'
  ctx.beginPath()
  ctx.moveTo(293, 13)
  ctx.lineTo(307, 13)
  ctx.lineTo(300, 23)
  ctx.fill()
  if (to !== undefined) {
    let x = clamp(300 + angleDiff(to, yaw) * 174, 20, 580)
    ctx.save()
    ctx.translate(x, 62)
    ctx.rotate(pi * 0.25)
    ctx.fillStyle = '#a3fff4'
    ctx.fillRect(-7, -7, 14, 14)
    ctx.restore()
  }
}
const instructions = (q: PathStep) => {
  if (q.id.endsWith('/under')) return '横穿楼梯下方'
  if (q.kind === 'CLIMB' && q.reverse) return '顺握沿下到矮台'
  if (q.kind === 'STAIR') return q.reverse ? '沿楼梯下行' : '沿楼梯上行'
  return actionNames[q.kind]
}
export class Journal<T extends Pick<Result, 'w' | 'c'> = Result> {
  net: Network
  reveal = false
  level = 0
  levels: number[]
  constructor(public a: T) {
    this.net = new Network(a.w)
    this.levels = unique(a.w.zones.map((z) => z.k)).sort((a, b) => a - b)
  }
  guide(p: Player, zone: Zone, goal: Interact) {
    let dest = goal.at,
      note = '靠近' + names[goal.kind] + '，按 E'
    const path = this.net.shortest(zone.id, goal.zone, p.f, (s) => (s.id.includes('/miss') ? Infinity : s.cost))
    if (!path) return { note: '当前通路受阻，可查看分层图或长按 R 回灯', dest: undefined }
    if (!path.length) return { note, dest: goal.p }
    let q = path[0]
    const walk = q.points
    let next = 1,
      best = Infinity
    for (let j = 0; j < walk.length - 1; j++) {
      const b = walk[j],
        c = walk[j + 1],
        d = sub(c, b)
      let k = clamp(dot(sub(p.p, b), d) / Math.max(0.0001, dot(d, d)))
      let r = dist(p.p, mix(b, c, k))
      if (r <= best + 0.015) {
        best = r
        next = j + 1
      }
    }
    while (next < walk.length - 1 && dist(p.p, walk[next]) < 1.1) next++
    let blocked = ['CLIMB', 'LADDER', 'ELEVATOR'].includes(q.kind)
    let interact = walk.find((t) => t.act === q.kind)
    if (interact && blocked && dist(interact, p.p) < 1.8) next = walk.indexOf(interact)
    dest = walk[next]
    if (best > 1.1 && !p.motion) {
      for (let i = next; i >= 0; i--) {
        if (
          Math.abs(walk[i].y - p.p.y) < 0.3 &&
          this.a.c.sweep(p.p, walk[i], p.f, true, P.radius + 0.015, 0.14).ok
        ) {
          dest = walk[i]
          break
        }
      }
    }
    return { dest, note: instructions(q) }
  }
  update(p: Player) {
    let z = nearest(p),
      t = target(p),
      f = p.focus(true)
    let place = chamber(z, p.w),
      title = heig(p.p.y) + '　/　' + kinds[z.kind]
    $('#floorTag').textContent = title
    $('#loc').textContent = place
    let flags = `<span>${p.f.tide ? '涨潮' : '退潮'}</span><span>${p.f.mask & 1 ? '印信在手' : '未持印信'}</span><span>潮音 <b>${echoCount(p)} / ${p.w.g.sites.echo.length}</b></span>`
    set('#tokens', flags)
    set('#goal', `<span class="gem"></span>${t.title}`)
    const touch = touchInput()
    let act = f?.trigger?.type === 'CLIMB' ? (touch ? '跃' : '空格') : touch ? '用' : 'E'
    let item = f && p.grounded && !p.motion ? `${f.ok ? '<kbd>' + act + '</kbd>' : ''}${esc(f.label)}` : ''
    set('#use', item)
    $('.reticle').classList.toggle('active', !!item && !!f?.ok)
    let to: number | undefined,
      help = ''
    if (this.reveal) {
      const { dest, note } = this.guide(p, z, t.thing)
      help = esc(
        touch
          ? note
              .replace('按 E', '点「用」')
              .replace('按空格', '点「跃」')
              .replace('长按 R 回灯', '从暂停菜单回灯')
          : note,
      )
      if (dest) {
        let d = sub(this.a.c.warp.map(dest), this.a.c.warp.map(p.p))
        to = angles(d).yaw
        const direction = angleDiff(to, p.yaw)
        let arrow = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'][(Math.round((direction * 4) / pi) + 8) % 8]
        if (xz(dest, p.p) > 0.6) help = `<b>${arrow}　${Math.ceil(dist(p.p, dest))} m</b>　${help}`
      }
    }
    set('#guide', help)
    compass($('#compass'), p.yaw, to)
    let keys =
      p.age / P.hz < 14
        ? '<kbd>WASD</kbd> 移动　<kbd>Shift</kbd> 跑　<kbd>空格</kbd> 跳　<kbd>E</kbd> 互动　'
        : ''
    set('#helpbar', keys + '<kbd>Q</kbd> 指路　<kbd>M</kbd> 地图　<kbd>P</kbd> 暂停')
    $('#flash').style.opacity = String(p.motion?.type === 'reset' ? clamp(p.progress * 3) : 0)
    return z
  }
  page(p: Player, k = nearest(p).k) {
    this.level = k
    let t = target(p)
    const levels = this.levels
      .map((l) => btn('layer-' + l, heig(l * P.half), 'outline' + (l === k ? ' chosen' : '')))
      .join('')
    let checklist = tasks(p)
      .map(
        (z) =>
          `<div class="rowTask ${z.done ? 'checked' : ''}"><i class="bullet"></i>${z.title}${z.done ? '　✓' : ''}<small>${chamber(this.a.w.byId.get(z.thing.zone)!, p.w)}　${heig(z.thing.p.y)}</small></div>`,
      )
      .join('')
    let legend = Object.entries(colors)
      .map(([id, c]) => `<span><i style="background:${c}"></i>${kinds[id as Domain]}</span>`)
      .join('')
    return pane(
      'CHART　/　' + heig(p.p.y),
      '潮汐图',
      `<div class="sheet"><div>
   <div class="selectLevel" style="margin:16px 0 10px">${levels}</div><canvas id="print" width="780" height="780"></canvas>
   <div class="legend">${legend}</div><p class="minor">青色箭头为自身　·　数字为楼层标高　·　▲ 上行　▼ 下行<br>灯为检查点，栓为捷径。水道和机关显示当前状态。</p></div>
   <div>${checklist}
   <h3>潮音残片　${echoCount(p)} / ${p.w.g.sites.echo.length}</h3>
   <div class="hint">${p.w.g.sites.echo.map((v, i) => ((p.echoes >> i) & 1 ? esc(lore[i]?.join(' · ') ?? '已收集') : '◇　尚未发现')).join('<br>')}</div>
   <div class="toolbar">${btn('layer-' + Math.round(t.thing.p.y / P.half), '查看目标层')}${btn('back', '返回探索', 'primary')}</div></div></div>`,
      true,
    )
  }
  draw(p: Player) {
    const c = $<HTMLCanvasElement>('#print'),
      q = c.getContext('2d')!,
      w = p.w,
      k = this.level,
      y = k * P.half
    const W = c.width,
      x1 = w.bounds.x1,
      z1 = w.bounds.z1,
      s = (W - 112) / Math.max(x1, z1)
    const xy = (m: V) => [(W - s * x1) / 2 + m.x * s, (W - s * z1) / 2 + m.z * s] as [number, number]
    function polygon(pts: V[], fill: string, stroke = '', width = 1) {
      q.beginPath()
      q.moveTo(...xy(pts[0]))
      for (let m of pts.slice(1)) q.lineTo(...xy(m))
      if (fill) {
        q.closePath()
        q.fillStyle = fill
        q.fill()
      }
      if (stroke) {
        q.strokeStyle = stroke
        q.lineWidth = width
        q.stroke()
      }
    }
    q.fillStyle = '#0b1a20'
    q.fillRect(0, 0, W, W)
    for (let x of w.g.x) polygon([v(x), v(x, 0, z1)], '', '#223338')
    for (let z of w.g.z) polygon([v(0, 0, z), v(x1, 0, z)], '', '#223338')
    for (let b of w.bodies) {
      if (!b.walk || Math.abs(b.y - y) > 0.15 || !live(b, p.f)) continue
      const z = w.byId.get(b.owner)
      polygon(
        corners(b),
        z?.wet && p.f.tide ? '#1e6273' : colors[z?.kind ?? (b.mat === 'deck' ? 'BRIDGE' : 'TERRACE')],
      )
    }
    for (let b of w.bodies) {
      if (b.walk || b.y - b.h > y + 0.74 || b.y < y + 0.55 || !live(b, p.f)) continue
      polygon(corners(b), b.mat === 'gate' ? '#da8268' : b.role === 'device' ? '#a3b8b0' : '#c4bfab')
    }
    const put = (pos: V, text: string, color: string, size = 20, bg = true) => {
      let [x, z] = xy(pos)
      if (bg) {
        q.fillStyle = '#0d1a20ea'
        q.beginPath()
        q.arc(x, z, size * 0.84, 0, tau)
        q.fill()
        q.strokeStyle = color
        q.lineWidth = 1.2
        q.stroke()
      }
      q.textAlign = 'center'
      q.textBaseline = 'middle'
      q.fillStyle = color
      q.font = '500 ' + size + 'px "Microsoft YaHei"'
      q.fillText(text, x, z)
    }
    for (let e of w.edges) {
      if (e.kind === 'GAP_JUMP' && w.byId.get(e.a)?.k === k) {
        q.setLineDash([5, 4])
        polygon([add(e.gate, e.dir, -2.2), add(e.gate, e.dir, 2.2)], '', '#e7c795', 3)
        q.setLineDash([])
      }
      if (!['LADDER', 'DROP', 'STAIR', 'ELEVATOR', 'CLIMB'].includes(e.kind) || e.origin === 'miss') continue
      for (let z of [e.a, e.b]) {
        if (w.byId.get(z)?.k !== k || (z === e.b && e.one)) continue
        let path = z === e.a ? e.points : [...e.points].reverse(),
          end = path.at(-1)!
        let m = path.find((p) => p.act === e.kind) ?? path[1] ?? e.gate
        if (e.kind === 'STAIR')
          polygon(
            path.filter((t) => Math.abs(t.y - y) < 3.1),
            '',
            '#e7c795',
            4,
          )
        put(m, end.y > y ? '▲' : '▼', e.kind === 'ELEVATOR' ? '#c5dbdf' : '#e9ce9d', 15)
      }
    }
    for (let a of w.things) {
      if (Math.abs(a.p.y - y) > 0.2 || (a.kind === 'echo' && !(p.echoes & (1 << a.index)))) continue
      if (a.kind === 'latch' && p.f.mask & 4) continue
      const done = tasks(p).find((t) => t.id === a.id)?.done
      put(a.p, planMark[a.kind] ?? '◇', done ? '#80bdb8' : target(p).id === a.id ? '#ffde9f' : '#d4dcda', 21)
    }
    if (nearest(p).k === k) {
      const [x, z] = xy(p.p)
      q.save()
      q.translate(x, z)
      q.rotate(p.yaw)
      q.fillStyle = '#90ffee'
      q.strokeStyle = '#112428'
      q.lineWidth = 3
      q.beginPath()
      q.moveTo(0, -19)
      q.lineTo(13, 13)
      q.lineTo(0, 9)
      q.lineTo(-13, 13)
      q.closePath()
      q.fill()
      q.stroke()
      q.restore()
    }
    q.fillStyle = '#9bb8b7'
    q.textAlign = 'left'
    q.font = '19px Consolas'
    q.fillText('N ↑', 15, 21)
    q.fillRect(19, W - 27, 10 * s, 2)
    q.fillText('10 m', 29 + 10 * s, W - 26)
  }
}
