import * as THREE from "three"
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js"
import { V, Y, lerp, clamp, random, sstep, noise3, pnoise, pfbm, ridged } from "./terrain.js"
import { stars } from "./sky.js"
import { PROPS, landmark } from "./props.js"
const R = 100 // planet radius (sea level)
const PAD = 9 // radius of the flat ground under each scene
const PAD_H = 3 // its height above the sea

/* ---------- biomes: ground colours, roughness of the terrain, what grows there ---------- */
// amp: rolling hills, lift: height above the sea, cliff: colour of steep ground; mountains, crags and dunes shape the land
// further; props: what grows there (relative shares), groves: it grows in clumps; snow: snow line (alpine);
// pad, padH: radius and height of the level ground under the scene (default PAD, PAD_H), blend: how far the land takes to
// rise from it; slope: the scene lies on a mountainside (see mountainside) instead of level ground, joining the land from blend out
const BIOMES = {
  alpine: {
    amp: 6,
    lift: 6,
    mountains: 1,
    snow: 22,
    padH: 8,
    blend: 28,
    slope: true,
    low: "#5b8a47",
    high: "#93a06a",
    cliff: "#7a7670",
    props: { pine: 0.65, pine2: 0.35 },
    density: 1,
    groves: true,
  },
  campus: {
    amp: 6,
    lift: 3,
    low: "#7fae5c",
    high: "#6c9850",
    cliff: "#8c7d66",
    props: { tree: 0.55, tree2: 0.35, pine: 0.1 },
    density: 0.6,
    groves: true,
  },
  factory: {
    amp: 4,
    lift: 2.5,
    low: "#93a08f",
    high: "#7c897f",
    cliff: "#7d7870",
    props: { tree: 0.6, bush: 0.4 },
    density: 0.25,
    groves: true,
  },
  cave: {
    amp: 6,
    lift: 5,
    crags: 1,
    low: "#84905c",
    high: "#7d786d",
    cliff: "#6a655e",
    props: { rock: 0.45, bush: 0.35, pine2: 0.2 },
    density: 0.55,
  },
  desert: {
    amp: 3,
    lift: 4,
    dunes: 1,
    low: "#e2c288",
    high: "#d2a36a",
    cliff: "#bf8150",
    props: { cactus: 0.5, rock: 0.3, bush: 0.2 },
    density: 0.3,
    pad: 17,
  },
  savanna: {
    amp: 5,
    lift: 3,
    low: "#ccb865",
    high: "#a99f4e",
    cliff: "#9b7752",
    props: { acacia: 0.3, acacia2: 0.3, bush: 0.4 },
    density: 0.4,
  },
  ctf: {
    amp: 6,
    lift: 3,
    low: "#7aa863",
    high: "#688f55",
    cliff: "#8a7d68",
    props: { tree: 0.5, tree2: 0.3, pine: 0.2 },
    density: 0.45,
    groves: true,
  },
  sim: {
    amp: 9,
    lift: 5,
    low: "#86b35f",
    high: "#7f9a62",
    cliff: "#82806f",
    props: { pine: 0.5, tree: 0.3, pine2: 0.2 },
    density: 0.6,
    groves: true,
  },
}
for (const b of Object.values(BIOMES)) for (const k of ["low", "high", "cliff"]) b[k] = new THREE.Color(b[k])
const SAND = new THREE.Color("#dccfa6"),
  SEABED = new THREE.Color("#3a6f86"),
  SNOW = new THREE.Color("#f4f6f8")

const SLOPE_R = 12
const hinge = (u, w) => (u <= -w ? 0 : u >= w ? u : (u + w) ** 2 / (4 * w)) // max(u, 0) with its corner rounded over ±w
function mountainside(x, z) {
  const r = Math.hypot(x, z),
    ax = Math.abs(x),
    foot = 2.6 + 0.006 * hinge(ax - 7, 3) ** 2 // where the slope starts
  const u = hinge(foot - z, 0.8 + 0.15 * hinge(ax - 7, 2)) // how far up the slope from the valley floor
  const t = z + 27 - 0.2 * x - 10 * pnoise(x * 0.05, 0.2, 7.7),
    ridge = sstep(12, 0, t) * sstep(-15, -3, t) * (1 - sstep(16, 34, Math.abs(x + 6))) // t: how far south of the crest
  let y = (0.66 * u - 0.51 * hinge(u - 10.5, 2.5)) * (1 - 0.6 * sstep(-3, -20, t)) // the step, then the alp, falling away again behind the ridge
  y +=
    ridge *
    (1 +
      9 * sstep(-0.25, 0.25, pnoise(x * 0.06 + 1.3, 0.7, 2.1)) +
      5 * sstep(0.3, 0.95, ridged({ x: x * 0.02, y: 0.5, z: z * 0.02 }, 1.9, 5, 3))) // summits, saddles, crags
  y += (noise3(x * 0.45 + 5, 1, z * 0.45) - 0.5) * 1.1 * clamp(u * 0.6, 0, 1) * (1 - sstep(7, 9, r)) // bumps round the trail
  y += pnoise(x * 0.08 + 0.3, z * 0.05, 3.7) * clamp((u - 4) * 0.3, 0, 5) // spurs and gullies running down the slope
  y += pnoise(x * 0.09, z * 0.09, 9.1) * 2 * sstep(9, 16, r) * (1 - sstep(0, 6, u)) // the valley floor rolls a little away from the lake
  return y
}

