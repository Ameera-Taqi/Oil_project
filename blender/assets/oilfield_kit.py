"""Oilfield equipment kit: the animated pumpjack plus every static facility prop,
exported together so all assets share one material/texture set (one download,
one copy of each texture in GPU memory).

Each prop is one root node named `Kit_<Prop>`, authored around its own origin
(ground level, Blender Z-up, metres) and spread out along +X only so the AO
bake does not see its neighbours; the runtime ignores the node offset.
Connection points (nozzles, flowline ends, power terminals) are stored in the
node's glTF extras as `anchors` (JSON, Blender coordinates) so pipelines and
cables in the scene meet the equipment exactly.
"""
import json
import math

from mathutils import Matrix, Vector

from lib import geo
from lib import materials as M
from assets import pumpjack

NAME = 'OilfieldKit'
V = Vector
TILES = {'M_Concrete': 2.5, 'M_PaintTeal': 1.6, 'M_PaintYellow': 1.4, 'M_PaintGrey': 1.2, 'M_SteelDark': 1.0,
         'M_PaintWhite': 2.2, 'M_Galvanized': 1.0, 'M_Cladding': 1.5, 'M_VehiclePaint': 1.8}

FLOW_Z = 0.33      # centre height of flowlines resting on sleepers
RACK_Z = 3.72      # centre height of the elevated flare header


def _cyl_pt(r, deg, z):
    a = math.radians(deg)
    return V((r * math.cos(a), r * math.sin(a), z))


def _valve_inline(prefix, p0, p1, r, m, wheel_up=True):
    """Flanged gate valve between p0 and p1 with a bonnet and handwheel."""
    p0, p1 = V(p0), V(p1)
    d = (p1 - p0).normalized()
    geo.tube(f'{prefix}fa', p0, p0 + d * 0.04, r * 1.75, m['steel'], segments=14)
    geo.tube(f'{prefix}body', p0 + d * 0.04, p1 - d * 0.04, r * 1.3, m['paint_teal'], segments=14)
    geo.tube(f'{prefix}fb', p1 - d * 0.04, p1, r * 1.75, m['steel'], segments=14)
    c = (p0 + p1) / 2
    up = V((0, 0, 1)) if wheel_up and abs(d.z) < 0.9 else V((1, 0, 0)).cross(d).normalized()
    geo.tube(f'{prefix}bonnet', c, c + up * (r * 2.2 + 0.12), r * 0.75, m['paint_teal'], segments=10)
    geo.tube(f'{prefix}stem', c + up * (r * 2.2 + 0.12), c + up * (r * 2.2 + 0.34), 0.016, m['chrome'], segments=6)
    tip = c + up * (r * 2.2 + 0.3)
    geo.tube(f'{prefix}wheel', tip, tip + up * 0.03, max(0.12, r * 1.9), m['paint_yellow'], segments=16)


def _flange_pair(prefix, p, d, r, m):
    p, d = V(p), V(d).normalized()
    geo.tube(prefix, p - d * 0.04, p + d * 0.04, r * 1.75, m['steel'], segments=14)


def _gauge(prefix, p, d, m):
    p, d = V(p), V(d).normalized()
    geo.tube(f'{prefix}s', p, p + d * 0.12, 0.012, m['steel'], segments=5)
    geo.tube(f'{prefix}f', p + d * 0.12, p + d * 0.17, 0.06, m['chrome'], segments=12)


def _vessel(prefix, x0, x1, zc, r, mat):
    """Horizontal pressure vessel with 2:1 semi-elliptical heads (approximated by cones)."""
    geo.tube(f'{prefix}shell', (x0, 0, zc), (x1, 0, zc), r, mat, segments=32, cap=False)
    for s, x in ((-1, x0), (1, x1)):
        prof = [(0.0, 1.0), (0.12, 0.96), (0.24, 0.86), (0.34, 0.7), (0.42, 0.48), (0.47, 0.24), (0.5, 0.04)]
        for i in range(len(prof) - 1):
            (a, ra), (b, rb) = prof[i], prof[i + 1]
            geo.tube(f'{prefix}head{s}{i}', (x + s * a * r, 0, zc), (x + s * b * r, 0, zc), ra * r, mat, segments=32,
                     radius1=rb * r, cap=(i == len(prof) - 2), sharp_angle=70)


