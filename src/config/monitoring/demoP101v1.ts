/**
 * DEMO-P101-v1 — illustrative monitoring configuration for P-101 (fictional prototype).
 *
 * ILLUSTRATIVE MONITORING LIMITS — NOT ENGINEERING APPROVED.
 * The limit table reproduces the Phase 5 specification exactly, including boundary operators.
 * Directions that the table does not specify (e.g. low temperature, high flow) are intentionally
 * absent: such values evaluate as OUTSIDE_CONFIGURED_RANGE, never as NORMAL.
 */

import type { MonitoringConfiguration, ThresholdBand, ThresholdRule } from '../../domain/monitoringRules';
import { HYDRAULIC_AREAS, P101_INSPECTION_AREAS, TELEMETRY_AREAS, TEMPERATURE_AREAS, VIBRATION_AREAS } from './inspectionAreas';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

const inc = (value: number) => ({ value, inclusive: true });
const exc = (value: number) => ({ value, inclusive: false });

export const DEMO_P101_V1_ID = 'DEMO-P101-v1';
export const ILLUSTRATIVE_LIMITS_DISCLAIMER = 'Illustrative Monitoring Limits — Not Engineering Approved';

const TT_BANDS: ThresholdBand[] = [
  { severity: 'NORMAL', lower: inc(45), upper: inc(72) },
  { severity: 'MONITOR', lower: exc(72), upper: inc(77) },
  { severity: 'INSPECTION_REQUIRED', lower: exc(77), upper: exc(83) },
  { severity: 'CRITICAL', lower: inc(83) },
];
const VT_BANDS: ThresholdBand[] = [
  { severity: 'NORMAL', lower: inc(0.8), upper: inc(3.5) },
  { severity: 'MONITOR', lower: exc(3.5), upper: inc(4.5) },
  { severity: 'INSPECTION_REQUIRED', lower: exc(4.5), upper: inc(6.0) },
  { severity: 'CRITICAL', lower: exc(6.0) },
];
const SUC_BANDS: ThresholdBand[] = [
  { severity: 'NORMAL', lower: inc(1.8), upper: inc(3.2) },
  { severity: 'MONITOR', lower: inc(1.6), upper: exc(1.8) },
  { severity: 'INSPECTION_REQUIRED', lower: inc(1.3), upper: exc(1.6) },
  { severity: 'CRITICAL', upper: exc(1.3) },
];
const DIS_BANDS: ThresholdBand[] = [
  { severity: 'NORMAL', lower: inc(8.5), upper: inc(11.2) },
  { severity: 'MONITOR', lower: inc(8.0), upper: exc(8.5) },
  { severity: 'INSPECTION_REQUIRED', lower: inc(7.5), upper: exc(8.0) },
  { severity: 'CRITICAL', upper: exc(7.5) },
];
const FT_BANDS: ThresholdBand[] = [
  { severity: 'NORMAL', lower: inc(110), upper: inc(145) },
  { severity: 'MONITOR', lower: inc(100), upper: exc(110) },
  { severity: 'INSPECTION_REQUIRED', lower: inc(85), upper: exc(100) },
  { severity: 'CRITICAL', upper: exc(85) },
];

const threshold = (
  id: string,
  sensorId: string,
  unit: string,
  name: string,
  abnormalDirection: 'high' | 'low',
  bands: ThresholdBand[],
  hysteresis: number,
  recoveryMs: number,
  inspectionAreaIds: string[],
  description: string
): ThresholdRule => ({
  id,
  kind: 'threshold',
  name,
  description,
  assetId: 'P-101',
  enabled: true,
  category: 'mechanical',
  inspectionAreaIds,
  recoveryMs,
  sensorId,
  unit,
  abnormalDirection,
  bands,
  hysteresis,
});

