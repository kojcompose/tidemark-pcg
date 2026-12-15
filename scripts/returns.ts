import { strict as assert } from 'node:assert'
import { evaluate } from '../src/evaluate/evaluate'
import { copyGene, search, specimen, compare, Specimen } from '../src/search/archive'
import { shortcutProposals } from '../src/search/shortcuts'
import { timeReturn } from '../src/verify/return'
import { expedition } from '../src/verify/expedition'
import { Pilot } from '../src/motion/replay'
import { verify } from '../src/verify/state'
import { reference, matches } from './reference'

/** A final episode-specific A → B pass if none of the latch trips is useful.
 * Every attempted doorway consumes a full 1 + 9 basin, including proposals
 * that cannot meet the episode. Keep each FI archive for independent replay. */
export function refineReturn(source: Specimen) {
  const root = evaluate(copyGene(source.g), { full: true })
  const prior = root.loops.cycles.find((c) => c.kind === 'LATCH')
  const attempts = []
  const complete = (a: typeof root) => {
    if (
      !a.metrics.valid ||
      a.metrics.penalty ||
      !a.metrics.readable ||
      a.metrics.primary !== root.metrics.primary
    )
      return
    if (a.w.g.golden.join('|') !== source.g.golden.join('|') || a.routes.alternatives.length < 1) return
    if (
      (source.m.underFirst && !a.metrics.underFirst) ||
      (source.m.gap && !a.metrics.gap) ||
      (source.m.roof && !a.metrics.roof)
    )
      return
    if (
      root.fr.frames.some(
        (f) => !f.branch && f.index <= 0.45 * source.m.primary && f.seen.includes('beacon'),
      ) &&
      !a.fr.frames.some((f) => !f.branch && f.index <= 0.45 * source.m.primary && f.seen.includes('beacon'))
    )
      return
    const pair = timeReturn(a)
    if (!pair || !pair.coverage || !a.state.A.certificate) return
    const run = expedition(a, false)
    if (!run.ok || !run.checks.includes('latch')) return
    for (const r of a.routes.alternatives) {
      const b = new Pilot(a.c, undefined, false)
      if (!b.run(r) || !b.pl.finished || b.pl.deaths) return
    }
    const explicit = verify(a.w, { forceAllBits: true })
    const fault = verify(a.w, { forceAllBits: true, faultSealAfterCP: true })
    if (
      !explicit.ok ||
      fault.ok ||
      !fault.locks ||
      !matches(reference(a.w), explicit) ||
      !matches(reference(a.w, true), fault)
    )
      return
    return pair
  }
  const before = complete(root)
  if (before) return { winner: source, attempts: [] as ReturnType<typeof search>[], prior, pair: before }
  for (const { mutation } of shortcutProposals(root)) {
    const run = search({
      seed: 'return/' + source.g.seed + '/' + mutation.where,
      firstMove: { source, mutation },
      roots: 0,
      hops: 1,
      polish: 9,
      champions: 1,
    })
    attempts.push(run)
    const options = run.archive.all().sort((a, b) => compare(a.m, b.m))
    for (const o of options) {
      const a = evaluate(copyGene(o.g), { full: true })
      assert.equal(a.metrics.worldHash, o.m.worldHash)
      const pair = complete(a)
      if (pair) return { winner: specimen(a), attempts, prior, pair }
    }
  }
  return { winner: source, attempts, prior, pair: undefined }
}
