/**
 * 着色器总出口：项目里所有 GLSL 都从这一个目录取。
 *
 * 目前三份，彼此不共享代码：
 *   - yarn.glsl.ts —— 织物。四段 GLSL，通过 onBeforeCompile 注入
 *     MeshStandardMaterial（注入逻辑在上级 yarn.ts 的 yarnify()）
 *   - sky.glsl.ts  —— 天空球。顶点 + 片元两段，配 ShaderMaterial 使用
 *     （构造在上级 world.ts 的 buildSky()）
 *   - grade.glsl.ts —— 画面调色。四段：全屏顶点 / 提亮部 / 高斯模糊 / 合成调色，
 *     由上级 post.ts 的四遍渲染串起来（这是全项目唯一一处后处理）
 *
 * 约定：本目录只允许放 GLSL 字符串与解释性注释，不写 JavaScript 逻辑、
 * 不 import 任何模块。这样它永远是叶子节点，不会和 town 下的其他文件
 * 形成循环依赖；也让「改针脚 / 改天色」只需要进这一个目录。
 */

export { FRAG_BODY, FRAG_HEAD, VERT_BODY, VERT_HEAD } from './yarn.glsl'
export { SKY_FRAG, SKY_VERT } from './sky.glsl'
export { BLUR_FRAG, BRIGHT_FRAG, GRADE_FRAG, QUAD_VERT } from './grade.glsl'
