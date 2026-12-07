/**
 * EcoOil Virtual Oilfield — site plan (FICTIONAL site; not a real facility or real data).
 *
 * World frame (Three.js, metres): +X east, -Z north, +Y up. Every piece of major
 * equipment carries Phase 3 metadata (id, name, type, zone, position, status).
 * Pipelines and power lines reference equipment anchors so the scene stays
 * consistent when equipment moves.
 */

import { BRAND, fullTitle } from '../config/branding.js';

export const SITE = {
  name: fullTitle(),
  brand: BRAND.name,
  designation: 'Fictional simulation site — not a real facility',
  center: { x: 25, z: -70 },
  walkRadius: 330,
};

export const ZONES = {
  'WP-A': { name: 'Well Pad A', kind: 'well-pad' },
  'WP-B': { name: 'Well Pad B', kind: 'well-pad' },
  'WP-C': { name: 'Well Pad C', kind: 'well-pad' },
  'WP-D': { name: 'Well Pad D', kind: 'well-pad' },
  'WP-E': { name: 'Well Pad E', kind: 'well-pad' },
  'WP-F': { name: 'Well Pad F', kind: 'well-pad' },
  'WP-G': { name: 'Well Pad G', kind: 'well-pad' },
  'GC-1': { name: 'Gathering Centre 1', kind: 'gathering-centre' },
  'FL-1': { name: 'Flare Area 1', kind: 'flare' },
  'OC-1': { name: 'Operations Compound', kind: 'operations' },
  FIELD: { name: 'Field infrastructure', kind: 'infrastructure' },
};

/** Graded gravel pads (axis-aligned). Terrain is flattened to each pad's level. */
export const PADS = [
  { zone: 'WP-A', cx: 1, cz: -12, hx: 20, hz: 13 },
  { zone: 'WP-B', cx: -50, cz: -50, hx: 16, hz: 11 },
  { zone: 'WP-C', cx: -100, cz: -100, hx: 16, hz: 11 },
  { zone: 'WP-D', cx: 117, cz: -62, hx: 16, hz: 11 },
  { zone: 'WP-E', cx: 122, cz: -150, hx: 11, hz: 16 },
  { zone: 'WP-F', cx: -88, cz: -18, hx: 16, hz: 11 },
  { zone: 'WP-G', cx: 150, cz: -105, hx: 9, hz: 9 },
  { zone: 'GC-1', cx: 46, cz: -105, hx: 48, hz: 39 },
  { zone: 'FL-1', cx: -55, cz: -178, hx: 24, hz: 20 },
  { zone: 'OC-1', cx: 66, cz: 22, hx: 22, hz: 15 },
];

/** Compacted dirt/caliche roads: centreline [x, z] points and total width (m). */
export const ROADS = [
  { id: 'R-MAIN', width: 7, points: [[760, 140], [420, 95], [240, 55], [150, 22], [100, 4], [66, -2], [34, -4], [21, -7]] },
  { id: 'R-OC', width: 5, points: [[66, -2], [66, 9]] },
  { id: 'R-GC', width: 6, points: [[34, -4], [37, -30], [44, -52], [46, -66]] },
  { id: 'R-FL', width: 5, points: [[-2, -122], [-16, -138], [-22, -160], [-35, -175]] },
  { id: 'R-W02', width: 5, points: [[-19, -18], [-32, -34], [-38, -41]] },
  { id: 'R-W03', width: 5, points: [[-56, -61], [-75, -80], [-90, -92]] },
  { id: 'R-W06', width: 5, points: [[-19, -6], [-50, -10], [-73, -16]] },
  { id: 'R-EAST', width: 6, points: [[93, -112], [110, -112]] },
  { id: 'R-W04', width: 5, points: [[110, -112], [114, -92], [117, -70]] },
  { id: 'R-W05', width: 5, points: [[110, -112], [116, -128], [120, -138]] },
  { id: 'R-W07', width: 5, points: [[110, -112], [130, -116], [144, -109]] },
  // inside GC-1: gate -> process area / tank farm, with a spur to the control room parking
  { id: 'R-GC-IN', width: 5, points: [[46, -66], [46.4, -80], [46.8, -102]] },
  { id: 'R-GC-CR', width: 4.5, points: [[46.4, -80], [58, -81], [68, -82.5]] },
];

