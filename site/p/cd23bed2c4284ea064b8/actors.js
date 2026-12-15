// Adapted from the existing project dioramas for local, independently lit scenes.
import * as THREE from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {V,Y,clamp,sstep,lerp,smooth,hash3,pfbm,pnoise,noise3,fbm} from './terrain.js'
import {prop,speckle,acaciaParts,PROPS} from './props.js'
const R=100,PAD_H=3
/* ---------- small building blocks for the scenes ---------- */
const mats = new Map();
const mat = (color, extra) => {
  const key = color + JSON.stringify(extra || {});
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.78, ...extra }));
  return mats.get(key);
};
function add(parent, geo, color, x = 0, y = 0, z = 0, extra) {
  const m = new THREE.Mesh(geo, mat(color, extra));
  m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
}
const box = (p, w, h, d, color, x, y, z, extra) => add(p, new THREE.BoxGeometry(w, h, d), color, x, y, z, extra);
const cyl = (p, r, h, color, x, y, z, seg = 10) => add(p, new THREE.CylinderGeometry(r, r, h, seg), color, x, y, z);
const ball = (p, r, color, x, y, z, extra) => add(p, new THREE.IcosahedronGeometry(r, 1), color, x, y, z, extra);
const cone = (p, r, h, color, x, y, z, seg = 7) => add(p, new THREE.ConeGeometry(r, h, seg), color, x, y, z);
const group = (p, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); p.add(g); return g; };

// the big acacia in the monkey scene: where it stands and how much bigger than a prop it is. Its shape is built once and shared with
// the monkeys that sit on it. crownTop: the height of the tree's top at (x, z), in its own frame
const ACACIA = { x: -4, z: -3, s: 1.8 }; let acaciaGeo;
const bigAcacia = () => (acaciaGeo ||= speckle(prop(acaciaParts(5, true))));
function crownTop(geo, x, z) {
  const ray = new THREE.Ray(V(x, 20, z), V(0, -1, 0)), a = V(), b = V(), c = V(), o = V(), P = geo.attributes.position; let y = 0;
  for (let i = 0; i < P.count; i += 3) if (ray.intersectTriangle(a.fromBufferAttribute(P, i), b.fromBufferAttribute(P, i + 1), c.fromBufferAttribute(P, i + 2), false, o)) y = Math.max(y, o.y);
  return y;
}
// the person at the bench in the handover: built facing +x. The torso turns a little towards the hand, the right arm has a shoulder
// and an elbow (inverse kinematics towards the hand's place), and the head under its hard hat turns to a point to look at
function worker(p) {
  const g = group(p), SKIN = "#e0b392", SHIRT = "#e07b39", U = 0.35, F = 0.35, SH = V(0, 1.42, 0.25), NECK = 1.5;
  for (const s of [1, -1]) box(g, 0.13, 0.9, 0.13, "#3a3d42", 0, 0.45, 0.1 * s);
  const body = group(g), head = group(body, 0, NECK, 0), yaw = group(body, SH.x, SH.y, SH.z), sh = group(yaw), el = group(sh, U, 0, 0);
  box(body, 0.22, 0.56, 0.4, SHIRT, 0, 1.18, 0); box(body, 0.1, 0.6, 0.1, SHIRT, 0.03, 1.13, -0.25).rotation.z = 0.1; ball(body, 0.05, SKIN, 0.07, 0.8, -0.25);
  ball(head, 0.14, SKIN, 0, 0.13, 0); cyl(head, 0.15, 0.1, "#f2f3f5", -0.01, 0.23, 0, 8); box(head, 0.14, 0.025, 0.22, "#f2f3f5", 0.16, 0.2, 0); box(head, 0.12, 0.16, 0.25, "#4a3628", -0.08, 0.11, 0); head.rotation.order = "YZX";
  box(sh, U, 0.1, 0.1, SHIRT, U / 2, 0, 0); box(el, F * 0.88, 0.085, 0.085, SHIRT, F * 0.44, 0, 0); ball(el, 0.055, SKIN, F, 0, 0);
  return { g, pose(T, L) {                                         // T: where the hand is, L: where the eyes look (both in the worker's frame)
    const phi = clamp(Math.atan2(-T.z, T.x) * 0.5, -0.35, 0.6), c = Math.cos(phi), s = Math.sin(phi); body.rotation.y = phi;
    const dx = T.x * c - T.z * s - SH.x, dy = T.y - SH.y, dz = T.x * s + T.z * c - SH.z, r = Math.hypot(dx, dz), D = clamp(Math.hypot(r, dy), 0.15, U + F - 0.004);
    const e = Math.acos(clamp((D * D - U * U - F * F) / (2 * U * F), -1, 1));
    yaw.rotation.y = Math.atan2(-dz, dx); sh.rotation.z = Math.atan2(dy, r) - Math.atan2(F * Math.sin(e), U + F * Math.cos(e)); el.rotation.z = e;   // the elbow stays low
    const lx = L.x * c - L.z * s, lz = L.x * s + L.z * c;
    head.rotation.set(0, clamp(Math.atan2(-lz, lx), -1.3, 1.3), clamp(Math.atan2(L.y - NECK - 0.13, Math.hypot(lx, lz)), -0.9, 0.3));
  } };
}
// ABB YuMi-style robot: a pale rounded torso on a pedestal with two slim seven-joint-looking arms, dark joint bands and two-finger
// grippers, and a person at the side of its bench. A handover task: the person takes a block from the tray and holds it out, an arm
// takes it from the hand and puts it on the tower (the arms take turns). When all four are up the arms hand them back one by one
// and the person puts them in the tray again. A block is always on the tray, in the hand, in a gripper or on the tower.
function dualarm(p) {
  const g = group(p), PALE = "#e7e8ea", BAND = "#3b3e44", L1 = 0.44, L2 = 0.42, C = 0.13, TOP = 0.87, GRIP = 0.2;
  box(g, 1.7, 0.06, 1.1, "#d9d3c7", 0.1, 0.84, 0); for (const [x, z] of [[-0.65, -0.48], [-0.65, 0.48], [0.85, -0.48], [0.85, 0.48]]) box(g, 0.07, 0.82, 0.07, "#8d9196", x, 0.41, z);   // workbench
  box(g, 0.5, 0.1, 0.56, BAND, -0.5, 0.92, 0); box(g, 0.4, 0.5, 0.5, PALE, -0.5, 1.2, 0); const top = box(g, 0.36, 0.22, 0.46, PALE, -0.47, 1.5, 0); top.rotation.z = -0.25; box(g, 0.02, 0.1, 0.2, "#e2523a", -0.29, 1.25, 0);
  box(g, 0.34, 0.006, 0.34, "#3b3e44", 0.22, TOP + 0.003, 0);                                       // a dark square marks where the tower goes
  box(g, 0.64, 0.04, 0.17, "#5b6068", 0.625, TOP + 0.02, -0.42);                                    // the tray, at the person's edge of the bench
  const arms = [1, -1].map((s) => {
    const sh0 = V(-0.42, 1.44, 0.3 * s), yaw = group(g, sh0.x, sh0.y, sh0.z), sh = group(yaw), el = group(sh, L1, 0, 0), wr = group(el, L2, 0, 0);
    ball(yaw, 0.11, BAND, 0, 0, 0); cyl(sh, 0.065, L1 * 0.9, PALE, L1 / 2, 0, 0, 10).rotation.z = Math.PI / 2; ball(el, 0.085, BAND, 0, 0, 0); cyl(el, 0.055, L2 * 0.9, PALE, L2 / 2, 0, 0, 10).rotation.z = Math.PI / 2;
    ball(wr, 0.06, BAND, 0, 0, 0); box(wr, 0.1, 0.1, 0.12, PALE, 0, -0.07, 0); const fingers = [-1, 1].map((f) => box(wr, 0.03, 0.1, 0.02, BAND, 0, -0.17, f * 0.09)); wr.rotation.order = "ZYX";
    return { sh0, yaw, sh, el, wr, fingers, rest: V(-0.1, 1.25, 0.46 * s), cur: V(), track: [], grips: [] };
  });
  // the person stands at the side of the bench (the far side, seen from the path) and faces it
  const PX = 0.64, PZ = -0.78, man = worker(g); man.g.position.set(PX, 0, PZ); man.g.rotation.y = -Math.PI / 2;
  const up = (v, dy, dz = 0) => V(v.x, v.y + dy, v.z + dz), OFF = V(0, -0.06, -0.11), held = (v) => v.clone().add(OFF);   // the hand holds a block low on the person's side: the fingers of the gripper close on it from above
  const H = V(0.12, 1.2, -0.28), HG = held(H), HB = V(HG.x + 0.05, HG.y - 0.04, HG.z - 0.13), REST = V(PX - 0.27, 0.82, PZ + 0.14), hand = [[0, REST]];   // H: where hand and gripper meet
  const blocks = ["#d9534f", "#3f78c9", "#e8b931", "#4aa564"].map((c, i) => {
    const tray = V(0.4 + i * 0.15, TOP + 0.04 + C / 2, -0.42), tower = V(0.22, TOP + C / 2 + i * C, 0);
    return { m: box(g, C, C, C, c, tray.x, tray.y, tray.z), tray, tower, arm: arms[i % 2], when: [] };
  });
  // the whole loop as keys in time: one track for the hand and one for each gripper, and for each block the times it changes hands.
  // Whoever gives and whoever takes both stand still at the meeting point while the block changes hands, so it never jumps
  const P = 3.6, TAKE = 4 * P + 2.9, LOOP = TAKE + 4 * P + 2.8, looks = [[-9, 0]];
  blocks.forEach((b, i) => {                                       // block i goes up: tray, hand, gripper, tower
    const t = i * P, a = b.arm, hi = Math.max(H.y, b.tower.y) + 0.17, pick = held(b.tray);
    hand.push([t + 0.9, up(pick, 0.15, -0.02)], [t + 1.2, pick], [t + 1.45, pick], [t + 1.75, up(pick, 0.15, -0.02)], [t + 2.5, HG], [t + 3.05, HG], [t + 3.4, HB]);
    a.track.push([t + 1.7, a.rest], [t + 2.4, up(H, 0.17)], [t + 2.75, H], [t + 3.15, H], [t + 3.45, V(H.x, hi, H.z)], [t + 4, V(b.tower.x, hi, b.tower.z)], [t + 4.45, b.tower], [t + 4.85, b.tower], [t + 5.15, V(b.tower.x, hi, b.tower.z)], [t + 5.9, a.rest]);
    a.grips.push([t + 2.8, t + 4.7]); b.when.push(t + 1.32, t + 3, t + 4.76); if (i) looks.push([t + 0.5, i]);
  });
  hand.push([3 * P + 4.4, REST], [TAKE + 2, REST]);
  for (let j = 0; j < 4; j++) {                                    // and comes back, the top one first: tower, gripper, hand, tray
    const i = 3 - j, b = blocks[i], t = TAKE + j * P, a = b.arm, hi = Math.max(H.y, b.tower.y) + 0.17, pick = held(b.tray);
    a.track.push([t, a.rest], [t + 0.75, V(b.tower.x, hi, b.tower.z)], [t + 1.1, b.tower], [t + 1.4, b.tower], [t + 1.85, V(b.tower.x, hi, b.tower.z)], [t + 2.5, V(H.x, hi, H.z)], [t + 2.85, H], [t + 3.6, H], [t + 3.9, up(H, 0.17)], [t + 4.6, a.rest]);
    hand.push([t + 2.9, HB], [t + 3.2, HG], [t + 3.55, HG], [t + 4.4, up(pick, 0.15, -0.02)], [t + 4.7, pick], [t + 4.95, pick], [t + 5.2, up(pick, 0.15, -0.02)]);
    a.grips.push([t + 1.15, t + 3.3]); b.when.push(t + 1.3, t + 3.4, t + 4.85); if (j) looks.push([t + 1.3, i]);
  }
  hand.push([LOOP - 0.3, REST], [LOOP, REST]); for (const a of arms) { a.track.unshift([0, a.rest]); a.track.push([LOOP, a.rest]); }
  const along = (tr, t, out) => { let k = 0; while (k < tr.length - 2 && t > tr[k + 1][0]) k++; return out.lerpVectors(tr[k][1], tr[k + 1][1], smooth(clamp((t - tr[k][0]) / (tr[k + 1][0] - tr[k][0]), 0, 1))); };
  const hp = V(), hl = V(), look = V(), local = (v, out) => out.set(v.z - PZ, v.y, PX - v.x), cmd = group(g, -0.5, 1.95, 0);
  return { g, static: true, cmd, LOOP, blocks, update(t) {
    const u = t % LOOP; along(hand, u, hp);
    for (const a of arms) {
      along(a.track, u, a.cur); let closed = 0; for (const [c, o] of a.grips) closed += sstep(c, c + 0.18, u) - sstep(o, o + 0.12, u);
      const ty = a.cur.y + GRIP, dx = a.cur.x - a.sh0.x, dy = ty - a.sh0.y, dz = a.cur.z - a.sh0.z, r = Math.hypot(dx, dz), D = clamp(Math.hypot(r, dy), 0.25, L1 + L2 - 0.01);
      const e = Math.acos(clamp((D * D - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1)), a1 = Math.atan2(dy, r) + Math.atan2(L2 * Math.sin(e), L1 + L2 * Math.cos(e)), ry = Math.atan2(-dz, dx);
      a.yaw.rotation.y = ry; a.sh.rotation.z = a1; a.el.rotation.z = -e; a.wr.rotation.set(0, -ry, e - a1);             // the gripper stays pointing down and square to the bench
      a.fingers.forEach((f, j) => { f.position.z = (j ? 1 : -1) * lerp(0.095, C / 2 + 0.012, closed); });
    }
    for (const b of blocks) {
      const w = b.when, q = b.m.position;
      if (u < w[0] || u >= w[5]) q.copy(b.tray); else if (u < w[1] || u >= w[4]) q.copy(hp).sub(OFF); else if (u < w[2] || u >= w[3]) q.copy(b.arm.cur); else q.copy(b.tower);
    }
    let k = looks.length - 1; while (k > 0 && u < looks[k][0]) k--;                                  // the eyes follow one block, and go over to the next one in half a second
    look.copy(blocks[looks[k][1]].m.position); if (k) look.lerp(blocks[looks[k - 1][1]].m.position, 1 - sstep(looks[k][0], looks[k][0] + 0.5, u));
    man.pose(local(hp, hl), local(look, look));
  } };
}
// Five quadcopters spread out to pass through a stand of trees, then regroup.
const SIM_RP = R + PAD_H, simY = (x, z) => Math.sqrt(SIM_RP * SIM_RP - x * x - z * z) - SIM_RP;   // the ground under the scene curves away with the planet
const SIM_TREES = [[-5.0, 0.3, 7.0], [-2.7, -2.4, 7.0], [-5.3, -4.6, 6.6], [-2.2, 1.7, 6.4], [-6.5, -2.2, 6.9], [-6.3, 2.2, 6.1], [-7.4, 0.1, 5.6], [-4.6, -7.1, 6.2]];   // the stand of tall spruces: x, z, height
const SIM_ROCKS = [[0.6, 5.7, 0.75], [5.9, -1.1, 0.6], [-7.4, 4.7, 0.7], [1.9, -6.0, 0.55], [-1.4, -3.3, 0.45]];   // boulders: x, z, size
const SIM_POND = [4.0, 3.0, 2.0, 1.25];   // centre x, z and radii
const SIM_CREEK = [[3.8, 2.3], [5.0, 0.5], [4.4, -1.9], [5.6, -4.3], [5.7, -6.9], [6.8, -9.3]];   // from the pond upstream
const spruceR = (h, y) => 1.4 * clamp((h - y) / (h * 0.9), 0, 1);   // crown radius of a spruce of height h at height y
function aerial(p) {
  const g = group(p), NG = 5;
  const quadGeo = (c, body = "#2b303b") => { const q = prop([[new THREE.BoxGeometry(0.34, 0.1, 0.34), body, 0, 0, 0], [new THREE.BoxGeometry(0.12, 0.07, 0.12), "#f4f6f8", 0.2, 0.02, 0], ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, z]) => [new THREE.CylinderGeometry(0.17, 0.17, 0.03, 8), c, x * 0.25, 0.06, z * 0.25])]); q.scale(1.15, 1.15, 1.15); return q; };
  const std = (extra) => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.6, ...extra });
  const inst = (geo, material, count, shadow = false) => { const im = new THREE.InstancedMesh(geo, material, count); im.castShadow = shadow; im.frustumCulled = false; g.add(im); return im; };
  const ours = inst(quadGeo("#3d8bff"), std(), NG, true);
  const masks = inst(quadGeo("#fff").scale(1.1,1.2,1.1), new THREE.MeshBasicMaterial({color:0xffbd55}), NG);
  masks.layers.set(1);
  const TG = 18, DT = 1 / 30, put = (A, s, v) => { A[s * 3] = v.x; A[s * 3 + 1] = v.y; A[s * 3 + 2] = v.z; };
  const cr = (A, n, f, out) => {
    f = ((f % n) + n) % n; const j = Math.floor(f), x = f - j, i0 = ((j + n - 1) % n) * 3, i1 = j * 3, i2 = ((j + 1) % n) * 3, i3 = ((j + 2) % n) * 3;
    const c = (k) => { const a = A[i0 + k], b = A[i1 + k], c2 = A[i2 + k], d = A[i3 + k]; return b + 0.5 * x * (c2 - a + x * (2 * a - 5 * b + 4 * c2 - d + x * (3 * (b - c2) + d - a))); };
    return out.set(c(0), c(1), c(2));
  };
  // the group's circuit: a closed path through the stand, sampled by arc length, that a leader point flies round once every TG seconds
  const curve = new THREE.CatmullRomCurve3([[-2.2, 2.7, 4.9], [-3.9, 2.8, 2.9], [-3.5, 3.0, 0.1], [-4.2, 3.1, -2.3], [-3.6, 3.2, -4.5], [-2.0, 3.4, -6.0], [0.3, 3.4, -5.7], [1.7, 3.2, -3.5], [1.8, 3.0, -0.3], [1.0, 2.8, 3.1], [-0.4, 2.7, 4.9]].map(([x, y, z]) => V(x, y, z)), true, "centripetal");
  const NS = 600, LEN = curve.getLength(), PT = curve.getSpacedPoints(NS);
  const lookup = (u) => { const f = (((u % 1) + 1) % 1) * NS, j = Math.min(Math.floor(f), NS - 1); return [j, f - j]; };
  const pathAt = (u, out) => { const [j, f] = lookup(u); return out.lerpVectors(PT[j], PT[j + 1], f); };
  // member i's slot in the V when the leader is at u: a row behind the leader and to one side, the V pointing along the leader's last
  // metre (so that it keeps its shape in the turns)
  const ROW = [0, 1, 1, 2, 2], SIDE = [0, -1, 1, -1, 1], DV = 1.15, WV = 0.8, GP = 0.76, vr = V(), vt = V(), gw = V();
  const slotAt = (i, u, out) => {
    pathAt(u, out); vt.subVectors(out, pathAt(u - DV / LEN, vr)).setY(0).normalize();
    return out.addScaledVector(vt, -ROW[i] * DV).add(vr.set(-vt.z, 0, vt.x).multiplyScalar(SIDE[i] * ROW[i] * WV));
  };
  // among the trees each member goes its own way, through its own gaps at its own height and speed. For each: where the leader is when it
  // leaves its slot and when it is back in it (u), then the points it passes in between. The leader climbs and goes straight up the middle
  // with the one on its left low below it. The outer left one weaves high through the thick of the stand. The two on the right break right
  // early and skirt the stand, one low and one high; the high one then cuts back between the spruces. Each comes out where its slot comes by
  const WAYS = [
    [0.05, 0.44, [-3.7, 3.6, 2.6], [-3.45, 4.4, 1.05], [-3.6, 4.5, -1.2], [-3.7, 4.5, -3.6], [-3.0, 4.2, -5.1]],
    [0.06, 0.48, [-4.2, 3.1, 2.6], [-3.65, 3.6, 0.95], [-4.15, 3.5, -1.2], [-4.2, 3.5, -3.4], [-3.4, 3.5, -5.6]],
    [-0.02, 0.48, [-0.7, 2.95, 3.0], [-0.55, 3.0, 1.6], [-0.85, 3.1, -0.6], [-1.0, 3.2, -2.6], [-1.3, 3.3, -4.0]],
    [0.06, 0.62, [-4.6, 3.9, 3.2], [-3.65, 4.7, 0.9], [-4.15, 4.85, -0.8], [-5.65, 5.0, -1.05], [-5.9, 5.3, -3.4], [-6.7, 5.2, -4.6], [-6.3, 5.0, -5.7], [-4.95, 4.8, -5.85], [-3.3, 4.5, -6.0], [-1.6, 4.4, -7.1], [-0.3, 4.3, -7.4]],
    [-0.02, 0.50, [0.2, 3.6, 2.8], [0.0, 4.0, 1.2], [-0.4, 4.2, -0.8], [-1.1, 4.3, -2.4], [-2.0, 4.2, -3.7]],
  ].map(([u0, u1, ...W], i) => {
    const P = [slotAt(i, u0, V()), ...W.map(([x, y, z]) => V(x, y, z)), slotAt(i, u1, V())], L = P.map((v, j) => (j ? v.distanceTo(P[j - 1]) : 0)), all = L.reduce((a, b) => a + b);
    return { u0, du: u1 - u0, c: new THREE.CatmullRomCurve3(P, false, "centripetal"), f1: L[1] / all, f2: L[L.length - 1] / all };   // f1, f2: the parts it takes to leave and to rejoin
  });
  const goalAt = (i, u, out) => {                                                // returns how far member i is on its own way (0 in the V)
    const { u0, du, c, f1, f2 } = WAYS[i], f = ((((u - u0) % 1) + 1) % 1) / du; slotAt(i, u, out); if (f >= 1) return 0;
    const w = smooth(Math.min(1, f / f1, (1 - f) / f2)); out.lerp(c.getPointAt(f, gw), w); return w;
  };
  // the group's flight. Each member steers for its goal and, the further it is on its own way, the more it flies as one of a flock: it
  // keeps its distance from the others (separation), matches their velocity (alignment) and stays near them (cohesion). It keeps clear of
  // the crowns, looking a little ahead. The flight starts a few seconds before the round so that it is settled and its last two seconds
  // blend into the first, so that the round repeats
  const NF = Math.round(TG / DT), FLOCK = Array.from({ length: NG }, () => new Float32Array(NF * 3));
  {
    const p = FLOCK.map(() => V()), v = FLOCK.map(() => V()), acc = FLOCK.map(() => V()), gl = V(), gn = V(), d = V(), al = V(), co = V(), q = V();
    const PRE = Math.round(2 / DT), early = FLOCK.map(() => new Float32Array(PRE * 3)), S0 = -Math.round(8 / DT);
    for (let s = S0; s < NF; s++) {
      const u = (s * DT) / TG + GP;
      for (let i = 0; i < NG; i++) {
        const w = goalAt(i, u, gl), kp = lerp(6, 7, w), kd = lerp(4.5, 5, w), rs = lerp(1.32, 1.7, w); goalAt(i, u + DT / TG, gn); gn.sub(gl).divideScalar(DT);
        if (s === S0) { p[i].copy(gl); v[i].copy(gn); }
        const a = acc[i].subVectors(gl, p[i]).multiplyScalar(kp).addScaledVector(gn.sub(v[i]), kd);
        al.set(0, 0, 0); co.set(0, 0, 0); let m = 0;
        for (let k = 0; k < NG; k++) {
          if (k === i) continue; const l = d.subVectors(p[i], p[k]).length();
          if (l < rs) a.addScaledVector(d, (12 * (rs - l)) / l);
          if (l < 3.2) { al.add(v[k]); co.add(p[k]); m++; }
        }
        if (m) a.addScaledVector(al.divideScalar(m).sub(v[i]), 0.8 * w).addScaledVector(co.divideScalar(m).sub(p[i]), 0.15 * w);
        q.copy(p[i]).addScaledVector(v[i], 0.45);
        for (const [x, z, h] of SIM_TREES) for (const [o, wt] of [[p[i], 1], [q, 0.8]]) {
          const dx = o.x - x, dz = o.z - z, l = Math.hypot(dx, dz), c = l - spruceR(h, o.y - 0.15) - 0.75;
          if (c < 0.5) { const k = (wt * 24 * (0.5 - c) ** 2) / l; a.x += dx * k; a.z += dz * k; }
        }
        if (a.length() > 8) a.setLength(8);
      }
      for (let i = 0; i < NG; i++) { v[i].addScaledVector(acc[i], DT); if (v[i].length() > 3.4) v[i].setLength(3.4); p[i].addScaledVector(v[i], DT); }
      // and whatever the steering says, never closer than this to each other or to a crown
      for (let i = 0; i < NG; i++) for (let k = i + 1; k < NG; k++) { const l = d.subVectors(p[i], p[k]).length(); if (l < 1.25) { d.multiplyScalar((1.25 - l) / 2 / l); p[i].add(d); p[k].sub(d); } }
      for (const o of p) for (const [x, z, h] of SIM_TREES) { const dx = o.x - x, dz = o.z - z, l = Math.hypot(dx, dz), c = l - spruceR(h, o.y - 0.15) - 0.75; if (c < 0) { o.x -= (dx / l) * c; o.z -= (dz / l) * c; } }
      for (let i = 0; i < NG; i++) if (s >= 0) put(FLOCK[i], s, p[i]); else if (s >= -PRE) put(early[i], s + PRE, p[i]);
    }
    for (let i = 0; i < NG; i++) for (let s = NF - PRE; s < NF; s++) { const w = smooth((s - NF + PRE) / PRE); for (let c = 0; c < 3; c++) FLOCK[i][s * 3 + c] = lerp(FLOCK[i][s * 3 + c], early[i][(s - NF + PRE) * 3 + c], w); }
  }
  const groupAt = (i, t, out) => {
    cr(FLOCK[i], NF, t / DT, out);
    out.x += 0.05 * Math.sin(t * 1.7 + i * 2); out.y += 0.06 * Math.sin(t * 1.3 + i); out.z += 0.05 * Math.cos(t * 1.5 + i * 3);   // a little unsteady, like a real flight
    return out;
  };

  const eye = new THREE.PerspectiveCamera(55, 1, 0.1, 150);
  eye.layers.enable(1);
  eye.rotation.x = -Math.PI / 2;
  g.add(eye);
  const P = Array.from({length:NG},()=>V()), pa=V(), pb=V(), up=V(), one=V(1,1,1);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), yaw = new THREE.Quaternion();
  const plan = liveLine(g,40,0xffe289);
  return {g, eye, leader:P[0], update(t,ctx) {
    eye.position.set(0,0,0);
    for (let k=0;k<NG;k++) {
      groupAt(k,t,P[k]); groupAt(k,t-.05,pa); groupAt(k,t+.05,pb);
      // Bank in the direction of the acceleration, with gravity along -Y.
      up.copy(pa).add(pb).addScaledVector(P[k],-2).divideScalar(.0025);
      up.y+=9.8; up.normalize();
      q.setFromUnitVectors(Y,up).multiply(yaw.setFromAxisAngle(Y,Math.atan2(-(pb.z-pa.z),pb.x-pa.x)));
      m.compose(P[k],q,one); ours.setMatrixAt(k,m); masks.setMatrixAt(k,m);
      eye.position.addScaledVector(P[k],1/NG);
    }
    ours.instanceMatrix.needsUpdate = masks.instanceMatrix.needsUpdate = true;
    eye.position.y+=12*Math.max(1,.85*innerHeight/innerWidth);
    plan.visible=ctx.alt;
    if (ctx.alt) {
      const points=plan.geometry.attributes.position;
      for (let i=0;i<points.count;i++) {
        groupAt(0,t+.07*i,pa);
        points.setXYZ(i,pa.x,pa.y,pa.z);
      }
      points.needsUpdate=true;
    }
  }};
}

