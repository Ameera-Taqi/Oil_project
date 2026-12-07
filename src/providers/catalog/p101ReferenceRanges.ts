/**
 * Illustrative display reference ranges for the fictional P-101 prototype.
 *
 * These bands are drawn on charts for context only. They are not approved engineering operating
 * limits, they claim no ISO / API / OEM / site-standard compliance, and Phase 4 does not use them
 * to classify equipment condition. A future deployment supplies approved ranges by providing a
 * different IOperatingRangeProvider; no telemetry, simulation or UI code changes.
 */

import type { OperatingRange } from '../../domain/telemetry';
import type { IOperatingRangeProvider } from '../contracts';

const NOTE = 'Illustrative demonstration range — not an approved engineering limit';

export const P101_ILLUSTRATIVE_RANGES: ReadonlyArray<OperatingRange> = [
  { sensorId: 'TT-101A-BDE', unit: '°C', low: 45, high: 72, kind: 'illustrative_reference', sourceNote: NOTE },
  { sensorId: 'VT-101A-BDE', unit: 'mm/s RMS', low: 0.8, high: 3.5, kind: 'illustrative_reference', sourceNote: NOTE },
  { sensorId: 'PT-101A-SUC', unit: 'bar(g)', low: 1.8, high: 3.2, kind: 'illustrative_reference', sourceNote: NOTE },
  { sensorId: 'PT-101A-DIS', unit: 'bar(g)', low: 8.5, high: 11.2, kind: 'illustrative_reference', sourceNote: NOTE },
  { sensorId: 'FT-101A-DIS', unit: 'm³/h', low: 110, high: 145, kind: 'illustrative_reference', sourceNote: NOTE },
];

export function createIllustrativeRangeProvider(
  ranges: ReadonlyArray<OperatingRange> = P101_ILLUSTRATIVE_RANGES
): IOperatingRangeProvider {
  const byId = new Map(ranges.map((r) => [r.sensorId, r]));
  return {
    metadata: {
      providerId: 'ecooil-illustrative-ranges-v1',
      providerKind: 'static_catalog',
      isReadOnly: true,
      isFictionalPrototype: true,
    },
    getRange: (sensorId) => byId.get(sensorId) ?? null,
  };
}
