import type { ScopeGroup } from '@migrax/contracts';

/** How the scope groups are described in the setup wizard and in the project settings. */
export const GROUP_LABEL: Record<ScopeGroup, { title: string; text: string }> = {
  dictionary: { title: 'Tables and dictionary', text: 'Custom tables, data elements, domains, views' },
  code: { title: 'ABAP code', text: 'Programs, classes, function groups, enhancements' },
  cds: { title: 'CDS views', text: 'Definitions and the tables they read' },
};
