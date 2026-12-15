import * as T from 'three'
import { coast } from './coast'
import { light } from './photometry'
import { World } from '../core/types'
import {
  V,
  P,
  v,
  sub,
  flat,
  add,
  mix,
  dist,
  place,
  up,
  unit,
  dir,
  RNG,
  pi,
  tau,
  range,
  clamp,
  perp,
} from '../core/math'
import { mid, distortion } from '../world/shape'
import { sun } from '../world/surfaces'
import { Batch, Y, X, Z, xyz } from './batch'
const noise = `
 float hash(vec2 p){ return fract(sin(dot(mod(p,1000.),vec2(19.753,48.147)))*54195.7); }
 float noise2(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);
 }
 float fbm(vec2 p){
  float a=.52,y=0.;
  for(int i=0;i<5;i++) { y+=a*noise2(p);p=mat2(1.63,-1.2,1.2,1.63)*p+vec2(1.5,20.);a*=.5; }
  return y;
 }
`
const vertex = `varying vec3 wp;
void main(){
 vec4 world=modelMatrix*vec4(position,1.0);
 wp=world.xyz;
 gl_Position=projectionMatrix*viewMatrix*world;
}`
export function sky(scene: T.Scene) {
  let mat = new T.ShaderMaterial({
    uniforms: {
      sunDir: { value: xyz(sun) },
      t: { value: 0 },
      tideHDR: light.tideHDR,
      tideSkyOffset: light.tideSkyOffset,
    },
    side: T.BackSide,
    depthWrite: false,
    vertexShader: vertex,
    fragmentShader: `varying vec3 wp; uniform vec3 sunDir; uniform float t;uniform sampler2D tideHDR;uniform vec3 tideSkyOffset;
  ${noise}
  void main(){
    vec3 d=normalize(wp-cameraPosition);

    vec2 uv=vec2(atan(d.z,d.x)*.159154943+.5,asin(clamp(d.y,-1.,1.))*.318309886+.5);
    uv+=tideSkyOffset.xy;
    float spot=max(0.,dot(d,sunDir));
    vec3 col=texture2D(tideHDR,uv).rgb*tideSkyOffset.z*vec3(.84,1.,1.19);
    float rim=1.-smoothstep(-.075,.206,d.y);
    col=mix(col*vec3(.69,.81,1.),vec3(.53,.628,.685),rim*.98);
    vec2 st=d.xz*1.16/max(.049,d.y+.077);
    float clouds=fbm(st+vec2(t*.006,0.));
    float fluff=smoothstep(.39,.715,clouds)*smoothstep(.003,.18,d.y);
    vec3 cloudLight=mix(vec3(.39,.472,.58),vec3(1.73,1.47,1.26),smoothstep(.46,.66,fbm(st+vec2(.061+t*.006,.06))));
    col=mix(col,cloudLight,fluff*.51*(1.-pow(spot,109.)));
    col=min(col,vec3(38.));
    col+=vec3(1.,.69,.36)*(.24*pow(spot,6.)+.67*pow(spot,42.)+2.*pow(spot,530.));
    gl_FragColor=vec4(col,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`,
  })
  let o = new T.Mesh(new T.SphereGeometry(385, 28, 16), mat)
  o.frustumCulled = false
  o.renderOrder = -1000
  scene.add(o)
  return {
    mesh: o,
    update: (pos: T.Vector3, time: number) => {
      o.position.copy(pos)
      mat.uniforms.t.value = time
    },
  }
}
export function sea(root: T.Group, w: World) {
  const D = distortion(w.g)
  const water = (lagoon: boolean) =>
    new T.ShaderMaterial({
      uniforms: {
        t: { value: 0 },
        sunDir: { value: xyz(sun) },
        basin: { value: +lagoon },
        tideMirror: light.tideMirror,
        tideVP: light.tideVP,
        tideReflect: light.tideReflect,
        tideHDR: light.tideHDR,
        tideSkyOffset: light.tideSkyOffset,
      },
      vertexShader: vertex,
      side: T.DoubleSide,
      fragmentShader: `varying vec3 wp;
  uniform float t; uniform float basin; uniform vec3 sunDir;
  uniform vec4 tideReflect;uniform sampler2D tideMirror,tideHDR;uniform vec3 tideSkyOffset;uniform mat4 tideVP;
  ${noise}
  void main(){
   vec3 eye=normalize(cameraPosition-wp);
   float dist=length(cameraPosition-wp);
   vec2 q=wp.xz;
   vec2 a=q*vec2(.83,3.)+t*vec2(.22,.14);
   float x=fbm(a*1.47);float y=fbm(a.yx*.78-vec2(2.5,t*.27));
   vec3 normal=normalize(vec3(.42*(x-.5),1.,.73*(y-.5)));
   float f=.064+.68*pow(1.-max(.0,dot(normal,eye)),3.);
   vec3 base=mix(vec3(.027,.153,.167),vec3(.006,.045,.073),basin);
   vec3 col=mix(base*(.54+x*.88),mix(vec3(.18,.46,.49),vec3(.12,.32,.39),basin),f);
   vec3 reflection=reflect(-eye,normal);
   float bright=pow(max(0.,dot(reflection,sunDir)),160.);
   col+=vec3(1.,.75,.47)*bright*(2.1-basin*1.8);
   col+=vec3(.22,.24,.19)*smoothstep(.70,.8,x);
   vec2 uv=vec2(atan(reflection.z,reflection.x)*.159154943+.5,asin(clamp(reflection.y,-1.,1.))*.318309886+.5);
   vec3 viewColor=min(texture2D(tideHDR,uv+tideSkyOffset.xy).rgb*tideSkyOffset.z,vec3(5.));
   if(basin<.5)col=mix(col,viewColor*.48,f*.55);
   if(tideReflect.x>.5&&abs(wp.y-tideReflect.y)<.1){
    vec4 pos=tideVP*vec4(wp,1.);
    vec2 screen=clamp(.5+.5*pos.xy/pos.w+normal.xz*.074,.001,.999);
    vec3 mirrorLight=min(vec3(6.),texture2D(tideMirror,screen).rgb);
    col=mix(col,mirrorLight,min(1.,.17+f)*mix(.48,1.,basin));
   }
   float waves=fbm(q*.55+vec2(t*.21,0.));
   col*=.67+.38*waves;
   col=mix(col,vec3(.53,.628,.685),smoothstep(76.,283.,dist));
   gl_FragColor=vec4(col,1.);
   #include <tonemapping_fragment>
   #include <colorspace_fragment>
  }`,
    })
  const plane = new T.PlaneGeometry(1420, 1420)
  plane.rotateX(-pi / 2)
  let mat = water(false),
    m2 = water(true)
  let global = new T.Mesh(plane, mat)
  global.position.copy(xyz(mid(w.bounds, -6.82)))
  root.add(global)
  let local = new T.Group()
  root.add(local)
  for (let a of w.water) {
    let b = new T.PlaneGeometry(a.x1 - a.x0 + 0.075, a.z1 - a.z0 + 0.075, 10, 10)
    b.rotateX(-pi / 2)
    let t = b.getAttribute('position')
    for (let i = 0; i < t.count; i++) {
      let p = D.map(add(mid(a, a.low), v(t.getX(i), 0, t.getZ(i))))
      t.setXYZ(i, p.x, p.y, p.z)
    }
    local.add(new T.Mesh(b, m2))
  }
  return (time: number, high: number) => {
    mat.uniforms.t.value = m2.uniforms.t.value = time
    local.position.y = high * 1.87
  }
}
export function backdrop(root: T.Group, w: World) {
  let r = new RNG('archipelago/' + w.g.seed),
    p = mid(w.bounds, -7),
    R = Math.hypot(w.bounds.x1, w.bounds.z1) / 2
  coast(root, w)
  const bird = new T.BufferGeometry(),
    flock = new T.Group()
  const star = new Float32Array(18)
  bird.setAttribute('position', new T.BufferAttribute(star, 3))
  let birds = range(19).map((i) => {
    let m = new T.Mesh(bird, new T.MeshBasicMaterial({ color: 0x293641, side: T.DoubleSide }))
    m.position.set(r.real(-8, 8), r.real(-1, 3), r.real(-5, 5))
    flock.add(m)
    return m
  })
  root.add(flock)
  let dust = new T.BufferGeometry()
  const points = range(1350).flatMap(() => [r.real(0, w.bounds.x1), r.real(-3, 20), r.real(0, w.bounds.z1)])
  dust.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  let dustMat = new T.PointsMaterial({
    color: 0xffe7b9,
    size: 0.018,
    opacity: 0.47,
    transparent: true,
    depthWrite: false,
  })
  dustMat.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <opaque_fragment>',
      'diffuseColor.a*=1.-smoothstep(.12,.5,length(gl_PointCoord-.5));\n#include <opaque_fragment>',
    )
  }
  let d = new T.Points(dust, dustMat)
  root.add(d)
  return (time: number) => {
    let a = time * 0.083
    flock.position.set(p.x + R * 0.9 * Math.sin(a), 25 + Math.sin(a * 0.53) * 3, p.z + R * 0.82 * Math.cos(a))
    flock.rotation.y = pi - a
    let dy = Math.max(0, Math.sin(time * 1.3)) * Math.sin(time * 7) * 0.2 + 0.12
    star.set([-0.18, 0, 0, 0.08, 0, 0, 0, dy, -0.59, -0.18, 0, 0, 0.08, 0, 0, 0, dy, 0.59])
    bird.getAttribute('position').needsUpdate = true
    d.position.set(Math.sin(0.12 * time) * 4, 0.6 * Math.sin(time * 0.27), Math.cos(time * 0.17) * 3)
  }
}
