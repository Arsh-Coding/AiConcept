-- Small tables for the concurrency exercises.
CREATE TABLE org_credits (
  org_id  int PRIMARY KEY,
  balance int NOT NULL,
  version int NOT NULL DEFAULT 0
);

CREATE TABLE memberships (
  org_id  int NOT NULL,
  user_id int NOT NULL,
  role    text NOT NULL CHECK (role IN ('owner', 'member')),
  PRIMARY KEY (org_id, user_id)
);

CREATE TABLE seat_pools (
  org_id int PRIMARY KEY,
  seats  int NOT NULL CHECK (seats >= 0)
);

CREATE TABLE jobs (
  id        int PRIMARY KEY,
  status    text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done')),
  locked_by text
);

CREATE TABLE notes (
  id   serial PRIMARY KEY,
  body text NOT NULL
);
