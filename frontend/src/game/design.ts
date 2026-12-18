/**
 * 毛线小镇 · 全局设计数据
 *
 * v1.0 布局：**一条村道穿过镇子**，六栋房子沿路左右错落。
 * 没有广场，没有十字路，没有环岛 —— 进门就是一条路，走到底就逛完了。
 */

/**
 * 村道被切成南 / 中 / 北三段。
 *
 * 分段的唯一用途是**引导文案**：玩家从南门进来，说「往南」会走反，
 * 所以每段各写一句自己的走法（见 ZoneDef.dir），卡片上直接念给玩家听。
 * 段与段之间没有墙、没有门槛，走起来是连着的一条路。
 */
export type ZoneId = 'south' | 'mid' | 'north'

export type BuildingId = 'mailbox' | 'lamp' | 'bench' | 'tree' | 'flowerbed'

export interface BuildingDef {
  id: BuildingId
  name: string
  price: number
  blurb: string
}

/**
 * 路边五件能建的小设施。
 *
 * 价格 8 → 20 是刻意排的梯度：信箱最先建（8 颗宝石，新手开局就有 20 颗，
 * 第一下不会卡住），越往后越贵，但都不超过打一关的收益（18–36 颗），
 * 所以「建东西」不会变成攒钱的苦差事。
 */
export const BUILDINGS: Record<BuildingId, BuildingDef> = {
  mailbox: { id: 'mailbox', name: '信箱', price: 8, blurb: '先有个收信的地方' },
  lamp: { id: 'lamp', name: '路灯', price: 12, blurb: '天黑之前先亮起来' },
  bench: { id: 'bench', name: '长椅', price: 14, blurb: '走累了能坐一会' },
  flowerbed: { id: 'flowerbed', name: '花坛', price: 16, blurb: '一丛颜色' },
  tree: { id: 'tree', name: '小树', price: 20, blurb: '街角总得有点绿' },
}

export interface ZoneDef {
  id: ZoneId
  name: string
  /** 店铺卡片里用的方位词（会拼成「南侧」） */
  side: string
  /** 引导文案里用的走法 —— 玩家是从南门外往里走的，说「往南」会走反 */
  dir: string
  /** 区内地面色 */
  pad: number
  /** 装饰植栽色 */
  accent: number
}

export const ZONES: ZoneDef[] = [
  {
    id: 'south',
    name: '村道南段',
    side: '南',
    dir: '往里走',
    pad: 0xcfd4a8,
    accent: 0x9db972,
  },
  {
    id: 'mid',
    name: '村道中段',
    side: '中',
    dir: '再往里走',
    pad: 0xcbd0a4,
    accent: 0x93ab63,
  },
  {
    id: 'north',
    name: '村道北段',
    side: '北',
    dir: '一直走到最里头',
    pad: 0xc9cf9e,
    accent: 0x8fb063,
  },
]

export const ZONE_BY_ID: Record<ZoneId, ZoneDef> = {
  south: ZONES[0]!,
  mid: ZONES[1]!,
  north: ZONES[2]!,
}

export interface PlotDef {
  id: string
  zone: ZoneId
  index: number
  building: BuildingId
  /** 世界坐标（米） */
  x: number
  z: number
  /** 让正面朝向村道 */
  rotY: number
}

const HALF_PI = Math.PI / 2

/**
 * 5 块设施地，全部塞在房子之间的空隙里、贴着路边。
 *
 * 位置不是随便定的：每块都落在「同侧两栋房子中间那段空档」的正中，
 * 这样玩家沿着村道走，每隔几步就有一块能下手的空地，
 * 不用绕到房子背后去找。
 */
export const PLOTS: PlotDef[] = [
  { id: 'south-1', zone: 'south', index: 1, building: 'mailbox', x: -5.2, z: 9.3, rotY: HALF_PI },

  { id: 'mid-1', zone: 'mid', index: 1, building: 'lamp', x: 5.3, z: 3.6, rotY: -HALF_PI },
  { id: 'mid-2', zone: 'mid', index: 2, building: 'flowerbed', x: -5.2, z: -2.1, rotY: HALF_PI },

  { id: 'north-1', zone: 'north', index: 1, building: 'bench', x: 5.3, z: -7.8, rotY: -HALF_PI },
  { id: 'north-2', zone: 'north', index: 2, building: 'tree', x: -5.2, z: -13.6, rotY: HALF_PI },
]

