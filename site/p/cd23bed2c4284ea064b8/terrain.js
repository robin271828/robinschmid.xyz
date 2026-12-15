import * as THREE from "three"
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const lerp = (a, b, t) => a + (b - a) * t
const smooth = (x) => x * x * (3 - 2 * x)
const sstep = (a, b, x) => smooth(clamp((x - a) / (b - a), 0, 1))
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const Y = V(0, 1, 0)
const hash3 = (x, y, z) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453
  return s - Math.floor(s)
}
function noise3(x, y, z) {
  const xi = Math.floor(x),
    yi = Math.floor(y),
    zi = Math.floor(z)
  const u = smooth(x - xi),
    v = smooth(y - yi),
    w = smooth(z - zi)
  const c = (i, j, k) => hash3(xi + i, yi + j, zi + k)
  return lerp(
    lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v),
    lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  )
}
function fbm(d, f, o = 4, off = 0) {
  let s = 0,
    amp = 1,
    n = 0
  for (let i = 0; i < o; i++) {
    s += amp * noise3(d.x * f + off, d.y * f + off, d.z * f + off)
    n += amp
    amp *= 0.5
    f *= 2.03
  }
  return s / n
}
// gradient noise (Perlin's improved noise) for the planet's land: unlike the value noise above it has no blocky,
// grid-aligned cells, so slopes and coasts come out natural. pfbm is about -0.5..0.5; ridged is 0..1, high on sharp crests.
const PERM = (() => {
  const p = Array.from({ length: 256 }, (_, i) => i)
  let s = 1234
  for (let i = 255; i > 0; i--) {
    s = (s * 16807) % 2147483647
    const j = s % (i + 1)
    ;[p[i], p[j]] = [p[j], p[i]]
  }
  return Uint8Array.from([...p, ...p])
})()
const grad = (h, x, y, z) => {
  h &= 15
  const u = h < 8 ? x : y,
    v = h < 4 ? y : h === 12 || h === 14 ? x : z
  return (h & 1 ? -u : u) + (h & 2 ? -v : v)
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10)
function pnoise(x, y, z) {
  const fx = Math.floor(x),
    fy = Math.floor(y),
    fz = Math.floor(z),
    X = fx & 255,
    Yi = fy & 255,
    Z = fz & 255
  x -= fx
  y -= fy
  z -= fz
  const u = fade(x),
    v = fade(y),
    w = fade(z),
    P = PERM
  const A = P[X] + Yi,
    AA = P[A] + Z,
    AB = P[A + 1] + Z,
    B = P[X + 1] + Yi,
    BA = P[B] + Z,
    BB = P[B + 1] + Z
  return lerp(
    lerp(
      lerp(grad(P[AA], x, y, z), grad(P[BA], x - 1, y, z), u),
      lerp(grad(P[AB], x, y - 1, z), grad(P[BB], x - 1, y - 1, z), u),
      v,
    ),
    lerp(
      lerp(grad(P[AA + 1], x, y, z - 1), grad(P[BA + 1], x - 1, y, z - 1), u),
      lerp(grad(P[AB + 1], x, y - 1, z - 1), grad(P[BB + 1], x - 1, y - 1, z - 1), u),
      v,
    ),
    w,
  )
}
function pfbm(d, f, o, off = 0) {
  let s = 0,
    amp = 1,
    n = 0
  for (let i = 0; i < o; i++) {
    s += amp * pnoise(d.x * f + off + i * 5.3, d.y * f - off, d.z * f + off * 0.7 - i * 3.1)
    n += amp
    amp *= 0.5
    f *= 2.07
  }
  return s / n
}
function ridged(d, f, o, off = 0) {
  let s = 0,
    amp = 1,
    n = 0,
    w = 1
  for (let i = 0; i < o; i++) {
    let r = 1 - Math.abs(pnoise(d.x * f + off + i * 5.3, d.y * f - off, d.z * f + off * 0.7 - i * 3.1))
    r *= r * w
    w = clamp(r * 1.6, 0, 1)
    s += amp * r
    n += amp
    amp *= 0.5
    f *= 2.1
  }
  return s / n
}

function random(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647
}
export { V, Y, clamp, smooth, lerp, sstep, random, hash3, noise3, pnoise, pfbm, fbm, ridged }
