/**
 * Canonical Digital Twin catalog for P-101 (Crude Oil Transfer Centrifugal Pump)
 * within PS-101 at Gathering Centre GC-1, plus manifest validation utilities.
 *
 * All specifications, dimensions, and sensor locations are illustrative fictional
 * values for mechanical maintenance pre-job planning visualization.
 */

import type {
  Asset,
  AssetComponent,
  Oilfield,
  Vec3,
} from '../../domain/twin';
import type { SensorDefinition } from '../../domain/telemetry';
import type { IAssetCatalogProvider } from '../contracts';

export const ECO_OILFIELD: Oilfield = {
  id: 'EO-FIELD-1',
  name: 'EcoOil Gathering Centre GC-1',
  subtitle: 'Virtual Maintenance Pre-Job Planning & Assessment',
  isFictional: true,
  disclaimer: 'Fictional simulation site · Illustrative equipment specifications',
  zones: [
    { id: 'GC-1', name: 'Gathering Centre 1', kind: 'gathering-centre' },
    { id: 'WP-A', name: 'Well Pad A', kind: 'well-pad' },
    { id: 'WP-B', name: 'Well Pad B', kind: 'well-pad' },
    { id: 'WP-C', name: 'Well Pad C', kind: 'well-pad' },
    { id: 'WP-D', name: 'Well Pad D', kind: 'well-pad' },
    { id: 'WP-E', name: 'Well Pad E', kind: 'well-pad' },
    { id: 'WP-F', name: 'Well Pad F', kind: 'well-pad' },
    { id: 'WP-G', name: 'Well Pad G', kind: 'well-pad' },
    { id: 'FL-1', name: 'Flare Area 1', kind: 'flare' },
    { id: 'OC-1', name: 'Operations Compound', kind: 'operations' },
  ],
  assetIds: ['P-101'],
};