/** 按 id 反查地块 —— 存档里只存 id，读回来要靠它还原坐标 */
export const PLOT_BY_ID: Record<string, PlotDef> = Object.fromEntries(
  PLOTS.map((p) => [p.id, p]),
)

/**
 * 小镇尺寸（米）：23 × 36 的窄长院子。
 *
 * 为什么不是正方形：一条街要「密」，宽了就两边空。
 * 23m 的进深刚好塞下 两侧各 4m 的房子 + 中间 15m 的街面，
 * 房子外沿到院墙只剩 2.6m —— 站在路上左右都是墙和树，不会看见空地。
 */
export const TOWN = {
  halfX: 11.6,
  outerX: 26,
  north: -39,
  halfZ: 18.0,
  plotSize: 4.4,
}

/* ---------------------------------------------------------------- 房子 */

/** GLB 里的门朝哪一面（同一批 AIGC 出的模型朝向并不统一） */
export type DoorSide = 'px' | 'nx'

export interface HouseDef {
  id: string
  name: string
  /** 对应 src/assets/houses/house-*.glb */
  file: 'a' | 'b' | 'c' | 'd' | 'e' | 'f'
  /** 模型里的门朝向 */
  door: DoorSide
  /** 归一化高度（米） */
  height: number
  /** 房心坐标 */
  x: number
  z: number
  /** 正面朝向：0 = 朝 +Z（南），±HALF_PI = 朝东西 */
  rotY: number
  /**
   * 累计通关多少关才能进屋（0 = 一开始就能进）。
   *
   * 六栋房按「越往里走越难进」排：10 / 20 / 30 / 40 / 50 / 60。
   * 门槛只看**累计通关数**，跟建了多少地块、有多少宝石无关 ——
   * 房子是「闯关的奖励」，不是花钱买的。
   */
  unlock: number
}

/**
 * 六栋房子，从南到北按「西、东、西、东、西、东」左右交错。
 *
 * 相邻两栋前后只错开 5.7m，房子沿街就占 4.2–4.6m，
 * 中间只剩 1.1–1.5m 的缝 —— 这是「一条街」能挤到的极限，
 * 再近就得拆墙，再远就散成一片空地。
 * x 收到 ±7.0：墙根到路缘只有 3.3m，一出门就是路。
 */
export const HOUSES: HouseDef[] = [
  { id: 'h1', name: '森林小屋', file: 'c', door: 'px', height: 4.8, x: -7.0, z: 15.0, rotY: HALF_PI, unlock: 10 },
  { id: 'h2', name: '乡村小屋', file: 'e', door: 'px', height: 5.6, x: 7.0, z: 9.3, rotY: -HALF_PI, unlock: 20 },
  { id: 'h3', name: '童话小屋', file: 'd', door: 'px', height: 5.0, x: -7.0, z: 3.6, rotY: HALF_PI, unlock: 30 },
  { id: 'h4', name: '坡顶小屋', file: 'a', door: 'px', height: 5.9, x: 7.0, z: -2.1, rotY: -HALF_PI, unlock: 40 },
  { id: 'h5', name: '绿顶小屋', file: 'b', door: 'nx', height: 5.3, x: -7.0, z: -7.8, rotY: HALF_PI, unlock: 50 },
  { id: 'h6', name: '紫顶小屋', file: 'f', door: 'px', height: 6.7, x: 7.0, z: -13.5, rotY: -HALF_PI, unlock: 60 },
]

/** 按 id 反查房子 —— 存档只记「哪栋房、什么款式」，不记坐标 */
// 房门沿正交方向布置，北街共用一套模型，分户保留中央巷道。
function home(id:string, name:string, file:HouseDef['file'], x:number, z:number, rotY:number, hx:number, hz:number) {
  return {id,name,file,x,z,rotY,hx,hz,door:'px' as const,height:5,unlock:0}
}
export const DISTRICT = [
  home('m182','松果小院','c',-18,8,HALF_PI,4.2,4.05),
  home('m183','云顶阁','e',-18,-5,HALF_PI,4.25,3.4),
  home('m184','钟铃小楼','a',18,-4,-HALF_PI,4.45,4.35),
  home('m187','花溪小院','b',18,10,-HALF_PI,4.75,2.95),
  home('n1','雪松之家','e',-18,-17,HALF_PI,2.6,2.6),
  home('n2','枫糖之家','a',18,-17,-HALF_PI,2.6,2.6),
  home('north1','北街面包屋','d',-5.5,-25.6,0,1.65,2.55),
  home('north2','北街花房','b',2,-24.9,0,1.9,1.95),
  home('north3','北街书屋','f',-1,-31,0,2.25,2.25),
  home('north4','北街茶室','c',7.7,-32,0,1.45,1.65),
]
export const HOUSE_BY_ID: Record<string, HouseDef> = Object.fromEntries(
  [...HOUSES, ...DISTRICT].map((h) => [h.id, h]),
)

