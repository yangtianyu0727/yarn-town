/**
 * 画面调色的三段 GLSL：提亮部 → 两趟高斯模糊 → 合成 + 调色。
 *
 * 这是全项目唯一一处「后处理」，跑在主场景渲染之后、显示之前：
 *   - 场景先渲进一张 HDR 半浮点贴图（此时 three 不做色调映射，见 post.ts）
 *   - 从里面挑出比阈值亮的像素（阳光打白的屋脊、亮着的灯笼、天顶），模糊成一层光晕
 *   - 最后一遍把光晕叠回去，做色调映射 → 饱和度 / 明暗曲线 / 分离色调 → 暗角，
 *     顺手把线性光编码成 sRGB 写给屏幕
 *
 * 为什么调色放在色调映射**之后**：ACES 会把高光压成一团，若在它之前拉饱和度，
 * 白色屋顶会先被推成粉红再压回来，色相会跑。人眼看的「鲜亮」是显示端的感受，
 * 所以在显示空间里调，才是所见即所得。
 *
 * 三段都用同一个全屏顶点着色器：一个 (2,2) 的四边形，坐标直接当 uv 用，
 * 不经过相机矩阵 —— 后处理不需要透视。
 */

export const QUAD_VERT = /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }
        `

/**
 * 提亮部：只留比 `threshold` 亮的部分，`knee` 那一段用 smoothstep 软化。
 *
 * 硬阈值会让光晕边缘出现一圈「台阶」（亮度刚过线的砖块整块发光、隔壁不发光），
 * 软化之后是渐进的，看起来才像光散开。
 */
export const BRIGHT_FRAG = /* glsl */ `
          uniform sampler2D tScene;
          uniform float threshold;
          uniform float knee;
          varying vec2 vUv;
          void main() {
            vec3 c = texture2D(tScene, vUv).rgb;
            float l = max(c.r, max(c.g, c.b));
            float k = smoothstep(threshold, threshold + knee, l);
            gl_FragColor = vec4(c * k, 1.0);
          }
        `

/**
 * 可分离高斯模糊的一趟。`dir` 传 (1,0) 是横向、(0,1) 是纵向，
 * 两趟串起来等于一个 9×9 的二维核，但只花 9+9 次采样而不是 81 次。
 *
 * 权重是一组标准差约 2 的高斯（和为 1），在**半分辨率**的图上做，
 * 效果半径大约等于全分辨率的 8 像素 —— 光晕够散，又不会糊成一片雾。
 */
export const BLUR_FRAG = /* glsl */ `
          uniform sampler2D tSrc;
          uniform vec2 texel;
          uniform vec2 dir;
          varying vec2 vUv;
          void main() {
            vec2 o = texel * dir;
            vec3 c = texture2D(tSrc, vUv).rgb * 0.227027;
            c += texture2D(tSrc, vUv + o * 1.0).rgb * 0.194594;
            c += texture2D(tSrc, vUv - o * 1.0).rgb * 0.194594;
            c += texture2D(tSrc, vUv + o * 2.0).rgb * 0.121621;
            c += texture2D(tSrc, vUv - o * 2.0).rgb * 0.121621;
            c += texture2D(tSrc, vUv + o * 3.0).rgb * 0.054054;
            c += texture2D(tSrc, vUv - o * 3.0).rgb * 0.054054;
            c += texture2D(tSrc, vUv + o * 4.0).rgb * 0.016216;
            c += texture2D(tSrc, vUv - o * 4.0).rgb * 0.016216;
            gl_FragColor = vec4(c, 1.0);
          }
        `

/**
 * 合成 + 调色。顺序一步都不能换，每一步的注释说明为什么在那儿：
 *
 *  1. 光晕先加在**线性光**上，再一起过 ACES —— 加在色调映射之后会让高光直接
 *     溢出成一片死白（ACES 已经把 1.0 附近压平了，再加就顶格）。
 *  2. ACES 用的是 three 内部同一个实现（RRT+ODT 那套矩阵和拟合），
 *     exposure 也从外部传，这样「调色关掉」时的画面和现在逐像素一致。
 *  3. 色调映射出来的还是线性显示值，先转 sRGB 再调色：饱和度、对比度这些
 *     旋钮都是按人眼感知的定义的。
 *  4. vibrance（鲜而不艳）：按像素**已有的**饱和度加权 —— 已经很艳的地方
 *     少加，灰扑扑的地方多加。全图一刀切拉饱和会把草地推成荧光绿。
 *  5. 对比度用 smoothstep 形状的 S 曲线而不是绕中点的直线拉伸：
 *     直线会把暗部压到 0、亮部顶到 1，S 曲线两头自然收敛，不容易死黑死白。
 *  6. 分离色调：高光偏暖、暗部偏冷。这不是为了「电影感」，是因为羊毛织物
 *     在暖光下才显得软；暗部给一点蓝能把阴影从「脏灰」里拉出来。
 *  7. 暗角很轻（大约边缘暗 6%），只用来把视线收在中间，重了就像监控画面。
 *  8. 最后加一点抖动噪声：天空是一大片平滑渐变，8 位色深下必然出色带，
 *     加 ±0.5/255 的抖动把台阶打散，代价是几乎看不见的噪点。
 */
export const GRADE_FRAG = /* glsl */ `
          uniform sampler2D tScene;
          uniform sampler2D tBloom;
          uniform vec2 texel;
          uniform vec2 resolution;
          uniform float exposure;
          uniform float bloomStrength;
          uniform float vibrance;
          uniform float saturation;
          uniform float contrastSoft;
          uniform float lift;
          uniform float warm;
          uniform float cool;
          uniform float vignette;
          varying vec2 vUv;

          const mat3 ACES_IN = mat3(
            vec3(0.59719, 0.07600, 0.02840),
            vec3(0.35458, 0.90834, 0.13383),
            vec3(0.04823, 0.01566, 0.83777)
          );
          const mat3 ACES_OUT = mat3(
            vec3( 1.60475, -0.10208, -0.00327),
            vec3(-0.53108,  1.10813, -0.07276),
            vec3(-0.07367, -0.00605,  1.07602)
          );

          vec3 rrtOdt(vec3 v) {
            vec3 a = v * (v + 0.0245786) - 0.000090537;
            vec3 b = v * (0.983729 * v + 0.432951) + 0.238081;
            return a / b;
          }

          vec3 aces(vec3 color) {
            color *= exposure / 0.6;
            color = ACES_IN * color;
            color = rrtOdt(color);
            color = ACES_OUT * color;
            return clamp(color, 0.0, 1.0);
          }

          // 精确的 sRGB 传输函数（不是 2.2 次幂 —— 那条在暗部差得多，阴影会发灰）
          vec3 linearToSrgb(vec3 c) {
            vec3 lo = c * 12.92;
            vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
            return mix(lo, hi, step(vec3(0.0031308), c));
          }

          float luma(vec3 c) {
            return dot(c, vec3(0.2126, 0.7152, 0.0722));
          }

          void main() {
            vec3 hdr = texture2D(tScene, vUv).rgb;
            vec3 bloom = texture2D(tBloom, vUv).rgb;
            vec3 c = aces(hdr + bloom * bloomStrength);
            c = linearToSrgb(c);

            // 鲜而不艳：按现有饱和度反向加权。
            // 注意两处都是 1.0 + k —— mix(灰, c, k) 里 k < 1 是往灰色**回拉**，
            // 想加饱和必须给 1 以上；这里少写一个 1.0 就会把整张画面洗淡
            float l = luma(c);
            float mx = max(c.r, max(c.g, c.b));
            float mn = min(c.r, min(c.g, c.b));
            float curSat = (mx - mn) / max(mx, 1e-4);
            float w = 1.0 - curSat;
            c = mix(vec3(l), c, 1.0 + saturation);
            c = mix(vec3(luma(c)), c, 1.0 + vibrance * mix(0.35, 1.0, w));

            // S 曲线对比
            vec3 s = c * c * (3.0 - 2.0 * c);
            c = mix(c, s, contrastSoft);

            // 分离色调：暗部冷、高光暖
            float lum = luma(c);
            vec3 tone = mix(vec3(-cool, -cool * 0.35, cool), vec3(warm, warm * 0.45, -warm), smoothstep(0.25, 0.8, lum));
            c += tone;

            // 抬暗部：暖光下阴影带一点米色，比纯黑柔和
            c = c * (1.0 - lift) + lift * vec3(0.035, 0.038, 0.05);

            // 暗角：按到中心的距离，椭圆比例
            vec2 p = (vUv - 0.5) * vec2(resolution.x / max(resolution.y, 1.0), 1.0);
            float r = length(p) / 0.75;
            c *= 1.0 - vignette * smoothstep(0.55, 1.15, r);

            // 抖动：打散天空的色带
            float n = fract(sin(dot(vUv * resolution, vec2(12.9898, 78.233))) * 43758.5453);
            c += (n - 0.5) / 255.0;

            gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
          }
        `
