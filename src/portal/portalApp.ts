import type { ApplicationContext } from '../app/applicationContext';
import { createRouter, routeToHash, type PortalRoute } from '../app/router';
import { navigateToOilfield } from '../app/navigate';
import { BRAND, portalTitle } from '../config/branding.js';
import { badge, button, clear, el, emptyState, metricCard, pageHeader } from '../design-system/dom';
import { installHoverTips } from '../ui/hoverTip';
import { computeDashboardMetrics } from './metrics';
import { encodeWorkspaceBackup } from '../providers/planning/workspaceBackup';
import { encodeAssessmentBackup } from '../providers/assessment/assessmentRepository';
import type { ReportSnapshot } from '../domain/preJobReport';
import './styles/portal.css';

async function exportPdf(snapshot: ReportSnapshot): Promise<void> {
  const { downloadReportPdf } = await import('../services/pdfExportService');
  await downloadReportPdf(snapshot);
}

const DISCLAIMERS = [
  'SIMULATED TELEMETRY — NOT LIVE INDUSTRIAL DATA',
  'ILLUSTRATIVE MONITORING LIMITS — NOT ENGINEERING APPROVED',
  'VIRTUAL PRELIMINARY ASSESSMENT — PHYSICAL VERIFICATION REQUIRED',
  'PRE-JOB PREPARATION DOCUMENT — NOT MAINTENANCE AUTHORIZATION',
];

type NavItem = { href: string; label: string; match: (r: PortalRoute) => boolean };

const NAV: NavItem[] = [
  { href: '#/dashboard', label: 'Dashboard', match: r => r.name === 'dashboard' },
  { href: '#/assets', label: 'Assets', match: r => r.name === 'assets' || r.name === 'asset' },
  { href: '#/monitoring', label: 'Monitoring', match: r => r.name === 'monitoring' },
  { href: '#/alerts', label: 'Alerts', match: r => r.name === 'alerts' },
  { href: '#/assessments', label: 'Assessments', match: r => r.name === 'assessments' || r.name === 'assessment' },
  { href: '#/planning', label: 'Planning', match: r => r.name === 'planning' || r.name === 'plan' },
  { href: '#/resources/tools', label: 'Tools', match: r => r.name === 'tools' },
  { href: '#/resources/spare-parts', label: 'Spare Parts', match: r => r.name === 'spare-parts' },
  { href: '#/reports', label: 'Reports', match: r => r.name === 'reports' || r.name === 'report' },
  { href: '#/oilfield', label: 'Virtual Oilfield', match: r => r.name === 'oilfield' },
  { href: '#/settings', label: 'Settings', match: r => r.name === 'settings' },
  { href: '#/about', label: 'About', match: r => r.name === 'about' },
];

function severityTone(sev: string) {
  if (sev === 'CRITICAL') return 'danger' as const;
  if (sev === 'INSPECTION_REQUIRED' || sev === 'MONITOR') return 'warn' as const;
  if (sev === 'NORMAL') return 'ok' as const;
  return 'neutral' as const;
}

