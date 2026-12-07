"""Procedural Industrial Centrifugal Pump Digital Twin — P-101 (Phase 3).

Generates two optimized runtime GLB tiers plus editable .blend files, JSON reports,
and all eight required engineering preview renders:

  Tier A: public/assets/models/p101_exterior.glb   (~5.5k tris, 18 primitives, loaded with GC-1)
    - CMP_baseplate
    - CMP_electric_motor
    - CMP_coupling_guard
    - CMP_bearing_housing   (+ child anchors SNS_temp_bearing_de, SNS_vib_bearing_de)
    - CMP_pump_casing
    - CMP_seal_flush_piping
    - CMP_suction_spool     (+ child anchor SNS_pressure_suction)
    - CMP_discharge_spool   (+ child anchors SNS_pressure_discharge, SNS_flow_discharge)

  Tier B: public/assets/models/p101_internals.glb  (~8.2k tris, lazy-loaded on internal/exploded/cutaway)
    - CMP_coupling
    - CMP_bearing_nde
    - CMP_shaft
    - CMP_bearing_de
    - CMP_mechanical_seal
    - CMP_impeller

Coordinate alignment (Blender Z-up, metres, relative to P-101 bay origin on PS-101):
  - Skid concrete top:          z = 0.20 m
  - Pump/motor shaft axis:      y = 0.00 m, z = 0.72 m (along X)
  - Suction header tie-in:      (x = +1.80, y = 0.00, z = 0.72) -> meets PS-101 ps_sh
  - Discharge header tie-in:    (x = +0.14, y = +0.70, z = 1.65) -> meets PS-101 ps_dout

Note: Fictional illustrative industrial pump geometry created for EcoOil mechanical
maintenance pre-job planning visualization; not certified manufacturer CAD.
"""
import json
import math
import os
import time

import bmesh
import bpy
from mathutils import Vector

from lib import geo, pipeline
from lib import materials as M
from lib import textures as T

NAME = 'CentrifugalPump_P101'
V = Vector

MZ = 0.72          # shaft centreline height above skid base (0.52 m above 0.20 m concrete pad)
CONC_TOP = 0.20    # top of PS-101 concrete foundation slab
PAD_TOP = 0.34     # top of steel baseplate mounting pads

TILES = {
    'M_PaintTeal': 1.4,
    'M_PaintYellow': 1.2,
    'M_PaintGrey': 1.2,
    'M_PaintBlue': 1.3,
    'M_SteelDark': 0.9,
    'M_PaintWhite': 1.8,
    'M_Galvanized': 1.0,
}

# Canonical Exploded View offsets in Three.js Y-up (tx, ty, tz) -> Blender Z-up (tx, -tz, ty)
EXPLODE_THREE = {
    'CMP_baseplate': (0.0, -0.32, 0.0),
    'CMP_electric_motor': (-1.42, 0.0, 0.0),
    'CMP_coupling_guard': (-1.16, 0.56, 0.0),
    'CMP_bearing_housing': (0.22, 0.0, 0.0),
    'CMP_pump_casing': (1.62, 0.0, 0.0),
    'CMP_seal_flush_piping': (1.24, 0.48, 0.18),
    'CMP_suction_spool': (1.96, 0.0, 0.0),
    'CMP_discharge_spool': (1.62, 0.58, 0.0),
    'CMP_coupling': (-1.16, 0.0, 0.0),
    'CMP_bearing_nde': (-0.94, 0.0, 0.0),
    'CMP_shaft': (-0.52, 0.0, 0.0),
    'CMP_bearing_de': (0.56, 0.0, 0.0),
    'CMP_mechanical_seal': (0.82, 0.0, 0.0),
    'CMP_impeller': (1.12, 0.0, 0.0),
}

# Canonical spatial sensor anchors:
# Three.js (tx, ty, tz) <-> Blender (bx = tx, by = -tz, bz = ty)
SENSOR_ANCHORS = [
    {
        'anchor_id': 'SNS_temp_bearing_de',
        'sensor_id': 'TT-101A-BDE',
        'component_node': 'CMP_bearing_housing',
        'component_id': 'P-101:bearing_housing',
        'blender_pos': (-0.09, 0.00, 0.96),
        'blender_normal': (0.0, 0.0, 1.0),
    },
    {
        'anchor_id': 'SNS_vib_bearing_de',
        'sensor_id': 'VT-101A-BDE',
        'component_node': 'CMP_bearing_housing',
        'component_id': 'P-101:bearing_housing',
        'blender_pos': (-0.09, -0.21, 0.72),
        'blender_normal': (0.0, -1.0, 0.0),
    },
    {
        'anchor_id': 'SNS_pressure_suction',
        'sensor_id': 'PT-101A-SUC',
        'component_node': 'CMP_suction_spool',
        'component_id': 'P-101:suction_spool',
        'blender_pos': (0.68, 0.00, 0.91),
        'blender_normal': (0.0, 0.0, 1.0),
    },
    {
        'anchor_id': 'SNS_pressure_discharge',
        'sensor_id': 'PT-101A-DIS',
        'component_node': 'CMP_discharge_spool',
        'component_id': 'P-101:discharge_spool',
        'blender_pos': (0.14, -0.14, 1.18),
        'blender_normal': (0.0, -1.0, 0.0),
    },
    {
        'anchor_id': 'SNS_flow_discharge',
        'sensor_id': 'FT-101A-DIS',
        'component_node': 'CMP_discharge_spool',
        'component_id': 'P-101:discharge_spool',
        'blender_pos': (0.14, 0.35, 1.78),
        'blender_normal': (0.0, 0.0, 1.0),
    },
]


# --------------------------------------------------------------------------- geometry helpers


