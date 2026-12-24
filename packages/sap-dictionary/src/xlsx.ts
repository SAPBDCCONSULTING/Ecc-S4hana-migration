import { readFileSync } from 'node:fs';
import { Unzip, UnzipInflate, unzipSync } from 'fflate';

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, e: string) =>
    e[0] === '#'
      ? String.fromCodePoint(
          e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10),
        )
      : ENTITY[e]!,
  );

function columnIndex(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

function sharedStrings(xml: string): string[] {
  const out: string[] = [];
  for (const si of xml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    let text = '';
    for (const t of si[1]!.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)) text += t[1];
    out.push(decodeXml(text));
  }
  return out;
}

const CELL = /<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;

/**
 * Streams the rows of the first worksheet of an .xlsx file without loading the sheet XML into memory.
 * Calls onRow with the header row first. Only plain values are supported (no formulas evaluation).
 */
export async function readXlsxRows(path: string, onRow: (cells: string[]) => void): Promise<void> {
  const data = readFileSync(path);
  const strings = (() => {
    const files = unzipSync(data, { filter: (f) => f.name === 'xl/sharedStrings.xml' });
    const xml = files['xl/sharedStrings.xml'];
    return xml ? sharedStrings(new TextDecoder().decode(xml)) : [];
  })();

  await new Promise<void>((resolve, reject) => {
    const decoder = new TextDecoder();
    let buffer = '';
    let sheetFound = false;
    const handleRows = (final: boolean) => {
      let pos = 0;
      let end: number;
      while ((end = buffer.indexOf('</row>', pos)) !== -1) {
        const start = buffer.lastIndexOf('<row', end);
        const rowXml = buffer.slice(Math.max(start, pos), end);
        pos = end + 6;
        const cells: string[] = [];
        for (const m of rowXml.matchAll(CELL)) {
          const attrs = m[2]!;
          const inner = m[3] ?? '';
          cells[columnIndex(m[1]!)] = /\bt="s"/.test(attrs)
            ? (strings[Number(/<v>([^<]*)<\/v>/.exec(inner)?.[1] ?? -1)] ?? '')
            : /\bt="inlineStr"/.test(attrs)
              ? decodeXml(/<t[^>]*>([\s\S]*?)<\/t>/.exec(inner)?.[1] ?? '')
              : decodeXml(/<v>([^<]*)<\/v>/.exec(inner)?.[1] ?? '');
        }
        for (let i = 0; i < cells.length; i++) cells[i] ??= '';
        onRow(cells);
      }
      buffer = final ? '' : buffer.slice(pos);
    };

    const unzip = new Unzip((file) => {
      if (file.name !== 'xl/worksheets/sheet1.xml') return;
      sheetFound = true;
      file.ondata = (err, chunk, final) => {
        if (err) return reject(err);
        try {
          buffer += decoder.decode(chunk, { stream: !final });
          handleRows(final);
          if (final) resolve();
        } catch (e) {
          reject(e);
        }
      };
      file.start();
    });
    unzip.register(UnzipInflate);
    const step = 1 << 20;
    for (let i = 0; i < data.length; i += step)
      unzip.push(data.subarray(i, i + step), i + step >= data.length);
    if (!sheetFound) reject(new Error(`${path}: no xl/worksheets/sheet1.xml`));
  });
}

/** Streams a tab- or comma-separated text export (first line = header). */
export async function readDelimitedRows(path: string, onRow: (cells: string[]) => void): Promise<void> {
  const text = readFileSync(path, 'utf8');
  const lines = text.split(/\r?\n/);
  const delimiter = (lines[0] ?? '').includes('\t') ? '\t' : ',';
  for (const line of lines)
    if (line.trim() !== '') onRow(line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, '')));
}
