import type { ReportAttachment, ReportSection, ReportSnapshot } from '../domain/preJobReport';
import { REPORT_BRAND, REPORT_DISCLAIMERS } from './reportBranding';
import { reportDocumentCss } from './reportDocumentCss';

function escapeHtml(value: string | number): string {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function safeImageSource(attachment: ReportAttachment): string | null {
  return /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(attachment.contentRef)
    ? attachment.contentRef
    : null;
}

function renderTable(section: ReportSection): string {
  return section.tables.map(item => `
    <table>
      <thead><tr>${item.columns.map(column => `<th scope="col">${escapeHtml(column)}</th>`).join('')}</tr></thead>
      <tbody>${item.rows.map(row => `<tr>${item.columns.map((_, index) =>
    `<td>${escapeHtml(row[index] ?? '—')}</td>`).join('')}</tr>`).join('')}</tbody>
      <caption>${escapeHtml(item.caption)}</caption>
    </table>`).join('');
}

function renderImages(section: ReportSection, attachments: ReadonlyMap<string, ReportAttachment>): string {
  if (!section.attachmentIds.length) return '';
  return section.attachmentIds.map(id => {
    const attachment = attachments.get(id);
    if (!attachment) {
      return `<p class="missing-note">Attachment ${escapeHtml(id)} was referenced but is not present in the frozen snapshot.</p>`;
    }
    const source = safeImageSource(attachment);
    if (!source) {
      return `<p class="missing-note">${escapeHtml(attachment.name)} is registered, but no embeddable image data was captured.</p>`;
    }
    return `<figure>
      <img src="${source}" alt="${escapeHtml(attachment.description || attachment.name)}">
      <figcaption>${escapeHtml(attachment.description || attachment.name)} · ${escapeHtml(attachment.id)}</figcaption>
    </figure>`;
  }).join('');
}

function renderSection(section: ReportSection, attachments: ReadonlyMap<string, ReportAttachment>): string {
  return `<section class="section report-section" id="section-${section.number}">
    <h2><span class="section-number">${section.number}</span>${escapeHtml(section.title)}</h2>
    <p>${escapeHtml(section.summary)}</p>
    ${section.items.length ? `<ul>${section.items.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}
    ${renderTable(section)}
    ${renderImages(section, attachments)}
  </section>`;
}

/** Build a standalone, inert preview document from a frozen report snapshot. */
export function buildReportHtml(snapshot: ReportSnapshot): string {
  const attachments = new Map(snapshot.attachments.map(item => [item.id, item]));
  const generated = new Date(snapshot.generatedAtMs).toISOString();
  const sections = snapshot.sections.map(section => renderSection(section, attachments)).join('');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(snapshot.reportReference)} · ${escapeHtml(snapshot.title)}</title>
  <style>${reportDocumentCss()}</style>
</head>
<body>
<main class="eo-report">
  <header class="cover">
    <div>
      <div class="brand">${escapeHtml(REPORT_BRAND.name)}</div>
      <p class="eyebrow">${escapeHtml(REPORT_BRAND.product)}</p>
      <h1>${escapeHtml(snapshot.title)}</h1>
      <p class="cover-subtitle">${escapeHtml(snapshot.plan.equipmentTag)} · ${escapeHtml(snapshot.plan.equipmentName)}</p>
    </div>
    <dl class="meta-grid cover-meta">
      <div><dt>Report reference</dt><dd>${escapeHtml(snapshot.reportReference)}</dd></div>
      <div><dt>Generated UTC</dt><dd>${escapeHtml(generated)}</dd></div>
      <div><dt>Plan</dt><dd>${escapeHtml(snapshot.plan.reference)} / R${snapshot.planRevision}</dd></div>
      <div><dt>Assessment</dt><dd>${escapeHtml(snapshot.assessment.reference)} / R${snapshot.assessmentRevision}</dd></div>
      <div><dt>Asset</dt><dd>${escapeHtml(snapshot.plan.assetId)}</dd></div>
      <div><dt>Facility</dt><dd>${escapeHtml(REPORT_BRAND.facility)}</dd></div>
    </dl>
    <div>
      <div class="disclaimer-stack">
        <div class="disclaimer">${escapeHtml(REPORT_DISCLAIMERS.virtualAssessment)}</div>
        <div class="disclaimer">${escapeHtml(REPORT_DISCLAIMERS.preJobDocument)}</div>
      </div>
      <p class="muted">${escapeHtml(REPORT_BRAND.disclaimer)}</p>
    </div>
  </header>
  <div class="document-running-header">
    <span>${escapeHtml(REPORT_BRAND.name)} · ${escapeHtml(snapshot.plan.equipmentTag)}</span>
    <span>${escapeHtml(snapshot.reportReference)}</span>
  </div>
  ${sections}
  <footer class="page">
    <span>${escapeHtml(snapshot.reportReference)} · Frozen ${escapeHtml(generated)}</span>
    <span>${escapeHtml(snapshot.disclaimer)}</span>
  </footer>
</main>
</body>
</html>`;
}

export const renderReportHtml = buildReportHtml;