def _ring_shell(name, x0, x1, r_outer0, r_outer1, r_inner0, r_inner1, yc, zc, mat, segments=18,
                theta0=0.0, theta1=2 * math.pi):
    """Hollow cylindrical/conical ring or partial arch along X axis around (yc, zc)."""
    bm = bmesh.new()
    full = abs((theta1 - theta0) - 2 * math.pi) < 1e-4
    n = segments if full else segments + 1
    out0, out1, in0, in1 = [], [], [], []
    for i in range(n):
        t = i / segments
        a = theta0 + (theta1 - theta0) * t
        cy, cz = math.cos(a), math.sin(a)
        out0.append(bm.verts.new((x0, yc + cy * r_outer0, zc + cz * r_outer0)))
        out1.append(bm.verts.new((x1, yc + cy * r_outer1, zc + cz * r_outer1)))
        in0.append(bm.verts.new((x0, yc + cy * r_inner0, zc + cz * r_inner0)))
        in1.append(bm.verts.new((x1, yc + cy * r_inner1, zc + cz * r_inner1)))

    for i in range(segments):
        j = (i + 1) % segments if full else i + 1
        bm.faces.new((out0[i], out0[j], out1[j], out1[i]))
        bm.faces.new((in0[j], in0[i], in1[i], in1[j]))
        bm.faces.new((in0[i], out0[i], out0[j], in0[j]))
        bm.faces.new((out1[i], in1[i], in1[j], out1[j]))

    if not full:
        bm.faces.new((in0[0], in1[0], out1[0], out0[0]))
        bm.faces.new((out0[-1], out1[-1], in1[-1], in0[-1]))

    return geo._finish(name, bm, mat, smooth=True, sharp_angle=38)


def _bolts_x(prefix, x, yc, zc, radius, count, bolt_r, length, mat, phase=0.0):
    c = V((x, yc, zc))
    for i in range(count):
        a = phase + 2 * math.pi * i / count
        p = c + V((0, math.cos(a) * radius, math.sin(a) * radius))
        geo.tube(f'{prefix}_{i}', p - V((length / 2, 0, 0)), p + V((length / 2, 0, 0)),
                 bolt_r, mat, segments=6, smooth=False)


def _bolts_z(prefix, xc, yc, z, radius, count, bolt_r, length, mat, phase=0.0):
    c = V((xc, yc, z))
    for i in range(count):
        a = phase + 2 * math.pi * i / count
        p = c + V((math.cos(a) * radius, math.sin(a) * radius, 0))
        geo.tube(f'{prefix}_{i}', p - V((0, 0, length / 2)), p + V((0, 0, length / 2)),
                 bolt_r, mat, segments=6, smooth=False)


def _valve_gate(prefix, p0, p1, r, body_mat, steel_mat, wheel_mat, wheel_dir=(0, 0, 1)):
    """Flanged OS&Y gate valve constrained to 3 shared materials to keep draw calls minimal."""
    p0, p1 = V(p0), V(p1)
    d = (p1 - p0).normalized()
    w = V(wheel_dir).normalized()
    geo.tube(f'{prefix}_fa', p0, p0 + d * 0.036, r * 1.78, steel_mat, segments=12)
    geo.tube(f'{prefix}_fb', p1 - d * 0.036, p1, r * 1.78, steel_mat, segments=12)
    geo.tube(f'{prefix}_body', p0 + d * 0.036, p1 - d * 0.036, r * 1.28, body_mat, segments=12)
    c = (p0 + p1) * 0.5
    geo.tube(f'{prefix}_neck', c, c + w * (r * 1.55), r * 0.85, body_mat, segments=10)
    geo.tube(f'{prefix}_bfl', c + w * (r * 1.45), c + w * (r * 1.68), r * 1.15, steel_mat, segments=10)
    side = d
    for s in (-1, 1):
        geo.tube(f'{prefix}_yk{s}', c + w * (r * 1.65) + side * (r * 0.55 * s),
                 c + w * (r * 2.85) + side * (r * 0.32 * s), 0.014, steel_mat, segments=5, smooth=False)
    wheel_c = c + w * (r * 2.95)
    geo.tube(f'{prefix}_stem', c + w * (r * 1.65), wheel_c + w * 0.09, 0.016, steel_mat, segments=6)
    rim_r = max(0.13, r * 1.85)
    geo.tube(f'{prefix}_hub', wheel_c - w * 0.02, wheel_c + w * 0.025, 0.034, steel_mat, segments=8)
    u, v, _ = geo._frame(w)
    segs = 12
    for i in range(segs):
        a0 = 2 * math.pi * i / segs
        a1 = 2 * math.pi * (i + 1) / segs
        pa = wheel_c + (u * math.cos(a0) + v * math.sin(a0)) * rim_r
        pb = wheel_c + (u * math.pi * 0 + u * math.cos(a1) + v * math.sin(a1)) * rim_r
        geo.tube(f'{prefix}_rim{i}', pa, pb, 0.013, wheel_mat, segments=5)
    for k in range(4):
        ak = math.pi * 0.5 * k
        geo.tube(f'{prefix}_sp{k}', wheel_c, wheel_c + (u * math.cos(ak) + v * math.sin(ak)) * rim_r,
                 0.010, wheel_mat, segments=4, smooth=False)


def _merge_component(name, code, tier, pivot, col):
    obj = geo.merge(name, geo.take_parts(), pivot, col, TILES)
    obj['asset_id'] = 'P-101'
    obj['component_id'] = f'P-101:{code}'
    obj['component_code'] = code
    obj['tier'] = tier
    return obj


# =========================================================================== TIER A — EXTERIOR
# Disciplined material budget per component -> 18 total glTF primitives (~5,400 tris)!