/** 第一栋房的门槛，引导文案里要用（「通关 10 关就能进屋」） */
export const FIRST_UNLOCK = HOUSES[0]?.unlock ?? 0

/** 出生点：南门外的土路上，面朝小镇 —— 先看见门，再走进来 */
export const SPAWN = { x: 0, z: 25, yaw: 0, pitch: 0 }

/** 南门门洞半宽 / 门外土路最远能走到的 z（放开门洞走廊用） */
export const GATE = { halfWidth: 1.5, outsideZ: 58 }

/**
 * 村道中心线：从南门 (0, 18) 一路蜿蜒到北头 (-0.8, -17.6)。
 *
 * 三个弯：先往西摆 1.7m，中段往东摆 1.8m，北段再收回来。
 * 摆幅不能再大了 —— 房子墙根就在 ±5.1，路再往外甩就会啃到墙。
 */
export const LANE: [number, number][] = [
  [0, 18],
  [-0.9, 14.4],
  [-1.7, 10.4],
  [-1.5, 6.6],
  [0.4, 2.2],
  [1.6, -2.0],
  [1.8, -6.6],
  [0.6, -10.6],
  [-1.2, -14.0],
  [-1.5, -15.6],
  [-1.0, -16.6],
]

/** 村道宽（米）。太宽像马路，太窄两台车错不开 —— 村里 3 米正好 */
export const LANE_WIDTH = 3.0

/* ---------------------------------------------------------------- 家具 */

/**
 * 屋里能买的东西。
 *
 * 每栋房有四个位：后墙摆大件、靠墙摆柜子、地面铺毯子、屋角摆灯或筐。
 * 一个位只能放一件，但**能换** —— 买过的那款记在 owned 里，
 * 换回去不再收钱。否则选错一次就废了，谁都不敢下手。
 */
export const BED_FRAMES = ['bedWheat','bedRose','bedAcorn','bedLaurel'] as const
export type BedFrame = typeof BED_FRAMES[number]
export type FurniId =
  | BedFrame
  /** 桌子（四款挑一，v2.2 起走 GLB） */
  | 'table'
  /** 程序化的方桌配椅，现在只当桌子的兜底款 */
  | 'tableSet'
  /** 程序化的长桌配椅，v2.2 起下架，留着备查 */
  | 'longSet'
  | 'stools'
  | 'shelf'
  | 'cupboard'
  | 'rugPlain'
  | 'rugStripe'
  | 'basket'
  | 'floorLamp'
  | 'planter'

export type FurniSlot = 'main' | 'wall' | 'floor' | 'corner'

export interface FurniDef {
  id: FurniId
  name: string
  price: number
  blurb: string
  /** 摆在哪个位 */
  slot: FurniSlot
  /** 占地（半宽 / 半深），用来生成碰撞盒；0 = 不挡路（地毯） */
  hw: number
  hd: number
}

