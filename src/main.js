import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { months } from './data.js';
import { createSky } from './environment/sky.js';
import { createTerrain, heightAt } from './environment/terrain.js';
import { createVegetation } from './environment/vegetation.js';
import { createClouds } from './environment/clouds.js';
import { updateWind } from './environment/wind.js';
import {
  DESKTOP_START, SPAWN, SPAWN_LOOK_AT, STATION_POSITION, SUN_DIRECTION, WALK_CENTER, WALK_RADIUS,
} from './environment/layout.js';
import { loadKit } from './oilfield/kit.js';
import { buildOilfield } from './oilfield/index.js';
import { createFlare } from './effects/flare.js';
import { createAmbience } from './audio/ambience.js';
import { createWalkBlockers } from './core/walk.js';
import { DEVICE, PROFILES, createAdaptiveQuality, createSun, framebufferScale, pickProfile } from './core/quality.js';
import { createDiagnostics } from './diagnostics.js';
import { createLoadingStatus } from './loadingStatus.js';
import { createOverlay } from './ui/overlay.js';
import { createDesktopWalk } from './core/desktopWalk.js';
import { createStaticAssetCatalogProvider } from './providers/catalog/p101.ts';
import { createTwinStore } from './services/twinStore.ts';
import { InteractiveAssetRig } from './interaction/interactiveAssetRig.ts';
import { SpatialMarkers } from './interaction/spatialMarkers.ts';
import { VrSpatialPanel } from './interaction/vrSpatialPanel.ts';
import { PointerAndXrPicker } from './interaction/pointerAndXrPicker.ts';
import { createInspectionWorkspace } from './ui/inspectionWorkspace.ts';
import { createIllustrativeRangeProvider } from './providers/catalog/p101ReferenceRanges.ts';
import { createSimulationTelemetryProvider } from './providers/simulation/simulationTelemetryProvider.ts';
import { DEFAULT_SIMULATION_CONFIG } from './providers/simulation/simulationConfig.ts';
import { findScenario } from './providers/simulation/scenarios.ts';
import { DEFAULT_TELEMETRY_SERVICE_CONFIG } from './services/telemetryConfig.ts';
import { createTelemetryService, withFreshnessTimeouts } from './services/telemetryService.ts';
import { DEMO_P101_V1 } from './config/monitoring/index.ts';
import { createConditionMonitoringEngine } from './services/conditionMonitoringEngine.ts';
import { createIndexedDbAssessmentRepository } from './providers/assessment/indexedDbAssessmentRepository.ts';
import { createMemoryAssessmentRepository } from './providers/assessment/assessmentRepository.ts';
import { createAssessmentService } from './services/assessmentService.ts';
import { createMemoryPlanningRepository } from './providers/planning/planningRepository.ts';
import { createIndexedDbPlanningRepository } from './providers/planning/indexedDbPlanningRepository.ts';
import { createPreJobPlanningService } from './services/preJobPlanningService.ts';
import { buildAssessmentSensorSnapshot } from './services/assessmentEvidence.ts';
import { worldToLocal } from './services/annotationTransforms.ts';
import { AnnotationMarkers } from './interaction/annotationMarkers.ts';
import { observeAssessment } from './ui/assessmentPresentation.ts';
import { buildReportSnapshot } from './services/reportGenerationService.ts';
import { buildReportHtml } from './reports/reportHtml.ts';
import { downloadReportPdf } from './services/pdfExportService.ts';
import { createMemoryReportRepository } from './providers/planning/reportRepository.ts';
import {
  canvasToBoundedDataUrl, createEvidenceImageAttachment, createEvidenceImageMetadata,
} from './services/evidenceImageCapture.ts';

const params = new URLSearchParams(location.search);
const profile = pickProfile();
const FRAMEBUFFER_SCALE = framebufferScale(profile);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, profile.pixelRatioCap));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.5; // the Preetham sky is HDR; this matches its radiance scale
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.xr.enabled = true;
renderer.xr.setFramebufferScaleFactor(FRAMEBUFFER_SCALE);
document.body.appendChild(renderer.domElement);
// the shadow map is cached and refreshed on demand (see the frame loop)
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;

const scene = new THREE.Scene();
// dusty horizon haze: fog colour matches the low sky so distant dunes dissolve into it
scene.fog = new THREE.Fog(0xd3c3aa, 150, 1450);

const groundAt = (x, z) => heightAt(x, z);
const camera = new THREE.PerspectiveCamera(DESKTOP_START.fov, window.innerWidth / window.innerHeight, 0.05, 2500);

// Named viewpoints (heights are above local ground): ?view=<name>, ?asset=P-101, window.ecoOil.setView(name)
const requestedAsset = params.get('asset')?.toUpperCase() ?? null;
const assessmentLink = params.get('panel') === 'assessment' || params.has('assessment');
const planningLink = params.get('panel') === 'planning' || params.has('plan');
const view = params.get('view') ?? (requestedAsset === 'P-101' || assessmentLink || planningLink ? 'p101' : null);
const VIEWS = {
  default: DESKTOP_START,
  spawn: { pos: [SPAWN.x, 1.65, SPAWN.z], target: [SPAWN_LOOK_AT.x, 1.65, SPAWN_LOOK_AT.z] },
  entrance: { pos: [35.4, 1.7, -49.5], target: [36.5, 2.0, -66] },
  pumpjack: { pos: [7.2, 1.65, 3.6], target: [-0.5, 3.4, -11] },
  wellpad: { pos: [10.5, 2.4, 1.5], target: [0.5, 3, -12] },
  // Phase 2.1 desktop start, kept for like-for-like performance comparisons
  baseline: { pos: [47.6, 2.1, -36.5], target: [42.5, 5, -96], fov: 70 },
  road: { pos: [38.6, 1.7, -27], target: [45.5, 1.4, -62] },
  tanks: { pos: [53, 3.2, -82], target: [30, 5, -121] },
  overview: { pos: [150, 95, 95], target: [30, 0, -80] },
  gc: { pos: [92, 14, -52], target: [45, 2, -105] },
  gc_p101: { pos: [78.5, 6.2, -81.5], target: [63.5, 1.2, -95.0] },
  p101_skid: { pos: [68.8, 3.0, -89.4], target: [63.8, 0.95, -95.0] },
  p101: { pos: [67.2, 2.0, -90.8], target: [63.7, 0.85, -94.5] },
  p101_close: { pos: [65.1, 1.45, -92.3], target: [63.8, 0.78, -94.3] },
  p101_exploded: { pos: [64.0, 2.45, -84.2], target: [64.0, 1.15, -90.2] },
  flare: { pos: [-20, 5, -138], target: [-62, 19, -178] },
};
const startView = VIEWS[view] ?? VIEWS.default;
const relY = (x, y, z) => groundAt(x, z) + y;
const viewPos = (v) => new THREE.Vector3(v.pos[0], relY(...v.pos), v.pos[2]);
const viewTarget = (v) => new THREE.Vector3(v.target[0], relY(...v.target), v.target[2]);
const DESKTOP_CAMERA = viewPos(startView);
camera.position.copy(DESKTOP_CAMERA);
camera.fov = startView.fov ?? DESKTOP_START.fov;
camera.updateProjectionMatrix();

const rig = new THREE.Group();
rig.add(camera);
scene.add(rig);

const orbit = new OrbitControls(camera, renderer.domElement);
orbit.target.copy(viewTarget(startView));
orbit.maxPolarAngle = Math.PI * 0.495;
orbit.minDistance = 0.75;
orbit.maxDistance = 420;
orbit.enableDamping = true;
orbit.update();

// presentation mode hides diagnostics; ?stats (or ?dev) shows them from the start
const diagnostics = createDiagnostics(renderer, { visible: params.has('stats') || params.has('dev') });
diagnostics.info.framebufferScale = FRAMEBUFFER_SCALE;
diagnostics.info.extra.profile = `${profile.name} (${DEVICE})`;

