/** Reference solution for lab 5.6, exercises 2-3. */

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
  readonly transactional?: boolean;
  readonly confirmedDrops?: readonly string[];
}

// --- Reading quotes and comments -------------------------------------------------------------

const NAME_CHAR = /[A-Za-z0-9_$\u0080-\uffff]/;
const DOLLAR_TAG = /\$(?:[A-Za-z_\u0080-\uffff][A-Za-z0-9_\u0080-\uffff]*)?\$/y;

type RegionKind = 'string' | 'identifier' | 'comment';

interface Region {
  readonly kind: RegionKind;
  /** Index just after the region. */
  readonly end: number;
}

function isNameChar(char: string | undefined): boolean {
  return char !== undefined && NAME_CHAR.test(char);
}

function lineAt(sql: string, index: number): number {
  return sql.slice(0, index).split('\n').length;
}

function unterminated(what: string, sql: string, start: number): SyntaxError {
  return new SyntaxError(`Unterminated ${what} that starts on line ${lineAt(sql, start)}`);
}

/** The end of a '...' or "..." region. A doubled quote is a quote inside, not the end. */
function quoteEnd(sql: string, start: number, quote: string, backslashEscapes: boolean): number | undefined {
  for (let i = start + 1; i < sql.length; i++) {
    if (backslashEscapes && sql[i] === '\\') i++;
    else if (sql[i] === quote) {
      if (sql[i + 1] !== quote) return i + 1;
      i++;
    }
  }
  return undefined;
}

function blockCommentEnd(sql: string, start: number): number | undefined {
  let depth = 0;
  for (let i = start; i < sql.length; i++) {
    if (sql.startsWith('/*', i)) {
      depth++;
      i++;
    } else if (sql.startsWith('*/', i)) {
      depth--;
      i++;
      if (depth === 0) return i + 1;
    }
  }
  return undefined;
}

/** The quoted region or comment that starts exactly at `at`, or undefined for ordinary text. */
function regionAt(sql: string, at: number): Region | undefined {
  const char = sql[at];
  if (char === "'") {
    // In E'...' a backslash escapes the next character. In `name'...'` that e belongs to the name.
    const escapes = /[eE]/.test(sql[at - 1] ?? '') && !isNameChar(sql[at - 2]);
    const end = quoteEnd(sql, at, "'", escapes);
    if (end === undefined) throw unterminated('string', sql, at);
    return { kind: 'string', end };
  }
  if (char === '"') {
    const end = quoteEnd(sql, at, '"', false);
    if (end === undefined) throw unterminated('quoted identifier', sql, at);
    return { kind: 'identifier', end };
  }
  if (char === '$' && !isNameChar(sql[at - 1])) {
    DOLLAR_TAG.lastIndex = at;
    const tag = DOLLAR_TAG.exec(sql)?.[0];
    if (tag === undefined) return undefined;
    const close = sql.indexOf(tag, at + tag.length);
    if (close === -1) throw unterminated('dollar quote', sql, at);
    return { kind: 'string', end: close + tag.length };
  }
  if (sql.startsWith('--', at)) {
    const newline = sql.indexOf('\n', at);
    return { kind: 'comment', end: newline === -1 ? sql.length : newline };
  }
  if (sql.startsWith('/*', at)) {
    const end = blockCommentEnd(sql, at);
    if (end === undefined) throw unterminated('comment', sql, at);
    return { kind: 'comment', end };
  }
  return undefined;
}

export function splitStatements(sql: string): Statement[] {
  const statements: Statement[] = [];
  let text = '';
  let start: number | undefined;

  const finish = () => {
    if (start !== undefined) statements.push({ text: text.trim(), line: lineAt(sql, start) });
    text = '';
    start = undefined;
  };

  let i = 0;
  while (i < sql.length) {
    const region = regionAt(sql, i);
    if (region?.kind === 'comment') {
      text += ' ';
      i = region.end;
    } else if (region === undefined && sql[i] === ';') {
      finish();
      i++;
    } else {
      const end = region?.end ?? i + 1;
      const piece = sql.slice(i, end);
      if (start === undefined && piece.trim() !== '') start = i;
      text += piece;
      i = end;
    }
  }
  finish();
  return statements;
}

// --- Tokens: enough SQL to recognize DDL -------------------------------------------------------

interface Token {
  /** `word`: an unquoted name or keyword, lowercased. `name`: a quoted identifier, lowercased. */
  readonly type: 'word' | 'name' | 'string' | 'number' | 'symbol';
  readonly value: string;
}

