/**
 * 毛线织物着色器：把整个小镇的表面变成「织出来的」。
 *
 * 这个游戏叫毛线小镇，但房子是 Tripo 出的写实 GLB、家具是纯色方盒 ——
 * 一眼看过去是「一个小镇」，不是「一个毛线小镇」。这里补的就是这层气质：
 * 所有表面都覆着一层一针一针的 V 形线圈，光打上去有真实的起伏，
 * 凑近还能看见绒毛。
 *
 * 为什么不改模型、不画贴图：
 *   1. 六栋房一共才 220–270KB 的 512 贴图，贴图上再画针脚会糊成一片；
 *   2. 换一款毛线的粗细、颜色深浅，只该动几个数字，不该重新导一遍模型。
 *
 * 用什么坐标：
 *   **世界坐标 + 三轴投影**，不用 UV。原因很实在 —— 六个 GLB 的 UV
 *   是各自 AIGC 出来的，密度和朝向都不统一；程序化家具干脆没有 UV。
 *   用世界坐标投影，针脚在整条街上是一样大的，走到哪都连着同一张布。
 *
 * 关键手法（按对观感的贡献排序）：
 *   1. `diffuseColor` 按线圈明暗调制 —— 股线亮、沟槽暗，这一条就撑起八成体积感；
 *   2. `normal` 按图案梯度扰动 —— 让起伏真的跟着太阳转，而不是画上去的贴图；
 *   3. 粗糙度在沟槽里抬高 —— 缝里不会拉出长高光（羊毛不反光）；
 *   4. 高频噪点做绒毛 —— 只在还看得清针脚的距离加，远了要退掉。
 *
 * 摩尔纹是这类程序化图案最大的坑：一面 10 米外的墙，一个像素盖住的
 * 线圈数会超过一个，图案立刻开始抖。所以整段用 `fwidth` 量像素足迹，
 * 足迹接近一个线圈时把图案淡到 0.55（纯色），再远就是干净的墙面。
 */
import * as THREE from 'three'
import { FRAG_BODY, FRAG_HEAD, VERT_BODY, VERT_HEAD } from './shaders'

/** 织物参数。数字都按「米」和「明暗倍率」说话，不做百分比换算 */
export interface YarnOpts {
  /** 每米多少个线圈。房子墙面 26–34、家具 50–70、地面 12–18 */
  scale?: number
  /** 明暗对比强度。0 = 平，0.4 = 看得出针脚，0.8 = 毛线毯 */
  contrast?: number
  /** 法线扰动强度。0.5 左右，太大会像砂纸 */
  bump?: number
  /** 绒毛噪点强度。0.3 是「凑近才看得见」，0.8 会满屏颗粒 */
  fuzz?: number
}

// 五个预设。放在这里是为了让调用点只写一个名字，不散落一堆魔数。
//
// 针脚尺寸的取舍：全城统一在 26–34 针/米（一格 3–4cm），不是按物体大小各配一套。
// 一开始家具用 58 针/米，结果 8 米外的树冠、路灯上的针脚已经细到一个像素盖住
// 一格，被防摩尔纹的淡化逻辑整片抹平 —— 画面里一半东西有质感、一半是塑料，
// 比全都没有还难受。统一尺度之后，整座镇子读起来就是「一块织出来的地景」。
export const YARN_HOUSE: YarnOpts = { scale: 30, contrast: 0.46, bump: 0.55, fuzz: 0.30 }
export const YARN_GATE: YarnOpts = { scale: 27, contrast: 0.44, bump: 0.55, fuzz: 0.32 }
export const YARN_PROP: YarnOpts = { scale: 34, contrast: 0.34, bump: 0.50, fuzz: 0.32 }
export const YARN_GROUND: YarnOpts = { scale: 17, contrast: 0.20, bump: 0, fuzz: 0.18 }
export const YARN_FENCE: YarnOpts = { scale: 30, contrast: 0.30, bump: 0.45, fuzz: 0.28 }
// 室内光比外面暗得多（进屋 hemi 压到 0.3），同样的对比度在屋里会糊成一团棕，
// 所以针脚加细一档、对比度收到 0.26 —— 屋里要的是「看得出织纹」而不是「明显凹凸」
export const YARN_ROOM: YarnOpts = { scale: 34, contrast: 0.26, bump: 0.45, fuzz: 0.26 }

/** 已经打过补丁的材质打标记，防止同一份材质被 patch 两次（会叠加两套 varyings 直接编译失败） */
const MARK = '__yarnPatched'