export const FURNI: Record<FurniId, FurniDef> = {
  bedWheat: { id: 'bedWheat', name: '麦穗抽屉床', price: 64, blurb: '床底小抽屉，收好冬被', slot: 'main', hw: .9, hd: 1 },
  bedRose: { id: 'bedRose', name: '蔷薇雪橇床', price: 72, blurb: '床尾翘起，像一架小雪橇', slot: 'main', hw: .9, hd: 1 },
  bedAcorn: { id: 'bedAcorn', name: '橡果拱背床', price: 58, blurb: '圆拱床头，适合靠着读书', slot: 'main', hw: .9, hd: 1 },
  bedLaurel: { id: 'bedLaurel', name: '月桂四柱床', price: 86, blurb: '四根高柱围出安静的小天地', slot: 'main', hw: .9, hd: 1 },
  // 60 = 桌子四款一个价；比书架（40）贵一档，毕竟占了后墙正中最大的一块地
  table: { id: 'table', name: '桌子', price: 60, blurb: '四款挑一，摆好随时能换', slot: 'main', hw: 0.5, hd: 0.5 },
  tableSet: { id: 'tableSet', name: '桌椅组', price: 56, blurb: '方桌配两把靠背椅', slot: 'main', hw: 0.92, hd: 0.92 },
  longSet: { id: 'longSet', name: '长桌组', price: 68, blurb: '长桌配两把椅，摆得下碗', slot: 'main', hw: 1.05, hd: 0.9 },
  // 40 = 跟街边花坛一个价（花坛 40 / 路灯 50），不凑零头
  shelf: { id: 'shelf', name: '书架', price: 40, blurb: '一格格都塞满', slot: 'wall', hw: 0.22, hd: 0.82 },
  cupboard: { id: 'cupboard', name: '碗柜', price: 42, blurb: '盘子和罐子有地方放', slot: 'wall', hw: 0.26, hd: 0.6 },
  planter: { id: 'planter', name: '花架盆栽', price: 20, blurb: '屋里也要有点绿', slot: 'wall', hw: 0.26, hd: 0.26 },
  rugPlain: { id: 'rugPlain', name: '素色编织毯', price: 28, blurb: '粗线织的，踩上去软', slot: 'floor', hw: 0, hd: 0 },
  rugStripe: { id: 'rugStripe', name: '条纹毯', price: 34, blurb: '一道一色，最闹的一张', slot: 'floor', hw: 0, hd: 0 },
  floorLamp: { id: 'floorLamp', name: '落地灯', price: 48, blurb: '买下就把屋子点亮', slot: 'corner', hw: 0.24, hd: 0.24 },
  stools: { id: 'stools', name: '板凳组', price: 34, blurb: '三张圆凳，来客人有座', slot: 'corner', hw: 0.62, hd: 0.62 },
  basket: { id: 'basket', name: '毛线筐', price: 18, blurb: '一筐彩色线球', slot: 'corner', hw: 0.3, hd: 0.3 },
}

/** 每个位能挑哪几款（数组顺序就是面板里的顺序） */
export const SLOT_FURNI: Record<FurniSlot, FurniId[]> = {
  // v2.2：桌椅组 / 长桌组 合成一项「桌子」，四款 GLB 挑一（见下面的 TABLES）
  main: ['table'],
  wall: ['shelf', 'cupboard', 'planter'],
  floor: ['rugPlain', 'rugStripe'],
  corner: ['floorLamp', 'stools', 'basket'],
}

export const SLOT_ORDER: FurniSlot[] = ['main', 'wall', 'floor', 'corner']

/* ------------------------------------------------------------ 书架 */

/**
 * 屋里书架的四个款式（四款 GLB）。
 *
 * 书架原本是程序化拼的（`furniture.ts` 的 `shelf()`），v2.0 换成模型，
 * 规矩照街上花坛那套抄：**挑一款摆上去，摆好之后随时能换（5 颗宝石），款式落盘**。
 * 程序化那款留着兜底 —— 模型没下完的那零点几秒，墙上也得有个书架。
 *
 * 归一化按**高度**：四个原件的原始高度都是 0.98（量出来的），统一缩到 1.95m
 * 还是齐的，六间屋各摆一个不会一高一矮。层高 2.72，留得出天花板那三根木梁。
 *
 * 宽深差得很多（antique 深 0.87m，wood 只有 0.34m），所以**不能共用锚点** ——
 * 摆放时按各自半深把背板贴到墙上，见 `rooms.ts` 的 `refreshShelf()`。
 */
export type ShelfStyle = 'antique' | 'cabinet' | 'wood' | 'vitrine'

export interface ShelfStyleDef {
  id: ShelfStyle
  name: string
  blurb: string
  /** 归一化后的高度（米） */
  height: number
}