const WORD = /[A-Za-z_\u0080-\uffff][A-Za-z0-9_$\u0080-\uffff]*/y;
const NUMBER = /\d[\d_.]*/y;

function matchAt(pattern: RegExp, text: string, at: number): string | undefined {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0];
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const region = regionAt(text, i);
    if (region !== undefined) {
      const raw = text.slice(i, region.end);
      if (region.kind === 'identifier') {
        tokens.push({ type: 'name', value: raw.slice(1, -1).replaceAll('""', '"').toLowerCase() });
      } else if (region.kind === 'string') {
        tokens.push({ type: 'string', value: raw.startsWith("'") ? raw.slice(1, -1) : raw });
      }
      i = region.end;
      continue;
    }
    const word = matchAt(WORD, text, i);
    const number = word === undefined ? matchAt(NUMBER, text, i) : undefined;
    if (word !== undefined) tokens.push({ type: 'word', value: word.toLowerCase() });
    else if (number !== undefined) tokens.push({ type: 'number', value: number });
    else if ((text[i] ?? '').trim() !== '') tokens.push({ type: 'symbol', value: text[i] ?? '' });
    i += (word ?? number ?? ' ').length;
  }
  return tokens;
}

/** Splits at commas outside parentheses and brackets. */
function splitAtCommas(tokens: readonly Token[]): Token[][] {
  const parts: Token[][] = [[]];
  let depth = 0;
  for (const token of tokens) {
    if (token.type === 'symbol' && (token.value === '(' || token.value === '[')) depth++;
    if (token.type === 'symbol' && (token.value === ')' || token.value === ']')) depth--;
    if (depth === 0 && token.type === 'symbol' && token.value === ',') parts.push([]);
    else parts.at(-1)?.push(token);
  }
  return parts;
}

/** Reads tokens left to right. Keywords match only unquoted words. */
class Cursor {
  readonly #tokens: readonly Token[];
  #position = 0;

  constructor(tokens: readonly Token[]) {
    this.#tokens = tokens;
  }

  /** Consumes the keywords if they come next, in this order. */
  accept(...keywords: readonly string[]): boolean {
    const found = keywords.every((keyword, offset) => {
      const token = this.#tokens[this.#position + offset];
      return token?.type === 'word' && token.value === keyword;
    });
    if (found) this.#position += keywords.length;
    return found;
  }

  acceptAny(...keywords: readonly string[]): boolean {
    return keywords.some((keyword) => this.accept(keyword));
  }

  /** Consumes the next token and returns its value. */
  next(): string | undefined {
    const token = this.#tokens[this.#position];
    this.#position++;
    return token?.value;
  }

  /** Consumes a possibly schema-qualified name and returns its last part. */
  name(): string {
    let name = this.next() ?? '';
    while (this.#isSymbol('.')) {
      this.#position++;
      name = this.next() ?? '';
    }
    return name;
  }

  rest(): readonly Token[] {
    return this.#tokens.slice(this.#position);
  }

  #isSymbol(value: string): boolean {
    const token = this.#tokens[this.#position];
    return token?.type === 'symbol' && token.value === value;
  }
}

/** Whether the keywords appear next to each other outside parentheses. */
function hasKeywords(tokens: readonly Token[], ...keywords: readonly string[]): boolean {
  let depth = 0;
  return tokens.some((token, i) => {
    if (token.type === 'symbol' && token.value === '(') depth++;
    if (token.type === 'symbol' && token.value === ')') depth--;
    if (depth > 0) return false;
    return keywords.every((keyword, offset) => {
      const candidate = tokens[i + offset];
      return candidate?.type === 'word' && candidate.value === keyword;
    });
  });
}

// --- Understanding a statement -----------------------------------------------------------------

const VOLATILE_FUNCTIONS = new Set([
  'clock_timestamp',
  'gen_random_uuid',
  'nextval',
  'random',
  'timeofday',
  'uuidv4',
  'uuidv7',
]);
const SERIAL_TYPES = new Set(['serial', 'smallserial', 'bigserial', 'serial2', 'serial4', 'serial8']);

type Command =
  | { readonly kind: 'create-table'; readonly table: string }
  | {
      readonly kind: 'index';
      readonly verb: 'create' | 'drop' | 'reindex';
      readonly concurrently: boolean;
      /** Undefined for DROP INDEX and REINDEX, which name the index. */
      readonly table: string | undefined;
    }
  | { readonly kind: 'alter-table'; readonly table: string; readonly actions: readonly Token[][] }
  /** DROP TABLE, TRUNCATE, CREATE TRIGGER: no rule of their own, but they take a strong lock. */
  | { readonly kind: 'locks'; readonly tables: readonly string[] }
  | { readonly kind: 'begin' }
  | { readonly kind: 'end' }
  | { readonly kind: 'lock-timeout'; readonly scope: 'session' | 'local'; readonly active: boolean }
  | { readonly kind: 'other' };

