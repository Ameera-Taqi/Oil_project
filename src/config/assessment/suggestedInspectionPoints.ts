import type { AlertCategory } from '../../domain/alerts';
import type { AssessmentPriority } from '../../domain/assessment';
import { P101_INSPECTION_AREAS, TELEMETRY_AREAS } from '../monitoring/inspectionAreas';

export interface SuggestedInspectionPointTemplate {
  readonly inspectionAreaId: string;
  readonly title: string;
  readonly description: string;
  readonly reason: string;
  readonly componentIds: ReadonlyArray<string>;
  readonly priority: AssessmentPriority;
}

/** Reuse the canonical mapping; no new model IDs for alignment, channels or unmodelled piping. */
export const SUGGESTED_INSPECTION_POINTS: ReadonlyArray<SuggestedInspectionPointTemplate> =
  P101_INSPECTION_AREAS.map(area => ({
    inspectionAreaId: area.id,
    title: area.label,
    description: area.category === 'telemetry'
      ? 'Consider verifying the measurement context. Missing evidence does not establish a mechanical defect.'
      : `Review ${area.label.toLowerCase()} as a potential inspection area; field condition is unverified.`,
    reason: area.rationale,
    componentIds: area.componentIds,
    priority: 'NOT_ASSIGNED',
  }));

/** A mechanical alert without an inspection mapping does not justify suggesting every part. */
const CATEGORY_FALLBACK: Readonly<Record<AlertCategory, ReadonlyArray<string>>> = {
  mechanical: [], data_availability: TELEMETRY_AREAS,
};

/** Only matching inspection areas are offered; acceptance and priority remain user decisions. */
export function getSuggestedInspectionPoints(
  areaIds: ReadonlyArray<string>, category: AlertCategory,
): ReadonlyArray<SuggestedInspectionPointTemplate> {
  const ids = new Set(areaIds.length ? areaIds : CATEGORY_FALLBACK[category]);
  return SUGGESTED_INSPECTION_POINTS.filter(point => ids.has(point.inspectionAreaId));
}
