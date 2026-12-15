import config from '../../configs/v41.json'
export const cfg = config,
  P = cfg.physics,
  half = P.half,
  eps = 1e-5
export const maxJump = (P.run * 2 * P.jump) / P.gravity - 2 * P.radius
export const pi = Math.PI,
  tau = pi * 2,
  clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x)),
  round = (x: number, n = 4) => Math.round(x * 10 ** n) / 10 ** n
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0),
  mean = (xs: number[]) => sum(xs) / Math.max(1, xs.length)
export const quantile = (xs: number[], q: number) =>
  [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) * q)] ?? 0
export const geo = (xs: number[]) =>
  xs.length
    ? Math.pow(
        xs.reduce((a, b) => a * b, 1),
        1 / xs.length,
      )
    : 0
export const hinge = (x: number, [a, b]: number[]) => Math.max(0, a - x, x - b) ** 2
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const range = (n: number) => Array.from({ length: n }, (_, i) => i)
export const unique = <T>(a: T[]) => [...new Set(a)]
export const pairs = <T>(a: T[]) => a.slice(1).map((x, i) => [a[i], x] as [T, T])
export function hash(s: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  h ^= h >>> 16
  h = Math.imul(h, 0x7feb352d)
  h ^= h >>> 15
  h = Math.imul(h, 0x846ca68b)
  return (h ^ (h >>> 16)) >>> 0
}
export const hex = (v: unknown) => hash(JSON.stringify(v)).toString(16).padStart(8, '0')
/** 32-bit deterministic stream. A child stream is independent of its parent's cursor. */
export class RNG {
  state: number
  constructor(public key: string) {
    this.state = hash(key)
  }
  fork(label: string | number) {
    return new RNG(this.key + '/' + label)
  }
  f() {
    let t = (this.state = (this.state + 0x6d2b79f5) | 0)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  real(a: number, b: number) {
    return a + (b - a) * this.f()
  }
  int(a: number, b: number) {
    return Math.floor(this.real(a, b + 1))
  }
  chance(p: number) {
    return this.f() < p
  }
  pick<T>(a: readonly T[]) {
    return a[this.int(0, a.length - 1)]
  }
  shuffle<T>(a: readonly T[]) {
    let b = [...a]
    for (let i = b.length - 1; i > 0; i--) {
      let j = this.int(0, i)
      ;[b[i], b[j]] = [b[j], b[i]]
    }
    return b
  }
  ranked<T>(a: T[], score: (t: T) => number) {
    return a
      .map((t) => ({ t, s: score(t) }))
      .sort((a, b) => b.s - a.s)
      .map((o) => o.t)
  }
}
export type V = { x: number; y: number; z: number }
export const v = (x = 0, y = 0, z = 0): V => ({ x, y, z })
export const add = (p: V, d: V, t = 1) => v(p.x + t * d.x, p.y + t * d.y, p.z + t * d.z)
export const sub = (p: V, q: V) => v(p.x - q.x, p.y - q.y, p.z - q.z)
export const dot = (a: V, b: V) => a.x * b.x + a.y * b.y + a.z * b.z
export const cross = (a: V, b: V) => v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
export const len = (d: V) => Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z)
export const unit = (d: V) => {
  let l = len(d) || 1
  return v(d.x / l, d.y / l, d.z / l)
}
export const flat = (d: V) => unit(v(d.x, 0, d.z))
export const dist = (p: V, q: V) => len(sub(p, q)),
  xz = (a: V, b: V) => norm2(a.x - b.x, a.z - b.z)
export const mix = (a: V, b: V, t: number) => v(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t))
export const up = (p: V, h: number) => v(p.x, p.y + h, p.z)
export const perp = (n: V) => v(-n.z, 0, n.x)
export const place = (p: V, d: V, s: number, t = 0, h = 0) =>
  v(p.x + d.x * s - d.z * t, p.y + h, p.z + d.z * s + d.x * t)
