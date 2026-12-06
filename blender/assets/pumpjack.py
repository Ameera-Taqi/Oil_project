"""Conventional beam pumping unit (fictional, ~C-320 class), built procedurally.

Coordinate frame (Blender): Z up, X along the walking beam with the well at +X,
Y lateral. Origin = ground level at the centre of the unit. Metres throughout.

Animated groups (one glTF node each, so the whole unit is ~6 nodes):
  Static      frame, foundation, Samson post, reducer, motor, guard, wellhead
  Crank       crankshaft, crank arms, counterweights, crank pins     (rotates about O)
  WalkingBeam beam, horsehead, equalizer, saddle                     (rotates about B)
  Pitman      both connecting rods (identical motion)                (pin -> equalizer)
  RodString   carrier bar, rod clamp, polished rod                   (vertical stroke)
  Bridle      wireline from horsehead to carrier bar                 (stretches)
"""
import math

from mathutils import Vector

from lib import geo
from lib import materials as M

NAME = 'Pumpjack'

# --------------------------------------------------------------------------- key dimensions
FOUND_TOP = 0.35          # concrete foundation height
SKID_TOP = 0.75           # top of steel base skid
B = Vector((0.8, 0.0, 5.6))   # saddle (beam pivot) bearing
A = 3.5                   # pivot -> horsehead face radius (front arm)
X_WELL = B.x + A          # wireline / polished rod axis
O = Vector((-2.45, 0.0, 2.42))  # crankshaft (low-speed shaft) axis
R = 0.95                  # crank radius (pin offset)
E0 = Vector((-3.0, 0.0, -0.30))  # equalizer bearing offset from B at rest (beam level)
PITMAN_Y = 1.07
CRANK_Y = 0.95
SPM = 10.0                # strokes per minute
FPS = 30
CABLE_Y = 0.12


# --------------------------------------------------------------------------- kinematics (XZ plane)

def _pin(theta):
    return Vector((O.x + R * math.cos(theta), 0.0, O.z + R * math.sin(theta)))


def _rot(v, a):
    c, s = math.cos(a), math.sin(a)
    return Vector((v.x * c - v.z * s, 0.0, v.x * s + v.z * c))


def _equalizer(p, L, prev=None):
    """Intersect circle(B, |E0|) with circle(P, L); pick the branch nearest the previous solution."""
    r1 = E0.length
    d_vec = p - B
    d = d_vec.length
    a = (r1 * r1 - L * L + d * d) / (2 * d)
    h = math.sqrt(max(r1 * r1 - a * a, 0.0))
    base = B + d_vec * (a / d)
    perp = Vector((-d_vec.z, 0.0, d_vec.x)) / d
    cands = [base + perp * h, base - perp * h]
    ref = prev if prev is not None else B + E0
    return min(cands, key=lambda e: (e - ref).length)


def _phi(e):
    """Signed beam angle (CCW, viewed from -Y) that carries E0 onto e - B."""
    v = e - B
    return math.atan2(E0.x * v.z - E0.z * v.x, E0.x * v.x + E0.z * v.z)


def solve(L, n=360):
    out, prev = [], None
    for i in range(n + 1):
        th = -2 * math.pi * i / n          # clockwise when viewed with the well on the right
        p = _pin(th)
        e = _equalizer(p, L, prev)
        prev = e
        out.append((th, p, e, _phi(e)))
    return out


def pitman_length():
    """Choose the connecting-rod length so the beam oscillates symmetrically about level."""
    # A longer rod lifts the equalizer, tipping the horsehead down (mean angle decreases).
    r1 = E0.length
    lo = (O - B).length + R - r1 + 0.02   # shortest rod that still lets the crank turn fully
    hi = (O - B).length - R + r1 - 0.02
    for _ in range(60):
        mid = (lo + hi) / 2
        phis = [s[3] for s in solve(mid, 180)]
        if (max(phis) + min(phis)) / 2 > 0:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def _hull(points):
    pts = sorted(set(points))

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def _circle_pts(cx, cz, r, n=20):
    return [(round(cx + r * math.cos(2 * math.pi * i / n), 5), round(cz + r * math.sin(2 * math.pi * i / n), 5))
            for i in range(n)]


