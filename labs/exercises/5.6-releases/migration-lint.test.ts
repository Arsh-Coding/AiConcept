import { describe, expect, it } from 'vitest';
import { lintMigration, splitStatements, type LintOptions } from '#impl/5.6-releases/migration-lint.ts';

const texts = (sql: string) => splitStatements(sql).map((statement) => statement.text);

/** The findings as "line rule", sorted. missing-lock-timeout has its own tests, so it's left out here. */
function hazards(sql: string, options?: LintOptions): string[] {
  return lintMigration(sql, options)
    .filter((finding) => finding.rule !== 'missing-lock-timeout')
    .map((finding) => `${finding.line} ${finding.rule}`)
    .sort();
}

/** The lines with a missing-lock-timeout finding. */
function withoutTimeout(sql: string, options?: LintOptions): number[] {
  return lintMigration(sql, options)
    .filter((finding) => finding.rule === 'missing-lock-timeout')
    .map((finding) => finding.line);
}

const autocommit: LintOptions = { transactional: false };

describe('2. splitStatements', () => {
  it('splits at semicolons, trims, and gives the line where each statement starts', () => {
    expect(splitStatements('SELECT 1;\n\n  SELECT\n 2 ;SELECT 3')).toEqual([
      { text: 'SELECT 1', line: 1 },
      { text: 'SELECT\n 2', line: 3 },
      { text: 'SELECT 3', line: 4 },
    ]);
  });

  it('drops empty statements', () => {
    expect(splitStatements('')).toEqual([]);
    expect(splitStatements(' ;; \n -- nothing here\n; /* or here */ ;')).toEqual([]);
  });

  it('starts a statement at its first word, not at the comment above it', () => {
    expect(splitStatements('-- add the column\n/* expand\n   step */\nSELECT 1;')).toEqual([
      { text: 'SELECT 1', line: 4 },
    ]);
  });

  it('counts lines in files with \\r\\n', () => {
    expect(splitStatements('SELECT 1;\r\nSELECT 2;\r\n')).toEqual([
      { text: 'SELECT 1', line: 1 },
      { text: 'SELECT 2', line: 2 },
    ]);
  });

  it.each([
    ['a string', "SELECT ';'"],
    ['a doubled quote', "SELECT 'it''s; fine'"],
    ['a backslash in a plain string', String.raw`SELECT 'C:\'`],
    ['an escaped quote in an E string', String.raw`SELECT E'it\'s; fine'`],
    ['an escaped backslash in an e string', String.raw`SELECT e'\\', ';'`],
    ['a quoted identifier', 'SELECT "a;b"'],
    ['a doubled quote in an identifier', 'SELECT "a"";b"'],
    ['a comment marker in a string', "SELECT '-- not a comment', '/* nor this'"],
    ['a dollar quote', 'SELECT $$a;b$$'],
    ['a tagged dollar quote', "SELECT $fn$ it's $$ ; $other$ ; $fn$"],
    ['parameters', 'SELECT $1, $2'],
    ['a dollar sign inside a name', 'SELECT a$b, c$b'],
  ])('keeps %s in one statement', (_, sql) => {
    expect(texts(`${sql};\nSELECT 2`)).toEqual([sql, 'SELECT 2']);
  });

  it('ends a string after a name that only ends in e', () => {
    // `name'\'` isn't an E string: the backslash is a plain character.
    expect(texts(String.raw`SELECT date'\'; SELECT 2`)).toEqual([String.raw`SELECT date'\'`, 'SELECT 2']);
  });

  it('keeps a function body in one statement', () => {
    const body = 'CREATE FUNCTION f() RETURNS trigger AS $$\nBEGIN\n  RETURN NEW;\nEND;\n$$ LANGUAGE plpgsql';
    expect(splitStatements(`${body};\nSELECT 1;`)).toEqual([
      { text: body, line: 1 },
      { text: 'SELECT 1', line: 6 },
    ]);
  });

  it('replaces each comment with one space', () => {
    expect(texts('SELECT/* one */1; SELECT 2 -- two; and more\n+ 3')).toEqual([
      'SELECT 1',
      'SELECT 2  \n+ 3',
    ]);
  });

  it('nests block comments', () => {
    expect(texts('SELECT 1 /* a /* b; */ c; */; SELECT 2')).toEqual(['SELECT 1', 'SELECT 2']);
  });

  it.each([
    ['string', "SELECT 1;\n\nSELECT 'oops;\nSELECT 2;"],
    ['identifier', 'SELECT 1;\n\nSELECT "oops;\nSELECT 2;'],
    ['dollar quote', 'SELECT 1;\n\nSELECT $a$ oops $$;\nSELECT 2;'],
    ['block comment', 'SELECT 1;\n\nSELECT /* /* */ oops;\nSELECT 2;'],
  ])('throws SyntaxError with the line of an unterminated %s', (_, sql) => {
    let error: unknown;
    try {
      splitStatements(sql);
    } catch (caught) {
      error = caught;
    }
    if (error instanceof Error && error.message.startsWith('Not implemented yet')) throw error;
    expect(error).toBeInstanceOf(SyntaxError);
    expect((error as SyntaxError).message).toContain('line 3');
  });
});

