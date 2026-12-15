import { bakeStudy } from '../src/view/study'
import type { Result } from '../src/evaluate/evaluate'
import { writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
export function lighting(a: Result, path: string, count = 44, pitch = 1.68) {
  const { data, blue, red, ...meta } = bakeStudy(a, count, pitch)
  const basis = Buffer.concat([data, blue, red])
  let info = { ...meta, hash: a.metrics.worldHash, sha256: createHash('sha256').update(basis).digest('hex') }
  writeFileSync(path + '/lighting.bin', basis)
  writeFileSync(path + '/lighting.json', JSON.stringify(info, null, 2))
  return info
}
