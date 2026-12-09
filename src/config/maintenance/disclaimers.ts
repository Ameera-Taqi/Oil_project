import { PRE_JOB_PREPARATION_NOTICE } from '../../domain/preJobPlan';

export { PRE_JOB_PREPARATION_NOTICE };
export const PLANNING_PHYSICAL_VERIFICATION_NOTICE =
  'Planning suggestions require physical verification and review against approved equipment information.';
export const PLANNING_RESOURCE_NOTICE =
  'Suggested tools and potential spare parts are preparation prompts only; availability and compatibility must be verified.';
export const PLANNING_SITE_REQUIREMENTS_NOTICE =
  'Consult authorized permit-to-work, isolation, lockout/tagout, access and site safety procedures. This document does not provide those procedures.';
export const PLANNING_COMPLETENESS_NOTICE =
  'Preparation documentation complete does not mean safe to operate, safe to maintain, or authorized to begin work.';

export const MAINTENANCE_PLANNING_DISCLAIMERS = [
  PRE_JOB_PREPARATION_NOTICE,
  PLANNING_PHYSICAL_VERIFICATION_NOTICE,
  PLANNING_RESOURCE_NOTICE,
  PLANNING_SITE_REQUIREMENTS_NOTICE,
  PLANNING_COMPLETENESS_NOTICE,
] as const;