/** Informal vehicle tracks across open desert (faint tyre ruts). */
export const TRACKS = [
  [[-19, 4], [-45, 30], [-80, 70], [-140, 130]],
  [[88, 30], [130, 70], [190, 120]],
  [[-104, -100], [-160, -95], [-240, -80]],
  [[30, -144], [36, -190], [50, -250]],
  [[21, -20], [30, -30], [40, -34]],
  [[133, -150], [200, -170], [280, -175]],
  [[-31, -190], [-10, -215], [20, -240]],
  [[-104, -18], [-150, -30], [-220, -20]],
  // turning tracks off the GC-1 entrance apron (trucks swinging wide at the gate)
  [[48.5, -64], [55, -60.5], [61, -54], [64, -44]],
  [[43, -63.5], [36.5, -58], [31, -49], [29.5, -38]],
];

/**
 * GC-1 main entrance (the visitor arrival point): guard booth, protective
 * bollards and painted road markings on the R-GC approach.
 */
export const ENTRANCE = {
  road: 'R-GC',
  booth: { x: 38.6, z: -60.6, sx: 2.2, sz: 2.6, h: 2.5 },
  bollards: [[40.45, -59.1], [40.45, -60.6], [40.45, -62.1], [42.5, -66.9], [49.5, -66.9]],
  // painted markings along the approach: centre dashes between these z values, stop line + legend near the gate
  dashes: { from: -24, to: -60 },
  stopLine: { z: -61.6 },
  legend: { z: -58.6 },
  // facility name wall left of the gate, angled toward arriving visitors (text from config/branding.js)
  monument: { x: 31, z: -65.2, face: 0.45, w: 6.4, h: 1.9, base: 0.55 },
  // vehicle barrier arm just past the stop line; pedestrians pass east of the arm's rest post
  boom: { x: 42.0, z: -62.6, length: 6.3, height: 0.98 },
};

const status = (state = 'operational') => ({ state, source: 'placeholder', note: 'Phase 3 will bind live/simulated values' });

/**
 * Major equipment. `prop` is a kit node (Kit_<prop>) or 'Pumpjack'.
 * yaw: radians about +Y (0 = prop's local +X points east).
 */
