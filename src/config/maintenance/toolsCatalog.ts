import type { ToolCatalogItem } from '../../domain/maintenanceResources';

export const TOOLS_CATALOG_VERSION = '1.0.0';
const siteNote = 'Verify site suitability, hazardous-area requirements and authorized procedure requirements before use.';

export const TOOLS_CATALOG: ReadonlyArray<ToolCatalogItem> = [
  {
    toolId: 'TOOL-VIBRATION-ANALYZER', name: 'Portable vibration analyzer', category: 'Condition Measurement',
    calibrationVerificationRequired: true, measurementCapability: 'Overall vibration and vibration spectrum capture',
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [siteNote],
  },
  {
    toolId: 'TOOL-IR-THERMOMETER', name: 'IR thermometer', category: 'Temperature Measurement',
    calibrationVerificationRequired: true, measurementCapability: 'Non-contact surface temperature screening',
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [siteNote, 'Confirm emissivity and measurement limitations.'],
  },
  {
    toolId: 'TOOL-THERMAL-CAMERA', name: 'Thermal imaging camera', category: 'Temperature Measurement',
    calibrationVerificationRequired: true, measurementCapability: 'Surface temperature pattern imaging',
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [siteNote, 'Thermal images require qualified interpretation.'],
  },
  {
    toolId: 'TOOL-SHAFT-ALIGNMENT-KIT', name: 'Shaft alignment kit', category: 'Alignment',
    calibrationVerificationRequired: true, measurementCapability: 'Shaft offset and angular alignment measurement',
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [siteNote],
  },
  {
    toolId: 'TOOL-DIAL-INDICATOR', name: 'Dial indicator', category: 'Dimensional Measurement',
    calibrationVerificationRequired: true, measurementCapability: 'Runout, end float and relative displacement measurement',
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [siteNote],
  },
  {
    toolId: 'TOOL-VERNIER-CALIPER', name: 'Vernier caliper', category: 'Dimensional Measurement',
    calibrationVerificationRequired: true, measurementCapability: 'Illustrative dimensional and clearance checks',
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [siteNote, 'Use the approved instrument and method for required accuracy.'],
  },
  {
    toolId: 'TOOL-INSPECTION-FLASHLIGHT', name: 'Inspection flashlight', category: 'Visual Inspection',
    calibrationVerificationRequired: false, measurementCapability: null,
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [siteNote],
  },
  {
    toolId: 'TOOL-INSPECTION-MIRROR', name: 'Inspection mirror', category: 'Visual Inspection',
    calibrationVerificationRequired: false, measurementCapability: null,
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [siteNote],
  },
  {
    toolId: 'TOOL-MECHANICAL-HAND-SET', name: 'General mechanical hand-tool set', category: 'General Mechanical',
    calibrationVerificationRequired: false, measurementCapability: null,
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [siteNote, 'Exact sizes and controlled tooling must be verified.'],
  },
  {
    toolId: 'TOOL-DOCUMENTATION-DEVICE', name: 'Documentation tablet/notebook', category: 'Documentation',
    calibrationVerificationRequired: false, measurementCapability: null,
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [siteNote, 'Follow site rules for electronic devices and information handling.'],
  },
] as const;

export const maintenanceToolsCatalog = { version: TOOLS_CATALOG_VERSION, items: TOOLS_CATALOG } as const;

export function getToolCatalogItem(id: string): ToolCatalogItem | null {
  return TOOLS_CATALOG.find(item => item.toolId === id) ?? null;
}

export function validateToolsCatalog(items: ReadonlyArray<ToolCatalogItem> = TOOLS_CATALOG): void {
  const ids = new Set<string>();
  for (const item of items) {
    if (!item.toolId.startsWith('TOOL-') || !item.name.trim() || !item.category.trim()) {
      throw new Error('Malformed maintenance tool catalog item.');
    }
    if (ids.has(item.toolId)) throw new Error(`Duplicate maintenance tool ID: ${item.toolId}`);
    ids.add(item.toolId);
    if (!item.applicableEquipmentTypes.length) throw new Error(`Tool has no applicable equipment type: ${item.toolId}`);
    if (item.calibrationVerificationRequired && !item.measurementCapability?.trim()) {
      throw new Error(`Calibration-controlled tool has no measurement capability: ${item.toolId}`);
    }
  }
}