const OTHER: Command = { kind: 'other' };

/** The table names in `DROP TABLE a, b CASCADE` or `TRUNCATE ONLY a, b`. */
function tableList(tokens: readonly Token[]): string[] {
  return splitAtCommas(tokens).map((part) => {
    const cursor = new Cursor(part);
    cursor.accept('only');
    return cursor.name();
  });
}

function parseCreate(cursor: Cursor): Command {
  cursor.accept('or', 'replace');
  cursor.acceptAny('global', 'local');
  cursor.acceptAny('temp', 'temporary', 'unlogged');
  if (cursor.accept('table')) {
    cursor.accept('if', 'not', 'exists');
    return { kind: 'create-table', table: cursor.name() };
  }
  cursor.accept('unique');
  if (cursor.accept('index')) {
    const concurrently = cursor.accept('concurrently');
    return { kind: 'index', verb: 'create', concurrently, table: tableAfterOn(cursor.rest()) };
  }
  cursor.accept('constraint');
  if (cursor.accept('trigger')) return { kind: 'locks', tables: [tableAfterOn(cursor.rest()) ?? ''] };
  return OTHER;
}

function tableAfterOn(tokens: readonly Token[]): string | undefined {
  const on = tokens.findIndex((token) => token.type === 'word' && token.value === 'on');
  if (on === -1) return undefined;
  const cursor = new Cursor(tokens.slice(on + 1));
  cursor.accept('only');
  return cursor.name();
}

function parseDrop(cursor: Cursor): Command {
  if (cursor.accept('index')) {
    return {
      kind: 'index',
      verb: 'drop',
      concurrently: cursor.accept('concurrently'),
      table: undefined,
    };
  }
  if (cursor.accept('table')) {
    cursor.accept('if', 'exists');
    return { kind: 'locks', tables: tableList(cursor.rest()) };
  }
  return OTHER;
}

function parseSet(cursor: Cursor): Command {
  const scope = cursor.accept('local') ? 'local' : 'session';
  if (scope === 'session') cursor.accept('session');
  if (!cursor.accept('lock_timeout')) return OTHER;
  cursor.next(); // TO or =
  const value = cursor.next() ?? '';
  const off = value.toLowerCase() === 'default' || /^\s*0+\s*[a-z]*\s*$/i.test(value);
  return { kind: 'lock-timeout', scope, active: !off };
}

function parseCommand(tokens: readonly Token[]): Command {
  const cursor = new Cursor(tokens);
  if (cursor.accept('create')) return parseCreate(cursor);
  if (cursor.accept('drop')) return parseDrop(cursor);
  if (cursor.accept('reindex')) {
    return {
      kind: 'index',
      verb: 'reindex',
      // REINDEX INDEX CONCURRENTLY i, or the option form REINDEX (CONCURRENTLY) INDEX i.
      concurrently: tokens.some((token) => token.type === 'word' && token.value === 'concurrently'),
      table: undefined,
    };
  }
  if (cursor.accept('truncate')) {
    cursor.accept('table');
    return { kind: 'locks', tables: tableList(cursor.rest()) };
  }
  if (cursor.accept('alter', 'table')) {
    cursor.accept('if', 'exists');
    cursor.accept('only');
    const table = cursor.name();
    return { kind: 'alter-table', table, actions: splitAtCommas(cursor.rest()) };
  }
  if (cursor.accept('set')) return parseSet(cursor);
  if (cursor.accept('reset', 'lock_timeout') || cursor.accept('reset', 'all')) {
    return { kind: 'lock-timeout', scope: 'session', active: false };
  }
  if (cursor.accept('begin') || cursor.accept('start', 'transaction')) return { kind: 'begin' };
  if (cursor.acceptAny('commit', 'end', 'abort')) return { kind: 'end' };
  if (cursor.accept('rollback')) {
    cursor.acceptAny('work', 'transaction');
    // ROLLBACK TO SAVEPOINT stays inside the transaction.
    return cursor.accept('to') ? OTHER : { kind: 'end' };
  }
  return OTHER;
}

// --- The rules -----------------------------------------------------------------------------------

type Hazard = Pick<Finding, 'rule' | 'message'>;

