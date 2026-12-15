import * as T from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { V, Y, lerp, sstep, clamp, pnoise, random } from "./terrain.js"
import { field, landscape, meadow, ridges } from "./field.js"

const trail = (x) => 0.75 * Math.sin(x * 0.51)
const path = (x) => trail(x) + 1.75 * Math.exp(-0.5 * (x / 1.86) ** 2)
const height = (x, z) =>
  -0.11 * x -
  0.14 * z +
  0.14 * Math.sin(0.7 * x + 0.35 * z) +
  0.06 * pnoise(0.8 * x, 0.2, 0.8 * z) +
  sstep(3, 14, -z) * (3 + 1.8 * pnoise(x * 0.18, 0.14, z * 0.18))
const yaw = (x) => -Math.atan2(path(x + 0.1) - path(x - 0.1), 0.2)
const route = (x) => V(x, height(x, path(x)), path(x))

// Use the file's actual joint axes and the centre of each rubber toe.
// The stance target stays in world space, then swings to the next contact.
function walker(robot) {
  const { stand, colors, height: standHeight } = robot.userData
  robot.traverse((o) => {
    if (!o.isMesh) return
    o.geometry.computeVertexNormals()
    const key = o.name.split("-")[1],
      shell = key === "shell"
    o.material = new T.MeshStandardMaterial({
      color: shell ? 0xd92713 : colors[key],
      roughness: shell ? 0.35 : 0.59,
      metalness: 0.14,
    })
    o.castShadow = o.receiveShadow = true
  })
  const legs = ["LF", "RF", "LH", "RH"].map((side, i) => {
    const joints = ["HAA", "HFE", "KFE"].map((k) => {
      const key = side + "_" + k,
        obj = robot.getObjectByName("J_" + key)
      const axis = V(...obj.userData.axis)
      obj.quaternion.setFromAxisAngle(axis, stand[key])
      return { obj, axis, rest: stand[key], column: V() }
    })
    const foot = new T.Object3D()
    const phase = i === 0 || i === 3 ? 0 : 0.5
    foot.position.set(0.01, phase === 0 ? -0.1 : 0.1, -0.363)
    joints[2].obj.add(foot)
    const offset = foot.getWorldPosition(V())
    offset.y = 0
    return { joints, foot, offset, phase }
  })
  const err = V(),
    pivot = V(),
    axis = V(),
    point = V(),
    inv = new T.Matrix3()
  function solve({ joints, foot }, target) {
    for (const j of joints) {
      j.q = j.rest
      j.obj.quaternion.setFromAxisAngle(j.axis, j.q)
    }
    for (let k = 0; k < 6; k++) {
      foot.updateWorldMatrix(true, false)
      point.setFromMatrixPosition(foot.matrixWorld)
      err.subVectors(target, point)
      if (err.lengthSq() < 0.000001) break
      joints.forEach(({ obj, axis: local, column }, i) => {
        pivot.setFromMatrixPosition(obj.matrixWorld)
        axis.copy(local).transformDirection(obj.matrixWorld)
        column
          .subVectors(point, pivot)
          .crossVectors(axis, column)
          .toArray(inv.elements, 3 * i)
      })
      err.applyMatrix3(inv.invert())
      joints.forEach((j) => {
        j.q = clamp(j.q + clamp(err.dot(j.column), -0.24, 0.24), j.rest - 0.78, j.rest + 0.78)
      })
    }
  }
  function contact(leg, x) {
    const p = route(x).add(leg.offset.clone().applyAxisAngle(Y, yaw(x)))
    p.y = height(p.x, p.z) + 0.034
    return p
  }
  return (x) => {
    const slope = route(x + 0.38).sub(route(x - 0.38))
    robot.rotation.set(0, yaw(x), Math.atan2(slope.y, Math.hypot(slope.x, slope.z)), "YZX")
    robot.position.copy(route(x))
    robot.position.y += standHeight - 0.024 + Math.sin(x * 21) * 0.008
    for (const leg of legs) {
      const stride = 0.57,
        cycle = x / stride + leg.phase,
        phase = cycle - Math.floor(cycle)
      const anchor = x + stride * (0.275 - phase)
      const swing = sstep(0.55, 1, phase)
      const target = contact(leg, anchor).lerp(contact(leg, anchor + stride), swing)
      target.y += 0.095 * Math.sin(Math.PI * swing)
      solve(leg, target)
    }
  }
}

