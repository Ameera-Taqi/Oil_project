import type { Alert, AlertDataSource } from '../domain/alerts';
import {
  captureAssessmentHistory, type AssessmentAlertReference, type AssessmentEvidenceSnapshot,
  type AssessmentSensorSnapshot,
} from '../domain/assessment';
import type { PotentialInspectionArea } from '../domain/condition';
import type { ThresholdBand } from '../domain/monitoringRules';
import type { SensorDefinition, SensorSample, SimulationProvenance, TelemetrySnapshot } from '../domain/telemetry';

// A telemetry DataSource also has a display label; the persisted alert source is deliberately smaller.
const alertSource = ({ providerId, kind, isSimulated }: AlertDataSource): AlertDataSource =>
  ({ providerId, kind, isSimulated });

export function buildAssessmentAlertReference(alert: Alert): AssessmentAlertReference {
  const { id: alertId, assetId, title, ruleId, category, severity, state, firstDetectedMs, activatedMs,
    configVersion, runKey, dataSource, sensorIds, componentIds, inspectionAreaIds, thresholdText,
    persistenceMs, recoveryMs, evidenceAvailable, triggerEvidence, latestEvidence } = alert;
  return structuredClone({ alertId, assetId, title, ruleId, category, severity, state, firstDetectedMs,
    activatedMs, configVersion, runKey, dataSource: alertSource(dataSource), sensorIds, componentIds,
    inspectionAreaIds, thresholdText, persistenceMs, recoveryMs, evidenceAvailable, triggerEvidence, latestEvidence });
}

export interface SensorCaptureInput {
  readonly snapshot: TelemetrySnapshot;
  readonly definition: Pick<SensorDefinition, 'id' | 'assetId' | 'componentId' | 'label' | 'unit'>;
  readonly history: ReadonlyArray<SensorSample>;
  readonly thresholdBands?: ReadonlyArray<ThresholdBand>;
  readonly thresholdText?: string | null;
}

export function buildAssessmentSensorSnapshot({
  snapshot, definition, history, thresholdBands = [], thresholdText = null,
}: SensorCaptureInput): AssessmentSensorSnapshot {
  if (definition.id !== snapshot.sensorId || definition.assetId !== snapshot.assetId || definition.unit !== snapshot.unit) {
    throw new Error('Sensor definition does not match the captured telemetry.');
  }
  const { sensorId, unit, availability, latest, lastValid, trend } = snapshot;
  return structuredClone({
    sensorId, componentId: definition.componentId, label: definition.label, unit, availability,
    value: availability === 'available' ? snapshot.currentValue : null,
    readingTimestampMs: latest?.sourceTimestampMs ?? null,
    lastValidValue: lastValid?.value ?? null, lastValidTimestampMs: lastValid?.sourceTimestampMs ?? null,
    source: latest?.source ?? null, thresholdText, thresholdBands, trend,
    history: captureAssessmentHistory(history, snapshot.evaluatedAtMs),
  });
}

/** Callers supply provider time and provenance explicitly; neither is inferred from wall time. */
export interface AssessmentEvidenceInput {
  readonly assetId: string;
  readonly providerTimeMs: number;
  readonly configVersion: string;
  readonly dataSource: AlertDataSource;
  readonly simulation?: SimulationProvenance | null;
  readonly alerts?: ReadonlyArray<Alert>;
  /** May already be detached by the time the assessment editor receives the capture. */
  readonly alertRefs?: ReadonlyArray<AssessmentAlertReference>;
  readonly capturedAtMs?: number;
  readonly sensors?: ReadonlyArray<AssessmentSensorSnapshot>;
  readonly inspectionAreas?: ReadonlyArray<PotentialInspectionArea>;
  readonly limitations?: ReadonlyArray<string>;
}

export function buildAssessmentEvidenceSnapshot(input: AssessmentEvidenceInput & {
  readonly assessmentId: string; readonly id: string; readonly capturedAtMs: number;
}): AssessmentEvidenceSnapshot {
  const { id, assessmentId, assetId, capturedAtMs, providerTimeMs, configVersion, dataSource,
    alerts = [], alertRefs = [], sensors = [], inspectionAreas = [], simulation = null, limitations = [] } = input;
  const refs = new Map<string, AssessmentAlertReference>();
  for (const ref of [...alertRefs, ...alerts.map(buildAssessmentAlertReference)]) {
    if (ref.assetId !== assetId) throw new Error('Alert belongs to another asset.');
    if (!refs.has(ref.alertId)) refs.set(ref.alertId, ref);
  }
  return structuredClone({ id, assessmentId, assetId, capturedAtMs, providerTimeMs, configVersion,
    dataSource: alertSource(dataSource), simulation, alertRefs: [...refs.values()],
    sensors, inspectionAreas, limitations });
}