def build_exterior_components(m, col):
    teal = m['paint_teal']
    blue = m['paint_blue']
    yellow = m['paint_yellow']
    grey = m['paint_grey']
    steel = m['steel']
    chrome = m['chrome']

    objs = []

    # 1. CMP_baseplate (2 primitives: teal, chrome/steel -> 2: teal + steel, nameplate chrome = 3 or 2)
    for sy in (-0.31, 0.31):
        geo.channel(f'bp_ch_{sy}', (-2.02, sy, 0.27), (0.98, sy, 0.27), 0.14, 0.065, 0.012, teal, bevel=0.0)
    for cx in (-1.96, -1.25, -0.52, 0.20, 0.92):
        geo.beam(f'bp_xm_{cx}', (cx, -0.29, 0.27), (cx, 0.29, 0.27), 0.08, 0.11, teal, bevel=0.0)
    geo.box('bp_deck', (2.94, 0.60, 0.024), (-0.52, 0.0, 0.322), teal, bevel=0.004, bevel_segments=1)
    for px, pw in ((-1.58, 0.26), (-1.00, 0.26), (-0.20, 0.24), (0.20, 0.26)):
        for sy in (-0.22, 0.22):
            geo.box(f'bp_pad_{px}_{sy}', (pw, 0.13, 0.020), (px, sy, PAD_TOP), steel, bevel=0.0)
    for gx in (-1.30, -0.52, 0.56):
        geo.disc(f'bp_grout_{gx}', (gx, 0.0, 0.336), 0.055, 0.012, steel, axis='Z', segments=10, bevel=0.0)
    for ax in (-1.90, -1.20, -0.45, 0.35, 0.86):
        for sy in (-0.34, 0.34):
            geo.tube(f'bp_anc_{ax}_{sy}', (ax, sy, CONC_TOP), (ax, sy, 0.305), 0.015, steel, segments=6, smooth=False)
    geo.tube('bp_drain', (0.88, -0.34, 0.25), (0.88, -0.42, 0.25), 0.018, steel, segments=6)
    # Engraved stainless Equipment Identification Plate facing operator aisle (-Y)
    geo.box('bp_tag_back', (0.32, 0.014, 0.088), (-0.48, -0.348, 0.275), steel, bevel=0.0)
    geo.box('bp_tag_face', (0.29, 0.008, 0.072), (-0.48, -0.355, 0.275), chrome, bevel=0.0)
    objs.append(_merge_component('CMP_baseplate', 'baseplate', 'exterior', (-0.52, 0.0, 0.28), col))

    # 2. CMP_electric_motor (2 primitives: blue, steel) -----------------------
    geo.tube('mot_frame', (-1.78, 0, MZ), (-0.84, 0, MZ), 0.262, blue, segments=20, bevel=0.0)
    for k in range(16):
        a = 2 * math.pi * k / 16
        if math.sin(a) < -0.58:
            continue
        r_fin = 0.276
        geo.box(f'mot_fin_{k}', (0.88, 0.036, 0.011),
                (-1.31, math.cos(a) * r_fin, MZ + math.sin(a) * r_fin),
                blue, rot=(a, 0, 0), bevel=0.0)
    geo.tube('mot_de_bell', (-0.84, 0, MZ), (-0.78, 0, MZ), 0.255, blue, radius1=0.185, segments=20, bevel=0.0)
    geo.disc('mot_de_cap', (-0.77, 0, MZ), 0.115, 0.028, steel, axis='X', segments=14, bevel=0.0)
    _bolts_x('mot_de_b', -0.785, 0, MZ, 0.215, 8, 0.009, 0.025, steel)
    geo.tube('mot_shaft_stub', (-0.77, 0, MZ), (-0.73, 0, MZ), 0.036, steel, segments=12)
    geo.tube('mot_cowl_a', (-1.96, 0, MZ), (-1.78, 0, MZ), 0.268, blue, segments=20, bevel=0.0)
    geo.tube('mot_cowl_b', (-2.03, 0, MZ), (-1.96, 0, MZ), 0.220, blue, radius1=0.268, segments=20)
    geo.disc('mot_grille', (-2.035, 0, MZ), 0.195, 0.014, steel, axis='X', segments=14, bevel=0.0)
    for fx in (-1.58, -1.00):
        for sy in (-1, 1):
            geo.box(f'mot_leg_{fx}_{sy}', (0.20, 0.11, 0.18), (fx, 0.21 * sy, 0.44), blue, bevel=0.0)
            geo.box(f'mot_foot_{fx}_{sy}', (0.23, 0.12, 0.032), (fx, 0.22 * sy, PAD_TOP + 0.016), blue, bevel=0.0)
            geo.tube(f'mot_fbolt_{fx}_{sy}', (fx, 0.23 * sy, PAD_TOP), (fx, 0.23 * sy, PAD_TOP + 0.055),
                     0.012, steel, segments=6, smooth=False)
    geo.box('mot_tbox_neck', (0.16, 0.14, 0.08), (-1.30, -0.14, MZ + 0.25), blue, bevel=0.0)
    geo.box('mot_tbox', (0.24, 0.20, 0.17), (-1.30, -0.20, MZ + 0.34), blue, bevel=0.008, bevel_segments=1)
    geo.box('mot_tbox_lid', (0.25, 0.21, 0.024), (-1.30, -0.20, MZ + 0.43), steel, bevel=0.0)
    for gx in (-1.36, -1.24):
        geo.tube(f'mot_gland_{gx}', (gx, -0.30, MZ + 0.30), (gx, -0.36, MZ + 0.30), 0.020, steel, segments=6)
    geo.tube('mot_eye_stem', (-1.30, 0, MZ + 0.26), (-1.30, 0, MZ + 0.31), 0.018, steel, segments=6)
    _ring_shell('mot_eye_ring', -1.312, -1.288, 0.048, 0.048, 0.026, 0.026, 0.0, MZ + 0.345, steel, segments=10)
    objs.append(_merge_component('CMP_electric_motor', 'electric_motor', 'exterior', (-1.36, 0.0, MZ), col))

    # 3. CMP_coupling_guard (2 primitives: yellow, steel) ---------------------
    _ring_shell('cg_arch', -0.76, -0.37, 0.162, 0.162, 0.146, 0.146, 0.0, MZ, yellow,
                segments=16, theta0=math.radians(-25), theta1=math.radians(205))
    _ring_shell('cg_end_m', -0.765, -0.748, 0.162, 0.162, 0.092, 0.092, 0.0, MZ, yellow,
                segments=14, theta0=math.radians(-25), theta1=math.radians(205))
    _ring_shell('cg_end_p', -0.382, -0.365, 0.162, 0.162, 0.098, 0.098, 0.0, MZ, yellow,
                segments=14, theta0=math.radians(-25), theta1=math.radians(205))
    geo.box('cg_window', (0.20, 0.012, 0.07), (-0.565, -0.158, MZ + 0.03), steel, bevel=0.0)
    for sy in (-1, 1):
        geo.box(f'cg_flange_{sy}', (0.39, 0.045, 0.018), (-0.565, 0.162 * sy, MZ - 0.055), yellow, bevel=0.0)
        geo.beam(f'cg_leg_{sy}', (-0.565, 0.155 * sy, PAD_TOP), (-0.565, 0.155 * sy, MZ - 0.055),
                 0.048, 0.014, yellow, bevel=0.0)
        geo.box(f'cg_foot_{sy}', (0.09, 0.07, 0.016), (-0.565, 0.175 * sy, PAD_TOP + 0.008), yellow, bevel=0.0)
        for bx in (-0.70, -0.43):
            geo.tube(f'cg_bolt_{sy}_{bx}', (bx, 0.168 * sy, MZ - 0.072), (bx, 0.168 * sy, MZ - 0.036),
                     0.008, steel, segments=6, smooth=False)
    objs.append(_merge_component('CMP_coupling_guard', 'coupling_guard', 'exterior', (-0.565, 0.0, MZ), col))

    # 4. CMP_bearing_housing (2 primitives: grey, chrome/steel -> grey + steel + chrome = 3)
    geo.disc('bh_nde_cap', (-0.355, 0, MZ), 0.128, 0.024, steel, axis='X', segments=16, bevel=0.0)
    _bolts_x('bh_nde_b', -0.358, 0, MZ, 0.104, 6, 0.007, 0.022, steel)
    geo.tube('bh_nde_brg', (-0.345, 0, MZ), (-0.23, 0, MZ), 0.132, grey, segments=18, bevel=0.0)
    geo.tube('bh_sump', (-0.23, 0, MZ), (-0.11, 0, MZ), 0.156, grey, segments=18, bevel=0.0)
    geo.tube('bh_de_brg', (-0.11, 0, MZ), (-0.01, 0, MZ), 0.168, grey, segments=18, bevel=0.0)
    geo.tube('bh_lantern', (-0.01, 0, MZ), (0.045, 0, MZ), 0.168, grey, radius1=0.228, segments=18, bevel=0.0)
    _bolts_x('bh_lan_b', 0.038, 0, MZ, 0.205, 8, 0.009, 0.028, steel, phase=math.pi / 8)
    for rz in (-0.05, 0.0, 0.05):
        for sy in (-1, 1):
            geo.box(f'bh_rib_{sy}_{rz}', (0.19, 0.018, 0.012), (-0.17, 0.155 * sy, MZ + rz), grey, bevel=0.0)
    geo.box('bh_ped_web', (0.14, 0.14, 0.24), (-0.20, 0.0, 0.48), grey, bevel=0.0)
    geo.box('bh_ped_foot', (0.20, 0.48, 0.028), (-0.20, 0.0, PAD_TOP + 0.014), grey, bevel=0.0)
    for sy in (-0.21, 0.21):
        geo.tube(f'bh_fbolt_{sy}', (-0.20, sy, PAD_TOP), (-0.20, sy, PAD_TOP + 0.05),
                 0.011, steel, segments=6, smooth=False)
    # Oil sight glass + top breather + DE sensor bosses (TT-101A-BDE & VT-101A-BDE)
    geo.tube('bh_sg_bezel', (-0.17, -0.152, MZ - 0.02), (-0.17, -0.174, MZ - 0.02), 0.028, chrome, segments=10)
    geo.disc('bh_sg_lens', (-0.17, -0.176, MZ - 0.02), 0.019, 0.006, steel, axis='Y', segments=10, bevel=0.0)
    geo.tube('bh_br_stem', (-0.20, 0.0, MZ + 0.152), (-0.20, 0.0, MZ + 0.205), 0.016, steel, segments=6)
    geo.disc('bh_br_cap', (-0.20, 0.0, MZ + 0.215), 0.028, 0.024, chrome, axis='Z', segments=10, bevel=0.0)
    geo.tube('bh_sns_tt_boss', (-0.09, 0.0, MZ + 0.16), (-0.09, 0.0, 0.935), 0.022, steel, segments=8)
    geo.tube('bh_sns_tt_hex', (-0.09, 0.0, 0.935), (-0.09, 0.0, 0.965), 0.016, chrome, segments=6, smooth=False)
    geo.tube('bh_sns_vt_pad', (-0.09, -0.162, MZ), (-0.09, -0.192, MZ), 0.024, steel, segments=8)
    geo.tube('bh_sns_vt_stud', (-0.09, -0.192, MZ), (-0.09, -0.215, MZ), 0.015, chrome, segments=6, smooth=False)
    objs.append(_merge_component('CMP_bearing_housing', 'bearing_housing', 'exterior', (-0.16, 0.0, MZ), col))

    # 5. CMP_pump_casing (2 primitives: teal, steel) --------------------------
    geo.disc('pc_back_cover', (0.075, 0, MZ), 0.325, 0.055, teal, axis='X', segments=22, bevel=0.006, bevel_segments=1)
    _bolts_x('pc_stud', 0.078, 0, MZ, 0.295, 12, 0.011, 0.075, steel, phase=math.pi / 12)
    geo.tube('pc_vol_core', (0.10, 0, MZ), (0.29, 0, MZ), 0.265, teal, segments=22, bevel=0.008, bevel_segments=1)
    n_vol = 12
    pts_vol, r_scroll = [], []
    for i in range(n_vol + 1):
        t = i / n_vol
        ang = math.radians(-70 + 340 * t)
        rad_c = 0.195 + 0.065 * t
        pts_vol.append(V((0.195, math.cos(ang) * rad_c, MZ + math.sin(ang) * rad_c)))
        r_scroll.append(0.068 + 0.048 * t)
    for i in range(n_vol):
        geo.tube(f'pc_scroll_{i}', pts_vol[i], pts_vol[i + 1], r_scroll[i], teal,
                 radius1=r_scroll[i + 1], segments=10, cap=(i == 0 or i == n_vol - 1), sharp_angle=65)
    for sy in (-1, 1):
        geo.box(f'pc_leg_{sy}', (0.18, 0.11, 0.22), (0.20, 0.21 * sy, 0.46), teal, bevel=0.0)
        geo.box(f'pc_foot_{sy}', (0.24, 0.14, 0.032), (0.20, 0.22 * sy, PAD_TOP + 0.016), teal, bevel=0.0)
        geo.tube(f'pc_fbolt_{sy}', (0.20, 0.24 * sy, PAD_TOP), (0.20, 0.24 * sy, PAD_TOP + 0.055),
                 0.012, steel, segments=6, smooth=False)
    geo.tube('pc_suc_noz', (0.28, 0, MZ), (0.43, 0, MZ), 0.155, teal, radius1=0.128, segments=18)
    geo.tube('pc_suc_flg', (0.425, 0, MZ), (0.465, 0, MZ), 0.215, steel, segments=18)
    _bolts_x('pc_suc_b', 0.468, 0, MZ, 0.182, 8, 0.010, 0.068, steel, phase=math.pi / 8)
    geo.tube('pc_dis_noz', (0.14, 0, MZ + 0.24), (0.14, 0, 1.095), 0.115, teal, radius1=0.098, segments=16)
    geo.tube('pc_dis_flg', (0.14, 0, 1.095), (0.14, 0, 1.132), 0.175, steel, segments=16)
    _bolts_z('pc_dis_b', 0.14, 0, 1.135, 0.145, 8, 0.009, 0.064, steel, phase=math.pi / 8)
    geo.tube('pc_drain', (0.20, -0.06, MZ - 0.26), (0.20, -0.06, MZ - 0.31), 0.018, steel, segments=6, smooth=False)
    objs.append(_merge_component('CMP_pump_casing', 'pump_casing', 'exterior', (0.22, 0.0, MZ), col))

    # 6. CMP_seal_flush_piping (2 primitives: chrome, steel) ------------------
    flush_pts = [
        V((0.14, -0.10, 1.03)),
        V((0.14, -0.25, 1.03)),
        V((0.06, -0.25, 0.93)),
        V((0.05, -0.25, 0.81)),
        V((0.05, -0.145, 0.81)),
    ]
    geo.polyline('sf_line', flush_pts, 0.010, chrome, segments=6, flanges=False)
    geo.tube('sf_union', (0.09, -0.25, 0.97), (0.12, -0.25, 1.005), 0.022, steel, segments=6)
    geo.box('sf_nv_body', (0.032, 0.032, 0.045), (0.055, -0.25, 0.87), steel, bevel=0.0)
    geo.tube('sf_nv_handle', (0.055, -0.27, 0.87), (0.055, -0.305, 0.87), 0.006, chrome, segments=6)
    geo.tube('sf_boss_dis', (0.14, -0.095, 1.03), (0.14, -0.125, 1.03), 0.018, steel, segments=6, smooth=False)
    geo.tube('sf_boss_seal', (0.05, -0.135, 0.81), (0.05, -0.165, 0.81), 0.018, steel, segments=6, smooth=False)
    objs.append(_merge_component('CMP_seal_flush_piping', 'seal_flush_piping', 'exterior', (0.09, -0.21, 0.92), col))

    # 7. CMP_suction_spool (3 primitives: grey, steel, yellow) ----------------
    geo.tube('ss_flg_a', (0.468, 0, MZ), (0.506, 0, MZ), 0.215, steel, segments=18)
    geo.tube('ss_red', (0.506, 0, MZ), (0.76, 0, MZ), 0.126, grey, radius1=0.122, segments=14)
    geo.tube('ss_run', (0.76, 0, MZ), (1.36, 0, MZ), 0.122, grey, segments=14)
    geo.box('ss_shoe_web', (0.14, 0.024, 0.40), (1.06, 0.0, 0.41), steel, bevel=0.0)
    geo.box('ss_shoe_base', (0.20, 0.22, 0.022), (1.06, 0.0, CONC_TOP + 0.011), steel, bevel=0.0)
    geo.tube('ss_pt_branch', (0.68, 0.0, MZ + 0.115), (0.68, 0.0, 0.875), 0.020, steel, segments=6)
    geo.tube('ss_pt_flg', (0.68, 0.0, 0.875), (0.68, 0.0, 0.920), 0.032, steel, segments=8)
    _valve_gate('ss_gv', (1.36, 0, MZ), (1.76, 0, MZ), 0.122, grey, steel, yellow, wheel_dir=(0, 0, 1))
    geo.tube('ss_tie', (1.76, 0, MZ), (1.80, 0, MZ), 0.125, grey, segments=14)
    geo.tube('ss_flg_b', (1.768, 0, MZ), (1.802, 0, MZ), 0.215, steel, segments=16)
    objs.append(_merge_component('CMP_suction_spool', 'suction_spool', 'exterior', (1.13, 0.0, MZ), col))

    # 8. CMP_discharge_spool (3 primitives: grey, steel, yellow) --------------
    geo.tube('ds_flg_a', (0.14, 0, 1.135), (0.14, 0, 1.170), 0.175, steel, segments=16)
    geo.tube('ds_riser_low', (0.14, 0, 1.170), (0.14, 0, 1.24), 0.095, grey, segments=12)
    geo.tube('ds_pt_tap', (0.14, -0.09, 1.18), (0.14, -0.15, 1.18), 0.016, steel, segments=6)
    geo.box('ds_pt_blk', (0.030, 0.026, 0.034), (0.14, -0.135, 1.18), steel, bevel=0.0)
    _valve_gate('ds_gv', (0.14, 0, 1.24), (0.14, 0, 1.54), 0.092, grey, steel, yellow, wheel_dir=(-1, 0, 0))
    geo.polyline('ds_elbow', [V((0.14, 0, 1.54)), V((0.14, 0, 1.65)), V((0.14, 0.20, 1.65))],
                 0.092, grey, segments=12)
    geo.tube('ds_fm_fa', (0.14, 0.20, 1.65), (0.14, 0.23, 1.65), 0.155, steel, segments=14)
    geo.tube('ds_fm_body', (0.14, 0.23, 1.65), (0.14, 0.47, 1.65), 0.104, grey, segments=14)
    geo.tube('ds_fm_fb', (0.14, 0.47, 1.65), (0.14, 0.50, 1.65), 0.155, steel, segments=14)
    geo.tube('ds_fm_neck', (0.14, 0.35, 1.745), (0.14, 0.35, 1.795), 0.020, steel, segments=6)
    geo.disc('ds_fm_head', (0.14, 0.35, 1.815), 0.044, 0.036, steel, axis='Z', segments=12, bevel=0.0)
    geo.tube('ds_tail', (0.14, 0.50, 1.65), (0.14, 0.70, 1.65), 0.092, grey, segments=12)
    geo.tube('ds_flg_b', (0.14, 0.668, 1.65), (0.14, 0.702, 1.65), 0.165, steel, segments=14)
    objs.append(_merge_component('CMP_discharge_spool', 'discharge_spool', 'exterior', (0.14, 0.26, 1.48), col))

    return objs


