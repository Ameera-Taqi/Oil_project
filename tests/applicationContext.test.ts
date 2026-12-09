import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { getApplicationContext, resetApplicationContextForTests } from '../src/app/applicationContext';
import { computeDashboardMetrics } from '../src/portal/metrics';

afterEach(() => {
  resetApplicationContextForTests();
});

describe('shared application context', () => {
  it('initializes once and reuses the same services', async () => {
    const a = await getApplicationContext('?scenario=A');
    const b = await getApplicationContext('?scenario=B');
    expect(a).toBe(b);
    expect(a.telemetry).toBe(b.telemetry);
    expect(a.monitoring).toBe(b.monitoring);
    expect(a.assessment).toBe(b.assessment);
    expect(a.planning).toBe(b.planning);
  });

  it('computes dashboard metrics from actual stores without inventing records', async () => {
    const ctx = await getApplicationContext('?scenario=A&paused=1');
    const metrics = await computeDashboardMetrics(ctx);
    expect(metrics.monitoredAssets).toBe(1);
    expect(metrics.reportCount).toBe(0);
    expect(metrics.draftAssessments).toBe(0);
    expect(metrics.activePlans).toBe(0);
    expect(metrics.simulationScenarioId).toBeTruthy();
    expect(typeof metrics.simulationPlaying).toBe('boolean');
    expect(metrics.unavailableSensors).toBeGreaterThanOrEqual(0);
  });

  it('exposes P-101 catalog components and tools catalog arrays', async () => {
    const ctx = await getApplicationContext();
    expect(ctx.catalog.getAssetById('P-101')?.id).toBe('P-101');
    expect(ctx.catalog.getAssetById('P-101')?.tag).toMatch(/P-101/);
    expect(ctx.catalog.getComponentsForAsset('P-101').length).toBeGreaterThan(0);
    expect(ctx.catalog.getSensorsForAsset('P-101')).toHaveLength(5);
    expect(ctx.toolsCatalog.length).toBeGreaterThan(0);
    expect(ctx.sparePartsCatalog.length).toBeGreaterThan(0);
    expect(ctx.monitoringConfig.rules.length).toBeGreaterThan(0);
  });
});
