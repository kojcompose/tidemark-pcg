import { P, cfg, clamp, round, range, hex } from '../core/math'
import { Genome, World, Domain, Use, Motif, motifs } from '../core/types'
import type { LightVolume } from '../view/irradiance'
import { Result } from '../evaluate/evaluate'
export type Card = {
  name: string
  en: string
  g: Genome
  hash: string
  lighting: LightVolume & {
    basis?: string
    experiment?: { origin: import('../core/math').V; target: import('../core/math').V }
  }
}
export const touchInput = () => typeof window !== 'undefined' && window.matchMedia('(pointer:coarse)').matches
export const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!
export const set = (sel: string, content: string) => {
  let el = $(sel)
  if (el.innerHTML !== content) el.innerHTML = content
}
export const esc = (s: string | number) =>
  String(s).replace(
    /[&<>"']/g,
    (q) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[q]!,
  )
export const icon = (name: string) => `<svg><use href="#ico-${name}"/></svg>`
export const btn = (name: string, text: string, kind = 'outline') =>
  `<button data-do="${name}" class="${kind}">${text}</button>`
export const close = () => `<button class="close" data-do="back" aria-label="关闭">${icon('close')}</button>`
export const choose = (items: [string | number, string][], sel: string | number) =>
  items
    .map(([id, name]) => `<option value="${esc(id)}"${sel === id ? ' selected' : ''}>${esc(name)}</option>`)
    .join('')
export const time = (n: number) => Math.floor(n / 60) + ':' + String(Math.floor(n) % 60).padStart(2, '0')
export const heig = (y: number) => (y > 0 ? '+' : '') + round(y, 1) + ' m'
export const kinds: Record<Domain, string> = { TERRACE: '退台', BRIDGE: '吊桥', OPEN: '露庭', INDOOR: '内室' }
export const names: Record<string, string> = {
  pump: '泵房',
  bridge: '绞盘',
  seal: '海床印',
  beacon: '引航火',
  checkpoint: '避潮灯',
  latch: '门栓',
  echo: '潮音',
}
export const protocol = { fuse: '潮下取印', pressure: '双重配重', relay: '越桥取印' }
export function randomKey() {
  const r = new Uint32Array(1)
  crypto.getRandomValues(r)
  return 'cove-' + r[0].toString(36)
}
let timeout = 0
export function notice(s: string, ms = 2800) {
  const n = $('#notice')
  n.textContent = s
  n.classList.add('open')
  clearTimeout(timeout)
  timeout = window.setTimeout(() => n.classList.remove('open'), ms)
}
export function download(name: string, data: unknown) {
  const a = document.createElement('a'),
    b = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  a.download = name.replace(/[^a-zA-Z0-9_.\u4e00-\u9fa5-]+/g, '-')
  a.href = URL.createObjectURL(b)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 6000)
}
export function pane(sub: string, title: string, contents: string, wing = false) {
  return `<div class="panelBg"><article class="pane centerPanel ${wing ? 'wing' : ''}">${close()}<div class="eyebrow">${sub}</div><h2>${title}</h2>${contents}</article></div>`
}
export function loadOptions() {
  const opt = { gain: 46, sensitivity: 49, fov: 72, lens: 39, bob: 60, quality: 1 }
  try {
    const stored = JSON.parse(localStorage.getItem('tide/4.1') ?? '{}')
    for (let key of Object.keys(opt) as (keyof typeof opt)[])
      if (Number.isFinite(stored[key]))
        opt[key] = clamp(stored[key], key === 'fov' ? 52 : 0, key === 'quality' ? 2 : key === 'fov' ? 98 : 100)
  } catch {}
  return opt
}
export type Options = ReturnType<typeof loadOptions>
export function save(o: Options) {
  try {
    localStorage.setItem('tide/4.1', JSON.stringify(o))
  } catch {}
}
export function settings(o: Options) {
  const slider = (id: keyof Options, title: string, low: number, hi: number, unit = '%') =>
    `<label class="rangeRow"><span>${title}</span><input data-opt="${id}" type="range" min="${low}" max="${hi}" value="${o[id]}" aria-label="${title}"><b>${o[id]}${unit}</b></label>`
  return pane(
    'PREFERENCES',
    '设置',
    `
 <div class="line rangeRow"><span>画面质量</span><select aria-label="画面质量" data-opt="quality">${choose(
   [
     [0, '流畅 · 1.5K 阴影'],
     [1, '均衡 · 3K 阴影'],
     [2, '精细 · 4K 阴影'],
   ],
   o.quality,
 )}</select></div>
 ${slider('fov', '垂直视野', 52, 98, '°')}${slider('sensitivity', '转向灵敏度', 5, 100)}${slider('bob', '行走晃动', 0, 100)}${slider('lens', '镜头曲率', 0, 100)}${slider('gain', '环境与音效', 0, 100)}
 <div class="toolbar">${btn('keys', '操作说明')}${btn('back', '完成', 'primary')}</div>`,
  )
}
export const keyList = () =>
  `<div class="keylist">${(touchInput()
    ? [
        ['左摇杆', '滑动行走，推至外圈奔跑'],
        ['右侧空白处', '拖动环视'],
        ['跃', '跳跃，面向握沿翻越'],
        ['用', '互动、攀梯、召回和乘坐升降台'],
        ['图', '分层地图与潮音记录'],
        ['寻', '显示或隐藏路线提示'],
        ['灯', '开关探灯'],
        ['Ⅱ', '暂停、切换灰盒、回到避潮灯'],
      ]
    : [
        ['W A S D', '移动'],
        ['鼠标 / 方向键', '环视'],
        ['Shift', '奔跑'],
        ['空格', '跳跃 · 面向握沿翻越'],
        ['E', '操作 / 攀梯 / 召回和乘坐升降台'],
        ['M / Tab', '分层地图与遗物'],
        ['Q', '方向提示开关'],
        ['F', '开关探灯'],
        ['G', '灰盒网格 / 建筑材质'],
        ['H', '隐藏 / 显示界面'],
        ['长按 R', '回到避潮灯或起点'],
        ['Esc / P', '暂停 / 继续'],
      ]
  )
    .map(([a, b]) => `<div><b>${a}</b><span>${b}</span></div>`)
    .join(
      '',
    )}</div><div class="hint">沿白石压顶的缺口寻找落点。跨巷要先助跑，在边缘前起跳。水道涨潮时请远离低处。点亮引航火即通关，潮音残片是可选收集物。</div>${touchInput() ? '' : '<div class="minor">未锁定鼠标时拖动场景环视。</div>'}`