def attach_sensor_anchors(component_objs, col):
    """Create zero-draw-call Empty nodes SNS_* parented to their exact physical CMP_* host,
    and also serialize anchor metadata into parent mesh extras (`sensor_anchors`)."""
    by_name = {o.name: o for o in component_objs}
    per_parent = {}
    empties = []
    for spec in SENSOR_ANCHORS:
        parent = by_name[spec['component_node']]
        emp = bpy.data.objects.new(spec['anchor_id'], None)
        emp.empty_display_type = 'SPHERE'
        emp.empty_display_size = 0.035
        col.objects.link(emp)
        emp.parent = parent
        emp.matrix_parent_inverse.identity()
        world_p = V(spec['blender_pos'])
        emp.location = world_p - parent.location
        emp['sensor_id'] = spec['sensor_id']
        emp['component_id'] = spec['component_id']
        bx, by, bz = spec['blender_pos']
        nx, ny, nz = spec['blender_normal']
        three_pos = [round(bx, 4), round(bz, 4), round(-by, 4)]
        three_nrm = [round(nx, 4), round(nz, 4), round(-ny, 4)]
        emp['three_position'] = json.dumps(three_pos)
        emp['three_normal'] = json.dumps(three_nrm)
        per_parent.setdefault(parent.name, []).append({
            'anchorId': spec['anchor_id'],
            'sensorId': spec['sensor_id'],
            'componentId': spec['component_id'],
            'threePosition': three_pos,
            'threeNormal': three_nrm,
        })
        empties.append(emp)
    for pname, items in per_parent.items():
        by_name[pname]['sensor_anchors'] = json.dumps(items)
    return empties


