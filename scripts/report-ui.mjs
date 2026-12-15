'use strict'
const $ = (s) => document.querySelector(s)
const { archive, cards, comparisons, browser, config, images } = JSON.parse($('#payload').textContent)
const survey = archive.summary
const n = (x, k = 2) => Number(x).toLocaleString('zh-CN', { maximumFractionDigits: k })
const num = (x, k = 3) => (Number.isFinite(x) ? n(x, k) : '—')
const pct = (x, places = 1) => n(x * 100, places) + '%'
const add = (xs) => xs.reduce((a, b) => a + b, 0)
const code = (x) => `<code>${x}</code>`
const interval = (a) => a.map((t) => n(t, 4)).join(' – ')
const clip = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
const rgb = (a) => a.map((t) => n(t, 3)).join(' · ')
const table = (heads, rows) =>
  `<div class="scroll"><table><thead><tr>${heads.map((h) => '<th scope="col">' + h + '</th>').join('')}</tr></thead><tbody>${rows.map((r) => '<tr>' + r.map((t) => '<td>' + (t ?? '—') + '</td>').join('') + '</tr>').join('')}</tbody></table></div>`
const stats = (entries) =>
  `<div class="stats">${entries.map(([q, v]) => `<div class="cell"><span>${q}</span><b>${v}</b></div>`).join('')}</div>`
const bar = (label, x) =>
  `<div class="metric"><span>${label}</span><i class="track"><i style="width:${pct(clip(x, 0, 1))}"></i></i>${code(n(x, 4))}</div>`
const sumBy = (xs, key) => add(xs.map((x) => x[key]))
const more = (title, v) => `<details><summary>${title}</summary>${v}</details>`
const open = (path, label, style = '') =>
  `<a target="_blank" rel="noopener noreferrer" href="${path}" class="${style}">${label}</a>`
const thumb = (file, caption) =>
  images[file]
    ? `<figure><img loading="lazy" data-full tabindex="0" role="button" aria-label="放大 · ${caption}" alt="${caption}" src="${images[file]}"><figcaption>${caption}</figcaption></figure>`
    : ''
const frame = (key, caption) => thumb('images/' + key + '.webp', caption)
const topics = {
  map: '关卡图纸',
  path: '探索节奏',
  proof: '物理与机关',
  vision: '门点审计',
  population: '种子多样性',
  film: '光照与实测',
}
const bc = ['垂直攀升比', '室外暴露比', '枢纽回环度', '剪影梯度熵']
const routeName = (id) => (id === 'gold' ? '主干' : id === 'side' ? '远征' : '备选 ' + (+id + 1))
const rule = {
  fuse: '先排水进入底层，取印后回到高处放桥。',
  pressure: '抽水与取印的次序由你决定。两项完成后再放桥。',
  relay: '先排水、放桥，再过桥寻找海床印。',
}
const actionName = {
  seal: '海床印',
  pump: '抽水',
  bridge: '放桥',
  beacon: '点灯',
  checkpoint: '存档',
  latch: '开闩',
}
const head = (eyebrow, title, copy) => `<div class="kicker">${eyebrow}</div><h2>${title}</h2><p>${copy}</p>`
const section = (h, html, k = '') =>
  `<section>${k ? '<div class="kicker">' + k + '</div>' : ''}<h3>${h}</h3>${html}</section>`
const titleCase = (i) => ['Ⅰ', 'Ⅱ', 'Ⅲ'][i] + '　' + cards[i].name
let tab = 'map',
  ci = 0,
  c,
  g,
  a,
  m
const link = (name, opts = '', cls = 'pill') =>
  open('../dist/index.html?case=' + (ci + 1) + (opts ? '&amp;' + opts : ''), name + ' ↗', cls)
const path = (k) => '../cases/' + c.id + '/' + k
const evidence = (k, label = k) => open(path(k), label)
const sheet = (k) =>
  `<div class="sheet" data-name="${k}">${c.layout[k]}</div><div class="between note"><span>图纸由同一份 L0 与路线记录绘制。窄屏可左右滑动。</span>${evidence(k + '.svg', '打开原尺寸图纸 ↗')}</div>`
const directions = () =>
  `<div class="links">${link('开始探索')}${link('主线回放', 'route=gold')}${link('远征回放', 'route=side')}${link('逻辑灰盒', 'view=gray')}</div>`
const field = (numbers, markers = [], sync = [], step = 1, unit = 'm') => {
  const H = 230,
    W = 1072,
    left = 52,
    right = W - 28,
    top = 17,
    bottom = H - 36
  const lo = Math.floor(Math.min(...numbers) * 2) / 2,
    hi = Math.ceil(Math.max(...numbers) * 2) / 2 + 0.001
  const x = (i) => left + ((right - left) * i) / Math.max(1, numbers.length - 1),
    y = (v) => bottom - ((v - lo) * (bottom - top)) / (hi - lo)
  let s = `<div class="widechart"><svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="采样曲线">`
  for (let j = 0; j < 5; j++) {
    const v = lo + ((hi - lo) * j) / 4
    s += `<path stroke="#c6d4ce" d="M${left} ${y(v)}H${right}"/><text text-anchor="end" x="40" y="${y(v) + 4}" font-size="13">${n(v, 2)}</text>`
  }
  for (let j = 0; j <= 8; j++) {
    const i = Math.round(((numbers.length - 1) * j) / 8)
    s += `<text text-anchor="middle" x="${x(i)}" y="${H - 10}" font-size="13">${n(i * step, 1)} ${unit}</text>`
  }
  const curve = numbers.map((v, i) => (i ? 'L' : 'M') + x(i) + ',' + y(v)).join(' ')
  s += `<path d="${curve}L${right},${bottom}H${left}Z" fill="#228873" opacity=".11"/><path d="${curve}" fill="none" stroke="#186e60" stroke-linejoin="round" stroke-width="2.1"/>`
  for (let i of markers)
    s += `<circle cx="${x(i)}" cy="${y(numbers[i])}" r="4" fill="#ae7235"><title>${n(i * step)} ${unit}</title></circle>`
  for (let q of sync)
    s += `<path stroke="#bc492e" stroke-width="2" stroke-dasharray="5 3" d="M${x(q.i)} ${top}V${bottom}"><title>第 ${q.step} 步 · 框景 ${q.framing}</title></path>`
  return s + '</svg></div>'
}
function atlas() {
  const axes = Object.keys(m.Q)
  let tour = a.replay.events
    .filter((e) => actionName[e.id])
    .map((e) => actionName[e.id])
    .join('　→　')
  let counts = a.loops.layers
  return `<div class="lead"><div>${head(titleCase(ci).slice(0, 1) + ' &nbsp;/&nbsp; ' + c.en, c.name, c.motif + '　·　' + g.nx + ' × ' + g.nz + ' 非均匀柱网　·　' + code(c.id))}<p>${rule[g.protocol]}${counts.dual.length ? '途中会两次经过同一处楼梯，一次在梯下，一次在坡上。' : '沿途可从屋内绕回刚刚走过的楼板上方。'}</p><h4>${tour}</h4>${directions()}</div>${frame('case' + ci + '-home', '浏览器实机全景　/　点击实机画面放大')}</div>
 ${stats([
   ['行走区', m.zones],
   ['拓扑边', m.edges],
   ['主干长度', n(a.pace.meters, 1) + ' m'],
   ['主干输入', n(a.replay.seconds, 1) + ' s'],
   ['屋面复用', counts.roof.length + ' 处'],
   ['有效回环', a.loops.effective],
 ])}
 <aside><b>先走一回，再看图纸</b><p>在试玩页点「开始探索」。用 WASD 移动，鼠标环视，Shift 奔跑，空格跳跃或抓沿，E 操作，M 看手记，Q 切换下一段提示，F 点灯，G 看灰盒，P 暂停。下面的图纸会揭示路线。</p></aside>
 ${section('分层平面图', sheet('plan'), '01　/　PLAN')}
 ${section('垂直剖面', sheet('section'), '02　/　SECTION')}
 ${section(
   '从硬约束到质量排序',
   `<div class="pair"><div>${stats([
     ['C0 违约度', m.Vhard],
     ['C1 总罚分', m.penalty],
     ['C2 几何平均', n(m.quality, 4)],
   ])}<p>C0 决定可行池归属。三关导出前还要求 C1 归零且可读性合格。Q 为三个分数乘积的立方根，C3 的四维行为特征只决定归档位置。</p></div><div class="bars">${axes.map((k, i) => bar(['框景', '节奏', '回环'][i], m.Q[k])).join('')}<span class="note">各分数为引擎的结构代理值，未做真人趣味性标定。</span></div></div>
 ${table(
   ['工艺检查', '计算值', '零罚区间', '罚分'],
   Object.entries(config.c1)
     .map(([k, range], i) => [
       ['窗墙比', '房间长宽比', '相邻高度变差', '在途任务数', '边界明度比', '相对显著性', '相机臂回缩率'][i],
       k === 'load' ? interval([Math.min(...a.load.main), Math.max(...a.load.main)]) : num(m.raw[k], 5),
       interval(range),
       m.C1[k],
     ])
     .concat([['悬空门户', m.C1.DANGLING, 0, m.C1.DANGLING]]),
 )}
 <p class="note">认知负荷按主力区间内的每个点计算。其他项为各自的统计量。相机臂回缩为第三人称探针测试，实际游玩采用第一人称。</p>`,
   '03　/　GATES',
 )}
 ${section(
   '三关对照',
   `<p>选择表中关名，可切换到对应的图纸与核验记录。</p>${table(
     ['案例', '形态', '区域 / 边', 'Q 框景', 'Q 节奏', 'Q 回环', '展开图软锁', '主干距离'],
     cards.map((t, i) => {
       const j = t.a.metrics
       return [
         `<a href="#map/${i + 1}">${t.name}</a>`,
         t.motif,
         j.zones + ' / ' + j.edges,
         ...Object.values(j.Q).map((q) => num(q, 4)),
         t.a.explicit.locks,
         n(t.a.pace.meters, 1) + ' m',
       ]
     }),
   )}
 <p class="note">世界签名 ${code(m.worldHash)}　拓扑签名 ${code(m.shape)}　压缩区域 ${a.benchmark.n} / ${config.sampling.reachLimit}</p>`,
   '04　/　COMPARISON',
 )}
 ${section(
   '复核原始证据',
   `<p>哈希可用于核对文件是否与本页对应。单独分享报告时仍可看图、切换案例并查看各项统计。打开试玩与原始文件需要保留相对目录。</p>${evidence('sha256.txt', '本关 SHA-256 校验单 ↗')}${more(
     '查看本关 ' + c.files.length + ' 份文件',
     table(
       ['文件', 'SHA-256'],
       c.files.map((t) => [evidence(t.name), code(t.digest)]),
     ),
   )}`,
   '05　/　FILES',
 )}`
}