export const SHELVES: Record<ShelfStyle, ShelfStyleDef> = {
  antique: { id: 'antique', name: '古董书架', blurb: '厚木头压着旧书，最沉得住', height: 1.95 },
  cabinet: { id: 'cabinet', name: '木质展示柜', blurb: '拱顶柜里摆着瓷瓶和书', height: 1.95 },
  wood: { id: 'wood', name: '红木书柜', blurb: '六层旧书顶到檐，深红漆面', height: 1.95 },
  vitrine: { id: 'vitrine', name: '玻璃展柜', blurb: '玻璃门里摆瓷瓶，底下带抽屉', height: 1.95 },
}

export const SHELF_ORDER: ShelfStyle[] = ['antique', 'cabinet', 'wood', 'vitrine']

/** 换一款书架 5 颗宝石，跟花坛（5）、路灯（5）一个价 */
export const SHELF_SWAP = 5

/* ------------------------------------------------------------ 桌子 */

/**
 * 屋里桌子（后墙那件大件）的四个款式。
 *
 * 原来这个位上是「桌椅组 / 长桌组」两件程序化家具，v2.2 换成四款 GLB，
 * 规矩照花坛、书架那一套：**四款并排挑一款，摆好随时能换（5 颗宝石），款式落盘**。
 * `tableSet` 留着兜底 —— 模型没下完的那零点几秒，后墙正中不能空着。
 *
 * 归一化按**高度**，四款一律 0.75m（跟原来的长桌组桌面一样高）。
 * 四个原件的原始高度都是 0.98（Tripo 统一尺度），但他们的「胖瘦」差很多 ——
 * 书桌宽 0.66、床头柜只有 0.30。要的是「四张桌子摆一屋，高度一致」，
 * 宽度各随各的比例，不然窄柜会被横向拉成一块板。
 */
export type TableStyle = 'desk' | 'nightstand' | 'bedside' | 'round'

export interface TableStyleDef {
  id: TableStyle
  name: string
  blurb: string
  /** 归一化后的高度（米） */
  height: number
}

export const TABLES: Record<TableStyle, TableStyleDef> = {
  desk: { id: 'desk', name: '古典书桌', blurb: '绿呢桌面，笔搁着、书堆着', height: 0.75 },
  nightstand: { id: 'nightstand', name: '高脚边几', blurb: '细腿上撑一方小台，油灯亮着', height: 0.75 },
  bedside: { id: 'bedside', name: '木床头柜', blurb: '抽屉配台灯，搁床边的那件', height: 0.75 },
  round: { id: 'round', name: '圆形木桌', blurb: '椭圆桌面，四条腿带横档', height: 0.75 },
}

export const TABLE_ORDER: TableStyle[] = ['desk', 'nightstand', 'bedside', 'round']

/** 换一款桌子 5 颗宝石，跟花坛、路灯、书架一个价 */
export const TABLE_SWAP = 5

/** 四个位的中文名，面板分组标题直接用（「后墙 / 靠墙 / 地面 / 屋角」） */
export const SLOT_LABEL: Record<FurniSlot, string> = {
  main: '后墙',
  wall: '靠墙',
  floor: '地面',
  corner: '屋角',
}

/* ------------------------------------------------------------ 街边装饰 */

/**
 * 村道两侧的十处空地。
 *
 * 位置不是拍脑袋定的：把路缘曲线、六栋房的占地、门口的 2.8 米石板路、
 * 已经栽好的五个路边花坛、三盏旧灯、长椅、信箱、纺车全部写成障碍，
 * 沿路两侧扫了一遍，只找出这些「贴得住路缘、又不长在人家门口」的空档
 * （脚本见 scripts/find-decor.mjs）。再多就得挤到石板上。
 *
 * **用途是固定的**：每处空地要么只能种花坛，要么只能立路灯。
 * 以前是「走到跟前二选一」，结果是整条街的花坛和灯谁在哪儿全看玩家心情，
 * 路灯可能挤成三盏、也可能一段路一盏都没有。现在按沿路间距先把灯位定死
 * （15.1 / 5.1 / -2.6 / -10.0，四盏大致等距），剩下的才是花坛位。
 */
export type DecorUse = 'flower' | 'lamp'

export interface DecorSpot {
  id: string
  x: number
  z: number
  /** 朝路的角度，灯头要扭向路面 */
  rot: number
  /** 这块空地固定用来干嘛 —— 站到跟前之前就知道 */
  use: DecorUse
}

