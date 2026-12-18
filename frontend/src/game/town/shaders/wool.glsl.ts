// 取风动前的坐标，避免摆动时织纹在叶片上滑动。
export const WOOL_VERTEX = /* glsl */ `
  mat4 woolModel = modelMatrix;
  #ifdef USE_INSTANCING
    woolModel = modelMatrix * instanceMatrix;
  #endif
  woolPos = (woolModel * vec4(position, 1.0)).xyz;
  woolAxis = mat3(woolModel) * objectNormal;
`

// 两侧的投影都保持针脚朝上。高度导数提供光照起伏，掠射角补少量绒光。
export const WOOL_FRAGMENT = /* glsl */ `
  vec3 knitP = woolPos * woolScale;
  vec3 knitW = woolAxis * woolAxis;
  knitW *= knitW;
  knitW /= max(dot(knitW, vec3(1.0)), 1e-6);
  vec3 stitch = vec3(texture2D(woolMap, knitP.zy).r,
                     texture2D(woolMap, knitP.xz).r,
                     texture2D(woolMap, knitP.xy).r);
  float yarnHeight = dot(knitW, stitch) - woolMean;
  float edgeWool = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  diffuseColor.rgb *= 1.0 + woolStrength * yarnHeight;
  diffuseColor.rgb += vec3(.022,.021,.018) * edgeWool * edgeWool * woolStrength;
  vec2 woolGrad = vec2(dFdx(yarnHeight), dFdy(yarnHeight));
  normal = normalize(normal - vec3(woolGrad,0.) * woolStrength * .52);
`
