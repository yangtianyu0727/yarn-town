import { HOUSES, DISTRICT } from './design'
export const homes = [...HOUSES,...DISTRICT]
const names = ['栗子','露露','小满','南瓜','青苔','星芒','松塔','米糕','铃兰','小溪','阿榛','枫叶','麦穗','花芽','墨墨','小茗']
export const colors = ['#df7669','#6ebcb1','#f1b955','#a892db','#80ad62','#68a6db','#e99bb7']
export const goods = [
  {name:'防雨毡',method:'叠毡压缝',keys:'eeff',pay:36,lines:['阁楼又漏雨了，能替我补好屋顶吗？','雨水顺着窗沿滴在画纸上，帮我封一下吧。','门廊的小燕窝淋湿了，能替它挡挡雨吗？']},
  {name:'保温墙毡',method:'夹层绗缝',keys:'effee',pay:40,lines:['我很怕冷，北墙能再加厚一点吗？','床头贴着外墙，夜里总有股凉气。','刚发芽的番茄怕霜，能把花房围暖吗？']},
  {name:'挡风门帘',method:'编边坠穗',keys:'efee',pay:32,lines:['一开门炉火就被吹灭了，能挡挡风吗？','门缝老往里钻落叶，我都扫了三遍了。','走廊的穿堂风把谱子吹得到处都是。']},
  {name:'隔音地毯',method:'密织起绒',keys:'feefe',pay:42,lines:['楼板吱呀响，我练舞怕吵醒楼下。','小狗半夜跑来跑去，能让爪子轻些吗？','织机一踩就震，隔壁的宝宝睡不好。']},
  {name:'遮光窗帘',method:'双层锁边',keys:'ffeef',pay:38,lines:['夜班回来天就亮了，能帮我遮住晨光吗？','西晒让书脊褪了色，想护住这排旧书。','今晚放皮影戏，窗外的路灯太亮啦。']},
  {name:'羊毛坐垫',method:'填绒收口',keys:'eef',pay:26,lines:['奶奶的木椅太硬，坐一会儿就腰酸。','窗台凉冰冰，小猫却最爱趴在那儿。','我要坐着缝一整天衣裳，凳子硌得慌。']},
  {name:'围巾',method:'绕针织纹',keys:'efef',pay:28,lines:['清晨去送信，山风总往领口钻。','弟弟第一次看雪，想送他一份暖暖的礼物。','明天去松林找松果，脖子可得裹严实。']},
]
export const dyes=['莓果红','湖水蓝','向日黄','松针绿','丁香紫','蜜桃粉','柑橘橙','薄荷青','深海蓝','奶油白','栗子棕','石墨灰']
export const paints=[0xe25369,0x39a4be,0xffb932,0x45844e,0x9263c5,0xf699b6,0xf37f30,0x65d9b0,0x34579f,0xfff1cd,0x915537,0x545768]
export type Layout=Record<string,{x:number;z:number;turn:number}>
export const weatherNames = ['晴天','阴天','雪天','雨天'] as const
export const sunset = 19 * 60
export function drawWeather(){ return Math.floor(Math.random()*weatherNames.length) }
export function nextMorning(life:Life){
  life.day++
  life.minute=7*60
  life.weather=drawWeather()
  if(life.active && letter(life,life.active)?.urgent) life.rush=true
}
export function newLife(){return {character:'zhen',variant:'A',day:1,minute:420,weather:drawWeather(),rush:false,layout:null as Layout|null, legacyDye:-1, name:'',home:'',paint:{} as Record<string,string>,done:{} as Record<string,number>,active:'',ready:false,dye:0}}
export type Life = ReturnType<typeof newLife>
export function letter(life:Life,id:string){
  const i=homes.findIndex(h=>h.id===id)
  if(i<0 || id===life.home) return null
  const count=life.done[id]??0, index=(i+count)%goods.length
  const item=goods[index]!
  const urgent=(life.active===id && life.rush) || (life.weather===3 && [0,2].includes(index)) || (life.weather===2 && [1,2,6].includes(index))
  const reward=urgent ? item.pay*1.5 : item.pay
  return {id,urgent,reward,target:life.active===id && life.legacyDye>=0 ? life.legacyDye : (i*5+count*7+2)%dyes.length,house:homes[i]!.name,who:names[i]!,color:colors[i%colors.length]!,item,index,line:item.lines[(Math.floor((i+count)/7))%3]!}
}
