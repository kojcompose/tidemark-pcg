import type { Edge } from '../core/types'
import type { Pilot } from './replay'
import { P } from '../core/math'
export type Cue = { name: string; tick: number; at: number; source: string }
/** Bookmarks are a derived index into the original input trace.
 * Each seek re-simulates all preceding ticks. A bookmark never stores a pose. */
export function cueSheet(edges: Edge[], r: ReturnType<Pilot['summary']>) {
  const out: Cue[] = []
  const append = (name: string, at: number, source: string, lead = 0.45) => {
    out.push({ name, at, source, tick: Math.max(0, at - Math.round(lead * P.hz)) })
  }
  const events: Record<string, string> = {
    'begin:checkpoint': '点亮避潮灯',
    'begin:latch': '打开贯门栓',
    'begin:seal': '取得海床印',
    'begin:call': '异层呼梯',
    'begin:bridge': '降下吊桥',
    'begin:beacon': '点亮引航火',
    death: '溺水与重生',
  }
  let tide = true
  for (const e of r.events) {
    if (e.id === 'begin:pump') {
      append(tide ? '排空水道' : '重新蓄水', e.tick, e.id, 1.1)
      tide = !tide
    } else if (e.id in events)
      append(
        e.id === 'death' && e.note !== 'water' ? '失败与重生' : events[e.id],
        e.tick,
        e.id,
        e.id === 'death' ? 1.4 : 0.9,
      )
    else if (/^echo\d+$/.test(e.id)) append('收集潮录 ' + (+e.id.slice(4) + 1), e.tick, e.id, 1.2)
  }
  for (const s of r.segments) {
    const e = edges.find((q) => q.id === s.id)
    if (!e) continue
    const kind = e.kind
    const name = s.id.endsWith('/under')
      ? '横穿梯下'
      : kind === 'STAIR'
        ? s.reverse
          ? '下梯'
          : '登梯'
        : kind === 'CLIMB'
          ? s.reverse
            ? '翻落半层'
            : '攀上半层'
          : kind === 'GAP_JUMP'
            ? '屋顶跨缝'
            : e.origin === 'miss'
              ? '跨缝失足与落地'
              : kind === 'DROP'
                ? '单向跳落'
                : kind === 'LADDER'
                  ? s.reverse
                    ? '沿梯下降'
                    : '沿梯上攀'
                  : kind === 'ELEVATOR'
                    ? s.reverse
                      ? '升降梯下行'
                      : '升降梯上行'
                    : kind === 'BRIDGE' && s.id.endsWith('/w')
                      ? '斜桥横渡'
                      : ''
    if (name) append(name, s.begin, s.id, 0.16)
  }
  return out.sort((x, y) => x.tick - y.tick)
}
