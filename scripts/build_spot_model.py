#!/usr/bin/env python3
"""Build site/projects/models/spot.glb, the Spot robots in the cave on the projects planet, from the RAI Institute's robot description.

Source: https://github.com/bdaiinstitute/spot_description (MIT; its license is copied next to the model as
LICENSE-spot.txt). This is a one-off tool, not part of the daily workflow:

  git clone --depth 1 https://github.com/bdaiinstitute/spot_description /tmp/spot_description
  pip install trimesh numpy
  python scripts/build_spot_model.py /tmp/spot_description

The model keeps the body and the four legs (no arm, no payload), reduced to about 9000 triangles, with one flat colour per material:
the yellow shells ("shell", painted in the robot's colour by planet.js) and the black plastic. The layout matches
anymal_d.glb: for every joint a node F_<joint> at the joint's place and, inside it, J_<joint>, which planet.js turns
about the axis in that node's extras. The scene's extras hold the colours, a standing and a crouched pose with the
height of the body in each, and which way each hip swing moves a foot forward and each knee bend lifts it.
"""
from __future__ import annotations

import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
import trimesh
from trimesh.transformations import rotation_matrix, translation_matrix

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "site" / "projects" / "models"
LEGS = {"LF": "front_left", "RF": "front_right", "LH": "rear_left", "RH": "rear_right"}
JOINTS = {"HAA": "hip_x", "HFE": "hip_y", "KFE": "knee"}          # the names planet.js uses for ANYmal, and Spot's own
LINKS = {"HAA": "hip", "HFE": "upper_leg", "KFE": "lower_leg"}    # the link each joint moves
FACES = {"body": 3600, "hip": 350, "upper_leg": 650, "lower_leg": 400}   # triangles kept per part
COLOURS = {"shell": "#e3c53a", "black": "#1d1f23"}
MATERIAL = {"wrap": "shell", "BlackAbs": "black"}
FOOT = np.array([0.0, 0.0, -0.3365]), 0.036                        # the foot ball in the lower leg's frame, and its radius
STAND, CROUCH = (0.0, 0.85, -1.6), (0.0, 1.0, -1.9)             # hip_x, hip_y, knee in radians: knees point backwards on all four legs


def load_obj(path: Path) -> dict[str, trimesh.Trimesh]:
    """One OBJ file as one mesh per material, without normals or texture coordinates."""
    verts, faces, mtl = [], {}, None
    for line in path.read_text().splitlines():
        if line.startswith("v "):
            verts.append([float(v) for v in line.split()[1:4]])
        elif line.startswith("usemtl "):
            mtl = line.split()[1]
        elif line.startswith("f "):
            idx = [int(tok.split("/")[0]) - 1 for tok in line.split()[1:]]
            faces.setdefault(mtl, []).extend([idx[0], idx[k], idx[k + 1]] for k in range(1, len(idx) - 1))
    out = {}
    for name, f in faces.items():
        mesh = trimesh.Trimesh(np.array(verts), np.array(f), process=False)
        mesh.remove_unreferenced_vertices()
        mesh.merge_vertices()
        out[name] = mesh
    return out


def reduce(mesh: trimesh.Trimesh, want: int) -> trimesh.Trimesh:
    """At most `want` triangles, by merging the vertices in each cell of a grid: the vendor's meshes are many open shells,
    which quadric decimation leaves almost untouched. The grid is as fine as the budget allows."""
    def cluster(cell: float) -> trimesh.Trimesh:
        _, inv = np.unique(np.round(mesh.vertices / cell).astype(np.int64), axis=0, return_inverse=True)
        inv = inv.reshape(-1)
        pos, cnt = np.zeros((inv.max() + 1, 3)), np.zeros(inv.max() + 1)
        np.add.at(pos, inv, mesh.vertices); np.add.at(cnt, inv, 1)
        f = inv[mesh.faces]
        f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
        f = f[np.sort(np.unique(np.sort(f, axis=1), axis=0, return_index=True)[1])]
        out = trimesh.Trimesh(pos / cnt[:, None], f, process=False)
        out.remove_unreferenced_vertices()
        return out
    if len(mesh.faces) <= want:
        return mesh
    lo, hi = 0.001, 0.08
    for _ in range(14):
        mid = (lo + hi) / 2
        if len(cluster(mid).faces) > want:
            lo = mid
        else:
            hi = mid
    return cluster(hi)


