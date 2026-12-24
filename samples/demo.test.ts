/**
 * End-to-end check of the demo export: ZIP → parser → dictionaries → rule engine → report.
 * Uses a tiny synthetic dictionary (not the client spreadsheets) so the expected findings are stable.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { loadCatalogue } from '@migrax/rule-engine';
import { importDictionary } from '@migrax/sap-dictionary';
import { scan, type ScanReport } from '@migrax/scanner';
import { zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const EXPORT = join(__dirname, 'demo-export');
const tmp = mkdtempSync(join(tmpdir(), 'migrax-demo-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function readFolder(
  root: string,
  dir = root,
  out: Record<string, Uint8Array> = {},
): Record<string, Uint8Array> {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) readFolder(root, full, out);
    else out[relative(root, full).split('\\').join('/')] = readFileSync(full);
  }
  return out;
}

/** ECC knows COSP (cost totals); the S/4 side does not, so DICT-TABLE-001 must fire for code reading it. */
async function syntheticDictionaries() {
  const header = 'TABNAME\tFIELDNAME\tAS4LOCAL\tKEYFLAG\tROLLNAME\tDATATYPE\tLENG\tDECIMALS\tDOMNAME';
  const write = (system: string, tables: string[], fields: string[]) => {
    const dir = join(tmp, 'src', system);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'DD02L.tsv'),
      ['TABNAME\tAS4LOCAL\tTABCLASS', ...tables.map((t) => `${t}\tA\tTRANSP`)].join('\n'),
    );
    writeFileSync(join(dir, 'DD03L.tsv'), [header, ...fields].join('\n'));
    return dir;
  };
  const common = [
    'MARA\tMATNR\tA\tX\tMATNR\tCHAR\t{L}\t0\tMATNR',
    'VBAK\tVBELN\tA\tX\tVBELN_VA\tCHAR\t10\t0\tVBELN',
  ];
  const ecc = write(
    'ecc',
    ['MARA', 'VBAK', 'COSP'],
    [...common.map((f) => f.replace('{L}', '18')), 'COSP\tOBJNR\tA\tX\tJ_OBJNR\tCHAR\t22\t0\tJ_OBJNR'],
  );
  const s4 = write(
    's4',
    ['MARA', 'VBAK'],
    common.map((f) => f.replace('{L}', '40')),
  );
  await importDictionary({ system: 'ecc', sourceDir: ecc, outDir: join(tmp, 'dict', 'ecc') });
  await importDictionary({ system: 's4', sourceDir: s4, outDir: join(tmp, 'dict', 's4') });
}

let report: ScanReport;
beforeAll(async () => {
  await syntheticDictionaries();
  report = await scan({
    input: { zip: zipSync(readFolder(EXPORT)) },
    catalogue: loadCatalogue(join(__dirname, '..', 'catalogue')),
    dictionary: { sourceDir: join(tmp, 'dict', 'ecc'), targetDir: join(tmp, 'dict', 's4') },
    targetRelease: '2023',
  });
});

describe('demo export', () => {
  it('reads every object with system facts and no parse problems', () => {
    expect(report.stats.objects).toBe(29);
    expect(report.system).toMatchObject({ sid: 'DEV', unicode: true });
    expect(report.warnings).toEqual([]);
    expect(report.prechecks.filter((p) => p.level === 'blocker')).toEqual([]);
  });

  it('produces exactly the expected findings', () => {
    const found = report.findings.map((f) => `${f.ruleId} ${f.objectKey}`).sort();
    expect(found).toEqual(
      [
        'BP-TRAN-001 PROG:ZFI_CUST_UPLOAD',
        'CA-MATNR-001 TABL:ZMM_MAT_EXT',
        'CA-MATNR-001 TABL:ZMM_STOCK_SNAP',
        'CA-MATNR-001 TABL:ZSD_PRICE_AUDIT',
        'CA-MATNR-002 DTEL:ZMATNR18',
        'CA-MATNR-003 FUGR:ZMM_CONVERT',
        'CA-MATNR-004 FUGR:ZMM_CONVERT',
        'CA-MATNR-005 DDLS:ZC_PRICECONDITIONS',
        'DB-HINT-001 PROG:ZMM_STOCK_REPORT',
        'DB-ORDER-001 PROG:ZMM_LAST_PRICE',
        'DB-ORDER-002 PROG:ZFI_GL_BALANCE',
        'DB-SQL-001 PROG:ZBC_GENERIC_EXTRACT',
        'DICT-TABLE-001 PROG:ZFI_COST_REPORT',
        'FIN-CR-001 PROG:ZFI_CREDIT_CHECK',
        'FIN-IDX-002 PROG:ZFI_GL_BALANCE',
        'GEN-DYN-001 PROG:ZBC_GENERIC_EXTRACT',
        'GEN-READ-001 PROG:ZPP_VENDOR_PROTECTED',
        'MM-MSEG-001 PROG:ZMM_GR_ADJUST',
        'MM-MSEG-002 DDLS:ZC_STOCKBYMATERIAL',
        'MM-MSEG-002 PROG:ZMM_STOCK_REPORT',
        'SD-KONV-001 DDLS:ZC_PRICECONDITIONS',
        'SD-KONV-001 FUGR:ZSD_PRICING',
        'SD-KONV-001 PROG:ZSD_OLD_REBATE',
        'SD-KONV-001 PROG:ZSD_PRICE_CHECK',
        'SD-VBUK-001 CLAS:ZCL_SD_ORDER_SERVICE',
        'SD-VBUK-001 DDLS:ZC_SALESORDERSTATUS',
        'SD-VBUK-001 PROG:ZSD_DELIVERY_STATUS',
        'SD-VBUK-001 PROG:ZSD_OPEN_ORDERS',
      ].sort(),
    );
  });

  it('ranks, disposes and suggests as designed', () => {
    const top = report.findings[0]!;
    expect(`${top.ruleId} ${top.objectKey}`).toBe('MM-MSEG-001 PROG:ZMM_GR_ADJUST');
    expect(top.severity).toBe('critical');

    // Only the program that never ran is a retire candidate.
    expect(report.findings.filter((f) => f.disposition === 'retire').map((f) => f.objectKey)).toEqual([
      'PROG:ZSD_OLD_REBATE',
    ]);

    const vbuk = report.findings.find(
      (f) => f.ruleId === 'SD-VBUK-001' && f.objectKey === 'PROG:ZSD_DELIVERY_STATUS',
    )!;
    expect(vbuk.occurrences.some((o) => /\bFROM vbap\b/.test(o.suggestion ?? ''))).toBe(true);

    // The class is used by the open-orders report, so it carries a dependent.
    const service = report.findings.find((f) => f.objectKey === 'CLAS:ZCL_SD_ORDER_SERVICE')!;
    expect(service.dependents.total).toBeGreaterThan(0);

    // A literal inside a database hint is not a field reference.
    const stock = report.findings.find(
      (f) => f.ruleId === 'MM-MSEG-002' && f.objectKey === 'PROG:ZMM_STOCK_REPORT',
    )!;
    expect(stock.targets).not.toContain('MSEG-M');
  });
});
