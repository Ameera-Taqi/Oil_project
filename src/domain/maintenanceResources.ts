/**
 * Planning resources are preparation records, not purchase, issue, fitment or
 * maintenance authorization. Catalog references intentionally contain no live providers.
 */
export type AvailabilityStatus =
  | 'NOT_CHECKED'
  | 'AVAILABLE_AS_REPORTED'
  | 'UNAVAILABLE_AS_REPORTED'
  | 'REQUIRES_VERIFICATION';

export type CompatibilityStatus =
  | 'NOT_CHECKED'
  | 'COMPATIBLE_AS_REPORTED'
  | 'INCOMPATIBLE_AS_REPORTED'
  | 'REQUIRES_VERIFICATION';

export type ResourceOrigin = 'suggested_by_rule' | 'manual' | 'modified_by_user';
export type ResourceKind = 'tool' | 'spare_part' | 'supporting_resource';

export interface MaintenanceTool {
  readonly toolId: string;
  readonly name: string;
  readonly category: string;
  readonly calibrationVerificationRequired: boolean;
  readonly measurementCapability: string | null;
}

export interface ToolCatalogItem extends MaintenanceTool {
  readonly applicableEquipmentTypes: ReadonlyArray<string>;
  readonly notes: ReadonlyArray<string>;
}

export interface SparePart {
  readonly partId: string;
  readonly name: string;
  readonly partNumber: string | null;
  readonly componentIds: ReadonlyArray<string>;
  readonly compatibilityVerificationRequired: boolean;
}

export interface SparePartCatalogItem extends SparePart {
  readonly applicableEquipmentTypes: ReadonlyArray<string>;
  readonly notes: ReadonlyArray<string>;
}

export interface ResourceRequirement {
  readonly id: string;
  readonly kind: ResourceKind;
  readonly catalogItemId: string | null;
  readonly name: string;
  /** Deliberately independent per accepted suggestion; quantities are never auto-summed. */
  readonly quantity: number;
  readonly unit: string;
  readonly origin: ResourceOrigin;
  readonly availabilityStatus: AvailabilityStatus;
  readonly compatibilityStatus: CompatibilityStatus;
  readonly notes: string;
  readonly suggestionIds: ReadonlyArray<string>;
}

export interface ResourceSuggestionEvidence {
  readonly ruleId: string;
  readonly inspectionContext: string;
  readonly componentIds: ReadonlyArray<string>;
  readonly inspectionPointIds: ReadonlyArray<string>;
  readonly observationIds: ReadonlyArray<string>;
  readonly alertCategories: ReadonlyArray<string>;
  readonly alertSeverities: ReadonlyArray<string>;
  readonly rationale: string;
}

export interface ResourceSuggestion {
  readonly id: string;
  readonly kind: Exclude<ResourceKind, 'supporting_resource'>;
  readonly catalogItemId: string;
  readonly name: string;
  readonly suggestedQuantity: number;
  readonly rationale: ReadonlyArray<string>;
  readonly evidence: ReadonlyArray<ResourceSuggestionEvidence>;
  readonly compatibilityLimitations: ReadonlyArray<string>;
  readonly status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'MODIFIED';
}
