const el = (s) => document.querySelector(s)
const canvas = el("#stage"),
  modal = el("dialog"),
  loading = el("#loading")
const reduced = matchMedia("(prefers-reduced-motion: reduce)")
const embedded = new URLSearchParams(location.search).has("embed")
document.body.classList.toggle("embed", embedded)
let projects = [],
  renderer,
  globe,
  scene,
  current,
  pending,
  moving = !reduced.matches,
  time = 0,
  dirty = true,
  inView = true
const projectsURL = new URL("../../projects/projects.json", location.href)
const lookup = () => projects.find((p) => p.slug === location.hash.slice(1))
const modes = {
  hiking: "Robot view",
  simulation: "Survey",
  racer: "Driver view",
  monkeys: "Footholds",
  early: "CHIRON",
  subt: "Follow Spot",
  "llm-ctf": "Next round",
}
const titles = {
  simulation: "Multi-agent simulation",
  hiking: "ROAM · Hiking with ANYmal",
  "llm-ctf": "LLM capture the flag",
  monkeys: "ANYmal meets wild monkeys",
  racer: "DARPA RACER",
  subt: "DARPA SubT",
  early: "Early work",
}
const text = (selector, value) => {
  if (el(selector).textContent !== value) el(selector).textContent = value
}
const content = el("#content")
function openDialog(p) {
  content.replaceChildren()
  const add = (tag, value) => {
    const n = document.createElement(tag)
    n.textContent = value
    content.append(n)
    return n
  }
  text("#heading", p ? p.title : "Projects")
  if (!p) {
    for (const project of projects) {
      const a = add("a", project.title)
      a.href = "#" + project.slug
      a.onclick = (e) => {
        modal.close()
        if (!renderer) {
          e.preventDefault()
          openDialog(project)
        }
      }
      const arrow = document.createElement("span")
      arrow.textContent = "↗"
      a.append(arrow)
    }
  } else {
    add("small", [p.when, p.where].filter(Boolean).join(" · "))
    add("p", p.tagline)
    add("p", p.description)
    for (const link of p.links) {
      const a = add("a", link.label + " ↗")
      a.href = new URL(link.url, projectsURL)
      a.target = "_blank"
      a.rel = "noopener noreferrer"
    }
    add("small", "The animation is an illustration of the project.")
  }
  modal.showModal()
}
el("#index").onclick = () => openDialog()
el("#about").onclick = () => openDialog(current)
modal.onclick = (e) => {
  if (e.target !== modal) return
  const r = modal.getBoundingClientRect()
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) modal.close()
}
modal.onclose = () => (dirty = true)