# =========================================================================== TIER B — INTERNALS
# Target ~8,000 triangles across 6 rotating/sealing components.


def _ball_bearing(prefix, xc, r_in, r_out, width, n_balls, m):
    steel = m['steel']
    chrome = m['chrome']
    bronze = m['bronze']
    hw = width * 0.5
    r_mid = 0.5 * (r_in + r_out)
    ball_r = (r_out - r_in) * 0.30
    _ring_shell(f'{prefix}_outer', xc - hw, xc + hw, r_out, r_out, r_mid + ball_r * 0.55, r_mid + ball_r * 0.55,
                0.0, MZ, steel, segments=22)
    _ring_shell(f'{prefix}_inner', xc - hw, xc + hw, r_mid - ball_r * 0.55, r_mid - ball_r * 0.55, r_in, r_in,
                0.0, MZ, chrome, segments=20)
    _ring_shell(f'{prefix}_cage', xc - hw * 0.42, xc + hw * 0.42, r_mid + ball_r * 0.24, r_mid + ball_r * 0.24,
                r_mid - ball_r * 0.24, r_mid - ball_r * 0.24, 0.0, MZ, bronze, segments=20)
    for i in range(n_balls):
        a = 2 * math.pi * i / n_balls
        geo.sphere(f'{prefix}_ball_{i}', (xc, math.cos(a) * r_mid, MZ + math.sin(a) * r_mid),
                   ball_r * 0.94, chrome, segments=10, rings=6)


