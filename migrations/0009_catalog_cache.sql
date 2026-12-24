-- One snapshot of public aggregates. Changes invalidate it in the same transaction.
CREATE TABLE IF NOT EXISTS catalog_cache (
  id INTEGER PRIMARY KEY CHECK(id=1),
  version INTEGER NOT NULL,
  cutoff INTEGER,
  payload TEXT
);
INSERT OR IGNORE INTO catalog_cache(id,version) VALUES(1,0);
CREATE TRIGGER IF NOT EXISTS catalog_insert AFTER INSERT ON reviews BEGIN
  UPDATE catalog_cache SET version=version+1,payload=NULL WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS catalog_update AFTER UPDATE ON reviews BEGIN
  UPDATE catalog_cache SET version=version+1,payload=NULL WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS catalog_delete AFTER DELETE ON reviews BEGIN
  UPDATE catalog_cache SET version=version+1,payload=NULL WHERE id=1;
END;