/**
 * 网址带 `?noyarn` 时整套织物着色器不生效，等于回到原来的纯贴图画面。
 *
 * 为什么留这个后门：程序化图案是每像素几十条指令的活儿，出问题时
 * 第一件要确认的就是「卡是不是它拖的」。有这个开关，同一台机器上
 * 开一次关一次就能对比出来，不用回滚代码。
 */
const DISABLED =
  typeof location !== 'undefined' && /[?&]noyarn\b/.test(location.search)

/**
 * 把一份标准材质变成织物材质。返回值就是传入的那份，方便链式写。
 *
 * 只认 `MeshStandardMaterial`：painted 的 `MeshBasicMaterial`（比如自发光贴图板）
 * 不吃光照，加了也看不出起伏。
 */
export function yarnify(
  mat: THREE.Material,
  opts: YarnOpts = YARN_HOUSE,
): THREE.Material {
  const std = mat as THREE.MeshStandardMaterial
  if (!std.isMeshStandardMaterial) return mat
  if (DISABLED) return mat
  if (std.userData[MARK]) return mat
  std.userData[MARK] = true

  // uniform 对象由材质自己持有：同一份程序（customProgramCacheKey 相同）
  // 被所有织物材质共用，但每份材质上传自己的数值 —— 房子和家具针脚大小不同就靠这个
  const u = {
    uYarnScale: { value: Math.max(2, opts.scale ?? 30) },
    uYarnContrast: { value: opts.contrast ?? 0.4 },
    uYarnBump: { value: opts.bump ?? 0.55 },
    uYarnFuzz: { value: opts.fuzz ?? 0.3 },
  }

  std.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u)

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_HEAD}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_BODY}`)

    // 头部直接接在最前面：precision 与 defines 是渲染器在外面加的，我们的
    // 函数声明只需在 main 之前，放最前面最稳，也不依赖某个 chunk 一定存在
    shader.fragmentShader =
      FRAG_HEAD + shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>\n${FRAG_BODY}`,
      )
  }

  // 所有织物材质共用一个程序。默认的 cacheKey 是 onBeforeCompile.toString()，
  // 闭包里带着 u 的引用，打印出来却是一样的源码 —— 显式给个常量更保险
  std.customProgramCacheKey = () => 'yarn-v1'
  std.needsUpdate = true
  return mat
}

/**
 * 把一棵子树里所有标准材质都变成织物。
 *
 * 给 GLB 用：GLTFLoader 出来的材质可能是数组（多材质网格），也可能
 * 同一份材质被多个 mesh 共用 —— 靠 MARK 去重，重复调用无副作用。
 */
export function yarnifyTree(root: THREE.Object3D, opts: YarnOpts = YARN_HOUSE): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of mats) yarnify(m, opts)
  })
}

/**
 * 批量织一棵子树，但**跳过本来就不该是毛线的东西**。
 *
 * 和 `yarnifyTree` 的区别只有一件事：多了三道过滤，所以可以放心地拿整棵
 * 场景子树去扫，不必逐个 mesh 挑。三条判据都是踩出来的：
 *
 *   1. `transparent && opacity < 0.6` —— 窗玻璃、贴在地面上的染色层、
 *      路肩那层淡土色。给这种「叠在别的东西上面」的薄片织针脚，等于把
 *      底下那层针脚又叠一遍，两层图案频率稍有差就会互相干涉，远看是脏的。
 *      0.6 这个界正好放过路肩（0.55）和色斑（0.18），又不误伤田地的 0.62。
 *   2. `emissive 非黑 && emissiveIntensity >= 1.2` —— 灯泡里那颗最亮的东西。
 *      自己会发光的物件不该有织物该有的明暗起伏，织上去只会把光压脏；
 *      而灯罩那种微微透光的（0.4–0.95）照织，布料灯罩本来就该有织纹。
 *   3. 名字里带 `sprite` / `glow` —— 光晕面片，它们连 Mesh 的光照都不吃。
 *
 * 其余（玻璃罩、门把手这种小金属件）照织：毛线小镇里把手也是毛线团，
 * 反而更像手作。真要保留金属感，调用方自己先标 `userData.__yarnPatched`。
 */
export function yarnifyAuto(root: THREE.Object3D, opts: YarnOpts = YARN_HOUSE): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    if (/sprite|glow/i.test(mesh.name ?? '')) return
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of mats) {
      const std = m as THREE.MeshStandardMaterial
      if (!std || !std.isMeshStandardMaterial) continue
      if (std.transparent && std.opacity < 0.6) continue
      const lit = std.emissive && std.emissive.getHex() !== 0 && std.emissiveIntensity >= 1.2
      if (lit) continue
      yarnify(std, opts)
    }
  })
}
