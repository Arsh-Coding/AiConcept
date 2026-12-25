-- Lab 1.5 dataset: a small SaaS billing database.
CREATE TABLE orgs (
  id         int PRIMARY KEY,
  name       text NOT NULL,
  plan       text NOT NULL CHECK (plan IN ('free', 'pro', 'enterprise')),
  created_at timestamptz NOT NULL
);

CREATE TABLE users (
  id         int PRIMARY KEY,
  org_id     int NOT NULL REFERENCES orgs (id),
  email      text NOT NULL UNIQUE,
  role       text NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  created_at timestamptz NOT NULL
);

CREATE TABLE invoices (
  id           int PRIMARY KEY,
  org_id       int NOT NULL REFERENCES orgs (id),
  amount_cents int NOT NULL CHECK (amount_cents >= 0),
  status       text NOT NULL CHECK (status IN ('paid', 'open', 'void')),
  issued_at    timestamptz NOT NULL
);

CREATE TABLE teams (
  id        int PRIMARY KEY,
  org_id    int NOT NULL REFERENCES orgs (id),
  parent_id int REFERENCES teams (id),
  name      text NOT NULL
);

CREATE TABLE daily_usage (
  org_id    int NOT NULL REFERENCES orgs (id),
  day       date NOT NULL,
  api_calls int NOT NULL,
  PRIMARY KEY (org_id, day)
);
