import { Box3, Group, Vector3 } from 'three'
import { BED_FRAMES, type BedFrame } from '../design'
import { dressMeshes, loadLibrary, readGltf } from './glb-kit'
import { yarnify, YARN_PROP } from './yarn'
import bedWheat from '@/assets/bedframes/wheat.glb?url'
import bedRose from '@/assets/bedframes/rose.glb?url'
import bedAcorn from '@/assets/bedframes/acorn.glb?url'
import bedLaurel from '@/assets/bedframes/laurel.glb?url'

const urls = { bedWheat, bedRose, bedAcorn, bedLaurel }
const models = new Map<BedFrame, Group>()

export async function loadBedFrames(aniso: number) {
  await loadLibrary(BED_FRAMES, async (loader, id) => {
    if (models.has(id)) return
    try {
      const inner = new Group()
      inner.add((await readGltf(loader, urls[id])).scene)
      const bounds = new Box3().setFromObject(inner, true)
      const size = bounds.getSize(new Vector3())
      const scale = Math.min(2 / size.z, 1.8 / size.x, 2.38 / size.y)
      inner.scale.setScalar(scale)
      inner.position.copy(bounds.getCenter(new Vector3())).setY(bounds.min.y).multiplyScalar(-scale)
      dressMeshes(inner, {
        aniso, withEmissive: true,
        tune(std) {
          std.metalness = Math.min(std.metalness, .1)
          std.roughness = Math.max(std.roughness, .6)
          std.envMapIntensity = .5
          yarnify(std, YARN_PROP)
        },
      })
      inner.userData.sharedModel = true
      models.set(id, inner)
    } catch (error) {
      throw new Error(`床具未加载 ${id}: ${String(error)}`)
    }
  })
}

export function bedAvailable(id: string) {
  return !BED_FRAMES.some(key => key === id && !models.has(key))
}
export function bedInstance(id: BedFrame) { return models.get(id)?.clone(true) ?? new Group() }
