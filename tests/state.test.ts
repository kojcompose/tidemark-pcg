import test from 'node:test'
import assert from 'node:assert/strict'
import { RNG, range } from '../src/core/math'
import { makeGenome } from '../src/genome/grammar'
import { materialize } from '../src/world/compile'
import { prepare } from '../src/motion/nav'
import { regions, Reach512, checkBit } from '../src/verify/regions'
import { verify, validateLift } from '../src/verify/state'
import { reference, matches } from '../scripts/reference'

test('8 × u64 reaches exactly the naïve BFS set across lanes and bit 511', () => {
  const rnd = new RNG('bitsets')
  for (const n of [1, 31, 32, 33, 63, 64, 65, 127, 256, 511, 512]) {
    const nb = range(n).map((i) => range(rnd.int(0, 5)).map(() => rnd.int(0, n - 1)))
    const g = new Reach512(nb)
    for (const i of [0, n - 1, Math.floor(n * 0.5), ...range(7).map(() => rnd.int(0, n - 1))]) {
      assert.deepEqual(g.check(i).missing, [])
      assert.equal(g.reach(i).length, 8)
      assert.ok(checkBit(g.reach(i), i))
    }
  }
  const chain = new Reach512(range(512).map((i) => (i ? [i - 1] : [])))
  assert.equal(chain.check(511).count, 512)
  assert.deepEqual(Array.from(chain.reach(511)), Array(8).fill(0xffffffffffffffffn))
})
test('Lift summary requires an exit on each landing from every local state', () => {
  const good = validateLift()
  assert.equal(good.safe, true)
  assert.equal(good.uniform, true)
  assert.ok(good.exits.every((p) => p.includes(0) && p.includes(1)))
  for (const missing of [0, 1]) {
    const faulty = validateLift(missing)
    assert.equal(faulty.uniform, false)
    assert.ok(faulty.failed.length > 0)
  }
})
test('An independent explicit state enumerator agrees on all protocols and injected locks', () => {
  const protocols = new Set<string>()
  for (let i = 0; i < 45 && protocols.size < 3; i++) {
    const w = materialize(makeGenome('parity' + i))
    if (protocols.has(w.g.protocol)) continue
    protocols.add(w.g.protocol)
    prepare(w)
    const compact = verify(w),
      r = regions(w)
    assert.ok(compact.ok)
    assert.ok(compact.A.certificate && !compact.A.enumerated)
    assert.ok(compact.regions <= 512 && compact.R === compact.withoutDeath)
    for (const mask of [0, 1, 2, 3, 7])
      for (const tide of [0, 1]) {
        const rows = r.rows({ mask, tide, lift: 0 })
        for (let i = 0; i < rows.count; i++) assert.deepEqual(rows.check(i).missing, [])
      }
    for (const fault of [false, true]) {
      const explicit = verify(w, { forceAllBits: true, faultSealAfterCP: fault })
      assert.ok(matches(reference(w, fault), explicit))
      assert.equal(explicit.ok, !fault)
      if (fault) {
        assert.ok(explicit.locks > 0)
        assert.ok(explicit.counterexample.some((s) => s.action === 'checkpoint'))
        const fail = verify(w, { faultSealAfterCP: true })
        assert.equal(fail.A.enumerated, true)
        assert.equal(fail.A.certificate, false)
      } else {
        assert.ok(explicit.R >= compact.R)
        assert.equal(explicit.R, explicit.W)
        assert.equal(explicit.R, explicit.withoutDeath)
      }
    }
    assert.equal(verify(w, { noCall: 1 }).ok, false)
    assert.equal(verify(w, { disabled: ['bridge'] }).ok, false)
    assert.equal(verify(w, { excludeReset: true }).ok, true)
  }
  assert.equal(protocols.size, 3)
})