// ------------------------------------------------------------------ Digital Twin / telemetry composition (Phase 3–8)
// Prefer the shared ApplicationContext so portal and oilfield never duplicate clocks or repositories.
const sharedCtx = typeof window !== 'undefined' ? window.__ecoOilAppContext : null;
const catalog = sharedCtx?.catalog ?? createStaticAssetCatalogProvider();
const twinStore = sharedCtx?.twinStore ?? createTwinStore(catalog);
let assessmentRepository = sharedCtx?.assessmentRepository ?? createIndexedDbAssessmentRepository();
let assessmentStorage = sharedCtx?.assessmentStorage ?? await assessmentRepository.init();
if (!sharedCtx && !assessmentStorage.available) {
  const reason = assessmentStorage.message;
  assessmentRepository = createMemoryAssessmentRepository();
  assessmentStorage = {
    ...await assessmentRepository.init(),
    message: `WARNING: IndexedDB unavailable — session memory only (lost on close/reload). Export a JSON backup. ${reason}`,
  };
  console.warn('[EcoOil] Assessment persistence unavailable; using session memory only.', reason);
}
const assessment = sharedCtx?.assessment ?? createAssessmentService({ repository: assessmentRepository, catalog });
let planningRepository = sharedCtx?.planningRepository ?? createIndexedDbPlanningRepository();
let planningStorage = sharedCtx?.planningStorage ?? await planningRepository.init();
if (!sharedCtx && !planningStorage.available) {
  const reason = planningStorage.message;
  planningRepository = createMemoryPlanningRepository();
  planningStorage = {
    backend: 'memory', available: true, persistent: false,
    message: `WARNING: Planning persistence unavailable — session memory only (lost on close/reload). ${reason}`,
  };
  console.warn('[EcoOil] Planning persistence unavailable; using session memory only.', reason);
}
const planning = sharedCtx?.planning ?? createPreJobPlanningService({ repository: planningRepository });
const reportRepository = sharedCtx?.reports ?? createMemoryReportRepository();

// Telemetry composition root (Phase 4). Shared context owns a single simulation clock.
const requestedScenario = params.get('scenario') ? findScenario(params.get('scenario')) : null;
const telemetryRuntime = sharedCtx?.telemetryRuntime ?? createSimulationTelemetryProvider({
  catalog,
  scenarioId: requestedScenario?.id,
  speed: params.get('speed') === '5' ? 5 : 1,
  playing: params.get('paused') !== '1',
});
const telemetryService = sharedCtx?.telemetry ?? createTelemetryService({
  provider: telemetryRuntime.provider,
  catalog,
  ranges: createIllustrativeRangeProvider(),
  config: withFreshnessTimeouts(DEFAULT_TELEMETRY_SERVICE_CONFIG, DEFAULT_SIMULATION_CONFIG.sensors),
});
const telemetryUi = { service: telemetryService, control: telemetryRuntime.control };
if (!sharedCtx) telemetryService.start();
else if (requestedScenario) telemetryRuntime.control.selectScenario(requestedScenario.id);
if (params.get('speed') === '5') telemetryRuntime.control.setSpeed(5);
if (params.get('paused') === '1') telemetryRuntime.control.pause();
const conditionEngine = sharedCtx?.monitoring ?? createConditionMonitoringEngine({
  telemetry: telemetryService,
  catalog,
  config: DEMO_P101_V1,
});
const buildEvidenceFromLive = sharedCtx?.buildEvidenceFromLive ?? ((alert = null) => {
  const state = telemetryService.getState();
  if (!state.source) throw new Error('Telemetry is not available for evidence capture.');
  const config = conditionEngine.getConfiguration() ?? DEMO_P101_V1;
  const snapshots = telemetryService.getSnapshots();
  const limitations = ['Simulated readings and illustrative limits do not establish physical equipment condition.'];
  if (alert && (alert.configVersion !== config.version.version || alert.runKey !== conditionEngine.getDiagnostics().runKey))
    limitations.push('Current sensor capture is from a different run or rule configuration than the referenced alert.');
  if (snapshots.some(s => s.availability !== 'available')) limitations.push('Unavailable readings are gaps, not current values.');
  return {
    assetId: telemetryService.assetId, providerTimeMs: state.referenceTimeMs, capturedAtMs: Date.now(),
    configVersion: config.version.version, dataSource: state.source,
    simulation: snapshots.find(s => s.latest?.simulation)?.latest.simulation ?? null,
    sensors: snapshots.map(snapshot => buildAssessmentSensorSnapshot({
      snapshot, definition: catalog.getSensorById(snapshot.sensorId),
      history: telemetryService.getHistory(snapshot.sensorId),
      thresholdBands: conditionEngine.getThresholdRule(snapshot.sensorId)?.bands ?? [],
      thresholdText: conditionEngine.getState().sensors.get(snapshot.sensorId)?.thresholdText ?? null,
    })),
    inspectionAreas: config.inspectionAreas.filter(area => alert?.inspectionAreaIds.includes(area.id)), limitations,
  };
});
const startAlertAssessment = sharedCtx?.startAlertAssessment ?? (async (alert, forceNew = false) => {
  const input = { alert, evidence: buildEvidenceFromLive(alert) };
  return forceNew ? { kind: 'created', assessment: await assessment.createFromAlertForceNew(input) }
    : assessment.createFromAlert(input);
});
if (!sharedCtx) {
  window.addEventListener('pagehide', () => {
    conditionEngine.dispose();
    telemetryService.dispose();
    telemetryRuntime.provider.dispose();
  });
}

/** Suspend rendering when portal is visible; keep WebGL context and XR session handlers alive. */
let oilfieldSuspended = document.documentElement.classList.contains('eo-portal-mode');
window.__ecoOilOilfieldLifecycle = {
  isMounted: true,
  suspend() {
    oilfieldSuspended = true;
    if (renderer?.domElement) renderer.domElement.style.visibility = 'hidden';
    document.querySelectorAll('.eo-ui').forEach((n) => { n.style.visibility = 'hidden'; });
  },
  resume() {
    oilfieldSuspended = false;
    if (renderer?.domElement) {
      renderer.domElement.style.visibility = '';
      renderer.setSize(window.innerWidth, window.innerHeight);
    }
    document.querySelectorAll('.eo-ui').forEach((n) => { n.style.visibility = ''; });
  },
};
if (oilfieldSuspended) window.__ecoOilOilfieldLifecycle.suspend();

// ------------------------------------------------------------------ lighting & environment
createSky(renderer, scene, SUN_DIRECTION, { cloudCoverage: 0 });
scene.add(new THREE.HemisphereLight(0xcfe0ff, 0xc49a68, 0.2));
const sun = createSun(scene, SUN_DIRECTION, profile);
sun.setExtent(profile.shadowExtent);

const terrain = createTerrain(renderer);
scene.add(terrain.group);
const vegetation = createVegetation(profile);
scene.add(vegetation.group);
const clouds = createClouds(SUN_DIRECTION);
scene.add(clouds.mesh);

const shrubs = vegetation.group.getObjectByName('Shrubs');
const detailMeshes = [];
const quality = createAdaptiveQuality({ renderer, profile, sun, shrubs, detail: detailMeshes });

// ------------------------------------------------------------------ controllers (ray + wrist diagnostics)
const modelFactory = new XRControllerModelFactory();
const xrControllers = [];
for (let i = 0; i < 2; i++) {
  const controller = renderer.xr.getController(i);
  const rayLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
    new THREE.LineBasicMaterial({ color: 0xffffff })
  );
  rayLine.scale.z = 3.2;
  controller.add(rayLine);
  rig.add(controller);
  xrControllers.push({ controller, rayLine });

  const grip = renderer.xr.getControllerGrip(i);
  grip.add(modelFactory.createControllerModel(grip));
  rig.add(grip);
  grip.addEventListener('connected', (e) => {
    if (e.data.handedness === 'left') diagnostics.attachTo(grip);
  });
}

