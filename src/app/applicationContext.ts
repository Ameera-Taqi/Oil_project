/**
 * Shared EcoOil composition root for portal and virtual oilfield.
 * Guarantees a single telemetry clock, monitoring engine, and repository set.
 */
import { createStaticAssetCatalogProvider } from '../providers/catalog/p101';
import { createIllustrativeRangeProvider } from '../providers/catalog/p101ReferenceRanges';
import { createSimulationTelemetryProvider } from '../providers/simulation/simulationTelemetryProvider';
import { DEFAULT_SIMULATION_CONFIG } from '../providers/simulation/simulationConfig';
import { findScenario } from '../providers/simulation/scenarios';
import { DEMO_P101_V1 } from '../config/monitoring/index';
import { createConditionMonitoringEngine } from '../services/conditionMonitoringEngine';
import { createIndexedDbAssessmentRepository } from '../providers/assessment/indexedDbAssessmentRepository';
import { createMemoryAssessmentRepository } from '../providers/assessment/assessmentRepository';
import { createAssessmentService } from '../services/assessmentService';
import { createMemoryPlanningRepository } from '../providers/planning/planningRepository';
import { createIndexedDbPlanningRepository } from '../providers/planning/indexedDbPlanningRepository';
import { createPreJobPlanningService } from '../services/preJobPlanningService';
import { createMemoryReportRepository } from '../providers/planning/reportRepository';
import { createTwinStore } from '../services/twinStore';
import { DEFAULT_TELEMETRY_SERVICE_CONFIG } from '../services/telemetryConfig';
import { createTelemetryService, withFreshnessTimeouts } from '../services/telemetryService';
import { buildAssessmentSensorSnapshot } from '../services/assessmentEvidence';
import { TOOLS_CATALOG } from '../config/maintenance/toolsCatalog';
import { SPARE_PARTS_CATALOG } from '../config/maintenance/sparePartsCatalog';
import type { Alert } from '../domain/alerts';
import type { PlanningRepository } from '../domain/preJobPlan';
import type { AssessmentStorageStatus } from '../domain/assessment';

export type ApplicationContext = Awaited<ReturnType<typeof createApplicationContext>>;

let singleton: Promise<ApplicationContext> | null = null;

export function getApplicationContext(search = typeof location !== 'undefined' ? location.search : ''): Promise<ApplicationContext> {
  if (!singleton) singleton = createApplicationContext(search);
  return singleton;
}

/** Test helper — never call from production UI. */
export function resetApplicationContextForTests(): void {
  singleton = null;
}

async function createApplicationContext(search: string) {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const catalog = createStaticAssetCatalogProvider();
  const twinStore = createTwinStore(catalog);

  let assessmentRepository: ReturnType<typeof createIndexedDbAssessmentRepository> | ReturnType<typeof createMemoryAssessmentRepository> =
    createIndexedDbAssessmentRepository();
  let assessmentStorage: AssessmentStorageStatus = await assessmentRepository.init();
  if (!assessmentStorage.available) {
    const reason = assessmentStorage.message;
    assessmentRepository = createMemoryAssessmentRepository();
    assessmentStorage = {
      ...await assessmentRepository.init(),
      message: `WARNING: IndexedDB unavailable — session memory only (lost on close/reload). Export a JSON backup. ${reason}`,
    };
  }
  const assessment = createAssessmentService({ repository: assessmentRepository, catalog });

  let planningRepository: PlanningRepository = createIndexedDbPlanningRepository();
  let planningStorage: AssessmentStorageStatus = await (planningRepository as ReturnType<typeof createIndexedDbPlanningRepository>).init();
  if (!planningStorage.available) {
    const reason = planningStorage.message;
    planningRepository = createMemoryPlanningRepository();
    planningStorage = {
      backend: 'memory', available: true, persistent: false,
      message: `WARNING: Planning persistence unavailable — session memory only (lost on close/reload). ${reason}`,
    };
  }
  const planning = createPreJobPlanningService({ repository: planningRepository });
  const reports = createMemoryReportRepository();

  const scenarioParam = params.get('scenario');
  const requestedScenario = scenarioParam ? findScenario(scenarioParam) : null;
  const telemetryRuntime = createSimulationTelemetryProvider({
    catalog,
    scenarioId: requestedScenario?.id,
    speed: params.get('speed') === '5' ? 5 : 1,
    playing: params.get('paused') !== '1',
  });
  const telemetry = createTelemetryService({
    provider: telemetryRuntime.provider,
    catalog,
    ranges: createIllustrativeRangeProvider(),
    config: withFreshnessTimeouts(DEFAULT_TELEMETRY_SERVICE_CONFIG, DEFAULT_SIMULATION_CONFIG.sensors),
  });
  telemetry.start();
  const monitoring = createConditionMonitoringEngine({
    telemetry,
    catalog,
    config: DEMO_P101_V1,
  });

  function buildEvidenceFromLive(alert: Alert | null = null) {
    const state = telemetry.getState();
    if (!state.source) throw new Error('Telemetry is not available for evidence capture.');
    const config = monitoring.getConfiguration() ?? DEMO_P101_V1;
    const snapshots = telemetry.getSnapshots();
    const limitations = ['Simulated readings and illustrative limits do not establish physical equipment condition.'];
    if (alert && (alert.configVersion !== config.version.version || alert.runKey !== monitoring.getDiagnostics().runKey)) {
      limitations.push('Current sensor capture is from a different run or rule configuration than the referenced alert.');
    }
    if (snapshots.some(s => s.availability !== 'available')) limitations.push('Unavailable readings are gaps, not current values.');
    return {
      assetId: telemetry.assetId,
      providerTimeMs: state.referenceTimeMs!,
      capturedAtMs: Date.now(),
      configVersion: config.version.version,
      dataSource: state.source,
      simulation: snapshots.find(s => s.latest?.simulation)?.latest?.simulation ?? null,
      sensors: snapshots.map(snapshot => {
        const definition = catalog.getSensorById(snapshot.sensorId);
        if (!definition) throw new Error(`Missing sensor definition for ${snapshot.sensorId}`);
        return buildAssessmentSensorSnapshot({
          snapshot,
          definition,
          history: telemetry.getHistory(snapshot.sensorId),
          thresholdBands: monitoring.getThresholdRule(snapshot.sensorId)?.bands ?? [],
          thresholdText: monitoring.getState().sensors.get(snapshot.sensorId)?.thresholdText ?? null,
        });
      }),
      inspectionAreas: config.inspectionAreas.filter(area => alert?.inspectionAreaIds.includes(area.id)),
      limitations,
    };
  }

  async function startAlertAssessment(alert: Alert, forceNew = false) {
    const input = { alert, evidence: buildEvidenceFromLive(alert) };
    return forceNew
      ? { kind: 'created' as const, assessment: await assessment.createFromAlertForceNew(input) }
      : assessment.createFromAlert(input);
  }

  const disposePagehide = () => {
    monitoring.dispose();
    telemetry.dispose();
    telemetryRuntime.provider.dispose();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', disposePagehide, { once: true });
  }

  return {
    catalog,
    twinStore,
    assessment,
    assessmentStorage,
    assessmentRepository,
    planning,
    planningStorage,
    planningRepository,
    reports,
    telemetry,
    telemetryControl: telemetryRuntime.control,
    telemetryRuntime,
    monitoring,
    toolsCatalog: TOOLS_CATALOG,
    sparePartsCatalog: SPARE_PARTS_CATALOG,
    monitoringConfig: DEMO_P101_V1,
    buildEvidenceFromLive,
    startAlertAssessment,
    createdAtMs: Date.now(),
  };
}
