import { PRE_JOB_PREPARATION_NOTICE } from '../domain/preJobPlan';
import type { PreJobPlan, PreJobPlanSummary } from '../domain/preJobPlan';
import type { ChecklistItemStatus } from '../domain/preparationChecklist';
import type { PreJobPlanningService } from '../services/preJobPlanningService';
import { errorText, humanize } from '../ui/assessmentPresentation';
import type { VrAction } from './vrAssessmentPages';

export type VrPlanningPage = 'planning_list' | 'planning';
type Section = 'overview' | 'tools' | 'spares' | 'checklist' | 'outstanding' | 'report';

interface Options {
  readonly service: PreJobPlanningService;
  readonly change: () => void;
  readonly navigate: (page: VrPlanningPage) => void;
  readonly sessionOnly?: boolean;
}

const ROWS = 5;
const sections: readonly Section[] = ['overview', 'tools', 'spares', 'checklist', 'outstanding', 'report'];
const mutable = (plan: PreJobPlan) => plan.status !== 'FINALIZED' && plan.status !== 'ARCHIVED';

/** Compact controller-ray planning UI. Free-text and full report layout remain desktop responsibilities. */
export class VrPlanningPages {
  private doc: PreJobPlan | null = null;
  private rows: readonly PreJobPlanSummary[] = [];
  private listPage = 0;
  private sectionIndex = 0;
  private suggestionIndex = 0;
  private checklistIndex = 0;
  private pending = false;
  private message = '';
  private version = 0;
  private disposed = false;
  private readonly unsubscribe: () => void;

  constructor(private readonly o: Options) {
    this.unsubscribe = o.service.store.subscribe((state, previous) => {
      if (state.activePlanId !== previous.activePlanId || state.lastSavedAtMs !== previous.lastSavedAtMs)
        this.loadCurrent();
    });
    this.loadCurrent();
  }

  private loadCurrent() {
    const id = this.o.service.store.getState().activePlanId;
    const version = ++this.version;
    if (!id) {
      this.doc = null;
      this.o.change();
      return;
    }
    void this.o.service.get(id).then(doc => {
      if (!this.disposed && version === this.version) {
        const changed = doc?.id !== this.doc?.id;
        this.doc = doc;
        if (changed) {
          this.sectionIndex = 0;
          this.suggestionIndex = 0;
          this.checklistIndex = 0;
        }
        this.o.change();
      }
    }, error => this.showError(error));
  }

  showError(error: unknown) {
    this.message = errorText(error);
    this.o.change();
  }

  enterList() {
    this.listPage = 0;
    const version = ++this.version;
    void this.o.service.list({ assetId: 'P-101' }).then(rows => {
      if (!this.disposed && version === this.version) {
        this.rows = rows;
        this.o.change();
      }
    }, error => this.showError(error));
  }

  private async run(work: () => Promise<unknown>) {
    if (this.pending) return;
    this.pending = true;
    this.message = '';
    try { await work(); } catch (error) { this.message = errorText(error); }
    finally {
      this.pending = false;
      if (!this.disposed) {
        this.loadCurrent();
        this.o.change();
      }
    }
  }

