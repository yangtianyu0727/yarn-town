import * as T from 'three'
import { homes, letter, type Life } from '../neighborhood'
import { characterModel, people, variants } from './characters'
import { ROOM, type BuiltRoom } from './rooms'

// 每间房固定一套外观。玩家选中某位邻居的外观时，只有这位邻居换成自宅原配。
const looks = variants.flatMap(variant => Object.keys(people).map(character => ({character, variant})))
function neighborLook(index:number, life:Life){
  const look = looks[index % looks.length]!
  if (look.character !== life.character || look.variant !== life.variant) return look
  return looks[homes.findIndex(h => h.id === life.home)] ?? look
}
export function wallTint(color:string) {
  return new T.Color(color).lerp(new T.Color(0xfff5e4),.38)
}

export function furnishNeighbors(root:T.Group,rooms:Map<string,BuiltRoom>,life:Life){
  for(const [i,h] of homes.entries()){
    const room=rooms.get(h.id);if(!room)continue
    const npc=letter(life,h.id), color=life.paint[h.id]??npc?.color??'#f0bf85'
    if(npc && !room.group.getObjectByName('neighbor')){
      const neighbor = new T.Group()
      neighbor.name = 'neighbor'
      neighbor.position.set(-1.25, ROOM.floorY, -.48)
      neighbor.rotation.y = Math.PI + .6
      room.group.add(neighbor)
      const pos=neighbor.getWorldPosition(new T.Vector3()), base=room.allBoxes
      const body={minX:pos.x-.4,maxX:pos.x+.4,minZ:pos.z-.4,maxZ:pos.z+.4,round:true,h:1.28,active:true}
      room.allBoxes=()=>[...base(),body]
      void characterModel(neighborLook(i, life)).then(model => {
        model.traverse(o => { if (o instanceof T.Mesh) o.castShadow = true })
        neighbor.add(model)
      }).catch(error => {
        body.active=false
        neighbor.removeFromParent()
        console.warn('居民模型加载失败', h.id, error)
      })
    }
    room.group.traverse(m=>{if(m instanceof T.Mesh && m.material.name==='resident-wall')m.material.color.copy(wallTint(color))})
    const door=root.getObjectByName(`entry-${h.id}`)?.children[1]
    if(door instanceof T.Mesh)door.material.color.set(color)
    let shade=root.getObjectByName(`awning-${h.id}`) as T.Mesh|undefined
    if(!shade){
      shade=new T.Mesh(new T.BoxGeometry(1.76,.16,.88),new T.MeshStandardMaterial())
      shade.name=`awning-${h.id}`;shade.rotation.y=h.rotY
      shade.position.set(room.door.x,2.26,room.door.z);root.add(shade)
    }
    shade.material instanceof T.MeshStandardMaterial && shade.material.color.set(color)
  }
}