function play(on) {
  moving = on
  dirty = true
  const label = on ? "Pause" : "Play"
  el("#play").setAttribute("aria-label", label)
  el("#play").title = label
  text("#play", on ? "Ⅱ" : "▶")
}
play(moving)
el("#play").onclick = () => play(!moving)
reduced.onchange = () => play(!reduced.matches)
function step(d) {
  const i = projects.indexOf(lookup())
  const j = i < 0 ? (d > 0 ? 0 : projects.length - 1) : (i + d + projects.length) % projects.length
  if (projects[j]) location.hash = projects[j].slug
}
el("#prev").onclick = () => step(-1)
el("#next").onclick = () => step(1)
el("#back").onclick = () => (location.hash = "")
el("#start").onclick = () => (location.hash = "hiking")
el("#replay").onclick = () => {
  time = 0
  scene.reset?.()
  play(true)
}
el("#mode").onclick = () => {
  if (current.slug === "llm-ctf") {
    time = ((Math.floor(time / 9) + 1) % 3) * 9 + (moving ? 1 : 4)
  } else {
    scene.alt = !scene.alt
    el("#mode").setAttribute("aria-pressed", String(scene.alt))
  }
  dirty = true
}
addEventListener("keydown", (e) => {
  if (modal.open || e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key === "ArrowLeft") step(-1)
  if (e.key === "ArrowRight") step(1)
  if (e.key === "Escape") location.hash = ""
  if (e.code === "Space" && e.target === document.body) {
    e.preventDefault()
    play(!moving)
  }
})
let drag
canvas.onpointerdown = (e) => {
  if (!pending) {
    canvas.setPointerCapture(e.pointerId)
    drag = [e.clientX, e.clientY]
  }
}
canvas.onpointermove = (e) => {
  if (!drag || pending) return
  const dx = e.clientX - drag[0],
    dy = e.clientY - drag[1]
  if (scene) scene.angle += dx * 0.008
  else globe?.drag(dx, dy)
  drag = [e.clientX, e.clientY]
  dirty = true
}
canvas.onlostpointercapture = () => (drag = null)
function resize() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, innerWidth < 700 ? 1.5 : 1.6))
  renderer.setSize(innerWidth, innerHeight, false)
  dirty = true
}
function display(p, view) {
  current = p
  scene = view
  pending = null
  time = 0
  dirty = true
  canvas.style.opacity = 1
  loading.textContent = ""
  const visiting = !!p
  document.body.classList.toggle("visiting", visiting)
  for (const selector of ["#back", "main", "#replay", "#mode"]) el(selector).hidden = !visiting
  el("#start").hidden = visiting
  el("#pins").hidden = visiting
  el("#expand").href = "./" + location.hash
  canvas.setAttribute("aria-label", p?.title || "Rotating project planet")
  if (p) {
    text("#title", titles[p.slug] || p.title)
    text("#meta", [p.when, p.slug === "early" ? p.where : p.where?.split(" · ")[0]].filter(Boolean).join("  /  "))
    text("#mode", modes[p.slug])
    if (p.slug === "llm-ctf") el("#mode").removeAttribute("aria-pressed")
    else el("#mode").setAttribute("aria-pressed", "false")
    view.angle = 0
    view.alt = false
  }
}
// Keep one detailed scene in memory. Discard a slow load if another pin wins.
let ticket = 0
async function navigate() {
  const id = ++ticket,
    p = lookup()
  pending?.view?.dispose()
  pending = null
  arrival = 0
  canvas.style.opacity = 1
  loading.textContent = ""
  if (modal.open) modal.close()
  if (!renderer) {
    if (p) openDialog(p)
    return
  }
  if (!p) {
    scene?.dispose()
    display(null, null)
    return
  }
  if (p === current) {
    display(p, scene)
    return
  }
  const fly = !scene && !reduced.matches && moving && !first
  pending = { p, progress: fly ? 0 : 1 }
  dirty = true
  el("#pins").hidden = true
  if (!fly) loading.textContent = "Loading " + p.short + "…"
  try {
    const module = await (p.slug === "hiking" ? import("./hike.js") : import("./visits.js"))
    if (id !== ticket) return
    const next = await module.build(p)
    if (id !== ticket) {
      next.dispose()
      return
    }
    pending.view = next
  } catch (error) {
    if (id !== ticket) return
    console.error(error)
    pending = null
    dirty = true
    loading.textContent = ""
    canvas.style.opacity = 1
    el("#pins").hidden = !!current
    history.replaceState(null, "", location.pathname + location.search + (current ? "#" + current.slug : ""))
    openDialog(p)
  }
}
let first = true,
  last = 0,
  arrival = 0
function frame(now) {
  requestAnimationFrame(frame)
  const dt = Math.min(0.12, (now - last) / 1000)
  last = now
  if (document.hidden || !inView || modal.open || (!dirty && !moving && !pending && !arrival && !drag)) return
  dirty = false
  const tick = moving && !drag ? dt : 0
  if (pending) {
    pending.progress = Math.min(1, pending.progress + dt / 0.98)
    if (pending.progress === 1) {
      if (!pending.view) {
        loading.textContent = "Loading " + pending.p.short + "…"
        return
      }
      scene?.dispose()
      display(pending.p, pending.view)
      arrival = reduced.matches ? 0 : 0.34
    } else {
      canvas.style.opacity = Math.min(1, (1 - pending.progress) * 5)
      globe.draw(0, pending.p.slug, pending.progress)
      return
    }
  }
  if (arrival) {
    arrival = Math.max(0, arrival - dt)
    canvas.style.opacity = 1 - arrival / 0.34
  }
  if (scene) {
    time += tick
    const caption = scene.draw(renderer, time, tick)
    text("#caption", caption)
  } else globe.draw(tick)
  first = false
}
async function init() {
  const res = await fetch(projectsURL)
  if (!res.ok) throw Error("Could not load projects")
  projects = (await res.json()).projects.filter((p) => !p.draft)
  addEventListener("hashchange", navigate)
  const [THREE, { orbit }] = await Promise.all([import("three"), import("./orbit.js?v=2")])
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  resize()
  addEventListener("resize", resize)
  globe = orbit(projects, renderer)
  if (embedded)
    new IntersectionObserver(([e]) => {
      inView = e.isIntersecting
      dirty = true
    }).observe(canvas)
  addEventListener("visibilitychange", () => {
    dirty = true
    last = performance.now()
  })
  navigate()
  requestAnimationFrame(frame)
}
init().catch((error) => {
  console.error(error)
  renderer = null
  el("footer").hidden = true
  if (projects.length) {
    loading.textContent = "3D unavailable · Browse projects above"
    openDialog(lookup())
  } else {
    loading.innerHTML = '<a href="../../projects/">Open the project list ↗</a>'
  }
})
