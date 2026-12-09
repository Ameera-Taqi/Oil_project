import type { ReportAttachment, ReportSnapshot, ReportTable } from '../domain/preJobReport';
import { REPORT_BRAND, REPORT_DISCLAIMERS } from '../reports/reportBranding';

type PdfDocument = import('jspdf').jsPDF;

const A4_WIDTH_MM = 210;
const MARGIN_X = REPORT_BRAND.page.marginMm.left;
const TOP_Y = 24;
const BOTTOM_Y = 278;
const CONTENT_WIDTH = A4_WIDTH_MM - REPORT_BRAND.page.marginMm.left - REPORT_BRAND.page.marginMm.right;

function safeFilenamePart(value: string, keepHyphen = false): string {
  const pattern = keepHyphen ? /[^A-Za-z0-9-]+/g : /[^A-Za-z0-9]+/g;
  return value.trim().replace(pattern, '') || 'UNKNOWN';
}

export function reportPdfFilename(snapshot: ReportSnapshot): string {
  const asset = safeFilenamePart(snapshot.plan.equipmentTag);
  const plan = safeFilenamePart(snapshot.plan.reference, true);
  return `EcoOil_${asset}_${plan}_R${String(snapshot.reportRevision).padStart(2, '0')}.pdf`;
}

function hexToRgb(hex: string): readonly [number, number, number] {
  const normalized = hex.replace('#', '');
  if (!/^[\da-f]{6}$/i.test(normalized)) return [0, 0, 0];
  return [
    Number.parseInt(normalized.slice(0, 2), 16),
    Number.parseInt(normalized.slice(2, 4), 16),
    Number.parseInt(normalized.slice(4, 6), 16),
  ];
}

function imageFormat(attachment: ReportAttachment): 'JPEG' | 'PNG' | 'WEBP' | null {
  if (attachment.mediaType === 'image/jpeg') return 'JPEG';
  if (attachment.mediaType === 'image/png') return 'PNG';
  if (attachment.mediaType === 'image/webp') return 'WEBP';
  return null;
}

function addHeaderAndFooter(doc: PdfDocument, snapshot: ReportSnapshot): void {
  const pages = doc.getNumberOfPages();
  const muted = hexToRgb(REPORT_BRAND.colors.muted);
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setDrawColor(...hexToRgb(REPORT_BRAND.colors.rule));
    doc.setLineWidth(0.2);
    doc.line(MARGIN_X, 12, A4_WIDTH_MM - MARGIN_X, 12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...hexToRgb(REPORT_BRAND.colors.primaryDark));
    doc.text(`${REPORT_BRAND.name}  |  ${snapshot.reportReference}`, MARGIN_X, 9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...muted);
    doc.text(snapshot.plan.equipmentTag, A4_WIDTH_MM - MARGIN_X, 9, { align: 'right' });
    doc.line(MARGIN_X, 284, A4_WIDTH_MM - MARGIN_X, 284);
    doc.setFontSize(7);
    doc.text(`${REPORT_DISCLAIMERS.preJobDocument}  |  Page ${page} of ${pages}`, MARGIN_X, 289);
    doc.text(snapshot.reportReference, A4_WIDTH_MM - MARGIN_X, 289, { align: 'right' });
  }
}

function renderTable(
  doc: PdfDocument,
  source: ReportTable,
  getY: () => number,
  setY: (value: number) => void,
  ensureSpace: (height: number) => void,
): void {
  ensureSpace(9);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...hexToRgb(REPORT_BRAND.colors.primaryDark));
  doc.text(source.caption, MARGIN_X, getY());
  setY(getY() + 4);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...hexToRgb(REPORT_BRAND.colors.ink));
  for (const row of source.rows) {
    const line = source.columns.map((column, index) => `${column}: ${row[index] ?? '—'}`).join('  |  ');
    const wrapped = doc.splitTextToSize(line, CONTENT_WIDTH) as string[];
    const height = Math.max(4.2, wrapped.length * 3.5 + 1);
    ensureSpace(height);
    doc.setFillColor(...hexToRgb(REPORT_BRAND.colors.panel));
    doc.rect(MARGIN_X, getY() - 2.8, CONTENT_WIDTH, height, 'F');
    doc.text(wrapped, MARGIN_X + 1.5, getY());
    setY(getY() + height);
  }
  setY(getY() + 2);
}

