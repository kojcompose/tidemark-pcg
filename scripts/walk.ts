import { makeGenome } from '../src/genome/grammar'
import { materialize } from '../src/world/compile'
import { prepare } from '../src/motion/nav'
import { Pilot } from '../src/motion/replay'
import { plan } from '../src/genome/routes'
import { verify } from '../src/verify/state'
const N = +process.argv[2] || 1
let stats: Record<string, number> = {},
  ok = 0
for (let i = 0; i < N; i++) {
  let w = materialize(makeGenome(String((+process.argv[3] || 0) + i))),
    c = prepare(w)
  let routes = plan(w)
  let r = verify(w)
  let bot = new Pilot(c, undefined, false)
  if (!bot.run(routes.golden) || !bot.pl.finished || !r.ok || w.issues.length) {
    let k = bot.problem.split(' ')[0] || w.issues[0]?.code || r.problems[0]?.code || 'failed'
    stats[k] = (stats[k] ?? 0) + 1
    if (stats[k] < 5)
      console.log(w.g.seed, k, bot.segments.at(-1), w.issues, r.problems, routes.golden.steps.length)
  } else {
    ok++
    if (i < 3)
      console.log(
        w.g.seed,
        w.g.pattern,
        bot.pl.age / 90,
        routes.golden.steps.map((s) => s.id).join(' '),
        routes.alternatives.map((r) => r.cost),
      )
  }
}
console.log({ stats, ok, N })
