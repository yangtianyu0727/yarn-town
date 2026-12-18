import * as T from 'three'

// 在世界坐标内循环，镜头转动时近处的雪花仍停留在原来的街角。
export function precipitation(weather: {value:number}, nightMix: {value:number}) {
  const seeds = new Float32Array(4200*3)
  for(let i=0;i<seeds.length;i++) seeds[i]=Math.random()
  const geometry=new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(seeds,3))
  const time={value:0}
  const material=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{weather,nightMix,time},
    vertexShader:`
      uniform float time,weather;
      varying float fade;
      void main(){
        bool rain=weather>2.5;
        float t=time*(.85+.32*position.z);
        vec2 drift=rain ? vec2(.9*t,.13*t) : vec2(.22*t+.5*sin(t+position.x*40.),.3*cos(t+position.y*40.));
        vec2 xz=mod(position.xz*22.+drift-cameraPosition.xz+11.,22.)-11.;
        float y=mod(position.y*12.-t*(rain?8.0:.87),12.);
        vec4 eye=viewMatrix*vec4(cameraPosition.x+xz.x,y,cameraPosition.z+xz.y,1.);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp((rain?96.:31.)/max(.5,-eye.z),2.,rain?42.:14.);
        fade=smoothstep(.4,1.6,-eye.z)*(1.-smoothstep(7.,11.,length(xz)))*smoothstep(0.,.16,y);
      }`,
    fragmentShader:`
      uniform float weather,nightMix;
      varying float fade;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        bool rain=weather>2.5;
        if(rain) p.x=(p.x-.13*p.y)*9.;
        float a=(1.-smoothstep(.24,1.,length(p)))*fade;
        gl_FragColor=vec4((rain?vec3(.62,.82,1.):vec3(1.))*(1.-.38*nightMix),a*(rain ? .48 : .88));
      }`})
  const points=new T.Points(geometry,material)
  points.frustumCulled=false
  points.visible=false
  return {points,update(dt:number,outdoors:boolean){
    points.visible=outdoors && weather.value>=2
    if(points.visible) time.value+=dt
  },dispose(){points.removeFromParent();geometry.dispose();material.dispose()}}
}
