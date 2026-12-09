import {
  PLANNING_COMPLETENESS_NOTICE,
  PLANNING_PHYSICAL_VERIFICATION_NOTICE,
  PLANNING_RESOURCE_NOTICE,
  PLANNING_SITE_REQUIREMENTS_NOTICE,
  PRE_JOB_PREPARATION_NOTICE,
} from '../config/maintenance/disclaimers';
import { SPARE_PARTS_CATALOG } from '../config/maintenance/sparePartsCatalog';
import { TOOLS_CATALOG } from '../config/maintenance/toolsCatalog';
import type { MaintenanceAssessment } from '../domain/assessment';
import type {
  AvailabilityStatus, CompatibilityStatus, ResourceKind, ResourceRequirement, ResourceSuggestion,
} from '../domain/maintenanceResources';
import type { PreJobPlan, PreJobPlanStatus, PreJobPlanSummary } from '../domain/preJobPlan';
import type { ChecklistItemStatus } from '../domain/preparationChecklist';
import type { AssessmentService } from '../services/assessmentService';
import type { PreJobPlanningService } from '../services/preJobPlanningService';
import { errorText, humanize } from './assessmentPresentation';
import './planningWorkspace.css';

const sections = [
  'Plan Overview', 'Assessment Evidence', 'Inspection Requirements', 'Tools', 'Spare Parts',
  'Preparation Checklist', 'Outstanding Requirements', 'Report Preview',
] as const;
type Section = typeof sections[number];

const planStatuses: PreJobPlanStatus[] = ['DRAFT', 'IN_PREPARATION', 'REVIEWED', 'FINALIZED', 'ARCHIVED'];
const availabilityStatuses: AvailabilityStatus[] =
  ['NOT_CHECKED', 'AVAILABLE_AS_REPORTED', 'UNAVAILABLE_AS_REPORTED', 'REQUIRES_VERIFICATION'];
const compatibilityStatuses: CompatibilityStatus[] =
  ['NOT_CHECKED', 'COMPATIBLE_AS_REPORTED', 'INCOMPATIBLE_AS_REPORTED', 'REQUIRES_VERIFICATION'];
const checklistStatuses: ChecklistItemStatus[] =
  ['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED_AS_REPORTED', 'BLOCKED', 'NOT_APPLICABLE'];

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') {
  const el = document.createElement(tag);
  el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function button(text: string, run: () => void, cls = '', tip = text) {
  const el = node('button', text, cls);
  el.type = 'button';
  el.title = tip;
  el.setAttribute('data-tip', tip);
  el.setAttribute('aria-label', tip);
  el.onclick = run;
  return el;
}
function card(title: string, ...children: Node[]) {
  const el = node('section', '', 'pln-card');
  el.append(node('h4', title), ...children);
  return el;
}
function field(label: string, input: HTMLElement) {
  const el = node('label', label);
  el.append(input);
  return el;
}
function select<T extends string>(values: readonly T[], value: string, format: (key: T) => string = humanize) {
  const el = node('select');
  for (const key of values) el.add(new Option(format(key), key));
  el.value = value;
  return el;
}
const time = (ms: number) => new Date(ms).toLocaleString();
const editable = (plan: PreJobPlan) => plan.status !== 'FINALIZED' && plan.status !== 'ARCHIVED';

export interface PlanningStorageStatus {
  readonly backend: 'memory' | 'indexeddb';
  readonly persistent: boolean;
  readonly message: string;
}

export interface PlanningWorkspaceOptions {
  readonly container: HTMLElement;
  readonly service: PreJobPlanningService;
  readonly assessments?: AssessmentService | null;
  readonly storage?: PlanningStorageStatus;
  readonly onOpenAssessment?: (assessmentId: string) => void;
  readonly onPreviewReport?: (plan: PreJobPlan) => void | Promise<void>;
}

