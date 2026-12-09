import type {
  AssessmentDocument, AssessmentEvidenceSnapshot, AssessmentSensorSnapshot, MaintenanceAssessment,
} from '../domain/assessment';
import {
  ECOOIL_VPA_REPORT_TITLE, PRE_JOB_REPORT_SCHEMA_VERSION, type ReportAttachment,
  type ReportSection, type ReportSectionKey, type ReportSnapshot, type ReportTable,
} from '../domain/preJobReport';
import type { PreJobPlan, PreJobPlanDocument } from '../domain/preJobPlan';
import { REPORT_DISCLAIMERS } from '../reports/reportBranding';

export interface BuildReportSnapshotInput {
  readonly plan: PreJobPlan | PreJobPlanDocument;
  readonly assessment: MaintenanceAssessment | AssessmentDocument;
  readonly attachments?: ReadonlyArray<ReportAttachment>;
  readonly generatedAtMs?: number;
  readonly reportId?: string;
  readonly reportRevision?: number;
}

export const REPORT_SECTION_TITLES = [
  'Executive Summary',
  'Document Control',
  'Asset and Work Context',
  'Assessment Scope and Provenance',
  'Alerts and Monitoring Context',
  'Sensor Evidence and Trends',
  'Virtual Inspection Coverage',
  'Observations and Findings',
  'Spatial Annotations',
  'Planning Assumptions',
  'Resources and Materials',
  'Preparation Checklist',
  'Outstanding Requirements and Readiness',
  'Evidence Images and Attachments',
  'Limitations, Disclaimers and Sign-off Status',
] as const;

const SECTION_KEYS: ReadonlyArray<ReportSectionKey> = [
  'executive_summary', 'document_control', 'asset_context', 'assessment_scope', 'monitoring_context',
  'sensor_evidence', 'inspection_coverage', 'observations_findings', 'spatial_annotations',
  'planning_assumptions', 'resources', 'preparation_checklist', 'outstanding_requirements',
  'evidence_attachments', 'limitations_disclaimers',
];

const missing = 'Not provided.';
const none = 'None recorded.';

function documentFromPlan(plan: PreJobPlan | PreJobPlanDocument): PreJobPlanDocument {
  const copy = structuredClone(plan);
  if ('revisions' in copy) {
    const { revisions: _revisions, ...document } = copy;
    return document;
  }
  return copy;
}

function documentFromAssessment(
  assessment: MaintenanceAssessment | AssessmentDocument,
  revision: number,
): AssessmentDocument {
  const copy = structuredClone(assessment);
  if (copy.revision === revision) {
    if ('revisions' in copy) {
      const { revisions: _revisions, ...document } = copy;
      return document;
    }
    return copy;
  }
  if ('revisions' in copy) {
    const historical = copy.revisions.find(item => item.revision === revision);
    if (historical) return structuredClone(historical.document);
  }
  throw new Error(`Assessment revision ${revision} is not available for report generation.`);
}

function iso(ms: number | null): string {
  return ms === null ? missing : new Date(ms).toISOString();
}

function text(value: string | undefined | null): string {
  return value?.trim() || missing;
}

function list(values: ReadonlyArray<string>): ReadonlyArray<string> {
  return values.length ? values.map(value => text(value)) : [none];
}

function table(caption: string, columns: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): ReportTable {
  return { caption, columns, rows: rows.length ? rows : [columns.map((_, index) => index === 0 ? none : '—')] };
}

function latestSensors(evidence: ReadonlyArray<AssessmentEvidenceSnapshot>): ReadonlyArray<AssessmentSensorSnapshot> {
  const sensors = new Map<string, AssessmentSensorSnapshot>();
  [...evidence].sort((a, b) => a.capturedAtMs - b.capturedAtMs || a.id.localeCompare(b.id))
    .forEach(snapshot => snapshot.sensors.forEach(sensor => sensors.set(sensor.sensorId, sensor)));
  return [...sensors.values()].sort((a, b) => a.sensorId.localeCompare(b.sensorId));
}

function sensorValue(sensor: AssessmentSensorSnapshot): string {
  if (sensor.value === null) return `Not available (${sensor.availability}); no current measurement captured.`;
  return `${sensor.value} ${sensor.unit}`;
}

