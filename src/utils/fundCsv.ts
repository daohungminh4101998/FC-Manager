import type { FundExport, FundFileError, FundImport } from '../types';
// With the extension because scripts/test-rls.mjs loads this file straight into Node.
import { methodLabels, statusLabels } from './contribution.ts';

// The fund as one CSV file: a few lines about the file, then the payments and the expenses.
// Readable in Excel and complete enough to restore everything from. A contribution has no table of
// its own: each of its payment rows repeats its details. buildFundCsv and parseFundCsv must stay in
// step.

const DELIMITER = ',';
const VERSION = '3';

const TITLE = 'BÁO CÁO QUỸ';
const TOTAL_LABELS = { totalPaid: 'Tổng đã đóng', totalSpent: 'Tổng đã chi', balance: 'Quỹ còn lại' };

const TABLES = {
  payments: {
    title: 'ĐÓNG QUỸ',
    columns: [
      'Tên đợt', 'Cầu thủ', 'Số áo', 'Phải đóng', 'Đã đóng', 'Còn thiếu', 'Trạng thái', 'Lần', 'Ngày đóng',
      'Số tiền lần này', 'Hình thức', 'Ghi chú', 'Ghi nhận lúc', 'Mỗi người', 'Hạn đóng', 'Mô tả đợt', 'Tạo đợt lúc',
      'Vị trí', 'Mã giao dịch', 'Mã người đóng', 'Mã cầu thủ', 'Mã đợt',
    ],
  },
  expenses: {
    title: 'KHOẢN CHI',
    columns: ['Nội dung', 'Số tiền', 'Ngày chi', 'Hình thức', 'Ghi chú', 'Ghi nhận lúc', 'Mã khoản chi'],
  },
};
type TableName = keyof typeof TABLES;

// ---------------------------------------------------------------
// Writing
// ---------------------------------------------------------------
type Cell = string | number | null | undefined;

