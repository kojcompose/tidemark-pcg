import * as T from 'three'
import type { World } from '../core/types'
import { v, add, place, perp, up, pi, tau, mix } from '../core/math'
import { distortion } from '../world/shape'
import { Batch, xyz } from './batch'
const iron = 0x524d42,
  patina = 0x46615f,
  bronze = 0xb78959
/** Alternating links are reeved in and out at a fixed pitch. The last
 * shackle tracks the actual deck transform, including during lowering. */
export function drawgear(root: T.Group, w: World, fixed: Batch, deck: Batch) {
  const { a, b, width, n, length } = w.bridge
  const axis = perp(n),
    D = distortion(w.g)
  const hinge = xyz(D.map(add(a, n, 0.78))),
    axle = xyz(axis)
  const chains: ((v: number) => void)[] = []
  const links = new T.TorusGeometry(0.061, 0.017, 5, 12)
  links.scale(1, 1.64, 1)
  const linksMetal = new T.MeshStandardMaterial({ color: 0x594f44, metalness: 0.68, roughness: 0.48 })
  const upAxis = new T.Vector3(0, 1, 0),
    spin = new T.Quaternion().setFromAxisAngle(upAxis, pi * 0.5)
  const bracket = new T.Object3D()
  for (const s of [-1, 1]) {
    const eye = place(a, n, -0.14, s * (width * 0.5 + 0.5), 2.892)
    const end = place(b, n, -0.67, s * (width * 0.5 + 0.039), -0.179)
    for (const k of [-1, 1]) {
      const x = add(eye, axis, k * 0.259)
      fixed.tube(x, add(x, axis, 0.032 * k), 0.31, iron, 'steel', 20)
      fixed.tube(x, add(x, axis, 0.045 * k), 0.126, bronze, 'corrosion', 12)
      for (let j = 0; j < 8; j++) {
        const y = up(add(x, n, Math.sin((j * pi) / 4) * 0.241), Math.cos((j * pi) / 4) * 0.241)
        fixed.tube(y, add(y, axis, 0.06 * k), 0.031, bronze, 'brass', 6)
      }
    }
    fixed.tube(add(eye, axis, -0.235), add(eye, axis, 0.235), 0.211, patina, 'corrosion', 16)
    for (let k = -2; k <= 2; k++) fixed.ring(add(eye, axis, 0.083 * k), axis, 0.22, 0.029, iron, 'steel', 16)
    fixed.bar(place(eye, n, -0.046, 0, -1.14), add(eye, n, 0.33), 0.103, 0.126, bronze, 'brass')
    deck.box(end, n, 0.26, 0.394, 0.37, iron, 'steel')
    deck.ring(end, n, 0.149, 0.038, bronze, 'brass')
    const A = xyz(D.map(eye)),
      J = xyz(D.map(end)).sub(hinge)
    const batch = new T.InstancedMesh(links, linksMetal, Math.ceil((length + 4) / 0.128))
    batch.name = 'Hoisting chain'
    batch.castShadow = true
    batch.receiveShadow = true
    batch.frustumCulled = false
    root.add(batch)
    chains.push((progress) => {
      const B = J.clone()
        .applyAxisAngle(axle, (1 - progress) * pi * 0.5)
        .add(hinge)
      const d = A.distanceTo(B),
        sag = Math.min(0.37, 0.031 * d)
      const count = Math.max(2, Math.round(d / 0.139))
      batch.count = count
      const tangent = B.clone().sub(A)
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count
        bracket.position.lerpVectors(A, B, t)
        bracket.position.y -= 4 * sag * t * (1 - t)
        const u = tangent.clone()
        u.y -= 4 * sag * (1 - 2 * t)
        bracket.quaternion.setFromUnitVectors(upAxis, u.normalize())
        if (i & 1) bracket.quaternion.multiply(spin)
        bracket.updateMatrix()
        batch.setMatrixAt(i, bracket.matrix)
      }
      batch.instanceMatrix.needsUpdate = true
    })
    const edge = (x: number, y: number) => place(a, n, x, s * (width * 0.5 - 0.006), y)
    const spans = Math.max(3, Math.ceil((length - 1.02) / 1.19))
    for (let i = 0; i < spans; i++) {
      const x = 0.56 + (i * (length - 1.12)) / spans,
        z = 0.56 + ((i + 1) * (length - 1.12)) / spans
      const u = (x + z) * 0.5
      deck.bar(edge(x, -0.17), edge(z, 0.665), 0.047, 0.062, 0x777468, 'steel')
      deck.bar(edge(x, 0.665), edge(z, -0.17), 0.047, 0.062, 0x777468, 'steel')
      deck.ring(edge(u, 0.265), axis, 0.108, 0.019, bronze, 'brass')
      for (const y of [-0.17, 0.265, 0.666])
        deck.tube(edge(x, y), add(edge(x, y), axis, s * 0.08), 0.039, bronze, 'brass', 6)
      deck.bar(edge(x, -0.26), edge(z, -0.26), 0.086, 0.12, iron, 'steel')
    }
  }
  const brace = (x: number, s: number) => place(a, n, x, s * (width * 0.5 - 0.24), -0.369)
  for (let j of [-1, 1]) {
    deck.bar(brace(0.063, j), brace(length - 0.063, j), 0.129, 0.15, iron, 'steel')
    deck.bar(brace(0.22, j), brace(length - 0.22, -j), 0.182, 0.175, 0x715033, 'plank')
  }
  let prev = -1
  return (t: number) => {
    if (t === prev) return
    prev = t
    for (const update of chains) update(t)
  }
}
