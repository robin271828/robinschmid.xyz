#!/usr/bin/env python3
"""Build site/projects/models/anymal_d.glb, the ANYmal D on the projects planet, from ANYbotics' robot description.

Source: https://github.com/ANYbotics/anymal_d_simple_description (BSD-3-Clause; its license is copied next to
the model as LICENSE-anymal_d.txt). This is a one-off tool, not part of the daily workflow:

  git clone --depth 1 https://github.com/ANYbotics/anymal_d_simple_description /tmp/anymal_d
  pip install trimesh pycollada fast-simplification numpy scipy networkx pillow lxml
  python scripts/build_anymal_model.py /tmp/anymal_d

The model keeps what the planet shows: body shells, battery, lidar and the four legs, with one flat colour per
part (the average of the part's texture) and no textures. The fixed joints are folded away, so each leg is three
nested joints. For every joint there is a node F_<joint> at the joint's place and, inside it, J_<joint>, which
planet.js turns about the axis in that node's extras. The scene's extras hold the part colours, a standing pose,
which way each hip swing moves a foot forward and each knee bend lifts it, and the height of the base when standing.
"""
from __future__ import annotations

import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
import trimesh
from trimesh.transformations import euler_matrix, rotation_matrix

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "site" / "projects" / "models"
LEGS = ["LF", "RF", "LH", "RH"]
BODY = {"base", "top_shell", "bottom_shell", "face_shell_front", "face_shell_rear", "battery", "docking_socket", "lidar"}
LEG_PARTS = ["HAA_drive", "hip_fixed", "HFE_drive", "thigh_fixed", "KFE_drive", "shank_fixed", "FOOT"]
KEEP = BODY | {f"{l}_{p}" for l in LEGS for p in LEG_PARTS}
SHELL = {"top_shell.dae", "bottom_shell.dae", "face_shell.dae"}   # painted in the robot's own colour by planet.js
MAX_FACES = 1400                                                    # per mesh file; only the shells and base have more
# standing pose in radians, as in common ANYmal training setups: front knees point back, hind knees forward
STAND = {"HAA": 0.0, "HFE": {"F": 0.4, "H": -0.4}, "KFE": {"F": -0.8, "H": 0.8}}


def origin(el) -> np.ndarray:
    o = el.find("origin")
    xyz = [float(v) for v in ((o.get("xyz") if o is not None else None) or "0 0 0").split()]
    rpy = [float(v) for v in ((o.get("rpy") if o is not None else None) or "0 0 0").split()]
    T = euler_matrix(*rpy, axes="sxyz")   # URDF: roll, pitch, yaw about fixed axes
    T[:3, 3] = xyz
    return T


def load_part(path: Path) -> tuple[trimesh.Trimesh, str]:
    """One mesh file as a single uncoloured mesh, and the area-weighted average colour of its texture."""
    geoms = trimesh.load(path, force="scene").dump()
    acc, area = np.zeros(3), 0.0
    for g in geoms:
        fc = g.visual.to_color().vertex_colors[:, :3].astype(float)[g.faces].mean(axis=1)
        acc += (fc * g.area_faces[:, None]).sum(0)
        area += g.area_faces.sum()
    mesh = trimesh.util.concatenate([trimesh.Trimesh(g.vertices, g.faces, process=False) for g in geoms])
    mesh.merge_vertices()
    if len(mesh.faces) > MAX_FACES:
        mesh = mesh.simplify_quadric_decimation(face_count=MAX_FACES)
    rgb = (acc / area).round().astype(int)
    return mesh, "#%02x%02x%02x" % tuple(rgb)