function mdTime(ticks) {
  const s = Math.floor(ticks / config.physics.hz)
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0')
}
function cueLinks(name) {
  const all = c.bookmarks[name]
  const chip = (q) => link(mdTime(q.tick) + '　' + q.name, 'route=' + name + '&amp;tick=' + q.tick)
  return `<div class="links">${all.map(chip).join('')}</div>`
}
function returnExperiment() {
  const { before, after: q } = a.shortcut
  const test = c.bookmarks.physical
  const when = c.bookmarks.side.find((v) => v.source === 'begin:latch')
  return section(
    '这扇门值得打开吗',
    `<p>原布局的门栓 ${code(before?.id || '—')} 使 ${before?.counter.improved ?? 0} 组目标间的行程受益。生成器重选墙面、锁定原来的主干门序，并再次做度量搜索。最终门栓为 ${code(q.latch)}，受益行程变为 ${q.affected} / ${q.trips}。</p>
 <aside><b>${q.fromCheckpoint ? '由检查点出发' : '同一对服务点'}　·　${q.from} → ${q.to}</b><p>图上预计节省 ${n(q.estimate, 2)} 秒。90 Hz 控制器从相同位置和状态实走两次，允许使用捷径时缩短 ${n(q.seconds, 2)} 秒。</p>
 ${when ? link('回看正常探索中开门的过程', 'route=side&amp;tick=' + when.tick, '') : ''}</aside>
 ${table(
   ['试验', '路径段', '实际输入帧', '时间 / s', '终点偏差 / cm'],
   [
     ['允许走捷径', q.direct],
     ['规划时禁用捷径', q.detour],
   ].map(([k, r]) => [k, r.path.length, n(r.ticks), n(r.seconds, 3), num(r.error * 100, 2)]),
 )}
 ${more('对照两条实际路径', `<p>允许　${q.direct.path.map(code).join(' → ')}</p><p>禁用　${q.detour.path.map(code).join(' → ')}</p>`)}
 <h4>再把门关上，用相同的两份输入重新走一遍</h4>
 <p>仅切换门栓位。捷径轨迹在第 ${test.blocked.first.tick} 帧被门板 ${code(test.body)} 挡住，继续播放后离目标还有 ${n(test.blocked.error, 2)} 米。绕行轨迹共 ${n(test.bypass.ticks)} 帧，开关门前后最大位置差为 ${n(test.bypass.maxSeparation, 3)} 米。${evidence('cues.json', '碰撞复核 ↗')}</p>
 <p class="note">局部对照固定在低潮、吊桥已放下的状态，先在门开时比较两条路线，再关门重放。计时不含首次开门。正式远征另从出生点完成操作。${evidence('rejoin.json', '对照输入 ↗')}　${open('../archive/return-gates.json', '门栓选址与双池快照 ↗')}</p>`,
  )
}
function overUnder() {
  const s = c.stack
  if (!s) return ''
  const pair = s.positions
  return section(
    '同一段楼梯的两次经过',
    `<p>沿${s.route === 'gold' ? '推荐路线' : '全机关远征'}的实机输入，在 ${code(s.core)} 梯段的下穿中点附近寻找两次经过的脚底位置。两次水平相距 ${n(s.horizontal * 100, 2)} 厘米，高差 ${n(s.rise, 3)} 米。下方实际净空 ${n(s.clearance, 3)} 米。</p>
  <div class="between"><b>${c.name}　·　楼梯与下层通道</b><button id="stairSwitch" aria-pressed="false">两幅切换至灰盒</button></div>
  <div class="pair stairviews">${pair
    .map((v, i) => {
      const p = v.position
      return `<div>${thumb(v.images[0].file, (i ? '登梯' : '下穿') + '　·　第 ' + n(v.tick) + ' 帧　·　' + mdTime(v.tick))}
      <div class="between note"><span>脚底　${[p.x, p.y, p.z].map((d) => n(d, 3)).join(' / ')} m</span>${open('../dist/index.html' + v.href.replaceAll('&', '&amp;'), '进入这一帧 ↗')}</div>
    </div>`
    })
    .join('')}</div>
  <p class="note">左右两帧朝向不同。每一帧的材质版与灰盒版共用相机位置、方向和时间，脚底坐标依次是 X、Y、Z。${open('crossing.json', '核对坐标与图像摘要 ↗')}</p>`,
  )
}
function setupOverUnder() {
  const b = $('#stairSwitch')
  if (!b) return
  b.onclick = () => {
    const gray = b.getAttribute('aria-pressed') !== 'true'
    b.setAttribute('aria-pressed', String(gray))
    b.textContent = gray ? '两幅恢复建筑材质' : '两幅切换至灰盒'
    document.querySelectorAll('.stairviews img').forEach((el, i) => {
      el.src = images[c.stack.positions[i].images[+gray].file]
    })
  }
}
function journey() {
  const { pace: p, load, loops: L, extended: X } = a
  const best = L.cycles
    .filter((q) => q.counter.best && q.coverage > 0)
    .sort((x, y) => y.counter.best.saved - x.counter.best.saved)[0]
  const save = best?.counter.best
  const returnModes = {
    alternate: '另路返回',
    forward: '前行',
    reverse: '折返',
    latch: '捷径',
    shortcut: '捷径',
    optional: '可选',
    loop: '回环',
  }
  const td = (v) => (v < 0 ? '—' : v)
  const record = (r, title) => [
    title,
    n(r.seconds, 2) + ' s',
    n(r.ticks),
    r.deaths,
    r.echoes.toString(2).split('1').length - 1,
    r.finished ? '到达' : '未到达',
    code(r.inputHash),
  ]
  return `${head('02　/　EXPEDITION', c.name + ' · 探索节奏', '主干由写在基因里的门序列决定。下图中的一步是一次跨区，时间来自 90 Hz 控制器执行的输入。')}
 ${directions()}
 ${stats([
   ['主干步数', c.route.length],
   ['主力段负荷合规', pct(load.inBand)],
   ['探索事件', load.events.length],
   ['转角同步展开', p.sync.length],
   ['显著峰 / 百米', n(p.per100)],
   ['−ρ(' + n(p.h * p.lag) + ' m)', num(p.negativeRho, 4)],
 ])}
 ${section(
   '跳至实际输入时刻',
   `<p>选取事件，离线试玩会从起点重放至动作开始前并暂停。按空格继续，也可以在回放左上角切换事件。</p><h4>主干</h4>${cueLinks('gold')}${more('远征 · ' + c.bookmarks.side.length + ' 个事件', cueLinks('side'))}`,
 )}
 ${overUnder()}
 ${section(
   '看见、进入、解决、回接',
   `<p>首次看见线索或踏入分支时取较早一步作为起点。任务完成当步退出活跃集。主力段从第 ${load.interval[0]} 步起，至第 ${load.interval[1]} 步之前。未解的可选任务一直计入负荷。</p>${sheet('events')}
 ${more(
   '展开逐项事件与回程约定',
   table(
     ['事件', '入口', '预告', '障碍', '取得', '回接', '回程策略', '初见', '进入', '解决', '回接步'],
     load.events.map((e) => [
       e.name,
       e.entry,
       e.tease,
       e.obstacle,
       e.acquire,
       e.rejoin,
       returnModes[e.returnPolicy] ?? e.returnPolicy,
       td(e.seen),
       td(e.entryStep),
       td(e.resolve),
       td(e.rejoinStep),
     ]),
   ),
 )}
 ${more(
   '逐步复核主干、钥匙掩码与水位',
   table(
     ['步', '起点', '终点', '过渡类型', '门编号', 'KeyMask', '水位', '估时 / s'],
     c.route.map((r, i) => [i, r.from, r.to, r.kind, code(r.id), r.mask, r.tide ? '高' : '低', n(r.cost)]),
   ),
 )}`,
 )}
 ${section(
   '由窄入阔',
   `<p>沿轨迹每 ${p.h} 米取样。以 3–4–5 距离变换估计身边余量，以三维积分图求自由体积。开阔度 O = ln(1 + 余量 / 直径) + ln(1 + 自由体积 / 25)。曲线越高，周围空间越宽。</p>
 ${field(
   p.samples.map((x) => x.o),
   p.peaks,
   p.sync,
   p.h,
 )}
 <p class="note">金点表示显著峰，共 ${p.peaks.length} 个。红色虚线表示连续收束后，过门开阔度增加且框景分达到阈值。负自相关得分为 ${num(p.negativeRho, 4)}，${p.negativeRho > 0 ? '此间隔显示交替趋势。' : '该间隔仍以同向变化为主，局部的豁然开朗没有形成稳定交替。'}</p>
 ${
   p.sync.length
     ? table(
         ['主干步', '近似里程 / m', '开阔度增量', '框景', '复核'],
         p.sync.map((t) => {
           let k = a.frames.findIndex((q) => q.index === t.step && !q.branch)
           return [
             t.step,
             n(t.i * p.h),
             t.change,
             t.framing,
             k < 0 ? '—' : `<a href="#vision/${ci + 1}/${k}">看此门点 ↗</a>`,
           ]
         }),
       )
     : ''
 }`,
 )}
 ${returnExperiment()}
 ${section(
   '绕路能节省多少时间',
   `<p>用同一组服务点，在已排水、门桥已通的图上分别计算保留和移除每条边后的最短旅行时间。完全断路单独计数。有效回环至少覆盖一个主干段，且有一次行程可节省超过一秒。</p>
 ${save ? `<aside><b>移除 ${code(best.id)} 后</b><p>从 ${save.from} 到 ${save.to}，最短行程从 ${n(save.direct)} 秒增加到 ${n(save.blocked)} 秒。这个通路在该行程可省 ${n(save.saved)} 秒，在 ${best.counter.trips} 组旅行对中有 ${best.counter.improved} 组受益。</p></aside>` : ''}
 ${
   L.excursions.length
     ? table(
         ['实际回接点', '去程 / 折返点 / 回接', '走廊不重合', '新视角', '枢纽度', '嵌套深度'],
         L.excursions.map((q) => [
           q.id,
           [q.a, q.pivot, q.b].join(' / '),
           pct(q.nonOverlap),
           pct(q.fresh),
           q.hub,
           q.depth,
         ]),
       )
     : ''
 }
 <p class="note">同一走廊反向穿越仍计作重复。回接段和候选回环来自两类统计，前者只跟踪这次主干实际折返的区间。</p>
 ${more(
   '全部 ' + L.cycles.length + ' 条候选边的反事实实验',
   table(
     ['边', '类型', '覆盖', '受益行程', '断路', '最大节省 / s', '平均节省 / s'],
     L.cycles.map((t) => [
       code(t.id),
       t.kind,
       t.coverage,
       t.counter.improved + ' / ' + t.counter.trips,
       t.counter.cut,
       num(t.counter.best?.saved),
       num(t.counter.mean),
     ]),
   ),
 )}`,
 )}
 ${section(
   '楼梯上下与室内屋面的复用',
   `<div class="pair"><div><h4>共享同一水平投影的上下层</h4>${
     L.layers.dual.length
       ? table(
           ['梯段', '梯下步', '坡上步', '净空 / m'],
           L.layers.dual.map((z) => [z.id, z.lower, z.upper, num(z.clear)]),
         )
       : '<p>这条主干未重走同一梯段的上下空间。远征覆盖额外的梯下通道。</p>'
   }</div>
 <div><h4>先后经过的房间与退台</h4>${table(
   ['柱号', '下层', '屋面', '面积 / m²'],
   L.layers.roof.map((z) => [z.c, z.lower, z.upper, num(z.area)]),
 )}</div></div>`,
 )}
 ${section(
   '逐帧回放',
   `<p>远征专门让角色走过可选内容并经历一次溺水和重生。它用于检验失败后的恢复。主干和备选路线独立验证无死亡通关。</p>
 ${table(['路线', '时长', '输入帧数', '死亡', '回声', '终点', '输入签名'], [record(a.replay, '主干'), ...a.alternatives.map((t) => record(t.summary, t.name)), record(X, '远征')])}
 <p class="note">远征复核项按先后顺序排列</p><p>${a.checks.map(code).join('　→　')}</p>
 <div class="links">${evidence('replay.json', '主干输入')}　${evidence('alternatives.json', '备选输入')}　${evidence('expedition.json', '远征输入')}</div>`,
 )}`
}