describe('3. findings', () => {
  it('names the rule, the line, the statement and what to do instead', () => {
    const [finding, ...others] = lintMigration(
      "SET LOCAL lock_timeout = '2s';\n\nCREATE INDEX orders_status_idx\n  ON orders (status);",
    );
    expect(others).toEqual([]);
    expect(finding).toMatchObject({
      rule: 'index-not-concurrent',
      line: 3,
      statement: 'CREATE INDEX orders_status_idx\n  ON orders (status)',
    });
    expect(finding?.message).toMatch(/CONCURRENTLY/);
  });

  it('finds nothing in a safe expand migration', () => {
    const sql = `
      SET LOCAL lock_timeout = '2s';
      CREATE TABLE refunds (id uuid PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders (id));
      CREATE INDEX refunds_order_id_idx ON refunds (order_id);
      ALTER TABLE orders ADD COLUMN placed_at timestamptz DEFAULT now(), ADD COLUMN note text;
      ALTER TABLE orders ADD CONSTRAINT orders_note_length CHECK (length(note) <= 500) NOT VALID;
      UPDATE settings SET value = 'x' WHERE key = 'y';
    `;
    expect(lintMigration(sql)).toEqual([]);
  });

  it('never triggers on text in strings, quoted names or comments', () => {
    const sql = `
      SET LOCAL lock_timeout = '2s';
      INSERT INTO notes (body) VALUES ('ALTER TABLE orders DROP COLUMN x');
      -- ALTER TABLE orders DROP COLUMN x;
      SELECT $$CREATE INDEX i ON orders (id);$$;
      ALTER TABLE orders ADD COLUMN "references" text DEFAULT 'random()';
      ALTER TABLE orders ALTER COLUMN "type" SET DEFAULT 'set not null';
    `;
    expect(lintMigration(sql)).toEqual([]);
  });
});