def main(src: Path) -> None:
    urdf = ET.parse(src / "urdf" / "anymal.urdf").getroot()
    joints = {}   # child link -> its joint
    for j in urdf.findall("joint"):
        a = j.find("axis")
        joints[j.find("child").get("link")] = {
            "name": j.get("name"), "type": j.get("type"), "parent": j.find("parent").get("link"), "T": origin(j),
            "axis": [float(v) for v in a.get("xyz").split()] if a is not None else None}

    def segment(link: str) -> tuple[str, np.ndarray]:
        """The moving part a link belongs to (the joint above it, or "base") and the link's pose in that part."""
        T = np.eye(4)
        while link != "base":
            j = joints[link]
            if j["type"] == "revolute":
                return j["name"], T
            T = j["T"] @ T
            link = j["parent"]
        return "base", T

    leg_joints = [f"{l}_{k}" for l in LEGS for k in ("HAA", "HFE", "KFE")]
    by_name = {j["name"]: j for j in joints.values()}

    scene = trimesh.Scene()
    scene.graph.update(frame_from=scene.graph.base_frame, frame_to="anymal", matrix=rotation_matrix(-np.pi / 2, [1, 0, 0]))   # URDF is z-up, three.js y-up
    scene.graph.update(frame_from="anymal", frame_to="base", matrix=np.eye(4))
    frames = {}   # joint -> pose of the joint in its parent part
    for name in leg_joints:
        j = by_name[name]
        parent, T = segment(j["parent"])
        frames[name] = (parent, T @ j["T"])
        scene.graph.update(frame_from="base" if parent == "base" else "J_" + parent, frame_to="F_" + name, matrix=frames[name][1])
        scene.graph.update(frame_from="F_" + name, frame_to="J_" + name, matrix=np.eye(4))

    parts, colours, feet = {}, {"shell": "#ea4c46"}, {}
    for link in urdf.findall("link"):
        if link.get("name") not in KEEP:
            continue
        seg, T_link = segment(link.get("name"))
        for vis in link.findall("visual"):
            m = vis.find("geometry/mesh")
            if m is None:
                continue
            fname = Path(m.get("filename")).name
            mesh, rgb = load_part(src / "meshes" / fname)
            mesh.apply_transform(T_link @ origin(vis))
            key = "shell" if fname in SHELL else rgb[1:]
            colours.setdefault(key, rgb)
            parts.setdefault((seg, key), []).append(mesh)
            if link.get("name").endswith("_FOOT"):
                feet[link.get("name")[:2]] = mesh   # in its part's frame, for the standing height below

    for (seg, key), meshes in parts.items():
        mesh = trimesh.util.concatenate(meshes)
        mesh.merge_vertices()
        node = f"{seg}-{key}"   # three.js drops ":" and "." from node names, so the colour key follows a dash
        scene.add_geometry(mesh, geom_name=node, node_name=node, parent_node_name="base" if seg == "base" else "J_" + seg)

    # standing pose, and from it the base height and the joint directions the walk needs (forward kinematics in the base frame)
    def pose(q: dict[str, float]) -> dict[str, np.ndarray]:
        out = {"base": np.eye(4)}
        for name in leg_joints:
            parent, T = frames[name]
            out[name] = out[parent] @ T @ rotation_matrix(q[name], by_name[name]["axis"])
        return out

    stand = {f"{l}_{k}": (STAND[k] if k == "HAA" else STAND[k][l[1]]) for l in LEGS for k in ("HAA", "HFE", "KFE")}
    def foot(q, l):
        P = pose(q)[f"{l}_KFE"]
        return (trimesh.transform_points(feet[l].vertices, P)).mean(0), trimesh.transform_points(feet[l].vertices, P)[:, 2].min()
    height = -min(foot(stand, l)[1] for l in LEGS)
    fwd, lift = {}, {}
    for l in LEGS:
        base_pt = foot(stand, l)[0]
        q = dict(stand); q[f"{l}_HFE"] += 0.05; fwd[l] = int(np.sign(foot(q, l)[0][0] - base_pt[0]))
        q = dict(stand); q[f"{l}_KFE"] += 0.05; lift[l] = int(np.sign(foot(q, l)[0][2] - base_pt[2]))
        print(f"{l}: foot at {np.round(base_pt, 3)} in the base frame; hip swing forward {fwd[l]:+d}, knee lift {lift[l]:+d}")
    print(f"standing height of the base: {height:.3f} m")

    axes = {"J_" + n: by_name[n]["axis"] for n in leg_joints}
    def add_extras(tree: dict) -> None:
        tree["scenes"][0]["extras"] = {"colors": colours, "stand": stand, "fwd": fwd, "lift": lift, "height": round(float(height), 4),
                                       "source": "ANYbotics anymal_d_simple_description, BSD-3-Clause"}
        for n in tree["nodes"]:
            if n.get("name") in axes:
                n["extras"] = {"axis": axes[n["name"]]}

    OUT.mkdir(parents=True, exist_ok=True)
    glb = trimesh.exchange.gltf.export_glb(scene, include_normals=False, tree_postprocessor=add_extras)
    (OUT / "anymal_d.glb").write_bytes(glb)
    notice = ("The ANYmal D meshes in anymal_d.glb are converted from ANYbotics' anymal_d_simple_description\n"
              "(https://github.com/ANYbotics/anymal_d_simple_description) by scripts/build_anymal_model.py.\n"
              "Its license follows.\n\n")
    (OUT / "LICENSE-anymal_d.txt").write_text(notice + (src / "LICENSE").read_text())
    print(f"wrote {OUT / 'anymal_d.glb'}: {len(glb) / 1024:.0f} KB, {sum(len(m.faces) for ms in parts.values() for m in ms)} faces")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]))