function switches() {
  const label = {
    checkpoint: '激活检查点',
    latch: '开闩',
    pump: '水泵',
    seal: '取得印信',
    bridge: '放桥',
    death: '落水',
    respawn: '重生',
    call: '异层呼梯',
    ELEVATOR: '乘梯',
    beacon: '点灯',
  }
  const rows = c.bookmarks.events.filter((e) => label[e.id])
  const delta = (f, g) => [
    f.mask + ' / ' + f.tide + ' / ' + f.lift + ' / ' + Number(f.cp),
    g.mask + ' / ' + g.tide + ' / ' + g.lift + ' / ' + Number(g.cp),
  ]
  return section(
    '操作前后的通行变化',
    `<p>重新执行远征输入，在实际事件帧读取状态。四个数字按顺序为钥匙掩码、潮位、梯厢所在层、检查点。新增与关闭按拓扑边 ID 比较。双端呼梯已经编译为全时可用的接口，梯厢位置变化不会改变可用边数。</p>
 ${table(
   ['定位', '事件', '操作前', '操作后', '新增', '关闭'],
   rows.map((e) => [
     link(mdTime(e.tick), 'route=side&amp;tick=' + Math.max(0, e.tick - 3 * config.physics.hz), ''),
     label[e.id],
     ...delta(e.from, e.to),
     e.opened.length,
     e.closed.length,
   ]),
 )}
 <p class="note">${evidence('cues.json', '查看每个事件的坐标和变化边 ID ↗')}</p>`,
  )
}
function hintCheck() {
  const q = c.bookmarks.guide
  const groups = archive.guide
  return section(
    '偏离主线后，指路会不会绕圈',
    `<p>对每个可达组合，在区域中心读取实际指路器的下一个路点。逐步跟随它给出的第一段或机关操作，直到点亮引航火。任何无目标、不可执行的操作、原地循环或多点循环都判失败。升降梯沿用双端接口，检查点位用于枚举，统计时合并同区域、同钥匙、同潮位的等价提示。</p>
  ${table(
    ['范围', '组合数', '能完成', '卡住', '区域误判', '最长步数'],
    [
      [c.name, q],
      ['主样本', groups.main],
      ['留出样本', groups.holdout],
    ].map(([name, t]) => [name, n(t.states), n(t.wins), n(t.stuck), n(t.mislocated), n(t.max ?? t.longest)]),
  )}
  <p class="note">本关从起点按提示需要 ${n(q.start)} 次区域移动或操作。提示按当前状态寻找可执行路径，主干编排另见「探索节奏」。本项检验离散决策，不包含区域内任意站位与视角。${open('../archive/guidance.json', '逐种子结果 ↗')}</p>
  ${more(
    '展开本关最长的提示序列',
    table(
      ['步', '区域', '钥匙', '潮位', '动作或通路'],
      q.trace.map((t, i) => {
        const [zone, mask, tide] = t.from.split(/\/(?=\d+\/\d+$)|\/(?=\d+$)/)
        return [i + 1, code(zone), mask, +tide ? '涨潮' : '退潮', code(t.action)]
      }),
    ),
  )}
  `,
  )
}
function proof() {
  const {
    boundary: d,
    bearing: t,
    guard: q,
    benchmark: b,
    cores: u,
    explicit: e,
    independent: r,
    negative: f,
    negativeIndependent: neg,
    state: s,
    audit: { shape: v },
  } = a
  const rows = [
    ['压缩图', s],
    ['显式枚举', e],
    ['独立不动点', r],
    ['注入故障', f],
    ['故障复算', neg],
  ]
  const row = (name, st) => [
    name,
    n(st.R),
    n(st.W),
    n(st.R - st.W),
    n(st.withoutDeath),
    n(st.arcs),
    n(st.resetEdges),
  ]
  return `${head('03　/　CERTIFICATES', c.name + ' · 物理与机关', '这里列出三类证据。第一类检查实体、支撑与穿行，第二类穷举离散状态，第三类用真实按键重放。各自的适用范围不同。')}
 ${stats([
   ['硬约束违约度', m.Vhard],
   ['输入移动见证', n(a.motionCount)],
   ['显式可达状态', n(e.R)],
   ['软锁状态', e.locks],
   ['仅靠死亡可解', e.needsDeath],
   ['不可达区域', e.inaccessible.length],
 ])}
 <div class="links">${link('看逻辑灰盒', 'view=gray')}${link('看失效反例', 'view=fault')}${evidence('validation.json', '完整验收 JSON ↗')}</div>
 ${section(
   '几何与通行边界',
   `<div class="pair"><div>${table(
     ['核验项', '记录'],
     [
       ['基础支撑连通', t.supported + ' / ' + t.total + ' 个实体'],
       ['根节点 / 对侧锚点', t.roots + ' / ' + t.anchors.length],
       ['逻辑面 / 可见可走面', v.logical + ' / ' + v.visual],
       ['缺失 / 多余 / 翻转 / 重复', [v.missing, v.extra, v.flipped, v.duplicates].join(' / ')],
       ['变形后面积误差', num(v.warpedAreaError, 7)],
       ['边中点最大偏差', n(v.maxEdgeMidpointError * 1000, 4) + ' mm'],
       ['抽取边界 / 封闭', d.audited + ' / ' + d.closed],
       ['实测可穿越 / 已登记', d.measured + ' / ' + d.found],
       ['坠落井阻挡 / 采样', sumBy(a.wells, 'obstructed') + ' / ' + sumBy(a.wells, 'samples')],
     ],
   )}</div>
 <div>${table(
   ['动作类型', '双向分别计数的输入见证'],
   Object.entries(c.motions).map(([k, v]) => [code(k), v]),
 )}
 <p class="note">支撑检验按接触关系追溯到基础。可走面的对应在 L0 与 L1 三角化之前、之后分别核验。井口上方按每个缺口九个位置取样。${evidence('motions.json', '逐动作输入 ↗')}</p></div></div>
 <p>逻辑空间以 ${config.physics.half} 米为半层，板厚 ${config.physics.thick} 米。柱列内保留实体、空隙、预留和水带。支撑检验用于判断意外悬空，不推算真实建筑承载力。</p>`,
 )}
 ${section(
   '楼梯开口与下穿',
   `<p>前置 ${g.cores.filter((x) => x.type !== 'LIFT').length} 个交通核，另有 ${g.cores.filter((x) => x.type === 'LIFT').length} 个升降梯。检查 ${u.reservations} 处预留。按可用总高 Δz 和坡度 p 求 x₀ = (Δz − 板厚 − 净高) / p，井口、下穿区间裁切至各段局部坐标。折返梯两跑共用总井口，分段列示。</p>
 ${table(
   ['交通核', '水平投影 / m', '坡度', 'x₀ / m', '上层开口 / m', '下方余量区 / m', '最小净高 / m'],
   u.checks.map((k) => [
     code(k.name),
     n(k.run, 3),
     k.pitch,
     k.x0,
     interval(k.cut),
     interval(k.free),
     k.minimum,
   ]),
 )}
 <p class="note">直跑梯与外挂梯的可用段满足 ${config.physics.corridor} 米通道宽度才登记独立梯下节点。零长度区间不开放。${link('查看远征穿行', 'route=side', '')}</p>`,
 )}
 ${section(
   '跳跃阈值与破形',
   `<p>半层攀爬与自由起跳分开计算。脚底最大抬升为 ${q.maxBoot} 米，带可握边缘的攀爬上限为 ${config.physics.mantle} 米。稳定跨距和封闭跨距分别取能力上限的 ${config.physics.stable} 和 ${config.physics.blocked} 倍。斜桥端点、女儿墙和落脚处按实测边界检查。</p>
 ${stats([
   ['判定项', q.tests.length],
   ['越界', q.errors.length],
   ['跳距上限', q.maxJump + ' m'],
   ['det J', q.warp.det],
   ['局部最小伸缩', n(q.warp.stretch[0], 4)],
   ['局部最大伸缩', n(q.warp.stretch[1], 4)],
 ])}
 ${
   q.projections.length
     ? table(
         ['缺口', '原始净距 / m', '可用区间 / m', '编译净距 / m', '修正量 / m'],
         q.projections.map((e) => [code(e.id), e.requested, interval(e.slack), e.width, e.displacement]),
       )
     : ''
 }
 ${more(
   '逐项阈值与边界裕量',
   table(
     ['对象', '类型', '量值', '能力界限', '比值', '结论'],
     q.tests.map((t) => [
       code(t.id),
       t.kind,
       num(t.value, 4),
       num(t.limit, 4),
       num(t.r, 4),
       t.legal ? '通过' : '越界',
     ]),
   ),
 )}`,
 )}
 ${switches()}
 ${section(
   '动态状态的两次独立核验',
   `<p>R 从起点正向扩展。W 在已到达状态形成的子图中，从终点沿反向边回溯。R ∖ W 是无法通关的状态。显式图保留门闩、升降梯和检查点，由另一套字符串状态编码与不动点算法复算。下表末两行只属于故障副本。</p>
 ${table(
   ['算法', '|R|', '|W|', '|R ∖ W|', '无需死亡可胜', '状态边', '含重置的边数'],
   rows.map(([label, x]) => row(label, x)),
 )}
 <div class="pair"><div><h4>A　单向开启的捷径</h4><p>乐观可达 ${s.A.reachPlus}，保守可回达 ${s.A.coReachMinus}。逐状态子集检验${s.A.certificate ? '通过，可消去捷径位' : '未通过，按位枚举'}。</p>
 <h4>B　必须操作的永久机关</h4><p>实达钥匙掩码为 ${s.B.mask.join('、')}。绕过必经机关抵达终点的情况有 ${s.B.bypass} 个。</p></div>
 <div><h4>C　局部可逆簇</h4><p>${s.C.map((q) => q.ids.join(' / ') + '　' + q.states + ' 个状态，' + (q.safe ? '均可退出' : '有内部陷阱') + '，接口' + (q.uniform ? '一致' : '需要展开')).join('。')}</p>
 <h4>D　全局潮位</h4><p>${s.D.groups} 组、${s.D.states} 个状态，覆盖 ${s.D.wetCells} 个区块。检查点${s.D.cpSafe ? '位于安全区' : '可能被淹没'}。CIT 水带在切换前预计算。</p></div></div>
 ${more(
   '水带与机关回读',
   table(
     ['水带柱号', '垂向区间 / m', '两态通行位'],
     a.bands.map((q) => [q.c, interval(q.y), q.mask.join(' / ')]),
   ) +
     table(
       ['操作点', '可直视', '可追踪导管', '管线长度 / m', '末端误差 / m', '判定'],
       a.readback.map((x) => [
         x.id,
         x.direct ? '是' : '否',
         x.line ? '是' : '否',
         num(x.conduitMetres),
         num(x.endpointError, 4),
         x.ok ? '通过' : '失败',
       ]),
     ),
 )}
 <aside class="fault"><b class="warning">反例实测　·　点亮检查点后停用海床印</b><p>仅在验证器的故障副本中加入这个条件，共找到 ${n(f.locks)} 个可达但无法通关的状态。独立复算得到 ${n(neg.R - neg.W)} 个。下表给出一条从起点进入故障状态的实际边序列。</p>${link('在空间审计中定位', 'view=fault', '')}</aside>
 ${table(
   ['步', '动作或门', '区域', 'KeyMask', '潮位', '检查点', '升降梯'],
   f.counterexample.map((q, i) => [i, code(q.action), q.zones.join(' / '), q.k, q.t, q.cp, q.lift]),
 )}`,
 )}
 ${hintCheck()}
 ${section(
   '性能边界',
   `<p>以八个 64 位字表示一组区域，在固定机关状态下预热 ${b.warmup} 次，轮换起点计时 ${b.N} 次。逐起点与普通搜索对照，结果${b.equivalent ? '一致' : '有差异'}。完整乘积图另外计时。</p>
 ${stats([
   ['区域缩点', b.uncompressed + ' → ' + b.n],
   ['单次中位数', n(b.p50ms * 1000, 2) + ' μs'],
   ['单次 P95', n(b.p95ms * 1000, 2) + ' μs'],
   ['压缩状态图', n(s.ms, 2) + ' ms'],
   ['显式状态图', n(e.ms, 2) + ' ms'],
 ])}
 <p class="note">${b.cpu}　·　Node ${b.node}。无软锁证书覆盖建模区域、允许的机关和失败重置，不穷举连续空间中任意玩家的所有输入组合。投影误差、动作逐边测试及实机回放提供补充证据。</p>`,
 )}`
}

