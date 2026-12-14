// 天空球随视线取样。平移相机时，只有云层按高度产生少量视差。
export const SKY_VERT = /* glsl */ `
  varying vec3 vRay;
  void main() {
    vRay = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

export const SKY_FRAG = /* glsl */ `
  uniform vec3 topColor;
  uniform vec3 midColor;
  uniform vec3 bottomColor;
  uniform sampler2D cloudMap;
  uniform float skyTime;
  uniform sampler2D woolMap;
  uniform float woolMean, cloudWool;
  varying vec3 vRay;

  void main() {
    vec3 ray = normalize(vRay);
    float h = ray.y;
    vec3 c = mix(bottomColor, midColor, smoothstep(-0.06, 0.26, h));
    c = mix(c, topColor, smoothstep(0.18, 0.85, h));
    vec3 sun = normalize(vec3(170.,210.,-270.));
    float facing = max(dot(ray,sun),0.);
    vec2 wind = vec2(.00052,.00017)*skyTime;
    // 曲面投影限制地平线压缩，远处云层逐渐融入大气。
    vec2 plane = ray.xz / sqrt(max(h,0.)*max(h,0.)+.027);
    vec2 uv = plane*.094 + cameraPosition.xz*.00065 - wind + vec2(.24,.53);
    vec2 high = plane*vec2(.045,.19) - wind*.46;
    float veil = smoothstep(.52,.75,texture2D(cloudMap,high).r);
    c = mix(c,vec3(1.35,1.65,2.08),veil*.19*smoothstep(.12,.55,h));
    c += vec3(.64,.51,.32)*pow(facing,9.);

    // 大尺度控制云团分布，细节层相对漂移，打散轮廓。
    float detail = texture2D(cloudMap,uv*4.13+wind*.62).r;
    float field = texture2D(cloudMap,uv).r + .22*(detail-.5);
    float alpha = smoothstep(.515,.615,field)*smoothstep(.085,.26,h);
    vec2 lightStep = .009*(sun.xz-ray.xz*sun.y);
    float shade = texture2D(cloudMap,uv+lightStep).r;
    float deep = texture2D(cloudMap,uv+lightStep*3.).r;
    float light = smoothstep(-.14,.19,field-.65*shade-.35*deep+.035);
    float rim = pow(facing,6.)*(1.-smoothstep(.52,.69,field));
    vec3 cloud = mix(vec3(.49,.65,.90),vec3(2.45,2.30,2.12),light);
    cloud += vec3(1.55,1.26,.90)*rim;
    vec2 loops = uv*52.0 + vec2(detail,field)*.48;
    cloud *= 1.0 + cloudWool*(texture2D(woolMap,loops).r-woolMean);
    gl_FragColor = vec4(mix(c,cloud,alpha),1.);
  }
`
