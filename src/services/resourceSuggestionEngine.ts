import { SPARE_PARTS_CATALOG } from '../config/maintenance/sparePartsCatalog';
import {
  RESOURCE_SUGGESTION_RULES, validateSuggestionRules,
  type MaintenanceInspectionContext, type ResourceSuggestionRule,
} from '../config/maintenance/suggestionRules';
import { TOOLS_CATALOG } from '../config/maintenance/toolsCatalog';
import type {
  ResourceSuggestion, ResourceSuggestionEvidence, SparePartCatalogItem, ToolCatalogItem,
} from '../domain/maintenanceResources';

export interface SuggestionInspectionPoint {
  readonly id: string;
  readonly componentIds: ReadonlyArray<string>;
  readonly inspectionAreaId?: string | null;
  readonly title?: string;
  readonly reason?: string;
}

export interface SuggestionObservation {
  readonly id: string;
  readonly componentId?: string | null;
  readonly inspectionPointId?: string | null;
  readonly text: string;
  readonly category?: string;
}

export interface ResourceSuggestionContext {
  readonly assetType: string;
  readonly componentIds: ReadonlyArray<string>;
  readonly acceptedInspectionPoints: ReadonlyArray<SuggestionInspectionPoint>;
  readonly observations: ReadonlyArray<SuggestionObservation>;
  readonly alertCategories: ReadonlyArray<string>;
  readonly alertSeverities: ReadonlyArray<string>;
  readonly inspectionContexts: ReadonlyArray<MaintenanceInspectionContext | string>;
}

export interface ResourceSuggestionCatalogs {
  readonly tools?: ReadonlyArray<ToolCatalogItem>;
  readonly spareParts?: ReadonlyArray<SparePartCatalogItem>;
  readonly rules?: ReadonlyArray<ResourceSuggestionRule>;
}

function inferContexts(input: ResourceSuggestionContext): Set<string> {
  const contexts = new Set<string>(input.inspectionContexts);
  const text = [
    ...input.acceptedInspectionPoints.flatMap(point =>
      [point.inspectionAreaId ?? '', point.title ?? '', point.reason ?? '']),
    ...input.observations.flatMap(item => [item.text, item.category ?? '']),
  ].join(' ').toLowerCase();
  if (/\bvibrat|alignment|runout/.test(text)) contexts.add('elevated_vibration');
  if (/\btemperature|thermal|overheat|\bheat/.test(text)) contexts.add('elevated_bearing_temperature');
  if (/\bhydraulic|flow|pressure|performance|impeller|cavitation/.test(text)) contexts.add('reduced_hydraulic_performance');
  if (/\btelemetry|missing data|unavailable|disconnected|invalid data/.test(text)
    || input.alertCategories.includes('data_availability')) contexts.add('missing_telemetry');
  return contexts;
}

/** Pure, deterministic and detached from scenario names, rendering and persistence. */
export function generateResourceSuggestions(
  input: ResourceSuggestionContext,
  catalogs: ResourceSuggestionCatalogs = {},
): ResourceSuggestion[] {
  const copy = structuredClone(input);
  const tools = catalogs.tools ?? TOOLS_CATALOG;
  const spareParts = catalogs.spareParts ?? SPARE_PARTS_CATALOG;
  const rules = catalogs.rules ?? RESOURCE_SUGGESTION_RULES;
  validateSuggestionRules(rules, tools, spareParts);
  const toolById = new Map(tools.map(item => [item.toolId, item]));
  const partById = new Map(spareParts.map(item => [item.partId, item]));
  const contexts = inferContexts(copy);
  const componentIds = new Set([
    ...copy.componentIds,
    ...copy.acceptedInspectionPoints.flatMap(point => point.componentIds),
    ...copy.observations.flatMap(item => item.componentId ? [item.componentId] : []),
  ]);
  const suggestions = new Map<string, ResourceSuggestion>();
  const add = (
    kind: ResourceSuggestion['kind'],
    catalogItemId: string,
    name: string,
    rule: ResourceSuggestionRule,
  ) => {
    const key = `${kind}:${catalogItemId}`;
    const relevantComponents = rule.componentIds.filter(id => componentIds.has(id));
    const evidence: ResourceSuggestionEvidence = {
      ruleId: rule.ruleId, inspectionContext: rule.inspectionContext,
      componentIds: relevantComponents,
      inspectionPointIds: copy.acceptedInspectionPoints
        .filter(point => !rule.componentIds.length || point.componentIds.some(id => rule.componentIds.includes(id)))
        .map(point => point.id),
      observationIds: copy.observations
        .filter(item => !item.componentId || !rule.componentIds.length || rule.componentIds.includes(item.componentId))
        .map(item => item.id),
      alertCategories: [...copy.alertCategories], alertSeverities: [...copy.alertSeverities],
      rationale: rule.rationale,
    };
    const existing = suggestions.get(key);
    if (existing) {
      suggestions.set(key, {
        ...existing,
        rationale: existing.rationale.includes(rule.rationale)
          ? existing.rationale : [...existing.rationale, rule.rationale],
        evidence: [...existing.evidence, evidence],
        compatibilityLimitations: [...new Set([...existing.compatibilityLimitations, ...rule.compatibilityLimitations])],
      });
      return;
    }
    suggestions.set(key, {
      id: `suggestion:${key}`, kind, catalogItemId, name, suggestedQuantity: 1,
      rationale: [rule.rationale], evidence: [evidence],
      compatibilityLimitations: [...rule.compatibilityLimitations], status: 'PENDING',
    });
  };
  for (const rule of rules) {
    if (!rule.enabled || rule.assetType !== copy.assetType || !contexts.has(rule.inspectionContext)) continue;
    for (const id of rule.suggestedToolIds) add('tool', id, toolById.get(id)!.name, rule);
    // Missing evidence can never be converted into a mechanical part recommendation.
    if (rule.inspectionContext !== 'missing_telemetry') {
      for (const id of rule.potentialSparePartIds) add('spare_part', id, partById.get(id)!.name, rule);
    }
  }
  return structuredClone([...suggestions.values()].sort((a, b) =>
    a.kind.localeCompare(b.kind) || a.catalogItemId.localeCompare(b.catalogItemId)));
}

export const resourceSuggestionEngine = generateResourceSuggestions;
export const suggestResources = generateResourceSuggestions;