export function workshop(a: Result) {
  const g = a.w.g,
    m = a.metrics
  return `<aside class="pane">${close()}<div class="eyebrow">GENERATOR　/　4.1</div><h2>生成工坊</h2>
 <div class="seedrow"><span>当前种子</span><b>${esc(g.seed)}</b></div><div class="statbar">
 <div><strong>${m.zones}</strong><label>可行走区域</label></div><div><strong>${a.state.locks}</strong><label>无解状态</label></div><div><strong>${m.quality.toFixed(3)}</strong><label>体验分 C2</label></div></div>
 <div class="hint">${motifs[g.motif]}　·　${protocol[g.protocol]}　·　C1 ${m.penalty === 0 ? '全项达标' : '罚值 ' + round(m.penalty, 6)}<br>${m.features.family}　/　${m.worldHash}</div>
 <hr><h3>新种子</h3><div class="line"><input id="seed" type="text" aria-label="新种子" maxlength="72" autocomplete="off" value="${randomKey()}"><button data-do="roll" title="随机种子" aria-label="随机种子" class="outline">${icon('dice')}</button></div>
 <div class="stack" style="margin-top:17px"><label class="line">建筑母题<select id="motif">${choose([['', '跟随种子'], ...(Object.entries(motifs) as [string, string][])], '')}</select></label>
 <label class="line">搜索预算<select id="budget">${choose(
   [
     [0, '重建原始种子'],
     [1, '常规 · 1 轮跃迁'],
     [3, '精研 · 3 轮跃迁'],
     [10, '深搜 · 10 轮跃迁'],
   ],
   1,
 )}</select></label></div>
 <p class="hint" id="budgetTip">常规搜索从输入种子及其衍生种子中选优。要复现优化后的完整布局，请导出基因。</p>
 <button class="primary wide" data-do="generate" id="generate">${icon('gen')}开始生成</button>
 <div id="workLog"></div>
 <div class="toolbar">${btn('import', '导入基因')}${btn('save', '导出基因')}${btn('report', '验收数据')}</div></aside>`
}
export function showHome(cards: Card[], active: number, a: Result, continued: boolean) {
  const chapters = ['I', 'II', 'III', 'IV'],
    g = a.w.g,
    c = cards[active]
  const story = {
    fuse: '水道深处，旧城的印信仍在沉睡。<br>排空暗渠，穿过屋脊，点燃海岬的引航火。',
    pressure: '两道配重悬在潮井之上。<br>找到海床印和泵闸，让两座塔再次相连。',
    relay: '隔着断桥，潮声从对岸的楼阁传来。<br>循着铜管放下吊桥，寻回守灯人的印信。',
  }
  $('#caseTitle').textContent = c.name
  $('#chapterEn').textContent = c.en
  $('#caseKicker').textContent =
    (active === 3 ? '自生成关卡' : '卷 ' + ['一', '二', '三'][active]) + '　/　' + motifs[g.motif]
  set('#story', story[g.protocol])
  $('#seedText').textContent = g.seed
  $('#coordinates').textContent = g.nx + ' × ' + g.nz + '　/　' + a.w.zones.length + ' ZONES'
  $('#enterLabel').textContent = continued ? '继续探索' : '开始探索'
  set(
    '#volumes',
    cards
      .map(
        (c, i) =>
          `<button class="volume ${active === i ? 'selected' : ''}" aria-pressed="${active === i}" data-do="case-${i}"><span class="roman">${chapters[i]}</span><span>${esc(c.name)}</span><span class="latin">${esc(c.en)}</span></button>`,
      )
      .join(''),
  )
}
