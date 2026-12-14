import ExcelJS from 'exceljs';
import { ValidationError } from '../../../core/errors/app-error.js';

/** Largest number of data rows one import accepts. */
export const MAX_IMPORT_ROWS = 500;

/** A row as the create schema expects it, plus the manager's code (resolved by the server). */
export interface ImportRow {
  firstName?: string;
  lastName?: string;
  email?: string;
  mobNo?: string;
  managerCode?: string;
  joinDate?: string;
  dateOfBirth?: string;
  gender?: string;
  maritalStatus?: string;
  address: Record<string, string | number | null>;
  emergencyContact: Record<string, string>;
  idProofType?: string;
  bank: Record<string, string>;
  status?: string;
}

interface Column {
  header: string;
  required?: boolean;
  width: number;
  note?: string;
  example: string;
  /** Feeds this cell into the row payload. */
  set: (target: ImportRow, value: string) => void;
}

const upper = (v: string) => v.toUpperCase().replace(/\s+/g, '_');

const COLUMNS: Column[] = [
  {
    header: 'First Name',
    required: true,
    width: 18,
    example: 'Anita',
    set: (r, v) => (r.firstName = v),
  },
  { header: 'Last Name', width: 18, example: 'Nair', set: (r, v) => (r.lastName = v) },
  { header: 'Email', width: 28, example: 'anita@example.com', set: (r, v) => (r.email = v) },
  { header: 'Mob No', width: 16, example: '9876543210', set: (r, v) => (r.mobNo = v) },
  {
    header: 'Reporting Manager Code',
    width: 22,
    note: 'Code of an ACTIVE employee, e.g. ACR-0001. Leave empty for none.',
    example: '',
    set: (r, v) => (r.managerCode = v),
  },
  {
    header: 'Join Date',
    required: true,
    width: 14,
    note: 'YYYY-MM-DD',
    example: '2026-01-15',
    set: (r, v) => (r.joinDate = v),
  },
  {
    header: 'Date of Birth',
    width: 14,
    note: 'YYYY-MM-DD',
    example: '1999-05-20',
    set: (r, v) => (r.dateOfBirth = v),
  },
  {
    header: 'Gender',
    width: 12,
    note: 'MALE or FEMALE',
    example: 'FEMALE',
    set: (r, v) => (r.gender = upper(v)),
  },
  {
    header: 'Marital Status',
    width: 15,
    note: 'SINGLE or MARRIED',
    example: 'SINGLE',
    set: (r, v) => (r.maritalStatus = upper(v)),
  },
  {
    header: 'House Name',
    width: 20,
    example: 'Rose Villa',
    set: (r, v) => (r.address['houseName'] = v),
  },
  {
    header: 'Post Office',
    width: 18,
    example: 'Kakkanad',
    set: (r, v) => (r.address['postOffice'] = v),
  },
  {
    header: 'District',
    width: 16,
    example: 'Ernakulam',
    set: (r, v) => (r.address['district'] = v),
  },
  { header: 'Pin Code', width: 12, example: '682030', set: (r, v) => (r.address['pinCode'] = v.trim() ? Number(v) : null) },
  { header: 'State', width: 16, example: 'Kerala', set: (r, v) => (r.address['state'] = v) },
  {
    header: 'Emergency Contact Name',
    width: 24,
    example: 'Ravi Nair',
    set: (r, v) => (r.emergencyContact['name'] = v),
  },
  {
    header: 'Emergency Contact Relation',
    width: 26,
    example: 'Father',
    set: (r, v) => (r.emergencyContact['relation'] = v),
  },
  {
    header: 'Emergency Contact Mob No',
    width: 24,
    example: '9876500000',
    set: (r, v) => (r.emergencyContact['mobNo'] = v),
  },
  {
    header: 'ID Proof Type',
    width: 18,
    note: 'AADHAAR, PAN, PASSPORT, VOTER_ID or DRIVING_LICENCE',
    example: 'AADHAAR',
    set: (r, v) => (r.idProofType = upper(v)),
  },
  {
    header: 'Account Holder',
    width: 20,
    example: 'Anita Nair',
    set: (r, v) => (r.bank['accountHolder'] = v),
  },
  {
    header: 'Bank Name',
    width: 20,
    example: 'State Bank of India',
    set: (r, v) => (r.bank['bankName'] = v),
  },
  {
    header: 'Account Number',
    width: 20,
    example: '123456789012',
    set: (r, v) => (r.bank['accountNumber'] = v),
  },
  { header: 'IFSC', width: 14, example: 'SBIN0001234', set: (r, v) => (r.bank['ifsc'] = v) },
  { header: 'Bank Branch', width: 18, example: 'Kakkanad', set: (r, v) => (r.bank['branch'] = v) },
  {
    header: 'Status',
    width: 12,
    note: 'Active or Inactive (empty = Active)',
    example: 'Active',
    set: (r, v) => (r.status = v.charAt(0).toUpperCase() + v.slice(1).toLowerCase()),
  },
];

