/* global window, performance */
// Phase 4 long-running leak test. Cycles every telemetry interaction repeatedly at 5× speed and
// compares resources before/after. Run after HeapProfiler.collectGarbage for heap figures.
(async () => {
  const eo = window.ecoOil;
  const T = eo.telemetry;
  const store = eo.twin.store;
  const ws = eo.twin.workspace;
  const r = eo.renderer;
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
  const snapshot = () => {
    const d = T.getDiagnostics();
    return {
      heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
      geoms: r.info.memory.geometries,
      tex: r.info.memory.textures,
      serviceListeners: d.service.stateListeners,
      providerSubscribers: d.provider.subscriberCount,
      clockListeners: d.provider.clockListenerCount,
      driverActive: d.provider.driverActive,
      freshnessTimer: d.service.freshnessTimerActive,
      historyMax: Math.max(...Object.values(d.service.historySamples)),
      historyCapacity: d.service.historyCapacityPerSensor,
      seriesCache: d.service.seriesCacheEntries,
      badgeRedraws: d.markerBadgeRedraws,
      vrPanelRedraws: d.vrPanelRedraws,
      simTimeIso: new Date(T.control.getClockState().simTimeMs).toISOString(),
      runId: T.control.getClockState().runId,
      frame: r.info.render.frame,
    };
  };
  const before = snapshot();
  const t0 = performance.now();
  const sensors = T.service.sensors.map((s) => s.id);
  const windows = T.service.getChartWindows();
  const codes = ['A', 'B', 'C', 'D', 'E'];
  store.setShowSensorLocations(true);
  for (let i = 0; i < 100; i++) {
    T.control.selectScenario(codes[i % 5]);
    T.control.setSpeed(5);
    if (!store.getState().workspaceOpen) store.toggleWorkspace('P-101');
    ws.setTab(i % 2 ? 'telemetry' : 'equipment');
    T.service.setChartWindowMs(windows[i % windows.length]);
    store.selectSensor(sensors[i % sensors.length]);
    T.vrPanel.setPage(i % 2 ? 'telemetry' : 'inspection');
    T.vrPanel.forceRedraw();
    if (i % 10 === 9) {
      T.control.pause();
      await sleep(150);
      T.control.play();
      store.closeInspection();
    }
    await sleep(300);
  }
  if (!store.getState().workspaceOpen) store.toggleWorkspace('P-101');
  ws.setTab('telemetry');
  T.control.selectScenario('C');
  T.control.setSpeed(5);
  await sleep(60_000);
  const after = snapshot();
  T.control.setSpeed(1);
  T.control.selectScenario('A');
  const out = JSON.stringify({ wallSeconds: +((performance.now() - t0) / 1000).toFixed(1), cycles: 100, before, after });
  window.__leakResult = out;
  return out;
})();
