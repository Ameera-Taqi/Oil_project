/**
 * Potential inspection areas for P-101 (illustrative). These indicate where qualified personnel may
 * choose to look when a rule-based indication is raised. They are not checklists, procedures,
 * diagnoses or root-cause conclusions.
 */

import type { PotentialInspectionArea } from '../../domain/condition';

const C = (code: string): string => `P-101:${code}`;

export const P101_INSPECTION_AREAS: ReadonlyArray<PotentialInspectionArea> = [
  // Vibration
  { id: 'IA-VIB-DE-BEARING', category: 'vibration', label: 'Drive-end bearing', componentIds: [C('bearing_de'), C('bearing_housing')], rationale: 'The vibration transmitter is mounted on the drive-end bearing housing.' },
  { id: 'IA-VIB-NDE-BEARING', category: 'vibration', label: 'Non-drive-end bearing', componentIds: [C('bearing_nde'), C('bearing_housing')], rationale: 'Bearing-housing vibration can include contributions from both bearings.' },
  { id: 'IA-VIB-ALIGNMENT', category: 'vibration', label: 'Shaft alignment', componentIds: [C('shaft'), C('coupling')], rationale: 'Shaft alignment is a commonly reviewed area when housing vibration changes.' },
  { id: 'IA-VIB-COUPLING', category: 'vibration', label: 'Coupling', componentIds: [C('coupling'), C('coupling_guard')], rationale: 'The coupling transmits drive torque between motor and pump shafts.' },
  { id: 'IA-VIB-IMPELLER', category: 'vibration', label: 'Impeller', componentIds: [C('impeller')], rationale: 'Rotating hydraulic parts can influence vibration measured at the housing.' },
  { id: 'IA-VIB-MOUNTING', category: 'vibration', label: 'Mounting and baseplate', componentIds: [C('baseplate')], rationale: 'Mounting and foundation condition can affect measured vibration.' },
  // Temperature
  { id: 'IA-TEMP-BEARING', category: 'temperature', label: 'Bearing assembly', componentIds: [C('bearing_de'), C('bearing_nde'), C('bearing_housing')], rationale: 'The temperature transmitter measures the drive-end bearing housing.' },
  { id: 'IA-TEMP-LUBRICATION', category: 'temperature', label: 'Lubrication', componentIds: [C('bearing_housing')], rationale: 'Bearing lubrication is housed in the bearing housing.' },
  { id: 'IA-TEMP-HOUSING', category: 'temperature', label: 'Bearing housing', componentIds: [C('bearing_housing')], rationale: 'Directly measured component.' },
  { id: 'IA-TEMP-ALIGNMENT', category: 'temperature', label: 'Shaft alignment', componentIds: [C('shaft'), C('coupling')], rationale: 'Alignment is a commonly reviewed area when bearing temperature changes.' },
  // Hydraulic
  { id: 'IA-HYD-IMPELLER', category: 'hydraulic', label: 'Impeller and casing', componentIds: [C('impeller'), C('pump_casing')], rationale: 'The impeller and casing produce the pump head and flow.' },
  { id: 'IA-HYD-SUCTION', category: 'hydraulic', label: 'Suction path', componentIds: [C('suction_spool')], rationale: 'Suction conditions affect the pump inlet.' },
  { id: 'IA-HYD-DISCHARGE', category: 'hydraulic', label: 'Discharge path', componentIds: [C('discharge_spool')], rationale: 'Discharge pressure and flow are measured on the discharge spool.' },
  { id: 'IA-HYD-SEAL', category: 'hydraulic', label: 'Mechanical seal', componentIds: [C('mechanical_seal'), C('seal_flush_piping')], rationale: 'The mechanical seal contains process fluid at the shaft.' },
  { id: 'IA-HYD-VALVES', category: 'hydraulic', label: 'Valves and connected piping', componentIds: [C('suction_spool'), C('discharge_spool')], rationale: 'Connected valves and piping are outside the modelled pump and are not represented in 3D.' },
  // Telemetry
  { id: 'IA-TEL-AVAILABILITY', category: 'telemetry', label: 'Sensor availability', componentIds: [], rationale: 'The sensor reading is not currently usable for evaluation.' },
  { id: 'IA-TEL-MOUNTING', category: 'telemetry', label: 'Sensor mounting', componentIds: [], rationale: 'Sensor mounting location on the monitored component.' },
  { id: 'IA-TEL-CHANNEL', category: 'telemetry', label: 'Signal channel', componentIds: [], rationale: 'Signal channel between the sensor and the acquisition system.' },
  { id: 'IA-TEL-DAQ', category: 'telemetry', label: 'Data acquisition connection', componentIds: [], rationale: 'Connection between the acquisition system and the telemetry source.' },
];

export const VIBRATION_AREAS = ['IA-VIB-DE-BEARING', 'IA-VIB-NDE-BEARING', 'IA-VIB-ALIGNMENT', 'IA-VIB-COUPLING', 'IA-VIB-IMPELLER', 'IA-VIB-MOUNTING'];
export const TEMPERATURE_AREAS = ['IA-TEMP-BEARING', 'IA-TEMP-LUBRICATION', 'IA-TEMP-HOUSING', 'IA-TEMP-ALIGNMENT'];
export const HYDRAULIC_AREAS = ['IA-HYD-IMPELLER', 'IA-HYD-SUCTION', 'IA-HYD-DISCHARGE', 'IA-HYD-SEAL', 'IA-HYD-VALVES'];
export const TELEMETRY_AREAS = ['IA-TEL-AVAILABILITY', 'IA-TEL-MOUNTING', 'IA-TEL-CHANNEL', 'IA-TEL-DAQ'];
