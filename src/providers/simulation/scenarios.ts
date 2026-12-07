/**
 * Illustrative simulation scenario catalog for P-101.
 *
 * Scenarios are demonstration inputs that shape simulated signals. They carry no severity, no
 * diagnosis and no maintenance conclusion. Phase 5 condition monitoring must evaluate the
 * resulting telemetry values only, never the scenario identity.
 *
 * Timeline: minutes since the simulation epoch. Every run starts at `startMinute` (60), so the
 * 60 minutes before it are available immediately as pre-warmed history.
 */

import type { SensorScenarioResponse, SimulationScenario } from '../../domain/telemetry';

const START_MINUTE = 60;
const TIMELINE_MINUTES = 120;
const RESET = 'Reset restarts the scenario at minute 60 with the same seed; readings and history are identical to the first run.';

const hold = (value: number): SensorScenarioResponse => ({ level: [{ minute: 0, value }] });
const ramp = (from: number, to: number, startMinute: number, endMinute: number, fluctuationScale?: number): SensorScenarioResponse => ({
  level: [
    { minute: 0, value: from },
    { minute: startMinute, value: from },
    { minute: endMinute, value: to },
  ],
  ...(fluctuationScale !== undefined ? { fluctuationScale } : {}),
});

const NORMAL = {
  'TT-101A-BDE': hold(58.0),
  'VT-101A-BDE': hold(1.9),
  'PT-101A-SUC': hold(2.4),
  'PT-101A-DIS': hold(9.8),
  'FT-101A-DIS': hold(128),
} as const;

export const SIMULATION_SCENARIOS: ReadonlyArray<SimulationScenario> = [
  {
    id: 'A-normal',
    code: 'A',
    name: 'Normal Operation',
    description:
      'Stable illustrative operating point with small deterministic operational fluctuations on all five sensors.',
    isIllustrative: true,
    seed: 1101,
    startMinute: START_MINUTE,
    timelineMinutes: TIMELINE_MINUTES,
    responses: NORMAL,
    availabilityEvents: [],
    resetBehavior: RESET,
  },
  {
    id: 'B-high-vibration',
    code: 'B',
    name: 'High Vibration',
    description:
      'DE bearing vibration rises gradually from about 2.2 to 6.4 mm/s RMS between minutes 12 and 78 with a small related temperature increase; hydraulic readings stay stable.',
    isIllustrative: true,
    seed: 2202,
    startMinute: START_MINUTE,
    timelineMinutes: TIMELINE_MINUTES,
    responses: {
      ...NORMAL,
      'VT-101A-BDE': ramp(2.2, 6.4, 12, 78, 1.6),
      'TT-101A-BDE': ramp(58.5, 62.5, 12, 78),
    },
    availabilityEvents: [],
    resetBehavior: RESET,
  },
  {
    id: 'C-high-bearing-temperature',
    code: 'C',
    name: 'High Bearing Temperature',
    description:
      'DE bearing housing temperature rises gradually from about 61 to 84 °C between minutes 10 and 80; vibration rises only slightly and hydraulic readings stay stable.',
    isIllustrative: true,
    seed: 3303,
    startMinute: START_MINUTE,
    timelineMinutes: TIMELINE_MINUTES,
    responses: {
      ...NORMAL,
      'TT-101A-BDE': ramp(61, 84, 10, 80),
      'VT-101A-BDE': ramp(1.9, 2.15, 10, 80),
    },
    availabilityEvents: [],
    resetBehavior: RESET,
  },
  {
    id: 'D-reduced-performance',
    code: 'D',
    name: 'Reduced Pump Performance',
    description:
      'Correlated hydraulic change between minutes 8 and 76: discharge pressure falls from about 9.8 to 7.2 bar(g) and flow from about 128 to 81 m³/h while suction stays near 2.3 bar(g). Not a validated hydraulic model.',
    isIllustrative: true,
    seed: 4404,
    startMinute: START_MINUTE,
    timelineMinutes: TIMELINE_MINUTES,
    responses: {
      ...NORMAL,
      'PT-101A-DIS': ramp(9.8, 7.2, 8, 76),
      'FT-101A-DIS': ramp(128, 81, 8, 76),
      'PT-101A-SUC': ramp(2.4, 2.3, 8, 76),
      'TT-101A-BDE': ramp(58, 59, 8, 76),
    },
    availabilityEvents: [],
    resetBehavior: RESET,
  },
  {
    id: 'E-data-unavailable',
    code: 'E',
    name: 'Sensor Data Unavailable',
    description:
      'Telemetry availability demonstration: the vibration sensor stops updating at minute 42, the temperature sensor misses samples between minutes 30 and 33.5 and is disconnected from minute 48. The other three sensors keep reporting valid data.',
    isIllustrative: true,
    seed: 5505,
    startMinute: START_MINUTE,
    timelineMinutes: TIMELINE_MINUTES,
    responses: NORMAL,
    availabilityEvents: [
      {
        sensorId: 'VT-101A-BDE',
        kind: 'no_samples',
        startMinute: 42,
        description: 'Vibration transmitter stops publishing; the last reading remains the most recent one.',
      },
      {
        sensorId: 'TT-101A-BDE',
        kind: 'no_samples',
        startMinute: 30,
        endMinute: 33.5,
        description: 'Intermittent missing temperature samples.',
      },
      {
        sensorId: 'TT-101A-BDE',
        kind: 'disconnected',
        startMinute: 48,
        description: 'Temperature input reports disconnected; no measurement value is supplied.',
      },
    ],
    resetBehavior: RESET,
  },
];

export const DEFAULT_SCENARIO_ID = 'A-normal';

export function findScenario(idOrCode: string): SimulationScenario | null {
  const key = idOrCode.trim();
  const upper = key.toUpperCase();
  return SIMULATION_SCENARIOS.find((s) => s.id === key || s.code === upper) ?? null;
}
