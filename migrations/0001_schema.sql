CREATE TABLE IF NOT EXISTS teachers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  college TEXT NOT NULL,
  source TEXT UNIQUE,
  courses TEXT NOT NULL DEFAULT '',
  UNIQUE(name,college)
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY,
  teacher INTEGER NOT NULL REFERENCES teachers(id),
  course TEXT NOT NULL,
  score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 10),
  body TEXT NOT NULL,
  created INTEGER NOT NULL,
  author TEXT,
  hidden INTEGER DEFAULT 0,
  grade REAL CHECK(grade BETWEEN 0 AND 100),
  attendance TEXT CHECK(attendance IN ('是','否')),
  exam TEXT CHECK(exam IN ('闭卷','开卷','无'))
);
CREATE INDEX IF NOT EXISTS teacher_reviews ON reviews(teacher,hidden,created);
CREATE INDEX IF NOT EXISTS review_order ON reviews(hidden,created DESC,id DESC);
CREATE INDEX IF NOT EXISTS receipt_lookup ON reviews(teacher,author);
CREATE TABLE IF NOT EXISTS votes (
  review INTEGER REFERENCES reviews(id), voter TEXT, value INTEGER CHECK(value IN (-1,1)),
  PRIMARY KEY(review,voter)
);
CREATE TABLE IF NOT EXISTS flags (
  review INTEGER REFERENCES reviews(id), voter TEXT, reason TEXT,
  PRIMARY KEY(review,voter)
);