export const DECOR_SPOTS: DecorSpot[] = [
  { id: 'd1', x: 1.47, z: 15.1, rot: -1.65, use: 'lamp' },
  { id: 'd2', x: 0.99, z: 13.1, rot: -1.7, use: 'flower' },
  { id: 'd3', x: 0.6, z: 7.1, rot: -1.6, use: 'flower' },
  { id: 'd4', x: 1.24, z: 5.1, rot: -1.7, use: 'lamp' },
  { id: 'd5', x: -1.52, z: 1.4, rot: 1.8, use: 'flower' },
  { id: 'd6', x: -0.9, z: -0.6, rot: 2.0, use: 'flower' },
  { id: 'd7', x: -0.51, z: -2.6, rot: 2.1, use: 'lamp' },
  { id: 'd8', x: -0.33, z: -4.6, rot: 2.2, use: 'flower' },
  { id: 'd9', x: -1.35, z: -10.0, rot: 1.5, use: 'lamp' },
  { id: 'd10', x: 0.72, z: -15.7, rot: -1.9, use: 'flower' },
]

/** 按 id 反查空地 —— 存档存的是「哪处空地种了什么」，读回来看这里 */
export const DECOR_BY_ID: Record<string, DecorSpot> = Object.fromEntries(
  DECOR_SPOTS.map((d) => [d.id, d]),
)

/** 只能种花坛的空地（6 处），按 z 从南到北 */
export const FLOWER_SPOTS = DECOR_SPOTS.filter((d) => d.use === 'flower')
/** 只能立路灯的空地（4 处），沿路大致等距 */
export const LAMP_SPOTS = DECOR_SPOTS.filter((d) => d.use === 'lamp')

/** 存档里记的种类：花坛 / 路灯 */
export type DecorKind = DecorUse

/**
 * 一处装饰用的款式。
 *
 * 花坛和路灯各有一套 id，互不重叠，所以并成一个联合类型就够了 ——
 * 写存档时不用按 kind 分两种结构，读回来按 key 属于谁自动认。
 */
export type DecorStyle = FlowerStyle | LampStyle

/** 存档里一处空地的记录 */
export interface DecorPlacement {
  kind: DecorKind
  /** 种的是哪一款花坛 / 立的是哪一款路灯 */
  style: DecorStyle | null
}

export interface DecorDef {
  kind: DecorKind
  name: string
  price: number
  blurb: string
}

export const DECOR: Record<DecorKind, DecorDef> = {
  flower: { kind: 'flower', name: '花坛', price: 40, blurb: '四款里挑一款，种下去就开' },
  lamp: { kind: 'lamp', name: '路灯', price: 50, blurb: '四款里挑一款，立起来就亮' },
}

/* ---------------------------------------------------- 花坛款式（四种 GLB） */

/**
 * 四个花坛模型。都是 Tripo 那一路 AIGC 出的，原件 4.3–4.9MB / 5.8 万面 /
 * 4096 贴图，压到 370–425KB（simplify 0.14 / 512 贴图 / meshopt）。
 *
 * 归一化按**宽度**而不是高度：四个模型的胖瘦差得远（庭院花坛是 2.2:1 的长条，
 * 花卉是 1.3:1 的圆丘），按高度归一化会让长条花坛横着捅出去半米。
 * `width` 是横向目标宽度，高度按原模型比例跟着走。
 */
export type FlowerStyle = 'tuft' | 'border' | 'daisy' | 'bush'

export interface FlowerStyleDef {
  id: FlowerStyle
  name: string
  blurb: string
  /** 归一化后的横向宽度（米） */
  width: number
}

export const FLOWERS: Record<FlowerStyle, FlowerStyleDef> = {
  tuft: { id: 'tuft', name: '花卉', blurb: '圆鼓鼓一丛，黄花配粉花', width: 1.05 },
  border: { id: 'border', name: '庭院花坛', blurb: '长条土坛，高高低低一排', width: 1.5 },
  daisy: { id: 'daisy', name: '花卉盆景', blurb: '一圈白雏菊，中间紫花', width: 1.05 },
  bush: { id: 'bush', name: '花坛', blurb: '圆土台，中间一丛绿灌木', width: 1.0 },
}

export const FLOWER_ORDER: FlowerStyle[] = ['tuft', 'border', 'daisy', 'bush']

