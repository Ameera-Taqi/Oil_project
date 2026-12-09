/** Shared industrial boundaries for desktop, VR, and assessment completion. */
export {
  ILLUSTRATIVE_LIMITS_NOTICE, RULE_BASED_INDICATION_NOTICE,
  SIMULATED_TELEMETRY_NOTICE, VIRTUAL_PRELIMINARY_ASSESSMENT_NOTICE,
} from '../../domain/assessment';

export const ASSESSMENT_COMPLETION_NOTICE =
  'Completing this virtual assessment does not confirm equipment condition, complete a field inspection or authorize maintenance.';
export const ASSESSMENT_PHYSICAL_VERIFICATION_NOTICE =
  'EcoOil does not replace physical equipment inspection, approved engineering procedures, manufacturer maintenance instructions, permit-to-work, equipment isolation, lockout/tagout, site safety procedures or qualified engineering judgment.';
export const ASSESSMENT_PRIORITY_NOTICE =
  'Proposed inspection priority only. It is not an approved work-order priority or operational instruction.';
export const CAPTURED_EVIDENCE_NOTICE =
  'Captured assessment evidence is historical. Current telemetry, alert state and monitoring limits may differ.';
export const ASSESSMENT_LOCAL_STORAGE_NOTICE =
  'Saved on this device, in this browser profile and website origin only. A different tunnel hostname has separate storage. Use a JSON backup for manual transfer; there is no cross-device sync.';
export const ASSESSMENT_MEMORY_FALLBACK_NOTICE =
  'WARNING: IndexedDB is unavailable. Assessment records are held in session memory only and will be lost when this page is closed or reloaded. Export a JSON backup before leaving. Save confirmations below do not mean durable device storage.';
