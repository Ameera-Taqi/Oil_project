/**
 * Validate untrusted version-1 JSON / structured-clone records before importing or
 * presenting them. Validate the entire aggregate, not just its schema version and ID.
 * The repository checks internal references; live catalog selection is a service concern.
 */
import {
  ASSESSMENT_HISTORY_MAX_POINTS, ASSESSMENT_HISTORY_WINDOW_MS, ASSESSMENT_SCHEMA_VERSION,
  MAX_ASSESSMENT_EVENTS, type AssessmentAlertReference, type AssessmentDocument, type AssessmentEvidenceSnapshot,
  type AssessmentSensorSnapshot, type MaintenanceAssessment,
} from '../../domain/assessment';
import type { InspectionObservation, InspectionPoint } from '../../domain/inspection';
import type { SpatialAnnotation } from '../../domain/annotations';
import type { RuleEvidence } from '../../domain/condition';
import type { TrendSummary } from '../../domain/telemetry';

type Test = (value: unknown) => boolean;
type Fields<T> = { readonly [K in keyof T]-?: Test };
function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
const text: Test = v => typeof v === 'string';
const id: Test = v => typeof v === 'string' && v.trim().length > 0;
const number: Test = v => typeof v === 'number' && Number.isFinite(v);
const duration: Test = v => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const count: Test = v => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const bool: Test = v => typeof v === 'boolean';
const nullable = (test: Test): Test => v => v === null || test(v);
const optional = (test: Test): Test => v => v === undefined || test(v);
const oneOf = (...values: ReadonlyArray<string | number>): Test => v => values.some(item => item === v);
const list = (test: Test, max = Infinity): Test => value => {
  if (!Array.isArray(value) || value.length > max) return false;
  for (const item of value) if (!test(item)) return false;
  return true;
};
const shape = (fields: Readonly<Record<string, Test>>): Test => value => object(value)
  && Object.keys(value).every(key => Object.hasOwn(fields, key))
  && Object.entries(fields).every(([key, test]) => test(Object.hasOwn(value, key) ? value[key] : undefined));

const priority = oneOf('LOW', 'MEDIUM', 'HIGH', 'URGENT', 'NOT_ASSIGNED');
const mechanical = oneOf('NORMAL', 'MONITOR', 'INSPECTION_REQUIRED', 'CRITICAL');
const severity: Test = v => mechanical(v) || v === 'CANNOT_EVALUATE';
const availability = oneOf('available', 'stale', 'disconnected', 'invalid', 'unknown');
const sourceFields = { providerId: id, kind: id, isSimulated: bool };
const ruleEvidence = shape({
  sensorId: id, unit: id, value: nullable(number), timestampMs: nullable(number), availability,
  sourceId: nullable(id), band: nullable(mechanical), thresholdText: nullable(text),
  ratePerMinute: optional(nullable(number)), windowMs: optional(duration), validSampleCount: optional(count),
} satisfies Fields<RuleEvidence>);
const alertRef = shape({
  alertId: id, assetId: id, title: text, ruleId: id, category: oneOf('mechanical', 'data_availability'),
  severity, state: oneOf('PENDING', 'ACTIVE', 'ACKNOWLEDGED', 'RESOLVED'),
  firstDetectedMs: number, activatedMs: nullable(number), configVersion: id, runKey: id, dataSource: shape(sourceFields),
  sensorIds: list(id), componentIds: list(id), inspectionAreaIds: list(id), thresholdText: nullable(text),
  persistenceMs: duration, recoveryMs: duration, evidenceAvailable: bool,
  triggerEvidence: list(ruleEvidence), latestEvidence: list(ruleEvidence),
} satisfies Fields<AssessmentAlertReference>);
const bound = shape({ value: number, inclusive: bool });
const trend = shape({
  sensorId: id, unit: id, windowMs: duration, direction: oneOf('rising', 'falling', 'stable', 'erratic', 'unknown'),
  reason: nullable(text), validSampleCount: count, expectedSampleCount: count, current: nullable(number),
  min: nullable(number), max: nullable(number), mean: nullable(number), ratePerMinute: nullable(number),
  lastValidSampleTimeMs: nullable(number),
} satisfies Fields<TrendSummary>);
const sample = shape({
  timestampMs: number, value: nullable(number), quality: oneOf('good', 'uncertain', 'bad', 'missing'),
  connection: oneOf('connected', 'disconnected', 'unknown'), sourceId: id,
});
const sensor = shape({
  sensorId: id, componentId: id, label: text, unit: id, availability, value: nullable(number),
  readingTimestampMs: nullable(number), lastValidValue: nullable(number), lastValidTimestampMs: nullable(number),
  source: nullable(shape({ ...sourceFields, kind: oneOf('simulation', 'iot_gateway', 'mqtt', 'opc_ua', 'scada',
    'historian', 'cmms', 'eam', 'rest', 'replay', 'fixture'), label: text })),
  thresholdText: nullable(text),
  thresholdBands: list(shape({ severity: mechanical, lower: optional(bound), upper: optional(bound) })),
  trend: nullable(trend),
  history: shape({ fromMs: number, toMs: number, sourcePointCount: count, points: list(sample, ASSESSMENT_HISTORY_MAX_POINTS) }),
} satisfies Fields<AssessmentSensorSnapshot>);
const snapshot = shape({
  id, assessmentId: id, assetId: id, capturedAtMs: number, providerTimeMs: number, dataSource: shape(sourceFields),
  simulation: nullable(shape({ scenarioId: id, seed: number, runId: count })), configVersion: id,
  alertRefs: list(alertRef), sensors: list(sensor),
  inspectionAreas: list(shape({ id, category: oneOf('vibration', 'temperature', 'hydraulic', 'telemetry'),
    label: text, componentIds: list(id), rationale: text })), limitations: list(text),
} satisfies Fields<AssessmentEvidenceSnapshot>);

