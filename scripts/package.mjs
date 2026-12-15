import { readFileSync, writeFileSync, readdirSync, lstatSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { deflateRawSync, crc32 } from 'node:zlib'
import { strict as assert } from 'node:assert'
const root = 'Tidemark-v4.1'
const signature = 'SHA256SUMS.txt'
const utf8 = (p) => readFileSync(p, 'utf8').replace(/^\ufeff/, '')
const read = (p) => JSON.parse(utf8(p))
const sha = (data) => createHash('sha256').update(data).digest('hex')
const digest = (p) => sha(readFileSync(p))
const checkPath = (path) => {
  assert.ok(
    !path.startsWith('/') &&
      !path.includes('\\') &&
      !path.includes(':') &&
      !path.includes('\n') &&
      !path.split('/').some((x) => !x || x === '..' || x === '.'),
    path,
  )
  assert.ok(!lstatSync(path).isSymbolicLink(), path)
}
const inputs = new Set()
function add(path) {
  checkPath(path)
  if (lstatSync(path).isDirectory()) {
    for (const child of readdirSync(path)) add(path + '/' + child)
  } else {
    assert.ok(lstatSync(path).isFile(), path)
    inputs.add(path)
  }
}
const browser = read('reports/browser.json'),
  links = read('reports/links.json')
assert.equal(browser.sha256, digest('dist/index.html'), 'Game has changed since browser run')
assert.equal(links.game, browser.sha256)
assert.equal(links.report, digest('reports/index.html'), 'Report has changed since link run')
assert.ok([browser, links].every((x) => !x.errors.length && !x.remote.length))
assert.ok(browser.routes.every((x) => x.finished) && browser.clearances.every((x) => x.ok))
assert.equal(browser.routes.length, links.recordings.length)
const index = read('cases/index.json')
assert.deepEqual(
  index.map((x) => x.id),
  read('archive/run.json').finalists,
)
assert.equal(links.tabs.length, index.length * 6)
const guide = read('archive/guidance.json')
assert.ok(guide.summary.cases.failures.length === 0)
for (const path of [
  '.gitignore',
  'README.md',
  'ENGINE.md',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'assets',
  'src',
  'scripts',
  'tests',
  'configs',
  'cases/index.json',
  'dist/index.html',
  'reports/index.html',
  'reports/browser.json',
  'reports/links.json',
  'reports/comparison.json',
  'reports/diversity.json',
  'reports/unit-tests.txt',
  'reports/generation.txt',
])
  add(path)
for (const file of [
  'finalists',
  'guidance',
  'population',
  'return-gates',
  'run',
  'search-log',
  'survey-summary',
  'survey',
])
  add('archive/' + file + '.json')
if (existsSync('reports/reproduction.json')) {
  const run = read('reports/reproduction.json')
  assert.equal(run.game, browser.sha256, 'The reproduction audit does not match this build')
  assert.deepEqual(
    run.seeds,
    index.map((c) => c.id),
  )
  assert.ok(run.checks.length && run.checks.every((q) => q.first === q.rerun))
  add('reports/reproduction.json')
}
const overlap = read('reports/crossing.json')
assert.equal(overlap.game, browser.sha256)
assert.deepEqual(
  overlap.verified.map((e) => e.id),
  index.map((item) => item.id),
)
add('reports/crossing.json')
for (const record of overlap.verified)
  for (const take of record.positions)
    for (const image of take.images) {
      add('reports/' + image.file)
      assert.equal(image.sha256, digest('reports/' + image.file))
    }
for (const a of browser.art) add('reports/' + a.file)
for (const { id, metrics } of index) {
  assert.match(id, /^[a-z0-9-]+$/)
  const dir = 'cases/' + id + '/'
  const val = read(dir + 'validation.json')
  assert.ok(metrics.valid && metrics.penalty === 0 && metrics.readable && val.explicit.R === val.explicit.W)
  assert.equal(metrics.worldHash, val.metrics.worldHash)
  assert.deepEqual(
    read(dir + 'cues.json').guide,
    guide.cases.find((t) => t.seed === id),
  )
  for (const line of utf8(dir + 'sha256.txt')
    .trim()
    .split(/\r?\n/)) {
    const [sum, file] = line.split('  ')
    add(dir + file)
    assert.equal(digest(dir + file), sum, dir + file)
  }
  add(dir + 'sha256.txt')
}
const unit = utf8('reports/unit-tests.txt')
assert.match(unit, /^# fail 0\s*$/m)
assert.match(unit, /^# pass [1-9]\d*\s*$/m)
const files = [...inputs].sort()
const manifest = files.map((p) => digest(p) + '  ' + p + '\n').join('')
if (process.argv.includes('--verify')) {
  assert.equal(utf8(signature), manifest, 'Release manifest mismatch')
  console.log('Verified SHA-256 of', files.length, 'files, including all browser and case evidence.')
  process.exit(0)
}
writeFileSync(signature, manifest)
const entries = [],
  directory = []
let offset = 0
const u16 = (x) => {
  const b = Buffer.alloc(2)
  b.writeUInt16LE(x)
  return b
}
const u32 = (x) => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(x)
  return b
}
const join = (...parts) => Buffer.concat(parts)
// Portable ZIP32 entries, fixed date, UTF-8 names, raw DEFLATE. The release
// contains no generated timestamps other than those in the recorded evidence.
for (const path of [...files, signature]) {
  const name = Buffer.from(root + '/' + path, 'utf8')
  const raw = readFileSync(path),
    z = deflateRawSync(raw, { level: 7 })
  const packed = z.length < raw.length ? z : raw
  const version = u16(20),
    stamp = u16(((2026 - 1980) << 9) | (12 << 5) | 14)
  const fields = join(
    version,
    u16(0x800),
    u16(packed === raw ? 0 : 8),
    u16(0),
    stamp,
    u32(crc32(raw)),
    u32(packed.length),
    u32(raw.length),
    u16(name.length),
    u16(0),
  )
  const head = join(u32(0x04034b50), fields, name)
  entries.push(head, packed)
  directory.push(join(u32(0x02014b50), version, fields, u16(0), u16(0), u16(0), u32(0), u32(offset), name))
  offset += head.length + packed.length
}
const central = Buffer.concat(directory),
  count = u16(directory.length)
const zip = Buffer.concat([
  ...entries,
  central,
  join(u32(0x06054b50), u32(0), count, count, u32(central.length), u32(offset), u16(0)),
])
writeFileSync(root + '.zip', zip)
writeFileSync(root + '.zip.sha256', sha(zip) + '  ' + root + '.zip\n')
console.log(root + '.zip', directory.length, 'entries', zip.length, 'bytes', sha(zip))