const quote = (text: string) => (/[",;\t\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);

/** Excel runs a cell starting with one of these as a formula, and players choose their own names. */
const guardFormula = (text: string | null) => (text && /^[=+\-@'\t\r]/.test(text) ? `'${text}` : text);
const unguardFormula = (text: string) => (text.startsWith("'") ? text.slice(1) : text);

/** 2026-12-30 or 2026-12-30 17:05:00 → 30/12/2026, 30/12/2026 17:05:00 */
const toFileDate = (value: string | null) => value && value.replace(/^(\d+)-(\d+)-(\d+)/, '$3/$2/$1');

/** The keys keep rows with the same first key in a fixed order, so equal data gives equal files. */
function sortBy<T>(rows: T[], ...keys: ((row: T) => string)[]): T[] {
  return [...rows].sort((a, b) => {
    for (const key of keys) {
      const order = key(a).localeCompare(key(b), 'vi');
      if (order !== 0) return order;
    }
    return 0;
  });
}

/** Rows of `rows` per value of `key`. */
function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group) group.push(row);
    else groups.set(key(row), [row]);
  }
  return groups;
}

const sum = (rows: { amount: number }[]) => rows.reduce((total, row) => total + row.amount, 0);

const methodToLabel = (method: string) => (methodLabels as Record<string, string>)[method] ?? method;

export function buildFundCsv(data: FundExport): string {
  const paymentsOf = groupBy(
    sortBy(data.payments, (p) => p.paidAt, (p) => p.createdAt, (p) => p.id),
    (p) => p.contributionPlayerId
  );
  const playersOf = groupBy(
    sortBy(data.players, (p) => p.name, (p) => p.id),
    (p) => p.contributionId
  );
  const paidBy = (playerId: string) => sum(paymentsOf.get(playerId) ?? []);

  const paymentRows: Cell[][] = [];
  for (const c of sortBy(data.contributions, (c) => c.createdAt, (c) => c.id)) {
    const name = guardFormula(c.name);
    const details = [c.defaultAmount, toFileDate(c.dueDate), guardFormula(c.description), toFileDate(c.createdAt)];
    const noPayment = Array<null>(6).fill(null);
    const players = playersOf.get(c.id);
    // Nobody has to pay: one row with only the contribution, or a restore would lose it.
    if (!players) {
      paymentRows.push([name, ...Array<null>(6).fill(null), ...noPayment, ...details, null, null, null, null, c.id]);
    }

    for (const p of players ?? []) {
      const paid = paidBy(p.id);
      const person = [
        name, guardFormula(p.name), p.jerseyNumber, p.amountDue, paid, Math.max(p.amountDue - paid, 0),
        statusLabels[p.status],
      ];
      const payments = paymentsOf.get(p.id);
      if (!payments) paymentRows.push([...person, ...noPayment, ...details, p.position, null, p.id, p.playerId, c.id]);
      payments?.forEach((t, index) => {
        paymentRows.push([
          ...person, index + 1, toFileDate(t.paidAt), t.amount, methodToLabel(t.method), guardFormula(t.note),
          toFileDate(t.createdAt), ...details, p.position, t.id, p.id, p.playerId, c.id,
        ]);
      });
    }
  }

  const expenseRows = sortBy(data.expenses, (e) => e.spentAt, (e) => e.createdAt, (e) => e.id).map((e): Cell[] => [
    guardFormula(e.description), e.amount, toFileDate(e.spentAt), methodToLabel(e.method), guardFormula(e.note),
    toFileDate(e.createdAt), e.id,
  ]);

  const totalPaid = sum(data.payments);
  const totalSpent = sum(data.expenses);
  const table = (name: TableName, rows: Cell[][]): Cell[][] => [[TABLES[name].title], TABLES[name].columns, ...rows];
  const records: Cell[][] = [
    [TITLE, guardFormula(data.teamName)],
    ['Xuất lúc', toFileDate(data.exportedAt)],
    [TOTAL_LABELS.totalPaid, totalPaid],
    [TOTAL_LABELS.totalSpent, totalSpent],
    [TOTAL_LABELS.balance, totalPaid - totalSpent],
    ['Mã đội', data.teamId],
    ['Phiên bản file', VERSION],
    [],
    ...table('payments', paymentRows),
    [],
    ...table('expenses', expenseRows),
  ];
  const lines = records.map((cells) => cells.map((cell) => quote(String(cell ?? ''))).join(DELIMITER));
  // Without the byte order mark, Excel reads the file as ANSI and breaks every accented letter.
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

// ---------------------------------------------------------------
// Reading
// ---------------------------------------------------------------
/** The file as a whole can't be read; the message can be shown to the user. */
export class FundFileProblem extends Error {}

export function decodeFundFile(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new FundFileProblem(
      'File không còn đúng bảng mã nên tiếng Việt đã hỏng. Hãy dùng file gốc tải từ app; nếu lưu lại bằng Excel thì chọn kiểu "CSV UTF-8".'
    );
  }
}

/** Splits CSV text into records. Each one is a row in Excel, even with line breaks inside a cell. */
function splitRecords(text: string, delimiter: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let cell = '';
  let isQuoted = false;
  const endCell = () => {
    record.push(cell);
    cell = '';
  };
  const endRecord = () => {
    endCell();
    records.push(record);
    record = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (isQuoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') cell += text[++i];
      else isQuoted = false;
    } else if (char === '"' && cell === '') isQuoted = true;
    else if (char === delimiter) endCell();
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      endRecord();
    } else cell += char;
  }
  if (isQuoted) throw new FundFileProblem('File bị hỏng: có dấu ngoặc kép mở mà không đóng.');
  if (cell !== '' || record.length > 0) endRecord();
  return records;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** 30/12/2026 → 2026-12-30, or null if there is no such day. */
function fromFileDate(text: string): string | null {
  const [, day, month, year] = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text) ?? [];
  if (!year) return null;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  return date.getTime() > 0 && date.toISOString().startsWith(iso) ? iso : null;
}

/** 30/12/2026 17:05:00 → 2026-12-30 17:05:00. Excel drops the seconds when it saves. */
function fromFileTime(text: string): string | null {
  const [, day, hour, minute, second = '00'] = /^(\S+) +(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text) ?? [];
  const date = day && fromFileDate(day);
  if (!date || Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) return null;
  return `${date} ${hour.padStart(2, '0')}:${minute}:${second}`;
}

function labelToKey<K extends string>(labels: Record<K, string>, label: string): K | undefined {
  return (Object.keys(labels) as K[]).find((key) => labels[key] === label.normalize('NFC'));
}

/** Reads the cells of one row, noting everything that is wrong with it. */
class RowReader {
  readonly line: number;
  private readonly cells: Map<string, string>;
  private readonly errors: FundFileError[];

  constructor(line: number, cells: Map<string, string>, errors: FundFileError[]) {
    this.line = line;
    this.cells = cells;
    this.errors = errors;
  }

  fail(message: string) {
    this.errors.push({ line: this.line, message });
  }

  has(column: string) {
    return this.raw(column) !== '';
  }

  raw(column: string) {
    return (this.cells.get(column) ?? '').trim();
  }

  optionalText(column: string): string | null {
    return unguardFormula(this.cells.get(column) ?? '') || null;
  }

  text(column: string): string {
    const text = this.optionalText(column);
    if (!text?.trim()) this.fail(`Cột "${column}" đang trống`);
    return text ?? '';
  }

  /** Runs `parse` on the cell, which must not be empty. When that fails the result is undefined. */
  private parsed<T>(column: string, parse: (text: string) => T | null | undefined, expected: string): T {
    const text = this.raw(column);
    const value = text === '' ? null : parse(text);
    if (value === null || value === undefined) {
      this.fail(text === '' ? `Cột "${column}" đang trống` : `Cột "${column}": "${text}" ${expected}`);
    }
    return (value ?? undefined) as T;
  }

  id(column: string) {
    return this.parsed(column, (text) => (UUID.test(text) ? text.toLowerCase() : null), 'không phải mã hợp lệ');
  }

  wholeNumber(column: string, min = 0) {
    return this.parsed(
      column,
      (text) => (/^\d{1,12}$/.test(text) && Number(text) >= min ? Number(text) : null),
      `không hợp lệ, cần số nguyên${min > 0 ? ' lớn hơn 0' : ''} viết liền như 200000`
    );
  }

  date(column: string) {
    return this.parsed(column, fromFileDate, 'không phải ngày hợp lệ, cần dạng 30/12/2026');
  }

  time(column: string) {
    return this.parsed(column, fromFileTime, 'không hợp lệ, cần dạng 30/12/2026 17:05:00');
  }

  label<K extends string>(column: string, labels: Record<K, string>) {
    return this.parsed(
      column,
      (text) => labelToKey(labels, text),
      `không hợp lệ, cần một trong: ${Object.values(labels).join(', ')}`
    );
  }
}

export interface ParsedFundFile {
  data: FundImport;
  errors: FundFileError[];
  /** Totals in the file that don't match its own rows, which usually means it was edited. */
  warnings: string[];
}

/**
 * Reads a file made by buildFundCsv, also after Excel saved it again (other delimiter, no seconds).
 * `data` is only complete when there are no errors. Throws FundFileProblem if it isn't such a file.
 */
export function parseFundCsv(source: string, teamId: string): ParsedFundFile {
  const text = source.replace(/^\uFEFF/, '');
  const [, delimiter] = new RegExp(`^"?${TITLE}"?([,;\\t]?)`).exec(text.slice(0, 100).normalize('NFC')) ?? [];
  if (delimiter === undefined) {
    throw new FundFileProblem('Đây không phải file quỹ do app xuất ra: dòng đầu phải là "BÁO CÁO QUỸ".');
  }
  const records = splitRecords(text, delimiter || DELIMITER);

  const errors: FundFileError[] = [];
  // What comes before the tables: a label and its value on every line.
  const labels = new Map<string, { value: string; line: number }>();
  const tables = new Map<TableName, RowReader[]>();
  let table: TableName | null = null;
  let columns: string[] | null = null;

  records.forEach((cells, index) => {
    const line = index + 1;
    const first = cells[0].trim().normalize('NFC');
    const others = cells.slice(1).filter((cell) => cell.trim() !== '');
    if (first === '' && others.length === 0) return;

    if (others.length === 0) {
      const next = (Object.keys(TABLES) as TableName[]).find((name) => TABLES[name].title === first);
      if (next) {
        if (tables.has(next)) errors.push({ line, message: `Bảng "${first}" xuất hiện hai lần` });
        tables.set(next, []);
        table = next;
        columns = null;
        return;
      }
    }
    if (!table) {
      labels.set(first, { value: (cells[1] ?? '').trim(), line });
      return;
    }
    if (!columns) {
      columns = cells.map((cell) => cell.trim().normalize('NFC'));
      const missing = TABLES[table].columns.filter((column) => !columns?.includes(column));
      if (missing.length > 0) {
        errors.push({ line, message: `Bảng "${TABLES[table].title}" thiếu cột: ${missing.join(', ')}` });
      }
      return;
    }
    const row = new Map(columns.map((column, i) => [column, cells[i] ?? '']));
    tables.get(table)?.push(new RowReader(line, row, errors));
  });

  if (labels.get('Phiên bản file')?.value !== VERSION) {
    throw new FundFileProblem(`File thuộc phiên bản khác: "Phiên bản file" phải là ${VERSION}.`);
  }
  const fileTeam = labels.get('Mã đội');
  if (fileTeam?.value.toLowerCase() !== teamId) {
    errors.push({
      line: fileTeam?.line ?? null,
      message: fileTeam?.value ? 'File này là của đội khác, không phải đội đang mở' : 'Thiếu "Mã đội"',
    });
  }
  for (const name of Object.keys(TABLES) as TableName[]) {
    if (!tables.has(name)) errors.push({ line: null, message: `Thiếu bảng "${TABLES[name].title}"` });
  }

  const data: FundImport = { teamId, contributions: [], players: [], payments: [], expenses: [] };
  const warnings: string[] = [];
  // With a table or column missing, every single row would be reported as well.
  if (errors.length > 0) return { data, errors, warnings };

  const linesById = new Map<string, number>();
  const checkUnique = (row: RowReader, column: string, id: string) => {
    if (!id) return;
    const line = linesById.get(id);
    if (line) row.fail(`"${column}" trùng với dòng ${line}`);
    else linesById.set(id, row.line);
  };

  /** Rows with the same code repeat the same values. A cell that was already reported is skipped. */
  const checkSame = <T extends { line: number }>(row: RowReader, code: string, known: T, current: T, columns: Partial<Record<keyof T, string>>) => {
    for (const key of Object.keys(columns) as (keyof T)[]) {
      const isReadable = [known[key], current[key]].every((value) => value !== undefined && value !== '');
      if (isReadable && known[key] !== current[key]) {
        row.fail(`Cột "${columns[key]}" khác với dòng ${known.line}, dù cùng một "${code}"`);
      }
    }
  };

  // Every row belongs to a contribution. A person has one row per payment, or a single row without
  // a payment; a contribution without people has a single row without a person.
  const contributions = new Map<string, FundImport['contributions'][number]>();
  const people = new Map<string, FundImport['players'][number]>();
  const personLines = new Map<string, number>();
  const paidInFile = new Map<string, number>();
  const PAYMENT_COLUMNS = ['Ngày đóng', 'Số tiền lần này', 'Hình thức', 'Ghi chú', 'Ghi nhận lúc'];
  const PERSON_COLUMNS = ['Cầu thủ', 'Số áo', 'Phải đóng', 'Trạng thái', 'Vị trí', 'Mã người đóng', 'Mã cầu thủ'];
  for (const row of tables.get('payments') ?? []) {
    const contribution = {
      line: row.line,
      id: row.id('Mã đợt'),
      name: row.text('Tên đợt'),
      defaultAmount: row.wholeNumber('Mỗi người'),
      dueDate: row.has('Hạn đóng') ? row.date('Hạn đóng') : null,
      description: row.optionalText('Mô tả đợt'),
      createdAt: row.time('Tạo đợt lúc'),
    };
    const knownContribution = contributions.get(contribution.id);
    if (knownContribution) {
      checkSame(row, 'Mã đợt', knownContribution, contribution, {
        name: 'Tên đợt', defaultAmount: 'Mỗi người', dueDate: 'Hạn đóng', description: 'Mô tả đợt', createdAt: 'Tạo đợt lúc',
      });
    } else if (contribution.id) {
      checkUnique(row, 'Mã đợt', contribution.id);
      contributions.set(contribution.id, contribution);
      data.contributions.push(contribution);
    }
    if (![...PERSON_COLUMNS, ...PAYMENT_COLUMNS, 'Mã giao dịch'].some((column) => row.has(column))) {
      if (knownContribution) row.fail('Dòng này không có thông tin cầu thủ');
      continue;
    }

    const person = {
      line: row.line,
      id: row.id('Mã người đóng'),
      contributionId: contribution.id,
      playerId: row.id('Mã cầu thủ'),
      name: row.text('Cầu thủ'),
      jerseyNumber: row.wholeNumber('Số áo'),
      position: row.raw('Vị trí'),
      amountDue: row.wholeNumber('Phải đóng'),
      status: row.label('Trạng thái', statusLabels),
    };
    const known = people.get(person.id);
    if (!person.id) {
      // Already reported; without the code there is nothing to compare this row with.
    } else if (known) {
      checkSame(row, 'Mã người đóng', known, person, {
        contributionId: 'Mã đợt', playerId: 'Mã cầu thủ', amountDue: 'Phải đóng', status: 'Trạng thái',
      });
    } else {
      checkUnique(row, 'Mã người đóng', person.id);
      const personKey = `${person.contributionId} ${person.playerId}`;
      const line = personLines.get(personKey);
      if (person.contributionId && person.playerId && line) {
        row.fail(`Cầu thủ này đã có trong đợt ở dòng ${line} với "Mã người đóng" khác`);
      }
      personLines.set(personKey, row.line);
      people.set(person.id, person);
      data.players.push(person);
      if (/^\d+$/.test(row.raw('Đã đóng'))) paidInFile.set(person.id, Number(row.raw('Đã đóng')));
    }

    if (row.has('Mã giao dịch')) {
      const id = row.id('Mã giao dịch');
      checkUnique(row, 'Mã giao dịch', id);
      data.payments.push({
        line: row.line,
        id,
        contributionPlayerId: person.id,
        paidAt: row.date('Ngày đóng'),
        amount: row.wholeNumber('Số tiền lần này'),
        method: row.label('Hình thức', methodLabels),
        note: row.optionalText('Ghi chú'),
        createdAt: row.time('Ghi nhận lúc'),
      });
    } else if (PAYMENT_COLUMNS.some((column) => row.has(column))) {
      row.fail('Có thông tin lần đóng nhưng thiếu "Mã giao dịch"');
    }
  }

  for (const row of tables.get('expenses') ?? []) {
    const id = row.id('Mã khoản chi');
    checkUnique(row, 'Mã khoản chi', id);
    data.expenses.push({
      line: row.line,
      id,
      description: row.text('Nội dung'),
      amount: row.wholeNumber('Số tiền', 1),
      method: row.label('Hình thức', methodLabels),
      spentAt: row.date('Ngày chi'),
      note: row.optionalText('Ghi chú'),
      createdAt: row.time('Ghi nhận lúc'),
    });
  }

  if (errors.length === 0 && data.contributions.length === 0 && data.expenses.length === 0) {
    errors.push({ line: null, message: 'File không có đợt quỹ hay khoản chi nào' });
  }
  if (errors.length > 0) return { data, errors: errors.sort((a, b) => (a.line ?? 0) - (b.line ?? 0)), warnings };

  // Nothing below blocks the import: the rows are what counts, totals are only for reading.
  const totalPaid = sum(data.payments);
  const totalSpent = sum(data.expenses);
  const totals = { totalPaid, totalSpent, balance: totalPaid - totalSpent };
  for (const key of Object.keys(totals) as (keyof typeof totals)[]) {
    const written = labels.get(TOTAL_LABELS[key])?.value;
    if (written !== String(totals[key])) {
      warnings.push(`"${TOTAL_LABELS[key]}" trong file ghi ${written || 'trống'}, cộng từ chi tiết là ${totals[key]}`);
    }
  }
  const paymentsOf = groupBy(data.payments, (p) => p.contributionPlayerId);
  for (const person of data.players) {
    const written = paidInFile.get(person.id);
    const paid = sum(paymentsOf.get(person.id) ?? []);
    if (written !== undefined && written !== paid) {
      warnings.push(`Dòng ${person.line}, ${person.name}: "Đã đóng" ghi ${written}, cộng từng lần đóng là ${paid}`);
    }
  }
  return { data, errors, warnings };
}

/** quy-fc-anh-em-2026-12-30.csv */
export function getFundFileName({ teamName, exportedAt }: Pick<FundExport, 'teamName' | 'exportedAt'>): string {
  const slug = teamName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `quy-${slug || 'doi'}-${exportedAt.slice(0, 10)}.csv`;
}
