import { PassThrough } from 'node:stream';
import { strToU8, Zip, ZipDeflate } from 'fflate';

/**
 * A small streaming .xlsx (SpreadsheetML) writer on fflate, which the project already uses to read dictionary
 * spreadsheets. Strings are written inline, so cell text is never evaluated as a formula. Rows are compressed
 * and sent as they come, so a large export is never held in memory whole.
 */
export type Cell = string | number | null | undefined;

export interface SheetSpec {
  name: string;
  columns: { header: string; width: number }[];
  /** Header row in bold, frozen, with filters. Off for key/value sheets. */
  table?: boolean;
}

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const MAX_CELL_TEXT = 32_767;
const FLUSH_AT = 64 * 1024;

// Characters XML 1.0 does not allow (control characters other than tab and newlines).
// eslint-disable-next-line no-control-regex
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
const escapeXml = (s: string) =>
  s
    .replace(INVALID_XML, '')
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function columnName(index: number): string {
  let n = index + 1;
  let name = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    name = String.fromCharCode(65 + r) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

function cellXml(value: Cell, ref: string, style: number): string {
  const s = style ? ` s="${style}"` : '';
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? `<c r="${ref}"${s}><v>${value}</v></c>` : '';
  }
  const text = escapeXml(value.length > MAX_CELL_TEXT ? value.slice(0, MAX_CELL_TEXT) : value);
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
}

const sheetName = (name: string) => name.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31) || 'Sheet';

export class XlsxWriter {
  readonly stream = new PassThrough();
  private readonly zip: Zip;
  private readonly sheets: SheetSpec[];
  private written = 0;

  constructor(sheets: SheetSpec[]) {
    this.sheets = sheets;
    this.zip = new Zip((err, data, final) => {
      if (err) {
        this.stream.destroy(err);
        return;
      }
      this.stream.write(data);
      if (final) this.stream.end();
    });
    this.file(
      '[Content_Types].xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        sheets
          .map(
            (_, i) =>
              `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
          )
          .join('') +
        '</Types>',
    );
    this.file(
      '_rels/.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    );
    this.file(
      'xl/styles.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${NS}">` +
        '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
        '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
        '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
        '</styleSheet>',
    );
  }

  private file(name: string, content: string): void {
    const f = new ZipDeflate(name, { level: 6 });
    this.zip.add(f);
    f.push(strToU8(content), true);
  }

  /** Waits while the reader is slower than the writer. */
  private async drain(): Promise<void> {
    if (this.stream.writableNeedDrain) {
      await new Promise<void>((resolve, reject) => {
        const done = () => {
          this.stream.off('error', fail);
          resolve();
        };
        const fail = (err: Error) => {
          this.stream.off('drain', done);
          reject(err);
        };
        this.stream.once('drain', done);
        this.stream.once('error', fail);
      });
    }
  }

  /** Writes the next sheet (in the order given to the constructor). Returns the number of data rows. */
  async sheet(rows: AsyncIterable<Cell[]> | Iterable<Cell[]>): Promise<number> {
    const spec = this.sheets[this.written];
    if (!spec) throw new Error('No more sheets were declared');
    this.written++;
    const file = new ZipDeflate(`xl/worksheets/sheet${this.written}.xml`, { level: 6 });
    this.zip.add(file);
    const last = columnName(spec.columns.length - 1);
    let buffer =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="${NS}">` +
      (spec.table
        ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
        : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>') +
      '<sheetFormatPr defaultRowHeight="15"/><cols>' +
      spec.columns
        .map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`)
        .join('') +
      '</cols><sheetData>';
    let row = 1;
    const headerStyle = spec.table ? 1 : 0;
    if (spec.table) {
      buffer += `<row r="1">${spec.columns.map((c, i) => cellXml(c.header, `${columnName(i)}1`, headerStyle)).join('')}</row>`;
      row = 2;
    }
    let count = 0;
    for await (const values of rows) {
      buffer += `<row r="${row}">${values.map((v, i) => cellXml(v, `${columnName(i)}${row}`, 0)).join('')}</row>`;
      row++;
      count++;
      if (buffer.length >= FLUSH_AT) {
        file.push(strToU8(buffer));
        buffer = '';
        await this.drain();
      }
    }
    buffer += '</sheetData>';
    if (spec.table) buffer += `<autoFilter ref="A1:${last}${Math.max(row - 1, 1)}"/>`;
    buffer += '</worksheet>';
    file.push(strToU8(buffer), true);
    return count;
  }

  /** Writes the workbook parts and ends the stream. */
  finish(): void {
    const names = this.sheets.map((s) => escapeXml(sheetName(s.name)));
    this.file(
      'xl/workbook.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${NS}" xmlns:r="${REL_NS}"><sheets>` +
        names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
        '</sheets></workbook>',
    );
    this.file(
      'xl/_rels/workbook.xml.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        names
          .map(
            (_, i) =>
              `<Relationship Id="rId${i + 1}" Type="${REL_NS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
          )
          .join('') +
        `<Relationship Id="rId${names.length + 1}" Type="${REL_NS}/styles" Target="styles.xml"/>` +
        '</Relationships>',
    );
    this.zip.end();
  }
}
