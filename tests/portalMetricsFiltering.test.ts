import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { getApplicationContext, resetApplicationContextForTests } from '../src/app/applicationContext';
import { computeDashboardMetrics } from '../src/portal/metrics';
import { parseHash } from '../src/app/router';

afterEach(() => {
  resetApplicationContextForTests();
});

describe('portal empty-state honesty', () => {
  it('reports zero assessments/plans/reports on a fresh workspace', async () => {
    const ctx = await getApplicationContext('?scenario=A&paused=1');
    const metrics = await computeDashboardMetrics(ctx);
    expect(metrics.draftAssessments + metrics.completedAssessments).toBe(0);
    expect(metrics.activePlans + metrics.finalizedPlans).toBe(0);
    expect(metrics.reportCount).toBe(0);
    expect(metrics.outstandingRequirements).toBe(0);
  });
});

describe('missing record routes', () => {
  it('keeps assessment and plan detail ids in the route', () => {
    expect(parseHash('#/assessments/missing-id')).toEqual({ name: 'assessment', id: 'missing-id' });
    expect(parseHash('#/planning/missing-plan')).toEqual({ name: 'plan', id: 'missing-plan' });
    expect(parseHash('#/reports/missing-report')).toEqual({ name: 'report', id: 'missing-report' });
    expect(parseHash('#/assets/UNKNOWN')).toEqual({ name: 'asset', assetId: 'UNKNOWN' });
  });
});