function executiveSummary(
  plan: PreJobPlanDocument,
  assessment: AssessmentDocument,
  sensors: ReadonlyArray<AssessmentSensorSnapshot>,
): string {
  const accepted = assessment.inspectionPoints.filter(point => point.status === 'ACCEPTED').length;
  const unavailable = sensors.filter(sensor => sensor.value === null).length;
  const telemetry = sensors.length === 0
    ? 'No sensor telemetry was captured in the source assessment.'
    : `${sensors.length} sensor record${sensors.length === 1 ? '' : 's'} were captured; ${unavailable} had no current usable measurement.`;
  const outstanding = plan.outstandingRequirements.length;
  return [
    `This frozen report records pre-job plan ${plan.reference}, revision ${plan.revision}, for ${plan.equipmentTag}.`,
    `The proposed inspection priority is ${plan.proposedInspectionPriority}; ${accepted} virtual inspection point${accepted === 1 ? '' : 's'} were accepted.`,
    telemetry,
    `${outstanding} explicit outstanding requirement${outstanding === 1 ? '' : 's'} were recorded.`,
    'All observations remain preliminary and require appropriate physical verification; this report is not maintenance authorization.',
  ].join(' ');
}

function buildSections(
  plan: PreJobPlanDocument,
  assessment: AssessmentDocument,
  attachments: ReadonlyArray<ReportAttachment>,
  reportReference: string,
  generatedAtMs: number,
  summary: string,
): ReadonlyArray<ReportSection> {
  const sensors = latestSensors(assessment.evidenceSnapshots);
  const acceptedPoints = assessment.inspectionPoints.filter(point => point.status === 'ACCEPTED');
  const chartAttachments = attachments.filter(item => item.kind === 'chart');
  const evidenceAttachments = attachments.filter(item => item.kind !== 'chart');
  const required = plan.checklist.items.filter(item => item.required);
  const completed = required.filter(item =>
    item.status === 'COMPLETED_AS_REPORTED' || item.status === 'NOT_APPLICABLE').length;
  const simulated = assessment.evidenceSnapshots.some(snapshot => snapshot.dataSource.isSimulated);
  const section = (
    number: number,
    summaryText: string,
    items: ReadonlyArray<string> = [],
    tables: ReadonlyArray<ReportTable> = [],
    attachmentIds: ReadonlyArray<string> = [],
  ): ReportSection => ({
    number,
    key: SECTION_KEYS[number - 1]!,
    title: REPORT_SECTION_TITLES[number - 1]!,
    summary: summaryText,
    items,
    tables,
    attachmentIds,
  });

  const resourceRows = [
    ...plan.tools.map(item => ['Tool', item.name, `${item.quantity} ${item.unit}`, item.availabilityStatus, item.compatibilityStatus, text(item.notes)]),
    ...plan.spareParts.map(item => ['Spare part', item.name, `${item.quantity} ${item.unit}`, item.availabilityStatus, item.compatibilityStatus, text(item.notes)]),
    ...plan.supportingResources.map(item => ['Supporting resource', item.name, `${item.quantity} ${item.unit}`, item.availabilityStatus, item.compatibilityStatus, text(item.notes)]),
  ];

  const limitations = [...new Set([
    ...assessment.dataLimitations,
    ...assessment.evidenceSnapshots.flatMap(snapshot => snapshot.limitations),
    ...(plan.sourceAssessmentIsProvisional ? ['The source assessment was provisional when this plan was created.'] : []),
    ...(sensors.length === 0 ? ['No sensor telemetry evidence was captured.'] : []),
  ])];

  return [
    section(1, summary, [
      `Plan status: ${plan.status}.`,
      `Assessment status at capture: ${assessment.status}.`,
      `Proposed priority: ${plan.proposedInspectionPriority}.`,
    ]),
    section(2, 'Identifiers and revision dates are fixed at snapshot generation.', [], [
      table('Report document control', ['Field', 'Value'], [
        ['Report reference', reportReference],
        ['Generated (UTC)', iso(generatedAtMs)],
        ['Plan reference / revision', `${plan.reference} / ${plan.revision}`],
        ['Assessment reference / revision', `${assessment.reference} / ${assessment.revision}`],
        ['Plan status', plan.status],
        ['Assessment status', assessment.status],
      ]),
    ]),
    section(3, 'Asset identity and the stated purpose of the preparation document.', [], [
      table('Asset and work context', ['Field', 'Value'], [
        ['Asset ID', plan.assetId],
        ['Equipment tag', plan.equipmentTag],
        ['Equipment name', text(plan.equipmentName)],
        ['Location', text(plan.equipmentLocation)],
        ['Plan title', text(plan.title)],
        ['Purpose', text(plan.purpose)],
        ['Estimated duration', plan.estimatedDurationMinutes === undefined
          ? missing
          : `${plan.estimatedDurationMinutes} minutes${plan.durationIsPreliminaryEstimate ? ' (preliminary estimate)' : ''}`],
      ]),
    ]),
    section(4, 'The virtual assessment source and captured scope used by the plan.', [
      `Source assessment ${assessment.reference}, revision ${assessment.revision}.`,
      `${acceptedPoints.length} accepted inspection point${acceptedPoints.length === 1 ? '' : 's'} in the assessment.`,
      `${assessment.evidenceSnapshots.length} immutable evidence capture${assessment.evidenceSnapshots.length === 1 ? '' : 's'}.`,
    ], [
      table('Assessment provenance', ['Field', 'Value'], [
        ['Assessor display label', text(assessment.assessorName)],
        ['Data source', assessment.dataSource
          ? `${assessment.dataSource.providerId} (${assessment.dataSource.kind})`
          : 'No data source recorded.'],
        ['Created (UTC)', iso(assessment.createdAtMs)],
        ['Completed (UTC)', iso(assessment.completedAtMs)],
        ['General notes', text(assessment.generalNotes)],
      ]),
    ]),
    section(5,
      assessment.alertRefs.length
        ? `${assessment.alertRefs.length} monitoring alert reference${assessment.alertRefs.length === 1 ? '' : 's'} were frozen in the assessment.`
        : 'No monitoring alert references were captured; no alert condition is inferred.',
      [],
      [table('Monitoring context', ['Alert', 'Category', 'Severity', 'State', 'Threshold / context'],
        assessment.alertRefs.map(alert => [
          `${alert.alertId}: ${alert.title}`, alert.category, alert.severity, alert.state,
          alert.thresholdText ?? 'No threshold text captured.',
        ]))]),
    section(6,
      sensors.length
        ? 'The table reports only captured values. Unavailable values are not substituted or estimated.'
        : 'No telemetry evidence was captured. Chart image not captured; no measurements are inferred.',
      chartAttachments.length ? [] : ['Chart image not captured; textual sensor evidence is shown when available.'],
      [table('Captured sensor evidence', ['Sensor', 'Component', 'Availability', 'Captured value', 'Trend', 'Reading time'],
        sensors.map(sensor => [
          `${sensor.sensorId}: ${sensor.label}`, sensor.componentId, sensor.availability, sensorValue(sensor),
          sensor.trend
            ? `${sensor.trend.direction}${sensor.trend.reason ? ` — ${sensor.trend.reason}` : ''}`
            : 'No trend captured.',
          iso(sensor.readingTimestampMs),
        ]))],
      chartAttachments.map(item => item.id)),
    section(7,
      `${assessment.inspectionPoints.length} virtual inspection point${assessment.inspectionPoints.length === 1 ? '' : 's'} were recorded; virtual review does not confirm physical condition.`,
      [],
      [table('Inspection points', ['Point', 'Status', 'Priority', 'Components', 'Reason', 'Physical verification'],
        assessment.inspectionPoints.map(point => [
          `${point.id}: ${point.title}`, point.status, point.priority,
          point.componentIds.join(', ') || 'Asset level', text(point.reason),
          point.fieldVerificationRequired ? 'Required' : 'Not marked required',
        ]))]),
    section(8,
      'Observations and findings are attributed preliminary records, not confirmed faults.',
      assessment.generalNotes.trim() ? [`General notes: ${assessment.generalNotes.trim()}`] : [],
      [
        table('Observations', ['ID', 'Category', 'Component', 'Observation'],
          assessment.observations.map(item => [item.id, item.category, item.componentId ?? 'Asset level', item.text])),
        table('Preliminary findings', ['ID', 'Category', 'Component', 'Finding'],
          assessment.findings.map(item => [item.id, item.category, item.componentId ?? 'Asset level', item.text])),
      ]),
    section(9,
      assessment.annotations.length
        ? 'Spatial annotations record model-relative locations for follow-up.'
        : 'No spatial annotations were captured.',
      [],
      [table('Spatial annotations', ['ID', 'Title', 'Component', 'Category', 'Position', 'Note'],
        assessment.annotations.map(item => [
          item.id, item.title, item.anchor.componentId, item.category,
          `${item.anchor.localPosition.x}, ${item.anchor.localPosition.y}, ${item.anchor.localPosition.z}`,
          text(item.text),
        ]))]),
    section(10,
      plan.assumptions.length ? 'Planning assumptions require review as indicated.' : 'No planning assumptions were recorded.',
      [],
      [table('Planning assumptions', ['Assumption', 'Basis', 'Verification required', 'Resolved'],
        plan.assumptions.map(item => [
          item.text, text(item.basis), item.requiresVerification ? 'Yes' : 'No', item.resolved ? 'Yes' : 'No',
        ]))]),
    section(11,
      resourceRows.length
        ? 'Resource states are reported preparation records; availability and compatibility remain as captured.'
        : 'No tools, spare parts, or supporting resources were recorded.',
      [],
      [table('Proposed resources', ['Type', 'Resource', 'Quantity', 'Availability', 'Compatibility', 'Notes'], resourceRows)]),
    section(12,
      `${completed} of ${required.length} required checklist item${required.length === 1 ? '' : 's'} were complete as reported or documented not applicable.`,
      [],
      [table('Preparation checklist', ['Category', 'Item', 'Required', 'Status', 'Notes / reason'],
        plan.checklist.items.map(item => [
          item.category, item.title, item.required ? 'Yes' : 'No', item.status,
          item.notApplicableReason ?? text(item.notes),
        ]))]),
    section(13,
      plan.outstandingRequirements.length
        ? `${plan.outstandingRequirements.length} explicit outstanding requirement${plan.outstandingRequirements.length === 1 ? '' : 's'} remain.`
        : 'No explicit outstanding requirements were recorded; this does not establish work readiness or authorization.',
      [...assessment.unresolvedQuestions.map(item => `Unresolved assessment question: ${item}`)],
      [table('Outstanding requirements', ['Requirement', 'Category', 'Reason', 'Source'],
        plan.outstandingRequirements.map(item => [item.title, item.category, item.reason, `${item.source}: ${item.sourceId}`]))]),
    section(14,
      attachments.length
        ? `${attachments.length} detached attachment${attachments.length === 1 ? '' : 's'} are referenced by this snapshot.`
        : 'No evidence image or chart attachment was captured.',
      evidenceAttachments.length ? [] : ['No evidence image captured.'],
      [table('Attachment register', ['ID', 'Name', 'Type', 'Captured (UTC)', 'Description'],
        attachments.map(item => [item.id, item.name, item.mediaType, iso(item.capturedAtMs), text(item.description)]))],
      evidenceAttachments.map(item => item.id)),
    section(15,
      'No electronic signature or maintenance authorization is claimed by this report.',
      [
        ...list(limitations).map(item => item === none ? 'No additional data limitations were recorded.' : item),
        ...(simulated ? [REPORT_DISCLAIMERS.simulatedTelemetry] : []),
        REPORT_DISCLAIMERS.illustrativeLimits,
        REPORT_DISCLAIMERS.virtualAssessment,
        REPORT_DISCLAIMERS.preJobDocument,
        'Approval/sign-off status: not captured by this local report generator.',
      ]),
  ];
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

export function buildReportSnapshot(input: BuildReportSnapshotInput): ReportSnapshot {
  const plan = documentFromPlan(input.plan);
  if (!Number.isFinite(input.generatedAtMs ?? Date.now())) throw new Error('Invalid report generation time.');
  if (plan.sourceAssessmentId !== input.assessment.id) {
    throw new Error('The plan and assessment identifiers do not match.');
  }
  if (plan.assetId !== input.assessment.assetId) throw new Error('The plan and assessment assets do not match.');
  const assessment = documentFromAssessment(input.assessment, plan.sourceAssessmentRevision);
  const generatedAtMs = input.generatedAtMs ?? Date.now();
  const reportRevision = input.reportRevision ?? plan.revision;
  if (!Number.isSafeInteger(reportRevision) || reportRevision < 1) throw new Error('Invalid report revision.');
  const attachments = structuredClone(input.attachments ?? []);
  const attachmentIds = new Set(attachments.map(item => item.id));
  if (attachmentIds.size !== attachments.length || attachments.some(item => !item.id.trim() || !item.name.trim())) {
    throw new Error('Report attachments require unique non-empty identifiers and names.');
  }
  const reportReference = `${plan.reference}-R${String(reportRevision).padStart(2, '0')}`;
  const sensors = latestSensors(assessment.evidenceSnapshots);
  const summary = executiveSummary(plan, assessment, sensors);
  const disclaimer = [
    REPORT_DISCLAIMERS.virtualAssessment,
    REPORT_DISCLAIMERS.preJobDocument,
    'This snapshot contains frozen local evidence and does not establish equipment condition, work readiness, or authorization.',
  ].join(' · ');
  const snapshot: ReportSnapshot = {
    schemaVersion: PRE_JOB_REPORT_SCHEMA_VERSION,
    id: input.reportId?.trim() || `RPT-${plan.id}-${reportRevision}-${generatedAtMs}`,
    title: ECOOIL_VPA_REPORT_TITLE,
    reportReference,
    reportRevision,
    planId: plan.id,
    planRevision: plan.revision,
    assessmentId: assessment.id,
    assessmentRevision: assessment.revision,
    generatedAtMs,
    plan,
    assessment,
    executiveSummary: summary,
    sections: buildSections(plan, assessment, attachments, reportReference, generatedAtMs, summary),
    attachments,
    disclaimer,
  };
  if (snapshot.sections.length !== 15 || snapshot.sections.some((item, index) => item.number !== index + 1)) {
    throw new Error('A report snapshot must contain ordered sections 1–15.');
  }
  return deepFreeze(snapshot);
}
