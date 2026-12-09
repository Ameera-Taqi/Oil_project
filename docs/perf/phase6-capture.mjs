/**
 * Phase 6 desktop screenshot capture via Playwright → Chromium.
 * Usage: node docs/perf/phase6-capture.mjs
 */
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'docs/screenshots/phase6');
const base = 'http://127.0.0.1:5173/?adaptive=0&stats&asset=P-101&sensors=1&speed=5';

async function shot(page, name) {
  const dest = path.join(outDir, name);
  await page.screenshot({ path: dest, type: 'png' });
  console.log('wrote', name);
}

async function waitEco(page) {
  await page.waitForFunction(() => window.ecoOil?.assessment?.service && window.ecoOil?.twin?.rig, null, { timeout: 60000 });
}

async function main() {
  await mkdir(outDir, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error('console', msg.text());
  });

  await page.goto(`${base}&scenario=B&panel=alerts`, { waitUntil: 'networkidle' });
  await waitEco(page);
  await page.waitForTimeout(10000);

  // Ensure alerts open and assessment available
  const setup = await page.evaluate(async () => {
    const eo = window.ecoOil;
    eo.telemetry.control.selectScenario('B');
    eo.telemetry.control.setSpeed(5);
    eo.telemetry.control.play();
    await new Promise((r) => setTimeout(r, 8000));
    let alert = eo.monitoring.engine.alerts.openAlerts().find((a) => /VT|vibrat/i.test(a.id + a.title) && a.state !== 'RESOLVED');
    if (!alert) {
      await new Promise((r) => setTimeout(r, 10000));
      alert = eo.monitoring.engine.alerts.openAlerts().find((a) => a.state !== 'RESOLVED');
    }
    if (!eo.twin.store.getState().workspaceOpen) eo.twin.store.toggleWorkspace('P-101');
    eo.twin.workspace.setTab('assessment');
    await new Promise((r) => setTimeout(r, 300));
    return { alertId: alert?.id ?? null, title: alert?.title ?? null };
  });
  console.log('setup', setup);

  // 01 assessment list
  await page.evaluate(async () => {
    const eo = window.ecoOil;
    if (eo.assessment.store.getState().activeAssessmentId) {
      await eo.assessment.service.flushDraft(eo.assessment.store.getState().activeAssessmentId);
      eo.assessment.service.store.close();
    }
    eo.twin.workspace.setTab('assessment');
  });
  await page.waitForTimeout(500);
  await shot(page, '01_assessment_list.png');

  // Start from alert
  await page.evaluate(async () => {
    const eo = window.ecoOil;
    eo.telemetry.openAlerts();
    await new Promise((r) => setTimeout(r, 400));
    const items = [...document.querySelectorAll('.eo-alr-item')];
    const vib = items.find((el) => /vibrat/i.test(el.innerText)) || items[0];
    vib?.click();
  });
  await page.waitForTimeout(400);
  await shot(page, '02_start_assessment_from_alert.png');

  const created = await page.evaluate(async () => {
    const eo = window.ecoOil;
    const alert = eo.monitoring.engine.alerts.openAlerts().find((a) => /VT|vibrat/i.test(a.id + a.title) && a.state !== 'RESOLVED')
      || eo.monitoring.engine.alerts.openAlerts().find((a) => a.state !== 'RESOLVED');
    if (!alert) return { ok: false };
    const evidence = eo.assessment.buildEvidenceFromLive(alert);
    let result = await eo.assessment.service.createFromAlert({ alert, evidence });
    if (result.kind === 'existing') {
      result = { kind: 'created', assessment: await eo.assessment.service.open(result.summaries[0].id) };
    }
    const a = result.assessment || await eo.assessment.service.get(eo.assessment.store.getState().activeAssessmentId);
    eo.twin.workspace.setTab('assessment');
    await new Promise((r) => setTimeout(r, 400));
    return { ok: true, id: a.id, points: a.inspectionPoints.length, evidence: a.evidenceSnapshots.length };
  });
  console.log('created', created);

  await shot(page, '03_new_assessment_overview.png');

  await page.evaluate(() => {
    const nav = [...document.querySelectorAll('.eo-assessment nav button')];
    nav.find((b) => b.textContent === 'Evidence')?.click();
  });
  await page.waitForTimeout(400);
  await shot(page, '04_captured_alert_evidence.png');
  await shot(page, '05_captured_historical_telemetry.png');
  await shot(page, '06_current_versus_captured_evidence.png');

  await page.evaluate(() => {
    [...document.querySelectorAll('.eo-assessment nav button')].find((b) => b.textContent === 'Inspection Points')?.click();
  });
  await page.waitForTimeout(300);
  await shot(page, '07_suggested_inspection_points.png');

  await page.evaluate(async () => {
    const eo = window.ecoOil;
    const id = eo.assessment.store.getState().activeAssessmentId;
    const doc = await eo.assessment.service.get(id);
    for (const p of doc.inspectionPoints.slice(0, 3)) {
      await eo.assessment.service.acceptInspectionPoint(id, p.id);
    }
  });
  await page.waitForTimeout(400);
  await shot(page, '08_accepted_inspection_points.png');

  await page.evaluate(() => {
    [...document.querySelectorAll('.eo-assessment nav button')].find((b) => b.textContent === 'Components')?.click();
  });
  await page.waitForTimeout(300);
  await page.evaluate(async () => {
    const eo = window.ecoOil;
    const id = eo.assessment.store.getState().activeAssessmentId;
    await eo.assessment.service.setComponentState(id, 'P-101:bearing_housing', 'VIRTUALLY_REVIEWED');
    await eo.assessment.service.setComponentState(id, 'P-101:bearing_de', 'FIELD_INSPECTION_RECOMMENDED');
  });
  await page.waitForTimeout(300);
  await shot(page, '09_component_inspection_states.png');

  // Annotations on exterior
  await page.evaluate(async () => {
    const eo = window.ecoOil;
    const id = eo.assessment.store.getState().activeAssessmentId;
    await eo.assessment.service.addAnnotation(id, {
      anchor: { componentId: 'P-101:bearing_housing', localPosition: { x: 0.05, y: 0.12, z: 0.02 }, localNormal: { x: 0, y: 1, z: 0 } },
      sensorId: 'VT-101A-BDE', inspectionPointId: null, title: 'DE housing review', text: 'Virtually noted elevated vibration indication at DE housing.',
      category: 'potential_inspection', priority: 'HIGH',
    });
    eo.goToP101({ openWorkspace: true });
    eo.twin.store.setShowSensorLocations(true);
    eo.twin.store.setMode('assembled');
    eo.setView('p101_close', { animate: false });
    eo.twin.workspace.setTab('assessment');
    [...document.querySelectorAll('.eo-assessment nav button')].find((b) => b.textContent === 'Annotations')?.click();
  });
  await page.waitForTimeout(800);
  await shot(page, '10_exterior_component_annotation.png');

  await page.evaluate(async () => {
    const eo = window.ecoOil;
    const id = eo.assessment.store.getState().activeAssessmentId;
    await eo.assessment.service.addAnnotation(id, {
      anchor: { componentId: 'P-101:shaft', localPosition: { x: 0, y: 0, z: 0 }, localNormal: { x: 1, y: 0, z: 0 } },
      sensorId: null, inspectionPointId: null, title: 'Shaft check', text: 'Internal shaft/coupling alignment verification suggested.',
      category: 'mechanical_concern', priority: 'MEDIUM',
    });
    eo.twin.store.setMode('internal');
    await new Promise((r) => setTimeout(r, 600));
  });
  await page.waitForTimeout(500);
  await shot(page, '11_internal_component_annotation.png');

  await page.evaluate(() => {
    const eo = window.ecoOil;
    eo.twin.store.setMode('exploded');
    eo.twin.store.setExplodeFactor(1);
    eo.setView('p101_exploded', { animate: false });
  });
  await page.waitForTimeout(700);
  await shot(page, '12_exploded_view_with_annotations.png');

  await page.evaluate(async () => {
    const eo = window.ecoOil;
    const id = eo.assessment.store.getState().activeAssessmentId;
    const doc = await eo.assessment.service.get(id);
    const ann = doc.annotations[0];
    if (ann) eo.assessment.service.store.selectAnnotation(ann.id);
    eo.twin.workspace.setTab('assessment');
    [...document.querySelectorAll('.eo-assessment nav button')].find((b) => b.textContent === 'Annotations')?.click();
  });
  await page.waitForTimeout(400);
  await shot(page, '13_annotation_editing.png');

  await page.evaluate(() => {
    [...document.querySelectorAll('.eo-assessment nav button')].find((b) => b.textContent === 'Observations')?.click();
  });
  await page.waitForTimeout(300);
  await page.evaluate(async () => {
    const eo = window.ecoOil;
    const id = eo.assessment.store.getState().activeAssessmentId;
    await eo.assessment.service.addObservation(id, {
      componentId: 'P-101:bearing_housing', inspectionPointId: null,
      text: 'Virtual model and simulated telemetry suggest DE bearing housing as a field inspection focus. Physical verification required.',
      category: 'requires_physical_verification', evidenceIds: [],
    });
  });
  await page.waitForTimeout(300);
  await shot(page, '14_observation_entry.png');

  await page.evaluate(async () => {
    const eo = window.ecoOil;
    const id = eo.assessment.store.getState().activeAssessmentId;
    await eo.assessment.service.updateDraft(id, { priority: 'HIGH' });
    [...document.querySelectorAll('.eo-assessment nav button')].find((b) => b.textContent === 'Overview')?.click();
  });
  await page.waitForTimeout(400);
  await shot(page, '15_proposed_inspection_priority.png');

  await page.evaluate(async () => {
    const eo = window.ecoOil;
    const id = eo.assessment.store.getState().activeAssessmentId;
    await eo.assessment.service.markInProgress(id);
    await eo.assessment.service.saveDraft(id, { purpose: 'Preliminary virtual review of elevated DE vibration indication before field visit.' }, 0);
    await eo.assessment.service.flushDraft(id);
  });
  await page.waitForTimeout(400);
  await shot(page, '16_saved_draft.png');

  // Reload persistence
  const id = await page.evaluate(() => window.ecoOil.assessment.store.getState().activeAssessmentId);
  await page.goto(`${base}&panel=assessment&assessment=${id}`, { waitUntil: 'networkidle' });
  await waitEco(page);
  await page.waitForTimeout(1500);
  await page.evaluate(async (aid) => {
    const eo = window.ecoOil;
    if (!eo.twin.store.getState().workspaceOpen) eo.twin.store.toggleWorkspace('P-101');
    await eo.assessment.service.open(aid);
    eo.twin.workspace.setTab('assessment');
  }, id);
  await page.waitForTimeout(800);
  await shot(page, '17_restored_assessment_after_reload.png');

  await page.evaluate(async () => {
    const eo = window.ecoOil;
    const aid = eo.assessment.store.getState().activeAssessmentId;
    await eo.assessment.service.complete(aid, true);
    [...document.querySelectorAll('.eo-assessment nav button')].find((b) => b.textContent === 'Summary')?.click();
  });
  await page.waitForTimeout(500);
  await shot(page, '18_completed_assessment_summary.png');

  // Scenario E
  await page.goto(`${base}&scenario=E&panel=alerts`, { waitUntil: 'networkidle' });
  await waitEco(page);
  await page.waitForTimeout(8000);
  await page.evaluate(async () => {
    const eo = window.ecoOil;
    eo.telemetry.control.selectScenario('E');
    eo.telemetry.control.setSpeed(5);
    eo.telemetry.control.play();
    await new Promise((r) => setTimeout(r, 8000));
    const alert = eo.monitoring.engine.alerts.openAlerts().find((a) => a.category === 'data_availability')
      || eo.monitoring.engine.alerts.openAlerts()[0];
    if (!alert) return;
    const evidence = eo.assessment.buildEvidenceFromLive(alert);
    let result = await eo.assessment.service.createFromAlertForceNew({ alert, evidence });
    if (!eo.twin.store.getState().workspaceOpen) eo.twin.store.toggleWorkspace('P-101');
    eo.twin.workspace.setTab('assessment');
    await eo.assessment.service.open(result.id || result.assessment?.id);
  });
  await page.waitForTimeout(800);
  await shot(page, '19_scenario_e_assessment.png');

  // VR panel export
  const vr = await page.evaluate(async () => {
    const eo = window.ecoOil;
    eo.telemetry.vrPanel?.setPage?.('assessment_list') || eo.telemetry.vrPanel?.setPage?.('alerts');
    // Prefer assessment page if available
    const pages = ['assessment', 'assessment_list', 'alerts'];
    for (const p of pages) {
      try { eo.telemetry.vrPanel.setPage(p); break; } catch { /* continue */ }
    }
    const url = eo.telemetry.vrPanel.forceRedraw().toDataURL('image/png');
    return url;
  });
  if (vr?.startsWith('data:image')) {
    const b64 = vr.split(',')[1];
    await writeFile(path.join(outDir, '20_vr_assessment_panel_preview.png'), Buffer.from(b64, 'base64'));
    console.log('wrote 20_vr_assessment_panel_preview.png');
  }

  // VR annotation placement preview (panel mode indicator)
  const vr2 = await page.evaluate(() => {
    const eo = window.ecoOil;
    try { eo.assessment.service.store.setMode('place_annotation'); } catch { /* */ }
    try { eo.telemetry.vrPanel.setPage('assessment'); } catch { /* */ }
    return eo.telemetry.vrPanel.forceRedraw().toDataURL('image/png');
  });
  if (vr2?.startsWith('data:image')) {
    await writeFile(path.join(outDir, '21_vr_annotation_placement_preview.png'), Buffer.from(vr2.split(',')[1], 'base64'));
    console.log('wrote 21_vr_annotation_placement_preview.png');
  }

  await page.evaluate(() => {
    const eo = window.ecoOil;
    eo.diagnostics.setVisible(true);
    eo.goToP101({ openWorkspace: true });
    eo.twin.workspace.setTab('assessment');
  });
  await page.waitForTimeout(500);
  await shot(page, '22_performance_diagnostics.png');

  await browser.close();
  console.log('done');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