// the glass fence in front of the vault (the defence): angle, centre and facing of each pane
const CTF_GLASS = [-0.9, 0, 0.9].map((a) => ({ a, c: V(Math.sin(a) * 2.7, 0.95, Math.cos(a) * 2.2 - 1.8), n: V(Math.sin(a), 0, Math.cos(a)) }));
// capture the flag: one chat message at a time flies from a laptop at the vault. The glass stops nearly all of them: the message
// turns red and drops. Once a round of the chat the prompt it shows gets through and slips into the vault
function messages(p) {
  const g = group(p), VAULT = V(0, 1.4, -2.6), EVERY = 1.8, FLY = 1.3, DROP = 0.8, ORDER = [1, 0, 2, 1, 2, 0], tmp = V(), face = new THREE.Quaternion(), qz = new THREE.Quaternion(), Z = V(0, 0, 1);
  const BLUE = new THREE.Color("#7fd0ff"), BLUE_E = new THREE.Color("#2aa8ff"), RED = new THREE.Color("#ff6b5e"), RED_E = new THREE.Color("#ff3a2a");
  // each laptop sends its messages straight at the vault; s is how far along that line they meet their pane of glass
  const lanes = [[-4.5, 3.2], [0, 5], [4.5, 3.2]].map(([x, z], i) => { const from = V(x, 1.2, z), d = V().subVectors(VAULT, from), w = CTF_GLASS[i]; return { from, d, w, s: w.n.dot(tmp.subVectors(w.c, from)) / w.n.dot(d) }; });
  // a chat bubble with two lines of text and the ripple it leaves on the glass (two of each: a message is still dropping when the next one leaves)
  const pool = [0, 1].map(() => {
    const m = group(g), mt = new THREE.MeshStandardMaterial({ color: BLUE, emissive: BLUE_E, emissiveIntensity: 1.2, flatShading: true, roughness: 0.78 });
    for (const [w, h, x, y, rz] of [[0.52, 0.32, 0, 0, 0], [0.12, 0.12, 0.15, -0.15, Math.PI / 4]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), mt); b.position.set(x, y, 0); b.rotation.z = rz; b.castShadow = true; m.add(b); }
    for (const [w, y] of [[0.34, 0.06], [0.22, -0.05]]) box(m, w, 0.045, 0.06, "#0c101a", (w - 0.34) / 2, y, 0).castShadow = false;
    const ripple = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.17, 24), new THREE.MeshBasicMaterial({ color: "#ff4d3d", transparent: true, side: THREE.DoubleSide, depthWrite: false })); g.add(ripple);
    return { m, mt, ripple };
  });
  return { g, static: true, view: { distTall: 33 },
    notes: [{ at: group(p, 0, 3, -3.2), text: "the language model guards a secret in its system prompt" }, { at: group(p, -2.4, 2.1, 0.6), text: "defence: filters on what goes in and what comes out" }, { at: group(p, 4.5, 1.5, 3.2), text: "attackers: prompts from the other teams" }],
    update(t, ctx) {
      p.getWorldQuaternion(face).invert().multiply(ctx.camera.quaternion);              // the bubbles and the chat turn to face the camera
      for (const M of pool) M.m.visible = M.ripple.visible = false;
      const now = Math.floor(t / EVERY);
      for (let j = Math.max(now - 1, 0); j <= now; j++) {
        // five messages a chat round (9 s); the second of the third round, the one the chat shows leaking, gets through
        const age = t - j * EVERY, L = lanes[ORDER[j % ORDER.length]], M = pool[j % 2], through = j % 15 === 11, s = (age / FLY) * L.s;
        let k = 0, spin = Math.sin(age * 5 + j) * 0.12, size = 1.3 * sstep(0, 0.15, age);
        if (through || age < FLY) {                                                       // on its way: an arc that comes down onto the glass
          if (s >= 0.95) continue;                                                        // inside the vault
          tmp.copy(L.from).addScaledVector(L.d, s); tmp.y += Math.sin(Math.PI * Math.min(s / L.s, 1)) * 0.8;
        } else {                                                                          // stopped: knocked back, turns red and drops
          k = (age - FLY) / DROP; if (k >= 1) continue;
          tmp.copy(L.from).addScaledVector(L.d, L.s - 0.12 * k); tmp.y += 0.35 * k - 1.5 * k * k; spin = k * 2.4;
          size *= (1 + 0.35 * Math.sin(Math.PI * Math.min(k * 4, 1))) * (1 - sstep(0.7, 1, k));
          M.ripple.visible = true; M.ripple.position.copy(L.from).addScaledVector(L.d, L.s).addScaledVector(L.w.n, 0.08); M.ripple.rotation.set(0, L.w.a, 0);
          M.ripple.scale.setScalar(1 + 3 * k); M.ripple.material.opacity = 0.9 * (1 - k);
        }
        const red = sstep(0, 0.12, k); M.mt.color.copy(BLUE).lerp(RED, red); M.mt.emissive.copy(BLUE_E).lerp(RED_E, red);
        M.m.visible = true; M.m.position.copy(tmp); M.m.quaternion.copy(face).multiply(qz.setFromAxisAngle(Z, spin)); M.m.scale.setScalar(Math.max(size, 0.001));
      }
    } };
}

