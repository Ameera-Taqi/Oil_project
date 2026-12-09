// Phase 5 desktop performance harness. Same sampling approach as Phase 4, plus monitoring /
// Alert Center / chart-with-alerts points. Results stored on window.__phase5Perf.
(async () => {
  const eo = window.ecoOil;
  const store = eo.twin.store;
  const rig = eo.twin.rig;
  const T = eo.telemetry ?? null;
  const M = eo.monitoring ?? null;
  const r = eo.renderer;
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

  const sample = (ms) =>
    new Promise((res) => {
      const d = [];
      let last = null;
      const t0 = performance.now();
      const f = (ts) => {
        if (last !== null) d.push(ts - last);
        last = ts;
        if (performance.now() - t0 < ms || d.length < 30) requestAnimationFrame(f);
        else res(d);
      };
      requestAnimationFrame(f);
    });

  const stats = (d) => {
    const s = [...d].sort((a, b) => a - b);
    const avg = d.reduce((a, b) => a + b, 0) / d.length;
    return {
      fps: +(1000 / avg).toFixed(1),
      avgMs: +avg.toFixed(2),
      p95Ms: +s[Math.floor(s.length * 0.95)].toFixed(1),
      worstMs: +s[s.length - 1].toFixed(1),
      frames: d.length,
    };
  };

  const point = async (name, setup) => {
    await setup();
    await sleep(1200);
    const d = await sample(2000);
    const p = eo.measurePasses();
    const m = r.info.memory;
    const td = T?.getDiagnostics();
    const md = M?.getDiagnostics();
    return {
      name,
      ...stats(d),
      mainCalls: p.main.calls,
      mainTrisK: +(p.main.tris / 1000).toFixed(1),
      avgCalls: p.avgPerFrame.calls,
      geoms: m.geometries,
      tex: m.textures,
      heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
      telemetry: td
        ? {
            listeners: td.service.stateListeners,
            history: Math.max(...Object.values(td.service.historySamples)),
            recomputeMs: td.service.lastRecomputeCostMs,
            badgeRedraws: td.markerBadgeRedraws,
            vrPanelRedraws: td.vrPanelRedraws,
          }
        : null,
      monitoring: md
        ? {
            cycleMs: md.engine.lastCycleCostMs,
            meanCycleMs: md.engine.meanCycleCostMs,
            maxCycleMs: md.engine.maxCycleCostMs,
            openAlerts: md.alerts.openAlerts,
            overall: md.asset?.overallSeverity ?? null,
          }
        : null,
    };
  };

  const results = [];
  T?.control.selectScenario('A');
  T?.control.setSpeed(1);
  T?.control.play();
  results.push(await point('entrance', () => { store.closeInspection(); eo.setView('entrance'); }));
  results.push(await point('overview', () => eo.setView('overview')));
  results.push(await point('p101_assembled', () => eo.setView('p101')));
  results.push(await point('p101_close', () => eo.setView('p101_close')));
  results.push(await point('p101_internal', async () => { store.setMode('internal'); await rig.ensureInternalsLoaded(); eo.setView('p101_close'); }));
  results.push(await point('p101_exploded', () => { store.setMode('exploded'); store.setExplodeFactor(1); eo.setView('p101_exploded'); }));
  results.push(await point('sensors_on', () => { store.setMode('assembled'); store.setShowSensorLocations(true); eo.setView('p101_close'); }));
  results.push(await point('workspace_open', () => {
    if (!store.getState().workspaceOpen) store.toggleWorkspace('P-101');
    eo.twin.workspace?.setTab('equipment');
  }));
  results.push(await point('telemetry_tab', () => {
    if (!store.getState().workspaceOpen) store.toggleWorkspace('P-101');
    eo.twin.workspace?.setTab('telemetry');
    T?.control.setSpeed(5);
  }));
  results.push(await point('alerts_tab_scenario_B', () => {
    T?.control.selectScenario('B');
    T?.control.setSpeed(5);
    T?.control.play();
    return sleep(4000).then(() => {
      if (!store.getState().workspaceOpen) store.toggleWorkspace('P-101');
      eo.twin.workspace?.setTab('alerts');
    });
  }));
  results.push(await point('chart_with_thresholds', () => {
    store.selectSensor('VT-101A-BDE');
    eo.twin.workspace?.setTab('telemetry');
  }));
  results.push(await point('scenario_E', () => {
    T?.control.selectScenario('E');
    T?.control.setSpeed(5);
    return sleep(3000).then(() => {
      eo.twin.workspace?.setTab('alerts');
    });
  }));

  window.__phase5Perf = {
    capturedAt: new Date().toISOString(),
    results,
    bundleNote: 'See build output for dist size',
    monitoringConfig: M?.getConfiguration()?.version?.version ?? null,
  };
  return window.__phase5Perf;
})();
