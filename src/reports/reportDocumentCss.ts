/** Shared A4 HTML preview stylesheet for Virtual Pre-Job Assessment Reports. */
import { REPORT_BRAND } from './reportBranding';

const c = REPORT_BRAND.colors;

/** Compact industrial document CSS — greyscale-friendly, no decorative clutter. */
export function reportDocumentCss(): string {
  return `
@page { size: A4; margin: 16mm 14mm; }
body { margin: 0; background: ${c.paper}; }
.eo-report {
  box-sizing: border-box; color: ${c.ink}; background: ${c.paper};
  font: 11pt/1.45 "Source Sans 3", "Segoe UI", "Helvetica Neue", sans-serif;
  max-width: 210mm; margin: 0 auto;
}
.eo-report *, .eo-report *::before, .eo-report *::after { box-sizing: border-box; }
.eo-report h1 { font: 700 20pt/1.2 "Source Serif 4", Georgia, serif; color: ${c.primaryDark}; margin: 0 0 .4rem; }
.eo-report h2 { font: 700 13pt/1.25 "Source Serif 4", Georgia, serif; color: ${c.primaryDark};
  border-bottom: 1.5px solid ${c.primary}; padding-bottom: .2rem; margin: 1.4rem 0 .6rem; page-break-after: avoid; }
.eo-report h3 { font: 650 11pt/1.3 system-ui, sans-serif; color: ${c.ink}; margin: .9rem 0 .35rem; }
.eo-report p, .eo-report li { margin: .35rem 0; }
.eo-report .muted { color: ${c.muted}; }
.eo-report .cover { min-height: 240mm; display: flex; flex-direction: column; justify-content: space-between;
  padding: 8mm 0; page-break-after: always; }
.eo-report .brand { font: 700 28pt/1 "Source Serif 4", Georgia, serif; color: ${c.primary}; letter-spacing: .02em; }
.eo-report .eyebrow { color: ${c.muted}; font-size: 9pt; letter-spacing: .08em; text-transform: uppercase; margin: .8rem 0; }
.eo-report .cover-subtitle { color: ${c.muted}; font-size: 13pt; margin-top: .8rem; }
.eo-report .cover-meta > div { border-top: 1px solid ${c.rule}; padding-top: .35rem; }
.eo-report .disclaimer-stack { display: grid; gap: .35rem; margin: 1rem 0; }
.eo-report .disclaimer {
  border-left: 3px solid ${c.accent}; background: ${c.panel}; padding: .45rem .65rem; font: 600 9pt/1.35 ui-monospace, monospace;
}
.eo-report table { width: 100%; border-collapse: collapse; margin: .5rem 0 1rem; font-size: 9.5pt; }
.eo-report th, .eo-report td { border: 1px solid ${c.rule}; padding: .35rem .45rem; vertical-align: top; text-align: left; }
.eo-report th { background: ${c.panel}; font-weight: 650; }
.eo-report caption { caption-side: bottom; text-align: left; color: ${c.muted}; font-size: 8.5pt; padding-top: .25rem; }
.eo-report thead { display: table-header-group; }
.eo-report tr, .eo-report img { page-break-inside: avoid; }
.eo-report .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: .4rem .8rem; margin: .6rem 0 1rem; }
.eo-report .meta-grid dt { font-weight: 650; color: ${c.muted}; font-size: 8.5pt; text-transform: uppercase; letter-spacing: .04em; }
.eo-report .meta-grid dd { margin: 0; }
.eo-report .status { display: inline-block; font: 650 8.5pt/1 ui-monospace, monospace; padding: .15rem .4rem;
  border: 1px solid ${c.rule}; background: ${c.panel}; }
.eo-report figure { margin: .6rem 0 1rem; page-break-inside: avoid; }
.eo-report figure img { max-width: 100%; height: auto; border: 1px solid ${c.rule}; }
.eo-report figcaption { color: ${c.muted}; font-size: 8.5pt; margin-top: .25rem; }
.eo-report .document-running-header { display: flex; justify-content: space-between; gap: 1rem;
  padding: .35rem 0; border-bottom: 1px solid ${c.rule}; color: ${c.muted}; font: 600 8pt/1.2 ui-monospace, monospace; }
.eo-report .section-number { display: inline-grid; place-items: center; min-width: 1.65rem; height: 1.65rem;
  margin-right: .55rem; background: ${c.primary}; color: ${c.paper}; font: 700 9pt/1 ui-monospace, monospace; }
.eo-report .missing-note { border: 1px dashed ${c.rule}; background: ${c.panel}; color: ${c.muted}; padding: .55rem .7rem; }
.eo-report footer.page { margin-top: 1.2rem; padding-top: .4rem; border-top: 1px solid ${c.rule};
  font-size: 8pt; color: ${c.muted}; display: flex; justify-content: space-between; gap: 1rem; }
.eo-report .report-section { break-before: auto; }
@media print {
  .eo-report { max-width: none; }
  .eo-report .no-print { display: none !important; }
  .eo-report .document-running-header { position: running(report-header); }
}
`.trim();
}
