import { readFileSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { makeGenome } from '../src/genome/grammar'
import { guidance } from './guidance'
import { sum } from '../src/core/math'
const read = (p: string) => JSON.parse(readFileSync(p + '.json', 'utf8'))
const samples: { seed: string }[] = read('archive/survey')
const { total, holdout } = read('archive/survey-summary')
assert.equal(samples.length, total + holdout)
type Test = ReturnType<typeof guidance>
function count(group: Test[]) {
  return {
    maps: group.length,
    states: sum(group.map((t) => t.states)),
    wins: sum(group.map((t) => t.wins)),
    stuck: sum(group.map((t) => t.stuck)),
    mislocated: sum(group.map((t) => t.mislocated)),
    longest: Math.max(...group.map((t) => t.max)),
    failures: group.filter((q) => q.stuck || q.mislocated).map((q) => q.seed),
  }
}
const cases: Test[] = read('cases/index').map(({ id }: { id: string }) =>
  guidance(read('cases/' + id + '/genome'), true),
)
const data = samples.map(({ seed }, i) => {
  const t = guidance(makeGenome(seed))
  if (i % 100 === 0) console.log('zones', i, samples.length)
  if (t.stuck || t.mislocated) console.log(seed, t.stuck, t.mislocated, t.examples?.[0], t.misclassified?.[0])
  return t
})
const summary = { main: count(data.slice(0, total)), holdout: count(data.slice(total)), cases: count(cases) }
writeFileSync('archive/guidance.json', JSON.stringify({ summary, cases, data }))
console.log(summary)
assert.equal(summary.cases.failures.length, 0)