/** Generate selectable-text A4 PDF bytes. jspdf is loaded only when this function is called. */
export async function generateReportPdf(snapshot: ReportSnapshot): Promise<Uint8Array> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: false });
  let y = TOP_Y;
  const newPage = () => {
    doc.addPage();
    y = TOP_Y;
  };
  const ensureSpace = (height: number) => {
    if (y + height > BOTTOM_Y) newPage();
  };
  const writeWrapped = (value: string, size = 9.5, indent = 0) => {
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(value, CONTENT_WIDTH - indent) as string[];
    const height = lines.length * (size * 0.38 + 1);
    ensureSpace(height);
    doc.text(lines, MARGIN_X + indent, y);
    y += height;
  };

  doc.setTextColor(...hexToRgb(REPORT_BRAND.colors.primary));
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(25);
  doc.text(REPORT_BRAND.name, MARGIN_X, 34);
  doc.setTextColor(...hexToRgb(REPORT_BRAND.colors.primaryDark));
  doc.setFontSize(18);
  doc.text('Virtual Pre-Job Assessment Report', MARGIN_X, 49);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12);
  doc.setTextColor(...hexToRgb(REPORT_BRAND.colors.ink));
  doc.text(snapshot.plan.equipmentTag, MARGIN_X, 60);
  doc.setFont('courier', 'bold');
  doc.text(snapshot.reportReference, MARGIN_X, 70);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`Plan ${snapshot.plan.reference} / revision ${snapshot.planRevision}`, MARGIN_X, 82);
  doc.text(`Assessment ${snapshot.assessment.reference} / revision ${snapshot.assessmentRevision}`, MARGIN_X, 89);
  doc.text(`Generated ${new Date(snapshot.generatedAtMs).toISOString()}`, MARGIN_X, 96);
  doc.setFillColor(...hexToRgb(REPORT_BRAND.colors.panel));
  doc.rect(MARGIN_X, 112, CONTENT_WIDTH, 32, 'F');
  doc.setFont('courier', 'bold');
  doc.setFontSize(8.5);
  const coverNotice = doc.splitTextToSize(
    `${REPORT_DISCLAIMERS.virtualAssessment}\n${REPORT_DISCLAIMERS.preJobDocument}`,
    CONTENT_WIDTH - 8,
  ) as string[];
  doc.text(coverNotice, MARGIN_X + 4, 121);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...hexToRgb(REPORT_BRAND.colors.muted));
  doc.text(REPORT_BRAND.disclaimer, MARGIN_X, 260);

  newPage();
  const attachmentMap = new Map(snapshot.attachments.map(item => [item.id, item]));
  for (const section of snapshot.sections) {
    ensureSpace(16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...hexToRgb(REPORT_BRAND.colors.primaryDark));
    doc.text(`${section.number}. ${section.title}`, MARGIN_X, y);
    y += 6;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...hexToRgb(REPORT_BRAND.colors.ink));
    writeWrapped(section.summary);
    y += 1;
    for (const item of section.items) {
      writeWrapped(`- ${item}`, 8.8, 2);
    }
    y += section.items.length ? 1 : 0;
    section.tables.forEach(item => renderTable(doc, item, () => y, value => { y = value; }, ensureSpace));

    for (const attachmentId of section.attachmentIds) {
      const attachment = attachmentMap.get(attachmentId);
      const format = attachment ? imageFormat(attachment) : null;
      if (!attachment || !format || !attachment.contentRef.startsWith('data:image/')) {
        writeWrapped(`Image ${attachmentId}: registered image data was not available for embedding.`, 8.5);
        continue;
      }
      try {
        const properties = doc.getImageProperties(attachment.contentRef);
        const width = Math.min(CONTENT_WIDTH, properties.width * 0.15);
        const height = Math.min(95, width * properties.height / properties.width);
        ensureSpace(height + 10);
        doc.addImage(attachment.contentRef, format, MARGIN_X, y, width, height, undefined, 'FAST');
        y += height + 4;
        writeWrapped(attachment.description || attachment.name, 8);
      } catch {
        writeWrapped(`Image ${attachment.name}: captured data could not be decoded.`, 8.5);
      }
    }
    y += 4;
  }

  addHeaderAndFooter(doc, snapshot);
  return new Uint8Array(doc.output('arraybuffer'));
}

export async function generateReportPdfBlob(snapshot: ReportSnapshot): Promise<Blob> {
  const bytes = await generateReportPdf(snapshot);
  return new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' });
}

/** Browser-only convenience API for UI actions. */
export async function downloadReportPdf(snapshot: ReportSnapshot): Promise<string> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    throw new Error('PDF download requires a browser document.');
  }
  const filename = reportPdfFilename(snapshot);
  const url = URL.createObjectURL(await generateReportPdfBlob(snapshot));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return filename;
}
