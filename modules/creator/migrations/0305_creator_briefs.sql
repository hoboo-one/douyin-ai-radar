CREATE TABLE IF NOT EXISTS creator_briefs (
  receipt_id bigint PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  cards jsonb NOT NULL
);
