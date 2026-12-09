/**
 * Report presentation tokens derived from application branding.
 * Keep visual constants here — do not scatter hardcoded EcoOil colors in PDF writers.
 */
import { BRAND } from '../config/branding.js';

export const REPORT_TITLE = 'EcoOil — Virtual Pre-Job Assessment Report';

export const REPORT_BRAND = {
  name: BRAND.name,
  product: BRAND.product,
  facility: BRAND.facility,
  disclaimer: BRAND.disclaimer,
  colors: {
    primary: BRAND.colors.primary,
    primaryDark: BRAND.colors.primaryDark,
    accent: BRAND.colors.accent,
    ink: BRAND.colors.ink,
    panel: BRAND.colors.panel,
    muted: '#5a6570',
    rule: '#c5ccd3',
    paper: '#ffffff',
  },
  page: {
    format: 'a4' as const,
    /** Millimetres — industrial document margins. */
    marginMm: { top: 16, right: 14, bottom: 16, left: 14 },
  },
};

export const REPORT_DISCLAIMERS = {
  simulatedTelemetry: 'SIMULATED TELEMETRY — NOT LIVE INDUSTRIAL DATA',
  illustrativeLimits: 'ILLUSTRATIVE MONITORING LIMITS — NOT ENGINEERING APPROVED',
  virtualAssessment: 'VIRTUAL PRELIMINARY ASSESSMENT — PHYSICAL VERIFICATION REQUIRED',
  preJobDocument: 'PRE-JOB PREPARATION DOCUMENT — NOT MAINTENANCE AUTHORIZATION',
} as const;
