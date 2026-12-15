import { makeGenome } from '../src/genome/grammar'
import { materialize } from '../src/world/compile'
import { prepare } from '../src/motion/nav'
import { witness } from '../src/motion/replay'
import { RNG } from '../src/core/math'
const N = +process.argv[2] || 1
const all: Record<string, number> = {},
  bad: Record<string, number> = {}
let success = 0
for (let i = 0; i < N; i++) {
  let g = makeGenome(String(+process.argv[3] + i || i))
  let w = materialize(g),
    c = prepare(w)
  let fail = 0
  for (let e of w.edges) {
    for (let rev of e.one ? [false] : [false, true]) {
      let t = witness(c, e, rev)
      let k = e.kind
      all[k] = (all[k] ?? 0) + 1
      if (!t.ok) {
        fail++
        if ((bad[k] ?? 0) < 4)
          console.log(
            g.seed,
            k,
            e.id,
            rev,
            t.why,
            t.events.map((e) => [e.id, e.note]),
            N === 1 ? e.points : '',
          )
        bad[k] = (bad[k] ?? 0) + 1
      }
    }
  }
  if (!fail) success++
}
console.log({ success, N, bad, all })
