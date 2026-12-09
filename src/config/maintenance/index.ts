import { validateSparePartsCatalog } from './sparePartsCatalog';
import { validateSuggestionRules } from './suggestionRules';
import { validateToolsCatalog } from './toolsCatalog';

export * from './checklistTemplates';
export * from './disclaimers';
export * from './id';
export * from './sparePartsCatalog';
export * from './suggestionRules';
export * from './toolsCatalog';

export function validateMaintenanceCatalogs(): void {
  validateToolsCatalog();
  validateSparePartsCatalog();
  validateSuggestionRules();
}
