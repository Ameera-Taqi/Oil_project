import { describe, expect, it } from 'vitest';
import { parseHash, routeToHash } from '../src/app/router';
import { shouldOpenOilfieldFromSearch } from '../src/app/legacyDeepLinks';

describe('portal hash router', () => {
  it('parses primary portal routes', () => {
    expect(parseHash('#/dashboard')).toEqual({ name: 'dashboard' });
    expect(parseHash('#/assets')).toEqual({ name: 'assets' });
    expect(parseHash('#/assets/P-101')).toEqual({ name: 'asset', assetId: 'P-101' });
    expect(parseHash('#/monitoring')).toEqual({ name: 'monitoring' });
    expect(parseHash('#/alerts')).toEqual({ name: 'alerts' });
    expect(parseHash('#/assessments/abc')).toEqual({ name: 'assessment', id: 'abc' });
    expect(parseHash('#/planning/xyz')).toEqual({ name: 'plan', id: 'xyz' });
    expect(parseHash('#/resources/tools')).toEqual({ name: 'tools' });
    expect(parseHash('#/resources/spare-parts')).toEqual({ name: 'spare-parts' });
    expect(parseHash('#/reports/r1')).toEqual({ name: 'report', id: 'r1' });
    expect(parseHash('#/oilfield')).toEqual({ name: 'oilfield' });
    expect(parseHash('#/settings')).toEqual({ name: 'settings' });
    expect(parseHash('#/about')).toEqual({ name: 'about' });
  });

  it('maps invalid routes to not-found', () => {
    expect(parseHash('#/nope')).toEqual({ name: 'not-found', path: '/nope' });
  });

  it('round-trips routeToHash', () => {
    expect(routeToHash({ name: 'asset', assetId: 'P-101' })).toBe('#/assets/P-101');
    expect(routeToHash({ name: 'tools' })).toBe('#/resources/tools');
    expect(routeToHash({ name: 'oilfield' })).toBe('#/oilfield');
  });
});

describe('legacy deep-link compatibility', () => {
  it('opens oilfield for Phase 7 demonstration query links', () => {
    expect(shouldOpenOilfieldFromSearch('?asset=P-101&panel=assessment', '')).toBe(true);
    expect(shouldOpenOilfieldFromSearch('?asset=P-101&panel=planning', '')).toBe(true);
    expect(shouldOpenOilfieldFromSearch('?asset=P-101&scenario=B&speed=5&panel=alerts&sensors=1', '')).toBe(true);
    expect(shouldOpenOilfieldFromSearch('?view=p101', '')).toBe(true);
  });

  it('does not override an explicit portal hash', () => {
    expect(shouldOpenOilfieldFromSearch('?asset=P-101&panel=assessment', '#/dashboard')).toBe(false);
    expect(shouldOpenOilfieldFromSearch('?panel=alerts', '#/alerts')).toBe(false);
  });
});