/**
 * 换一款的价钱。
 *
 * 比买新的（40）便宜得多 —— 花坛是拿来反复折腾的，看腻了就换，
 * 5 颗宝石差不多是打两关的零头。收 0 反而不好：会让「挑款式」这件事
 * 变得没有重量，四款摆在那里像四个开关。
 */
export const FLOWER_SWAP = 5

/** 相邻两处花坛不许重样的判定距离（米）。只在生成默认款式时用；玩家自己换掉的不受限制 */
export const FLOWER_SPREAD = 4.2

/**
 * 场景自带花坛的存档 key。
 *
 * 用「来源 + 序号」而不是数组下标：某栋房加载失败会被跳过，
 * 用下标的话后面所有花坛的 key 会整体错位，存档里的款式就全串了。
 */
export function bedKey(source: 'road' | 'house', owner: string, index: number): string {
  return source === 'road' ? `road-${index}` : `bed-${owner}-${index}`
}

/* ---------------------------------------------------- 路灯款式（四种 GLB） */

/**
 * 四个路灯模型。
 *
 * 跟花坛一样是 AIGC 出的，原件 1.7MB–59.6MB（那个 59MB 的有一百万顶点），
 * 压到 155–543KB（simplify 0.04–0.16 / 512 贴图 / meshopt）。
 *
 * 归一化跟花坛正好相反，这里按**高度**：灯是要在路边站成一排的，
 * 四盏高矮不一会一眼看出是拼凑的；胖瘦差得多反而还能当「不同款」。
 * 但横向也不能完全放开 —— 石头灯柱的底座本来就是 0.4m，按 2.2m 归一化
 * 之后底座 0.9m，压在 3m 宽的村道边会伸出路面，所以它俩各有自己的
 * `height` 和 `foot`（碰撞半宽），见 `lamps.ts`。
 */
export type LampStyle = 'street' | 'curl' | 'stone' | 'lantern'

export interface LampStyleDef {
  id: LampStyle
  name: string
  blurb: string
  /** 归一化后的总高（米） */
  height: number
}

export const LAMPS: Record<LampStyle, LampStyleDef> = {
  street: { id: 'street', name: '街灯', blurb: '细杆挂一盏，四面都透光', height: 2.25 },
  curl: { id: 'curl', name: '弯臂路灯', blurb: '灯头伸过路面，光洒在脚前', height: 2.2 },
  stone: { id: 'stone', name: '石灯柱', blurb: '石座压得稳，风吹不晃', height: 2.05 },
  lantern: { id: 'lantern', name: '六角路灯', blurb: '一圈竖棂，暖黄最浓', height: 2.4 },
}

export const LAMP_ORDER: LampStyle[] = ['street', 'curl', 'stone', 'lantern']

/** 换一款路灯的价钱。跟花坛一个价：都是「看不顺眼了随手换一下」 */
export const LAMP_SWAP = 5

/** 相邻两盏灯不许重样的判定距离（米）。灯比花坛稀，间距要放大 */
export const LAMP_SPREAD = 7.5

/** 场景自带路灯的存档 key（`street-0` …） */
export function lampKey(index: number): string {
  return `street-${index}`
}

/* ---------------------------------------------------------------- 关卡 */

/**
 * 毛线色板。下标与 patterns.ts 的字符表一一对应
 * （r/y/g/b/p/o/k/v/t/w = 0…9）
 *
 * 原来是 6 色，一关最多用 4 种，整块画面土黄一片 —— 加到 10 色之后，
 * 一幅图能同时用 7 种，才有「毛线铺开」的那种热闹。
 *
 * `body` 是线球的正色，`dark` 是背光和阴影色（线球的底、图案方块的描边都用它）。
 * 后四个（墨黑/葡萄紫/湖青/米白）是 v3.0 新加的，站位在色板末尾 ——
 * **不要插在中间**，否则老存档里记着的颜色下标会整体错位。
 * 米白是唯一的浅色，图案底布已经为此加深了一档，否则浅色线会在底布上化掉。
 */