export const P101_COMPONENTS: ReadonlyArray<AssetComponent> = [
  // ---------------------------- Tier A: Exterior ----------------------------
  {
    id: 'P-101:baseplate',
    assetId: 'P-101',
    code: 'baseplate',
    name: 'Fabricated Steel Baseplate',
    discipline: 'mechanical',
    tier: 'exterior',
    functionalDescription:
      'Welded structural steel channel baseplate anchored to the PS-101 concrete foundation pad, carrying machined mounting pads for the motor and pump casing.',
    mechanicalPurpose: 'Maintains rigid co-planar alignment between the electric driver and pump power end while transferring static and dynamic loads into the skid foundation.',
    visualBinding: {
      glbNodeName: 'CMP_baseplate',
      tier: 'exterior',
      explodeVector: { x: 0, y: -0.28, z: 0 },
    },
    inspectionConsiderations: [
      'Check foundation anchor bolts, grout contact, and baseplate levelling shims for looseness or corrosion.',
      'Inspect drip rim and drain channel for seal leakage accumulation.',
      'Verify equipment identification nameplate legibility before field work.',
    ],
    sensorIds: [],
  },
  {
    id: 'P-101:electric_motor',
    assetId: 'P-101',
    code: 'electric_motor',
    name: 'TEFC Electric Drive Motor',
    discipline: 'mechanical',
    tier: 'exterior',
    functionalDescription:
      'Horizontal foot-mounted totally enclosed fan-cooled (TEFC) 3-phase induction drive motor with cast cooling fins, rear fan cowl, and top terminal box.',
    mechanicalPurpose: 'Provides rotational mechanical torque across the flexible spacer coupling to drive the centrifugal pump shaft.',
    visualBinding: {
      glbNodeName: 'CMP_electric_motor',
      tier: 'exterior',
      explodeVector: { x: -1.42, y: 0, z: 0 },
    },
    inspectionConsiderations: [
      'Inspect motor hold-down bolts and alignment jackscrews for soft-foot or movement.',
      'Check cooling fins and rear fan intake screen for desert sand buildup restricting airflow.',
      'Coordinate electrical isolation (LOTO) verification prior to any coupling or mechanical intervention.',
    ],
    sensorIds: [],
  },
  {
    id: 'P-101:coupling_guard',
    assetId: 'P-101',
    code: 'coupling_guard',
    name: 'Safety Coupling Guard',
    discipline: 'mechanical',
    tier: 'exterior',
    functionalDescription:
      'Split cylindrical safety-yellow steel enclosure bolted across the shaft gap between the motor drive end and bearing housing.',
    mechanicalPurpose: 'Prevents personnel contact with rotating shaft and coupling hardware during operation.',
    visualBinding: {
      glbNodeName: 'CMP_coupling_guard',
      tier: 'exterior',
      explodeVector: { x: -1.16, y: 0.56, z: 0 },
      cutawayShell: true,
    },
    inspectionConsiderations: [
      'Confirm guard mounting brackets and fasteners are secure and free of rubbing marks.',
      'Note fastener size required to remove the split guard for laser shaft alignment checks.',
    ],
    sensorIds: [],
  },
  {
    id: 'P-101:bearing_housing',
    assetId: 'P-101',
    code: 'bearing_housing',
    name: 'Power-End Bearing Housing',
    discipline: 'mechanical',
    tier: 'exterior',
    functionalDescription:
      'Rigid cast-steel bearing frame supporting the oil-lubricated drive-end and non-drive-end rolling-element bearings, fitted with oil sight glass, breather, and instrumentation bosses.',
    mechanicalPurpose: 'Maintains concentric radial and axial rotor positioning and houses the lubricating oil bath.',
    visualBinding: {
      glbNodeName: 'CMP_bearing_housing',
      tier: 'exterior',
      explodeVector: { x: 0.16, y: 0, z: 0 },
      cutawayShell: true,
    },
    inspectionConsiderations: [
      'Inspect oil level and oil clarity at the bearing frame sight glass; check labyrinth isolator seals for oil weeping.',
      'Verify condition and mounting stud tightness at radial vibration and bearing temperature sensor bosses.',
      'Check bearing frame support foot fastener torque.',
    ],
    sensorIds: ['TT-101A-BDE', 'VT-101A-BDE'],
  },
  {
    id: 'P-101:pump_casing',
    assetId: 'P-101',
    code: 'pump_casing',
    name: 'Volute Pump Casing',
    discipline: 'mechanical',
    tier: 'exterior',
    functionalDescription:
      'Heavy-wall radially split end-suction, top-discharge spiral volute casing with integral suction and discharge raised-face flanges, back-cover stud ring, and casing drain.',
    mechanicalPurpose: 'Converts high-velocity fluid discharged from the rotating impeller into static pressure head directed to the discharge nozzle.',
    visualBinding: {
      glbNodeName: 'CMP_pump_casing',
      tier: 'exterior',
      explodeVector: { x: 1.44, y: 0, z: 0 },
      cutawayShell: true,
    },
    inspectionConsiderations: [
      'Inspect casing-to-cover gasket joint and casing drain plug for hydrocarbon seepage.',
      'Check casing stud bolts and pedestal foot bolts for corrosion or thermal strain.',
      'Verify pipe-stress alignment at suction and discharge flange connections.',
    ],
    sensorIds: [],
  },
  {
    id: 'P-101:seal_flush_piping',
    assetId: 'P-101',
    code: 'seal_flush_piping',
    name: 'Mechanical Seal Flush Piping',
    discipline: 'mechanical',
    tier: 'exterior',
    functionalDescription:
      'Small-bore stainless recirculation line routing clean pumped fluid from the casing discharge tap through an orifice union to the mechanical seal chamber.',
    mechanicalPurpose: 'Provides continuous cooling and face lubrication to the mechanical seal chamber and vents trapped vapour.',
    visualBinding: {
      glbNodeName: 'CMP_seal_flush_piping',
      tier: 'exterior',
      explodeVector: { x: 1.12, y: 0.44, z: 0.16 },
    },
    inspectionConsiderations: [
      'Inspect tubing compression/flanged fittings and orifice union for plugging or vibration fatigue cracks.',
      'Confirm tubing clearance when planning back-pull-out assembly rigging.',
    ],
    sensorIds: [],
  },
  {
    id: 'P-101:suction_spool',
    assetId: 'P-101',
    code: 'suction_spool',
    name: 'Suction Spool & Isolation Valve',
    discipline: 'mechanical',
    tier: 'exterior',
    functionalDescription:
      'Horizontal end-suction pipe spool with eccentric reducer profile, suction pressure tap, and flanged OS&Y gate valve connecting P-101 to the PS-101 tank outlet header.',
    mechanicalPurpose: 'Delivers low-turbulence crude oil suction flow into the impeller eye and provides positive mechanical isolation on the suction side.',
    visualBinding: {
      glbNodeName: 'CMP_suction_spool',
      tier: 'exterior',
      explodeVector: { x: 1.82, y: 0, z: 0 },
    },
    inspectionConsiderations: [
      'Verify suction gate valve stem condition, packing gland tightness, and handwheel accessibility.',
      'Check suction flange gasket and stud condition; inspect suction pressure tap isolation root valve.',
    ],
    sensorIds: ['PT-101A-SUC'],
  },
  {
    id: 'P-101:discharge_spool',
    assetId: 'P-101',
    code: 'discharge_spool',
    name: 'Discharge Riser, Valve & Meter Run',
    discipline: 'mechanical',
    tier: 'exterior',
    functionalDescription:
      'Top-discharge vertical riser with discharge pressure tap, flanged isolation gate valve, and overhead horizontal flow-measurement spool tied into the PS-101 export header.',
    mechanicalPurpose: 'Routes pressurized crude oil into the export header while providing discharge isolation and straight-run flow metering.',
    visualBinding: {
      glbNodeName: 'CMP_discharge_spool',
      tier: 'exterior',
      explodeVector: { x: 1.44, y: 0.56, z: 0 },
    },
    inspectionConsiderations: [
      'Inspect discharge flange bolting, valve stem packing, and overhead header support clearance.',
      'Check pressure transmitter root valve and inline flow sensor flanges for leaks.',
    ],
    sensorIds: ['PT-101A-DIS', 'FT-101A-DIS'],
  },

  // ---------------------------- Tier B: Internals ---------------------------
  {
    id: 'P-101:coupling',
    assetId: 'P-101',
    code: 'coupling',
    name: 'Flexible Disc Spacer Coupling',
    discipline: 'mechanical',
    tier: 'internal',
    functionalDescription:
      'Metallic flexible disc-pack spacer coupling comprising motor hub, pump hub, removable centre dropout spacer, and high-tensile bolt sets.',
    mechanicalPurpose: 'Transmits motor torque while accommodating minor axial/angular shaft float and enabling back-pull-out maintenance without disturbing the motor or piping.',
    visualBinding: {
      glbNodeName: 'CMP_coupling',
      tier: 'internal',
      explodeVector: { x: -1.16, y: 0, z: 0 },
    },
    inspectionConsiderations: [
      'Inspect flexible disc packs for fretting, cracked laminations, or loosefitted bolts.',
      'Measure radial and angular shaft alignment across motor and pump hubs using a laser alignment tool.',
    ],
    sensorIds: [],
  },
  {
    id: 'P-101:bearing_nde',
    assetId: 'P-101',
    code: 'bearing_nde',
    name: 'Non-Drive-End (Outboard) Bearing',
    discipline: 'mechanical',
    tier: 'internal',
    functionalDescription:
      'Paired angular-contact ball bearing assembly mounted near the coupling end of the bearing housing to carry bidirectional axial thrust and radial load.',
    mechanicalPurpose: 'Controls axial rotor end-play to protect mechanical seal faces and impeller running clearances.',
    visualBinding: {
      glbNodeName: 'CMP_bearing_nde',
      tier: 'internal',
      explodeVector: { x: -0.94, y: 0, z: 0 },
    },
    inspectionConsiderations: [
      'Check axial end-float, locknut/tab-washer security, and outer race fit inside the housing bore.',
      'Inspect raceways and rolling elements for spalling, brinelling, or lubrication starvation discolouration.',
    ],
    sensorIds: [],
  },
  {
    id: 'P-101:shaft',
    assetId: 'P-101',
    code: 'shaft',
    name: 'Pump Rotor Shaft & Sleeve',
    discipline: 'mechanical',
    tier: 'internal',
    functionalDescription:
      'Precision-ground alloy steel stepped shaft with coupling keyway, replaceable protective shaft sleeve under the seal chamber, and impeller retention locknut.',
    mechanicalPurpose: 'Supports and rotates the overhung impeller while maintaining low runout through the mechanical seal and bearing journals.',
    visualBinding: {
      glbNodeName: 'CMP_shaft',
      tier: 'internal',
      explodeVector: { x: -0.52, y: 0, z: 0 },
    },
    inspectionConsiderations: [
      'Check shaft total indicator runout (TIR) at the seal sleeve journal and impeller seat.',
      'Inspect shaft sleeve O-ring groove, keyways, and bearing journal shoulders for fretting or scoring.',
    ],
    sensorIds: [],
  },
  {
    id: 'P-101:bearing_de',
    assetId: 'P-101',
    code: 'bearing_de',
    name: 'Drive-End (Inboard) Radial Bearing',
    discipline: 'mechanical',
    tier: 'internal',
    functionalDescription:
      'Deep-groove radial ball bearing positioned at the impeller end of the bearing housing closest to hydraulic radial loads.',
    mechanicalPurpose: 'Supports overhung hydraulic radial loads from the impeller and volute while accommodating axial thermal growth of the shaft.',
    visualBinding: {
      glbNodeName: 'CMP_bearing_de',
      tier: 'internal',
      explodeVector: { x: 0.44, y: 0, z: 0 },
    },
    inspectionConsiderations: [
      'Primary physical verification target when elevated DE bearing temperature or radial vibration is observed.',
      'Check radial internal clearance, cage integrity, and inner-ring interference fit on the shaft.',
    ],
    sensorIds: [],
  },
  {
    id: 'P-101:mechanical_seal',
    assetId: 'P-101',
    code: 'mechanical_seal',
    name: 'Cartridge Mechanical Seal Assembly',
    discipline: 'mechanical',
    tier: 'internal',
    functionalDescription:
      'Single cartridge mechanical seal with bolted stainless gland plate, flush port, silicon-carbide/carbon lapped seal faces, elastomer secondary seals, and setting clips.',
    mechanicalPurpose: 'Seals the rotating shaft penetration at the rear of the pump casing to prevent pressurized crude oil leakage to atmosphere.',
    visualBinding: {
      glbNodeName: 'CMP_mechanical_seal',
      tier: 'internal',
      explodeVector: { x: 0.72, y: 0, z: 0 },
    },
    inspectionConsiderations: [
      'Inspect seal gland atmospheric drain port for weeping, coking, or light-hydrocarbon vapour tracks.',
      'Ensure cartridge setting clips are on hand before unbolting the seal gland or pulling the rotating element.',
    ],
    sensorIds: [],
  },
  {
    id: 'P-101:impeller',
    assetId: 'P-101',
    code: 'impeller',
    name: 'Closed Shrouded Centrifugal Impeller',
    discipline: 'mechanical',
    tier: 'internal',
    functionalDescription:
      'Cast-bronze closed (shrouded) radial-flow impeller with backward-curved hydraulic vanes, hub keyway, and front/rear replaceable wear-ring lands.',
    mechanicalPurpose: 'Imparts kinetic energy and centrifugal head to incoming crude oil entering through the suction eye.',
    visualBinding: {
      glbNodeName: 'CMP_impeller',
      tier: 'internal',
      explodeVector: { x: 1.04, y: 0, z: 0 },
    },
    inspectionConsiderations: [
      'Inspect suction eye and vane tips for cavitation pitting, sand erosion, or lodged scale/debris.',
      'Measure diametral running clearance between impeller wear-ring land and casing wear ring.',
    ],
    sensorIds: [],
  },
];