// ------------------------------------------------------------------ oilfield + P-101 Digital Twin rig
let oilfield = null;
let flare = null;
let walk = createWalkBlockers([]);
let ambience = null;
let twinRig = null;
let spatialMarkers = null;
let annotationMarkers = null;
let activeAssessment = null;
const unsubscribeRecord = observeAssessment(assessment, doc => {
  activeAssessment = doc;
  annotationMarkers?.setAnnotations(doc?.annotations ?? []);
}, assessmentError);
const unsubscribeSession = assessment.store.subscribe((s, prev) => {
  annotationMarkers?.setSelected(s.selectedAnnotationId);
  if (s.mode === 'place_annotation' && prev.mode !== s.mode && twinRig && !renderer.xr.isPresenting
    && Math.hypot(camera.position.x - P101_LOOK_TARGET.x, camera.position.z - P101_LOOK_TARGET.z) > 18)
    goToP101({ openWorkspace: true });
});
let vrSpatialPanel = null;
let twinPicker = null;

const timer = new THREE.Timer();
timer.connect(document);
const t0 = performance.now();
diagnostics.info.extra.status = 'loading oilfield kit…';

const spawnForward = SPAWN_LOOK_AT.clone().sub(SPAWN).setY(0).normalize();
const statusPos = SPAWN.clone().addScaledVector(spawnForward, 3.5);
statusPos.y = groundAt(statusPos.x, statusPos.z) + 1.7;
const loading = createLoadingStatus(scene, { position: statusPos, lookAt: new THREE.Vector3(SPAWN.x, statusPos.y, SPAWN.z) });

const P101_WALK_STAND = { x: 64.2, z: -91.4 };
const P101_LOOK_TARGET = { x: 64.0, z: -94.3 };

loadKit(renderer, (e) => {
  loading.progress(e.loaded, e.lengthComputable ? e.total : 0);
  diagnostics.info.extra.status = `loading oilfield kit… ${(e.loaded / 1048576).toFixed(1)} MB`;
})
  .then(async (kit) => {
    loading.building();
    oilfield = buildOilfield(kit, { renderer, lodDistance: profile.pumpjackLod });
    scene.add(oilfield.group);

    // Mount interactive P-101 Digital Twin onto PS-101 Duty Pump A bay
    const p101Pos = new THREE.Vector3(
      oilfield.p101Placement.x,
      oilfield.p101Placement.y,
      oilfield.p101Placement.z
    );
    const replicaGroundY = groundAt(p101Pos.x - 0.2, p101Pos.z + 4.1);
    twinRig = new InteractiveAssetRig({
      renderer,
      scene,
      catalog,
      store: twinStore,
      kitMaterials: kit.materials,
      worldPosition: p101Pos,
      worldYaw: oilfield.p101Placement.yaw,
      replicaGroundY,
      onShadowInvalidate: () => sun.invalidate(),
    });
    await twinRig.initExterior();

    spatialMarkers = new SpatialMarkers({
      scene,
      catalog,
      store: twinStore,
      rig: twinRig,
      p101WorldPos: p101Pos,
      telemetry: telemetryService,
      monitoring: conditionEngine,
    });

    vrSpatialPanel = new VrSpatialPanel({
      scene,
      renderer,
      catalog,
      store: twinStore,
      defaultPosition: new THREE.Vector3(p101Pos.x - 2.3, p101Pos.y + 1.48, p101Pos.z + 2.2),
      defaultLookAt: new THREE.Vector3(P101_WALK_STAND.x, p101Pos.y + 1.48, P101_WALK_STAND.z),
      onGoToP101: () => goToP101({ openWorkspace: true }),
      groundAt,
      telemetry: telemetryUi,
      monitoring: conditionEngine,
      assessment, assessmentStorage, startAlertAssessment,
      planning, planningStorage,
      onLocateAlert: (alert) => {
        spatialMarkers?.setHighlightedAlert(alert.id);
        if (alert.sensorIds[0] && catalog.getSensorById(alert.sensorIds[0])) {
          twinStore.selectSensor(alert.sensorIds[0]);
          twinStore.setShowSensorLocations(true);
        } else if (alert.componentIds[0]) {
          twinStore.selectComponent(alert.componentIds[0]);
        }
      },
    });

    annotationMarkers = new AnnotationMarkers(scene, twinRig);
    annotationMarkers.setAnnotations(activeAssessment?.annotations ?? []);
    annotationMarkers.setSelected(assessment.store.getState().selectedAnnotationId);
    twinPicker = new PointerAndXrPicker({
      renderer,
      camera,
      domElement: renderer.domElement,
      store: twinStore,
      rig: twinRig,
      markers: spatialMarkers,
      annotationMarkers, placingAnnotation: () => assessment.store.getState().mode === 'place_annotation',
      onPlaceAnnotation: placeAnnotation,
      onSelectAnnotation: id => {
        assessment.store.selectAnnotation(id);
        void openAssessment();
        workspace.assessmentPane.showAnnotations();
      },
      vrPanel: vrSpatialPanel,
      controllers: xrControllers,
      onFocusP101: () => goToP101({ openWorkspace: true }),
      stationPanelMesh: panel,
      onCycleStationMonth: (delta) => setMonth(current + delta),
    });

    sun.invalidate();
    detailMeshes.push(...oilfield.detail);
    const sy = station.rotation.y;
    walk = createWalkBlockers([...oilfield.blockers, {
      cx: station.position.x, cz: station.position.z, c: Math.cos(sy), s: Math.sin(sy), x0: -1.75, x1: 1.95, z0: -0.2, z1: 0.2,
    }]);
    // Verify both the main VR spawn and the P-101 operator aisle destination are clear of every walk blocker
    for (const [dx, dz] of [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]]) {
      if (walk.resolve(SPAWN.x + dx, SPAWN.z + dz)) console.warn('VR spawn overlaps a walk blocker', SPAWN, dx, dz);
      if (walk.resolve(P101_WALK_STAND.x + dx, P101_WALK_STAND.z + dz)) {
        console.warn('P-101 relocation destination overlaps a walk blocker', P101_WALK_STAND, dx, dz);
      }
    }

    // Apply deep-link parameters (?asset=P-101, ?mode=..., ?sensors=1)
    if (requestedAsset === 'P-101') {
      twinStore.selectAsset('P-101');
      const reqMode = params.get('mode');
      if (reqMode === 'internal' || reqMode === 'cutaway' || reqMode === 'exploded') {
        twinStore.setMode(reqMode);
        if (reqMode === 'exploded' && !params.has('view')) {
          setView('p101_exploded', { animate: false });
        }
      }
      if (params.get('sensors') === '1') {
        twinStore.setShowSensorLocations(true);
      }
      const reqSensor = params.get('sensor')?.toUpperCase();
      if (reqSensor && catalog.getSensorById(reqSensor)) twinStore.selectSensor(reqSensor);
      if (!assessmentLink && params.get('panel') === 'telemetry') openTelemetry();
      if (!assessmentLink && params.get('panel') === 'alerts') openAlerts();
      if (!assessmentLink && params.get('panel') === 'rules') {
        if (!twinStore.getState().workspaceOpen) twinStore.toggleWorkspace('P-101');
        workspace.setTab('rules');
      }
    }

    if (workspace.getTab() === 'assessment' && twinStore.getState().workspaceOpen)
      vrSpatialPanel.setPage(assessment.store.getState().activeAssessmentId ? 'assessment' : 'assessment_list');
    if (workspace.getTab() === 'planning' && twinStore.getState().workspaceOpen)
      vrSpatialPanel.setPage(planning.store.getState().activePlanId ? 'planning' : 'planning_list');
    flare = createFlare(oilfield.flareTip);
    scene.add(flare.group);
    setMonth(current);
    ambience = createAmbience({
      camera, renderer, scene, emitters: oilfield.audio, clip: kit.pumpjack.clip,
      flare: { position: oilfield.flareTip.clone().setY(oilfield.flareTip.y + 4), get length() { return flare.length; } },
      getTime: () => timer.getElapsed(),
      mount: overlay.soundSlot,
    });
    const s = oilfield.stats;
    loading.done();
    diagnostics.info.extra.status = `ready in ${((performance.now() - t0) / 1000).toFixed(1)} s`;
    diagnostics.info.extra.kit = `${kit.stats.props} props  ${kit.stats.materials} mats  ${kit.stats.textures} tex (KTX2)`;
    diagnostics.info.extra.site = `${oilfield.registry.length} equipment  ${s.batches} batches  ${s.pumpjacks.units} pumpjacks (${s.pumpjacks.drawCalls} inst. draws)`;
    diagnostics.info.extra.infra = `${(s.pipelines.metres / 1000).toFixed(2)} km pipe  ${s.pipelines.supports} supports  ${s.poles} poles  ${s.fenceMetres} m fence`;
    diagnostics.info.extra.lod = `pumpjack ${(s.pumpjacks.trianglesPerUnit / 1000).toFixed(1)}k / ${(s.pumpjacks.trianglesPerUnitLod / 1000).toFixed(1)}k tris (LOD1 > ${profile.pumpjackLod} m)`;

    window.ecoOil = {
      registry: oilfield.registry,
      site: oilfield.site,
      scene,
      profile: profileScene,
      measurePasses,
      probeWalk: (x, z) => (walk.resolve(x, z) ? { ...walk.resolve(x, z) } : null),
      views: Object.keys(VIEWS),
      setView,
      resetView,
      goToP101,
      toggleWalk,
      get walking() {
        return desktopWalk.active;
      },
      setMonth,
      get month() {
        return current;
      },
      twin: {
        catalog,
        store: twinStore,
        rig: twinRig,
        getDiagnostics: () => twinRig.getDiagnosticsSummary(),
        workspace,
      },
      telemetry: {
        service: telemetryService,
        control: telemetryRuntime.control,
        openTelemetry,
        openAlerts,
        vrPanel: vrSpatialPanel,
        export: () => telemetryService.exportSnapshot(),
        getDiagnostics: () => ({
          notice: telemetryService.exportSnapshot().notice,
          service: telemetryService.getDiagnostics(),
          provider: telemetryRuntime.getDiagnostics(),
          markerBadgeRedraws: spatialMarkers?.badgeRedraws ?? 0,
          vrPanelRedraws: vrSpatialPanel?.redraws ?? 0,
        }),
      },
      monitoring: {
        engine: conditionEngine,
        openAlerts,
        getState: () => conditionEngine.getState(),
        getConfiguration: () => conditionEngine.getConfiguration(),
        getDiagnostics: () => ({
          engine: conditionEngine.getDiagnostics(),
          alerts: conditionEngine.alerts.getDiagnostics(),
          asset: conditionEngine.getState().asset,
        }),
      },
      assessment: { service: assessment, store: assessment.store, storage: assessmentStorage, openAssessment,
        buildEvidenceFromLive, startAlertAssessment, markers: annotationMarkers },
      planning: { service: planning, store: planning.store, storage: planningStorage, openPlanning,
        createFromAssessment: createPlanningFromAssessment, previewReport: previewPlanningReport,
        reports: reportRepository },
      diagnostics,
      camera,
      orbit,
      renderer,
    };
  })
  .catch((err) => {
    console.error('Oilfield failed to build', err);
    diagnostics.info.extra.error = `oilfield failed: ${err.message}`;
    loading.error(err.message || String(err));
  });

