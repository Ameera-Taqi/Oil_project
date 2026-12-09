import type { SparePartCatalogItem, ToolCatalogItem } from '../../domain/maintenanceResources';
import { SPARE_PARTS_CATALOG } from './sparePartsCatalog';
import { TOOLS_CATALOG } from './toolsCatalog';

export type MaintenanceInspectionContext =
  | 'elevated_vibration'
  | 'elevated_bearing_temperature'
  | 'reduced_hydraulic_performance'
  | 'missing_telemetry';

export interface PreparationRequirementSuggestion {
  readonly id: string;
  readonly title: string;
}

export interface ResourceSuggestionRule {
  readonly ruleId: string;
  readonly version: string;
  readonly assetType: string;
  readonly inspectionContext: MaintenanceInspectionContext;
  readonly componentIds: ReadonlyArray<string>;
  readonly suggestedToolIds: ReadonlyArray<string>;
  readonly potentialSparePartIds: ReadonlyArray<string>;
  readonly preparationRequirementIds: ReadonlyArray<string>;
  readonly preparationRequirementTitles: ReadonlyArray<string>;
  readonly rationale: string;
  readonly compatibilityLimitations: ReadonlyArray<string>;
  readonly enabled: boolean;
}

export const RESOURCE_SUGGESTION_RULES: ReadonlyArray<ResourceSuggestionRule> = [
  {
    ruleId: 'RULE-PLAN-ELEVATED-VIBRATION', version: '1.0.0', assetType: 'centrifugal_pump',
    inspectionContext: 'elevated_vibration',
    componentIds: ['P-101:bearing_housing', 'P-101:bearing_de', 'P-101:bearing_nde', 'P-101:coupling', 'P-101:shaft'],
    suggestedToolIds: ['TOOL-VIBRATION-ANALYZER', 'TOOL-SHAFT-ALIGNMENT-KIT', 'TOOL-DIAL-INDICATOR'],
    potentialSparePartIds: ['PART-DEMO-BEARING-KIT', 'PART-DEMO-COUPLING-ELEMENT'],
    preparationRequirementIds: ['REQ-VERIFY-VIBRATION-METHOD', 'REQ-VERIFY-ALIGNMENT-DATA'],
    preparationRequirementTitles: ['Verify approved vibration measurement method', 'Obtain applicable alignment tolerances and prior readings'],
    rationale: 'Prepare measurement resources for physical verification of an elevated vibration indication.',
    compatibilityLimitations: ['Potential parts are planning prompts only; confirm the physical finding and approved equipment data.'],
    enabled: true,
  },
  {
    ruleId: 'RULE-PLAN-BEARING-TEMPERATURE', version: '1.0.0', assetType: 'centrifugal_pump',
    inspectionContext: 'elevated_bearing_temperature',
    componentIds: ['P-101:bearing_housing', 'P-101:bearing_de', 'P-101:bearing_nde'],
    suggestedToolIds: ['TOOL-IR-THERMOMETER', 'TOOL-THERMAL-CAMERA', 'TOOL-VIBRATION-ANALYZER'],
    potentialSparePartIds: ['PART-DEMO-DE-BEARING', 'PART-DEMO-NDE-BEARING', 'PART-DEMO-BEARING-KIT'],
    preparationRequirementIds: ['REQ-VERIFY-TEMPERATURE-METHOD', 'REQ-REVIEW-LUBRICATION-DATA'],
    preparationRequirementTitles: ['Verify approved temperature measurement method', 'Review available bearing lubrication information'],
    rationale: 'Prepare corroborating temperature and vibration measurement resources for a bearing temperature indication.',
    compatibilityLimitations: ['Bearing identity, arrangement, clearances and lubrication requirements require physical and approved-data verification.'],
    enabled: true,
  },
  {
    ruleId: 'RULE-PLAN-HYDRAULIC-PERFORMANCE', version: '1.0.0', assetType: 'centrifugal_pump',
    inspectionContext: 'reduced_hydraulic_performance',
    componentIds: ['P-101:impeller', 'P-101:pump_casing', 'P-101:suction_spool', 'P-101:discharge_spool', 'P-101:mechanical_seal'],
    suggestedToolIds: ['TOOL-INSPECTION-FLASHLIGHT', 'TOOL-INSPECTION-MIRROR', 'TOOL-VERNIER-CALIPER'],
    potentialSparePartIds: ['PART-DEMO-IMPELLER', 'PART-DEMO-GASKET-SET', 'PART-DEMO-O-RING-SET'],
    preparationRequirementIds: ['REQ-REVIEW-HYDRAULIC-DATA', 'REQ-VERIFY-CLEARANCE-METHOD'],
    preparationRequirementTitles: ['Review available suction, discharge and flow evidence', 'Verify approved inspection and clearance measurement method'],
    rationale: 'Prepare visual and dimensional inspection resources for physical verification of reduced hydraulic performance.',
    compatibilityLimitations: ['Hydraulic indications do not confirm an internal fault or justify replacement.'],
    enabled: true,
  },
  {
    ruleId: 'RULE-PLAN-MISSING-TELEMETRY', version: '1.0.0', assetType: 'centrifugal_pump',
    inspectionContext: 'missing_telemetry',
    componentIds: [],
    suggestedToolIds: ['TOOL-DOCUMENTATION-DEVICE', 'TOOL-INSPECTION-FLASHLIGHT'],
    potentialSparePartIds: [],
    preparationRequirementIds: ['REQ-VERIFY-TELEMETRY-AVAILABILITY', 'REQ-RECORD-DATA-LIMITATION'],
    preparationRequirementTitles: ['Verify telemetry availability with the authorized data owner', 'Record telemetry gaps as a planning limitation'],
    rationale: 'Prepare to document and verify unavailable evidence without inferring a mechanical replacement.',
    compatibilityLimitations: ['Missing telemetry is not evidence of mechanical failure and must not suggest replacement parts.'],
    enabled: true,
  },
] as const;

export function validateSuggestionRules(
  rules: ReadonlyArray<ResourceSuggestionRule> = RESOURCE_SUGGESTION_RULES,
  tools: ReadonlyArray<ToolCatalogItem> = TOOLS_CATALOG,
  parts: ReadonlyArray<SparePartCatalogItem> = SPARE_PARTS_CATALOG,
): void {
  const toolIds = new Set(tools.map(item => item.toolId));
  const partIds = new Set(parts.map(item => item.partId));
  const ruleIds = new Set<string>();
  for (const rule of rules) {
    if (ruleIds.has(rule.ruleId)) throw new Error(`Duplicate suggestion rule: ${rule.ruleId}`);
    ruleIds.add(rule.ruleId);
    if (rule.suggestedToolIds.some(id => !toolIds.has(id))) throw new Error(`Unknown tool in ${rule.ruleId}.`);
    if (rule.potentialSparePartIds.some(id => !partIds.has(id))) throw new Error(`Unknown spare part in ${rule.ruleId}.`);
    if (rule.inspectionContext === 'missing_telemetry' && rule.potentialSparePartIds.length) {
      throw new Error('Missing-telemetry rules cannot recommend mechanical replacement parts.');
    }
    if (rule.preparationRequirementIds.length !== rule.preparationRequirementTitles.length) {
      throw new Error(`Preparation requirements are inconsistent in ${rule.ruleId}.`);
    }
  }
}