export const P101_SENSORS: ReadonlyArray<SensorDefinition> = [
  {
    id: 'TT-101A-BDE',
    assetId: 'P-101',
    componentId: 'P-101:bearing_housing',
    type: 'temperature',
    typeLabel: 'Bearing Temperature',
    label: 'DE Bearing Housing Temperature',
    unit: '°C',
    measurementPurpose:
      'Monitors thermal state of the inboard (pump-end) radial bearing outer ring boss to detect lubrication degradation, excessive friction, or bearing distress.',
    phaseStatusNote: 'Telemetry available in Phase 4',
    isIllustrativePlacement: true,
    location: {
      anchorId: 'SNS_temp_bearing_de',
      localPosition: { x: -0.09, y: 0.96, z: 0.0 },
      outwardNormal: { x: 0, y: 1, z: 0 },
      markerOffset: { x: -0.06, y: 0.34, z: 0.14 },
      mountingDescription: 'Top thermowell boss on the drive-end (inboard) bearing housing.',
    },
  },
  {
    id: 'VT-101A-BDE',
    assetId: 'P-101',
    componentId: 'P-101:bearing_housing',
    type: 'vibration',
    typeLabel: 'Radial Vibration',
    label: 'DE Bearing Radial Vibration',
    unit: 'mm/s RMS',
    measurementPurpose:
      'Measures overall radial vibration velocity on the drive-end bearing zone to surface rotor imbalance, shaft misalignment, mechanical looseness, or bearing defects.',
    phaseStatusNote: 'Telemetry available in Phase 4',
    isIllustrativePlacement: true,
    location: {
      anchorId: 'SNS_vib_bearing_de',
      localPosition: { x: -0.09, y: 0.72, z: 0.21 },
      outwardNormal: { x: 0, y: 0, z: 1 },
      markerOffset: { x: -0.14, y: 0.14, z: 0.32 },
      mountingDescription: 'Horizontal radial stud-mounted accelerometer pad on the aisle side of the DE bearing housing.',
    },
  },
  {
    id: 'PT-101A-SUC',
    assetId: 'P-101',
    componentId: 'P-101:suction_spool',
    type: 'suction_pressure',
    typeLabel: 'Suction Pressure',
    label: 'Pump Suction Nozzle Pressure',
    unit: 'bar(g)',
    measurementPurpose:
      'Monitors static inlet pressure upstream of the impeller eye to verify available suction head (NPSHa) and detect upstream strainer/valve restriction.',
    phaseStatusNote: 'Telemetry available in Phase 4',
    isIllustrativePlacement: true,
    location: {
      anchorId: 'SNS_pressure_suction',
      localPosition: { x: 0.68, y: 0.91, z: 0.0 },
      outwardNormal: { x: 0, y: 1, z: 0 },
      markerOffset: { x: 0.12, y: 0.34, z: 0.16 },
      mountingDescription: 'Top-mounted flanged gauge/transmitter tap on the horizontal suction spool upstream of the casing.',
    },
  },
  {
    id: 'PT-101A-DIS',
    assetId: 'P-101',
    componentId: 'P-101:discharge_spool',
    type: 'discharge_pressure',
    typeLabel: 'Discharge Pressure',
    label: 'Pump Discharge Nozzle Pressure',
    unit: 'bar(g)',
    measurementPurpose:
      'Measures pump outlet static pressure upstream of the discharge isolation valve to evaluate differential head across the pump.',
    phaseStatusNote: 'Telemetry available in Phase 4',
    isIllustrativePlacement: true,
    location: {
      anchorId: 'SNS_pressure_discharge',
      localPosition: { x: 0.08, y: 1.16, z: 0.14 },
      outwardNormal: { x: 0, y: 0, z: 1 },
      markerOffset: { x: 0.16, y: 0.14, z: 0.34 },
      mountingDescription: 'Discharge riser pressure tap between the volute outlet flange and the discharge isolation valve.',
    },
  },
  {
    id: 'FT-101A-DIS',
    assetId: 'P-101',
    componentId: 'P-101:discharge_spool',
    type: 'flow_rate',
    typeLabel: 'Volumetric Flow Rate',
    label: 'Discharge Line Flow Meter',
    unit: 'm³/h',
    measurementPurpose:
      'Tracks volumetric crude transfer throughput on the downstream discharge meter section to correlate hydraulic operating point against pump head.',
    phaseStatusNote: 'Telemetry available in Phase 4',
    isIllustrativePlacement: true,
    location: {
      anchorId: 'SNS_flow_discharge',
      localPosition: { x: 0.14, y: 1.78, z: -0.35 },
      outwardNormal: { x: 0, y: 1, z: 0 },
      markerOffset: { x: 0.0, y: 0.32, z: 0.0 },
      mountingDescription: 'Inline flanged flow-meter spool on the horizontal overhead discharge pipe run.',
    },
  },
];

