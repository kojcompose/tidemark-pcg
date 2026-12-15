import { bakeStudy } from '../view/study'
import { cfg } from '../core/math'
import { Genome, Motif, motifs } from '../core/types'
import { search } from '../search/archive'
import { evaluate } from '../evaluate/evaluate'
export type Job = { seed: string; motif?: Motif; budget: number; gene?: Genome }
function validate(g: Genome) {
  if (
    !g ||
    g.version !== cfg.version ||
    typeof g.seed !== 'string' ||
    g.seed.length > 96 ||
    !Object.hasOwn(motifs, g.motif) ||
    !['fuse', 'pressure', 'relay'].includes(g.protocol)
  )
    throw Error('版本或母题不符，请选择 4.1 版基因。')
  const n = g.nx * g.nz
  function sane(x: number[], k: number) {
    return (
      Number.isInteger(k) &&
      k >= 5 &&
      k <= 12 &&
      x.length === k + 1 &&
      !x.some((v, i) => !Number.isFinite(v) || (i === 0 ? v !== 0 : v - x[i - 1] < 4 || v - x[i - 1] > 22))
    )
  }
  if (
    !sane(g.x, g.nx) ||
    !sane(g.z, g.nz) ||
    g.H.length !== n ||
    g.H.some((h) => !Number.isInteger(h) || h < -8 || h > 11) ||
    Math.abs(g.warp) > 0.2 ||
    !(Number.isInteger(g.style) && g.style >= 0 && g.style < 4)
  )
    throw Error('柱网、标高或材质编号超出生成域。')
  if (
    g.volumes.length > n * 6 ||
    g.links.length > n * 10 ||
    g.golden.length > 900 ||
    g.cores.length > 6 ||
    g.episodes.length > 100 ||
    g.sites.echo.length > 22
  )
    throw Error('拓扑规模超出范围。')
  function bound(x: unknown, d = 0) {
    if (
      d > 8 ||
      (typeof x === 'number' && (!Number.isFinite(x) || Math.abs(x) > 1000)) ||
      (typeof x === 'string' && x.length > 240)
    )
      throw Error('输入参数超出范围。')
    if (x && typeof x === 'object')
      for (const [k, v] of Object.entries(x)) {
        if (
          k === '__proto__' ||
          k === 'constructor' ||
          (['id', 'entry', 'tease', 'acquire', 'obstacle', 'rejoin'].includes(k) &&
            typeof v === 'string' &&
            !/^[a-zA-Z0-9_.+\/\-:@]*$/.test(v))
        )
          throw Error('无效的对象编号。')
        bound(v, d + 1)
      }
  }
  bound(g)
}
self.onmessage = (e: MessageEvent<Job>) => {
  try {
    let { seed, motif, budget, gene } = e.data
    if (gene) {
      validate(gene)
      const a = evaluate(gene, { full: true })
      if (!a.metrics.valid || !a.metrics.readable || a.w.repairs.length)
        throw Error('导入未通过验证。' + [...new Set(a.bad.map((v) => v.code))].join(' '))
      self.postMessage({ type: 'gene', g: a.w.g, hash: a.metrics.worldHash, lighting: bakeStudy(a) })
      return
    }
    const res = search({
      seed,
      motif,
      roots: budget === 0 ? 1 : budget === 1 ? 3 : 6,
      hops: budget,
      seekShortcut: budget > 0,
      polish: budget === 0 ? 0 : budget === 1 ? 3 : budget + 3,
      champions: budget === 0 ? 0 : budget === 1 ? 1 : 2,
      onProgress: (p) => self.postMessage({ type: 'progress', ...p }),
    })
    const w = res.winner
    if (!w) {
      self.postMessage({
        type: 'failure',
        text: '本轮没有通过全量检查的布局。现有关卡保留。',
        issues: res.archive.all(false)[0]?.m,
        log: res.log,
      })
      return
    }
    self.postMessage({ type: 'bake' })
    self.postMessage({
      type: 'gene',
      lighting: bakeStudy(w),
      g: w.w.g,
      hash: w.metrics.worldHash,
      log: res.log,
      niches: res.archive.bins.size,
    })
  } catch (ex) {
    self.postMessage({ type: 'failure', text: '生成或校验失败。' + String(ex) })
  }
}
