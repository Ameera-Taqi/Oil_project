import type { SparePartCatalogItem } from '../../domain/maintenanceResources';

export const SPARE_PARTS_CATALOG_VERSION = '1.0.0';
const verify = 'Illustrative item only. Verify dimensions, material, service, equipment configuration and approved parts data before selection.';

export const SPARE_PARTS_CATALOG: ReadonlyArray<SparePartCatalogItem> = [
  {
    partId: 'PART-DEMO-DE-BEARING', name: 'Drive-end bearing', partNumber: 'DEMO-PN-DE-BRG',
    componentIds: ['P-101:bearing_de'], compatibilityVerificationRequired: true,
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [verify],
  },
  {
    partId: 'PART-DEMO-NDE-BEARING', name: 'Non-drive-end bearing', partNumber: 'DEMO-PN-NDE-BRG',
    componentIds: ['P-101:bearing_nde'], compatibilityVerificationRequired: true,
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [verify],
  },
  {
    partId: 'PART-DEMO-BEARING-KIT', name: 'Bearing kit', partNumber: 'DEMO-PN-BRG-KIT',
    componentIds: ['P-101:bearing_de', 'P-101:bearing_nde', 'P-101:bearing_housing'],
    compatibilityVerificationRequired: true, applicableEquipmentTypes: ['centrifugal_pump'], notes: [verify],
  },
  {
    partId: 'PART-DEMO-MECHANICAL-SEAL', name: 'Mechanical seal assembly', partNumber: 'DEMO-PN-SEAL',
    componentIds: ['P-101:mechanical_seal'], compatibilityVerificationRequired: true,
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [verify],
  },
  {
    partId: 'PART-DEMO-COUPLING-ELEMENT', name: 'Coupling flexible element', partNumber: 'DEMO-PN-COUPLING',
    componentIds: ['P-101:coupling'], compatibilityVerificationRequired: true,
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [verify],
  },
  {
    partId: 'PART-DEMO-GASKET-SET', name: 'Gasket set', partNumber: 'DEMO-PN-GASKETS',
    componentIds: ['P-101:pump_casing', 'P-101:mechanical_seal'], compatibilityVerificationRequired: true,
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [verify],
  },
  {
    partId: 'PART-DEMO-O-RING-SET', name: 'O-ring set', partNumber: 'DEMO-PN-ORINGS',
    componentIds: ['P-101:shaft', 'P-101:mechanical_seal'], compatibilityVerificationRequired: true,
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [verify],
  },
  {
    partId: 'PART-DEMO-IMPELLER', name: 'Impeller', partNumber: 'DEMO-PN-IMPELLER',
    componentIds: ['P-101:impeller'], compatibilityVerificationRequired: true,
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [verify],
  },
  {
    partId: 'PART-DEMO-SHAFT-SLEEVE', name: 'Shaft sleeve', partNumber: 'DEMO-PN-SLEEVE',
    componentIds: ['P-101:shaft'], compatibilityVerificationRequired: true,
    applicableEquipmentTypes: ['centrifugal_pump'], notes: [verify],
  },
  {
    partId: 'PART-DEMO-FASTENER-KIT', name: 'Compatible fastener kit', partNumber: 'DEMO-PN-FASTENERS',
    componentIds: ['P-101:bearing_housing', 'P-101:coupling', 'P-101:pump_casing'],
    compatibilityVerificationRequired: true, applicableEquipmentTypes: ['centrifugal_pump'], notes: [verify],
  },
] as const;

export const sparePartsCatalog = { version: SPARE_PARTS_CATALOG_VERSION, items: SPARE_PARTS_CATALOG } as const;

export function getSparePartCatalogItem(id: string): SparePartCatalogItem | null {
  return SPARE_PARTS_CATALOG.find(item => item.partId === id) ?? null;
}

export function validateSparePartsCatalog(items: ReadonlyArray<SparePartCatalogItem> = SPARE_PARTS_CATALOG): void {
  const ids = new Set<string>();
  for (const item of items) {
    if (!item.partId.startsWith('PART-DEMO-') || !item.name.trim() || !item.componentIds.length) {
      throw new Error('Malformed illustrative spare-part catalog item.');
    }
    if (ids.has(item.partId)) throw new Error(`Duplicate illustrative spare-part ID: ${item.partId}`);
    ids.add(item.partId);
    if (item.partNumber !== null && !item.partNumber.startsWith('DEMO-PN-')) {
      throw new Error(`Non-illustrative part number is not allowed: ${item.partId}`);
    }
    if (!item.compatibilityVerificationRequired) {
      throw new Error(`Illustrative spare part must require compatibility verification: ${item.partId}`);
    }
  }
}