export const EQUIPMENT = [
  // ---- producing wells (beam pumping units)
  { id: 'EO-W01', name: 'Pumpjack EO-W01', type: 'beam-pump', prop: 'Pumpjack', zone: 'WP-A', x: 0, z: -12, yaw: 0, speed: 1.0, phase: 0.0 },
  { id: 'EO-W02', name: 'Pumpjack EO-W02', type: 'beam-pump', prop: 'Pumpjack', zone: 'WP-B', x: -50, z: -50, yaw: 0, speed: 0.9, phase: 0.37 },
  { id: 'EO-W03', name: 'Pumpjack EO-W03', type: 'beam-pump', prop: 'Pumpjack', zone: 'WP-C', x: -100, z: -100, yaw: 0, speed: 1.1, phase: 0.71 },
  { id: 'EO-W04', name: 'Pumpjack EO-W04', type: 'beam-pump', prop: 'Pumpjack', zone: 'WP-D', x: 118, z: -62, yaw: Math.PI, speed: 0.85, phase: 0.2 },
  { id: 'EO-W05', name: 'Pumpjack EO-W05', type: 'beam-pump', prop: 'Pumpjack', zone: 'WP-E', x: 122, z: -150, yaw: -Math.PI / 2, speed: 1.05, phase: 0.55 },
  { id: 'EO-W06', name: 'Pumpjack EO-W06', type: 'beam-pump', prop: 'Pumpjack', zone: 'WP-F', x: -88, z: -18, yaw: 0, speed: 0.95, phase: 0.9 },
  { id: 'EO-W07', name: 'Wellhead EO-W07 (natural flow)', type: 'wellhead', prop: 'Wellhead', zone: 'WP-G', x: 150, z: -105, yaw: Math.PI },

  // ---- gathering centre
  { id: 'MF-101', name: 'Production Manifold MF-101', type: 'manifold', prop: 'Manifold', zone: 'GC-1', x: 14, z: -80, yaw: 0 },
  { id: 'SEP-101', name: 'Production Separator SEP-101', type: 'separator', prop: 'Separator', zone: 'GC-1', x: 34, z: -90, yaw: 0 },
  { id: 'SEP-102', name: 'Production Separator SEP-102', type: 'separator', prop: 'Separator', zone: 'GC-1', x: 34, z: -100, yaw: 0 },
  { id: 'TK-101', name: 'Crude Storage Tank TK-101', type: 'storage-tank', prop: 'Tank', zone: 'GC-1', x: 16, z: -124, yaw: 0 },
  { id: 'TK-102', name: 'Crude Storage Tank TK-102', type: 'storage-tank', prop: 'Tank', zone: 'GC-1', x: 35, z: -124, yaw: 0 },
  { id: 'TK-103', name: 'Crude Storage Tank TK-103', type: 'storage-tank', prop: 'Tank', zone: 'GC-1', x: 54, z: -124, yaw: 0 },
  { id: 'TK-104', name: 'Crude Storage Tank TK-104', type: 'storage-tank', prop: 'Tank', zone: 'GC-1', x: 73, z: -124, yaw: 0, status: 'standby' },
  { id: 'PS-101', name: 'Crude Transfer Pumps PS-101', type: 'pump-skid', prop: 'PumpSkid', zone: 'GC-1', x: 64, z: -95, yaw: 0 },
  { id: 'CR-101', name: 'GC-1 Control Room', type: 'building', prop: 'Cabin', zone: 'GC-1', x: 80, z: -82, yaw: 0 },
  { id: 'EL-GC1', name: 'GC-1 Electrical Skid', type: 'electrical', prop: 'ElecSkid', zone: 'GC-1', x: 86, z: -92, yaw: Math.PI / 2 },

  // ---- flare
  { id: 'FL-101', name: 'Elevated Flare FL-101 + KO Drum', type: 'flare-stack', prop: 'FlareStack', zone: 'FL-1', x: -62, z: -178, yaw: 0 },

  // ---- operations compound
  { id: 'OB-101', name: 'Operations Office OB-101', type: 'building', prop: 'Cabin', zone: 'OC-1', x: 58, z: 30, yaw: Math.PI },
  { id: 'OB-102', name: 'Maintenance Workshop OB-102', type: 'building', prop: 'Cabin', zone: 'OC-1', x: 75, z: 30, yaw: Math.PI },
  { id: 'CP-101', name: 'Vehicle Shade CP-101', type: 'shelter', prop: 'Carport', zone: 'OC-1', x: 57, z: 15, yaw: 0 },

  // ---- vehicles
  { id: 'VH-01', name: 'Field Pickup VH-01', type: 'vehicle', prop: 'Pickup', zone: 'WP-A', x: 14, z: -3, yaw: 2.75 },
  { id: 'VH-02', name: 'Field Pickup VH-02', type: 'vehicle', prop: 'Pickup', zone: 'GC-1', x: 69, z: -79.5, yaw: 0.25 },
  { id: 'VH-03', name: 'Field Pickup VH-03', type: 'vehicle', prop: 'Pickup', zone: 'OC-1', x: 52.5, z: 15, yaw: Math.PI / 2 },
  { id: 'VH-04', name: 'Field Pickup VH-04', type: 'vehicle', prop: 'Pickup', zone: 'OC-1', x: 57.5, z: 15.3, yaw: Math.PI / 2 + 0.06 },
].map((e) => ({ ...e, status: status(e.status) }));

const PUMPJACK_IDS = EQUIPMENT.filter((e) => e.prop === 'Pumpjack').map((e) => e.id);

/** Wellsite electrical skids, placed in each pumpjack's local frame beside the motor. */
for (const id of PUMPJACK_IDS) {
  const pj = EQUIPMENT.find((e) => e.id === id);
  EQUIPMENT.push({
    id: `EL-${id.slice(3)}`, name: `Wellsite VFD & Transformer ${id}`, type: 'electrical', prop: 'ElecSkid',
    zone: pj.zone, parent: id, local: [-4.0, -6.5], yaw: pj.yaw, status: status(),
  });
}