def build_internal_components(m, col):
    steel = m['steel']
    chrome = m['chrome']
    bronze = m['bronze']
    rubber = m['rubber']

    objs = []

    # 1. CMP_coupling ---------------------------------------------------------
    _ring_shell('cp_hub_m', -0.745, -0.655, 0.068, 0.068, 0.034, 0.034, 0.0, MZ, steel, segments=18)
    _ring_shell('cp_fl_m', -0.665, -0.642, 0.106, 0.106, 0.052, 0.052, 0.0, MZ, steel, segments=20)
    _ring_shell('cp_disc_m', -0.640, -0.628, 0.104, 0.104, 0.058, 0.058, 0.0, MZ, chrome, segments=20)
    _ring_shell('cp_sp_fl_a', -0.626, -0.608, 0.104, 0.104, 0.048, 0.048, 0.0, MZ, chrome, segments=20)
    _ring_shell('cp_spacer', -0.608, -0.512, 0.052, 0.052, 0.038, 0.038, 0.0, MZ, chrome, segments=16)
    _ring_shell('cp_sp_fl_b', -0.512, -0.494, 0.104, 0.104, 0.048, 0.048, 0.0, MZ, chrome, segments=20)
    _ring_shell('cp_disc_p', -0.492, -0.480, 0.104, 0.104, 0.058, 0.058, 0.0, MZ, chrome, segments=20)
    _ring_shell('cp_fl_p', -0.478, -0.455, 0.106, 0.106, 0.050, 0.050, 0.0, MZ, steel, segments=20)
    _ring_shell('cp_hub_p', -0.465, -0.380, 0.064, 0.064, 0.032, 0.032, 0.0, MZ, steel, segments=18)
    _bolts_x('cp_bm', -0.635, 0, MZ, 0.084, 6, 0.008, 0.062, bronze)
    _bolts_x('cp_bp', -0.485, 0, MZ, 0.084, 6, 0.008, 0.062, bronze, phase=math.pi / 6)
    objs.append(_merge_component('CMP_coupling', 'coupling', 'internal', (-0.56, 0.0, MZ), col))

    # 2. CMP_bearing_nde ------------------------------------------------------
    _ball_bearing('bnde_a', -0.305, 0.042, 0.098, 0.028, 10, m)
    _ball_bearing('bnde_b', -0.273, 0.042, 0.098, 0.028, 10, m)
    objs.append(_merge_component('CMP_bearing_nde', 'bearing_nde', 'internal', (-0.289, 0.0, MZ), col))

    # 3. CMP_shaft ------------------------------------------------------------
    steps = [
        (-0.465, -0.350, 0.032, chrome),
        (-0.350, -0.322, 0.039, steel),
        (-0.322, -0.254, 0.042, chrome),
        (-0.254, -0.124, 0.049, chrome),
        (-0.124, -0.056, 0.045, chrome),
        (-0.056, 0.112, 0.048, bronze),
        (0.112, 0.238, 0.038, chrome),
    ]
    for idx, (xa, xb, rad, mat_s) in enumerate(steps):
        geo.tube(f'sh_step_{idx}', (xa, 0, MZ), (xb, 0, MZ), rad, mat_s, segments=18, bevel=0.0)
    geo.box('sh_key_cp', (0.085, 0.010, 0.010), (-0.415, 0.0, MZ + 0.032), steel, bevel=0.0)
    geo.box('sh_key_imp', (0.095, 0.010, 0.010), (0.175, 0.0, MZ + 0.038), steel, bevel=0.0)
    geo.tube('sh_brg_nut', (-0.346, 0, MZ), (-0.325, 0, MZ), 0.052, steel, segments=8, smooth=False)
    geo.tube('sh_imp_nut', (0.238, 0, MZ), (0.262, 0, MZ), 0.045, bronze, segments=6, smooth=False)
    geo.tube('sh_imp_nose', (0.262, 0, MZ), (0.282, 0, MZ), 0.038, chrome, radius1=0.016, segments=16)
    objs.append(_merge_component('CMP_shaft', 'shaft', 'internal', (-0.10, 0.0, MZ), col))

    # 4. CMP_bearing_de -------------------------------------------------------
    _ball_bearing('bde_main', -0.090, 0.045, 0.108, 0.036, 12, m)
    objs.append(_merge_component('CMP_bearing_de', 'bearing_de', 'internal', (-0.090, 0.0, MZ), col))

    # 5. CMP_mechanical_seal --------------------------------------------------
    _ring_shell('ms_gland', 0.018, 0.048, 0.148, 0.148, 0.054, 0.054, 0.0, MZ, chrome, segments=22)
    _bolts_x('ms_stud', 0.033, 0, MZ, 0.122, 4, 0.009, 0.048, steel, phase=math.pi / 4)
    for k in range(4):
        a = math.pi * 0.5 * k
        geo.box(f'ms_clip_{k}', (0.028, 0.016, 0.026),
                (0.008, math.cos(a) * 0.078, MZ + math.sin(a) * 0.078),
                bronze, rot=(a, 0, 0), bevel=0.0)
    _ring_shell('ms_collar', -0.012, 0.016, 0.072, 0.072, 0.049, 0.049, 0.0, MZ, steel, segments=18)
    _ring_shell('ms_stat_face', 0.048, 0.064, 0.082, 0.082, 0.052, 0.052, 0.0, MZ, rubber, segments=20)
    _ring_shell('ms_rot_face', 0.065, 0.082, 0.080, 0.080, 0.050, 0.050, 0.0, MZ, rubber, segments=20)
    _ring_shell('ms_retainer', 0.082, 0.104, 0.086, 0.086, 0.050, 0.050, 0.0, MZ, chrome, segments=20)
    _bolts_x('ms_spring', 0.092, 0, MZ, 0.068, 8, 0.005, 0.024, bronze)
    geo.tube('ms_flush_port', (0.033, -0.142, MZ + 0.03), (0.033, -0.168, MZ + 0.03), 0.013, bronze, segments=6)
    objs.append(_merge_component('CMP_mechanical_seal', 'mechanical_seal', 'internal', (0.045, 0.0, MZ), col))

    # 6. CMP_impeller ---------------------------------------------------------
    _ring_shell('imp_back_shroud', 0.122, 0.138, 0.212, 0.212, 0.056, 0.056, 0.0, MZ, bronze, segments=26)
    _ring_shell('imp_hub', 0.120, 0.236, 0.064, 0.054, 0.038, 0.038, 0.0, MZ, bronze, segments=20)
    _ring_shell('imp_wr_rear', 0.110, 0.122, 0.108, 0.108, 0.094, 0.094, 0.0, MZ, steel, segments=22)
    n_vanes = 7
    n_seg = 5
    for v_idx in range(n_vanes):
        base_a = 2 * math.pi * v_idx / n_vanes
        pts = []
        for s_idx in range(n_seg + 1):
            t = s_idx / n_seg
            r = 0.072 + (0.206 - 0.072) * t
            sweep = base_a - math.radians(68.0) * (t ** 1.15)
            xc = 0.188 - 0.016 * t
            pts.append((xc, math.cos(sweep) * r, MZ + math.sin(sweep) * r))
        for s_idx in range(n_seg):
            p0, p1 = V(pts[s_idx]), V(pts[s_idx + 1])
            w_axial = 0.068 - 0.022 * (s_idx / n_seg)
            geo.beam(f'imp_vane_{v_idx}_{s_idx}', p0, p1, 0.009, w_axial, bronze, up=(1, 0, 0), bevel=0.0)
    _ring_shell('imp_front_shroud', 0.202, 0.232, 0.212, 0.114, 0.194, 0.098, 0.0, MZ, bronze, segments=26)
    _ring_shell('imp_eye_lip', 0.232, 0.252, 0.114, 0.112, 0.098, 0.098, 0.0, MZ, bronze, segments=22)
    _ring_shell('imp_wr_front', 0.234, 0.254, 0.122, 0.122, 0.114, 0.114, 0.0, MZ, steel, segments=22)
    objs.append(_merge_component('CMP_impeller', 'impeller', 'internal', (0.188, 0.0, MZ), col))

    return objs