export const P101_ASSET: Asset = {
  id: 'P-101',
  tag: 'P-101A',
  name: 'Crude Oil Transfer Centrifugal Pump',
  category: 'centrifugal-pump',
  parentSkidId: 'PS-101',
  parentSkidName: 'Crude Transfer Pump Skid PS-101 (Duty / Standby)',
  zoneId: 'GC-1',
  zoneName: 'Gathering Centre 1',
  primaryDiscipline: 'mechanical',
  worldPlacement: {
    // PS-101 sits at (64, padY, -95) with yaw 0; Duty Pump A is at skid local z = +0.70 (z = -94.30)
    position: { x: 64.0, y: 0, z: -94.3 },
    yawRad: 0,
  },
  technicalDescription:
    'Horizontal, radially split, single-stage end-suction top-discharge overhung centrifugal transfer pump driven via a flexible disc spacer coupling by an outdoor TEFC induction motor (fictional illustrative configuration).',
  isFictionalIllustrative: true,
  specifications: [
    { key: 'configuration', label: 'Configuration', value: 'Horizontal End-Suction Overhung (Back-Pull-Out)' },
    { key: 'service', label: 'Illustrative Service', value: 'Stabilized Crude Transfer (TK-101–104 → Export)' },
    { key: 'rated_flow', label: 'Illustrative Design Flow', value: '130', unit: 'm³/h' },
    { key: 'rated_head', label: 'Illustrative Differential Head', value: '88', unit: 'm' },
    { key: 'speed', label: 'Nominal Shaft Speed', value: '2,970', unit: 'RPM' },
    { key: 'driver', label: 'Illustrative Driver Rating', value: '75 kW · 400 V · 3-Ph TEFC' },
    { key: 'seal_arrangement', label: 'Seal Arrangement', value: 'Single Cartridge Seal · Flush Plan 11' },
    { key: 'bearings', label: 'Bearing Arrangement', value: 'DE Deep-Groove Radial / NDE Paired Angular-Contact' },
  ],
  componentIds: P101_COMPONENTS.map((c) => c.id),
  sensorIds: P101_SENSORS.map((s) => s.id),
  visualBinding: {
    exteriorAssetKey: 'p101_exterior',
    internalsAssetKey: 'p101_internals',
    parentSkidProp: 'PumpSkid',
    skidLocalOffset: { x: 0, y: 0, z: 0.7 },
    // Open gravel maintenance apron 4.3 m south of PS-101, completely clear of pipes, Pump B, and walkways
    inspectionStageOffset: { x: -0.2, y: 0.48, z: 4.5 },
  },
};

