import * as T from 'three'
import { Body, World, Flags, live } from '../core/types'
import { distortion } from '../world/shape'
import { surfaces, renderQuads } from '../world/surfaces'

/** L0 inspection renderer. Rebuild all solid faces independently of the
 * dressed mesh selection, even where the latter uses a scanned object.
 * Signed world-space grid lines are spaced at one metre. */
export function graybox(w: World) {
  const group = new T.Group(),
    D = distortion(w.g)
  const layers = new Map<string, { body: Body; p: number[]; c: number[]; index: number[] }>()
  const switches: { body: Body; model: T.Mesh }[] = []
  for (const f of surfaces(w)) {
    const b = w.bodies[f.b]
    if (b.role === 'lift' && b.lift === 1) continue
    const key = [b.hide, b.need, b.lift, b.wetOnly, b.role === 'lift'].join('.')
    let part = layers.get(key)
    if (!part) {
      part = { body: b, p: [], c: [], index: [] }
      layers.set(key, part)
    }
    const color = new T.Color(
      b.pick
        ? 0xc77b5f
        : b.role === 'takeoff'
          ? 0x7eb9b6
          : b.role === 'ramp'
            ? 0xb8d3c7
            : b.need || b.hide || b.lift != null
              ? 0x557f8d
              : f.walk
                ? 0xeaece7
                : f.top
                  ? 0x576269
                  : 0x909b9d,
    )
    for (const vertices of renderQuads(f, D)) {
      const i = part.p.length / 3
      for (const p of vertices) {
        part.p.push(p.x, p.y, p.z)
        part.c.push(color.r, color.g, color.b)
      }
      part.index.push(i, i + 1, i + 2, i, i + 2, i + 3)
    }
  }
  for (const data of layers.values()) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(data.p, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(data.c, 3))
    g.setIndex(data.index)
    g.computeVertexNormals()
    g.computeBoundingSphere()
    const m = new T.MeshStandardMaterial({
      vertexColors: true,
      metalness: 0,
      roughness: 0.96,
      envMapIntensity: 0.073,
      side: T.DoubleSide,
    })
    m.onBeforeCompile = (s) => {
      s.vertexShader =
        'varying vec3 metricPosition;\n' +
        s.vertexShader.replace(
          '#include <worldpos_vertex>',
          `
    #include <worldpos_vertex>
    metricPosition=(modelMatrix*vec4(transformed,1.)).xyz;
   `,
        )
      s.fragmentShader =
        'varying vec3 metricPosition;\n' +
        s.fragmentShader.replace(
          '#include <color_fragment>',
          `
    #include <color_fragment>
    vec3 grid=abs(fract(metricPosition-.5)-.5)/max(fwidth(metricPosition),vec3(.0001));
    vec3 lines=1.-smoothstep(vec3(.1),vec3(.85),grid);
    vec3 n=fwidth(metricPosition);
    lines*=smoothstep(vec3(.00008),vec3(.002),n);
    float width=max(lines.x,max(lines.y,lines.z));
    diffuseColor.rgb*=1.-.31*width;
    totalEmissiveRadiance+=diffuseColor.rgb*.047;
   `,
        )
    }
    const model = new T.Mesh(g, m)
    model.receiveShadow = true
    model.castShadow = true
    switches.push({ body: data.body, model })
    group.add(model)
  }
  function update(f: Flags) {
    for (const { body, model } of switches) {
      model.visible = body.role === 'lift' || live(body, f)
      if (body.role === 'lift') model.position.y = 5 * f.lift
    }
  }
  return { group, update }
}