// ------------------------------------------------------------------ secondary site context: entrance flaring station
const station = new THREE.Group();
station.position.set(STATION_POSITION.x, groundAt(STATION_POSITION.x, STATION_POSITION.z), STATION_POSITION.z);
station.lookAt(SPAWN.x, station.position.y, SPAWN.z);
scene.add(station);

const standMat = new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.6, metalness: 0.5 });
for (const x of [-1.5, -0.3]) {
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.05, 0.06), standMat);
  post.position.set(x, 0.52, -0.03);
  post.castShadow = true;
  station.add(post);
}

const panelCanvas = document.createElement('canvas');
panelCanvas.width = 1024;
panelCanvas.height = 640;
const ctx = panelCanvas.getContext('2d');
const panelTex = new THREE.CanvasTexture(panelCanvas);
panelTex.colorSpace = THREE.SRGBColorSpace;
const panel = new THREE.Mesh(
  new THREE.PlaneGeometry(1.6, 1.0),
  new THREE.MeshBasicMaterial({ map: panelTex, transparent: true, toneMapped: false })
);
panel.position.set(-0.9, 1.5, 0);
station.add(panel);

const maxTotal = Math.max(...months.map((m) => m.total));
const minTotal = Math.min(...months.map((m) => m.total));
const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff }), months.length);
bars.castShadow = true;
const barColor = new THREE.Color();
months.forEach((m, i) => bars.setColorAt(i, barColor.set(m.total > m.target ? 0xd9534f : 0x5cb85c)));
station.add(bars);
const barMatrix = new THREE.Matrix4();
function layoutBars() {
  months.forEach((m, i) => {
    const h = (m.total / maxTotal) * 1.2;
    const w = i === current ? 0.16 : 0.1;
    barMatrix.makeScale(w, h, w).setPosition(0.25 + i * 0.14, 0.8 + h / 2, 0);
    bars.setMatrixAt(i, barMatrix);
  });
  bars.instanceMatrix.needsUpdate = true;
  bars.computeBoundingSphere();
}
const chartBase = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.04, 0.3), standMat);
chartBase.position.set(0.25 + 11 * 0.07, 0.78, 0);
station.add(chartBase);
const chartLeg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.78, 0.08), standMat);
chartLeg.position.set(0.25 + 11 * 0.07, 0.39, 0);
chartLeg.castShadow = true;
station.add(chartLeg);

let current = 0;

function drawPanel() {
  const m = months[current];
  const over = m.total > m.target;
  ctx.clearRect(0, 0, 1024, 640);
  ctx.fillStyle = 'rgba(10,18,34,0.9)';
  ctx.fillRect(0, 0, 1024, 640);
  ctx.strokeStyle = over ? '#d9534f' : '#5cb85c';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 1014, 630);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 64px sans-serif';
  ctx.fillText(`Flaring — ${m.month}`, 50, 100);
  ctx.font = '44px sans-serif';
  const lines = [
    `Total flared: ${m.total} MMSCF (target ${m.target})`,
    `Routine ${m.routine} · Non-routine ${m.nonRoutine} · Safety ${m.safety}`,
    `Combustion efficiency: ${m.efficiency}%`,
    `Emissions (workbook ref): ${m.co2e.toLocaleString()} tCO₂e`,
  ];
  lines.forEach((l, i) => ctx.fillText(l, 50, 200 + i * 75));
  ctx.fillStyle = over ? '#ff8a80' : '#a5d6a7';
  ctx.font = 'bold 48px sans-serif';
  ctx.fillText(over ? 'ABOVE TARGET' : 'WITHIN TARGET', 50, 540);
  ctx.fillStyle = '#8899aa';
  ctx.font = '28px sans-serif';
  ctx.fillText('Secondary site context · Use Site Env bar or point & trigger here', 50, 600);
  panelTex.needsUpdate = true;
  layoutBars();
}

// ------------------------------------------------------------------ navigation, locator & overlays
function clampToWalk(x, z) {
  const dx = x - WALK_CENTER.x;
  const dz = z - WALK_CENTER.y;
  const r = Math.hypot(dx, dz);
  if (r <= WALK_RADIUS) return { x, z };
  return { x: WALK_CENTER.x + (dx * WALK_RADIUS) / r, z: WALK_CENTER.y + (dz * WALK_RADIUS) / r };
}

