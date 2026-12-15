import * as THREE from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { V, Y, hash3 } from "./terrain.js"

// one geometry with a colour per part, for things that are scattered by the thousand
function prop(parts) {
  const gs = parts.map(([geo, color, x, y, z]) => {
    const g = geo.index ? geo.toNonIndexed() : geo
    g.translate(x, y, z)
    const c = new THREE.Color(color),
      n = g.attributes.position.count,
      a = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) c.toArray(a, i * 3)
    g.setAttribute("color", new THREE.BufferAttribute(a, 3))
    return g
  })
  return mergeGeometries(gs)
}
// a little light and shade on each face of a prop, so a crown is not all one green
const speckle = (geo, amt = 0.16) => {
  const c = geo.attributes.color
  for (let i = 0; i < c.count; i++) {
    const k = 1 + (hash3(Math.floor(i / 3), 3.1, 7.7) - 0.5) * amt
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k)
  }
  return geo
}
// an acacia: a short trunk forks into a few branches that spread under a wide, flat-topped crown of flattened, uneven leaf clumps,
// each a slightly different green. seed picks the shape; big forks every branch once more and adds clumps (the tree in the monkey
// scene). The plain one has about 170 triangles, as it is scattered by the hundred
function acaciaParts(seed, big = false) {
  let sd = seed
  const r = () => {
    sd = (sd * 16807) % 2147483647
    return sd / 2147483647
  }
  const parts = [],
    BARK = "#6f5a44",
    LEAF = ["#7c9440", "#6a8536", "#88a14a", "#72903e", "#90a04c"],
    q = new THREE.Quaternion()
  const limb = (a, b, r0, r1, seg) => {
    // a tapered open cylinder from a to b
    const d = V().subVectors(b, a),
      len = d.length(),
      geo = new THREE.CylinderGeometry(r1, r0, len, seg, 1, true).translate(0, len / 2, 0)
    parts.push([geo.applyQuaternion(q.setFromUnitVectors(Y, d.normalize())), BARK, a.x, a.y, a.z])
  }
  const clump = (c, rad) =>
    parts.push([
      new THREE.IcosahedronGeometry(rad, 0)
        .rotateX(r() * 6.3)
        .rotateY(r() * 6.3)
        .scale(0.85 + r() * 0.35, 0.3 + r() * 0.1, 0.85 + r() * 0.35),
      LEAF[Math.floor(r() * LEAF.length)],
      c.x,
      c.y,
      c.z,
    ])
  const F = V((r() - 0.5) * 0.4, 1.05 + r() * 0.3, (r() - 0.5) * 0.4),
    H = 2.75,
    n = big ? 4 : 3,
    a0 = r() * 6.3
  limb(V(), F, big ? 0.24 : 0.2, 0.13, big ? 7 : 5) // the trunk, leaning a little
  for (let i = 0; i < n; i++) {
    const a = a0 + ((i + (r() - 0.5) * 0.4) * 6.283) / n,
      L = 0.85 + r() * 0.45,
      tip = V(F.x + Math.cos(a) * L, H - 0.25 + r() * 0.2, F.z + Math.sin(a) * L)
    limb(V(F.x, F.y - 0.12, F.z), tip, 0.11, 0.06, big ? 5 : 4)
    if (big)
      for (const s of [-1, 1]) {
        const b = a + s * (0.35 + r() * 0.3),
          e = V(tip.x + Math.cos(b) * 0.65, H, tip.z + Math.sin(b) * 0.65)
        limb(tip, e, 0.06, 0.035, 4)
        clump(e, 0.7 + r() * 0.25)
      }
    else clump(V(tip.x, tip.y + 0.12, tip.z), 0.85 + r() * 0.3)
    const b = a + Math.PI / n,
      d = 1.1 + r() * 0.35 // and a clump between this branch and the next
    clump(V(F.x + Math.cos(b) * d, H - 0.08 + r() * 0.14, F.z + Math.sin(b) * d), 0.72 + r() * 0.22)
  }
  clump(V(F.x, H + 0.08, F.z), big ? 1.2 : 1)
  return parts
}
const PROPS = {
  pine: () =>
    prop([
      [new THREE.CylinderGeometry(0.18, 0.22, 1, 6), "#5b4130", 0, 0.5, 0],
      [new THREE.ConeGeometry(1.1, 2.2, 7), "#2f5d3a", 0, 1.9, 0],
      [new THREE.ConeGeometry(0.8, 1.8, 7), "#3a6f45", 0, 3, 0],
    ]),
  pine2: () =>
    prop([
      [new THREE.CylinderGeometry(0.13, 0.17, 1.2, 6), "#5b4130", 0, 0.6, 0],
      [new THREE.ConeGeometry(0.8, 2.4, 6), "#2a5236", 0, 2.1, 0],
      [new THREE.ConeGeometry(0.55, 1.9, 6), "#33603f", 0, 3.4, 0],
    ]),
  tree2: () =>
    prop([
      [new THREE.CylinderGeometry(0.15, 0.2, 1.6, 6), "#6a4b33", 0, 0.8, 0],
      [new THREE.IcosahedronGeometry(0.95, 1), "#6aa04f", 0.35, 2.1, 0],
      [new THREE.IcosahedronGeometry(0.8, 1), "#57904a", -0.4, 2.6, 0.2],
    ]),
  bush: () =>
    prop([
      [new THREE.IcosahedronGeometry(0.6, 0), "#6f8a45", 0, 0.35, 0],
      [new THREE.IcosahedronGeometry(0.42, 0), "#7d9650", 0.55, 0.25, 0.2],
    ]),
  tree: () =>
    prop([
      [new THREE.CylinderGeometry(0.16, 0.2, 1.4, 6), "#6a4b33", 0, 0.7, 0],
      [new THREE.IcosahedronGeometry(1.15, 1), "#5f9a4a", 0, 2.2, 0],
    ]),
  rock: () =>
    prop([
      [new THREE.DodecahedronGeometry(0.9, 0), "#55504a", 0, 0.4, 0],
      [new THREE.DodecahedronGeometry(0.5, 0), "#6a645d", 0.8, 0.2, 0.3],
    ]),
  cactus: () =>
    prop([
      [new THREE.CylinderGeometry(0.28, 0.3, 2.4, 7), "#4f8a52", 0, 1.2, 0],
      [new THREE.CylinderGeometry(0.17, 0.17, 1, 6), "#4f8a52", 0.62, 1.6, 0],
      [new THREE.BoxGeometry(0.55, 0.17, 0.17), "#4f8a52", 0.36, 1.2, 0],
    ]),
  acacia: () => speckle(prop(acaciaParts(11))),
  acacia2: () => speckle(prop(acaciaParts(29))),
}

