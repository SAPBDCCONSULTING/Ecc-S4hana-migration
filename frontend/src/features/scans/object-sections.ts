import { OBJECT_TYPE_GROUP, type ScopeGroup, typesInGroups } from '@migrax/contracts';

/** The two object pages of a scan: the data model (dictionary) and code with CDS views. */
export const OBJECT_SECTIONS = {
  'data-model': {
    title: 'Data model',
    groups: ['dictionary'],
    intro: 'Custom tables, structures, data elements, domains, views and table types in the export.',
    emptyTitle: 'No dictionary objects',
    empty: 'The export contains no dictionary objects, or they were left out of the scan scope.',
  },
  code: {
    title: 'Code & CDS',
    groups: ['code', 'cds'],
    intro: 'Programs, classes, interfaces, function groups, enhancements, transactions and CDS views.',
    emptyTitle: 'No code or CDS views',
    empty: 'The export contains no ABAP code or CDS views, or they were left out of the scan scope.',
  },
} as const satisfies Record<
  string,
  { title: string; groups: readonly ScopeGroup[]; intro: string; emptyTitle: string; empty: string }
>;

export type ObjectSection = keyof typeof OBJECT_SECTIONS;

/** Object types listed on a section's page, in the order of the type filter. "OTHER" is never offered. */
export const sectionTypes = (section: ObjectSection) =>
  typesInGroups(OBJECT_SECTIONS[section].groups).filter((t) => t !== 'OTHER');

/** The page an object type is listed on. Unknown types count as code, like the parser does. */
export const sectionOfType = (type: string): ObjectSection =>
  (OBJECT_TYPE_GROUP as Record<string, ScopeGroup | undefined>)[type] === 'dictionary'
    ? 'data-model'
    : 'code';
