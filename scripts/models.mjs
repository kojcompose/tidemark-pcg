// Repack the attributed CC0 meshes for embedded, offline use. The manifest
// pins each source by MD5 and every distributable by SHA-256.
import { MeshoptSimplifier as simplify } from 'meshoptimizer'
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
const cfg = {
  shrub_02: ['copse', 2, 3600, 768],
  shrub_03: ['weed', 2, 1070, 512],
  grass_medium_02: ['tuft', 1, 480, 384],
  moss_01: ['moss', 3, 28, 384],
  fern_02: ['fern', 2, 680, 512],
  gothic_statue: ['effigy', 0, 7700, 1024],
  wooden_crate_01: ['chest', 0, 2440, 640],
  wine_barrel_01: ['cask', 0, 1190, 640],
  rock_moss_set_01: ['rock', 3, 1060, 640],
  coast_rocks_05: ['shore', 1, 3800, 768],
  Lantern_01: ['lamp', 0, 2550, 512],
  GothicCabinet_01: ['armoire', 0, 4000, 768],
}
const dir = 'assets/',
  temp = '.dev/models/'
mkdirSync(temp, { recursive: true })
const db = JSON.parse(readFileSync(dir + 'model-sources.json', 'utf8')),
  output = {}
const sha = (buf, method = 'sha256') => createHash(method).update(buf).digest('hex')
const form = (name, b) => {
  writeFileSync(dir + name, b)
  return { file: name, bytes: b.length, sha256: sha(b) }
}
await simplify.ready
for (const [asset, files] of Object.entries(db)) {
  const [label, n, target, size] = cfg[asset]
  for (let f of files) {
    if (!existsSync(temp + f.name)) {
      let r = await fetch(f.url, { headers: { 'User-Agent': 'Tidemark-architect-4.1/offline-repacking' } })
      if (!r.ok) throw Error('Download failed ' + r.status + ' ' + f.name)
      writeFileSync(temp + f.name, Buffer.from(await r.arrayBuffer()))
    }
    if (sha(readFileSync(temp + f.name), 'md5') !== f.md5) throw Error('Checksum mismatch ' + f.name)
  }
  const find = (q) => files.find((f) => f.name.includes(q))?.name
  const read = (q) => readFileSync(temp + find(q))
  const gltf = JSON.parse(read('.gltf')),
    bin = read('.bin')
  const data = (id) => {
    const a = gltf.accessors[id],
      b = gltf.bufferViews[a.bufferView]
    const Type = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType]
    const count = { VEC2: 2, VEC3: 3, SCALAR: 1 }[a.type]
    if (!Type || !count || (b.byteStride && b.byteStride !== count * Type.BYTES_PER_ELEMENT))
      throw Error('Unexpected glTF stream in ' + asset)
    return new Type(bin.buffer, bin.byteOffset + (a.byteOffset || 0) + (b.byteOffset || 0), count * a.count)
  }
  const groups = [],
    records = [],
    leaf = !!find('_alpha_')
  const nodes = gltf.nodes.filter((a) => a.mesh != null)
  const batches = n ? nodes.slice(0, n).map((z) => [z]) : [nodes]
  for (const batch of batches) {
    const pos = [],
      norm = [],
      uv = [],
      ids = []
    for (const node of batch) {
      const mesh = gltf.meshes[node.mesh]
      for (const prim of mesh.primitives) {
        if (prim.material > 0) continue
        const at = prim.attributes,
          s = pos.length / 3
        const p = data(at.POSITION),
          m = data(at.NORMAL),
          u = data(at.TEXCOORD_0),
          ix = data(prim.indices)
        for (let i = 0; i < ix.length; i++) ids.push(ix[i] + s)
        for (const [k, arr] of [
          [p, pos],
          [m, norm],
          [u, uv],
        ])
          for (let d = 0; d < k.length; d++) arr.push(k[d])
      }
    }
    if (!pos.length) continue
    const p = new Float32Array(pos),
      before = ids.length / 3
    const [ix, err] = simplify.simplify(Uint32Array.from(ids), p, 3, Math.min(before, target) * 3, 0.012, [])
    const [remap, N] = simplify.compactMesh(ix)
    if (N >= 65536) throw Error('Model needs 32 bit indices ' + asset)
    const attrs = new Float32Array(N * 8)
    let lo = Array(8).fill(Infinity),
      hi = Array(8).fill(-Infinity)
    for (let i = 0; i < remap.length; i++) {
      if (remap[i] === 0xffffffff) continue
      const k = remap[i]
      for (let j = 0; j < 8; j++) {
        const value = j < 3 ? pos[3 * i + j] : j < 6 ? norm[3 * i + j - 3] : uv[2 * i + j - 6]
        attrs[k * 8 + j] = value
        lo[j] = Math.min(lo[j], value)
        hi[j] = Math.max(hi[j], value)
      }
    }
    const span = hi.map((d, i) => d - lo[i])
    const bits = new Uint16Array(N * 8)
    for (let j = 0; j < 8; j++)
      for (let i = 0; i < N; i++)
        bits[i + N * j] = Math.round((65535 * (attrs[8 * i + j] - lo[j])) / (span[j] || 1))
    const idx = Uint16Array.from(ix)
    records.push(Buffer.from(bits.buffer), Buffer.from(idx.buffer))
    groups.push({ vertices: N, indices: ix.length, lo, span, error: err, sourceTriangles: before })
  }
  const mesh = form('mesh-' + label + '.bin', deflateSync(Buffer.concat(records), { level: 9 }))
  const pack = async (key, s, src, mask) => {
    const img = sharp(read(src)).resize(s, s, { fit: 'fill' })
    if (mask) {
      const ch = await sharp(read('_alpha_')).resize(s, s, { fit: 'fill' }).extractChannel(0).raw().toBuffer()
      img.joinChannel(ch, { raw: { width: s, height: s, channels: 1 } })
    }
    const info = await img
      .webp({ quality: key === 'color' ? 87 : key === 'normal' ? 86 : 72, alphaQuality: 94 })
      .toBuffer()
    return form('mesh-' + label + '-' + key + '.webp', info)
  }
  const color = await pack('color', size, '_diff_', leaf)
  const normal = await pack('normal', Math.min(640, size), '_nor_gl_')
  const orm = await pack('orm', 384, find('_arm_') ? '_arm_' : '_rough_')
  output[label] = { asset, page: files[0].source, leaf, groups, mesh, color, normal, orm }
  console.log(
    asset,
    groups.map((g) => [g.sourceTriangles, g.indices / 3, Math.round(g.error * 10000) / 1e4]),
    [mesh, color, normal, orm].reduce((a, b) => a + b.bytes, 0),
  )
}
writeFileSync(dir + 'models.json', JSON.stringify(output, null, 2) + '\n')
