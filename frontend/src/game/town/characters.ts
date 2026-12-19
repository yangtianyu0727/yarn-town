import * as T from 'three'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { makeLoader, readGltf, retryAsset } from './glb-kit'

// 沿用存档中的四个外观槽位，按 Base4 的编号映射到新模型。
export const people = {zhen:'泡芙 · Puff', shan:'小鲸 · Whale', sun:'米拉 · Mira', mi:'阿离 · Li'}
export const variants = ['A','B','C','D']
export type Look = { character:string; variant:string }
// 只收集 URL，不为每个 URL 再请求一个 JS 模块。模型和贴图仍按需下载。
const assets = import.meta.glob<string>('../../assets/avatar/*.{glb,webp}', {eager:true,query:'?url',import:'default'})
const asset = (name:string) => {
  const load = assets[`../../assets/avatar/${name}`]
  if (!load) throw new Error(`缺少人物资源 ${name}`)
  return load
}
const models = new Map<string,Promise<T.Group>>()
const textures = new Map<string,Promise<T.Texture>>()

export async function prepareLook({character,variant}:Look){
  const key = character+variant
  const modelUrl=asset(character+'.glb'), textureUrl=asset(key+'.webp')
  if(!models.has(character)) models.set(character, readGltf(makeLoader(),modelUrl).then(g=>g.scene).catch(e=>{models.delete(character);throw e}))
  if(!textures.has(key)) textures.set(key,retryAsset(textureUrl,()=>new T.TextureLoader().loadAsync(textureUrl)).then(map=>{
    map.flipY=false
    map.colorSpace=T.SRGBColorSpace
    map.anisotropy=4
    return map
  }).catch(e=>{textures.delete(key);throw e}))
  return Promise.all([models.get(character)!,textures.get(key)!] as const)
}

export async function characterModel(look:Look){
  const key=look.character+look.variant
  const [template,map]=await prepareLook(look)
  const root=cloneSkinned(template) as T.Group
  root.name=key
  // GLB_UV16 的正面图以原模型 +Z 为画面右侧。连同骨架一起校正左右，保留原 UV 和 -Z 前向。
  root.scale.set(-1.2,1.2,1.2)
  root.traverse(o=>{
    if(o instanceof T.Mesh){
      o.material=o.material.clone()
      o.material.map=map
    }
  })
  return root
}
