import type { AssessmentSummary } from '../../domain/assessment';

export function assessmentObjectId(prefix: string, atMs: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `${prefix}-${atMs}-${Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')}`;
}

/** Allocate the next human reference within the UTC day and equipment tag, including archived records. */
export function nextAssessmentReference(tag: string, atMs: number, summaries: ReadonlyArray<AssessmentSummary>): string {
  const day = new Date(atMs).toISOString().slice(0, 10).replaceAll('-', '');
  const prefix = `VA-${tag.toUpperCase().replace(/[^A-Z0-9]/g, '')}-${day}-`;
  let largest = 0;
  for (const { reference } of summaries) {
    if (!reference.startsWith(prefix)) continue;
    const suffix = reference.slice(prefix.length);
    if (/^\d+$/.test(suffix) && Number.isSafeInteger(Number(suffix))) largest = Math.max(largest, Number(suffix));
  }
  return `${prefix}${String(largest + 1).padStart(3, '0')}`;
}
