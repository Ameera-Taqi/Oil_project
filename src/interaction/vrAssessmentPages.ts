import { OBSERVATION_TEMPLATES } from '../config/assessment/observationTemplates';
import type { Alert } from '../domain/alerts';
import type { AssessmentSummary, MaintenanceAssessment } from '../domain/assessment';
import type { IAssetCatalogProvider } from '../providers/contracts';
import type { AssessmentService } from '../services/assessmentService';
import { editable, errorText, humanize, observeAssessment, type StartAlertAssessment } from '../ui/assessmentPresentation';

export type VrAssessmentPage = 'assessment_list' | 'assessment';
export interface VrAction {
  id: string; label: string; x: number; y: number; w: number; h: number; onTrigger: () => void;
}
interface Options {
  service: AssessmentService;
  catalog: IAssetCatalogProvider;
  startAlert?: StartAlertAssessment;
  change: () => void;
  navigate: (page: VrAssessmentPage) => void;
  selectedComponent: () => string | null;
  sessionOnly?: boolean;
}
const ROWS = 5;

/** Canvas-only controls: no DOM prompt, XR keyboard, or speech dependency. */
export class VrAssessmentPages {
  private doc: MaintenanceAssessment | null = null;
  private rows: readonly AssessmentSummary[] = [];
  private listPage = 0;
  private template = 0;
  private capture = 0;
  private section: 'overview' | 'evidence' | 'points' = 'overview';
  private linked: Alert | null = null;
  private pending = false;
  private message = '';
  private version = 0;
  private disposed = false;
  private readonly unsubs: (() => void)[];
  constructor(private readonly o: Options) {
    this.unsubs = [observeAssessment(o.service, doc => {
      if (doc?.id !== this.doc?.id) { this.capture = 0; this.section = 'overview'; this.template = 0; }
      this.doc = doc; this.o.change();
    }, e => this.showError(e)), o.service.store.subscribe((s, prev) => {
      if (s.mode !== prev.mode || s.selectedInspectionPointId !== prev.selectedInspectionPointId ||
        s.selectedAnnotationId !== prev.selectedAnnotationId || s.validationMessages.length) o.change();
    })];
  }
  showError(error: unknown) { this.message = errorText(error); this.o.change(); }
  enterList() {
    this.listPage = 0;
    if (this.linked) return;
    const generation = ++this.version;
    void this.o.service.list({ assetId: 'P-101' }).then(rows => {
      if (generation === this.version) { this.rows = rows; this.o.change(); }
    }, e => { if (generation === this.version) this.showError(e); });
  }
  private async run(f: () => Promise<void>) {
    if (this.pending) return;
    this.pending = true; this.message = '';
    try { await f(); } catch (e) { this.message = errorText(e); }
    finally { this.pending = false; if (!this.disposed) this.o.change(); }
  }
  startFromAlert(alert: Alert, forceNew = false) {
    void this.run(async () => {
      this.o.navigate('assessment_list'); // Errors and duplicate choices are readable inside XR.
      if (!this.o.startAlert) throw new Error('Evidence capture unavailable.');
      const result = await this.o.startAlert(alert, forceNew);
      if (this.disposed) return;
      if (result.kind === 'existing') {
        ++this.version; this.linked = alert; this.rows = result.summaries; this.listPage = 0;
        this.o.navigate('assessment_list');
      } else {
        this.linked = null; this.o.navigate('assessment');
      }
    });
  }
  private point() {
    const id = this.o.service.store.getState().selectedInspectionPointId;
    return this.doc?.inspectionPoints.find(p => p.id === id) ?? this.doc?.inspectionPoints[0];
  }
  actions(page: VrAssessmentPage): VrAction[] {
    const actions: VrAction[] = [];
    const add = (id: string, label: string, x: number, y: number, w: number, fn: () => void) =>
      actions.push({ id: `asm_${id}`, label, x, y, w, h: 48, onTrigger: fn });
    const { service, navigate } = this.o;
    if (page === 'assessment_list') {
      this.rows.slice(this.listPage * ROWS, (this.listPage + 1) * ROWS).forEach((row, i) => {
        add(row.id, `${row.reference} · ${humanize(row.status)} · ${row.title}`, 28, 268 + i * 58, 966, () => {
          void this.run(async () => { await service.resume(row.id); this.linked = null; navigate('assessment'); });
        });
      });
      if (this.listPage > 0) add('prev', '◀ Previous', 28, 570, 210, () => { this.listPage--; this.o.change(); });
      if ((this.listPage + 1) * ROWS < this.rows.length) add('next', 'Next ▶', 250, 570, 210, () => { this.listPage++; this.o.change(); });
      if (this.linked) {
        add('separate', 'Start separate assessment', 28, 640, 465, () => this.startFromAlert(this.linked!, true));
        add('all', 'Show all records', 515, 640, 465, () => { this.linked = null; this.enterList(); });
      } else add('new', 'Create manual assessment', 28, 640, 465, () => void this.run(async () => {
        const asset = this.o.catalog.getAssetById('P-101')!;
        await service.createManualAssessment({ assetId: asset.id, equipmentName: asset.name, equipmentTag: asset.tag,
          title: `${asset.tag} virtual assessment`, purpose: 'Review equipment in the virtual model.' });
        navigate('assessment');
      }));
      return actions;
    }
    add('list', '◀ Register', 28, 178, 200, () => { this.linked = null; navigate('assessment_list'); });
    const d = this.doc;
    if (!d) return actions;
    (['overview', 'evidence', 'points'] as const).forEach((s, i) =>
      add(s, s[0].toUpperCase() + s.slice(1), 242 + i * 252, 178, 236, () => {
        this.section = s;
        if (s !== 'overview' && service.store.getState().mode === 'place_annotation') service.store.setMode('review');
        this.o.change();
      }));
    if (this.section === 'points' && d.inspectionPoints.length) {
      const p = this.point()!;
      const index = d.inspectionPoints.indexOf(p);
      const cycle = (n: number) => service.store.selectInspectionPoint(d.inspectionPoints[(index + d.inspectionPoints.length + n) % d.inspectionPoints.length].id);
      add('pp', '◀ Point', 28, 490, 190, () => cycle(-1)); add('np', 'Point ▶', 234, 490, 190, () => cycle(1));
      if (editable(d)) {
        add('accept', 'Accept', 450, 490, 240, () => void this.run(async () => { await service.acceptInspectionPoint(d.id, p.id); }));
        add('reject', 'Reject', 708, 490, 240, () => void this.run(async () => { await service.rejectInspectionPoint(d.id, p.id); }));
      }
    }
    if (this.section === 'evidence' && d.evidenceSnapshots.length > 1)
      add('capture', 'Next historical capture ▶', 28, 660, 450, () => { this.capture = (this.capture + 1) % d.evidenceSnapshots.length; this.o.change(); });
    if (this.section === 'overview' && editable(d)) {
      const cycleTemplate = (n: number) => {
        this.template = (this.template + OBSERVATION_TEMPLATES.length + n) % OBSERVATION_TEMPLATES.length; this.o.change();
      };
      add('prev_template', '◀ Phrase', 28, 568, 210, () => cycleTemplate(-1));
      add('next_template', 'Phrase ▶', 250, 568, 210, () => cycleTemplate(1));
      add('add_template', 'Add observation', 480, 568, 510, () => void this.run(async () => {
        const t = OBSERVATION_TEMPLATES[this.template];
        await service.addObservation(d.id, { text: t.text, category: t.category, componentId: this.o.selectedComponent(),
          inspectionPointId: service.store.getState().selectedInspectionPointId, evidenceIds: [] });
        this.message = 'Observation saved.';
      }));
      const placing = service.store.getState().mode === 'place_annotation';
      add('place', placing ? 'Cancel placement' : 'Place annotation', 28, 664, 460, () => service.store.setMode(placing ? 'review' : 'place_annotation'));
    }
    return actions;
  }
  draw(ctx: CanvasRenderingContext2D, page: VrAssessmentPage) {
    const line = (text: string, y: number, accent = false) => {
      ctx.fillStyle = accent ? '#a7f3d0' : '#e2e8f0'; ctx.font = `${accent ? 'bold ' : ''}24px system-ui, sans-serif`;
      ctx.fillText(text, 32, y, 950);
    };
    if (page === 'assessment_list') {
      line(this.linked ? 'Linked drafts · resume or start separately' : 'Virtual assessment register', 210, true);
      line(this.rows.length ? `${this.rows.length} record(s) · page ${this.listPage + 1}` : 'No assessments in this register.', 246);
    } else if (this.doc) {
      const d = this.doc, s = this.o.service.store.getState();
      line(`${d.reference} · ${humanize(d.status)} · rev ${d.revision}`, 273, true);
      if (this.section === 'overview') {
        line(d.title, 317); line(d.purpose || 'Purpose not entered.', 353);
        const p = this.o.service.computeSummaryProgress(d);
        line(`${p.reviewedComponents}/${p.totalComponents} reviewed · ${p.totalPoints} points · ${p.annotations} pins · ${p.observations} notes`, 399);
        if (editable(d)) {
          line('Observation templates · free text available on desktop only', 465, true);
          line(OBSERVATION_TEMPLATES[this.template].text, 518);
        }
        const pin = d.annotations.find(a => a.id === s.selectedAnnotationId);
        if (pin) line(`Selected pin: ${pin.title} · ${pin.anchor.componentId}`, 650);
      } else if (this.section === 'evidence') {
        const snap = d.evidenceSnapshots[this.capture] ?? d.evidenceSnapshots[0];
        line('Captured historical evidence · not current telemetry', 325, true);
        if (!snap) line('No evidence captured.', 372);
        else {
          line(`${new Date(snap.capturedAtMs).toLocaleString()} · ${snap.configVersion} · ${snap.dataSource.providerId}`, 371);
          snap.sensors.slice(0, 5).forEach((item, i) =>
            line(`${item.sensorId} · ${item.value === null ? '—' : Number(item.value.toFixed(3))} ${item.unit} · ${item.availability}`, 421 + i * 42));
        }
      } else {
        const p = this.point(); line(p ? `${p.status} · ${p.title}` : 'No inspection points in this assessment.', 330, true);
        if (p) { line(p.description, 382); line(p.reason, 430); }
      }
      if (s.mode === 'place_annotation') line('PLACE ANNOTATION · aim at a component surface and pull Trigger.', 754, true);
    } else line('No assessment open. Select a record from the register.', 320);
    const error = this.o.service.store.getState().validationMessages.join(' · ');
    const status = this.pending ? 'Working…' : error || this.message;
    if (status || this.o.sessionOnly) {
      line([status, this.o.sessionOnly
        ? 'WARNING: session memory only — records lost on reload. Export JSON backup on desktop.'
        : ''].filter(Boolean).join(' · '), 803);
    }
  }
  dispose() { this.disposed = true; ++this.version; this.unsubs.forEach(u => u()); }
}