/** Pumpjack anchors in the unit's local frame (Three.js axes), from blender/assets/pumpjack.py. */
export const PUMPJACK_ANCHORS = { flow_out: [7.9, 0.32, 0], motor: [-4.6, 1.2, 0], polished_rod: [4.3, 2.5, 0] };

/** Footprints for walk blocking, in the prop's local XZ (Three.js) frame. */
export const FOOTPRINTS = {
  Pumpjack: [{ box: [-6.3, -2.1, 5.5, 2.1] }],
  Tank: [{ circle: [0, 0, 7.1] }],
  Separator: [{ box: [-5.4, -1.7, 4.9, 1.6] }],
  Manifold: [{ box: [-3.6, -1.2, 4.1, 1.0] }],
  PumpSkid: [{ box: [-3.3, -1.5, 3.2, 1.5] }],
  ElecSkid: [{ box: [-1.7, -0.9, 1.7, 0.9] }],
  Cabin: [{ box: [-4.6, -1.6, 4.6, 1.6] }, { box: [0.2, 1.6, 1.8, 2.7] }],
  FlareStack: [{ circle: [0, 0, 1.9] }, { box: [9.0, -1.2, 15.3, 1.2] }],
  Wellhead: [{ box: [-1.7, -1.7, 1.7, 1.7] }],
  Pickup: [{ box: [-2.8, -1.0, 2.8, 1.0] }],
  Carport: [],
};

/**
 * Pipelines. Points are either anchors { eq, a } or [x, z, h?] waypoints where
 * h = centre height above local ground (default: resting on sleepers).
 * kind: 'flowline' | 'process' | 'gas' | 'export'. `bury` ends the line below grade.
 */
