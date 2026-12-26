'use client';

import { type ColumnDef, tableFeatures, useTable } from '@tanstack/react-table';
import styles from './DataTable.module.css';

/** The table features every Migrax table uses (core rows and headers only; sorting and filtering are server-side). */
export const coreFeatures = tableFeatures({});
export type CoreFeatures = typeof coreFeatures;

const isNumeric = (meta: unknown) => (meta as { numeric?: boolean } | undefined)?.numeric === true;

/**
 * A plain, accessible data table on TanStack Table. Wide tables scroll horizontally inside a focusable region
 * so keyboard users can scroll them too. Mark a column `meta: { numeric: true }` to right-align it.
 */
export function DataTable<T extends { id: string }>({
  columns,
  data,
  label,
  minWidth = 720,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- column value types differ per column
  columns: ColumnDef<CoreFeatures, T, any>[];
  data: T[];
  label: string;
  minWidth?: number;
}) {
  const table = useTable({ features: coreFeatures, columns, data, getRowId: (row) => row.id });
  return (
    <div className={styles.scroll} tabIndex={0} role="region" aria-label={label}>
      <table className={styles.table} style={{ minWidth }}>
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((header) => (
                <th
                  key={header.id}
                  scope="col"
                  className={isNumeric(header.column.columnDef.meta) ? styles.num : undefined}
                >
                  <table.FlexRender header={header} />
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr key={row.id}>
              {row.getAllCells().map((cell) => (
                <td key={cell.id} className={isNumeric(cell.column.columnDef.meta) ? styles.num : undefined}>
                  <table.FlexRender cell={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
