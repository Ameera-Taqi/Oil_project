// Phase 6 performance harness. Result on window.__phase6Perf.
(() => {
  const run = async () => {
    const eo = window.ecoOil;
    const r = eo.renderer;
    const store = eo.twin.store;
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    const measure = async (name, setup) => {
      await setup();
      await sleep(400);
      const frames = [];
      let last = performance.now();
      await new Promise((resolve) => {
        let n = 0;
        const tick = (t) => {
          frames.push(t - last);
          last = t;
          n += 1;
          if (n < 90) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
      frames.sort((a, b) => a - b);
      const avg = frames.reduce((s, v) => s + v, 0) / frames.length;
      const m = r.info.memory;
      const render = r.info.render;
      return {
        name,
        fps: +(1000 / avg).toFixed(1),
        avgMs: +avg.toFixed(2),
        p95Ms: +frames[Math.floor(frames.length * 0.95)].toFixed(1),
        mainCalls: render.calls,
        mainTrisK: +(render.triangles / 1000).toFixed(1),
        geoms: m.geometries,
        tex: m.textures,
        heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
      };
    };

    const results = [];
    results.push(await measure('entrance', () => { eo.resetView(); }));
    results.push(await measure('overview', () => { eo.setView?.('overview', { animate: false }); }));
    results.push(await measure('p101_assembled', async () => {
      eo.goToP101({ openWorkspace: false });
      store.selectAsset('P-101');
      store.setMode('assembled');
      store.setShowSensorLocations(false);
      await sleep(200);
    }));
    results.push(await measure('p101_internal', async () => {
      store.setMode('internal');
      await sleep(500);
    }));
    results.push(await measure('p101_cutaway', async () => {
      store.setMode('cutaway');
      await sleep(300);
    }));
    results.push(await measure('p101_exploded', async () => {
      store.setMode('exploded');
      store.setExplodeFactor(1);
      await sleep(400);
    }));
    results.push(await measure('telemetry_dashboard', async () => {
      store.setMode('assembled');
      if (!store.getState().workspaceOpen) store.toggleWorkspace('P-101');
      eo.twin.workspace.setTab('telemetry');
      await sleep(300);
    }));
    results.push(await measure('alert_center', async () => {
      eo.telemetry.control.selectScenario('B');
      eo.telemetry.control.setSpeed(5);
      eo.telemetry.control.play();
      await sleep(8000);
      eo.telemetry.openAlerts();
      await sleep(300);
    }));
    results.push(await measure('assessment_workspace', async () => {
      eo.assessment?.openWorkspace?.();
      eo.twin.workspace?.setTab('assessment');
      await sleep(400);
    }));

    let annotationCount = 0;
    try {
      const A = eo.assessment;
      if (A?.service) {
        const list = await A.service.list({ assetId: 'P-101' });
        let id = list[0]?.id;
        if (!id) {
          const created = await A.service.createManualAssessment({
            assetId: 'P-101', equipmentTag: 'P-101A', equipmentName: 'Crude Oil Transfer Centrifugal Pump',
            title: 'Perf harness assessment', purpose: 'Performance measurement only',
          });
          id = created.id;
        }
        await A.service.open(id);
        const doc = await A.service.get(id);
        annotationCount = doc?.annotations?.length ?? 0;
        for (let i = annotationCount; i < 8 && doc; i++) {
          await A.service.addAnnotation(id, {
            anchor: { componentId: 'P-101:bearing_housing', localPosition: { x: 0.05 * i, y: 0.1, z: 0 }, localNormal: { x: 0, y: 1, z: 0 } },
            sensorId: 'VT-101A-BDE', inspectionPointId: null, title: `Perf pin ${i + 1}`, text: 'Harness annotation',
            category: 'general', priority: 'NOT_ASSIGNED',
          });
        }
        const after = await A.service.get(id);
        annotationCount = after?.annotations?.length ?? annotationCount;
        store.setMode('exploded');
        store.setExplodeFactor(1);
        store.setShowSensorLocations(true);
        await sleep(500);
      }
    } catch (e) {
      results.push({ name: 'annotation_setup_error', error: String(e) });
    }
    results.push(await measure('assessment_with_annotations', async () => {
      eo.twin.workspace?.setTab('assessment');
      await sleep(300);
    }));
    results.push(await measure('assessment_internal_annotations', async () => {
      store.setMode('internal');
      await sleep(400);
    }));

    const tSave0 = performance.now();
    try { await eo.assessment?.service?.flushDraft?.(eo.assessment.service.store.getState().activeAssessmentId); } catch { /* ignore */ }
    const saveMs = +(performance.now() - tSave0).toFixed(2);
    const tLoad0 = performance.now();
    try {
      const id = eo.assessment?.service?.store.getState().activeAssessmentId;
      if (id) await eo.assessment.service.get(id);
    } catch { /* ignore */ }
    const loadMs = +(performance.now() - tLoad0).toFixed(2);

    window.__phase6Perf = {
      capturedAt: new Date().toISOString(),
      results,
      annotationCount,
      saveMs,
      loadMs,
      monitoring: eo.monitoring?.getDiagnostics?.() ?? null,
    };
  };
  run().catch((err) => { window.__phase6Perf = { error: String(err) }; });
})();
