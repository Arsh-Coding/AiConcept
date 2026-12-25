-- Provided schema for lab 4.5; don't change it. Each test file loads it into a fresh PostgreSQL 18.
-- These are the e-commerce tables trimmed to what the exercises need.

CREATE TABLE orders (
  id          uuid PRIMARY KEY,
  customer_id uuid NOT NULL,
  status      text NOT NULL,
  total_minor integer NOT NULL CHECK (total_minor >= 0),
  currency    text NOT NULL CHECK (currency = 'USD'),
  version     integer NOT NULL CHECK (version > 0),
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL
);

-- Events waiting for the relay. `id` is the event ID: the envelope's `id` and the AMQP messageId.
CREATE TABLE outbox (
  id              uuid PRIMARY KEY,
  order_id        uuid NOT NULL,
  type            text NOT NULL,
  payload         jsonb NOT NULL,  -- the whole envelope, exactly as it will be published
  created_at      timestamptz NOT NULL,
  published_at    timestamptz,
  attempts        integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL,
  last_error      text
);

-- The relay reads unpublished rows in (created_at, id) order. The partial index holds only those
-- rows, so the scan stays short however many published rows wait for the cleanup job.
CREATE INDEX outbox_unpublished ON outbox (created_at, id) WHERE published_at IS NULL;

-- One row per message a consumer applied. A second insert of the same (consumer, message_id)
-- conflicts, or waits until the transaction that inserted it first commits or rolls back.
CREATE TABLE processed_messages (
  consumer     text NOT NULL,
  message_id   uuid NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (consumer, message_id)
);

-- A side effect for the consumer exercise: stock that a reservation moves.
CREATE TABLE stock (
  sku      text PRIMARY KEY,
  on_hand  integer NOT NULL CHECK (on_hand >= 0),
  reserved integer NOT NULL CHECK (reserved >= 0 AND reserved <= on_hand)
);

-- Test hook: in sessions started with `-c lab.fail_commit_on=<table>`, COMMIT fails when the
-- transaction wrote to that table. The triggers are deferred, so they fire at COMMIT, after every
-- statement of the transaction has run. Sessions without the option never fail.
CREATE FUNCTION lab_fail_commit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('lab.fail_commit_on', true) = TG_TABLE_NAME THEN
    RAISE EXCEPTION 'lab: COMMIT failed on purpose (the transaction wrote to %)', TG_TABLE_NAME;
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER orders_fail_commit AFTER INSERT OR UPDATE ON orders
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION lab_fail_commit();
CREATE CONSTRAINT TRIGGER outbox_fail_commit AFTER INSERT OR UPDATE ON outbox
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION lab_fail_commit();