function pasture(scene) {
  const paint = new T.Color(0x687945),
    earth = new T.Color(0xa78960)
  const dist = (x, z) => Math.abs(z - trail(x))
  landscape(
    scene,
    height,
    (x, z) => {
      const v = pnoise(x * 0.65, 0.7, z * 0.66)
      return paint
        .clone()
        .lerp(earth, 1 - sstep(0.26, 0.68, dist(x, z) + 0.18 * v))
        .multiplyScalar(0.88 + 0.48 * v)
    },
    46,
    250,
    8,
  )
  meadow(scene, height, (x, z) => dist(x, z) > 0.45 && Math.abs(z - path(x)) > 0.36)
  ridges(scene, 0x657582, true)
  const rand = random(4),
    verts = [],
    colors = []
  // Drooping branches taper toward the crown.
  for (let i = 0; i < 2400; i++) {
    const h = 0.11 + rand() * 0.87,
      a = rand() * 6.28
    const r = (1 - h) * (0.09 + 0.19 * rand()) * (1 + 0.17 * Math.sin(h * 68))
    const x = Math.cos(a) * r,
      z = Math.sin(a) * r,
      b = h - r * 0.38
    verts.push(
      0,
      h,
      0,
      x - 0.01 * Math.sin(a),
      b + 0.025,
      z + 0.01 * Math.cos(a),
      x + 0.012 * Math.sin(a),
      b - 0.008,
      z - 0.012 * Math.cos(a),
    )
    const c = new T.Color().setHSL(0.32 + rand() * 0.055, 0.35, 0.019 + h * 0.052 + rand() * 0.035)
    colors.push(c.r * 0.35, c.g * 0.35, c.b * 0.35, c.r, c.g, c.b, c.r, c.g, c.b)
  }
  const branches = new T.BufferGeometry()
  branches.setAttribute("position", new T.Float32BufferAttribute(verts, 3))
  branches.setAttribute("color", new T.Float32BufferAttribute(colors, 3))
  branches.computeVertexNormals()
  const firs = new T.InstancedMesh(
    branches,
    new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide }),
    56,
  )
  const trunks = new T.InstancedMesh(
    new T.CylinderGeometry(0.009, 0.019, 0.83, 6).translate(0, 0.38, 0),
    new T.MeshStandardMaterial({ color: 0x463127 }),
    56,
  )
  const o = new T.Object3D()
  for (let i = 0; i < 56; i++) {
    const x = rand() * 36 - 18,
      z = -4 - rand() * 14
    o.position.set(x, height(x, z) - 0.06, z)
    o.scale.setScalar(2 + rand() * 6)
    o.updateMatrix()
    firs.setMatrixAt(i, o.matrix)
    trunks.setMatrixAt(i, o.matrix)
  }
  firs.receiveShadow = firs.castShadow = trunks.castShadow = true
  scene.add(firs, trunks)
}

