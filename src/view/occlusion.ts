import * as T from 'three'
import { P, up, round, V } from '../core/math'
import { Player } from '../motion/player'
import { Collision } from '../motion/collision'
import { inputs, Pulse } from '../motion/replay'

type Probe = { id: number; pt: T.Vector3; r: number; band: string }
type Incident = { name: string; tick: number; band: string; d: number; at: number[]; face: number[] }
/** Offline view audit of the actual GPU-bound triangles, including transformed
 * scanned assets. It never feeds back into movement, state or visibility.
 * Moving mechanisms, translucent effects and water are out of scope here. */
export function clearanceAudit(c: Collision, rows: Pulse[], roots: T.Object3D[]) {
  const player = new Player(c)
  const grid = new Map<number, Probe[]>()
  let unique = 0,
    ticks = 0
  const seen = new Set<string>(),
    strikes = new Set<string>()
  const cell = (n: number) => Math.floor(n / 1.65)
  const id = (x: number, y: number, z: number) => x + 256 * (y + z * 256)
  const bounds = new T.Box3()
  const add = (pt: V, r: number, band: string) => {
    const key = band + ';' + pt.x + ',' + pt.y + ',' + pt.z
    if (seen.has(key)) return
    seen.add(key)
    unique++
    const p = { id: ticks, pt: new T.Vector3(pt.x, pt.y, pt.z), r, band }
    bounds.expandByPoint(new T.Vector3(pt.x - r, pt.y - r, pt.z - r))
    bounds.expandByPoint(new T.Vector3(pt.x + r, pt.y + r, pt.z + r))
    for (let i = cell(pt.x - r); i <= cell(pt.x + r); i++)
      for (let j = cell(pt.y - r); j <= cell(pt.y + r); j++)
        for (let k = cell(pt.z - r); k <= cell(pt.z + r); k++) {
          const h = id(i, j, k),
            array = grid.get(h) ?? []
          array.push(p)
          grid.set(h, array)
        }
  }
  for (const i of inputs(rows)) {
    player.tick(i)
    ticks++
    const point = c.warp.map(player.p)
    add(up(point, P.eye), 0.149, 'eye')
    add(up(point, 0.93), 0.223, 'torso')
  }
  let meshes = 0,
    triangles = 0,
    candidates = 0,
    malformed = 0,
    tests = 0,
    camera = 0,
    torso = 0
  const incidents: Incident[] = []
  const point = new T.Vector3(),
    victim = new T.Triangle()
  const view = new T.Matrix4(),
    world = new T.Matrix4()
  function audit(mesh: T.Mesh, name: string) {
    const b = mesh.geometry.attributes.position,
      idx = mesh.geometry.index
    if (!b) return
    const count = idx?.count ?? b.count
    const vertex = (j: number) => (idx ? idx.getX(j) : j)
    const inst = mesh instanceof T.InstancedMesh ? mesh : undefined
    const pos = Array.from({ length: b.count }, () => new T.Vector3())
    for (let m = 0; m < (inst?.count ?? 1); m++) {
      if (inst) {
        inst.getMatrixAt(m, view)
        world.multiplyMatrices(mesh.matrixWorld, view)
      } else world.copy(mesh.matrixWorld)
      meshes++
      for (let j = 0; j < b.count; j++) pos[j].fromBufferAttribute(b, j).applyMatrix4(world)
      for (let j = 0; j + 2 < count; j += 3) {
        triangles++
        const a = pos[vertex(j)],
          b = pos[vertex(j + 1)],
          d = pos[vertex(j + 2)]
        if (!a || !b || !d || !Number.isFinite(a.x + a.y + a.z + b.x + b.y + b.z + d.x + d.y + d.z)) {
          malformed++
          continue
        }
        const x0 = Math.min(a.x, b.x, d.x),
          x1 = Math.max(a.x, b.x, d.x),
          y0 = Math.min(a.y, b.y, d.y),
          y1 = Math.max(a.y, b.y, d.y),
          z0 = Math.min(a.z, b.z, d.z),
          z1 = Math.max(a.z, b.z, d.z)
        if (
          y1 < bounds.min.y ||
          y0 > bounds.max.y ||
          x1 < bounds.min.x ||
          z1 < bounds.min.z ||
          x0 > bounds.max.x ||
          z0 > bounds.max.z
        )
          continue
        for (let x = cell(x0); x <= cell(x1); x++)
          for (let y = cell(y0); y <= cell(y1); y++)
            for (let z = cell(z0); z <= cell(z1); z++) {
              const arr = grid.get(id(x, y, z))
              if (!arr) continue
              candidates += arr.length
              for (const t of arr) {
                const p = t.pt,
                  r = t.r
                if (
                  p.x < x0 - r ||
                  p.x > x1 + r ||
                  p.y < y0 - r ||
                  p.y > y1 + r ||
                  p.z < z0 - r ||
                  p.z > z1 + r
                )
                  continue
                tests++
                victim.set(a, b, d).closestPointToPoint(p, point)
                const delta = p.distanceTo(point)
                if (delta >= r || !Number.isFinite(delta)) continue
                const key = t.id + '/' + t.band
                if (strikes.has(key)) continue
                strikes.add(key)
                if (t.band === 'eye') camera++
                else torso++
                if (incidents.length < 100)
                  incidents.push({
                    name,
                    tick: t.id,
                    band: t.band,
                    d: round(delta),
                    at: p.toArray().map((n) => round(n, 3)),
                    face: point.toArray().map((n) => round(n, 3)),
                  })
              }
            }
      }
    }
  }
  for (const root of roots) {
    root.updateWorldMatrix(true, true)
    root.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      const name = o.name ?? ''
      if (name.startsWith('L2') || name.startsWith('fittings')) audit(o, name)
    })
  }
  return {
    ticks,
    unique,
    meshes,
    triangles,
    candidates,
    tests,
    malformed,
    camera,
    torso,
    incidents,
    ok: camera + torso + malformed === 0 && unique > 0 && triangles > 0,
  }
}
