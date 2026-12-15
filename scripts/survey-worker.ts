import { parentPort } from 'node:worker_threads'
import { expedition } from '../src/verify/expedition'
import { makeGenome } from '../src/genome/grammar'
import { evaluate } from '../src/evaluate/evaluate'
import { RayGrid } from '../src/world/indices'
import { P, up, flat, sub, dist, mean, clamp } from '../src/core/math'
import { sid, initFlags } from '../src/core/types'
parentPort!.on('message', ({ i, seed }) => {
  let g = makeGenome(seed),
    a = evaluate(g, { full: true })
  let m = a.metrics,
    w = a.w,
    r = a.routes.golden,
    rg = new RayGrid(w)
  let o = up(w.byId.get(sid(g.sites.entry))!.p, P.eye)
  let skyOpening = 0
  for (let j = 0; j < 16; j++) {
    let yaw = (j * Math.PI) / 8
    skyOpening +=
      clamp(rg.trace(o, { x: Math.cos(yaw), y: 0.27, z: Math.sin(yaw) }, initFlags(), 35).depth / 35) / 16
  }
  let flags = { under: a.loops.layers.dual, roof: a.loops.layers.roof, underBridge: a.loops.layers.bridgeUnder }
  const side = m.valid ? expedition(a, false) : undefined
  parentPort!.postMessage({
    i,
    m: {
      ...m,
      protocol: g.protocol,
      rhythm: {
        negativeRho: a.pace.negativeRho,
        sync: a.pace.sync.length,
        peaks: a.pace.peaks.length,
        meters: a.pace.meters,
      },
      side: {
        ok: side?.ok ?? false,
        error: side?.error ?? 'hard gate',
        deaths: side?.summary.deaths,
        completed: side?.summary.finished,
      },
      jumpEdges: w.edges.filter((e) => e.kind === 'GAP_JUMP').length,
      galleries: g.galleries.length,
      loggias: g.loggias.length,
      skyOpening,
      flags,
      boundaries: a.physics.boundary.audited,
      crossings: a.physics.boundary.measured,
      adjusted: a.physics.guard.projections.filter((k) => Math.abs(k.displacement) > 1e-6).length,
      coreTypes: w.cores.map((h) => h.type),
      frames: a.fr.frames.length,
      load: a.load.inBand,
      alternatives: a.routes.alternatives.length,
      R: a.state.R,
      locks: a.state.locks,
      noDeath: a.state.withoutDeath,
      tests: a.physics.motions.length,
      motionsBad: a.physics.motions.filter((t) => !t.ok).length,
      issues: [...new Set(a.bad.map((e) => e.code))],
      falls: w.edges.filter((e) => e.kind === 'DROP').length,
      branches: a.loops.excursions.length,
      climbs: w.edges.filter((e) => e.kind === 'CLIMB').length,
      visibility: a.fr.allSeen.length,
      targetSeen: a.fr.frames.filter((f) => !f.branch && f.seen.includes('beacon')).map((f) => f.index),
      entryZone: w.byId.get(sid(g.sites.entry))?.kind,
      eventRoute: r.uses.map((u) => u.what),
      sequence: r.steps.map((s) => s.kind),
    },
  })
})