const W = (x, z, h) => (h === undefined ? [x, z] : [x, z, h]);
const A = (eq, a) => ({ eq, a });
export const PIPELINES = [
  // west corridor into MF-101 inlets 0..2 (northern line ends westmost, so no crossings)
  { id: 'FL-W03', kind: 'flowline', r: 0.07, points: [A('EO-W03', 'flow_out'), W(-85, -100), W(-85, -74), W(11.6, -74), A('MF-101', 'inlet0')] },
  { id: 'FL-W06', kind: 'flowline', r: 0.07, points: [A('EO-W06', 'flow_out'), W(-70, -18), W(-70, -73.3), W(12.8, -73.3), A('MF-101', 'inlet1')] },
  { id: 'FL-W02', kind: 'flowline', r: 0.07, points: [A('EO-W02', 'flow_out'), W(-40, -50), W(-40, -72.6), W(14.0, -72.6), A('MF-101', 'inlet2')] },
  // EO-W01 from the hero pad, southernmost of the east group
  { id: 'FL-W01', kind: 'flowline', r: 0.07, valves: [0.06], points: [A('EO-W01', 'flow_out'), W(20, -12), W(20, -72.6), W(15.2, -72.6), A('MF-101', 'inlet3')] },
  // east trunk: W05 -> trunk, W04 and W07 tie in
  { id: 'FL-EAST', kind: 'flowline', r: 0.09, valves: [0.04], points: [A('EO-W05', 'flow_out'), W(122, -74), W(16.4, -74), A('MF-101', 'inlet4')] },
  { id: 'FL-W04', kind: 'flowline', r: 0.07, points: [A('EO-W04', 'flow_out'), W(106, -62), W(106, -74)] },
  { id: 'FL-W07', kind: 'flowline', r: 0.07, valves: [0.2], points: [A('EO-W07', 'flow_out'), W(122, -105)] },

  // gathering centre process piping
  { id: 'P-MF-SEP1', kind: 'process', r: 0.11, points: [A('MF-101', 'outlet'), W(22, -80), W(22, -90), A('SEP-101', 'inlet')] },
  { id: 'P-MF-SEP2', kind: 'process', r: 0.11, points: [W(22, -90), W(22, -100), A('SEP-102', 'inlet')] },
  { id: 'P-SEP2-OIL', kind: 'process', r: 0.09, points: [A('SEP-102', 'oil_out'), W(36.3, -104), W(36.3, -104, 1.45), W(36.3, -107.5, 1.45)] },
  { id: 'P-SEP1-OIL', kind: 'process', r: 0.09, points: [A('SEP-101', 'oil_out'), W(36.3, -93.5), W(41, -93.5), W(41, -104), W(41, -104, 1.45), W(41, -107.5, 1.45)] },
  { id: 'P-TK-IN-HDR', kind: 'process', r: 0.11, caps: true, points: [W(16, -107.5, 1.45), W(73, -107.5, 1.45)] },
  { id: 'P-TK-OUT-HDR', kind: 'process', r: 0.13, caps: 'start', points: [W(19.55, -106, 1.95), W(79, -106, 1.95), W(79, -95, 1.95), W(79, -95), A('PS-101', 'suction')] },
  ...['TK-101', 'TK-102', 'TK-103', 'TK-104'].flatMap((id, i) => {
    const x = [16, 35, 54, 73][i];
    return [
      { id: `P-${id}-IN`, kind: 'process', r: 0.11, points: [W(x, -107.5, 1.45), W(x, -115.2, 1.45), W(x, -115.2, 0.9), A(id, 'inlet')] },
      { id: `P-${id}-OUT`, kind: 'process', r: 0.11, points: [A(id, 'outlet'), W(x + 3.55, -115.95, 0.62), W(x + 3.55, -115.95, 1.95), W(x + 3.55, -106, 1.95)] },
    ];
  }),
  { id: 'P-EXPORT', kind: 'export', r: 0.17, bury: true, valves: [0.15], points: [A('PS-101', 'discharge'), W(59.4, -95), W(59.4, -86), W(97, -86)] },

  // flare header on T-supports (elevated)
  { id: 'G-SEP1', kind: 'gas', r: 0.1, points: [A('SEP-101', 'gas_out'), W(39.6, -90, 3.72), W(39.6, -96, 3.72)] },
  { id: 'G-SEP2', kind: 'gas', r: 0.1, points: [A('SEP-102', 'gas_out'), W(39.6, -100, 3.72), W(39.6, -96, 3.72)] },
  { id: 'G-FLARE-HDR', kind: 'gas', r: 0.12, rack: true, valves: [0.03], points: [W(39.6, -96, 3.72), W(-8, -96, 3.72), W(-8, -178, 3.72), A('FL-101', 'ko_inlet')] },
];

/** Overhead 11 kV distribution: pole waypoints, ending in drops to equipment `power_in`. */
export const POWER_LINES = [
  { id: 'PL-MAIN', points: [[700, 115], [420, 74], [240, 38], [150, 6], [96, -14], [60, -15], [26, -20], [2, -27], [-12, -26]], drop: 'EL-W01' },
  { id: 'PL-GC', from: [60, -15], points: [[72, -40], [86, -64], [90, -76]], drop: 'CR-101' },
  { id: 'PL-GC2', from: [90, -76], points: [[90, -88]], drop: 'EL-GC1' },
  { id: 'PL-W02', from: [-12, -26], points: [[-30, -44], [-62, -64]], drop: 'EL-W02' },
  { id: 'PL-W03', from: [-62, -64], points: [[-72, -90], [-106, -110]], drop: 'EL-W03' },
  { id: 'PL-W06', from: [-12, -26], points: [[-48, -28], [-82, -27]], drop: 'EL-W06' },
  { id: 'PL-W04', from: [96, -14], points: [[112, -38], [124, -50]], drop: 'EL-W04' },
  { id: 'PL-W05', from: [124, -50], points: [[142, -92], [137, -132], [130, -160]], drop: 'EL-W05' },
  { id: 'PL-OC', from: [96, -14], points: [[94, 10], [82, 33]], drop: 'OB-102' },
];

