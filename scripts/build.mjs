import { build } from 'esbuild'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
const read = (p) => fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')
const settings = {
  write: false,
  bundle: true,
  format: 'iife',
  target: 'es2022',
  platform: 'browser',
  minify: true,
  legalComments: 'inline',
  charset: 'utf8',
}
const worker = (await build({ ...settings, entryPoints: ['src/app/worker.ts'] })).outputFiles[0].text
const temp = process.argv.includes('--preview'),
  base = temp ? '.dev/cases' : 'cases'
const resources = {}
for (const asset of Object.values({
  ...JSON.parse(read('assets/manifest.json')),
  ...JSON.parse(read('assets/models.json')),
}))
  for (const item of Object.values(asset)) {
    if (!item?.file) continue
    const data = fs.readFileSync('assets/' + item.file)
    if (createHash('sha256').update(data).digest('hex') !== item.sha256)
      throw Error('Asset damaged: ' + item.file)
    resources[item.file] = data.toString('base64')
  }
const cards = JSON.parse(read(base + '/index.json')).map(({ id, name, en, metrics }) => {
  const file = base + '/' + id + '/',
    lighting = JSON.parse(read(file + 'lighting.json')),
    basis = fs.readFileSync(file + 'lighting.bin')
  if (
    createHash('sha256').update(basis).digest('hex') !== lighting.sha256 ||
    lighting.hash !== metrics.worldHash
  )
    throw Error('Baked light mismatch ' + id)
  // Wall time belongs to the run evidence and would make identical worlds
  // rebuild to different offline HTML after a fresh lighting bake.
  const { ms: elapsedMs, ...preset } = lighting
  preset.basis = basis.toString('base64')
  return { name, en, g: JSON.parse(read(file + 'genome.json')), hash: metrics.worldHash, lighting: preset }
})
const js = (
  await build({
    ...settings,
    entryPoints: ['src/app/main.ts'],
    define: { __WORKER__: JSON.stringify(worker), __CARDS__: JSON.stringify(cards) },
  })
).outputFiles[0].text
let css = read('src/app/base.css') + read('src/app/style.css')
let html = read('src/app/index.html')
  .replace('/*__APP__*/', () => js.replace(/<\/script/gi, '<\\/script'))
  .replace('/*__STYLE__*/', () => css)
html = html.replace(
  '<script>',
  () => '<script type="application/json" id="resources">' + JSON.stringify(resources) + '</script><script>',
)
const license = read('node_modules/three/LICENSE')
html = html.replace(
  '</body>',
  () =>
    '<template id="three-license">' +
    license.replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
    '</template></body>',
)
fs.mkdirSync('dist', { recursive: true })
fs.writeFileSync(temp ? '.dev/test.html' : 'dist/index.html', html)
console.log(
  temp ? 'Built preview .dev/test.html' : 'Built standalone dist/index.html',
  Buffer.byteLength(html),
  'bytes',
  createHash('sha256').update(html).digest('hex'),
)