export const YARN_COLORS = [
  // v3.1：整板换了调子。上一版全是「加了灰」的莫兰迪色（珊瑚红 #df7a6a、叶绿 #82b06a…），
  // 十种摆一块儿互相之间拉不开，满屏还是那几张熟人脸。现在这十种把色相铺满
  // 红/橙/黄/绿/青/蓝/紫/粉，再加一黑一白压角，每种都够纯够亮，一眼分得清。
  // 顺序和 id 一个都没动 —— 只换 RGB，老存档里的颜色下标不会错位。
  { id: 'coral', name: '朱红', body: 0xef5f52, dark: 0xb8332a },
  { id: 'amber', name: '明黄', body: 0xf5c534, dark: 0xbd8d11 },
  { id: 'leaf', name: '草绿', body: 0x5ec44f, dark: 0x2f8a26 },
  { id: 'sky', name: '晴蓝', body: 0x4a9ce8, dark: 0x1f68b4 },
  { id: 'plum', name: '桃粉', body: 0xf2729f, dark: 0xb93765 },
  { id: 'clay', name: '焦糖', body: 0xd97f3c, dark: 0x9c5016 },
  { id: 'ink', name: '墨黑', body: 0x40384d, dark: 0x1f1a29 },
  { id: 'grape', name: '亮紫', body: 0x9960d6, dark: 0x6531a6 },
  { id: 'teal', name: '青绿', body: 0x2eb9a3, dark: 0x0f7f70 },
  { id: 'cream', name: '奶白', body: 0xfdf3df, dark: 0xcfb893 },
]

/**
 * 线球堆的摆放：6 列 × 3 行 = 18 堆。
 * 每一堆是一摞球，只有最上面那颗能点，堆空了这一格就消失。
 *
 * 为什么是 18 而不是 24：一个球能吸掉 3 块图案，所以一关只发 28–42 个球。
 * 摊到 24 堆每堆只剩 1–2 个，「一摞」就没了；18 堆每堆 2–3 个刚好。
 * 球池洗完牌再轮流发，堆顶颜色天然分散，不会一开局就全部吸不动。
 */
export const PILE_COLS = 6
export const PILE_ROWS = 3
export const PILE_COUNT = PILE_COLS * PILE_ROWS

/** 候补槽：塞满就输 */
export const TRAY_SIZE = 7

/**
 * 星级只看一件事：整局里候补槽最多同时放了几颗球。
 *
 * 一颗球 3 点缠绕量，缠不满就带着余量落进槽里等 —— 所以这个数字
 * 其实就是「有几颗球没能在一次里缠满 3 块」。挑颜色挑得准的高手
 * 全程只有 1 颗，随手点的人会攒到 3–4 颗。
 *
 * **门槛按颜色数放宽**（v3.0 加）：这一条是跑模拟才发现的 —— 7 色的热气球
 * 就算每一步都挑「列底露得最多的那种色」，候补槽里也永远压着 5 颗球。
 * 因为一幅图 14 列要摊 7 种颜色，平均每种只占 2 列，凑不满「一次吸 3 块」。
 * 颜色越多、槽里同时躺着几颗越是常态，还按「≤2 颗才三星」算，
 * 高色关卡就永远拿不到三星。所以：
 *
 *   2–5 色 —— 老规矩（≤2 / ≤4），一棵树和一朵花的门槛一点没动；
 *   6 色   —— ≤4 / ≤5；
 *   7 色   —— ≤5 / ≤6。
 *
 * `colors` 不传就按 6 色算（老存档、老调用点不会因为少传参数而变严）。
 */
export function starsFor(peak: number, colors = 6): number {
  if (peak <= Math.max(2, colors - 2)) return 3
  if (peak <= Math.max(4, colors - 1)) return 2
  return 1
}

/**
 * 通关宝石：3 星 36 / 2 星 26 / 1 星 18，每往后十关再加 4。
 *
 * 这么定是为了让「多拿一星」比「多打一关」更划算 —— 三星一关 36 颗，
 * 相当于 1 星打两关（36 = 18×2）。玩家自然会想把手上的图拆干净，
 * 而不是猛冲关卡数。后面的关加价也是同理：越深越贵，但涨幅远小于星级差。
 */
export function gemsFor(level: number, stars: number): number {
  const base = stars >= 3 ? 36 : stars === 2 ? 26 : 18
  return base + Math.floor((level - 1) / 10) * 4
}

/**
 * 一次性启动资金。
 *
 * 20 颗刚好够建最便宜的信箱（8）再留 12 颗试错，但买不起路灯（12）+
 * 花坛（40）这种组合 —— 第一次「想买买不起」必须在打过一关之后才出现，
 * 开局就把人堵在商店里不合适。
 */
export const START_GEMS = 20