describe('3. indexes', () => {
  it.each([
    'CREATE INDEX i ON orders (status)',
    'create unique index if not exists i on public.orders using btree (status)',
    'DROP INDEX i',
    'DROP INDEX IF EXISTS public.i',
  ])('flags %s', (sql) => {
    expect(hazards(sql)).toEqual(['1 index-not-concurrent']);
  });

  it.each([
    'CREATE INDEX CONCURRENTLY i ON orders (status)',
    'CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS i ON orders (status)',
    'DROP INDEX CONCURRENTLY IF EXISTS i',
    'REINDEX INDEX CONCURRENTLY i',
    'REINDEX (CONCURRENTLY, VERBOSE) TABLE orders',
  ])('accepts %s only outside a transaction', (sql) => {
    expect(hazards(sql)).toEqual(['1 concurrently-in-transaction']);
    expect(hazards(sql, autocommit)).toEqual([]);
    expect(hazards(`BEGIN;\n${sql};\nCOMMIT;`, autocommit)).toEqual(['2 concurrently-in-transaction']);
    expect(hazards(`BEGIN;\nCOMMIT;\n${sql};`, autocommit)).toEqual([]);
  });

  it('stays in the transaction after ROLLBACK TO SAVEPOINT, and leaves it after ROLLBACK', () => {
    const sql = `START TRANSACTION;
      SAVEPOINT s;
      ROLLBACK TO SAVEPOINT s;
      DROP INDEX CONCURRENTLY a;
      ROLLBACK;
      DROP INDEX CONCURRENTLY b;`;
    expect(hazards(sql, autocommit)).toEqual(['4 concurrently-in-transaction']);
  });
});

describe('3. constraints', () => {
  it.each([
    'ALTER TABLE orders ADD CONSTRAINT c FOREIGN KEY (customer_id) REFERENCES customers (id)',
    'ALTER TABLE orders ADD FOREIGN KEY (customer_id) REFERENCES customers (id)',
    'ALTER TABLE orders ADD CONSTRAINT c CHECK (total_minor >= 0)',
    'ALTER TABLE orders ADD CHECK (total_minor >= 0)',
    'ALTER TABLE orders ADD CONSTRAINT c NOT NULL currency',
    'ALTER TABLE orders ADD COLUMN coupon_id uuid REFERENCES coupons (id)',
    'ALTER TABLE orders ADD coupon_id uuid REFERENCES coupons (id)',
  ])('flags %s', (sql) => {
    expect(hazards(sql)).toEqual(['1 constraint-not-valid']);
  });

  it.each([
    'ALTER TABLE orders ADD CONSTRAINT c FOREIGN KEY (customer_id) REFERENCES customers (id) NOT VALID',
    'ALTER TABLE orders ADD CONSTRAINT c CHECK (total_minor >= 0) NOT VALID',
    'ALTER TABLE orders ADD CONSTRAINT c NOT NULL currency NOT VALID',
    'ALTER TABLE orders ADD CONSTRAINT c UNIQUE USING INDEX orders_ref_idx',
    'ALTER TABLE orders DROP CONSTRAINT c',
    'ALTER TABLE orders VALIDATE CONSTRAINT c',
  ])('accepts %s', (sql) => {
    expect(hazards(sql)).toEqual([]);
  });

  const add = 'ALTER TABLE orders ADD CONSTRAINT c CHECK (total_minor >= 0) NOT VALID;';
  const validate = 'ALTER TABLE public."orders" VALIDATE CONSTRAINT C;';

  it('flags VALIDATE in the transaction that added the constraint', () => {
    expect(hazards(`${add}\n${validate}`)).toEqual(['2 validate-in-same-transaction']);
    expect(hazards(`BEGIN;\n${add}\n${validate}\nCOMMIT;`, autocommit)).toEqual([
      '3 validate-in-same-transaction',
    ]);
  });

  it('accepts VALIDATE in a later transaction', () => {
    expect(hazards(`${add}\n${validate}`, autocommit)).toEqual([]);
    expect(hazards(`BEGIN;\n${add}\nCOMMIT;\nBEGIN;\n${validate}\nCOMMIT;`, autocommit)).toEqual([]);
  });

  it('flags SET NOT NULL unless a constraint of the same table was validated first', () => {
    const setNotNull = 'ALTER TABLE orders ALTER COLUMN currency SET NOT NULL;';
    expect(hazards(setNotNull)).toEqual(['1 set-not-null']);
    expect(hazards(setNotNull.replace('COLUMN ', ''))).toEqual(['1 set-not-null']);
    expect(hazards(`ALTER TABLE orders VALIDATE CONSTRAINT currency_set;\n${setNotNull}`)).toEqual([]);
    expect(hazards(`ALTER TABLE carts VALIDATE CONSTRAINT currency_set;\n${setNotNull}`)).toEqual([
      '2 set-not-null',
    ]);
  });
});

