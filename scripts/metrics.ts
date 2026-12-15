import { makeGenome } from '../src/genome/grammar'
import { evaluate, brief } from '../src/evaluate/evaluate'
for (let i = 0; i < (Number(process.argv[2]) || 3); i++) {
  let g = makeGenome(String(i)),
    a = evaluate(g, { full: true })
  console.log(JSON.stringify(brief(a)))
  if (i === 0 || a.metrics.penalty) console.log(a.metrics.raw, a.metrics.C1, a.metrics.stageTimes)
}
