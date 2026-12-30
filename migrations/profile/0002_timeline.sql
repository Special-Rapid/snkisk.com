CREATE TABLE IF NOT EXISTS profile_digests (
  day TEXT PRIMARY KEY,
  lease TEXT NOT NULL,
  expires INTEGER NOT NULL,
  document TEXT CHECK (document IS NULL OR json_valid(document))
);
CREATE TABLE IF NOT EXISTS profile_experiment_key (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  secret TEXT NOT NULL
);
INSERT OR IGNORE INTO profile_experiment_key VALUES (1, hex(randomblob(32)));
CREATE TABLE IF NOT EXISTS profile_exposures (
  nonce TEXT PRIMARY KEY,
  variant TEXT NOT NULL CHECK (variant IN ('A','B')),
  viewed INTEGER NOT NULL,
  clicked INTEGER NOT NULL CHECK (clicked IN (0,1))
);
CREATE INDEX IF NOT EXISTS profile_exposures_time ON profile_exposures(viewed);