# =========================================================================== PIPELINE ENTRY


def _export_tier(asset_slug, root_dir, blend_dir, report_dir, objects, extra_meta, args):
    blend_path = os.path.join(blend_dir, f'{asset_slug}.blend')
    glb_path = os.path.join(root_dir, 'public', 'assets', 'models', f'{asset_slug}.glb')
    report_path = os.path.join(report_dir, f'{asset_slug}.json')

    ao = False if args.no_ao else pipeline.bake_vertex_ao(objects, ground=False)
    os.makedirs(blend_dir, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=blend_path, compress=True)
    pipeline.export_glb(glb_path, draco=False, ktx2=not args.no_ktx2)
    pipeline.optimize_glb(glb_path, root_dir, draco=not args.no_draco)

    meta = dict(extra_meta)
    meta.update(vertex_ao_baked=ao, draco=not args.no_draco, ktx2=not args.no_ktx2,
                blend=os.path.relpath(blend_path, root_dir))
    return pipeline.write_report(report_path, objects, glb_path, meta)


def _render_all_previews(ctx):
    """Build combined exterior + internals scene and render all 8 required Phase 3 preview views."""
    pipeline.reset_scene(NAME)
    M._cache.clear()
    m = M.facility_library(ctx.tex_dir, ctx.quality)

    col_ext = geo.collection('P101_Exterior')
    col_int = geo.collection('P101_Internals')
    ext_objs = build_exterior_components(m, col_ext)
    attach_sensor_anchors(ext_objs, col_ext)
    int_objs = build_internal_components(m, col_int)

    all_objs = ext_objs + int_objs
    pipeline.bake_vertex_ao(ext_objs, ground=True, ground_size=12)
    pipeline.bake_vertex_ao(int_objs, ground=False)

    os.makedirs(os.path.dirname(ctx.blend_path), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=ctx.blend_path, compress=True)

    sand = T.desert_sand(512, 101)
    ground = M.pbr('M_PreviewSand', {
        'color': T.to_blender_image('prev_sand_c', sand['color']),
        'orm': T.to_blender_image('prev_sand_orm', T.orm(sand), 'Non-Color'),
        'normal': T.to_blender_image('prev_sand_n', sand['normal'], 'Non-Color'),
    })

    previews = []

    # Shots 1–5: Assembled exterior views
    for o in int_objs:
        o.hide_render = True
    assembled_shots = [
        ('01_assembled_complete', (2.6, -3.4, 1.95), (-0.15, 0.0, 0.85), 36),
        ('02_front_suction_view', (3.7, -0.35, 1.10), (0.20, 0.0, 0.82), 38),
        ('03_side_elevation', (-0.10, -4.1, 1.05), (-0.10, 0.0, 0.85), 36),
        ('04_rear_motor_view', (-3.8, -0.65, 1.25), (-0.50, 0.0, 0.85), 38),
        ('05_isometric_view', (-2.9, -3.2, 2.35), (-0.10, 0.05, 0.85), 36),
    ]
    previews += pipeline.render_previews(assembled_shots, ctx.preview_dir, 1, ground, ground_size=28)

    # Shot 6: Internal assembly isolated
    for o in ext_objs:
        o.hide_render = True
    for o in int_objs:
        o.hide_render = False
    previews += pipeline.render_previews(
        [('06_internal_assembly', (0.85, -1.55, 1.20), (-0.16, 0.0, MZ), 40)],
        ctx.preview_dir, 1, ground, ground_size=28,
    )

    # Shot 7: Full Exploded View (both tiers visible with canonical explode offsets)
    saved_locs = {o.name: o.location.copy() for o in all_objs}
    for o in all_objs:
        o.hide_render = False
        tx, ty, tz = EXPLODE_THREE.get(o.name, (0.0, 0.0, 0.0))
        o.location = saved_locs[o.name] + V((tx, -tz, ty + 0.42))
    previews += pipeline.render_previews(
        [('07_exploded_view', (0.25, -6.6, 2.55), (0.15, 0.0, 1.22), 32)],
        ctx.preview_dir, 1, ground, ground_size=36,
    )
    for o in all_objs:
        o.location = saved_locs[o.name]

    # Shot 8: Sensor anchor locations highlighted with callout markers
    for o in int_objs:
        o.hide_render = True
    marker_mat = M.pbr('M_SensorPreviewMarker', None, color=(0.08, 0.62, 0.92), roughness=0.22, metallic=0.1)
    stem_mat = M.pbr('M_SensorPreviewStem', None, color=(0.95, 0.96, 0.98), roughness=0.3, metallic=0.0)
    marker_parts = []
    for spec in SENSOR_ANCHORS:
        p = V(spec['blender_pos'])
        n = V(spec['blender_normal']).normalized()
        tip = p + n * 0.22 + V((0, 0, 0.06))
        marker_parts.append(geo.sphere(f"mk_{spec['anchor_id']}_base", p, 0.032, marker_mat, segments=14, rings=10))
        marker_parts.append(geo.tube(f"mk_{spec['anchor_id']}_stem", p, tip, 0.007, stem_mat, segments=8))
        marker_parts.append(geo.sphere(f"mk_{spec['anchor_id']}_head", tip, 0.052, marker_mat, segments=16, rings=10))
    geo.take_parts()
    previews += pipeline.render_previews(
        [('08_sensor_anchors', (1.95, -2.55, 1.88), (0.20, 0.0, 1.05), 36)],
        ctx.preview_dir, 1, ground, ground_size=28,
    )
    for mo in marker_parts:
        bpy.data.objects.remove(mo, do_unlink=True)

    return previews


