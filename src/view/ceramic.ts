import { RNG, pi, tau, range, clamp } from '../core/math'
/** The four chapters of a coastal frieze share a tile palette and border.
 * A separate circular rose is reserved for glazing. */
export function enamel(q: CanvasRenderingContext2D, n: number, rose: boolean, chapter = 0) {
  const r = new RNG(rose ? 'rose' : 'ship/' + chapter)
  const gold = '#ebc179',
    azure = '#367f92',
    smoke = '#2f4b59',
    iron = '#252c32',
    amber = '#b3603a',
    milk = '#f1ddb5'
  const fill = (color: string) => {
    q.fillStyle = color
    q.fill()
  }
  const line = (w: number, tone = iron) => {
    q.strokeStyle = tone
    q.lineWidth = w
    q.stroke()
  }
  const ring = (radius: number, col: string, w: number, stroke = gold) => {
    q.beginPath()
    q.arc(0, 0, radius, 0, tau)
    fill(col)
    line(w, stroke)
  }
  const poly = (p: number[][], color: string, edge = iron, w = 2) => {
    q.beginPath()
    for (let [x, y] of p) q.lineTo(x, y)
    q.closePath()
    fill(color)
    line(w, edge)
  }
  q.save()
  q.scale(n / 512, n / 512)
  q.fillStyle = rose ? smoke : ['#b88966', '#944737', '#24394b', '#415b5c'][chapter]
  q.fillRect(0, 0, 512, 512)
  q.translate(256, 256)
  if (rose) {
    ring(247, iron, 4)
    ring(235, azure, 4)
    ring(197, smoke, 3)
    ring(179, '#903831', 6)
    for (let j = 0; j < 16; j++) {
      q.save()
      q.rotate((j * pi) / 8)
      q.beginPath()
      q.moveTo(0, 41)
      q.bezierCurveTo(-7, 75, -62, 116, 0, 188)
      q.bezierCurveTo(62, 116, 7, 75, 0, 41)
      fill(j % 2 ? milk : '#75b9bc')
      line(3)
      q.beginPath()
      q.moveTo(0, 48)
      q.bezierCurveTo(-4, 73, -47, 119, 0, 163)
      q.bezierCurveTo(47, 119, 4, 73, 0, 48)
      fill(j % 2 ? amber : '#194e80')
      line(2, gold)
      poly(
        [
          [-14, 112],
          [0, 70],
          [14, 112],
          [0, 141],
        ],
        j % 2 ? gold : '#aeccce',
      )
      q.translate(0, 215)
      ring(18, iron, 2)
      ring(13, j % 2 ? '#b15549' : azure, 1)
      for (let i = 0; i < 4; i++) {
        q.rotate(pi / 2)
        poly(
          [
            [0, 0],
            [-3, 5],
            [0, 12],
            [3, 5],
          ],
          milk,
          iron,
          1,
        )
      }
      q.restore()
    }
    ring(66, amber, 3)
    ring(58, smoke, 4)
    for (let i = 0; i < 8; i++) {
      q.rotate(pi / 4)
      poly(
        [
          [0, 0],
          [-11, -17],
          [0, -53],
          [11, -17],
        ],
        gold,
      )
    }
    ring(16, milk, 2, iron)
  } else {
    q.save()
    q.translate([53, 12, -112, 49][chapter], [-31, -109, -97, -42][chapter])
    for (let j = 0; j < 48; j++) {
      q.rotate(tau / 48)
      poly(
        [
          [-4, -46],
          [0, j % 3 ? -142 : -182],
          [4, -46],
        ],
        '#dbc28c',
        '#af8756',
        0.66,
      )
    }
    ring(59, gold, 3, smoke)
    ring(51, milk, 2, amber)
    q.restore()
    for (let j = 0; j < 3; j++) {
      const y = 30 + 31 * j
      poly(
        [
          [-256, y],
          [-219, y - 94],
          [-174, y - 84],
          [-151, y - 52],
          [-116, y],
          [-85, y - 41],
          [75, y + 35],
          [172, y - 46],
          [230, y - 105],
          [256, y - 67],
          [256, 186],
          [-256, 165],
        ],
        [smoke, '#59817d', azure][j],
      )
    }
    for (let y = 53; y < 230; y += 22)
      for (let i = -3; i <= 3; i++) {
        q.save()
        q.translate(i * 92 + Math.cos(y + chapter * 0.5) * 38, y)
        q.beginPath()
        q.moveTo(-64, 21)
        q.bezierCurveTo(-24, 13, -14, -19, 4, -8)
        q.bezierCurveTo(-2, -12, 14, 23, 66, 21)
        q.lineTo(66, 34)
        q.lineTo(-64, 34)
        q.closePath()
        fill(r.pick([smoke, azure, '#5b8787', '#305464']))
        line(1.7, milk)
        q.restore()
      }
    q.save()
    if (chapter === 0) {
      q.translate(-23, 51)
      poly(
        [
          [-128, -21],
          [-76, 38],
          [57, 44],
          [132, -33],
          [74, -4],
          [-44, -4],
        ],
        '#482d25',
        gold,
        3,
      )
      for (let [x, y] of [
        [-60, -107],
        [8, -164],
        [77, -106],
      ]) {
        q.fillStyle = '#332f2b'
        q.fillRect(x - 2, y, 4, -y)
        poly(
          [
            [x, y],
            [x + 51, y + 7],
            [x, y + 15],
          ],
          amber,
        )
        poly(
          [
            [x - 3, y + 14],
            [x + 41, -45],
            [x - 42, -32],
          ],
          milk,
          smoke,
        )
        poly(
          [
            [x - 3, y + 27],
            [x - 3, -41],
            [x - 35, -37],
          ],
          amber,
          amber,
        )
      }
    } else if (chapter === 1) {
      // A stepped port and high beacon. Smaller towers echo the grid below the landmark.
      for (let x = -165; x <= 165; x += 34) {
        const h = r.int(18, 62) + 85 * (1 - Math.abs(x) / 175)
        q.fillStyle = r.pick(['#bb8851', '#d3a965', '#7b563b'])
        q.fillRect(x, 85 - h, 32, h)
        poly(
          [
            [x - 4, 85 - h],
            [x + 16, 60 - h],
            [x + 36, 85 - h],
          ],
          smoke,
          gold,
          2,
        )
        for (let y = 98 - h; y < 68; y += 21)
          for (let j = 0; j < 3; j++) {
            q.fillStyle = r.chance(0.14) ? milk : iron
            q.fillRect(x + 5 + 9 * j, y, 4, 9)
          }
      }
      poly(
        [
          [-40, 90],
          [-20, -98],
          [28, -98],
          [52, 90],
        ],
        '#e3bb76',
        iron,
        4,
      )
      poly(
        [
          [-28, -103],
          [5, -176],
          [36, -103],
        ],
        iron,
        gold,
        3,
      )
      for (let y = -99; y <= 71; y += 36) {
        q.fillStyle = smoke
        q.fillRect(-8, y + 6, 22, 23)
        q.fillStyle = amber
        q.fillRect(-37 - (y + 100) * 0.07, y, 82 + (y + 100) * 0.13, 5)
      }
      q.fillStyle = milk
      q.fillRect(-10, -93, 26, 26)
      for (let side of [-1, 1])
        poly(
          [
            [side * 16, -78],
            [side * 209, -89],
            [side * 184, -64],
          ],
          gold,
          gold,
          1,
        )
      for (let j = 0; j < 55; j++) {
        const x = r.real(-190, 187),
          y = 98 + r.real(0, 91)
        q.fillStyle = r.pick([smoke, azure, gold])
        q.fillRect(x, y, r.real(6, 47), r.int(1, 5))
      }
    } else if (chapter === 2) {
      // A whale in a dark sea, ringed with small constellations.
      q.translate(-17, 28)
      q.beginPath()
      q.moveTo(-148, 4)
      q.bezierCurveTo(-123, -78, 12, -76, 125, 23)
      q.quadraticCurveTo(155, 54, 177, -21)
      q.bezierCurveTo(150, -40, 144, -57, 136, -83)
      q.quadraticCurveTo(181, -81, 191, -52)
      q.quadraticCurveTo(214, -80, 239, -79)
      q.quadraticCurveTo(230, -38, 195, -20)
      q.bezierCurveTo(159, 73, 164, 82, 42, 63)
      q.bezierCurveTo(-55, 49, -146, 109, -148, 4)
      fill('#173244')
      line(4, gold)
      q.beginPath()
      q.moveTo(-136, 19)
      q.quadraticCurveTo(-119, 49, 5, 36)
      q.quadraticCurveTo(-108, 93, -136, 19)
      fill(milk)
      line(1.5, gold)
      q.beginPath()
      q.arc(-88, 3, 5, 0, tau)
      fill(milk)
      q.beginPath()
      q.moveTo(-2, 17)
      q.quadraticCurveTo(8, 74, 79, 86)
      q.quadraticCurveTo(46, 34, 56, 17)
      fill(azure)
      line(3, gold)
      for (let j = 0; j < 38; j++) {
        let x = r.real(-93, 14)
        q.fillStyle = azure
        q.fillRect(x, -14 + r.real(-17, 11), 4, 4)
      }
      for (let j = 0; j < 8; j++) {
        q.beginPath()
        q.moveTo(-43, -56)
        q.quadraticCurveTo(-44, -140, -130 + j * 20, -100)
        line(1.6, milk)
      }
      for (let j = 0; j < 30; j++) {
        let x = r.real(-190, 220),
          y = r.real(-212, -118)
        poly(
          [
            [x - 4, y],
            [x, y + 6],
            [x + 4, y],
            [x, y - 6],
          ],
          milk,
          gold,
          1,
        )
      }
    } else {
      // Copper astrolabe over the horizon.
      q.translate(0, -16)
      ring(162, smoke, 5)
      ring(149, iron, 2)
      ring(124, azure, 4)
      for (let i = 0; i < 64; i++) {
        q.rotate(tau / 64)
        q.fillStyle = i % 4 ? milk : gold
        q.fillRect(-1.6, 128, 3.2, i % 4 ? 9 : 16)
      }
      for (let k = 0; k < 8; k++) {
        q.rotate(pi / 4)
        poly(
          [
            [-23, 29],
            [0, 118],
            [22, 29],
            [0, 14],
          ],
          k % 2 ? amber : milk,
          gold,
          2,
        )
        poly(
          [
            [0, 25],
            [0, 112],
            [20, 33],
          ],
          smoke,
          iron,
          1,
        )
        q.beginPath()
        q.arc(39, 101, 6, 0, tau)
        fill(iron)
        line(1.4, gold)
      }
      ring(37, iron, 3)
      ring(28, amber, 2)
      ring(8, milk, 2)
      for (let j = 0; j < 4; j++) {
        q.rotate(pi / 2)
        q.save()
        q.translate(0, 163)
        ring(14, amber, 1)
        q.restore()
      }
    }
    q.restore()
    for (let i = 0; i < (chapter === 2 ? 0 : 17); i++) {
      let x = r.real(-245, 245),
        y = r.real(-199, -135)
      q.beginPath()
      q.moveTo(x - 13, y)
      q.quadraticCurveTo(x - 6, y, x, y + 8)
      q.quadraticCurveTo(x + 5, y, x + 13, y)
      line(1.8, smoke)
    }
  }
  for (let side = 0; side < 4; side++) {
    q.rotate(pi / 2)
    q.fillStyle = iron
    q.fillRect(-256, -256, 512, 27)
    q.fillStyle = gold
    q.fillRect(-256, -252, 512, 2)
    q.fillRect(-256, -233, 512, 2)
    for (let i = 0; i < 20; i++) {
      let x = -250 + i * 25
      poly(
        [
          [x, -242],
          [x + 12, -249],
          [x + 24, -242],
          [x + 12, -235],
        ],
        i % 2 ? amber : azure,
        gold,
        1.6,
      )
    }
  }
  q.restore()
  // Fractured edges and lost tesserae expose a granular bed of mortar.
  if (!rose) {
    const count = r.int(6, 16)
    for (let k = 0; k < count; k++) {
      const cx = r.real(0, n),
        cy = r.real(0, n)
      let x = cx,
        y = cy
      for (let j = 0; j < r.int(10, 28); j++) {
        x = clamp(x + r.real(-10, 10), cx - 37, cx + 37)
        y = clamp(y + r.real(-9, 9), cy - 28, cy + 28)
        q.fillStyle = r.pick(['rgba(65,61,52,.84)', 'rgba(93,75,64,.68)', 'rgba(41,48,47,.69)'])
        q.fillRect(x, y, r.real(3, 14), r.real(5, 18))
      }
    }
  }
  const s = rose ? 8 : 5
  for (let i = -0.5; i < 512 / s; i++)
    for (let j = -0.5; j < 512 / s; j++) {
      const d = n / 512,
        x = i * s * d,
        y = j * s * d
      q.strokeStyle = 'rgba(48,39,27,.51)'
      q.lineWidth = 1.1
      q.strokeRect(x, y, s * d, s * d)
      q.fillStyle = r.chance(0.034)
        ? 'rgba(69,68,61,.74)'
        : r.chance(0.47)
          ? 'rgba(36,28,23,.11)'
          : 'rgba(255,235,195,.085)'
      q.fillRect(x, y, s * d, s * d)
    }
  for (let j = 0; j < 11; j++) {
    q.beginPath()
    let x = r.f() * n,
      y = r.chance(0.5) ? 0 : n,
      m = y === 0 ? 1 : -1
    q.moveTo(x, y)
    for (let i = 0; i < r.int(16, 51); i++) {
      x += r.real(-8, 8)
      y += m * r.real(2, 7)
      q.lineTo(x, y)
    }
    line(1.4, 'rgba(37,34,28,.54)')
  }
}