export const angles = (d: V) => ({ yaw: atan2(d.x, -d.z), pitch: atan2(d.y, norm2(d.x, d.z)) })
export const view = (yaw: number, pitch: number) => v(sin(yaw) * cos(pitch), sin(pitch), -cos(yaw) * cos(pitch))
export const dir = [v(1), v(0, 0, 1), v(-1), v(0, 0, -1)]
export const opp = (d: number) => (d + 2) % 4
export const pathLength = (pts: V[]) => sum(pairs(pts).map(([a, b]) => dist(a, b)))
export function resample(pts: V[], spacing: number) {
  if (!pts.length) return []
  const out = [pts[0]]
  let next = spacing
  for (let [a, b] of pairs(pts)) {
    let l = dist(a, b)
    while (next < l) {
      out.push(mix(a, b, next / l))
      next += spacing
    }
    next -= l
  }
  out.push(pts[pts.length - 1])
  return out
}
export function entropy(data: (string | number)[], base?: number) {
  let f = new Map<string | number, number>()
  for (let d of data) f.set(d, (f.get(d) ?? 0) + 1)
  return (
    -sum([...f.values()].map((n) => (n / data.length) * Math.log(n / data.length))) /
    Math.log(Math.max(2, base ?? f.size))
  )
}
export function jaccard<T>(a: T[], b: T[]) {
  let both = new Set([...a, ...b])
  return both.size ? (new Set(a).size + new Set(b).size) / both.size - 1 : 1
}
export class Heap<T> {
  a: { w: number; t: T }[] = []
  push(t: T, w: number) {
    let a = this.a,
      i = a.length
    a.push({ w, t })
    while (i) {
      let j = (i - 1) >> 1
      if (a[j].w <= w) break
      a[i] = a[j]
      i = j
    }
    a[i] = { w, t }
  }
  pop() {
    let a = this.a,
      r = a[0],
      last = a.pop()!
    if (a.length) {
      let i = 0
      while (2 * i + 1 < a.length) {
        let k = 2 * i + 1
        if (k + 1 < a.length && a[k + 1].w < a[k].w) k++
        if (a[k].w >= last.w) break
        a[i] = a[k]
        i = k
      }
      a[i] = last
    }
    return r
  }
}

export const smoothStep = (x: number) => x * x * (3 - 2 * x)
export const angleDiff = (a: number, b: number) => atan2(sin(a - b), cos(a - b))

/** Identical operation order across Node and browsers. Native trig is implementation
 * dependent at the last bit. A different winner among equally clear sockets can
 * move an interactable by metres. Range reduce before evaluating on [-π/4, π/4]. */
function wave(angle: number, shift: number) {
  const k = Math.round(angle / (pi / 2)),
    x = angle - k * (pi / 2),
    t = x * x
  const quadrant = (k + shift) & 3
  const y =
    quadrant & 1
      ? 1 +
        t *
          (-1 / 2 +
            t *
              (1 / 24 +
                t *
                  (-1 / 720 +
                    t *
                      (1 / 40320 +
                        t *
                          (-1 / 3628800 +
                            t *
                              (1 / 479001600 +
                                t *
                                  (-1 / 87178291200 +
                                    t * (1 / 20922789888000 + t * (-1 / 6402373705728000)))))))))
      : x *
        (1 +
          t *
            (-1 / 6 +
              t *
                (1 / 120 +
                  t *
                    (-1 / 5040 +
                      t *
                        (1 / 362880 +
                          t *
                            (-1 / 39916800 +
                              t * (1 / 6227020800 + t * (-1 / 1307674368000 + t * (1 / 355687428096000)))))))))
  return quadrant >= 2 ? -y : y
}
export const sin = (a: number) => wave(a, 0)
export const cos = (a: number) => wave(a, 1)
export function atan2(y: number, x: number) {
  const a = Math.abs(x),
    b = Math.abs(y)
  if (!b) return x < 0 || Object.is(x, -0) ? (Object.is(y, -0) ? -pi : pi) : y
  let u = Math.min(a, b) / Math.max(a, b),
    offset = 0
  if (u > 0.414213562373095) {
    u = (u - 1) / (1 + u)
    offset = pi * 0.25
  }
  let p = 1 / 43
  for (let i = 41; i >= 1; i -= 2) p = 1 / i - u * u * p
  let t = offset + u * p
  if (b > a) t = pi * 0.5 - t
  if (x < 0) t = pi - t
  return y < 0 ? -t : t
}
export const norm2 = (a: number, b: number) => Math.sqrt(a * a + b * b)