def main(src: Path) -> None:
    pkg = src / "spot_description"
    xml = (pkg / "urdf" / "spot_macro.xacro").read_text().replace("${tf_prefix}", "")
    joints = {j.get("name"): j for j in ET.fromstring(xml).iter("joint") if j.get("type") == "revolute"}
    frames, axes = {}, {}
    for l, leg in LEGS.items():
        for k, name in JOINTS.items():
            j = joints[f"{leg}_{name}"]
            frames[f"{l}_{k}"] = translation_matrix([float(v) for v in j.find("origin").get("xyz").split()])
            axes[f"{l}_{k}"] = [float(v) for v in j.find("axis").get("xyz").split()]

    scene = trimesh.Scene()
    scene.graph.update(frame_from=scene.graph.base_frame, frame_to="spot", matrix=rotation_matrix(-np.pi / 2, [1, 0, 0]))   # URDF is z-up, three.js y-up
    scene.graph.update(frame_from="spot", frame_to="base", matrix=np.eye(4))
    for l in LEGS:
        parent = "base"
        for k in JOINTS:
            n = f"{l}_{k}"
            scene.graph.update(frame_from=parent, frame_to="F_" + n, matrix=frames[n])
            scene.graph.update(frame_from="F_" + n, frame_to="J_" + n, matrix=np.eye(4))
            parent = "J_" + n

    total = 0
    def add(seg: str, fname: str, budget: int) -> None:
        nonlocal total
        parts = load_obj(pkg / "meshes" / "base" / "visual" / fname)
        n_all = sum(len(m.faces) for m in parts.values())
        for mtl, mesh in parts.items():
            want = max(40, round(budget * len(mesh.faces) / n_all))
            mesh = reduce(mesh, want)
            total += len(mesh.faces)
            node = f"{seg}-{MATERIAL[mtl]}"   # three.js drops ":" and "." from node names, so the colour key follows a dash
            scene.add_geometry(mesh, geom_name=node, node_name=node, parent_node_name="base" if seg == "base" else "J_" + seg)

    add("base", "body.obj", FACES["body"])
    for l, leg in LEGS.items():
        for k, link in LINKS.items():
            add(f"{l}_{k}", f"{leg}_{link}.obj", FACES[link])

    # forward kinematics in the base frame: where a foot is for given joint angles
    def foot(q: dict[str, float], l: str) -> np.ndarray:
        T = np.eye(4)
        for k in JOINTS:
            T = T @ frames[f"{l}_{k}"] @ rotation_matrix(q[f"{l}_{k}"], axes[f"{l}_{k}"])
        return trimesh.transform_points([FOOT[0]], T)[0]

    def stance(angles) -> tuple[dict[str, float], float]:
        q = {f"{l}_{k}": a for l in LEGS for k, a in zip(JOINTS, angles)}
        return q, float(-min(foot(q, l)[2] for l in LEGS) + FOOT[1])

    stand, height = stance(STAND)
    crouch, low = stance(CROUCH)
    fwd, lift = {}, {}
    for l in LEGS:
        at = foot(stand, l)
        q = dict(stand); q[f"{l}_HFE"] += 0.05; fwd[l] = int(np.sign(foot(q, l)[0] - at[0]))
        q = dict(stand); q[f"{l}_KFE"] += 0.05; lift[l] = int(np.sign(foot(q, l)[2] - at[2]))
        print(f"{l}: foot at {np.round(at, 3)} standing, {np.round(foot(crouch, l), 3)} crouched; hip swing forward {fwd[l]:+d}, knee lift {lift[l]:+d}")
    print(f"height of the body: {height:.3f} m standing, {low:.3f} m crouched")

    def add_extras(tree: dict) -> None:
        tree["scenes"][0]["extras"] = {"colors": COLOURS, "stand": stand, "crouch": crouch, "fwd": fwd, "lift": lift, "height": round(height, 4), "low": round(low, 4),
                                       "source": "RAI Institute spot_description, MIT"}
        for n in tree["nodes"]:
            if n.get("name", "")[2:] in axes:
                n["extras"] = {"axis": axes[n["name"][2:]]}

    OUT.mkdir(parents=True, exist_ok=True)
    glb = trimesh.exchange.gltf.export_glb(scene, include_normals=False, tree_postprocessor=add_extras)
    (OUT / "spot.glb").write_bytes(glb)
    notice = ("The Spot meshes in spot.glb are converted from the RAI Institute's spot_description\n"
              "(https://github.com/bdaiinstitute/spot_description) by scripts/build_spot_model.py.\n"
              "Its license follows.\n\n")
    (OUT / "LICENSE-spot.txt").write_text(notice + (src / "LICENSE").read_text())
    print(f"wrote {OUT / 'spot.glb'}: {len(glb) / 1024:.0f} KB, {total} faces")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]))