function grazingCow(scene) {
  const cow = new T.Group(),
    head = new T.Group()
  scene.add(cow)
  cow.add(head)
  const brown = 0x642d17,
    white = 0xe4d9bd,
    black = 0x1b1414
  function oval(parent, x, y, z, a, b, c, color) {
    const m = new T.Mesh(new T.SphereGeometry(1, 16, 12), new T.MeshStandardMaterial({ color, roughness: 0.88 }))
    m.position.set(x, y, z)
    m.scale.set(a, b, c)
    m.castShadow = m.receiveShadow = true
    parent.add(m)
    return m
  }
  oval(cow, 0, 0.98, 0, 0.88, 0.47, 0.36, brown)
  oval(cow, 0.18, 0.98, 0, 0.52, 0.477, 0.37, white)
  oval(cow, 0.48, 0.98, 0, 0.42, 0.45, 0.36, brown)
  head.position.set(-0.63, 1, 0)
  oval(head, -0.25, 0.04, 0, 0.47, 0.27, 0.24, brown)
  oval(head, -0.61, 0.04, 0, 0.35, 0.21, 0.19, white)
  oval(head, -0.9, 0.01, 0, 0.15, 0.13, 0.17, 0x534340)
  for (const s of [-1, 1]) {
    oval(head, -0.49, 0.22, 0.21 * s, 0.09, 0.06, 0.16, brown)
    oval(head, -0.62, 0.1, 0.175 * s, 0.04, 0.035, 0.025, black)
    for (const x of [-0.55, 0.56]) {
      const z = s * 0.21,
        y = height(x, z)
      oval(cow, x, 0.78, z, 0.19, 0.35, 0.14, brown)
      oval(cow, x, (y + 0.59) / 2, z, 0.079, (0.69 - y) / 2, 0.068, white)
      oval(cow, x - 0.03, y + 0.048, z, 0.102, 0.068, 0.074, black)
    }
  }
  const tail = oval(cow, 0.86, 0.73, 0, 0.034, 0.43, 0.038, brown)
  return (t) => {
    head.rotation.z = 0.93 + 0.08 * Math.sin(t * 1.8) - 0.83 * (sstep(4, 5, t) - sstep(8, 10, t))
    tail.rotation.x = 0.33 * Math.sin(t * 2)
  }
}

export async function build() {
  const { scene, camera, aim, dispose } = field(0xc0d7e8, 0.031, 3.05)
  const model = await new GLTFLoader().loadAsync("../../projects/models/anymal_d.glb")
  const robot = model.scene
  scene.add(robot)
  const step = walker(robot)
  pasture(scene)
  const graze = grazingCow(scene)
  const points = Array.from({ length: 80 }, (_, i) => route(-4.8 + i * 0.121).add(V(0, 0.04, 0)))
  const line = new T.Mesh(
    new T.TubeGeometry(new T.CatmullRomCurve3(points), 80, 0.024, 5),
    new T.MeshBasicMaterial({ color: 0x75f6bd, transparent: true }),
  )
  const risk = new T.Mesh(
    new T.RingGeometry(1.11, 1.2, 64),
    new T.MeshBasicMaterial({ color: 0xff793e, side: T.DoubleSide, transparent: true }),
  )
  risk.geometry.rotateX(-Math.PI / 2)
  const pos = risk.geometry.attributes.position
  for (let i = 0; i < pos.count; i++) pos.setY(i, height(pos.getX(i), pos.getZ(i)) + 0.04)
  scene.add(line, risk)
  return {
    dispose,
    reset() {
      this.angle = 0
    },
    draw(renderer, time) {
      const t = time % 15,
        x = -5.45 + t * 0.76
      step(x)
      graze(t)
      risk.material.opacity = line.material.opacity = this.alt
        ? 0.95
        : 0.95 * (sstep(1.5, 2.8, t) - sstep(5, 6.5, t))
      const close = sstep(4, 7.6, t) - sstep(11.7, 14.8, t)
      const center = route(x)
      center.x += lerp(clamp(-x * 0.48, 0, 2.65), 0, close)
      center.y += 0.54
      center.z -= 0.34 * (1 - close)
      aim(
        center,
        1.96 + this.angle - 0.59 * close,
        lerp(Math.max(7.4, 10.6 / clamp(innerWidth / innerHeight, 0.8, 1.5)), 3.6, close),
        lerp(0.38, 0.13, close),
      )
      if (this.alt) {
        camera.clearViewOffset()
        camera.fov = 75
        camera.updateProjectionMatrix()
        camera.position.copy(route(x)).add(V(0.71, 0.72, 0).applyAxisAngle(Y, yaw(x)))
        camera.lookAt(route(x + 3).add(V(0, 0.26, 0)))
      }
      renderer.render(scene, camera)
      return t < 2
        ? "A cow stands on the trail ahead."
        : t < 6.5
          ? "The vision-language model flags the cow as a risk. The planner gives it room."
          : t < 11
            ? "ANYmal steps onto the grass to pass the cow."
            : "The robot rejoins the hiking trail."
    },
  }
}