export interface ManifestValidationIssue {
  readonly code:
    | 'DUPLICATE_ASSET_ID'
    | 'DUPLICATE_COMPONENT_ID'
    | 'DUPLICATE_GLB_NODE'
    | 'DUPLICATE_SENSOR_ID'
    | 'DUPLICATE_ANCHOR_ID'
    | 'MISSING_ASSET_REF'
    | 'MISSING_COMPONENT_REF'
    | 'MISSING_SENSOR_REF'
    | 'MISSING_GLB_NODE'
    | 'MISSING_GLB_ANCHOR'
    | 'INVALID_TRANSFORM'
    | 'PIPE_SENSOR_ON_ROTATING_PART';
  readonly message: string;
}

const isFiniteVec3 = (v: Vec3): boolean =>
  Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

const ROTATING_COMPONENT_CODES = new Set(['shaft', 'impeller', 'coupling']);

/**
 * Validate structural integrity of the Digital Twin catalog and optional GLB
 * runtime bindings (node names and exported sensor anchor keys).
 */
export function validateCatalogManifest(
  provider: IAssetCatalogProvider,
  runtimeVisuals?: {
    readonly assetId: string;
    readonly exteriorNodeNames: ReadonlyArray<string>;
    readonly internalNodeNames?: ReadonlyArray<string>;
    readonly anchorIds: ReadonlyArray<string>;
  }
): ReadonlyArray<ManifestValidationIssue> {
  const issues: ManifestValidationIssue[] = [];
  const seenAssets = new Set<string>();
  const seenComponents = new Set<string>();
  const seenNodes = new Set<string>();
  const seenSensors = new Set<string>();
  const seenAnchors = new Set<string>();

  for (const asset of provider.listAssets()) {
    if (seenAssets.has(asset.id)) {
      issues.push({ code: 'DUPLICATE_ASSET_ID', message: `Duplicate asset ID "${asset.id}"` });
    }
    seenAssets.add(asset.id);

    if (!isFiniteVec3(asset.worldPlacement.position) || !Number.isFinite(asset.worldPlacement.yawRad)) {
      issues.push({ code: 'INVALID_TRANSFORM', message: `Invalid worldPlacement on asset "${asset.id}"` });
    }

    const comps = provider.getComponentsForAsset(asset.id);
    const compMap = new Map(comps.map((c) => [c.id, c]));

    for (const cid of asset.componentIds) {
      if (!compMap.has(cid)) {
        issues.push({ code: 'MISSING_COMPONENT_REF', message: `Asset "${asset.id}" references missing component "${cid}"` });
      }
    }

    for (const c of comps) {
      if (seenComponents.has(c.id)) {
        issues.push({ code: 'DUPLICATE_COMPONENT_ID', message: `Duplicate component ID "${c.id}"` });
      }
      seenComponents.add(c.id);

      if (c.assetId !== asset.id) {
        issues.push({ code: 'MISSING_ASSET_REF', message: `Component "${c.id}" has mismatched assetId "${c.assetId}"` });
      }

      const nodeKey = `${asset.id}:${c.visualBinding.glbNodeName}`;
      if (seenNodes.has(nodeKey)) {
        issues.push({ code: 'DUPLICATE_GLB_NODE', message: `Duplicate GLB node binding "${c.visualBinding.glbNodeName}"` });
      }
      seenNodes.add(nodeKey);

      if (!isFiniteVec3(c.visualBinding.explodeVector)) {
        issues.push({ code: 'INVALID_TRANSFORM', message: `Invalid explodeVector on "${c.id}"` });
      }
    }

    const sensors = provider.getSensorsForAsset(asset.id);
    const sensorMap = new Map(sensors.map((s) => [s.id, s]));

    for (const sid of asset.sensorIds) {
      if (!sensorMap.has(sid)) {
        issues.push({ code: 'MISSING_SENSOR_REF', message: `Asset "${asset.id}" references missing sensor "${sid}"` });
      }
    }

    for (const s of sensors) {
      if (seenSensors.has(s.id)) {
        issues.push({ code: 'DUPLICATE_SENSOR_ID', message: `Duplicate sensor ID "${s.id}"` });
      }
      seenSensors.add(s.id);

      if (seenAnchors.has(s.location.anchorId)) {
        issues.push({ code: 'DUPLICATE_ANCHOR_ID', message: `Duplicate sensor anchor "${s.location.anchorId}"` });
      }
      seenAnchors.add(s.location.anchorId);

      const parentComp = compMap.get(s.componentId);
      if (!parentComp) {
        issues.push({ code: 'MISSING_COMPONENT_REF', message: `Sensor "${s.id}" references unknown component "${s.componentId}"` });
      } else if (
        (s.type === 'suction_pressure' || s.type === 'discharge_pressure' || s.type === 'flow_rate') &&
        ROTATING_COMPONENT_CODES.has(parentComp.code)
      ) {
        issues.push({
          code: 'PIPE_SENSOR_ON_ROTATING_PART',
          message: `Pipe sensor "${s.id}" must not attach to rotating component "${parentComp.id}"`,
        });
      }

      if (
        !isFiniteVec3(s.location.localPosition) ||
        !isFiniteVec3(s.location.outwardNormal) ||
        !isFiniteVec3(s.location.markerOffset)
      ) {
        issues.push({ code: 'INVALID_TRANSFORM', message: `Invalid spatial vectors on sensor "${s.id}"` });
      }
    }

    if (runtimeVisuals && runtimeVisuals.assetId === asset.id) {
      const extSet = new Set(runtimeVisuals.exteriorNodeNames);
      const intSet = runtimeVisuals.internalNodeNames ? new Set(runtimeVisuals.internalNodeNames) : null;
      const anchorSet = new Set(runtimeVisuals.anchorIds);

      for (const c of comps) {
        if (c.tier === 'exterior' && !extSet.has(c.visualBinding.glbNodeName)) {
          issues.push({
            code: 'MISSING_GLB_NODE',
            message: `Exterior GLB missing node "${c.visualBinding.glbNodeName}" for "${c.id}"`,
          });
        }
        if (c.tier === 'internal' && intSet && !intSet.has(c.visualBinding.glbNodeName)) {
          issues.push({
            code: 'MISSING_GLB_NODE',
            message: `Internals GLB missing node "${c.visualBinding.glbNodeName}" for "${c.id}"`,
          });
        }
      }

      for (const s of sensors) {
        if (!anchorSet.has(s.location.anchorId)) {
          issues.push({
            code: 'MISSING_GLB_ANCHOR',
            message: `Exterior GLB missing spatial sensor anchor "${s.location.anchorId}" for "${s.id}"`,
          });
        }
      }
    }
  }

  return issues;
}

export function createStaticAssetCatalogProvider(): IAssetCatalogProvider {
  const assets = [P101_ASSET];
  const assetById = new Map(assets.map((a) => [a.id, a]));
  const compById = new Map(P101_COMPONENTS.map((c) => [c.id, c]));
  const sensorById = new Map(P101_SENSORS.map((s) => [s.id, s]));

  return {
    metadata: {
      providerId: 'ecooil-static-catalog-v1',
      providerKind: 'static_catalog',
      isReadOnly: true,
      isFictionalPrototype: true,
    },
    getOilfield: () => ECO_OILFIELD,
    listAssets: () => assets,
    getAssetById: (id) => assetById.get(id) ?? null,
    getComponentsForAsset: (assetId) => (assetId === 'P-101' ? P101_COMPONENTS : []),
    getComponentById: (id) => compById.get(id) ?? null,
    getSensorsForAsset: (assetId) => (assetId === 'P-101' ? P101_SENSORS : []),
    getSensorsForComponent: (componentId) => P101_SENSORS.filter((s) => s.componentId === componentId),
    getSensorById: (id) => sensorById.get(id) ?? null,
  };
}
