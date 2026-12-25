/**
 * Exercise 2 (checkpoint 1.3): a streaming CSV serializer.
 *
 * You'll reuse this for the billing CSV export in checkpoint 1.11.
 *
 * TODO: return a Transform stream that takes row objects in (writable side in object mode) and
 * emits CSV text. It must:
 * - Emit the header line (the column names) first, even when there are no rows.
 * - Emit one line per row with the values of `columns`, in that order. Lines end with `\r\n`
 *   (RFC 4180).
 * - Quote a field when it contains a comma, a double quote, `\r` or `\n`, and double any quotes
 *   inside it: `say "hi"` becomes `"say ""hi"""`.
 * - Write `null` and `undefined` as empty fields, numbers and booleans with `String()`, and other
 *   objects as JSON (then quote as needed).
 * - Prevent CSV injection: a STRING value starting with `=`, `+`, `-`, `@`, a tab or `\r` gets a
 *   leading `'`, so spreadsheets don't run it as a formula. Numbers are left alone.
 *   https://owasp.org/www-community/attacks/CSV_Injection
 * - Fail with an Error mentioning `row N` (1-based) when a row isn't a plain object (arrays and
 *   primitives aren't rows).
 */
import type { Transform } from 'node:stream';
import { todo } from '../../todo.ts';

export function csvSerializer(columns: readonly string[]): Transform {
  return todo('1.3', 'csvSerializer', columns);
}
