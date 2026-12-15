import * as T from 'three'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { LightVolume, pigments } from './irradiance'
import { sun } from '../world/surfaces'
import { V, clamp, tau, pi, v } from '../core/math'
import manifest from '../../assets/manifest.json'

const tiles: Record<string, string> = {
  bark: 'bark_brown_02',
  wash: 'worn_mossy_plasterwall',
  crypt: 'old_stone_wall_02',
  brick: 'plaster_brick_01',
  corrosion: 'rusty_metal_03',
  fall: 'forest_leaves_03',
  ashlar: 'rock_wall_08',
  marble: 'medieval_blocks_03',
  plank: 'planks_brown_10',
  pavement: 'stone_pavers',
  cobble: 'monastery_stone_floor',
  slate: 'roof_slates_02',
  steel: 'metal_plate_02',
  brass: 'metal_plate_02',
  stone: 'worn_rock_natural_01',
  basalt: 'rock_face',
  moss: 'mossy_rock',
}
export type Tile = { color: T.Texture; normal: T.Texture; orm: T.Texture; means: number[] }
const bank = new Map<string, Tile>()
type TexInfo = { file: string; means: number[] }
type Header = { hdri: { file: string; u: number; v: number; mean: number } }
type TextureSet = { color: TexInfo; normal: TexInfo; orm: TexInfo }
type Library = Record<string, TextureSet | Header>
const resources = manifest as unknown as Library
export const light = {
  tideProbes: { value: null as T.Data3DTexture | null },

  tideOrigin: { value: new T.Vector3() },
  tideStep: { value: new T.Vector3() },
  tideSize: { value: new T.Vector3() },
  tideMirror: { value: null as T.Texture | null },
  tideVP: { value: new T.Matrix4() },
  tideReflect: { value: new T.Vector4() },
  tideTint: { value: new T.Vector3() },
  tideSurface: { value: 0 },
  tideHDR: { value: null as T.DataTexture | null },
  tideSkyOffset: { value: new T.Vector3() },
  tideDamp: { value: 1 },
  tideTime: { value: 0 },
}
export const toBase = (t: string) => {
  let raw = atob(t),
    bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}
