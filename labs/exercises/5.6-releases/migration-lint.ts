/**
 * Exercises 2-3 (checkpoint 5.6): a linter for zero-downtime migrations.
 *
 * Most ALTER TABLE forms take an ACCESS EXCLUSIVE lock, which blocks even plain SELECTs, and every
 * lock is held until the transaction ends. A statement that's instant on a laptop can scan or
 * rewrite a big table while holding it. Even an instant statement first waits for its lock behind
 * any long query on the table, and every later query on that table waits behind it. These
 * statements look harmless in review, so the migration job lints them before they run.
 *
 * Exercise 2: `splitStatements(sql)` splits a migration file into statements, the way the server
 * reads them.
 * - Statements end at `;` outside quotes and comments. The last one doesn't need a `;`. Statements
 *   that are empty (only whitespace and comments) are dropped.
 * - Quotes: '...' strings (a doubled '' is a quote inside); E'...' strings, where a backslash also
 *   escapes the next character (the E, or e, must not be the end of a longer name); "..."
 *   identifiers (a doubled "" inside); and dollar quotes, $$...$$ or $tag$...$tag$, which end only
 *   at the same tag (a tag is letters, digits and underscores, not starting with a digit). A `$`
 *   followed by a digit ($1), or right after a letter, digit or underscore (a$b), is not a quote.
 * - Comments: -- to the end of the line, and /* ... *\/, which nest. Each comment becomes one space.
 * - Each statement is { text, line }: the text trimmed and without its `;`, and the 1-based line
 *   where it starts. Lines end at \n, so \r\n files work too.
 * - An unterminated quote, dollar quote or block comment throws SyntaxError, and the message
 *   includes the line where it started ("line 3").
 * - Not supported: BEGIN ATOMIC function bodies (use dollar quotes) and psql backslash commands.
 *
 * Exercise 3: `lintMigration(sql, options)` splits the file with your splitter and returns a
 * finding per hazard: { rule, line, statement, message }, where line and statement belong to the
 * statement it's about, and the message says what to do instead. Keywords are case-insensitive.
 * Compare names without quotes, schema or case (`public."Orders"` is `orders`). Text inside string
 * literals never triggers a rule. One ALTER TABLE can hold several actions separated by commas
 * outside parentheses (ADD COLUMN a numeric(10, 2), DROP COLUMN b): check each one.
 * - Transactions: with `transactional` (the default, because Kysely runs pending migrations inside
 *   one transaction) the whole file is one transaction. With `transactional: false`, a transaction
 *   runs from BEGIN or START TRANSACTION to COMMIT, END, ROLLBACK or ABORT (ROLLBACK TO SAVEPOINT
 *   doesn't end it), and any other statement is a transaction of its own.
 * - Statements about a table created earlier in the file are never flagged (nothing uses it yet),
 *   except by concurrently-in-transaction.
 * - Rules:
 *   - index-not-concurrent: CREATE [UNIQUE] INDEX or DROP INDEX without CONCURRENTLY.
 *   - concurrently-in-transaction: CREATE INDEX, DROP INDEX or REINDEX with CONCURRENTLY, inside a
 *     transaction (PostgreSQL refuses to run them there).
 *   - constraint-not-valid: ALTER TABLE ... ADD [CONSTRAINT name] FOREIGN KEY, CHECK or NOT NULL
 *     without NOT VALID; and ADD [COLUMN] ... REFERENCES (add the column, then the foreign key NOT VALID).
 *   - validate-in-same-transaction: VALIDATE CONSTRAINT name in the same transaction as the
 *     ADD CONSTRAINT name ... NOT VALID that created it (that statement's lock is still held).
 *   - set-not-null: ALTER [COLUMN] c SET NOT NULL, unless an earlier statement in the file ran
 *     VALIDATE CONSTRAINT on the same table.
 *   - alter-column-type: ALTER [COLUMN] c [SET DATA] TYPE.
 *   - rename: RENAME [COLUMN] a TO b, and RENAME TO (the table). RENAME CONSTRAINT is fine.
 *   - drop-column: DROP [COLUMN] [IF EXISTS] c, unless `confirmedDrops` lists "table.column".
 *     (DROP CONSTRAINT, and ALTER COLUMN c DROP DEFAULT or DROP NOT NULL, aren't column drops.)
 *   - volatile-default: ADD [COLUMN] with a DEFAULT that calls clock_timestamp, gen_random_uuid,
 *     nextval, random, timeofday, uuidv4 or uuidv7, or with a serial type (serial, smallserial,
 *     bigserial, serial2, serial4, serial8). A constant default or now() doesn't rewrite the table.
 *   - missing-lock-timeout: the first ALTER TABLE, DROP TABLE, TRUNCATE, CREATE TRIGGER, or CREATE
 *     INDEX or DROP INDEX without CONCURRENTLY, that runs while no lock_timeout is set; at most one
 *     finding per file. SET [SESSION] lock_timeout = value (or TO value) sets it until RESET
 *     lock_timeout or RESET ALL. SET LOCAL sets it until the current transaction ends, and does
 *     nothing outside one. A value of 0 ('0', '0ms', '0s') or DEFAULT unsets it.
 *
 * Docs: https://www.postgresql.org/docs/18/sql-syntax-lexical.html,
 * https://www.postgresql.org/docs/18/sql-altertable.html, https://www.postgresql.org/docs/18/explicit-locking.html
 */
import { todo } from '../../todo.ts';

export interface Statement {
  readonly text: string;
  readonly line: number;
}

export type HazardRule =
  | 'index-not-concurrent'
  | 'concurrently-in-transaction'
  | 'constraint-not-valid'
  | 'validate-in-same-transaction'
  | 'set-not-null'
  | 'alter-column-type'
  | 'rename'
  | 'drop-column'
  | 'volatile-default'
  | 'missing-lock-timeout';

export interface Finding {
  readonly rule: HazardRule;
  readonly line: number;
  readonly statement: string;
  readonly message: string;
}

export interface LintOptions {
  /** The migration tool runs the whole file in one transaction. Default: true. */
  readonly transactional?: boolean;
  /** Columns that no running release reads or writes any more, as "table.column". */
  readonly confirmedDrops?: readonly string[];
}

export function splitStatements(sql: string): Statement[] {
  return todo('5.6', 'splitStatements', sql);
}

export function lintMigration(sql: string, options: LintOptions = {}): Finding[] {
  return todo('5.6', 'lintMigration', sql, options);
}
