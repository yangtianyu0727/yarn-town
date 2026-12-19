import { people, variants, type Look } from './characters'

export type Pose = Look & { x:number; z:number; yaw:number; speed:number; place:string; name:string }
type Room = VibeHubSDK.Room
const meta = { open:true, listed:false, max:4, mode:'yarn-v1' }
export class RoomError extends Error {}

let client: Promise<VibeHubSDK.Client> | undefined
export function connect() {
  if (!client) client = (async () => {
    if (typeof VibeHub === 'undefined') await new Promise<void>((resolve,reject)=>{
      const script=document.createElement('script')
      script.src='https://gamesvibe.app/sdk/v3/vibehub.js'
      const timer=setTimeout(()=>script.onerror?.(new Event('error')),15000)
      script.onload=()=>{clearTimeout(timer);resolve()}
      script.onerror=()=>{clearTimeout(timer);script.remove();reject(new RoomError('无法加载 VibeHub，请检查网络后重试'))}
      document.head.append(script)
    })
    return VibeHub.init({work:'yarn-town'})
  })().catch(e=>{client=undefined;throw e})
  return client
}

export function randomCode(){
  const n=crypto.getRandomValues(new Uint32Array(1))[0]!
  return String(10000000+Math.floor(n/4294967296*90000000))
}

export async function enter(v:VibeHubSDK.Client, code?:string){
  if(!v.user) throw new RoomError('请先登录 VibeHub')
  if(code!==undefined && !/^[1-9]\d{7}$/.test(code)) throw new RoomError('请输入 8 位数字房间号')
  for(let i=0;i<5;i++){
    const id=code??randomCode()
    const info=await v.rooms.get(id)
    if(code===undefined && info) continue
    if(code!==undefined){
      if(!info || !info.open || info.mode!==meta.mode) throw new RoomError('房间不存在或已关闭')
      if(info.players>=meta.max) throw new RoomError('房间已满')
    }
    const r=await v.room.join(id,{topology:'host',forwardClientBroadcasts:false})
    if(code===undefined && !r.isHost){r.leave();continue}
    if(code!==undefined && r.isHost){r.leave();throw new RoomError('房主已离开，请重新确认房间号')}
    try { if(r.isHost) await r.announce(meta); return r }
    catch(e){r.leave();throw e}
  }
  throw new RoomError('未分配到空闲房号，请重试')
}

function pose(value:unknown):Pose|null {
  if(!value || typeof value!=='object')return null
  const {x,z,yaw,speed,place,name,character,variant}=value as Pose
  if(![x,z,yaw,speed].every(Number.isFinite)||Math.abs(x)>30||Math.abs(z)>65||speed<0||speed>20||
    typeof place!=='string'||place.length>24||typeof name!=='string'||name.length>24||typeof character!=='string'||
    !Object.hasOwn(people,character)||!variants.includes(variant))return null
  return {x,z,yaw,speed,place,name,character,variant}
}

// 只同步角色，不接收其他玩家的存档或经济操作。身份以 SDK 投递的 peerId 为准。
export function startSync(room:Room, local:()=>Pose, render:(poses:Map<string,Pose>)=>void,
  status:(names:string[],note:string)=>void, fail:(reason:string)=>void){
  const others=new Map<string,Pose>(), seen=new Map<string,number>(), seq=new Map<string,number>()
  let stopped=false, counter=0, lastHost=performance.now(), lastFrame=-1, note='', previous=''
  room.onPeer(e=>{
    if(stopped)return
    if(e.type==='leave'){others.delete(e.id);seen.delete(e.id);seq.delete(e.id)}
    if(e.type==='error'||e.type==='reconnecting')note='连接不稳定，正在重连'
    if(e.type==='join'||e.type==='leave')note=''
  })
  room.onHostChange(()=>{
    if(stopped)return
    lastHost=performance.now();lastFrame=-1;note='';seq.clear();seen.clear();others.clear()
    if(room.isHost)void room.announce(meta).catch(()=>{if(!stopped)note='房间信息更新失败，请重新建房'})
  })
  room.onMessage((raw,from)=>{
    if(stopped||!raw||typeof raw!=='object'||from===room.peerId)return
    const m=raw as {type:string;n:number;p:unknown;rows:unknown}
    if(!Number.isSafeInteger(m.n))return
    if(room.isHost){
      if(m.type!=='move'||m.n<=(seq.get(from)??-1))return
      const p=pose(m.p);if(!p)return
      if(!others.has(from)&&others.size>=meta.max-1){room.send({type:'full',n:0},from);return}
      seq.set(from,m.n);seen.set(from,performance.now());others.set(from,p)
    }else if(from===room.hostId){
      if(m.type==='full'){fail('房间已满');return}
      if(m.type!=='town'||m.n<=lastFrame||!Array.isArray(m.rows)||m.rows.length>meta.max)return
      const next=new Map<string,Pose>()
      for(const row of m.rows){
        if(!Array.isArray(row)||typeof row[0]!=='string'||row[0].length>128)return
        const p=pose(row[1]);if(!p)return
        next.set(row[0],p)
      }
      if(!next.has(from)||!next.has(room.peerId))return
      next.delete(room.peerId);others.clear();next.forEach((p,id)=>others.set(id,p))
      lastFrame=m.n;lastHost=performance.now();note=''
    }
  })
  const ticker=room.createTicker(12,()=>{
    if(stopped)return
    const now=performance.now(), me=local()
    if(room.isHost){
      for(const [id,time] of seen)if(now-time>8000){seen.delete(id);others.delete(id);seq.delete(id)}
      room.sendRealtime({type:'town',n:++counter,rows:[[room.peerId,me],...others]})
    }else{
      if(now-lastHost>20000){fail('连接超时，请检查网络后重新加入');return}
      if(lastFrame<0||now-lastHost>4000)note='正在连接房主…'
      room.sendRealtimeToHost({type:'move',n:++counter,p:me})
    }
    render(others)
    const names=Array.from(others.values(),p=>p.name), key=JSON.stringify([names,note,room.isHost])
    if(key!==previous){previous=key;status(names,note)}
  })
  return ()=>{stopped=true;ticker.stop();render(new Map());room.leave()}
}
