/**
 * 织物着色器的全部 GLSL 片段：项目里「针脚」这套图案只在这里定义。
 *
 * 放在单独文件里，是为了让着色器可被完整地读一遍 —— 之前它和材质注入逻辑
 * 混在 yarn.ts 里，中间还夹着参数预设与批处理函数，改针脚时要来回翻。
 *
 * 四段按 three 的 chunk 注入顺序排列：
 *   1. VERT_HEAD  —— 顶点侧要带给片元的 varying 声明
 *   2. VERT_BODY  —— 在 begin_vertex 之后取世界坐标 / 世界法线
 *   3. FRAG_HEAD  —— 图案函数库（哈希、噪声、距离场、线圈、三轴投影）
 *   4. FRAG_BODY  —— 抗混叠 + 明暗 / 绒毛 / 粗糙度 / 法线四处调制
 *
 * 注入点、uniform 绑定与材质去重仍在 yarn.ts 的 yarnify() 里 —— 那是 JavaScript，
 * 不是 GLSL。本文件只放字符串，不引用任何模块，避免循环依赖。
 */

/**
 * 顶点着色器：把世界坐标和世界法线带给片元。
 *
 * 为什么不用 three 自带的 `vWorldPosition`：只有部分材质块会生成它，
 * 而且法线在标准材质里只有视图空间的 `vNormal`，做不了世界空间的梯度。
 * 自己加两个 varying 最省事，也不跟别的 chunk 抢名字。
 */
export const VERT_HEAD = /* glsl */ `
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
export const VERT_BODY = /* glsl */ `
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
export const FRAG_HEAD = /* glsl */ `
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
export const FRAG_BODY = /* glsl */ `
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
