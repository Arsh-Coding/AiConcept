-- Deterministic data built with generate_series: the same rows every time, so answers are exact.
-- dataset/model.ts describes the same rules in TypeScript; the tests use it to compute expected answers.

-- 40 orgs. Plan by the last digit of the id: 0 = enterprise, 1-3 = pro, otherwise free.
INSERT INTO orgs (id, name, plan, created_at)
SELECT id,
       'Org ' || id,
       CASE WHEN id % 10 = 0 THEN 'enterprise' WHEN id % 10 IN (1, 2, 3) THEN 'pro' ELSE 'free' END,
       timestamptz '2025-01-01 00:00:00+00' + make_interval(days => id)
FROM generate_series(1, 40) AS id;

-- 600 users, 15 per org. Users 1-40 own their org; users 41-80 are admins, except in orgs whose
-- id is a multiple of 3 (those orgs have no admin); everyone else is a member.
INSERT INTO users (id, org_id, email, role, created_at)
SELECT id,
       org_id,
       'user' || id || '@' || (ARRAY['acme.test', 'globex.test', 'initech.test', 'umbrella.test'])[org_id % 4 + 1],
       CASE WHEN id <= 40 THEN 'owner' WHEN id <= 80 AND org_id % 3 <> 0 THEN 'admin' ELSE 'member' END,
       timestamptz '2025-01-01 00:00:00+00' + make_interval(hours => id)
FROM (SELECT id, (id - 1) % 40 + 1 AS org_id FROM generate_series(1, 600) AS id) AS u;

-- 1,200 invoices: one per org per month for 30 months starting January 2025.
-- Every invoice in July 2025 (month 6) was voided; otherwise ids ending in 5 are still open.
INSERT INTO invoices (id, org_id, amount_cents, status, issued_at)
SELECT id,
       (id - 1) % 40 + 1,
       1000 + (id * 37) % 9000,
       CASE WHEN (id - 1) / 40 = 6 THEN 'void' WHEN id % 10 = 5 THEN 'open' ELSE 'paid' END,
       timestamptz '2025-01-01 00:00:00+00' + make_interval(months => (id - 1) / 40, days => (id - 1) % 28)
FROM generate_series(1, 1200) AS id;

-- A team hierarchy for org 1 (and one team for org 2).
INSERT INTO teams (id, org_id, parent_id, name) VALUES
  (1, 1, NULL, 'Engineering'),
  (2, 1, 1, 'Platform'),
  (3, 1, 2, 'Backend'),
  (4, 1, 2, 'Frontend'),
  (5, 1, 1, 'Data'),
  (6, 1, 5, 'Machine Learning'),
  (7, 1, 6, 'Research'),
  (8, 1, NULL, 'Sales'),
  (9, 1, 8, 'EMEA'),
  (10, 1, 8, 'APAC'),
  (11, 1, 10, 'India'),
  (12, 2, NULL, 'Everyone');

ANALYZE;
