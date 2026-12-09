import type { ObservationCategory } from '../../domain/inspection';

export interface ObservationTemplate {
  readonly id: string;
  readonly category: ObservationCategory;
  readonly text: string;
}

/** Optional authored phrases. Selecting one records a user's note, not a sensor inference. */
export const OBSERVATION_TEMPLATES: ReadonlyArray<ObservationTemplate> = [
  { id: 'virtual-location', category: 'observed_virtual', text: 'Component location reviewed in the virtual model.' },
  { id: 'virtual-access', category: 'observed_virtual', text: 'Access in the model differs between assembled and exploded views.' },
  { id: 'telemetry-change', category: 'indicated_telemetry', text: 'A change is visible in the captured simulated readings.' },
  { id: 'rule-suggestion', category: 'suggested_by_rule', text: 'Inspection area suggested by the captured monitoring rule.' },
  { id: 'hypothesis', category: 'user_hypothesis', text: 'This component may be relevant; the cause is unconfirmed.' },
  { id: 'verify-field', category: 'requires_physical_verification', text: 'Verify this area during a physical inspection.' },
  { id: 'verify-measurement', category: 'requires_physical_verification', text: 'Measurement needs independent verification.' },
  { id: 'limited-information', category: 'insufficient_information', text: 'Available information is insufficient to assess this area.' },
];