/** Chain-link security fences (rectangles) with gate openings [side, from, to]. */
export const FENCES = [
  { zone: 'GC-1', x0: 0, z0: -142, x1: 92, z1: -68, gates: [['s', 42, 50], ['w', -126, -118], ['e', -116, -108]] },
  { zone: 'FL-1', x0: -77, z0: -196, x1: -33, z1: -160, gates: [['e', -180, -170]] },
  { zone: 'OC-1', x0: 46, z0: 9, x1: 86, z1: 35, gates: [['n', 62, 70]] },
];

/** Concrete bund (secondary containment) wall around the tank farm. */
export const BUND = { x0: 4, z0: -137, x1: 85, z1: -111, height: 1.0, thickness: 0.3 };

/** Small props: [prop, x, z, yaw]. */
export const PROPS = [
  ['Barrier', 8.6, -7.6, Math.PI / 2], ['Barrier', 11.6, -7.6, Math.PI / 2],
  ['Barrier', 37.5, -64.5, Math.PI / 2], ['Barrier', 54.5, -64.5, Math.PI / 2], ['Barrier', 49.5, -58.0, -0.14],
  ['Barrier', -31, -167.5, 0], ['Barrier', -31, -182.5, 0],
  ['Barrier', 145.5, -100.2, 0],
  ['Cone', 44.2, -63.8, 0], ['Cone', 47.8, -63.8, 0], ['Cone', 10.2, -5.2, 0],
  ['Drums', 84, 22, 0.3], ['Drums', 88.5, -86.5, 1.2], ['Drums', -8.5, -21.5, 0.7],
  ['Cone', 64.5, 8.6, 0], ['Cone', 67.5, 8.6, 0],
];

/** Windsocks (H2S safety): [x, z]. */
export const WINDSOCKS = [[4, -72], [84, 12], [-36, -163]];

/**
 * Signs: atlas cell content plus placement. `face` is the yaw of the sign's
 * front normal (0 = facing +Z / south). Plates mount on posts unless `wall`.
 */