# --------------------------------------------------------------------------- build


def build(ctx):
    mat = M.industrial_library(ctx.tex_dir, ctx.quality)
    yellow, grey = mat['paint_yellow'], mat['paint_grey']
    red, blue = mat['paint_crimson'], mat['paint_blue']  # livery: red moving parts, blue Samson post, yellow base
    steel, conc, chrome, rubber = mat['steel'], mat['concrete'], mat['chrome'], mat['rubber']
    tiles = {'M_Concrete': 2.5, 'M_PaintTeal': 1.6, 'M_PaintYellow': 1.4, 'M_PaintGrey': 1.2, 'M_SteelDark': 1.0,
             'M_PaintCrimson': 1.6, 'M_PaintBlue': 1.6}
    col = geo.collection(NAME)

    L = pitman_length()
    cycle = solve(L, 360)
    phis = [s[3] for s in cycle]
    phi_max = max(abs(p) for p in phis)
    stroke = A * (max(phis) - min(phis))
    stuffing_top = 1.62
    zc0 = max(3.05, stuffing_top + 0.45 + A * phi_max)

    # ================================================================ STATIC
    # Concrete foundation with chamfered edges, plus a wellhead pad.
    geo.box('found_main', (8.9, 2.6, FOUND_TOP), (-1.5, 0, FOUND_TOP / 2), conc, bevel=0.04)
    geo.box('found_well', (1.7, 1.7, 0.25), (X_WELL, 0, 0.125), conc, bevel=0.035)
    for x in (-5.4, -3.3, -1.0, 1.3, 2.5):
        for y in (-0.5, 0.5):
            geo.tube(f'anchor{x}{y}', (x, y, FOUND_TOP), (x, y, FOUND_TOP + 0.06), 0.022, steel, segments=6)

    # Base skid: two wide-flange rails with cross members.
    zs = (FOUND_TOP + SKID_TOP) / 2
    hs = SKID_TOP - FOUND_TOP
    for y in (-0.5, 0.5):
        geo.ibeam(f'skid{y}', (-5.6, y, zs), (2.75, y, zs), hs, 0.22, 0.014, 0.022, yellow)
    for x in (-5.45, -4.1, -3.0, -1.9, -0.3, 1.0, 2.6):
        geo.ibeam(f'skidx{x}', (x, -0.39, zs), (x, 0.39, zs), hs * 0.85, 0.16, 0.012, 0.018, yellow)

    # Samson post: four wide-flange legs, cap plate, bracing.
    top_z = B.z - 0.26
    legs = []
    for y_sign in (-1, 1):
        f0 = Vector((B.x + 1.55, 0.85 * y_sign, SKID_TOP))
        f1 = Vector((B.x + 0.18, 0.30 * y_sign, top_z))
        r0 = Vector((B.x - 1.2, 0.85 * y_sign, SKID_TOP))
        r1 = Vector((B.x - 0.18, 0.30 * y_sign, top_z))
        geo.ibeam(f'leg_f{y_sign}', f0, f1, 0.22, 0.16, 0.012, 0.018, blue, up=(1, 0, 0))
        geo.ibeam(f'leg_r{y_sign}', r0, r1, 0.22, 0.16, 0.012, 0.018, blue, up=(1, 0, 0))
        legs.append((f0, f1, r0, r1))
        for t in (0.33, 0.66):
            a = f0.lerp(f1, t)
            b = r0.lerp(r1, t)
            geo.angle_iron(f'tie{y_sign}{t}', a, b, 0.09, 0.009, blue)
        # diagonal in the side frame
        geo.angle_iron(f'diag{y_sign}', f0.lerp(f1, 0.05), r0.lerp(r1, 0.33), 0.08, 0.008, blue)
        geo.angle_iron(f'diag2{y_sign}', r0.lerp(r1, 0.36), f0.lerp(f1, 0.66), 0.08, 0.008, blue)
        # base gussets
        for base in (f0, r0):
            geo.box(f'gusset{base.x}{y_sign}', (0.34, 0.24, 0.025), (base.x, base.y, SKID_TOP + 0.012), blue, bevel=0.006)
    # X-brace in the rear plane (the front plane carries the ladder).
    (_, _, lr0, lr1), (_, _, rr0, rr1) = legs
    geo.angle_iron('xb1', lr0.lerp(lr1, 0.12), rr0.lerp(rr1, 0.55), 0.075, 0.008, blue)
    geo.angle_iron('xb2', rr0.lerp(rr1, 0.12), lr0.lerp(lr1, 0.55), 0.075, 0.008, blue)
    geo.box('post_cap', (0.62, 0.9, 0.06), (B.x, 0, top_z + 0.03), blue, bevel=0.01)
    for y in (-0.3, 0.3):
        geo.box(f'pillow{y}', (0.34, 0.16, 0.16), (B.x, y, B.z - 0.12), steel, bevel=0.02)
        geo.disc(f'pillow_cap{y}', (B.x, y, B.z), 0.12, 0.16, steel, segments=20, bevel=0.012)
        geo.tube(f'pillow_bolt_a{y}', (B.x - 0.12, y, B.z - 0.2), (B.x - 0.12, y, B.z + 0.05), 0.014, steel, segments=6)
        geo.tube(f'pillow_bolt_b{y}', (B.x + 0.12, y, B.z - 0.2), (B.x + 0.12, y, B.z + 0.05), 0.014, steel, segments=6)
    geo.tube('saddle_shaft', (B.x, -0.42, B.z), (B.x, 0.42, B.z), 0.065, steel, segments=16)

    # Ladder on the front of the Samson post.
    l0 = Vector((B.x + 1.42, 0, SKID_TOP))
    l1 = Vector((B.x + 0.32, 0, top_z - 0.05))
    for y in (-0.21, 0.21):
        geo.tube(f'ladder_rail{y}', l0 + Vector((0, y, 0)), l1 + Vector((0, y, 0)), 0.022, yellow, segments=8)
    n_rungs = int((l1 - l0).length / 0.3)
    for i in range(1, n_rungs):
        p = l0.lerp(l1, i / n_rungs)
        geo.tube(f'rung{i}', p + Vector((0, -0.21, 0)), p + Vector((0, 0.21, 0)), 0.014, yellow, segments=6)

    # Gear reducer on a raised sub-base.
    geo.box('reducer_base', (2.2, 1.05, 0.26), (O.x - 0.35, 0, SKID_TOP + 0.13), yellow, bevel=0.012)
    I = Vector((O.x - 0.85, 0, O.z - 0.62))  # input (high-speed) shaft
    housing_bottom = SKID_TOP + 0.26
    prof = _hull(_circle_pts(O.x, O.z, 0.6, 28) + _circle_pts(I.x, I.z, 0.42, 20) +
                 [(O.x + 0.6, housing_bottom), (I.x - 0.42, housing_bottom)])
    geo.prism('reducer_housing', prof, -0.42, 0.42, red, bevel=0.03, bevel_segments=3)
    # bearing caps and split-line bolts
    for y in (-1, 1):
        geo.disc(f'lss_cap{y}', (O.x, 0.46 * y, O.z), 0.25, 0.08, red, segments=28, bevel=0.012)
        geo.bolts_ring(f'lss_bolt{y}', (O.x, 0.48 * y, O.z), 0.2, 8, 0.016, 0.04 * y, steel)
        geo.disc(f'hss_cap{y}', (I.x, 0.45 * y, I.z), 0.16, 0.06, red, segments=20, bevel=0.01)
    for x in (O.x - 1.0, O.x - 0.5, O.x, O.x + 0.35):
        geo.tube(f'split_bolt{x}', (x, -0.47, O.z), (x, 0.47, O.z), 0.016, steel, segments=6)
    geo.tube('breather', (O.x - 0.2, 0, O.z + 0.55), (O.x - 0.2, 0, O.z + 0.72), 0.03, steel, segments=8)
    geo.disc('breather_cap', (O.x - 0.2, 0, O.z + 0.74), 0.06, 0.04, steel, axis='Z', segments=10)
    geo.box('lift_lug', (0.18, 0.05, 0.12), (O.x + 0.2, 0, O.z + 0.62), red, bevel=0.008)
    geo.tube('hss_shaft', (I.x, -0.62, I.z), (I.x, 0.55, I.z), 0.055, steel, segments=12)
    geo.disc('brake_drum', (I.x, 0.6, I.z), 0.24, 0.12, steel, segments=24, bevel=0.01)

    # Prime mover: finned electric motor on slide rails, belt guard to the reducer sheave.
    Mx, Mz = -4.6, SKID_TOP + 0.14 + 0.32
    for y in (-0.3, 0.3):
        geo.channel(f'motor_rail{y}', (Mx - 0.55, y, SKID_TOP + 0.07), (Mx + 0.55, y, SKID_TOP + 0.07), 0.14, 0.07,
                    0.01, yellow, up=(0, 0, 1))
    geo.tube('motor_body', (Mx, -0.38, Mz), (Mx, 0.38, Mz), 0.3, grey, segments=24, bevel=0.0)
    for i in range(14):
        a = 2 * math.pi * i / 14
        c = Vector((Mx + math.cos(a) * 0.31, 0, Mz + math.sin(a) * 0.31))
        if c.z < Mz - 0.22:
            continue
        geo.box(f'fin{i}', (0.05, 0.7, 0.025), c, grey, bevel=0.0, rot_y=-a)
    geo.disc('motor_end_a', (Mx, -0.42, Mz), 0.28, 0.08, grey, segments=24, bevel=0.02)
    geo.disc('motor_end_b', (Mx, 0.42, Mz), 0.28, 0.08, grey, segments=24, bevel=0.02)
    geo.disc('motor_fan_cover', (Mx, 0.5, Mz), 0.24, 0.1, grey, segments=24, bevel=0.03)
    geo.box('motor_feet', (0.5, 0.7, 0.1), (Mx, 0, SKID_TOP + 0.19), grey, bevel=0.01)
    geo.box('terminal_box', (0.22, 0.2, 0.16), (Mx, 0.05, Mz + 0.36), grey, bevel=0.015)
    geo.tube('conduit', (Mx, 0.05, Mz + 0.44), (Mx - 0.3, 0.05, Mz + 0.44), 0.025, steel, segments=6)
    geo.tube('conduit_down', (Mx - 0.3, 0.05, Mz + 0.44), (Mx - 0.3, 0.05, FOUND_TOP), 0.025, steel, segments=6)
    guard_prof = _hull(_circle_pts(I.x, I.z, 0.56, 28) + _circle_pts(Mx, Mz, 0.33, 20))
    geo.prism('belt_guard', guard_prof, -0.585, -0.47, yellow, bevel=0.02, bevel_segments=2)
    geo.tube('guard_strut', (Mx + 0.2, -0.53, SKID_TOP), (Mx + 0.2, -0.53, Mz - 0.2), 0.03, yellow, segments=8)
    geo.tube('motor_shaft', (Mx, -0.6, Mz), (Mx, -0.42, Mz), 0.04, steel, segments=10)

    # Brake lever.
    geo.tube('brake_rod', (I.x, 0.68, I.z - 0.2), (Mx - 0.25, 0.75, SKID_TOP + 0.4), 0.018, steel, segments=6)
    geo.tube('brake_lever', (Mx - 0.25, 0.75, SKID_TOP + 0.1), (Mx - 0.45, 0.75, SKID_TOP + 1.25), 0.03, yellow, segments=8)
    geo.tube('brake_grip', (Mx - 0.45, 0.75, SKID_TOP + 1.25), (Mx - 0.45, 0.75, SKID_TOP + 1.4), 0.035, rubber,
             segments=8)

    # Safety guard fence around crank and motor.
    fx0, fx1, fy = -5.75, -0.55, 1.8
    corners = [(fx0, -fy), (fx1, -fy), (fx1, fy), (fx0, fy)]
    for i in range(4):
        (ax, ay), (bx, by) = corners[i], corners[(i + 1) % 4]
        if i == 1:
            continue  # open towards the Samson post
        seg = Vector((bx - ax, by - ay, 0))
        n_posts = max(int(seg.length / 1.3), 1)
        for k in range(n_posts + 1):
            p = Vector((ax, ay, 0)) + seg * (k / n_posts)
            geo.tube(f'fence_post{i}{k}', p, p + Vector((0, 0, 1.15)), 0.03, yellow, segments=8)
            geo.disc(f'fence_foot{i}{k}', p + Vector((0, 0, 0.01)), 0.07, 0.02, steel, axis='Z', segments=8)
        for h in (0.55, 1.1):
            geo.tube(f'fence_rail{i}{h}', (ax, ay, h), (bx, by, h), 0.022, yellow, segments=8)

    # Wellhead and flowline.
    wx = X_WELL
    geo.disc('casing_flange', (wx, 0, 0.32), 0.27, 0.08, steel, axis='Z', segments=24)
    geo.bolts_ring('casing_bolt', (wx, 0, 0.36), 0.23, 8, 0.016, 0.04, steel, axis='Z')
    geo.tube('casing_spool', (wx, 0, 0.36), (wx, 0, 0.66), 0.15, steel, segments=20)
    geo.disc('tubing_flange', (wx, 0, 0.7), 0.23, 0.07, steel, axis='Z', segments=24)
    geo.bolts_ring('tubing_bolt', (wx, 0, 0.73), 0.19, 8, 0.014, 0.04, steel, axis='Z')
    geo.box('master_valve', (0.26, 0.26, 0.3), (wx, 0, 0.9), red, bevel=0.025)
    geo.tube('valve_stem', (wx, 0.13, 0.9), (wx, 0.36, 0.9), 0.02, steel, segments=6)
    geo.disc('handwheel', (wx, 0.38, 0.9), 0.16, 0.025, yellow, segments=20, bevel=0.008)
    geo.disc('tee_flange_lo', (wx, 0, 1.07), 0.19, 0.05, steel, axis='Z', segments=20)
    geo.box('flow_tee', (0.24, 0.24, 0.3), (wx, 0, 1.24), steel, bevel=0.03)
    geo.tube('tee_outlet', (wx, 0, 1.24), (wx + 0.55, 0, 1.24), 0.07, steel, segments=12)
    geo.disc('outlet_flange', (wx + 0.33, 0, 1.24), 0.13, 0.04, steel, axis='X', segments=16)
    geo.tube('flow_elbow', (wx + 0.55, 0, 1.24), (wx + 0.62, 0, 1.17), 0.07, steel, segments=12)
    geo.tube('flow_drop', (wx + 0.62, 0, 1.17), (wx + 0.62, 0, 0.32), 0.07, steel, segments=12)
    geo.tube('flowline', (wx + 0.62, 0, 0.32), (wx + 3.6, 0, 0.32), 0.07, steel, segments=12)
    for x in (wx + 1.4, wx + 2.8):
        geo.box(f'pipe_support{x}', (0.12, 0.3, 0.25), (x, 0, 0.125), steel, bevel=0.01)
    geo.disc('pressure_gauge', (wx - 0.2, 0, 1.24), 0.06, 0.04, steel, axis='X', segments=12)
    geo.tube('stuffing_box', (wx, 0, 1.39), (wx, 0, stuffing_top), 0.085, steel, segments=16)
    geo.disc('stuffing_cap', (wx, 0, stuffing_top + 0.02), 0.1, 0.05, steel, axis='Z', segments=16)

    static = geo.merge('Static', geo.take_parts(), (0, 0, 0), col, tiles)

    # ================================================================ CRANK (built at theta = 0: pin at +X)
    for y_sign in (-1, 1):
        yc = CRANK_Y * y_sign
        arm = [(O.x + R + 0.16, O.z + 0.15), (O.x + R + 0.16, O.z - 0.15), (O.x + 0.15, O.z - 0.3),
               (O.x - 1.55, O.z - 0.34), (O.x - 1.55, O.z + 0.34), (O.x + 0.15, O.z + 0.3)]
        geo.prism(f'crank_arm{y_sign}', arm, yc - 0.06, yc + 0.06, red, bevel=0.015)
        geo.disc(f'crank_hub{y_sign}', (O.x, yc - 0.06 * y_sign, O.z), 0.24, 0.16, steel, segments=24)
        # counterweights mounted inboard, two blocks per crank
        y_in0 = 0.6 * y_sign
        y_in1 = 0.88 * y_sign
        for k, (a0, a1) in enumerate(((math.radians(146), math.radians(178.8)),
                                      (math.radians(181.2), math.radians(214)))):
            outer = geo.arc(O.x, O.z, 1.62, a0, a1, 9)
            inner = list(reversed(geo.arc(O.x, O.z, 0.72, a0, a1, 5)))
            geo.prism(f'cw{y_sign}{k}', outer + inner, min(y_in0, y_in1), max(y_in0, y_in1), red,
                      bevel=0.025, bevel_segments=2)
        for r in (1.05, 1.35):
            for a in (math.radians(168), math.radians(192)):
                p = Vector((O.x + r * math.cos(a), 0, O.z + r * math.sin(a)))
                geo.tube(f'cw_bolt{y_sign}{r}{a}', (p.x, 0.58 * y_sign, p.z), (p.x, 1.03 * y_sign, p.z), 0.022, steel,
                         segments=6)
        pin = Vector((O.x + R, yc, O.z))
        geo.tube(f'crank_pin{y_sign}', pin, pin + Vector((0, 0.2 * y_sign, 0)), 0.06, chrome, segments=12)
    geo.tube('crankshaft', (O.x, -1.02, O.z), (O.x, 1.02, O.z), 0.11, steel, segments=20)
    crank = geo.merge('Crank', geo.take_parts(), O, col, tiles)

    # ================================================================ WALKING BEAM (built level)
    beam_z = B.z + 0.42
    geo.ibeam('beam', (B.x - 3.35, 0, beam_z), (B.x + 2.75, 0, beam_z), 0.62, 0.32, 0.02, 0.035, red)
    for x in (-2.6, -1.6, -0.6, 0.55, 1.6, 2.4):
        for y in (-1, 1):
            geo.box(f'stiff{x}{y}', (0.02, 0.14, 0.55), (B.x + x, 0.08 * y, beam_z), red, bevel=0.0)
    geo.box('saddle', (0.7, 0.4, 0.08), (B.x, 0, B.z + 0.07), steel, bevel=0.01)
    geo.box('saddle_block', (0.5, 0.3, 0.12), (B.x, 0, B.z + 0.02), steel, bevel=0.015)
    # equalizer bearing and bar
    E = B + E0
    geo.box('eq_bracket', (0.4, 0.34, beam_z - 0.31 - E.z + 0.05), (E.x, 0, (beam_z - 0.31 + E.z) / 2 + 0.02), steel,
            bevel=0.012)
    geo.box('equalizer', (0.24, 2 * PITMAN_Y + 0.12, 0.24), (E.x, 0, E.z), red, bevel=0.02)
    geo.tube('eq_pin', (E.x, -PITMAN_Y - 0.1, E.z), (E.x, PITMAN_Y + 0.1, E.z), 0.05, chrome, segments=12)
    # horsehead: D-shaped welded box with grooved, flanged face
    a0, a1 = math.radians(-27), math.radians(24)
    face = geo.arc(B.x, B.z, A, a1, a0, 18)
    back = [(B.x + 2.55, B.z + 0.05), (B.x + 2.45, beam_z + 0.42)]
    geo.prism('horsehead', face + back, -0.29, 0.29, red, bevel=0.025, bevel_segments=2)
    for y_sign in (-1, 1):
        rim = geo.arc(B.x, B.z, A + 0.05, a1 + 0.01, a0 - 0.01, 18) + list(reversed(geo.arc(B.x, B.z, A - 0.06, a1, a0, 18)))
        geo.prism(f'hh_rim{y_sign}', rim, 0.24 * y_sign, 0.30 * y_sign, yellow, bevel=0.008)
        for k, ang in enumerate((math.radians(-14), math.radians(0), math.radians(13))):
            p0 = (B.x + (A - 0.08) * math.cos(ang), B.z + (A - 0.08) * math.sin(ang))
            p1 = (B.x + 2.6, B.z + 0.2 + 0.25 * k)
            rib = [p0, (p0[0], p0[1] + 0.05), (p1[0], p1[1] + 0.05), p1]
            geo.prism(f'hh_rib{y_sign}{k}', rib, 0.29 * y_sign, 0.31 * y_sign, red, bevel=0.004)
    geo.box('hh_latch', (0.25, 0.64, 0.1), (B.x + 2.6, 0, beam_z + 0.36), steel, bevel=0.01)
    for y in (-CABLE_Y, CABLE_Y):
        # wireline seated in the groove, from below the tangent sweep up to the top anchor
        pts = geo.arc(B.x, B.z, A - 0.012, -phi_max - 0.02, a1 - 0.03, 10)
        for i in range(len(pts) - 1):
            geo.tube(f'wrap{y}{i}', (pts[i][0], y, pts[i][1]), (pts[i + 1][0], y, pts[i + 1][1]), 0.017, steel,
                     segments=6, cap=False)
        top = pts[-1]
        geo.box(f'wire_anchor{y}', (0.12, 0.08, 0.1), (top[0] - 0.05, y, top[1] - 0.02), steel, bevel=0.01)
    beam = geo.merge('WalkingBeam', geo.take_parts(), B, col, tiles)

    # ================================================================ PITMAN (built vertical, local origin = crank pin)
    for y_sign in (-1, 1):
        y = PITMAN_Y * y_sign
        geo.box(f'pit_lower{y_sign}', (0.3, 0.13, 0.32), (0, y, 0.05), steel, bevel=0.02)
        geo.disc(f'pit_lower_cap{y_sign}', (0, y + 0.07 * y_sign, 0), 0.1, 0.03, steel, segments=16)
        geo.tube(f'pit_tube{y_sign}', (0, y, 0.2), (0, y, L - 0.25), 0.075, red, segments=14)
        geo.box(f'pit_yoke{y_sign}', (0.2, 0.13, 0.32), (0, y, L - 0.1), steel, bevel=0.02)
    pitman = geo.merge('Pitman', geo.take_parts(), (0, 0, 0), col, tiles)

    # ================================================================ ROD STRING (carrier bar at zc0)
    geo.box('carrier_bar', (0.13, 0.42, 0.09), (X_WELL, 0, zc0), steel, bevel=0.015)
    for y in (-CABLE_Y, CABLE_Y):
        geo.tube(f'socket{y}', (X_WELL, y, zc0 + 0.04), (X_WELL, y, zc0 + 0.14), 0.03, steel, segments=8)
    geo.box('rod_clamp', (0.11, 0.11, 0.12), (X_WELL, 0, zc0 + 0.11), steel, bevel=0.012)
    geo.tube('polished_rod', (X_WELL, 0, zc0 + 0.24), (X_WELL, 0, zc0 - 3.15), 0.019, chrome, segments=10)
    rods = geo.merge('RodString', geo.take_parts(), (X_WELL, 0, zc0), col, tiles)

    # ================================================================ BRIDLE (unit length, scaled in Z)
    for y in (-CABLE_Y, CABLE_Y):
        geo.tube(f'bridle{y}', (X_WELL - 0.012, y, B.z), (X_WELL - 0.012, y, B.z - 1.0), 0.017, steel, segments=6)
    bridle = geo.merge('Bridle', geo.take_parts(), (X_WELL, 0, B.z), col, tiles)

    # ================================================================ ANIMATION
    import bpy
    scene = bpy.context.scene
    period = 60.0 / SPM
    frames = int(round(period * FPS))
    scene.render.fps = FPS
    # Keys on frames 0..N with N == first pose, so the clip is exactly one period and loops seamlessly.
    scene.frame_start = 0
    scene.frame_end = frames
    prev = None
    for f in range(frames + 1):
        th = -2 * math.pi * f / frames
        p = _pin(th)
        e = _equalizer(p, L, prev)
        prev = e
        phi = _phi(e)
        fr = f

        crank.rotation_euler = (0, -th, 0)
        crank.keyframe_insert('rotation_euler', index=1, frame=fr)
        beam.rotation_euler = (0, -phi, 0)
        beam.keyframe_insert('rotation_euler', index=1, frame=fr)
        pin_world = Vector((p.x, 0, p.z))
        d = e - p
        pitman.location = pin_world
        pitman.rotation_euler = (0, math.atan2(d.x, d.z), 0)
        pitman.keyframe_insert('location', frame=fr)
        pitman.keyframe_insert('rotation_euler', index=1, frame=fr)
        zc = zc0 + A * phi
        rods.location = (X_WELL, 0, zc)
        rods.keyframe_insert('location', index=2, frame=fr)
        bridle.scale = (1, 1, max(B.z - (zc + 0.14), 0.05))
        bridle.keyframe_insert('scale', index=2, frame=fr)

    scene.frame_set(0)

    objects = [static, crank, beam, pitman, rods, bridle]
    for o in objects:
        o['asset_source'] = 'procedural-blender'

    preview_shots = [
        ('hero_three_quarter', (13.0, -14.0, 4.2), (-0.3, 0, 3.0), 35),
        ('side_profile', (0.0, -21.0, 3.2), (0.0, 0, 3.2), 40),
        ('rear_three_quarter', (-13.0, 10.5, 4.5), (-1.0, 0, 2.8), 35),
        ('crank_detail', (-4.2, -6.0, 2.0), (-2.5, 0, 1.9), 35),
        ('horsehead_detail', (7.5, -5.5, 4.8), (4.0, 0, 4.4), 40),
    ]
    meta = {
        'asset': NAME,
        'real_world_scale': 'metres (1 unit = 1 m)',
        'overall_length_m': round((X_WELL + 0.3) - (-5.9), 2),
        'pivot_height_m': B.z,
        'stroke_length_m': round(stroke, 3),
        'strokes_per_minute': SPM,
        'cycle_seconds': period,
        'beam_swing_deg': round(math.degrees(max(phis) - min(phis)), 2),
        'pitman_length_m': round(L, 4),
        'crank_radius_m': R,
        'animated_nodes': ['Crank', 'WalkingBeam', 'Pitman', 'RodString', 'Bridle'],
        'clip': scene.name,
    }
    return dict(objects=objects, preview_shots=preview_shots, preview_frame=int(frames * 0.15), meta=meta)