const desktopWalk = createDesktopWalk({
  camera, dom: renderer.domElement, orbit, groundAt, resolve: (x, z) => walk.resolve(x, z), clamp: clampToWalk,
});

// short eased camera move for desktop view changes (never used in VR)
let viewTween = null;
function setView(name, { animate = false } = {}) {
  const v = VIEWS[name] ?? VIEWS.default;
  if (desktopWalk.active) toggleWalk();
  const fov = v.fov ?? DESKTOP_START.fov;
  if (camera.fov !== fov) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  const pos = viewPos(v);
  const target = viewTarget(v);
  if (animate) {
    viewTween = { p0: camera.position.clone(), t0: orbit.target.clone(), p1: pos, t1: target, t: 0 };
  } else {
    viewTween = null;
    camera.position.copy(pos);
    orbit.target.copy(target);
    orbit.update();
  }
}

function updateViewTween(dt) {
  if (!viewTween) return;
  viewTween.t = Math.min(1, viewTween.t + dt / 0.85);
  const e = viewTween.t * viewTween.t * (3 - 2 * viewTween.t);
  camera.position.lerpVectors(viewTween.p0, viewTween.p1, e);
  orbit.target.lerpVectors(viewTween.t0, viewTween.t1, e);
  if (viewTween.t >= 1) viewTween = null;
}

function toggleWalk() {
  if (renderer.xr.isPresenting) return;
  viewTween = null;
  if (desktopWalk.active) desktopWalk.disable();
  else desktopWalk.enable();
  overlay.setWalk(desktopWalk.active);
}

/** Room-scale-safe instant VR relocation (zero forced camera tween). */
function relocateVRTo(destX, destZ, lookX, lookZ) {
  velocity.set(0, 0, 0);
  turnRate = 0;
  renderer.xr.getCamera().getWorldPosition(headWorld);
  const headYaw = new THREE.Euler().setFromQuaternion(
    renderer.xr.getCamera().getWorldQuaternion(new THREE.Quaternion()),
    'YXZ'
  ).y;
  const desiredYaw = Math.atan2(-(lookX - destX), -(lookZ - destZ));
  const turn = desiredYaw - headYaw;
  rig.position.sub(headWorld).applyAxisAngle(UP, turn).add(headWorld);
  rig.rotateY(turn);
  renderer.xr.getCamera().getWorldPosition(headWorld);
  rig.position.x += destX - headWorld.x;
  rig.position.z += destZ - headWorld.z;
  rig.position.y = groundAt(destX, destZ);
}

function resetVR() {
  relocateVRTo(SPAWN.x, SPAWN.z, SPAWN_LOOK_AT.x, SPAWN_LOOK_AT.z);
}

function goToP101({ openWorkspace = true, mode } = {}) {
  if (openWorkspace && !twinStore.getState().activeAssetId) {
    twinStore.selectAsset('P-101');
  } else if (openWorkspace && !twinStore.getState().workspaceOpen) {
    twinStore.toggleWorkspace('P-101');
  }
  const activeMode = mode ?? twinStore.getState().mode;
  if (renderer.xr.isPresenting) {
    relocateVRTo(P101_WALK_STAND.x, P101_WALK_STAND.z, P101_LOOK_TARGET.x, P101_LOOK_TARGET.z);
    vrSpatialPanel?.syncVisibility();
  } else if (desktopWalk.active) {
    desktopWalk.enable({
      x: P101_WALK_STAND.x,
      z: P101_WALK_STAND.z,
      lookAt: new THREE.Vector3(P101_LOOK_TARGET.x, groundAt(P101_LOOK_TARGET.x, P101_LOOK_TARGET.z) + 1.0, P101_LOOK_TARGET.z),
    });
  } else {
    setView(activeMode === 'exploded' ? 'p101_exploded' : 'p101', { animate: true });
  }
}

function resetView() {
  if (renderer.xr.isPresenting) {
    resetVR();
  } else if (desktopWalk.active) {
    desktopWalk.enable({ x: SPAWN.x, z: SPAWN.z, lookAt: SPAWN_LOOK_AT });
  } else {
    setView('default', { animate: true });
  }
}

const workspace = createInspectionWorkspace({
  catalog,
  store: twinStore,
  onFocusEquipment: (mode) => goToP101({ openWorkspace: true, mode }),
  telemetry: telemetryUi,
  monitoring: conditionEngine,
  assessment, assessmentStorage, startAlertAssessment, onMarkerFilter: id => annotationMarkers?.setFilter(id),
  planning, planningStorage,
  onOpenAssessment: id => void openAssessment(id),
  onCreatePreJobPlan: createPlanningFromAssessment,
  onPreviewPlanningReport: previewPlanningReport,
  onStartAssessmentFromEquipment: async () => {
    await openAssessment();
    workspace.assessmentPane.createManual();
  },
  onCaptureEvidence: id => assessment.captureAdditionalEvidence(id, buildEvidenceFromLive()),
  onLocateAlert: (alert) => {
    if (!twinStore.getState().workspaceOpen) twinStore.toggleWorkspace('P-101');
    spatialMarkers?.setHighlightedAlert(alert.id);
    if (alert.sensorIds[0] && catalog.getSensorById(alert.sensorIds[0])) {
      twinStore.selectSensor(alert.sensorIds[0]);
      twinStore.setShowSensorLocations(true);
    } else if (alert.componentIds[0]) {
      twinStore.selectComponent(alert.componentIds[0]);
    }
    goToP101({ openWorkspace: true });
  },
  onTabChange: (tab) =>
    overlay?.syncTwinState(
      twinStore.getState(),
      twinStore.getState().workspaceOpen && tab === 'telemetry',
      twinStore.getState().workspaceOpen && tab === 'alerts',
      twinStore.getState().workspaceOpen && tab === 'assessment',
      twinStore.getState().workspaceOpen && tab === 'planning'
    ),
});

function assessmentError(error) {
  workspace.assessmentPane?.showError(error);
  vrSpatialPanel?.showAssessmentError(error);
}
async function openAssessment(id = null) {
  if (!twinStore.getState().workspaceOpen) twinStore.toggleWorkspace('P-101');
  workspace.setTab('assessment');
  if (id) {
    try {
      const currentId = assessment.store.getState().activeAssessmentId;
      if (currentId && currentId !== id) await assessment.flushDraft(currentId);
      await assessment.open(id);
    } catch (error) { assessmentError(error); }
  }
  vrSpatialPanel?.setPage(assessment.store.getState().activeAssessmentId ? 'assessment' : 'assessment_list');
  vrSpatialPanel?.syncVisibility();
}
function planningError(error) {
  workspace.planningPane?.showError(error);
  vrSpatialPanel?.showPlanningError(error);
}
async function openPlanning(id = null) {
  if (!twinStore.getState().workspaceOpen) twinStore.toggleWorkspace('P-101');
  workspace.setTab('planning');
  if (id) {
    try { await planning.open(id); } catch (error) { planningError(error); }
  }
  vrSpatialPanel?.setPage(planning.store.getState().activePlanId ? 'planning' : 'planning_list');
  vrSpatialPanel?.syncVisibility();
}
async function createPlanningFromAssessment(assessmentId) {
  try {
    const source = await assessment.get(assessmentId);
    if (!source) throw new Error(`Assessment not found: ${assessmentId}`);
    const existing = (await planning.list({ sourceAssessmentId: assessmentId }))
      .find(item => item.status !== 'ARCHIVED');
    if (existing) await planning.resume(existing.id);
    else await planning.createFromAssessment(source);
    await openPlanning();
  } catch (error) {
    planningError(error);
    throw error;
  }
}