describe('3. columns', () => {
  it.each([
    ['alter-column-type', 'ALTER TABLE orders ALTER COLUMN total TYPE bigint'],
    ['alter-column-type', 'ALTER TABLE orders ALTER total SET DATA TYPE bigint USING total::bigint'],
    ['rename', 'ALTER TABLE orders RENAME COLUMN total TO total_minor'],
    ['rename', 'ALTER TABLE orders RENAME total TO total_minor'],
    ['rename', 'ALTER TABLE orders RENAME TO purchases'],
    ['drop-column', 'ALTER TABLE orders DROP COLUMN total'],
    ['drop-column', 'ALTER TABLE IF EXISTS ONLY orders DROP IF EXISTS total CASCADE'],
    ['volatile-default', 'ALTER TABLE orders ADD COLUMN ref uuid DEFAULT gen_random_uuid()'],
    ['volatile-default', 'ALTER TABLE orders ADD COLUMN ref uuid NOT NULL DEFAULT pg_catalog.uuidv7()'],
    ['volatile-default', "ALTER TABLE orders ADD n bigint DEFAULT nextval('order_numbers')"],
    ['volatile-default', 'ALTER TABLE orders ADD COLUMN n bigserial'],
  ])('flags %s: %s', (rule, sql) => {
    expect(hazards(sql)).toEqual([`1 ${rule}`]);
  });

  it.each([
    'ALTER TABLE orders RENAME CONSTRAINT a TO b',
    'ALTER TABLE orders ALTER COLUMN total DROP DEFAULT',
    'ALTER TABLE orders ALTER COLUMN total DROP NOT NULL',
    'ALTER TABLE orders ALTER COLUMN ref SET DEFAULT gen_random_uuid()',
    "ALTER TABLE orders ADD COLUMN currency text NOT NULL DEFAULT 'USD'",
    'ALTER TABLE orders ADD COLUMN placed_at timestamptz DEFAULT now()',
    'ALTER TABLE orders ADD COLUMN random text',
  ])('accepts %s', (sql) => {
    expect(hazards(sql)).toEqual([]);
  });

  it('checks every action of one ALTER TABLE, and only commas outside parentheses separate them', () => {
    const sql =
      'ALTER TABLE orders ADD COLUMN tax numeric(10, 2), DROP COLUMN legacy, ALTER COLUMN total TYPE bigint, DROP old';
    expect(hazards(sql)).toEqual(['1 alter-column-type', '1 drop-column', '1 drop-column']);
  });

  it('accepts column drops that were confirmed, compared without quotes, schema or case', () => {
    const sql = 'ALTER TABLE public."orders" DROP COLUMN Legacy_Total, DROP COLUMN other';
    expect(hazards(sql, { confirmedDrops: ['orders.legacy_total'] })).toEqual(['1 drop-column']);
    expect(hazards(sql, { confirmedDrops: ['orders.legacy_total', 'Orders.Other'] })).toEqual([]);
    expect(hazards(sql, { confirmedDrops: ['carts.legacy_total', 'carts.other'] })).toHaveLength(2);
  });
});

