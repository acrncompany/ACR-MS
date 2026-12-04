import ExcelJS from 'exceljs';
import type { Response } from 'express';
import { ValidationError } from '../errors/app-error.js';

/** Largest number of data rows one import accepts. */
export const MAX_NAME_IMPORT_ROWS = 500;

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** An .xlsx file is a zip: it starts with "PK\x03\x04". */
export function isXlsx(data: unknown): data is Buffer {
  return (
    Buffer.isBuffer(data) &&
    data.length > 4 &&
    data[0] === 0x50 &&
    data[1] === 0x4b &&
    data[2] === 0x03 &&
    data[3] === 0x04
  );
}

/** Template for a master with a single "Name" column (header marked required, one example). */
export async function sendNameTemplate(
  res: Response,
  file: string,
  sheet: string,
  example: string,
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheet);
  ws.columns = [{ header: 'Name *', width: 40 }];
  ws.getRow(1).font = { bold: true };
  ws.addRow([example]);
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const help = wb.addWorksheet('Instructions');
  help.columns = [
    { header: 'Column', width: 20 },
    { header: 'Rules', width: 80 },
  ];
  help.getRow(1).font = { bold: true };
  help.addRow(['Name', 'Required. The code is issued by the system.']);
  help.addRow([
    'General',
    `Row 2 is an example: replace or delete it. At most ${MAX_NAME_IMPORT_ROWS} rows.`,
  ]);
  const data = Buffer.from(await wb.xlsx.writeBuffer());
  res
    .status(200)
    .setHeader('Content-Type', XLSX)
    .setHeader('Content-Disposition', `attachment; filename="${file}"`)
    .setHeader('Cache-Control', 'private, no-store')
    .end(data);
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    if ('result' in value) return cellText(value.result as ExcelJS.CellValue);
    if ('richText' in value) {
      return value.richText
        .map((t) => t.text)
        .join('')
        .trim();
    }
    if ('text' in value) return String(value.text).trim();
    return '';
  }
  return String(value).trim();
}

/** Reads the "Name" column of the first sheet; returns each non-empty row with its sheet row number. */
export async function parseNameSheet(data: Buffer): Promise<{ row: number; name: string }[]> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(data as unknown as ArrayBuffer);
  } catch {
    throw new ValidationError(
      'The file is not a valid Excel (.xlsx) file',
      'FILE_TYPE_NOT_ALLOWED',
    );
  }
  const ws = wb.worksheets[0];
  if (!ws) throw new ValidationError('The Excel file has no sheet', 'IMPORT_EMPTY');
  let col = 0;
  ws.getRow(1).eachCell((cell, n) => {
    if (cellText(cell.value).replace(/\*/g, '').trim().toLowerCase() === 'name') col = n;
  });
  if (!col) {
    throw new ValidationError('Missing column: Name. Download the template.', 'IMPORT_BAD_HEADER');
  }
  const rows: { row: number; name: string }[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const name = cellText(ws.getRow(r).getCell(col).value);
    if (!name) continue;
    rows.push({ row: r, name });
    if (rows.length > MAX_NAME_IMPORT_ROWS) {
      throw new ValidationError(
        `At most ${MAX_NAME_IMPORT_ROWS} rows per import`,
        'IMPORT_TOO_MANY_ROWS',
      );
    }
  }
  if (rows.length === 0) throw new ValidationError('The file has no data rows', 'IMPORT_EMPTY');
  return rows;
}

/** Saves each row with `create` (one transaction per row); a refused row is reported, not fatal. */
export async function importNames(
  body: unknown,
  create: (name: string) => Promise<unknown>,
): Promise<{ total: number; created: number; errors: { row: number; message: string }[] }> {
  if (!isXlsx(body)) {
    throw new ValidationError('Choose an Excel (.xlsx) file', 'FILE_TYPE_NOT_ALLOWED');
  }
  const rows = await parseNameSheet(body);
  const errors: { row: number; message: string }[] = [];
  let created = 0;
  for (const { row, name } of rows) {
    try {
      if (name.length > 100) throw new Error('name: at most 100 characters');
      await create(name);
      created++;
    } catch (e) {
      errors.push({ row, message: e instanceof Error ? e.message : 'Could not be saved' });
    }
  }
  return { total: rows.length, created, errors };
}