export function createPortalApp(ctx: ApplicationContext, host: HTMLElement) {
  installHoverTips(document);
  const root = el('div', 'eo-portal-root');
  const side = el('aside', 'eo-side');
  const brand = el('div', 'eo-side-brand');
  brand.append(el('strong', '', BRAND.name), el('span', '', 'Maintenance Portal'), el('span', '', BRAND.product));
  const nav = el('nav', 'eo-nav');
  nav.setAttribute('aria-label', 'Primary');
  for (const item of NAV) {
    const a = el('a', '', item.label);
    a.href = item.href;
    a.dataset.nav = item.href;
    nav.append(a);
  }
  const foot = el('div', 'eo-side-foot');
  foot.append(
    el('div', '', `v${BRAND.version}`),
    el('div', '', BRAND.disclaimer),
    button('Collapse menu', () => root.classList.toggle('collapsed'), { tip: 'Collapse or expand sidebar navigation' }),
  );
  side.append(brand, nav, foot);

  const main = el('div', 'eo-main');
  const top = el('div', 'eo-top');
  const crumbs = el('div', 'eo-crumbs', 'Maintenance Portal');
  const sim = el('div', 'eo-top-sim', 'SIMULATED DEMONSTRATION');
  top.append(crumbs, sim);
  const content = el('div', 'eo-content');
  content.setAttribute('role', 'main');
  main.append(top, content);
  root.append(side, main);
  host.append(root);

  const markNav = (route: PortalRoute) => {
    for (const a of nav.querySelectorAll('a')) {
      const item = NAV.find(n => n.href === a.getAttribute('href'));
      const current = item ? item.match(route) : false;
      if (current) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
  };

  async function render(route: PortalRoute) {
    document.documentElement.classList.add('eo-portal-mode');
    document.documentElement.classList.remove('eo-oilfield-mode');
    document.title = portalTitle(route.name === 'not-found' ? 'Not found' : route.name);
    markNav(route);
    crumbs.textContent = `EcoOil / ${route.name}`;
    clear(content);
    content.append(el('div', 'eo-disclaimer', DISCLAIMERS.join(' · ')));
    try {
      if (route.name === 'dashboard') await renderDashboard();
      else if (route.name === 'assets') await renderAssets();
      else if (route.name === 'asset') await renderAsset(route.assetId);
      else if (route.name === 'monitoring') await renderMonitoring();
      else if (route.name === 'alerts') await renderAlerts();
      else if (route.name === 'assessments') await renderAssessments();
      else if (route.name === 'assessment') await renderAssessment(route.id);
      else if (route.name === 'planning') await renderPlans();
      else if (route.name === 'plan') await renderPlan(route.id);
      else if (route.name === 'tools') renderTools();
      else if (route.name === 'spare-parts') renderSpares();
      else if (route.name === 'reports') await renderReports();
      else if (route.name === 'report') await renderReport(route.id);
      else if (route.name === 'settings') await renderSettings();
      else if (route.name === 'about') renderAbout();
      else if (route.name === 'oilfield') content.append(el('p', '', 'Opening virtual oilfield…'));
      else content.append(emptyState('Page not found', `No portal page matches this route.`, button('Go to dashboard', () => { location.hash = '#/dashboard'; })));
    } catch (error) {
      content.append(emptyState('Unable to load page', error instanceof Error ? error.message : String(error)));
    }
  }

  async function renderDashboard() {
    const metrics = await computeDashboardMetrics(ctx);
    content.append(pageHeader('Maintenance Overview', 'Actual local workspace state for mechanical maintenance preparation.', [
      button('Open Virtual Oilfield', () => navigateToOilfield({ asset: 'P-101' }), { primary: true, tip: 'Enter the EcoOil virtual oilfield (Three.js / WebXR)' }),
      button('P-101 details', () => { location.hash = '#/assets/P-101'; }),
    ]));
    const grid = el('div', 'eo-grid');
    grid.append(
      metricCard('Monitored twins', metrics.monitoredAssets, 'P-101 only — environmental equipment is not counted'),
      metricCard('Active alerts', metrics.activeAlerts, 'Active + acknowledged'),
      metricCard('Critical alerts', metrics.criticalAlerts),
      metricCard('Unavailable sensors', metrics.unavailableSensors),
      metricCard('Draft assessments', metrics.draftAssessments),
      metricCard('Completed assessments', metrics.completedAssessments),
      metricCard('Active plans', metrics.activePlans),
      metricCard('Finalized plans', metrics.finalizedPlans),
      metricCard('Saved reports', metrics.reportCount),
      metricCard('Outstanding requirements', metrics.outstandingRequirements, 'Across non-finalized plans'),
    );
    content.append(grid);

    const condition = ctx.monitoring.getState().asset;
    const condCard = el('section', 'eo-card');
    condCard.append(
      el('h2', '', 'P-101 condition overview'),
      el('p', '', `P-101 · overall ${condition?.overallSeverity ?? 'CANNOT_EVALUATE'} · evaluated ${condition ? new Date(condition.lastEvaluationMs).toLocaleString() : 'n/a'}`),
      badge(String(condition?.overallSeverity ?? 'CANNOT_EVALUATE'), severityTone(String(condition?.overallSeverity ?? 'CANNOT_EVALUATE'))),
      el('p', 'eo-muted', 'Condition indicators are simulated and illustrative — not equipment safety certification.'),
    );
    const actions = el('div', 'eo-page-actions');
    actions.append(
      button('Monitoring', () => { location.hash = '#/monitoring'; }),
      button('Alerts', () => { location.hash = '#/alerts'; }),
      button('Start assessment', () => navigateToOilfield({ asset: 'P-101', panel: 'assessment' }), { tip: 'Open oilfield assessment workspace for P-101' }),
    );
    condCard.append(actions);
    content.append(condCard);

    const entry = el('section', 'eo-oilfield-card');
    const copy = el('div', 'copy');
    copy.append(
      el('h2', '', 'Virtual Oilfield'),
      el('p', '', 'Desktop exploration and immersive WebXR for P-101 virtual inspection. Shares the same assessment, planning and monitoring services as this portal.'),
      button('Enter Virtual Oilfield', () => navigateToOilfield({ asset: 'P-101' }), { primary: true }),
    );
    const img = el('img') as HTMLImageElement;
    img.alt = 'EcoOil virtual oilfield — captured application view';
    img.src = '/docs/screenshots/phase7/02_planning_overview.png';
    img.onerror = () => { img.remove(); };
    entry.append(copy, img);
    content.append(entry);

    const activity = el('section', 'eo-card');
    activity.append(el('h2', '', 'Recent activity'));
    const list = el('ul', 'eo-list');
    const alerts = [...ctx.monitoring.alerts.store.getState().alerts]
      .sort((a, b) => b.lastUpdatedMs - a.lastUpdatedMs).slice(0, 6);
    if (!alerts.length) activity.append(emptyState('No recent alert activity', 'Run a simulation scenario to generate monitoring events.'));
    else {
      for (const alert of alerts) {
        const li = el('li');
        li.append(el('span', '', `${alert.title} · ${alert.state}`), el('span', 'eo-muted', new Date(alert.lastUpdatedMs).toLocaleString()));
        list.append(li);
      }
      activity.append(list);
    }
    content.append(activity);
  }

  async function renderAssets() {
    content.append(pageHeader('Asset Registry', 'Canonical catalog assets. Only P-101 is a fully interactive monitored digital twin.'));
    const asset = ctx.catalog.getAssetById('P-101');
    const wrap = el('div', 'eo-table-wrap');
    const table = el('table', 'eo-table');
    table.innerHTML = `<thead><tr><th>Tag</th><th>Name</th><th>Type</th><th>Location</th><th>Monitoring</th><th></th></tr></thead>`;
    const body = el('tbody');
    if (asset) {
      const tr = el('tr');
      tr.innerHTML = `<td>${asset.tag}</td><td>${asset.name}</td><td>Centrifugal pump</td><td>${asset.zoneId} / ${asset.parentSkidId}</td><td>Monitored twin</td>`;
      const td = el('td');
      td.append(button('Open', () => { location.hash = '#/assets/P-101'; }, { primary: true }));
      tr.append(td);
      body.append(tr);
    }
    table.append(body);
    wrap.append(table);
    content.append(wrap);
    content.append(el('p', 'eo-muted', 'Environmental pumpjacks, tanks and separators are scene context only — not fully implemented digital twins.'));
  }

  async function renderAsset(assetId: string) {
    const asset = ctx.catalog.getAssetById(assetId);
    if (!asset) {
      content.append(emptyState('Asset not found', `No catalog asset matches ${assetId}.`, button('Asset registry', () => { location.hash = '#/assets'; })));
      return;
    }
    content.append(pageHeader(`${asset.tag} · ${asset.name}`, `${asset.zoneId} / ${asset.parentSkidName} · Mechanical maintenance digital twin`, [
      button('Virtual Oilfield', () => navigateToOilfield({ asset: 'P-101', sensors: '1' }), { primary: true }),
      button('Monitoring', () => { location.hash = '#/monitoring'; }),
      button('Assessments', () => { location.hash = '#/assessments'; }),
    ]));
    const comps = ctx.catalog.getComponentsForAsset(asset.id);
    const sensors = ctx.catalog.getSensorsForAsset(asset.id);
    const card = el('section', 'eo-card');
    card.append(el('h2', '', 'Equipment identity'), el('p', '', `Asset ID ${asset.id} · Tag ${asset.tag}`), el('p', 'eo-muted', asset.technicalDescription || BRAND.disclaimer));
    content.append(card);
    const dir = el('section', 'eo-card');
    dir.append(el('h2', '', `Components (${comps.length})`));
    const wrap = el('div', 'eo-table-wrap');
    const table = el('table', 'eo-table');
    table.innerHTML = '<thead><tr><th>Component</th><th>ID</th><th>Purpose</th></tr></thead>';
    const tbody = el('tbody');
    for (const c of comps) {
      const tr = el('tr');
      tr.innerHTML = `<td>${c.name}</td><td><code>${c.id}</code></td><td>${c.mechanicalPurpose}</td>`;
      tbody.append(tr);
    }
    table.append(tbody);
    wrap.append(table);
    dir.append(wrap);
    content.append(dir);
    content.append(el('p', 'eo-muted', `Sensor channels configured for monitoring: ${sensors.length}.`));
  }

  async function renderMonitoring() {
    content.append(pageHeader('Condition Monitoring', 'Five P-101 simulated sensor channels — not live industrial data.', [
      button('Oilfield telemetry', () => navigateToOilfield({ asset: 'P-101', panel: 'telemetry', sensors: '1' }), { primary: true }),
    ]));
    const snapshots = ctx.telemetry.getSnapshots();
    const wrap = el('div', 'eo-table-wrap');
    const table = el('table', 'eo-table');
    table.innerHTML = '<thead><tr><th>Sensor</th><th>Value</th><th>Unit</th><th>Availability</th><th>Condition</th><th>Updated</th><th>15m sampled stats</th></tr></thead>';
    const body = el('tbody');
    const cond = ctx.monitoring.getState().sensors;
    const now = ctx.telemetry.getState().referenceTimeMs ?? Date.now();
    for (const s of snapshots) {
      const def = ctx.catalog.getSensorById(s.sensorId);
      const c = cond.get(s.sensorId);
      const history = ctx.telemetry.getHistory(s.sensorId);
      const windowMs = 15 * 60 * 1000;
      const samples = history.filter(sample => sample.timestampMs >= now - windowMs && sample.value !== null);
      const values = samples.map(sample => sample.value as number);
      const stats = values.length
        ? `n=${values.length} min=${Math.min(...values).toFixed(2)} max=${Math.max(...values).toFixed(2)} avg=${(values.reduce((a: number, b: number) => a + b, 0) / values.length).toFixed(2)}`
        : 'No usable samples in window';
      const tr = el('tr');
      const value = s.availability === 'available' && s.latest ? String(s.latest.value) : '—';
      tr.innerHTML = `<td>${def?.label ?? s.sensorId}</td><td>${value}</td><td>${def?.unit ?? ''}</td><td>${s.availability}</td><td>${c?.severity ?? 'n/a'}</td><td>${s.latest ? new Date(s.latest.sourceTimestampMs).toLocaleString() : '—'}</td><td>${stats}</td>`;
      body.append(tr);
    }
    table.append(body);
    wrap.append(table);
    content.append(wrap);
    content.append(el('p', 'eo-muted', 'Statistics use sampled historical buffers (not interpolated). Missing gaps remain gaps. Full charts remain in the virtual oilfield telemetry panel.'));
  }

  async function renderAlerts() {
    content.append(pageHeader('Alert Center', 'Explainable rule-based indications from the demonstration monitoring engine.', [
      button('Open in oilfield', () => navigateToOilfield({ asset: 'P-101', panel: 'alerts', scenario: 'B', speed: '5' }), { primary: true }),
    ]));
    const toolbar = el('div', 'eo-toolbar');
    const search = el('input') as HTMLInputElement;
    search.placeholder = 'Search alerts';
    const severity = el('select') as HTMLSelectElement;
    for (const opt of ['', 'CRITICAL', 'INSPECTION_REQUIRED', 'MONITOR', 'NORMAL', 'CANNOT_EVALUATE']) {
      severity.add(new Option(opt || 'All severities', opt));
    }
    clear(toolbar);
    const f1 = el('label', 'eo-field', 'Search'); f1.append(search);
    const f2 = el('label', 'eo-field', 'Severity'); f2.append(severity);
    toolbar.append(f1, f2, button('Refresh', () => void render({ name: 'alerts' })));
    content.append(toolbar);

    const draw = () => {
      const existing = content.querySelector('[data-alerts-table]');
      existing?.remove();
      const alerts = [...ctx.monitoring.alerts.store.getState().alerts]
        .filter(a => !search.value || a.title.toLowerCase().includes(search.value.toLowerCase()))
        .filter(a => !severity.value || a.severity === severity.value)
        .sort((a, b) => b.lastUpdatedMs - a.lastUpdatedMs);
      if (!alerts.length) {
        const empty = emptyState('No alerts match', 'Adjust filters or run a simulation scenario.');
        empty.dataset.alertsTable = '1';
        content.append(empty);
        return;
      }
      const wrap = el('div', 'eo-table-wrap');
      wrap.dataset.alertsTable = '1';
      const table = el('table', 'eo-table');
      table.innerHTML = '<thead><tr><th>Title</th><th>Severity</th><th>State</th><th>Updated</th><th></th></tr></thead>';
      const body = el('tbody');
      for (const alert of alerts) {
        const tr = el('tr');
        tr.innerHTML = `<td>${alert.title}</td><td></td><td>${alert.state}</td><td>${new Date(alert.lastUpdatedMs).toLocaleString()}</td>`;
        tr.children[1].append(badge(alert.severity, severityTone(alert.severity)));
        const td = el('td');
        td.append(
          button('Ack', () => { ctx.monitoring.acknowledge(alert.id); draw(); }, { tip: 'Acknowledge without resolving' }),
          button('Assess', () => void ctx.startAlertAssessment(alert).then(() => navigateToOilfield({ asset: 'P-101', panel: 'assessment' }))),
        );
        tr.append(td);
        body.append(tr);
      }
      table.append(body);
      wrap.append(table);
      content.append(wrap);
    };
    search.addEventListener('input', draw);
    severity.addEventListener('change', draw);
    draw();
  }

  async function renderAssessments() {
    content.append(pageHeader('Virtual Assessments', 'Saved local assessment records from the shared repository.', [
      button('Create in oilfield', () => navigateToOilfield({ asset: 'P-101', panel: 'assessment' }), { primary: true }),
    ]));
    const rows = await ctx.assessment.list();
    if (!rows.length) {
      content.append(emptyState('No assessments yet', 'Start a virtual assessment from an alert or manually in the oilfield.'));
      return;
    }
    const wrap = el('div', 'eo-table-wrap');
    const table = el('table', 'eo-table');
    table.innerHTML = '<thead><tr><th>Reference</th><th>Title</th><th>Status</th><th>Priority</th><th>Updated</th><th></th></tr></thead>';
    const body = el('tbody');
    for (const row of rows) {
      const tr = el('tr');
      tr.innerHTML = `<td>${row.reference}</td><td>${row.title}</td><td>${row.status}</td><td>${row.priority}</td><td>${new Date(row.updatedAtMs).toLocaleString()}</td>`;
      const td = el('td');
      td.append(
        button('Open', () => { location.hash = routeToHash({ name: 'assessment', id: row.id }); }),
        button('Plan', () => void createPlanFromAssessment(row.id)),
        button('Oilfield', () => navigateToOilfield({ asset: 'P-101', panel: 'assessment', assessment: row.id })),
      );
      tr.append(td);
      body.append(tr);
    }
    table.append(body);
    wrap.append(table);
    content.append(wrap);
  }

  async function renderAssessment(id: string) {
    const doc = await ctx.assessment.get(id);
    if (!doc) {
      content.append(emptyState('Assessment not found', 'The assessment id is missing from local storage.', button('Assessments', () => { location.hash = '#/assessments'; })));
      return;
    }
    content.append(pageHeader(doc.reference, `${doc.title} · ${doc.status} · revision ${doc.revision}`, [
      button('Create / open plan', () => void createPlanFromAssessment(doc.id), { primary: true }),
      button('Open in oilfield', () => navigateToOilfield({ asset: 'P-101', panel: 'assessment', assessment: doc.id })),
    ]));
    const card = el('section', 'eo-card');
    card.append(
      el('h2', '', 'Overview'),
      el('p', '', doc.purpose || 'No purpose recorded.'),
      el('p', 'eo-muted', `Priority ${doc.priority} · Points ${doc.inspectionPoints.length} · Observations ${doc.observations.length} · Annotations ${doc.annotations.length}`),
      el('p', 'eo-muted', `Limitations: ${doc.dataLimitations.join('; ') || 'None recorded.'}`),
    );
    content.append(card);
  }

  async function createPlanFromAssessment(assessmentId: string) {
    const source = await ctx.assessment.get(assessmentId);
    if (!source) throw new Error('Assessment not found.');
    const existing = (await ctx.planning.list({ sourceAssessmentId: assessmentId })).find(p => p.status !== 'ARCHIVED');
    if (existing) {
      location.hash = routeToHash({ name: 'plan', id: existing.id });
      return;
    }
    const plan = await ctx.planning.createFromAssessment(source, { equipmentLocation: `${BRAND.facility}` });
    location.hash = routeToHash({ name: 'plan', id: plan.id });
  }

  async function renderPlans() {
    content.append(pageHeader('Pre-Job Plans', 'Preparation documents — not maintenance authorization.'));
    const rows = await ctx.planning.list();
    if (!rows.length) {
      content.append(emptyState('No pre-job plans', 'Create a plan from a completed or provisional assessment.'));
      return;
    }
    const wrap = el('div', 'eo-table-wrap');
    const table = el('table', 'eo-table');
    table.innerHTML = '<thead><tr><th>Reference</th><th>Title</th><th>Status</th><th>Assessment</th><th>Updated</th><th></th></tr></thead>';
    const body = el('tbody');
    for (const row of rows) {
      const tr = el('tr');
      tr.innerHTML = `<td>${row.reference}</td><td>${row.title}</td><td>${row.status}</td><td>${row.sourceAssessmentId.slice(0, 12)}…</td><td>${new Date(row.updatedAtMs).toLocaleString()}</td>`;
      const td = el('td');
      td.append(button('Open', () => { location.hash = routeToHash({ name: 'plan', id: row.id }); }, { primary: true }));
      tr.append(td);
      body.append(tr);
    }
    table.append(body);
    wrap.append(table);
    content.append(wrap);
  }

  async function renderPlan(id: string) {
    const plan = await ctx.planning.get(id);
    if (!plan) {
      content.append(emptyState('Plan not found', 'No local plan matches this id.', button('Plans', () => { location.hash = '#/planning'; })));
      return;
    }
    const readiness = ctx.planning.computeReadiness(plan);
    content.append(pageHeader(plan.reference, `${plan.title} · ${plan.status} · ${readiness.classification}`, [
      button('Preview / PDF', () => void previewPlanReport(plan.id), { primary: true }),
      button('Oilfield planning', () => navigateToOilfield({ asset: 'P-101', panel: 'planning', plan: plan.id })),
    ]));
    const overview = el('section', 'eo-card');
    overview.append(
      el('h2', '', 'Preparation overview'),
      el('p', '', readiness.message),
      el('p', 'eo-muted', `${readiness.completedRequiredItems}/${readiness.totalRequiredItems} required checklist items complete as reported.`),
      el('p', 'eo-muted', `Tools ${plan.tools.length} · Potential spare parts ${plan.spareParts.length} · Outstanding ${plan.outstandingRequirements.length}`),
    );
    content.append(overview);
    if (plan.outstandingRequirements.length) {
      const list = el('ul', 'eo-list');
      for (const item of plan.outstandingRequirements) {
        const li = el('li');
        li.append(el('span', '', item.title), el('span', 'eo-muted', item.reason));
        list.append(li);
      }
      const card = el('section', 'eo-card');
      card.append(el('h2', '', 'Outstanding requirements'), list);
      content.append(card);
    }
  }

  async function previewPlanReport(planId: string) {
    const plan = await ctx.planning.get(planId);
    if (!plan) throw new Error('Plan not found');
    const assessment = await ctx.assessment.get(plan.sourceAssessmentId);
    if (!assessment) throw new Error('Source assessment required for report snapshot');
    const { buildReportSnapshot } = await import('../services/reportGenerationService');
    const existing = (await ctx.reports.listByPlan(plan.id))[0];
    const snapshot = buildReportSnapshot({
      plan, assessment,
      reportRevision: existing ? existing.revision + 1 : 1,
      reportId: existing?.id,
    });
    const saved = existing
      ? await ctx.reports.saveRevision(existing.id, snapshot, 'Portal preview regeneration')
      : await ctx.reports.saveSnapshot(snapshot, 'Portal report snapshot');
    await exportPdf(saved.snapshot);
    location.hash = routeToHash({ name: 'report', id: saved.id });
  }

  function renderTools() {
    content.append(pageHeader('Tools Catalog', 'Demonstration maintenance tools catalog (illustrative).'));
    const wrap = el('div', 'eo-table-wrap');
    const table = el('table', 'eo-table');
    table.innerHTML = '<thead><tr><th>Name</th><th>Category</th><th>Calibration</th><th>Notes</th></tr></thead>';
    const body = el('tbody');
    for (const tool of ctx.toolsCatalog) {
      const tr = el('tr');
      tr.innerHTML = `<td>${tool.name}</td><td>${tool.category}</td><td>${tool.calibrationVerificationRequired ? 'Verify' : 'n/a'}</td><td>${tool.notes.join(' ')}</td>`;
      body.append(tr);
    }
    table.append(body);
    wrap.append(table);
    content.append(wrap);
  }

  function renderSpares() {
    content.append(pageHeader('Potential Spare Parts', 'Illustrative demonstration catalog — not confirmed replacements or inventory.'));
    const wrap = el('div', 'eo-table-wrap');
    const table = el('table', 'eo-table');
    table.innerHTML = '<thead><tr><th>Part</th><th>Components</th><th>Compatibility</th><th>Notes</th></tr></thead>';
    const body = el('tbody');
    for (const part of ctx.sparePartsCatalog) {
      const tr = el('tr');
      tr.innerHTML = `<td>${part.name}</td><td>${part.componentIds.join(', ')}</td><td>${part.compatibilityVerificationRequired ? 'Required' : 'n/a'}</td><td>${part.notes.join(' ')}</td>`;
      body.append(tr);
    }
    table.append(body);
    wrap.append(table);
    content.append(wrap);
  }

  async function renderReports() {
    content.append(pageHeader('Reports Center', 'Immutable Virtual Pre-Job Assessment Report snapshots.'));
    const rows = await ctx.reports.list();
    if (!rows.length) {
      content.append(emptyState('No saved reports', 'Generate a report from a pre-job plan preview action.'));
      return;
    }
    const wrap = el('div', 'eo-table-wrap');
    const table = el('table', 'eo-table');
    table.innerHTML = '<thead><tr><th>Reference</th><th>Plan</th><th>Revision</th><th>Generated</th><th></th></tr></thead>';
    const body = el('tbody');
    for (const row of rows) {
      const tr = el('tr');
      tr.innerHTML = `<td>${row.snapshot.reportReference}</td><td>${row.planId.slice(0, 12)}…</td><td>R${String(row.revision).padStart(2, '0')}</td><td>${new Date(row.createdAtMs).toLocaleString()}</td>`;
      const td = el('td');
      td.append(
        button('Open', () => { location.hash = routeToHash({ name: 'report', id: row.id }); }, { primary: true }),
        button('PDF', () => void exportPdf(row.snapshot)),
      );
      tr.append(td);
      body.append(tr);
    }
    table.append(body);
    wrap.append(table);
    content.append(wrap);
  }

  async function renderReport(id: string) {
    const report = await ctx.reports.get(id);
    if (!report) {
      content.append(emptyState('Report not found', 'No snapshot matches this id.', button('Reports', () => { location.hash = '#/reports'; })));
      return;
    }
    content.append(pageHeader(report.snapshot.reportReference, `Revision R${String(report.revision).padStart(2, '0')} · immutable snapshot`, [
      button('Export PDF', () => void exportPdf(report.snapshot), { primary: true }),
    ]));
    const frame = el('iframe', 'eo-report-frame') as HTMLIFrameElement;
    frame.title = 'Report preview';
    const { buildReportHtml } = await import('../reports/reportHtml');
    frame.srcdoc = buildReportHtml(report.snapshot);
    content.append(frame);
  }

  async function renderSettings() {
    content.append(pageHeader('Settings', 'Demonstration controls and local workspace management.'));
    const simCard = el('section', 'eo-card');
    simCard.append(el('h2', '', 'Simulation'));
    const scenarios = ['A', 'B', 'C', 'D', 'E'];
    const row = el('div', 'eo-page-actions');
    for (const id of scenarios) {
      row.append(button(`Scenario ${id}`, () => {
        ctx.telemetryControl.selectScenario(id);
        void render({ name: 'settings' });
      }, { tip: `Select demonstration scenario ${id}` }));
    }
    row.append(
      button('Play', () => ctx.telemetryControl.play()),
      button('Pause', () => ctx.telemetryControl.pause()),
      button('Speed 1×', () => ctx.telemetryControl.setSpeed(1)),
      button('Speed 5×', () => ctx.telemetryControl.setSpeed(5)),
    );
    simCard.append(row, el('p', 'eo-muted', 'Simulation controls do not operate physical equipment.'));
    content.append(simCard);

    const storage = el('section', 'eo-card');
    storage.append(
      el('h2', '', 'Local storage'),
      el('p', '', `Assessments: ${ctx.assessmentStorage.backend} · persistent=${ctx.assessmentStorage.persistent}`),
      el('p', '', ctx.assessmentStorage.message),
      el('p', '', `Plans: ${ctx.planningStorage.backend} · persistent=${ctx.planningStorage.persistent}`),
      el('p', '', ctx.planningStorage.message),
    );
    if (!ctx.assessmentStorage.persistent || !ctx.planningStorage.persistent) {
      storage.append(el('div', 'eo-disclaimer', 'WARNING: Session memory only — export a JSON backup before closing or reloading.'));
    }
    storage.append(button('Export workspace JSON', () => void exportWorkspace(), { primary: true, tip: 'Download assessments and plans backup' }));
    content.append(storage);

    const mon = el('section', 'eo-card');
    mon.append(
      el('h2', '', 'Monitoring configuration'),
      el('p', '', `Version ${ctx.monitoringConfig.version.version} · ${ctx.monitoringConfig.rules?.length ?? 0} rules`),
      el('p', 'eo-muted', 'Illustrative demonstration limits — not engineering approved.'),
    );
    content.append(mon);
  }

  async function exportWorkspace() {
    const assessments = [];
    for (const row of await ctx.assessment.list()) {
      const doc = await ctx.assessment.get(row.id);
      if (doc) assessments.push(doc);
    }
    const plans = [];
    for (const row of await ctx.planning.list()) {
      const doc = await ctx.planning.get(row.id);
      if (doc) plans.push(doc);
    }
    const reports = await ctx.reports.list();
    const json = encodeWorkspaceBackup({ assessments, plans, reports });
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = el('a') as HTMLAnchorElement;
    a.href = url; a.download = `EcoOil_workspace_${Date.now()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    // Keep Phase 6 encoder reachable for tests/tooling
    void encodeAssessmentBackup;
  }

  function renderAbout() {
    content.append(pageHeader('About EcoOil', BRAND.product));
    const card = el('section', 'eo-card');
    card.append(
      el('h2', '', 'Vision'),
      el('p', '', 'EcoOil helps mechanical maintenance personnel prepare before visiting the physical oilfield by combining digital twins, simulated monitoring, virtual inspection, assessments, resource planning and professional reporting.'),
      el('h3', '', 'Workflow'),
    );
    const flow = el('div', 'eo-workflow');
    for (const step of ['Detect', 'Analyze', 'Virtually Inspect', 'Assess', 'Prepare', 'Review', 'Report']) {
      flow.append(el('span', '', step));
    }
    card.append(flow);
    card.append(
      el('h3', '', 'Scope'),
      el('p', '', 'Mechanical maintenance preparation and decision support only. Not a control system, CMMS, or maintenance authorization platform.'),
      el('h3', '', 'Potential benefits'),
      el('p', 'eo-muted', 'Intended benefits include better pre-visit preparation, clearer inspection planning, improved resource readiness and documentation traceability. Measured operational savings are not claimed without evidence.'),
    );
    content.append(card);
  }

  const router = createRouter((route) => { void render(route); });
  return {
    router,
    render,
    dispose() {
      router.dispose();
      root.remove();
    },
  };
}