export function createPlanningWorkspace(o: PlanningWorkspaceOptions) {
  const root = node('div', '', 'eo-planning');
  root.addEventListener('keydown', event => {
    if ((event.target as Element).matches('input, textarea, select')) event.stopPropagation();
  });
  const sessionOnly = o.storage?.persistent === false;
  const notice = node('div', '', 'pln-notice');
  notice.append(node('strong', PRE_JOB_PREPARATION_NOTICE),
    node('span', `${PLANNING_PHYSICAL_VERIFICATION_NOTICE} ${PLANNING_RESOURCE_NOTICE}`));
  const memory = node('div', '', 'pln-notice pln-notice-critical');
  memory.setAttribute('role', 'alert');
  memory.append(node('strong', 'SESSION MEMORY ONLY — NOT DURABLE STORAGE'),
    node('span', 'Planning records will be lost when this page closes or reloads. Do not treat an in-memory save as a durable record.'));
  const meta = node('div', '', 'pln-meta');
  const storage = node('small', o.storage?.message ?? 'Planning storage');
  const saved = node('span');
  if (sessionOnly) storage.classList.add('pln-storage-critical');
  meta.append(storage, saved);
  const feedback = node('div', '', 'pln-feedback');
  feedback.setAttribute('role', 'status');
  const nav = node('nav');
  nav.setAttribute('aria-label', 'Planning sections');
  const body = node('div', '', 'pln-body');
  root.append(notice, ...(sessionOnly ? [memory] : []), meta, feedback, nav, body);
  o.container.append(root);

  let active = false;
  let disposed = false;
  let busy = false;
  let plan: PreJobPlan | null = null;
  let source: MaintenanceAssessment | null = null;
  let section: Section = 'Plan Overview';
  let query = '';
  let statusFilter = '';
  let assetFilter = 'P-101';
  let checklistCategory = '';
  let checklistStatus = '';
  let generation = 0;

  const report = (error: unknown) => { feedback.textContent = errorText(error); };
  async function act(work: () => Promise<unknown>) {
    if (busy) return;
    busy = true;
    root.setAttribute('aria-busy', 'true');
    feedback.textContent = '';
    try { await work(); } catch (error) { report(error); }
    finally { busy = false; root.removeAttribute('aria-busy'); }
  }
  function saveState() {
    const state = o.service.store.getState();
    if (!state.activePlanId) {
      saved.textContent = '';
      return;
    }
    saved.textContent = sessionOnly
      ? `held in session memory${state.dirty ? ' •' : ''}`
      : `${humanize(state.saveStatus)}${state.dirty ? ' •' : ''}`;
    saved.title = state.lastSavedAtMs === null ? '' : `Last saved: ${time(state.lastSavedAtMs)}`;
    if (state.validationMessages.length) feedback.textContent = state.validationMessages.join(' · ');
  }
  async function refresh() {
    const id = o.service.store.getState().activePlanId;
    const currentGeneration = ++generation;
    const next = id ? await o.service.get(id) : null;
    if (disposed || currentGeneration !== generation) return;
    const changed = next?.id !== plan?.id;
    plan = next;
    if (changed) {
      section = 'Plan Overview';
      source = next && o.assessments ? await o.assessments.get(next.sourceAssessmentId) : null;
      if (disposed || currentGeneration !== generation) return;
    }
    render();
  }
  function drawNav() {
    nav.replaceChildren(button('Plan List', () => {
      o.service.store.close();
      plan = null;
      source = null;
      render();
    }));
    if (!plan) nav.firstElementChild?.setAttribute('aria-current', 'page');
    if (plan) for (const name of sections) {
      const tab = button(name, () => { section = name; render(); });
      if (section === name) tab.setAttribute('aria-current', 'page');
      nav.append(tab);
    }
  }
  function renderPlanRows(target: HTMLElement, rows: readonly PreJobPlanSummary[]) {
    const search = query.trim().toLowerCase();
    const filtered = rows.filter(row => (!assetFilter || row.assetId === assetFilter)
      && (!statusFilter || row.status === statusFilter)
      && (!search || [row.reference, row.title, row.equipmentTag, row.assetId]
        .some(value => value.toLowerCase().includes(search))));
    target.replaceChildren();
    if (!filtered.length) target.append(node('p', 'No plans match this view.'));
    for (const row of filtered) {
      const record = node('div', '', 'pln-record');
      const open = button('', () => void act(() => o.service.resume(row.id)));
      open.append(node('strong', row.title || 'Untitled plan'),
        node('small', `${row.reference} · ${humanize(row.status)} · rev ${row.revision} · ${time(row.updatedAtMs)}`));
      record.append(open);
      if (row.status !== 'ARCHIVED') record.append(button('Archive', () => {
        if (window.confirm(`Archive ${row.reference}? It will become read-only.`)) void act(async () => {
          await o.service.archive(row.id);
          render();
        });
      }, 'pln-quiet'));
      target.append(record);
    }
  }
  function drawAssessmentSources() {
    if (!o.assessments) return;
    const list = node('div', 'Loading assessments…');
    body.append(card('Create from assessment',
      node('p', 'Create a preparation document from a completed assessment or a clearly marked provisional assessment.'), list));
    void o.assessments.list({ assetId: assetFilter || undefined }).then(rows => {
      if (disposed || !body.contains(list)) return;
      list.replaceChildren();
      const candidates = rows.filter(row => row.status !== 'ARCHIVED');
      if (!candidates.length) list.append(node('p', 'No eligible assessments are available.'));
      for (const row of candidates) {
        const record = node('div', '', 'pln-source');
        record.append(node('span', `${row.reference} · ${row.title}`),
          node('small', row.status === 'COMPLETED' ? 'Completed source' : `Provisional source · ${humanize(row.status)}`),
          button('Create plan', () => void act(async () => {
            const assessment = await o.assessments!.get(row.id);
            if (!assessment) throw new Error(`Assessment not found: ${row.id}`);
            await o.service.createFromAssessment(assessment);
          }), 'pln-primary'));
        list.append(record);
      }
    }, report);
  }
  function drawList() {
    const search = node('input');
    search.type = 'search';
    search.value = query;
    search.placeholder = 'Reference, title, equipment…';
    const status = select(['', ...planStatuses] as const, statusFilter,
      value => value ? humanize(value) : 'All statuses');
    const asset = node('input');
    asset.value = assetFilter;
    asset.placeholder = 'Asset ID';
    const list = node('div', 'Loading planning register…');
    let rows: readonly PreJobPlanSummary[] = [];
    search.oninput = () => { query = search.value; renderPlanRows(list, rows); };
    status.onchange = () => { statusFilter = status.value; renderPlanRows(list, rows); };
    asset.oninput = () => { assetFilter = asset.value.trim(); renderPlanRows(list, rows); };
    body.append(card('Pre-job planning register', field('Search plans', search), field('Asset', asset),
      field('Status', status), list));
    void o.service.list().then(next => {
      if (!disposed && body.contains(list)) {
        rows = next;
        renderPlanRows(list, rows);
      }
    }, report);
    drawAssessmentSources();
  }
  function metric(label: string, value: string) {
    const el = node('div', '', 'pln-metric');
    el.append(node('small', label), node('strong', value));
    return el;
  }
  function overview(doc: PreJobPlan) {
    const readiness = o.service.computeReadiness(doc);
    const metrics = node('div', '', 'pln-metrics');
    metrics.append(
      metric('Reference', doc.reference),
      metric('Source', `${doc.sourceAssessmentId} · rev ${doc.sourceAssessmentRevision}`),
      metric('Equipment', `${doc.equipmentTag} · ${doc.equipmentName}`),
      metric('Priority', humanize(doc.proposedInspectionPriority)),
      metric('Captured alerts', String(doc.assessmentCapture.alertIds.length)),
      metric('Preparation status', humanize(readiness.classification)),
      metric('Resources', `${doc.tools.length} tools · ${doc.spareParts.length} parts`),
      metric('Last saved', time(doc.updatedAtMs)),
    );
    const block = card('Plan overview', metrics);
    if (doc.sourceAssessmentIsProvisional) block.append(node('div',
      'PROVISIONAL SOURCE — the assessment was incomplete when captured.', 'pln-warning'));
    if (editable(doc)) {
      const title = node('input'); title.value = doc.title;
      const purpose = node('textarea'); purpose.value = doc.purpose;
      const duration = node('input'); duration.type = 'number'; duration.min = '1';
      duration.value = doc.estimatedDurationMinutes?.toString() ?? '';
      block.append(field('Plan title', title), field('Purpose', purpose), field('Estimated duration (minutes, preliminary)', duration),
        button('Save overview', () => void act(() => o.service.updateDraft(doc.id, {
          title: title.value.trim(), purpose: purpose.value.trim(),
          estimatedDurationMinutes: duration.value ? Number(duration.value) : undefined,
          durationIsPreliminaryEstimate: true,
        })), 'pln-primary'));
    }
    block.append(node('p', readiness.message), node('small', PLANNING_COMPLETENESS_NOTICE));
    if (doc.status === 'DRAFT') block.append(button('Mark reviewed', () => void act(() => o.service.review(doc.id))));
    if (doc.status === 'REVIEWED') block.append(button('Finalize preparation document', () => {
      if (window.confirm(`${PRE_JOB_PREPARATION_NOTICE}\n\n${PLANNING_COMPLETENESS_NOTICE}\n\nFinalize ${doc.reference}?`))
        void act(() => o.service.finalize(doc.id, true));
    }, 'pln-primary'));
    if (doc.status === 'FINALIZED') block.append(button('Create revision', () => {
      const reason = window.prompt('Reason for the new preparation revision:');
      if (reason !== null) void act(() => o.service.createRevision(doc.id, reason));
    }));
    body.append(block);
  }
  function assessmentEvidence(doc: PreJobPlan) {
    const capture = doc.assessmentCapture;
    const block = card('Captured assessment evidence',
      node('small', `Captured ${time(capture.capturedAtMs)} · ${capture.status} · source revision ${capture.revision}`),
      node('p', `${capture.alertIds.length} alert reference(s) · ${capture.inspectionPointIds.length} inspection point(s) · ${capture.observationIds.length} observation(s) · ${capture.annotationIds.length} annotation(s)`),
      button('Open source assessment', () => o.onOpenAssessment?.(doc.sourceAssessmentId)));
    if (capture.unresolvedQuestions.length) block.append(node('h5', 'Unresolved questions'),
      ...capture.unresolvedQuestions.map(value => node('p', value)));
    if (capture.dataLimitations.length) block.append(node('h5', 'Data limitations'),
      ...capture.dataLimitations.map(value => node('p', value)));
    body.append(block);
    if (!source) {
      body.append(card('Source record', node('p', 'The source assessment is not available in this session. Captured references remain read-only in the plan.')));
      return;
    }
    const evidence = card('Read-only evidence detail',
      node('p', `${source.evidenceSnapshots.length} historical capture(s) from ${source.reference}.`));
    for (const snapshot of source.evidenceSnapshots) {
      evidence.append(node('p', `${time(snapshot.capturedAtMs)} · ${snapshot.dataSource.providerId} · ${snapshot.sensors.length} sensor snapshots`));
      for (const limitation of snapshot.limitations) evidence.append(node('small', limitation));
    }
    body.append(evidence);
  }
  function inspectionRequirements(doc: PreJobPlan) {
    const block = card('Inspection requirements',
      node('p', `${doc.selectedInspectionPointIds.length} selected inspection point(s) · ${doc.observationIds.length} linked observation(s) · ${doc.annotationIds.length} spatial annotation(s).`),
      node('small', PLANNING_PHYSICAL_VERIFICATION_NOTICE));
    if (source) {
      for (const point of source.inspectionPoints) {
        const checked = doc.selectedInspectionPointIds.includes(point.id);
        const input = node('input');
        input.type = 'checkbox';
        input.checked = checked;
        input.disabled = !editable(doc);
        const row = node('label', '', 'pln-check');
        row.append(input, node('span', `${point.title} — ${point.reason}`));
        input.onchange = () => {
          const ids = input.checked
            ? [...new Set([...doc.selectedInspectionPointIds, point.id])]
            : doc.selectedInspectionPointIds.filter(id => id !== point.id);
          void act(() => o.service.updateDraft(doc.id, { selectedInspectionPointIds: ids }));
        };
        block.append(row);
      }
      if (!source.inspectionPoints.length) block.append(node('p', 'No inspection points were recorded in the source assessment.'));
    } else for (const id of doc.selectedInspectionPointIds) block.append(node('p', id));
    body.append(block);
  }
  function suggestionCard(doc: PreJobPlan, suggestion: ResourceSuggestion) {
    const block = card(`${suggestion.name} · ${humanize(suggestion.status)}`,
      node('small', `${humanize(suggestion.kind)} · suggested quantity ${suggestion.suggestedQuantity}`),
      ...suggestion.rationale.map(value => node('p', value)));
    if (suggestion.compatibilityLimitations.length)
      block.append(...suggestion.compatibilityLimitations.map(value => node('small', value)));
    if (suggestion.status === 'PENDING' && editable(doc)) block.append(
      button('Accept suggestion', () => void act(() => o.service.acceptSuggestion(doc.id, suggestion.id)), 'pln-primary'),
      button('Reject suggestion', () => void act(() => o.service.rejectSuggestion(doc.id, suggestion.id))),
    );
    return block;
  }
  function resourceCard(doc: PreJobPlan, resource: ResourceRequirement) {
    const block = card(resource.name,
      node('small', `${humanize(resource.origin)} · ${resource.catalogItemId ?? 'manual item'}`));
    const quantity = node('input'); quantity.type = 'number'; quantity.min = '0.01'; quantity.step = '0.01';
    quantity.value = String(resource.quantity); quantity.disabled = !editable(doc);
    const available = select(availabilityStatuses, resource.availabilityStatus);
    available.disabled = !editable(doc);
    const notes = node('textarea'); notes.value = resource.notes; notes.disabled = !editable(doc);
    block.append(field(`Quantity (${resource.unit})`, quantity), field('Availability as reported', available));
    if (resource.kind === 'spare_part') {
      const compatibility = select(compatibilityStatuses, resource.compatibilityStatus);
      compatibility.disabled = !editable(doc);
      block.append(field('Compatibility as reported', compatibility));
      compatibility.onchange = () => void act(() => o.service.updateResource(doc.id, resource.id, {
        compatibilityStatus: compatibility.value as CompatibilityStatus,
      }));
    }
    block.append(field('Preparation notes', notes));
    if (editable(doc)) {
      quantity.onchange = () => void act(() => o.service.updateResource(doc.id, resource.id, { quantity: Number(quantity.value) }));
      available.onchange = () => void act(() => o.service.updateResource(doc.id, resource.id, {
        availabilityStatus: available.value as AvailabilityStatus,
      }));
      notes.onchange = () => void act(() => o.service.updateResource(doc.id, resource.id, { notes: notes.value }));
      block.append(button('Remove', () => {
        if (window.confirm(`Remove ${resource.name}?`)) void act(() => o.service.removeResource(doc.id, resource.id));
      }, 'pln-danger'));
    }
    return block;
  }
  function catalogAdd(doc: PreJobPlan, kind: ResourceKind) {
    const choices = kind === 'tool'
      ? TOOLS_CATALOG.map(item => ({ id: item.toolId, name: item.name }))
      : SPARE_PARTS_CATALOG.map(item => ({ id: item.partId, name: item.name }));
    const picker = select(choices.map(item => item.id), '');
    const quantity = node('input'); quantity.type = 'number'; quantity.min = '1'; quantity.value = '1';
    const block = card(`Add ${kind === 'tool' ? 'tool' : 'potential spare part'} from catalog`,
      field('Catalog item', picker), field('Quantity', quantity));
    block.append(button('Add to plan', () => void act(async () => {
      const item = choices.find(entry => entry.id === picker.value);
      if (!item) throw new Error('Choose a catalog item.');
      await o.service.addResource(doc.id, kind, {
        catalogItemId: picker.value, name: item.name, quantity: Number(quantity.value),
      });
    }), 'pln-primary'));
    return block;
  }
  function tools(doc: PreJobPlan) {
    body.append(card('Tool suggestions', node('p', PLANNING_RESOURCE_NOTICE)));
    for (const suggestion of doc.resourceSuggestions.filter(item => item.kind === 'tool'))
      body.append(suggestionCard(doc, suggestion));
    if (editable(doc)) body.append(catalogAdd(doc, 'tool'));
    body.append(card(`Selected tools (${doc.tools.length})`,
      node('small', 'Availability is operator-reported and requires verification.')));
    for (const resource of doc.tools) body.append(resourceCard(doc, resource));
  }
  function spareParts(doc: PreJobPlan) {
    body.append(card('Potential spare parts — not confirmed replacements',
      node('p', 'Catalog items and suggestions are preparation prompts only. They never confirm failure, fitment, replacement need, or authorization.'),
      node('small', PLANNING_RESOURCE_NOTICE)));
    for (const suggestion of doc.resourceSuggestions.filter(item => item.kind === 'spare_part'))
      body.append(suggestionCard(doc, suggestion));
    if (editable(doc)) body.append(catalogAdd(doc, 'spare_part'));
    body.append(card(`Selected potential parts (${doc.spareParts.length})`,
      node('small', 'Compatibility status is as reported and must be checked against approved equipment information.')));
    for (const resource of doc.spareParts) body.append(resourceCard(doc, resource));
  }
  function checklist(doc: PreJobPlan) {
    const categories = [...new Set(doc.checklist.items.map(item => item.category))];
    const category = select(['', ...categories] as const, checklistCategory,
      value => value || 'All categories');
    const status = select(['', ...checklistStatuses] as const, checklistStatus,
      value => value ? humanize(value) : 'All statuses');
    category.onchange = () => { checklistCategory = category.value; render(); };
    status.onchange = () => { checklistStatus = status.value; render(); };
    body.append(card('Checklist filters', field('Category', category), field('Status', status)));
    const items = doc.checklist.items.filter(item => (!checklistCategory || item.category === checklistCategory)
      && (!checklistStatus || item.status === checklistStatus));
    for (const item of items) {
      const state = select(checklistStatuses, item.status); state.disabled = !editable(doc);
      const notes = node('textarea'); notes.value = item.notes; notes.disabled = !editable(doc);
      const block = card(item.title, node('small', `${item.category} · ${item.required ? 'Required' : 'Optional'} · ${humanize(item.source)}`),
        node('p', item.description), field('Status', state), field('Notes', notes));
      if (item.notApplicableReason) block.append(node('p', `N/A reason: ${item.notApplicableReason}`));
      state.onchange = () => {
        let notApplicableReason: string | null | undefined;
        if (state.value === 'NOT_APPLICABLE') {
          notApplicableReason = window.prompt('Reason this item is not applicable:');
          if (notApplicableReason === null) { state.value = item.status; return; }
        }
        void act(() => o.service.updateChecklistItem(doc.id, item.id, state.value as ChecklistItemStatus, {
          notApplicableReason, notes: notes.value,
        }));
      };
      notes.onchange = () => void act(() => o.service.updateChecklistItem(doc.id, item.id, item.status, {
        notApplicableReason: item.notApplicableReason, notes: notes.value,
      }));
      body.append(block);
    }
  }
  function outstanding(doc: PreJobPlan) {
    const readiness = o.service.computeReadiness(doc);
    body.append(card('Preparation readiness',
      node('strong', humanize(readiness.classification)),
      node('p', readiness.message),
      node('small', `${readiness.completedRequiredItems}/${readiness.totalRequiredItems} required checklist items complete as reported.`),
      node('small', PLANNING_COMPLETENESS_NOTICE)));
    if (!readiness.outstandingRequirements.length)
      body.append(card('Outstanding requirements', node('p', 'No outstanding preparation requirements are recorded.')));
    for (const item of readiness.outstandingRequirements)
      body.append(card(item.title, node('small', item.category), node('p', item.reason)));
  }
  function reportPreview(doc: PreJobPlan) {
    const readiness = o.service.computeReadiness(doc);
    const block = card('Report preview',
      node('p', 'EcoOil — Virtual Pre-Job Assessment Report'),
      node('p', `${doc.reference} · revision ${doc.revision} · ${humanize(doc.status)}`),
      node('p', `${doc.tools.length} tools · ${doc.spareParts.length} potential spare parts · ${doc.checklist.items.length} checklist items · ${readiness.outstandingRequirements.length} outstanding`),
      node('small', 'Preview and PDF export use a frozen report snapshot. Live telemetry changes will not alter a saved revision.'),
      node('small', PRE_JOB_PREPARATION_NOTICE),
      node('small', PLANNING_SITE_REQUIREMENTS_NOTICE));
    block.append(button('Preview & export PDF', () => void act(async () => {
      if (!o.onPreviewReport) {
        feedback.textContent = 'Report generation is not installed yet.';
        return;
      }
      await o.onPreviewReport(doc);
    }), 'pln-primary'));
    body.append(block);
  }
  function render() {
    if (!active || disposed) return;
    drawNav();
    body.replaceChildren();
    saveState();
    if (!plan) {
      if (o.service.store.getState().activePlanId) body.append(node('p', 'Opening plan…'));
      else drawList();
      return;
    }
    ({
      'Plan Overview': overview,
      'Assessment Evidence': assessmentEvidence,
      'Inspection Requirements': inspectionRequirements,
      Tools: tools,
      'Spare Parts': spareParts,
      'Preparation Checklist': checklist,
      'Outstanding Requirements': outstanding,
      'Report Preview': reportPreview,
    } satisfies Record<Section, (doc: PreJobPlan) => void>)[section](plan);
  }

  const unsubscribe = o.service.store.subscribe((state, previous) => {
    saveState();
    if (state.activePlanId !== previous.activePlanId || state.lastSavedAtMs !== previous.lastSavedAtMs)
      void refresh().catch(report);
  });

  return {
    showError: report,
    open(id: string) { return act(() => o.service.open(id)); },
    createFromAssessment(assessment: MaintenanceAssessment) {
      return act(() => o.service.createFromAssessment(assessment));
    },
    setActive(value: boolean) {
      if (active === value) return;
      active = value;
      if (active) void refresh().catch(report);
    },
    dispose() {
      disposed = true;
      ++generation;
      unsubscribe();
      root.remove();
    },
  };
}
