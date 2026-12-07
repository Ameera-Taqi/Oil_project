import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeExplodedOffset } from '../src/domain/twin';
import {
  P101_ASSET,
  P101_COMPONENTS,
  P101_SENSORS,
  createStaticAssetCatalogProvider,
  validateCatalogManifest,
} from '../src/providers/catalog/p101';
import { createTwinStore } from '../src/services/twinStore';

describe('Phase 3.1 — Digital Twin Domain & Catalog Integrity', () => {
  const catalog = createStaticAssetCatalogProvider();

  it('keeps pure domain modules free of Three.js, WebXR, and DOM imports', () => {
    for (const rel of ['src/domain/twin.ts', 'src/domain/telemetry.ts', 'src/providers/contracts.ts']) {
      const src = readFileSync(resolve(process.cwd(), rel), 'utf8');
      expect(src).not.toMatch(/from\s+['"]three/);
      expect(src).not.toMatch(/navigator\.xr|document\.|window\./);
    }
  });

  it('enforces unique Asset IDs, Component IDs, GLB node bindings, Sensor IDs, and Anchor IDs', () => {
    const assets = catalog.listAssets();
    expect(new Set(assets.map((a) => a.id)).size).toBe(assets.length);
    expect(new Set(P101_COMPONENTS.map((c) => c.id)).size).toBe(P101_COMPONENTS.length);
    expect(new Set(P101_COMPONENTS.map((c) => c.visualBinding.glbNodeName)).size).toBe(P101_COMPONENTS.length);
    expect(new Set(P101_SENSORS.map((s) => s.id)).size).toBe(P101_SENSORS.length);
    expect(new Set(P101_SENSORS.map((s) => s.location.anchorId)).size).toBe(P101_SENSORS.length);
  });

  it('maintains valid bidirectional Asset <-> Component and Sensor <-> Component relationships', () => {
    const asset = catalog.getAssetById('P-101');
    expect(asset).not.toBeNull();
    expect(asset?.parentSkidId).toBe('PS-101');
    expect(asset?.zoneId).toBe('GC-1');
    expect(asset?.primaryDiscipline).toBe('mechanical');
    expect(asset?.isFictionalIllustrative).toBe(true);

    for (const cid of P101_ASSET.componentIds) {
      const comp = catalog.getComponentById(cid);
      expect(comp).not.toBeNull();
      expect(comp?.assetId).toBe('P-101');
    }

    for (const sensor of P101_SENSORS) {
      expect(sensor.assetId).toBe('P-101');
      expect(sensor.isIllustrativePlacement).toBe(true);
      expect(sensor.shortLabel.length).toBeGreaterThan(0);
      expect(Number.isInteger(sensor.displayDecimals)).toBe(true);
      expect(sensor).not.toHaveProperty('phaseStatusNote');
      const comp = catalog.getComponentById(sensor.componentId);
      expect(comp).not.toBeNull();
      expect(comp?.sensorIds).toContain(sensor.id);
    }
  });

  it('covers all required exterior and internal mechanical components of P-101', () => {
    const codes = new Set(P101_COMPONENTS.map((c) => c.code));
    const requiredExterior = [
      'baseplate',
      'electric_motor',
      'coupling_guard',
      'bearing_housing',
      'pump_casing',
      'seal_flush_piping',
      'suction_spool',
      'discharge_spool',
    ];
    const requiredInternal = [
      'shaft',
      'impeller',
      'bearing_de',
      'bearing_nde',
      'mechanical_seal',
      'coupling',
    ];
    for (const code of [...requiredExterior, ...requiredInternal]) {
      expect(codes.has(code)).toBe(true);
    }
    expect(P101_COMPONENTS.filter((c) => c.tier === 'exterior').length).toBe(requiredExterior.length);
    expect(P101_COMPONENTS.filter((c) => c.tier === 'internal').length).toBe(requiredInternal.length);
  });

  it('covers all five required Phase 3 sensor definitions and anchors on appropriate fixed components', () => {
    const byId = new Map(P101_SENSORS.map((s) => [s.id, s]));
    expect(byId.get('TT-101A-BDE')?.unit).toBe('°C');
    expect(byId.get('TT-101A-BDE')?.location.anchorId).toBe('SNS_temp_bearing_de');
    expect(byId.get('TT-101A-BDE')?.componentId).toBe('P-101:bearing_housing');

    expect(byId.get('VT-101A-BDE')?.unit).toBe('mm/s RMS');
    expect(byId.get('VT-101A-BDE')?.location.anchorId).toBe('SNS_vib_bearing_de');
    expect(byId.get('VT-101A-BDE')?.componentId).toBe('P-101:bearing_housing');

    expect(byId.get('PT-101A-SUC')?.unit).toBe('bar(g)');
    expect(byId.get('PT-101A-SUC')?.location.anchorId).toBe('SNS_pressure_suction');
    expect(byId.get('PT-101A-SUC')?.componentId).toBe('P-101:suction_spool');

    expect(byId.get('PT-101A-DIS')?.unit).toBe('bar(g)');
    expect(byId.get('PT-101A-DIS')?.location.anchorId).toBe('SNS_pressure_discharge');
    expect(byId.get('PT-101A-DIS')?.componentId).toBe('P-101:discharge_spool');

    expect(byId.get('FT-101A-DIS')?.unit).toBe('m³/h');
    expect(byId.get('FT-101A-DIS')?.location.anchorId).toBe('SNS_flow_discharge');
    expect(byId.get('FT-101A-DIS')?.componentId).toBe('P-101:discharge_spool');
  });

  it('validates clean manifests and detects missing GLB nodes or missing sensor anchors', () => {
    expect(validateCatalogManifest(catalog)).toEqual([]);

    const exteriorNodeNames = P101_COMPONENTS.filter((c) => c.tier === 'exterior').map(
      (c) => c.visualBinding.glbNodeName
    );
    const internalNodeNames = P101_COMPONENTS.filter((c) => c.tier === 'internal').map(
      (c) => c.visualBinding.glbNodeName
    );
    const anchorIds = P101_SENSORS.map((s) => s.location.anchorId);

    expect(
      validateCatalogManifest(catalog, {
        assetId: 'P-101',
        exteriorNodeNames,
        internalNodeNames,
        anchorIds,
      })
    ).toEqual([]);

    const missingIssues = validateCatalogManifest(catalog, {
      assetId: 'P-101',
      exteriorNodeNames: exteriorNodeNames.slice(1),
      internalNodeNames: internalNodeNames.slice(1),
      anchorIds: anchorIds.slice(1),
    });
    expect(missingIssues.map((i) => i.code)).toEqual([
      'MISSING_GLB_NODE',
      'MISSING_GLB_NODE',
      'MISSING_GLB_ANCHOR',
    ]);
  });

  it('computes reversible, drift-free Exploded View offsets and clamps out-of-bounds factors', () => {
    for (const comp of P101_COMPONENTS) {
      const rest = computeExplodedOffset(comp.visualBinding, 0);
      expect(rest).toEqual({ x: 0, y: 0, z: 0 });

      const full = computeExplodedOffset(comp.visualBinding, 1);
      expect(full).toEqual(comp.visualBinding.explodeVector);

      const half = computeExplodedOffset(comp.visualBinding, 0.5);
      expect(half.x).toBeCloseTo(comp.visualBinding.explodeVector.x * 0.5, 5);
      expect(half.y).toBeCloseTo(comp.visualBinding.explodeVector.y * 0.5, 5);
      expect(half.z).toBeCloseTo(comp.visualBinding.explodeVector.z * 0.5, 5);

      // Repeated cycle back to 0.0 restores exact zero offset (no drift)
      expect(computeExplodedOffset(comp.visualBinding, -2)).toEqual({ x: 0, y: 0, z: 0 });
      expect(computeExplodedOffset(comp.visualBinding, 5)).toEqual(comp.visualBinding.explodeVector);
      expect(computeExplodedOffset(comp.visualBinding, Number.NaN)).toEqual({ x: 0, y: 0, z: 0 });
    }
  });
});

describe('Phase 3.1 — TwinStore Selection, Mode, Sensor & Lazy-Load Transitions', () => {
  it('handles selection transitions and rejects invalid asset/component/sensor identifiers safely', () => {
    const store = createTwinStore(createStaticAssetCatalogProvider());
    expect(store.getState().activeAssetId).toBeNull();
    expect(store.requiresInternals()).toBe(false);

    // Invalid IDs return false and leave state untouched
    expect(store.selectAsset('UNKNOWN-999')).toBe(false);
    expect(store.selectComponent('P-101:nonexistent')).toBe(false);
    expect(store.selectSensor('SNS-FAKE')).toBe(false);
    expect(store.getState().activeAssetId).toBeNull();

    // Selecting exterior component opens workspace in 'component' mode without requiring internals
    expect(store.selectComponent('P-101:pump_casing')).toBe(true);
    expect(store.getState().activeAssetId).toBe('P-101');
    expect(store.getState().workspaceOpen).toBe(true);
    expect(store.getState().mode).toBe('component');
    expect(store.requiresInternals()).toBe(false);

    // Selecting internal component transitions mode to 'internal' and signals lazy-load requirement
    expect(store.selectComponent('P-101:impeller')).toBe(true);
    expect(store.getState().mode).toBe('internal');
    expect(store.requiresInternals()).toBe(true);

    // Selecting sensor enables sensor locations and highlights associated component
    expect(store.selectSensor('PT-101A-DIS')).toBe(true);
    expect(store.getState().showSensorLocations).toBe(true);
    expect(store.getState().selection.componentId).toBe('P-101:discharge_spool');
    expect(store.getSelectedSensor()?.id).toBe('PT-101A-DIS');
  });

  it('manages Exploded View factor, lazy-load lifecycle, and clean reset restoration', () => {
    const store = createTwinStore(createStaticAssetCatalogProvider());
    store.selectAsset('P-101');

    store.setMode('exploded');
    expect(store.getState().mode).toBe('exploded');
    expect(store.getState().explodeFactor).toBe(1);
    expect(store.requiresInternals()).toBe(true);

    store.setInternalsLoadState('loading');
    expect(store.getState().internalsLoadState).toBe('loading');
    store.setInternalsLoadState('loaded');
    expect(store.getState().internalsLoadState).toBe('loaded');

    store.setExplodeFactor(0.45);
    expect(store.getState().explodeFactor).toBe(0.45);
    expect(store.getState().mode).toBe('exploded');

    // Returning slider to 0 exits exploded mode cleanly while preserving loaded internals cache state
    store.setExplodeFactor(0);
    expect(store.getState().explodeFactor).toBe(0);
    expect(store.getState().mode).toBe('assembled');
    expect(store.getState().internalsLoadState).toBe('loaded');

    // Reset restores clean assembled configuration
    store.selectComponent('P-101:mechanical_seal');
    store.setShowSensorLocations(true);
    store.resetInspection();
    expect(store.getState().mode).toBe('assembled');
    expect(store.getState().explodeFactor).toBe(0);
    expect(store.getState().showSensorLocations).toBe(false);
    expect(store.getState().selection.componentId).toBeNull();
    expect(store.getState().selection.sensorId).toBeNull();
  });
});

function readGlbJsonChunk(relPath: string): { nodes?: Array<{ name?: string; extras?: Record<string, unknown> }> } {
  const buf = readFileSync(resolve(process.cwd(), relPath));
  expect(buf.toString('ascii', 0, 4)).toBe('glTF');
  const jsonChunkLen = buf.readUInt32LE(12);
  const jsonChunkType = buf.readUInt32LE(16);
  expect(jsonChunkType).toBe(0x4e4f534a); // 'JSON'
  return JSON.parse(buf.toString('utf8', 20, 20 + jsonChunkLen));
}

describe('Phase 3.2 — Exported GLB Binary Node & Sensor Anchor Verification', () => {
  it('verifies p101_exterior.glb and p101_internals.glb contain every required CMP_* node and SNS_* anchor', () => {
    const extGltf = readGlbJsonChunk('public/assets/models/p101_exterior.glb');
    const intGltf = readGlbJsonChunk('public/assets/models/p101_internals.glb');

    const extNames = (extGltf.nodes ?? []).map((n) => n.name ?? '').filter(Boolean);
    const intNames = (intGltf.nodes ?? []).map((n) => n.name ?? '').filter(Boolean);

    const exteriorNodeNames = extNames.filter((n) => n.startsWith('CMP_'));
    const anchorIds = extNames.filter((n) => n.startsWith('SNS_'));
    const internalNodeNames = intNames.filter((n) => n.startsWith('CMP_'));

    expect(exteriorNodeNames.length).toBe(8);
    expect(anchorIds.length).toBe(5);
    expect(internalNodeNames.length).toBe(6);

    const issues = validateCatalogManifest(createStaticAssetCatalogProvider(), {
      assetId: 'P-101',
      exteriorNodeNames,
      internalNodeNames,
      anchorIds,
    });
    expect(issues).toEqual([]);
  });
});