export { prop, speckle, acaciaParts, PROPS }

// The little landmarks beneath each beacon use only a few shapes. The full
// project scenes and robot models still load only when someone visits them.
export function landmark(biome) {
  const parts = [],
    plants = []
  const block = (x, z, w, h, d, color, y = 0) =>
    parts.push([new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z])
  const round = (x, z, w, h, d, color, y = 0) =>
    parts.push([new THREE.IcosahedronGeometry(1, 1).scale(w, h, d), color, x, y, z])
  const plant = (kind, x, z, size, y = 0) =>
    plants.push(
      PROPS[kind]()
        .scale(size, size, size)
        .translate(x, y - 0.18, z),
    )
  switch (biome) {
    case "sim":
      for (const [x, z] of [
        [-5, 0.3],
        [-2.7, -2.4],
        [-5.3, -4.6],
        [-2.2, 1.7],
        [-6.5, -2.2],
        [-6.3, 2.2],
      ])
        plant("pine2", x, z, 1.55)
      plant("tree", 6, -4, 1.1)
      plant("tree2", 1, 6, 1)
      round(4, 3, 3, 0.44, 2.1, "#54bbe3")
      for (let i = -2; i <= 2; i++) block(i * 1.4, -1 + Math.abs(i) * 1.2, 0.94, 0.36, 0.94, "#528cff", 4)
      break
    case "alpine":
      plant("pine2", 4, -3, 1.45, 2.5)
      plant("pine", -6, -3, 1.6, 2.6)
      plant("pine", 6, 1, 1.1)
      round(0, 0, 1.12, 0.76, 0.48, "#894b35", 1.8)
      round(-0.95, 0, 0.45, 0.45, 0.38, "#fff4dc", 1.45)
      block(-3, 1, 1.3, 0.65, 0.7, "#f13d34", 1.02)
      break
    case "desert":
      for (let i = 0; i < 13; i++) {
        const a = (i * 2 * Math.PI) / 13,
          r = i % 2 ? 9 : 13
        plant(i % 3 ? "cactus" : "rock", r * Math.cos(a), r * Math.sin(a), 1.25, -0.32)
      }
      block(7, 0, 2.6, 0.8, 3.8, "#cc3a28", 0.36)
      block(7, 0, 2, 1, 2, "#272524", 1.15)
      break
    case "savanna":
      plant("acacia", -4, -3, 1.8)
      plant("bush", 4, 3, 1.5)
      for (const x of [-2, 2]) block(x, 4, 1, 0.86, 1, "#9c7846")
      block(0, 1, 1.6, 0.8, 0.9, "#d94421", 0.38)
      break
    case "ctf":
      block(0, 0, 13, 0.5, 9, "#172339", 0.05)
      for (const x of [-4, 4]) {
        block(x, 0, 2, 2.6, 2, "#395069", 0.5)
        block(x, 0, 2.1, 0.45, 2.1, "#6ea8ef", 2.7)
      }
      block(0, -2, 4, 2.4, 0.55, "#c59e54", 0.5)
      break
    case "factory":
      block(0, 0, 13, 0.5, 9, "#b5aaa0")
      block(3, -3, 6, 4, 0.8, "#eadec9", 0.5)
      block(-3, 1, 3, 1.4, 1.5, "#638599", 0.5)
      block(3, 0, 2.2, 1.4, 2.2, "#d6ae55", 0.5)
      break
    case "cave":
      round(0, 0, 7, 1.7, 7, "#48433e")
      round(0, 0, 5, 0.6, 5, "#211f21", 1.3)
      for (const x of [-3, 3]) block(x, 0, 1, 1, 5.5, "#9c8775", 1.2)
      block(-0.4, -2, 1.35, 0.6, 0.8, "#ffd256", 2)
      break
    default:
      return null
  }
  return mergeGeometries([prop(parts), ...plants])
}
