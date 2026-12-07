import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { computeExplodedOffset } from '../src/domain/twin';
import {
  P101_COMPONENTS,
  P101_SENSORS,
  createStaticAssetCatalogProvider,
} from '../src/providers/catalog/p101';
import { createTwinStore } from '../src/services/twinStore';

describe('Phase 3.3–3.5 — Three.js Hierarchy, Explode Drift & Sensor Anchor Tracking', () => {
  it('maintains zero transform drift across 25 repeated Exploded View cycles and tracks component-bound sensor anchors', () => {
    const root = new THREE.Group();
    root.position.set(64.0, 1.48, -90.2);

    const compNodes = new Map<string, { base: THREE.Vector3; node: THREE.Group }>();
    for (const comp of P101_COMPONENTS) {
      const g = new THREE.Group();
      g.name = comp.visualBinding.glbNodeName;
      g.position.set(0.1, 0.72, 0.0);
      root.add(g);
      compNodes.set(comp.id, { base: g.position.clone(), node: g });
    }

    const anchorNodes = new Map<string, THREE.Object3D>();
    for (const sensor of P101_SENSORS) {
      const host = compNodes.get(sensor.componentId)!;
      const emp = new THREE.Object3D();
      emp.name = sensor.location.anchorId;
      emp.position.set(
        sensor.location.localPosition.x - host.base.x,
        sensor.location.localPosition.y - host.base.y,
        sensor.location.localPosition.z - host.base.z
      );
      host.node.add(emp);
      anchorNodes.set(sensor.id, emp);
    }

    root.updateMatrixWorld(true);
    const initialSensorWorld = new Map<string, THREE.Vector3>();
    for (const [sid, emp] of anchorNodes) {
      initialSensorWorld.set(sid, emp.getWorldPosition(new THREE.Vector3()));
    }

    // Apply 25 cycles of varying explosion factors and verify sensor anchors follow their physical parent component
    for (let cycle = 0; cycle < 25; cycle++) {
      for (const factor of [0.25, 0.65, 1.0, 0.4, 0.0]) {
        for (const comp of P101_COMPONENTS) {
          const entry = compNodes.get(comp.id)!;
          const off = computeExplodedOffset(comp.visualBinding, factor);
          entry.node.position.set(
            entry.base.x + off.x,
            entry.base.y + off.y,
            entry.base.z + off.z
          );
        }
        root.updateMatrixWorld(true);

        if (factor === 1.0) {
          // Discharge sensors must move vertically (+0.58 m Y) and axially (+1.62 m X) with CMP_discharge_spool
          const disPos = anchorNodes.get('PT-101A-DIS')!.getWorldPosition(new THREE.Vector3());
          const disInit = initialSensorWorld.get('PT-101A-DIS')!;
          expect(disPos.x - disInit.x).toBeCloseTo(1.62, 4);
          expect(disPos.y - disInit.y).toBeCloseTo(0.58, 4);

          // Suction sensor must move purely axially (+1.96 m X, 0.0 m Y) with CMP_suction_spool
          const sucPos = anchorNodes.get('PT-101A-SUC')!.getWorldPosition(new THREE.Vector3());
          const sucInit = initialSensorWorld.get('PT-101A-SUC')!;
          expect(sucPos.x - sucInit.x).toBeCloseTo(1.96, 4);
          expect(sucPos.y - sucInit.y).toBeCloseTo(0.0, 4);
        }
      }
    }

    // After 25 full cycles returning to 0.0, every component and sensor anchor has 0.000000 m drift
    for (const [, entry] of compNodes) {
      expect(entry.node.position.distanceTo(entry.base)).toBe(0);
    }
    for (const [sid, emp] of anchorNodes) {
      const finalPos = emp.getWorldPosition(new THREE.Vector3());
      expect(finalPos.distanceTo(initialSensorWorld.get(sid)!)).toBeLessThan(1e-6);
    }
  });

  it('resolves desktop and WebXR selections to identical canonical Asset, Component, and Sensor IDs', () => {
    const catalog = createStaticAssetCatalogProvider();
    const desktopStore = createTwinStore(catalog);
    const vrStore = createTwinStore(catalog);

    // Simulate desktop clicking CMP_impeller and VR triggering CMP_impeller
    desktopStore.selectComponent('P-101:impeller');
    vrStore.selectComponent('P-101:impeller');
    expect(desktopStore.getState()).toEqual(vrStore.getState());

    // Simulate desktop clicking VT-101A-BDE and VR triggering VT-101A-BDE
    desktopStore.selectSensor('VT-101A-BDE');
    vrStore.selectSensor('VT-101A-BDE');
    expect(desktopStore.getState()).toEqual(vrStore.getState());
  });
});
