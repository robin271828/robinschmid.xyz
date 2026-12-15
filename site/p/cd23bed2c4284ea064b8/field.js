import * as T from "three"
import { V, pnoise, sstep, random, ridged } from "./terrain.js"
import { texture } from "./sky.js"
export function field(sky = 0xc3d9ea, fog = 0.022, day = 3.2) {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(41, 1, 0.045, 420)
  scene.background = new T.Color(sky)
  scene.fog = new T.FogExp2(sky, fog)
  const sun = new T.DirectionalLight(0xffe0b2, day)
  sun.position.set(-24, 31, 17)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(innerWidth < 720 ? 1024 : 2048)
  const r = 17
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 85 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias = 0.012
  sun.shadow.bias = -0.00012
  scene.add(sun, new T.HemisphereLight(0xd2e6ff, 0xe4b887, day > 1 ? 1.36 : 0.68))
  function aim(at, angle, dist, elev) {
    const aspect = innerWidth / innerHeight
    camera.aspect = aspect
    camera.fov = aspect < 1 ? 51 : 41
    const length = dist * Math.max(1, 0.71 / aspect)
    camera.position
      .set(Math.cos(angle) * Math.cos(elev), Math.sin(elev), Math.sin(angle) * Math.cos(elev))
      .multiplyScalar(length)
      .add(at)
    camera.setViewOffset(innerWidth, innerHeight, 0, Math.min(innerHeight * 0.11, 80), innerWidth, innerHeight)
    camera.lookAt(at)
    camera.updateMatrixWorld()
  }
  function dispose() {
    const released = new Set()
    function release(obj) {
      if (obj && !released.has(obj)) {
        obj.dispose()
        released.add(obj)
      }
    }
    scene.traverse((o) => {
      release(o.geometry)
      release(o.material?.map)
      release(o.material)
      release(o.shadow)
      if (o.isInstancedMesh) release(o)
    })
  }
  return { scene, camera, aim, dispose }
}

export function landscape(scene, height, color, size, steps, scale) {
  const geo = new T.PlaneGeometry(size, size, steps, steps)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position,
    colors = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i),
      y = height(x, z)
    pos.setY(i, y)
    color(x, z, y).toArray(colors, i * 3)
  }
  geo.setAttribute("color", new T.BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  const ground = new T.Mesh(
    geo,
    texture(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), scale),
  )
  ground.receiveShadow = true
  scene.add(ground)
}

// A ring of overlapping ridges gives ground cameras a distant horizon.
export function ridges(scene, base, alpine = false) {
  const geo = new T.PlaneGeometry(170, 170, 154, 154)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position,
    colors = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i),
      r = Math.hypot(x, z)
    const rise = sstep(17, 50, r)
    const h = -4 + rise * (6 + (alpine ? 19 : 9) * ridged(V(x, 0.2, z), 0.055, 5))
    pos.setY(i, h)
    new T.Color(base)
      .lerp(new T.Color(0xf4faff), alpine ? sstep(12, 17, h + pnoise(x, 0.1, z) * 4) : 0)
      .multiplyScalar(0.88 + 0.22 * pnoise(x * 0.18, 0.7, z * 0.18))
      .toArray(colors, i * 3)
  }
  geo.computeVertexNormals()
  geo.setAttribute("color", new T.BufferAttribute(colors, 3))
  scene.add(new T.Mesh(geo, texture(new T.MeshStandardMaterial({ vertexColors: true }), 0.95)))
}
export function meadow(scene, height, allowed, dry = false) {
  const rand = random(628),
    verts = [],
    colors = [],
    c = new T.Color()
  const stones = new T.InstancedMesh(
    new T.DodecahedronGeometry(1),
    new T.MeshStandardMaterial({ roughness: 1, flatShading: true }),
    1300,
  )
  const obj = new T.Object3D()
  let j = 0
  for (let i = 0; i < 36000; i++) {
    const x = rand() * 32 - 16,
      z = rand() * 26 - 13
    if (!allowed(x, z)) continue
    const y = height(x, z)
    if (j < stones.instanceMatrix.count) {
      const r = 0.02 + rand() ** 6 * 0.23
      obj.position.set(x, y, z)
      obj.rotation.set(rand() * 0.4, rand() * 6, rand() * 0.7)
      obj.scale.set(r, r * (0.25 + rand() * 0.6), r * 0.76)
      obj.updateMatrix()
      stones.setMatrixAt(j, obj.matrix)
      stones.setColorAt(j++, c.setHSL(0.08 + rand() * 0.07, rand() * 0.22, 0.08 + rand() * 0.17))
    }
    const s = (0.05 + rand() * 0.17) * (0.82 + pnoise(x, 0.5, z))
    c.setHSL((dry ? 0.08 : 0.15) + rand() * 0.08, 0.32 + rand() * 0.36, 0.08 + rand() * 0.16)
    for (let k = 0; k < 4; k++) {
      const a = rand() * 6.28,
        dx = Math.sin(a) * 0.012,
        dz = Math.cos(a) * 0.012
      verts.push(x - dx, y - 0.025, z - dz, x + dx, y - 0.025, z + dz, x + dz * 5 + 0.02, y + s, z - dx * 5)
      colors.push(
        c.r * 0.32,
        c.g * 0.32,
        c.b * 0.32,
        c.r * 0.32,
        c.g * 0.32,
        c.b * 0.32,
        c.r * 1.6,
        c.g * 1.6,
        c.b * 1.6,
      )
    }
  }
  stones.count = j
  stones.receiveShadow = stones.castShadow = true
  const geo = new T.BufferGeometry()
  geo.setAttribute("position", new T.Float32BufferAttribute(verts, 3))
  geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  const grass = new T.Mesh(geo, new T.MeshStandardMaterial({ side: T.DoubleSide, vertexColors: true }))
  grass.receiveShadow = true
  scene.add(grass, stones)
}