const norm = (s: string) => s.replace(/\*/g, '').trim().toLowerCase();

/** The template: header row (required marked with *), one example row and an instructions sheet. */
export async function buildTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('People');
  ws.columns = COLUMNS.map((c) => ({
    header: c.required ? `${c.header} *` : c.header,
    width: c.width,
  }));
  const header = ws.getRow(1);
  header.font = { bold: true };
  header.eachCell((cell, n) => {
    const note = COLUMNS[n - 1]?.note;
    if (note) cell.note = note;
  });
  ws.addRow(COLUMNS.map((c) => c.example));
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  // Keep leading zeros and long numbers as typed: mobile, pin code, account number columns.
  for (const h of ['Mob No', 'Pin Code', 'Account Number', 'Emergency Contact Mob No']) {
    ws.getColumn(COLUMNS.findIndex((c) => c.header === h) + 1).numFmt = '@';
  }

  const help = wb.addWorksheet('Instructions');
  help.columns = [
    { header: 'Column', width: 30 },
    { header: 'Rules', width: 80 },
  ];
  help.getRow(1).font = { bold: true };
  for (const c of COLUMNS) {
    help.addRow([c.header, `${c.required ? 'Required. ' : 'Optional. '}${c.note ?? ''}`.trim()]);
  }
  help.addRow([]);
  help.addRow([
    'General',
    `Row 2 of the People sheet is an example: replace or delete it. At most ${MAX_IMPORT_ROWS} rows. The code is issued by the system.`,
  ]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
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

/** Reads the first sheet. Returns each non-empty data row with its sheet row number. */
export async function parseSpreadsheet(data: Buffer): Promise<{ row: number; value: ImportRow }[]> {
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

  const byHeader = new Map<string, number>();
  ws.getRow(1).eachCell((cell, n) => byHeader.set(norm(cellText(cell.value)), n));
  const missing = COLUMNS.filter((c) => c.required && !byHeader.has(norm(c.header)));
  if (missing.length) {
    throw new ValidationError(
      `Missing column: ${missing.map((c) => c.header).join(', ')}. Download the template.`,
      'IMPORT_BAD_HEADER',
    );
  }

  const rows: { row: number; value: ImportRow }[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const value: ImportRow = { address: {}, emergencyContact: {}, bank: {} };
    let any = false;
    for (const col of COLUMNS) {
      const n = byHeader.get(norm(col.header));
      const text = n ? cellText(ws.getRow(r).getCell(n).value) : '';
      if (text) {
        any = true;
        col.set(value, text);
      }
    }
    if (!any) continue;
    rows.push({ row: r, value });
    if (rows.length > MAX_IMPORT_ROWS) {
      throw new ValidationError(
        `At most ${MAX_IMPORT_ROWS} rows per import`,
        'IMPORT_TOO_MANY_ROWS',
      );
    }
  }
  if (rows.length === 0) throw new ValidationError('The file has no data rows', 'IMPORT_EMPTY');
  return rows;
}

/** An .xlsx file is a zip: it starts with "PK\x03\x04". */
export function looksLikeXlsx(data: unknown): data is Buffer {
  return (
    Buffer.isBuffer(data) &&
    data.length > 4 &&
    data[0] === 0x50 &&
    data[1] === 0x4b &&
    data[2] === 0x03 &&
    data[3] === 0x04
  );
}