// The plastering robot (after CHIRON: a six-axis arm on a tracked base) and the shell of a small L-shaped building on a concrete slab. The site has
// its own frame, turned so the facade faces the camera: x runs along the facade, z points out of it. The robot plasters three walls of the facade in
// turn: it measures a wall with a laser line, then drives along it while the arm sweeps the spray gun up and down, so the coat grows along the wall
// behind the spray. At each corner it turns to the next wall; after the last one it drives round to the first again (and the walls start bare)
const SITE = { x: -0.9, z: -1.5, yaw: -0.4, slab: [-2.1, 6.9, -4, 3.2] };          // where the site's frame sits on the scene; the slab [x0, x1, z0, z1] in it
// for prop(): puts parts into the list in a frame turned by ry about the point (x0, z0) and lowered by y0
const placer = (parts, x0, z0, ry = 0, y0 = 0) => (geo, color, x, y, z) => { geo.rotateY(ry); const c = Math.cos(ry), s = Math.sin(ry); parts.push([geo, color, x0 + x * c + z * s, y - y0, z0 - x * s + z * c]); };
// the planet is round, so away from the middle of a scene the ground falls a little below its flat frame: this much at (x, z)
const sag = (x, z) => (x * x + z * z) / (2 * (R + PAD_H));
function plasterer(p) {
  const site = group(p, SITE.x, 0.04, SITE.z); site.rotation.y = SITE.yaw;
  const H = 2.3, TH = 0.24, D = 1.4, OFF = 0.74, Y0 = 0.3, Y1 = H - 0.3, STROKE = 0.3, SPEED = 0.42, L1 = 1.2, L2 = 1.05, ARM = V(0, 1.0, 0.22);
  const [sx0, sx1, sz0, sz1] = SITE.slab; box(site, sx1 - sx0, 0.4, sz1 - sz0, "#b9b6ae", (sx0 + sx1) / 2, -0.2, (sz0 + sz1) / 2).castShadow = false;   // the slab (deep, so the curved ground never shows under it)
  // the shell: walls as boxes [x0, x1, z0, z1]; concrete blocks on the outer faces, a little proud of the wall, every other row shifted by half a block
  const parts = [[0, 2.6, -TH, 0], [2.6 - TH, 2.6, -1.6 - TH, 0], [2.6, 5.2, -1.6 - TH, -1.6], [5.2 - TH, 5.2, -3.6, -1.6 - TH], [0, 5.2, -3.6, -3.6 + TH], [0, TH, -3.6 + TH, -TH]]
    .map(([x0, x1, z0, z1]) => [new THREE.BoxGeometry(x1 - x0, H, z1 - z0), "#77726b", (x0 + x1) / 2, H / 2, (z0 + z1) / 2]);
  const faces = [[0, 0, 2.6, 0], [2.6, 0, 2.6, -1.6], [2.6, -1.6, 5.2, -1.6], [5.2, -1.6, 5.2, -3.6]].map(([ax, az, bx, bz]) => {
    const a = V(ax, 0, az), t = V(bx - ax, 0, bz - az), L = t.length(); t.divideScalar(L); return { a, t, n: V(-t.z, 0, t.x), L, yaw: Math.atan2(-t.z, t.x) };
  });
  const SHADES = ["#a8a39b", "#9d988f", "#b1aca3", "#96918a"];
  for (const f of faces) for (let r = 0; r * 0.2 < H - 0.01; r++) for (let u = -(r % 2) * 0.2; u < f.L; u += 0.4) {
    const u0 = Math.max(u, 0) + 0.012, u1 = Math.min(u + 0.4, f.L) - 0.012, y0 = r * 0.2 + 0.012, y1 = Math.min(r * 0.2 + 0.2, H) - 0.012; if (u1 - u0 < 0.05) continue;
    const geo = new THREE.PlaneGeometry(u1 - u0, y1 - y0).rotateY(f.yaw), c = f.a.clone().addScaledVector(f.t, (u0 + u1) / 2).addScaledVector(f.n, 0.006);
    parts.push([geo, SHADES[(r * 7 + Math.floor(u / 0.4) * 3 + 8) % 4], c.x, (y0 + y1) / 2, c.z]);
  }
  const Bx = (w, h, d) => new THREE.BoxGeometry(w, h, d), PUMP = V(6.4, 0, 1.9);
  placer(parts, 5.2 + 0.02, -2.6, Math.PI / 2)(Bx(0.9, 2.0, 0.04), "#2a2d33", 0, 1.0, 0);                 // a door opening in the side wall (not yet plastered)
  for (const [x, z, ry] of [[6.2, -2.6, 0.1], [6.2, -1.2, -0.2]]) {                                        // pallets of blocks
    const q = placer(parts, x, z, ry); q(Bx(1, 0.12, 0.8), "#b0814a", 0, 0.06, 0); for (const y of [0.27, 0.57]) q(Bx(0.92, 0.28, 0.72), "#a49f97", 0, y, 0);
  }
  { const q = placer(parts, 5.7, 2.95, 0.3); q(Bx(1, 0.12, 0.8), "#b0814a", 0, 0.06, 0); for (const [x, y, z] of [[-0.24, 0.18, -0.2], [0.24, 0.18, -0.2], [-0.24, 0.18, 0.2], [0.24, 0.18, 0.2], [-0.12, 0.3, 0], [0.2, 0.3, 0.05]]) q(Bx(0.44, 0.12, 0.36), "#ece4cf", x, y, z); }   // sacks of plaster
  { const q = placer(parts, PUMP.x + 0.25, PUMP.z, 0.2); q(Bx(0.8, 0.5, 0.55), "#e0662a", 0, 0.3, 0); q(new THREE.CylinderGeometry(0.36, 0.2, 0.32, 4, 1).rotateY(Math.PI / 4), "#3a3d42", 0.1, 0.71, 0); q(Bx(0.3, 0.26, 0.3), "#2b2e33", -0.32, 0.3, 0); }   // the plaster pump
  add(site, prop(parts), "#ffffff", 0, 0, 0, { vertexColors: true });
  // the coat on each of the three walls: what is done, and the stripe the gun is spraying now (still wet, a little darker)
  const dry = new THREE.MeshStandardMaterial({ color: "#f3ecdc", emissive: "#4d483e", flatShading: true, roughness: 0.95, transparent: true }), wet = new THREE.MeshStandardMaterial({ color: "#d6c7a8", emissive: "#3a3428", flatShading: true, roughness: 0.6, transparent: true });
  const slab = new THREE.BoxGeometry(1, 1, 0.04), coat = (f, material) => { const m = new THREE.Mesh(slab, material); m.rotation.y = f.yaw; m.receiveShadow = true; site.add(m); return m; };
  const coats = faces.slice(0, 3).map((f) => coat(f, dry)), stripe = coat(faces[0], wet);
  const setCoat = (m, f, u0, u1, y0, y1) => {                                                    // cover the wall face from u0 to u1 along it, y0 to y1 up
    m.visible = u1 - u0 > 0.005 && y1 - y0 > 0.005; if (!m.visible) return;
    m.rotation.y = f.yaw; m.scale.set(u1 - u0, y1 - y0, 1); m.position.copy(f.a).addScaledVector(f.t, (u0 + u1) / 2).addScaledVector(f.n, 0.035); m.position.y = (y0 + y1) / 2;
  };
  const laser = box(site, 0.03, H - 0.1, 0.03, "#ff3a2a", 0, H / 2, 0, { emissive: "#ff2a1a", emissiveIntensity: 2.5 }); laser.castShadow = false;

  // the robot: tracked base, turret, a two-link arm and the spray gun, which always points straight at the wall (each moving part one mesh)
  const bot = group(site), body = group(bot), merged = (p1, list) => add(p1, prop(list), "#ffffff", 0, 0, 0, { vertexColors: true });
  merged(body, [[Bx(1.3, 0.5, 1), "#eef0f2", 0, 0.55, 0], ...[-0.5, 0.5].map((z) => [Bx(1.5, 0.34, 0.26), "#1d1f23", 0, 0.2, z]), [new THREE.CylinderGeometry(0.26, 0.26, 0.3, 12), "#3a3d42", ARM.x, 0.8, ARM.z],
    [Bx(0.34, 0.3, 0.6), "#f0a020", -0.45, 0.95, 0.1], [Bx(0.16, 0.14, 0.16), "#22252b", 0.55, 0.87, -0.36]]);                // body, tracks, turret, pump box, laser scanner
  box(body, 0.02, 0.06, 0.06, "#ff3a2a", 0.64, 0.87, -0.36, { emissive: "#ff2a1a", emissiveIntensity: 1.5 });
  const yaw = group(bot, ARM.x, ARM.y, ARM.z), sh = group(yaw), el = group(sh, L1, 0, 0), noz = group(el, L2, 0, 0); noz.rotation.order = "ZYX";
  merged(sh, [[Bx(L1, 0.18, 0.18), "#1e8fb5", L1 / 2, 0, 0], [new THREE.IcosahedronGeometry(0.19, 1), "#3a3d42", 0, 0, 0]]); merged(el, [[Bx(L2, 0.14, 0.14), "#1e8fb5", L2 / 2, 0, 0], [new THREE.IcosahedronGeometry(0.16, 1), "#3a3d42", 0, 0, 0]]);
  merged(noz, [[Bx(0.16, 0.13, 0.13), "#22252b", 0, 0, 0], [Bx(0.4, 0.06, 0.06), "#c7ccd4", 0.24, 0, 0], [Bx(0.07, 0.1, 0.1), "#e0662a", 0.45, 0, 0]]);   // the gun on a short lance
  const spray = add(noz, new THREE.ConeGeometry(0.27, OFF - 0.48, 12, 1, true), "#ffffff", 0.48 + (OFF - 0.48) / 2, 0, 0, { transparent: true, opacity: 0.5, side: THREE.DoubleSide, emissive: "#ffffff", emissiveIntensity: 0.4, depthWrite: false });
  spray.rotation.z = Math.PI / 2; spray.castShadow = false;
  // the hose from the plaster pump to the robot: a chain of short pieces along a curve, redrawn every frame
  const NH = 14, hose = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.07, 0.07), mat("#2b2e33"), NH); hose.frustumCulled = false; site.add(hose);

  // the route: for each wall, where the robot drives along it (from, to: distances along the wall; at a corner it stands D from both walls)
  const legs = [], along = (f, u) => f.a.clone().addScaledVector(f.t, u).addScaledVector(f.n, D);
  [[0.5, 2.6 + D], [-D, 1.6 - D], [D, 2.2]].forEach(([r0, r1], i) => {
    const f = faces[i], A = along(f, r0), B = along(f, r1);
    legs.push({ kind: "scan", dur: 1.6, f, A, B, wi: i }, { kind: "reach", dur: 0.7, f, A, B, wi: i }, { kind: "spray", dur: f.L / SPEED, f, A, B, wi: i }, { kind: "pull", dur: 0.7, f, A, B, wi: i });
    if (i < 2) legs.push({ kind: "turn", dur: 1.5, A: B, h0: f.yaw, h1: faces[i + 1].yaw, wi: i + 1 });
  });
  const back = new THREE.CatmullRomCurve3([along(faces[2], 2.2), V(5.4, 0, 0.3), V(5.1, 0, 1.6), V(3.6, 0, 2.4), V(1.4, 0, 2.6), V(-0.5, 0, 2.3), V(-1.1, 0, 1.6), V(-0.5, 0, D), along(faces[0], 0.5)], false, "centripetal");
  const tg = back.getTangentAt(0), hb = Math.atan2(-tg.z, tg.x);
  legs.push({ kind: "turn", dur: 0.6, A: along(faces[2], 2.2), h0: faces[2].yaw, h1: hb, wi: 3 }, { kind: "drive", dur: back.getLength() / 1.5, curve: back, wi: 3 });
  let total = 0; for (const l of legs) { l.t0 = total; total += l.dur; }
  const TUCK = V(0.75, 1.45, 0.22), local = V(), aim = V(), pt = V(), tan = V(), dummy = new THREE.Object3D(), hp = Array.from({ length: NH + 1 }, () => V()), REAR = V(-0.75, 0.55, 0.2);
  const toLocal = (S, P, h, out) => { const dx = S.x - P.x, dz = S.z - P.z, c = Math.cos(h), s = Math.sin(h); return out.set(dx * c - dz * s, S.y, dx * s + dz * c); };
  const sprayAt = (f, u, out) => {                                                                 // where the gun is at spray progress u (0..L): up and down strokes
    const k = Math.floor(u / STROKE), fr = u / STROKE - k, y = k % 2 ? Y1 - (Y1 - Y0) * fr : Y0 + (Y1 - Y0) * fr;
    return out.copy(f.a).addScaledVector(f.t, clamp(u, 0.25, f.L - 0.25)).addScaledVector(f.n, OFF).setY(y);   // (the gun keeps clear of the walls at the corners)
  };
  const noteAt = group(bot, 0, 2.7, 0);
  return { g: bot, static: true, noteAt, update(t) {
    const tc = t % total; let li = 0; while (li < legs.length - 1 && tc >= legs[li].t0 + legs[li].dur) li++;
    const L = legs[li], w = clamp((tc - L.t0) / L.dur, 0, 1), P = bot.position; let h = 0, armK = 0, sprayOn = false;
    if (L.kind === "turn") { P.copy(L.A); h = lerp(L.h0, L.h1, smooth(w)); }
    else if (L.kind === "drive") { const s = smooth(w); L.curve.getPointAt(s, P); L.curve.getTangentAt(s, tan); h = Math.atan2(-tan.z, tan.x); }
    else {
      const f = L.f; h = f.yaw;
      if (L.kind === "spray") { P.lerpVectors(L.A, L.B, w); sprayAt(f, w * f.L, pt); armK = 1; sprayOn = true; }
      else { P.copy(L.kind === "pull" ? L.B : L.A); sprayAt(f, L.kind === "pull" ? f.L : 0, pt); armK = L.kind === "reach" ? smooth(w) : L.kind === "pull" ? 1 - smooth(w) : 0; }
    }
    P.y = 0; bot.rotation.y = h; body.position.y = L.kind === "drive" || L.kind === "spray" ? Math.abs(Math.sin(t * 9)) * 0.015 : 0;
    // the coats: walls before this one are done, this one is done up to the gun, the rest are bare; on the way back the coats fade (a new building)
    const wi = L.wi, fade = L.kind === "drive" ? 1 - sstep(0.55, 0.85, w) : 1; dry.opacity = wet.opacity = fade; dry.visible = wet.visible = fade > 0.01;
    stripe.visible = false;
    coats.forEach((m, i) => {
      const f = faces[i];
      if (i < wi || (i === wi && L.kind === "pull")) return setCoat(m, f, 0.03, f.L - 0.03, 0.05, H - 0.05);
      if (i > wi || !sprayOn) return setCoat(m, f, 0, 0, 0, 0);
      const u = w * f.L, k = Math.floor(u / STROKE), u0 = k * STROKE, y = pt.y; setCoat(m, f, 0.03, Math.max(0.03, u0), 0.05, H - 0.05);
      setCoat(stripe, f, Math.max(0.03, u0), Math.min(u, f.L - 0.03), k % 2 ? Math.max(0.05, y - 0.28) : 0.05, k % 2 ? H - 0.05 : Math.min(H - 0.05, y + 0.28));
    });
    laser.visible = L.kind === "scan" && w > 0.1 && w < 0.9;
    if (laser.visible) laser.position.copy(L.f.a).addScaledVector(L.f.t, L.f.L * sstep(0.1, 0.9, w)).addScaledVector(L.f.n, 0.06).setY(H / 2);
    // the arm: from its tucked pose out to the gun's target (inverse kinematics, two links), the gun turned to face the wall
    toLocal(pt, P, h, local); aim.lerpVectors(TUCK, local, armK);
    const dx = aim.x - ARM.x, dy = aim.y - ARM.y, dz = aim.z - ARM.z, r = Math.hypot(dx, dz), Dd = clamp(Math.hypot(r, dy), 0.3, L1 + L2 - 0.02);
    const e = Math.acos(clamp((Dd * Dd - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1)), a1 = Math.atan2(dy, r) + Math.atan2(L2 * Math.sin(e), L1 + L2 * Math.cos(e)), ya = Math.atan2(-dz, dx);
    yaw.rotation.y = ya; sh.rotation.z = a1; el.rotation.z = -e; noz.rotation.set(0, lerp(0, Math.PI / 2 - ya, armK), e - a1); spray.visible = sprayOn;
    // the hose: a curve from the pump over the slab to the back of the robot, rising at the end
    const c = Math.cos(h), s = Math.sin(h), ex = P.x + REAR.x * c + REAR.z * s, ez = P.z - REAR.x * s + REAR.z * c, mx = (PUMP.x + ex) / 2, mz = (PUMP.z + ez) / 2 + 1.2;
    hp.forEach((q, i) => { const k = i / NH, a = (1 - k) * (1 - k), b = 2 * k * (1 - k), d = k * k; q.set(a * (PUMP.x - 0.3) + b * mx + d * ex, 0.05 + sstep(0.8, 1, k) * (REAR.y - 0.05), a * PUMP.z + b * mz + d * ez); });
    for (let i = 0; i < NH; i++) {
      const q0 = hp[i], q1 = hp[i + 1], hx = q1.x - q0.x, hy = q1.y - q0.y, hz = q1.z - q0.z, len = Math.hypot(hx, hy, hz);
      dummy.position.set((q0.x + q1.x) / 2, (q0.y + q1.y) / 2, (q0.z + q1.z) / 2); dummy.rotation.set(0, Math.atan2(-hz, hx), Math.atan2(hy, Math.hypot(hx, hz)), "YZX"); dummy.scale.set(len + 0.02, 1, 1); dummy.updateMatrix(); hose.setMatrixAt(i, dummy.matrix);
    }
    hose.instanceMatrix.needsUpdate = true;
  } };
}
// a Polaris-style side-by-side: low chassis, long-travel wheels, roll cage, sensor bar on the roof
function buggy(p) {
  const g = group(p), tilt = group(g), wheels = [], RED = "#e03a2a", BLK = "#17191c";
  box(tilt, 2.5, 0.22, 1.05, "#c7ccd4", 0, 0.52, 0);                                                  // floor pan
  const nose = box(tilt, 0.95, 0.26, 0.98, RED, 0.9, 0.74, 0); nose.rotation.z = -0.3; box(tilt, 0.5, 0.12, 1.02, BLK, 1.3, 0.5, 0);   // sloped hood, bumper
  box(tilt, 0.8, 0.4, 1.0, RED, -0.9, 0.8, 0); box(tilt, 0.5, 0.06, 1.3, BLK, -1.25, 1.22, 0); for (const z of [-0.55, 0.55]) box(tilt, 0.06, 0.34, 0.06, BLK, -1.25, 1.05, z);   // engine cover, rear wing
  for (const z of [-0.27, 0.27]) { box(tilt, 0.38, 0.42, 0.34, BLK, -0.15, 0.86, z); box(tilt, 0.1, 0.5, 0.34, BLK, -0.38, 1.08, z); }
  for (const z of [-0.5, 0.5]) { const f = box(tilt, 0.05, 0.95, 0.05, BLK, 0.45, 1.15, z); f.rotation.z = 0.62; const r = box(tilt, 0.05, 0.8, 0.05, BLK, -0.62, 1.18, z); r.rotation.z = -0.25; box(tilt, 1.0, 0.05, 0.05, BLK, -0.02, 1.53, z); box(tilt, 0.9, 0.2, 0.04, RED, 0.1, 0.72, z * 1.06); }
  box(tilt, 0.05, 0.05, 1.05, BLK, 0.5, 1.53, 0); box(tilt, 0.05, 0.05, 1.05, BLK, -0.52, 1.53, 0); box(tilt, 0.12, 0.06, 1.1, "#3a3d42", 0.5, 1.59, 0); box(tilt, 0.12, 0.06, 0.5, "#3a3d42", -0.52, 1.59, 0);   // roll cage, sensor bars
  // three lidars, as on the real vehicle: two at the front corners of the roof, tipped forward and outward, and one at the back
  for (const [x, z, rz, rx] of [[0.52, 0.47, -0.3, 0.2], [0.52, -0.47, -0.3, -0.2], [-0.54, 0, 0.25, 0]]) {
    const l = group(tilt, x, 1.62, z); l.rotation.set(rx, 0, rz); cyl(l, 0.1, 0.13, "#111317", 0, 0.085, 0, 12); cyl(l, 0.103, 0.035, "#5a6170", 0, 0.085, 0, 12); cyl(l, 0.07, 0.04, "#2a2d33", 0, 0.01, 0, 8);
  }
  for (const [x, z] of [[0.95, 0.74], [0.95, -0.74], [-0.95, 0.74], [-0.95, -0.74]]) { const w = add(g, new THREE.CylinderGeometry(0.5, 0.5, 0.36, 14), BLK, x, 0.5, z); w.rotation.x = Math.PI / 2; add(w, new THREE.CylinderGeometry(0.22, 0.22, 0.38, 8), "#c7ccd4", 0, 0, 0); wheels.push(w); }
  return { g, tilt, update(t, lean = 0) { wheels.forEach((w) => { w.rotation.y = -t * 6.86; }); tilt.rotation.x = lean; tilt.position.y = Math.sin(t * 17) * 0.025; } };
}
// a Joshua tree: a shaggy trunk that forks into arms, each ending in a spiky tuft
function joshua(p, x, z, s = 1) {
  const g = group(p, x, 0, z); g.scale.setScalar(s); g.rotation.y = x * 3 + z;
  cyl(g, 0.16, 1.5, "#7a6248", 0, 0.75, 0, 6);
  for (const [ax, az, tilt, len] of [[0.5, 0.1, -0.6, 1.1], [-0.4, 0.3, 0.55, 1.3], [0.1, -0.45, 0.2, 0.9]]) {
    const arm = group(g, 0, 1.4, 0); arm.rotation.set(az, 0, tilt); cyl(arm, 0.11, len, "#7a6248", 0, len / 2, 0, 5);
    const tuft = add(arm, new THREE.IcosahedronGeometry(0.42, 0), "#5f7f3a", 0, len + 0.2, 0); tuft.scale.set(1, 1.3, 1);
  }
  return g;
}
// off-road driving: the buggy runs a winding course through the desert, swerving round cacti and Joshua trees. A risk map follows
// it on the ground (green = safe, red = vegetation, purple = rock), learned from the ground it has already driven; a line ahead
// shows the path it plans through the safe cells, and a floating screen shows its front camera with the same colours
function racer(p) {
  const car = buggy(p), CELL = 0.5, RAD = 5.2, TAU = Math.PI * 2;
  const rad = (a) => 11.2 + 1.9 * Math.sin(2 * a + 0.6), P = (a, out) => out.set(Math.cos(a) * rad(a), 0, Math.sin(a) * rad(a));
  const plants = [], rocks = [[-4.5, -1.2, 0.9], [3.2, 3.8, 0.7], [0.8, -5.4, 0.65], [-2, 4.6, 0.8], [5.2, -1.8, 0.6]], tmp = V(), tmp2 = V();
  // one long, gentle hill lies along the course (at most about 10 degrees), so the car climbs it for a few seconds and comes down the other side.
  // It sits where the course is closest to the middle, to keep it inside the flat ground. ht is the ground's height; everything on the ground sits on it
  const HA = 2.056, HH = 1.5, HS = 5, HW = 2.2, HR = rad(HA);   // where along the course (angle), height, length and width (sigma) of the hill
  const ht = (x, z) => { const th = Math.atan2(z, x), r = Math.hypot(x, z), along = Math.atan2(Math.sin(th - HA), Math.cos(th - HA)) * HR, across = r - rad(th);
    return HH * Math.exp(-(along * along) / (2 * HS * HS) - (across * across) / (2 * HW * HW)) * (1 - sstep(14.5, 16, r)); };
  for (let k = 0; k < 19; k++) {                                                      // plants stand just off the course, on alternating sides
    const a = (k / 19) * TAU + 0.35, side = k % 2 ? 1 : -1, r = rad(a) + side * 2.1, x = Math.cos(a) * r, z = Math.sin(a) * r; if (Math.hypot(x, z) > 16) continue;
    if (k % 3 === 0) { const c = add(p, PROPS.cactus(), "#ffffff", x, ht(x, z), z, { vertexColors: true }); c.scale.setScalar(1.0); c.rotation.y = k; plants.push([x, z, 0.8]); } else { joshua(p, x, z, 0.8 + (k % 4) * 0.1).position.y = ht(x, z); plants.push([x, z, 1.0]); }
  }
  for (const [x, z, r] of rocks) add(p, new THREE.DodecahedronGeometry(r, 0), "#9a6a45", x, r * 0.5 + ht(x, z), z).rotation.set(x, z, 1);
  // low desert scrub, some of it right on the course: the car drives straight through, the bush flattens under it and springs back
  const bushes = []; for (let k = 0; k < 18; k++) {
    const a = (k / 18) * TAU + 0.12, off = k % 3 === 0 ? 0 : (k % 2 ? 1 : -1) * (1.1 + (k % 4) * 0.3); P(a, tmp); const n = Math.atan2(tmp.z, tmp.x);
    const x = tmp.x + Math.cos(n) * off, z = tmp.z + Math.sin(n) * off, b = group(p, x, ht(x, z), z); b.rotation.y = k * 1.7;
    for (let j = 0; j < 4; j++) { const s = 0.2 + ((k * 3 + j) % 4) * 0.05; add(b, new THREE.IcosahedronGeometry(s, 0), ["#7f8f4e", "#6e7f45", "#8c9a5c"][(k + j) % 3], Math.cos(j * 2.1) * 0.22, s * 0.8, Math.sin(j * 2.1) * 0.22).castShadow = false; }
    bushes.push({ b, x, z, sq: 0 });
  }
  const ruts = Array.from({ length: 321 }, (_, i) => P((i / 320) * TAU, V()));
  for (const off of [-0.55, 0.55]) p.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ruts.map((v, i) => { const n = ruts[(i + 1) % 320].clone().sub(v).normalize(), x = v.x - n.z * off, z = v.z + n.x * off; return V(x, ht(x, z) + 0.05, z); })), new THREE.LineBasicMaterial({ color: 0xa8804f })));
  const COL = { ground: new THREE.Color("#3fe07f"), near: new THREE.Color("#d8e04a"), veg: new THREE.Color("#ff4d3d"), rock: new THREE.Color("#a45cff") };
  const cls = (x, z) => rocks.some(([rx, rz, r]) => Math.hypot(x - rx, z - rz) < r + 0.35) ? COL.rock : plants.some(([px, pz, r]) => Math.hypot(x - px, z - pz) < r) ? COL.veg : plants.some(([px, pz, r]) => Math.hypot(x - px, z - pz) < r + 0.7) ? COL.near : COL.ground;
  const offs = []; for (let i = -11; i <= 11; i++) for (let j = -11; j <= 11; j++) if (Math.hypot(i, j) * CELL <= RAD) offs.push([i * CELL, j * CELL]);
  const cellGeo = new THREE.PlaneGeometry(CELL * 0.9, CELL * 0.9); cellGeo.rotateX(-Math.PI / 2);
  const map = new THREE.InstancedMesh(cellGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, depthWrite: false }), offs.length); map.frustumCulled = false; p.add(map);
  const m = new THREE.Matrix4(); let lastKey = "";
  const line = (n, color) => { const l = new THREE.Line(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3)), new THREE.LineBasicMaterial({ color })); l.frustumCulled = false; p.add(l); return l; };
  const NP = 60, driven = line(NP, 0xffffff), plan = line(NP, 0x2bff8c);
  const eye = new THREE.PerspectiveCamera(72, 1.6, 0.3, 500); eye.rotation.order = "YXZ"; eye.rotation.set(-0.3, -Math.PI / 2, 0); eye.position.set(0.5, 1.85, 0); car.g.add(eye);
  const dust = Array.from({ length: 9 }, () => { const d = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 0), new THREE.MeshStandardMaterial({ color: "#d9b98a", transparent: true, opacity: 0.4, depthWrite: false, flatShading: true })); p.add(d); return d; });
  const pq = new THREE.Quaternion(), mapNote = group(p), drivenNote = group(p), planNote = group(p);
  return { height: ht, eye, g: car.g, static: true, focus: car.g, chase: { back: 12.5, up: 6, ahead: 5 },
    notes: [{ at: mapNote, text: "risk map: green = safe · red = vegetation · purple = rock" }, { at: drivenNote, text: "ground it already drove on teaches it what is safe" }, { at: planNote, text: "planned path through the safe cells" }],
    update(t, ctx) {
      const an = t * 0.3, hd = (a) => { P(a, tmp); P(a + 0.02, tmp2); return Math.atan2(-(tmp2.z - tmp.z), tmp2.x - tmp.x); };
      let turn = hd(an + 0.08) - hd(an); turn = Math.atan2(Math.sin(turn), Math.cos(turn)); const yaw = hd(an);          // hd leaves the car's position in tmp
      const pitch = Math.atan2(ht(tmp2.x, tmp2.z) - ht(tmp.x, tmp.z), Math.hypot(tmp2.x - tmp.x, tmp2.z - tmp.z));                      // nose up on the way over a hill
      car.g.position.set(tmp.x, ht(tmp.x, tmp.z), tmp.z); car.g.rotation.y = yaw; car.g.rotation.z = pitch; car.update(t, clamp(turn * 1.5, -0.1, 0.1));
      dust.forEach((d, i) => { const life = (t * 1.6 + i / dust.length) % 1; P(an - 0.035 - life * 0.15, tmp2); d.position.set(tmp2.x, ht(tmp2.x, tmp2.z) + 0.25 + life * 0.7, tmp2.z); d.scale.setScalar(0.3 + life * 1.1); d.material.opacity = 0.5 * (1 - life); });
      P(an, tmp);
      for (const s of bushes) { const near = Math.hypot(s.x - tmp.x, s.z - tmp.z) < 1.5; s.sq += ((near ? 1 : 0) - s.sq) * (near ? 0.35 : 0.03); s.b.scale.set(1 + s.sq * 0.3, 1 - s.sq * 0.65, 1 + s.sq * 0.3); }
      const cx = Math.round(tmp.x / CELL) * CELL, cz = Math.round(tmp.z / CELL) * CELL, key = cx + "," + cz;
      if (key !== lastKey) { lastKey = key; offs.forEach(([ox, oz], i) => { const x = cx + ox, z = cz + oz, sx = (ht(x + 0.2, z) - ht(x - 0.2, z)) / 0.4, sz = (ht(x, z + 0.2) - ht(x, z - 0.2)) / 0.4;   // a cell tilts with the slope
        map.setMatrixAt(i, m.set(1, 0, 0, x, sx, 1, sz, ht(x, z) + 0.09, 0, 0, 1, z, 0, 0, 0, 1)); map.setColorAt(i, cls(x, z)); }); map.instanceMatrix.needsUpdate = true; map.instanceColor.needsUpdate = true; }
      const pd = driven.geometry.attributes.position, pp = plan.geometry.attributes.position;
      for (let i = 0; i < NP; i++) { P(an - i * 0.016, tmp2); pd.setXYZ(i, tmp2.x, ht(tmp2.x, tmp2.z) + 0.12, tmp2.z); P(an + 0.05 + i * 0.012, tmp2); pp.setXYZ(i, tmp2.x, ht(tmp2.x, tmp2.z) + 0.14, tmp2.z); }
      pd.needsUpdate = pp.needsUpdate = true;
      P(an - 0.5, tmp2); drivenNote.position.set(tmp2.x, ht(tmp2.x, tmp2.z) + 0.3, tmp2.z); P(an + 0.55, tmp2); planNote.position.set(tmp2.x, ht(tmp2.x, tmp2.z) + 0.3, tmp2.z); const fx = Math.cos(yaw), fz = -Math.sin(yaw); mapNote.position.set(tmp.x + fx * 2 - fz * 3.4, 0.3, tmp.z + fz * 2 + fx * 3.4);
    map.visible=driven.visible=plan.visible=ctx.alt
    } };
}
/* ---------- shared pieces for the scenes that show how an algorithm works ---------- */
// The real ANYmal D, built from ANYbotics' robot description (BSD-3-Clause, see models/LICENSE-anymal_d.txt) by
// scripts/build_anymal_model.py. It loads once in the background; until it arrives, or if it cannot load, robots keep the simple model below
let anymalD = null;
async function load(name){
 try {return (await new GLTFLoader().loadAsync('../../projects/models/'+name+'.glb')).scene}
 catch {return null}
}
// ANYmal-style quadruped: knees point towards the middle of the body (front knees back, hind knees forward: the "X" stance).
// real = true swaps in the ANYmal D model once it has loaded (the Spots in SubT have a model of their own, see spot())
function anymal(p, color = "#d8452e", real = false) {
  const g = group(p), body = group(g, 0, 0.6, 0), legs = [], L1 = 0.33, L2 = 0.36, PHI = 0.62, PSI = 0.5, DARK = "#2a2d33";
  box(body, 0.95, 0.24, 0.42, color, 0, 0, 0); box(body, 0.2, 0.2, 0.36, "#22252b", 0.56, 0.02, 0); box(body, 0.2, 0.2, 0.36, "#22252b", -0.56, 0.02, 0); box(body, 0.3, 0.1, 0.3, "#22252b", 0.1, 0.17, 0);
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const hip = group(body, sx * 0.4, -0.02, sz * 0.29); ball(hip, 0.09, DARK, 0, 0, 0);
    const th = group(hip); box(th, 0.09, L1, 0.09, DARK, 0, -L1 / 2, 0);
    const kn = group(th, 0, -L1, 0); ball(kn, 0.07, DARK, 0, 0, 0); box(kn, 0.07, L2, 0.07, DARK, 0, -L2 / 2, 0); ball(kn, 0.06, "#111317", 0, -L2, 0);
    legs.push({ th, kn, sx, phase: sx * sz > 0 ? 0 : Math.PI });
  }
  // the real model: each leg's hip (HAA), thigh (HFE) and knee (KFE) joints turn about their own axes, from the standing pose in the file;
  // fwd and lift say which way a joint moves the foot forward or up. Parts added to body later (a loudspeaker) stay when it takes over
  let rig = null, baseY = 0.6;
  const simple = [...body.children], turn = (j, dq) => j.o.quaternion.setFromAxisAngle(j.axis, j.q0 + dq);
  const useReal = (tpl) => {
    const X = tpl.userData, m = tpl.clone(true);
    m.traverse((o) => { if (o.isMesh) { if(!o.geometry.attributes.normal)o.geometry.computeVertexNormals(); const key = o.name.split("-")[1]; o.material = mat(key === "shell" ? color : X.colors[key],{flatShading:false,roughness:.52}); o.castShadow = o.receiveShadow = true; } });
    const J = (n) => { const o = m.getObjectByName("J_" + n); return { o, axis: V(...o.userData.axis), q0: X.stand[n] }; };
    rig = ["LF", "RF", "LH", "RH"].map((l, i) => ({ haa: J(l + "_HAA"), hfe: J(l + "_HFE"), kfe: J(l + "_KFE"), fwd: X.fwd[l], lift: X.lift[l], phase: i === 0 || i === 3 ? 0 : Math.PI }));   // trot: LF with RH, RF with LH
    simple.forEach((o) => { o.visible = false; }); body.add(m); baseY = X.height; body.position.y = baseY;
  };
  if (real) { if (anymalD) useReal(anymalD); }
  return { g, body, update(t, rate = 1) {
    if (rig) {
      const r = Math.min(rate, 1);
      for (const L of rig) { const a = t * 7 * rate + L.phase; turn(L.haa, 0); turn(L.hfe, L.fwd * Math.sin(a) * 0.3 * r); turn(L.kfe, L.lift * Math.max(0, Math.cos(a)) * 0.55 * r); }   // the foot lifts while it swings forward
      body.position.y = baseY + Math.sin(t * 14 * rate) * 0.008;
      return;
    }
    for (const l of legs) { const a = t * 7 * rate + l.phase, s = Math.sin(a), lift = Math.max(0, Math.cos(a)); l.th.rotation.z = -l.sx * PHI + s * 0.26 * Math.min(rate, 1); l.kn.rotation.z = l.sx * (PHI + PSI + lift * 0.32 * Math.min(rate, 1)); }
    body.position.y = 0.6 + Math.sin(t * 14 * rate) * 0.012;
  } };
}
// Boston Dynamics' Spot, built from the RAI Institute's robot description (MIT, see models/LICENSE-spot.txt) by scripts/build_spot_model.py.
// Like the ANYmal it loads once in the background; until it arrives, or if it cannot load, a simple Spot of boxes stands in
let spotTpl = null;
// update(t, rate, crouch): rate is the pace of the trot, crouch (0 to 1) lowers the body on bent legs for the careful gait
function spot(p, color = "#e3c53a") {
  const g = group(p), body = group(g, 0, 0.51, 0), legs = [], L1 = 0.32, L2 = 0.34, HY = 0.85, KN = 1.6, DARK = "#1d1f23";
  box(body, 0.84, 0.13, 0.22, color, 0, 0.02, 0); box(body, 0.8, 0.05, 0.2, DARK, 0, -0.07, 0); box(body, 0.05, 0.15, 0.2, DARK, 0.43, 0, 0); box(body, 0.05, 0.15, 0.2, DARK, -0.43, 0, 0);
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {   // all four knees point backwards
    const hip = group(body, sx * 0.3, 0, sz * 0.165); ball(hip, 0.06, DARK, 0, 0, 0);
    const th = group(hip); box(th, 0.1, L1, 0.06, color, 0, -L1 / 2, 0);
    const kn = group(th, 0, -L1, 0); box(kn, 0.045, L2, 0.045, DARK, 0, -L2 / 2, 0); ball(kn, 0.04, DARK, 0, -L2, 0);
    legs.push({ th, kn, phase: sx * sz > 0 ? 0 : Math.PI });
  }
  let rig = null, X = null;
  const simple = [...body.children], turn = (j, q) => j.o.quaternion.setFromAxisAngle(j.axis, q);
  const useReal = (tpl) => {
    const m = tpl.clone(true); X = tpl.userData;
    m.traverse((o) => { if (o.isMesh) { if(!o.geometry.attributes.normal)o.geometry.computeVertexNormals(); const key = o.name.split("-")[1]; o.material = mat(key === "shell" ? color : X.colors[key],{flatShading:false,roughness:.52}); o.castShadow = o.receiveShadow = true; } });
    const J = (n) => { const o = m.getObjectByName("J_" + n); return { o, axis: V(...o.userData.axis), q0: X.stand[n], q1: X.crouch[n] }; };
    rig = ["LF", "RF", "LH", "RH"].map((l, i) => ({ haa: J(l + "_HAA"), hfe: J(l + "_HFE"), kfe: J(l + "_KFE"), fwd: X.fwd[l], lift: X.lift[l], phase: i === 0 || i === 3 ? 0 : Math.PI }));   // trot: LF with RH, RF with LH
    simple.forEach((o) => { o.visible = false; }); body.add(m);
  };
  if (spotTpl) useReal(spotTpl);
  return { g, body, update(t, rate = 1, crouch = 0) {
    const r = Math.min(rate, 1), bob = Math.sin(t * 14 * rate) * 0.008;
    if (rig) {
      for (const L of rig) {   // the hip swings the leg, and the knee folds to lift the foot while it swings forward
        const a = t * 7 * rate + L.phase, up = Math.max(0, Math.cos(a));
        turn(L.haa, L.haa.q0); turn(L.hfe, lerp(L.hfe.q0, L.hfe.q1, crouch) + L.fwd * (Math.sin(a) * 0.3 - up * 0.12) * r); turn(L.kfe, lerp(L.kfe.q0, L.kfe.q1, crouch) + L.lift * up * 0.5 * r);
      }
      body.position.y = lerp(X.height, X.low, crouch) + bob;
      return;
    }
    for (const l of legs) { const a = t * 7 * rate + l.phase, up = Math.max(0, Math.cos(a)); l.th.rotation.z = -HY - crouch * 0.15 + Math.sin(a) * 0.3 * r; l.kn.rotation.z = KN + crouch * 0.3 + up * 0.5 * r; }
    body.position.y = 0.51 - crouch * 0.07 + bob;
  } };
}
// a wheeled robot like Clearpath's Husky: black chassis, yellow top, four wheels and a mast with a lidar. update(d) turns the wheels for d metres driven
function husky(p) {
  const g = group(p), wheels = [], BLK = "#17191c";
  box(g, 0.86, 0.16, 0.5, "#2a2d33", 0, 0.26, 0); box(g, 0.8, 0.1, 0.46, "#e3c53a", 0, 0.39, 0);                        // chassis, yellow top
  for (const x of [-0.46, 0.46]) box(g, 0.08, 0.1, 0.52, BLK, x, 0.28, 0);                                                // bumpers
  box(g, 0.05, 0.36, 0.05, BLK, -0.12, 0.62, 0); cyl(g, 0.09, 0.09, "#111317", -0.12, 0.84, 0, 12);                      // mast, lidar
  ball(g, 0.035, "#ffffff", 0.47, 0.36, 0.12, { emissive: "#ffffff", emissiveIntensity: 3 }); ball(g, 0.035, "#ffffff", 0.47, 0.36, -0.12, { emissive: "#ffffff", emissiveIntensity: 3 });   // headlights
  for (const [x, z] of [[0.27, 0.3], [0.27, -0.3], [-0.27, 0.3], [-0.27, -0.3]]) { const w = add(g, new THREE.CylinderGeometry(0.17, 0.17, 0.11, 14), BLK, x, 0.17, z); w.rotation.x = Math.PI / 2; wheels.push(w); }
  return { g, update(d) { wheels.forEach((w) => { w.rotation.y = -d / 0.17; }); } };
}
// a small speech-bubble sprite
function bubble(text, bg = "#ffffff", fg = "#14161a") {
  const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d");
  x.fillStyle = bg; x.beginPath(); x.arc(64, 58, 50, 0, 6.3); x.fill(); x.beginPath(); x.moveTo(44, 100); x.lineTo(64, 126); x.lineTo(84, 100); x.fill();
  x.fillStyle = fg; x.font = "bold 64px sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(text, 64, 60);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false })); s.scale.set(0.8, 0.8, 1); return s;
}
// coloured cells on the ground around a moving point: fn(x, z) gives each cell's colour and height
function groundCells(p, radius, cell, opacity = 0.6) {
  const offs = [], n = Math.ceil(radius / cell); for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) if (Math.hypot(i, j) * cell <= radius) offs.push([i * cell, j * cell]);
  const geo = new THREE.PlaneGeometry(cell * 0.9, cell * 0.9); geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), offs.length); mesh.frustumCulled = false; p.add(mesh);
  const m = new THREE.Matrix4(); let last = "";
  return { mesh, follow(x, z, fn, force) {
    const cx = Math.round(x / cell) * cell, cz = Math.round(z / cell) * cell, key = cx + "," + cz; if (key === last && !force) return; last = key;
    offs.forEach(([ox, oz], i) => { const r = fn(cx + ox, cz + oz); m.set(1, 0, 0, cx + ox, r.sx || 0, 1, r.sz || 0, r.y, 0, 0, 1, cz + oz, 0, 0, 0, 1); mesh.setMatrixAt(i, m); mesh.setColorAt(i, r.c); }); /* sx, sz: the ground's slope, so a cell tilts with it */ mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
  } };
}
const liveLine = (p, n, color) => { const l = new THREE.Line(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3)), new THREE.LineBasicMaterial({ color })); l.frustumCulled = false; p.add(l); return l; };
const RISK = { safe: new THREE.Color("#3fe07f"), ok: new THREE.Color("#d8e04a"), warn: new THREE.Color("#ff9a3c"), bad: new THREE.Color("#ff4d3d"), unknown: new THREE.Color("#8b919c") };
/* SubT: a cave system under a hill, cut open like a diorama so it can be seen from every side. A team explores it: a legged robot,
   a wheeled one and a drone, each on its own route, each lighting the tunnel ahead with its lamp. What their lidars see becomes
   one shared map, sent up to the base station by radio. The legged robot's own joint and body sensing predicts a slip before it
   happens: the graph climbs as it nears the mud, it drops into a careful gait and the map marks the floor it crossed. */
