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

/**
 * 顶点着色器：把世界坐标和世界法线带给片元。
 *
 * 为什么不用 three 自带的 `vWorldPosition`：只有部分材质块会生成它，
 * 而且法线在标准材质里只有视图空间的 `vNormal`，做不了世界空间的梯度。
 * 自己加两个 varying 最省事，也不跟别的 chunk 抢名字。
 */
const VERT_HEAD = /* glsl */ `
varying vec3 vYarnPos;
varying vec3 vYarnNrm;
`

/**
 * 顶点着色器：在 `begin_vertex` 之后取世界坐标。
 *
 * 这个位置 `transformed` 和 `objectNormal` 都已在作用域里，且尚未被
 * 光影相关的变换吃掉；`mat3(modelMatrix)` 忽略平移、只取旋转与缩放 ——
 * 房子是等比缩放的（houses.ts 里统一 scale.setScalar），所以法线不会被拉歪。
 *
 * `USE_INSTANCING` 那段是为了 InstancedMesh（scatter.ts 的草、野花全是它）：
 * 实例的世界位置写在 `instanceMatrix` 里，`modelMatrix` 只有整个 mesh 的，
 * 不乘它的话所有实例会共用同一个世界坐标 —— 图案会死死钉在原地，草一摆就"错位"。
 * three 会给实例化材质自动加这个 define，所以两种材质各编一份程序，安全。
 */
const VERT_BODY = /* glsl */ `
  #ifdef USE_INSTANCING
    mat4 yarnModel = modelMatrix * instanceMatrix;
  #else
    mat4 yarnModel = modelMatrix;
  #endif
  vYarnPos = (yarnModel * vec4(transformed, 1.0)).xyz;
  vYarnNrm = normalize(mat3(yarnModel) * objectNormal);
`

/**
 * 片元着色器：图案函数 + 参数。
 *
 * `yKnit` 一次求值要跑三次投影（三轴），所以下面所有地方都尽量复用结果：
 * 法线梯度只额外采样三次，不做更多。
 */
const FRAG_HEAD = /* glsl */ `
uniform float uYarnScale;
uniform float uYarnContrast;
uniform float uYarnBump;
uniform float uYarnFuzz;

varying vec3 vYarnPos;
varying vec3 vYarnNrm;

// 便宜的整数哈希。用 sin 会在大坐标上丢精度（世界坐标能到几十米），
// 乘加两轮的 fract 在小镇上够用且不会出现条带。
float yHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// 值噪声：绒毛用。只需要「细碎、无方向性」，不需要连续导数
float yNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = yHash(i);
  float b = yHash(i + vec2(1.0, 0.0));
  float c = yHash(i + vec2(0.0, 1.0));
  float d = yHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// 点到线段距离。线圈的两条腿就是两条线段
float ySeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(1e-5, dot(ba, ba)), 0.0, 1.0);
  return length(pa - ba * h);
}

/**
 * 一个线圈单元，f 是单元内的归一化坐标。
 *
 * 形状：顶点在下方 (0, 0.02)，两条腿斜到 (±0.44, 0.62)，顶点绕一个小弧 ——
 * 就是毛线最基本的「V」。真实的下针是一个圈套住上一个圈，投影下来
 * 正好是这两条腿加顶部那道弯，所以画到这里就够认了。
 */
float yStitch(vec2 f, float thick) {
  vec2 c = vec2(f.x - 0.5, f.y - 0.02);
  float d = ySeg(c, vec2(-0.44, 0.0), vec2(0.0, 0.62));
  d = min(d, ySeg(c, vec2(0.44, 0.0), vec2(0.0, 0.62)));
  d = min(d, abs(length(c - vec2(0.0, 0.60)) - 0.072));
  // thick 是股线半径（单元内比例）。0.25*thick 是实心芯，往外才是边缘
  return 1.0 - smoothstep(thick * 0.25, thick, d);
}

/**
 * 一层线圈。
 *
 * 行与行**基本对齐**（只错 6%），这是平针的织法：一列 V 竖着叠成一条链，
 * 每条腿顶到上一针的顶点上。试过整行错开半列（那是上下针/桂花针），
 * 出来是菱形网 —— 远看像铁丝围栏，完全不是毛线。这一点很关键，
 * 针脚像不像毛线，八成取决于「竖列有没有对齐」，而不是针脚本身多细。
 *
 * 每行再叠一个很小的随机抖动（±6% 列宽）：真手织没有绝对齐的，
 * 但抖太多会把上面那点竖列感又打散。
 */
float yLayer(vec2 uv, vec2 cellV, float thick, float rowSeed) {
  vec2 q = uv / cellV;
  float row = floor(q.y);
  q.x += mod(row, 2.0) * 0.06 + (yHash(vec2(row, rowSeed)) - 0.5) * 0.12;
  return yStitch(fract(q), thick);
}

/**
 * 三轴投影取图案。
 *
 * 权重用 pow(|n|, 4)：法线越正对某个轴，那一轴的话事权越大（4 次方让
 * 过渡区间很窄），所以 45° 的屋顶坡面上不会出现三种针脚混在一起的糊点。
 * 三轴全算、加权混合，比「只挑最正的那个轴」贵一倍，但省掉了整条斜边上
 * 一条能看见的接缝线 —— 屋顶正好是观众最常看的面，不值得省。
 */
float yKnit(vec3 p) {
  vec3 w = abs(vYarnNrm);
  w = pow(w, vec3(4.0));
  w /= max(1e-4, w.x + w.y + w.z);

  float cell = 1.0 / max(2.0, uYarnScale);   // 单元高度（米）
  vec2 cellV = vec2(cell * 0.86, cell);      // 列比行窄一点，针脚才显瘦
  float thick = 0.22;                        // 股线半径，占单元 22%

  float a = yLayer(p.yz, cellV, thick, 1.0);
  float b = yLayer(p.xz, cellV, thick, 7.0);
  float c = yLayer(p.xy, cellV, thick, 13.0);
  return a * w.x + b * w.y + c * w.z;
}
`

