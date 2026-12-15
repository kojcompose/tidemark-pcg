import * as T from 'three'
import { light } from './photometry'
import { sun } from '../world/surfaces'
import { xyz } from './batch'
import { P, V, v, clamp } from '../core/math'
const vert = `varying vec2 uv0;void main(){uv0=uv;gl_Position=vec4(position.xy,0.,1.);}`
const prologue = `
varying vec2 uv0;
uniform sampler2D shot,depthMap,glare,shafts,previous,source,sunMap;
uniform mat4 unproject,shadowView;
uniform vec3 eye,sunDir;
uniform vec2 texel,axis;
uniform float tick,grade,manual,blend,lens,atmos,firstFrame;
float Y(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
float hash21(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z); }
vec3 world(vec2 uv){
  vec4 q=unproject*vec4(uv*2.-1.,texture2D(depthMap,uv).r*2.-1.,1.);
  return q.xyz/q.w;
}
`
const shafts =
  prologue +
  `
#include <packing>
float visibility(vec3 c){
 if(any(lessThan(c,vec3(0.)))||any(greaterThan(c,vec3(1.))))return 1.;
 float h=unpackRGBAToDepth(texture2D(sunMap,c.xy));
 return step(c.z-.00017,h);
}
void main(){
 vec3 p=world(uv0),r=p-eye,n=normalize(r);
 float L=min(44.,length(r)),j=hash21(gl_FragCoord.xy);
 vec3 s0=(shadowView*vec4(eye,1.)).xyz;
 vec3 ray=(shadowView*vec4(n,0.)).xyz;
 float d=0.,count=grade>1.5?30.:(grade>.5?19.:9.);
 for(int i=0;i<30;i++){
  if(float(i)>=count)break;
  float x=L*(float(i)+j)/count;
  d+=visibility(s0+x*ray)*exp(-.041*x);
 }
 float f=max(0.,dot(n,sunDir));
 float hg=.65+.77*pow(f,3.)+5.3*pow(f,10.)+7.*pow(f,45.);
 vec3 scatter=vec3(1.,.74,.458)*hg*(d*L/count)*.0092*atmos;
 // Contact occlusion. The four shortest depth derivatives avoid a background
 // normal along silhouette discontinuities. All distances are world metres.
 vec2 a=texel*1.51;
 vec3 u=world(uv0+vec2(a.x,0))-p,v=p-world(uv0-vec2(a.x,0));
 vec3 w=world(uv0+vec2(0,a.y))-p,z=p-world(uv0-vec2(0,a.y));
 vec3 N=normalize(cross(dot(u,u)<dot(v,v)?u:v,dot(w,w)<dot(z,z)?w:z)+vec3(.00000001));
 float ao=0.,stepAngle=2.3999632;
 vec2 q=vec2(cos(6.28*j),sin(6.28*j));
 if(length(r)<58.){
  for(int i=0;i<10;i++){
   float radius=(.016+.77*pow(float(i)*.1,1.54))/max(1.,length(r));
   vec3 rel=world(uv0+q*vec2(texel.x/texel.y,1.)*radius)-p;
   float h=max(length(rel),.001);
   ao+=max(0.,dot(rel,N)/h-.092)*(1.-smoothstep(.31,1.85,h));
   q=mat2(-.73737,.67549,-.67549,-.73737)*q;
  }
 }
 gl_FragColor=vec4(scatter,clamp(1.-ao*.208,.31,1.));
}`
const extract =
  prologue +
  `
void main(){
 vec3 c=vec3(0.);
 for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
  vec3 t=max(vec3(0.),texture2D(shot,uv0+vec2(float(x),float(y))*texel*1.16).rgb);
  c+=min(t,vec3(8.))*smoothstep(.76,2.4,Y(t));
 }
 gl_FragColor=vec4(c/9.,1.);
}`
const blur =
  prologue +
  `
void main(){
 vec3 y=texture2D(source,uv0).rgb*.227027;
 for(int i=-1;i<=1;i+=2){
  y+=texture2D(source,uv0+float(i)*axis*1.384615).rgb*.316216;
  y+=texture2D(source,uv0+float(i)*axis*3.230769).rgb*.07027;
 }
 gl_FragColor=vec4(y,1.);
}`
const meter =
  prologue +
  `
void main(){
 float avg=0.,weight=0.;
 for(int j=0;j<9;j++)for(int i=0;i<15;i++){
  vec2 q=(vec2(float(i),float(j))+.5)/vec2(15.,9.);
  vec3 c=texture2D(shot,q).rgb;
  float w=1.1-smoothstep(.12,.69,distance(q,vec2(.5)))*.79;
  avg+=w*log(clamp(Y(c),.012,2.75));weight+=w;
 }
 float m=exp(avg/weight);
 float next=clamp(.315/pow(m,.695),.62,3.7);
 float old=texture2D(previous,vec2(.5)).r;
 float delay=1.-exp(-blend*(next<old?3.25:1.35));
 float outEV=manual>0.?manual:mix(old,next,firstFrame>.5?1.:delay);
 gl_FragColor=vec4(outEV,m,next,1.);
}`
const finish =
  prologue +
  `
vec3 readAA(vec2 uv){
 vec3 base=texture2D(shot,uv).rgb;
 vec3 a=texture2D(shot,uv+texel*vec2(-1.,1.)).rgb;
 vec3 b=texture2D(shot,uv+texel*vec2(1.,1.)).rgb;
 vec3 c=texture2D(shot,uv+texel*vec2(-1.,-1.)).rgb;
 vec3 d=texture2D(shot,uv+texel*vec2(1.,-1.)).rgb;
 vec2 dir=vec2(Y(c+d-a-b),Y(a+c-b-d));
 vec3 avg=(a+b+c+d)*.25;
 float strength=clamp(length(dir)/(Y(avg)+.07),0.,1.);
 vec2 shift=clamp(dir/(min(abs(dir.x),abs(dir.y))+Y(avg)*.34+.007),-3.6,3.6)*texel*.27;
 vec3 aa=.5*(texture2D(shot,uv+shift).rgb+texture2D(shot,uv-shift).rgb);
 return mix(max(vec3(.0),base+(base-avg)*.105),aa,strength*.64);
}
vec3 shoulder(vec3 c){
 vec3 a=c*(2.51*c+.03);
 vec3 b=c*(2.43*c+.59)+.14;
 return clamp(a/b,0.,1.);
}
void main(){
 vec2 q=uv0-.5;
 float r2=dot(q,q);
 vec2 uv=.5+q*(1.-lens*(.104-.23*r2));
 vec2 chroma=q*r2*.00325*lens;
 vec3 scene=readAA(uv);
 if(lens>0.){
  scene.r=mix(scene.r,texture2D(shot,uv+chroma).r,.58);
  scene.b=mix(scene.b,texture2D(shot,uv-chroma).b,.58);
 }
 vec4 s=texture2D(shafts,uv)*.37;
 s+=.1575*(texture2D(shafts,uv+texel*vec2(1.9,0.))+texture2D(shafts,uv-texel*vec2(1.9,0.))+texture2D(shafts,uv+texel*vec2(0.,1.9))+texture2D(shafts,uv-texel*vec2(0.,1.9)));
 float expEV=texture2D(previous,vec2(.5)).r;
 vec3 glow=texture2D(glare,uv).rgb;
 vec3 color=(scene*s.a+s.rgb+glow*.104)*expEV;
 float luminance=Y(color);
 color=mix(vec3(luminance),color,1.035);
 color*=mix(vec3(.91,1.013,1.127),vec3(1.042,1.00,.945),smoothstep(.01,.53,luminance));
 color=max(vec3(.0),color);
 vec3 ldr=shoulder(color*.91);
 ldr+=vec3(.004,.007,.012)*(1.-smoothstep(.06,.31,Y(ldr)));
 ldr*=1.-(.186+.27*lens)*smoothstep(.088,.479,r2);
 float noise=(hash21(gl_FragCoord.xy+vec2(floor(tick*18.),12.))-.5);
 ldr=pow(max(ldr,vec3(0.)),vec3(.454545));
 ldr+=noise*(.009+.007*lens);
 gl_FragColor=vec4(ldr,1.);
}`

