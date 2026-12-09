// Phase 6 assessment stress / leak harness. Result on window.__phase6Leak.
(() => {
  const run = async () => {
    const eo = window.ecoOil;
    const A = eo.assessment?.service;
    const store = eo.twin.store;
    const T = eo.telemetry;
    const r = eo.renderer;
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    if (!A) {
      window.__phase6Leak = { error: 'assessment service missing' };
      return;
    }
    const snap = () => {
      const m = r.info.memory;
      const td = T.getDiagnostics();
      const md = eo.monitoring.getDiagnostics();
      return {
        geoms: m.geometries,
        tex: m.textures,
        heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
        serviceListeners: td.service.stateListeners,
        historyMax: Math.max(...Object.values(td.service.historySamples)),
        openAlerts: md.alerts.openAlerts,
        conditionListeners: md.engine.conditionListeners,
        alertListeners: md.engine.alertListeners,
      };
    };
    const before = snap();
    const t0 = performance.now();
    const scenarios = ['A', 'B', 'C', 'D', 'E'];
    let created = 0;
    for (let i = 0; i < 40; i++) {
      T.control.selectScenario(scenarios[i % scenarios.length]);
      T.control.setSpeed(5);
      T.control.play();
      if (!store.getState().workspaceOpen) store.toggleWorkspace('P-101');
      eo.twin.workspace?.setTab(['equipment', 'telemetry', 'alerts', 'assessment', 'rules'][i % 5]);
      store.setShowSensorLocations(i % 2 === 0);
      store.setMode(i % 3 === 0 ? 'exploded' : i % 3 === 1 ? 'internal' : 'assembled');
      if (i % 3 === 0) store.setExplodeFactor(1);
      if (i % 5 === 0) {
        const doc = await A.createManualAssessment({
          assetId: 'P-101', equipmentTag: 'P-101A', equipmentName: 'Crude Oil Transfer Centrifugal Pump',
          title: `Stress ${i}`, purpose: 'Stress-test virtual assessment draft',
        });
        created += 1;
        await A.addObservation(doc.id, {
          componentId: 'P-101:bearing_housing', inspectionPointId: null, text: 'Stress observation',
          category: 'requires_physical_verification', evidenceIds: [],
        });
        await A.addAnnotation(doc.id, {
          anchor: { componentId: 'P-101:bearing_housing', localPosition: { x: 0.02 * (i % 7), y: 0.08, z: 0 }, localNormal: null },
          sensorId: null, inspectionPointId: null, title: `S${i}`, text: 'Stress pin', category: 'general', priority: 'LOW',
        });
        if (i % 10 === 0) {
          await A.complete(doc.id, true);
          await A.reopen(doc.id, 'Stress reopen');
        }
      }
      const open = eo.monitoring.engine.alerts.openAlerts().filter((a) => a.state === 'ACTIVE');
      if (open[0]) eo.monitoring.engine.acknowledge(open[0].id);
      await sleep(60);
    }
    await sleep(5000);
    const after = snap();
    window.__phase6Leak = {
      wallSeconds: +((performance.now() - t0) / 1000).toFixed(1),
      cycles: 40,
      assessmentsCreated: created,
      before,
      after,
      heapDeltaMB: before.heapMB !== null && after.heapMB !== null ? +(after.heapMB - before.heapMB).toFixed(1) : null,
    };
  };
  run().catch((err) => { window.__phase6Leak = { error: String(err) }; });
})();
