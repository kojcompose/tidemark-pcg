import * as T from 'three'
import { enhanced, hasTile } from './photometry'
import { enamel } from './ceramic'
import { RNG, clamp, pi, range } from '../core/math'
export type Surface =
  | 'bark'
  | 'wash'
  | 'crypt'
  | 'brick'
  | 'corrosion'
  | 'fall'
  | 'mosaic'
  | 'folio'
  | 'glasswork'
  | 'cobble'
  | 'basalt'
  | 'moss'
  | 'ashlar'
  | 'marble'
  | 'pavement'
  | 'steel'
  | 'plank'
  | 'slate'
  | 'cloth'
  | 'lamp'
  | 'lume'
  | 'unlit'
  | 'stone'
  | 'brass'
  | 'black'
  | 'rune'
const cache = new Map<string, T.CanvasTexture>()
function circle(q: CanvasRenderingContext2D, x: number, y: number, r: number) {
  q.beginPath()
  q.arc(x, y, r, 0, 2 * Math.PI)
  q.stroke()
}
export function mark(q: CanvasRenderingContext2D, s: number, ink: string) {
  q.save()
  q.scale(s, s)
  q.strokeStyle = ink
  q.fillStyle = ink
  q.lineWidth = 0.018
  circle(q, 0, 0, 0.33)
  circle(q, 0, 0, 0.28)
  q.lineWidth = 0.034
  q.beginPath()
  q.moveTo(-0.24, 0.11)
  q.lineTo(0.22, 0.11)
  q.moveTo(-0.18, 0.19)
  q.lineTo(0.15, 0.19)
  q.stroke()
  q.beginPath()
  q.moveTo(0, -0.45)
  q.lineTo(0.095, 0.048)
  q.lineTo(0, -0.033)
  q.lineTo(-0.095, 0.048)
  q.closePath()
  q.fill()
  for (let i of [-1, 1]) {
    q.beginPath()
    q.moveTo(i * 0.14, 0.036)
    q.lineTo(i * 0.19, -0.1)
    q.lineTo(i * 0.226, 0.036)
    q.fill()
  }
  q.restore()
}
export function texture(k: string) {
  let old = cache.get(k)
  if (old) return old
  const n = k === 'ashlar' || k === 'pavement' || k === 'mosaic' ? 1024 : 512
  const c = document.createElement('canvas')
  c.width = c.height = n
  const ctx = c.getContext('2d')!,
    r = new RNG('stone/' + k)
  const tone = (x: number) => 'rgb(' + x + ',' + x + ',' + x + ')'
  ctx.fillStyle = '#d1cdca'
  ctx.fillRect(0, 0, n, n)
  if (k === 'mosaic') {
    const edge = n / 2
    for (let i = 0; i < 4; i++) {
      ctx.save()
      ctx.translate((i % 2) * edge, Math.floor(i / 2) * edge)
      ctx.beginPath()
      ctx.rect(0, 0, edge, edge)
      ctx.clip()
      enamel(ctx, edge, false, i)
      ctx.restore()
    }
  } else if (k === 'glasswork') enamel(ctx, n, true)
  else if (['ashlar', 'pavement', 'plank', 'slate', 'marble', 'steel'].includes(k)) {
    const [nx, ny] = {
      ashlar: [5, 10],
      marble: [3, 4],
      steel: [3, 2],
      pavement: [6, 6],
      plank: [2, 12],
      slate: [9, 16],
    }[k]!
    let w = n / nx,
      h = n / ny,
      thick = k === 'plank' ? 2.8 : k === 'marble' ? 1.5 : 3
    ctx.fillStyle = k === 'marble' ? '#837e74' : '#4c4945'
    ctx.fillRect(0, 0, n, n)
    for (let j = 0; j < ny; j++)
      for (let i = -1; i < nx; i++) {
        let x = w * i + (j % 2 && ['ashlar', 'slate', 'plank'].includes(k) ? w / 2 : 0),
          y = j * h
        let a = r.int(k === 'ashlar' ? 177 : 194, 239)
        const g = ctx.createLinearGradient(0, y, 0, y + h)
        g.addColorStop(0, tone(k === 'slate' ? 65 : a - 22))
        g.addColorStop(0.1, tone(a - 5))
        g.addColorStop(0.8, tone(a))
        g.addColorStop(1, tone(a - 23))
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.roundRect(
          x + thick * 0.45,
          y + thick * 0.45,
          w - thick,
          h - thick,
          k === 'ashlar' ? r.real(1, 6) : 1,
        )
        ctx.fill()
        ctx.strokeStyle = 'rgba(0,0,0,.32)'
        ctx.lineWidth = 1.8
        ctx.beginPath()
        ctx.moveTo(x + w - 2, y + 2)
        ctx.lineTo(x + w - 2, y + h - 2)
        ctx.lineTo(x + 2, y + h - 2)
        ctx.stroke()
        ctx.strokeStyle = 'rgba(255,255,255,.74)'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.moveTo(x + 2, y + h - 4)
        ctx.lineTo(x + 2, y + 2)
        ctx.lineTo(x + w - 4, y + 2)
        ctx.stroke()
        if (k === 'plank') {
          for (let i = 0; i < 29; i++) {
            ctx.fillStyle = r.chance(0.55) ? 'rgba(36,20,8,.24)' : 'rgba(252,237,223,.32)'
            ctx.fillRect(
              x + r.real(2, w * 0.56),
              y + r.real(3, h - 3),
              w * r.real(0.05, 0.42),
              r.real(0.2, 1.2),
            )
          }
        }
        if (k === 'steel' || k === 'plank') {
          for (let t of [x + 8, x + w - 8])
            for (let s of [y + 7, y + h - 7]) {
              ctx.fillStyle = '#64615c'
              ctx.beginPath()
              ctx.arc(t, s, 2.1, 0, pi * 2)
              ctx.fill()
              ctx.fillStyle = '#f3f3ea'
              ctx.fillRect(t - 1, s - 2, 2, 1)
            }
        }
        if (r.chance(0.25) && k !== 'steel' && k !== 'plank') {
          let a = x + r.f() * w,
            b = y
          ctx.strokeStyle = 'rgba(54,42,27,.43)'
          ctx.lineWidth = 0.85
          ctx.beginPath()
          ctx.moveTo(a, b)
          for (let j = 0; j < 12; j++) {
            a += r.real(-9, 9)
            b += r.real(1, 7)
            ctx.lineTo(a, b)
          }
          ctx.stroke()
        }
      }
  } else if (k === 'folio') {
    ctx.fillStyle = '#e2d4b2'
    ctx.fillRect(0, 0, n, n)
    ctx.fillStyle = '#473935'
    for (let i = 0; i < 28; i++) {
      let start = r.real(51, 68)
      const end = i % 6 === 5 ? r.real(225, 382) : 449
      while (start < end) {
        const L = r.real(19, 56),
          y = 55 + i * 14
        for (let x = start; x < start + L; x += r.real(2, 5)) {
          ctx.fillRect(x, y + r.real(-2, 2), 3, r.real(2, 10))
        }
        start += L + r.real(3, 14)
      }
    }
    ctx.fillStyle = '#8b3223'
    ctx.fillRect(55, 29, 249, 8)
    circle(ctx, 414, 444, 34)
    ctx.fill()
    ctx.strokeStyle = '#735e4e'
    ctx.lineWidth = 1.8
    ctx.strokeRect(32, 20, 448, 472)
  } else if (k === 'cloth' || k === 'rune') {
    ctx.fillStyle = k === 'cloth' ? '#d2b58d' : '#ffffffff'
    ctx.fillRect(0, 0, n, n)
    ctx.save()
    ctx.translate(n / 2, n * 0.42)
    mark(ctx, n * 0.86, k === 'cloth' ? '#fff5c9' : '#604d3d')
    ctx.restore()
    ctx.fillStyle = '#fff1c2'
    for (let x of [11, 21, n - 24, n - 14]) ctx.fillRect(x, 0, 3, n)
    for (let y of [n - 55, n - 46, 15]) ctx.fillRect(14, y, n - 28, 3)
  }
  // Seamless multiscale value noise and granular pores in linear tiling coordinates.
  const a = ctx.getImageData(0, 0, n, n),
    noise = new Float32Array(n * n)
  for (let k0 = 4; k0 <= 128; k0 *= 2) {
    let q = range(k0 * k0).map(() => r.f() - 0.5),
      s = k0 / n
    for (let i = 0; i < n; i++) {
      let z = i * s,
        j = z | 0,
        d = z - j,
        b = ((j + 1) % k0) * k0,
        u = j * k0
      for (let h = 0; h < n; h++) {
        let x = h * s,
          m = x | 0,
          e = x - m,
          t = (m + 1) % k0
        noise[i * n + h] +=
          ((1 - d) * (q[u + m] * (1 - e) + q[u + t] * e) + d * (q[b + m] * (1 - e) + q[b + t] * e)) *
          (k === 'steel' ? 8 : 19)
      }
    }
  }
  for (let i = 0; i < n * n; i++) {
    const delta = noise[i] + r.real(-14, 14) - (r.f() < 0.029 ? r.real(0, 65) : 0)
    a.data[4 * i] += delta
    a.data[4 * i + 1] += delta
    a.data[4 * i + 2] += delta
  }
  ctx.putImageData(a, 0, 0)
  const map = new T.CanvasTexture(c)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  cache.set(k, map)
  return map
}
export function finish(k: Surface) {
  if (k === 'lamp' || k === 'lume' || k === 'unlit')
    return new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })
  const metal = k === 'steel' || k === 'brass' || k === 'corrosion'
  const map = k === 'black' || hasTile(k) ? null : texture(k === 'brass' ? 'steel' : k)
  return enhanced(k, map, metal, k === 'cloth' ? T.DoubleSide : T.FrontSide)
}
export function glowTex() {
  const old = cache.get('glow')
  if (old) return old
  let c = document.createElement('canvas')
  c.width = c.height = 128
  let q = c.getContext('2d')!,
    g = q.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (let [n, a] of [
    [0, 1],
    [0.1, 0.72],
    [0.32, 0.19],
    [0.64, 0.05],
    [1, 0],
  ])
    g.addColorStop(n, 'rgba(255,255,255,' + a + ')')
  q.fillStyle = g
  q.fillRect(0, 0, 128, 128)
  let m = new T.CanvasTexture(c)
  cache.set('glow', m)
  return m
}