export const DEMO_P101_V1: MonitoringConfiguration = {
  id: 'P-101-monitoring',
  assetId: 'P-101',
  version: {
    version: DEMO_P101_V1_ID,
    baseVersion: DEMO_P101_V1_ID,
    modified: false,
    description: 'Phase 5 demonstration rule set for the fictional P-101 crude transfer pump.',
    approval: 'illustrative_not_engineering_approved',
  },
  disclaimer: ILLUSTRATIVE_LIMITS_DISCLAIMER,
  persistence: { MONITOR: 15 * SECOND, INSPECTION_REQUIRED: 30 * SECOND, CRITICAL: 5 * SECOND },
  sensors: [
    { sensorId: 'TT-101A-BDE', maxEvidenceGapMs: 20 * SECOND, associatedComponentIds: ['P-101:bearing_de'] },
    { sensorId: 'VT-101A-BDE', maxEvidenceGapMs: 8 * SECOND, associatedComponentIds: ['P-101:bearing_de', 'P-101:bearing_nde', 'P-101:shaft'] },
    { sensorId: 'PT-101A-SUC', maxEvidenceGapMs: 8 * SECOND, associatedComponentIds: ['P-101:impeller'] },
    { sensorId: 'PT-101A-DIS', maxEvidenceGapMs: 8 * SECOND, associatedComponentIds: ['P-101:impeller', 'P-101:pump_casing'] },
    { sensorId: 'FT-101A-DIS', maxEvidenceGapMs: 8 * SECOND, associatedComponentIds: ['P-101:impeller', 'P-101:pump_casing'] },
  ],
  rules: [
    threshold('TH-TT-101A-BDE', 'TT-101A-BDE', '°C', 'DE bearing housing temperature limits', 'high', TT_BANDS, 1.0, 60 * SECOND, TEMPERATURE_AREAS,
      'Classifies DE bearing housing temperature against the illustrative high-temperature bands.'),
    threshold('TH-VT-101A-BDE', 'VT-101A-BDE', 'mm/s RMS', 'DE bearing housing vibration limits', 'high', VT_BANDS, 0.2, 30 * SECOND, VIBRATION_AREAS,
      'Classifies DE bearing housing vibration velocity (RMS) against the illustrative high-vibration bands.'),
    threshold('TH-PT-101A-SUC', 'PT-101A-SUC', 'bar(g)', 'Suction pressure limits', 'low', SUC_BANDS, 0.05, 30 * SECOND, ['IA-HYD-SUCTION', 'IA-HYD-VALVES', 'IA-HYD-IMPELLER'],
      'Classifies pump suction pressure against the illustrative low-pressure bands.'),
    threshold('TH-PT-101A-DIS', 'PT-101A-DIS', 'bar(g)', 'Discharge pressure limits', 'low', DIS_BANDS, 0.1, 30 * SECOND, HYDRAULIC_AREAS,
      'Classifies pump discharge pressure against the illustrative low-pressure bands.'),
    threshold('TH-FT-101A-DIS', 'FT-101A-DIS', 'm³/h', 'Discharge flow limits', 'low', FT_BANDS, 2.0, 30 * SECOND, HYDRAULIC_AREAS,
      'Classifies discharge flow rate against the illustrative low-flow bands.'),
    {
      id: 'TR-VT-RISING', kind: 'trend', name: 'Sustained rising vibration', assetId: 'P-101', enabled: true, category: 'mechanical',
      description: 'Least-squares vibration rate over the window stays at or above the configured rise rate.',
      inspectionAreaIds: VIBRATION_AREAS, recoveryMs: 2 * MINUTE, sensorId: 'VT-101A-BDE', unit: 'mm/s RMS', direction: 'rising',
      windowMs: 15 * MINUTE, minRatePerMinute: 0.03, minValidSamples: 24, minCoverage: 0.75, severity: 'MONITOR', persistenceMs: 60 * SECOND,
    },
    {
      id: 'TR-TT-RISING', kind: 'trend', name: 'Sustained rising bearing temperature', assetId: 'P-101', enabled: true, category: 'mechanical',
      description: 'Least-squares temperature rate over the window stays at or above the configured rise rate.',
      inspectionAreaIds: TEMPERATURE_AREAS, recoveryMs: 2 * MINUTE, sensorId: 'TT-101A-BDE', unit: '°C', direction: 'rising',
      windowMs: 15 * MINUTE, minRatePerMinute: 0.15, minValidSamples: 24, minCoverage: 0.75, severity: 'MONITOR', persistenceMs: 60 * SECOND,
    },
    {
      id: 'TR-DIS-FALLING', kind: 'trend', name: 'Sustained falling discharge pressure', assetId: 'P-101', enabled: true, category: 'mechanical',
      description: 'Least-squares discharge pressure rate over the window stays at or below the configured fall rate.',
      inspectionAreaIds: HYDRAULIC_AREAS, recoveryMs: 2 * MINUTE, sensorId: 'PT-101A-DIS', unit: 'bar(g)', direction: 'falling',
      windowMs: 15 * MINUTE, minRatePerMinute: 0.02, minValidSamples: 24, minCoverage: 0.75, severity: 'MONITOR', persistenceMs: 60 * SECOND,
    },
    {
      id: 'TR-FT-FALLING', kind: 'trend', name: 'Sustained falling discharge flow', assetId: 'P-101', enabled: true, category: 'mechanical',
      description: 'Least-squares flow rate over the window stays at or below the configured fall rate.',
      inspectionAreaIds: HYDRAULIC_AREAS, recoveryMs: 2 * MINUTE, sensorId: 'FT-101A-DIS', unit: 'm³/h', direction: 'falling',
      windowMs: 15 * MINUTE, minRatePerMinute: 0.4, minValidSamples: 24, minCoverage: 0.75, severity: 'MONITOR', persistenceMs: 60 * SECOND,
    },
    {
      id: 'CMP-VIB-TEMP', kind: 'composite', name: 'Combined vibration and bearing temperature indication', assetId: 'P-101', enabled: true,
      category: 'mechanical',
      description: 'Vibration and DE bearing temperature are both confirmed at Monitor or above at the same time.',
      inspectionAreaIds: ['IA-VIB-DE-BEARING', 'IA-TEMP-BEARING', 'IA-TEMP-LUBRICATION', 'IA-VIB-ALIGNMENT'], recoveryMs: 30 * SECOND,
      conditions: [{ sensorId: 'VT-101A-BDE', minSeverity: 'MONITOR' }, { sensorId: 'TT-101A-BDE', minSeverity: 'MONITOR' }],
      contextSensorIds: [], severity: 'INSPECTION_REQUIRED', persistenceMs: 15 * SECOND,
    },
    {
      id: 'CMP-HYDRAULIC', kind: 'composite', name: 'Reduced hydraulic performance indication', assetId: 'P-101', enabled: true,
      category: 'mechanical',
      description: 'Discharge pressure and discharge flow are both confirmed at Monitor or above (low) at the same time. Suction pressure is shown as context.',
      inspectionAreaIds: HYDRAULIC_AREAS, recoveryMs: 30 * SECOND,
      conditions: [{ sensorId: 'PT-101A-DIS', minSeverity: 'MONITOR' }, { sensorId: 'FT-101A-DIS', minSeverity: 'MONITOR' }],
      contextSensorIds: ['PT-101A-SUC'], severity: 'INSPECTION_REQUIRED', persistenceMs: 15 * SECOND,
    },
    {
      id: 'DA-SENSOR', kind: 'data_availability', name: 'Sensor data unavailable', assetId: 'P-101', enabled: true, category: 'data_availability',
      description: 'A sensor is stale, disconnected, invalid or has never reported; its rules cannot be evaluated.',
      inspectionAreaIds: TELEMETRY_AREAS, recoveryMs: 10 * SECOND, scope: 'sensor',
      sensorIds: ['TT-101A-BDE', 'VT-101A-BDE', 'PT-101A-SUC', 'PT-101A-DIS', 'FT-101A-DIS'],
      triggerAvailability: ['stale', 'disconnected', 'invalid', 'unknown'], minUnavailable: 1, persistenceMs: 5 * SECOND,
    },
    {
      id: 'DA-COVERAGE', kind: 'data_availability', name: 'Monitoring coverage reduced', assetId: 'P-101', enabled: true, category: 'data_availability',
      description: 'Two or more P-101 sensors are unavailable at the same time; monitoring coverage of the asset is reduced.',
      inspectionAreaIds: ['IA-TEL-CHANNEL', 'IA-TEL-DAQ'], recoveryMs: 10 * SECOND, scope: 'coverage',
      sensorIds: ['TT-101A-BDE', 'VT-101A-BDE', 'PT-101A-SUC', 'PT-101A-DIS', 'FT-101A-DIS'],
      triggerAvailability: ['stale', 'disconnected', 'invalid', 'unknown'], minUnavailable: 2, persistenceMs: 5 * SECOND,
    },
  ],
  inspectionAreas: P101_INSPECTION_AREAS,
};