export const SIGNS = [
  { id: 'SG-ENTRY', x: 128, z: 26.5, face: Math.PI / 2 + 0.25, w: 2.4, h: 1.2, style: 'blue',
    title: `${BRAND.name} ${BRAND.product}`, ar: `${BRAND.nameAr} · ${BRAND.productAr}`, lines: ['Fictional simulation site', 'Authorised visitors only'] },
  // direction signs at junctions; arrows are relative to the approaching driver
  { id: 'SG-DIR-MAIN', x: 39, z: 1.4, face: Math.PI / 2, w: 1.7, h: 1.05, style: 'direction',
    lines: [['right', 'Gathering Centre GC-1', 'مركز التجميع'], ['right', 'Flare area FL-1', 'منطقة الشعلة'], ['up', 'Well pads A · B · F', 'منصات الآبار']] },
  { id: 'SG-DIR-OC', x: 72.5, z: 4.2, face: Math.PI / 2, w: 1.7, h: 0.8, style: 'direction',
    lines: [['left', 'Operations Compound OC-1', 'المجمع التشغيلي'], ['up', 'GC-1 · Well pads', 'مركز التجميع']] },
  { id: 'SG-DIR-GC', x: 42.4, z: -77.2, face: 0.05, w: 1.7, h: 1.05, style: 'direction',
    lines: [['right', 'P-101 Pump · Control room', 'مضخة النقل · غرفة التحكم'], ['up', 'Tank farm TK-101–104', 'الخزانات'], ['left', 'Separators · Manifold', 'الفواصل']] },
  { id: 'SG-SPEED', x: 152, z: 27.5, face: Math.PI / 2, w: 0.8, h: 0.8, style: 'speed', title: '20' },
  { id: 'SG-OC', x: 61, z: 7.4, face: Math.PI, w: 1.6, h: 0.8, style: 'blue', title: 'Operations Compound OC-1', ar: 'المجمع التشغيلي', lines: ['Site office · Workshop · Muster point'] },
  { id: 'SG-MUSTER', x: 47.5, z: 26, face: Math.PI / 2, w: 0.9, h: 0.9, style: 'muster', title: 'Assembly point', ar: 'نقطة التجمع' },
  { id: 'SG-GC', x: 40.5, z: -66.6, face: 0, w: 2.0, h: 1.0, style: 'blue', title: 'Gathering Centre GC-1', ar: 'مركز التجميع ١', lines: ['Authorised personnel only', 'PPE required beyond this point'] },
  { id: 'SG-H2S', x: 51.5, z: -66.6, face: 0, w: 1.2, h: 0.9, style: 'danger', title: 'H2S hazard', ar: 'خطر غاز كبريتيد الهيدروجين', lines: ['Check wind direction', 'Personal monitor required'] },
  { id: 'SG-NOSMOKE', x: 57, z: -67.9, face: 0, w: 0.8, h: 0.8, style: 'nosmoke', title: 'No smoking', ar: 'ممنوع التدخين', wall: true },
  { id: 'SG-FLARE', x: -31.5, z: -168, face: Math.PI / 2, w: 1.4, h: 0.9, style: 'danger', title: 'Flare area', ar: 'منطقة الشعلة', lines: ['No entry during flaring', 'Radiant heat hazard'] },
  ...[
    ['EO-W01', 'WP-A', 17.5, -1.2, 0.35], ['EO-W02', 'WP-B', -35.5, -38, 0.6], ['EO-W03', 'WP-C', -86.5, -88.5, 0.7],
    ['EO-W04', 'WP-D', 120.5, -50.5, 0.2], ['EO-W05', 'WP-E', 113, -136, 0.9], ['EO-W06', 'WP-F', -73, -7.5, 0.3],
    ['EO-W07', 'WP-G', 144, -97, 1.2],
  ].map(([id, zone, x, z, face]) => ({
    id: `SG-${id}`, x, z, face, w: 1.2, h: 0.7, style: 'well', title: id, ar: 'بئر', lines: [`${ZONES[zone].name} · ${zone}`, 'Emergency: Ch. 16'],
  })),
  ...['TK-101', 'TK-102', 'TK-103', 'TK-104'].map((id, i) => ({
    id: `SG-${id}`, x: [16, 35, 54, 73][i] - 2.4, z: -124 + 5.56, face: -0.41, y: 3.0, w: 1.6, h: 0.8, style: 'tank', title: id,
    lines: ['Crude oil · 6,400 bbl'], wall: true,
  })),

  // ---- main entrance (GC-1 gate)
  { id: 'SG-STOP', x: 49.4, z: -61.2, face: 0, w: 0.9, h: 0.9, style: 'stop', title: 'STOP', ar: 'قف' },
  { id: 'SG-SPEED-GC', x: 48.4, z: -53.5, face: 0.12, w: 0.75, h: 0.75, style: 'speed', title: '10' },
  { id: 'SG-PPE', x: 61.5, z: -67.9, face: 0, w: 1.2, h: 0.9, style: 'mandatory', title: 'PPE required', ar: 'معدات الوقاية إلزامية',
    lines: ['Hard hat · Safety glasses', 'FR coveralls · Safety boots'], wall: true },
  { id: 'SG-SECURITY', x: 39.73, z: -60.6, face: Math.PI / 2, y: 2.24, w: 1.5, h: 0.36, style: 'blue', title: 'Security · Check-in', wall: true },

  // ---- equipment identification plates (fictional tags), facing the access aisles
  ...[
    ['MF-101', 19.2, -77.4, 'Production manifold · 5 inlets'],
    ['SEP-101', 30, -87.6, '3-phase separator · Train 1'],
    ['SEP-102', 30, -97.6, '3-phase separator · Train 2'],
    ['PS-101', 61.6, -92.7, 'Crude transfer skid · Duty/Standby'],
    ['P-101', 66.2, -92.7, 'Duty transfer pump · Digital Twin'],
    ['CR-101', 75.6, -79.6, 'GC-1 control room'],
    ['FL-101', -58.5, -174.4, 'Elevated flare · KO drum'],
  ].map(([id, x, z, line]) => ({ id: `SG-TAG-${id}`, x, z, face: 0, w: 1.0, h: 0.5, style: 'tag', title: id, lines: [line] })),
];

export const PUMPJACKS = PUMPJACK_IDS;
