import type { V } from './math'
export type Motif = 'twins' | 'citadel' | 'steps' | 'bowl'
export const motifs: { [k in Motif]: string } = {
  twins: '双塔夹谷',
  citadel: '单峰卫城',
  steps: '梯田山城',
  bowl: '环形盆地',
}
export type Use = 'pump' | 'seal' | 'bridge' | 'latch' | 'beacon' | 'echo' | 'checkpoint' | 'lift' | 'ladder'
export type Domain = 'INDOOR' | 'OPEN' | 'TERRACE' | 'BRIDGE'
export type Vertical = 'FLIGHT' | 'FacadeStair' | 'CORE' | 'LADDER' | 'LIFT'
export type Slot = { c: number; k: number }
export type Volume = Slot & { top: number; kind: Domain; wet?: boolean; annex?: boolean }
export type VCS = {
  c: number
  k: number
  axis: number
  type: Vertical
  run?: number
  span?: number
  front?: number
}
export type LinkType = 'door' | 'latch' | 'open' | 'gap' | 'drop' | 'climb' | 'arch' | 'pane' | 'breach'
export type Link = {
  id: string
  a: Slot
  b: Slot
  type: LinkType
  requestedGap?: number
  offset: number
  width: number
  window: number
  emergent?: boolean
  secret?: boolean
}
export type Pattern = 'braid' | 'hub' | 'pilgrim' | 'brachiate'
export type Rewrite = { op: string; layer: number; cells: number[] }
export type Episode = {
  name: string
  entry: string
  tease: string
  obstacle: string
  acquire: string
  rejoin: string
  returnPolicy: 'alternate' | 'shortcut' | 'optional' | 'forward'
}
export type Walkway = {
  id: string
  axis: number
  cells: number[]
  over: number[]
  width: number
  kind: 'open' | 'arched'
}
export type Genome = {
  galleries: Walkway[]
  version: string
  seed: string
  protocol: 'fuse' | 'relay' | 'pressure'
  loggias: { c: number; axis: number }[]
  motif: Motif
  pattern: Pattern
  style: number
  nx: number
  nz: number
  x: number[]
  z: number[]
  H: number[]
  potential: number[]
  volumes: Volume[]
  shafts: number[]
  slabs: Slot[]
  cores: VCS[]
  links: Link[]
  edits: Rewrite[]
  bridge: { a: number; b: number; shaft: number; dir: number; inset: number }
  sites: { entry: Slot; pump: Slot; seal: Slot; bridge: Slot; beacon: Slot; checkpoint: Slot; echo: Slot[] }
  episodes: Episode[]
  golden: string[]
  lineage: string[]
  warp: number
  ruins: number[]
  glazing: Record<string, { offset: number; width: number }>
}
export const sid = (s: Slot) => s.c + '@' + s.k
export const slot = (c: number, k = 0): Slot => ({ c, k })
export type Bounds = { x0: number; x1: number; z0: number; z1: number }
export type Zone = Volume & Bounds & { id: string; p: V; ports: V[]; travel: V[]; under?: string }
export type Mat =
  | 'stone'
  | 'floor'
  | 'pave'
  | 'roof'
  | 'rock'
  | 'mortar'
  | 'cornice'
  | 'wood'
  | 'iron'
  | 'brass'
  | 'copper'
  | 'deck'
  | 'step'
  | 'cap'
  | 'gate'
  | 'slate'
  | 'beacon'
  | 'marker'
  | 'cage'
  | 'glass'
  | 'water'
  | 'plinth'
  | 'balustrade'
  | 'grip'
export const MASK_SEAL = 1,
  MASK_BRIDGE = 2,
  MASK_LATCH = 4
/** Oriented solid. Top height at local s is y + slope*s. x,z is its plan centroid. */
export type Body = Bounds &
  V & {
    id: string
    owner: string
    mat: Mat
    dx: number
    dz: number
    l: number
    w: number
    h: number
    slope: number
    walk: boolean
    role: string
    need: number
    hide: number
    wetOnly?: boolean
    lift?: number
    pick?: string
  }
