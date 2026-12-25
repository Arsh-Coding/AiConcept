/**
 * Exercise 6 (checkpoint 1.8): indexes, checked with EXPLAIN.
 *
 * The test loads 1,000,000 rows into `events` and 100,000 into `app_users` (see
 * dataset/events.sql), runs your CREATE INDEX statements, then asks PostgreSQL how it would run
 * each query below. Without the right index, PostgreSQL reads the whole table (Seq Scan).
 *
 * TODO: add as few indexes as you can that make every query pass. For each one, write a comment:
 * which query it serves and why its column order is what it is.
 *
 * Try each query yourself first with EXPLAIN (ANALYZE, BUFFERS) in psql, before and after.
 */
export const indexStatements: readonly string[] = [
  // 'CREATE INDEX ... ON events (...)',
];

/** The queries your indexes must serve, with the plan each one needs. */
export const QUERIES = {
  /** An org's activity feed, newest first. Needs: no Seq Scan and no Sort. */
  orgFeed: `SELECT id, type, created_at FROM events WHERE org_id = 42 ORDER BY created_at DESC, id DESC LIMIT 50`,
  /** How many logins an org had. Needs: an Index Only Scan (the table itself isn't read). */
  orgLoginCount: `SELECT count(*) FROM events WHERE org_id = 42 AND type = 'login'`,
  /** Case-insensitive email lookup. Needs: no Seq Scan. */
  userByEmail: `SELECT id FROM app_users WHERE lower(email) = lower('USER77@example.com')`,
  /** A user's recent activity. Needs: an Index Only Scan and no Sort. */
  userRecent: `SELECT created_at, type FROM events WHERE user_id = 777 ORDER BY created_at DESC LIMIT 20`,
  /** Recent errors (only 0.1% of rows are errors). Needs: no Seq Scan. */
  recentErrors: `SELECT id, org_id FROM events WHERE type = 'error' AND created_at > timestamptz '2026-01-06 00:00:00+00'`,
} as const;