function vision(selected) {
  const A = a.audit,
    poses = a.frames
  let pos = Number.isInteger(selected) && poses[selected] ? selected : A.worst
  return `${head('04　/　FRUSTUM', c.name + ' · 门点审计', '在主干门户和分支入口按平滑行进方向取景，俯仰限制在 −20° 到 +15°。初始显示明度对比最小的视点。下方图块来自逻辑几何光栅化。')}
 ${stats([
   ['强制门点', poses.length],
   ['微视锥射线', n(45 * poses.length)],
   ['边界像素对', n(sumBy(A.after, 'checks'))],
   ['最低明度比', num(A.contrast, 4)],
   ['最大相对显著性', num(A.salience, 4)],
   ['调光轮次', A.repairs.length],
 ])}
 <div class="panel"><div class="between"><label for="doors"><b>采样门点</b></label><div class="links"><button id="prevdoor" aria-label="前一个门点">←</button><select id="doors">${poses.map((f, i) => `<option value="${i}" ${pos === i ? 'selected' : ''}>${i + 1} · ${f.branch ? '支线' : '主线'} ${f.index}　${f.edge}</option>`).join('')}</select><button id="nextdoor" aria-label="后一个门点">→</button></div>
 <button id="weakest">最低对比点</button></div><div class="slider"><label for="doorpos">沿序列查看</label><input type="range" id="doorpos" min="0" max="${poses.length - 1}" value="${pos}"></div></div>
 <div id="readings">${doorDetails(pos)}</div>
 ${section(
   '全门点复核',
   `<p>显著性由边缘变化、代表性峰值与可见面积计算。测量针对可见表面的材料代理和遮挡关系。实际屏幕还受天空、湿面、曝光和显示器影响。</p>
 ${table(
   ['门点', '位置', '俯仰角', '框景分', '边界比较数', '最低明度比', '相对显著性', '失败数'],
   poses.map((f, i) => [
     `<a href="#vision/${ci + 1}/${i}">${i + 1} · ${f.edge}</a>`,
     f.branch ? '支线' : '主线',
     n(f.pitch, 1) + '°',
     f.score,
     A.after[i].checks,
     A.after[i].low,
     A.after[i].ratio,
     A.after[i].fail,
   ]),
 )}
 <div class="links">${evidence('raster.json', '完整深度、亮度、材质与可走掩码 ↗')}　${evidence('world.json', '查 L0 物体编号 ↗')}</div>`,
 )}`
}
function doorDetails(i) {
  const f = a.frames[i],
    buffers = c.raster[i],
    b = a.audit.before[i],
    t = a.audit.after[i]
  const rgba = f.depths
    .map((d, j) => {
      const isCenter = Math.abs((j % 9) - 4) <= 1 && Math.abs(Math.floor(j / 9) - 2) <= 1
      const v = clip(Math.log1p(d) / Math.log1p(config.sampling.maxRay), 0, 1)
      const color = [26 + 208 * v, 65 + 168 * v, 72 + 140 * v].map(Math.round)
      return `<div class="${isCenter ? 'focus' : ''}" style="background:rgb(${color.join(',')});color:${v > 0.47 ? '#102e34' : 'white'}" title="光线 ${j + 1}　·　实体 ${f.hits[j]}">${f.hits[j] < 0 ? '∞' : n(d, 1)}</div>`
    })
    .join('')
  const l = (x) => (x.length ? x.map((q) => actionName[q] || q).join('、') : '—')
  return `<div class="between"><h3>${f.from}　→　${f.to}</h3>${link('打开该门点视角', 'door=' + i)}</div>
 <div class="split"><div><div class="rays">${rgba}</div><p class="note">9 × 5 射线深度，单位为米。标框内是中心九点，最外圈为边框。∞ 表示在 ${config.sampling.maxRay} 米范围内未命中，均值计算取上限。</p></div>
 <div>${table(
   ['视锥采样', '实测'],
   [
     ['主干索引 / 俯仰', f.index + ' / ' + n(f.pitch, 1) + '°'],
     ['中心 / 边框均深', n(f.central) + ' / ' + n(f.border) + ' m'],
     ['深度差分', num(f.delta, 3) + ' m'],
     ['阶段奖励因子', f.stage],
     ['中心目标', l(f.centerIds)],
     ['相机臂回缩', pct(f.retract)],
     ['框景分', num(f.score, 4)],
   ],
 )}</div></div>
 <p>可见目标　${l(f.seen)}<br>跨层或跨域曝光　${l(f.across)}</p>
 ${section(
   '64 × 64 可供性缓冲',
   `<div class="bgrid">${[
     ['before', '初始明度'],
     ['after', '最终明度'],
     ['depth', '深度 · 近亮远暗'],
     ['walk', '可走面 · 赭色'],
   ]
     .map(
       ([k, desc]) =>
         `<figure><img data-full role="button" tabindex="0" alt="${desc}" src="${buffers[k]}"><figcaption>${desc}</figcaption></figure>`,
     )
     .join('')}</div>
 ${table(
   ['处理阶段', '可走像素', '不可走像素', '边界比较', '最暗边界 ≥ 1.8', '非可走 / 可走 ≤ 0.8', '结论'],
   [b, t].map((q, j) => [
     j ? '最终' : '初始',
     q.walkPix,
     q.nonPix,
     q.checks,
     q.low,
     q.ratio,
     q.pass ? '通过' : '未通过',
   ]),
 )}
 <p class="note">统计在原始浮点数据上完成，缩略图仅用于定位。${a.audit.repairs.length ? '自动降低非可走面显著性并调整地面明度，再逐视点复算。' : '初始结果已达标，保留原有材料。'}掩码着色仅用于审计。</p>`,
 )}`
}
function setupVision() {
  const select = $('#doors'),
    r = $('#doorpos')
  function set(i) {
    i = (i + a.frames.length) % a.frames.length
    r.value = select.value = String(i)
    history.replaceState(null, '', '#vision/' + (ci + 1) + '/' + i)
    $('#readings').innerHTML = doorDetails(i)
  }
  r.oninput = () => set(+r.value)
  select.onchange = () => set(+select.value)
  $('#prevdoor').onclick = () => set(+select.value - 1)
  $('#nextdoor').onclick = () => set(+select.value + 1)
  $('#weakest').onclick = () => set(a.audit.worst)
}