/** What earlier statements of the file did. */
interface FileState {
  readonly createdTables: Set<string>;
  readonly validatedTables: Set<string>;
  /** "table.constraint" → the transaction that added it as NOT VALID. */
  readonly notValid: Map<string, number>;
  readonly confirmedDrops: ReadonlySet<string>;
}

function lintAddConstraint(
  cursor: Cursor,
  table: string,
  name: string | undefined,
  transaction: number,
  state: FileState,
): Hazard[] {
  const kind = ['foreign', 'check', 'not'].find((keyword) => cursor.accept(keyword));
  if (kind === undefined) return []; // UNIQUE, PRIMARY KEY and EXCLUDE can't be NOT VALID.
  // `ADD NOT NULL c`: the NOT of NOT NULL is consumed, so what's left can only be NOT VALID.
  if (hasKeywords(cursor.rest(), 'not', 'valid')) {
    if (name !== undefined) state.notValid.set(`${table}.${name}`, transaction);
    return [];
  }
  return [
    {
      rule: 'constraint-not-valid',
      message:
        'Add the constraint NOT VALID, then VALIDATE CONSTRAINT in a later transaction: checking every row now holds the lock during the scan.',
    },
  ];
}

function lintAddColumn(cursor: Cursor): Hazard[] {
  cursor.accept('if', 'not', 'exists');
  cursor.name();
  const definition = cursor.rest();
  const hazards: Hazard[] = [];

  if (hasKeywords(definition, 'references')) {
    hazards.push({
      rule: 'constraint-not-valid',
      message:
        'Add the column without REFERENCES, then ADD CONSTRAINT ... FOREIGN KEY ... NOT VALID, then VALIDATE CONSTRAINT.',
    });
  }

  const type = new Cursor(definition).name();
  const defaultAt = definition.findIndex((token) => token.type === 'word' && token.value === 'default');
  const defaultTokens = defaultAt === -1 ? [] : definition.slice(defaultAt + 1);
  const callsVolatile = defaultTokens.some(
    (token, i) =>
      (token.type === 'word' || token.type === 'name') &&
      VOLATILE_FUNCTIONS.has(token.value) &&
      defaultTokens[i + 1]?.value === '(' &&
      defaultTokens[i + 1]?.type === 'symbol',
  );
  if (callsVolatile || SERIAL_TYPES.has(type)) {
    hazards.push({
      rule: 'volatile-default',
      message:
        'A volatile default rewrites the whole table. Add the column without it, SET DEFAULT for new rows, then backfill in batches.',
    });
  }
  return hazards;
}

function lintAlterColumn(cursor: Cursor, table: string, state: FileState): Hazard[] {
  cursor.accept('column');
  cursor.name();
  if (cursor.accept('set', 'not', 'null')) {
    if (state.validatedTables.has(table)) return [];
    return [
      {
        rule: 'set-not-null',
        message:
          'SET NOT NULL scans the table. Add CHECK (c IS NOT NULL) NOT VALID, VALIDATE it, then SET NOT NULL uses the check.',
      },
    ];
  }
  if (cursor.accept('type') || cursor.accept('set', 'data', 'type')) {
    return [
      {
        rule: 'alter-column-type',
        message:
          'Most type changes rewrite the table and its indexes. Add a new column, write both, backfill, switch reads, drop the old one.',
      },
    ];
  }
  return [];
}

function lintAction(
  action: readonly Token[],
  table: string,
  transaction: number,
  state: FileState,
): Hazard[] {
  const cursor = new Cursor(action);

  if (cursor.accept('add')) {
    if (cursor.accept('constraint')) {
      return lintAddConstraint(cursor, table, cursor.name(), transaction, state);
    }
    if (cursor.accept('column')) return lintAddColumn(cursor);
    const first = action[1];
    const unnamedConstraint =
      first?.type === 'word' &&
      ['foreign', 'check', 'not', 'unique', 'primary', 'exclude'].includes(first.value);
    return unnamedConstraint
      ? lintAddConstraint(cursor, table, undefined, transaction, state)
      : lintAddColumn(cursor);
  }

  if (cursor.accept('validate', 'constraint')) {
    const added = state.notValid.get(`${table}.${cursor.name()}`);
    if (added !== transaction) return [];
    return [
      {
        rule: 'validate-in-same-transaction',
        message:
          'The lock taken by ADD CONSTRAINT ... NOT VALID is held until the transaction ends. Validate in the next migration.',
      },
    ];
  }

  if (cursor.accept('alter')) return lintAlterColumn(cursor, table, state);

  if (cursor.accept('rename')) {
    if (cursor.accept('constraint')) return [];
    return [
      {
        rule: 'rename',
        message:
          'The running release still uses the old name. Expand and contract: add the new name, write both, backfill, switch, drop the old one.',
      },
    ];
  }

  if (cursor.accept('drop')) {
    if (cursor.accept('constraint')) return [];
    cursor.accept('column');
    cursor.accept('if', 'exists');
    const column = `${table}.${cursor.name()}`;
    if (state.confirmedDrops.has(column)) return [];
    return [
      {
        rule: 'drop-column',
        message: `Drop ${column} only after no running release reads or writes it, then list it in confirmedDrops.`,
      },
    ];
  }

  return [];
}