function capturePlanEvidenceAttachment(plan, sourceAssessment) {
  try {
    renderer.render(scene, camera);
    const dataUrl = canvasToBoundedDataUrl(renderer.domElement, {
      maxWidth: 1280, maxHeight: 720, quality: 0.72, mediaType: 'image/jpeg', maxBytes: 450_000,
    });
    const mode = twinStore.getState().equipment?.mode ?? 'assembled';
    const metadata = createEvidenceImageMetadata({
      captureId: `CAP-${Date.now()}`,
      assetId: plan.assetId,
      componentId: twinStore.getState().selectedComponentId ?? undefined,
      assessmentId: sourceAssessment.id,
      assessmentReference: sourceAssessment.reference,
      planId: plan.id,
      planReference: plan.reference,
      capturedAtMs: Date.now(),
      inspectionMode: 'desktop',
      caption: `Virtual ${mode} view of ${plan.equipmentTag} for pre-job report evidence.`,
      simulationId: sourceAssessment.evidenceSnapshots[0]?.simulation?.scenarioId ?? null,
    });
    return createEvidenceImageAttachment(dataUrl, metadata, {
      name: `${plan.equipmentTag}_${mode}_evidence.jpg`,
      kind: 'evidence',
      sectionKey: 'evidence_attachments',
      maxBytes: 450_000,
    });
  } catch (error) {
    console.warn('[EcoOil] Evidence image capture skipped:', error);
    return null;
  }
}

async function previewPlanningReport(plan) {
  const source = await assessment.get(plan.sourceAssessmentId);
  if (!source) throw new Error('Source assessment is required to generate a report snapshot.');
  const attachment = capturePlanEvidenceAttachment(plan, source);
  const existing = (await reportRepository.listByPlan(plan.id))[0];
  const snapshot = buildReportSnapshot({
    plan,
    assessment: source,
    attachments: attachment ? [attachment] : [],
    reportRevision: existing ? existing.revision + 1 : 1,
    reportId: existing?.id,
  });
  const saved = existing
    ? await reportRepository.saveRevision(existing.id, snapshot, 'Regenerated from current plan revision')
    : await reportRepository.saveSnapshot(snapshot, 'Initial report snapshot');
  const html = buildReportHtml(saved.snapshot);
  const preview = window.open('', `ecooil-report-${saved.snapshot.reportReference}`);
  if (preview) {
    preview.document.open();
    preview.document.write(html);
    preview.document.close();
  }
  const filename = await downloadReportPdf(saved.snapshot);
  workspace.planningPane?.showError(
    `Report ${saved.snapshot.reportReference} R${String(saved.snapshot.reportRevision).padStart(2, '0')} previewed · PDF ${filename}`,
  );
}
let placing = false;
async function placeAnnotation(componentId, worldHit) {
  const session = assessment.store.getState();
  const frame = twinRig?.getVisibleComponentNode(componentId);
  if (placing || !frame || !session.activeAssessmentId || session.mode !== 'place_annotation') return;
  placing = true;
  try {
    const component = catalog.getComponentById(componentId);
    const doc = await assessment.addAnnotation(session.activeAssessmentId, {
      anchor: { componentId, localPosition: worldToLocal(worldHit, frame.matrixWorld.elements) },
      title: component?.name ?? componentId, text: '', category: 'general', priority: 'NOT_ASSIGNED',
      sensorId: null, inspectionPointId: session.selectedInspectionPointId,
    });
    if (assessment.store.getState().activeAssessmentId === doc.id) {
      assessment.store.setMode('review');
      assessment.store.selectAnnotation(doc.annotations.at(-1).id);
    }
  } catch (error) { assessmentError(error); }
  finally { placing = false; }
}
function flushAssessment() {
  const id = assessment.store.getState().activeAssessmentId;
  if (id) assessment.flushDraft(id)?.catch(assessmentError);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) flushAssessment(); });
window.addEventListener('pagehide', event => {
  flushAssessment();
  if (!event.persisted) {
    unsubscribeRecord(); unsubscribeSession(); annotationMarkers?.dispose(); vrSpatialPanel?.dispose(); twinPicker?.dispose(); workspace.dispose();
  }
});

/** Open the P-101 workspace on the Telemetry tab (desktop) / Telemetry page (VR); toggles closed if already there. */
function openTelemetry() {
  const st = twinStore.getState();
  const onTelemetry = renderer.xr.isPresenting ? vrSpatialPanel?.getPage() === 'telemetry' : workspace.getTab() === 'telemetry';
  if (st.workspaceOpen && onTelemetry) {
    twinStore.closeInspection();
    return;
  }
  if (!st.workspaceOpen) twinStore.toggleWorkspace('P-101');
  workspace.setTab('telemetry');
  vrSpatialPanel?.setPage('telemetry');
  vrSpatialPanel?.syncVisibility();
}

/** Open the P-101 Alert Center (desktop) / Alerts page (VR). */
function openAlerts() {
  const st = twinStore.getState();
  const onAlerts = renderer.xr.isPresenting ? vrSpatialPanel?.getPage() === 'alerts' : workspace.getTab() === 'alerts';
  if (st.workspaceOpen && onAlerts) {
    twinStore.closeInspection();
    return;
  }
  if (!st.workspaceOpen) twinStore.toggleWorkspace('P-101');
  workspace.setTab('alerts');
  vrSpatialPanel?.setPage('alerts');
  vrSpatialPanel?.syncVisibility();
}

function updateTelemetryDiagnostics() {
  const clock = telemetryRuntime.control.getClockState();
  const sc = telemetryRuntime.control.getScenario();
  const snaps = telemetryService.getSnapshots();
  const avail = snaps.filter((s) => s.availability === 'available').length;
  const d = telemetryService.getDiagnostics();
  const hist = Object.values(d.historySamples);
  diagnostics.info.extra.telemetry = `SIMULATED ${sc.code} ${clock.playing ? '▶' : '❚❚'}${clock.speed}× · ${avail}/${snaps.length} avail · hist ${Math.max(0, ...hist)}/${d.historyCapacityPerSensor} · subs ${d.stateListeners} · recompute ${d.lastRecomputeCostMs} ms`;
  const cd = conditionEngine.getDiagnostics();
  const asset = conditionEngine.getState().asset;
  const ad = conditionEngine.alerts.getDiagnostics();
  diagnostics.info.extra.monitoring = `${cd.configVersion} · ${asset?.overallSeverity ?? '—'} · open ${ad.openAlerts} (unack ${asset?.unacknowledgedAlertCount ?? 0}) · cycle ${cd.lastCycleCostMs} ms · samples ${cd.samplesProcessed}`;
  const session = assessment.store.getState();
  diagnostics.info.extra.assessment = `${assessmentStorage.backend} · ${activeAssessment?.reference ?? 'no record'} · ${session.mode} · ${session.saveStatus}`;
  overlay?.setAlertCount?.(asset?.unacknowledgedAlertCount ?? 0);
}
setInterval(updateTelemetryDiagnostics, 1000);

const overlay = createOverlay({
  renderer,
  months,
  onPrevMonth: () => setMonth(current - 1),
  onNextMonth: () => setMonth(current + 1),
  onLocateP101: () => goToP101({ openWorkspace: true }),
  onToggleInspect: () => {
    const nextOpen = !twinStore.getState().workspaceOpen;
    twinStore.toggleWorkspace('P-101');
    if (nextOpen && !renderer.xr.isPresenting) {
      const dist = camera.position.distanceTo(new THREE.Vector3(64, camera.position.y, -94.3));
      if (dist > 18) goToP101({ openWorkspace: true });
    }
    vrSpatialPanel?.syncVisibility();
  },
  onToggleExplode: () => {
    if (twinStore.getState().mode === 'exploded') {
      twinStore.setMode('assembled');
      if (!renderer.xr.isPresenting && !desktopWalk.active) setView('p101', { animate: true });
    } else {
      if (!twinStore.getState().activeAssetId) twinStore.selectAsset('P-101');
      twinStore.setMode('exploded');
      if (!renderer.xr.isPresenting && !desktopWalk.active) setView('p101_exploded', { animate: true });
    }
    vrSpatialPanel?.syncVisibility();
  },
  onToggleSensors: () => {
    if (!twinStore.getState().activeAssetId) twinStore.selectAsset('P-101');
    twinStore.toggleSensorLocations();
    vrSpatialPanel?.syncVisibility();
  },
  onOpenTelemetry: () => {
    const wasOpen = twinStore.getState().workspaceOpen;
    openTelemetry();
    if (!wasOpen && !renderer.xr.isPresenting) {
      const dist = camera.position.distanceTo(new THREE.Vector3(64, camera.position.y, -94.3));
      if (dist > 18) goToP101({ openWorkspace: true });
    }
  },
  onOpenAlerts: () => {
    const wasOpen = twinStore.getState().workspaceOpen;
    openAlerts();
    if (!wasOpen && !renderer.xr.isPresenting) {
      const dist = camera.position.distanceTo(new THREE.Vector3(64, camera.position.y, -94.3));
      if (dist > 18) goToP101({ openWorkspace: true });
    }
  },
  onOpenAssessment: () => void openAssessment(),
  onOpenPlanning: () => void openPlanning(),
  onReset: resetView,
  onToggleWalk: toggleWalk,
  onToggleStats: () => {
    diagnostics.setVisible(!diagnostics.visible);
    return diagnostics.visible;
  },
  statsVisible: diagnostics.visible,
});

