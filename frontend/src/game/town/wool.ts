import * as T from 'three'
import { lcg } from './rng'
import { WOOL_VERTEX, WOOL_FRAGMENT } from './shaders/wool.glsl'

export const woolEnabled = typeof location === 'undefined' || !/[?&]noyarn\b/.test(location.search)

// 4×4 针平铺。沿弯曲的左右两股线计算圆截面、捻线和细纤维。
function bake() {
  const n = 256, rand = lcg(873)
  const pixels = new Uint8Array(n*n)
  let sum = 0
  for (let y=0; y<n; y++) for (let x=0; x<n; x++) {
    const u=(x+.5)/64, v=(y+.5)/64
    const offset=.026*Math.sin(v*Math.PI*2)+.014*Math.sin((v+u)*Math.PI)
    const dx=u+offset-Math.floor(u+offset)-.5
    let h=0
    for (let row=-1; row<=1; row++) {
      const t=v-Math.floor(v)+row
      const side=Math.abs(dx)-(.087+.309*t+.041*Math.sin(t*Math.PI))
      const end=Math.max(-t,t-1,0)
      const section=Math.sqrt(Math.max(0,1-(side*side+end*end)/.039))
      const twist=2*Math.PI*(t*5+side*3.5*Math.sign(dx))
      h=Math.max(h,section*(.84+.09*Math.sin(twist)+.07*Math.cos(92*side+twist)))
    }
    const value=Math.round(12+h*224+rand()*17)
    pixels[y*n+x]=value
    sum+=value
  }
  const map=new T.DataTexture(pixels,n,n,T.RedFormat)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.generateMipmaps=true
  map.minFilter=T.LinearMipmapLinearFilter
  map.magFilter=T.LinearFilter
  map.needsUpdate=true
  return {map, mean:sum/(n*n*255)}
}
export const wool=bake()

// 保留草叶的风动和距离渐隐。各材质共用纹理，针距按场景尺度设置。
export function weave(mat:T.Material, density:number, relief:number) {
  if (!woolEnabled) return
  const before=mat.onBeforeCompile
  const key=mat.customProgramCacheKey()
  mat.userData.__yarnPatched=true
  mat.customProgramCacheKey=()=>key+'-landscape-wool-1'
  mat.onBeforeCompile=function(shader,renderer) {
    before.call(this,shader,renderer)
    Object.assign(shader.uniforms,{
      woolMap:{value:wool.map}, woolMean:{value:wool.mean},
      woolScale:{value:density/4}, woolStrength:{value:relief},
    })
    shader.vertexShader='varying vec3 woolPos;\nvarying vec3 woolAxis;\n'+shader.vertexShader.replace('#include <project_vertex>',WOOL_VERTEX+'\n#include <project_vertex>')
    shader.fragmentShader='uniform sampler2D woolMap;\nuniform float woolScale, woolMean, woolStrength;\nvarying vec3 woolPos;\nvarying vec3 woolAxis;\n'+shader.fragmentShader.replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n'+WOOL_FRAGMENT)
  }
}