const motifNames = { twins: '双塔夹谷', bowl: '环形盆地', steps: '梯田山城', citadel: '单峰卫城' }
const abbreviate = (s) => ({ fuse: '印开桥', relay: '桥后取印', pressure: '双条件放桥' })[s] ?? s
const stableSet = (x, i) =>
  i < survey.total && x.trial && x.rhythm.negativeRho > 0 && x.rawJump > 0 && x.side.ok
function controlledPanel() {
  const { summary: s, example: e } = archive.contrastStudy
  if (!e) return ''
  const [nx, nz, motif, pattern, protocol, ...actions] = e.key.split('/')
  const order = actions.map((v, i) => i + 1 + ' ' + actionName[v]).join('　→　')
  const opts = e.options.map((q, i) => `<option value="${i}">${q.seed}</option>`).join('')
  return section(
    '初始条件相同时，路线还能差多少',
    `<p>固定柱网尺寸、母题、通路组织、机关规则和主线事件次序。主样本中有 ${n(s.inGroups)} 关能与另一关配对，共 ${s.repeatedGroups} 组。每一步记录分岔度、空间类型、动作和升降方向，逐对计算归一化编辑距离。零表示编码相同。</p>
  ${stats([
    ['同条件配对', n(s.controlledPairs)],
    ['距离 P05', s.p05MedianP95[0]],
    ['距离中位数', s.p05MedianP95[1]],
    ['距离 P95', s.p05MedianP95[2]],
    ['压缩序列重复的配对', s.equalWalks],
  ])}
  <div class="panel controlled">
  <div class="between"><h4>${nx} × ${nz}　${motifNames[motif]}　·　${pattern}　·　${abbreviate(protocol)}</h4><div class="links"><button id="similar">最接近的一对</button><button id="distant">差别最大的一对</button></div></div>
  <p>在工艺达标样本最多的组内选两关。并列取最先出现的一组。当前可选 ${e.options.length} 关，事件顺序为 ${order}。</p>
  <div class="pair">${['A', 'B'].map((k) => `<div><label>${k}　<select id="opt${k}" aria-label="对照种子 ${k}">${opts}</select></label><div id="trace${k}"></div></div>`).join('')}</div>
  <div id="distanceRead" aria-live="polite"></div>
  <p class="note">左图是俯视投影，底色表示地块最高标高，深色较高。青线为地面与上层，赭色虚线为地下。右图横轴是沿途距离，纵轴是标高。两关使用相同比例。圆点序号对应任务顺序。</p></div>
  <p>保留所有主样本时，${n(s.allPairs)} 对中有 ${n(s.repeats)} 对的压缩动作与空间序列指纹相同。留出集中有 ${s.unseen} 关的该指纹此前未出现，另有 ${s.holdout - s.unseen} 关曾出现。压缩过程会忽略连续重复和转角，因此这一口径能揭示一部分体验上的重复。${open('diversity.json', '条件与路径数据 ↗')}</p>`,
  )
}
function setupControlled() {
  const e = archive.contrastStudy.example
  if (!e) return
  const A = $('#optA'),
    B = $('#optB'),
    mx = Math.max(...e.options.flatMap((q) => [q.x.at(-1), q.z.at(-1)]))
  const scale = 202 / mx,
    total = Math.ceil(Math.max(...e.options.map((q) => q.meters)) / 100) * 100
  function plot(q) {
    const ox = 118 - (q.x.at(-1) * scale) / 2,
      oz = 130 - (q.z.at(-1) * scale) / 2
    const X = (x) => n(ox + x * scale, 2),
      Z = (z) => n(oz + z * scale, 2),
      len = q.x.length - 1
    const color = (y) => (y < 0 ? '#ab492c' : '#096758')
    const mass = q.H.map((h, k) => {
      if (h < 0) return ''
      const i = k % len,
        j = Math.floor(k / len)
      return `<rect x="${X(q.x[i])}" y="${Z(q.z[j])}" width="${(q.x[i + 1] - q.x[i]) * scale}" height="${(q.z[j + 1] - q.z[j]) * scale}" fill="${h === 0 ? '#e9e8db' : h <= 2 ? '#d0dcce' : h <= 4 ? '#b7cabe' : '#98b2ac'}" stroke="#f7f5ee"/>`
    }).join('')
    const path = q.knots
      .slice(1)
      .map(([x, z, h], i) => {
        const [a, b, y] = q.knots[i],
          under = h + y < 0
        return `<path d="M${X(a)} ${Z(b)}L${X(x)} ${Z(z)}" stroke="${color(h + y)}" ${under ? 'stroke-dasharray="4 3"' : ''}/>`
      })
      .join('')
    const px = (d) => 268 + (210 * d) / total,
      py = (h) => 151 - 8 * h
    const profile = q.knots.map(([x, z, h, d], i) => (i ? 'L' : 'M') + px(d) + ' ' + py(h)).join(' ')
    const axes = [-5, 0, 5, 10]
      .map(
        (y) =>
          `<path d="M268 ${py(y)}h210" stroke="#ccd3cc"/><text x="260" text-anchor="end" y="${py(y) + 4}">${y}</text>`,
      )
      .join('')
    const pins = q.events
      .map(({ p }, i) => {
        const [, , h, d] = q.knots[p]
        return `<g transform="translate(${px(d)},${py(h)})"><circle r="9.5" fill="#123a40" stroke="#fff"/><text y="4" fill="white" text-anchor="middle">${i + 1}</text></g>`
      })
      .join('')
    const ends = [q.knots[0], q.knots.at(-1)]
      .map(
        ([x, z], i) =>
          `<g transform="translate(${X(x)},${Z(z)})"><circle r="10" fill="${i ? '#ab492c' : '#123a40'}" stroke="#fff"/><text fill="white" y="4" text-anchor="middle">${i ? '终' : '起'}</text></g>`,
      )
      .join('')
    return `<svg viewBox="0 0 500 247" role="img" aria-label="${q.seed} 的平面与行走标高"><g fill="#415959" font-size="12"><text x="16" y="20">主干路径</text>${mass}<g stroke-width="2.5" fill="none" stroke-linecap="round">${path}</g>${ends}
   <text x="250" y="20">标高 / m</text>${axes}<text x="268" y="214">0</text><text x="478" y="214" text-anchor="end">${total} m</text><path d="${profile}" fill="none" stroke="#096758" stroke-width="2.5"/>${pins}</g></svg>
   <div class="between"><span>${q.primary} 步　·　${q.meters} m　·　屋面复用 ${q.roof} 处</span>${open('../dist/index.html?seed=' + q.seed, '生成并试玩 ↗')}</div>
   <p class="note">${q.zones} 区块　${q.edges} 边　·　${q.under ? '先穿梯下再登梯' : '主线未先穿后登同一座梯'}　·　${q.gap ? '经跨缝' : '无需跨缝'}</p>`
  }
  function render() {
    const a = +A.value,
      b = +B.value,
      q = e.distances.find((t) => t.i === Math.min(a, b) && t.j === Math.max(a, b))
    $('#traceA').innerHTML = plot(e.options[a])
    $('#traceB').innerHTML = plot(e.options[b])
    $('#distanceRead').textContent =
      '决策序列编辑距离　' + n(q.d, 4) + '　　　压缩动作与空间序列指纹' + (q.sameWalk ? '相同' : '不同')
  }
  function show(q) {
    A.value = q.i
    B.value = q.j
    render()
  }
  A.onchange = B.onchange = (ev) => {
    if (A.value === B.value) (ev.target === A ? B : A).value = (+A.value + 1) % e.options.length
    render()
  }
  $('#similar').onclick = () => show(e.distances[0])
  $('#distant').onclick = () => show(e.distances.at(-1))
  show(e.distances[0])
}
function population() {
  const s = survey.main,
    t = survey.reserve,
    b = archive,
    A = b.A,
    B = b.B,
    base = b.base,
    front = b.coverage
  const axes = (idx) =>
    bc.map((k, i) => `<option value="${i}" ${idx === i ? 'selected' : ''}>${k}</option>`).join('')
  const metrics = [
    ['原始种子', 'n'],
    ['C0 硬约束通过', 'hard'],
    ['主干完成', 'complete'],
    ['无软锁且无须死亡', 'zeroLocks'],
    ['C0、C1 与可读性通过', 'fullyQualified'],
    ['单边动作输入', 'tests'],
    ['单边动作失败', 'motionFailures'],
    ['远征脚本到达终点', 'sideCompletions'],
    ['远征全部必测项完成', 'sideWitnesses'],
    ['先下穿后上梯', 'dual'],
    ['房间与屋面复用', 'roomRoof'],
    ['主干跨缝', 'gaps'],
    ['9 米间隔呈松紧交替', 'alternating'],
  ]
  const sig = [
    ['去语义邻接图', 'graph'],
    ['事件图', 'events'],
    ['轨迹', 'traces'],
    ['剪影', 'skylines'],
    ['压缩动作与空间序列', 'walks'],
  ]
  const countGroup = (title, keys) =>
    `<div><h4>${title}</h4>${table(
      ['测量', '主样本', '留出'],
      keys.map(([k, id]) => [k, n(s[id]), n(t[id])]),
    )}</div>`
  const familyKeys = [...new Set([...Object.keys(s.family), ...Object.keys(t.family)])]
  const pilots = b.cloud.filter((x, i) => x.trial && i < s.n)
  const contrasts = b.cloud.filter(stableSet)
  const grouped = (keys, k) => keys.map((i) => [code(i), n(s[k][i] || 0), n(t[k][i] || 0)])
  const rate = (q, k) => pct(q[k] / q.n)
  const miss = (q) => Object.entries(q.sideMiss).map(([k, v]) => [code(k), v])
  return `${head('05　/　POPULATION', '种子浏览器', '点击点云或选择一个种子，可在离线试玩中重新生成原始布局。正式三关还经过候选筛选和搜索，对应的最终基因请从关卡图纸页下载。')}
 ${stats([
   ['主样本 / 留出', s.n + ' / ' + t.n],
   ['单边动作测试', n(s.tests + t.tests)],
   ['测试失败', s.motionFailures + t.motionFailures],
   ['主样本工艺合格', rate(s, 'fullyQualified')],
   ['留出工艺合格', rate(t, 'fullyQualified')],
 ])}
 <div class="panel">
 <div class="links">
 <label>横轴　<select id="abscissa">${axes(0)}</select></label><label>纵轴　<select id="ordinate">${axes(1)}</select></label>
 <label>样本　<select id="cohort"><option value="all">全部</option><option value="pass">工艺达标</option><option value="hold">留出样本</option><option value="dual">先下穿后上梯</option><option value="rhythm">松紧节奏对照</option><option value="other">未全达标</option><option value="failed">可读性未通过</option></select></label>
 <label>母题　<select id="filtermotif"><option value="">全部</option>${Object.entries(motifNames)
   .map(([k, v]) => `<option value="${k}">${v}</option>`)
   .join('')}</select></label></div>
 <div class="between note"><span>深绿　通过工艺门槛　　　赭色　未全通过　　　◇　正式导出案例</span><strong id="plotcount"></strong></div>
 <div class="widechart" id="plot"></div>
 <div class="between"><label>按综合质量排序　<select id="seedpick" aria-label="选择种子"></select></label><button id="contrast">查看节奏对照</button></div>
 <div id="pickinfo"></div></div>
 <aside><b>松紧交替候选复验</b><p>取主要路径至少 23 步、地标曝光超过 5 种、至少有一条备选路线、两条下落和一处攀爬的工艺达标主样本，复核其中节奏分超过 0.56 或综合质量超过 0.616 的 ${pilots.length} 个。${contrasts.length} 个同时具备正的 −ρ(9 m)、跨缝边和完整远征记录。它们覆盖 ${new Set(contrasts.map((x) => x.protocol)).size} 种机关顺序。</p>
 <p>该组用于对照，未参与留出统计，也不代替三关。试玩入口会按原始种子进行全量校验，只有三个正式案例有独立的浏览器回放及场景净空报告。</p></aside>
 ${section(
   '全量抽样与留出',
   `<p>先将编号经固定哈希映射到种子。前 ${s.n} 个用于筛选与搜索，后 ${t.n} 个前缀不同，只执行评估。两个集合均保留每个结果，包括未达标样本。</p>
 <div class="pair">${countGroup('可行性与体验覆盖', metrics)}<div>${countGroup('不同指纹数', sig)}
 <p>样本两两对比，以逐步决策序列的归一化编辑距离计。主样本的中位数为 ${s.pairwiseDistance[1]}，最近邻中位数为 ${s.nearestDistance[1]}。留出集内部相应为 ${t.pairwiseDistance[1]} 和 ${t.nearestDistance[1]}。</p>
 <p>哈希指纹不同只能说明编码不同。进一步压缩连续重复的动作后，主样本剩 ${s.walks} 种。相似节奏、同型枢纽仍会重复，不能据此推出关卡都同样有趣。</p>
 ${open('../archive/survey-summary.json', '查看汇总 ↗')}　${open('../archive/survey.json', '查看逐种子数据 ↗')}</div></div>
 ${miss(s).length + miss(t).length ? more('展开远征脚本未覆盖的原因', `<p>主干通关只需完成目标。远征约定额外从另一侧呼梯，并主动溺水一次。缺少可绕行通道或可重现接触点时，即使主线可解，该项仍记未通过。</p><div class="pair">${table(['主样本', '次数'], miss(s))}${table(['留出', '次数'], miss(t))}</div>`) : ''}`,
 )}
 ${controlledPanel()}
 ${section(
   '结构族与相似性',
   `<div class="pair"><div>${table(['分岔 / 必经 / 嵌套', '主样本', '留出'], grouped(familyKeys, 'family'))}<p class="note">分岔按度数至少 3 的节点占比分类，必经按支配点数分类，嵌套由真实回程区间的最大深度决定。</p></div><div>${table(
     ['建筑母题', '主样本', '留出'],
     Object.keys(motifNames).map((k) => [motifNames[k], s.motifs[k] || 0, t.motifs[k] || 0]),
   )}${table(['组织方式', '主样本', '留出'], grouped(Object.keys(s.patterns), 'patterns'))}</div></div>
 ${table(
   ['案例', '事件图', '轨迹', '剪影', ...bc],
   cards.map((v) => {
     const u = v.a.metrics.features
     return [v.name, code(u.event), code(u.trace), code(u.sky), ...u.BC.map((x) => n(x, 4))]
   }),
 )}
 ${table(
   ['案例对', '指纹三项均异', '联合距离'],
   comparisons.map((v) => [v.a + ' × ' + v.b, v.distinct ? '是' : '否', v.distance]),
 )}
 <p>同一指纹冲突会阻止两个案例同时入库。联合距离合并轨迹和剪影编辑距离、归一化行为差与结构族差，用于最远点抽样。四维行为特征独立于质量分。</p>`,
 )}
 ${section(
   '双池搜索与局部修复',
   `<p>按行为向量到 ${b.centers} 个 CVT 质心的距离归档，再按结构族区分生态位。每格分别保留可行精英与违约最小的不可行候选。导出时额外复核真实输入。</p>
 ${table(
   ['档案', '占用格', '含可行解', '含不可行解', '两者并存'],
   [
     ['主样本', base.n, base.green, base.red, base.both],
     ['三次搜索汇总', front.n, front.green, front.red, front.both],
   ],
 )}
 ${stats([
   ['A 度量 / 拓扑', A.locked + ' / ' + (A.n - A.locked)],
   ['度量占比', pct(A.locked / A.n)],
   ['B 锁定 / 总数', B.locked + ' / ' + B.n],
   ['硬违约记录', b.failed],
   ['修复至双零', b.repaired],
   ['拓扑锁偏差', b.lockedMismatch],
 ])}
 <p>单次脏区重建的柱数，第 5、50、95 百分位为 ${b.dirty.join('、')}。锁定只允许在几何余量内滑动坐标或门户，并重新比较主干、端点和锁条件。</p>
 <div class="pair">${table(['阶段 A 操作', '次数'], Object.entries(b.ops))}<div>${table(['修复操作', '尝试数'], Object.entries(b.repair))}${table(['失败原因', '记录数'], Object.entries(b.failures))}<p>已接受 ${b.acceptedRepairs} 次修复。${open('../archive/search-log.json', '全量变异日志 ↗')}</p></div></div>
 ${more(
   '通过窗洞改变首次看见时机 · ' + b.moved.length + ' 次',
   table(
     ['种子', '窗洞', '旧位置', '新位置', '移动前各事件初见步', '移动后', '接受'],
     b.moved.map((q) => [
       code(q.seed),
       q.change?.id,
       num(q.change?.old),
       num(q.change?.now),
       q.priorTiming.join(' / '),
       q.timing.join(' / '),
       q.accepted ? '是' : '否',
     ]),
   ),
 )}
 <div class="links">${open('../archive/population.json', '主样本档案 ↗')}　${open('../archive/finalists.json', '搜索精英档案 ↗')}　${open('../archive/run.json', '筛选和预算 ↗')}</div>`,
 )}`
}

