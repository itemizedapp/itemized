CREATE TABLE IF NOT EXISTS release_metadata (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version TEXT NOT NULL,
  tag TEXT NOT NULL,
  release_url TEXT NOT NULL,
  published_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS checkins (
  day TEXT NOT NULL,
  month TEXT NOT NULL,
  instance_hash TEXT NOT NULL,
  version TEXT NOT NULL,
  os TEXT NOT NULL,
  arch TEXT NOT NULL,
  install_method TEXT NOT NULL,
  PRIMARY KEY (day, instance_hash)
);

CREATE INDEX IF NOT EXISTS idx_checkins_month ON checkins (month);