export type SpanTag = 'SOLID' | 'VOID' | 'SACRED' | 'WATER'
export type Span = { y0: number; y1: number; tag: SpanTag; owner: string }
export type Reservation = Bounds & { y0: number; y1: number; owner: string }
export type Water = Bounds & { low: number; high: number; bed: number; c: number }
export type StairCase = {
  type: Vertical
  id: string
  from: string
  to: string
  p: V
  n: V
  width: number
  rise: number
  length: number
  pitch: number
  x0: number
  cuts: Bounds[]
  under?: { a: V; b: V; cross: V[]; width: number }
  runs: { p: V; q: V; x0: number; cut: number[]; free: number[] }[]
}
export type ActionKind =
  | 'WALK'
  | 'STEP'
  | 'STAIR'
  | 'DROP'
  | 'GAP_JUMP'
  | 'CLIMB'
  | 'LADDER'
  | 'ELEVATOR'
  | 'BRIDGE'
  | 'DOOR'
  | 'LATCH'
  | 'VAULT'
export type Point = V & { act?: ActionKind; button?: Use }
export type Edge = {
  id: string
  a: string
  b: string
  kind: ActionKind
  one: boolean
  points: Point[]
  cost: number
  need: number
  water: number
  dir: V
  gate: V
  emergent: boolean
  secret: boolean
  width: number
  high?: number
  gap?: number
  origin?: string
}
export type PathStep = {
  id: string
  reverse: boolean
  from: string
  to: string
  points: Point[]
  kind: ActionKind
  cost: number
  water: number
  need: number
}
export type Interact = {
  id: string
  kind: Use
  p: V
  face: V
  zone: string
  at: V
  target: V
  route: V[]
  name: string
  reach: number
  index: number
}
export type Trigger = { type: 'CLIMB' | 'LADDER' | 'ELEVATOR'; a: V; b: V; n: V; id: string }
export type Aperture = {
  id: string
  owner: string
  p: V
  n: V
  w: number
  h: number
  kind: LinkType | 'window' | 'dock'
  axis: number
}
export type Problem = { code: string; id: string; value: number; at?: V; note?: string }
export type CellMesh = {
  bodies: Body[]
  zones: Zone[]
  reservations: Reservation[]
  water: Water[]
  cores: StairCase[]
  holes: Aperture[]
  edges: Edge[]
  issues: Problem[]
  triggers: Trigger[]
}
export type World = CellMesh & {
  g: Genome
  byId: Map<string, Zone>
  things: Interact[]
  pieces: Map<number, CellMesh>
  rebuilt: number[]
  bridge: { a: V; b: V; from: V; to: V; n: V; angle: number; length: number; width: number }
  cutbacks: Map<string, Record<number, number>>
  bounds: Bounds
  repairs: Problem[]
}
export type Flags = { mask: number; tide: number; lift: number }
export const initFlags = (): Flags => ({ mask: 0, tide: 1, lift: 0 })
export const live = (b: Body, s: Flags) =>
  (s.mask & b.need) === b.need &&
  !(s.mask & b.hide) &&
  (!b.wetOnly || s.tide > 0) &&
  (b.lift == null || b.lift === s.lift || (b.role === 'liftDoor' && s.lift > 0 && s.lift < 1))
export type Route = {
  name: string
  steps: PathStep[]
  cost: number
  states: Flags[]
  uses: { at: number; what: Use }[]
  points: V[]
}
export type Routes = {
  golden: Route
  alternatives: Route[]
  optional: Route[]
  secret: Route[]
  recovery: Route[]
}

export function blockBridge(g: Genome, f: Pick<Flags, 'mask' | 'tide'>) {
  if (g.protocol !== 'relay' && !(f.mask & MASK_SEAL)) return '绞盘缺少海床印'
  if (g.protocol !== 'fuse' && f.tide) return '排空下层水道以释放配重'
  return ''
}