function setupPopulation() {
  setupControlled()
  const C = archive.cloud,
    labels = {
      wwr: '窗墙比',
      aspect: '长宽比',
      tv: '地形总变差',
      load: '认知负荷',
      contrast: '明度对比',
      salience: '相对显著性',
      retract: '相机臂',
      DANGLING: '悬空门',
    }
  const X = $('#abscissa'),
    Y = $('#ordinate'),
    F = $('#filtermotif'),
    scope = $('#cohort'),
    box = $('#seedpick')
  let rows = [],
    chosen = -1
  function pick(i) {
    let q = C[i],
      last = chosen
    chosen = i
    if (last >= 0) $('#pt' + last)?.removeAttribute('data-selected')
    if (i < 0) {
      $('#pickinfo').innerHTML = '<p>当前筛选没有结果，请选择其他母题或集合。</p>'
      return
    }
    const circle = $('#pt' + i)
    if (circle) {
      circle.setAttribute('data-selected', 'true')
      circle.parentElement.append(circle)
    }
    box.value = String(i)
    const flags = [
      q.vertical ? '梯下先行' : '',
      q.jump ? '主干跨缝' : '',
      q.roof ? q.roof + ' 处屋面复用' : '',
    ].filter(Boolean)
    const why =
      q.raw.contrast === 0
        ? '至少一处视点没有足够的边界像素，按不可测处理。'
        : q.misses.map((k) => labels[k] || k).join('、') + ' 超出工艺区间。'
    $('#pickinfo').innerHTML =
      `<div class="between"><h4>${code(q.seed)}　·　${i < survey.total ? '主样本' : '留出'}　·　${motifNames[q.m]}</h4>${q.playable ? open('../dist/index.html?seed=' + encodeURIComponent(q.seed), '生成并试玩这个种子 ↗', 'pill') : '<b class="warning">未通过可读性审计</b>'}</div>
  <p>${abbreviate(q.protocol)}　·　${q.family}　·　${q.steps} 步　·　${n(q.rhythm.meters, 1)} 米　·　${flags.join('　·　')}</p>
  <p>${code(q.hash)}　/　${q.pass ? '硬约束和工艺项均通过。' : why}　C1 = ${num(q.penalty, 7)}　&nbsp; C2 = ${num(q.q, 4)}　&nbsp; −ρ = ${q.rhythm.negativeRho}　&nbsp; 同步展开 ${q.rhythm.sync} 处</p>
  <div class="note">${bc.map((k, j) => k + ' ' + n(q.bc[j], 4)).join('　 · 　')}　/　远征${q.side.ok ? '通过' : q.side.error}</div>`
  }
  function plot() {
    let xx = +X.value,
      yy = +Y.value,
      co = scope.value
    const match = (q, i) => !F.value || q.m === F.value
    rows = C.map((q, i) => i)
      .filter((i) => {
        let q = C[i]
        return (
          match(q, i) &&
          (co === 'pass'
            ? q.pass
            : co === 'hold'
              ? i >= survey.total
              : co === 'rhythm'
                ? stableSet(q, i)
                : co === 'dual'
                  ? q.vertical
                  : co === 'other'
                    ? !q.pass
                    : co === 'failed'
                      ? !q.playable
                      : true)
        )
      })
      .sort((i, j) => C[j].q - C[i].q)
    box.innerHTML = rows.map((i) => `<option value="${i}">${C[i].seed}　·　${num(C[i].q, 3)}</option>`).join('')
    box.disabled = !rows.length
    $('#plotcount').textContent = n(rows.length) + ' / ' + n(C.length) + ' 个种子'
    const all = C.map((u) => u.bc).concat(cards.map((v) => v.a.metrics.BC))
    const bounds = (j) => [Math.min(...all.map((x) => x[j])), Math.max(...all.map((x) => x[j]))]
    const [x0, x1] = bounds(xx),
      [y0, y1] = bounds(yy)
    const X1 = (v) => 62 + ((v - x0) * 950) / Math.max(1e-7, x1 - x0)
    const Y1 = (v) => 328 - ((v - y0) * 300) / Math.max(1e-7, y1 - y0)
    let s = `<svg viewBox="0 0 1060 385" role="img" class="chart" aria-label="行为特征点云">`
    for (let j = 0; j <= 5; j++) {
      let dx = x0 + ((x1 - x0) * j) / 5,
        dy = y0 + ((y1 - y0) * j) / 5
      s += `<path d="M62 ${Y1(dy)}H1012M${X1(dx)} 28V328" stroke="#c8d1c8" fill="none"/><text x="52" y="${Y1(dy) + 4}" font-size="13" text-anchor="end">${n(dy, 3)}</text><text x="${X1(dx)}" y="351" font-size="13" text-anchor="middle">${n(dx, 3)}</text>`
    }
    s += `<text x="10" y="15" font-size="14">${bc[yy]}</text><text x="537" y="378" font-size="14" text-anchor="middle">${bc[xx]}</text><g>`
    for (let i of rows.slice().reverse()) {
      const u = C[i]
      s += `<circle id="pt${i}" data-pick="${i}" r="${rows.length > 150 ? 3.7 : 6}" cx="${X1(u.bc[xx])}" cy="${Y1(u.bc[yy])}" fill="${u.pass ? '#0b6e60' : '#ba5628'}"><title>${u.seed} · ${motifNames[u.m]} · Q ${num(u.q, 4)}</title></circle>`
    }
    s += '</g>'
    cards.forEach((u, i) => {
      let x = X1(u.a.metrics.BC[xx]),
        y = Y1(u.a.metrics.BC[yy])
      s += `<a href="#map/${i + 1}"><path d="M${x} ${y - 8}l8 8-8 8-8-8Z" stroke="#132d37" stroke-width="2" fill="#f6d585"><title>${u.name}</title></path></a>`
    })
    $('#plot').innerHTML = s + '</svg>'
    pick(rows.includes(chosen) ? chosen : (rows[0] ?? -1))
  }
  $('#plot').onclick = (e) => {
    const k = e.target.closest('[data-pick]')
    if (k) pick(Number(k.dataset.pick))
  }
  box.onchange = () => pick(+box.value)
  for (let el of [X, Y, F, scope])
    el.onchange = () => {
      if (X.value === Y.value) (el === Y ? X : Y).value = String((+X.value + 1) % 4)
      plot()
    }
  $('#contrast').onclick = () => {
    scope.value = 'rhythm'
    F.value = ''
    chosen = -1
    plot()
  }
  plot()
}

