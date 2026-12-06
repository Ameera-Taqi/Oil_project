"""Mesh construction helpers for industrial assets (Blender Z-up, metres).

Parts are built directly in world space, bevelled, then merged per animated group
with `merge()`. Merging per group keeps draw calls low: one primitive per material
per group in the exported glTF.
"""
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

# --------------------------------------------------------------------------- object plumbing


def collection(name):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


_parts = []


def _finish(name, bm, mat, smooth=False, sharp_angle=35.0, bevel=0.0, bevel_segments=2, col=None):
    me = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    (col or bpy.context.scene.collection).objects.link(obj)
    if smooth:
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(sharp_angle))
    else:
        me.shade_flat()
    if bevel > 0:
        mod = obj.modifiers.new('Bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = bevel_segments
        mod.limit_method = 'ANGLE'
        mod.angle_limit = math.radians(40)
        mod.harden_normals = True
        mod.miter_outer = 'MITER_ARC'
        mod.use_clamp_overlap = True
    _parts.append(obj)
    return obj


def take_parts():
    global _parts
    out, _parts = _parts, []
    return out


def _frame(direction, up=Vector((0, 0, 1))):
    """Orthonormal basis (u, v, w) with w along `direction`, v as close to `up` as possible."""
    w = Vector(direction).normalized()
    up = Vector(up)
    if abs(w.dot(up.normalized())) > 0.999:
        up = Vector((1, 0, 0)) if abs(w.x) < 0.9 else Vector((0, 1, 0))
    u = up.cross(w).normalized()
    v = w.cross(u).normalized()
    return u, v, w


def _extrude_profile(bm, profile, p0, p1, up=(0, 0, 1), cap=True):
    """Sweep a closed 2D profile [(u, v), ...] straight from p0 to p1."""
    p0, p1 = Vector(p0), Vector(p1)
    u, v, _ = _frame(p1 - p0, up)
    ring0 = [bm.verts.new(p0 + u * a + v * b) for a, b in profile]
    ring1 = [bm.verts.new(p1 + u * a + v * b) for a, b in profile]
    n = len(profile)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((ring0[i], ring0[j], ring1[j], ring1[i]))
    if cap:
        bm.faces.new(list(reversed(ring0)))
        bm.faces.new(ring1)
    return ring0, ring1


# --------------------------------------------------------------------------- primitives


def box(name, size, center, mat, bevel=0.015, rot_y=0.0, rot=None, **kw):
    """Axis-aligned box; `rot_y` or `rot=(rx, ry, rz)` (XYZ Euler, radians) rotates about its centre."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if rot_y:
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(rot_y, 3, 'Y'), verts=bm.verts)
    if rot is not None:
        from mathutils import Euler
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Euler(rot, 'XYZ').to_matrix(), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    return _finish(name, bm, mat, bevel=bevel, **kw)


def beam(name, p0, p1, w, h, mat, up=(0, 0, 1), bevel=0.006, **kw):
    """Rectangular bar/hollow section swept between two points (treads, rafters, flat bar)."""
    hw, hh = w / 2, h / 2
    bm = bmesh.new()
    _extrude_profile(bm, [(-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh)], p0, p1, up)
    return _finish(name, bm, mat, bevel=bevel, bevel_segments=1, **kw)


def tube(name, p0, p1, radius, mat, segments=16, bevel=0.0, cap=True, radius1=None, **kw):
    """Cylinder (or cone when radius1 is given) between two points."""
    r1 = radius if radius1 is None else radius1
    bm = bmesh.new()
    p0, p1 = Vector(p0), Vector(p1)
    u, v, _ = _frame(p1 - p0)
    ring0, ring1 = [], []
    for i in range(segments):
        a = 2 * math.pi * i / segments
        d = u * math.cos(a) + v * math.sin(a)
        ring0.append(bm.verts.new(p0 + d * radius))
        ring1.append(bm.verts.new(p1 + d * r1))
    for i in range(segments):
        j = (i + 1) % segments
        bm.faces.new((ring0[i], ring0[j], ring1[j], ring1[i]))
    if cap:
        bm.faces.new(list(reversed(ring0)))
        bm.faces.new(ring1)
    kw.setdefault('smooth', True)
    return _finish(name, bm, mat, bevel=bevel, **kw)


def ibeam(name, p0, p1, h, w, tw, tf, mat, up=(0, 0, 1), bevel=0.006, **kw):
    """Wide-flange I-beam swept from p0 to p1; web lies along `up`."""
    hh, hw, htw = h / 2, w / 2, tw / 2
    prof = [(-hw, -hh), (hw, -hh), (hw, -hh + tf), (htw, -hh + tf), (htw, hh - tf), (hw, hh - tf),
            (hw, hh), (-hw, hh), (-hw, hh - tf), (-htw, hh - tf), (-htw, -hh + tf), (-hw, -hh + tf)]
    bm = bmesh.new()
    _extrude_profile(bm, prof, p0, p1, up)
    return _finish(name, bm, mat, bevel=bevel, bevel_segments=1, **kw)


def channel(name, p0, p1, h, w, t, mat, up=(0, 0, 1), bevel=0.005, **kw):
    """C-channel swept from p0 to p1."""
    hh = h / 2
    prof = [(0, -hh), (w, -hh), (w, -hh + t), (t, -hh + t), (t, hh - t), (w, hh - t), (w, hh), (0, hh)]
    bm = bmesh.new()
    _extrude_profile(bm, prof, p0, p1, up)
    return _finish(name, bm, mat, bevel=bevel, bevel_segments=1, **kw)


def angle_iron(name, p0, p1, s, t, mat, up=(0, 0, 1), **kw):
    prof = [(0, 0), (s, 0), (s, t), (t, t), (t, s), (0, s)]
    bm = bmesh.new()
    _extrude_profile(bm, prof, p0, p1, up)
    return _finish(name, bm, mat, bevel=0.003, bevel_segments=1, **kw)


def prism(name, poly_xz, y0, y1, mat, bevel=0.012, matrix=None, **kw):
    """Extrude a closed polygon drawn in the XZ plane between y0 and y1.
    `matrix` (4x4) is applied afterwards, e.g. to turn a YZ cross-section into an X extrusion."""
    bm = bmesh.new()
    a = [bm.verts.new((x, y0, z)) for x, z in poly_xz]
    b = [bm.verts.new((x, y1, z)) for x, z in poly_xz]
    n = len(poly_xz)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(list(reversed(a)))
    bm.faces.new(b)
    if matrix is not None:
        bmesh.ops.transform(bm, matrix=matrix, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _finish(name, bm, mat, bevel=bevel, **kw)


def sphere(name, center, radius, mat, segments=10, rings=6, **kw):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=radius)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    kw.setdefault('smooth', True)
    kw.setdefault('sharp_angle', 80)
    return _finish(name, bm, mat, **kw)


def polyline(prefix, pts, radius, mat, segments=10, flanges=False, **kw):
    """Pipe through a list of points; joints are elbows (sphere fill), optionally flanged ends."""
    out = []
    for i in range(len(pts) - 1):
        out.append(tube(f'{prefix}{i}', pts[i], pts[i + 1], radius, mat, segments=segments, cap=False, **kw))
        if i > 0:
            out.append(sphere(f'{prefix}e{i}', pts[i], radius * 1.04, mat, segments=segments, rings=6))
    if flanges:
        for end, nxt in ((pts[0], pts[1]), (pts[-1], pts[-2])):
            d = (Vector(nxt) - Vector(end)).normalized() * 0.03
            out.append(tube(f'{prefix}fl{len(out)}', Vector(end), Vector(end) + d, radius * 1.7, mat, segments=segments))
    return out


def handrail(prefix, pts, mat, height=1.05, post_spacing=1.6, radius=0.022, closed=False, mid=True, base_z=None):
    """Posts plus top and knee rails along a polyline at each point's own Z (base)."""
    pts = [Vector(p) for p in pts] + ([Vector(pts[0])] if closed else [])
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        n = max(int((b - a).length / post_spacing), 1)
        for k in range(n + (1 if i == len(pts) - 2 and not closed else 0)):
            p = a.lerp(b, k / n)
            tube(f'{prefix}p{i}_{k}', p, p + Vector((0, 0, height)), radius, mat, segments=6, smooth=False)
        for h in ((height, height * 0.5) if mid else (height,)):
            tube(f'{prefix}r{i}_{h}', a + Vector((0, 0, h)), b + Vector((0, 0, h)), radius, mat, segments=6)


def ladder(prefix, base, top_z, mat, facing=(1, 0, 0), width=0.42, cage_from=None, cage_mat=None):
    """Vertical ladder at `base` (x, y, z); `facing` points away from the structure.
    Adds a safety cage from `cage_from` (absolute Z) up to the top."""
    base = Vector(base)
    f = Vector(facing).normalized()
    side = Vector((0, 0, 1)).cross(f).normalized()
    for s in (-1, 1):
        p = base + side * (width / 2 * s)
        tube(f'{prefix}rail{s}', p, Vector((p.x, p.y, top_z + 1.0)), 0.025, mat, segments=6)
    z = base.z + 0.3
    i = 0
    while z < top_z:
        p = Vector((base.x, base.y, z))
        tube(f'{prefix}rung{i}', p - side * (width / 2), p + side * (width / 2), 0.014, mat, segments=5, smooth=False)
        z += 0.3
        i += 1
    if cage_from is not None:
        cm = cage_mat or mat
        r = 0.36
        c = base + f * r
        arc_pts = [c + side * (math.cos(a) * r) + f * (math.sin(a) * r) for a in
                   [math.radians(d) for d in (-180, -135, -90, -45, 0)]]
        z = cage_from
        k = 0
        while z < top_z + 1.0:
            pts = [Vector((p.x, p.y, z)) for p in arc_pts]
            for j in range(len(pts) - 1):
                tube(f'{prefix}hoop{k}_{j}', pts[j], pts[j + 1], 0.012, cm, segments=4, smooth=False)
            z += 0.9
            k += 1
        for j in (1, 2, 3):
            p = arc_pts[j]
            tube(f'{prefix}bar{j}', Vector((p.x, p.y, cage_from)), Vector((p.x, p.y, top_z + 1.0)), 0.01, cm,
                 segments=4, smooth=False)


def disc(name, center, radius, thickness, mat, axis='Y', segments=24, bevel=0.01, **kw):
    c = Vector(center)
    d = Vector({'X': (1, 0, 0), 'Y': (0, 1, 0), 'Z': (0, 0, 1)}[axis]) * thickness / 2
    kw.setdefault('sharp_angle', 30)
    return tube(name, c - d, c + d, radius, mat, segments=segments, bevel=bevel, **kw)


def arc(cx, cz, r, a0, a1, n):
    return [(cx + r * math.cos(a0 + (a1 - a0) * i / (n - 1)), cz + r * math.sin(a0 + (a1 - a0) * i / (n - 1)))
            for i in range(n)]


def bolts_ring(prefix, center, radius, count, bolt_r, length, mat, axis='Y'):
    c = Vector(center)
    out = []
    for i in range(count):
        a = 2 * math.pi * i / count
        if axis == 'Y':
            p = c + Vector((math.cos(a) * radius, 0, math.sin(a) * radius))
            d = Vector((0, length, 0))
        else:
            p = c + Vector((math.cos(a) * radius, math.sin(a) * radius, 0))
            d = Vector((0, 0, length))
        out.append(tube(f'{prefix}{i}', p, p + d, bolt_r, mat, segments=6, smooth=False))
    return out


# --------------------------------------------------------------------------- finishing


def apply_modifiers(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    for obj in objs:
        if not obj.modifiers:
            continue
        ev = obj.evaluated_get(dg)
        me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
        old = obj.data
        obj.modifiers.clear()
        obj.data = me
        bpy.data.meshes.remove(old)


def box_uv(obj, tile=1.5, seed=0):
    """World-space box projection so texel density is consistent across all parts."""
    rnd = random.Random(seed)
    off = Vector((rnd.random() * 10, rnd.random() * 10, rnd.random() * 10))
    me = obj.data
    uv = me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap')
    mw = obj.matrix_world
    nm = mw.to_3x3().inverted().transposed()
    for poly in me.polygons:
        n = (nm @ poly.normal)
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in poly.loop_indices:
            p = mw @ me.vertices[me.loops[li].vertex_index].co + off
            if ax == 0:
                uv.data[li].uv = (p.y / tile, p.z / tile)
            elif ax == 1:
                uv.data[li].uv = (p.x / tile, p.z / tile)
            else:
                uv.data[li].uv = (p.x / tile, p.y / tile)


def merge(name, objs, pivot=(0, 0, 0), col=None, tiles=None):
    """Apply modifiers, UV-project, join into one object whose origin is `pivot`."""
    apply_modifiers(objs)
    tiles = tiles or {}
    for i, o in enumerate(objs):
        mat = o.data.materials[0]
        box_uv(o, tiles.get(mat.name, 1.5), seed=hash(o.name) & 0xffff)
    target = objs[0]
    if len(objs) > 1:
        with bpy.context.temp_override(active_object=target, object=target, selected_objects=objs,
                                       selected_editable_objects=objs):
            bpy.ops.object.join()
    target.name = name
    target.data.name = name
    pv = Vector(pivot)
    target.data.transform(Matrix.Translation(-pv))
    target.location = pv
    if col is not None:
        for c in list(target.users_collection):
            c.objects.unlink(target)
        col.objects.link(target)
    return target


def triangle_count(obj):
    """Triangles as exported (modifiers such as Decimate evaluated)."""
    if not obj.modifiers:
        return sum(len(p.vertices) - 2 for p in obj.data.polygons)
    ev = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    n = sum(len(p.vertices) - 2 for p in me.polygons)
    ev.to_mesh_clear()
    return n