twinStore.subscribe((st) => {
  const tab = workspace.getTab();
  overlay.syncTwinState(st, st.workspaceOpen && tab === 'telemetry', st.workspaceOpen && tab === 'alerts',
    st.workspaceOpen && tab === 'assessment', st.workspaceOpen && tab === 'planning');
  if (!st.workspaceOpen && assessment.store.getState().mode === 'place_annotation') assessment.store.setMode('review');
  diagnostics.info.extra.twin = `P-101 mode=${st.mode} explode=${Math.round(st.explodeFactor * 100)}% internals=${st.internalsLoadState}`;
});

function setMonth(i) {
  current = (i + months.length) % months.length;
  drawPanel();
  overlay.setMonth(current);
  sun.invalidate();
  flare?.setSize(0.15 + 0.85 * ((months[current].total - minTotal) / (maxTotal - minTotal)));
}
setMonth(0);
// The register and stored evidence are usable even while the 3D kit is still loading.
if (assessmentLink) void openAssessment(params.get('assessment'));
if (planningLink) void openPlanning(params.get('plan'));

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (e.key === 'ArrowRight') setMonth(current + 1);
  if (e.key === 'ArrowLeft') setMonth(current - 1);
  if (e.key === 'p' || e.key === 'P') goToP101({ openWorkspace: true });
  if (e.key === 'i' || e.key === 'I') twinStore.toggleWorkspace('P-101');
  if (e.key === 'e' || e.key === 'E') {
    if (twinStore.getState().mode === 'exploded') twinStore.setMode('assembled');
    else {
      twinStore.selectAsset('P-101');
      twinStore.setMode('exploded');
      if (!renderer.xr.isPresenting && !desktopWalk.active) setView('p101_exploded', { animate: true });
    }
  }
  if (e.key === 's' || e.key === 'S') {
    if (!desktopWalk.active) twinStore.toggleSensorLocations();
  }
  if (e.key === 'r' || e.key === 'R') resetView();
  if ((e.key === 't' || e.key === 'T') && !desktopWalk.active) openTelemetry();
  if ((e.key === 'a' || e.key === 'A') && !desktopWalk.active) openAlerts();
  if (e.key.toLowerCase() === 'v' && !e.metaKey && !e.ctrlKey) void openAssessment();
  if (e.key === 'f' || e.key === 'F') toggleWalk();
  if (e.key === '`') {
    diagnostics.setVisible(!diagnostics.visible);
    overlay.setStats(diagnostics.visible);
  }
  if (e.key === 'Escape') {
    if (desktopWalk.active) toggleWalk();
    else if (twinStore.getState().workspaceOpen) twinStore.closeInspection();
  }
});

// ------------------------------------------------------------------ locomotion
const MOVE_SPEED = 2.5; // m/s, comfortable walking pace
const BOOST_SPEED = 5; // m/s while the left stick is pressed in (user-held only)
const TURN_SPEED = Math.PI / 2; // rad/s at full stick
const SNAP_ANGLE = Math.PI / 6; // 30° per flick in snap-turn mode
const SNAP_THRESHOLD = 0.7;
const SMOOTHING = 8; // higher = snappier response
const DEADZONE = 0.15;
let snapTurn = params.get('turn') === 'snap';
let snapArmed = true;
let lastRightStickClick = false;
let lastB = false;
const velocity = new THREE.Vector3();
const targetVelocity = new THREE.Vector3();
let turnRate = 0;
const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const headWorld = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function spawnYaw() {
  return Math.atan2(-(SPAWN_LOOK_AT.x - SPAWN.x), -(SPAWN_LOOK_AT.z - SPAWN.z));
}

renderer.xr.addEventListener('sessionstart', () => {
  if (desktopWalk.active) {
    desktopWalk.disable();
    overlay.setWalk(false);
  }
  viewTween = null;
  velocity.set(0, 0, 0);
  turnRate = 0;
  if (requestedAsset === 'P-101' || assessmentLink || planningLink) {
    rig.position.set(P101_WALK_STAND.x, groundAt(P101_WALK_STAND.x, P101_WALK_STAND.z), P101_WALK_STAND.z);
    rig.rotation.set(0, Math.atan2(-(P101_LOOK_TARGET.x - P101_WALK_STAND.x), -(P101_LOOK_TARGET.z - P101_WALK_STAND.z)), 0);
  } else {
    rig.position.copy(SPAWN).setY(groundAt(SPAWN.x, SPAWN.z));
    rig.rotation.set(0, spawnYaw(), 0);
  }
  vrSpatialPanel?.syncVisibility();
  sun.setExtent(PROFILES.vr.shadowExtent);
  quality.reset();
});
renderer.xr.addEventListener('sessionend', () => {
  rig.position.set(0, 0, 0);
  rig.rotation.set(0, 0, 0);
  vrSpatialPanel?.syncVisibility();
  camera.position.copy(DESKTOP_CAMERA);
  orbit.target.copy(viewTarget(startView));
  orbit.update();
  sun.invalidate();
  quality.reset();
});

function stickAxes(source) {
  const axes = source.gamepad?.axes ?? [];
  return axes.length >= 4 ? [axes[2], axes[3]] : [axes[0] ?? 0, axes[1] ?? 0];
}

function applyDeadzone(v) {
  const a = Math.abs(v);
  return a < DEADZONE ? 0 : Math.sign(v) * ((a - DEADZONE) / (1 - DEADZONE));
}

function resolveBlockers() {
  renderer.xr.getCamera().getWorldPosition(headWorld);
  const push = walk.resolve(headWorld.x, headWorld.z);
  if (!push) return;
  rig.position.x += push.x;
  rig.position.z += push.z;
  const len = Math.hypot(push.x, push.z);
  if (len > 1e-5) {
    const nx = push.x / len;
    const nz = push.z / len;
    const into = velocity.x * nx + velocity.z * nz;
    if (into < 0) {
      velocity.x -= into * nx;
      velocity.z -= into * nz;
    }
  }
}

