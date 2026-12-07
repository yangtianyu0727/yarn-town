/**
 * 天空球的 GLSL：按顶点高度混三段颜色。
 *
 * 从这里搬出来之前，它内联在 world.ts 的 buildSky() 里，夹在 SphereGeometry
 * 与 Sprite 之间，读的时候要跳过一堆 JavaScript 才能看完十几行着色器。
 *
 * 渐变分两段，区间故意重叠：-0.06～0.26 从地面暖白过渡到浅青，
 * 0.18～0.85 再压到天顶蓝。重叠的那一小段是为了让两段渐变的交界
 * 在地平线附近不出现一条可见色带。
 *
 * 三个 uniform（topColor / midColor / bottomColor）仍由 world.ts 在
 * 构造 ShaderMaterial 时绑定 —— 颜色属于场景配置，不属于着色器。
 */

export const SKY_VERT = /* glsl */ `
          varying vec3 vPos;
          void main() {
            vPos = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `

export const SKY_FRAG = /* glsl */ `
          uniform vec3 topColor;
          uniform vec3 midColor;
          uniform vec3 bottomColor;
          varying vec3 vPos;
          void main() {
            float h = normalize(vPos).y;
            vec3 c = mix(bottomColor, midColor, smoothstep(-0.06, 0.26, h));
            c = mix(c, topColor, smoothstep(0.18, 0.85, h));
            gl_FragColor = vec4(c, 1.0);
          }
        `