  actions(page: VrPlanningPage): VrAction[] {
    const actions: VrAction[] = [];
    const add = (id: string, label: string, x: number, y: number, w: number, action: () => void) =>
      actions.push({ id: `pln_${id}`, label, x, y, w, h: 48, onTrigger: action });
    if (page === 'planning_list') {
      this.rows.slice(this.listPage * ROWS, (this.listPage + 1) * ROWS).forEach((row, index) => {
        add(row.id, `${row.reference} · ${humanize(row.status)} · ${row.title}`, 28, 268 + index * 58, 966, () => {
          void this.run(async () => {
            await this.o.service.resume(row.id);
            this.o.navigate('planning');
          });
        });
      });
      if (this.listPage > 0) add('prev', '◀ Previous', 28, 570, 210, () => { this.listPage--; this.o.change(); });
      if ((this.listPage + 1) * ROWS < this.rows.length)
        add('next', 'Next ▶', 250, 570, 210, () => { this.listPage++; this.o.change(); });
      return actions;
    }

    add('list', '◀ Plan list', 28, 178, 200, () => this.o.navigate('planning_list'));
    const doc = this.doc;
    if (!doc) return actions;
    add('prev_section', '◀ Section', 242, 178, 180, () => {
      this.sectionIndex = (this.sectionIndex + sections.length - 1) % sections.length;
      this.o.change();
    });
    add('next_section', 'Section ▶', 436, 178, 180, () => {
      this.sectionIndex = (this.sectionIndex + 1) % sections.length;
      this.o.change();
    });
    const section = sections[this.sectionIndex];
    if (section === 'tools') {
      const suggestions = doc.resourceSuggestions.filter(item => item.kind === 'tool');
      if (suggestions.length) {
        const current = suggestions[this.suggestionIndex % suggestions.length];
        add('prev_tool', '◀ Tool', 28, 630, 190, () => {
          this.suggestionIndex = (this.suggestionIndex + suggestions.length - 1) % suggestions.length;
          this.o.change();
        });
        add('next_tool', 'Tool ▶', 234, 630, 190, () => {
          this.suggestionIndex = (this.suggestionIndex + 1) % suggestions.length;
          this.o.change();
        });
        if (current.status === 'PENDING' && mutable(doc)) {
          add('accept_tool', 'Accept', 450, 630, 240,
            () => void this.run(() => this.o.service.acceptSuggestion(doc.id, current.id)));
          add('reject_tool', 'Reject', 708, 630, 240,
            () => void this.run(() => this.o.service.rejectSuggestion(doc.id, current.id)));
        }
      }
    } else if (section === 'checklist' && doc.checklist.items.length) {
      const item = doc.checklist.items[this.checklistIndex % doc.checklist.items.length];
      add('prev_check', '◀ Item', 28, 570, 190, () => {
        this.checklistIndex = (this.checklistIndex + doc.checklist.items.length - 1) % doc.checklist.items.length;
        this.o.change();
      });
      add('next_check', 'Item ▶', 234, 570, 190, () => {
        this.checklistIndex = (this.checklistIndex + 1) % doc.checklist.items.length;
        this.o.change();
      });
      if (mutable(doc)) {
        const set = (status: ChecklistItemStatus) =>
          void this.run(() => this.o.service.updateChecklistItem(doc.id, item.id, status));
        add('check_progress', 'In progress', 28, 650, 220, () => set('IN_PROGRESS'));
        add('check_complete', 'Complete as reported', 264, 650, 310, () => set('COMPLETED_AS_REPORTED'));
        add('check_blocked', 'Blocked', 590, 650, 190, () => set('BLOCKED'));
        add('check_reset', 'Reset', 796, 650, 170, () => set('NOT_STARTED'));
      }
    }
    return actions;
  }