function film() {
  if (!browser) return head('06　/　FILM', '实测缺失', '本地草稿尚未装入实机记录。')
  const b = browser,
    proof = b.light.find((x) => x.gene === c.id),
    l = c.lighting
  const [blue, red] = proof.variants,
    ev = b.adaptation,
    tim = b.timing[0],
    first = cards[0]
  const routes = b.routes.filter((x) => x.i === ci)
  const art = b.art.filter((x) => x.case === ci && x.file.includes('-walk-'))
  const source = 'https://x.com/Dimillian/status/'
  const observed = b.clearances.filter((x) => x.case === c.id)
  return `${head('06　/　RENDERING', c.name + ' · 光照与实测', '以下图片均来自离线 HTML 的浏览器帧缓冲。选择其他关卡可切换取景和换色实验。点击图片可放大。')}
 <div class="links">${link('现场换色实验', 'view=light')}${link('复看主线', 'route=gold')}${link('查看纯灰盒', 'view=gray')}</div>
 <div class="gallery">${[frame('case' + ci + '-home', '关卡全景'), ...art.map((t) => thumb(t.file, '推荐路线　·　' + n(t.tick / config.physics.hz, 2) + ' s'))].join('')}</div>
 ${section(
   '地面在画外，阴影里的墙会变色吗',
   `<p>用 L0 实体选定一处背光墙面，固定镜头、曝光与光源，依次切换蓝色、红色、原色、蓝色地面。实验重算三组漫反射传播场，画面中心 60% 宽 × 60% 高区域取像素均值。图中分隔线可拖动。</p>
 <div class="compare" id="comparison"><img src="${images[red.path]}" alt="红色地面时的墙"><img class="over" src="${images[blue.path]}" alt="蓝色地面时的墙"><div class="line"></div><span>蓝色地面</span><span>红色地面</span></div>
 <div class="slider"><span>红色</span><input type="range" min="0" max="100" value="50" id="wipe" aria-label="两种反射光对比"><span>蓝色</span></div>
 ${stats([
   ['目标墙阴影样点', proof.samples + ' / ' + l.experiment.roi.samples],
   ['曝光倍率', num(blue.ev, 4)],
   ['红通道变化', '+' + num(proof.delta[0])],
   ['蓝通道变化', num(proof.delta[2])],
   ['复切最大均值误差', num(proof.repeatError)],
 ])}
 <div class="pair"><div>${table(
   ['画外地面', '屏幕均值 R · G · B', '曝光倍率'],
   proof.variants.map((v, j) => [['蓝', '红', '原有', '蓝 · 复测'][j], rgb(v.mean), num(v.ev, 6)]),
 )}
 <p class="note">统计量来自编码前的 8 位浏览器截图。上方图像为 WebP 展示副本。复切检查用于排除曝光漂移。此试验覆盖一块墙面，不足以证明所有材质均准确。</p></div>
 <div>${thumb(proof.variants[2].path, '同一机位 / 原有地面　·　目标墙 ' + proof.probe)}</div></div>
 <p>本关共有 ${n(l.active)} 个有效光照探针，每个发射 ${l.samples} 个球面方向样本，另做 ${n(l.shadowRays)} 次阴影查询。保留天空和日照项，用 ${l.bounces} 次漫反射传播计算各自结果。静态光照随关卡预计算，实时变化的桥、潮位和玩家不会触发整个世界的逐帧重烘焙。</p>
 <div class="links">${evidence('lighting.json', '探针元数据 ↗')}　${open(source + '2132153148768985162', '参考帖 ↗')}　${open(source + '2132153159678111885', '画外换色参照 ↗')}　${open('https://polyhaven.com/license', 'Poly Haven 素材许可 ↗')}</div>`,
 )}
 ${section(
   '从室外走进暗室',
   `<p>曝光实验固定在第一关「${first.name}」。从明亮室外切到暗室，停在同一回放时刻，记录半浮点缓冲的平均亮度、目标曝光和实际曝光。下方两幅图另对比手灯关闭与开启。</p>
 <div class="pair">${frame('dark-room', '暗室适应后') + frame('dark-room-lamp', '打开手灯')}</div>
 ${table(
   ['切换后 / ms', '采样亮度', '目标倍率', '实际倍率'],
   [{ ...ev.from, ms: '切换前' }, ...ev.curve].map((s) => [
     s.ms,
     num(s.average, 5),
     num(s.target, 5),
     num(s.exposure, 5),
   ]),
 )}
 <p class="note">从第 ${n(ev.fromTick)} 帧切到第 ${n(ev.toTick)} 帧。浏览器按真实帧间隔插值，读数随机器性能和帧调度略有差异。</p>`,
 )}
 ${section(
   '浏览器回放与装饰穿插',
   `<p>使用和玩家相同的固定步进控制器，按输入流推进。校验每条路线的事件次序、机关标记、重生次数、收集、输入帧数和终点位置。按世界坐标将静态三角形与眼部、躯干采样球做距离测试，半径分别为 0.149 米和 0.223 米。</p>
 ${stats([
   ['本关回放数', routes.length],
   ['检查帧', n(sumBy(observed, 'ticks'))],
   ['眼部穿插', sumBy(observed, 'camera')],
   ['躯干穿插', sumBy(observed, 'torso')],
   ['远程请求', b.remote.length],
   ['脚本错误', b.errors.length],
 ])}
 ${table(
   [
     '路线',
     '帧数',
     '输入签名',
     '死亡',
     '事件数',
     '终点误差 / mm',
     '穿插测试点',
     '包围盒筛查',
     '精确测距',
     '结果',
   ],
   routes.map((t) => {
     let e = observed.find((x) => x.id === t.id)
     return [
       routeName(t.id),
       n(t.ticks),
       code(t.hash),
       t.deaths,
       t.events,
       num(t.maxEndError * 1000, 5),
       n(e.unique),
       n(e.candidates),
       n(e.tests),
       t.finished && e.ok ? '通过' : '未通过',
     ]
   }),
 )}
 <p class="note">只对通过空间分桶和包围盒筛查的三角形精确测距，因此部分路线精确测距数为零。采样球覆盖已录制的路径。未录制的自由探索、动态装饰和完整人体包络不在这项静态三角形检查范围。</p>
 <div class="gallery">${frame('graybox', '第一关 · 米制灰盒') + frame('graybox-play', '第一关 · 逻辑实体') + frame('inspection', '空间审计') + frame('journal', '探索手记') + frame('workshop', '本地生成工坊') + frame('touch-hud', '触控测试')}</div>`,
 )}
 ${section(
   '本机采样环境',
   `<p>${b.cpu}<br>${b.gpu.name}<br>${b.channel} ${b.engine}　·　${b.viewport.width} × ${b.viewport.height}　·　${b.gpu.version}</p>
 ${stats([
   ['帧间隔中位数', tim.p50 + ' ms'],
   ['帧间隔 P95', tim.p95 + ' ms'],
   ['绘制调用', n(tim.calls)],
   ['三角形', n(tim.triangles)],
   ['静态样本帧', tim.samples],
 ])}
 <p>计时采自默认画质、第一关重生点静止相机，不代表整条路线或其他硬件的帧率。触控在浏览器模拟视口验证，不含实体手机性能或功耗。</p>
 <p class="note">离线试玩 SHA-256　${code(b.sha256)}</p>
 <div class="links">${open('browser.json', '浏览器原始记录 ↗')}　${open('comparison.json', '三关对照数据 ↗')}　${open('../assets/sources.json', '材质来源 ↗')}　${open('../assets/model-sources.json', '扫描模型来源 ↗')}</div>`,
 )}`
}
function setupFilm() {
  const wipe = $('#wipe'),
    panel = $('#comparison')
  if (!wipe) return
  const show = (value) => {
    wipe.value = String(value)
    panel.style.setProperty('--fraction', wipe.value + '%')
  }
  wipe.oninput = () => show(+wipe.value)
  const move = (e) =>
    show(Math.round((100 * (e.clientX - panel.getBoundingClientRect().left)) / panel.clientWidth))
  panel.onpointerdown = (e) => {
    panel.setPointerCapture(e.pointerId)
    move(e)
  }
  panel.onpointermove = (e) => {
    if (panel.hasPointerCapture(e.pointerId)) move(e)
  }
}
function render(scroll = true) {
  let [topic, no, k] = location.hash.slice(1).split('/')
  tab = Object.hasOwn(topics, topic) ? topic : 'map'
  ci = Number.isInteger(+no) && cards[+no - 1] ? +no - 1 : 0
  c = cards[ci]
  a = c.a
  g = c.genome
  m = a.metrics
  $('#entry').href = '../dist/index.html?case=' + (ci + 1)
  $('#chapter').value = String(ci)
  $('#menu').innerHTML = Object.entries(topics)
    .map(([t, label]) => `<a href="#${t}/${ci + 1}" ${tab === t ? 'aria-current="page"' : ''}>${label}</a>`)
    .join('')
  const chosen = $('#menu [aria-current]')
  $('#menu').scrollLeft = chosen.offsetLeft - $('#menu').offsetLeft - 10
  $('#content').innerHTML = { map: atlas, path: journey, proof, vision, population, film }[tab](+k)
  if (tab === 'path') setupOverUnder()
  if (tab === 'vision') setupVision()
  if (tab === 'population') setupPopulation()
  if (tab === 'film') setupFilm()
  document.title = topics[tab] + ' · ' + (tab === 'population' ? '潮痕' : c.name) + ' | TIDEMARK 4.1'
  if (scroll) scrollTo(0, $('#top').offsetHeight)
}
const hero = images['images/case1-walk-100.webp']
if (hero)
  $('#top').style.backgroundImage =
    'linear-gradient(90deg,rgba(6,27,33,.95),rgba(5,25,31,.75) 34%,rgba(5,25,31,.09) 78%),linear-gradient(0deg,rgba(4,18,24,.42),transparent 38%),url(' +
    hero +
    ')'