def _saddle(prefix, x, zc, r, m, width=None):
    w = width or r * 1.7
    zb = 0.45
    arc = [(r * 0.98 * math.cos(a), zc + r * 0.98 * math.sin(a)) for a in
           [math.radians(d) for d in range(-35, -146, -10)]]
    poly = [(-w / 2, zb), (w / 2, zb), (w / 2, zb + 0.25)] + arc + [(-w / 2, zb + 0.25)]
    geo.prism(f'{prefix}saddle', poly, -0.12, 0.12, m['paint_white'], bevel=0.01,
              matrix=Matrix.Translation((x, 0, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'Z'))
    geo.box(f'{prefix}plinth', (0.6, w + 0.3, 0.5), (x, 0, 0.2), m['concrete'], bevel=0.03)


# =========================================================================== props


def crude_tank(m):
    """Fixed cone-roof crude storage tank, 12 m x 9 m (~6,400 bbl), spiral stair, roof rail."""
    R, H, z0 = 6.0, 9.0, 0.35
    zt = z0 + H
    white, galv = m['paint_white'], m['galvanized']
    geo.tube('tk_ring', (0, 0, -0.25), (0, 0, z0), R + 0.4, m['concrete'], segments=48, sharp_angle=50)
    courses = 4
    for k in range(courses):
        za, zb = z0 + H * k / courses, z0 + H * (k + 1) / courses
        geo.tube(f'tk_course{k}', (0, 0, za), (0, 0, zb), R, white, segments=48, cap=False)
        if k:
            geo.tube(f'tk_seam{k}', (0, 0, za - 0.015), (0, 0, za + 0.015), R + 0.01, white, segments=48, cap=False)
    geo.tube('tk_girder', (0, 0, zt - 0.75), (0, 0, zt - 0.65), R + 0.16, white, segments=48)
    geo.tube('tk_curb', (0, 0, zt - 0.08), (0, 0, zt + 0.03), R + 0.05, white, segments=48, cap=False)
    rise, r_top = 0.7, 0.45
    geo.tube('tk_roof', (0, 0, zt + 0.03), (0, 0, zt + 0.03 + rise), R + 0.09, white, segments=48, radius1=r_top,
             cap=False, sharp_angle=60)
    geo.disc('tk_roof_top', (0, 0, zt + 0.06 + rise), r_top + 0.05, 0.06, white, axis='Z', segments=16)

    def roof_z(r):
        return zt + 0.03 + rise * (1 - (r - r_top) / (R + 0.09 - r_top))

    for k in range(12):  # anchor chairs
        a = 360 * k / 12 + 15
        p = _cyl_pt(R + 0.09, a, z0 + 0.22)
        geo.box(f'tk_chair{k}', (0.18, 0.3, 0.45), p, white, rot=(0, 0, math.radians(a)), bevel=0.01)

    # spiral stair, climbing counter-clockwise from a0 to a1
    a0, a1 = 25.0, 128.0
    r_in, r_out = R + 0.12, R + 0.98
    n = 44
    for i in range(n):
        t = (i + 0.5) / n
        a = a0 + (a1 - a0) * t
        z = zt * (i + 1) / (n + 1)
        geo.box(f'tk_tread{i}', (r_out - r_in, 0.27, 0.035), _cyl_pt((r_in + r_out) / 2, a, z), galv,
                rot=(0, 0, math.radians(a)), bevel=0.004)
    samples = 12
    for side, r in (('i', r_in), ('o', r_out)):
        pts = [_cyl_pt(r, a0 + (a1 - a0) * k / samples, zt * k / samples - 0.1) for k in range(samples + 1)]
        for k in range(samples):
            geo.beam(f'tk_str{side}{k}', pts[k], pts[k + 1], 0.014, 0.22, galv)
    rail = [_cyl_pt(r_out - 0.02, a0 + (a1 - a0) * k / samples, zt * k / samples) for k in range(samples + 1)]
    for k in range(samples + 1):
        geo.tube(f'tk_srp{k}', rail[k], rail[k] + V((0, 0, 1.0)), 0.022, galv, segments=6, smooth=False)
    for h in (0.5, 1.0):
        for k in range(samples):
            geo.tube(f'tk_srr{h}{k}', rail[k] + V((0, 0, h)), rail[k + 1] + V((0, 0, h)), 0.022, galv, segments=6)
    land_a = a1 + 4
    geo.box('tk_landing', (1.0, 1.4, 0.05), _cyl_pt(R + 0.55, land_a, zt - 0.02), galv,
            rot=(0, 0, math.radians(land_a)), bevel=0.005)
    geo.handrail('tk_landrail', [_cyl_pt(R + 1.02, a1, zt), _cyl_pt(R + 1.02, land_a + 6, zt),
                                 _cyl_pt(R - 0.1, land_a + 6, roof_z(R - 0.1))], galv, post_spacing=0.9)
    geo.box('tk_stairpad', (1.3, 1.3, 0.15), _cyl_pt(R + 0.6, a0 - 4, 0.0), m['concrete'],
            rot=(0, 0, math.radians(a0 - 4)), bevel=0.02)

    # roof perimeter handrail, open at the stair landing
    rr = R - 0.2
    arc = [_cyl_pt(rr, land_a + 8 + d, roof_z(rr)) for d in range(0, 345, 12)]
    geo.handrail('tk_roofrail', arc, galv, post_spacing=1.4)
    # roof fittings
    geo.box('tk_hatch', (0.55, 0.55, 0.28), _cyl_pt(R - 0.9, land_a - 3, roof_z(R - 0.9) + 0.1), m['steel'],
            rot=(0, 0, math.radians(land_a)), bevel=0.02)
    pv = _cyl_pt(2.2, land_a + 20, roof_z(2.2))
    geo.tube('tk_pv_neck', pv, pv + V((0, 0, 0.45)), 0.12, m['steel'], segments=12)
    geo.box('tk_pv_body', (0.42, 0.42, 0.3), pv + V((0, 0, 0.6)), m['paint_teal'], bevel=0.03)
    vent = V((0, 0, zt + 0.1 + rise))
    geo.polyline('tk_vent', [vent, vent + V((0, 0, 0.55)), vent + V((0.35, 0, 0.55)), vent + V((0.35, 0, 0.25))],
                 0.09, m['steel'], segments=10)
    rad = _cyl_pt(R - 1.6, land_a - 12, roof_z(R - 1.6))
    geo.tube('tk_radar', rad, rad + V((0, 0, 0.35)), 0.08, m['steel'], segments=10)
    geo.box('tk_radar_head', (0.22, 0.18, 0.2), rad + V((0, 0, 0.45)), m['paint_grey'], bevel=0.02)

    anchors = {}
    for key, deg, z in (('inlet', -90, 0.9), ('outlet', -66, 0.62), ('drain', -114, 0.45)):
        d = _cyl_pt(1, deg, 0)
        zz = V((0, 0, z))
        geo.tube(f'tk_noz_{key}', d * (R - 0.05) + zz, d * (R + 0.55) + zz, 0.16, white, segments=16)
        _valve_inline(f'tk_v_{key}', d * (R + 0.55) + zz, d * (R + 1.0) + zz, 0.15, m)
        anchors[key] = list(d * (R + 1.0) + zz)
    md = _cyl_pt(1, 162, 0)
    geo.tube('tk_manway', md * (R - 0.05) + V((0, 0, 0.95)), md * (R + 0.3) + V((0, 0, 0.95)), 0.34, white, segments=24)
    geo.tube('tk_manway_cover', md * (R + 0.3) + V((0, 0, 0.95)), md * (R + 0.36) + V((0, 0, 0.95)), 0.4, m['steel'],
             segments=24)
    gd = _cyl_pt(1, 200, 0)
    geo.tube('tk_gauge', gd * (R + 0.32) + V((0, 0, 0.8)), gd * (R + 0.32) + V((0, 0, zt - 0.5)), 0.045, galv,
             segments=8)
    for z in (0.9, zt * 0.5, zt - 0.6):
        geo.tube(f'tk_gauge_br{z}', gd * R + V((0, 0, z)), gd * (R + 0.34) + V((0, 0, z)), 0.03, galv, segments=6)
    return anchors


def separator(m):
    """Horizontal three-phase production separator (2.4 m x 8 m) with top platform and caged ladder."""
    L, r, zc = 8.0, 1.2, 2.05
    white, galv = m['paint_white'], m['galvanized']
    _vessel('sep_', -L / 2, L / 2, zc, r, white)
    for x in (-2.7, 2.7):
        _saddle(f'sep_s{x}', x, zc, r, m)
    top = zc + r
    # inlet: riser from grade to the inlet nozzle on top
    inlet = [V((-5.0, 0, FLOW_Z + 0.05)), V((-5.0, 0, top + 0.55)), V((-3.1, 0, top + 0.55)), V((-3.1, 0, top - 0.1))]
    geo.polyline('sep_in', inlet, 0.11, m['paint_grey'], segments=12)
    _flange_pair('sep_in_fl', V((-3.1, 0, top + 0.12)), (0, 0, 1), 0.11, m)
    _valve_inline('sep_in_v', V((-5.0, 0, 0.9)), V((-5.0, 0, 1.45)), 0.11, m)
    # gas outlet: up to the flare header rack height
    gas = [V((1.2, 0, top - 0.1)), V((1.2, 0, RACK_Z)), V((3.2, 0, RACK_Z))]
    geo.polyline('sep_gas', gas, 0.1, m['paint_yellow'], segments=12)
    _flange_pair('sep_gas_fl', V((1.2, 0, top + 0.15)), (0, 0, 1), 0.1, m)
    # relief valve and vent
    geo.tube('sep_psv_n', (3.0, 0, top - 0.1), (3.0, 0, top + 0.35), 0.07, white, segments=10)
    geo.box('sep_psv', (0.3, 0.26, 0.42), (3.0, 0, top + 0.56), m['paint_red'] if 'paint_red' in m else m['red'],
            bevel=0.03)
    geo.polyline('sep_psv_vent', [V((3.0, 0, top + 0.76)), V((3.0, 0, top + 1.9))], 0.05, m['steel'], segments=8)
    # oil and water outlets underneath, heading towards the tanks (+Y)
    for key, x in (('oil', 2.3), ('water', 0.4)):
        pts = [V((x, 0, zc - r + 0.1)), V((x, 0, FLOW_Z + 0.05)), V((x, 2.1, FLOW_Z + 0.05))]
        geo.polyline(f'sep_{key}', pts, 0.09, m['paint_grey'], segments=12)
        _valve_inline(f'sep_{key}_v', V((x, 0.9, FLOW_Z + 0.05)), V((x, 1.35, FLOW_Z + 0.05)), 0.09, m)
    geo.disc('sep_water_blind', (0.4, 2.12, FLOW_Z + 0.05), 0.17, 0.05, m['steel'], segments=14)
    # level gauge glass and transmitters on the -Y side
    for x in (-1.0, 0.9):
        geo.tube(f'sep_lg{x}', (x, -(r + 0.28), zc - 0.75), (x, -(r + 0.28), zc + 0.75), 0.04, m['chrome'], segments=8)
        for z in (zc - 0.7, zc + 0.7):
            geo.tube(f'sep_lgc{x}{z}', (x, -r * 0.9, z), (x, -(r + 0.3), z), 0.03, m['steel'], segments=6)
    geo.box('sep_tx', (0.2, 0.14, 0.24), (-0.2, -(r + 0.3), zc + 0.2), m['paint_grey'], bevel=0.02)
    _gauge('sep_pg', V((-2.2, 0, top - 0.05)), (0, 0, 1), m)
    # top platform with handrail and caged ladder on -Y
    pz = top + 0.18
    geo.box('sep_deck', (3.4, 1.3, 0.05), (-1.2, -0.35, pz), galv, bevel=0.005)
    for x in (-2.7, 0.3):
        geo.box(f'sep_deck_br{x}', (0.08, 0.9, 0.12), (x, -0.4, pz - 0.1), galv, bevel=0.004)
    geo.handrail('sep_rail', [V((-2.9, 0.3, pz)), V((-2.9, -1.0, pz)), V((0.2, -1.0, pz)), V((0.5, -1.0, pz)),
                              V((0.5, 0.3, pz))], galv, post_spacing=1.1)
    geo.ladder('sep_ladder', (0.0, -(r + 0.55), 0.0), pz, galv, facing=(0, -1, 0), cage_from=2.2)
    return {'inlet': list(inlet[0]), 'gas_out': list(gas[-1]), 'oil_out': [2.3, 2.1, FLOW_Z + 0.05]}


def wellhead(m):
    """Natural-flow wellhead (Christmas tree) on a cellar pad with a guard rail."""
    s, grey, teal, yellow = m['steel'], m['paint_grey'], m['paint_teal'], m['paint_yellow']
    geo.box('wh_pad', (2.6, 2.6, 0.2), (0, 0, 0.1), m['concrete'], bevel=0.03)
    geo.tube('wh_casing', (0, 0, 0.2), (0, 0, 0.52), 0.21, s, segments=20)
    geo.disc('wh_cf', (0, 0, 0.55), 0.33, 0.08, s, axis='Z', segments=24)
    geo.bolts_ring('wh_cb', (0, 0, 0.59), 0.28, 12, 0.016, 0.05, s, axis='Z')
    for sgn in (-1, 1):  # annulus outlets
        geo.tube(f'wh_ann{sgn}', (0, 0, 0.4), (0.0, 0.55 * sgn, 0.4), 0.05, s, segments=10)
        geo.box(f'wh_annv{sgn}', (0.16, 0.18, 0.16), (0, 0.62 * sgn, 0.4), grey, bevel=0.02)
        geo.disc(f'wh_annw{sgn}', (0.0, 0.62 * sgn, 0.55), 0.09, 0.02, yellow, axis='Z', segments=12)
    geo.tube('wh_spool', (0, 0, 0.6), (0, 0, 0.95), 0.17, grey, segments=20)
    geo.disc('wh_tf', (0, 0, 0.97), 0.28, 0.07, s, axis='Z', segments=24)
    z = 1.0
    for k in range(2):  # lower and upper master valves
        geo.box(f'wh_mv{k}', (0.34, 0.34, 0.38), (0, 0, z + 0.2), grey, bevel=0.03)
        geo.tube(f'wh_mvb{k}', (0, 0.17, z + 0.2), (0, 0.42, z + 0.2), 0.07, grey, segments=10)
        geo.disc(f'wh_mvw{k}', (0, 0.5, z + 0.2), 0.2, 0.03, yellow, segments=18)
        geo.disc(f'wh_mvf{k}', (0, 0, z + 0.42), 0.25, 0.06, s, axis='Z', segments=20)
        z += 0.46
    geo.box('wh_cross', (0.32, 0.32, 0.34), (0, 0, z + 0.17), s, bevel=0.03)
    zc = z + 0.17
    for sgn in (-1, 1):  # wing valves
        geo.disc(f'wh_wf{sgn}', (0.22 * sgn, 0, zc), 0.2, 0.05, s, axis='X', segments=18)
        geo.box(f'wh_wv{sgn}', (0.34, 0.3, 0.3), (0.42 * sgn, 0, zc), grey, bevel=0.03)
        geo.tube(f'wh_wvb{sgn}', (0.42 * sgn, 0, zc + 0.15), (0.42 * sgn, 0, zc + 0.42), 0.06, grey, segments=10)
        geo.disc(f'wh_wvw{sgn}', (0.42 * sgn, 0, zc + 0.46), 0.17, 0.03, yellow, axis='Z', segments=16)
    geo.disc('wh_blind', (-0.62, 0, zc), 0.18, 0.05, s, axis='X', segments=16)
    # choke and flowline down to grade on +X
    geo.box('wh_choke', (0.28, 0.26, 0.26), (0.78, 0, zc), s, bevel=0.03)
    geo.tube('wh_choke_b', (0.78, 0, zc + 0.13), (0.78, 0, zc + 0.36), 0.06, s, segments=10)
    flow = [V((0.92, 0, zc)), V((1.3, 0, zc)), V((1.3, 0, FLOW_Z)), V((2.6, 0, FLOW_Z))]
    geo.polyline('wh_flow', flow, 0.07, s, segments=12)
    geo.box('wh_sleeper', (0.3, 0.8, 0.25), (2.1, 0, 0.125), m['concrete'], bevel=0.02)
    # swab valve, tree cap, gauge
    geo.box('wh_swab', (0.3, 0.3, 0.32), (0, 0, zc + 0.36), grey, bevel=0.03)
    geo.disc('wh_swabw', (0, 0.36, zc + 0.36), 0.16, 0.03, yellow, segments=16)
    geo.tube('wh_swabb', (0, 0.15, zc + 0.36), (0, 0.33, zc + 0.36), 0.05, grey, segments=8)
    geo.tube('wh_cap', (0, 0, zc + 0.52), (0, 0, zc + 0.8), 0.11, s, segments=16)
    _gauge('wh_pg', V((0, 0, zc + 0.8)), (0, -0.4, 1), m)
    # guard rail
    c = 1.55
    geo.handrail('wh_guard', [V((-c, -c, 0.2)), V((c, -c, 0.2)), V((c, c, 0.2)), V((-c, c, 0.2))], yellow,
                 height=1.0, post_spacing=1.6, radius=0.03, closed=True)
    return {'flow_out': list(flow[-1])}


def manifold(m):
    """Production header skid: five flowline inlets with block and check valves."""
    grey, s, galv = m['paint_grey'], m['steel'], m['galvanized']
    for y in (-0.8, 0.8):
        geo.channel(f'mf_skid{y}', (-3.4, y, 0.1), (3.4, y, 0.1), 0.2, 0.08, 0.01, m['paint_teal'])
    for x in (-3.3, -1.1, 1.1, 3.3):
        geo.channel(f'mf_x{x}', (x, -0.8, 0.12), (x, 0.8, 0.12), 0.16, 0.07, 0.01, m['paint_teal'])
    zh = 0.95
    geo.tube('mf_header', (-3.0, 0, zh), (3.0, 0, zh), 0.15, grey, segments=16)
    geo.disc('mf_cap', (-3.02, 0, zh), 0.2, 0.06, s, axis='X', segments=16)
    for x in (-2.2, 0.0, 2.2):
        geo.box(f'mf_stand{x}', (0.14, 0.3, zh - 0.27), (x, 0, 0.2 + (zh - 0.27) / 2), galv, bevel=0.01)
    out = [V((3.0, 0, zh)), V((3.5, 0, zh)), V((3.5, 0, FLOW_Z + 0.05)), V((3.95, 0, FLOW_Z + 0.05))]
    geo.polyline('mf_out', out, 0.11, grey, segments=14)
    anchors = {'outlet': list(out[-1])}
    for i in range(5):
        x = -2.4 + i * 1.2
        pts = [V((x, -1.75, FLOW_Z)), V((x, -1.0, FLOW_Z)), V((x, -1.0, zh)), V((x, -0.12, zh))]
        geo.polyline(f'mf_in{i}', pts, 0.07, s, segments=10)
        _valve_inline(f'mf_iv{i}', V((x, -1.0, 0.48)), V((x, -1.0, 0.76)), 0.07, m, wheel_up=False)
        geo.box(f'mf_check{i}', (0.18, 0.3, 0.2), (x, -0.55, zh), grey, bevel=0.02)
        _gauge(f'mf_g{i}', V((x, -1.0, zh)), (0, 0, 1), m)
        anchors[f'inlet{i}'] = list(pts[0])
    return anchors


def pump_skid(m):
    """Twin crude transfer pump skid: Standby Pump B (y = +0.7) is baked into the static kit;
    Duty Pump A bay (y = -0.7) provides concrete foundation, local control station, and exact
    flanged suction/discharge header tie-ins for the interactive P-101 Digital Twin rig."""
    grey, s, teal, yellow = m['paint_grey'], m['steel'], m['paint_teal'], m['paint_yellow']
    geo.box('ps_base', (5.4, 2.8, 0.2), (0, 0, 0.1), m['concrete'], bevel=0.03)
    for y in (-0.7, 0.7):
        # Local start/stop control station pedestals serve both Pump A (P-101) and Standby Pump B
        geo.box(f'ps_lcs{y}', (0.12, 0.3, 0.4), (-2.4, y + 0.45 * (1 if y > 0 else -1), 1.1), m['paint_white'],
                bevel=0.02)
        geo.tube(f'ps_lcsp{y}', (-2.4, y + 0.45 * (1 if y > 0 else -1), 0.2),
                 (-2.4, y + 0.45 * (1 if y > 0 else -1), 0.9), 0.03, m['galvanized'], segments=6)
        if y < 0:
            # Duty Pump A (P-101) is mounted independently as an interactive Digital Twin rig;
            # provide clean mating header flanges at its exact suction and discharge tie-in points.
            _flange_pair('ps_p101_suct_tie', V((1.82, y, 0.72)), V((1, 0, 0)), 0.125, m)
            _flange_pair('ps_p101_dis_tie', V((0.14, 0.0, 1.65)), V((0, 1, 0)), 0.095, m)
            continue
        geo.box(f'ps_plate{y}', (3.4, 0.62, 0.14), (-0.3, y, 0.27), teal, bevel=0.012)
        mz = 0.72
        geo.tube(f'ps_motor{y}', (-1.9, y, mz), (-0.75, y, mz), 0.27, grey, segments=24)
        for k in range(12):
            a = 2 * math.pi * k / 12
            if math.sin(a) < -0.5:
                continue
            geo.box(f'ps_fin{y}{k}', (1.0, 0.05, 0.02), (-1.32, y + math.cos(a) * 0.28, mz + math.sin(a) * 0.28), grey,
                    rot=(a, 0, 0), bevel=0.0)
        geo.disc(f'ps_fan{y}', (-1.98, y, mz), 0.25, 0.12, grey, axis='X', segments=20, bevel=0.02)
        geo.box(f'ps_mfeet{y}', (0.9, 0.5, 0.12), (-1.32, y, 0.4), grey, bevel=0.01)
        geo.box(f'ps_tb{y}', (0.2, 0.18, 0.18), (-1.3, y, mz + 0.34), grey, bevel=0.02)
        geo.box(f'ps_guard{y}', (0.5, 0.36, 0.36), (-0.45, y, mz), yellow, bevel=0.03)
        geo.tube(f'ps_vol{y}', (0.0, y, mz), (0.28, y, mz), 0.34, teal, segments=24, bevel=0.02)
        geo.box(f'ps_pfeet{y}', (0.4, 0.5, 0.2), (0.14, y, 0.42), teal, bevel=0.01)
        geo.tube(f'ps_suct{y}', (0.28, y, mz), (1.4, y, mz), 0.12, grey, segments=14)
        _valve_inline(f'ps_sv{y}', V((1.4, y, mz)), V((1.8, y, mz)), 0.12, m)
        geo.polyline(f'ps_dis{y}', [V((0.14, y, mz + 0.3)), V((0.14, y, 1.65)), V((0.14, 0, 1.65))], 0.09, grey,
                     segments=12)
        _valve_inline(f'ps_dv{y}', V((0.14, y, 1.0)), V((0.14, y, 1.35)), 0.09, m, wheel_up=False)
    geo.polyline('ps_sh', [V((1.8, -0.7, 0.72)), V((2.15, -0.7, 0.72)), V((2.15, 0.7, 0.72)), V((1.8, 0.7, 0.72))],
                 0.13, grey, segments=14)
    suct = [V((2.15, 0, 0.72)), V((2.75, 0, 0.72)), V((2.75, 0, FLOW_Z + 0.05)), V((3.1, 0, FLOW_Z + 0.05))]
    geo.polyline('ps_sin', suct, 0.13, grey, segments=14)
    dis = [V((0.14, 0, 1.65)), V((-2.9, 0, 1.65)), V((-2.9, 0, FLOW_Z + 0.05)), V((-3.2, 0, FLOW_Z + 0.05))]
    geo.polyline('ps_dout', dis, 0.11, grey, segments=14)
    for x in (-1.0, -2.6):
        geo.box(f'ps_dsup{x}', (0.12, 0.12, 1.5), (x, 0, 0.9), m['galvanized'], bevel=0.01)
    return {
        'suction': list(suct[-1]),
        'discharge': list(dis[-1]),
        'p101_origin': [0.0, -0.7, 0.0],
        'p101_suction_tie': [1.8, -0.7, 0.72],
        'p101_discharge_tie': [0.14, 0.0, 1.65],
    }


def elec_skid(m):
    """Well-site electrical: VFD cabinet under a sunshade plus a pad-mounted transformer."""
    galv = m['galvanized']
    geo.box('el_pad', (3.4, 1.8, 0.15), (0, 0, 0.075), m['concrete'], bevel=0.02)
    geo.box('el_vfd', (1.2, 0.6, 1.75), (-0.75, 0, 0.15 + 0.875 + 0.1), m['paint_white'], bevel=0.015)
    geo.box('el_plinth', (1.3, 0.7, 0.1), (-0.75, 0, 0.2), m['paint_grey'], bevel=0.01)
    geo.box('el_seam', (0.012, 0.62, 1.6), (-0.75, 0, 1.12), m['paint_grey'], bevel=0.0)
    for x in (-1.05, -0.45):
        geo.box(f'el_handle{x}', (0.03, 0.05, 0.16), (x + (0.06 if x > -0.75 else -0.06), -0.32, 1.15), m['chrome'],
                bevel=0.005)
    geo.box('el_vent', (0.5, 0.02, 0.25), (-0.75, -0.31, 1.75), m['paint_grey'], bevel=0.0)
    geo.box('el_lamp', (0.08, 0.04, 0.08), (-0.75, -0.32, 1.95), m['lens'], bevel=0.01)
    for x in (-1.55, 0.05):
        geo.tube(f'el_post{x}', (x, 0.5, 0.15), (x, 0.5, 2.55), 0.04, galv, segments=8)
        geo.tube(f'el_postf{x}', (x, -0.5, 0.15), (x, -0.5, 2.35), 0.04, galv, segments=8)
    geo.box('el_shade', (2.0, 1.5, 0.04), (-0.75, 0, 2.48), m['cladding'], rot=(math.radians(-7.5), 0, 0), bevel=0.0)
    # transformer
    geo.box('el_tx', (1.0, 0.9, 1.1), (0.95, 0, 0.15 + 0.55 + 0.05), m['paint_teal'], bevel=0.02)
    for k in range(5):
        y = -0.36 + k * 0.18
        geo.box(f'el_fin{k}', (0.18, 0.025, 0.85), (1.55, y, 0.7), m['paint_teal'], bevel=0.0)
        geo.box(f'el_finb{k}', (0.18, 0.025, 0.85), (0.35, y, 0.7), m['paint_teal'], bevel=0.0)
    for k, y in enumerate((-0.25, 0.0, 0.25)):
        geo.tube(f'el_bush{k}', (0.95, y, 1.3), (0.95, y, 1.55), 0.035, m['paint_grey'], segments=8)
        for z in (1.36, 1.44):
            geo.disc(f'el_shed{k}{z}', (0.95, y, z), 0.06, 0.015, m['paint_grey'], axis='Z', segments=8)
    geo.polyline('el_cable', [V((0.45, 0, 0.9)), V((-0.1, 0, 0.9)), V((-0.1, 0, 0.12))], 0.035, m['rubber'],
                 segments=6)
    geo.tube('el_conduit', (-0.75, 0.0, 0.2), (-0.75, 0.0, -0.2), 0.05, m['galvanized'], segments=8)
    return {'power_in': [0.95, 0.0, 1.55]}


def flare_stack(m):
    """Self-supported, guyed elevated flare (~28 m) with knockout drum, ladder and platform."""
    s, grey, galv, white, red = m['steel'], m['paint_grey'], m['galvanized'], m['paint_white'], m['red']
    geo.box('fl_found', (3.4, 3.4, 0.6), (0, 0, 0.2), m['concrete'], bevel=0.04)
    geo.disc('fl_base', (0, 0, 0.55), 0.95, 0.06, s, axis='Z', segments=24)
    geo.bolts_ring('fl_bolts', (0, 0, 0.58), 0.82, 12, 0.025, 0.1, s, axis='Z')
    geo.tube('fl_skirt', (0, 0, 0.55), (0, 0, 2.0), 0.62, grey, segments=24, radius1=0.55)
    geo.tube('fl_stack1', (0, 0, 2.0), (0, 0, 12.0), 0.55, grey, segments=20, radius1=0.48, cap=False)
    geo.tube('fl_stack2', (0, 0, 12.0), (0, 0, 20.0), 0.48, grey, segments=20, radius1=0.42, cap=False)
    top = 26.0
    for k in range(6):  # aviation obstruction bands
        geo.tube(f'fl_band{k}', (0, 0, 20.0 + k), (0, 0, 21.0 + k), 0.42, red if k % 2 == 0 else white, segments=20,
                 cap=False)
    geo.tube('fl_collar', (0, 0, 17.6), (0, 0, 18.0), 0.52, s, segments=20)
    geo.tube('fl_tip', (0, 0, top), (0, 0, top + 1.6), 0.47, s, segments=20, cap=False)
    geo.tube('fl_tip_in', (0, 0, top + 1.55), (0, 0, top + 1.6), 0.47, m['rubber'], segments=20)
    geo.tube('fl_shield', (0, 0, top + 0.9), (0, 0, top + 1.6), 0.62, s, segments=20, cap=False)
    for k, (ang, rr) in enumerate(((20, 0.58), (140, 0.58), (260, 0.58))):
        p = _cyl_pt(rr, ang, 1.0)
        geo.tube(f'fl_pilot{k}', p, _cyl_pt(rr, ang, top + 1.75), 0.035, s, segments=6)
        geo.box(f'fl_pilot_tip{k}', (0.1, 0.1, 0.18), _cyl_pt(rr, ang, top + 1.8), s, bevel=0.01)
    # platform near the tip
    pz = top - 1.2
    geo.tube('fl_deck', (0, 0, pz - 0.05), (0, 0, pz), 1.7, galv, segments=24)
    for k in range(6):
        a = 60 * k
        geo.beam(f'fl_deck_br{k}', _cyl_pt(0.45, a, pz - 0.7), _cyl_pt(1.6, a, pz - 0.06), 0.06, 0.08, galv)
    rail = [_cyl_pt(1.65, a, pz) for a in range(-60, 241, 30)]
    geo.handrail('fl_rail', rail, galv, post_spacing=1.0)
    geo.ladder('fl_ladder', _cyl_pt(0.85, -90, 0.6), pz, galv, facing=_cyl_pt(1, -90, 0), cage_from=2.4)
    # guy wires to three anchor blocks
    for k, ang in enumerate((90, 210, 330)):
        a = _cyl_pt(15.0, ang, 0.25)
        geo.box(f'fl_anchor{k}', (1.0, 1.0, 0.6), a - V((0, 0, 0.1)), m['concrete'], rot=(0, 0, math.radians(ang)),
                bevel=0.03)
        geo.tube(f'fl_guy{k}', _cyl_pt(0.52, ang, 17.8), a + V((0, 0, 0.25)), 0.014, s, segments=5)
        geo.tube(f'fl_turn{k}', a + V((0, 0, 0.2)), a + V((0, 0, 0.2)) + (_cyl_pt(0.52, ang, 17.8) - a).normalized() * 0.6,
                 0.03, s, segments=6)
    # knockout drum
    kx0, kx1, kr, kz = 9.5, 14.5, 0.9, 1.75
    _vessel('ko_', kx0, kx1, kz, kr, grey)
    for x in (10.6, 13.4):
        _saddle(f'ko_s{x}', x, kz, kr, m)
    geo.polyline('ko_out', [V((kx0 - 0.42, 0, kz)), V((0.6, 0, kz)), V((0.6, 0, 1.4))], 0.16, grey, segments=14)
    for x in (3.0, 6.5):
        geo.box(f'ko_sup{x}', (0.3, 0.5, kz - 0.16), (x, 0, (kz - 0.16) / 2), m['concrete'], bevel=0.02)
    inlet = [V((13.8, 0, kz + kr - 0.1)), V((13.8, 0, RACK_Z)), V((15.2, 0, RACK_Z))]
    geo.polyline('ko_in', inlet, 0.12, m['paint_yellow'], segments=14)
    geo.polyline('ko_drain', [V((11.5, 0, kz - kr + 0.1)), V((11.5, 0, 0.3)), V((11.5, -1.2, 0.3))], 0.05, s,
                 segments=8)
    _valve_inline('ko_dv', V((11.5, -0.5, 0.3)), V((11.5, -0.8, 0.3)), 0.05, m)
    geo.box('ko_lg', (0.12, 0.12, 1.1), (12.2, -(kr + 0.2), kz), m['chrome'], bevel=0.01)
    return {'ko_inlet': list(inlet[-1]), 'tip': [0.0, 0.0, top + 1.6]}


def cabin(m):
    """Portable site office (9 x 3 m) on skids: ribbed cladding, windows, door, steps, AC units."""
    Lx, Ly, z0, Hb = 9.0, 3.0, 0.35, 2.7
    galv, grey = m['galvanized'], m['paint_grey']
    for y in (-1.1, 1.1):
        geo.channel(f'cb_skid{y}', (-Lx / 2 + 0.2, y, 0.17), (Lx / 2 - 0.2, y, 0.17), 0.3, 0.1, 0.012, grey)
    for x in (-3.5, 0, 3.5):
        geo.box(f'cb_block{x}', (0.4, 2.6, 0.06), (x, 0, 0.03), m['concrete'], bevel=0.01)
    geo.box('cb_body', (Lx, Ly, Hb), (0, 0, z0 + Hb / 2), m['cladding'], bevel=0.03)
    geo.box('cb_roof', (Lx + 0.16, Ly + 0.16, 0.12), (0, 0, z0 + Hb + 0.06), m['paint_white'], bevel=0.02)
    for sx in (-1, 1):
        for sy in (-1, 1):
            geo.box(f'cb_corner{sx}{sy}', (0.12, 0.12, Hb + 0.05), (sx * Lx / 2, sy * Ly / 2, z0 + Hb / 2),
                    m['paint_white'], bevel=0.01)
    yf = -Ly / 2
    for x in (-3.3, -1.2, 3.1):
        geo.box(f'cb_wf{x}', (1.3, 0.07, 1.05), (x, yf - 0.02, z0 + 1.6), galv, bevel=0.01)
        geo.box(f'cb_wg{x}', (1.16, 0.06, 0.91), (x, yf - 0.035, z0 + 1.6), m['glass'], bevel=0.0)
        geo.box(f'cb_wm{x}', (0.04, 0.08, 0.92), (x, yf - 0.04, z0 + 1.6), galv, bevel=0.0)
        geo.box(f'cb_sill{x}', (1.36, 0.1, 0.05), (x, yf - 0.05, z0 + 1.05), m['paint_white'], bevel=0.005)
    dx = 1.0
    geo.box('cb_df', (1.02, 0.07, 2.12), (dx, yf - 0.02, z0 + 1.06), galv, bevel=0.01)
    geo.box('cb_door', (0.9, 0.06, 2.02), (dx, yf - 0.035, z0 + 1.03), grey, bevel=0.01)
    geo.box('cb_handle', (0.12, 0.05, 0.03), (dx + 0.32, yf - 0.08, z0 + 1.05), m['chrome'], bevel=0.005)
    geo.box('cb_canopy', (1.5, 0.7, 0.05), (dx, yf - 0.35, z0 + 2.3), galv, rot=(math.radians(8), 0, 0), bevel=0.005)
    geo.box('cb_light', (0.18, 0.1, 0.1), (dx, yf - 0.06, z0 + 2.42), m['lens'], bevel=0.01)
    # steps
    geo.box('cb_land', (1.5, 1.0, 0.05), (dx, yf - 0.55, z0 - 0.03), galv, bevel=0.005)
    for k, h in enumerate((0.22, 0.11)):
        geo.box(f'cb_step{k}', (1.2, 0.3, 0.04), (dx, yf - 1.15 - 0.3 * k, h), galv, bevel=0.004)
    for sx in (-0.72, 0.72):
        geo.tube(f'cb_hr{sx}', (dx + sx, yf - 1.55, 0.95), (dx + sx, yf - 1.0, z0 + 1.0), 0.022, galv, segments=6)
        geo.tube(f'cb_hrp{sx}', (dx + sx, yf - 1.55, 0.0), (dx + sx, yf - 1.55, 0.95), 0.022, galv, segments=6)
        geo.tube(f'cb_hrq{sx}', (dx + sx, yf - 1.0, 0.0), (dx + sx, yf - 1.0, z0 + 1.0), 0.022, galv, segments=6)
    for k, x in enumerate((-2.2, 2.6)):  # split AC condensers on the back wall
        y = Ly / 2 + 0.2
        geo.box(f'cb_ac{k}', (0.85, 0.32, 0.6), (x, y, z0 + 0.55), m['paint_white'], bevel=0.02)
        geo.disc(f'cb_acfan{k}', (x - 0.1, y + 0.165, z0 + 0.55), 0.21, 0.01, m['rubber'], segments=16)
        geo.box(f'cb_acbr{k}', (0.85, 0.36, 0.04), (x, y, z0 + 0.23), galv, bevel=0.0)
        geo.polyline(f'cb_acp{k}', [V((x + 0.3, y, z0 + 0.86)), V((x + 0.3, Ly / 2 + 0.05, z0 + 0.86)),
                                    V((x + 0.3, Ly / 2 + 0.05, z0 + 2.2))], 0.025, m['paint_white'], segments=6)
    geo.box('cb_meter', (0.4, 0.15, 0.5), (Lx / 2 + 0.08, 0.6, z0 + 1.4), m['paint_grey'], bevel=0.015)
    geo.tube('cb_meterc', (Lx / 2 + 0.1, 0.6, z0 + 1.65), (Lx / 2 + 0.1, 0.6, z0 + Hb + 0.4), 0.025, galv, segments=6)
    return {'power_in': [Lx / 2 + 0.1, 0.6, z0 + Hb + 0.4]}


def carport(m):
    """Steel car-park shade (12 x 6 m) with a sloped ribbed roof."""
    galv = m['galvanized']
    hf, hb = 2.6, 3.1
    for x in (-5.8, -1.95, 1.95, 5.8):
        for y, h in ((-2.7, hf), (2.7, hb)):
            geo.box(f'cp_col{x}{y}', (0.14, 0.14, h), (x, y, h / 2), galv, bevel=0.008)
            geo.box(f'cp_base{x}{y}', (0.45, 0.45, 0.12), (x, y, 0.04), m['concrete'], bevel=0.02)
        geo.beam(f'cp_raf{x}', (x, -3.1, hf - 0.03), (x, 3.1, hb + 0.03), 0.12, 0.22, galv)
    for y, h in ((-2.7, hf), (2.7, hb)):
        geo.beam(f'cp_beam{y}', (-6.2, y, h + 0.05), (6.2, y, h + 0.05), 0.12, 0.25, galv)
    ang = math.atan2(hb - hf, 6.2)
    geo.box('cp_roof', (12.8, 6.6, 0.04), (0, 0, (hf + hb) / 2 + 0.2), m['cladding'], rot=(ang, 0, 0), bevel=0.0)
    return {}


def pickup(m):
    """Generic double-cab utility pickup (5.3 x 1.86 m), fictional design."""
    paint, glass, rub, galv = m['vehicle'], m['glass'], m['rubber'], m['galvanized']
    W = 0.9

    def arch(cx):
        out = []
        for k in range(9):
            a = math.radians(168 - 156 * k / 8)
            out.append((cx + 0.5 * math.cos(a), 0.38 + 0.5 * math.sin(a)))
        return out

    body = [(-2.62, 0.5)] + arch(-1.65) + arch(1.55) + [(2.56, 0.5), (2.68, 0.6), (2.7, 0.88), (2.6, 1.04),
                                                          (1.3, 1.14), (-0.62, 1.14), (-0.62, 0.86), (-2.62, 0.86)]
    geo.prism('pk_body', body, -W, W, paint, bevel=0.035, bevel_segments=2)
    cab = [(-0.62, 1.12), (1.28, 1.12), (0.46, 1.79), (-0.55, 1.81)]
    geo.prism('pk_cab', cab, -0.82, 0.82, paint, bevel=0.06, bevel_segments=3)
    for sgn in (-1, 1):
        y0, y1 = (0.815, 0.832) if sgn > 0 else (-0.832, -0.815)
        geo.prism(f'pk_wr{sgn}', [(-0.47, 1.24), (0.27, 1.24), (0.27, 1.71), (-0.47, 1.72)], y0, y1, glass, bevel=0.0)
        geo.prism(f'pk_wf{sgn}', [(0.37, 1.24), (1.06, 1.24), (0.5, 1.7), (0.37, 1.7)], y0, y1, glass, bevel=0.0)
        geo.box(f'pk_bed{sgn}', (1.98, 0.06, 0.3), (-1.62, 0.87 * sgn, 0.99), paint, bevel=0.012)
        geo.box(f'pk_mirror{sgn}', (0.1, 0.2, 0.16), (1.02, 0.97 * sgn, 1.3), rub, bevel=0.02)
        geo.box(f'pk_tail{sgn}', (0.04, 0.12, 0.3), (-2.63, 0.8 * sgn, 0.98), m['red'], bevel=0.01)
        geo.box(f'pk_head{sgn}', (0.04, 0.32, 0.12), (2.68, 0.62 * sgn, 0.9), m['chrome'], bevel=0.01)
        geo.box(f'pk_handle{sgn}', (0.14, 0.03, 0.03), (0.15, 0.915 * sgn, 1.08), m['chrome'], bevel=0.005)
        geo.box(f'pk_handle2{sgn}', (0.14, 0.03, 0.03), (-0.5, 0.915 * sgn, 1.08), m['chrome'], bevel=0.005)
        geo.box(f'pk_seam{sgn}', (0.012, 0.012, 0.6), (-0.6, 0.905 * sgn, 0.85), rub, bevel=0.0)
        geo.box(f'pk_seamb{sgn}', (0.012, 0.012, 0.6), (0.32, 0.905 * sgn, 0.85), rub, bevel=0.0)
        geo.box(f'pk_step{sgn}', (1.6, 0.14, 0.05), (-0.1, 0.92 * sgn, 0.42), rub, bevel=0.01)
    geo.box('pk_tailgate', (0.06, 1.8, 0.3), (-2.6, 0, 0.99), paint, bevel=0.012)
    ang = math.atan2(1.79 - 1.12, 1.28 - 0.46)
    geo.box('pk_ws', (0.012, 1.5, 0.92), (0.88, 0, 1.46), glass, rot=(0, -(math.pi / 2 - ang), 0), bevel=0.0)
    geo.box('pk_rw', (0.012, 1.3, 0.42), (-0.635, 0, 1.5), glass, bevel=0.0)
    geo.box('pk_grille', (0.03, 1.0, 0.26), (2.705, 0, 0.84), rub, bevel=0.005)
    geo.box('pk_bumper_f', (0.2, 1.9, 0.22), (2.68, 0, 0.55), galv, bevel=0.03)
    geo.box('pk_bumper_r', (0.16, 1.86, 0.18), (-2.66, 0, 0.56), galv, bevel=0.03)
    geo.box('pk_plate', (0.01, 0.52, 0.12), (-2.745, 0, 0.56), m['paint_white'], bevel=0.0)
    geo.box('pk_under', (4.4, 1.4, 0.2), (-0.05, 0, 0.42), rub, bevel=0.02)
    geo.box('pk_beacon', (0.26, 0.16, 0.08), (0.0, 0, 1.86), m['lens'], bevel=0.02)
    geo.box('pk_beacon_b', (0.3, 0.2, 0.03), (0.0, 0, 1.82), rub, bevel=0.005)
    for x in (-1.65, 1.55):
        geo.box(f'pk_well{x}', (1.0, 1.5, 0.4), (x, 0, 0.66), rub, bevel=0.0)
        for sgn in (-1, 1):
            y = 0.79 * sgn
            geo.tube(f'pk_tire{x}{sgn}', (x, y - 0.13, 0.38), (x, y + 0.13, 0.38), 0.38, rub, segments=24, bevel=0.04,
                     bevel_segments=2)
            geo.disc(f'pk_rim{x}{sgn}', (x, y + 0.13 * sgn, 0.38), 0.25, 0.02, galv, segments=20)
            geo.disc(f'pk_hub{x}{sgn}', (x, y + 0.145 * sgn, 0.38), 0.08, 0.02, m['chrome'], segments=10)
    return {}


def barrier(m):
    """Precast concrete safety barrier (New Jersey profile), 3 m long."""
    prof = [(-0.3, 0.0), (0.3, 0.0), (0.3, 0.08), (0.12, 0.33), (0.075, 0.81), (-0.075, 0.81), (-0.12, 0.33),
            (-0.3, 0.08)]
    geo.prism('br_body', prof, -1.48, 1.48, m['concrete'], bevel=0.02)
    for y in (-1.0, 1.0):
        geo.box(f'br_band{y}', (0.17, 0.3, 0.12), (0.0, y, 0.72), m['red'], bevel=0.0)
    return {}


def sleeper(m):
    """Concrete pipe sleeper with a steel bearing plate (flowline support)."""
    geo.box('sl_block', (0.32, 1.0, 0.24), (0, 0, 0.1), m['concrete'], bevel=0.02)
    geo.box('sl_plate', (0.22, 0.8, 0.02), (0, 0, 0.23), m['steel'], bevel=0.0)
    return {}


def rack_t(m):
    """Single-column T pipe support for the elevated flare header."""
    top = RACK_Z - 0.13
    geo.box('rt_ped', (0.6, 0.6, 0.35), (0, 0, 0.1), m['concrete'], bevel=0.02)
    geo.box('rt_plate', (0.4, 0.4, 0.03), (0, 0, 0.29), m['steel'], bevel=0.0)
    geo.ibeam('rt_col', (0, 0, 0.3), (0, 0, top - 0.1), 0.2, 0.2, 0.01, 0.015, m['galvanized'], up=(1, 0, 0))
    geo.ibeam('rt_arm', (0, -0.9, top - 0.1), (0, 0.9, top - 0.1), 0.2, 0.15, 0.01, 0.015, m['galvanized'])
    for y in (-0.6, 0.6):
        geo.angle_iron(f'rt_brace{y}', (0, 0.05 * (1 if y > 0 else -1), top - 0.8), (0, y, top - 0.2), 0.06, 0.006,
                       m['galvanized'])
    return {}


def gate_valve(m):
    """Inline gate valve for an 8-inch (r = 0.11 m) line along X, centred on the pipe axis."""
    _valve_inline('gv_', V((-0.32, 0, 0)), V((0.32, 0, 0)), 0.11, m)
    return {}


def drums(m):
    """Cluster of 200-litre drums on a timber pallet (maintenance yard clutter)."""
    geo.box('dr_pallet', (1.2, 1.2, 0.14), (0, 0, 0.07), m['paint_grey'], bevel=0.01)
    cols = [m['paint_teal'], m['red'], m['paint_yellow'], m['paint_teal']]
    for k, (x, y) in enumerate(((-0.3, -0.3), (0.3, -0.3), (-0.3, 0.3), (0.3, 0.3))):
        geo.tube(f'dr_{k}', (x, y, 0.14), (x, y, 1.02), 0.29, cols[k], segments=18, bevel=0.01)
        for z in (0.43, 0.73):
            geo.tube(f'dr_hoop{k}{z}', (x, y, z - 0.012), (x, y, z + 0.012), 0.297, cols[k], segments=18, cap=False)
    geo.tube('dr_loose', (1.1, -0.2, 0.29), (1.1, 0.68, 0.29), 0.29, m['paint_yellow'], segments=18, bevel=0.01)
    return {}


def cone(m):
    """Traffic cone with reflective band."""
    geo.box('cn_base', (0.38, 0.38, 0.035), (0, 0, 0.0175), m['rubber'], bevel=0.008)
    geo.tube('cn_body', (0, 0, 0.035), (0, 0, 0.72), 0.16, m['lens'], segments=14, radius1=0.028)
    geo.tube('cn_band', (0, 0, 0.36), (0, 0, 0.48), 0.098, m['paint_white'], segments=14, radius1=0.08, cap=False)
    return {}


PROPS = [
    ('Kit_Tank', crude_tank, 8.0),
    ('Kit_Separator', separator, 6.0),
    ('Kit_Wellhead', wellhead, 3.0),
    ('Kit_Manifold', manifold, 4.5),
    ('Kit_PumpSkid', pump_skid, 4.0),
    ('Kit_ElecSkid', elec_skid, 2.5),
    ('Kit_FlareStack', flare_stack, 16.0),
    ('Kit_Cabin', cabin, 5.5),
    ('Kit_Carport', carport, 7.0),
    ('Kit_Pickup', pickup, 3.2),
    ('Kit_Barrier', barrier, 2.0),
    ('Kit_Sleeper', sleeper, 1.0),
    ('Kit_RackT', rack_t, 1.5),
    ('Kit_GateValve', gate_valve, 1.0),
    ('Kit_Drums', drums, 1.8),
    ('Kit_Cone', cone, 0.6),
]


PUMPJACK_LOD_RATIO = 0.28


def pumpjack_lods(objects, ratio=PUMPJACK_LOD_RATIO):
    """Distance LOD for each animated pumpjack group: a decimated copy parented to the
    group at identity, so it follows the same animation. Named PJL_<group>; the
    Decimate modifier is applied by the glTF exporter (export_apply)."""
    lods = []
    for obj in [o for o in objects if o.name.startswith('PJ_')]:
        lod = obj.copy()
        lod.data = obj.data.copy()
        lod.animation_data_clear()
        lod.name = 'PJL_' + obj.name[3:]
        for c in obj.users_collection:
            c.objects.link(lod)
        lod.parent = obj
        lod.matrix_parent_inverse.identity()
        lod.location = (0, 0, 0)
        lod.rotation_mode = 'XYZ'
        lod.rotation_euler = (0, 0, 0)
        lod.scale = (1, 1, 1)
        lod.hide_render = True  # keep previews showing LOD0 only
        for mod in list(lod.modifiers):
            lod.modifiers.remove(mod)
        dec = lod.modifiers.new('LOD1', 'DECIMATE')
        dec.decimate_type = 'COLLAPSE'
        dec.ratio = ratio
        dec.use_collapse_triangulate = True
        lods.append(lod)
    return lods


def build(ctx):
    m = M.facility_library(ctx.tex_dir, ctx.quality)
    pj = pumpjack.build(ctx)
    for o in pj['objects']:
        o.name = 'PJ_' + o.name
        o['kit_prop'] = 'Pumpjack'
    col = geo.collection('Kit')

    objects = list(pj['objects'])
    shots = [('pumpjack', (13.0, -14.0, 4.2), (-0.3, 0, 3.0), 35)]
    cursor = 14.0
    layout = {}
    for name, builder, radius in PROPS:
        anchors = builder(m)
        obj = geo.merge(name, geo.take_parts(), (0, 0, 0), col, TILES)
        cursor += radius + 6.0
        obj.location = (cursor, 0.0, 0.0)
        cursor += radius
        obj['kit_prop'] = name[4:]
        obj['anchors'] = json.dumps({k: [round(c, 4) for c in v] for k, v in anchors.items()})
        objects.append(obj)
        layout[name] = {'offset_x': obj.location.x, 'triangles': geo.triangle_count(obj), 'anchors': anchors}
        d = max(radius * 2.6, 4.0)
        h = max(radius * 0.9, 1.6) if name != 'Kit_FlareStack' else 14.0
        shots.append((name[4:].lower(), (cursor - radius + d * 0.75, -d, h), (cursor - radius, 0, h * 0.55), 35))

    meta = {
        'asset': NAME,
        'real_world_scale': 'metres (1 unit = 1 m)',
        'props': {k: {'triangles': v['triangles'], 'anchors': {a: [round(c, 3) for c in p] for a, p in
                                                               v['anchors'].items()}} for k, v in layout.items()},
        'pumpjack': pj['meta'],
        'flow_z': FLOW_Z,
        'rack_z': RACK_Z,
        'pumpjack_lod_ratio': PUMPJACK_LOD_RATIO,
    }
    return dict(objects=objects, preview_shots=shots, preview_frame=pj['preview_frame'], meta=meta,
                ground_size=int(cursor * 2 + 80), post_bake=pumpjack_lods)
