import { OBSERVATION_TEMPLATES } from '../config/assessment/observationTemplates';
import {
  ASSESSMENT_COMPLETION_NOTICE, ASSESSMENT_LOCAL_STORAGE_NOTICE, ASSESSMENT_MEMORY_FALLBACK_NOTICE,
  ASSESSMENT_PHYSICAL_VERIFICATION_NOTICE,
  ASSESSMENT_PRIORITY_NOTICE, CAPTURED_EVIDENCE_NOTICE, ILLUSTRATIVE_LIMITS_NOTICE,
  SIMULATED_TELEMETRY_NOTICE, VIRTUAL_PRELIMINARY_ASSESSMENT_NOTICE,
} from '../config/assessment/disclaimers';
import type { Alert } from '../domain/alerts';
import type { AssessmentPriority, AssessmentStatus, AssessmentStorageStatus, AssessmentSummary, MaintenanceAssessment } from '../domain/assessment';
import type { ComponentAssessmentState, ObservationCategory } from '../domain/inspection';
import type { IAssetCatalogProvider } from '../providers/contracts';
import { filterAssessmentSummaries } from '../providers/assessment/assessmentRepository';
import type { AssessmentService } from '../services/assessmentService';
import type { TelemetryService } from '../services/telemetryService';
import { editable, errorText, humanize, observeAssessment, type StartAlertAssessment } from './assessmentPresentation';
import './assessmentWorkspace.css';