export async function loadMaterialLibrary(
  progress: (p: number) => void,
  models: (table: Record<string, string>, done: () => void) => Promise<void>,
) {
  const table = JSON.parse(document.querySelector('#resources')!.textContent!) as Record<string, string>
  let completed = 0,
    total = Object.keys(table).length
  const load = async (info: TexInfo, isColor: boolean) => {
    const image = new Image()
    image.src = 'data:image/' + (info.file.endsWith('.jpg') ? 'jpeg' : 'webp') + ';base64,' + table[info.file]
    await image.decode()
    const t = new T.Texture(image)
    t.name = info.file
    t.colorSpace = isColor ? T.SRGBColorSpace : T.NoColorSpace
    t.anisotropy = isColor ? 8 : 4
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.needsUpdate = true
    progress(++completed / total)
    return t
  }
  const textures = Object.keys(resources).filter((k) => 'color' in resources[k])
  for (let i = 0; i < textures.length; i += 3) {
    await Promise.all(
      textures.slice(i, i + 3).map(async (k) => {
        let m = resources[k] as TextureSet
        let [color, normal, orm] = await Promise.all([
          load(m.color, true),
          load(m.normal, false),
          load(m.orm, false),
        ])
        bank.set(k, { color, normal, orm, means: m.color.means })
      }),
    )
  }
  const h = (Object.values(resources).find((s) => 'hdri' in s) as Header).hdri
  const parsed = new HDRLoader().parse(toBase(table[h.file]).buffer)
  const env = new T.DataTexture(parsed.data, parsed.width, parsed.height, T.RGBAFormat, T.HalfFloatType)
  env.colorSpace = T.LinearSRGBColorSpace
  env.mapping = T.EquirectangularReflectionMapping
  env.minFilter = env.magFilter = T.LinearFilter
  env.wrapS = T.RepeatWrapping
  env.flipY = true
  env.needsUpdate = true
  light.tideHDR.value = env
  const az = Math.atan2(sun.z, sun.x) / tau + 0.5,
    el = Math.asin(sun.y) / pi + 0.5
  light.tideSkyOffset.value.set(h.u - az, h.v - el, 0.84 / h.mean)
  await models(table, () => progress(++completed / total))
  document.querySelector('#resources')!.remove()
  progress(1)
}
let variants: T.Data3DTexture[] = []
export function selectPigment(i: 0 | 1 | 2) {
  light.tideProbes.value = variants[i]
  light.tideSurface.value = i
  if (i) light.tideTint.value.fromArray(pigments[i - 1])
  else light.tideTint.value.setScalar(0)
}
export function setVolume(g: LightVolume) {
  function tex(buf: Uint8Array) {
    const t = new T.Data3DTexture(buf as Uint8Array<ArrayBuffer>, g.nx, g.ny, g.nz)
    t.format = T.RGBAFormat
    t.type = T.UnsignedByteType
    t.minFilter = t.magFilter = T.LinearFilter
    t.unpackAlignment = 1
    t.needsUpdate = true
    return t
  }
  for (const v of variants) v.dispose()
  variants = [tex(g.data), tex(g.blue), tex(g.red)]
  selectPigment(0)
  light.tideSize.value.set(g.nx, g.ny, g.nz)
  light.tideStep.value.set(g.step.x, g.step.y, g.step.z)
  light.tideOrigin.value.set(g.origin.x, g.origin.y, g.origin.z)
}
const uniforms = `
 varying vec3 vTideP;
 varying vec3 vTideN;
 uniform highp sampler3D tideProbes;
 varying float vWalk;
 uniform vec3 tideOrigin, tideStep, tideSize, tideTint;
 uniform sampler2D tideMirror, tideMacro, tideLeaves;
 uniform mat4 tideVP;
 uniform vec4 tideReflect;
 uniform float tideDamp, tideTime, tideSurface;
`
const sampleVolume = `
 vec3 coord=((vTideP+normalize(vTideN)*.69-tideOrigin)/tideStep+.5)/tideSize;
 vec4 gi=texture(tideProbes,coord);
 vec3 indirect=max(vec3(.004),gi.rgb*gi.rgb*1.65);
 float nearSky=gi.w;
 float skyFactor=mix(.25,1.,nearSky);
 vec2 tPlan=vTideP.xz+.41*vTideP.y;
 float tilt=clamp(vTideN.y,0.,1.);
 vec2 layer=vec2(vTideP.x*.866+vTideP.z*.612,vTideP.y);
 vec3 macro=texture2D(tideMacro,mix(layer,tPlan,tilt)*.077).rgb;
 float stain=clamp((macro.g-.55*macro.r)*10.+.28,0.,1.);
 float creek=texture2D(tideMacro,tPlan*.197+macro.gr*.33).r;
 float wet=smoothstep(.147,.292,macro.r*.62+creek*.65+.032);
 float below=1.-smoothstep(-5.,-1.2,vTideP.y);
 float slick=tideDamp*mix(.11,1.,step(.5,vWalk))*clamp(.08+.78*wet+.35*below,0.,1.)*smoothstep(.81,.98,tilt);
`
export function enhanced(k: string, map: T.Texture | null, metal: boolean, side: T.Side, scan?: Tile) {
  const tile = scan ?? bank.get(tiles[k])
  let normal = tile?.normal,
    orm = tile?.orm
  const opt: T.MeshStandardMaterialParameters = {
    vertexColors: true,
    map: tile?.color ?? map,
    roughness: metal ? 0.62 : 0.97,
    metalness: k === 'brass' ? 0.66 : metal ? 0.45 : 0.025,
    side,
  }
  if (tile) {
    let [r, g, b] = tile.means.map((x) => ((x / 255 + 0.055) / 1.055) ** 2.4)
    const mean = 0.2 * r + 0.7 * g + 0.1 * b,
      str =
        k === 'bark'
          ? 0.34
          : k === 'corrosion'
            ? 0.48
            : k === 'ashlar'
              ? 0.57
              : k === 'slate'
                ? 0.69
                : k === 'brass'
                  ? 0.92
                  : k === 'cobble'
                    ? 0.49
                    : k === 'pavement'
                      ? 0.58
                      : 0.67
    let scale = (c: number) => str / (mean * 0.43 + c * 0.57)
    opt.color = scan ? new T.Color(0.87, 0.87, 0.87) : new T.Color().setRGB(scale(r), scale(g), scale(b))
    opt.normalMap = normal
    const strength =
      k === 'brass' ? 0.49 : k === 'ashlar' ? 1.27 : k === 'stone' ? 0.64 : k === 'slate' ? 1.2 : 0.92
    opt.normalScale = new T.Vector2(strength, strength)
    opt.roughnessMap = orm
  } else if (map && k !== 'cloth') {
    opt.bumpMap = map
    opt.bumpScale = 0.014
  }
  if (k === 'glasswork' && map) {
    opt.emissiveMap = map
    opt.emissive = new T.Color(0xffcf9b)
    opt.emissiveIntensity = 0.47
    opt.roughness = 0.33
    opt.bumpScale = 0.007
  }
  const mat = new T.MeshStandardMaterial(opt)
  mat.shadowSide = T.DoubleSide
  mat.customProgramCacheKey = () => (tile ? 'coastal-pbr-' + (metal ? 'metal' : 'stone') : 'coastal-inset')
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, light, {
      tideMacro: { value: bank.get('mossy_rock')!.color },
      tideLeaves: { value: bank.get('forest_leaves_03')!.color },
    })
    s.vertexShader =
      'attribute float walk; varying float vWalk; varying vec3 vTideP; varying vec3 vTideN;\n' +
      s.vertexShader.replace(
        '#include <worldpos_vertex>',
        `
   #include <worldpos_vertex>
   vWalk=walk;
   vec4 objectWorld=vec4(transformed,1.);
   #ifdef USE_INSTANCING
    objectWorld=instanceMatrix*objectWorld;
   #endif
   vTideP=(modelMatrix*objectWorld).xyz;
   vTideN=normalize(transformedNormal*mat3(viewMatrix));
  `,
      )
    s.fragmentShader = uniforms + s.fragmentShader
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <color_fragment>',
        `
   #include <color_fragment>
   ${sampleVolume}
   float h=mod(vTideP.y+.006,5.);
   float grime=mix(.55,.16,tilt)*(1.-smoothstep(.06,.92,h+macro.r*.48));
   float dripping=texture2D(tideMacro,layer*vec2(.27,.037)).g;
   grime+=smoothstep(.16,.41,dripping)*(.26+.27*below)*(1.-tilt);
   diffuseColor.rgb*=mix(vec3(.65,.71,.69),vec3(1.23,1.21,1.17),smoothstep(.034,.30,macro.g));
   diffuseColor.rgb*=mix(vec3(1.),vec3(.33,.39,.308),grime);
   float ooze=smoothstep(.09,.21,dripping*.76+macro.g*.52)*smoothstep(.01,.09,stain*.093);
   float age=smoothstep(.04,.13,macro.g)*(1.-smoothstep(.1,1.54,h+.29*dripping));
   diffuseColor.rgb*=mix(vec3(1.),vec3(.36,.427,.28),min(.86,.32*ooze+.79*age)*(1.-tilt));
   // Mineral residue preserves the old waterline after the pumps are used.
   float tideMark=abs(vTideP.y+3.57+.079*(macro.r-.15)+.163*(dripping-.18));
   float salt=(1.-smoothstep(.006,.097,tideMark))*smoothstep(.026,.154,macro.g+dripping*.64);
   float rust=smoothstep(.058,.24,dripping+macro.r*.43)*smoothstep(.015,.125,age);
   diffuseColor.rgb*=mix(vec3(1.),vec3(.68,.52,.37),rust*(1.-tilt)*.68);
   diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.44,.393,.302),salt*(1.-tilt)*.57);
   diffuseColor.rgb*=1.-.35*slick;
   if(vWalk>.5&&vTideP.y>-.2&&tilt>.998){
    float debris=1.-smoothstep(.052,.086,macro.g*.55+creek*.37);
    vec3 dry=texture2D(tideLeaves,vTideP.xz*.64).rgb;
    float edge=1.-smoothstep(.10,.315, dot(vColor.rgb,vec3(.3,.6,.1)));
    diffuseColor.rgb=mix(diffuseColor.rgb,dry*1.39,clamp(debris*.58+edge*debris*.68,0.,.97));
    slick*=1.-debris*.85;
   }
   if(tideSurface>0.&&vWalk>.5&&tilt>.999)diffuseColor.rgb=tideTint;
  `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
   #include <roughnessmap_fragment>
   roughnessFactor=mix(roughnessFactor, .195+macro.g*.22, slick*.9);
  `,
      )
      .replace(
        '#include <lights_fragment_maps>',
        `
   #include <lights_fragment_maps>
   irradiance+=indirect*PI*mix(.77,1.04,tilt);
   #if defined(USE_ENVMAP)
    iblIrradiance*=.02*nearSky;
    // The HDR environment contains a solar disc. An enclosed soffit has
    // almost no sky visibility and cannot reflect that disc. Its direct
    // contribution is already sampled by the shadowed key.
    radiance*=mix(.005,.68,nearSky*nearSky);
    radiance=min(radiance,vec3(.052+1.57*nearSky*nearSky));
   #endif
  `,
      )
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <opaque_fragment>',
        `
   if(vWalk>.5&&tideReflect.x>.5&&slick>.01&&abs(vTideP.y-tideReflect.y)<.08){
    vec4 proj=tideVP*vec4(vTideP,1.);
    vec3 wn=inverseTransformDirection(normal,viewMatrix);
    vec2 refUV=proj.xy/proj.w*.5+.5;
    vec2 bend=wn.xz*.019+vec2(creek-.16,macro.r-.16)*.016;
    float o=clamp(dot(normalize(cameraPosition-vTideP),wn),0.,1.);
    float fresnel=.042+.8*pow(1.-o,4.);
    float contact=smoothstep(1.4,1.8,vWalk);
    vec2 uv2=clamp(refUV+bend*contact,vec2(.001),vec2(.999));
    vec3 refl=texture2D(tideMirror,uv2).rgb;
    float rim=clamp(min(min(refUV.x,1.-refUV.x),min(refUV.y,1.-refUV.y))*19.,0.,1.);
    outgoingLight=mix(outgoingLight,refl,clamp(fresnel*slick*1.46*rim*contact,0.,.7));
   }
   #include <opaque_fragment>
  `,
      )
      .replace(
        '#include <fog_fragment>',
        `
   #include <fog_fragment>
   vec2 halfGrid=tideStep.xz*tideSize.xz*.5;
   float beyond=length(max(abs(vTideP.xz-tideOrigin.xz-halfGrid)-halfGrid,vec2(0.)));
   float strata=smoothstep(32.,156.,beyond)*smoothstep(37.,154.,length(cameraPosition-vTideP));
   vec3 haze=vec3(.32,.402,.483)*mix(.8,1.06,1.-smoothstep(1.,33.,vTideP.y));
   gl_FragColor.rgb=mix(gl_FragColor.rgb,haze,strata*.87);
  `,
      )
  }
  return mat
}
export const hasTile = (k: string) => !!bank.get(tiles[k])
