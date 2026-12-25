-- One million events for the indexing and pagination exercises.
--   org_id:     1,000 orgs, 1,000 events each
--   user_id:    50,000 users, 20 events each
--   type:       'error' for 0.1% of rows, 'login' for 30%, 'view' for the rest
--   created_at: one second per 10 events, so many rows share a timestamp
CREATE TABLE events (
  id         bigint PRIMARY KEY,
  org_id     int NOT NULL,
  user_id    int NOT NULL,
  type       text NOT NULL,
  created_at timestamptz NOT NULL,
  payload    jsonb NOT NULL DEFAULT '{}'
);

INSERT INTO events (id, org_id, user_id, type, created_at)
SELECT i,
       i % 1000 + 1,
       i % 50000 + 1,
       CASE WHEN i % 1000 = 0 THEN 'error' WHEN i % 10 < 3 THEN 'login' ELSE 'view' END,
       timestamptz '2026-01-01 00:00:00+00' + make_interval(secs => i / 10)
FROM generate_series(1, 1000000) AS i;

CREATE TABLE app_users (
  id    int PRIMARY KEY,
  email text NOT NULL
);

INSERT INTO app_users (id, email)
SELECT i, CASE WHEN i % 2 = 0 THEN 'User' || i || '@Example.com' ELSE 'user' || i || '@example.com' END
FROM generate_series(1, 100000) AS i;
