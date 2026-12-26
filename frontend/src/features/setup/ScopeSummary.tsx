import type { ScanScope } from '@migrax/contracts';

const GROUP: Record<ScanScope['groups'][number], string> = {
  dictionary: 'tables and dictionary',
  code: 'ABAP code',
  cds: 'CDS views',
};

/** One line describing a scope, e.g. "ABAP code and CDS views in ZSD, ZMM". */
export function scopeText(scope: ScanScope | null): string {
  if (!scope) return 'Everything in the export';
  const groups =
    scope.groups.length === 3
      ? 'All object types'
      : scope.groups
          .map((g) => GROUP[g])
          .join(' and ')
          .replace(/^./, (c) => c.toUpperCase());
  if (scope.packages === null) return `${groups} in all packages`;
  const shown = scope.packages.slice(0, 6).join(', ');
  const more = scope.packages.length > 6 ? ` and ${scope.packages.length - 6} more` : '';
  return `${groups} in ${scope.packages.length === 1 ? 'package' : 'packages'} ${shown}${more}`;
}
