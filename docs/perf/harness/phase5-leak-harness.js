// Phase 5 leak / stress harness. Cycles scenarios, workspace tabs (including Alerts/Rules),
// acknowledge/locate paths, sensor selection, chart windows, VR panel pages, then holds Scenario C.
// Result on window.__phase5Leak. Non-awaited IIFE so CDP $file: substitution works as a whole value.
(() => {
  const run = async () => {
    const eo = window.ecoOil;
    const store = eo.twin.store;
    const T = eo.telemetry;
    const M = eo.monitoring;
    const r = eo.renderer;
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    const snap = () => {
      const m = r.info.memory;
      const td = T.getDiagnostics();
      const md = M.getDiagnostics();
      return {
        geoms: m.geometries,
        tex: m.textures,
        heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
        serviceListeners: td.service.stateListeners,
        historyMax: Math.max(...Object.values(td.service.historySamples)),
        historyCapacity: td.service.historyCapacityPerSensor,
        openAlerts: md.alerts.openAlerts,
        totalAlerts: md.alerts.totalAlerts,
        events: md.alerts.events,
        conditionListeners: md.engine.conditionListeners,
        alertListeners: md.engine.alertListeners,
        samplesProcessed: md.engine.samplesProcessed,
      };
    };

    const maybeGc = globalThis.gc;
    if (typeof maybeGc === 'function') maybeGc();
    await sleep(500);
    const before = snap();
    const t0 = performance.now();
    const scenarios = ['A', 'B', 'C', 'D', 'E'];
    const tabs = ['equipment', 'telemetry', 'alerts', 'rules'];
    const windows = T.service.getChartWindows();

    for (let i = 0; i < 80; i++) {
      T.control.selectScenario(scenarios[i % scenarios.length]);
      T.control.setSpeed(5);
      T.control.play();
      if (!store.getState().workspaceOpen) store.toggleWorkspace('P-101');
      eo.twin.workspace?.setTab(tabs[i % tabs.length]);
      store.setShowSensorLocations(i % 2 === 0);
      const sensors = ['TT-101A-BDE', 'VT-101A-BDE', 'PT-101A-DIS', 'FT-101A-DIS'];
      store.selectSensor(sensors[i % sensors.length]);
      T.service.setChartWindowMs(windows[i % windows.length]);
      if (i % 10 === 0) {
        T.control.pause();
        await sleep(50);
        T.control.play();
      }
      if (i % 15 === 0) T.control.reset();
      const open = M.engine.alerts.openAlerts().filter((a) => a.state === 'ACTIVE');
      if (open[0]) M.engine.acknowledge(open[0].id);
      eo.telemetry.vrPanel?.setPage(i % 3 === 0 ? 'alerts' : i % 3 === 1 ? 'telemetry' : 'inspection');
      eo.telemetry.vrPanel?.forceRedraw();
      await sleep(80);
    }

    T.control.selectScenario('C');
    T.control.setSpeed(5);
    T.control.play();
    if (!store.getState().workspaceOpen) store.toggleWorkspace('P-101');
    eo.twin.workspace?.setTab('telemetry');
    store.selectSensor('TT-101A-BDE');
    await sleep(60_000);

    if (typeof maybeGc === 'function') maybeGc();
    await sleep(300);
    const after = snap();
    window.__phase5Leak = {
      wallSeconds: +((performance.now() - t0) / 1000).toFixed(1),
      cycles: 80,
      holdScenario: 'C @ 5x for 60 s with telemetry chart open',
      before,
      after,
      heapDeltaMB: before.heapMB !== null && after.heapMB !== null ? +(after.heapMB - before.heapMB).toFixed(1) : null,
    };
  };
  run().catch((err) => {
    window.__phase5Leak = { error: String(err) };
  });
})();
