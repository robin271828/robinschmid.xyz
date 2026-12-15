import * as THREE from "three"
import { V, random } from "./terrain.js"

const noise = `
float hash(vec3 p){
 p=fract(p*.1031);
 p+=dot(p,p.yxz+33.33);
 return fract((p.x+p.y)*p.z);
}
float n(vec3 p){
 vec3 i=floor(p),f=fract(p);
 f=f*f*(3.-2.*f);
 vec3 d=vec3(1,0,0);
 return mix(
 mix(mix(hash(i),hash(i+d),f.x),mix(hash(i+d.yxz),hash(i+d+d.yxz),f.x),f.y),
 mix(mix(hash(i+d.yzx),hash(i+d+d.yzx),f.x),mix(hash(i+d.yzx+d.yxz),hash(i+1.),f.x),f.y),f.z);
}`

export function texture(material, scale) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.grain = { value: scale }
    sh.vertexShader =
      "varying vec3 surface;\n" +
      sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nsurface=position;")
    sh.fragmentShader =
      noise +
      "\nvarying vec3 surface; uniform float grain;\n" +
      sh.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  vec3 mp=surface*grain;
  float hN=n(mp)*.42+n(mp*2.91)*.32+n(mp*7.61)*.16+n(mp*21.)*.1;
  diffuseColor.rgb*=pow(hN+.5,1.6);`,
      )
  }
  return material
}

// A rotating celestial sphere, with a dense, tilted belt of faint stars.
// A Gaussian core keeps a subpixel star's light stable as it crosses pixels.
export function stars(renderer) {
  const rand = random(801),
    points = [],
    colors = [],
    flux = []
  for (let i = 0; i < 28000; i++) {
    const belt = i > 19000
    const a = rand() * Math.PI * 2,
      y = belt ? (rand() + rand() + rand() - 1.5) * 0.115 : rand() * 2 - 1,
      r = Math.sqrt(1 - y * y)
    const d = V(Math.sin(a) * r, y, Math.cos(a) * r)
    if (belt) d.applyAxisAngle(V(0, 0, 1), 0.56)
    points.push(...d.multiplyScalar(1550).toArray())
    const temperature = rand()
    const c = temperature < 0.15 ? [1, 0.79, 0.57] : temperature < 0.52 ? [0.66, 0.8, 1] : [0.92, 0.94, 1]
    colors.push(...c)
    flux.push((belt ? 0.31 : 1) * (0.042 + 0.44 * rand() ** 3 + 2.1 * rand() ** 36))
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
  geo.setAttribute("tint", new THREE.Float32BufferAttribute(colors, 3))
  geo.setAttribute("flux", new THREE.Float32BufferAttribute(flux, 1))
  const material = new THREE.ShaderMaterial({
    uniforms: { dpr: { value: renderer.getPixelRatio() } },
    depthWrite: false,
    transparent: true,
    blending: THREE.AdditiveBlending,
    vertexShader: `
 uniform float dpr;
 attribute vec3 tint;attribute float flux;
 varying vec3 light; varying float brightness;
 void main(){
 brightness=flux;light=tint;
 gl_PointSize=dpr*(4.+4.6*flux);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
 }`,
    fragmentShader: `
 varying vec3 light; varying float brightness;
 void main(){
 vec2 p=gl_PointCoord-.5;
 float r2=dot(p,p);
 float energy=brightness*(1.72*exp(-r2*(29.+31.*brightness))+.085*exp(-14.*r2));
 gl_FragColor=vec4(light*energy,1.);
 }`,
  })
  const sky = new THREE.Points(geo, material)
  sky.frustumCulled = false
  sky.renderOrder = -5
  return sky
}
