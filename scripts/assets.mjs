import { mkdirSync, readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { FloatType } from 'three'
// Optional, for repacking the CC0 sources. Playing, building and testing read
// the local prepacked assets. There are no network calls in the game.
const dir = 'assets/',
  temp = '.dev/pbr/'
mkdirSync(dir, { recursive: true })
mkdirSync(temp, { recursive: true })
const library = JSON.parse(readFileSync(dir + 'sources.json', 'utf8'))
const digest = (s, method = 'sha256') => createHash(method).update(s).digest('hex')
let out = {}
for (const item of library) {
  const path = temp + item.name
  if (!existsSync(path)) {
    const r = await fetch(item.url, { headers: { 'User-Agent': 'Tidemark-architect-4.1/offline-repacking' } })
    if (!r.ok) throw Error('Could not get ' + item.asset + ' ' + r.status)
    writeFileSync(path, Buffer.from(await r.arrayBuffer()))
  }
  const buf = readFileSync(path)
  if (digest(buf, 'md5') !== item.md5) throw Error('Digest mismatch for ' + item.name)
  const key = item.asset
  if (!out[key]) out[key] = { page: item.source }
  if (item.part === 'hdri') {
    copyFileSync(path, dir + 'atmosphere.hdr')
    const a = new HDRLoader()
      .setDataType(FloatType)
      .parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length))
    let sun = 0,
      high = -1,
      sum = 0,
      total = 0
    for (let j = 0; j < a.height / 2; j++)
      for (let i = 0; i < a.width; i++) {
        const k = j * a.width + i,
          L = a.data[k * 4] * 0.2126 + a.data[k * 4 + 1] * 0.7152 + a.data[k * 4 + 2] * 0.0722
        if (L > high) {
          sun = k
          high = L
        }
        sum += Math.min(4, L)
        total++
      }
    out[key].hdri = {
      file: 'atmosphere.hdr',
      sha256: digest(buf),
      u: ((sun % a.width) + 0.5) / a.width,
      v: 1 - (Math.floor(sun / a.width) + 0.5) / a.height,
      max: high,
      mean: sum / total,
    }
    console.log(key, out[key].hdri)
    continue
  }
  const suffix = { Diffuse: 'color', nor_gl: 'normal', arm: 'orm' }[item.part]
  const width = item.part === 'arm' ? 512 : item.name.includes('2k') ? 1536 : 768
  const file = key + '-' + suffix + (suffix === 'normal' ? '.jpg' : '.webp')
  const img = sharp(buf).resize(width, width)
  const data = await (
    suffix === 'normal'
      ? img.jpeg({ quality: 85, chromaSubsampling: '4:4:4' })
      : img.webp({ quality: suffix === 'color' ? 86 : 75 })
  ).toBuffer()
  writeFileSync(dir + file, data)
  let means = (await sharp(data).stats()).channels.slice(0, 3).map((c) => Math.round(c.mean))
  out[key][suffix] = { file, width, sha256: digest(data), means }
  if (suffix === 'color') console.log(key, means)
}
writeFileSync(dir + 'manifest.json', JSON.stringify(out, null, 2) + '\n')
