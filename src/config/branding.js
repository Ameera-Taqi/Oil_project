/**
 * Project identity, in one place. Change the name here and it updates the page
 * title, the presentation overlay, the facility entrance sign and the site
 * entry sign. The site and all of its data are fictional.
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
  // restrained industrial palette: deep green mark, warm sand accent
  colors: { primary: '#0f6b4c', primaryDark: '#0a4a35', accent: '#d9a441', ink: '#15181b', panel: '#f4f3ef' },
};

export const fullTitle = () => `${BRAND.name} ${BRAND.product}`;
