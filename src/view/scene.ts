import * as T from 'three'
import { dress, scanFit } from './scans'
import { Film } from './film'
import { light, setVolume } from './photometry'
import { LightVolume, solarStrength } from './irradiance'
import {
  V,
  v,
  dir,
  clamp,
  add,
  sub,
  flat,
  mix,
  up,
  unit,
  xz,
  dist,
  perp,
  view,
  pi,
  angles,
  smoothStep,
  P,
} from '../core/math'
import { World, Flags, Route, Point, initFlags, sid } from '../core/types'
import { distortion, mid } from '../world/shape'
import { Skin, surfaces, sun } from '../world/surfaces'
import { Batch, Y, xyz, disposeGroup, l1 } from './batch'
import { Fixture, masonry } from './architecture'
import { details } from './details'
import { mechanisms, MechanismState } from './mechanisms'
import { backdrop, sea, sky } from './sea'
import { glowTex } from './textures'
import { deposits } from './deposits'
import { graybox } from './graybox'
import { Player } from '../motion/player'
import { RayGrid } from '../world/indices'

export class Stage {
  scene = new T.Scene()
  film: Film
  lens = 0.39
  lamp = false
  beam = new T.SpotLight(0xd1e7ff, 0, 19, 0.61, 0.79, 1.95)
  gray = false
  model?: ReturnType<typeof graybox>
  keySignature = ''
  camera = new T.PerspectiveCamera(73, 1, 0.06, 450)
  renderer: T.WebGLRenderer
  hemi = new T.HemisphereLight(0xacc8f5, 0x667683, 0.173)
  key = new T.DirectionalLight(0xffdfb8, solarStrength)
  fill = new T.DirectionalLight(0xffecd7, 0.064)
  pools: T.PointLight[] = []
  fixtures: Fixture[] = []
  root = new T.Group()
  annotations = new T.Group()
  oceanGroup = new T.Group()
  sky: ReturnType<typeof sky>
  atmosphere?: ReturnType<typeof backdrop>
  mechanisms?: ReturnType<typeof mechanisms>
  sea?: ReturnType<typeof sea>
  w!: World
  D!: ReturnType<typeof distortion>
  clip = new T.Plane(new T.Vector3(0, -1, 0), 100)
  tier = 1
  fog = new T.FogExp2(0xb6c4c2, 0.0094)
  constructor(public canvas: HTMLCanvasElement) {
    let renderer = (this.renderer = new T.WebGLRenderer({
      canvas,
      alpha: false,
      antialias: true,
      powerPreference: 'high-performance',
    }))
    renderer.outputColorSpace = T.SRGBColorSpace
    renderer.toneMapping = T.NoToneMapping
    this.film = new Film(renderer)
    renderer.toneMappingExposure = 1.2
    renderer.shadowMap.enabled = true
    renderer.shadowMap.autoUpdate = false
    renderer.shadowMap.type = T.PCFSoftShadowMap
    this.scene.fog = this.fog
    this.scene.environment = light.tideHDR.value
    this.scene.environmentIntensity = 0.49
    this.scene.environmentRotation.y = light.tideSkyOffset.value.x * pi * 2
    this.scene.background = new T.Color(this.fog.color)
    this.sky = sky(this.scene)
    let s = this.key.shadow
    this.key.castShadow = true
    s.bias = -0.000175
    s.normalBias = 0.036
    s.radius = 2
    s.autoUpdate = false
    s.mapSize.setScalar(3072)
    this.fill.position.set(15, 6, -9)
    this.beam.castShadow = true
    this.beam.shadow.mapSize.setScalar(768)
    this.beam.shadow.camera.near = 0.08
    this.beam.shadow.bias = -0.00034
    this.beam.shadow.normalBias = 0.014
    this.beam.shadow.autoUpdate = false
    this.scene.add(this.hemi, this.key, this.key.target, this.fill, this.camera, this.beam, this.beam.target)
    for (let i = 0; i < 6; i++) {
      let p = new T.PointLight(0xffb478, 0, 5.8, 1.85)
      this.pools.push(p)
      this.scene.add(p)
    }
    window.addEventListener('resize', () => this.resize())
    this.resize()
  }
  configure(tier: number) {
    if (tier !== this.tier) {
      this.tier = tier
      let shadow = this.key.shadow
      shadow.map?.dispose()
      shadow.map = null
      shadow.mapSize.setScalar([1536, 3072, 4096][tier])
      this.renderer.shadowMap.needsUpdate = true
      this.key.shadow.needsUpdate = true
      this.resize()
    }
  }
  resize() {
    let c = this.canvas,
      w = c.clientWidth || innerWidth,
      h = c.clientHeight || innerHeight
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, [0.83, 1.15, 1.6][this.tier]))
    this.renderer.setSize(w, h, false)
  }
  rebuild(w: World, skin: Skin, volume: LightVolume) {
    if (this.model) {
      disposeGroup(this.model.group)
      this.model = undefined
    }
    setVolume(volume)
    this.film.reset()
    disposeGroup(this.root)
    disposeGroup(this.oceanGroup)
    disposeGroup(this.annotations)
    this.scene.add(
      (this.root = new T.Group()),
      (this.oceanGroup = new T.Group()),
      (this.annotations = new T.Group()),
    )
    this.w = w
    this.D = distortion(w.g)
    const center = mid(w.bounds, 4)
    let radius = Math.hypot(w.bounds.x1, w.bounds.z1) * 0.5 + 7
    this.key.position.copy(xyz(add(center, sun, 95)))
    this.key.target.position.copy(xyz(center))
    let cam = this.key.shadow.camera
    Object.assign(cam, { left: -radius, right: radius, top: radius, bottom: -radius, near: 5, far: 189 })
    cam.updateProjectionMatrix()
    this.renderer.shadowMap.needsUpdate = true
    this.key.shadow.needsUpdate = true
    this.fixtures = []
    let faces = surfaces(w),
      L = new Batch(this.D.map)
    for (let f of faces) {
      let b = w.bodies[f.b]
      if (b.need || b.hide || b.lift != null || scanFit(b)) continue
      l1(L, f, w, this.D, skin)
    }
    L.bake(this.root, 'L1 • structure')
    let b = new Batch(this.D.map)
    masonry(w, b, this.fixtures)
    details(w, b, this.fixtures)
    deposits(w, b)
    dress(this.root, w, this.fixtures, b)
    b.bake(this.root, 'L2 • detailing')
    this.mechanisms = mechanisms(this.root, w, faces, skin, this.fixtures)
    this.sea = sea(this.oceanGroup, w)
    this.atmosphere = backdrop(this.oceanGroup, w)
    this.fixtures = this.fixtures.map((f) => ({ ...f, p: this.D.map(f.p) }))
    const flares = new T.Group()
    for (let f of this.fixtures) {
      let spr = new T.Sprite(
        new T.SpriteMaterial({
          map: glowTex(),
          color: f.color,
          transparent: true,
          opacity: 0.32,
          depthWrite: false,
          blending: T.AdditiveBlending,
        }),
      )
      spr.position.copy(xyz(f.p))
      spr.scale.setScalar(clamp(f.power * 0.19, 0.45, 2.3))
      flares.add(spr)
    }
    flares.name = 'glow'
    this.root.add(flares)
  }
  aim(p: V, q: V, fov: number, roll = 0) {
    this.camera.position.copy(xyz(p))
    this.camera.up.set(0, 1, 0)
    this.camera.lookAt(xyz(q))
    if (roll) this.camera.rotateZ(roll)
    if (this.camera.fov !== fov) {
      this.camera.fov = fov
      this.camera.updateProjectionMatrix()
    }
  }
  overview(yaw: number, elev: number, range: number, target: V, offset = 0, fov = 38) {
    let p = add(target, view(yaw, elev), range)
    this.aim(p, add(target, perp(flat(sub(target, p))), offset), fov)
  }
  pov(player: Player, fov: number, head: number) {
    let d = view(player.yaw, player.pitch)
    let bob = player.grounded ? Math.sin(player.bob * 3.55) * 0.021 : 0
    let p = up(this.D.map(player.p), P.eye + (bob - player.land * 0.115) * head)
    this.aim(p, add(p, d), fov, head * bob * 0.15)
  }
  draw(s: MechanismState, time: number, clip = 100) {
    const pl = this.camera.position,
      q = this.scene
    const gray = this.gray && this.film.manual === 0
    if (gray && !this.model) {
      this.model = graybox(this.w)
      this.scene.add(this.model.group)
    }
    this.root.visible = !gray
    if (this.model) {
      this.model.group.visible = gray
      if (gray) this.model.update(s.f)
    }
    for (const model of this.oceanGroup.children) if (model.name.startsWith('L2')) model.visible = !gray
    this.sky.mesh.visible = clip > 32
    this.sky.update(pl, time)
    this.oceanGroup.visible = clip > 32
    if (clip !== this.clip.constant) {
      this.clip.constant = clip
      this.renderer.clippingPlanes = clip < 33 ? [this.clip] : []
    }
    this.atmosphere?.(time)
    let tide = s.f.tide
    if (s.motion?.type === 'pump') tide += (1 - 2 * tide) * smoothStep(s.motion.age / s.motion.total)
    this.sea?.(time, tide)
    this.mechanisms?.(s, time)
    this.root.getObjectByName('glow')!.visible = this.film.manual === 0
    let near = this.fixtures
      .map((f) => ({ f, d: Math.hypot(f.p.x - pl.x, f.p.y - pl.y, f.p.z - pl.z) }))
      .filter((k) => k.d < 14)
      .sort((a, b) => a.d - b.d)
    for (let i = 0; i < this.pools.length; i++) {
      let l = this.pools[i],
        f = near[i]
      if (!gray && f && i < [3, 5, 6][this.tier] && this.film.manual === 0) {
        l.position.copy(xyz(f.f.p))
        l.color.setHex(f.f.color)
        l.intensity = f.f.power * clamp(1 - (f.d - 8) / 6)
        l.distance = f.f.reach
      } else l.intensity = 0
    }
    const player = 'p' in s ? (s as Player) : undefined
    const beam = this.beam
    const flashlight = !!player && this.lamp
    beam.intensity = flashlight ? 68 : 0
    if (flashlight) {
      beam.position.set(0.126, -0.142, 0.003).applyQuaternion(this.camera.quaternion).add(pl)
      beam.target.position.set(0.21, -0.4, -6.9).applyQuaternion(this.camera.quaternion).add(pl)
    }
    const sig = [gray, s.f.mask, s.f.lift, s.f.tide, clip, s.motion?.type, s.motion?.age].join('/')
    if (sig !== this.keySignature) {
      this.keySignature = sig
      this.key.shadow.needsUpdate = true
    }
    beam.shadow.needsUpdate = flashlight || !beam.shadow.map
    this.renderer.shadowMap.needsUpdate = beam.shadow.needsUpdate || this.key.shadow.needsUpdate
    const far =
      pl.distanceTo(xyz(mid(this.w.bounds, 5))) > Math.hypot(this.w.bounds.x1, this.w.bounds.z1) * 0.65
    this.fog.density = clip > 32 ? (far ? 0.00345 : 0.0066) : 0.002
    this.fog.color.setHex(0x8297a0)
    this.film.lens = player ? this.lens : 0
    this.film.fog = clip < 33 ? 0 : far ? 0.115 : 0.95
    let plane: number | undefined = far && clip > 33 ? -6.82 : undefined
    if (player) {
      const y = player.p.y
      let wetSurface = this.w.water.some(
        (b) =>
          Math.hypot(clamp(player.p.x, b.x0, b.x1) - player.p.x, clamp(player.p.z, b.z0, b.z1) - player.p.z) <
          11,
      )
      plane = y < -2.4 && wetSurface && tide > 0.1 ? -5.45 + 1.87 * tide : Math.round(y / 2.5) * 2.5
    }
    this.film.run(q, this.camera, this.key, time, this.tier, gray ? undefined : plane)
  }
}
