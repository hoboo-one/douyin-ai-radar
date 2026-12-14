CREATE TABLE IF NOT EXISTS creator_samples (
  platform text NOT NULL,
  observed_at timestamptz NOT NULL,
  items jsonb NOT NULL,
  failure text,
  PRIMARY KEY (platform, observed_at)
);
