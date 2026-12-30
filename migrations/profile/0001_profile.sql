CREATE TABLE personal_profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL CHECK (revision >= 0),
  document TEXT CHECK (document IS NULL OR json_valid(document))
);

INSERT INTO personal_profile (id, revision, document) VALUES (1, 0, NULL);