function updateLocomotion(dt) {
  const session = renderer.xr.getSession();
  if (!session) return;

  targetVelocity.set(0, 0, 0);
  let targetTurn = 0;
  let snapStep = 0;

  for (const source of session.inputSources) {
    if (!source.gamepad) continue;
    const [rawX, rawY] = stickAxes(source);
    const x = applyDeadzone(rawX);
    const y = applyDeadzone(rawY);

    if (source.handedness === 'left') {
      const speed = source.gamepad.buttons[3]?.pressed ? BOOST_SPEED : MOVE_SPEED;
      renderer.xr.getCamera().getWorldDirection(forward);
      forward.y = 0;
      forward.normalize();
      right.crossVectors(forward, UP).normalize();
      targetVelocity.addScaledVector(forward, -y * speed);
      targetVelocity.addScaledVector(right, x * speed);
    } else if (source.handedness === 'right') {
      const click = !!source.gamepad.buttons[3]?.pressed;
      if (click && !lastRightStickClick) {
        snapTurn = !snapTurn;
        turnRate = 0;
      }
      lastRightStickClick = click;
      // B: back to the entrance (user-initiated, instant; no camera animation in the headset)
      const b = !!source.gamepad.buttons[5]?.pressed;
      if (b && !lastB) resetVR();
      lastB = b;
      if (snapTurn) {
        if (snapArmed && Math.abs(rawX) > SNAP_THRESHOLD) {
          snapStep = -Math.sign(rawX) * SNAP_ANGLE;
          snapArmed = false;
        } else if (Math.abs(rawX) < 0.3) {
          snapArmed = true;
        }
      } else {
        targetTurn = -x * TURN_SPEED;
      }
    }
  }

  const k = 1 - Math.exp(-SMOOTHING * dt);
  velocity.lerp(targetVelocity, k);
  turnRate += (targetTurn - turnRate) * k;

  rig.position.addScaledVector(velocity, dt);
  const dx = rig.position.x - WALK_CENTER.x;
  const dz = rig.position.z - WALK_CENTER.y;
  const r = Math.hypot(dx, dz);
  if (r > WALK_RADIUS) {
    rig.position.x = WALK_CENTER.x + (dx * WALK_RADIUS) / r;
    rig.position.z = WALK_CENTER.y + (dz * WALK_RADIUS) / r;
  }

  const angle = snapTurn ? snapStep : turnRate * dt;
  if (Math.abs(angle) > 1e-6) {
    renderer.xr.getCamera().getWorldPosition(headWorld);
    headWorld.y = rig.position.y;
    rig.position.sub(headWorld).applyAxisAngle(UP, angle).add(headWorld);
    rig.rotateY(angle);
  }

  resolveBlockers();

  renderer.xr.getCamera().getWorldPosition(headWorld);
  const groundY = groundAt(headWorld.x, headWorld.z);
  rig.position.y += (groundY - rig.position.y) * (1 - Math.exp(-10 * dt));
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ------------------------------------------------------------------ profiling
let passFrame = 0;
let shadowAge = 0;
const SHADOW_PUMPJACK_FRAMES = 2;
const SHADOW_WINDSOCK_FRAMES = 6;
const passes = { main: { calls: 0, tris: 0 }, total: { calls: 0, tris: 0 }, refreshes: 0, rate: 1 };

function profileScene() {
  const rows = new Map();
  for (const top of scene.children) {
    const row = { group: top.name || top.type, meshes: 0, tris: 0, shadowTris: 0 };
    top.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      const g = o.geometry;
      const tris = ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1);
      row.meshes++;
      row.tris += tris;
      if (o.castShadow) row.shadowTris += tris;
    });
    if (row.meshes) rows.set(row.group, row);
  }
  const out = [...rows.values()].sort((a, b) => b.tris - a.tris)
    .map((r) => ({ ...r, tris: Math.round(r.tris), shadowTris: Math.round(r.shadowTris) }));
  console.table(out);
  return { groups: out, lastFrame: passes };
}

function measurePasses() {
  const info = renderer.info.render;
  renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);
  const total = { calls: info.calls, tris: info.triangles };
  renderer.render(scene, camera);
  const main = { calls: info.calls, tris: info.triangles };
  const shadow = { calls: total.calls - main.calls, tris: total.tris - main.tris };
  const c = oilfield?.animatedCasters(sun.centre, sun.extent * 1.5);
  const rate = c?.pumpjacks ? 1 / SHADOW_PUMPJACK_FRAMES : c?.windsocks ? 1 / SHADOW_WINDSOCK_FRAMES : 0;
  return {
    main, shadow, refreshRate: +rate.toFixed(2), casters: c,
    avgPerFrame: { calls: Math.round(main.calls + shadow.calls * rate), tris: Math.round(main.tris + shadow.tris * rate) },
    everyFrame: total,
  };
}

// ------------------------------------------------------------------ frame loop
const viewer = new THREE.Vector3();
const viewDir = new THREE.Vector3();
renderer.setAnimationLoop((timestamp) => {
  const xrPresenting = renderer.xr.isPresenting;
  if (oilfieldSuspended && !xrPresenting) return;
  timer.update(timestamp);
  const dt = Math.min(timer.getDelta(), 0.1);
  const t = timer.getElapsed();
  updateWind(t);
  updateLocomotion(dt);
  const xr = xrPresenting;
  if (!xr) {
    updateViewTween(dt);
    if (desktopWalk.active) desktopWalk.update(dt);
    else orbit.update();
  }

  const eye = xr ? renderer.xr.getCamera() : camera;
  eye.getWorldPosition(viewer);
  eye.getWorldDirection(viewDir);
  viewDir.y = 0;
  viewDir.normalize();

  if (xr) {
    sun.follow(viewer, viewDir);
  } else if (desktopWalk.active) {
    sun.setExtent(profile.shadowExtent);
    sun.follow(viewer, viewDir);
  } else {
    const dist = camera.position.distanceTo(orbit.target);
    sun.setExtent(THREE.MathUtils.clamp(Math.round(dist * 0.9 / 5) * 5, profile.shadowExtent, 170));
    sun.follow(orbit.target, viewDir.set(0, 0, 0));
  }

  if (oilfield) {
    oilfield.pumpjacks.setLodDistance(profile.pumpjackLod * (quality.state.detailDistance / profile.detailDistance));
    oilfield.update(t, dt, sun.centre, sun.extent + 28, viewer);
  }
  twinRig?.update(dt);
  spatialMarkers?.update(viewer);
  if (annotationMarkers) {
    annotationMarkers.group.visible = twinStore.getState().workspaceOpen;
    annotationMarkers.update(viewer);
  }
  twinPicker?.update();
  flare?.update(dt);
  clouds.update(dt, viewer);
  quality.update(dt, viewer);
  ambience?.update();

  diagnostics.info.extra.quality = `level ${quality.state.level}  target ${quality.state.target} fps  detail ${Math.round(quality.state.detailDistance)} m`;
  diagnostics.info.extra.audio = ambience ? ambience.status : '-';
  if (oilfield) {
    const c = oilfield.pumpjacks.classes;
    diagnostics.info.extra.pumpjacks = `near ${c.near}  mid ${c.mid}  LOD ${c.far}  turn ${snapTurn ? 'snap 30°' : 'smooth'}`;
  }
  shadowAge++;
  const casters = oilfield?.animatedCasters(sun.centre, sun.extent * 1.5);
  const interval = casters?.pumpjacks ? SHADOW_PUMPJACK_FRAMES : casters?.windsocks ? SHADOW_WINDSOCK_FRAMES : Infinity;
  const refreshShadow = sun.takeDirty() || shadowAge >= interval;
  if (refreshShadow) {
    renderer.shadowMap.needsUpdate = true;
    shadowAge = 0;
  }
  diagnostics.update(dt);
  renderer.render(scene, camera);
  const r = renderer.info.render;
  if (refreshShadow) passes.total = { calls: r.calls, tris: r.triangles };
  else passes.main = { calls: r.calls, tris: r.triangles };
  passFrame++;
  passes.refreshes += refreshShadow ? 1 : 0;
  if (passFrame >= 120) {
    passes.rate = passes.refreshes / passFrame;
    passFrame = 0;
    passes.refreshes = 0;
    const sc = Math.max(0, passes.total.calls - passes.main.calls);
    const st = Math.max(0, passes.total.tris - passes.main.tris);
    diagnostics.info.extra.passes = `main ${passes.main.calls} calls ${(passes.main.tris / 1000).toFixed(0)}k  shadow ${sc} calls ${(st / 1000).toFixed(0)}k on ${Math.round(passes.rate * 100)}% of frames`;
  }
});