/**
 * 片元着色器主体，插在 `<normal_fragment_maps>` 之后。
 *
 * 选这个位置的理由：此时 `diffuseColor` 已经叠完贴图和顶点色、`roughnessFactor`
 * 已经定好、`normal` 已经算完；而真正吃这三个量的 `<lights_physical_fragment>`
 * 还在后面。改在这里等于「光照之前最后一次改材质」，一处就能把三样都改掉。
 */
const FRAG_BODY = /* glsl */ `
  vec3 yarnP = vYarnPos;
  float yarnS = yKnit(yarnP);

  // 像素足迹（一个像素盖住多少米）× 每米线圈数 = 一个像素盖住几个线圈。
  // 超过 0.85 就完全看不清针脚了，那一段必须退回纯色，否则整面墙在抖。
  float yarnFoot = length(fwidth(yarnP)) * uYarnScale;
  float yarnFade = 1.0 - smoothstep(0.40, 1.05, yarnFoot);

  // 0.55 是「图案被淡掉」时的基准值：既不整体变亮也不变暗
  float yarnK = mix(0.55, yarnS, yarnFade);

  // （1）明暗：股线亮、沟槽暗
  diffuseColor.rgb *= 1.0 + (yarnK - 0.55) * uYarnContrast;

  // （2）绒毛：两层不同频率的噪声，粗的做绒感、细的做毛刺。
  //     只用一层会在某个距离上显出规则的方格。
  float yarnFuzz = yNoise(yarnP.xz * 300.0) * 0.55 + yNoise(yarnP.zy * 660.0) * 0.45;
  diffuseColor.rgb *= 1.0 + (yarnFuzz - 0.5) * uYarnFuzz * yarnFade;

  // （3）沟槽更糙：羊毛不反光，缝里更不该有高光
  roughnessFactor = mix(
    roughnessFactor,
    min(1.0, roughnessFactor + 0.10),
    (1.0 - yarnK) * yarnFade
  );

  // （4）法线：图案在三个方向上的梯度，就是线圈表面的朝向。
  //     只取切向分量（减去沿法线的那部分），再把世界法线掰过去。
  //
  //     这一步要多求三次 yKnit（每次又是三轴），是全片最贵的一段。
  //     所以整个计算包在 if 里：bump=0 的地面、已经淡掉的远景、
  //     以及本来就看不见针脚的地方都直接跳过，不白算。
  if (uYarnBump > 0.001 && yarnFade > 0.001) {
    float yarnE = 1.0 / max(2.0, uYarnScale) * 0.22;
    vec3 yarnG = vec3(
      yKnit(yarnP + vec3(yarnE, 0.0, 0.0)) - yarnS,
      yKnit(yarnP + vec3(0.0, yarnE, 0.0)) - yarnS,
      yKnit(yarnP + vec3(0.0, 0.0, yarnE)) - yarnS
    );
    float yarnGl = length(yarnG);
    if (yarnGl > 1e-5) {
      vec3 nrmW = normalize(vYarnNrm);
      vec3 nrmT = yarnG / yarnGl;
      nrmT -= nrmW * dot(nrmT, nrmW);          // 去掉法线方向分量
      vec3 nrm2 = normalize(nrmW - nrmT * uYarnBump * yarnFade);
      // 掰完还在世界空间，得转回视图空间 —— 后面的光照全是视图空间的
      normal = normalize((viewMatrix * vec4(nrm2, 0.0)).xyz);
    }
  }
`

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

