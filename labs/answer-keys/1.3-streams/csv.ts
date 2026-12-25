/** Reference solution for lab 1.3, exercise 2. */
import { Transform } from 'node:stream';

const NEEDS_QUOTES = /[",\r\n]/;
const FORMULA_START = /^[=+\-@\t\r]/;

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return FORMULA_START.test(value) ? `'${value}` : value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint')
    return String(value);
  return JSON.stringify(value);
}

function escapeField(field: string): string {
  return NEEDS_QUOTES.test(field) ? `"${field.replaceAll('"', '""')}"` : field;
}

function csvLine(values: readonly unknown[]): string {
  return `${values.map((value) => escapeField(formatValue(value))).join(',')}\r\n`;
}

function isRow(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function csvSerializer(columns: readonly string[]): Transform {
  let headerWritten = false;
  let rowNumber = 0;

  const writeHeader = (stream: Transform): void => {
    if (headerWritten) return;
    headerWritten = true;
    stream.push(csvLine(columns));
  };

  return new Transform({
    writableObjectMode: true,
    transform(row: unknown, _encoding, callback) {
      rowNumber += 1;
      if (!isRow(row)) {
        callback(new Error(`CSV row ${rowNumber} is not an object`));
        return;
      }
      writeHeader(this);
      callback(null, csvLine(columns.map((column) => row[column])));
    },
    flush(callback) {
      writeHeader(this);
      callback();
    },
  });
}