function lintIndex(command: Extract<Command, { kind: 'index' }>, inTransaction: boolean): Hazard[] {
  if (command.concurrently) {
    if (!inTransaction) return [];
    return [
      {
        rule: 'concurrently-in-transaction',
        message:
          'PostgreSQL refuses CONCURRENTLY inside a transaction block. Run this statement in its own non-transactional migration.',
      },
    ];
  }
  if (command.verb === 'reindex') return [];
  return [
    {
      rule: 'index-not-concurrent',
      message:
        command.verb === 'create'
          ? 'CREATE INDEX blocks writes until it finishes. Use CREATE INDEX CONCURRENTLY.'
          : 'DROP INDEX blocks reads and writes on its table. Use DROP INDEX CONCURRENTLY.',
    },
  ];
}

/** The tables a statement takes a strong lock on, or undefined when lock_timeout doesn't matter. */
function lockedTables(command: Command): readonly (string | undefined)[] | undefined {
  switch (command.kind) {
    case 'alter-table':
      return [command.table];
    case 'locks':
      return command.tables;
    case 'index':
      return command.concurrently || command.verb === 'reindex' ? undefined : [command.table];
    case 'create-table':
    case 'begin':
    case 'end':
    case 'lock-timeout':
    case 'other':
      return undefined;
    default: {
      const unreachable: never = command;
      return unreachable;
    }
  }
}

export function lintMigration(sql: string, options: LintOptions = {}): Finding[] {
  const transactional = options.transactional ?? true;
  const state: FileState = {
    createdTables: new Set(),
    validatedTables: new Set(),
    notValid: new Map(),
    confirmedDrops: new Set((options.confirmedDrops ?? []).map((name) => name.toLowerCase())),
  };
  const findings: Finding[] = [];

  let transaction = 0;
  let inTransaction = transactional;
  let sessionTimeout = false;
  let localTimeout: boolean | undefined;
  let lockTimeoutReported = false;

  for (const { text, line } of splitStatements(sql)) {
    const command = parseCommand(tokenize(text));
    const report = (hazards: readonly Hazard[]) => {
      for (const hazard of hazards) findings.push({ ...hazard, line, statement: text });
    };

    // A statement outside BEGIN ... COMMIT is a transaction of its own.
    if (!inTransaction) transaction++;

    const locked = lockedTables(command);
    const onlyNewTables =
      locked?.every((table) => table !== undefined && state.createdTables.has(table)) ?? false;
    if (locked !== undefined && !onlyNewTables && !lockTimeoutReported && !(localTimeout ?? sessionTimeout)) {
      lockTimeoutReported = true;
      report([
        {
          rule: 'missing-lock-timeout',
          message:
            "SET lock_timeout = '2s' first: a waiting DDL statement makes every later query on the table wait behind it.",
        },
      ]);
    }

    switch (command.kind) {
      case 'create-table':
        state.createdTables.add(command.table);
        break;
      case 'index':
        if (command.concurrently || !onlyNewTables) report(lintIndex(command, inTransaction));
        break;
      case 'alter-table': {
        const { table } = command;
        const hazards = command.actions.flatMap((action) => lintAction(action, table, transaction, state));
        if (!onlyNewTables) report(hazards);
        // After the hazards: SET NOT NULL needs a VALIDATE in an earlier statement.
        if (command.actions.some((action) => new Cursor(action).accept('validate', 'constraint'))) {
          state.validatedTables.add(table);
        }
        break;
      }
      case 'begin':
        inTransaction = true;
        break;
      case 'end':
        if (!transactional) {
          inTransaction = false;
          localTimeout = undefined;
        }
        break;
      case 'lock-timeout':
        if (command.scope === 'session') {
          sessionTimeout = command.active;
          localTimeout = undefined;
        } else if (inTransaction) {
          localTimeout = command.active;
        }
        break;
      case 'locks':
      case 'other':
        break;
      default: {
        const unreachable: never = command;
        return unreachable;
      }
    }
  }
  return findings;
}
