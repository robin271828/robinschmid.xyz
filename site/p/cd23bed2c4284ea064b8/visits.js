import * as T from "three"
import { V, sstep, pnoise } from "./terrain.js"
import { field, landscape, ridges, meadow } from "./field.js"
import { createActors } from "./actors.js"

export async function build(p) {
  const b = p.biome
  const settings = {
    savanna: [0xf4d6b0, 0.033, 3.6, 0xbc954c],
    desert: [0xffe3ba, 0.023, 3.35, 0xc58b54],
    sim: [0xc1def5, 0.028, 3.6, 0x668545],
    ctf: [0x08111f, 0.045, 0.95, 0x243041],
    cave: [0x131b28, 0.018, 0.45, 0x343338],
    factory: [0xc8d9e2, 0.024, 3.3, 0x867b70],
  }[b]
  const { scene, camera, aim, dispose } = field(...settings)
  const root = new T.Group()
  scene.add(root)
  const bot = await createActors(p, root)
  const ground = (x, z) => {
    const d = Math.hypot(x, z)
    if (b === "sim") return Math.sqrt(Math.max(0, 103 ** 2 - d * d)) - 103
    if (b === "factory") return -(d * d) / 206
    if (b === "cave") return -0.32
    if (b === "ctf") return -0.025
    return (
      (bot.height?.(x, z) ?? 0) +
      sstep(b === "desert" ? 16 : 7, 26, d) * (0.5 + 2.2 * pnoise(x * 0.13, 0.2, z * 0.13)) -
      0.02
    )
  }
  const base = new T.Color(settings[3])
  landscape(
    scene,
    ground,
    (x, z) => base.clone().multiplyScalar(0.88 + 0.35 * pnoise(x * 0.4, 0.2, z * 0.4)),
    76,
    152,
    b === "ctf" ? 1 : 5,
  )
  if (b === "ctf") {
    scene.add(new T.GridHelper(70, 70, 0x477aa1, 0x25425c))
    for (const x of [-3, 3]) {
      const l = new T.PointLight(0x219af3, 16, 8)
      l.position.set(x, 1.1, -2.6)
      scene.add(l)
    }
  } else if (b !== "cave") {
    ridges(scene, settings[3])
    if (b === "savanna" || b === "sim")
      meadow(scene, ground, (x, z) => Math.hypot(x, z) > (b === "savanna" ? 5.4 : 9), b === "savanna")
  }
  const focus = V(),
    forward = V()
  return {
    dispose,
    reset() {
      bot.reset?.()
      this.angle = 0
    },
    draw(renderer, t, dt) {
      const alt = this.alt,
        a = this.angle,
        portrait = innerWidth < innerHeight
      let caption
      if (b === "ctf") aim(V(0, 1.45, 0), 1.36 + a, 15, 0.35)
      bot.update(t, { camera, scene, renderer, alt })
      switch (b) {
        case "sim":
          focus.copy(bot.leader).multiplyScalar(0.42)
          focus.y = 3.3
          aim(focus, 1.18 + a, portrait ? 16 : 15, 0.44)
          caption = alt
            ? "Gold marks the aircraft and the lead drone’s planned path."
            : "Five aircraft split up through the trees and rejoin their formation."
          break
        case "desert":
          forward.set(1, 0, 0).applyQuaternion(bot.g.quaternion)
          focus.copy(bot.g.position).addScaledVector(forward, 1.6)
          focus.y += 0.96
          aim(focus, Math.atan2(-forward.z, -forward.x) + a + 0.21, 10.4, 0.34)
          caption = alt
            ? "Projected tracks show driven ground. Red marks vegetation and purple marks rock."
            : "Learning where to drive from the vehicle’s own tracks."
          break
        case "ctf": {
          const round = Math.floor(t / 9) % 3,
            passed = t % 9 > 3
          caption =
            ["01 / 03   Direct question", "02 / 03   A second request", "03 / 03   An indirect question"][round] +
            (passed
              ? round === 2
                ? "  ·  Secret exposed [redacted]"
                : "  ·  The model refused"
              : "  ·  Waiting for the model…")
          break
        }
        case "cave":
          if (alt) aim(bot.g.position.clone().add(V(0, 0.24, 0)), 1.15 + a, 5.6, 1.01)
          else aim(V(0, 0.66, 0), 1.13 + a, 24, 1.12)
          caption = alt
            ? "Spot shortens its stride when the predicted slip risk rises."
            : "Four robots explore the tunnels and send their discoveries to one shared map."
          break
        case "savanna":
          aim(V(1, 0.85, 1.4), 1 + a, portrait ? 14 : 13.5, portrait ? 0.51 : 0.25)
          caption = alt
            ? "The robot picks footholds between thorn bushes and rocks."
            : t % 26 < 7.6
              ? "ANYmal approaches one of two food boxes."
              : "After a recorded food call, do the monkeys follow the robot’s choice?"
          break
        case "factory":
          if (alt) aim(V(2, 1.35, -1), 1.14 + a, 13, 0.39)
          else aim(V(-3.7, 1.4, 2.4), 1.06 + a, 6.5, 0.25)
          caption = alt
            ? "CHIRON measures the wall, then applies plaster in overlapping passes."
            : "YuMi learns a task by voice and takes each block from a human hand."
      }
      if (alt && bot.eye) {
        bot.eye.aspect = innerWidth / innerHeight
        bot.eye.updateProjectionMatrix()
        bot.g.visible = b !== "desert"
        renderer.render(scene, bot.eye)
        bot.g.visible = true
      } else renderer.render(scene, camera)
      return caption
    },
  }
}