  draw(ctx: CanvasRenderingContext2D, page: VrPlanningPage) {
    const line = (text: string, y: number, accent = false, size = 24) => {
      ctx.fillStyle = accent ? '#a7f3d0' : '#e2e8f0';
      ctx.font = `${accent ? 'bold ' : ''}${size}px system-ui, sans-serif`;
      ctx.fillText(text, 32, y, 950);
    };
    if (page === 'planning_list') {
      line('Pre-job planning register', 210, true);
      line(this.rows.length ? `${this.rows.length} plan(s) · page ${this.listPage + 1}` : 'No plans in this register.', 246);
    } else if (this.doc) {
      const doc = this.doc;
      const section = sections[this.sectionIndex];
      line(`${doc.reference} · ${humanize(doc.status)} · rev ${doc.revision}`, 273, true);
      line(`${this.sectionIndex + 1}/${sections.length} · ${humanize(section)}`, 312, true, 20);
      if (section === 'overview') {
        const readiness = this.o.service.computeReadiness(doc);
        line(doc.title, 360);
        line(`${doc.equipmentTag} · priority ${humanize(doc.proposedInspectionPriority)} · ${humanize(readiness.classification)}`, 405);
        line(`${doc.tools.length} tools · ${doc.spareParts.length} potential parts · ${readiness.outstandingRequirements.length} outstanding`, 450);
        line(doc.sourceAssessmentIsProvisional ? 'PROVISIONAL SOURCE ASSESSMENT' : `Source assessment revision ${doc.sourceAssessmentRevision}`, 505, true);
      } else if (section === 'tools') {
        const suggestions = doc.resourceSuggestions.filter(item => item.kind === 'tool');
        const current = suggestions[this.suggestionIndex % Math.max(1, suggestions.length)];
        line(`${doc.tools.length} selected · ${suggestions.length} suggestions`, 355, true);
        if (!current) line('No tool suggestions.', 410);
        else {
          line(`${humanize(current.status)} · ${current.name}`, 410);
          line(current.rationale[0] ?? 'Preparation suggestion.', 460);
          line(`Suggested quantity ${current.suggestedQuantity} · availability requires verification`, 510);
        }
      } else if (section === 'spares') {
        line('Potential spare parts · never confirmed replacements', 355, true);
        const suggestions = doc.resourceSuggestions.filter(item => item.kind === 'spare_part');
        line(`${doc.spareParts.length} selected · ${suggestions.length} suggestions`, 405);
        doc.spareParts.slice(0, 5).forEach((item, index) =>
          line(`${item.name} · qty ${item.quantity} · ${humanize(item.compatibilityStatus)}`, 455 + index * 42, false, 21));
        if (!doc.spareParts.length) line('No potential spare parts selected.', 455);
      } else if (section === 'checklist') {
        const item = doc.checklist.items[this.checklistIndex % Math.max(1, doc.checklist.items.length)];
        line(`${doc.checklist.items.length} preparation checklist item(s)`, 355, true);
        if (!item) line('No checklist items.', 410);
        else {
          line(`${this.checklistIndex + 1}/${doc.checklist.items.length} · ${humanize(item.status)} · ${item.category}`, 410);
          line(item.title, 460);
          line(item.description, 510, false, 20);
        }
      } else if (section === 'outstanding') {
        const readiness = this.o.service.computeReadiness(doc);
        line(`${humanize(readiness.classification)} · ${readiness.outstandingRequirements.length} outstanding`, 355, true);
        readiness.outstandingRequirements.slice(0, 7).forEach((item, index) =>
          line(`• ${item.title} — ${item.reason}`, 405 + index * 45, false, 20));
        if (!readiness.outstandingRequirements.length) line('No outstanding preparation requirements recorded.', 405);
      } else {
        const readiness = this.o.service.computeReadiness(doc);
        line('Report summary · full A4 preview is desktop-only', 355, true);
        line(`${doc.reference} · ${doc.title}`, 410);
        line(`${doc.tools.length} tools · ${doc.spareParts.length} potential parts`, 455);
        line(`${readiness.completedRequiredItems}/${readiness.totalRequiredItems} required checklist items complete as reported`, 500);
        line(`${readiness.outstandingRequirements.length} outstanding requirement(s)`, 545);
        line(PRE_JOB_PREPARATION_NOTICE, 610, true, 18);
      }
    } else line('No plan open. Select a record from the planning register.', 320);

    const status = this.pending ? 'Working…' : this.message;
    if (status || this.o.sessionOnly) line([status, this.o.sessionOnly
      ? 'WARNING: session memory only — plans are lost on reload.'
      : ''].filter(Boolean).join(' · '), 803, false, 18);
  }

  dispose() {
    this.disposed = true;
    ++this.version;
    this.unsubscribe();
  }
}
