/** Reference solution for lab 1.8, exercise 6. */
export const indexStatements: readonly string[] = [
  // orgFeed (and the keyset pagination query): equality column first, then the sort columns in
  // the same order and direction as ORDER BY, so the index returns rows already sorted.
  'CREATE INDEX events_org_created_id_idx ON events (org_id, created_at DESC, id DESC)',
  // orgLoginCount: both filtered columns in the index, so counting never touches the table.
  'CREATE INDEX events_org_type_idx ON events (org_id, type)',
  // userByEmail: an expression index matches WHERE lower(email) = ...; a plain index on email wouldn't.
  'CREATE INDEX app_users_lower_email_idx ON app_users (lower(email))',
  // userRecent: user_id for the filter, created_at for the order, and INCLUDE (type) so the
  // selected columns are all in the index (index-only scan) without widening the key.
  'CREATE INDEX events_user_created_idx ON events (user_id, created_at DESC) INCLUDE (type)',
  // recentErrors: a partial index holds only the 0.1% of rows that are errors, so it stays tiny.
  `CREATE INDEX events_errors_created_idx ON events (created_at) WHERE type = 'error'`,
];

export { QUERIES } from '../../exercises/1.8-transactions/indexes.ts';