type Param = { value: any }
export class Film {
  main: T.WebGLRenderTarget
  mirror: T.WebGLRenderTarget
  low: T.WebGLRenderTarget
  blurX: T.WebGLRenderTarget
  blurY: T.WebGLRenderTarget
  ev: T.WebGLRenderTarget[]
  flip = 0
  eye = new T.PerspectiveCamera()
  uniforms: Record<string, Param>
  screen = new T.Scene()
  camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  plane = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial())
  stock: T.ShaderMaterial[] = []
  t = -1
  hdr: boolean
  width = 0
  height = 0
  grade = 1
  manual = 0
  lens = 0
  fog = 1
  constructor(public renderer: T.WebGLRenderer) {
    this.hdr = !!renderer.extensions.get('EXT_color_buffer_float')
    const target = (withDepth = false) =>
      new T.WebGLRenderTarget(2, 2, {
        type: this.hdr ? T.HalfFloatType : T.UnsignedByteType,
        depthBuffer: withDepth,
        minFilter: T.LinearFilter,
        magFilter: T.LinearFilter,
      })
    this.main = target(true)
    this.main.depthTexture = new T.DepthTexture(2, 2, T.UnsignedIntType)
    this.low = target()
    this.blurX = target()
    this.blurY = target()
    this.mirror = target(true)
    this.ev = [target(), target()]
    for (let e of this.ev) e.setSize(1, 1)
    this.uniforms = {
      shot: { value: this.main.texture },
      depthMap: { value: this.main.depthTexture },
      glare: { value: this.blurY.texture },
      shafts: { value: this.low.texture },
      previous: { value: null },
      source: { value: null },
      sunMap: { value: null },
      unproject: { value: new T.Matrix4() },
      shadowView: { value: new T.Matrix4() },
      eye: { value: new T.Vector3() },
      sunDir: { value: xyz(sun) },
      axis: { value: new T.Vector2() },
      texel: { value: new T.Vector2() },
      tick: { value: 0 },
      grade: { value: 1 },
      manual: { value: 0 },
      blend: { value: 1 },
      lens: { value: 0 },
      atmos: { value: 1 },
      firstFrame: { value: 1 },
    }
    this.screen.add(this.plane)
    this.stock = [shafts, extract, blur, meter, finish].map(
      (fragmentShader) =>
        new T.ShaderMaterial({
          uniforms: this.uniforms,
          vertexShader: vert,
          fragmentShader,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
        }),
    )
  }
  resize() {
    let z = this.renderer.getDrawingBufferSize(new T.Vector2()),
      w = z.x,
      h = z.y
    if (this.width === w && this.height === h && this.uniforms.grade.value === this.grade) return
    this.width = w
    this.height = h
    this.main.setSize(w, h)
    const scale = this.grade === 0 ? 0.33 : this.grade === 2 ? 0.65 : 0.5
    this.low.setSize(Math.ceil(w * scale), Math.ceil(h * scale))
    this.mirror.setSize(Math.ceil(w * scale), Math.ceil(h * scale))
    this.blurX.setSize(Math.ceil(w * 0.25), Math.ceil(h * 0.25))
    this.blurY.setSize(this.blurX.width, this.blurX.height)
    this.uniforms.texel.value.set(1 / w, 1 / h)
  }
  meter() {
    const out = this.hdr ? new Uint16Array(4) : new Uint8Array(4)
    this.renderer.readRenderTargetPixels(this.ev[this.flip], 0, 0, 1, 1, out)
    const [exposure, average, target] = Array.from(out, (v) =>
      this.hdr ? T.DataUtils.fromHalfFloat(v) : v / 255,
    )
    return { exposure, average, target }
  }
  reset() {
    this.t = -1
  }
  reflect(scene: T.Scene, camera: T.PerspectiveCamera, height: number) {
    const r = this.eye,
      normal = new T.Vector3(0, 1, 0)
    r.position.copy(camera.position)
    r.position.y = height * 2 - camera.position.y
    let dir = camera.getWorldDirection(new T.Vector3()).reflect(normal)
    r.up.set(0, 1, 0).applyQuaternion(camera.quaternion).reflect(normal)
    r.lookAt(dir.add(r.position))
    r.updateMatrixWorld()
    r.near = camera.near
    r.far = camera.far
    r.projectionMatrix.copy(camera.projectionMatrix)
    const plane = new T.Plane(normal, -height - 0.004).applyMatrix4(r.matrixWorldInverse)
    const a = new T.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant),
      m = r.projectionMatrix.elements
    const q = new T.Vector4(
      (Math.sign(a.x) + m[8]) / m[0],
      (Math.sign(a.y) + m[9]) / m[5],
      -1,
      (1 + m[10]) / m[14],
    )
    a.multiplyScalar(2 / a.dot(q))
    m[2] = a.x
    m[6] = a.y
    m[10] = a.z + 1
    m[14] = a.w
    r.projectionMatrixInverse.copy(r.projectionMatrix).invert()
    light.tideVP.value.multiplyMatrices(r.projectionMatrix, r.matrixWorldInverse)
    this.renderer.setRenderTarget(this.mirror)
    this.renderer.render(scene, r)
    light.tideMirror.value = this.mirror.texture
    light.tideReflect.value.set(1, height, 0, 0)
  }
  stats = { calls: 0, triangles: 0 }
  run(
    scene: T.Scene,
    camera: T.PerspectiveCamera,
    key: T.DirectionalLight,
    t: number,
    tier: number,
    wet?: number,
  ) {
    this.grade = tier
    this.resize()
    const r = this.renderer,
      u = this.uniforms
    camera.updateMatrixWorld()
    light.tideTime.value = t
    light.tideMirror.value = null
    light.tideReflect.value.set(0, -99, 0, 0)
    if (wet !== undefined && tier && camera.position.y > wet + 0.24) this.reflect(scene, camera, wet)
    r.setRenderTarget(this.main)
    r.render(scene, camera)
    this.stats = { calls: r.info.render.calls, triangles: r.info.render.triangles }
    u.sunMap.value = key.shadow.map?.texture ?? null
    u.shadowView.value.copy(key.shadow.matrix)
    u.unproject.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
    u.eye.value.copy(camera.position)
    u.tick.value = t
    u.grade.value = tier
    u.lens.value = this.lens
    u.manual.value = this.manual
    u.atmos.value = this.fog
    u.blend.value = clamp(t - this.t, 0, 0.15)
    u.firstFrame.value = this.t < 0 ? 1 : 0
    this.t = t
    const pass = (i: number, target: T.WebGLRenderTarget | null) => {
      this.plane.material = this.stock[i]
      r.setRenderTarget(target)
      r.render(this.screen, this.camera)
    }
    pass(0, this.low)
    pass(1, this.blurY)
    u.source.value = this.blurY.texture
    u.axis.value.set(1.55 / this.blurX.width, 0)
    pass(2, this.blurX)
    u.source.value = this.blurX.texture
    u.axis.value.set(0, 1.55 / this.blurY.height)
    pass(2, this.blurY)
    u.previous.value = this.ev[this.flip].texture
    this.flip = 1 - this.flip
    pass(3, this.ev[this.flip])
    u.previous.value = this.ev[this.flip].texture
    pass(4, null)
  }
}