const point = shape({
  id, assessmentId: id, assetId: id, componentIds: list(id), sensorId: nullable(id), alertId: nullable(id),
  inspectionAreaId: nullable(id), title: id, description: text, reason: text, source: oneOf('monitoring_rule', 'user'),
  priority, status: oneOf('SUGGESTED', 'ACCEPTED', 'REJECTED'), evidenceIds: list(id), fieldVerificationRequired: bool,
} satisfies Fields<InspectionPoint>);
const observationFields = {
  id, assessmentId: id, componentId: nullable(id), inspectionPointId: nullable(id), text: id,
  category: oneOf('observed_virtual', 'indicated_telemetry', 'suggested_by_rule', 'user_hypothesis',
    'requires_physical_verification', 'insufficient_information'),
  evidenceIds: list(id), createdAtMs: number, updatedAtMs: number,
} satisfies Fields<InspectionObservation>;
const vec = shape({ x: number, y: number, z: number });
const annotation = shape({
  id, assessmentId: id, assetId: id,
  anchor: shape({ componentId: id, localPosition: vec, localNormal: optional(nullable(vec)) }),
  sensorId: nullable(id), inspectionPointId: nullable(id), title: id, text, priority,
  category: oneOf('general', 'potential_inspection', 'measurement_verification', 'mechanical_concern',
    'accessibility', 'additional_info_required'), createdAtMs: number, updatedAtMs: number,
} satisfies Fields<SpatialAnnotation>);
const documentFields = {
  schemaVersion: oneOf(ASSESSMENT_SCHEMA_VERSION), id, reference: id, assetId: id, equipmentTag: id, equipmentName: id,
  title: text, purpose: text, assessorName: optional(text), createdAtMs: number, updatedAtMs: number,
  completedAtMs: nullable(number), status: oneOf('DRAFT', 'IN_PROGRESS', 'COMPLETED', 'ARCHIVED'), priority,
  revision: count, dataSource: nullable(shape(sourceFields)), alertRefs: list(alertRef), evidenceSnapshots: list(snapshot),
  components: list(shape({ componentId: id, state: oneOf('NOT_REVIEWED', 'VIRTUALLY_REVIEWED',
    'FIELD_INSPECTION_RECOMMENDED', 'INSUFFICIENT_INFORMATION', 'NOT_APPLICABLE') })),
  inspectionPoints: list(point), observations: list(shape(observationFields)), annotations: list(annotation),
  findings: list(shape({ ...observationFields, observationIds: list(id) })),
  generalNotes: text, unresolvedQuestions: list(text), dataLimitations: list(text),
  events: list(shape({ id, assessmentId: id, kind: oneOf('created', 'started', 'evidence_captured', 'completed',
    'reopened', 'archived'), atMs: number, message: text }), MAX_ASSESSMENT_EVENTS),
} satisfies Fields<AssessmentDocument>;
const recordShape = shape({ ...documentFields,
  revisions: list(shape({ revision: count, savedAtMs: number, reason: id, document: shape(documentFields) })),
} satisfies Fields<MaintenanceAssessment>);

