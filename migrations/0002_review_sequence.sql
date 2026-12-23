-- Never reuse IDs referenced by old browser state or an open moderation page.
CREATE TABLE IF NOT EXISTS review_sequence (singleton INTEGER PRIMARY KEY CHECK(singleton=1), last_id INTEGER NOT NULL);
INSERT OR IGNORE INTO review_sequence VALUES(1,0);
DROP INDEX IF EXISTS course_author;