const tabs = ['Overview', 'Evidence', 'Components', 'Inspection Points', 'Annotations', 'Observations', 'Summary'] as const;
type Tab = typeof tabs[number];
const priorities: AssessmentPriority[] = ['NOT_ASSIGNED', 'LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const statuses: AssessmentStatus[] = ['DRAFT', 'IN_PROGRESS', 'COMPLETED', 'ARCHIVED'];
const states: ComponentAssessmentState[] = ['NOT_REVIEWED', 'VIRTUALLY_REVIEWED', 'FIELD_INSPECTION_RECOMMENDED', 'INSUFFICIENT_INFORMATION', 'NOT_APPLICABLE'];
type TextKey = 'title' | 'purpose' | 'generalNotes';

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
function field(label: string, input: HTMLElement) {
  const el = node('label', label); el.append(input); return el;
}
function card(title: string, ...children: Node[]) {
  const el = node('section', '', 'asm-card'); el.append(node('h4', title), ...children); return el;
}
function select(values: readonly string[], value: string, label: (key: string) => string = humanize) {
  const el = node('select');
  for (const key of values) el.add(new Option(label(key), key));
  el.value = value;
  return el;
}
const time = (ms: number) => new Date(ms).toLocaleString();
const reading = (value: number | null, unit: string, availability: string) =>
  value !== null && availability === 'available' ? `${Number(value.toFixed(3))} ${unit}` : `— (${availability})`;

export interface AssessmentWorkspaceOptions {
  container: HTMLElement;
  service: AssessmentService;
  catalog: IAssetCatalogProvider;
  telemetry?: TelemetryService | null;
  storage?: AssessmentStorageStatus;
  startAlert?: StartAlertAssessment;
  onMarkerFilter?: (componentId: string | null) => void;
  onFocusComponent?: (componentId: string) => void;
  onCaptureEvidence?: (id: string) => Promise<unknown>;
  onCreatePreJobPlan?: (assessmentId: string) => Promise<unknown>;
}

export function createAssessmentWorkspace(o: AssessmentWorkspaceOptions) {
  const { service, catalog } = o;
  const root = node('div', '', 'eo-assessment');
  // Keep movement and site shortcuts out of form fields, including multiline notes.
  root.addEventListener('keydown', e => { if ((e.target as Element).matches('input, textarea, select')) e.stopPropagation(); });
  const sessionOnly = o.storage?.persistent === false;
  const banner = node('div', '', 'asm-notice');
  banner.append(node('strong', VIRTUAL_PRELIMINARY_ASSESSMENT_NOTICE),
    node('span', `${SIMULATED_TELEMETRY_NOTICE} · ${ILLUSTRATIVE_LIMITS_NOTICE}`));
  const memoryBanner = node('div', '', 'asm-notice asm-notice-critical');
  memoryBanner.setAttribute('role', 'alert');
  if (sessionOnly) {
    memoryBanner.append(
      node('strong', 'SESSION MEMORY ONLY — NOT DURABLE STORAGE'),
      node('span', ASSESSMENT_MEMORY_FALLBACK_NOTICE),
    );
  }
  const meta = node('div', '', 'asm-meta'), nav = node('nav'), body = node('div', '', 'asm-body');
  nav.setAttribute('aria-label', 'Assessment sections');
  const feedback = node('div', '', 'asm-feedback'), save = node('span');
  feedback.setAttribute('role', 'status');
  const storage = node('small', sessionOnly
    ? ASSESSMENT_MEMORY_FALLBACK_NOTICE : o.storage?.message ?? 'Assessment storage');
  if (sessionOnly) storage.classList.add('asm-storage-critical');
  meta.append(storage, save);
  root.append(banner, ...(sessionOnly ? [memoryBanner] : []), meta, feedback, nav, body); o.container.append(root);
  let active = false, disposed = false, busy = false;
  let doc: MaintenanceAssessment | null = null, tab: Tab = 'Overview';
  let renderedId = '', renderedStatus = '', lastTab: Tab | null = null;
  let query = '', statusFilter = '', markerFilter = '';
  let duplicate: { alert: Alert; rows: readonly AssessmentSummary[] } | null = null;
  const pendingText = new Map<string, string>();
  const emptyObservation = () => ({ template: '', category: 'observed_virtual', text: '', point: null as string | null });
  let observationDraft = emptyObservation();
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
    const s = service.store.getState();
    if (!s.activeAssessmentId) { save.textContent = ''; save.title = ''; return; }
    const status = humanize(s.saveStatus);
    // Never present a memory-only write as durable device persistence.
    save.textContent = sessionOnly
      ? (s.saveStatus === 'saved' ? `held in session memory${s.dirty ? ' •' : ''}` : `${status} (session only)${s.dirty ? ' •' : ''}`)
      : `${status}${s.dirty ? ' •' : ''}`;
    save.title = sessionOnly
      ? 'Session memory only — export a JSON backup before closing or reloading this page.'
      : (s.lastSavedAtMs === null ? '' : `Last saved: ${time(s.lastSavedAtMs)}`);
    if (s.validationMessages.length) feedback.textContent = s.validationMessages.join(' · ');
  }
  function leavePlacement() {
    if (service.store.getState().mode === 'place_annotation') service.store.setMode('review');
  }
  async function listView() {
    if (doc) await service.flushDraft(doc.id);
    const alreadyClosed = service.store.getState().activeAssessmentId === null;
    duplicate = null; service.store.close(); feedback.textContent = '';
    if (alreadyClosed) render();
  }
  function drawNav() {
    nav.replaceChildren(button('List', () => void act(listView)));
    if (!doc) nav.firstElementChild?.setAttribute('aria-current', 'page');
    if (doc) for (const name of tabs) {
      const b = button(name, () => {
        if (tab !== name) leavePlacement();
        tab = name; render();
      });
      if (tab === name) b.setAttribute('aria-current', 'page');
      nav.append(b);
    }
  }
  const componentName = (id: string) => catalog.getComponentById(id)?.name ?? id;
  function renderRows(target: HTMLElement, summaries: readonly AssessmentSummary[]) {
    const rows = filterAssessmentSummaries(summaries, { search: query, status: (statusFilter || undefined) as AssessmentStatus | undefined });
    target.replaceChildren();
    if (!rows.length) target.append(node('p', 'No assessments match this view.'));
    for (const row of rows) {
      const record = node('div');
      const b = button('', () => void act(async () => { duplicate = null; await service.open(row.id); }), 'asm-record');
      b.append(node('strong', row.title || 'Untitled assessment'),
        node('small', `${row.reference} · ${humanize(row.status)} · rev ${row.revision} · ${time(row.updatedAtMs)}`));
      record.append(b);
      if (row.status !== 'ARCHIVED' && o.onCreatePreJobPlan) record.append(
        button(row.status === 'COMPLETED' ? 'Create Pre-Job Plan' : 'Create Provisional Pre-Job Plan',
          () => void act(() => o.onCreatePreJobPlan!(row.id))),
      );
      target.append(record);
    }
  }
  function manual() {
    const asset = catalog.getAssetById('P-101')!;
    const create = async () => {
      if (doc) await service.flushDraft(doc.id);
      duplicate = null;
      await service.createManualAssessment({ assetId: asset.id, equipmentTag: asset.tag, equipmentName: asset.name,
        title: `${asset.tag} virtual assessment`, purpose: '' });
    };
    void act(create);
  }
  function backup() {
    const input = node('input'); input.type = 'file'; input.accept = 'application/json,.json'; input.hidden = true;
    input.onchange = () => {
      const file = input.files?.[0]; input.value = '';
      if (file) void act(async () => {
        const count = await service.importBackup(await file.text());
        feedback.textContent = `Imported ${count} assessment(s).`; render();
      });
    };
    return card('Local backup', node('small', sessionOnly ? ASSESSMENT_MEMORY_FALLBACK_NOTICE : ASSESSMENT_LOCAL_STORAGE_NOTICE),
      button('Export JSON backup', () => void act(async () => {
        const url = URL.createObjectURL(new Blob([await service.exportBackup()], { type: 'application/json' }));
        const a = node('a'); a.href = url; a.download = 'ecooil-assessments.json';
        a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        feedback.textContent = sessionOnly
          ? 'JSON backup downloaded. This is the durable copy — session memory alone will be lost on reload.'
          : 'JSON backup downloaded.';
      })), button('Import JSON backup', () => input.click()), input);
  }
  function drawList() {
    if (duplicate) {
      const match = duplicate;
      const block = card('Assessment already in progress', node('p', 'Resume a linked assessment or explicitly start a separate record.'));
      for (const row of match.rows) block.append(button(`Resume ${row.reference}`, () => void act(async () => {
        duplicate = null; await service.resume(row.id);
      })));
      block.append(button('Start separate assessment', () => void startFromAlert(match.alert, true)));
      body.append(block);
    }
    const filter = node('input'); filter.type = 'search'; filter.value = query; filter.placeholder = 'Title, reference, alert…';
    const status = select(['', ...statuses], statusFilter, v => v ? humanize(v) : 'All statuses');
    const list = node('div', 'Loading register…');
    let rows: readonly AssessmentSummary[] = [];
    filter.oninput = () => { query = filter.value; renderRows(list, rows); };
    status.onchange = () => { statusFilter = status.value; renderRows(list, rows); };
    body.append(card('Assessment register', button('Create manual assessment', manual, 'asm-primary'),
      field('Search assessments', filter), field('Status', status), list), backup());
    void service.list({ assetId: 'P-101' }).then(summaries => {
      if (!disposed && body.contains(list)) { rows = summaries; renderRows(list, rows); }
    }, e => { if (!disposed && body.contains(list)) report(e); });
  }
  function overview(d: MaintenanceAssessment) {
    const block = card('Assessment details', node('small', `${d.reference} · ${d.equipmentTag} · revision ${d.revision} · ${humanize(d.status)}`));
    for (const [key, label] of [['title', 'Title'], ['purpose', 'Purpose'], ['generalNotes', 'General notes']] as const) {
      const input = key === 'title' ? node('input') : node('textarea');
      input.dataset.draft = key; input.readOnly = !editable(d); input.value = pendingText.get(key) ?? d[key];
      input.oninput = () => {
        const value = input.value; pendingText.set(key, value);
        void service.saveDraft(d.id, { [key]: value }).then(() => {
          if (doc?.id === d.id && pendingText.get(key) === value) pendingText.delete(key);
        }, report);
      };
      block.append(field(label, input));
    }
    const priority = select(priorities, d.priority);
    priority.disabled = !editable(d);
    priority.onchange = () => void act(() => service.updateDraft(d.id, { priority: priority.value as AssessmentPriority }));
    block.append(field('Proposed inspection priority', priority), node('small', ASSESSMENT_PRIORITY_NOTICE));
    if (d.status === 'DRAFT') block.append(button('Mark in progress', () => void act(() => service.markInProgress(d.id))));
    body.append(block);
  }
  function drawCurrent() {
    const host = body.querySelector('[data-current]');
    if (!host || !o.telemetry || !doc) return;
    const snaps = o.telemetry.getSnapshots().filter(s => s.assetId === doc!.assetId);
    host.replaceChildren(...snaps.map(s => node('p', `${s.sensorId} · ${reading(s.currentValue, s.unit, s.availability)}`)));
    if (!snaps.length) host.append(node('p', 'No current readings available.'));
  }
  function evidence(d: MaintenanceAssessment) {
    const header = card('Captured evidence · historical', node('p', CAPTURED_EVIDENCE_NOTICE));
    if (editable(d) && o.onCaptureEvidence) header.append(button('Capture current evidence',
      () => void act(() => o.onCaptureEvidence!(d.id))));
    body.append(header);
    if (!d.evidenceSnapshots.length) body.append(node('p', 'No evidence captured in this record.'));
    for (const snap of d.evidenceSnapshots) {
      const block = card(`Capture · ${time(snap.capturedAtMs)}`, node('small',
        `Provider time ${time(snap.providerTimeMs)} · ${snap.dataSource.providerId} · ${snap.configVersion}`));
      if (snap.simulation) block.append(node('small', `${snap.simulation.scenarioId} · run ${snap.simulation.runId} · seed ${snap.simulation.seed}`));
      for (const a of snap.alertRefs) {
        const detail = node('details');
        detail.append(node('summary', `${a.title} · ${a.state} at capture`),
          node('small', `${a.severity} · ${a.ruleId} · ${a.configVersion} · ${a.runKey} · ${a.thresholdText ?? 'No threshold'}`));
        for (const [label, rows] of [['Trigger', a.triggerEvidence], ['Last rule evaluation', a.latestEvidence]] as const) {
          for (const r of rows) detail.append(node('p', `${label}: ${r.sensorId} · ${reading(r.value, r.unit, r.availability)}${r.timestampMs !== null ? ` · ${time(r.timestampMs)}` : ''}`));
        }
        block.append(detail);
      }
      for (const s of snap.sensors) {
        block.append(node('p', `${s.sensorId} · ${reading(s.value, s.unit, s.availability)} · trend ${s.trend?.direction ?? 'unknown'}`),
          node('small', `${s.thresholdText ?? 'No threshold indication'} · ${s.history.points.length}/${s.history.sourcePointCount} historical samples${s.availability !== 'available' && s.lastValidValue !== null ? ` · last valid (historical) ${s.lastValidValue} ${s.unit}` : ''}`));
      }
      for (const area of snap.inspectionAreas) block.append(node('p', `${area.label} — ${area.rationale}`));
      for (const limitation of snap.limitations) block.append(node('small', limitation));
      body.append(block);
    }
    if (o.telemetry) {
      const live = node('div'); live.dataset.current = '';
      body.append(card('Current simulated telemetry · not saved evidence', live)); drawCurrent();
    }
  }
  function components(d: MaintenanceAssessment) {
    for (const c of d.components) {
      const state = select(states, c.state); state.disabled = !editable(d);
      state.onchange = () => void act(() => service.setComponentState(d.id, c.componentId, state.value as ComponentAssessmentState));
      body.append(card(componentName(c.componentId), node('small', c.componentId), field('Review state', state),
        button('Select component', () => o.onFocusComponent?.(c.componentId))));
    }
  }
  function points(d: MaintenanceAssessment) {
    if (!d.inspectionPoints.length) body.append(node('p', 'No suggested inspection points. Alert-based assessments include applicable rule suggestions.'));
    for (const p of d.inspectionPoints) {
      const selected = service.store.getState().selectedInspectionPointId === p.id;
      const block = card(p.title, node('small', `${p.status} · ${humanize(p.source)} · ${p.sensorId ?? 'Equipment level'}`),
        node('p', p.description), node('p', p.reason), node('small', 'Physical verification required'),
        button(selected ? 'Clear point selection' : 'Select point', () => service.store.selectInspectionPoint(selected ? null : p.id)));
      if (editable(d)) block.append(button('Accept', () => void act(() => service.acceptInspectionPoint(d.id, p.id))),
        button('Reject', () => void act(() => service.rejectInspectionPoint(d.id, p.id))));
      body.append(block);
    }
  }
  function annotations(d: MaintenanceAssessment) {
    const session = service.store.getState(), placing = session.mode === 'place_annotation';
    if (markerFilter && !d.annotations.some(a => a.anchor.componentId === markerFilter)) {
      markerFilter = ''; o.onMarkerFilter?.(null);
    }
    const filter = select(['', ...new Set(d.annotations.map(a => a.anchor.componentId))], markerFilter, id => id ? componentName(id) : 'All components');
    filter.onchange = () => { markerFilter = filter.value; o.onMarkerFilter?.(markerFilter || null); render(); };
    const block = card('Component-local annotations', field('Marker filter', filter));
    if (editable(d)) block.append(button(placing ? 'Cancel placement' : 'Place annotation', () => {
      if (!placing) { markerFilter = ''; o.onMarkerFilter?.(null); }
      service.store.setMode(placing ? 'review' : 'place_annotation');
    }, 'asm-primary'));
    block.append(node('p', placing ? 'Placement active: click a visible component surface in the scene.' : 'Markers follow their component in assembled and exploded views.'));
    body.append(block);
    d.annotations.forEach((a, i) => {
      if (markerFilter && a.anchor.componentId !== markerFilter) return;
      const selected = session.selectedAnnotationId === a.id;
      const item = card(`#${i + 1} · ${a.title}`, node('small', `${componentName(a.anchor.componentId)} · ${humanize(a.category)}`),
        node('p', a.text), button(selected ? 'Deselect marker' : 'Select marker', () => service.store.selectAnnotation(selected ? null : a.id)));
      if (selected && editable(d)) {
        const title = node('input'); title.value = a.title;
        const text = node('textarea'); text.value = a.text;
        item.append(field('Marker title', title), field('Marker note', text),
          button('Apply marker changes', () => void act(() => service.updateAnnotation(d.id, a.id, { title: title.value.trim(), text: text.value }))),
          button('Remove marker', () => { if (window.confirm(`Remove marker #${i + 1}?`)) void act(() => service.removeAnnotation(d.id, a.id)); }));
      }
      body.append(item);
    });
  }
  function observations(d: MaintenanceAssessment) {
    if (editable(d)) {
      const category = select([...new Set(OBSERVATION_TEMPLATES.map(t => t.category))], observationDraft.category);
      const template = select(['', ...OBSERVATION_TEMPLATES.map(t => t.id)], observationDraft.template,
        id => OBSERVATION_TEMPLATES.find(t => t.id === id)?.text ?? 'Choose an optional phrase');
      const text = node('textarea'); text.value = observationDraft.text;
      text.oninput = () => { observationDraft.text = text.value; };
      category.onchange = () => { observationDraft.category = category.value; };
      template.onchange = () => {
        observationDraft.template = template.value;
        const t = OBSERVATION_TEMPLATES.find(t => t.id === template.value);
        if (t) { category.value = observationDraft.category = t.category; text.value = observationDraft.text = t.text; }
      };
      const linked = select(['', ...d.inspectionPoints.map(p => p.id)], observationDraft.point ?? service.store.getState().selectedInspectionPointId ?? '',
        id => d.inspectionPoints.find(p => p.id === id)?.title ?? 'No linked point');
      linked.onchange = () => { observationDraft.point = linked.value; };
      body.append(card('Record observation', field('Observation template', template), field('Category', category),
        field('Observation text', text), field('Inspection point', linked),
        button('Add observation', () => void act(async () => {
          if (!text.value.trim()) throw new Error('Enter observation text or select a template.');
          await service.addObservation(d.id, { category: category.value as ObservationCategory, text: text.value.trim(),
            inspectionPointId: linked.value || null, componentId: null, evidenceIds: [] });
          if (doc?.id === d.id) { observationDraft = emptyObservation(); render(); }
        }), 'asm-primary')));
    }
    for (const obs of d.observations) body.append(card(humanize(obs.category), node('p', obs.text), node('small', time(obs.createdAtMs))));
  }
  function summary(d: MaintenanceAssessment) {
    const p = service.computeSummaryProgress(d);
    const block = card('Review progress', node('small', `${d.reference} · revision ${d.revision} · ${humanize(d.status)}`),
      node('p', d.title), node('p', d.purpose), node('small', `Proposed inspection priority: ${humanize(d.priority)}`),
      node('p', `${p.reviewedComponents}/${p.totalComponents} components reviewed · ${p.evidenceSnapshots} evidence captures`),
      node('p', `${p.totalPoints} inspection points: ${p.suggestedPoints} suggested, ${p.acceptedPoints} accepted, ${p.rejectedPoints} rejected`),
      node('p', `${p.annotations} annotations · ${p.observations} observations · ${p.findings} findings · ${p.unresolvedQuestions} unresolved questions`),
      node('small', ASSESSMENT_COMPLETION_NOTICE), node('small', ASSESSMENT_PHYSICAL_VERIFICATION_NOTICE));
    if (editable(d)) block.append(button('Complete virtual assessment', () => {
      if (window.confirm(`${VIRTUAL_PRELIMINARY_ASSESSMENT_NOTICE}\n\n${ASSESSMENT_COMPLETION_NOTICE}\n\nComplete ${d.reference}?`))
        void act(() => service.complete(d.id, true));
    }, 'asm-primary'));
    if (d.status === 'COMPLETED') block.append(button('Reopen assessment', () => {
      const reason = window.prompt('Reason for reopening (the completed revision will be retained):');
      if (reason !== null) void act(() => service.reopen(d.id, reason));
    }));
    if (d.status !== 'ARCHIVED') block.append(button('Archive assessment', () => {
      if (window.confirm(`Archive ${d.reference}? The record will become read-only.`)) void act(() => service.archive(d.id));
    }));
    if (d.status !== 'ARCHIVED' && o.onCreatePreJobPlan) block.append(
      button(d.status === 'COMPLETED' ? 'Create Pre-Job Plan' : 'Create Provisional Pre-Job Plan',
        () => void act(() => o.onCreatePreJobPlan!(d.id)), 'asm-primary'),
    );
    body.append(block);
    if (d.generalNotes) body.append(card('General notes', node('p', d.generalNotes)));
    if (d.dataLimitations.length || d.unresolvedQuestions.length) body.append(card('Limitations and unresolved questions',
      ...[...d.dataLimitations, ...d.unresolvedQuestions].map(v => node('p', v))));
    body.append(card('Lifecycle', ...d.events.map(e => node('p', `${time(e.atMs)} · ${e.message}`))), backup());
  }
  function render() {
    if (!active || disposed) return;
    drawNav(); body.replaceChildren(); saveState();
    renderedId = doc?.id ?? ''; renderedStatus = doc?.status ?? ''; lastTab = tab;
    if (!doc) {
      if (service.store.getState().activeAssessmentId) body.append(node('p', 'Opening assessment…'));
      else drawList();
      return;
    }
    ({ Overview: overview, Evidence: evidence, Components: components, 'Inspection Points': points,
      Annotations: annotations, Observations: observations, Summary: summary })[tab](doc);
  }
  const unsubDoc = observeAssessment(service, next => {
    if (doc?.id !== next?.id) {
      tab = 'Overview'; pendingText.clear(); observationDraft = emptyObservation(); markerFilter = ''; o.onMarkerFilter?.(null);
      if (next) duplicate = null;
    }
    doc = next;
    // A debounce commit must not replace the input under the operator's caret.
    if (active && next && tab === 'Overview' && lastTab === tab && renderedId === next.id && renderedStatus === next.status) {
      for (const el of body.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-draft]')) {
        const key = el.dataset.draft as TextKey, value = pendingText.get(key) ?? next[key];
        if (el.value !== value) el.value = value;
      }
      const priority = body.querySelector('select'); if (priority) priority.value = next.priority;
    } else render();
  }, report);
  const unsubSession = service.store.subscribe((s, prev) => {
    saveState();
    if (s.activeAssessmentId !== prev.activeAssessmentId) feedback.textContent = '';
    if (doc && ((tab === 'Annotations' && (s.mode !== prev.mode || s.selectedAnnotationId !== prev.selectedAnnotationId))
      || (tab === 'Inspection Points' && s.selectedInspectionPointId !== prev.selectedInspectionPointId))) render();
  });
  let telemetryTimer: ReturnType<typeof setTimeout> | null = null;
  const unsubTelemetry = o.telemetry?.subscribe(() => {
    if (active && tab === 'Evidence' && !telemetryTimer)
      telemetryTimer = setTimeout(() => { telemetryTimer = null; if (active && tab === 'Evidence') drawCurrent(); }, 500);
  });
  async function startFromAlert(alert: Alert, force = false) {
    await act(async () => {
      if (!o.startAlert) throw new Error('Evidence capture is unavailable.');
      if (doc) await service.flushDraft(doc.id);
      const result = await o.startAlert(alert, force);
      if (result.kind === 'existing') {
        duplicate = { alert, rows: result.summaries }; service.store.close(); render();
      }
    });
  }
  return {
    startFromAlert, createManual: manual, showError: report, showAnnotations() { tab = 'Annotations'; render(); },
    setActive(value: boolean) {
      if (active === value) return;
      active = value; if (active) render();
    },
    dispose() {
      disposed = true; unsubDoc(); unsubSession(); unsubTelemetry?.();
      if (telemetryTimer) clearTimeout(telemetryTimer);
      root.remove();
    },
  };
}