function unique(values: ReadonlyArray<string>): Set<string> {
  const ids = new Set(values);
  if (ids.size !== values.length) throw new Error('Duplicate identifiers in assessment record.');
  return ids;
}

function validateDocument(doc: AssessmentDocument): void {
  if (doc.updatedAtMs < doc.createdAtMs || doc.revision < 1
    || (doc.completedAtMs !== null && (doc.completedAtMs < doc.createdAtMs || doc.completedAtMs > doc.updatedAtMs))
    || (doc.status === 'COMPLETED' && doc.completedAtMs === null)
    || (doc.completedAtMs !== null && (!doc.purpose.trim() || (doc.status !== 'COMPLETED' && doc.status !== 'ARCHIVED')))) {
    throw new Error('Inconsistent assessment status, purpose, revision or dates.');
  }
  const evidenceIds = unique(doc.evidenceSnapshots.map(e => e.id));
  const alertIds = unique(doc.alertRefs.map(a => a.alertId));
  const pointIds = unique(doc.inspectionPoints.map(p => p.id));
  const obsIds = unique(doc.observations.map(o => o.id));
  unique(doc.components.map(c => c.componentId));
  unique(doc.annotations.map(a => a.id));
  unique(doc.findings.map(f => f.id));
  unique(doc.events.map(e => e.id));
  if (doc.alertRefs.some(a => a.assetId !== doc.assetId) || doc.events.some(e => e.assessmentId !== doc.id)) {
    throw new Error('Assessment reference points to another assessment or asset.');
  }
  for (const evidence of doc.evidenceSnapshots) {
    if (evidence.assessmentId !== doc.id || evidence.assetId !== doc.assetId
      || evidence.alertRefs.some(ref => ref.assetId !== doc.assetId || !alertIds.has(ref.alertId))) {
      throw new Error('Evidence has a mismatched assessment, asset or alert.');
    }
    unique(evidence.sensors.map(s => s.sensorId));
    for (const s of evidence.sensors) {
      const { fromMs, toMs, points, sourcePointCount } = s.history;
      if (s.availability !== 'available' && s.value !== null) throw new Error('Unavailable sensor has a current value.');
      if (s.trend && (s.trend.sensorId !== s.sensorId || s.trend.unit !== s.unit)) throw new Error('Mismatched sensor trend.');
      if (fromMs > toMs || toMs - fromMs > ASSESSMENT_HISTORY_WINDOW_MS || points.length > sourcePointCount
        || points.some((p, i) => p.timestampMs < fromMs || p.timestampMs > toMs || (i > 0 && p.timestampMs < points[i - 1].timestampMs))) {
        throw new Error('Invalid bounded assessment history.');
      }
    }
  }
  for (const p of doc.inspectionPoints) {
    if (p.assessmentId !== doc.id || p.assetId !== doc.assetId || (p.alertId !== null && !alertIds.has(p.alertId))
      || p.evidenceIds.some(e => !evidenceIds.has(e))) throw new Error('Invalid inspection point reference.');
  }
  for (const item of [...doc.observations, ...doc.findings, ...doc.annotations]) {
    if (item.assessmentId !== doc.id || item.updatedAtMs < item.createdAtMs
      || (item.inspectionPointId !== null && !pointIds.has(item.inspectionPointId))
      || ('assetId' in item && item.assetId !== doc.assetId)
      || ('evidenceIds' in item && item.evidenceIds.some(e => !evidenceIds.has(e)))) {
      throw new Error('Invalid observation, finding or annotation reference.');
    }
  }
  if (doc.findings.some(f => f.observationIds.some(o => !obsIds.has(o)))) throw new Error('Finding references a missing observation.');
}

export function assertValidAssessment(value: unknown): asserts value is MaintenanceAssessment {
  if (!recordShape(value)) throw new Error('Malformed assessment or unsupported assessment schema version.');
  // The aggregate and every nested field have passed the structural checks above.
  const record = value as MaintenanceAssessment;
  validateDocument(record);
  if (record.revision !== record.revisions.length + 1) throw new Error('Incomplete assessment revision history.');
  record.revisions.forEach((revision, i) => {
    const doc = revision.document;
    validateDocument(doc);
    if (revision.revision !== i + 1 || doc.revision !== revision.revision || doc.status !== 'COMPLETED'
      || doc.id !== record.id || doc.reference !== record.reference || doc.assetId !== record.assetId
      || doc.createdAtMs !== record.createdAtMs || revision.savedAtMs < doc.updatedAtMs || revision.savedAtMs > record.updatedAtMs) {
      throw new Error('Invalid assessment revision history.');
    }
  });
}
