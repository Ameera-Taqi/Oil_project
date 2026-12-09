import type { PreJobPlanSummary } from '../../domain/preJobPlan';

function randomHex(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
}

export function planningObjectId(prefix: string, atMs: number): string {
  return `${prefix}-${atMs}-${randomHex()}`;
}

export const preJobPlanId = (atMs: number) => planningObjectId('PJP', atMs);
export const preJobReportId = (atMs: number) => planningObjectId('RPT', atMs);
export const checklistObjectId = (atMs: number) => planningObjectId('CHK', atMs);

/** Allocate a display reference across all records, including archived plans. */
export function nextPlanReference(summaries: ReadonlyArray<Pick<PreJobPlanSummary, 'reference'>>): string {
  let largest = 0;
  for (const { reference } of summaries) {
    const match = /^VPA-(\d+)$/.exec(reference);
    if (match && Number.isSafeInteger(Number(match[1]))) largest = Math.max(largest, Number(match[1]));
  }
  return `VPA-${String(largest + 1).padStart(4, '0')}`;
}