def build_custom(ctx, args):
    t0 = time.time()
    here = os.path.dirname(ctx.blend_path)
    report_dir = os.path.dirname(ctx.report_path)

    # Compact fallback textures in standalone pump GLBs; in EcoOil runtime, shared material
    # maps are rebound directly to OilfieldKit's resident 1024px GPU textures (zero duplicate VRAM).
    tier_tex_quality = 'low'

    # 1. Build & export Tier A — p101_exterior.glb
    pipeline.reset_scene('P101_Exterior')
    M._cache.clear()
    m_ext = M.facility_library(ctx.tex_dir, tier_tex_quality)
    col_ext = geo.collection('P101_Exterior')
    ext_objs = build_exterior_components(m_ext, col_ext)
    attach_sensor_anchors(ext_objs, col_ext)
    ext_report = _export_tier(
        'p101_exterior',
        ctx.root,
        here,
        report_dir,
        ext_objs,
        {
            'asset_id': 'P-101',
            'tier': 'exterior',
            'components': [o.name for o in ext_objs],
            'sensor_anchors': [s['anchor_id'] for s in SENSOR_ANCHORS],
        },
        args,
    )
    print(f"[build] p101_exterior: {ext_report['triangles_total']} tris, "
          f"{ext_report['material_count']} materials, {ext_report['glb_mb']} MB")

    # 2. Build & export Tier B — p101_internals.glb
    pipeline.reset_scene('P101_Internals')
    M._cache.clear()
    m_int = M.facility_library(ctx.tex_dir, tier_tex_quality)
    col_int = geo.collection('P101_Internals')
    int_objs = build_internal_components(m_int, col_int)
    int_report = _export_tier(
        'p101_internals',
        ctx.root,
        here,
        report_dir,
        int_objs,
        {
            'asset_id': 'P-101',
            'tier': 'internal',
            'components': [o.name for o in int_objs],
        },
        args,
    )
    print(f"[build] p101_internals: {int_report['triangles_total']} tris, "
          f"{int_report['material_count']} materials, {int_report['glb_mb']} MB")

    # 3. Combined master .blend + 8 preview renders + summary report
    previews = []
    if not args.no_previews:
        previews = _render_all_previews(ctx)
    elif os.path.isdir(ctx.preview_dir):
        previews = [os.path.join(ctx.preview_dir, fn) for fn in sorted(os.listdir(ctx.preview_dir))
                    if fn.endswith('.png')]

    master_report = {
        'asset': NAME,
        'asset_id': 'P-101',
        'parent_skid': 'PS-101',
        'zone': 'GC-1',
        'exterior': ext_report,
        'internals': int_report,
        'sensor_anchors': SENSOR_ANCHORS,
        'previews': [os.path.relpath(p, ctx.root) for p in previews],
        'build_seconds': round(time.time() - t0, 1),
    }
    os.makedirs(report_dir, exist_ok=True)
    with open(ctx.report_path, 'w') as f:
        json.dump(master_report, f, indent=2)
    print(f"[build] centrifugal_pump complete in {master_report['build_seconds']}s "
          f"({len(previews)} previews)")