describe('3. tables created in the same file', () => {
  it('never flags statements about them, because nothing uses them yet', () => {
    const sql = `
      CREATE TABLE IF NOT EXISTS public.refunds (id uuid);
      CREATE INDEX i ON refunds (id);
      ALTER TABLE refunds ADD COLUMN n bigserial, ALTER COLUMN id SET NOT NULL, ADD CHECK (n > 0);
      ALTER TABLE "refunds" RENAME COLUMN n TO number;
      CREATE TRIGGER t BEFORE UPDATE OF id ON refunds FOR EACH ROW EXECUTE FUNCTION f();
      TRUNCATE refunds;
      DROP TABLE refunds;
    `;
    expect(lintMigration(sql)).toEqual([]);
  });

  it('still flags tables created later in the file, and other tables', () => {
    expect(hazards('CREATE INDEX i ON refunds (id);\nCREATE TABLE refunds (id uuid);')).toEqual([
      '1 index-not-concurrent',
    ]);
    expect(hazards('CREATE TABLE refunds (id uuid);\nCREATE INDEX i ON orders (id);')).toEqual([
      '2 index-not-concurrent',
    ]);
  });

  it('still refuses CONCURRENTLY inside a transaction, which fails on any table', () => {
    expect(hazards('CREATE TABLE refunds (id uuid);\nCREATE INDEX CONCURRENTLY i ON refunds (id);')).toEqual([
      '2 concurrently-in-transaction',
    ]);
  });
});

describe('3. lock_timeout', () => {
  const alter = 'ALTER TABLE orders ADD COLUMN note text;';

  it.each([
    alter,
    'DROP TABLE carts',
    'DROP TABLE IF EXISTS carts, orders CASCADE',
    'TRUNCATE carts',
    'CREATE OR REPLACE TRIGGER t AFTER INSERT ON orders FOR EACH ROW EXECUTE FUNCTION f()',
    'CREATE INDEX i ON orders (status)',
    'DROP INDEX i',
  ])('flags %s without one', (sql) => {
    expect(withoutTimeout(sql)).toEqual([1]);
  });

  it.each([
    'CREATE INDEX CONCURRENTLY i ON orders (status)',
    'CREATE TABLE refunds (id uuid)',
    'UPDATE orders SET note = NULL',
  ])('does not ask for one before %s', (sql) => {
    expect(withoutTimeout(sql, autocommit)).toEqual([]);
  });

  it('reports only the first statement of a file', () => {
    expect(withoutTimeout(`${alter}\n${alter}\n${alter}`)).toEqual([1]);
  });

  it.each([
    "SET lock_timeout = '2s'",
    'SET SESSION lock_timeout TO 2000',
    "set local LOCK_TIMEOUT to '500ms'",
  ])('accepts %s before the statement', (sql) => {
    expect(withoutTimeout(`${sql};\n${alter}`)).toEqual([]);
  });

  it.each([
    'SET lock_timeout = 0',
    "SET lock_timeout = '0'",
    "SET lock_timeout TO '0ms'",
    'SET lock_timeout TO DEFAULT',
    'RESET lock_timeout',
    'RESET ALL',
    "SET statement_timeout = '2s'",
  ])('does not count %s', (sql) => {
    const first = sql.includes('statement_timeout') ? '' : "SET lock_timeout = '2s';";
    expect(withoutTimeout(`${first}\n${sql};\n${alter}`)).toEqual([3]);
  });

  it('knows that SET LOCAL ends with its transaction and does nothing outside one', () => {
    const local = "SET LOCAL lock_timeout = '2s';";
    expect(withoutTimeout(`BEGIN;\n${local}\n${alter}\nCOMMIT;\n${alter}`, autocommit)).toEqual([5]);
    expect(withoutTimeout(`${local}\n${alter}`, autocommit)).toEqual([2]);
  });

  it('keeps a session setting across transactions, and SET LOCAL 0 turns it off for one', () => {
    const session = "SET lock_timeout = '2s';";
    expect(withoutTimeout(`${session}\nBEGIN;\n${alter}\nCOMMIT;\n${alter}`, autocommit)).toEqual([]);
    expect(
      withoutTimeout(`${session}\nBEGIN;\nSET LOCAL lock_timeout = 0;\n${alter}\nCOMMIT;`, autocommit),
    ).toEqual([4]);
  });
});