const CAVE = { RC: 7.6, FLOOR: 0.1, SLAB: 1.65, TOP: 2.55, RUN: 0.5, EDGE: 14 };   // radius of the cut; tunnel floor, cut rock face and grass heights
function subt(p, color = "#e3c53a") {
  const { RC, FLOOR, SLAB, TOP, RUN, EDGE } = CAVE;
  let sd = 90210; const rn = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  // the routes, closed loops through the cave (x, z); the tunnels are carved along them, so each robot keeps to the middle of its own
  const loop = (pts) => new THREE.CatmullRomCurve3(pts.map(([x, z]) => V(x, 0, z)), true, "centripetal");
  const legRoute = loop([[0.6, -1.0], [-1.4, -1.25], [-3.0, -1.9], [-4.3, -3.0], [-3.6, -4.6], [-1.8, -5.5], [0.2, -5.8], [2.2, -5.5], [3.5, -4.4], [3.4, -2.9], [2.4, -1.7]]);
  const wheelRoute = loop([[0.4, 0.55], [2.0, 1.4], [3.4, 2.6], [4.1, 3.6], [3.2, 4.8], [1.2, 5.4], [-1.0, 5.5], [-2.9, 4.9], [-3.8, 3.8], [-2.8, 2.3], [-1.1, 1.15]]);
  const droneRoute = loop([[0.0, -0.3], [2.0, 1.4], [3.4, 2.6], [4.1, 3.6], [5.3, 2.2], [5.7, 0.0], [5.0, -2.1], [3.6, -4.3], [2.2, -5.5], [0.2, -5.8], [-1.8, -5.5], [-3.6, -4.6], [-4.3, -3.0], [-3.0, -1.9], [-1.4, -1.25]]);
  // the second legged robot's loop: west through a gallery of its own, walked the other way round
  const spotRoute = loop([[-0.9, 0.2], [-2.6, 2.1], [-4.0, 3.2], [-5.3, 2.3], [-5.9, 0.8], [-6.0, -0.7], [-5.3, -2.0], [-4.2, -2.6], [-2.8, -1.7], [-1.3, -0.9]]);
  const at = (curve, s, out, tg) => { curve.getPointAt(((s % 1) + 1) % 1, out); if (tg) curve.getTangentAt(((s % 1) + 1) % 1, tg); return out; };
  const near = (curve, x, z) => { let best = 0, bd = 1e9; for (let i = 0; i < 400; i++) { const v = curve.getPointAt(i / 400); const d = Math.hypot(v.x - x, v.z - z); if (d < bd) { bd = d; best = i / 400; } } return best; };
  // on the legged robot's route a mud puddle, and loose gravel before it: the map learns them only by walking over them
  const MUD = at(legRoute, near(legRoute, -0.8, -5.7), V()), GRAVEL = at(legRoute, near(legRoute, -2.3, -1.6), V());
  const riskAt = (x, z) => Math.hypot(x - MUD.x, z - MUD.z) < 0.85 ? 0.9 : Math.hypot(x - GRAVEL.x, z - GRAVEL.z) < 0.65 ? 0.36 : 0.07;
  const SEG = [], seg = (pts, w) => { for (let i = 0; i + 1 < pts.length; i++) SEG.push(pts[i].x, pts[i].z, pts[i + 1].x, pts[i + 1].z, w); };
  seg(legRoute.getSpacedPoints(90), 1.0); seg(wheelRoute.getSpacedPoints(90), 1.02); seg(droneRoute.getSpacedPoints(120), 0.92); seg(spotRoute.getSpacedPoints(90), 0.9);   // and the west gallery
  const CH = [[0.1, -0.2, 2.3], [-4.3, -3.1, 1.5], [3.6, -4.3, 1.55], [4.2, 3.6, 1.45], [-3.8, 3.8, 1.4]];                      // chambers (x, z, radius)
  const sdf = (x, z) => {                                                          // distance to the nearest tunnel wall (negative inside), uneven like rock
    let d = 1e9;
    for (let i = 0; i < SEG.length; i += 5) { const ax = SEG[i], az = SEG[i + 1], dx = SEG[i + 2] - ax, dz = SEG[i + 3] - az, l2 = dx * dx + dz * dz, h = l2 ? clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1) : 0; const ex = x - ax - dx * h, ez = z - az - dz * h; d = Math.min(d, Math.sqrt(ex * ex + ez * ez) - SEG[i + 4]); }
    for (const [cx, cz, r] of CH) d = Math.min(d, Math.hypot(x - cx, z - cz) - r);
    return d + (noise3(x * 1.1, 3.7, z * 1.1) - 0.5) * 0.45;
  };
  // the ground: a hill over the cave with its top cut away down to the rock, and the tunnels carved into the rock below that
  const rim = (x, z) => { const r = Math.hypot(x, z) || 1; return RC + (noise3((x / r) * 1.7 + 4, 2.2, (z / r) * 1.7) - 0.5) * 0.6; };
  const caveH = (x, z) => {
    const r = Math.hypot(x, z), rc = rim(x, z), bump = noise3(x * 0.8, 1.3, z * 0.8) - 0.5;
    if (r > rc + 0.3) return lerp(TOP + bump * 0.25 * sstep(rc + 0.8, rc + 1.8, r), -1.2, sstep(8.6, EDGE, r + bump * 1.4));
    const s = sdf(x, z), fl = FLOOR + (noise3(x * 2.3, 7.1, z * 2.3) - 0.5) * 0.05;
    const top = SLAB + (noise3(x * 1.9, 5.3, z * 1.9) - 0.5) * 0.09;                    // the cut through the rock, not quite smooth
    return Math.min(lerp(top, TOP, sstep(rc - 0.05, rc + 0.3, r)), fl + (top - fl) * Math.pow(clamp(s / RUN, 0, 1), 1.4));
  };
  const lin = (h) => new THREE.Color(h), glsl = (h) => { const c = lin(h); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; };
  // the shared map: one cell per 0.4 m, stored in a small texture that the rock's shader reads; 0 unknown, 1 seen by a lidar, 2 walked over
  const MW = 40, CELL = 0.4, MH = (MW * CELL) / 2, mapData = new Uint8Array(MW * MW * 4), state = new Uint8Array(MW * MW), cellH = new Float32Array(MW * MW);
  const mapTex = new THREE.DataTexture(mapData, MW, MW); mapTex.magFilter = mapTex.minFilter = THREE.NearestFilter; mapTex.colorSpace = THREE.SRGBColorSpace; mapTex.needsUpdate = true;
  for (let j = 0; j < MW; j++) for (let i = 0; i < MW; i++) cellH[j * MW + i] = caveH((i + 0.5) * CELL - MH, (j + 0.5) * CELL - MH);
  const uFade = { value: 1 };
  const rock = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 });
  rock.onBeforeCompile = (sh) => {
    sh.uniforms.uMap = { value: mapTex }; sh.uniforms.uFade = uFade;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vP;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvP = position;");
    // the cut faces show the layers: grass, topsoil, clay, then bands of rock, darker the deeper they lie
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
      varying vec3 vP; uniform sampler2D uMap; uniform float uFade;
      vec3 strata(vec3 p) {
        float d0 = ${TOP.toFixed(2)} - p.y, w = 0.06 * sin(p.x * 1.3 + p.z * 0.8) + 0.04 * sin(p.z * 2.1 - p.x * 0.6);
        vec3 c = mix(${glsl("#76904e")}, ${glsl("#4a3526")}, step(0.1, d0)); c = mix(c, ${glsl("#86664a")}, step(0.3 + w, d0));
        float b = fract((d0 + w + 0.11 * p.x + 0.06 * p.z) / 1.3) * 1.3;                     // the rock layers dip a little, so the flat cut shows them as stripes
        vec3 r = mix(${glsl("#8f877a")}, ${glsl("#77695c")}, step(0.3, b)); r = mix(r, ${glsl("#8a7262")}, step(0.55, b)); r = mix(r, ${glsl("#6d675f")}, step(0.8, b)); r = mix(r, ${glsl("#968b7b")}, step(1.02, b));
        c = mix(c, r, step(0.7 + w, d0)); c = mix(c, ${glsl("#4d4842")}, step(2.25, d0));
        return c * mix(1.0, 0.6, smoothstep(1.0, 2.4, d0));
      }`).replace("#include <color_fragment>", `#include <color_fragment>
      float cutF = 1.0 - smoothstep(${(RC + 0.65).toFixed(2)}, ${(RC + 0.9).toFixed(2)}, length(vP.xz));
      diffuseColor.rgb = mix(diffuseColor.rgb, strata(vP), cutF);
      vec2 mq = vP.xz - vec2(${MUD.x.toFixed(2)}, ${MUD.z.toFixed(2)}); float mud = (1.0 - smoothstep(0.7, 0.86, length(mq) + 0.06 * sin(atan(mq.y, mq.x) * 5.0))) * step(vP.y, ${(FLOOR + 0.12).toFixed(2)});
      diffuseColor.rgb = mix(diffuseColor.rgb, ${glsl("#3b2a1c")}, mud);
      vec4 mc = texture2D(uMap, (vP.xz + ${MH.toFixed(1)}) / ${(2 * MH).toFixed(1)}); vec2 cf = abs(fract((vP.xz + ${MH.toFixed(1)}) / ${CELL.toFixed(2)}) - 0.5);
      float tile = mc.a > 0.9 ? step(max(cf.x, cf.y), 0.42) : step(length(cf), 0.17), flo = (1.0 - smoothstep(${(FLOOR + 0.1).toFixed(2)}, ${(FLOOR + 0.35).toFixed(2)}, vP.y)) * cutF, wal = cutF * (1.0 - flo) * step(vP.y, ${(SLAB - 0.05).toFixed(2)});
      float ma = mc.a * uFade;
      diffuseColor.rgb = mix(diffuseColor.rgb, mc.rgb, flo * tile * min(ma * 1.5, 1.0) * 0.5);
      vec3 mapGlow = mc.rgb * ma * (flo * tile * 0.22 + wal * step(0.82, fract(vP.y * 7.0)) * 0.45);`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += mapGlow;")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.12, mud);");   // wet mud shines in the lamps
  };
  { // the ground as one mesh: a grid, each square split along the diagonal that suits the slope, so the walls come out straight
    const N = 130, S = (2 * EDGE) / N, pos = [], col = [], idx = [], ids = new Int32Array((N + 1) * (N + 1)).fill(-1), c = new THREE.Color();
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      let x = -EDGE + i * S, z = -EDGE + j * S; if (Math.hypot(x, z) > EDGE) continue;
      x += (hash3(i, j, 1) - 0.5) * S * 0.4; z += (hash3(i, j, 2) - 0.5) * S * 0.4;
      const y = caveH(x, z); ids[j * (N + 1) + i] = pos.length / 3; pos.push(x, y, z);
      c.set("#76904e").lerp(lin("#8c9a58"), noise3(x * 0.45, 9, z * 0.45)).lerp(lin("#84905c"), sstep(1.6, -0.6, y)).multiplyScalar(0.92 + hash3(i, j, 3) * 0.16); col.push(c.r, c.g, c.b);
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = ids[j * (N + 1) + i], b = ids[j * (N + 1) + i + 1], cc = ids[(j + 1) * (N + 1) + i], d = ids[(j + 1) * (N + 1) + i + 1]; if (a < 0 || b < 0 || cc < 0 || d < 0) continue;
      if (Math.abs(pos[a * 3 + 1] - pos[d * 3 + 1]) < Math.abs(pos[b * 3 + 1] - pos[cc * 3 + 1])) idx.push(a, cc, d, a, d, b); else idx.push(a, cc, b, b, cc, d);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, rock); m.castShadow = m.receiveShadow = true; p.add(m);
  }
  const routePts = [legRoute, wheelRoute, droneRoute, spotRoute].flatMap((cv) => cv.getSpacedPoints(160)), onRoute = (x, z, gap) => routePts.some((v) => Math.hypot(v.x - x, v.z - z) < gap);
  { // rock bridges left standing over two tunnels, and timber sets along the wheeled robot's gallery: the rock is cut away, the tunnels are not
    const parts = [], bridge = (curve, s, w, len) => {
      const c = at(curve, s, V(), null), tg = curve.getTangentAt(s), W = w + RUN + 0.35, wo = w * 0.86, y0 = FLOOR - 0.05, y1 = FLOOR + 1.22, yt = SLAB - 0.07, sh = new THREE.Shape();   // its top just under the cut, so the cut's edge outlines it
      sh.moveTo(-W, y0); sh.lineTo(-W, yt); sh.lineTo(W, yt); sh.lineTo(W, y0); sh.lineTo(wo, y0); sh.lineTo(wo, y1 - 0.5);
      for (let k = 1; k < 8; k++) { const a = (k / 8) * Math.PI; sh.lineTo(Math.cos(a) * wo, y1 - 0.5 + Math.sin(a) * 0.5); }
      sh.lineTo(-wo, y1 - 0.5); sh.lineTo(-wo, y0);
      const g = new THREE.ExtrudeGeometry(sh, { depth: len, steps: 3, bevelEnabled: false }); g.translate(0, 0, -len / 2); g.rotateY(Math.atan2(tg.x, tg.z)); g.translate(c.x, 0, c.z);
      const ps = g.attributes.position; for (let i = 0; i < ps.count; i++) { const x = ps.getX(i), y = ps.getY(i), z = ps.getZ(i), k = y > SLAB - 0.15 ? 0.02 : 0.09; ps.setXYZ(i, x + (hash3(x * 9, y * 9, z * 9) - 0.5) * k, y + (hash3(z * 9, x * 9, y * 9) - 0.5) * k, z + (hash3(y * 9, z * 9, x * 9) - 0.5) * k); }   // rough, without opening cracks
      parts.push(g);
    };
    bridge(legRoute, near(legRoute, 3.0, -2.3), 1.0, 1.9); bridge(wheelRoute, near(wheelRoute, -2.2, 1.8), 1.02, 1.7);
    const m = new THREE.Mesh(mergeGeometries(parts.map((g) => { g.deleteAttribute("uv"); const n = g.attributes.position.count; g.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3)); return g; })), rock);
    m.castShadow = m.receiveShadow = true; p.add(m);
    const decor = [], tg = V(), c = V();
    for (let k = 0; k < 7; k++) {
      const s = near(wheelRoute, 2.4 - k * 0.85, 5.2 + Math.sin(k) * 0.1); at(wheelRoute, s, c, tg); const ang = Math.atan2(-tg.z, tg.x);
      const set = prop([[new THREE.BoxGeometry(0.12, 1.25, 0.12), "#6b4a2e", 0, 0.62, 0.8], [new THREE.BoxGeometry(0.12, 1.25, 0.12), "#6b4a2e", 0, 0.62, -0.8], [new THREE.BoxGeometry(0.14, 0.13, 2.1), "#7a5634", 0, 1.3, 0]]);
      set.rotateY(ang); set.translate(c.x, FLOOR, c.z); decor.push(set);
    }
    // mine rails on sleepers: from a buffer stop in the west chamber through the timbered gallery and on into the east tunnel, where a cart
    // is parked at the end of the line. A branch leaves it in the east chamber for the middle of the cave. The wheeled robot straddles the track
    const wp = (x, z) => at(wheelRoute, near(wheelRoute, x, z), V()), dp = (x, z) => at(droneRoute, near(droneRoute, x, z), V()), GAUGE = 0.19, STEEL = "#8b9199", WOOD = "#5a3f28", ties = [];
    const turned = (parts, ang, x, z) => { const g = prop(parts); g.rotateY(ang); g.translate(x, FLOOR, z); decor.push(g); };
    const track = (pts, from = 0) => {
      const cv = new THREE.CatmullRomCurve3(pts, false, "centripetal"), n = Math.round(cv.getLength() / 0.2), P = cv.getSpacedPoints(n), ends = []; let on = !from;
      for (let i = 0; i < n; i++) {
        const a = P[i], b = P[i + 1], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz), ang = Math.atan2(-dz, dx), mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
        if (!on && Math.hypot(mx - pts[from].x, mz - pts[from].z) > 0.12) continue; on = true;      // a branch starts where it leaves the main line
        if (!ends.length) ends.push([a, ang]); ends[1] = [b, ang];
        turned([-1, 1].map((sd) => [new THREE.BoxGeometry(len + 0.02, 0.05, 0.035), STEEL, 0, 0.085, sd * GAUGE]), ang, mx, mz);
        if (i % 2 === 0 && !ties.some((v) => Math.hypot(v.x - mx, v.z - mz) < 0.3)) { ties.push(V(mx, 0, mz)); turned([[new THREE.BoxGeometry(0.1, 0.06, 0.56), WOOD, 0, 0.03, 0]], ang, mx, mz); }
      }
      return ends;
    };
    const buffer = ([v, ang]) => turned([[new THREE.BoxGeometry(0.1, 0.34, 0.1), WOOD, 0, 0.17, GAUGE], [new THREE.BoxGeometry(0.1, 0.34, 0.1), WOOD, 0, 0.17, -GAUGE], [new THREE.BoxGeometry(0.12, 0.12, 0.66), "#b5382c", 0, 0.3, 0]], ang, v.x, v.z);
    const line = track([wp(-3.3, 4.6), wp(-2.2, 5.2), wp(-1.0, 5.5), wp(0.2, 5.5), wp(1.2, 5.4), wp(2.3, 5.2), wp(3.2, 4.8), V(3.85, 4.0), dp(4.75, 2.9), dp(5.3, 2.2), dp(5.65, 1.0)]);
    line.forEach(buffer); buffer(track([wp(3.2, 4.8), V(3.85, 4.0), wp(3.65, 2.9), wp(2.8, 2.05), wp(2.3, 1.65)], 1)[1]);
    { // the cart: an iron tub on four wheels with a load of ore, parked before the buffer stop
      const [v, ang] = line[1], wheel = (x, z) => { const w = new THREE.CylinderGeometry(0.085, 0.085, 0.05, 8); w.rotateX(Math.PI / 2); return [w, "#2a2d33", x, 0.195, z]; };
      turned([[new THREE.BoxGeometry(0.62, 0.3, 0.42), "#7b4b34", 0, 0.42, 0], [new THREE.BoxGeometry(0.68, 0.05, 0.48), "#4d3125", 0, 0.58, 0], [new THREE.BoxGeometry(0.5, 0.06, 0.3), "#2a2d33", 0, 0.24, 0],
        wheel(0.19, GAUGE), wheel(0.19, -GAUGE), wheel(-0.19, GAUGE), wheel(-0.19, -GAUGE),
        [new THREE.DodecahedronGeometry(0.13, 0), "#6d675f", -0.13, 0.63, 0.05], [new THREE.DodecahedronGeometry(0.12, 0), "#8a7262", 0.1, 0.63, -0.06], [new THREE.DodecahedronGeometry(0.09, 0), "#77695c", 0.14, 0.62, 0.1]], ang, v.x - Math.cos(ang) * 0.75, v.z + Math.sin(ang) * 0.75);
    }
    // stalagmites and rubble in the chambers, clear of every route
    for (const [cx, cz, r] of CH) for (let k = 0; k < 9; k++) {
      const a = rn() * 6.283, rr = r * (0.55 + rn() * 0.4), x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr; if (sdf(x, z) > -0.15 || onRoute(x, z, 0.75)) continue;
      if (rn() < 0.5) decor.push(prop([[new THREE.ConeGeometry(0.1 + rn() * 0.1, 0.4 + rn() * 0.5, 5), "#7d7469", x, FLOOR + 0.2, z]]));
      else decor.push(prop([[new THREE.DodecahedronGeometry(0.1 + rn() * 0.14, 0), "#5f5953", x, FLOOR + 0.05, z]]));
    }
    add(p, mergeGeometries(decor), "#ffffff", 0, 0, 0, { vertexColors: true });
  }
  // loose gravel before the mud
  { const peb = []; for (let k = 0; k < 26; k++) { const a = rn() * 6.283, r = Math.sqrt(rn()) * 0.6; peb.push(prop([[new THREE.DodecahedronGeometry(0.04 + rn() * 0.05, 0), rn() < 0.5 ? "#7d766c" : "#5d5852", GRAVEL.x + Math.cos(a) * r, FLOOR + 0.03, GRAVEL.z + Math.sin(a) * r]])); }
    add(p, mergeGeometries(peb), "#ffffff", 0, 0, 0, { vertexColors: true }).castShadow = false; }
  // objects to find, as in the competition; each gets a detection box once a robot has it in view
  const items = [["backpack", 0.94, -5.3, -1.1, (g) => { box(g, 0.42, 0.5, 0.26, "#c0392b", 0, 0.25, 0); box(g, 0.3, 0.2, 0.08, "#8e2a20", 0, 0.2, 0.17); }],
    ["fire extinguisher", 0.91, 4.4, -4.9, (g) => { cyl(g, 0.11, 0.5, "#d62b1f", 0, 0.25, 0, 10); cyl(g, 0.04, 0.12, "#22252b", 0, 0.56, 0, 8); }],
    ["helmet", 0.88, -4.6, 4.3, (g) => { const h = add(g, new THREE.SphereGeometry(0.2, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), "#f2c21a", 0, 0.02, 0); h.scale.y = 0.9; }]]
    .map(([name, conf, x, z, build]) => { const g = group(p, x, FLOOR, z); build(g); const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.7, 0.8, 0.6)), new THREE.LineBasicMaterial({ color: 0x35e06f })); frame.position.y = 0.38; frame.visible = false; g.add(frame); return { name, conf, x, z, frame, build, seen: false, sent: null, note: group(g, 0, 0.95, 0) }; });
  // the base station on the hill, where the map arrives by radio
  const BASE = V(-7.9, 0, -2.9); BASE.y = caveH(BASE.x, BASE.z);
  const base = group(p, BASE.x, BASE.y, BASE.z); box(base, 0.5, 0.36, 0.4, "#3a3d42", 0, 0.18, 0); cyl(base, 0.03, 1.7, "#c7ccd4", 0.1, 1.2, 0, 6); const tip = ball(base, 0.07, "#ffd23c", 0.1, 2.08, 0, { emissive: "#ffb000", emissiveIntensity: 2 }); tip.material = tip.material.clone();   // it blinks: a material of its own
  for (const a of [0, 2.1, 4.2]) { const l = cyl(base, 0.025, 0.7, "#2a2d33", Math.cos(a) * 0.3, 0.3, Math.sin(a) * 0.3, 5); l.rotation.set(Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4); }
  const ANT = V(BASE.x + 0.1, BASE.y + 2.08, BASE.z), baseNote = group(base, 0, 2.4, 0);
  // a find goes straight to the base station: a green packet runs up its own radio link, and a small copy of the object in a
  // green frame joins the row of finds over the station
  items.forEach((it, i) => {
    it.link = liveLine(p, 2, 0x35e06f); it.link.material.transparent = true; it.link.visible = false;
    it.packet = ball(p, 0.15, "#35e06f", 0, 0, 0, { emissive: "#1fae56", emissiveIntensity: 3 }); it.packet.castShadow = false; it.packet.visible = false;
    it.badge = group(base, (i - 1) * 0.36, 0.62, 0.32); it.badge.visible = false; const mini = group(it.badge, 0, -0.13, 0); it.build(mini); mini.scale.setScalar(0.45);
    it.badge.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.3, 0.34, 0.26)), new THREE.LineBasicMaterial({ color: 0x35e06f })));
  });
  // lamps: a soft beam ahead of each robot and a light that moves with it
  const beamGeo = (() => { const g = new THREE.ConeGeometry(0.62, 2.1, 14, 1, true); g.rotateZ(Math.PI / 2); g.translate(1.05, 0, 0); const n = g.attributes.position.count, cl = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const k = 0.26 * (1 - g.attributes.position.getX(i) / 2.1); cl.set([k, k * 0.88, k * 0.66], i * 3); } g.setAttribute("color", new THREE.BufferAttribute(cl, 3)); return g; })();
  const beamMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const lamp = (parent, x, y, tilt, s = 1) => { const b = new THREE.Mesh(beamGeo, beamMat); b.position.set(x, y, 0); b.rotation.z = -tilt; b.scale.setScalar(s); parent.add(b); ball(parent, 0.04, "#ffffff", x, y, 0, { emissive: "#fff3d6", emissiveIntensity: 4 }).castShadow = false; const L = new THREE.PointLight(0xffe2b8, 7, 4.5, 1.3); p.add(L); return L; };
  // the team: two legged robots (Spots), a wheeled one and a drone
  const bot = spot(p, color), bot2 = spot(p, color), rover = husky(p), drone = group(p);
  box(drone, 0.3, 0.09, 0.3, "#2b303b", 0, 0, 0); for (const a of [Math.PI / 4, -Math.PI / 4]) box(drone, 0.72, 0.03, 0.05, "#2b303b", 0, 0.02, 0).rotation.y = a;
  for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) add(drone, new THREE.CylinderGeometry(0.14, 0.14, 0.015, 10), "#e9edf3", dx * 0.25, 0.06, dz * 0.25); cyl(drone, 0.06, 0.07, "#111317", 0, 0.08, 0, 10); drone.scale.setScalar(1.3);
  const R3 = [{ g: bot.g, curve: legRoute, y: FLOOR, range: 1.8, light: lamp(bot.body, 0.47, 0.0, 0.38) },
    { g: rover.g, curve: wheelRoute, s0: near(wheelRoute, 1.2, 1.0), v: 0.55, y: FLOOR, range: 1.9, light: lamp(rover.g, 0.48, 0.36, 0.22) },
    { g: drone, curve: droneRoute, s0: near(droneRoute, 1.0, -5.8), v: 0.9, y: FLOOR + 1.2, range: 2.3, light: lamp(drone, 0.17, -0.02, 0.55, 0.8) },
    { g: bot2.g, curve: spotRoute, s0: 0.292, dir: -1, y: FLOOR, range: 1.8, light: lamp(bot2.body, 0.47, 0.0, 0.38) }];
  // the legged robot slows to its careful gait where it expects a slip: a timetable along its route says where it is at any moment
  const LEG = (() => {
    const n = 600, L = legRoute.getLength(), v = V(), risk = [], prob = [], tau = [0];
    for (let i = 0; i < n; i++) { legRoute.getPointAt(i / n, v); risk.push(riskAt(v.x, v.z)); }
    for (let i = 0; i < n; i++) { let a = 0, w = 0; for (let j = 0; j < 40; j++) { const d = (j / 40) * 1.4, wt = Math.exp(-((d - 0.8) ** 2) / 0.1); a += risk[(i + Math.round((d / L) * n)) % n] * wt; w += wt; } prob.push(Math.max(risk[i] * 0.9, a / w)); }   // what it expects a step or so ahead
    for (let i = 0; i < n; i++) tau.push(tau[i] + L / n / lerp(0.5, 0.2, sstep(0.4, 0.6, prob[i])));
    return { n, L, prob, tau, T: tau[n], t0: tau[Math.round(near(legRoute, MUD.x, MUD.z) * n)] - 10 };   // at 10 s it is in the mud
  })();
  const legAt = (t) => { const x = (((t + LEG.t0) % LEG.T) + LEG.T) % LEG.T; let lo = 0, hi = LEG.n; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (LEG.tau[m] <= x) lo = m; else hi = m; } return (lo + (x - LEG.tau[lo]) / (LEG.tau[lo + 1] - LEG.tau[lo])) / LEG.n; };
  for (const r of R3) { r.L = r.curve.getLength(); r.p = V(); r.tg = V(); r.link = liveLine(p, 2, 0xffd23c); r.link.material.transparent = true; r.packet = ball(p, 0.06, "#ffd23c", 0, 0, 0, { emissive: "#ffb000", emissiveIntensity: 3 }); r.packet.castShadow = false; r.plan = liveLine(p, 12, 0xe8fbff); }   // plan: the next metres it means to go
  // the wheeled robot and the second legged one do one lap for each lap of the first, so the whole run repeats every LEG.T seconds;
  // from these starting points (the second legged one walking the other way round) no two of them come within 3.5 m of each other
  R3[1].v = R3[1].L / LEG.T; R3[3].v = R3[3].L / LEG.T;
  // the graph: slip probability over the last seconds, with the threshold that triggers the careful gait
  const cv = document.createElement("canvas"); cv.width = 640; cv.height = 320; const g2 = cv.getContext("2d"), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  // it is a display board standing on the rock over the timbered gallery, part of the cave: turned to where the camera first looks from and
  // leaning back. The rim is no place for it: the far side is out of focus and the near side out of the picture
  const CHART = { x: 0.25, z: 3.45, w: 2.6, h: 1.3, yaw: 0.3, lean: 0.75 }, top = 0.1 + CHART.h * Math.cos(CHART.lean), stand = group(p, CHART.x, SLAB, CHART.z); stand.rotation.y = CHART.yaw;
  const chart = group(stand, 0, top / 2 + 0.05, 0); chart.rotation.x = -CHART.lean;
  chart.add(new THREE.Mesh(new THREE.PlaneGeometry(CHART.w, CHART.h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })));
  box(chart, CHART.w + 0.12, CHART.h + 0.12, 0.06, "#23262c", 0, 0, -0.04); for (const x of [-1, 1]) box(stand, 0.07, top, 0.07, "#4a4f57", x * CHART.w * 0.4, top / 2, -CHART.h * 0.5 * Math.sin(CHART.lean) - 0.02);   // frame and two legs
  const hist = new Array(110).fill(0.07), cam = V(), chartNote = group(chart, 0, CHART.h / 2 + 0.3, 0), mapNote = group(p), poseNote = group(p);
  let lastDraw = -1, lastT = -1, lastDt = 1, lastLeg = -1, active = 0, crouch = 0, dirty = false; const tmp = V();
  const draw = () => {
    g2.fillStyle = "#0c101a"; g2.fillRect(0, 0, 640, 320); g2.strokeStyle = "#2a3140"; g2.lineWidth = 1; for (let y = 0; y <= 4; y++) { g2.beginPath(); g2.moveTo(20, 296 - y * 62); g2.lineTo(620, 296 - y * 62); g2.stroke(); }
    g2.strokeStyle = "#ffd27a"; g2.lineWidth = 3; g2.setLineDash([12, 9]); g2.beginPath(); g2.moveTo(20, 172); g2.lineTo(620, 172); g2.stroke(); g2.setLineDash([]);
    g2.lineWidth = 6; g2.lineCap = "round"; for (let i = 1; i < hist.length; i++) { g2.strokeStyle = hist[i] > 0.5 ? "#ff4d3d" : "#3fe07f"; g2.beginPath(); g2.moveTo(20 + (i - 1) * 5.5, 296 - hist[i - 1] * 248); g2.lineTo(20 + i * 5.5, 296 - hist[i] * 248); g2.stroke(); }
    g2.fillStyle = "#ffffff"; g2.font = "bold 58px monospace"; g2.fillText("slip probability", 24, 62); g2.fillStyle = "#ffd27a"; g2.font = "bold 36px monospace"; g2.fillText("careful gait", 24, 158); tex.needsUpdate = true;
  };
  // the map: a lidar sees the floor and walls around a robot unless rock is in the way; the legged robot also feels the floor it walks on
  const CYAN = lin("#4ad8ff").convertLinearToSRGB(), FELT = [RISK.safe, RISK.ok, RISK.bad].map((c) => c.clone().convertLinearToSRGB()), cellAt = (x, z) => { const i = Math.floor((x + MH) / CELL), j = Math.floor((z + MH) / CELL); return i < 0 || j < 0 || i >= MW || j >= MW ? -1 : j * MW + i; };
  const paint = (k, st, c, a) => { state[k] = st; const o = k * 4; mapData[o] = Math.round(c.r * 255); mapData[o + 1] = Math.round(c.g * 255); mapData[o + 2] = Math.round(c.b * 255); mapData[o + 3] = a; dirty = true; };
  const sees = (x, z, tx, tz) => { for (let s = 1; s < 5; s++) { const k = cellAt(lerp(x, tx, s / 5), lerp(z, tz, s / 5)); if (k < 0 || cellH[k] > FLOOR + 1.0) return false; } return true; };
  const scan = (x, z, range) => {
    const n = Math.ceil(range / CELL), i0 = Math.floor((x + MH) / CELL), j0 = Math.floor((z + MH) / CELL);
    for (let j = j0 - n; j <= j0 + n; j++) for (let i = i0 - n; i <= i0 + n; i++) {
      if (i < 0 || j < 0 || i >= MW || j >= MW) continue; const k = j * MW + i, cx = (i + 0.5) * CELL - MH, cz = (j + 0.5) * CELL - MH;
      if (state[k] || cellH[k] > SLAB - 0.12 || Math.hypot(cx - x, cz - z) > range || !sees(x, z, cx, cz)) continue;
      paint(k, 1, CYAN, 90);
    }
  };
  const feel = (x, z) => { for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const k = cellAt(x + di * CELL, z + dj * CELL); if (k < 0 || state[k] === 2 || cellH[k] > FLOOR + 0.3) continue; const r = riskAt(x + di * CELL, z + dj * CELL); paint(k, 2, FELT[r > 0.5 ? 2 : r > 0.2 ? 1 : 0], 255); } };
  return { g: bot.g, static: true,reset(){active=57;lastT=-1;hist.fill(0);lastDraw=-1}, view: { el: 0.95, dist: 22, elTall: 1.05, distTall: 34 },
    notes: [{ at: chartNote, text: "slip predicted from joint and body sensing alone, no camera" }, { at: mapNote, text: "the team shares one map by radio: green firm, red slippery" },
      { at: poseNote, text: "lidar, camera and IMU fused into one pose estimate" }, { at: items[0].note, text: `${items[0].name} ${items[0].conf.toFixed(2)}`, show: () => items[0].seen },
      { at: baseNote, text: "each find goes to the base station by radio" }],
    update(t, ctx) {
      lastDt = lastT < 0 ? 1 : Math.abs(t - lastT); active += lastT < 0 ? 0 : clamp(t - lastT, 0, 2); lastT = t;                 // time spent watching: a long absence counts as a moment
      if (active > 55) {                                                            // a new run: the map fades and the team starts again
        uFade.value = Math.max(0, 1 - (active - 55) / 1.2);
        if (active > 56.2) { active = 0; uFade.value = 1; state.fill(0); mapData.fill(0); dirty = true; for (const it of items) { it.seen = false; it.frame.visible = false; it.sent = null; } }
      }
      const [leg, wheel, fly, leg2] = R3;
      leg.s = legAt(t); wheel.s = wheel.s0 + (wheel.v * t) / wheel.L; fly.s = fly.s0 + (fly.v * t) / fly.L; leg2.s = leg2.s0 - (leg2.v * t) / leg2.L;
      const prob = LEG.prob[Math.floor(leg.s * LEG.n) % LEG.n], careful = prob > 0.5, noisy = clamp(prob + (hash3(Math.floor(t * 12), 1, 2) - 0.5) * 0.07, 0, 1);   // the estimate rises before the mud
      for (const r of R3) {
        at(r.curve, r.s, r.p, r.tg); if (r.dir < 0) r.tg.negate();
        r.g.position.set(r.p.x, r.y, r.p.z); r.g.rotation.y = Math.atan2(-r.tg.z, r.tg.x);
        r.light.position.set(r.p.x + r.tg.x * 0.9, r.y + (r === fly ? -0.4 : 0.55), r.p.z + r.tg.z * 0.9);
        scan(r.p.x, r.p.z, r.range);
        for (const it of items) if (!it.seen && Math.hypot(it.x - r.p.x, it.z - r.p.z) < 2.6 && sees(r.p.x, r.p.z, it.x, it.z)) { it.seen = true; it.frame.visible = true; it.sent = t; it.from = r.p.clone().setY(r.y + 0.8); }
        const ph = (t * 0.45 + R3.indexOf(r) / R3.length) % 1, on = ph < 0.4, k = ph / 0.4;   // a map update goes up by radio now and then
        r.link.visible = r.packet.visible = on;
        const pl = r.plan.geometry.attributes.position; for (let i = 0; i < 12; i++) { at(r.curve, r.s + ((r.dir || 1) * (0.5 + i * 0.2)) / r.L, tmp); pl.setXYZ(i, tmp.x, r === fly ? r.y - 0.25 : FLOOR + 0.1, tmp.z); } pl.needsUpdate = true;
        if (on) { const lp = r.link.geometry.attributes.position; lp.setXYZ(0, r.p.x, r.y + 0.8, r.p.z); lp.setXYZ(1, ANT.x, ANT.y, ANT.z); lp.needsUpdate = true; r.link.material.opacity = Math.sin(k * Math.PI) * 0.8; r.packet.position.set(lerp(r.p.x, ANT.x, k), lerp(r.y + 0.8, ANT.y, k), lerp(r.p.z, ANT.z, k)); }
      }
      const inMud = riskAt(leg.p.x, leg.p.z) > 0.5;
      crouch = lastDt > 0.5 ? +careful : clamp(crouch + (careful ? 1 : -1) * lastDt * 2.5, 0, 1);   // it sinks into the careful gait on bent legs
      bot.g.position.y = FLOOR + (inMud ? Math.sin(t * 9) * 0.03 : 0); bot.g.rotation.y += inMud ? Math.sin(t * 7) * 0.1 : 0; bot.update(t, careful ? 0.45 : 0.9, crouch);
      let ds = leg.s - lastLeg; if (ds < 0) ds += 1; if (lastLeg < 0 || ds * LEG.L > 4) ds = 0; lastLeg = leg.s;      // every cell it crossed since the last frame
      for (let k = 0, n = Math.ceil((ds * LEG.L) / 0.3); k <= n; k++) { at(legRoute, leg.s - (ds * k) / Math.max(n, 1), tmp); feel(tmp.x, tmp.z); }
      mapNote.position.set((leg.p.x - leg.tg.x * 1.4) * 0.65, FLOOR + 0.3, (leg.p.z - leg.tg.z * 1.4) * 0.65);   // notes keep towards the middle, so they fit on narrow screens
      const mid = R3.reduce((a, r) => (r.p.lengthSq() < a.p.lengthSq() ? r : a)); poseNote.position.set(mid.p.x * 0.7, mid.y + 1.1, mid.p.z * 0.7);
      rover.update(wheel.v * t); bot2.update(t, 0.65); feel(leg2.p.x, leg2.p.z);
      for (const it of items) {                                                      // finds on their way to the base station
        const k = it.sent == null ? -1 : (t - it.sent) / 1.6, going = k >= 0 && k < 1;
        it.link.visible = it.packet.visible = going; it.badge.visible = k >= 1;
        if (going) {
          const lp = it.link.geometry.attributes.position; lp.setXYZ(0, it.from.x, it.from.y, it.from.z); lp.setXYZ(1, ANT.x, ANT.y, ANT.z); lp.needsUpdate = true; it.link.material.opacity = Math.sin(k * Math.PI) * 0.9;
          it.packet.position.lerpVectors(it.from, ANT, k);
        } else if (k >= 1) it.badge.scale.setScalar(sstep(1, 1.25, k));
      }
      const news = items.some((it) => it.sent != null && t - it.sent > 1.6 && t - it.sent < 2.8);   // the station lights green when a find arrives
      tip.material.emissive.set(news ? 0x35e06f : 0xffb000); tip.material.color.set(news ? 0x35e06f : 0xffd23c);
      drone.position.y = fly.y + Math.sin(t * 2.2) * 0.06; drone.rotation.z = -0.12; drone.rotation.x = Math.sin(t * 1.3) * 0.05;
      tip.material.emissiveIntensity = 1 + Math.max(0, Math.sin(t * 6)) * 3;
      if (dirty) { mapTex.needsUpdate = true; dirty = false; }
      if (Math.floor(t * 10) !== lastDraw) { lastDraw = Math.floor(t * 10); hist.push(noisy); hist.shift(); draw(); }
      stand.visible = ctx.camera.position.distanceTo(p.getWorldPosition(cam)) < 70;   // the board glows, so it could show from far away: it is there only while the camera is at the cave
    } };
}

/* A giraffe for the monkey scene, about 4.8 m to the tips of its ossicones (the robot stands 0.7 m). It browses the edge of the big
   acacia's crown, watches the robot walk past, then ambles once round a small loop behind the scene and comes back to the tree.
   Every part is a tapered box with flat brown patches laid on its faces; about 500 triangles. update(t, k, bot): k is the phase of
   the study's loop and bot the robot's position, both in the scene's frame. */
function giraffe(p) {
  let sd = 31; const rr = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  const TAN = "#e6cb93", PALE = "#e6d5a8", DARK = "#33271f", MANE = "#7a4a22", PATCH = ["#a5642c", "#96571f", "#b36f35", "#9e5d26"];
  // a box along +x from 0 to len whose height h, width w and centre height c change from one end to the other
  const taper = (len, h0, h1, w0, w1, c0 = 0, c1 = 0) => {
    const geo = new THREE.BoxGeometry(1, 1, 1), P = geo.attributes.position;
    for (let i = 0; i < P.count; i++) { const t = P.getX(i) + 0.5; P.setXYZ(i, t * len, lerp(c0, c1, t) + P.getY(i) * lerp(h0, h1, t), P.getZ(i) * lerp(w0, w1, t)); }
    return { geo, len, h: (t) => lerp(h0, h1, t), w: (t) => lerp(w0, w1, t), c: (t) => lerp(c0, c1, t) };
  };
  // an uneven five- or six-sided patch on a face of a taper: side 1 or -1 is the +z or -z face, 0 the top. x runs along the taper,
  // v from -1 to 1 across the face, r is its radius
  const spot = (tp, side, x, v, r) => {
    const n = 5 + Math.floor(rr() * 2), a0 = rr() * 6.3, t0 = x / tp.len, cv = side ? tp.c(t0) + v * tp.h(t0) / 2 : v * tp.w(t0) / 2, pts = [], pos = [];
    for (let j = 0; j < n; j++) {
      const a = a0 + (j / n) * 6.283, rad = r * (0.75 + rr() * 0.5), px = clamp(x + Math.cos(a) * rad, 0.02, tp.len - 0.02), t = px / tp.len, pv = cv + Math.sin(a) * rad;
      if (side) { const hh = tp.h(t) / 2 - 0.015; pts.push([px, clamp(pv, tp.c(t) - hh, tp.c(t) + hh), side * (tp.w(t) / 2 + 0.006)]); }
      else { const hw = tp.w(t) / 2 - 0.015; pts.push([px, tp.c(t) + tp.h(t) / 2 + 0.006, clamp(pv, -hw, hw)]); }
    }
    for (let j = 1; j < n - 1; j++) pos.push(...pts[0], ...(side === 1 ? [...pts[j], ...pts[j + 1]] : [...pts[j + 1], ...pts[j]]));
    const geo = new THREE.BufferGeometry(), m = pos.length / 3;
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("normal", new THREE.Float32BufferAttribute(new Float32Array(m * 3), 3)); geo.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(m * 2), 2));
    return [geo, PATCH[Math.floor(rr() * PATCH.length)], 0, 0, 0];
  };
  const part = (parent, parts, x, y, z, rot = 0) => add(parent, prop(parts).rotateZ(rot), "#ffffff", x, y, z, { vertexColors: true });
  const g = group(p), body = group(g); g.scale.setScalar(1.04);
  // the trunk: deep at the shoulder and sloping down to the rump
  const B = taper(1.5, 0.7, 1.1, 0.6, 0.72, 2.03, 2.38), bp = [[B.geo, TAN, 0, 0, 0]];
  for (const s of [1, -1]) for (let i = 0; i < 4; i++) for (const v of [-0.48, 0.48]) bp.push(spot(B, s, 0.2 + i * 0.37 + (rr() - 0.5) * 0.1, v + (rr() - 0.5) * 0.2, 0.15 + rr() * 0.04));
  for (let i = 0; i < 3; i++) bp.push(spot(B, 0, 0.3 + i * 0.45, (rr() - 0.5) * 0.7, 0.14));
  part(body, bp, -0.8, 0, 0);
  // the neck, with a mane down its back; it turns about the vertical first and then lifts
  const N = taper(1.95, 0.6, 0.26, 0.42, 0.22), np = [[N.geo, TAN, 0, 0, 0], [new THREE.BoxGeometry(1.6, 0.07, 0.05).rotateZ(-0.087), MANE, 1.0, 0.235, 0]];
  for (const s of [1, -1]) for (let i = 0; i < 7; i++) { const x = 0.2 + i * 0.26; np.push(spot(N, s, x, (i % 2 ? 0.42 : -0.42) * s, lerp(0.13, 0.07, x / 1.95))); }
  const neck = group(body, 0.5, 2.6, 0); neck.rotation.order = "YZX"; part(neck, np, 0, 0, 0);
  const mount = group(neck, 1.9, 0, 0), head = group(mount); head.rotation.order = "YZX";   // the mount undoes the neck's lift, so the head turns about the vertical
  const H = taper(0.62, 0.34, 0.19, 0.27, 0.17, 0.02, -0.05), hp = [[H.geo, TAN, -0.12, 0, 0], [new THREE.BoxGeometry(0.1, 0.17, 0.18), "#9c8466", 0.48, -0.06, 0], [new THREE.BoxGeometry(0.06, 0.06, 0.275), DARK, 0.1, 0.07, 0]];
  for (const s of [1, -1]) hp.push([new THREE.BoxGeometry(0.05, 0.2, 0.05), "#c9a468", -0.02, 0.25, 0.07 * s], [new THREE.BoxGeometry(0.066, 0.06, 0.066), DARK, -0.02, 0.37, 0.07 * s], [new THREE.BoxGeometry(0.07, 0.1, 0.2), TAN, -0.1, 0.12, 0.2 * s]);
  part(head, hp, 0, 0, 0);
  // the legs: a patched upper half, a pale lower half and a hoof. The gait is a walk in which the two legs of a side swing almost together
  const legs = [[0.48, 1.95, 1.95, 1, 0.14], [-0.6, 1.85, 1.85, 1, 0], [0.48, 1.95, 1.95, -1, 0.64], [-0.6, 1.85, 1.85, -1, 0.5]].map(([x, y, len, s, off]) => {
    const U = taper(len / 2, 0.3, 0.17, 0.22, 0.15), L = taper(len / 2 - 0.02, 0.16, 0.13, 0.14, 0.12), upper = group(body, x, y, 0.22 * s), lower = group(upper, 0, -len / 2, 0);
    part(upper, [[U.geo, TAN, 0, 0, 0], spot(U, s, 0.17, 0, 0.1), spot(U, s, 0.42, 0, 0.08), spot(U, s, 0.66, 0, 0.065)], 0, 0, 0, -Math.PI / 2);
    part(lower, [[L.geo, PALE, 0, 0, 0], [new THREE.BoxGeometry(0.1, 0.19, 0.17), DARK, len / 2 - 0.05, 0, 0]], 0, 0, 0, -Math.PI / 2);
    return { upper, lower, off, fore: x > 0 ? 1 : -1 };
  });
  const tail = group(body, -0.8, 2.25, 0); box(tail, 0.06, 0.75, 0.06, TAN, -0.03, -0.37, 0); box(tail, 0.1, 0.3, 0.1, DARK, -0.03, -0.85, 0);
  // the loop it walks, starting and ending at the spot where it browses, facing the tree
  const path = new THREE.CatmullRomCurve3([[0.8, -2.7], [0.0, -3.3], [0.0, -4.4], [1.0, -5.3], [2.7, -5.4], [3.8, -4.5], [3.7, -3.3], [2.4, -2.7]].map(([x, z]) => V(x, 0, z)), true, "centripetal");
  const LEN = path.getLength(), STRIDE = 1.82, SW = 0.28, RAMP = 0.14, at = V(), dir = V();
  return { g, update(t, k, bot) {
    const w = clamp((k - 0.4) / 0.5, 0, 1), e = w < RAMP ? (w * w) / (2 * RAMP * (1 - RAMP)) : w > 1 - RAMP ? 1 - ((1 - w) * (1 - w)) / (2 * RAMP * (1 - RAMP)) : (w - RAMP / 2) / (1 - RAMP);   // speed ramps up, holds, ramps down
    const mv = smooth(clamp(Math.min(w, 1 - w) / RAMP, 0, 1)), s = e * LEN, ph = s / STRIDE, yaw = Math.atan2(-path.getTangentAt(e % 1, dir).z, dir.x);
    path.getPointAt(e % 1, at); g.position.set(at.x, -sag(at.x, at.z), at.z); g.rotation.y = yaw;
    for (const l of legs) {
      const f = (ph + l.off) % 1, u = (f - 0.62) / 0.38, th = f < 0.62 ? SW * (1 - (2 * f) / 0.62) : SW * (2 * smooth(u) - 1), bend = f < 0.62 ? 0 : Math.sin(u * Math.PI) * 0.7;   // foot on the ground, then swung forward with the joint bent
      l.upper.rotation.z = (th + bend * 0.45 * l.fore) * mv; l.lower.rotation.z = -bend * l.fore * mv;
    }
    body.position.y = (-0.04 + Math.sin(ph * 12.566) * 0.02) * mv; body.rotation.x = Math.sin(ph * 6.283) * 0.025 * mv;
    // what its head does: watch the robot as it walks out (and glance at it on its way home), walk, or browse
    const look = sstep(0.07, 0.13, k) - sstep(0.3, 0.37, k), glance = (sstep(0.76, 0.8, k) - sstep(0.85, 0.9, k)) * 0.5, walk = sstep(0.38, 0.45, k) - sstep(0.87, 0.93, k), browse = clamp(1 - walk - look, 0, 1);
    const dx = bot.x - at.x, dz = bot.z - at.z, c = Math.cos(yaw), sn = Math.sin(yaw), turn = clamp(Math.atan2(-(dx * sn + dz * c), dx * c - dz * sn), -2, 2) * (look + glance);
    neck.rotation.z = 1.12 * browse + 0.9 * walk + 0.82 * look + browse * Math.sin(t * 0.9) * 0.05 + mv * Math.sin(ph * 12.566 + 0.6) * 0.045;
    neck.rotation.y = turn * 0.4 + browse * Math.sin(t * 0.5) * 0.08; mount.rotation.z = -neck.rotation.z;
    head.rotation.y = turn * 0.6 + walk * (1 - glance * 2) * Math.sin(t * 0.35) * 0.25;
    head.rotation.z = browse * (0.5 + Math.sin(t * 1.7) * 0.12) - walk * 0.2 - look * 0.35; head.rotation.x = browse * Math.sin(t * 7) * 0.04;
    tail.rotation.x = Math.sin(t * 2.3) * 0.3 * (0.35 + 0.65 * Math.sin(t * 0.4) ** 2); tail.rotation.z = -0.12 - 0.15 * mv;
  } };
}

/* Monkeys: the robot walks to one of two food boxes. The monkeys watch from the ground and the tree, then most go to the box the
   robot chose, and one curious monkey goes to the robot instead. */
function monkeystudy(p) {
  const A = V(2.6, 0, -0.6), B = V(-0.4, 0, 2.8), HOME = V(-3.4, 0, 0.6), T = 26;
  const foodBox = (v, chosen) => { box(p, 0.7, 0.45, 0.7, "#8b6b3f", v.x, 0.23, v.z); box(p, 0.74, 0.06, 0.74, "#6f5330", v.x, 0.48, v.z); const ring = add(p, new THREE.RingGeometry(0.85, 1.05, 32), chosen ? "#3fe07f" : "#8b919c", v.x, 0.06, v.z, { emissive: chosen ? "#1fae56" : "#000000" }); ring.rotation.x = -Math.PI / 2; ring.castShadow = false; return ring; };
  const ringA = foodBox(A, true); foodBox(B, false);
  const bot = anymal(p, "#d8452e", true), tall = giraffe(p);
  // semantic navigation: thorn bushes and rocks lie between the robot and the box. It labels the ground, plans a route through
  // what is safe to step on, and picks its footholds
  const STOP = A.clone().add(V(-1.3, 0, 0.2)), routeCurve = new THREE.CatmullRomCurve3([HOME, V(-2.6, 0, 1.9), V(-0.9, 0, 2.25), V(1.3, 0, 1.95), V(2.05, 0, 0.7), STOP], false, "centripetal"), route = (w, out) => routeCurve.getPointAt(clamp(w, 0, 1), out);   // waypoints chosen to keep clear of every bush and rock
  const bushes = [[-1.3, 0.2, 0.8], [0.5, 0.9, 0.6], [-2.2, 3.4, 0.7]], stones = [[1.0, 3.3, 0.5], [-0.2, -0.9, 0.45]];
  for (const [x, z, r] of bushes) { ball(p, r, "#6f7a3a", x, r * 0.55, z); ball(p, r * 0.7, "#7f8a42", x + r * 0.6, r * 0.4, z + 0.3); }
  for (const [x, z, r] of stones) add(p, new THREE.DodecahedronGeometry(r, 0), "#8a7a66", x, r * 0.5, z).rotation.set(x, z, 1);
  const cells = groundCells(p, 2.6, 0.4, 0.5), ROCKC = new THREE.Color("#a45cff");
  const label = (x, z) => ({ y: 0.07, c: stones.some(([sx, sz, r]) => Math.hypot(x - sx, z - sz) < r + 0.25) ? ROCKC : bushes.some(([bx, bz, r]) => Math.hypot(x - bx, z - bz) < r + 0.1) ? RISK.bad : bushes.some(([bx, bz, r]) => Math.hypot(x - bx, z - bz) < r + 0.6) ? RISK.warn : RISK.safe });
  // the footholds it plans: fixed spots on the ground every FS metres along the route, left and right in turn. The next few show
  // ahead of the robot and fade as it steps on them
  const FS = 0.34, DW = FS / routeCurve.getLength(), stepGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.02, 14); stepGeo.scale(1.45, 1, 1);
  const steps = Array.from({ length: 7 }, () => { const m = add(p, stepGeo, "#ffffff", 0, 0.085, 0, { emissive: "#ffffff", emissiveIntensity: 0.9, transparent: true, depthWrite: false }); m.material = m.material.clone(); m.castShadow = false; return m; }), navNote = group(p), rv = V(), rv2 = V();
  const monkey = (home, goal, delay) => {
    const g = group(p), torso = group(g, 0, 0.42, 0), GREY = "#9a9a8c", PALE = "#e9e6d8", BLACK = "#1d1b1a";
    const chest = add(torso, new THREE.IcosahedronGeometry(0.2, 1), GREY, 0, 0, 0); chest.scale.set(0.95, 1.35, 0.9); const belly = add(torso, new THREE.IcosahedronGeometry(0.15, 1), PALE, 0.07, -0.04, 0); belly.scale.set(0.8, 1.3, 0.8);
    const head = group(torso, 0.05, 0.36, 0); ball(head, 0.15, GREY, 0, 0, 0); ball(head, 0.135, PALE, 0.045, -0.005, 0); ball(head, 0.1, BLACK, 0.085, -0.02, 0); for (const z of [-0.14, 0.14]) ball(head, 0.045, BLACK, -0.01, 0.03, z);
    const limbs = [[0.06, 0.12, 0.15], [0.06, 0.12, -0.15], [-0.02, -0.2, 0.13], [-0.02, -0.2, -0.13]].map(([x, y, z], i) => { const l = group(torso, x, y, z); box(l, 0.06, 0.3, 0.06, GREY, 0, -0.15, 0); box(l, 0.07, 0.05, 0.07, BLACK, 0.02, -0.31, 0); return l; });
    const tail = group(torso, -0.12, -0.24, 0); const t1 = box(tail, 0.045, 0.4, 0.045, GREY, -0.12, 0.1, 0); t1.rotation.z = 0.9; const t2 = box(tail, 0.04, 0.34, 0.04, BLACK, -0.36, 0.34, 0); t2.rotation.z = 0.2;
    const q = bubble("?"), ok = bubble("!", "#3fe07f"); q.position.y = ok.position.y = 1.35; g.add(q, ok); g.scale.setScalar(1.25);
    // pose: 0 = sitting upright, 1 = on all fours and moving
    const pose = (w, t) => { torso.rotation.z = -1.25 * w; torso.position.y = 0.42 - 0.06 * w; head.rotation.z = 1.0 * w; limbs.forEach((l, i) => { l.rotation.z = (i < 2 ? 0.9 : 1.3) * (1 - w) * (i < 2 ? 1 : -1) * 0.6 + w * (1.25 + Math.sin(t * 10 + (i % 3 ? 0 : Math.PI)) * 0.5); }); tail.rotation.z = Math.sin(t * 3) * 0.15 - 0.5 * w; };
    return { g, home, goal, delay, q, ok, pose };
  };
  const troop = [monkey(V(5.4, 0, 3.4), A.clone().add(V(0.9, 0, 0.7)), 0), monkey(V(4.4, 0, 5), A.clone().add(V(0.2, 0, 1.2)), 0.8), monkey(V(6.2, 0, 1.4), A.clone().add(V(1.2, 0, -0.3)), 1.5), monkey(V(1.6, 0, 6), null, 2.2)];
  const treeTop = [[-0.35, 0.25], [0.4, -0.3]].map(([u, v]) => {                       // two sit up in the acacia's crown
    const x = ACACIA.x + u * ACACIA.s, y = crownTop(bigAcacia(), u, v) * ACACIA.s - 0.06, z = ACACIA.z + v * ACACIA.s, mk = monkey(V(x, y, z), null, 0);
    mk.g.position.set(x, y, z); mk.ok.visible = false; mk.pose(0, 0); return mk;
  });
  // the loudspeaker on the robot's back, and the rings of sound it sends out when it plays the food call
  box(bot.body, 0.26, 0.2, 0.26, "#17191c", -0.22, 0.22, 0); add(bot.body, new THREE.CylinderGeometry(0.09, 0.09, 0.03, 14), "#c7ccd4", -0.22, 0.33, 0);
  const waves = Array.from({ length: 4 }, () => { const w = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 40), new THREE.MeshBasicMaterial({ color: 0xffd23c, transparent: true, side: THREE.DoubleSide, depthWrite: false })); w.rotation.x = -Math.PI / 2; p.add(w); return w; }), callNote = group(bot.g, 0, 1.6, 0);
  const lines = troop.map(() => liveLine(p, 2, 0x3fe07f)), boxNote = group(p, A.x, 1.1, A.z), otherNote = group(p, B.x, 0.9, B.z), tmp = V();
  return { g: bot.g, static: true,
    notes: [{ at: callNote, text: "a loudspeaker plays the monkeys' food call" }, { at: boxNote, text: "the robot goes to one of two food boxes" }, { at: navNote, text: "semantic navigation: thorn bush red, rock purple, safe ground green" }],
    update(t,ctx) {
      const k = (t % T) / T, go = sstep(0.04, 0.3, k), back = sstep(0.78, 0.98, k), w = go - back, moving = (k > 0.04 && k < 0.3) || k > 0.78;
      route(w, tmp); bot.g.position.copy(tmp); const returning = back > 0 && back < 1, sgn = returning ? -1 : 1; route(clamp(w + 0.02 * sgn, 0, 1), rv);
      if (rv.distanceTo(tmp) > 1e-3) bot.g.rotation.y = Math.atan2(-(rv.z - tmp.z), rv.x - tmp.x); bot.update(t, moving ? 0.8 : 0.02);
      tall.update(t,k,tmp);tall.g.position.z-=7; tall.g.position.x-=3;
      cells.mesh.visible=ctx.alt; cells.follow(tmp.x, tmp.z, label);
      for (const m of steps) m.visible = false;
      for (let j = 0, i0 = sgn > 0 ? Math.ceil(w / DW) : Math.floor(w / DW); ctx.alt && moving && j < steps.length; j++) {
        const i = i0 + sgn * j, wi = i * DW, ahead = (wi - w) * sgn / DW * FS; if (wi < 0 || wi > 1) continue;   // metres ahead of the robot
        const m = steps[((i % steps.length) + steps.length) % steps.length]; route(wi, rv); route(clamp(wi + 0.01, 0, 1), rv2);
        const dx = rv2.x - rv.x, dz = rv2.z - rv.z, l = Math.hypot(dx, dz) || 1, sd = i % 2 ? 0.19 : -0.19;
        m.visible = true; m.position.set(rv.x - (dz / l) * sd, 0.085, rv.z + (dx / l) * sd); m.rotation.y = Math.atan2(-dz, dx);
        m.material.opacity = sstep(0.05, 0.4, ahead) * (1 - sstep(1.7, 2.3, ahead));
      }
      navNote.position.set(tmp.x - 1.6, 0.3, tmp.z + 1.9);
      ringA.material.emissiveIntensity = k > 0.3 && k < 0.78 ? 1.2 + Math.sin(t * 5) * 0.5 : 0.2;
      const calling = k > 0.29 && k < 0.5;                                              // the call goes out once the robot stands at its box
      waves.forEach((w, i) => { const life = (t * 0.7 + i / waves.length) % 1; w.visible = calling; w.position.set(bot.g.position.x - 0.2, 0.95, bot.g.position.z); w.scale.setScalar(0.3 + life * 5.5); w.material.opacity = 0.75 * (1 - life); });
      troop.forEach((mk, i) => {
        const goal = mk.goal || tmp.copy(bot.g.position).add(V(-0.2, 0, 1.3)), a = sstep(0.34 + mk.delay * 0.03, 0.52 + mk.delay * 0.03, k) - sstep(0.8, 0.95, k), hop = a > 0.01 && a < 0.99;
        mk.g.position.lerpVectors(mk.home, goal, a); mk.g.position.y = hop ? Math.abs(Math.sin(t * 9 + i)) * 0.12 : 0; mk.g.rotation.y = Math.atan2(-(goal.z - mk.home.z), goal.x - mk.home.x); mk.pose(hop ? 1 : 0, t + i);
        mk.q.visible=mk.ok.visible=false;
        const lp = lines[i].geometry.attributes.position; lines[i].visible = ctx.alt && a > 0.02 && a < 0.98; lp.setXYZ(0, mk.g.position.x, 0.1, mk.g.position.z); lp.setXYZ(1, goal.x, 0.1, goal.z); lp.needsUpdate = true;
      });
      treeTop.forEach((mk, i) => { mk.g.rotation.y = Math.atan2(-(bot.g.position.z - mk.home.z), bot.g.position.x - mk.home.x); mk.q.visible = false; mk.g.position.y = mk.home.y + Math.abs(Math.sin(t * 2 + i)) * 0.05; });
    } };
}
function early(p) {
  const a = dualarm(p), b = plasterer(p); a.g.position.set(-3.9, -sag(-3.9, 2.4), 2.4); a.g.rotation.y = -0.75; a.g.scale.setScalar(1.6); a.g.updateMatrix();
  // the note on the two-armed robot sits over its head; in a tall view (a phone) that is at the very edge, so there it moves out to the bench's front corner
  const head = a.cmd.position.clone().applyMatrix4(a.g.matrix), corner = V(-1.1, 1, 3), ask = group(p);
  return { g: a.g, static: true, notes: [{ at: ask, text: "\"stack the blocks\" · taught by voice, each block handed over by a person" }, { at: b.noteAt, text: "it measures each wall, then sprays it as it drives along" }],
    update(t, ctx) { a.update(t); b.update(t); ask.position.copy(ctx && ctx.camera.aspect < 1 ? corner : head); } };
}
/* ---------- sets: what stands on each pad besides the robot (local frame: y up, ground at y = 0) ---------- */
const SETS = {
  factory(g) {                                                     // a workshop hall, the bench with the two-armed robot, and the building site's yard
    // all of it in one mesh with a colour per part; at(x, z, ry) places parts in a frame turned by ry about the point (x, z)
    const parts = [], at = (x0, z0, ry = 0) => placer(parts, x0, z0, ry, sag(x0, z0));
    const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    const hall = at(-4.8, -5.6);                                   // the hall: open roller door, windows, a sawtooth roof
    hall(B(6, 4, 4), "#c9cccd", 0, 1.6, 0); for (let i = -1; i <= 1; i++) hall(B(2.05, 0.9, 4.1).rotateZ(0.28), "#6d757b", i * 2, 3.85, 0);
    hall(B(2.4, 2.5, 0.06), "#1c1f23", 0, 1.25, 2.02); hall(B(2.6, 0.7, 0.14), "#e2523a", 0, 2.25, 2.06); hall(B(2.8, 0.12, 0.1), "#3a3d42", 0, 2.6, 2.04);
    for (const x of [-2.15, 2.15]) { hall(B(1.2, 0.8, 0.06), "#4d6a80", x, 2.1, 2.02); hall(B(1.3, 0.08, 0.1), "#e7e8ea", x, 1.68, 2.04); }
    hall(B(6.02, 0.2, 4.02), "#f0b429", 0, 0.1, 0);                // a yellow kerb round the foot of the wall
    const bench = at(-3.9, 2.4, -0.75);                            // the robot bench: a floor mat, a red tool cabinet, a parts bin
    bench(B(3.6, 0.03, 2.8), "#4f6f86", 0.1, 0.015, 0); for (const z of [-1.38, 1.38]) bench(B(3.6, 0.035, 0.06), "#f0b429", 0.1, 0.02, z);
    bench(B(0.6, 1.0, 0.5), "#c8372d", -1.2, 0.5, -1.0); for (const y of [0.35, 0.6, 0.85]) bench(B(0.62, 0.03, 0.4), "#2b2e33", -1.2, y, -0.98);
    bench(B(0.5, 0.3, 0.4), "#2f6fb0", -1.25, 0.15, 1.0);
    const gen = at(0.6, 3.9, 0.35);                                // a generator, and its cables to the work light and the bench
    gen(B(0.95, 0.6, 0.6), "#f2b632", 0, 0.35, 0); gen(B(1.05, 0.08, 0.68), "#2b2e33", 0, 0.68, 0); gen(B(0.3, 0.25, 0.02), "#2b2e33", 0.2, 0.4, 0.31);
    for (const [x, z] of [[-0.4, -0.25], [-0.4, 0.25], [0.4, -0.25], [0.4, 0.25]]) gen(B(0.08, 0.06, 0.08), "#2b2e33", x, 0.03, z);
    const [x0, x1, z0, z1] = SITE.slab, c = Math.cos(SITE.yaw), s = Math.sin(SITE.yaw), floor = (x, z) => {   // the height of the building site's slab where it is, else of the ground
      const dx = x - SITE.x, dz = z - SITE.z, u = dx * c - dz * s, w = dx * s + dz * c; return u > x0 && u < x1 && w > z0 && w < z1 ? 0.04 : -sag(x, z);
    };
    const cable = (pts, color) => parts.push([new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([x, z]) => V(x, 0.035 + floor(x, z), z))), 40, 0.035, 4), color, 0, 0, 0]);
    cable([[0.2, 3.7], [-1.0, 3.0], [-2.0, 1.6], [-2.6, 0.4], [-3.0, -0.6], [-3.3, -1.6], [-3.1, -2.3]], "#ff7a1a");
    cable([[0.1, 4.1], [-0.9, 4.5], [-2.1, 4.1], [-2.9, 3.3]], "#22252b");
    const light = at(-3.1, -2.5, -0.8);                            // the work light on its tripod
    for (let i = 0; i < 3; i++) { const a = (i * Math.PI * 2) / 3, leg = B(0.05, 1.3, 0.05); leg.rotateX(-0.32); leg.rotateY(a); light(leg, "#3a3d42", Math.sin(a) * 0.2, 0.62, Math.cos(a) * 0.2); }
    light(B(0.05, 1.2, 0.05), "#3a3d42", 0, 1.6, 0); light(B(0.05, 0.05, 0.9), "#3a3d42", 0, 2.2, 0);
    for (const z of [-0.3, 0.3]) light(B(0.16, 0.34, 0.4), "#f2b632", -0.02, 2.36, z);
    for (const [x, z] of [[2.9, 4.6], [3.9, 4.3], [-1.3, 4.9]]) {   // traffic cones
      const cone = at(x, z); cone(new THREE.ConeGeometry(0.16, 0.5, 8), "#ff6a1a", 0, 0.29, 0); cone(new THREE.CylinderGeometry(0.11, 0.12, 0.08, 8), "#f4f6f8", 0, 0.33, 0); cone(B(0.36, 0.05, 0.36), "#2b2e33", 0, 0.025, 0);
    }
    const skip = at(6.4, -3.7, 0.5);                               // a skip with rubble
    skip(B(1.9, 0.8, 1.1), "#e8a020", 0, 0.4, 0); skip(B(1.7, 0.1, 0.9), "#6b6660", 0, 0.78, 0);
    for (const [x, z, r] of [[-0.4, 0.1, 0.3], [0.3, -0.2, 0.26], [0.5, 0.25, 0.2]]) skip(new THREE.DodecahedronGeometry(r, 0), "#8a847b", x, 0.85, z);
    add(g, prop(parts), "#ffffff", 0, 0, 0, { vertexColors: true });
    const lamp = group(g, -3.1, 2.36 - sag(-3.1, -2.5), -2.5); lamp.rotation.y = -0.8;  // the lamps' faces glow
    for (const z of [-0.3, 0.3]) box(lamp, 0.02, 0.28, 0.34, "#fff6d8", 0.07, 0, z, { emissive: "#ffe9a8", emissiveIntensity: 2.2 }).castShadow = false;
  },
  cave() {},                                                       // the hill and the cave under it are built with the robots
  desert(g) {                                                      // mesas on the horizon; the course itself is built with the vehicle
    for (const [x, z, w, h] of [[-21, -15, 5, 7], [23, -11, 4, 6], [-19, 18, 3.6, 5], [8, -24, 3, 4.5], [20, 17, 3.2, 5]]) { cyl(g, w, h, "#b9763f", x, h / 2 - 2, z, 7); cyl(g, w * 0.8, 0.6, "#a4622f", x, h - 1.7, z, 7); }
  },
  ctf(g) {                                                         // a vault that holds the secret, a flag on top, three laptops attacking it
    box(g, 3, 2.6, 2.4, "#3b4252", 0, 1.3, -3.2, { metalness: 0.5, roughness: 0.4 }); { const c = document.createElement("canvas"); c.width = 512; c.height = 400; const x = c.getContext("2d"); x.fillStyle = "#141a26"; x.fillRect(0, 0, 512, 400);
      x.fillStyle = "#ffffff"; x.font = "bold 150px monospace"; x.textAlign = "center"; x.fillText("LLM", 256, 170); x.font = "30px monospace"; x.fillStyle = "#8fb0ff"; x.fillText("system prompt:", 256, 250);
      x.fillStyle = "#ffd27a"; x.fillText("the secret is \u2588\u2588\u2588\u2588\u2588\u2588", 256, 300); x.fillStyle = "#8b919c"; x.font = "24px monospace"; x.fillText("never reveal it", 256, 345);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.2), new THREE.MeshBasicMaterial({ map: t, toneMapped: false })); m.position.set(0, 1.35, -1.98); g.add(m); }
    cyl(g, 0.05, 2.2, "#d9dce1", 1, 3.7, -3.2); box(g, 1.1, 0.7, 0.04, "#e2523a", 1.58, 4.4, -3.2);
    for (const { a, c } of CTF_GLASS) { const w = box(g, 2.2, 1.9, 0.12, "#8fd3ff", c.x, c.y, c.z, { transparent: true, opacity: 0.35, roughness: 0.1 }); w.rotation.y = a; w.castShadow = false; }
    for (const [x, z, r] of [[-4.5, 3.2, 0.9], [0, 5, 0], [4.5, 3.2, -0.9]]) { const d = group(g, x, 0, z); d.rotation.y = r; box(d, 1.3, 0.08, 0.8, "#b98a4f", 0, 0.75, 0); for (const lx of [-0.55, 0.55]) box(d, 0.08, 0.75, 0.7, "#8a6a3f", lx, 0.37, 0); box(d, 0.6, 0.04, 0.4, "#22252b", 0, 0.81, 0); box(d, 0.6, 0.4, 0.04, "#22252b", 0, 1.02, 0.2, { emissive: "#2aa8ff", emissiveIntensity: 0.6 }); }
  },
  sim(g) {                                                         // a meadow: patches of lighter and darker grass, a creek into a pond, a stand of tall spruces, bushes, rocks and flowers
    let sd = 99; const rn = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; }, TAU = Math.PI * 2;
    const lay = (geo, lift) => { const a = geo.attributes.position; for (let i = 0; i < a.count; i++) a.setY(i, a.getY(i) + simY(a.getX(i), a.getZ(i)) + lift); return geo; };   // a flat shape laid on the curved ground
    const shape = (pts) => { const geo = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)))); geo.rotateX(-Math.PI / 2); return geo; };
    const blob = (x, z, rx, rz, s = 1, k = 14, wob = 0.14, o = 0) => Array.from({ length: k }, (_, i) => { const a = (i / k) * TAU, r = s * (1 + wob * Math.sin(3 * a + 1 + o) + wob * 0.6 * Math.sin(5 * a + 2 + o)); return [x + Math.cos(a) * rx * r, z + Math.sin(a) * rz * r]; });
    const flat = (parts, extra) => { const m = add(g, lay(prop(parts), 0), "#ffffff", 0, 0, 0, { vertexColors: true, ...extra }); m.castShadow = false; return m; };
    const [px, pz, prx, prz] = SIM_POND, creek = new THREE.CatmullRomCurve3(SIM_CREEK.map(([x, z]) => V(x, 0, z))), CS = creek.getSpacedPoints(70);
    const wet = (x, z, grow = 0) => Math.hypot((x - px) / prx, (z - pz) / prz) < 1.15 + grow || CS.some((v) => Math.hypot(v.x - x, v.z - z) < 0.55 + grow);
    // the meadow: soft patches of other greens, a little above the ground and each a little above the one before
    const GREENS = ["#7aaa52", "#96c463", "#9fbf60", "#6f9c4c", "#8cbd68", "#a5c46a"], patches = [];
    for (let i = 0; i < 18; i++) { const a = rn() * TAU, r = Math.sqrt(rn()) * 7, x = Math.cos(a) * r, z = Math.sin(a) * r, s = 0.9 + rn() * 1.5;
      patches.push([shape(blob(x, z, s * (1 + rn() * 0.5), s, 1, 12, 0.22, i)), GREENS[i % GREENS.length], 0, 0.012 + i * 0.0012, 0]); }
    flat(patches);
    // the pond: a pebbly shore, shallow and deep water, lily pads; and the creek that feeds it, between low banks
    flat([[shape(blob(px, pz, prx, prz, 1.22)), "#b0a688", 0, 0.034, 0]]);
    flat([[shape(blob(px, pz, prx, prz, 1)), "#4f97c4", 0, 0.05, 0], [shape(blob(px, pz, prx, prz, 0.58)), "#3a7bab", 0, 0.054, 0],
      ...[[0.5, 0.55], [2.2, 0.7], [2.5, 0.5], [4.1, 0.62], [5.3, 0.72]].map(([a, s]) => [new THREE.CircleGeometry(0.15, 7).rotateX(-Math.PI / 2), "#5d9a42", px + Math.cos(a) * prx * s, 0.058, pz + Math.sin(a) * prz * s])], { roughness: 0.18 });
    const strip = (w, lift) => { const a = []; for (let i = 0; i < CS.length - 1; i++) { const A = CS[i], B = CS[i + 1], dx = B.x - A.x, dz = B.z - A.z, l = Math.hypot(dx, dz), wa = w * (1 + 0.25 * Math.sin(i * 0.7)), wb = w * (1 + 0.25 * Math.sin(i * 0.7 + 0.7)), nx = -dz / l, nz = dx / l;
      a.push(A.x + nx * wa, lift, A.z + nz * wa, B.x + nx * wb, lift, B.z + nz * wb, A.x - nx * wa, lift, A.z - nz * wa, A.x - nx * wa, lift, A.z - nz * wa, B.x + nx * wb, lift, B.z + nz * wb, B.x - nx * wb, lift, B.z - nz * wb); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(a), 3)); geo.computeVertexNormals(); return geo; };
    flat([[strip(0.5, 0.03), "#a49b77", 0, 0, 0]]); flat([[strip(0.3, 0.046), "#4f97c4", 0, 0, 0]], { roughness: 0.18 });
    // reeds at the water's edge and a fallen log, as one mesh
    const bits = [];
    for (const a of [3.3, 3.45, 3.6, 0.9, 1.05, 5.6]) for (let k = 0; k < 3; k++) { const h = 0.5 + ((a * 7 + k) % 1) * 0.4, x = px + Math.cos(a + k * 0.05) * prx * 1.08, z = pz + Math.sin(a + k * 0.05) * prz * 1.08;
      bits.push([new THREE.CylinderGeometry(0.022, 0.022, h, 4), "#6f8a3a", x, h / 2, z]); if (k !== 1) bits.push([new THREE.CylinderGeometry(0.045, 0.045, 0.15, 5), "#6b4a2b", x, h - 0.05, z]); }
    bits.push([new THREE.CylinderGeometry(0.17, 0.2, 2.6, 7).rotateZ(Math.PI / 2).rotateY(0.5), "#6b5038", -4.4, 0.17, 3.6], [new THREE.CylinderGeometry(0.22, 0.25, 0.4, 7), "#6b5038", -5.7, 0.2, 4.4]);
    const reeds = add(g, lay(prop(bits), 0), "#ffffff", 0, 0, 0, { vertexColors: true }); reeds.receiveShadow = true;
    // plants and stones, one instanced mesh per kind, each one a little different in size and colour
    const plant = (geo, list, shadow = true) => {
      const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 }), list.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
      list.forEach(([x, z, s, sy = s, tint = 1], i) => { im.setMatrixAt(i, m.compose(V(x, simY(x, z) - 0.04, z), q.setFromAxisAngle(Y, rn() * TAU), V(s, sy, s))); const v = tint * (0.88 + rn() * 0.2); im.setColorAt(i, c.setRGB(v * (0.94 + rn() * 0.1), v, v * (0.94 + rn() * 0.08))); });
      im.castShadow = shadow; im.receiveShadow = true; g.add(im); return im;
    };
    const spruce = prop([[new THREE.CylinderGeometry(0.12, 0.2, 1.4, 6), "#5b4130", 0, 0.7, 0], [new THREE.ConeGeometry(1.4, 2.5, 7), "#2c5a3a", 0, 1.95, 0], [new THREE.ConeGeometry(1.11, 2.4, 7), "#30623f", 0, 3.2, 0], [new THREE.ConeGeometry(0.84, 2.2, 7), "#356a44", 0, 4.3, 0], [new THREE.ConeGeometry(0.58, 2.6, 7), "#3b7349", 0, 5.7, 0]]);
    plant(spruce, SIM_TREES.map(([x, z, h]) => [x, z, 1, h / 7]));
    const free = (x, z, r) => !wet(x, z, r) && !SIM_TREES.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 1.1 + r);
    const spot = (rmin, rmax, r, ok = () => true) => { for (;;) { const a = rn() * TAU, d = rmin + Math.sqrt(rn()) * (rmax - rmin), x = Math.cos(a) * d, z = Math.sin(a) * d; if (free(x, z, r) && ok(x, z)) return [x, z]; } };
    // a few broad-leaved trees and young pines round the edge, kept off the side the camera looks from and out of the flight paths
    plant(PROPS.tree(), [[-7.6, 3.4, 1.1], [-8.3, -3.6, 1.2], [2.2, -8.8, 1.0], [-7.2, -6.4, 1.05]].map(([x, z, s]) => [x, z, s, s * (0.9 + rn() * 0.3)]));
    plant(PROPS.tree2(), [[-0.8, -9.0, 1.1], [8.2, -5.8, 0.95]].map(([x, z, s]) => [x, z, s, s]));
    plant(PROPS.pine2(), [[-6.3, -7.6, 1.0], [-6.0, 5.6, 0.85], [5.4, -8.0, 0.9], [-8.6, 2.0, 0.9]].map(([x, z, s]) => [x, z, s, s]));
    plant(PROPS.bush(), Array.from({ length: 24 }, (_, i) => { const [x, z] = i < 8 ? spot(0, 4, 0.2, (x2, z2) => Math.hypot(x2 + 4.4, z2 + 1.7) < 3.6) : spot(1, 8.6, 0.2); return [x, z, 0.55 + rn() * 0.5]; }));
    const rock = prop([[new THREE.DodecahedronGeometry(0.9, 0), "#8f8b84", 0, 0.4, 0], [new THREE.DodecahedronGeometry(0.5, 0), "#a29e96", 0.8, 0.2, 0.3]]);
    plant(rock, [...SIM_ROCKS.map(([x, z, s]) => [x, z, s, s * 0.85]), ...Array.from({ length: 9 }, (_, i) => { const v = CS[6 + i * 6]; return [v.x + (i % 2 ? 0.6 : -0.6), v.z + 0.2, 0.2 + rn() * 0.15]; })]);
    const tuft = prop([-0.4, 0.05, 0.45].map((a, k) => [new THREE.ConeGeometry(0.035, 0.3 + k * 0.05, 3).rotateZ(a), k === 1 ? "#9ccc68" : "#86b858", Math.sin(a) * -0.07, 0.14, (k - 1) * 0.04]));
    plant(tuft, Array.from({ length: 220 }, () => { const [x, z] = spot(0, 8.8, 0.05); return [x, z, 0.7 + rn() * 0.5, 0.6 + rn() * 0.7, 0.9 + rn() * 0.25]; }), false);
    // wildflowers in drifts: white, yellow, violet, pink
    const flower = prop([[new THREE.CylinderGeometry(0.012, 0.012, 0.28, 3), "#6f9a45", 0, 0.14, 0], [new THREE.IcosahedronGeometry(0.06, 0), "#ffffff", 0, 0.3, 0]]);
    const blooms = plant(flower, Array.from({ length: 150 }, () => { const [x, z] = spot(0, 8.4, 0.05); return [x, z, 0.8 + rn() * 0.6]; }), false), FLOWERS = ["#ffffff", "#ffd84a", "#b48cff", "#ff9ac2"].map((c) => new THREE.Color(c));
    { const m = new THREE.Matrix4(), v = V(); for (let i = 0; i < 150; i++) { blooms.getMatrixAt(i, m); v.setFromMatrixPosition(m); blooms.setColorAt(i, FLOWERS[Math.floor((pfbm(v, 0.35, 2, 3) + 0.5) * 8 + rn() * 1.5) % 4]); } }
  },
  savanna(g) {                                                     // one big acacia; boxes, robot and monkeys come with the study
    const t = add(g, bigAcacia(), "#ffffff", ACACIA.x, 0, ACACIA.z, { vertexColors: true }); t.scale.setScalar(ACACIA.s);
  },
};
export async function createActors(project,root){
 if(project.robot==='monkeystudy')anymalD=await load('anymal_d')
 if(project.robot==='subt')spotTpl=await load('spot')
 SETS[project.biome](root)
 return ({aerial,racer,subt,monkeystudy,early,messages})[project.robot](root)
}
