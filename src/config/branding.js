/**
 * Project identity, in one place. Change the name here and it updates the page
 * title, the presentation overlay, the facility entrance sign, the site
 * entry sign, portal chrome, and report branding. The site and all of its data are fictional.
 */
export const BRAND = {
  name: 'EcoOil',
  nameAr: 'إيكو أويل',
  product: 'Virtual Maintenance Pre-Job Planning & Assessment',
  productAr: 'التخطيط المسبق وتقييم الصيانة الافتراضية',
  facility: 'Gathering Centre GC-1',
  facilityAr: 'مركز التجميع ١',
  disclaimer: 'Fictional simulation site · Illustrative specifications',
  entranceNotice: 'Authorised personnel only · Report to security',
  version: '0.8.0-phase8',
  // restrained industrial palette: deep green mark, warm sand accent (oilfield / reports)
  colors: { primary: '#0f6b4c', primaryDark: '#0a4a35', accent: '#d9a441', ink: '#15181b', panel: '#f4f3ef' },
  /** Portal enterprise surfaces — distinct from condition severity semantics. */
  portal: {
    navy: '#0b1c2c',
    navyMid: '#123047',
    teal: '#1a7a6d',
    tealSoft: '#d7ebe7',
    slate: '#5b6b7c',
    slateSoft: '#e8eef3',
    surface: '#f5f7f9',
    paper: '#ffffff',
    line: '#cfd8e3',
    ink: '#14202b',
    muted: '#5a6876',
  },
  /** Condition / status semantics — do not reuse brand teal as severity. */
  severity: {
    normal: '#1f7a4d',
    monitor: '#c9a227',
    inspection: '#c45c16',
    critical: '#b42318',
    unavailable: '#6b7280',
  },
};

export const fullTitle = () => `${BRAND.name} ${BRAND.product}`;
export const portalTitle = (page) => (page ? `${page} · ${BRAND.name}` : `${BRAND.name} Maintenance Portal`);