// Preserve geography when the project list changes order.
const anchors = ["simulation", "hiking", "llm-ctf", "monkeys", "racer", "subt", "early"]
export function orbit(projects, renderer) {
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(40, 1, 0.5, 3000)
  scene.background = new THREE.Color(0x060913)
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.6)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(innerWidth < 760 ? 1024 : 2048)
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.06
  Object.assign(sun.shadow.camera, { left: -132, right: 132, top: 132, bottom: -132, near: 10, far: 900 })
  sun.shadow.camera.updateProjectionMatrix()
  scene.add(sun, new THREE.HemisphereLight(0xcfe2ff, 0x4a4036, 0.75))
  const N = anchors.length
  const SPOTS = anchors.map((slug, i) => {
    const p = projects.find((p) => p.slug === slug)
    const y = 1 - (2 * (i + 0.5)) / N,
      r = Math.sqrt(1 - y * y),
      a = i * 2.39996 + 0.6
    return { p, dir: V(r * Math.sin(a), y, r * Math.cos(a)), biome: BIOMES[p?.biome] || BIOMES.campus }
  })
  /* ----- the ground: height above the sea for a direction from the planet's centre ----- */
  const W = new Float32Array(N)
  function weights(d) {
    let s = 0,
      near = 0,
      nd = -2
    for (let i = 0; i < N; i++) {
      const c = clamp(d.dot(SPOTS[i].dir), -1, 1),
        a = Math.acos(c)
      W[i] = Math.exp(-7 * a * a) + 1e-6
      s += W[i]
      if (c > nd) {
        nd = c
        near = i
      }
    }
    for (let i = 0; i < N; i++) W[i] /= s
    return { near, dist: Math.acos(clamp(nd, -1, 1)) * R }
  }
  const wv = V()
  function ground(d) {
    const { near, dist } = weights(d)
    let amp = 0,
      lift = 0,
      mtn = 0,
      crag = 0,
      dune = 0
    for (let i = 0; i < N; i++) {
      const b = SPOTS[i].biome,
        w = W[i]
      amp += w * b.amp
      lift += w * b.lift
      mtn += w * (b.mountains || 0)
      crag += w * (b.crags || 0)
      dune += w * (b.dunes || 0)
    }
    // bend the coordinates with slow noise first, so coasts and ranges curve and branch
    wv.set(d.x + 0.3 * pfbm(d, 1.2, 3, 11), d.y + 0.3 * pfbm(d, 1.2, 3, 23), d.z + 0.3 * pfbm(d, 1.2, 3, 37))
    let h = pfbm(wv, 1.5, 5) * 30 + lift + pfbm(wv, 5, 4, 5) * amp * 1.6
    const pad = SPOTS[near].biome.pad || PAD // some scenes need more level ground than others
    // mountain ranges: ridged noise gives sharp crests between wide valleys; a slow mask strings them into chains, and they
    // rise only some way off the scene, so the place sits in a valley with the peaks behind it
    if (mtn > 0.02)
      h +=
        mtn *
        (3 +
          24 *
            sstep(0.28, 0.95, ridged(wv, 1.9, 5, 3)) *
            sstep(-0.2, 0.25, pfbm(d, 1.3, 2, 71)) *
            sstep(pad + 2, pad + 22, dist))
    if (crag > 0.02) h += crag * 4.5 * sstep(0.3, 0.9, ridged(wv, 3.4, 4, 9)) // broken rocky hills
    if (dune > 0.02) h += dune * 1.3 * sstep(0.35, 1, ridged(wv, 5, 3, 17)) // dune fields: soft crests that wander
    // the level ground's edge wanders a little, so the scene doesn't sit in a round dish
    const B = SPOTS[near].biome,
      edge = dist + pfbm(d, 9, 2, 151) * 7
    if (B.slope) {
      // a scene on a mountainside: find the point on it straight out from the centre, in the scene's frame
      const S = SPOTS[near],
        F = (S.frame ||= ((q) => ({ x: V(1, 0, 0).applyQuaternion(q), z: V(0, 0, 1).applyQuaternion(q) }))(
          new THREE.Quaternion().setFromUnitVectors(Y, S.dir),
        ))
      const c = d.dot(S.dir),
        R0 = R + B.padH,
        ex = d.dot(F.x),
        ez = d.dot(F.z)
      let rho = R0 / c
      for (let k = 0; k < 3; k++) rho = (R0 + mountainside(rho * ex, rho * ez)) / c
      const under = 1.2 * (1 - sstep(SLOPE_R - 4.5, SLOPE_R - 2.5, Math.hypot(rho * ex, rho * ez))) // below the scene's own ground
      return { h: lerp(rho - R - under, h, sstep(B.blend, B.blend + 30, Math.max(dist, edge))), near, dist }
    }
    return { h: lerp(B.padH ?? PAD_H, h, sstep(pad, pad + (B.blend || 11), Math.max(dist, edge))), near, dist }
  }
  // colour of the ground: each biome's low and high ground, rock where it is steep, snow on the alpine peaks, sand on the shore
  const tmpC = new THREE.Color()
  function groundColor(h, d, slope, out) {
    if (h < 0) return out.copy(SEABED).lerp(SAND, sstep(-5, 0, h))
    weights(d)
    out.setRGB(0, 0, 0)
    const patch = pfbm(d, 9, 3, 61) // meadows, darker woods, bare patches
    for (let i = 0; i < N; i++) {
      const w = W[i]
      if (w < 0.002) continue
      const b = SPOTS[i].biome
      tmpC
        .copy(b.low)
        .lerp(b.high, clamp(sstep(PAD_H, PAD_H + 16, h) + patch * 0.9, 0, 1))
        .lerp(b.cliff, sstep(0.16, 0.36, slope))
      if (b.snow)
        tmpC.lerp(SNOW, sstep(b.snow - 1.5, b.snow + 1.5, h + patch * 4) * (1 - sstep(0.32, 0.55, slope)))
      out.r += tmpC.r * w
      out.g += tmpC.g * w
      out.b += tmpC.b * w
    }
    out.multiplyScalar(0.95 + 0.1 * pnoise(d.x * 34, d.y * 34, d.z * 34))
    return out.lerp(SAND, (1 - sstep(0.3, 1.5, h)) * (1 - sstep(0.25, 0.45, slope)))
  }
  {
    // the land: an icosphere pushed out to the ground's height; each corner is shared by its faces, so it is worked out once
    const ico = new THREE.IcosahedronGeometry(1, innerWidth < 760 ? 44 : 64)
    ico.deleteAttribute("normal")
    ico.deleteAttribute("uv")
    const geo = mergeVertices(ico),
      pos = geo.attributes.position,
      hs = new Float32Array(pos.count),
      d = V(),
      n = V(),
      c = new THREE.Color()
    for (let i = 0; i < pos.count; i++) {
      d.fromBufferAttribute(pos, i).normalize()
      hs[i] = ground(d).h
      d.multiplyScalar(R + hs[i])
      pos.setXYZ(i, d.x, d.y, d.z)
    }
    geo.computeVertexNormals()
    const col = new Float32Array(pos.count * 3),
      nrm = geo.attributes.normal
    for (let i = 0; i < pos.count; i++) {
      d.fromBufferAttribute(pos, i).normalize()
      n.fromBufferAttribute(nrm, i)
      groundColor(hs[i], d, 1 - n.dot(d), c).toArray(col, i * 3)
    }
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3))
    const land = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 }),
    )

    land.receiveShadow = true
    land.castShadow = true
    scene.add(land)
    const sea = new THREE.Mesh(
      new THREE.IcosahedronGeometry(R, 24),
      new THREE.MeshStandardMaterial({
        color: "#2f79b0",
        roughness: 0.22,
        metalness: 0.1,
        transparent: true,
        opacity: 0.86,
        flatShading: true,
      }),
    )
    sea.receiveShadow = true
    scene.add(sea)
  }

  /* ----- things growing on the planet: one instanced mesh per kind, each plant a little different in size and colour ----- */
  {
    const rnd = random(7)
    const lists = {},
      d = V(),
      e1 = V(),
      e2 = V(),
      q = new THREE.Quaternion(),
      spin = new THREE.Quaternion(),
      m = new THREE.Matrix4(),
      s = V(),
      c = new THREE.Color()
    const pick = (props) => {
      let r = rnd() * Object.values(props).reduce((a, x) => a + x, 0)
      for (const [k, x] of Object.entries(props)) if ((r -= x) <= 0) return k
      return Object.keys(props)[0]
    }
    const steep = (d, h) => {
      // how steep the ground is here: rise over run, from two nearby points
      e1.set(d.y, -d.x, 0)
      if (e1.lengthSq() < 1e-4) e1.set(0, d.z, -d.y)
      e1.normalize()
      e2.crossVectors(d, e1)
      const a = ground(e1.multiplyScalar(0.006).add(d).normalize()).h,
        b = ground(e2.multiplyScalar(0.006).add(d).normalize()).h
      return Math.hypot(a - h, b - h) / (0.006 * R)
    }
    for (let i = 0; i < 16000; i++) {
      d.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1)
      if (d.lengthSq() > 1 || d.lengthSq() < 0.01) continue
      d.normalize()
      const { h, near, dist } = ground(d),
        b = SPOTS[near].biome
      if (h < 1.2 || dist < (b.pad || PAD) + 1) continue
      const grove = b.groves ? sstep(-0.1, 0.15, pfbm(d, 6, 3, 131)) * 0.85 + 0.15 : 1 // woods and clearings
      if (rnd() > b.density * grove) continue
      let kind = pick(b.props)
      if (b.snow && h > b.snow - 7) {
        if (h > b.snow - 1 || rnd() > 0.3) continue
        kind = "rock"
      } // above the tree line only boulders
      const sl = steep(d, h)
      if (sl > (kind === "rock" ? 1.4 : 0.75)) continue
      q.setFromUnitVectors(Y, d).multiply(spin.setFromAxisAngle(Y, rnd() * 6.28))
      s.setScalar(0.6 + rnd() * 0.8)
      if (kind !== "rock") s.y *= 0.85 + rnd() * 0.4
      const v = 0.86 + rnd() * 0.24
      c.setRGB(v * (0.94 + rnd() * 0.12), v, v * (0.94 + rnd() * 0.1))
      ;(lists[kind] ||= []).push([m.compose(d.clone().multiplyScalar(R + h - 0.15), q, s).clone(), c.clone()])
    }
    for (const [kind, ms] of Object.entries(lists)) {
      const im = new THREE.InstancedMesh(
        PROPS[kind](),
        new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 }),
        ms.length,
      )
      ms.forEach(([x, col], i) => {
        im.setMatrixAt(i, x)
        im.setColorAt(i, col)
      })
      im.castShadow = im.receiveShadow = true
      scene.add(im)
    }
  }

  const air = new THREE.Mesh(
    new THREE.SphereGeometry(R * 1.22, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uA: { value: 1 } },
      vertexShader:
        "varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      fragmentShader:
        "varying vec3 vN; uniform float uA; void main(){ float i = pow(clamp(.82 + vN.z, 0., 1.), 3.2); gl_FragColor = vec4(.67,.85,1.,1.) * i * uA; }",
    }),
  )
  scene.add(air)

  const light = V(),
    sky = stars(renderer)
  scene.add(sky)
  const moon = new THREE.Mesh(
    new THREE.IcosahedronGeometry(5.1, 3),
    new THREE.MeshStandardMaterial({ color: 0xb9b6b0, flatShading: true, roughness: 0.78 }),
  )
  scene.add(moon)
  const front = V(),
    right = V()
  let yaw = 0.16,
    pitch = Math.atan2(70, 370),
    elapsed = 0
  const landmarkMaterial = new THREE.MeshStandardMaterial({
    flatShading: true,
    vertexColors: true,
    roughness: 0.9,
  })
  const pins = SPOTS.filter((s) => s.p).map(({ p, dir, biome }) => {
    const el = document.createElement("a")
    el.href = "#" + p.slug
    el.textContent = p.short
    el.setAttribute("aria-label", p.title)
    document.querySelector("#pins").append(el)
    // Lift the label dot on a thin stem like the original project beacons.
    const height = R + (biome.padH ?? PAD_H)
    const detail = landmark(p.biome)
    if (detail) {
      const place = new THREE.Mesh(detail, landmarkMaterial)
      place.position.copy(dir).multiplyScalar(height)
      place.quaternion.setFromUnitVectors(Y, dir)
      place.castShadow = place.receiveShadow = true
      scene.add(place)
    }
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 17, 5),
      new THREE.MeshBasicMaterial({ color: 0xffe2a8 }),
    )
    stem.position.copy(dir).multiplyScalar(height + 8.5)
    stem.quaternion.setFromUnitVectors(Y, dir)
    scene.add(stem)
    return { el, dir, slug: p.slug, stem, tip: height + 17 }
  })
  const cursor = V()
  function draw(dt, slug, progress = 0) {
    elapsed += dt
    if (!slug) yaw += dt * 0.019
    const w = innerWidth,
      h = innerHeight
    // A short landscape window needs space beneath the southernmost pin.
    const topMargin = h * 0.0375
    const bottomMargin = Math.max(topMargin, Math.min(78, 132 - h * 0.1, h * 0.32))
    const size = Math.min(w * 0.94, h - topMargin - bottomMargin)
    const shift = Math.max(0, bottomMargin - (h - size) / 2)
    const limit = R * 1.22
    const dist = limit * Math.sqrt(1 + (h / (size * Math.tan(Math.PI / 9))) ** 2)
    front.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
    const spot = pins.find((p) => p.slug === slug)
    if (spot) {
      const q = new THREE.Quaternion().setFromUnitVectors(front, spot.dir)
      front.applyQuaternion(new THREE.Quaternion().slerp(q, sstep(0, 0.82, progress)))
    }
    camera.setViewOffset(w, h, 0, shift * (1 - progress), w, h)
    camera.position.copy(front).multiplyScalar(lerp(dist, 136, progress ** 2))
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    right.crossVectors(Y, front).normalize()
    light.copy(front).multiplyScalar(0.6).addScaledVector(right, 0.62).addScaledVector(Y, 0.5).normalize()
    sun.position.copy(light).multiplyScalar(420)
    sky.position.copy(camera.position)
    sky.quaternion.copy(camera.quaternion)
    sky.rotateY(0.0024 * elapsed)
    sky.rotateZ(0.004 * elapsed)
    sky.material.uniforms.dpr.value = renderer.getPixelRatio()
    air.material.uniforms.uA.value = 1 - sstep(0.4, 1, progress)
    moon.position
      .copy(right)
      .multiplyScalar(144 * Math.cos(elapsed * 0.046))
      .addScaledVector(Y, 58 * Math.sin(elapsed * 0.046) - 12)
      .addScaledVector(front, -160 * Math.sin(elapsed * 0.046))
    moon.rotation.y = elapsed * 0.06
    const used = []
    for (const { el, dir, stem, tip } of pins) {
      const visible = !slug && front.dot(dir) > 0.3
      stem.visible = false
      if (!visible) {
        el.hidden = true
        continue
      }
      el.hidden = false
      cursor.copy(dir).multiplyScalar(tip).project(camera)
      const x = (w * (1 + cursor.x)) / 2,
        y = (h * (1 - cursor.y)) / 2
      const width = el.offsetWidth
      const left = clamp(x - width / 2, 8, w - width - 8)
      // Keep the label outside the miniature when there is room above or below it.
      const nearHeader = left < 192 || left + width > w - 154
      const nearControls = Math.abs(x - w / 2) < 170 + width / 2
      const roomAbove = y - 46 > (nearHeader ? 64 : 6)
      const roomBelow = y + 46 < h - (nearControls ? 76 : 6)
      const top = !roomAbove || (y > h / 2 + 40 && roomBelow) ? y + 15 : y - 46
      if (used.some((b) => Math.abs(top - b.y) < 31 && left < b.r + 6 && left + width > b.l - 6)) {
        el.hidden = true
        continue
      }
      stem.visible = true
      used.push({ y: top, r: left + width, l: left })
      el.style.transform = "translate(" + left.toFixed(1) + "px," + top.toFixed(1) + "px)"
      el.style.setProperty("--x", x - left + "px")
      el.style.setProperty("--y", y - top + "px")
    }
    renderer.render(scene, camera)
  }
  return {
    draw,
    drag(dx, dy) {
      yaw -= dx * 0.005
      pitch = clamp(pitch + dy * 0.004, -1.35, 1.35)
    },
  }
}