$('#tagline').textContent = '立体关卡生成　/　验证记录'
$('#summary').textContent =
  cards.length +
  ' 座海上要塞，' +
  n(survey.total + survey.holdout) +
  ' 个原始种子。沿着主干和支线，检查每处门洞、楼梯与机关如何连接。'
$('#chapter').innerHTML = cards.map((t, i) => `<option value="${i}">${titleCase(i)}</option>`).join('')
$('#chapter').onchange = () => {
  location.hash = tab + '/' + (+$('#chapter').value + 1)
}
$('#back').onclick = (e) => {
  e.preventDefault()
  scrollTo(0, 0)
}
window.addEventListener('hashchange', () => render())
$('#menu').addEventListener('click', (e) => {
  if (e.target.closest('[aria-current]') && e.target.hash === location.hash) scrollTo(0, $('#top').offsetHeight)
})
const full = $('#viewer')
$('#content').addEventListener('click', (e) => {
  let img = e.target.closest('img[data-full]')
  if (!img) return
  $('#zoom').alt = img.alt
  $('#zoom').classList.toggle('small', img.naturalWidth === 64)
  $('#zoom').src = img.src
  full.showModal()
})
$('#content').addEventListener('keydown', (e) => {
  if (e.target.matches('img[data-full]') && ['Enter', ' '].includes(e.key)) {
    e.preventDefault()
    e.target.click()
  }
})
full.onclick = () => full.close()
render(!!location.hash)
